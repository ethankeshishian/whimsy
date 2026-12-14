/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// W32 lane 3 (W8, W9): the Chromium engine, downloaded on demand.
//
// The engine (CEF's framework and the five "Whimsy Chromium Helper" apps,
// signed with Whimsy's identity) isn't in the app bundle.
// whimsy/chromium_engine.py packages it as a .tar.xz and publishes a
// manifest next to update.xml:
//   <host>/updates/engines/chromium/<build target>/<channel>/manifest.json
// The manifest lists the archive's SHA-256 and every file's SHA-256, size,
// and mode, and is signed with Whimsy's MAR key (RSASSA-PKCS1-v1_5,
// SHA-384), whose public key is pinned below.
//
// - install() fetches the manifest, checks the signature, the channel, the
//   build target, and the CEF API version, downloads the archive, checks
//   its SHA-256 before unpacking, then checks every unpacked file (no file
//   missing, changed, or extra, and no links) and clears macOS's quarantine
//   flag from it before moving the folder into place and pointing
//   current.json at it.
// - ensureReady() runs before CEF starts: it re-checks the installed
//   engine's signed manifest and every file's hash, clears any quarantine
//   flag (engines installed before W33 have one), hands the folder to
//   nsIWhimsyChromiumRuntime, and makes sure Gecko's keychain secret exists
//   and is shared (W8). It never downloads: the first download waits for
//   the user (design U19), so callers ask install() after that.
// - checkForUpdate() runs daily once the engine is installed. A newer
//   serial on the same channel is installed in the background and used
//   from the next launch (CEF can't reload in a running process). These are
//   the engine-only updates for CEF security releases: no app update.
//
// Engines live in <UAppData>/Engines/Chromium/<serial>/ (under the test
// profile in automation), shared by every profile.

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  OSKeyStore: "resource://gre/modules/OSKeyStore.sys.mjs",
  Subprocess: "resource://gre/modules/Subprocess.sys.mjs",
  WhimsyUpdates: "resource:///modules/whimsy/WhimsyUpdates.sys.mjs",
});

const RUNTIME_CONTRACT = "@mozilla.org/whimsy/chromium-runtime;1";

// whimsy/publish.json's update_host and build_target
// (whimsy/tests/test_chromium_engine.py keeps them in step).
export const UPDATE_HOST = "https://ethankeshishian.github.io/whimsy";
export const BUILD_TARGET = "Darwin_aarch64-gcc3";

// The public key of whimsy/signing/whimsy-mar.der (SubjectPublicKeyInfo,
// base64), the certificate Whimsy's updater trusts for MARs. The test keeps
// it equal to the certificate.
export const MANIFEST_KEY_SPKI =
  "MIICIjANBgkqhkiG9w0BAQEFAAOCAg8AMIICCgKCAgEAm15GmaiA4Jhpk+XhZ6jHCUf9HrotKmFY" +
  "jSxR5wKvqBZx2Yyq1ZgtQ0jnx3HZvVPFh5rQsUYnOiWl7nUa177BYLorTCC5zUbeNijfrHOFDf2b" +
  "DsVLwAIJXL3VOnv62hSt/HFfw3z80J00Gd/CMtAsFaMxfXj8dDfxuf7V9zerVBAHv0bEOpT0wa5d" +
  "NGRuRhuZu5H/rhTUlFi/85qanPYyyscuz+abD/PjKCPS50g/tx3JaGQobaQjLrf3YnlrmAld8gKg" +
  "DWaXN7GAlfxB9ZtZZpem7eza1kGpAEbVB2diG2v7ehzr3MdX9xPSDvIijk1OPUsqd+D/8x+N5Kcj" +
  "cac/exLbzQQwM41fRUH8R4kr2zFYwDP1qV7H/i24vb4McU8gQsCC4eD8pvy/fkCmVE8uqGBe5Zzp" +
  "KAm0JR+YZt87GhGCmUVEqbJbmL4GYevnqkeR/V4sIPWPePw29mhviB4Kt8j52WF2CX+yAi49XcQm" +
  "LwiY5nstghQCM99+CBl5VfSyEJuyzGaI3rlfmT4IiA2DjLnGkGV2RjednQy6R6n3QyThVQv3yndG" +
  "WcoP1ezVJIHyszimc5J0ulHO2Er+tAbWXVZDlKvwKDaEu4VKjTCqc6S+GDFHuqAE8oCRRwU/A4Tf" +
  "FL+B4x86Vt0QXPFm6TTJXhLMeZltpdkF/jx4HFzNrHsCAwEAAQ==";

export const SCHEMA = 1;
export const SIGNATURE_ALG = "RSASSA-PKCS1-v1_5-SHA384";

// Everything CEF needs at a fixed place (nsWhimsyChromium.mm's
// FrameworkDir and HelperPath, and CEF's own helper names).
export const REQUIRED_FILES = [
  "Frameworks/Chromium Embedded Framework.framework/Chromium Embedded Framework",
  ...["", " (GPU)", " (Renderer)", " (Plugin)", " (Alerts)"].map(
    v => `Frameworks/Whimsy Chromium Helper${v}.app/Contents/MacOS/Whimsy Chromium Helper${v}`
  ),
];

const MAX_MANIFEST_BYTES = 4 * 1024 * 1024;
const MAX_ARCHIVE_BYTES = 1024 * 1024 * 1024;
const WRITE_CHUNK = 4 * 1024 * 1024;
const HASH_PARALLEL = 4;
const UPDATE_TIMER = "whimsy-chromium-engine";
const UPDATE_INTERVAL_S = 24 * 60 * 60;
const CURRENT = "current.json";
const QUARANTINE = "com.apple.quarantine";

export class EngineError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "EngineError";
    // "network", "signature", "manifest", "incompatible", "rollback",
    // "archive", "files", "keychain", "busy", "not-installed", "cancelled".
    this.code = code;
  }
}

function fail(code, message) {
  throw new EngineError(code, message);
}

function base64ToBytes(b64) {
  try {
    return Uint8Array.from(atob(b64), c => c.charCodeAt(0));
  } catch {
    return fail("signature", "the signature isn't base64");
  }
}

function isHex64(value) {
  return typeof value == "string" && /^[0-9a-f]{64}$/.test(value);
}

// A manifest path: relative, under Frameworks/, no "." or ".." parts, no
// empty parts, nothing a shell or the filesystem treats specially.
export function isSafePath(path) {
  if (typeof path != "string" || !path.startsWith("Frameworks/") || path.length > 1024) {
    return false;
  }
  // eslint-disable-next-line no-control-regex
  if (/[\\\u0000-\u001f\u007f]/.test(path)) {
    return false;
  }
  return path.split("/").every(part => part && part != "." && part != "..");
}

function isLocalTestURL(url) {
  return (
    Cu.isInAutomation &&
    url.protocol == "http:" &&
    ["localhost", "127.0.0.1"].includes(url.hostname)
  );
}

function checkURL(spec, what) {
  let url;
  try {
    url = new URL(spec);
  } catch {
    return fail("manifest", `the ${what} URL isn't valid`);
  }
  if (url.protocol != "https:" && !isLocalTestURL(url)) {
    fail("manifest", `the ${what} URL isn't https`);
  }
  return url.href;
}

function newFile(path) {
  const file = Cc["@mozilla.org/file/local;1"].createInstance(Ci.nsIFile);
  file.initWithPath(path);
  return file;
}

export const WhimsyChromiumEngine = {
  // Overridable for tests (like WhimsyUpdates.dataDir).
  rootDir: null,
  manifestURL: null,
  // Tests only (Cu.isInAutomation): a SubjectPublicKeyInfo to trust instead
  // of Whimsy's MAR key.
  testKeySPKI: null,

  _ready: null,
  _installing: null,
  _abort: null,
  _timerRegistered: false,
  // The serial loaded into CEF this session, once ensureReady succeeded.
  loadedSerial: null,
  // True once an engine update was installed for the next launch.
  updatePending: false,

  get runtime() {
    try {
      return Cc[RUNTIME_CONTRACT]?.getService(Ci.nsIWhimsyChromiumRuntime) ?? null;
    } catch {
      return null;
    }
  },

  get root() {
    if (!this.rootDir) {
      // Signed-app smoke uses a disposable profile and the normal signed
      // installer/verifier. Never read, update, or remove the owner's engine.
      const smoke = Services.prefs.getBoolPref(
        "whimsy.chromium.testing.mockCaptureDevices", false
      );
      this.rootDir = Cu.isInAutomation || smoke
        ? PathUtils.join(PathUtils.profileDir, "engines", "chromium")
        : PathUtils.join(Services.dirsvc.get("UAppData", Ci.nsIFile).path, "Engines", "Chromium");
    }
    return this.rootDir;
  },

  get channel() {
    return lazy.WhimsyUpdates.channel;
  },

  manifestURLFor(channel = this.channel) {
    return (
      this.manifestURL ??
      `${UPDATE_HOST}/updates/engines/chromium/${BUILD_TARGET}/${channel}/manifest.json`
    );
  },

  // ---- the signed manifest --------------------------------------------------

  async _key() {
    let spki = MANIFEST_KEY_SPKI;
    if (this.testKeySPKI) {
      if (!Cu.isInAutomation) {
        fail("signature", "a test key outside test automation");
      }
      spki = this.testKeySPKI;
    }
    return crypto.subtle.importKey(
      "spki",
      base64ToBytes(spki),
      { name: "RSASSA-PKCS1-v1_5", hash: "SHA-384" },
      false,
      ["verify"]
    );
  },

  // The manifest inside an envelope {schema, alg, manifest, signature},
  // once its signature checks out. Checks what every manifest must satisfy;
  // channel and serial are the caller's (an installed engine stays valid
  // after a channel switch until the new channel's engine replaces it).
  async verifyEnvelope(envelope) {
    if (
      !envelope ||
      typeof envelope != "object" ||
      envelope.schema !== SCHEMA ||
      envelope.alg !== SIGNATURE_ALG ||
      typeof envelope.manifest != "string" ||
      typeof envelope.signature != "string"
    ) {
      fail("manifest", "the manifest envelope isn't one Whimsy reads");
    }
    const ok = await crypto.subtle.verify(
      "RSASSA-PKCS1-v1_5",
      await this._key(),
      base64ToBytes(envelope.signature),
      new TextEncoder().encode(envelope.manifest)
    );
    if (!ok) {
      fail("signature", "the manifest's signature doesn't match Whimsy's key");
    }
    let manifest;
    try {
      manifest = JSON.parse(envelope.manifest);
    } catch {
      fail("manifest", "the signed manifest isn't JSON");
    }
    this.checkManifest(manifest);
    return manifest;
  },

  checkManifest(m) {
    if (!m || typeof m != "object") {
      fail("manifest", "the manifest isn't an object");
    }
    if (m.schema !== SCHEMA || m.engine !== "chromium") {
      fail("manifest", "the manifest isn't a Chromium engine manifest Whimsy reads");
    }
    if (m.target !== BUILD_TARGET) {
      fail("incompatible", `the engine is for ${m.target}, not ${BUILD_TARGET}`);
    }
    if (!["release", "dev"].includes(m.channel)) {
      fail("manifest", "the manifest's channel isn't release or dev");
    }
    if (!Number.isSafeInteger(m.serial) || m.serial <= 0) {
      fail("manifest", "the manifest's serial isn't a positive integer");
    }
    if (typeof m.version != "string" || !m.version) {
      fail("manifest", "the manifest has no version");
    }
    const api = this.runtime?.apiVersion;
    if (!Array.isArray(m.apiVersions) || (api && !m.apiVersions.includes(api))) {
      fail("incompatible", `the engine doesn't speak CEF API ${api}`);
    }
    const a = m.archive;
    if (
      !a ||
      !isHex64(a.sha256) ||
      !Number.isSafeInteger(a.size) ||
      a.size <= 0 ||
      a.size > MAX_ARCHIVE_BYTES
    ) {
      fail("manifest", "the manifest's archive entry is malformed");
    }
    checkURL(a.url, "archive");
    if (!Array.isArray(m.files) || !m.files.length) {
      fail("manifest", "the manifest lists no files");
    }
    const seen = new Set();
    for (const f of m.files) {
      if (
        !f ||
        !isSafePath(f.path) ||
        !isHex64(f.sha256) ||
        !Number.isSafeInteger(f.size) ||
        f.size < 0 ||
        ![0o644, 0o755].includes(f.mode)
      ) {
        fail("manifest", `the manifest's entry for ${f?.path} is malformed`);
      }
      // Case-insensitive, like the default APFS volume.
      const key = f.path.normalize("NFC").toLowerCase();
      if (seen.has(key)) {
        fail("manifest", `the manifest lists ${f.path} twice`);
      }
      seen.add(key);
    }
    for (const path of REQUIRED_FILES) {
      if (!m.files.some(f => f.path == path && f.mode == 0o755)) {
        fail("manifest", `the manifest has no executable ${path}`);
      }
    }
    // No file may also be a folder of another (a/b and a/b/c).
    for (const f of m.files) {
      const parts = f.path.split("/");
      for (let i = 1; i < parts.length; i++) {
        if (seen.has(parts.slice(0, i).join("/").normalize("NFC").toLowerCase())) {
          fail("manifest", `${f.path} is inside a listed file`);
        }
      }
    }
  },

  // ---- files on disk ---------------------------------------------------------

  // Every file under dir must be exactly the manifest's files: same hash,
  // size, and mode; nothing missing; nothing extra; no links or devices.
  async verifyTree(dir, manifest, { setModes = false } = {}) {
    const wanted = new Map(manifest.files.map(f => [f.path, f]));
    const found = [];
    const walk = (file, rel) => {
      for (const child of file.directoryEntries) {
        const path = rel ? `${rel}/${child.leafName}` : child.leafName;
        if (child.isSymlink()) {
          fail("files", `${path} is a link`);
        }
        if (child.isDirectory()) {
          walk(child, path);
        } else if (child.isFile()) {
          if (!wanted.has(path)) {
            fail("files", `${path} isn't in the manifest`);
          }
          found.push([path, child]);
        } else {
          fail("files", `${path} isn't a regular file`);
        }
      }
    };
    const top = newFile(dir);
    if (!top.exists() || !top.isDirectory() || top.isSymlink()) {
      fail("files", "the engine folder is missing");
    }
    walk(top, "");
    if (found.length != wanted.size) {
      const have = new Set(found.map(([p]) => p));
      const missing = manifest.files.find(f => !have.has(f.path));
      fail("files", `${missing?.path} is missing`);
    }
    const queue = [...found];
    const worker = async () => {
      while (queue.length) {
        const [path, file] = queue.shift();
        const want = wanted.get(path);
        if (setModes) {
          await IOUtils.setPermissions(file.path, want.mode, false);
        }
        const info = await IOUtils.stat(file.path);
        if (info.size != want.size) {
          fail("files", `${path} has the wrong size`);
        }
        if ((info.permissions & 0o7777) != want.mode) {
          fail("files", `${path} has the wrong mode`);
        }
        if ((await IOUtils.computeHexDigest(file.path, "sha256")) != want.sha256) {
          fail("files", `${path} doesn't match its SHA-256`);
        }
      }
    };
    await Promise.all(Array.from({ length: HASH_PARALLEL }, worker));
  },

  // W33: Whimsy's Info.plist has LSFileQuarantineEnabled, so the downloaded
  // archive is flagged com.apple.quarantine, and /usr/bin/tar copies that
  // flag onto every file it unpacks (--no-xattrs doesn't stop it). The
  // framework and helpers are self-signed, not notarized, so macOS refused
  // to load a quarantined engine ("Chromium Embedded Framework" Not Opened).
  // The engine's trust comes from the signed manifest, so the flag is
  // cleared from dir, its folders, and its files, and only ever on a tree
  // verifyTree has just accepted. Throws when a flag can't be cleared.
  async clearQuarantine(dir) {
    const clear = async (file, rel) => {
      if (file.isSymlink()) {
        fail("files", `${rel} is a link`);
      }
      try {
        if (await IOUtils.hasMacXAttr(file.path, QUARANTINE)) {
          await IOUtils.delMacXAttr(file.path, QUARANTINE);
        }
      } catch (e) {
        fail("files", `${rel || "the engine folder"} couldn't be unquarantined: ${e.message}`);
      }
      if (file.isDirectory()) {
        for (const child of file.directoryEntries) {
          await clear(child, rel ? `${rel}/${child.leafName}` : child.leafName);
        }
      }
    };
    await clear(newFile(dir), "");
  },

  async readCurrent() {
    try {
      return await IOUtils.readJSON(PathUtils.join(this.root, CURRENT));
    } catch {
      return null;
    }
  },

  // The installed engine's manifest, after checking its signature and every
  // file. Null when nothing is installed; throws when something is wrong.
  async verifiedInstall() {
    const current = await this.readCurrent();
    if (!current) {
      return null;
    }
    const manifest = await this.verifyEnvelope(current.envelope);
    // The folder is named by the signed serial, never by current.json alone.
    const dir = PathUtils.join(this.root, String(manifest.serial));
    await this.verifyTree(dir, manifest);
    return { manifest, dir, frameworks: PathUtils.join(dir, "Frameworks") };
  },

  async isInstalled() {
    return !!(await this.readCurrent());
  },

  // ---- before CEF starts --------------------------------------------------------

  // Resolves {ok, reason?, error?, serial?}. reason "not-installed" means
  // the caller asks the user, then calls install(). Memoized per session
  // once it succeeds.
  ensureReady() {
    if (!this._ready) {
      this._ready = this._ensureReady().then(result => {
        if (!result.ok) {
          this._ready = null;
        }
        return result;
      });
    }
    return this._ready;
  },

  async _ensureReady() {
    const runtime = this.runtime;
    if (!runtime) {
      return { ok: false, reason: "unavailable" };
    }
    let installed = null;
    if (!runtime.started || !runtime.verifiedRuntimeDir) {
      try {
        installed = await this.verifiedInstall();
        if (installed) {
          await this.clearQuarantine(installed.dir);
        }
      } catch (e) {
        console.error("WhimsyChromiumEngine: the installed engine failed its check", e);
        return { ok: false, reason: "damaged", error: e };
      }
      if (installed) {
        if (!runtime.started) {
          runtime.useVerifiedRuntime(installed.frameworks);
          this.loadedSerial = installed.manifest.serial;
        }
      } else if (!Cu.isInAutomation) {
        return { ok: false, reason: "not-installed" };
      }
      // In automation with nothing installed, CEF loads the developer's
      // local distribution (nsWhimsyChromium.mm's RuntimeDir).
    }
    try {
      await this.prepareKeychain();
    } catch (e) {
      console.error("WhimsyChromiumEngine: keychain", e);
      return { ok: false, reason: "keychain", error: e };
    }
    if (installed || (await this.isInstalled())) {
      this.scheduleUpdates();
    }
    return { ok: true, serial: this.loadedSerial };
  },

  // W8: Gecko's secret first (OSKeyStore makes its 256-bit key if there's
  // none), then the shared item. Under test automation CEF uses the mock
  // keychain and nothing touches the login keychain.
  async prepareKeychain() {
    const runtime = this.runtime;
    if (!runtime || runtime.mockKeychain) {
      return { ok: true, action: "mock" };
    }
    // reauth=false: no OS authentication dialog, only the secret.
    await lazy.OSKeyStore.ensureLoggedIn(false);
    const result = JSON.parse(runtime.prepareKeychain(lazy.OSKeyStore.STORE_LABEL));
    if (!result.ok) {
      fail("keychain", result.error || "the keychain item couldn't be shared");
    }
    return result;
  },

  // ---- download and install -----------------------------------------------------

  async fetchEnvelope(channel = this.channel, signal = null) {
    let response;
    try {
      response = await fetch(checkURL(this.manifestURLFor(channel), "manifest"), {
        cache: "no-store",
        credentials: "omit",
        signal,
      });
    } catch (e) {
      if (signal?.aborted) {
        fail("cancelled", "the download was cancelled");
      }
      fail("network", `the manifest couldn't be fetched: ${e.message}`);
    }
    if (!response.ok) {
      fail("network", `the manifest couldn't be fetched (HTTP ${response.status})`);
    }
    const text = await response.text();
    if (text.length > MAX_MANIFEST_BYTES) {
      fail("manifest", "the manifest is too large");
    }
    try {
      return JSON.parse(text);
    } catch {
      return fail("manifest", "the manifest isn't JSON");
    }
  },

  // Whether a fetched manifest may replace what's installed: the current
  // channel, and a newer serial (or a channel switch). Older signed engines
  // are refused, as older signed MARs are.
  async _acceptable(manifest, channel) {
    if (manifest.channel != channel) {
      fail("manifest", `the manifest is for ${manifest.channel}, not ${channel}`);
    }
    const current = await this.readCurrent();
    if (!current) {
      return true;
    }
    let installed;
    try {
      installed = await this.verifyEnvelope(current.envelope);
    } catch {
      return true; // A damaged install is replaced.
    }
    if (manifest.serial < installed.serial && installed.channel == channel) {
      fail("rollback", `the engine ${manifest.serial} is older than the installed ${installed.serial}`);
    }
    if (manifest.serial == installed.serial && installed.channel == channel) {
      // Same engine: reinstall only when the files went bad.
      try {
        await this.verifyTree(PathUtils.join(this.root, String(installed.serial)), installed);
        return false;
      } catch {
        return true;
      }
    }
    return true;
  },

  // Downloads and installs the channel's engine. onProgress(received, total)
  // follows the archive download. Resolves {installed, serial, version}:
  // installed false when the newest is already here. The engine loads from
  // the next CEF start (this launch if CEF hasn't started yet).
  install({ onProgress = null, channel = this.channel } = {}) {
    if (!this._installing) {
      this._installing = this._install({ onProgress, channel }).finally(() => {
        this._installing = null;
        this._abort = null;
      });
    }
    return this._installing;
  },

  cancelInstall() {
    this._abort?.abort();
  },

  async _install({ onProgress, channel }) {
    this._abort = new AbortController();
    const signal = this._abort.signal;
    const envelope = await this.fetchEnvelope(channel, signal);
    const manifest = await this.verifyEnvelope(envelope);
    if (!(await this._acceptable(manifest, channel))) {
      return { installed: false, serial: manifest.serial, version: manifest.version };
    }
    await IOUtils.makeDirectory(this.root, { permissions: 0o700 });
    const staging = PathUtils.join(
      this.root,
      `.staging-${manifest.serial}-${Services.uuid.generateUUID().toString().slice(1, 9)}`
    );
    await IOUtils.makeDirectory(staging, { permissions: 0o700 });
    try {
      const archive = PathUtils.join(staging, "engine.tar.xz");
      await this._download(manifest.archive, archive, signal, onProgress);
      // Nothing is unpacked before the archive matches the signed hash.
      if ((await IOUtils.computeHexDigest(archive, "sha256")) != manifest.archive.sha256) {
        fail("archive", "the download doesn't match the manifest's SHA-256");
      }
      const unpacked = PathUtils.join(staging, "engine");
      await IOUtils.makeDirectory(unpacked, { permissions: 0o755 });
      await this._unpack(archive, unpacked);
      await IOUtils.remove(archive);
      await this.verifyTree(unpacked, manifest, { setModes: true });
      await this.clearQuarantine(unpacked);
      if (signal.aborted) {
        fail("cancelled", "the download was cancelled");
      }
      const dest = PathUtils.join(this.root, String(manifest.serial));
      if (manifest.serial === this.loadedSerial) {
        // CEF runs from it: never replace files under a running engine.
        fail("busy", "this engine is in use; it is replaced after a restart");
      }
      await IOUtils.remove(dest, { recursive: true, ignoreAbsent: true });
      await IOUtils.move(unpacked, dest);
      await IOUtils.writeJSON(
        PathUtils.join(this.root, CURRENT),
        { serial: manifest.serial, envelope, installedAt: Date.now() },
        { tmpPath: PathUtils.join(this.root, `${CURRENT}.tmp`) }
      );
      if (this.runtime?.started) {
        this.updatePending = true;
      }
      await this.prune(manifest.serial);
      return { installed: true, serial: manifest.serial, version: manifest.version };
    } finally {
      await IOUtils.remove(staging, { recursive: true, ignoreAbsent: true });
    }
  },

  async _download({ url, size }, path, signal, onProgress) {
    let response;
    try {
      response = await fetch(checkURL(url, "archive"), {
        cache: "no-store",
        credentials: "omit",
        signal,
      });
    } catch (e) {
      if (signal.aborted) {
        fail("cancelled", "the download was cancelled");
      }
      fail("network", `the engine couldn't be downloaded: ${e.message}`);
    }
    if (!response.ok || !response.body) {
      fail("network", `the engine couldn't be downloaded (HTTP ${response.status})`);
    }
    const reader = response.body.getReader();
    let received = 0;
    let pending = [];
    let pendingBytes = 0;
    let first = true;
    const flush = async () => {
      if (!pendingBytes) {
        return;
      }
      const buf = new Uint8Array(pendingBytes);
      let at = 0;
      for (const part of pending) {
        buf.set(part, at);
        at += part.length;
      }
      pending = [];
      pendingBytes = 0;
      await IOUtils.write(path, buf, { mode: first ? "create" : "append" });
      first = false;
    };
    try {
      for (;;) {
        let chunk;
        try {
          chunk = await reader.read();
        } catch (e) {
          if (signal.aborted) {
            fail("cancelled", "the download was cancelled");
          }
          fail("network", `the engine download stopped: ${e.message}`);
        }
        if (chunk.done) {
          break;
        }
        received += chunk.value.length;
        if (received > size) {
          fail("archive", "the download is larger than the manifest says");
        }
        pending.push(chunk.value);
        pendingBytes += chunk.value.length;
        if (pendingBytes >= WRITE_CHUNK) {
          await flush();
        }
        try {
          onProgress?.(received, size);
        } catch (e) {
          console.error(e);
        }
      }
      await flush();
    } finally {
      reader.releaseLock();
    }
    if (received != size) {
      fail("archive", "the download is smaller than the manifest says");
    }
  },

  // The archive's hash already matched the signed manifest, so this only
  // unpacks Whimsy's own archive; verifyTree then checks every file anyway.
  async _unpack(archive, dest) {
    const proc = await lazy.Subprocess.call({
      command: "/usr/bin/tar",
      arguments: [
        "-x",
        "-f",
        archive,
        "-C",
        dest,
        "--no-same-owner",
        "--no-xattrs",
        "--no-acls",
        "--no-fflags",
        "--no-mac-metadata",
      ],
      stderr: "pipe",
    });
    const errors = await proc.stderr.readString();
    const { exitCode } = await proc.wait();
    if (exitCode !== 0) {
      fail("archive", `the engine couldn't be unpacked: ${errors.trim().slice(0, 200)}`);
    }
  },

  // Keeps the current engine, the one CEF runs from this session, and the
  // newest older one (another running Whimsy may still use it).
  async prune(currentSerial) {
    let names;
    try {
      names = await IOUtils.getChildren(this.root);
    } catch {
      return;
    }
    const serials = names
      .map(p => PathUtils.filename(p))
      .filter(n => /^\d+$/.test(n))
      .map(Number)
      .sort((a, b) => b - a);
    const keep = new Set([currentSerial, this.loadedSerial]);
    const older = serials.find(s => s < currentSerial && s !== this.loadedSerial);
    if (older) {
      keep.add(older);
    }
    for (const serial of serials) {
      if (!keep.has(serial)) {
        await IOUtils.remove(PathUtils.join(this.root, String(serial)), {
          recursive: true,
          ignoreAbsent: true,
        }).catch(e => console.error("WhimsyChromiumEngine: prune", e));
      }
    }
    for (const name of names) {
      if (PathUtils.filename(name).startsWith(".staging-") && !this._installing) {
        await IOUtils.remove(name, { recursive: true, ignoreAbsent: true }).catch(() => {});
      }
    }
  },

  // Removes every installed engine (design U21). Refused while CEF runs
  // from one this session.
  async uninstall() {
    if (this.runtime?.started && this.loadedSerial !== null) {
      fail("busy", "Chromium is running; remove it after a restart");
    }
    await IOUtils.remove(this.root, { recursive: true, ignoreAbsent: true });
    this._ready = null;
  },

  // ---- engine-only updates --------------------------------------------------------

  // Installs a newer engine for the next launch. Never starts a first
  // download: only an installed engine is kept up to date.
  async checkForUpdate() {
    if (!(await this.isInstalled()) || this._installing) {
      return { installed: false };
    }
    try {
      return await this.install();
    } catch (e) {
      if (!(e instanceof EngineError && e.code == "rollback")) {
        console.error("WhimsyChromiumEngine: engine update", e);
      }
      return { installed: false, error: e };
    }
  },

  scheduleUpdates() {
    if (this._timerRegistered || Cu.isInAutomation) {
      return;
    }
    this._timerRegistered = true;
    try {
      Cc["@mozilla.org/updates/timer-manager;1"]
        .getService(Ci.nsIUpdateTimerManager)
        .registerTimer(UPDATE_TIMER, () => this.checkForUpdate(), UPDATE_INTERVAL_S);
    } catch (e) {
      console.error("WhimsyChromiumEngine: update timer", e);
    }
  },
};
