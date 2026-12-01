/* Any copyright is dedicated to the Public Domain.
 * http://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

// W32 lane 3 (W8, W9): the Chromium engine is downloaded on demand and used
// only after its signed manifest and every file check out. The engine here
// is a fake one (small files in the real layout), signed with a test key
// generated for this run; nothing loads it into CEF.

const { WhimsyChromiumEngine, EngineError, isSafePath, REQUIRED_FILES } =
  ChromeUtils.importESModule("resource:///modules/whimsy/WhimsyChromiumEngine.sys.mjs");
const { HttpServer } = ChromeUtils.importESModule("resource://testing-common/httpd.sys.mjs");
const { Subprocess } = ChromeUtils.importESModule("resource://gre/modules/Subprocess.sys.mjs");

const API = (() => {
  try {
    return Cc["@mozilla.org/whimsy/chromium-runtime;1"]?.getService(Ci.nsIWhimsyChromiumRuntime)
      .apiVersion;
  } catch {
    return null;
  }
})();

let gKey;
let gServer;
let gBase;
let gWork;
let gServed = { manifest: "{}" };

function b64(bytes) {
  let s = "";
  for (const b of new Uint8Array(bytes)) {
    s += String.fromCharCode(b);
  }
  return btoa(s);
}

async function sign(text) {
  return b64(
    await crypto.subtle.sign("RSASSA-PKCS1-v1_5", gKey.privateKey, new TextEncoder().encode(text))
  );
}

async function envelopeFor(manifest, { tamper = false } = {}) {
  const text = JSON.stringify(manifest);
  const signature = await sign(text);
  return {
    schema: 1,
    alg: "RSASSA-PKCS1-v1_5-SHA384",
    manifest: tamper ? text.replace('"version":"', '"version":"x') : text,
    signature,
  };
}

// Builds a fake engine tree and its archive; returns {manifest, archive}.
let gCounter = 0;
async function makeEngine({ serial, channel = "dev", extra = false, mutate = null } = {}) {
  const dir = PathUtils.join(gWork, `engine-${++gCounter}`);
  const files = [
    ...REQUIRED_FILES.map(path => ({ path, mode: 0o755, text: `bin ${path} ${serial}` })),
    {
      path: "Frameworks/Chromium Embedded Framework.framework/Resources/Info.plist",
      mode: 0o644,
      text: "<plist/>",
    },
  ];
  if (extra) {
    files.push({ path: "Frameworks/unlisted.dylib", mode: 0o755, text: "x", unlisted: true });
  }
  const entries = [];
  for (const f of files) {
    const path = PathUtils.join(dir, ...f.path.split("/"));
    await IOUtils.makeDirectory(PathUtils.parent(path), { createAncestors: true });
    await IOUtils.writeUTF8(path, f.text);
    await IOUtils.setPermissions(path, f.mode, false);
    if (!f.unlisted) {
      entries.push({
        path: f.path,
        sha256: await IOUtils.computeHexDigest(path, "sha256"),
        size: (await IOUtils.stat(path)).size,
        mode: f.mode,
      });
    }
  }
  const archive = PathUtils.join(gWork, `engine-${gCounter}.tar.xz`);
  const proc = await Subprocess.call({
    command: "/usr/bin/tar",
    arguments: ["-c", "-J", "--no-mac-metadata", "--no-xattrs", "-f", archive, "-C", dir, "Frameworks"],
    environment: { COPYFILE_DISABLE: "1" },
    environmentAppend: true,
  });
  is((await proc.wait()).exitCode, 0, "tar made the test archive");
  const name = `engine-${gCounter}.tar.xz`;
  const file = Cc["@mozilla.org/file/local;1"].createInstance(Ci.nsIFile);
  file.initWithPath(archive);
  gServer.registerFile(`/${name}`, file);
  const manifest = {
    schema: 1,
    engine: "chromium",
    channel,
    serial,
    version: "158.0.6-test",
    apiVersions: [API ?? 15800],
    target: "Darwin_aarch64-gcc3",
    archive: {
      url: `${gBase}/${name}`,
      sha256: await IOUtils.computeHexDigest(archive, "sha256"),
      size: (await IOUtils.stat(archive)).size,
    },
    files: entries,
  };
  mutate?.(manifest);
  return { manifest, archive };
}

async function serve(manifest, opts) {
  gServed.manifest = JSON.stringify(await envelopeFor(manifest, opts));
}

async function expectError(promise, code, message) {
  try {
    await promise;
    ok(false, `${message}: expected ${code}`);
  } catch (e) {
    ok(e instanceof EngineError, `${message}: an EngineError (${e.message})`);
    is(e.code, code, message);
  }
}

add_setup(async function () {
  gKey = await crypto.subtle.generateKey(
    {
      name: "RSASSA-PKCS1-v1_5",
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: "SHA-384",
    },
    false,
    ["sign", "verify"]
  );
  gWork = await IOUtils.createUniqueDirectory(PathUtils.tempDir, "whimsy-chromium-engine");
  gServer = new HttpServer();
  gServer.start(-1);
  gBase = `http://127.0.0.1:${gServer.identity.primaryPort}`;
  gServer.identity.add("http", "127.0.0.1", gServer.identity.primaryPort);
  gServer.registerPathHandler("/manifest.json", (request, response) => {
    response.setHeader("Content-Type", "application/json");
    response.write(gServed.manifest);
  });

  const saved = {
    rootDir: WhimsyChromiumEngine.rootDir,
    manifestURL: WhimsyChromiumEngine.manifestURL,
    testKeySPKI: WhimsyChromiumEngine.testKeySPKI,
  };
  WhimsyChromiumEngine.rootDir = PathUtils.join(gWork, "installed");
  WhimsyChromiumEngine.manifestURL = `${gBase}/manifest.json`;
  WhimsyChromiumEngine.testKeySPKI = b64(await crypto.subtle.exportKey("spki", gKey.publicKey));
  await SpecialPowers.pushPrefEnv({ set: [["whimsy.update-channel", "dev"]] });

  registerCleanupFunction(async () => {
    Object.assign(WhimsyChromiumEngine, saved);
    await new Promise(resolve => gServer.stop(resolve));
    await IOUtils.remove(gWork, { recursive: true, ignoreAbsent: true });
  });
});

add_task(async function test_paths() {
  ok(isSafePath("Frameworks/a/b"), "a path under Frameworks/");
  for (const bad of [
    "Frameworks/../x",
    "/Frameworks/x",
    "Other/x",
    "Frameworks//x",
    "Frameworks/./x",
    "Frameworks/a\\b",
    "Frameworks/a\u0000b",
    "Frameworks/a\nb",
  ]) {
    ok(!isSafePath(bad), `refused: ${JSON.stringify(bad)}`);
  }
});

add_task(async function test_install_and_verify() {
  const progress = [];
  const { manifest } = await makeEngine({ serial: 100 });
  await serve(manifest);
  const result = await WhimsyChromiumEngine.install({
    onProgress: (received, total) => progress.push([received, total]),
  });
  ok(result.installed, "the engine installed");
  is(result.serial, 100, "its serial");
  ok(progress.length, "progress was reported");
  Assert.deepEqual(progress.at(-1), [manifest.archive.size, manifest.archive.size], "to 100%");

  const installed = await WhimsyChromiumEngine.verifiedInstall();
  is(installed.manifest.serial, 100, "the installed engine verifies");
  is(installed.frameworks, PathUtils.join(WhimsyChromiumEngine.root, "100", "Frameworks"));
  const helper = PathUtils.join(installed.dir, ...REQUIRED_FILES[1].split("/"));
  is((await IOUtils.stat(helper)).permissions & 0o777, 0o755, "helpers are executable");
  const children = (await IOUtils.getChildren(WhimsyChromiumEngine.root)).map(p =>
    PathUtils.filename(p)
  );
  ok(!children.some(n => n.startsWith(".staging-")), "no staging folder is left");

  const again = await WhimsyChromiumEngine.install();
  ok(!again.installed, "the same engine isn't downloaded again");
});

add_task(async function test_refusals() {
  await expectError(
    (async () => {
      const { manifest } = await makeEngine({ serial: 200 });
      await serve(manifest, { tamper: true });
      await WhimsyChromiumEngine.install();
    })(),
    "signature",
    "a changed manifest fails its signature"
  );

  const other = await crypto.subtle.generateKey(
    {
      name: "RSASSA-PKCS1-v1_5",
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: "SHA-384",
    },
    false,
    ["sign"]
  );
  {
    const { manifest } = await makeEngine({ serial: 201 });
    const text = JSON.stringify(manifest);
    gServed.manifest = JSON.stringify({
      schema: 1,
      alg: "RSASSA-PKCS1-v1_5-SHA384",
      manifest: text,
      signature: b64(
        await crypto.subtle.sign("RSASSA-PKCS1-v1_5", other.privateKey, new TextEncoder().encode(text))
      ),
    });
    await expectError(WhimsyChromiumEngine.install(), "signature", "another key's signature");
  }

  {
    const { manifest } = await makeEngine({
      serial: 202,
      mutate: m => (m.archive.sha256 = "0".repeat(64)),
    });
    await serve(manifest);
    await expectError(WhimsyChromiumEngine.install(), "archive", "an archive with another hash");
  }

  {
    const { manifest } = await makeEngine({ serial: 203, channel: "release" });
    await serve(manifest);
    await expectError(WhimsyChromiumEngine.install(), "manifest", "another channel's manifest");
  }

  {
    const { manifest } = await makeEngine({
      serial: 204,
      mutate: m => m.files.push({ ...m.files[0], path: "Frameworks/../../evil" }),
    });
    await serve(manifest);
    await expectError(WhimsyChromiumEngine.install(), "manifest", "a path out of the folder");
  }

  {
    const { manifest } = await makeEngine({
      serial: 205,
      mutate: m => (m.files = m.files.filter(f => !f.path.includes("(Renderer)"))),
    });
    await serve(manifest);
    await expectError(WhimsyChromiumEngine.install(), "manifest", "a missing helper");
  }

  {
    const { manifest } = await makeEngine({ serial: 206, extra: true });
    await serve(manifest);
    await expectError(WhimsyChromiumEngine.install(), "files", "an archived file not in the manifest");
  }

  {
    const { manifest } = await makeEngine({
      serial: 207,
      mutate: m => (m.files[0].sha256 = "f".repeat(64)),
    });
    await serve(manifest);
    await expectError(WhimsyChromiumEngine.install(), "files", "a file with another hash");
  }

  {
    const { manifest } = await makeEngine({
      serial: 208,
      mutate: m => (m.archive.url = m.archive.url.replace("127.0.0.1", "example.com")),
    });
    await serve(manifest);
    await expectError(WhimsyChromiumEngine.install(), "manifest", "plain http off this Mac");
  }

  {
    const { manifest } = await makeEngine({ serial: 209, mutate: m => (m.target = "WINNT_x86_64-msvc") });
    await serve(manifest);
    await expectError(WhimsyChromiumEngine.install(), "incompatible", "another build target");
  }

  if (API) {
    const { manifest } = await makeEngine({ serial: 210, mutate: m => (m.apiVersions = [API + 1]) });
    await serve(manifest);
    await expectError(WhimsyChromiumEngine.install(), "incompatible", "another CEF API version");
  }

  {
    const { manifest } = await makeEngine({ serial: 50 });
    await serve(manifest);
    await expectError(WhimsyChromiumEngine.install(), "rollback", "an older engine");
  }

  is((await WhimsyChromiumEngine.verifiedInstall()).manifest.serial, 100, "engine 100 stays installed");
});

add_task(async function test_update_and_prune() {
  for (const serial of [300, 400]) {
    const { manifest } = await makeEngine({ serial });
    await serve(manifest);
    const result = await WhimsyChromiumEngine.checkForUpdate();
    ok(result.installed, `engine ${serial} installed as an update`);
  }
  is((await WhimsyChromiumEngine.verifiedInstall()).manifest.serial, 400, "the newest is current");
  const serials = (await IOUtils.getChildren(WhimsyChromiumEngine.root))
    .map(p => PathUtils.filename(p))
    .filter(n => /^\d+$/.test(n))
    .sort();
  Assert.deepEqual(serials, ["300", "400"], "the current and the previous engine are kept");
});

add_task(async function test_damaged_install_is_refused() {
  const { dir } = await WhimsyChromiumEngine.verifiedInstall();
  const plist = PathUtils.join(
    dir,
    "Frameworks",
    "Chromium Embedded Framework.framework",
    "Resources",
    "Info.plist"
  );
  await IOUtils.writeUTF8(plist, "<plist>changed</plist>");
  await expectError(WhimsyChromiumEngine.verifiedInstall(), "files", "a changed file");

  await IOUtils.writeUTF8(plist, "<plist/>");
  await WhimsyChromiumEngine.verifiedInstall();
  const extra = PathUtils.join(dir, "Frameworks", "added.dylib");
  await IOUtils.writeUTF8(extra, "x");
  await expectError(WhimsyChromiumEngine.verifiedInstall(), "files", "an added file");
  await IOUtils.remove(extra);

  const link = PathUtils.join(dir, "Frameworks", "link");
  const proc = await Subprocess.call({ command: "/bin/ln", arguments: ["-s", "/etc/hosts", link] });
  await proc.wait();
  await expectError(WhimsyChromiumEngine.verifiedInstall(), "files", "a link");
  await IOUtils.remove(link);

  // A damaged same-serial install is replaced by a fresh download.
  await IOUtils.writeUTF8(plist, "<plist>changed</plist>");
  const { manifest } = await makeEngine({ serial: 400 });
  await serve(manifest);
  ok((await WhimsyChromiumEngine.install()).installed, "the damaged engine is downloaded again");
  await WhimsyChromiumEngine.verifiedInstall();

  await WhimsyChromiumEngine.uninstall();
  ok(!(await WhimsyChromiumEngine.isInstalled()), "uninstall removes it");
  is((await WhimsyChromiumEngine.checkForUpdate()).installed, false, "no first download by the timer");
});

// W33: Whimsy's Info.plist has LSFileQuarantineEnabled, so the downloaded
// archive is flagged com.apple.quarantine, and /usr/bin/tar copies that flag
// onto every unpacked file (--no-xattrs doesn't stop it). macOS then refused
// to load the self-signed framework ("Chromium Embedded Framework" Not
// Opened). A verified engine must carry no quarantine flag.
const QUARANTINE = "com.apple.quarantine";
const QUARANTINE_VALUE = new TextEncoder().encode("0083;6745a000;Whimsy;");

// Every path under dir (dir itself, folders, and files) flagged quarantined.
async function quarantinedPaths(dir) {
  const flagged = [];
  const walk = async (path, rel) => {
    if (await IOUtils.hasMacXAttr(path, QUARANTINE)) {
      flagged.push(rel || ".");
    }
    if ((await IOUtils.stat(path)).type == "directory") {
      for (const child of await IOUtils.getChildren(path)) {
        const name = PathUtils.filename(child);
        await walk(child, rel ? `${rel}/${name}` : name);
      }
    }
  };
  await walk(dir, "");
  return flagged;
}

add_task(async function test_quarantined_download_is_cleared() {
  const { manifest } = await makeEngine({ serial: 500 });
  await serve(manifest);
  // The archive gets the flag the way the app's downloads do (a test build
  // started by the harness may not be quarantined by LaunchServices).
  const unpack = WhimsyChromiumEngine._unpack;
  const seen = {};
  WhimsyChromiumEngine._unpack = async function (archive, dest) {
    seen.alreadyFlagged = await IOUtils.hasMacXAttr(archive, QUARANTINE);
    await IOUtils.setMacXAttr(archive, QUARANTINE, QUARANTINE_VALUE);
    await unpack.call(this, archive, dest);
    seen.unpackedFlagged = await quarantinedPaths(dest);
  };
  try {
    ok((await WhimsyChromiumEngine.install()).installed, "the quarantined engine installed");
  } finally {
    WhimsyChromiumEngine._unpack = unpack;
  }
  info(`the test build ${seen.alreadyFlagged ? "already quarantines" : "doesn't quarantine"} downloads`);
  ok(
    seen.unpackedFlagged.includes(REQUIRED_FILES[0]),
    "tar copied the archive's quarantine onto the unpacked framework"
  );
  const { dir } = await WhimsyChromiumEngine.verifiedInstall();
  Assert.deepEqual(await quarantinedPaths(dir), [], "no installed file or folder is quarantined");
});

add_task(async function test_installed_quarantine_is_cleared_before_cef() {
  // An engine installed before the fix: flagged on disk. ensureReady clears
  // the flags only once the tree verifies, before CEF gets the folder.
  const { dir, frameworks } = await WhimsyChromiumEngine.verifiedInstall();
  const flag = [
    "Frameworks/Chromium Embedded Framework.framework",
    REQUIRED_FILES[0],
    "Frameworks/Whimsy Chromium Helper (GPU).app",
    REQUIRED_FILES[2],
  ];
  for (const rel of ["", ...flag]) {
    const path = PathUtils.join(dir, ...rel.split("/").filter(Boolean));
    await IOUtils.setMacXAttr(path, QUARANTINE, QUARANTINE_VALUE);
  }

  const descriptor = Object.getOwnPropertyDescriptor(WhimsyChromiumEngine, "runtime");
  const handed = [];
  const fakeRuntime = {
    started: false,
    verifiedRuntimeDir: "",
    mockKeychain: true,
    apiVersion: API ?? 15800,
    // Synchronous, like the real one; the walk starts when CEF gets the folder.
    useVerifiedRuntime: path => handed.push({ path, flagged: quarantinedPaths(dir) }),
  };
  Object.defineProperty(WhimsyChromiumEngine, "runtime", { get: () => fakeRuntime, configurable: true });
  WhimsyChromiumEngine._ready = null;
  try {
    // A damaged engine keeps its flags: nothing unverified is cleared.
    const plist = PathUtils.join(
      dir,
      "Frameworks",
      "Chromium Embedded Framework.framework",
      "Resources",
      "Info.plist"
    );
    await IOUtils.writeUTF8(plist, "<plist>changed</plist>");
    const damaged = await WhimsyChromiumEngine.ensureReady();
    is(damaged.reason, "damaged", "a changed file is refused");
    is(handed.length, 0, "CEF gets no damaged engine");
    Assert.deepEqual((await quarantinedPaths(dir)).sort(), [".", ...flag].sort(), "its flags stay");

    await IOUtils.writeUTF8(plist, "<plist/>");
    const ready = await WhimsyChromiumEngine.ensureReady();
    ok(ready.ok, "the verified engine is ready");
    is(handed.length, 1, "CEF gets the folder");
    is(handed[0]?.path, frameworks, "the installed Frameworks folder");
    Assert.deepEqual(await handed[0]?.flagged, [], "the flags were gone before CEF got the folder");
    Assert.deepEqual(await quarantinedPaths(dir), [], "no installed file or folder is quarantined");
  } finally {
    Object.defineProperty(WhimsyChromiumEngine, "runtime", descriptor);
    WhimsyChromiumEngine._ready = null;
    WhimsyChromiumEngine.loadedSerial = null;
  }
  await WhimsyChromiumEngine.uninstall();
});

add_task(async function test_keychain() {
  // Tests never touch the login keychain: CEF gets the mock keychain.
  const result = await WhimsyChromiumEngine.prepareKeychain();
  is(result.action, "mock", "automation uses the mock keychain");

  const runtime = WhimsyChromiumEngine.runtime;
  if (!runtime) {
    todo(false, "the Chromium runtime component isn't in this build");
    return;
  }
  ok(runtime.mockKeychain, "mockKeychain under automation");
  is(runtime.keychainService, "Whimsy Safe Storage", "the shared service");
  is(runtime.apiVersion, 15800, "the compiled CEF API version");

  // The sharing logic, against a throwaway keychain file.
  const probe = JSON.parse(runtime.keychainShareProbe(gWork));
  is(probe.create, 0, "the throwaway keychain was created");
  ok(probe.searchListUnchanged, "the user's keychain search list is untouched");
  ok(!probe.missing.ok, "no Gecko secret yet: refused");
  is(probe.addGecko, 0, "a Gecko-style item (account, no service)");
  ok(probe.first.ok, "the first run shares it");
  is(probe.first.action, "tagged", "by adding the service");
  is(probe.second.action, "shared", "the second run finds it shared");
  is(probe.chromiumLookup, "gecko-secret", "Chromium's lookup (service + account) gets Gecko's secret");
  is(probe.geckoLookup, "gecko-secret", "Gecko's lookup (account only) still gets it");
  ok(!probe.ambiguous.ok, "two items under the account: refused");
  ok(!probe.otherService.ok, "an item with another service is left alone");
  ok(!probe.empty.ok, "no account: refused");
});
