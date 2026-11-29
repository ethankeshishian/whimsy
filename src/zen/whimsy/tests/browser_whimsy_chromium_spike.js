/* Any copyright is dedicated to the Public Domain.
   https://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

// W32 chromium-spike (throwaway lane, never merged to dev). Each task
// measures one of the Chromium design's gates and logs "GATE n: PASS|FAIL|
// UNKNOWN ..." with its measurements. Findings are todo()s, not failures:
// the point is evidence for ~/Repos/whimsy-handoff/chromium/spike.md.
//
// Environment:
//   WHIMSY_CHROMIUM_SOAK_MIN   allocator soak length in minutes (default 3;
//                              the gate asks for 30)
//   WHIMSY_CHROMIUM_RUNTIME    the runtime dir with the framework + helpers
//                              (default ~/Repos/whimsy-handoff/chromium/
//                              cef-dist/runtime)
//
// Gate 4 (CefShutdown at quit) is measured after this file ends: the quit
// path prints "WHIMSY-CEF: CefShutdown took N ms ..." to stderr and writes
// $TMPDIR/whimsy-cef-shutdown.json (and the finished net log to
// $TMPDIR/whimsy-cef-netlog.json).

const { WhimsyEngineTabs } = ChromeUtils.importESModule(
  "resource:///modules/whimsy/WhimsyEngineTabs.sys.mjs"
);
const { WhimsyChromiumSpike } = ChromeUtils.importESModule(
  "resource:///modules/whimsy/WhimsyChromiumSpike.sys.mjs"
);
const { PromptTestUtils } = ChromeUtils.importESModule(
  "resource://testing-common/PromptTestUtils.sys.mjs"
);

const SOAK_MIN = Math.max(
  0.5,
  parseFloat(Services.env.get("WHIMSY_CHROMIUM_SOAK_MIN") || "3") || 3
);
// The soak plus about ten minutes for everything else.
requestLongerTimeout(Math.ceil((SOAK_MIN * 60 + 600) / 45));

// ---------------------------------------------------------------------------
// Reporting.

const gResults = {};

function gate(n, verdict, message, data) {
  const line = `GATE ${n}: ${verdict} ${message}${
    data === undefined ? "" : " " + JSON.stringify(data)
  }`;
  info(line);
  dump(line + "\n");
  (gResults[n] ||= []).push({ verdict, message, data });
  if (verdict == "PASS") {
    Assert.ok(true, line);
  } else {
    todo(false, line);
  }
}

function measure(n, what, data) {
  const line = `GATE ${n}: MEASURE ${what} ${JSON.stringify(data)}`;
  info(line);
  dump(line + "\n");
}

function now() {
  return ChromeUtils.now();
}

function svc() {
  return WhimsyChromiumSpike.service;
}

function spike() {
  return WhimsyChromiumSpike.spike;
}

function stats() {
  return JSON.parse(spike().statsJson());
}

function events() {
  return JSON.parse(spike().recentEventsJson());
}

function windowsInfo() {
  return JSON.parse(spike().windowsJson());
}

function timeout(ms, value = "timeout") {
  // eslint-disable-next-line mozilla/no-arbitrary-setTimeout
  return new Promise(resolve => setTimeout(() => resolve(value), ms));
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

// ---------------------------------------------------------------------------
// Local servers (copied from browser_whimsy_webkit.js, plus /login and /fr).

function startLocalTestServer() {
  const srv = Cc["@mozilla.org/network/server-socket;1"].createInstance(
    Ci.nsIServerSocket
  );
  srv.init(-1, true, -1);
  const port = srv.port;
  const requests = [];

  const pageHtml = (title, heading, nextPath) => `<!doctype html>
<html>
<head><meta charset="utf-8"><title>${title}</title></head>
<body style="margin:0;padding:24px;font:16px -apple-system,sans-serif;background:#eef6ff;color:#0f172a;">
  <h1 id="heading">${heading}</h1>
  <button id="btn" style="width:160px;height:60px" onclick="window.__clicks=(window.__clicks||0)+1;document.getElementById('count').textContent=window.__clicks;">Click me</button>
  <span id="count">0</span>
  <a id="next-link" href="http://127.0.0.1:${port}${nextPath}">Next page</a>
</body>
</html>`;

  const connections = [];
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

      let requestData = "";
      const waitRead = () => {
        input.asyncWait(
          {
            onInputStreamReady() {
              try {
                const avail = scriptable.available();
                if (avail > 0) {
                  requestData += scriptable.read(avail);
                }
              } catch {
                return;
              }
              if (!requestData.includes("\r\n\r\n")) {
                waitRead();
                return;
              }
              const firstLine = requestData.split("\r\n")[0] || "";
              const match = /^[A-Z]+\s+(\S+)/.exec(firstLine);
              const path = match ? match[1] : "/page1";
              requests.push(path);

              let contentType = "text/html; charset=utf-8";
              let body = "";
              let status = "200 OK";
              let extraHeaders = "";
              if (path.startsWith("/page2")) {
                body = pageHtml("Spike Page Two", "Second Page", "/page1");
              } else if (path.startsWith("/solid/")) {
                const hex =
                  /^\/solid\/([0-9a-f]{6})/i.exec(path)?.[1] || "ffffff";
                body = `<!doctype html><html><head><meta charset="utf-8"><title>Solid ${hex}</title><meta name="color-scheme" content="light"></head><body style="margin:0;height:100vh;background:#${hex};"></body></html>`;
              } else if (path.startsWith("/auth")) {
                if (
                  /\r\nauthorization: basic d2hpbXN5OnNlY3JldA==\r\n/i.test(
                    requestData
                  )
                ) {
                  body = pageHtml("Auth OK", "Signed In", "/page1");
                } else {
                  status = "401 Unauthorized";
                  extraHeaders =
                    'WWW-Authenticate: Basic realm="Whimsy Test Realm"\r\n';
                  body = "<!doctype html><title>Denied</title>";
                }
              } else if (path.startsWith("/login")) {
                body = `<!doctype html><html><head><meta charset="utf-8"><title>Login</title></head><body><form id="f" method="POST" action="/page2"><input id="u" name="username" autocomplete="username"><input id="p" name="password" type="password" autocomplete="current-password"><input id="cc" name="cc-number" autocomplete="cc-number"><button id="s">Sign in</button></form></body></html>`;
              } else if (path.startsWith("/fr")) {
                body = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Page en français</title></head><body><p>${"Bonjour, ceci est une page entièrement rédigée en français pour vérifier que Chromium ne propose pas de traduction. ".repeat(
                  20
                )}</p></body></html>`;
              } else {
                body = pageHtml("Spike Page One", "First Page", "/page2");
              }
              const bytes = new TextEncoder().encode(body).length;
              const response =
                `HTTP/1.1 ${status}\r\n` +
                extraHeaders +
                `Content-Type: ${contentType}\r\n` +
                `Content-Length: ${bytes}\r\n` +
                `Cache-Control: no-store\r\n` +
                `Connection: close\r\n\r\n`;
              const utf8 = String.fromCharCode(
                ...new TextEncoder().encode(body)
              );
              try {
                output.write(response, response.length);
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
      };
      waitRead();
    },
    onStopListening() {},
  });

  return {
    port,
    requests,
    url(path = "/page1") {
      return `http://127.0.0.1:${port}${path}`;
    },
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

// A TLS server on 127.0.0.1 with a certificate neither engine trusts.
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
  const body =
    '<!doctype html><html><head><meta charset="utf-8"><title>Secure Page</title></head><body><h1 id="heading">Secure</h1></body></html>';
  srv.asyncListen({
    onSocketAccepted(_socket, transport) {
      transports.push(transport);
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
              const response =
                "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\n" +
                `Content-Length: ${body.length}\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n` +
                body;
              try {
                output.write(response, response.length);
                output.close();
                input.close();
              } catch {}
            },
          },
          0,
          0,
          Services.tm.mainThread
        );
      transport.securityCallbacks
        .getInterface(Ci.nsITLSServerConnectionInfo)
        .setSecurityObserver({ onHandshakeDone: () => read() });
    },
    onStopListening() {},
  });
  return {
    cert,
    port: srv.port,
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

// ---------------------------------------------------------------------------
// The spike's own events (spike-cert, spike-permission, spike-media) aren't
// part of the seam, so the test answers them. Anything nobody answers is
// refused, so no request is left hanging.

const gSpikeEvents = [];
let gSpikeResponder = null;
const gOrigOnNativeEvent = WhimsyEngineTabs._onNativeEvent;
WhimsyEngineTabs._onNativeEvent = function (tab, id, type, data) {
  if (typeof type == "string" && type.startsWith("spike-")) {
    let parsed = {};
    try {
      parsed = JSON.parse(data);
    } catch {}
    const entry = { tab, id, type, data: parsed, t: now() };
    gSpikeEvents.push(entry);
    // A responder returns undefined to answer later itself, or the answer
    // (null for a refusal). Without one, everything is refused.
    let answer = null;
    try {
      if (gSpikeResponder) {
        answer = gSpikeResponder(entry);
      }
    } catch (e) {
      info(`spike responder threw: ${e}`);
    }
    if (answer !== undefined) {
      const reply =
        answer ||
        (type == "spike-permission" ? { result: "deny" } : { allow: false });
      try {
        svc().respond(id, parsed.req, JSON.stringify(reply));
      } catch {}
    }
    return undefined;
  }
  return gOrigOnNativeEvent.call(this, tab, id, type, data);
};

let gServer = null;
let gReady = false;
let gInitError = "";

registerCleanupFunction(() => {
  WhimsyEngineTabs._onNativeEvent = gOrigOnNativeEvent;
  gServer?.close();
});

function spike_task(fn) {
  const wrapped = async () => {
    const tabsBefore = new Set(gBrowser.tabs);
    const selectedBefore = gBrowser.selectedTab;
    gSpikeResponder = null;
    try {
      if (!gReady && fn.name != "test_gate_init") {
        todo(false, `${fn.name}: skipped, Chromium didn't start: ${gInitError}`);
        return;
      }
      await fn();
    } catch (e) {
      const line = `${fn.name}: threw ${e}\n${e?.stack || ""}`;
      dump(`GATE ERROR ${line}\n`);
      ok(false, line);
    } finally {
      gSpikeResponder = null;
      if (tabsBefore.has(selectedBefore) && selectedBefore.isConnected) {
        gBrowser.selectedTab = selectedBefore;
      }
      for (const tab of [...gBrowser.tabs]) {
        if (!tabsBefore.has(tab)) {
          BrowserTestUtils.removeTab(tab);
        }
      }
      for (const group of [
        "cert",
        "loaderror",
        "jsdialog",
        "permission",
        "media",
        "auth",
      ]) {
        try {
          spike()?.setHandlerEnabled(group, true);
        } catch {}
      }
    }
  };
  Object.defineProperty(wrapped, "name", { value: fn.name });
  add_task(wrapped);
}

async function openChromiumTab(path = "/page1", title = "Spike Page One") {
  const tab = await BrowserTestUtils.openNewForegroundTab(
    gBrowser,
    "about:blank"
  );
  const url = path.includes("://") ? path : gServer.url(path);
  const ok = await WhimsyChromiumSpike.switchTab(tab, "chromium", { url });
  let why = "";
  if (!ok) {
    const s = stats();
    why = ` (${JSON.stringify({
      lastCreateTabError: s.lastCreateTabError || "",
      contextReadyMs: s.contextReadyMs || {},
    })})`;
  }
  Assert.ok(ok, `The tab switched to Chromium for ${url}${why}`);
  const state = WhimsyEngineTabs.stateOf(tab);
  if (!state) {
    throw new Error(`no Chromium tab state for ${url}${why}`);
  }
  if (title) {
    await TestUtils.waitForCondition(
      () => state.title == title && !state.loading,
      `Chromium loaded ${path}`,
      100,
      150
    );
  }
  WhimsyEngineTabs.syncLayout(window);
  return tab;
}

async function waitFor(fn, ms = 8000) {
  const end = now() + ms;
  while (now() < end) {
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

async function loadIn(tab, path, title, ms = 10000) {
  const state = WhimsyEngineTabs.stateOf(tab);
  const url = path.includes("://") ? path : gServer.url(path);
  svc().loadURL(state.id, url);
  if (title) {
    return waitFor(() => state.title == title && !state.loading, ms);
  }
  // No title to wait for: give the load time to start first.
  await timeout(300);
  return waitFor(() => !state.loading, ms);
}

async function pageInfo(tab) {
  const r = await evalIn(
    tab,
    "JSON.stringify({href: location.href, title: document.title, text: (document.body && document.body.innerText || '').slice(0, 300)})",
    4000
  );
  try {
    return JSON.parse(r);
  } catch {
    return { raw: r };
  }
}

function nativeMouse(type, screenX, screenY) {
  return new Promise(resolve =>
    EventUtils.synthesizeNativeMouseEvent(
      {
        type,
        screenX,
        screenY,
        win: window,
        elementOnWidget: document.documentElement,
      },
      resolve
    )
  );
}

async function nativeClickClient(x, y) {
  const sx = window.mozInnerScreenX + x;
  const sy = window.mozInnerScreenY + y;
  await nativeMouse("mousemove", sx, sy);
  await nativeMouse("mousedown", sx, sy);
  await nativeMouse("mouseup", sx, sy);
}

// The client (CSS px) centre of an element in a Chromium page.
async function chromiumElementCenter(tab, selector) {
  const state = WhimsyEngineTabs.stateOf(tab);
  const r = JSON.parse(
    await evalIn(
      tab,
      `JSON.stringify((r => ({x: r.left + r.width / 2, y: r.top + r.height / 2}))(document.querySelector(${JSON.stringify(
        selector
      )}).getBoundingClientRect()))`
    )
  );
  const b = state.browser.getBoundingClientRect();
  return { x: b.left + r.x, y: b.top + r.y };
}

function sample(rect) {
  try {
    return JSON.parse(
      svc().sampleWindowColor(window, rect.x, rect.y, rect.width, rect.height)
    );
  } catch (e) {
    return { error: String(e) };
  }
}

function helperSummary(list) {
  const byType = {};
  let mb = 0;
  for (const h of list || []) {
    const key = h.type + (h.subType ? `:${h.subType}` : "");
    byType[key] = (byType[key] || 0) + 1;
    mb += Math.max(0, h.footprintMB || 0);
  }
  return { count: (list || []).length, byType, footprintMB: Math.round(mb) };
}

// ---------------------------------------------------------------------------
// Start (gates 2, 3, and the baseline for 1).

spike_task(async function test_gate_init() {
  gServer = startLocalTestServer();
  if (!spike()) {
    gInitError = "no nsIWhimsyChromiumSpike service (build without chromium/)";
    gate(0, "FAIL", gInitError);
    return;
  }
  const t0 = now();
  const s = JSON.parse(spike().initializeForTesting());
  const ms = now() - t0;
  measure(0, "init", {
    state: s.state,
    error: s.error || "",
    wallMs: Math.round(ms),
    dlopenMs: s.dlopenMs,
    initializeMs: s.initializeMs,
    readyMs: s.readyMs,
    contextInitialized: s.contextInitialized,
    apiHash: s.apiHash,
    apiVersion: s.apiVersion,
    runtimeDir: s.runtimeDir,
    settings: s.settings,
    switches: s.switches,
  });
  gReady = s.state == "ready";
  gInitError = s.error || s.state;
  gate(
    0,
    gReady ? "PASS" : "FAIL",
    `CEF initialized in Whimsy's process (state ${s.state})`,
    { error: s.error || "" }
  );
  if (!gReady) {
    return;
  }

  // Gate 8 (part): the runtime style a tab really gets. The first tab also
  // waits for the profile's request context, which CEF creates
  // asynchronously.
  const tab = await openChromiumTab();
  measure(
    0,
    "request contexts ready (ms after creation)",
    stats().contextReadyMs
  );
  const state = WhimsyEngineTabs.stateOf(tab);
  const style = JSON.parse(spike().runtimeStyleInfo(state.id));
  gate(
    8,
    style.actual == "alloy" ? "PASS" : "FAIL",
    `GetRuntimeStyle with parent_view: requested ${style.requested}, actual ${style.actual}`,
    style
  );

  // Gate 2: NSApplication adopts CrAppProtocol / CrAppControlProtocol, and
  // Chromium's isHandlingSendEvent sees real events.
  const before = stats().crApp;
  const center = await chromiumElementCenter(tab, "#btn");
  await nativeClickClient(center.x, center.y);
  const clicks = await waitFor(async () => {
    const c = await evalIn(tab, "String(window.__clicks || 0)");
    return c != "0" && c;
  }, 4000);
  const after = stats().crApp;
  measure(2, "crApp", { before, after, clicks });
  const conforms =
    after.conforms_beforeDlopen &&
    after.conforms_afterDlopen &&
    after.conforms_afterInitialize &&
    after.conformsNow;
  gate(
    2,
    conforms ? "PASS" : "FAIL",
    `${after.appClass} conforms to CrAppControlProtocol before dlopen/after dlopen/after init/now: ${after.conforms_beforeDlopen}/${after.conforms_afterDlopen}/${after.conforms_afterInitialize}/${after.conformsNow}`
  );
  gate(
    2,
    after.sendEventCalls > before.sendEventCalls && after.isHandlingQueries > 0
      ? "PASS"
      : "FAIL",
    `sendEvent: swizzle ran ${after.sendEventCalls} times, Chromium asked isHandlingSendEvent ${after.isHandlingQueries} times; a native click reached the page: ${!!clicks}`
  );
  gate(
    5,
    clicks ? "PASS" : "FAIL",
    `a native click on the page's button through Gecko's ChildView hole reached Chromium (__clicks=${clicks || 0})`
  );

  // Gate 3: the external message pump.
  const p = stats().pump;
  measure(3, "pump after first page", p);
  gate(
    3,
    p.scheduleCalls > 0 && p.workCalls > 0 && p.reentrySkips == 0
      ? "PASS"
      : "FAIL",
    `OnScheduleMessagePumpWork ${p.scheduleCalls} calls (${p.scheduleOffMain} off the main thread, ${p.scheduleImmediate} immediate); CefDoMessageLoopWork ${p.workCalls} calls, max ${Math.round(
      p.workMaxMs
    )} ms; re-entries skipped ${p.reentrySkips}`
  );
});

// ---------------------------------------------------------------------------
// Gate 3: a nested Gecko event loop from inside a CEF callback.

spike_task(async function test_gate3_nested_loop() {
  const tab = await openChromiumTab();
  const before = stats().pump;
  spike().armNestedLoop(600);
  const t0 = now();
  const r = await evalIn(tab, "console.log('whimsy-spike-nest'), 'logged'");
  const nestWall = now() - t0;
  const after = stats().pump;
  const alive = await evalIn(tab, "String(6 * 7)");
  measure(3, "nested", { before, after, nestWall: Math.round(nestWall), r });
  gate(
    3,
    after.nestedRuns > before.nestedRuns && !after.inWork && alive == "42"
      ? "PASS"
      : "FAIL",
    `a 600 ms nested Gecko loop inside OnConsoleMessage ran (${after.nestedRuns - before.nestedRuns}); pump runnables skipped by the re-entry guard during it: ${after.reentrySkipsDuringNest - before.reentrySkipsDuringNest}; CEF still answers afterwards: ${alive}`
  );

  // Main-thread responsiveness while Chromium is busy: a Gecko timer's lag
  // while the page runs a 2 s busy loop in its renderer.
  const busy = evalIn(
    tab,
    "(() => { const e = Date.now() + 2000; while (Date.now() < e) {} return 'done'; })()",
    6000
  );
  let maxLag = 0;
  const end = now() + 2000;
  while (now() < end) {
    const t = now();
    await timeout(10);
    maxLag = Math.max(maxLag, now() - t - 10);
  }
  await busy;
  gate(
    3,
    maxLag < 100 ? "PASS" : "FAIL",
    `Gecko's main thread stays responsive while a Chromium renderer is busy: max 10 ms timer lag ${Math.round(
      maxLag
    )} ms`
  );
});

// ---------------------------------------------------------------------------
// Gate 7: one CefRequestContext per profile under one root_cache_path.

spike_task(async function test_gate7_contexts() {
  const a = JSON.parse(spike().contextInfo("whimsy-spike-a"));
  const b = JSON.parse(spike().contextInfo("whimsy-spike-b"));
  const a2 = JSON.parse(spike().contextInfo("whimsy-spike-a"));
  const eph = JSON.parse(spike().contextInfo(""));
  measure(7, "contexts", { a, b, a2, eph });
  gate(
    7,
    a.underRoot &&
      b.underRoot &&
      a.cachePath != b.cachePath &&
      a.cachePath == a2.cachePath &&
      !a.sameAsGlobal &&
      !b.sameAsGlobal
      ? "PASS"
      : "FAIL",
    `per-profile contexts: ${a.cachePath} and ${b.cachePath} under ${a.rootCachePath}; ephemeral cachePath "${eph.cachePath}"`
  );

  // Cookies stay in their context: the same origin in two profiles.
  const tabA = await BrowserTestUtils.openNewForegroundTab(
    gBrowser,
    "about:blank"
  );
  const tabB = await BrowserTestUtils.openNewForegroundTab(
    gBrowser,
    "about:blank"
  );
  const ids = new Map([
    [tabA, "whimsy-spike-a"],
    [tabB, "whimsy-spike-b"],
  ]);
  const orig = WhimsyChromiumSpike.dataStoreIdForTab;
  WhimsyChromiumSpike.dataStoreIdForTab = tab =>
    ids.get(tab) ?? orig.call(WhimsyChromiumSpike, tab);
  try {
    for (const tab of [tabA, tabB]) {
      gBrowser.selectedTab = tab;
      await WhimsyChromiumSpike.switchTab(tab, "chromium", {
        url: gServer.url("/page1"),
      });
    }
    await evalIn(tabA, "document.cookie = 'spike=a; max-age=600', 'set'");
    const inA = await evalIn(tabA, "document.cookie");
    const inB = await evalIn(tabB, "document.cookie");
    gate(
      7,
      inA.includes("spike=a") && !inB.includes("spike=a") ? "PASS" : "FAIL",
      `cookie isolation between profiles on one origin: A sees "${inA}", B sees "${inB}"`
    );
  } finally {
    WhimsyChromiumSpike.dataStoreIdForTab = orig;
  }
  const s = stats();
  const helpers = helperSummary(s.helpers);
  measure(7, "helpers with two profiles", helpers);
  gate(
    7,
    (helpers.byType.gpu_process || 0) <= 1 &&
      Object.keys(helpers.byType).filter(k => k.includes("network")).length <=
        1
      ? "PASS"
      : "FAIL",
    `one browser process (Whimsy) for every profile; helpers ${JSON.stringify(
      helpers.byType
    )}; contexts ${s.contexts?.length}`
  );
});

// ---------------------------------------------------------------------------
// Gate 8: the runtime style a "default" request gets with parent_view.

spike_task(async function test_gate8_runtime_style_default() {
  spike().requestedRuntimeStyle = "default";
  let tab;
  try {
    tab = await openChromiumTab("/page1", null);
  } finally {
    spike().requestedRuntimeStyle = "alloy";
  }
  const state = WhimsyEngineTabs.stateOf(tab);
  const style = JSON.parse(spike().runtimeStyleInfo(state.id));
  measure(8, "default request", style);
  gate(
    8,
    "PASS",
    `with parent_view, a "default" runtime style request resolves to ${style.actual} (the spike always asks for alloy explicitly)`
  );
});

// ---------------------------------------------------------------------------
// Gate 5: below-mode layering, corner clipping, exclusions, and clicks.

spike_task(async function test_gate5_layering() {
  const tab = await openChromiumTab("/solid/ff0000", "Solid ff0000");
  const state = WhimsyEngineTabs.stateOf(tab);
  WhimsyEngineTabs.syncLayout(window);
  await timeout(300);
  const m = WhimsyEngineTabs.measureBrowserRect(window, state.browser);
  const host = JSON.parse(spike().hostViewInfo(state.id));
  measure(5, "host", { m, host });
  gate(
    5,
    host.belowChildView && host.windowHandleInHost && host.masksToBounds
      ? "PASS"
      : "FAIL",
    `CEF's view (${host.windowHandleClass}) sits in the host below Gecko's ChildView; host layer radius ${host.cornerRadius} (browser radius ${m.radius}), masksToBounds ${host.masksToBounds}, curve ${host.cornerCurve}`
  );

  // Pixels: the corner inside the radius isn't red, the centre is.
  const inset = 1;
  const corner = sample({ x: m.x + inset, y: m.y + inset, width: 2, height: 2 });
  const center = sample({
    x: m.x + m.width / 2 - 10,
    y: m.y + m.height / 2 - 10,
    width: 20,
    height: 20,
  });
  const edgeMid = sample({ x: m.x + m.width / 2, y: m.y + inset, width: 2, height: 2 });
  measure(5, "pixels", { corner, center, edgeMid });
  const red = c => c && c.r > 200 && c.g < 60 && c.b < 60;
  if (m.radius >= 4) {
    gate(
      5,
      red(center) && !red(corner) ? "PASS" : "FAIL",
      `the page is clipped to the ${m.radius}px radius: centre ${JSON.stringify(
        center
      )}, corner ${JSON.stringify(corner)}`
    );
  } else {
    gate(
      5,
      "UNKNOWN",
      `the browser has no corner radius in this window (${m.radius}); clipping not exercised`,
      { center, corner }
    );
  }

  // Exclusions: a Gecko toast over the page takes clicks, the page doesn't.
  await loadIn(tab, "/page1", "Spike Page One");
  const toast = document.createElementNS(
    "http://www.w3.org/1999/xhtml",
    "div"
  );
  toast.className = "whimsy-toast";
  toast.textContent = "Spike toast";
  const b = state.browser.getBoundingClientRect();
  Object.assign(toast.style, {
    position: "fixed",
    left: `${b.left + b.width / 2 - 100}px`,
    top: `${b.top + b.height / 2 - 30}px`,
    width: "200px",
    height: "60px",
    background: "rgb(30, 120, 30)",
    zIndex: "2147483647",
  });
  let toastClicks = 0;
  toast.addEventListener("mousedown", () => toastClicks++);
  document.documentElement.appendChild(toast);
  try {
    await timeout(100);
    WhimsyEngineTabs.syncLayout(window);
    await timeout(100);
    const tr = toast.getBoundingClientRect();
    const cx = tr.left + tr.width / 2;
    const cy = tr.top + tr.height / 2;
    const hitToast = svc().hitTestAt(state.id, cx, cy);
    const hitPage = svc().hitTestAt(state.id, b.left + 40, b.bottom - 40);
    const holes = JSON.parse(spike().hostViewInfo(state.id)).holes;
    await evalIn(tab, "window.__downs = 0; document.addEventListener('mousedown', () => window.__downs++), 'ok'");
    await nativeClickClient(cx, cy);
    await timeout(300);
    const pageDowns = await evalIn(tab, "String(window.__downs)");
    await nativeClickClient(b.left + 40, b.bottom - 40);
    await timeout(300);
    const pageDowns2 = await evalIn(tab, "String(window.__downs)");
    measure(5, "exclusion", { hitToast, hitPage, holes, toastClicks, pageDowns, pageDowns2 });
    gate(
      5,
      hitToast == "gecko" && hitPage == "chromium" ? "PASS" : "FAIL",
      `exclusion rects: hit test over the Gecko toast = ${hitToast}, over the page = ${hitPage} (${holes} exclusions)`
    );
    gate(
      5,
      toastClicks >= 1 && pageDowns == "0" && pageDowns2 == "1" ? "PASS" : "FAIL",
      `native clicks: the toast got ${toastClicks} mousedowns and the page ${pageDowns}; a click beside it reached the page (${pageDowns2})`
    );
  } finally {
    toast.remove();
    WhimsyEngineTabs.syncLayout(window);
  }

  // A real Gecko XUL panel (the app menu) over the page.
  const panelShown = BrowserTestUtils.waitForEvent(
    PanelUI.panel,
    "popupshown"
  );
  PanelUI.show();
  await panelShown;
  try {
    WhimsyEngineTabs.syncLayout(window);
    const ex = WhimsyEngineTabs.collectOverlayExclusions(window);
    const pr = PanelUI.panel.getOuterScreenRect();
    const px = pr.left - window.mozInnerScreenX + pr.width / 2;
    const py = pr.top - window.mozInnerScreenY + Math.min(40, pr.height / 2);
    const hit = svc().hitTestAt(state.id, px, py);
    measure(5, "app menu", { ex, pr: [pr.left, pr.top, pr.width, pr.height], hit });
    gate(
      5,
      ex.length > 0 && hit != "chromium" ? "PASS" : "FAIL",
      `an open Gecko panel is in the exclusions (${ex.length}) and its area hit-tests as ${hit} (panels are their own NSWindow)`
    );
  } finally {
    const hidden = BrowserTestUtils.waitForEvent(PanelUI.panel, "popuphidden");
    PanelUI.hide();
    await hidden;
  }
});

// ---------------------------------------------------------------------------
// Gate 9: certificate and network errors.

spike_task(async function test_gate9_errors() {
  const tls = await startUntrustedTLSServer();
  const badHost = "http://whimsy-spike-unresolvable.invalid/";
  try {
    // Without handlers: what Alloy itself shows.
    spike().setHandlerEnabled("cert", false);
    spike().setHandlerEnabled("loaderror", false);
    const tab = await openChromiumTab();
    const state = WhimsyEngineTabs.stateOf(tab);
    spike().clearRecentEvents();
    await loadIn(tab, tls.url, null, 10000);
    await timeout(500);
    const certPage = await pageInfo(tab);
    const certEvents = events().filter(e => e.id == state.id);
    measure(9, "no handler, untrusted cert", { certPage, certEvents, geckoPage: state.geckoPage || "" });
    gate(
      9,
      "PASS",
      `no handler, untrusted certificate: Alloy shows ${certPage.href || certPage.raw} "${certPage.title || ""}" text "${(certPage.text || "").slice(0, 120)}"`
    );

    spike().clearRecentEvents();
    await loadIn(tab, badHost, null, 15000);
    await timeout(500);
    const dnsPage = await pageInfo(tab);
    measure(9, "no handler, unresolvable host", { dnsPage, events: events().filter(e => e.id == state.id) });
    gate(
      9,
      "PASS",
      `no handler, unresolvable host: Alloy shows ${dnsPage.href || dnsPage.raw} "${dnsPage.title || ""}" text "${(dnsPage.text || "").slice(0, 120)}"`
    );

    // With handlers: OnCertificateError reaches Whimsy, and the refused
    // load's OnLoadError puts Gecko's certificate error page in the tab.
    spike().setHandlerEnabled("cert", true);
    spike().setHandlerEnabled("loaderror", true);
    await loadIn(tab, "/page1", "Spike Page One");
    gSpikeResponder = () => null; // refuse
    const certStart = gSpikeEvents.length;
    svc().loadURL(state.id, tls.url);
    const certEvent = await waitFor(
      () => gSpikeEvents.slice(certStart).find(e => e.type == "spike-cert"),
      10000
    );
    const entered = await waitFor(
      () =>
        state.geckoPage == "certerror" &&
        state.browser.documentURI?.spec.startsWith("about:certerror"),
      10000
    );
    const netErr = events().filter(e => e.id == state.id && e.type == "neterror");
    measure(9, "handler, untrusted cert", {
      certEvent: certEvent?.data,
      netErr,
      geckoPage: state.geckoPage || "",
      docURI: state.browser.documentURI?.spec,
    });
    gate(
      9,
      certEvent && entered ? "PASS" : "FAIL",
      `OnCertificateError reached Whimsy (code ${certEvent?.data?.code}) and the tab shows Gecko's certificate error page: ${entered ? state.browser.documentURI.spec.slice(0, 60) : "no"}`
    );

    // Unresolvable host with OnLoadError: the event arrives with the code,
    // and Whimsy can replace the frame with its own page.
    const tab2 = await openChromiumTab();
    const state2 = WhimsyEngineTabs.stateOf(tab2);
    spike().clearRecentEvents();
    svc().loadURL(state2.id, badHost);
    const ne = await waitFor(
      () => events().find(e => e.id == state2.id && e.type == "neterror"),
      15000
    );
    let shown = false;
    if (ne) {
      svc().loadHTML(
        state2.id,
        "<!doctype html><title>Whimsy Net Error</title><h1>Hmm. We can't find that site.</h1>",
        badHost
      );
      shown = await waitFor(() => state2.title == "Whimsy Net Error", 5000);
    }
    measure(9, "handler, unresolvable host", { ne, shown });
    gate(
      9,
      ne && JSON.parse(ne.data).code == -105 && shown ? "PASS" : "FAIL",
      `OnLoadError for an unresolvable host: ${ne ? ne.data : "none"}; Whimsy's page replaced Alloy's: ${!!shown}`
    );
  } finally {
    tls.close();
  }
});

// ---------------------------------------------------------------------------
// Gate 10: prompts, permissions, and HTTP auth.

const GEO = 1 << 8;
const NOTIF = 1 << 15;

const GEO_SCRIPT = `new Promise(r => { try { navigator.geolocation.getCurrentPosition(() => r('position'), e => r('error ' + e.code + ' ' + e.message), {timeout: 4000}); } catch (x) { r('throw ' + x); } setTimeout(() => r('no answer in 5 s'), 5000); })`;
const NOTIF_SCRIPT = `(typeof Notification == 'undefined') ? 'Notification undefined' : Promise.race([Notification.requestPermission(), new Promise(r => setTimeout(() => r('no answer in 5 s'), 5000))])`;
const CAM_SCRIPT = `(!navigator.mediaDevices) ? 'no mediaDevices' : Promise.race([navigator.mediaDevices.getUserMedia({video: true}).then(s => { s.getTracks().forEach(t => t.stop()); return 'stream'; }, e => 'rejected ' + e.name), new Promise(r => setTimeout(() => r('no answer in 5 s'), 5000))])`;

spike_task(async function test_gate10_no_handlers() {
  const tab = await openChromiumTab();
  for (const g of ["jsdialog", "permission", "media"]) {
    spike().setHandlerEnabled(g, false);
  }
  const before = windowsInfo().windows.length;
  const geo = await evalIn(tab, GEO_SCRIPT, 8000);
  const notif = await evalIn(tab, NOTIF_SCRIPT, 8000);
  const cam = await evalIn(tab, CAM_SCRIPT, 8000);
  const winsAfter = windowsInfo();
  measure(10, "no handlers", { geo, notif, cam, windowsBefore: before, windowsAfter: winsAfter.windows.length });
  gate(
    10,
    "PASS",
    `no permission handlers: geolocation -> "${geo}", notifications -> "${notif}", camera -> "${cam}"; native windows ${before} -> ${winsAfter.windows.length}`
  );

  // alert() with no JS dialog handler: Alloy's own dialog.
  spike().armAlertAutoDismiss(10000);
  const t0 = now();
  const r = await evalIn(tab, "alert('Spike alert from Chromium'), 'returned'", 12000);
  const ms = now() - t0;
  const log = stats().alertLog;
  measure(10, "native alert", { r, ms: Math.round(ms), log });
  const seen = log.find(a => (a.texts || []).join(" ").includes("Spike alert"));
  gate(
    10,
    seen ? "PASS" : "FAIL",
    `no JS dialog handler: alert() shows a native ${seen ? `${seen.class} (sheet ${seen.sheet}, modal ${seen.isModalWindow || seen.modalSession}, buttons ${JSON.stringify(seen.buttons)})` : "nothing that was found"}; returned "${r}" after ${Math.round(ms)} ms`
  );
});

spike_task(async function test_gate10_handlers() {
  const tab = await openChromiumTab();
  const state = WhimsyEngineTabs.stateOf(tab);
  const browser = tab.linkedBrowser;
  const modalType = Services.prompt.MODAL_TYPE_TAB;

  // alert/confirm/prompt through the seam's Gecko tab prompts, anchored
  // over the page in below mode.
  let result = evalIn(tab, "alert('Hello from Chromium'), 'done'", 15000);
  let dialog = await PromptTestUtils.waitForPrompt(browser, { modalType, promptType: "alert" });
  // This prompt's own box (the frame its window is in), once it has opened
  // and finished its fade-in: the hit test measures where it stays.
  const promptWin = dialog.ui.button0.documentGlobal;
  const dlgFrame = promptWin.browsingContext.embedderElement;
  const dlgBox = dlgFrame?.closest(".dialogBox");
  const dlgOverlay = dlgFrame?.closest(".dialogOverlay");
  Assert.ok(dlgBox && dlgOverlay, "the alert's tab prompt box is in the window");
  await TestUtils.waitForCondition(() => {
    const b = dlgBox.getBoundingClientRect();
    return (
      b.width > 1 &&
      b.height > 1 &&
      dlgOverlay.getAttribute("topmost") == "true" &&
      getComputedStyle(dlgBox).visibility != "hidden"
    );
  }, "the alert's tab prompt is shown");
  await Promise.all(dlgBox.getAnimations({ subtree: true }).map(a => a.finished.catch(() => {})));
  WhimsyEngineTabs.syncLayout(window);
  const ex = WhimsyEngineTabs.collectOverlayExclusions(window);
  const r = dlgBox.getBoundingClientRect();
  const hit = svc().hitTestAt(state.id, r.left + r.width / 2, r.top + r.height / 2);
  // The rest of the page stays modal while the prompt is up: a point on the
  // page below the box goes to Gecko's overlay too.
  const page = state.browser.getBoundingClientRect();
  const belowY = Math.min(r.bottom + 40, page.bottom - 10);
  const hitBelow = svc().hitTestAt(state.id, page.left + page.width / 2, belowY);
  measure(10, "alert prompt", {
    text: dialog.args.text,
    title: dialog.args.title,
    box: [r.left, r.top, r.width, r.height].map(Math.round),
    ex,
    hit,
    hitBelow,
  });
  Assert.equal(hit, "gecko", "the middle of the alert's tab prompt hit-tests as Gecko, not the page");
  Assert.equal(hitBelow, "gecko", "the page around the alert's tab prompt stays modal (hit-tests as Gecko)");
  await PromptTestUtils.handlePrompt(dialog);
  const alertReturned = await result;
  gate(
    10,
    dialog.args.text == "Hello from Chromium" && hit == "gecko" && alertReturned == "done"
      ? "PASS"
      : "FAIL",
    `with OnJSDialog: alert() uses Gecko's tab prompt over the page (hit test ${hit}, ${ex.length} exclusions); returned "${alertReturned}"`
  );
  result = evalIn(tab, "JSON.stringify(confirm('Sure?'))", 15000);
  await PromptTestUtils.handleNextPrompt(browser, { modalType, promptType: "confirm" }, { buttonNumClick: 1 });
  const conf = await result;
  result = evalIn(tab, "JSON.stringify(prompt('Name?', 'default'))", 15000);
  dialog = await PromptTestUtils.waitForPrompt(browser, { modalType, promptType: "prompt" });
  await PromptTestUtils.handlePrompt(dialog, { loginInput: "Whimsy" });
  const prm = await result;
  gate(
    10,
    conf == "false" && prm == '"Whimsy"' ? "PASS" : "FAIL",
    `confirm() Cancel -> ${conf}, prompt() -> ${prm}`
  );

  // Permission prompts reach OnShowPermissionPrompt; Gecko's doorhanger
  // anchors to the tab in below mode while CEF waits.
  let panelInfo = null;
  gSpikeResponder = entry => {
    if (entry.type != "spike-permission") {
      return null;
    }
    // Answered once the doorhanger has been looked at.
    return undefined;
  };
  const permStart = gSpikeEvents.length;
  const geoP = evalIn(tab, GEO_SCRIPT.replace("5000)", "15000)"), 20000);
  const permEvent = await waitFor(
    () => gSpikeEvents.slice(permStart).find(e => e.type == "spike-permission"),
    8000
  );
  if (permEvent) {
    const shown = BrowserTestUtils.waitForEvent(PopupNotifications.panel, "popupshown");
    PopupNotifications.show(
      browser,
      "whimsy-chromium-spike-geo",
      `${permEvent.data.origin} wants your location`,
      "geo-notification-icon",
      { label: "Allow", accessKey: "A", callback() {} },
      [{ label: "Block", accessKey: "B", callback() {} }]
    );
    await Promise.race([shown, timeout(5000)]);
    WhimsyEngineTabs.syncLayout(window);
    const pr = PopupNotifications.panel.getOuterScreenRect();
    const px = pr.left - window.mozInnerScreenX + pr.width / 2;
    const py = pr.top - window.mozInnerScreenY + pr.height / 2;
    panelInfo = {
      state: PopupNotifications.panel.state,
      anchor: PopupNotifications.panel.anchorNode?.id || "",
      rect: [pr.left, pr.top, pr.width, pr.height],
      hit: svc().hitTestAt(state.id, px, py),
      exclusions: WhimsyEngineTabs.collectOverlayExclusions(window).length,
    };
    PopupNotifications.getNotification("whimsy-chromium-spike-geo", browser)?.remove();
    svc().respond(state.id, permEvent.data.req, JSON.stringify({ result: "deny" }));
  }
  const geoResult = await geoP;
  measure(10, "permission handler", { permEvent: permEvent?.data, panelInfo, geoResult });
  gate(
    10,
    permEvent && (permEvent.data.requested & GEO) && panelInfo?.state == "open"
      ? "PASS"
      : "FAIL",
    `geolocation reached OnShowPermissionPrompt (requested ${permEvent?.data?.requested}); a Gecko doorhanger anchored on "${panelInfo?.anchor}" opened (${panelInfo?.state}, hit test ${panelInfo?.hit}); deny -> "${geoResult}"`
  );

  gSpikeResponder = () => null;
  const nStart = gSpikeEvents.length;
  const notif = await evalIn(tab, NOTIF_SCRIPT, 8000);
  const nEvent = gSpikeEvents.slice(nStart).find(e => e.type == "spike-permission");
  gate(
    10,
    nEvent && (nEvent.data.requested & NOTIF) ? "PASS" : "UNKNOWN",
    `notifications: ${nEvent ? `reached OnShowPermissionPrompt (requested ${nEvent.data.requested})` : "no prompt (the Notifications feature is disabled by the hardening switches)"}; page got "${notif}"`
  );

  const mStart = gSpikeEvents.length;
  const cam = await evalIn(tab, CAM_SCRIPT, 8000);
  const mEvent = gSpikeEvents.slice(mStart).find(e => e.type == "spike-media");
  gate(
    10,
    mEvent ? "PASS" : "FAIL",
    `camera: ${mEvent ? `reached OnRequestMediaAccessPermission (requested ${mEvent.data.requested}, origin ${mEvent.data.origin})` : "no media request"}; refused -> "${cam}"`
  );
});

spike_task(async function test_gate10_http_auth() {
  // No handler first: what Alloy does on a 401.
  spike().setHandlerEnabled("auth", false);
  const tab = await openChromiumTab();
  const state = WhimsyEngineTabs.stateOf(tab);
  const calls0 = stats().handlerCalls?.GetAuthCredentials || 0;
  await loadIn(tab, "/auth", null, 8000);
  await timeout(500);
  const noHandler = await pageInfo(tab);
  const windows0 = windowsInfo();
  gate(
    10,
    "PASS",
    `no auth handler: a Basic 401 shows "${noHandler.title || noHandler.raw}" (${windows0.windows.length} native windows, modal "${windows0.modalWindow}")`
  );
  spike().setHandlerEnabled("auth", true);
  await loadIn(tab, "/page1", "Spike Page One");

  const browser = tab.linkedBrowser;
  const modalType = Services.prefs.getIntPref(
    "prompts.modalType.httpAuth",
    Services.prompt.MODAL_TYPE_TAB
  );
  const prompted = PromptTestUtils.waitForPrompt(browser, {
    modalType,
    promptType: "promptUserAndPass",
  });
  svc().loadURL(state.id, gServer.url("/auth"));
  const dialog = await Promise.race([prompted, timeout(10000, null)]);
  const calls1 = stats().handlerCalls?.GetAuthCredentials || 0;
  if (dialog) {
    await PromptTestUtils.handlePrompt(dialog, {
      loginInput: "whimsy",
      passwordInput: "secret",
    });
  }
  const signedIn = await waitFor(() => state.title == "Auth OK" && !state.loading, 8000);
  measure(10, "auth", { calls0, calls1, text: dialog?.args?.text, signedIn });
  gate(
    10,
    calls1 > calls0 && dialog && signedIn ? "PASS" : "FAIL",
    `HTTP auth reached GetAuthCredentials (${calls1 - calls0} calls); Gecko's auth prompt showed and its credentials signed in: ${!!signedIn}`
  );
  try {
    PopupNotifications.getNotification("password", browser)?.remove();
  } catch {}
});

// ---------------------------------------------------------------------------
// Gate 11: no Chrome UI (sign-in, sync, translate, passwords, autofill,
// API-key infobar).

spike_task(async function test_gate11_no_chrome_ui() {
  const before = windowsInfo();
  const tab = await openChromiumTab("/login", "Login");
  const state = WhimsyEngineTabs.stateOf(tab);
  await evalIn(
    tab,
    "document.getElementById('u').value='whimsy'; document.getElementById('p').value='secret'; document.getElementById('cc').value='4111111111111111'; 'filled'"
  );
  await evalIn(tab, "document.getElementById('f').submit(), 'submitted'");
  await waitFor(() => state.title == "Spike Page Two" && !state.loading, 8000);
  await timeout(1500);
  const afterLogin = windowsInfo();
  await loadIn(tab, "/fr", "Page en français");
  await timeout(2000);
  const afterFr = windowsInfo();
  const host = JSON.parse(spike().hostViewInfo(state.id));
  const tree = JSON.stringify(host.tree);
  const suspicious = /infobar|Infobar|Translate|Bubble|Passwords|Autofill|SignIn|Sync/.test(tree);
  const newWindows = afterFr.windows.filter(
    w =>
      w.visible &&
      !before.windows.some(b => b.class == w.class && b.title == w.title)
  );
  const chromeApis = await evalIn(
    tab,
    "JSON.stringify({chrome: typeof chrome, runtime: typeof (window.chrome && chrome.runtime), credentials: typeof navigator.credentials, paymentRequest: typeof PaymentRequest})"
  );
  measure(11, "ui", {
    windowsBefore: before.windows.length,
    afterLogin: afterLogin.windows.length,
    afterFr: afterFr.windows.length,
    newWindows,
    tree,
    chromeApis,
  });
  gate(
    11,
    !newWindows.length && !suspicious ? "PASS" : "FAIL",
    `after a login + card form submit and a French page: ${newWindows.length} new native windows ${JSON.stringify(newWindows.map(w => w.class))}; Chromium's view tree has no infobar/translate/password/sign-in views: ${!suspicious}; page APIs ${chromeApis}`
  );
});

// ---------------------------------------------------------------------------
// Gate 6: keychain.

spike_task(async function test_gate6_keychain() {
  const s = stats();
  const probe = JSON.parse(spike().keychainProbe(PathUtils.tempDir));
  measure(6, "probe", probe);
  measure(6, "settings", {
    switches: s.switches,
    service: s.settings?.keychain_service_name,
    account: s.settings?.keychain_account_name,
  });
  const mock = (s.switches || []).includes("--use-mock-keychain");
  gate(
    6,
    probe.searchListUnchanged ? "PASS" : "FAIL",
    `the probe used a throwaway keychain (search list unchanged: ${probe.searchListUnchanged}); the spike ran with --use-mock-keychain: ${mock}`
  );
  gate(
    6,
    "UNKNOWN",
    `sharing Gecko's item: Chromium's lookup (service "Whimsy Chromium Safe Storage") of Gecko's account-only item -> ${probe.chromiumLookupOfGeckoItem}; a shared service+account item -> Chromium ${probe.sharedChromiumLookup}, Gecko-style account-only ${probe.sharedGeckoAccountOnly}. Prompt count on a self-signed update needs a signed build with the real keychain (lane 3, owner's go); the ACL owner would be ${probe.processPath}`
  );
});

// ---------------------------------------------------------------------------
// Gate 1: allocator soak, 10 Chromium + 30 Gecko tabs.

spike_task(async function test_gate1_allocator_soak() {
  const mgr = Cc["@mozilla.org/memory-reporter-manager;1"].getService(
    Ci.nsIMemoryReporterManager
  );
  const s0 = stats();
  const zBefore = s0.zonesBeforeDlopen;
  const zInit = s0.zonesAfterInitialize;
  measure(1, "zones", {
    beforeDlopen: zBefore,
    afterDlopen: s0.zonesAfterDlopen,
    afterInitialize: zInit,
    now: s0.zonesNow,
  });

  const geckoTabs = [];
  for (let i = 0; i < 30; i++) {
    const t = BrowserTestUtils.addTab(gBrowser, gServer.url(`/page1?g=${i}`));
    geckoTabs.push(t);
  }
  await Promise.all(
    geckoTabs.map(t =>
      Promise.race([BrowserTestUtils.browserLoaded(t.linkedBrowser), timeout(20000)])
    )
  );
  const chromiumTabs = [];
  for (let i = 0; i < 10; i++) {
    chromiumTabs.push(await openChromiumTab(`/page1?c=${i}`));
  }

  const samples = [];
  const takeSample = label => {
    const s = stats();
    let resident = -1;
    let heap = -1;
    try {
      resident = mgr.resident / (1024 * 1024);
    } catch {}
    try {
      heap = mgr.heapAllocated / (1024 * 1024);
    } catch {}
    const h = helperSummary(s.helpers);
    const out = {
      label,
      t: Math.round((now() - start) / 1000),
      footprintMB: Math.round(s.footprintMB),
      geckoResidentMB: Math.round(resident),
      geckoHeapMB: Math.round(heap),
      helpers: h.count,
      helpersMB: h.footprintMB,
      defaultZone: s.zonesNow.defaultZone,
      defaultMalloc: s.zonesNow.defaultMalloc,
      freshMallocZone: s.zonesNow.freshMallocZone,
      firstZone: s.zonesNow.firstZone,
      freshMallocOwner: s.zonesNow.freshMallocOwner,
      systemMallocOwner: s.zonesNow.systemMallocOwner,
      zones: s.zonesNow.zones.length,
      tabs: s.tabs,
      workCalls: s.pump.workCalls,
    };
    samples.push(out);
    measure(1, "sample", out);
    return out;
  };

  const start = now();
  takeSample("start");
  const end = start + SOAK_MIN * 60 * 1000;
  let iter = 0;
  let lastSample = now();
  const crashesBefore = events().filter(e => e.type == "crashed").length;
  while (now() < end) {
    iter++;
    // Chromium: allocate and drop in every renderer; reload some; switch
    // the selected tab (setFrame / setVisible).
    await Promise.all(
      chromiumTabs.map(t =>
        evalIn(
          t,
          "(() => { let a = []; for (let i = 0; i < 2000; i++) a.push('x'.repeat(500) + i); const b = new Uint8Array(4 << 20); b.fill(iterSeed = (typeof iterSeed == 'number' ? iterSeed + 1 : 1)); return String(a.length + b[7]); })()",
          10000
        )
      )
    );
    const ct = chromiumTabs[iter % chromiumTabs.length];
    gBrowser.selectedTab = ct;
    if (iter % 3 == 0) {
      const st = WhimsyEngineTabs.stateOf(ct);
      svc().reload(st.id);
    }
    // Gecko: reload a few tabs and churn the parent heap.
    for (let k = 0; k < 3; k++) {
      const gt = geckoTabs[(iter * 3 + k) % geckoTabs.length];
      gBrowser.reloadTab(gt);
    }
    let junk = [];
    for (let i = 0; i < 20000; i++) {
      junk.push({ i, s: "y".repeat(64) });
    }
    junk = null;
    if (now() - lastSample > 30000) {
      lastSample = now();
      takeSample(`iter ${iter}`);
    }
    await timeout(1000);
  }
  for (const t of chromiumTabs) {
    await evalIn(t, "'idle'");
  }
  Cu.forceGC();
  await timeout(3000);
  const last = takeSample("end");
  const first = samples[0];
  const mid = samples[Math.floor(samples.length / 2)];
  const crashes = events().filter(e => e.type == "crashed").length - crashesBefore;
  const zoneKept =
    last.defaultZone == zBefore.defaultZone &&
    last.defaultMalloc == zBefore.defaultMalloc &&
    last.freshMallocZone == zBefore.freshMallocZone &&
    last.firstZone == zBefore.firstZone &&
    last.freshMallocOwner == zBefore.freshMallocOwner &&
    last.systemMallocOwner == zBefore.systemMallocOwner;
  gate(
    1,
    zoneKept && crashes == 0 ? "PASS" : "FAIL",
    `${SOAK_MIN} min, ${iter} rounds, 10 Chromium + 30 Gecko tabs: default zone "${zBefore.defaultZone}" (${zBefore.defaultMalloc}) before CEF, "${zInit.defaultZone}" (${zInit.defaultMalloc}) after init, "${last.defaultZone}" (${last.defaultMalloc}) at the end; a fresh malloc lands in "${last.freshMallocZone}"; first zone "${zBefore.firstZone}" -> "${last.firstZone}", Gecko's malloc owned by "${zBefore.freshMallocOwner}" -> "${last.freshMallocOwner}", a system-library malloc owned by "${zBefore.systemMallocOwner}" -> "${last.systemMallocOwner}"; ${crashes} renderer crashes`
  );
  const growthSecondHalf =
    mid && last ? ((last.footprintMB - mid.footprintMB) / Math.max(1, mid.footprintMB)) * 100 : 0;
  gate(
    1,
    growthSecondHalf < 15 ? "PASS" : "FAIL",
    `Whimsy's footprint ${first.footprintMB} -> ${mid.footprintMB} -> ${last.footprintMB} MB (second half ${growthSecondHalf.toFixed(1)}%), Gecko resident ${first.geckoResidentMB} -> ${last.geckoResidentMB} MB, helpers ${last.helpers} using ${last.helpersMB} MB`
  );
  if (SOAK_MIN < 30) {
    gate(1, "UNKNOWN", `the soak ran ${SOAK_MIN} min; the gate asks for 30 (WHIMSY_CHROMIUM_SOAK_MIN=30)`);
  }
});

// ---------------------------------------------------------------------------
// Gates 4 and 11 (net log): the state CefShutdown starts from at quit.

spike_task(async function test_gate4_and_11_before_quit() {
  // Net log so far (Chromium streams it; CefShutdown finishes the file, and
  // a copy lands in $TMPDIR/whimsy-cef-netlog.json at quit).
  const s = stats();
  let text = "";
  try {
    text = await IOUtils.readUTF8(s.netLogPath);
  } catch (e) {
    text = "";
    info(`net log unreadable: ${e}`);
  }
  const hosts = new Map();
  const re = /"(?:url|host|origin)"\s*:\s*"([^"]+)"/g;
  let m;
  while ((m = re.exec(text))) {
    let host = m[1];
    try {
      host = new URL(host.includes("://") ? host : `https://${host}`).hostname;
    } catch {}
    hosts.set(host, (hosts.get(host) || 0) + 1);
  }
  const local = new Set(["127.0.0.1", "localhost", "whimsy-spike-unresolvable.invalid", ""]);
  const external = [...hosts.entries()].filter(([h]) => !local.has(h));
  const google = external.filter(([h]) =>
    /google|gstatic|gvt1|doubleclick|youtube|chrome\.com|crashpad|clients\d?\./i.test(h)
  );
  measure(11, "netlog", {
    path: s.netLogPath,
    bytes: text.length,
    hosts: Object.fromEntries(hosts),
  });
  gate(
    11,
    text.length > 0 && google.length == 0 ? "PASS" : text.length ? "FAIL" : "UNKNOWN",
    `net log (${text.length} bytes so far): non-local hosts ${JSON.stringify(external)}; Google hosts ${JSON.stringify(google)}`
  );

  const helpers = helperSummary(s.helpers);
  measure(4, "before quit", {
    helpers,
    helpersSeen: s.helpersSeen,
    openBrowsers: s.openBrowsers,
    closedBrowsers: s.closedBrowsers,
    tabs: s.tabs,
    pending: s.pending,
    tmp: PathUtils.tempDir,
  });
  gate(
    4,
    "UNKNOWN",
    `CefShutdown runs at quit (RunOnShutdown, AppShutdownConfirmed) after this file: read the "WHIMSY-CEF: CefShutdown took" stderr line and $TMPDIR/whimsy-cef-shutdown.json. Now: ${helpers.count} helpers alive (${s.helpersSeen?.seen} seen), ${s.openBrowsers} browsers open, ${s.pending} requests pending`
  );
  dump(`GATE SUMMARY ${JSON.stringify(gResults)}\n`);
});
