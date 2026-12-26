/* Any copyright is dedicated to the Public Domain.
   https://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

// W32 Chromium W2 (gate 11): Chromium makes no Google or other background
// calls. Browses local pages, submits a form, hits a certificate error and a
// DNS error, then reads the net log Chromium has written since it started
// (--log-net-log) and requires that every host in it is local. Also checks
// W1: every profile's request context is created and ready, with its
// privacy prefs set, once the first Chromium tab opens.

const { WhimsyEngineTabs } = ChromeUtils.importESModule(
  "resource:///modules/whimsy/WhimsyEngineTabs.sys.mjs"
);
const { WhimsyChromiumSpike } = ChromeUtils.importESModule(
  "resource:///modules/whimsy/WhimsyChromiumSpike.sys.mjs"
);
const { WhimsyProfiles } = ChromeUtils.importESModule(
  "resource:///modules/whimsy/WhimsyProfiles.sys.mjs"
);
const { WhimsyWebKit } = ChromeUtils.importESModule(
  "resource:///modules/whimsy/WhimsyWebKit.sys.mjs"
);

requestLongerTimeout(4);

const DNS_ERROR_HOST = "whimsy-netlog-unresolvable.invalid";
// Hosts the tests themselves use (this file's and the spike's).
const LOCAL_HOSTS = new Set([
  "127.0.0.1",
  "localhost",
  "::1",
  "[::1]",
  DNS_ERROR_HOST,
  "whimsy-spike-unresolvable.invalid",
]);
// Schemes that reach the network; anything else (chrome:, data:, about:)
// names no host.
const NETWORK_SCHEMES = new Set(["http:", "https:", "ws:", "wss:", "ftp:"]);

function svc() {
  return WhimsyChromiumSpike.service;
}

function spike() {
  return WhimsyChromiumSpike.spike;
}

function stats() {
  return JSON.parse(spike().statsJson());
}

function timeout(ms, value = "timeout") {
  // eslint-disable-next-line mozilla/no-arbitrary-setTimeout
  return new Promise(resolve => setTimeout(() => resolve(value), ms));
}

async function waitFor(fn, ms = 8000) {
  const end = ChromeUtils.now() + ms;
  while (ChromeUtils.now() < end) {
    let v = false;
    try {
      v = await fn();
    } catch {}
    if (v) {
      return v;
    }
    await timeout(50);
  }
  return false;
}

async function evalIn(tab, script, ms = 8000) {
  const state = WhimsyEngineTabs.stateOf(tab);
  if (!state) {
    return "no-state";
  }
  try {
    return await Promise.race([svc().evaluate(state.id, script), timeout(ms)]);
  } catch (e) {
    return `error: ${e.message || e}`;
  }
}

async function loadIn(tab, url, title, ms = 10000) {
  const state = WhimsyEngineTabs.stateOf(tab);
  svc().loadURL(state.id, url);
  if (title) {
    return waitFor(() => state.title == title && !state.loading, ms);
  }
  // No title to wait for: give the load time to start first.
  await timeout(300);
  return waitFor(() => !state.loading, ms);
}

// Every host the net log names, with how often. Bare hosts ("host":
// "127.0.0.1:443") and URLs both count; URLs of non-network schemes don't.
function netLogHosts(text) {
  const hosts = new Map();
  const re = /"(?:url|host|origin|hostname)"\s*:\s*"([^"]+)"/g;
  let m;
  while ((m = re.exec(text))) {
    const value = m[1];
    if (value == "null") {
      continue;
    }
    let host = value;
    if (/^[a-z][a-z0-9+.-]*:/i.test(value)) {
      let url = null;
      try {
        url = new URL(value);
      } catch {}
      if (!url || !NETWORK_SCHEMES.has(url.protocol)) {
        continue;
      }
      host = url.hostname;
    } else {
      try {
        host = new URL(`https://${value}`).hostname;
      } catch {}
    }
    hosts.set(host, (hosts.get(host) || 0) + 1);
  }
  return hosts;
}

// A plain local HTTP server: /page1 links to /page2, /login posts a form to
// /page2, /fr is a long French page (the translate ranker's cue).
function startLocalServer() {
  const srv = Cc["@mozilla.org/network/server-socket;1"].createInstance(
    Ci.nsIServerSocket
  );
  srv.init(-1, true, -1);
  const port = srv.port;
  const requests = [];
  const connections = [];
  const page = (title, nextPath) =>
    `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title></head><body><h1>${title}</h1><a id="next" href="http://127.0.0.1:${port}${nextPath}">Next</a></body></html>`;
  srv.asyncListen({
    onSocketAccepted(_socket, transport) {
      connections.push(transport);
      const input = transport
        .openInputStream(0, 0, 0)
        .QueryInterface(Ci.nsIAsyncInputStream);
      const output = transport.openOutputStream(0, 0, 0);
      const scriptable = Cc[
        "@mozilla.org/scriptableinputstream;1"
      ].createInstance(Ci.nsIScriptableInputStream);
      scriptable.init(input);
      let request = "";
      const read = () =>
        input.asyncWait(
          {
            onInputStreamReady() {
              try {
                const avail = scriptable.available();
                if (avail > 0) {
                  request += scriptable.read(avail);
                }
              } catch {
                return;
              }
              if (!request.includes("\r\n\r\n")) {
                read();
                return;
              }
              const first = request.split("\r\n")[0] || "";
              const path = /^[A-Z]+\s+(\S+)/.exec(first)?.[1] || "/page1";
              requests.push(first);
              let body;
              if (path.startsWith("/page2")) {
                body = page("Netlog Page Two", "/page1");
              } else if (path.startsWith("/login")) {
                body = `<!doctype html><html><head><meta charset="utf-8"><title>Netlog Login</title></head><body><form id="f" method="POST" action="/page2"><input id="u" name="username" autocomplete="username"><input id="p" name="password" type="password" autocomplete="current-password"><input id="cc" name="cc-number" autocomplete="cc-number"><input id="addr" name="street-address" autocomplete="street-address"><button id="s">Sign in</button></form></body></html>`;
              } else if (path.startsWith("/fr")) {
                body = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Netlog en français</title></head><body><p>${"Bonjour, ceci est une page entièrement rédigée en français pour vérifier que Chromium ne propose pas de traduction. ".repeat(
                  20
                )}</p></body></html>`;
              } else {
                body = page("Netlog Page One", "/page2");
              }
              const utf8 = String.fromCharCode(
                ...new TextEncoder().encode(body)
              );
              const head =
                "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\n" +
                `Content-Length: ${utf8.length}\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n`;
              try {
                output.write(head, head.length);
                output.write(utf8, utf8.length);
                output.close();
                input.close();
              } catch {}
            },
          },
          0,
          0,
          Services.tm.mainThread
        );
      read();
    },
    onStopListening() {},
  });
  return {
    requests,
    url: (path = "/page1") => `http://127.0.0.1:${port}${path}`,
    close() {
      for (const t of connections) {
        try {
          t.close(Cr.NS_OK);
        } catch {}
      }
      try {
        srv.close();
      } catch {}
    },
  };
}

// A TLS server on 127.0.0.1 with a certificate Chromium doesn't trust.
async function startUntrustedTLSServer() {
  const certDB = Cc["@mozilla.org/security/x509certdb;1"].getService(
    Ci.nsIX509CertDB
  );
  certDB.importPKCS12File(
    new FileUtils.File(getTestFilePath("whimsy_webkit_tls.p12")),
    "password"
  );
  const cert = (await certDB.getCerts()).find(
    c => c.commonName == "Test End-entity"
  );
  Assert.ok(cert, "The test server certificate is available");
  const srv = Cc["@mozilla.org/network/tls-server-socket;1"].createInstance(
    Ci.nsITLSServerSocket
  );
  srv.init(-1, true, -1);
  srv.serverCert = cert;
  srv.setSessionTickets(false);
  srv.setRequestClientCertificate(Ci.nsITLSServerSocket.REQUEST_NEVER);
  const transports = [];
  srv.asyncListen({
    onSocketAccepted(_socket, transport) {
      transports.push(transport);
    },
    onStopListening() {},
  });
  return {
    url: `https://127.0.0.1:${srv.port}/`,
    close() {
      for (const t of transports) {
        try {
          t.close(Cr.NS_OK);
        } catch {}
      }
      srv.close();
    },
  };
}

// The spike's own events (spike-cert, spike-permission, ...) aren't part of
// the seam: refuse them all, so the certificate error stays an error.
const gOrigOnNativeEvent = WhimsyEngineTabs._onNativeEvent;
const gSpikeEvents = [];
WhimsyEngineTabs._onNativeEvent = function (tab, id, type, data) {
  if (typeof type == "string" && type.startsWith("spike-")) {
    let parsed = {};
    try {
      parsed = JSON.parse(data);
    } catch {}
    gSpikeEvents.push(type);
    const reply =
      type == "spike-permission" ? { result: "deny" } : { allow: false };
    if (parsed.req !== undefined) {
      try {
        svc().respond(id, parsed.req, JSON.stringify(reply));
      } catch {}
    }
    return undefined;
  }
  return gOrigOnNativeEvent.call(this, tab, id, type, data);
};
registerCleanupFunction(() => {
  WhimsyEngineTabs._onNativeEvent = gOrigOnNativeEvent;
});

// Chromium copies the whole running app into the user's temporary files at
// every start (MacAppCodeSignClone) and left copies behind. Once the app is
// replaced, they hold on to the old version's disk space.
add_task(async function test_chromium_leaves_no_copy_of_the_app() {
  Assert.ok(spike(), "the Chromium engine service is in this build");
  const init = JSON.parse(spike().initializeForTesting());
  Assert.equal(init.state, "ready", `CEF started (${init.error || ""})`);
  const id = AppConstants.MOZ_MACBUNDLE_ID;
  const temp = Services.dirsvc.get("TmpD", Ci.nsIFile).path;
  // /private/var/folders/<..>/<..>/T, and the copies go in X next to it.
  const user = temp.match(/^(.*\/var\/folders\/[^/]+\/[^/]+)\//)?.[1];
  Assert.ok(user, `the user's temporary folder is known (${temp})`);
  const copies = PathUtils.join(user, "X", `${id}.code_sign_clone`);
  const started = Services.startup.getStartupInfo().process.getTime();
  const made = [];
  if (await IOUtils.exists(copies)) {
    for (const path of await IOUtils.getChildren(copies)) {
      if ((await IOUtils.stat(path)).lastModified >= started) {
        made.push(path);
      }
    }
  }
  Assert.deepEqual(made, [], "Chromium made no copy of the app");
});

add_task(async function test_chromium_makes_no_background_calls() {
  Assert.ok(spike(), "the Chromium engine service is in this build");
  const init = JSON.parse(spike().initializeForTesting());
  Assert.equal(init.state, "ready", `CEF started (${init.error || ""})`);
  if (init.state != "ready") {
    return;
  }
  const switches = (init.switches || stats().switches || []).join(" ");
  for (const flag of [
    "--disable-background-networking",
    "--disable-domain-reliability",
    "--disable-component-update",
  ]) {
    Assert.ok(switches.includes(flag), `Chromium got ${flag}`);
  }
  for (const feature of [
    "SearchEnginePreconnect2",
    "PreconnectToSearch",
    "NetworkTimeServiceQuerying",
    "TranslateRankerQuery",
    "AutofillServerCommunication",
  ]) {
    Assert.ok(
      new RegExp(`--disable-features=\\S*\\b${feature}\\b`).test(switches),
      `${feature} is in --disable-features`
    );
  }

  const server = startLocalServer();
  const tls = await startUntrustedTLSServer();
  const tab = await BrowserTestUtils.openNewForegroundTab(
    gBrowser,
    "about:blank"
  );
  try {
    const switched = await WhimsyChromiumSpike.switchTab(tab, "chromium", {
      url: server.url("/page1"),
    });
    Assert.ok(
      switched,
      `the tab switched to Chromium (${stats().lastCreateTabError || ""})`
    );
    const state = WhimsyEngineTabs.stateOf(tab);
    if (!state) {
      return;
    }
    Assert.ok(
      await waitFor(() => state.title == "Netlog Page One" && !state.loading),
      "Chromium loaded the first page"
    );

    // W1: every profile's request context was created with the first tab
    // and becomes ready.
    for (const { id } of WhimsyProfiles.list()) {
      const store = WhimsyWebKit.dataStoreIdForProfile(id);
      Assert.ok(
        await WhimsyChromiumSpike.whenContextReady(store, 15000),
        `profile ${id}'s request context is ready`
      );
    }

    // Browse: a link to a second page, then a French page.
    await evalIn(tab, "document.getElementById('next').click(), 'ok'");
    Assert.ok(
      await waitFor(() => state.title == "Netlog Page Two" && !state.loading),
      "followed a link to the second page"
    );
    Assert.ok(
      await loadIn(tab, server.url("/fr"), "Netlog en français"),
      "loaded a French page"
    );

    // A form submit with username, password, card, and address fields.
    Assert.ok(
      await loadIn(tab, server.url("/login"), "Netlog Login"),
      "loaded the form"
    );
    await evalIn(
      tab,
      "u.value='whimsy'; p.value='secret-password'; cc.value='4111111111111111'; addr.value='1 Infinite Loop'; f.requestSubmit(), 'ok'"
    );
    Assert.ok(
      await waitFor(() => state.title == "Netlog Page Two" && !state.loading),
      "the form posted to the second page"
    );
    Assert.ok(
      server.requests.some(r => r.startsWith("POST /page2")),
      "the server saw the form's POST"
    );

    // A certificate error, refused.
    await loadIn(tab, tls.url, null);
    // A DNS error.
    await loadIn(tab, `http://${DNS_ERROR_HOST}/`, null);
    // Give background work a moment, as a person reading the error would.
    await timeout(3000);

    // The net log streams as Chromium writes it: wait until it has caught
    // up with the DNS error, the last thing this test did.
    const path = stats().netLogPath;
    Assert.ok(path, "Chromium writes a net log");
    let text = "";
    await waitFor(async () => {
      try {
        text = await IOUtils.readUTF8(path);
      } catch {
        text = "";
      }
      return text.includes(DNS_ERROR_HOST);
    }, 20000);
    Assert.ok(
      text.includes(DNS_ERROR_HOST),
      `the net log (${text.length} bytes) reached the DNS error`
    );
    Assert.ok(
      text.includes("127.0.0.1"),
      "the net log has the local pages (it records page loads)"
    );

    const hosts = netLogHosts(text);
    const external = [...hosts.entries()].filter(([h]) => !LOCAL_HOSTS.has(h));
    info(`net log hosts: ${JSON.stringify(Object.fromEntries(hosts))}`);
    if (external.length) {
      ok(
        false,
        `Chromium called non-local hosts: ${JSON.stringify(external)} (net log ${path})`
      );
    } else {
      ok(true, `every host in the net log is local (${hosts.size} hosts)`);
    }

    // The privacy prefs behind those hosts are set in every context.
    const prefs = stats().privacyPrefs || {};
    Assert.ok(
      Object.keys(prefs).length > 0,
      "privacy prefs were applied to Chromium's contexts"
    );
    for (const [context, results] of Object.entries(prefs)) {
      for (const [name, result] of Object.entries(results)) {
        Assert.equal(result, "off", `${name} in context "${context}"`);
      }
    }
  } finally {
    BrowserTestUtils.removeTab(tab);
    server.close();
    tls.close();
  }
});
