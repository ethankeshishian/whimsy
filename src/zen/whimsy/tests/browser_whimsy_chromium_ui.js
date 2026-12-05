/* Any copyright is dedicated to the Public Domain.
   https://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

// W32 Chromium UI (owner-approved designs, 2026-11-27):
// - V1 A: in a space the VPN covers, a Chromium tab asks once, in the tab,
//   before it loads without the VPN; the answer holds (whimsy.chromium.vpn),
//   Settings, under VPN, changes it, and "Open in Firefox" says so in a toast.
// - chromium-download-copy: the engine downloads on first use through
//   Firefox's tab prompt, with the progress in the tab and Try Again.
// - chromium-keychain-name: ensureReady (which shares the one keychain
//   item) runs before anything starts CEF.
// - C2 (codec switch): media Chromium can't play switches the tab to
//   Firefox, once per site for the tab, and a toast says so.
// - N3 A: Notification in a Chromium page asks with Chromium's own bubble
//   (Allow and Block; Esc decides nothing), a blocked request shows the
//   "Notifications blocked" chip, which opens Firefox's site-permission
//   panel, the answer lives in Firefox's permission list, shows through
//   the alerts service, and follows changes made elsewhere.

const { WhimsyEngineTabs } = ChromeUtils.importESModule(
  "resource:///modules/whimsy/WhimsyEngineTabs.sys.mjs"
);
const { WhimsyWebKit } = ChromeUtils.importESModule(
  "resource:///modules/whimsy/WhimsyWebKit.sys.mjs"
);
const { WhimsyChromiumSpike } = ChromeUtils.importESModule(
  "resource:///modules/whimsy/WhimsyChromiumSpike.sys.mjs"
);
const { WhimsyChromiumPrompts } = ChromeUtils.importESModule(
  "resource:///modules/whimsy/WhimsyChromiumPrompts.sys.mjs"
);
const { WhimsyChromiumNotifications } = ChromeUtils.importESModule(
  "resource:///modules/whimsy/WhimsyChromiumNotifications.sys.mjs"
);
const { WhimsyChromiumPermissionBubble } = ChromeUtils.importESModule(
  "resource:///modules/whimsy/WhimsyChromiumPermissionBubble.sys.mjs"
);
const { WhimsyChromiumEngine } = ChromeUtils.importESModule(
  "resource:///modules/whimsy/WhimsyChromiumEngine.sys.mjs"
);
const { PromptTestUtils } = ChromeUtils.importESModule(
  "resource://testing-common/PromptTestUtils.sys.mjs"
);
const { SitePermissions } = ChromeUtils.importESModule(
  "resource:///modules/SitePermissions.sys.mjs"
);

requestLongerTimeout(4);

const VPN_PREF = "whimsy.chromium.vpn";

function svc() {
  return WhimsyChromiumSpike.service;
}

function spike() {
  return WhimsyChromiumSpike.spike;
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

// Bytes that say they're an MP4 but that nothing can open.
const NOT_A_VIDEO = "\0\0\0\x18ftypmp42\0\0\0\0mp42isom" + "\x01".repeat(512);

function startLocalServer() {
  const srv = Cc["@mozilla.org/network/server-socket;1"].createInstance(
    Ci.nsIServerSocket
  );
  srv.init(-1, true, -1);
  const port = srv.port;
  const connections = [];
  const respond = (path, method = "GET", body = "") => {
    if (path.startsWith("/paint/")) {
      const mode = path.split("/")[2];
      const scheme = mode == "dark" ? "dark" : "light";
      const background = mode == "explicit" ? "background:#79c9e5;" : "";
      return {
        body: `<!doctype html><html><head><meta charset="utf-8"><title>Paint ${mode}</title>` +
          `<meta name="color-scheme" content="${scheme}"></head>` +
          `<body style="margin:0;height:100vh;${background}">` +
          // A coloured block proves real page content reaches the screen;
          // a blank or additively blended host cannot reproduce it.
          (mode == "light" ? `<div style="position:fixed;left:40px;top:40px;width:120px;height:120px;` +
            `background:rgb(200,40,60)"></div>` : "") +
          `</body></html>`,
      };
    }
    if (path.startsWith("/form")) {
      // A form that posts to ?to= (the same origin's /submit by default).
      const to = new URL(path, "http://x").searchParams.get("to") || "/submit";
      return {
        body:
          `<!doctype html><html><head><meta charset="utf-8"><title>UI Form</title></head>` +
          `<body><form id="f" method="post" action="${to}">` +
          `<input name="a" value="x y&amp;z"></form></body></html>`,
      };
    }
    if (path.startsWith("/submit")) {
      return {
        body:
          `<!doctype html><html><head><meta charset="utf-8"><title>UI Posted</title></head>` +
          `<body><pre id="got">${method} ${body}</pre></body></html>`,
      };
    }
    if (path.startsWith("/sw.js")) {
      return {
        type: "text/javascript",
        body: "self.addEventListener('install', () => self.skipWaiting());\n" +
          "self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));\n",
      };
    }
    if (path.startsWith("/clip.mp4")) {
      return { type: "video/mp4", body: NOT_A_VIDEO };
    }
    if (path.startsWith("/video")) {
      return {
        body:
          `<!doctype html><html><head><meta charset="utf-8"><title>UI Video</title></head>` +
          `<body><video id="v" src="/clip.mp4" muted autoplay></video></body></html>`,
      };
    }
    const title = path.startsWith("/two") ? "UI Two" : "UI One";
    return {
      body:
        `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title></head>` +
        `<body><h1>${title}</h1><button id="b">Button</button></body></html>`,
    };
  };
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
              const end = request.indexOf("\r\n\r\n");
              if (end < 0) {
                read();
                return;
              }
              const length = Number(/\r\ncontent-length:\s*(\d+)/i.exec(request.slice(0, end))?.[1] || 0);
              const body = request.slice(end + 4);
              if (body.length < length) {
                read();
                return;
              }
              const first = request.split("\r\n")[0] || "";
              const [, method = "GET", path = "/one"] = /^([A-Z]+)\s+(\S+)/.exec(first) || [];
              const answer = respond(path, method, body.slice(0, length));
              const bytes = answer.type
                ? answer.body
                : String.fromCharCode(...new TextEncoder().encode(answer.body));
              const head =
                `HTTP/1.1 200 OK\r\nContent-Type: ${answer.type || "text/html; charset=utf-8"}\r\n` +
                // Kept out of Chromium's back-forward cache, so each step
                // back or forward is a navigation the gate sees.
                (answer.type ? "" : "Cache-Control: no-store\r\n") +
                `Content-Length: ${bytes.length}\r\nConnection: close\r\n\r\n`;
              try {
                output.write(head, head.length);
                output.write(bytes, bytes.length);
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
    url: (path = "/one") => `http://127.0.0.1:${port}${path}`,
    origin: `http://127.0.0.1:${port}`,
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

let gServer = null;

function requireChromium() {
  const service = spike();
  if (!service) {
    Assert.ok(false, "the Chromium engine service is in this build");
    return false;
  }
  const init = JSON.parse(service.initializeForTesting());
  Assert.equal(init.state, "ready", `CEF started (${init.error || ""})`);
  if (init.state != "ready") {
    return false;
  }
  if (!gServer) {
    gServer = startLocalServer();
    registerCleanupFunction(() => gServer.close());
  }
  return true;
}

async function openChromiumTab(path = "/one", title = "UI One") {
  const tab = await BrowserTestUtils.openNewForegroundTab(gBrowser, "about:blank");
  const switched = await WhimsyChromiumSpike.switchTab(tab, "chromium", {
    url: gServer.url(path),
  });
  Assert.ok(switched, `the tab switched to Chromium on ${path}`);
  const state = WhimsyEngineTabs.stateOf(tab);
  Assert.ok(state, "the Chromium tab has engine state");
  await TestUtils.waitForCondition(
    () => state?.title == title && !state.loading,
    `Chromium loaded ${path}`
  );
  return tab;
}

async function removeTab(tab) {
  if (tab?.isConnected) {
    BrowserTestUtils.removeTab(tab);
  }
}

// Swaps in a stand-in for a module method until the task ends.
function stub(object, name, value) {
  const had = Object.prototype.hasOwnProperty.call(object, name);
  const original = object[name];
  object[name] = value;
  return () => {
    if (had) {
      object[name] = original;
    } else {
      delete object[name];
    }
  };
}

async function textOf(element) {
  await document.l10n.translateFragment(element);
  await document.l10n.translateRoots();
  return (element.value || element.textContent || element.getAttribute("label") || "").trim();
}

function toastsFor(messageId) {
  return gZenUIManager.toasts.getToasts().filter(t => t.messageId == messageId);
}

function closeToasts() {
  for (const toast of gZenUIManager.toasts.getToasts()) {
    try {
      toast.close({ instant: true });
    } catch {}
  }
}

function vpnCard(tab) {
  return tab.linkedBrowser.closest(".browserStack")?.querySelector(".whimsy-chromium-vpn");
}

registerCleanupFunction(() => {
  Services.prefs.clearUserPref(VPN_PREF);
  closeToasts();
});

// ---------------------------------------------------------------------------
// W33: a refused Chromium pick explains the session's failed start.
// Use the existing adapter service seam; never start or poison real CEF.

add_task(async function test_failed_start_pick_shows_toast() {
  closeToasts();
  await SpecialPowers.pushPrefEnv({ set: [
    ["whimsy.feature.chromium-tabs", true],
    ["whimsy.webkit.sites", "{}"],
    ["whimsy.chromium.sites", "{}"],
    // The puzzle button the person clicks (Zen hides it by default).
    ["zen.theme.hide-unified-extensions-button", false],
  ] });
  const server = startLocalServer();
  const restore = [];
  let tab;
  let notices = 0;
  let readiness = { ok: true };
  let questions = 0;
  const messageId = "whimsy-chromium-start-failed-toast";
  const message = "Chromium couldn’t start. It will be ready after Whimsy restarts.";
  try {
    tab = await BrowserTestUtils.openNewForegroundTab(gBrowser, server.url());
    const runtime = { state: "failed" };
    const manager = gZenUIManager.toasts;
    const realOpen = manager.open;
    restore.push(
      stub(WhimsyChromiumSpike, "_service", {
        available: () => false,
        QueryInterface: () => runtime,
      }),
      stub(WhimsyChromiumSpike, "_installed", true),
      stub(WhimsyChromiumSpike, "_headless", () => false),
      stub(WhimsyChromiumEngine, "ensureReady", async () => readiness),
      stub(WhimsyChromiumPrompts, "_confirm", async () => {
        questions++;
        return false;
      }),
      stub(manager, "open", function (id, options) {
        if (id == messageId) {
          notices++;
        }
        return realOpen.call(this, id, options);
      })
    );
    const tabs = [...gBrowser.tabs];
    const browser = tab.linkedBrowser;
    const override = tab._whimsyWebKitOverride;
    const overrideHost = tab._whimsyWebKitOverrideHost;
    const assertUnchanged = () => {
      Assert.equal(gBrowser.tabs.length, tabs.length, "No tab opens or closes");
      Assert.ok(tabs.every((t, i) => gBrowser.tabs[i] == t), "The same tabs stay in order");
      Assert.equal(gBrowser.selectedTab, tab, "The same tab stays selected");
      Assert.equal(tab.linkedBrowser, browser, "The same browser stays in the tab");
      Assert.equal(browser.currentURI.spec, server.url(), "The page stays put");
      Assert.equal(WhimsyWebKit.engineOf(tab), "firefox", "The engine stays Firefox");
      Assert.equal(WhimsyEngineTabs.stateOf(tab), null, "No Chromium view opens");
      Assert.equal(tab._whimsyWebKitOverride, override, "No engine override changes");
      Assert.equal(tab._whimsyWebKitOverrideHost, overrideHost, "No override host changes");
      Assert.equal(WhimsyWebKit.siteEngine("127.0.0.1"), null, "No site rule changes");
    };
    const assertToast = async expected => {
      Assert.equal(notices, expected, "Exactly one notice per refused pick");
      const toasts = toastsFor(messageId);
      Assert.equal(toasts.length, 1, "One standard Zen toast is visible");
      const toast = toasts[0];
      await toast.shown;
      const label = toast.element.querySelector("label");
      Assert.equal(await textOf(label), message, "The owner-approved copy");
      Assert.ok(toast.element.classList.contains("zen-toast"), "Uses the existing toast");
      Assert.equal(toast.element.querySelectorAll("button, toolbarbutton, moz-button").length, 0, "No buttons");
      Assert.equal(getComputedStyle(label).whiteSpace, "normal", "The full explanation can wrap");
      Assert.lessOrEqual(label.scrollWidth, label.clientWidth + 1, "No horizontally clipped copy");
      Assert.lessOrEqual(label.scrollHeight, label.clientHeight + 1, "No vertically clipped copy");
      assertUnchanged();
    };

    // A status query never shows a toast, including during startup.
    Assert.ok(!WhimsyChromiumPrompts._canStart(), "Failed CEF cannot start again");
    Assert.equal(notices, 0, "Checking the failed state is silent");

    // Exercise the actual puzzle-menu Engine control in both schemes.
    await whimsyBothSchemes("w33-chromium-start-failed-toast", async () => {
      closeToasts();
      // Open the panel as a person does, from the puzzle button, so it
      // hangs there. Opened from code with the button hidden, it fell back
      // to #urlbar, and a popup anchored there floats Zen's address bar
      // open; the press in the panel collapsed the bar back into the
      // sidebar, the panel followed its anchor mid-press, and the release
      // could land off the segment, so no click (and no notice) happened.
      const puzzle = document.getElementById("unified-extensions-button");
      await TestUtils.waitForCondition(
        () => puzzle.checkVisibility() && puzzle.getBoundingClientRect().width > 0,
        "The puzzle button shows"
      );
      const panel = WhimsyWebKit.ensureExtensionsPanel(window);
      const shown = BrowserTestUtils.waitForPopupEvent(panel, "shown");
      EventUtils.synthesizeMouseAtCenter(puzzle, {}, window);
      await shown;
      Assert.equal(panel.anchorNode, puzzle, "The panel hangs on the puzzle button");
      Assert.notEqual(gURLBar.getAttribute("zen-floating-urlbar"), "true", "The address bar stays in place");
      try {
        const chromium = panel.querySelector(
          '#whimsy-extensions-panel-engine-seg [data-value="chromium"]'
        );
        Assert.ok(chromium?.checkVisibility(), "Chromium is offered and visible after a failed start");
        const expected = notices + 1;
        // DIAG (temporary)
        const d = e => { const r = e?.getBoundingClientRect(); return r ? `${e.localName}#${e.id}[${e.dataset?.value ?? ""}]@${r.x},${r.y},${r.width}x${r.height}` : "none"; };
        const onEv = ev => info(`DIAG ${ev.type} target=${d(ev.target)} orig=${d(ev.originalTarget)} panel=${panel.state} defPrev=${ev.defaultPrevented}`);
        for (const t of ["mousedown", "mouseup", "click", "command", "popuphiding", "popupshowing"]) { window.addEventListener(t, onEv, true); }
        const origSet = WhimsyWebKit.setTabEngine;
        WhimsyWebKit.setTabEngine = function (...a) { info(`DIAG setTabEngine ${a[1]} sameTab=${a[0] == gBrowser.selectedTab}`); const r = origSet.apply(this, a); Promise.resolve(r).then(v => info(`DIAG setTabEngine -> ${v} notices=${notices}`)); return r; };
        const cr = chromium.getBoundingClientRect();
        const pt = window.windowUtils.elementFromPoint(cr.x + cr.width / 2, cr.y + cr.height / 2, true, false);
        info(`DIAG pre-pick seg=${d(chromium)} atPoint=${d(pt)} panelRect=${d(panel)} panelState=${panel.state} disabled=${chromium.getAttribute("aria-disabled")} checked=${chromium.getAttribute("aria-checked")} cs=${getComputedStyle(chromium).pointerEvents}`);
        EventUtils.synthesizeMouseAtCenter(chromium, {}, window);
        await new Promise(r => window.setTimeout(r, 1000));
        info(`DIAG post-pick notices=${notices} panelState=${panel.state} seg=${d(chromium)}`);
        for (const t of ["mousedown", "mouseup", "click", "command", "popuphiding", "popupshowing"]) { window.removeEventListener(t, onEv, true); }
        WhimsyWebKit.setTabEngine = origSet;
        await TestUtils.waitForCondition(() => notices == expected, "The pick shows the notice");
        await assertToast(expected);
        await TestUtils.waitForCondition(
          () => panel.querySelector('#whimsy-extensions-panel-engine-seg [data-value="firefox"]')?.getAttribute("aria-checked") == "true",
          "The picker returns to Firefox"
        );
      } finally {
        await WhimsyWebKit.hideExtensionsPanel(window);
      }
      return () => closeToasts();
    });

    // The shared picker path also refuses a persistent choice before writing it.
    Assert.ok(!(await WhimsyWebKit.setTabEngine(tab, "chromium", { persistSite: true })), "Persistent pick is refused");
    await assertToast(3);
    closeToasts();
    Assert.ok(!(await WhimsyChromiumSpike.switchTab(tab, "chromium")), "Direct open is refused");
    await assertToast(4);
    closeToasts();

    // An automatic site-rule/session load must not announce a pick at startup.
    WhimsyWebKit.addSite("127.0.0.1", tab.userContextId || 0, "chromium");
    WhimsyChromiumSpike.onGeckoLocationChange(tab, browser.currentURI);
    await TestUtils.waitForCondition(() => !tab._whimsyChromiumOpening, "Automatic attempt finishes");
    Assert.equal(notices, 4, "Automatic loads are silent");
    Assert.equal(toastsFor(messageId).length, 0, "No startup toast");
    WhimsyWebKit.clearSite("127.0.0.1", tab.userContextId || 0);
    assertUnchanged();

    readiness = { ok: false, reason: "damaged" };
    Assert.ok(!(await WhimsyChromiumPrompts.ensureEngine(tab)), "A failed session cannot recover through a download");
    await assertToast(5);
    Assert.equal(questions, 0, "No download dialog accompanies the refusal");
    closeToasts();
    readiness = { ok: true };
    for (const state of ["unloaded", "ready"]) {
      runtime.state = state;
      Assert.ok(await WhimsyChromiumPrompts.ensureEngine(tab), `${state} is not a failed start`);
    }
    Assert.equal(notices, 5, "Healthy states show no failure notice");
  } finally {
    closeToasts();
    restore.reverse().forEach(r => r());
    await removeTab(tab);
    server.close();
    await SpecialPowers.popPrefEnv();
  }
});

// ---------------------------------------------------------------------------
// W33 engine paint: native compositing, canvas opacity, and popup masking.

add_task(async function test_opaque_canvas_and_native_popup_backdrop() {
  if (!requireChromium()) {
    return;
  }
  let tab;
  let panel;
  const bg = document.getElementById("zen-browser-background");
  const properties = ["--zen-main-browser-background", "--zen-main-browser-background-old"];
  const old = properties.map(name => [name, bg.style.getPropertyValue(name), bg.style.getPropertyPriority(name)]);
  try {
    for (const name of properties) {
      bg.style.setProperty(name, "rgba(40, 80, 240, 0.8)");
    }
    tab = await openChromiumTab("/paint/light", "Paint light");
    closeToasts();
    const { id } = WhimsyEngineTabs.stateOf(tab);
    WhimsyEngineTabs.syncLayout(window);
    const host = JSON.parse(spike().hostViewInfo(id));
    Assert.equal(host.backgroundColor, 0xffffffff, "CEF's browser settings explicitly request opaque white");
    Assert.equal(JSON.parse(spike().statsJson()).settings.background_color, 0xffffffff,
      "CEF's global settings explicitly request opaque white");
    Assert.equal(host.windowless, false, "CEF owns native popup views; this is not an OSR paint path");
    const v = JSON.parse(svc().viewInfo(id));
    Assert.equal(v.hostScale, v.windowScale, "Chromium's clipping host uses the display scale");
    Assert.equal(v.maskScale, v.windowScale, "Chromium's Gecko mask uses the display scale");
    Assert.equal(v.hostRasterized, false, "The Chromium layer tree stays live");
    const m = WhimsyEngineTabs.measureBrowserRect(window, tab.linkedBrowser);
    const centre = { x: m.x + m.width / 2 - 10, y: m.y + m.height / 2 - 10, width: 20, height: 20 };
    const sample = rect => JSON.parse(svc().sampleWindowColor(window, rect.x, rect.y, rect.width, rect.height));
    const matches = (s, rgb) => s.a >= 254.5 && rgb.every((value, i) => Math.abs(s[["r", "g", "b"][i]] - value) <= 3);
    const expectColor = async (rect, rgb, message) => {
      let actual;
      try {
        await TestUtils.waitForCondition(() => {
          actual = sample(rect);
          return matches(actual, rgb);
        }, message);
      } catch (e) {
        // Report what was on screen, not just "timed out".
      }
      let page = "";
      if (!matches(actual, rgb)) {
        const vi = JSON.parse(svc().viewInfo(id));
        page = ` (window occlusion ${vi.windowOcclusion}, page ${await evalIn(tab,
          "document.visibilityState + ' ' + document.readyState + ' ' + innerWidth + 'x' + innerHeight")}, ` +
          `layers ${JSON.stringify(JSON.parse(spike().hostViewInfo(id)).layers)})`;
      }
      Assert.ok(matches(actual, rgb), `${message}: wanted ${JSON.stringify(rgb)}, last sample ${JSON.stringify(actual)}${page}`);
    };
    Assert.equal(host.webContentsVibrancy, false, "Chromium's web contents view opts out of AppKit vibrancy");
    Assert.equal(host.blendedLayers, 0, "No layer under the host blends the page with what is below it");
    // Page content, not just a canvas: a white host with missing or blended
    // frames passes every white check below but fails these. The window
    // readback only sees layers in this process (the canvas Chromium fills
    // here), not the GPU process's remote layer that draws the coloured
    // block, so the block is proven by that layer being attached and live.
    await TestUtils.waitForCondition(() => JSON.parse(spike().hostViewInfo(id)).liveRemoteLayers > 0,
      "Chromium attaches its GPU frames under the host");
    const live = JSON.parse(spike().hostViewInfo(id));
    Assert.equal(live.liveRemoteLayers, 1,
      `Exactly one live remote layer shows the page: ${JSON.stringify(live.layers)}`);
    Assert.equal(await evalIn(tab, "getComputedStyle(document.elementFromPoint(100, 100)).backgroundColor"),
      "rgb(200, 40, 60)", "The light page's coloured block is laid out where the host shows it");
    // Centre, upper edge, and lower edge catch a misplaced hole, transparent
    // canvas, or a coloured square over the page, without querying page CSS.
    for (const y of [m.y + m.height / 4, centre.y, m.y + m.height - 30]) {
      await expectColor({ ...centre, y }, [255, 255, 255], "A light page has an opaque white canvas over the translucent theme");
    }

    panel = document.createXULElement("panel");
    panel.setAttribute("type", "arrow");
    panel.setAttribute("noautohide", "true");
    const body = document.createElement("div");
    body.style.cssText = "width:420px;height:220px;background:white";
    panel.append(body);
    document.getElementById("mainPopupSet").append(panel);
    const shown = BrowserTestUtils.waitForEvent(panel, "popupshown");
    panel.openPopupAtScreen(Math.round(window.mozInnerScreenX + centre.x - 200),
      Math.round(window.mozInnerScreenY + centre.y - 100), false);
    await shown;
    WhimsyEngineTabs.syncLayout(window);
    const open = JSON.parse(spike().hostViewInfo(id));
    Assert.equal(open.holes, host.holes, "A native popup does not unmask any Gecko backdrop");
    Assert.greater(open.hitOnly, host.hitOnly, "The native popup still reserves its hit region");
    // The readback includes only the main window, not the separate popup.
    await expectColor(centre, [255, 255, 255], "The canvas under an open native popup remains white");
    const hidden = BrowserTestUtils.waitForEvent(panel, "popuphidden");
    panel.hidePopup();
    await hidden;
    WhimsyEngineTabs.syncLayout(window);
    await expectColor(centre, [255, 255, 255], "Closing a popup leaves no black rectangle");

    for (const mode of ["dark", "explicit"]) {
      svc().loadURL(id, gServer.url(`/paint/${mode}`));
      await TestUtils.waitForCondition(() => WhimsyEngineTabs.stateOf(tab)?.title == `Paint ${mode}` &&
        !WhimsyEngineTabs.stateOf(tab)?.loading, `The ${mode} canvas loaded`);
      if (mode == "explicit") {
        await expectColor(centre, [121, 201, 229], "The page's explicit background wins over the host fallback");
      } else {
        let actual;
        const dark = () => actual.a >= 254.5 && [actual.r, actual.g, actual.b].every(c => c <= 45);
        try {
          await TestUtils.waitForCondition(() => {
            actual = sample(centre);
            return dark();
          }, "A dark color-scheme supplies an opaque dark canvas");
        } catch (e) {
          // Report the sample and Chromium's layers, not just "timed out".
        }
        Assert.ok(dark(), `A dark color-scheme supplies an opaque dark canvas: last sample ` +
          `${JSON.stringify(actual)}, layers ${JSON.stringify(JSON.parse(spike().hostViewInfo(id)).layers)}`);
      }
    }
  } finally {
    if (panel?.state == "open" || panel?.state == "showing") {
      const hidden = BrowserTestUtils.waitForEvent(panel, "popuphidden");
      panel.hidePopup();
      await hidden;
    }
    panel?.remove();
    for (const [name, value, priority] of old) {
      if (value) {
        bg.style.setProperty(name, value, priority);
      } else {
        bg.style.removeProperty(name);
      }
    }
    await removeTab(tab);
  }
});

// chromium-keychain-name: ensureReady before CEF starts.
add_task(async function test_engine_ready_before_cef_starts() {
  if (!requireChromium()) {
    return;
  }
  const order = [];
  const realReady = WhimsyChromiumEngine.ensureReady;
  const realPrepare = WhimsyChromiumSpike.prepareContexts;
  const restore = [
    stub(WhimsyChromiumEngine, "ensureReady", async function (...args) {
      order.push("ensureReady");
      return realReady.apply(this, args);
    }),
    stub(WhimsyChromiumSpike, "prepareContexts", function (...args) {
      order.push("prepareContexts");
      return realPrepare.apply(this, args);
    }),
  ];
  let tab;
  try {
    tab = await openChromiumTab();
    Assert.deepEqual(
      order.slice(0, 2),
      ["ensureReady", "prepareContexts"],
      "the engine (and its one shared keychain item) is ready before any context starts"
    );
  } finally {
    restore.forEach(r => r());
    await removeTab(tab);
  }
});

// ---------------------------------------------------------------------------
// chromium-download-copy

add_task(async function test_download_prompt_progress_and_retry() {
  if (!requireChromium()) {
    return;
  }
  const tab = await BrowserTestUtils.openNewForegroundTab(gBrowser, "about:blank");
  let readyCalls = 0;
  let installs = 0;
  let releaseInstall;
  const restore = [
    stub(WhimsyChromiumEngine, "ensureReady", async () => {
      readyCalls++;
      return readyCalls == 1 ? { ok: false, reason: "not-installed" } : { ok: true };
    }),
    stub(WhimsyChromiumEngine, "install", async ({ onProgress }) => {
      installs++;
      if (installs == 1) {
        throw new Error("offline");
      }
      onProgress(42, 100);
      await new Promise(resolve => (releaseInstall = resolve));
      return { installed: true };
    }),
  ];
  try {
    const modalType = Services.prompt.MODAL_TYPE_TAB;
    const ready = WhimsyChromiumPrompts.ensureEngine(tab);

    let dialog = await PromptTestUtils.waitForPrompt(tab.linkedBrowser, {
      modalType,
      promptType: "confirmEx",
    });
    Assert.equal(dialog.ui.infoTitle.textContent.trim(), "Download Chromium?", "the prompt's title");
    Assert.equal(
      dialog.ui.infoBody.textContent.trim(),
      "Chromium tabs need a one-time download of about 100 MB. Whimsy keeps it updated with security fixes.",
      "the prompt's body"
    );
    Assert.equal(dialog.ui.button0.label, "Download", "the first button downloads");
    Assert.equal(dialog.ui.button1.label, "Cancel", "the second cancels");
    await PromptTestUtils.handlePrompt(dialog, { buttonNumClick: 0 });

    // The first download fails: Firefox's prompt again, with Try Again.
    dialog = await PromptTestUtils.waitForPrompt(tab.linkedBrowser, {
      modalType,
      promptType: "confirmEx",
    });
    Assert.equal(
      dialog.ui.infoBody.textContent.trim(),
      "Chromium couldn’t be downloaded. Check your connection, then try again.",
      "the failure says what happened"
    );
    Assert.equal(dialog.ui.button0.label, "Try Again", "and offers Try Again");
    Assert.ok(dialog.ui.button1.hidden, "with no second button");
    await PromptTestUtils.handlePrompt(dialog, { buttonNumClick: 0 });

    // The second shows its progress in the tab.
    const stack = tab.linkedBrowser.closest(".browserStack");
    await TestUtils.waitForCondition(
      () => releaseInstall && stack.querySelector(".whimsy-chromium-progress"),
      "the progress shows in the tab"
    );
    const card = stack.querySelector(".whimsy-chromium-progress");
    const label = card.querySelector("#whimsy-chromium-downloading");
    Assert.equal(await textOf(label), "Downloading Chromium… 42%", "the progress's words");
    Assert.equal(card.querySelector("progress").value, 42, "and its bar");
    Assert.equal(card.querySelectorAll("button, moz-button").length, 0, "no new controls");
    releaseInstall();
    Assert.equal(await ready, true, "the engine is ready once it installs");
    Assert.ok(!stack.querySelector(".whimsy-chromium-progress"), "the progress goes");
    Assert.equal(installs, 2, "two downloads");
    Assert.equal(readyCalls, 2, "and ready is checked again after");

    // Cancel at the first question: nothing downloads.
    readyCalls = 0;
    installs = 0;
    const cancelled = WhimsyChromiumPrompts.ensureEngine(tab);
    dialog = await PromptTestUtils.waitForPrompt(tab.linkedBrowser, {
      modalType,
      promptType: "confirmEx",
    });
    await PromptTestUtils.handlePrompt(dialog, { buttonNumClick: 1 });
    Assert.equal(await cancelled, false, "Cancel leaves Chromium off");
    Assert.equal(installs, 0, "and downloads nothing");
  } finally {
    restore.forEach(r => r());
    await removeTab(tab);
  }
});

// ---------------------------------------------------------------------------
// V1: the VPN

add_task(async function test_vpn_ask_continue_holds() {
  if (!requireChromium()) {
    return;
  }
  Services.prefs.setStringPref(VPN_PREF, "ask");
  const restore = stub(WhimsyChromiumPrompts, "vpnCoversTab", () => true);
  const tab = await BrowserTestUtils.openNewForegroundTab(gBrowser, "about:blank");
  try {
    const switching = WhimsyChromiumSpike.switchTab(tab, "chromium", { url: gServer.url("/one") });
    await TestUtils.waitForCondition(() => vpnCard(tab), "the question shows in the tab");
    Assert.ok(!WhimsyEngineTabs.stateOf(tab), "nothing loads in Chromium while it asks");
    const card = vpnCard(tab);
    Assert.equal(
      await textOf(card.querySelector("#whimsy-chromium-vpn-title")),
      "Open 127.0.0.1 without VPN?",
      "the title names the site"
    );
    Assert.equal(
      await textOf(card.querySelector("#whimsy-chromium-vpn-body")),
      "Chromium tabs can’t use the VPN, so 127.0.0.1 would see your real location. Firefox tabs keep the VPN on.",
      "the body says why"
    );
    Assert.equal(
      await textOf(card.querySelector(".whimsy-chromium-card-note")),
      "Whimsy asks once and uses your answer for every Chromium tab. You can change it in Settings, under VPN.",
      "the note says it asks once"
    );
    const buttons = [...card.querySelectorAll("moz-button")];
    Assert.deepEqual(
      buttons.map(b => b.id),
      ["whimsy-chromium-vpn-continue", "whimsy-chromium-vpn-firefox"],
      "two buttons, Continue first"
    );
    Assert.equal(buttons[1].getAttribute("type"), "primary", "Open in Firefox is the primary one");
    buttons[0].click();
    Assert.equal(await switching, true, "Continue loads the page in Chromium");
    Assert.ok(!vpnCard(tab), "the question goes");
    Assert.equal(Services.prefs.getStringPref(VPN_PREF), "continue", "the answer is kept");
    const state = WhimsyEngineTabs.stateOf(tab);
    await TestUtils.waitForCondition(() => state.title == "UI One" && !state.loading, "Chromium loaded it");

    // Asked once: the next load says nothing.
    await WhimsyEngineTabs.loadURLInTab(tab, gServer.url("/two"));
    await TestUtils.waitForCondition(() => state.title == "UI Two" && !state.loading, "the next page loads");
    Assert.ok(!vpnCard(tab), "with no second question");
    Assert.equal(toastsFor("whimsy-chromium-vpn-toast").length, 0, "and no toast");
  } finally {
    restore();
    Services.prefs.clearUserPref(VPN_PREF);
    await removeTab(tab);
  }
});

add_task(async function test_vpn_ask_firefox_and_toast() {
  if (!requireChromium()) {
    return;
  }
  Services.prefs.setStringPref(VPN_PREF, "ask");
  const restore = stub(WhimsyChromiumPrompts, "vpnCoversTab", () => true);
  const tab = await BrowserTestUtils.openNewForegroundTab(gBrowser, "about:blank");
  let second;
  try {
    const url = gServer.url("/one");
    const switching = WhimsyChromiumSpike.switchTab(tab, "chromium", { url });
    await TestUtils.waitForCondition(() => vpnCard(tab), "the question shows");
    const loaded = BrowserTestUtils.browserLoaded(tab.linkedBrowser, false, url);
    vpnCard(tab).querySelector("#whimsy-chromium-vpn-firefox").click();
    Assert.equal(await switching, false, "Open in Firefox keeps the tab out of Chromium");
    await loaded;
    Assert.ok(!WhimsyEngineTabs.stateOf(tab), "the tab is a Firefox tab");
    Assert.equal(tab.linkedBrowser.currentURI.spec, url, "with the page");
    Assert.equal(Services.prefs.getStringPref(VPN_PREF), "firefox", "the answer is kept");
    await TestUtils.waitForCondition(() => toastsFor("whimsy-chromium-vpn-toast").length == 1, "a toast says so");
    const toast = toastsFor("whimsy-chromium-vpn-toast")[0];
    await document.l10n.translateFragment(toast.element);
    const label = toast.element.querySelector("label:not(.description)");
    Assert.equal((label.value || label.textContent).trim(), "Opened in Firefox to keep the VPN on", "the toast's words");
    Assert.ok(!toast.element.querySelector(".whimsy-toast-button"), "with no buttons");
    closeToasts();

    // Later Chromium tabs open in Firefox with no question, and the toast.
    second = await BrowserTestUtils.openNewForegroundTab(gBrowser, "about:blank");
    const secondURL = gServer.url("/two");
    const secondLoaded = BrowserTestUtils.browserLoaded(second.linkedBrowser, false, secondURL);
    Assert.equal(
      await WhimsyChromiumSpike.switchTab(second, "chromium", { url: secondURL }),
      false,
      "the second tab stays in Firefox"
    );
    await secondLoaded;
    Assert.ok(!vpnCard(second), "without asking");
    Assert.equal(toastsFor("whimsy-chromium-vpn-toast").length, 1, "and the toast shows again");
  } finally {
    restore();
    closeToasts();
    Services.prefs.clearUserPref(VPN_PREF);
    await removeTab(tab);
    await removeTab(second);
  }
});

add_task(async function test_vpn_escape_is_no_answer() {
  if (!requireChromium()) {
    return;
  }
  Services.prefs.setStringPref(VPN_PREF, "ask");
  const restore = stub(WhimsyChromiumPrompts, "vpnCoversTab", () => true);
  const tab = await BrowserTestUtils.openNewForegroundTab(gBrowser, "about:blank");
  try {
    const switching = WhimsyChromiumSpike.switchTab(tab, "chromium", { url: gServer.url("/one") });
    await TestUtils.waitForCondition(() => vpnCard(tab), "the question shows");
    await TestUtils.waitForCondition(
      () => vpnCard(tab).contains(document.activeElement),
      "the question has focus"
    );
    EventUtils.synthesizeKey("KEY_Escape");
    Assert.equal(await switching, false, "Esc loads nothing");
    Assert.ok(!vpnCard(tab), "the question goes");
    Assert.ok(!WhimsyEngineTabs.stateOf(tab), "the tab stays out of Chromium");
    Assert.equal(Services.prefs.getStringPref(VPN_PREF), "ask", "and the next load asks again");

    // Closing the tab while it asks is no answer either.
    const again = WhimsyChromiumSpike.switchTab(tab, "chromium", { url: gServer.url("/one") });
    await TestUtils.waitForCondition(() => vpnCard(tab), "it asks again");
    BrowserTestUtils.removeTab(tab);
    Assert.equal(await again, false, "a closed tab loads nothing");
    Assert.equal(Services.prefs.getStringPref(VPN_PREF), "ask", "and leaves the answer unset");
  } finally {
    restore();
    Services.prefs.clearUserPref(VPN_PREF);
    await removeTab(tab);
  }
});

add_task(async function test_vpn_not_covered_asks_nothing() {
  if (!requireChromium()) {
    return;
  }
  Services.prefs.setStringPref(VPN_PREF, "ask");
  const restore = stub(WhimsyChromiumPrompts, "vpnCoversTab", () => false);
  let tab;
  try {
    tab = await openChromiumTab();
    Assert.ok(!vpnCard(tab), "with the VPN off (or for other spaces), nothing asks");
  } finally {
    restore();
    Services.prefs.clearUserPref(VPN_PREF);
    await removeTab(tab);
  }
});

// The page's own navigations (a link, a form, or a script): CEF holds them
// while the answer isn't "continue", and the same question asks.
add_task(async function test_vpn_page_navigation_asks() {
  if (!requireChromium()) {
    return;
  }
  Services.prefs.setStringPref(VPN_PREF, "continue");
  const restore = stub(WhimsyChromiumPrompts, "vpnCoversTab", () => true);
  let tab;
  try {
    tab = await openChromiumTab();
    const state = WhimsyEngineTabs.stateOf(tab);
    Assert.ok(!vpnCard(tab), "answered Continue: nothing asks");

    // The answer is cleared (Settings back to Ask): the page's next
    // navigation asks.
    Services.prefs.setStringPref(VPN_PREF, "ask");
    await evalIn(tab, "location.href = '/two'; 'went'");
    await TestUtils.waitForCondition(() => vpnCard(tab), "the page's own navigation asks");
    Assert.equal(state.title, "UI One", "and Chromium stays on the page");
    await TestUtils.waitForCondition(
      () => vpnCard(tab).contains(document.activeElement),
      "the question has focus"
    );
    EventUtils.synthesizeKey("KEY_Escape");
    await TestUtils.waitForCondition(() => !vpnCard(tab), "Esc closes the question");
    Assert.equal(
      await evalIn(tab, "document.title"),
      "UI One",
      "no answer keeps the page it was on"
    );
    Assert.equal(Services.prefs.getStringPref(VPN_PREF), "ask", "and the answer stays unset");

    // Continue: the navigation goes on in Chromium.
    await evalIn(tab, "location.href = '/two'; 'went'");
    await TestUtils.waitForCondition(() => vpnCard(tab), "it asks again");
    vpnCard(tab).querySelector("#whimsy-chromium-vpn-continue").click();
    await TestUtils.waitForCondition(
      () => state.title == "UI Two" && !state.loading,
      "Continue lets the navigation through"
    );
    Assert.equal(Services.prefs.getStringPref(VPN_PREF), "continue", "and keeps the answer");
    await evalIn(tab, "location.href = '/one'; 'went'");
    await TestUtils.waitForCondition(() => state.title == "UI One" && !state.loading, "later ones go straight through");
    Assert.ok(!vpnCard(tab), "with no question");

    // Firefox: the page's navigation opens in Firefox, with the toast.
    Services.prefs.setStringPref(VPN_PREF, "firefox");
    const url = gServer.url("/two");
    const loaded = BrowserTestUtils.browserLoaded(tab.linkedBrowser, false, url);
    await evalIn(tab, "location.href = '/two'; 'went'");
    await loaded;
    Assert.ok(!WhimsyEngineTabs.stateOf(tab), "the tab went to Firefox");
    Assert.equal(tab.linkedBrowser.currentURI.spec, url, "on the page it was going to");
    Assert.ok(!vpnCard(tab), "without asking");
    await TestUtils.waitForCondition(() => toastsFor("whimsy-chromium-vpn-toast").length == 1, "and the toast says so");
  } finally {
    restore();
    closeToasts();
    Services.prefs.clearUserPref(VPN_PREF);
    await removeTab(tab);
  }
});

// A held form submission waits as the page sent it (method, body, and
// type), to its own origin or another: Continue lets it go on in Chromium,
// and Open in Firefox has Firefox send the same body.
add_task(async function test_vpn_held_form_keeps_its_body() {
  if (!requireChromium()) {
    return;
  }
  Services.prefs.setStringPref(VPN_PREF, "continue");
  const restore = stub(WhimsyChromiumPrompts, "vpnCoversTab", () => true);
  const other = startLocalServer();
  const posted = "POST a=x+y%26z";
  let tab, second, third, fourth;
  try {
    // Continue: Chromium posts it, with its body.
    tab = await openChromiumTab("/form", "UI Form");
    const state = WhimsyEngineTabs.stateOf(tab);
    Services.prefs.setStringPref(VPN_PREF, "ask");
    await evalIn(tab, "document.getElementById('f').submit(); 'sent'");
    await TestUtils.waitForCondition(() => vpnCard(tab), "the submission asks");
    Assert.equal(state.title, "UI Form", "and waits on the form");
    vpnCard(tab).querySelector("#whimsy-chromium-vpn-continue").click();
    await TestUtils.waitForCondition(() => state.title == "UI Posted" && !state.loading, "Continue sends it");
    Assert.equal(
      await evalIn(tab, "document.getElementById('got').textContent"),
      posted,
      "as a POST, with the same body"
    );

    // Open in Firefox: Firefox posts the same body.
    Services.prefs.setStringPref(VPN_PREF, "continue");
    second = await openChromiumTab("/form", "UI Form");
    Services.prefs.setStringPref(VPN_PREF, "firefox");
    const url = gServer.url("/submit");
    const loaded = BrowserTestUtils.browserLoaded(second.linkedBrowser, false, url);
    await evalIn(second, "document.getElementById('f').submit(); 'sent'");
    await loaded;
    Assert.ok(!WhimsyEngineTabs.stateOf(second), "the tab went to Firefox");
    Assert.equal(
      await SpecialPowers.spawn(second.linkedBrowser, [], () => content.document.getElementById("got").textContent),
      posted,
      "and Firefox sent it as a POST, with the same body"
    );
    closeToasts();

    // To another origin: held the same way, so Continue sends it.
    const otherForm = `/form?to=${encodeURIComponent(other.url("/submit"))}`;
    Services.prefs.setStringPref(VPN_PREF, "continue");
    third = await openChromiumTab(otherForm, "UI Form");
    const thirdState = WhimsyEngineTabs.stateOf(third);
    Services.prefs.setStringPref(VPN_PREF, "ask");
    await evalIn(third, "document.getElementById('f').submit(); 'sent'");
    await TestUtils.waitForCondition(() => vpnCard(third), "the submission to another origin asks");
    Assert.equal(thirdState.title, "UI Form", "and waits on the form");
    vpnCard(third).querySelector("#whimsy-chromium-vpn-continue").click();
    await TestUtils.waitForCondition(
      () => thirdState.title == "UI Posted" && !thirdState.loading,
      "Continue sends it"
    );
    Assert.equal(
      await evalIn(third, "document.getElementById('got').textContent"),
      posted,
      "as a POST, with the same body"
    );

    // Open in Firefox: Firefox posts the same body to the other origin.
    Services.prefs.setStringPref(VPN_PREF, "continue");
    fourth = await openChromiumTab(otherForm, "UI Form");
    Services.prefs.setStringPref(VPN_PREF, "ask");
    const otherURL = other.url("/submit");
    const opened = BrowserTestUtils.browserLoaded(fourth.linkedBrowser, false, otherURL);
    await evalIn(fourth, "document.getElementById('f').submit(); 'sent'");
    await TestUtils.waitForCondition(() => vpnCard(fourth), "it asks again");
    vpnCard(fourth).querySelector("#whimsy-chromium-vpn-firefox").click();
    await opened;
    Assert.ok(!WhimsyEngineTabs.stateOf(fourth), "the tab went to Firefox");
    Assert.equal(
      await SpecialPowers.spawn(fourth.linkedBrowser, [], () => content.document.getElementById("got").textContent),
      posted,
      "and Firefox sent it as a POST, with the same body"
    );
    Assert.equal(Services.prefs.getStringPref(VPN_PREF), "firefox", "the answer is saved");
    await TestUtils.waitForCondition(() => toastsFor("whimsy-chromium-vpn-toast").length == 1, "with the toast");
  } finally {
    restore();
    closeToasts();
    other.close();
    Services.prefs.clearUserPref(VPN_PREF);
    await removeTab(tab);
    await removeTab(second);
    await removeTab(third);
    await removeTab(fourth);
  }
});

// A held step back or forward goes back or forward on Continue, with no
// new history entry. One whose direction can't be told isn't held.
add_task(async function test_vpn_held_history_step() {
  if (!requireChromium()) {
    return;
  }
  Services.prefs.setStringPref(VPN_PREF, "continue");
  const restore = stub(WhimsyChromiumPrompts, "vpnCoversTab", () => true);
  let tab;
  try {
    tab = await openChromiumTab();
    const state = WhimsyEngineTabs.stateOf(tab);
    await WhimsyEngineTabs.loadURLInTab(tab, gServer.url("/two"));
    await TestUtils.waitForCondition(() => state.title == "UI Two" && !state.loading, "a second page");
    Assert.equal(await evalIn(tab, "history.length"), 2, "two entries");

    Services.prefs.setStringPref(VPN_PREF, "ask");
    spike().clearRecentEvents();
    await evalIn(tab, "history.back(); 'went'");
    try {
      await TestUtils.waitForCondition(() => vpnCard(tab), "a step back asks");
    } catch (e) {
      throw new Error(
        `${e} title=${state.title} page=${await evalIn(tab, "location.href + ' ' + history.length")} engine=${JSON.stringify(
          recentEvents(state, ["vpnnavigate", "location", "loading", "title"])
        )}`
      );
    }
    Assert.equal(state.title, "UI Two", "and waits");
    vpnCard(tab).querySelector("#whimsy-chromium-vpn-continue").click();
    try {
      await TestUtils.waitForCondition(() => state.title == "UI One" && !state.loading, "Continue goes back");
    } catch (e) {
      throw new Error(
        `${e} title=${state.title} loading=${state.loading} page=${await evalIn(tab, "location.href + ' ' + history.length")} engine=${JSON.stringify(
          recentEvents(state, ["vpnnavigate", "location", "loading", "title"])
        )}`
      );
    }
    Assert.equal(await evalIn(tab, "history.length"), 2, "with no new entry");

    Services.prefs.setStringPref(VPN_PREF, "ask");
    await evalIn(tab, "history.forward(); 'went'");
    await TestUtils.waitForCondition(() => vpnCard(tab), "a step forward asks");
    vpnCard(tab).querySelector("#whimsy-chromium-vpn-continue").click();
    await TestUtils.waitForCondition(() => state.title == "UI Two" && !state.loading, "Continue goes forward");
    Assert.equal(await evalIn(tab, "history.length"), 2, "with no new entry");

    // Two steps back: its direction can't be told from one step, so it's
    // stopped and asked about; Continue saves the answer and stays.
    await WhimsyEngineTabs.loadURLInTab(tab, gServer.url("/one?again"));
    await TestUtils.waitForCondition(
      async () => (await evalIn(tab, "location.search")) == "?again" && !state.loading,
      "a third page"
    );
    Services.prefs.setStringPref(VPN_PREF, "ask");
    await evalIn(tab, "history.go(-2); 'went'");
    await TestUtils.waitForCondition(() => vpnCard(tab), "two steps back ask");
    vpnCard(tab).querySelector("#whimsy-chromium-vpn-continue").click();
    await TestUtils.waitForCondition(() => !vpnCard(tab), "the card goes");
    await new Promise(r => setTimeout(r, 500));
    Assert.equal(await evalIn(tab, "location.search"), "?again", "the page stays where it is");
    await evalIn(tab, "history.go(-2); 'went'");
    await TestUtils.waitForCondition(
      async () => (await evalIn(tab, "location.pathname + location.search")) == "/one" && !state.loading,
      "with the gate open, two steps back go through"
    );
    Assert.ok(!vpnCard(tab), "without a question");
    Assert.equal(await evalIn(tab, "history.length"), 3, "in the same history");
  } finally {
    restore();
    Services.prefs.clearUserPref(VPN_PREF);
    await removeTab(tab);
  }
});

// A discarded Chromium tab that comes back asks before its page reloads.
add_task(async function test_vpn_discarded_tab_asks_on_resume() {
  if (!requireChromium()) {
    return;
  }
  Services.prefs.setStringPref(VPN_PREF, "continue");
  const restore = stub(WhimsyChromiumPrompts, "vpnCoversTab", () => true);
  let tab, other;
  const discard = async () => {
    gBrowser.selectedTab = other;
    const discarded = BrowserTestUtils.waitForEvent(tab, "TabBrowserDiscarded");
    gBrowser.discardBrowser(tab, true);
    await discarded;
  };
  try {
    tab = await openChromiumTab();
    const state = WhimsyEngineTabs.stateOf(tab);
    other = await BrowserTestUtils.openNewForegroundTab(gBrowser, "about:blank");
    await discard();
    Assert.equal(state.id, 0, "the tab is discarded");

    Services.prefs.setStringPref(VPN_PREF, "ask");
    gBrowser.selectedTab = tab;
    await TestUtils.waitForCondition(() => vpnCard(tab), "coming back asks");
    await timeout(300);
    Assert.equal(state.id, 0, "and nothing loads in Chromium while it asks");
    vpnCard(tab).querySelector("#whimsy-chromium-vpn-continue").click();
    await TestUtils.waitForCondition(
      () => state.id && state.title == "UI One" && !state.loading,
      "Continue brings the page back in Chromium"
    );
    Assert.ok(!vpnCard(tab), "and the question goes");

    // Answered Firefox: the next time it comes back, it does in Firefox.
    await discard();
    Services.prefs.setStringPref(VPN_PREF, "firefox");
    const url = gServer.url("/one");
    gBrowser.selectedTab = tab;
    await TestUtils.waitForCondition(
      () => !WhimsyEngineTabs.stateOf(tab) && tab.linkedBrowser.currentURI.spec == url,
      "the discarded tab comes back in Firefox"
    );
    Assert.ok(!vpnCard(tab), "without asking");
    await TestUtils.waitForCondition(() => toastsFor("whimsy-chromium-vpn-toast").length == 1, "and the toast says so");
  } finally {
    restore();
    closeToasts();
    Services.prefs.clearUserPref(VPN_PREF);
    await removeTab(tab);
    await removeTab(other);
  }
});

// Chromium tabs already open when the VPN turns on (or starts covering
// their space) ask then, with the same card and the same answer.
add_task(async function test_vpn_turns_on_with_tabs_open() {
  if (!requireChromium()) {
    return;
  }
  const { IPPProxyManager } = ChromeUtils.importESModule(
    "moz-src:///toolkit/components/ipprotection/IPPProxyManager.sys.mjs"
  );
  const { WhimsyVPNScope } = ChromeUtils.importESModule(
    "resource:///modules/whimsy/WhimsyVPNScope.sys.mjs"
  );
  let covered = false;
  const restore = stub(WhimsyChromiumPrompts, "vpnCoversTab", () => covered);
  const vpnChanged = () =>
    IPPProxyManager.dispatchEvent(new CustomEvent("IPPProxyManager:StateChanged"));
  Services.prefs.setStringPref(VPN_PREF, "ask");
  let first, second;
  try {
    first = await openChromiumTab();
    second = await openChromiumTab("/two", "UI Two");
    Assert.ok(!vpnCard(first) && !vpnCard(second), "with the VPN off, nothing asks");

    // The VPN turns on: both tabs ask, and the page hides while they do.
    covered = true;
    vpnChanged();
    await TestUtils.waitForCondition(() => vpnCard(first) && vpnCard(second), "each open Chromium tab asks");
    Assert.equal(WhimsyEngineTabs.stateOf(second).geckoPage, "held", "its page is hidden while it asks");
    // One answer is the answer for every tab.
    vpnCard(second).querySelector("#whimsy-chromium-vpn-continue").click();
    await TestUtils.waitForCondition(() => !vpnCard(first) && !vpnCard(second), "one answer closes both");
    Assert.equal(Services.prefs.getStringPref(VPN_PREF), "continue", "and is kept");
    Assert.equal(WhimsyEngineTabs.stateOf(second).geckoPage, null, "the page shows again");
    Assert.equal(await evalIn(second, "document.title"), "UI Two", "the page it was on");
    Assert.equal(await evalIn(first, "document.title"), "UI One", "in both tabs");

    // No answer brings the page back.
    Services.prefs.setStringPref(VPN_PREF, "ask");
    covered = false;
    vpnChanged();
    covered = true;
    vpnChanged();
    await TestUtils.waitForCondition(() => vpnCard(second), "turning on again asks again");
    await TestUtils.waitForCondition(
      () => vpnCard(second).contains(document.activeElement),
      "the question has focus"
    );
    EventUtils.synthesizeKey("KEY_Escape");
    await TestUtils.waitForCondition(() => !vpnCard(second), "Esc closes the question");
    Assert.equal(WhimsyEngineTabs.stateOf(second).geckoPage, null, "and the page comes back");
    Assert.ok(WhimsyEngineTabs.stateOf(second), "still in Chromium");
    first._whimsyChromiumAsk?.("cancel");

    // A space starts being covered, with the answer Firefox: the tab
    // goes to Firefox with the toast, and asks nothing.
    Services.prefs.setStringPref(VPN_PREF, "firefox");
    covered = false;
    vpnChanged();
    covered = true;
    const url = gServer.url("/two");
    const loaded = BrowserTestUtils.browserLoaded(second.linkedBrowser, false, url);
    await SpecialPowers.pushPrefEnv({ set: [[WhimsyVPNScope.PREF, String(second.userContextId || 0)]] });
    await loaded;
    Assert.ok(!WhimsyEngineTabs.stateOf(second), "the tab went to Firefox");
    Assert.equal(second.linkedBrowser.currentURI.spec, url, "with its page");
    Assert.ok(!vpnCard(second), "without asking");
    await TestUtils.waitForCondition(() => toastsFor("whimsy-chromium-vpn-toast").length >= 1, "and the toast says so");
    await SpecialPowers.popPrefEnv();
  } finally {
    restore();
    closeToasts();
    Services.prefs.clearUserPref(VPN_PREF);
    await removeTab(first);
    await removeTab(second);
  }
});

add_task(async function test_vpn_setting_row() {
  Services.prefs.setStringPref(VPN_PREF, "firefox");
  await BrowserTestUtils.withNewTab("about:preferences#privacy", async browser => {
    const doc = browser.contentDocument;
    await TestUtils.waitForCondition(() => doc.getElementById("whimsyVpnChromium"), "the Chromium row is in the VPN card");
    const row = doc.getElementById("whimsyVpnChromium");
    Assert.ok(doc.getElementById("whimsyVpnGroup").contains(row), "inside the VPN section");
    await doc.l10n.translateFragment(row);
    Assert.equal(
      row.querySelector(".whimsy-surface-row-label").textContent.trim(),
      "Chromium tabs while the VPN is on",
      "the row's label"
    );
    const segments = [...row.querySelectorAll(".whimsy-surface-segment")];
    Assert.deepEqual(
      segments.map(s => s.querySelector(".whimsy-surface-segment-label").textContent.trim()),
      ["Ask", "Open in Firefox", "Continue Without VPN"],
      "the three choices"
    );
    const checked = () => segments.find(s => s.getAttribute("aria-checked") == "true")?.dataset.value;
    Assert.equal(checked(), "firefox", "the saved answer is selected");
    segments[0].click();
    Assert.equal(Services.prefs.getStringPref(VPN_PREF), "ask", "Ask puts the question back");
    Services.prefs.setStringPref(VPN_PREF, "continue");
    await TestUtils.waitForCondition(() => checked() == "continue", "the row follows the pref");
  });
  Services.prefs.clearUserPref(VPN_PREF);
});

// ---------------------------------------------------------------------------
// C2: media that can't play

const MEDIA_TOAST = "whimsy-chromium-media-firefox-toast";

// Watches the next media errors the engine reports, and what each did.
function watchMediaErrors() {
  const seen = [];
  let wake = null;
  const original = WhimsyChromiumPrompts.onMediaError;
  const restore = stub(WhimsyChromiumPrompts, "onMediaError", function (...args) {
    const result = original.apply(this, args);
    seen.push(result);
    wake?.();
    return result;
  });
  return {
    restore,
    async next(index) {
      while (seen.length <= index) {
        await new Promise(resolve => (wake = resolve));
      }
      return seen[index];
    },
  };
}

async function openVideoInChromium(tab) {
  const switched = await WhimsyChromiumSpike.switchTab(tab, "chromium", {
    url: gServer.url("/video"),
  });
  Assert.ok(switched, "the tab switched to Chromium on /video");
}

add_task(async function test_media_switches_to_firefox() {
  if (!requireChromium()) {
    return;
  }
  closeToasts();
  const url = gServer.url("/video");
  const tab = await BrowserTestUtils.openNewForegroundTab(gBrowser, "about:blank");
  try {
    const loaded = BrowserTestUtils.browserLoaded(tab.linkedBrowser, false, url);
    await openVideoInChromium(tab);
    await TestUtils.waitForCondition(
      () => !WhimsyEngineTabs.stateOf(tab),
      "a video Chromium can't play switches the tab to Firefox"
    );
    await loaded;
    Assert.equal(tab.linkedBrowser.currentURI.spec, url, "in place, on the same page");
    await TestUtils.waitForCondition(() => toastsFor(MEDIA_TOAST).length == 1, "a toast says so");
    const toast = toastsFor(MEDIA_TOAST)[0];
    const label = toast.element.querySelector("label:not(.description)");
    Assert.equal(await textOf(label), "Switched to Firefox for this site", "the toast's words");
    Assert.equal(toast.element.querySelectorAll(".whimsy-toast-button").length, 0, "and no button");
    Assert.deepEqual(
      WhimsyChromiumPrompts.mediaSessionChoice(tab),
      { mediaFirefox: [new URL(url).hostname] },
      "the tab remembers the site"
    );
    closeToasts();

    // Brought back to Chromium, the site stays there: no switch, no toast.
    const watch = watchMediaErrors();
    try {
      await openVideoInChromium(tab);
      Assert.equal(await watch.next(0), false, "the next failure doesn't switch");
      Assert.ok(WhimsyEngineTabs.stateOf(tab)?.engine == "chromium", "the tab stays in Chromium");
      Assert.equal(toastsFor(MEDIA_TOAST).length, 0, "and no toast shows");
    } finally {
      watch.restore();
    }
  } finally {
    closeToasts();
    await removeTab(tab);
  }
});

add_task(async function test_media_switch_rules() {
  if (!requireChromium()) {
    return;
  }
  closeToasts();
  const tab = await BrowserTestUtils.openNewForegroundTab(gBrowser, "about:blank");
  const watch = watchMediaErrors();
  try {
    // The feature off: the tab stays.
    Services.prefs.setBoolPref("whimsy.feature.chromium-media-firefox", false);
    await openVideoInChromium(tab);
    Assert.equal(await watch.next(0), false, "with the feature off, a failure doesn't switch");
    Assert.ok(WhimsyEngineTabs.stateOf(tab), "the tab stays in Chromium");
    Services.prefs.clearUserPref("whimsy.feature.chromium-media-firefox");

    // A report from a page that's gone does nothing.
    const state = WhimsyEngineTabs.stateOf(tab);
    Assert.equal(
      await WhimsyChromiumPrompts.onMediaError(tab, state, { kind: "video", e: "not-this-page" }),
      false,
      "a stale report doesn't switch"
    );
    Assert.ok(WhimsyEngineTabs.stateOf(tab), "the tab is still in Chromium");
    Assert.equal(toastsFor(MEDIA_TOAST).length, 0, "no toast");

    // What the session keeps comes back, and only hosts.
    const other = BrowserTestUtils.addTab(gBrowser, "about:blank");
    try {
      WhimsyChromiumPrompts.restoreMediaSessionChoice(other, { mediaFirefox: ["a.test", 7, "", "b.test"] });
      Assert.deepEqual(
        WhimsyChromiumPrompts.mediaSessionChoice(other),
        { mediaFirefox: ["a.test", "b.test"] },
        "the saved sites come back"
      );
      WhimsyChromiumPrompts.restoreMediaSessionChoice(other, null);
      Assert.equal(WhimsyChromiumPrompts.mediaSessionChoice(other), null, "and nothing stays nothing");
    } finally {
      BrowserTestUtils.removeTab(other);
    }
  } finally {
    Services.prefs.clearUserPref("whimsy.feature.chromium-media-firefox");
    watch.restore();
    closeToasts();
    await removeTab(tab);
  }
});

// ---------------------------------------------------------------------------
// N3: notifications

function fakeAlerts() {
  const fake = {
    shown: [],
    closed: [],
    listeners: new Map(),
    showAlert(alert, listener) {
      fake.shown.push({
        name: alert.name,
        title: alert.title,
        text: alert.text,
        principal: alert.principal,
      });
      fake.listeners.set(alert.name, listener);
      listener.observe ? listener.observe(null, "alertshow", "") : listener(null, "alertshow", "");
    },
    closeAlert(name) {
      fake.closed.push(name);
      fake.log.push(`closeAlert ${Math.round(Date.now() - fake.t0)}ms`);
    },
    fire(name, topic) {
      const listener = fake.listeners.get(name);
      listener.observe ? listener.observe(null, topic, "") : listener(null, topic, "");
    },
    // The page's messages Gecko heard, and when, for a failure's evidence.
    heard: [],
    log: [],
    t0: Date.now(),
  };
  const onMessage = WhimsyChromiumNotifications.onMessage;
  WhimsyChromiumNotifications.onMessage = function (tab, state, msg) {
    fake.heard.push(`${msg?.k}${msg?.id ? `#${msg.id}` : ""}${msg?.name ? `@${msg.name}` : ""}`);
    fake.log.push(`${msg?.k} ${Math.round(Date.now() - fake.t0)}ms`);
    return onMessage.apply(this, arguments);
  };
  fake.restore = () => {
    WhimsyChromiumNotifications.onMessage = onMessage;
    WhimsyChromiumNotifications.alertsService = null;
  };
  return fake;
}

// The engine's recent events of these types for this tab, for a failure's
// evidence.
function recentEvents(state, types) {
  try {
    return JSON.parse(spike().recentEventsJson())
      .filter(ev => ev.id == state?.id && types.includes(ev.type))
      .map(ev => `${ev.type}:${String(ev.data).slice(0, 200)}`);
  } catch (e) {
    return [`unavailable: ${e}`];
  }
}

// Waits for Firefox's alert aName to close; a timeout says what Gecko heard
// from the page, what the engine passed on, and which alerts are open.
async function waitAlertClosed(fake, tab, aName, what) {
  const start = Math.round(Date.now() - fake.t0);
  try {
    await TestUtils.waitForCondition(() => fake.closed.includes(aName), what);
    Assert.ok(true, what);
  } catch (e) {
    Assert.ok(
      false,
      `${what}: ${e} heard=${JSON.stringify(fake.heard)} engine=${JSON.stringify(
        recentEvents(WhimsyEngineTabs.stateOf(tab), ["notification"])
      )} open=${JSON.stringify([...WhimsyChromiumNotifications._alerts.keys()])} closed=${JSON.stringify(fake.closed)} want=${JSON.stringify(aName)} shown=${JSON.stringify(fake.shown.map(a => a.name))} waited-from=${start}ms log=${JSON.stringify(fake.log)} now=${fake.closed.includes(aName)}`
    );
  }
}

function principalOf(tab) {
  return WhimsyChromiumNotifications.principalFor(tab, gServer.origin);
}

function bubble() {
  return document.getElementById(WhimsyChromiumPermissionBubble.BUBBLE_ID);
}

function chip() {
  return document.getElementById(WhimsyChromiumPermissionBubble.CHIP_ID);
}

// The page asks; resolves once the bubble is open.
async function askInPage(tab) {
  await evalIn(tab, "window.__result = 'pending'; Notification.requestPermission().then(p => (window.__result = p)); 'asked'");
  await TestUtils.waitForCondition(() => bubble()?.state == "open", "the permission bubble opens");
  return bubble();
}

async function pageResult(tab, want, message) {
  await TestUtils.waitForCondition(async () => (await evalIn(tab, "String(window.__result)")) == want, message);
}

function luminance([r, g, b]) {
  const lin = c => {
    c /= 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function contrastRatio(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

// A colour as drawn over `base` (each painted in turn on a canvas).
function drawnRGB(value, base) {
  const canvas = document.createElementNS("http://www.w3.org/1999/xhtml", "canvas");
  canvas.width = canvas.height = 1;
  const ctx = canvas.getContext("2d");
  for (const fill of [base, value]) {
    ctx.fillStyle = fill;
    ctx.fillRect(0, 0, 1, 1);
  }
  return [...ctx.getImageData(0, 0, 1, 1).data.slice(0, 3)];
}

// Text on a filled element meets WCAG AA, its fill drawn over `under`.
function assertAA(element, under, what) {
  const style = getComputedStyle(element);
  const bg = drawnRGB(style.backgroundColor, under);
  const fg = drawnRGB(style.color, `rgb(${bg.join(",")})`);
  const ratio = contrastRatio(fg, bg);
  Assert.greaterOrEqual(ratio, 4.5, `${what}: ${ratio.toFixed(2)}:1`);
}

function panelBackground(panel, dark) {
  const value = getComputedStyle(panel).getPropertyValue("--arrowpanel-background").trim();
  return `rgb(${drawnRGB(value || (dark ? "#000" : "#fff"), dark ? "#000" : "#fff").join(",")})`;
}

add_task(async function test_notifications_permission_and_show() {
  if (!requireChromium()) {
    return;
  }
  await SpecialPowers.pushPrefEnv({
    set: [["dom.webnotifications.requireuserinteraction", false]],
  });
  const fake = fakeAlerts();
  WhimsyChromiumNotifications.alertsService = fake;
  const tab = await openChromiumTab();
  const principal = principalOf(tab);
  try {
    await TestUtils.waitForCondition(
      async () => (await evalIn(tab, "typeof Notification == 'function' && Notification.permission")) == "default",
      "a Chromium page has Notification, not yet asked"
    );
    Assert.equal(
      await evalIn(tab, "navigator.permissions.query({ name: 'notifications' }).then(s => s.state)"),
      "prompt",
      "the Permissions API agrees"
    );

    // Chromium's own bubble asks, under the address bar's left icon.
    const panel = await askInPage(tab);
    Assert.ok(
      !PopupNotifications.getNotification("web-notifications", tab.linkedBrowser),
      "not Firefox's prompt"
    );
    const anchor = panel.anchorNode;
    Assert.ok(
      anchor && ["zen-site-data-icon-button", "identity-icon-box", "urlbar"].includes(anchor.id),
      `it hangs off the address bar's left icon (${anchor?.id})`
    );
    Assert.equal(
      await textOf(panel.querySelector(".whimsy-surface-title")),
      `${new URL(gServer.origin).host} wants to`,
      "its header names the site"
    );
    Assert.ok(panel.querySelector(".whimsy-surface-close"), "with a close button");
    Assert.equal(await textOf(panel.querySelector(".whimsy-permission-bubble-label")), "Show notifications", "its row");
    Assert.equal(
      panel.querySelector(".whimsy-permission-bubble-icon").getAttribute("src"),
      "chrome://browser/skin/notification-icons/desktop-notification.svg",
      "with the bell"
    );
    const buttons = [...panel.querySelectorAll(".whimsy-permission-bubble-button")];
    Assert.deepEqual(
      await Promise.all(buttons.map(b => textOf(b))),
      ["Allow", "Block"],
      "Allow, then Block"
    );
    const hidden = BrowserTestUtils.waitForEvent(panel, "popuphidden");
    EventUtils.synthesizeMouseAtCenter(buttons[0], {});
    await hidden;
    await pageResult(tab, "granted", "the page hears Allow");
    // A notification shows through Firefox's alerts.
    await evalIn(
      tab,
      "window.__events = []; const n = new Notification('Hello', { body: 'From Chromium' });" +
        "window.__n = n; for (const t of ['show', 'click', 'close']) { n.addEventListener(t, () => window.__events.push(t)); } 'made'"
    );
    await TestUtils.waitForCondition(() => fake.shown.length == 1, "the alerts service shows it");
    Assert.equal(fake.shown[0].title, "Hello", "its title");
    Assert.equal(fake.shown[0].text, "From Chromium", "its body");
    Assert.equal(fake.shown[0].principal.origin, principal.origin, "for the page's origin");
    await TestUtils.waitForCondition(
      async () => (await evalIn(tab, "window.__events.join()")) == "show",
      "the page hears show"
    );
    const other = await BrowserTestUtils.openNewForegroundTab(gBrowser, "about:blank");
    fake.fire(fake.shown[0].name, "alertclickcallback");
    Assert.equal(gBrowser.selectedTab, tab, "a click selects the tab");
    await TestUtils.waitForCondition(
      async () => (await evalIn(tab, "window.__events.join()")) == "show,click",
      "and the page hears click"
    );
    BrowserTestUtils.removeTab(other);
    Assert.equal(await evalIn(tab, "window.__n.close(); 'closed'"), "closed", "the page calls close()");
    await waitAlertClosed(fake, tab, fake.shown[0].name, "close() closes the alert");
    await TestUtils.waitForCondition(
      async () => (await evalIn(tab, "window.__events.join()")) == "show,click,close",
      "and the page hears close"
    );

    // Changed elsewhere (the site panel, Settings): the page follows.
    SitePermissions.setForPrincipal(principal, "desktop-notification", SitePermissions.BLOCK);
    await TestUtils.waitForCondition(
      async () => (await evalIn(tab, "Notification.permission")) == "denied",
      "a block made in Firefox reaches the page"
    );
    await evalIn(tab, "new Notification('Blocked'); 'made'");
    await timeout(500);
    Assert.equal(fake.shown.length, 1, "and a blocked page shows nothing");
    SitePermissions.removeFromPrincipal(principal, "desktop-notification");
    await TestUtils.waitForCondition(
      async () => (await evalIn(tab, "Notification.permission")) == "default",
      "removing it puts the page back to default"
    );
  } finally {
    fake.restore();
    SitePermissions.removeFromPrincipal(principal, "desktop-notification");
    await SpecialPowers.popPrefEnv();
    await removeTab(tab);
  }
});

add_task(async function test_notifications_shared_with_firefox_tabs() {
  if (!requireChromium()) {
    return;
  }
  // Allowed in a Firefox tab first: a new Chromium page starts granted.
  const firefoxTab = await BrowserTestUtils.openNewForegroundTab(gBrowser, "about:blank");
  const principal = principalOf(firefoxTab);
  SitePermissions.setForPrincipal(principal, "desktop-notification", SitePermissions.ALLOW);
  BrowserTestUtils.removeTab(firefoxTab);
  const tab = await openChromiumTab();
  try {
    Assert.equal(
      await evalIn(tab, "Notification.permission"),
      "granted",
      "one permission list for both engines"
    );
  } finally {
    SitePermissions.removeFromPrincipal(principal, "desktop-notification");
    await removeTab(tab);
  }
});

add_task(async function test_notifications_need_a_click_to_ask() {
  if (!requireChromium()) {
    return;
  }
  await SpecialPowers.pushPrefEnv({
    set: [
      ["dom.webnotifications.requireuserinteraction", true],
      ["permissions.desktop-notification.postPrompt.enabled", true],
    ],
  });
  const tab = await openChromiumTab();
  const principal = principalOf(tab);
  try {
    const result = await evalIn(tab, "Notification.requestPermission()");
    Assert.equal(result, "default", "without a click the page isn't asked for");
    Assert.ok(!bubble(), "and no bubble opens over it");
    Assert.ok(
      !PopupNotifications.panel.state || PopupNotifications.panel.state == "closed",
      "nor Firefox's prompt"
    );
    await TestUtils.waitForCondition(
      () => chip() && BrowserTestUtils.isVisible(chip()),
      "the \"Notifications blocked\" chip shows in the address bar instead"
    );
    Assert.equal(
      await textOf(chip().querySelector(".whimsy-permission-chip-label")),
      "Notifications blocked",
      "with its words"
    );

    // Nothing is in the list yet: a click on the chip asks in the bubble,
    // and Allow reaches the page.
    const shown = TestUtils.waitForCondition(() => bubble()?.state == "open", "the chip's click asks");
    EventUtils.synthesizeMouseAtCenter(chip(), {});
    await shown;
    const hidden = BrowserTestUtils.waitForEvent(bubble(), "popuphidden");
    EventUtils.synthesizeMouseAtCenter(bubble().querySelector(".whimsy-permission-bubble-button"), {});
    await hidden;
    Assert.equal(
      SitePermissions.getForPrincipal(principal, "desktop-notification").state,
      SitePermissions.ALLOW,
      "Allow is stored"
    );
    await TestUtils.waitForCondition(
      async () => (await evalIn(tab, "Notification.permission")) == "granted",
      "and the page hears it"
    );
    await TestUtils.waitForCondition(() => !chip(), "the chip goes once the site is allowed");
  } finally {
    SitePermissions.removeFromPrincipal(principal, "desktop-notification");
    await SpecialPowers.popPrefEnv();
    await removeTab(tab);
  }
});

add_task(async function test_notifications_bubble_block_dismiss_and_chip() {
  if (!requireChromium()) {
    return;
  }
  await SpecialPowers.pushPrefEnv({
    set: [["dom.webnotifications.requireuserinteraction", false]],
  });
  const tab = await openChromiumTab();
  const principal = principalOf(tab);
  const stored = () => SitePermissions.getForPrincipal(principal, "desktop-notification").state;
  try {
    // Esc decides nothing.
    let panel = await askInPage(tab);
    let hidden = BrowserTestUtils.waitForEvent(panel, "popuphidden");
    EventUtils.synthesizeKey("KEY_Escape", {});
    await hidden;
    await pageResult(tab, "default", "Esc: the page hears default");
    Assert.equal(stored(), SitePermissions.UNKNOWN, "and nothing is stored");
    Assert.ok(!chip(), "nor does a chip show");

    // The close button decides nothing either.
    panel = await askInPage(tab);
    hidden = BrowserTestUtils.waitForEvent(panel, "popuphidden");
    EventUtils.synthesizeMouseAtCenter(panel.querySelector(".whimsy-surface-close"), {});
    await hidden;
    await pageResult(tab, "default", "the close button: default");
    Assert.equal(stored(), SitePermissions.UNKNOWN, "still nothing stored");

    // Both buttons and the chip meet AA, light and dark.
    panel = await askInPage(tab);
    for (const dark of [false, true]) {
      await whimsySetScheme(dark);
      try {
        const under = panelBackground(panel, dark);
        for (const button of panel.querySelectorAll(".whimsy-permission-bubble-button")) {
          assertAA(button, under, `${dark ? "dark" : "light"} ${button.id}`);
        }
      } finally {
        await SpecialPowers.popPrefEnv();
      }
    }

    // Block is stored, the page hears it, and the chip shows.
    hidden = BrowserTestUtils.waitForEvent(panel, "popuphidden");
    EventUtils.synthesizeMouseAtCenter(panel.querySelector(`#${WhimsyChromiumPermissionBubble.BUBBLE_ID}-block`), {});
    await hidden;
    await pageResult(tab, "denied", "the page hears Block");
    Assert.equal(stored(), SitePermissions.BLOCK, "Block is in Firefox's permission list");
    await TestUtils.waitForCondition(() => chip() && BrowserTestUtils.isVisible(chip()), "the chip shows");
    const label = chip().querySelector(".whimsy-permission-chip-label");
    Assert.equal(await textOf(label), "Notifications blocked", "with its words");
    Assert.equal(
      chip().querySelector(".whimsy-permission-chip-icon").getAttribute("src"),
      "chrome://browser/skin/notification-icons/desktop-notification-blocked.svg",
      "and the crossed-out bell"
    );
    Assert.ok(!chip().hasAttribute("shrunk"), "its words show first");
    for (const dark of [false, true]) {
      await whimsySetScheme(dark);
      try {
        const urlbar = document.getElementById("urlbar-background") ?? gURLBar;
        const base = drawnRGB(getComputedStyle(urlbar).backgroundColor, dark ? "#000" : "#fff");
        assertAA(chip(), `rgb(${base.join(",")})`, `${dark ? "dark" : "light"} chip`);
      } finally {
        await SpecialPowers.popPrefEnv();
      }
    }

    // Like Chrome's, it shrinks to the bell (the timer's end, run now).
    const state = WhimsyEngineTabs.stateOf(tab);
    WhimsyChromiumPermissionBubble.shrinkChip(state);
    Assert.ok(chip().hasAttribute("shrunk"), "then shrinks to the bell");
    await TestUtils.waitForCondition(
      () => label.getBoundingClientRect().width < 1,
      "its words fold away"
    );
    Assert.ok(BrowserTestUtils.isVisible(chip()), "the bell stays");

    // A blocked site asked again: denied at once, no bubble.
    await evalIn(tab, "window.__result = 'pending'; Notification.requestPermission().then(p => (window.__result = p)); 'asked'");
    await pageResult(tab, "denied", "a blocked site is told at once");
    Assert.ok(!bubble(), "without a bubble");
    Assert.ok(!chip().hasAttribute("shrunk"), "and the chip says so again");
    WhimsyChromiumPermissionBubble.shrinkChip(state);

    // A click opens Firefox's own site-permission panel, for this site.
    const popupShown = BrowserTestUtils.waitForEvent(window, "popupshown", true, e => e.target.id == "permission-popup");
    EventUtils.synthesizeMouseAtCenter(chip(), {});
    await popupShown;
    const popup = document.getElementById("permission-popup");
    Assert.ok(
      popup.querySelector("[id^='permission-popup-desktop-notification']") ||
        [...popup.querySelectorAll(".permission-popup-permission-label")].some(l => /notification/i.test(l.textContent)),
      "the panel lists the site's notifications permission"
    );
    Assert.equal(
      tab.linkedBrowser.contentPrincipal.origin,
      principal.origin,
      "for the Chromium page's site"
    );
    const popupHidden = BrowserTestUtils.waitForEvent(popup, "popuphidden");
    popup.hidePopup();
    await popupHidden;
    Assert.notEqual(
      tab.linkedBrowser.contentPrincipal.origin,
      principal.origin,
      "the parked page's own principal comes back"
    );

    // Firefox tabs are unchanged: no chip there.
    const firefoxTab = await BrowserTestUtils.openNewForegroundTab(gBrowser, "about:blank");
    Assert.ok(!chip(), "a Firefox tab shows no chip");
    BrowserTestUtils.removeTab(firefoxTab);
    await TestUtils.waitForCondition(() => gBrowser.selectedTab == tab, "back on the Chromium tab");
    await TestUtils.waitForCondition(() => chip()?.hasAttribute("shrunk"), "its chip, still shrunk, comes back");

    // A new page drops it.
    svc().loadURL(state.id, gServer.url("/two"));
    await TestUtils.waitForCondition(() => !chip(), "a new page drops the chip");
  } finally {
    SitePermissions.removeFromPrincipal(principal, "desktop-notification");
    await SpecialPowers.popPrefEnv();
    await removeTab(tab);
  }
});

// A service worker registration's notifications: showNotification,
// getNotifications, and close, through Firefox's alerts. They outlive
// the page.
add_task(async function test_notifications_from_service_worker() {
  if (!requireChromium()) {
    return;
  }
  const fake = fakeAlerts();
  WhimsyChromiumNotifications.alertsService = fake;
  const probe = await BrowserTestUtils.openNewForegroundTab(gBrowser, "about:blank");
  const principal = principalOf(probe);
  BrowserTestUtils.removeTab(probe);
  SitePermissions.setForPrincipal(principal, "desktop-notification", SitePermissions.ALLOW);
  const tab = await openChromiumTab();
  const state = WhimsyEngineTabs.stateOf(tab);
  const ready =
    "navigator.serviceWorker.register('/sw.js').then(() => navigator.serviceWorker.ready)" +
    ".then(r => { window.__reg = r; return 'ready'; })";
  const list = filter =>
    `window.__reg.getNotifications(${filter || ""}).then(l => l.map(n => n.title + ':' + n.tag + ':' + JSON.stringify(n.data)).join('|'))`;
  try {
    Assert.equal(await evalIn(tab, ready, 15000), "ready", "the page has an active service worker");
    Assert.equal(
      await evalIn(
        tab,
        "window.__reg.showNotification('Hello', { body: 'From the worker', tag: 'one', data: { a: 1 } }).then(v => String(v))"
      ),
      "undefined",
      "showNotification resolves"
    );
    Assert.equal(fake.shown.length, 1, "Firefox's alerts show it");
    Assert.equal(fake.shown[0].title, "Hello", "its title");
    Assert.equal(fake.shown[0].text, "From the worker", "its body");
    Assert.equal(fake.shown[0].principal.origin, principal.origin, "for the page's origin");
    await evalIn(tab, "window.__reg.showNotification('Bye', { tag: 'two' }).then(() => 'shown')");
    Assert.equal(fake.shown.length, 2, "a second one shows");

    Assert.equal(await evalIn(tab, list()), 'Hello:one:{"a":1}|Bye:two:null', "getNotifications lists both, with data");
    Assert.equal(await evalIn(tab, list("{ tag: 'two' }")), "Bye:two:null", "and filters by tag");

    // close() on a listed one closes Firefox's alert.
    Assert.equal(
      await evalIn(tab, "window.__reg.getNotifications({ tag: 'one' }).then(l => { l[0].close(); return 'closed'; })"),
      "closed",
      "close() on a listed notification"
    );
    await waitAlertClosed(fake, tab, fake.shown[0].name, "closes the alert");
    Assert.equal(await evalIn(tab, list()), "Bye:two:null", "and it's off the list");

    // They outlive the page: a new document still lists them, and a click
    // finds the site's tab.
    await WhimsyEngineTabs.loadURLInTab(tab, gServer.url("/two"));
    await TestUtils.waitForCondition(() => state.title == "UI Two" && !state.loading, "a new page");
    Assert.equal(await evalIn(tab, ready, 15000), "ready", "the worker is still there");
    Assert.equal(await evalIn(tab, list()), "Bye:two:null", "the notification stayed");
    Assert.ok(!fake.closed.includes(fake.shown[1].name), "the page going didn't close it");
    const other = await BrowserTestUtils.openNewForegroundTab(gBrowser, "about:blank");
    fake.fire(fake.shown[1].name, "alertclickcallback");
    Assert.equal(gBrowser.selectedTab, tab, "a click selects the site's tab");
    BrowserTestUtils.removeTab(other);
    fake.fire(fake.shown[1].name, "alertfinished");
    Assert.equal(await evalIn(tab, list()), "", "a dismissed one is off the list");

    // Blocked: showNotification rejects, as Firefox's does.
    SitePermissions.setForPrincipal(principal, "desktop-notification", SitePermissions.BLOCK);
    await TestUtils.waitForCondition(
      async () => (await evalIn(tab, "Notification.permission")) == "denied",
      "the block reaches the page"
    );
    Assert.equal(
      await evalIn(tab, "window.__reg.showNotification('No').then(() => 'shown', e => e.name)"),
      "TypeError",
      "a blocked page's showNotification rejects"
    );
    Assert.equal(fake.shown.length, 2, "and shows nothing");
  } finally {
    await evalIn(tab, "window.__reg ? window.__reg.unregister().then(() => 'gone') : 'none'");
    fake.restore();
    SitePermissions.removeFromPrincipal(principal, "desktop-notification");
    await removeTab(tab);
  }
});
