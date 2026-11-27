/* Any copyright is dedicated to the Public Domain.
   https://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

// W32 Chromium parity (W11): Chromium tabs discard and sleep like WebKit
// tabs (the CefBrowser is freed, selecting the tab loads its address
// again), tell Gecko's tab unloader when they play sound, show Firefox's
// tab-crashed page when their renderer dies, and show Gecko's own context
// menu (nsContextMenu) instead of Chromium's.

const { WhimsyEngineTabs } = ChromeUtils.importESModule(
  "resource:///modules/whimsy/WhimsyEngineTabs.sys.mjs"
);
const { WhimsyChromiumSpike } = ChromeUtils.importESModule(
  "resource:///modules/whimsy/WhimsyChromiumSpike.sys.mjs"
);
const { TabUnloader } = ChromeUtils.importESModule(
  "moz-src:///browser/components/tabbrowser/TabUnloader.sys.mjs"
);

requestLongerTimeout(4);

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

// One second of silence, as a WAV data: URL: a playing <audio> the probe
// counts as sound, without making any.
function silentWav() {
  const rate = 8000;
  const samples = rate;
  const bytes = new Uint8Array(44 + samples);
  const view = new DataView(bytes.buffer);
  const ascii = (offset, s) =>
    [...s].forEach((c, i) => view.setUint8(offset + i, c.charCodeAt(0)));
  ascii(0, "RIFF");
  view.setUint32(4, 36 + samples, true);
  ascii(8, "WAVE");
  ascii(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, rate, true);
  view.setUint32(28, rate, true);
  view.setUint16(32, 1, true);
  view.setUint16(34, 8, true);
  ascii(36, "data");
  view.setUint32(40, samples, true);
  bytes.fill(128, 44); // 8-bit silence
  return `data:audio/wav;base64,${btoa(String.fromCharCode(...bytes))}`;
}

// A 4×4 red PNG.
const RED_PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAAEklEQVR4nGP4z8CAB+GTG8HSALfKY52fTcuYAAAAAElFTkSuQmCC";

// A local HTTP server: /one links to /two and has text, a text field, an
// image, and an <audio>; /two links back.
function startLocalServer() {
  const srv = Cc["@mozilla.org/network/server-socket;1"].createInstance(
    Ci.nsIServerSocket
  );
  srv.init(-1, true, -1);
  const port = srv.port;
  const connections = [];
  const wav = silentWav();
  const page = (title, heading, nextPath) =>
    `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title></head>` +
    `<body style="margin:0;padding:24px;font:20px sans-serif">` +
    `<h1 id="heading">${heading}</h1>` +
    `<p><a id="next" href="http://127.0.0.1:${port}${nextPath}" style="font-size:28px">Next page</a></p>` +
    `<p><img id="img" src="${RED_PNG}" width="80" height="80"></p>` +
    `<p><textarea id="field" rows="3" cols="30">Parity field text</textarea></p>` +
    `<p><button id="play" style="font-size:24px" onclick="document.getElementById('snd').play()">Play</button></p>` +
    `<audio id="snd" loop src="${wav}"></audio>` +
    `</body></html>`;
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
              const path = /^[A-Z]+\s+(\S+)/.exec(first)?.[1] || "/one";
              const body = path.startsWith("/two")
                ? page("Parity Two", "Second Page", "/one")
                : page("Parity One", "First Page", "/two");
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
    url: (path = "/one") => `http://127.0.0.1:${port}${path}`,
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

// A selected Chromium tab on aPath, loaded.
async function openChromiumTab(path = "/one", title = "Parity One") {
  const tab = await BrowserTestUtils.openNewForegroundTab(
    gBrowser,
    "about:blank"
  );
  const switched = await WhimsyChromiumSpike.switchTab(tab, "chromium", {
    url: gServer.url(path),
  });
  Assert.ok(
    switched,
    `the tab switched to Chromium (${stats().lastCreateTabError || ""})`
  );
  const state = WhimsyEngineTabs.stateOf(tab);
  Assert.ok(state, "the Chromium tab has engine state");
  await TestUtils.waitForCondition(
    () => state?.title == title && !state.loading,
    `Chromium loaded ${path}`
  );
  return tab;
}

function nativeMouse(type, screenX, screenY, button = 0) {
  return new Promise(resolve =>
    EventUtils.synthesizeNativeMouseEvent(
      {
        type,
        screenX,
        screenY,
        button,
        win: window,
        elementOnWidget: document.documentElement,
      },
      resolve
    )
  );
}

// The screen (CSS px) centre of an element in a Chromium page.
async function chromiumElementScreenCenter(tab, selector) {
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
  return {
    x: window.mozInnerScreenX + b.left + r.x,
    y: window.mozInnerScreenY + b.top + r.y,
  };
}

async function nativeClick(tab, selector) {
  const { x, y } = await chromiumElementScreenCenter(tab, selector);
  await nativeMouse("mousemove", x, y);
  await nativeMouse("mousedown", x, y);
  await nativeMouse("mouseup", x, y);
}

// Right-clicks an element of the page for real and waits for Gecko's
// context menu.
async function openContextMenuOn(tab, selector) {
  const popup = document.getElementById("contentAreaContextMenu");
  const shown = BrowserTestUtils.waitForEvent(popup, "popupshown");
  const { x, y } = await chromiumElementScreenCenter(tab, selector);
  await nativeMouse("mousemove", x, y);
  await nativeMouse("mousedown", x, y, 2);
  await nativeMouse("mouseup", x, y, 2);
  await shown;
  return popup;
}

async function closeContextMenu(popup) {
  const hidden = BrowserTestUtils.waitForEvent(popup, "popuphidden");
  popup.hidePopup();
  await hidden;
}

function visible(id) {
  const item = document.getElementById(id);
  return !!item && !item.hidden && !item.collapsed;
}

function enabled(id) {
  const item = document.getElementById(id);
  return !!item && !item.disabled && !item.hasAttribute("disabled");
}

async function activate(popup, id) {
  const hidden = BrowserTestUtils.waitForEvent(popup, "popuphidden");
  popup.activateItem(document.getElementById(id));
  await hidden;
}

// ---------------------------------------------------------------------------
// Discards

add_task(async function test_discard_frees_browser_and_restores_by_url() {
  if (!requireChromium()) {
    return;
  }
  const tab = await openChromiumTab("/one", "Parity One");
  const state = WhimsyEngineTabs.stateOf(tab);
  svc().loadURL(state.id, gServer.url("/two"));
  await TestUtils.waitForCondition(
    () => state.title == "Parity Two" && !state.loading,
    "Chromium went to the second page"
  );
  const closedBefore = stats().closedBrowsers;

  const other = await BrowserTestUtils.openNewForegroundTab(
    gBrowser,
    "about:blank"
  );
  const discarded = BrowserTestUtils.waitForEvent(tab, "TabBrowserDiscarded");
  gBrowser.discardBrowser(tab, true);
  await discarded;
  Assert.ok(!tab.linkedPanel, "Gecko discarded the Chromium tab");
  Assert.equal(state.id, 0, "Discarding the tab freed its CefBrowser");
  await TestUtils.waitForCondition(
    () => stats().closedBrowsers > closedBefore,
    "Chromium closed the discarded tab's browser"
  );
  Assert.equal(
    tab.linkedBrowser.currentURI.spec,
    gServer.url("/two"),
    "The discarded tab keeps the Chromium page's address"
  );
  Assert.equal(tab.label, "Parity Two", "The discarded tab keeps its title");
  Assert.equal(
    WhimsyEngineTabs.unloaderActivity(tab),
    null,
    "A discarded Chromium tab has no engine activity"
  );

  gBrowser.selectedTab = tab;
  await TestUtils.waitForCondition(
    () => state.id && state.title == "Parity Two" && !state.loading,
    "Selecting the discarded tab loads its Chromium page again"
  );
  Assert.equal(
    state.url,
    gServer.url("/two"),
    "The restored tab shows the page it was on"
  );
  Assert.equal(
    await evalIn(tab, "document.getElementById('heading').textContent"),
    "Second Page",
    "The restored page runs"
  );
  BrowserTestUtils.removeTab(other);
  BrowserTestUtils.removeTab(tab);
});

// ---------------------------------------------------------------------------
// The tab unloader

add_task(async function test_unloader_sees_chromium_sound() {
  if (!requireChromium()) {
    return;
  }
  const tab = await openChromiumTab();
  const quiet = WhimsyEngineTabs.unloaderActivity(tab);
  Assert.ok(quiet, "A Chromium tab reports its activity");
  Assert.ok(
    !quiet.audio && !quiet.capture,
    "A quiet page plays nothing and captures nothing"
  );

  await nativeClick(tab, "#play");
  await TestUtils.waitForCondition(
    () => WhimsyEngineTabs.unloaderActivity(tab)?.audio,
    "A playing <audio> makes the tab one that plays sound"
  );
  const front = await BrowserTestUtils.openNewForegroundTab(
    gBrowser,
    "about:blank"
  );
  const discardable = async () => {
    const sorted = await TabUnloader.getSortedTabs(null);
    const entry = sorted.find(t => t.tab == tab);
    return !!entry && TabUnloader.isDiscardable(entry);
  };
  Assert.ok(
    !(await discardable()),
    "A Chromium tab playing sound is never unloaded, as a Firefox tab wouldn't be"
  );

  await evalIn(tab, "document.getElementById('snd').pause(), true");
  await TestUtils.waitForCondition(
    () => WhimsyEngineTabs.unloaderActivity(tab)?.audio === false,
    "Pausing the <audio> makes the tab quiet again"
  );
  Assert.ok(
    await discardable(),
    "A quiet background Chromium tab can be unloaded"
  );
  BrowserTestUtils.removeTab(front);
  BrowserTestUtils.removeTab(tab);
});

// ---------------------------------------------------------------------------
// Crashes

add_task(async function test_crash_shows_tabcrashed_and_restores() {
  if (!requireChromium()) {
    return;
  }
  const tab = await openChromiumTab();
  const state = WhimsyEngineTabs.stateOf(tab);
  const browser = tab.linkedBrowser;
  svc().killContentProcessForTesting(state.id);
  await TestUtils.waitForCondition(
    () => browser.contentDocument?.documentURI?.startsWith("about:tabcrashed"),
    "A crashed Chromium tab shows Gecko's tab-crashed page"
  );
  Assert.equal(
    state.geckoPage,
    "tabcrashed",
    "The tab is on the tab-crashed page"
  );
  Assert.ok(
    tab.hasAttribute("crashed"),
    "The tab is marked crashed, as Gecko marks one"
  );
  Assert.ok(!tab.hasAttribute("busy"), "A crashed tab isn't left busy");

  const restore = await TestUtils.waitForCondition(
    () => browser.contentDocument?.getElementById("restoreTab"),
    "The tab-crashed page has its Restore button"
  );
  restore.click();
  await TestUtils.waitForCondition(
    () => !state.geckoPage && !state.crashed && !tab.hasAttribute("crashed"),
    "Restore puts the Chromium page back"
  );
  await TestUtils.waitForCondition(
    () => state.title == "Parity One" && !state.loading,
    "The restored Chromium page reloads"
  );
  Assert.equal(
    await evalIn(tab, "document.getElementById('heading').textContent"),
    "First Page",
    "The restored page runs"
  );

  // A background tab whose page crashed reloads when it's selected.
  const other = await BrowserTestUtils.openNewForegroundTab(
    gBrowser,
    "about:blank"
  );
  svc().killContentProcessForTesting(state.id);
  await TestUtils.waitForCondition(
    () => state.crashed,
    "The background page crashed"
  );
  Assert.ok(
    !state.geckoPage,
    "A background crash waits for the tab to be selected"
  );
  gBrowser.selectedTab = tab;
  await TestUtils.waitForCondition(
    () => !state.crashed && state.title == "Parity One" && !state.loading,
    "Selecting a crashed background tab reloads its page"
  );
  Assert.equal(await evalIn(tab, "1 + 1"), 2, "The reloaded page runs");
  BrowserTestUtils.removeTab(other);
  BrowserTestUtils.removeTab(tab);
});

// ---------------------------------------------------------------------------
// The context menu

add_task(async function test_right_click_shows_geckos_context_menu() {
  if (!requireChromium()) {
    return;
  }
  const tab = await openChromiumTab("/one", "Parity One");
  const state = WhimsyEngineTabs.stateOf(tab);
  svc().loadURL(state.id, gServer.url("/two"));
  await TestUtils.waitForCondition(
    () => state.title == "Parity Two" && !state.loading,
    "Chromium went to the second page"
  );
  await TestUtils.waitForCondition(
    () => !document.getElementById("Browser:Back").hasAttribute("disabled"),
    "The tab can go back"
  );

  // The page: Back, Reload, Save Page As…, Select All, as on a Firefox tab.
  let popup = await openContextMenuOn(tab, "#heading");
  Assert.ok(gContextMenu, "Gecko's nsContextMenu built the menu");
  for (const id of [
    "context-navigation",
    "context-back",
    "context-reload",
    "context-savepage",
    "context-selectall",
  ]) {
    Assert.ok(visible(id), `The page menu shows ${id}`);
  }
  Assert.ok(enabled("context-back"), "Back is enabled: the tab has history");
  Assert.ok(!visible("context-openlinkintab"), "No link rows off a link");
  Assert.ok(!visible("context-take-screenshot"), "No rows that need Gecko's DOM");
  await activate(popup, "context-back");
  await TestUtils.waitForCondition(
    () => state.title == "Parity One" && !state.loading,
    "Back in the context menu goes back in Chromium"
  );

  // A link: Firefox's link rows.
  popup = await openContextMenuOn(tab, "#next");
  for (const id of [
    "context-openlinkintab",
    "context-savelink",
    "context-copylink",
  ]) {
    Assert.ok(visible(id), `The link menu shows ${id}`);
  }
  Assert.equal(
    gContextMenu.linkURL,
    gServer.url("/two"),
    "The menu has the link's address"
  );
  await closeContextMenu(popup);

  // An image: Firefox's image rows.
  popup = await openContextMenuOn(tab, "#img");
  for (const id of [
    "context-viewimage",
    "context-copyimage",
    "context-copyimage-contents",
    "context-saveimage",
  ]) {
    Assert.ok(visible(id), `The image menu shows ${id}`);
  }
  await closeContextMenu(popup);

  // A text field: the edit rows, enabled by what Chromium allows, run in
  // Chromium.
  await evalIn(
    tab,
    "(f => (f.focus(), f.setSelectionRange(0, 0), true))(document.getElementById('field'))"
  );
  popup = await openContextMenuOn(tab, "#field");
  for (const id of [
    "context-undo",
    "context-cut",
    "context-copy",
    "context-paste",
    "context-delete",
    "context-selectall",
  ]) {
    Assert.ok(visible(id), `The text field menu shows ${id}`);
  }
  Assert.ok(enabled("context-selectall"), "Select All is enabled in a field");
  await activate(popup, "context-selectall");
  await TestUtils.waitForCondition(
    async () =>
      (await evalIn(
        tab,
        "(f => f.selectionEnd - f.selectionStart)(document.getElementById('field'))"
      )) == "Parity field text".length,
    "Select All in the context menu selects the field's text in Chromium"
  );
  BrowserTestUtils.removeTab(tab);
});
