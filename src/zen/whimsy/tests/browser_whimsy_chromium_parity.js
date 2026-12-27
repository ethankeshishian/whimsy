/* Any copyright is dedicated to the Public Domain.
   https://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

// W32 Chromium parity (W11): Chromium tabs discard and sleep like WebKit
// tabs (the CefBrowser is freed, selecting the tab loads its address
// again), tell Gecko's tab unloader when they play sound, show Firefox's
// tab-crashed page when their renderer dies, and show Gecko's own context
// menu (nsContextMenu) instead of Chromium's. W32 gaps: that menu's Save
// and Copy Image rows use Chromium's cookies, its frame, canvas, and
// password rows act in the right-clicked frame, its languages are
// Chromium's, sound in frames and from Web Audio counts, and the tab names
// its renderer process. W32 logins: Firefox's saved logins fill and save
// in Chromium tabs, for the main frame's own origin only.

const { WhimsyEngineTabs } = ChromeUtils.importESModule(
  "resource:///modules/whimsy/WhimsyEngineTabs.sys.mjs"
);
const { WhimsyChromiumSpike } = ChromeUtils.importESModule(
  "resource:///modules/whimsy/WhimsyChromiumSpike.sys.mjs"
);
const { WhimsyEngineLogins } = ChromeUtils.importESModule(
  "resource:///modules/whimsy/WhimsyEngineLogins.sys.mjs"
);
const { TabUnloader } = ChromeUtils.importESModule(
  "moz-src:///browser/components/tabbrowser/TabUnloader.sys.mjs"
);

requestLongerTimeout(4);
Services.scriptloader.loadSubScript(
  "chrome://mochikit/content/tests/SimpleTest/NativeKeyCodes.js", this
);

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

// W32 gaps: /frames holds /inner in an <iframe>: a heading, a red canvas, a
// password field, a button that starts Web Audio, and an <audio>. /gate sets
// a cookie that /gated.png needs (Gecko's own loads don't have it).
const RED_PNG_BYTES = atob(RED_PNG.split(",")[1]);
let gInnerLoads = 0;

function gapsResponse(path, request, wav) {
  const port = /^Host:\s*[^:\r\n]+:(\d+)/im.exec(request)?.[1] || "";
  if (path.startsWith("/login-frame")) {
    return {
      body:
        `<!doctype html><html><head><meta charset="utf-8"><title>Login Frame</title></head><body>` +
        `<form><input type="text" id="fu" name="user"><input type="password" id="fp" name="pass"></form>` +
        `<script>addEventListener("message", e => { if (e.data == "focus") {` +
        `document.getElementById("fu").focus(); parent.postMessage("frame-focused", "*"); } });</script>` +
        `</body></html>`,
    };
  }
  if (path.startsWith("/login")) {
    return {
      body:
        `<!doctype html><html><head><meta charset="utf-8"><title>Login Page</title></head><body>` +
        `<form id="form" action="/two" onsubmit="window.__submitted = true; return false;">` +
        `<input type="text" id="u" name="user"><input type="password" id="p" name="pass">` +
        `<button id="go">Sign in</button></form>` +
        `<iframe id="frame" src="http://localhost:${port}/login-frame" style="width:400px;height:200px"></iframe>` +
        `<script>addEventListener("message", e => {` +
        `if (e.data == "frame-focused") { window.__frameFocused = true; } });</script>` +
        `</body></html>`,
    };
  }
  if (path.startsWith("/frames")) {
    return {
      body:
        `<!doctype html><html><head><meta charset="utf-8"><title>Parity Frames</title></head>` +
        `<body style="margin:0;padding:16px;font:20px sans-serif"><h1 id="heading">Frames</h1>` +
        `<iframe id="fr" src="/inner" width="420" height="320" style="border:0"></iframe></body></html>`,
    };
  }
  if (path.startsWith("/inner")) {
    gInnerLoads++;
    return {
      body:
        `<!doctype html><html><head><meta charset="utf-8"><title>Inner Frame</title></head>` +
        `<body style="margin:0;padding:8px;font:20px sans-serif"><h2 id="ih">Inner heading</h2>` +
        `<canvas id="cv" width="60" height="60"></canvas>` +
        `<p><input id="pw" type="password" value="hunter2" style="font-size:20px"></p>` +
        `<p><button id="beep" style="font-size:20px">Beep</button>` +
        `<button id="iplay" style="font-size:20px" onclick="document.getElementById('isnd').play()">Play</button></p>` +
        `<audio id="isnd" loop src="${wav}"></audio>` +
        `<script>const c = document.getElementById("cv").getContext("2d");` +
        `c.fillStyle = "red"; c.fillRect(0, 0, 60, 60);` +
        `document.getElementById("beep").onclick = () => {` +
        `window.ac = new AudioContext(); const o = ac.createOscillator();` +
        `const g = ac.createGain(); g.gain.value = 0.0001;` +
        `o.connect(g).connect(ac.destination); o.start(); };</script></body></html>`,
    };
  }
  // Before /gate, which is a prefix of it.
  if (path.startsWith("/gated.png")) {
    if (/\r\ncookie:[^\r]*gate=1/i.test(request)) {
      return { type: "image/png", binary: RED_PNG_BYTES };
    }
    return { status: "403 Forbidden", type: "text/plain", body: "no cookie" };
  }
  if (path.startsWith("/gate")) {
    return {
      headers: "Set-Cookie: gate=1; Path=/\r\n",
      body:
        `<!doctype html><html><head><meta charset="utf-8"><title>Parity Gate</title></head>` +
        `<body style="margin:0;padding:24px"><img id="gimg" src="/gated.png" width="80" height="80"></body></html>`,
    };
  }
  return null;
}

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
              const gaps = gapsResponse(path, request, wav);
              const body =
                gaps?.body ??
                (path.startsWith("/two")
                  ? page("Parity Two", "Second Page", "/one")
                  : page("Parity One", "First Page", "/two"));
              const utf8 =
                gaps?.binary ??
                String.fromCharCode(...new TextEncoder().encode(body));
              const head =
                `HTTP/1.1 ${gaps?.status || "200 OK"}\r\n` +
                (gaps?.headers || "") +
                `Content-Type: ${gaps?.type || "text/html; charset=utf-8"}\r\n` +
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
    origin: `http://127.0.0.1:${port}`,
    otherOrigin: `http://localhost:${port}`,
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

// A task that closes, even when it fails, the tabs it opened and the
// menu it left open: a failure stays in its own task instead of leaving
// tabs (and a Chromium browser each) for the end-of-file check and the
// tasks after it.
function add_parity_task(fn) {
  const wrapped = async () => {
    const tabsBefore = new Set(gBrowser.tabs);
    const selectedBefore = gBrowser.selectedTab;
    try {
      await fn();
    } finally {
      const menu = document.getElementById("contentAreaContextMenu");
      if (menu && (menu.state == "open" || menu.state == "showing")) {
        const hidden = BrowserTestUtils.waitForEvent(menu, "popuphidden");
        menu.hidePopup();
        await shortcutStep(hidden, "Close the Chromium task context menu");
      }
      if (tabsBefore.has(selectedBefore) && selectedBefore.isConnected) {
        gBrowser.selectedTab = selectedBefore;
      }
      for (const tab of [...gBrowser.tabs]) {
        if (!tabsBefore.has(tab)) {
          BrowserTestUtils.removeTab(tab);
        }
      }
    }
  };
  Object.defineProperty(wrapped, "name", { value: fn.name });
  add_task(wrapped);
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

// Log names/ids explicitly: JSON.stringify(activeElement) only shows expandos.
function chromeFocusSnapshot(tab) {
  const active = document.activeElement;
  return JSON.stringify({
    activeElement: { tag: active?.localName, id: active?.id, class: active?.className },
    activeIsURLBarInput: active == gURLBar.inputField,
    browserVisibility: getComputedStyle(tab.linkedBrowser).visibility,
    documentHasFocus: document.hasFocus(), activeWindow: Services.focus.activeWindow == window,
    focused: gURLBar.focused, wrapperFocused: gURLBar.hasAttribute("focused"),
    viewOpen: gURLBar.view.isOpen, popover: gURLBar.matches(":popover-open"),
  });
}

function assertChromeReleasedForEngine() {
  // WebKit's placeholder is deliberately visibility:hidden and cannot take
  // DOM focus. Native firstResponder plus released chrome is the invariant.
  Assert.notEqual(document.activeElement, gURLBar.inputField,
    "Native page focus releases Gecko's URL-bar input");
  Assert.ok(!gURLBar.focused, "The native page does not leave a focused URL-bar wrapper");
  Assert.ok(!gURLBar.hasAttribute("focused"), "The URL-bar blur handler cleared its focused attribute");
  Assert.ok(!gURLBar.view.isOpen, "Native page focus closes the URL-bar results view");
  Assert.ok(!gURLBar.matches(":popover-open"), "Native page focus closes the URL-bar popover");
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

// Activates a row as a click would. A row inside a closed submenu (This
// Frame's rows, say) has no frame, and activateItem refuses it ("Menu item
// is hidden"), so the submenus on the way open first, as they would for a
// person. A failure still closes the menu, so the next test's right-click
// isn't swallowed by a menu left open.
async function activate(popup, id) {
  const item = document.getElementById(id);
  const hidden = BrowserTestUtils.waitForEvent(
    popup,
    "popuphidden",
    false,
    e => e.target == popup
  );
  try {
    const closed = [];
    for (let p = item.parentNode; p && p != popup; p = p.parentNode) {
      if (p.localName == "menupopup" && p.state != "open") {
        closed.unshift(p);
      }
    }
    for (const sub of closed) {
      const shown = BrowserTestUtils.waitForEvent(sub, "popupshown");
      sub.parentNode.openMenu(true);
      await shown;
    }
    popup.activateItem(item);
  } catch (e) {
    if (popup.state == "open" || popup.state == "showing") {
      popup.hidePopup();
      await hidden;
    }
    throw e;
  }
  await hidden;
}

// ---------------------------------------------------------------------------
// Native page-first shortcuts and the CEF unhandled-key callback.

// A missing native callback/load/event must fail this step, not stall the task.
async function shortcutStep(promise, message) {
  let timer;
  try {
    return await Promise.race([promise, new Promise((_resolve, reject) => {
      // eslint-disable-next-line mozilla/no-arbitrary-setTimeout
      timer = setTimeout(() => reject(new Error(`${message} timed out after 10 s`)), 10000);
    })]);
  } finally {
    clearTimeout(timer);
  }
}

// Async native evaluation can itself stall; cap the whole condition at 10 s,
// and cancel polling on success, failure, or timeout (including in-flight checks).
function shortcutCondition(condition, message) {
  return new Promise((resolve, reject) => {
    let pollTimer;
    let finished = false;
    const finish = error => {
      if (finished) return;
      finished = true;
      clearTimeout(pollTimer);
      clearTimeout(deadline);
      if (error) reject(error);
      else resolve();
    };
    // eslint-disable-next-line mozilla/no-arbitrary-setTimeout
    const deadline = setTimeout(() => finish(new Error(`${message} timed out after 10 s`)), 10000);
    const check = async () => {
      try {
        if (await condition()) {
          finish();
          return;
        }
      } catch (error) {
        finish(error);
        return;
      }
      if (!finished) {
        // Poll the real condition, with one native evaluation in flight.
        // eslint-disable-next-line mozilla/no-arbitrary-setTimeout
        pollTimer = setTimeout(check, 100);
      }
    };
    check();
  });
}

add_parity_task(async function test_native_modifier_only_keys() {
  if (!requireChromium()) {
    return;
  }
  const tab = await shortcutStep(openChromiumTab(), "Open the Chromium modifier-key tab");
  const id = WhimsyEngineTabs.stateOf(tab).id;
  const evaluate = script => shortcutStep(svc().evaluate(id, script),
    "Evaluate in the Chromium modifier-key tab");
  const nativeKey = (code, mods, chars = "") => shortcutStep(new Promise((resolve, reject) => {
    if (!EventUtils.synthesizeNativeKey(EventUtils.KEYBOARD_LAYOUT_EN_US,
      code, mods, chars, chars, resolve)) {
      reject(new Error(`Could not synthesize native key ${code}`));
    }
  }), `Chromium native modifier/key ${code}`);
  await SpecialPowers.pushPrefEnv({ set: [["zen.urlbar.replace-newtab", false]] });
  try {
    await evaluate(`
      window.__modkeys = [];
      for (const type of ['keydown', 'keyup']) {
        addEventListener(type, event => {
          __modkeys.push([event.type, event.key]);
          if (event.type == 'keydown' && [' ', 't'].includes(event.key.toLowerCase())) {
            event.preventDefault();
          }
        });
      }
      true`);
    WhimsyEngineTabs.focusTab(tab);
    await shortcutCondition(() => svc().isFocused(id), "Chromium owns native focus before modifiers");
    Assert.ok(WhimsyEngineTabs.reservedShortcutsOf(tab).some(s =>
      s.key == "t" && s.meta && !s.ctrl && !s.alt && !s.shift),
    "The modifier-key tab has the browser-first Cmd+T binding");

    // Call the helper directly: the CEF guards must not mask removal of its
    // own guard. Without that guard the flagsChanged probe raises in AppKit.
    Assert.deepEqual(JSON.parse(spike().reservedShortcutProbeForTesting(id)), {
      nil: false, flagsChanged: false, mouse: false, keyUp: false, keyDown: true,
    }, "Only a real key down can match a reserved shortcut");

    const before = { ...stats().handlerCalls };
    for (const [code, mods, key] of [
      [MAC_VK_Shift, { shiftKey: true }, "Shift"],
      [MAC_VK_Command, { metaKey: true }, "Meta"],
      [MAC_VK_Option, { altKey: true }, "Alt"],
      [MAC_VK_Control, { ctrlKey: true }, "Control"],
    ]) {
      try {
        // Gecko synthesizes ONE flagsChanged event for a modifier key,
        // unlike ordinary keys, which synthesize both down and up.
        await nativeKey(code, mods);
      } finally {
        await nativeKey(code, {});
      }
      await shortcutCondition(async () => {
        const events = JSON.parse(await evaluate("JSON.stringify(__modkeys)"));
        return ["keydown", "keyup"].every(type =>
          events.some(event => event[0] == type && event[1] == key));
      }, `Chromium's page received native ${key} down and up without crashing`);
    }
    const after = stats().handlerCalls;
    Assert.greater(after.OnPreKeyEvent ?? 0, before.OnPreKeyEvent ?? 0,
      "Modifier-only events exercised the CEF pre-key callback");
    Assert.equal(after.QueueGeckoKey ?? 0, before.QueueGeckoKey ?? 0,
      "Modifier-only events never queue a Gecko keyDown");
    Assert.equal(after.QueueNativeEdit ?? 0, before.QueueNativeEdit ?? 0,
      "Modifier-only events never queue native editing");
    Assert.ok(svc().isFocused(id), "The browser is alive and Chromium retains native focus");

    await nativeKey(MAC_VK_Space, {}, " ");
    await shortcutCondition(async () => {
      const events = JSON.parse(await evaluate("JSON.stringify(__modkeys)"));
      return ["keydown", "keyup"].every(type =>
        events.some(event => event[0] == type && event[1] == " "));
    }, "Space still reaches Chromium's page after modifier-only presses");

    const opened = BrowserTestUtils.waitForNewTab(gBrowser, "about:blank");
    const count = gBrowser.tabs.length;
    await nativeKey(MAC_VK_ANSI_T, { metaKey: true }, "t");
    const newTab = await shortcutStep(opened, "Reserved Cmd+T after modifiers opens a browser tab");
    Assert.equal(gBrowser.tabs.length, count + 1, "Reserved Cmd+T opens exactly one tab");
    Assert.ok(!JSON.parse(await evaluate("JSON.stringify(__modkeys)")).some(event =>
      event[1].toLowerCase() == "t"), "Reserved Cmd+T never reaches the page's preventDefault handler");
    BrowserTestUtils.removeTab(newTab);
  } finally {
    await SpecialPowers.popPrefEnv();
  }
});

add_parity_task(async function test_page_first_native_shortcuts() {
  if (!requireChromium()) {
    return;
  }
  const keyDown = (code, mods, chars) => shortcutStep(new Promise(resolve =>
    EventUtils.synthesizeNativeKey(EventUtils.KEYBOARD_LAYOUT_EN_US,
      code, mods, chars, chars, resolve)), `Chromium native key ${chars}`);
  const tab = await shortcutStep(openChromiumTab(), "Open and load the Chromium shortcut tab");
  const evaluate = script => shortcutStep(svc().evaluate(
    WhimsyEngineTabs.stateOf(tab).id, script), "Evaluate in the Chromium shortcut tab");
  const url = tab.linkedBrowser.currentURI.spec;
  const commands = [];
  const onCommand = event => commands.push(event.target.id);
  document.addEventListener("command", onCommand, true);
  await shortcutStep(SpecialPowers.pushPrefEnv({ set: [
    ["whimsy.feature.copy", true], ["zen.urlbar.replace-newtab", false],
  ] }), "Chromium shortcut preferences: SpecialPowers.pushPrefEnv");
  try {
    closeToasts(window);
    await TestUtils.waitForCondition(() => !gZenUIManager.toasts.getToasts({ includeClosing: true }).length, "Previous toasts closed");
    await evaluate(`
      document.body.innerHTML = '<input id="editor" value="Chromium editor copy">';
      window.__keys = [];
      window.__block = false;
      addEventListener('keydown', e => {
        __keys.push(e.key.toLowerCase());
        if (__block && e.metaKey && ['a', 'b', 'c', 'k', 't', 'x', 'v', 'z'].includes(e.key.toLowerCase())) e.preventDefault();
        if (__block && e.key.toLowerCase() == 'j') e.preventDefault();
      }); true`);
    WhimsyEngineTabs.focusTab(tab);
    SpecialPowers.clipboardCopyString("");
    await keyDown(MAC_VK_ANSI_C, { metaKey: true, shiftKey: true }, "C");
    await TestUtils.waitForCondition(() => SpecialPowers.getClipboardData("text/plain") == url, "CEF's unhandled Cmd+Shift+C copies the real Chromium URL");
    await TestUtils.waitForCondition(() => gZenUIManager.toasts.getToasts().some(t => t.messageId.startsWith("whimsy-copy")), "Unhandled copy shows its toast");
    Assert.equal(commands.filter(id => id == "cmd_zenCopyCurrentURL").length, 1, "CEF forwards the unhandled key exactly once");
    Assert.ok(JSON.parse(await evaluate("JSON.stringify(__keys)")).includes("c"), "Chromium saw the shortcut first");
    closeToasts(window);
    await TestUtils.waitForCondition(() => !gZenUIManager.toasts.getToasts({ includeClosing: true }).length, "Copy toast closed");

    commands.length = 0;
    await evaluate("window.__keys = []; window.__block = true; true");
    SpecialPowers.clipboardCopyString("page-handled sentinel");
    for (const [code, mods, chars] of [
      [MAC_VK_ANSI_B, { metaKey: true }, "b"],
      [MAC_VK_ANSI_K, { metaKey: true }, "k"],
      [MAC_VK_ANSI_C, { metaKey: true, shiftKey: true }, "C"],
      [MAC_VK_ANSI_C, { metaKey: true }, "c"],
      [MAC_VK_ANSI_J, {}, "j"],
    ]) {
      await keyDown(code, mods, chars);
    }
    await TestUtils.waitForCondition(async () => {
      const seen = JSON.parse(await evaluate("JSON.stringify(__keys)"));
      return ["b", "k", "c", "j"].every(k => seen.includes(k)) &&
        seen.filter(k => k == "c").length == 2;
    }, "Chromium delivered all page-first keys to the preventDefault handler");
    Assert.ok(!commands.includes("cmd_zenCopyCurrentURL"), "Handled Chromium copy never reaches Gecko");
    Assert.equal(SpecialPowers.getClipboardData("text/plain"), "page-handled sentinel", "Handled copy leaves the clipboard alone");
    Assert.equal(gZenUIManager.toasts.getToasts().length, 0, "Handled copy shows no toast");

    // Prevented native editing must not queue a frame command, even with a
    // real editable selection. Undo/redo are particularly sensitive to doubles.
    await evaluate("editor.focus(); editor.setSelectionRange(2, 5); true");
    WhimsyEngineTabs.focusTab(tab);
    const blockedEditsBefore = stats().handlerCalls.QueueNativeEdit ?? 0;
    for (const [code, mods, chars] of [
      [MAC_VK_ANSI_A, { metaKey: true }, "a"],
      [MAC_VK_ANSI_C, { metaKey: true }, "c"],
      [MAC_VK_ANSI_X, { metaKey: true }, "x"],
      [MAC_VK_ANSI_V, { metaKey: true }, "v"],
      [MAC_VK_ANSI_Z, { metaKey: true }, "z"],
      [MAC_VK_ANSI_Z, { metaKey: true, shiftKey: true }, "Z"],
    ]) {
      await keyDown(code, mods, chars);
    }
    await keyDown(MAC_VK_ANSI_J, {}, "j");
    // The handler also prevents the barrier's text insertion into the field.
    const blocked = JSON.parse(await evaluate("JSON.stringify({value: editor.value, start: editor.selectionStart, end: editor.selectionEnd})"));
    Assert.equal(stats().handlerCalls.QueueNativeEdit ?? 0, blockedEditsBefore,
      "preventDefault never queues a native edit command");
    Assert.equal(SpecialPowers.getClipboardData("text/plain"), "page-handled sentinel", "Prevented edit chords keep the clipboard");
    Assert.deepEqual(blocked, { value: "Chromium editor copy", start: 2, end: 5 },
      "Prevented editing preserves the field and its selection");
    await evaluate("editor.blur(); true");

    const reserved = WhimsyEngineTabs.reservedShortcutsOf(tab);
    info(`Chromium reserved shortcuts sent to tab: ${JSON.stringify(reserved)}`);
    info(`Chromium engine tab focused before Cmd+T: ${svc().isFocused(WhimsyEngineTabs.stateOf(tab).id)}`);
    info(`Chromium keyboard callbacks before Cmd+T: ${JSON.stringify(stats().handlerCalls)}`);
    Assert.ok(reserved.some(s => s.key == "t" && s.meta && !s.ctrl && !s.alt && !s.shift),
      "The Chromium tab received the reserved accel+t binding");
    Assert.ok(svc().isFocused(WhimsyEngineTabs.stateOf(tab).id), "CEF owns native focus before reserved Cmd+T");
    // This assertion concerns TabOpen, not whether the new tab navigates.
    // The about:blank mode resolves on TabOpen even for an unloaded new tab.
    const opened = BrowserTestUtils.waitForNewTab(gBrowser, "about:blank");
    const count = gBrowser.tabs.length;
    let newTab;
    try {
      await keyDown(MAC_VK_ANSI_T, { metaKey: true }, "t");
      newTab = await shortcutStep(opened, "Reserved Chromium Cmd+T must open a new tab");
    } finally {
      // Also emit on a timeout, to distinguish monitor/focus/CEF delivery
      // from an opened tab whose navigation did not satisfy the old waiter.
      info(`Chromium Cmd+T result: tabs=${gBrowser.tabs.length}, before=${count}, commands=${JSON.stringify(commands)}, callbacks=${JSON.stringify(stats().handlerCalls)}`);
    }
    Assert.equal(gBrowser.tabs.length, count + 1, "Reserved Cmd+T opens one tab");
    Assert.ok(!JSON.parse(await evaluate("JSON.stringify(__keys)")).includes("t"), "Chromium never receives reserved Cmd+T");
    BrowserTestUtils.removeTab(newTab);
    gBrowser.selectedTab = tab;

    await evaluate("window.__block = false; document.getElementById('editor').focus(); true");
    WhimsyEngineTabs.focusTab(tab);
    const callsBeforeSelect = { ...stats().handlerCalls };
    await keyDown(MAC_VK_ANSI_A, { metaKey: true }, "a");
    try {
      await shortcutCondition(async () => JSON.parse(await evaluate(
        "JSON.stringify(editor.selectionStart == 0 && editor.selectionEnd == editor.value.length)")),
      "Plain Cmd+A selects the whole Chromium field");
    } finally {
      info(`Chromium after Cmd+A: ${await evaluate("JSON.stringify({ active: document.activeElement?.id, start: editor.selectionStart, end: editor.selectionEnd, keys: __keys })")}, callbacks before=${JSON.stringify(callsBeforeSelect)} after=${JSON.stringify(stats().handlerCalls)}, keyboard events=${JSON.stringify(stats().keyboardEvents)}`);
    }
    Assert.equal(stats().handlerCalls["NativeEdit.selectAll"] - (callsBeforeSelect["NativeEdit.selectAll"] ?? 0), 1,
      "Declined Cmd+A runs one focused-frame Select All");
    Assert.equal(stats().handlerCalls.QueueGeckoKey ?? 0, callsBeforeSelect.QueueGeckoKey ?? 0,
      "A native edit is not also queued to Gecko");
    const callsBeforeCopy = { ...stats().handlerCalls };
    await keyDown(MAC_VK_ANSI_C, { metaKey: true }, "c");
    try {
      await shortcutCondition(() => SpecialPowers.getClipboardData("text/plain") == "Chromium editor copy", "Plain Cmd+C copies the Chromium field selection");
    } finally {
      info(`Chromium Cmd+C state: focused=${WhimsyEngineTabs.isTabFocused(tab)}, cmd_copy disabled=${document.getElementById("cmd_copy").getAttribute("disabled")}, clipboard=${JSON.stringify(SpecialPowers.getClipboardData("text/plain"))}, callbacks before=${JSON.stringify(callsBeforeCopy)} after=${JSON.stringify(stats().handlerCalls)}, keyboard events=${JSON.stringify(stats().keyboardEvents)}, page keys=${await evaluate("JSON.stringify(__keys)")}`);
    }
    Assert.equal(stats().handlerCalls["NativeEdit.copy"] - (callsBeforeCopy["NativeEdit.copy"] ?? 0), 1,
      "Declined Cmd+C runs one focused-frame Copy");
    Assert.equal(stats().handlerCalls.QueueGeckoKey ?? 0, callsBeforeCopy.QueueGeckoKey ?? 0,
      "Cmd+C does not also queue key_copy/goDoCommand in Gecko");

    // The Edit menu uses the same command entry point, without a key event.
    SpecialPowers.clipboardCopyString("Chromium menu sentinel");
    goUpdateCommand("cmd_copy");
    Assert.ok(!document.getElementById("cmd_copy").hasAttribute("disabled"),
      "The Edit-menu Copy command is enabled with Chromium native focus");
    goDoCommand("cmd_copy");
    await shortcutCondition(() => SpecialPowers.getClipboardData("text/plain") == "Chromium editor copy",
      "Edit-menu cmd_copy copies the focused Chromium selection");
    SpecialPowers.clipboardCopyString("Chromium cut sentinel");
    await keyDown(MAC_VK_ANSI_X, { metaKey: true }, "x");
    await shortcutCondition(async () =>
      SpecialPowers.getClipboardData("text/plain") == "Chromium editor copy" &&
      (await evaluate("document.getElementById('editor').value")) == "",
    "Cmd+X cuts the Chromium selection to the clipboard");
    await keyDown(MAC_VK_ANSI_V, { metaKey: true }, "v");
    await shortcutCondition(async () =>
      (await evaluate("document.getElementById('editor').value")) == "Chromium editor copy",
    "Cmd+V restores the cut Chromium text");

    const editCounts = { ...stats().handlerCalls };
    await keyDown(MAC_VK_ANSI_Z, { metaKey: true }, "z");
    await shortcutCondition(async () => (await evaluate("editor.value")) == "",
      "Cmd+Z undoes the Chromium paste once");
    await keyDown(MAC_VK_ANSI_Z, { metaKey: true, shiftKey: true }, "Z");
    await shortcutCondition(async () => (await evaluate("editor.value")) == "Chromium editor copy",
      "Cmd+Shift+Z redoes the Chromium paste once");
    for (const command of ["undo", "redo"]) {
      Assert.equal(stats().handlerCalls[`NativeEdit.${command}`] - (editCounts[`NativeEdit.${command}`] ?? 0), 1,
        `One frame ${command} per native chord`);
    }

    // Typed text, not a scripted value: a scripted value keeps the page-URL
    // state, and the URL bar then copies the page's URL instead.
    gURLBar.focus();
    gURLBar.select();
    EventUtils.sendString("Chromium URL bar copy", window);
    gURLBar.inputField.select();
    Assert.ok(!WhimsyEngineTabs.isTabFocused(tab), "The URL bar released Chromium native focus");
    SpecialPowers.clipboardCopyString("Chromium chrome sentinel");
    goDoCommand("cmd_copy");
    await shortcutCondition(() => SpecialPowers.getClipboardData("text/plain") == "Chromium URL bar copy",
      "cmd_copy with the URL bar focused copies Gecko chrome text");
    Assert.equal(await evaluate("document.getElementById('editor').value"), "Chromium editor copy",
      "Chrome copy leaves the Chromium editor intact");
  } finally {
    gURLBar.view.close();
    gURLBar.handleRevert();
    SpecialPowers.clipboardCopyString("");
    document.removeEventListener("command", onCommand, true);
    closeToasts(window);
    await shortcutStep(SpecialPowers.popPrefEnv(), "Chromium shortcut preferences: SpecialPowers.popPrefEnv");
  }
});

// ---------------------------------------------------------------------------
// Shared overlay masks

add_parity_task(async function test_chromium_rounded_toast_exits_clear_exclusions() {
  if (!requireChromium()) {
    return;
  }
  const tab = await shortcutStep(openChromiumTab(), "Open the Chromium toast tab");
  const realService = svc();
  const frames = [], sentSources = [];
  const logFrame = phase => {
    const sources = [];
    const current = WhimsyEngineTabs.collectOverlayExclusions(window, sources);
    info(`Chromium toast ${phase}: ${JSON.stringify({ frame: frames.at(-1),
      sentSources: sentSources.at(-1), current, sources,
      containerChildren: document.getElementById("zen-toast-container").children.length,
      urlbarFocused: gURLBar.focused, urlbarOpen: gURLBar.view.isOpen })}`);
  };
  WhimsyChromiumSpike._service = new Proxy(Object.create(null), {
    get(_target, key) {
      if (key == "setFrame") {
        return (...args) => {
          frames.push(JSON.parse(args[6]));
          const sources = [];
          WhimsyEngineTabs.collectOverlayExclusions(window, sources);
          sentSources.push(sources);
          return realService.setFrame(...args);
        };
      }
      const value = realService[key];
      return typeof value == "function" ? value.bind(realService) : value;
    },
  });
  try {
    await SpecialPowers.pushPrefEnv({ set: [["ui.prefersReducedMotion", 0]] });
    closeToasts(window);
    await TestUtils.waitForCondition(() => !gZenUIManager.toasts.getToasts({ includeClosing: true }).length,
      "Previous Chromium toasts closed");
    for (const dark of [false, true]) {
      await shortcutStep(whimsySetScheme(dark), "Apply the Chromium toast colour scheme");
      try {
        // Exercise both routes from a typed, open results view.
        for (const route of ["focusTab", "native click"]) {
          gURLBar.select();
          EventUtils.sendString("Chromium focus reconciliation", window);
          await TestUtils.waitForCondition(() => gURLBar.focused && gURLBar.view.isOpen &&
            gURLBar.matches(":popover-open"), "Chromium starts with focused, open URL-bar results");
          info(`Chromium before ${route}: ${chromeFocusSnapshot(tab)}`);
          if (route == "focusTab") {
            WhimsyEngineTabs.focusTab(tab);
          } else {
            await shortcutStep(realService.evaluate(WhimsyEngineTabs.stateOf(tab).id,
              "window.focusClicks = 0; addEventListener('mousedown', () => ++window.focusClicks, { once: true }); true"),
            "Install the Chromium focus-click observer");
            const page = WhimsyEngineTabs.measureBrowserRect(window, tab.linkedBrowser);
            const x = page.x + page.width * 0.8, y = page.y + page.height * 0.8;
            Assert.equal(WhimsyEngineTabs.hitTestAtTab(tab, x, y), "chromium", "The focus click lands on the uncovered native page");
            for (const type of ["mousemove", "mousedown", "mouseup"]) {
              await shortcutStep(nativeMouse(type, window.mozInnerScreenX + x, window.mozInnerScreenY + y),
                `Chromium focus ${type}`);
            }
            await shortcutCondition(async () => (await shortcutStep(realService.evaluate(
              WhimsyEngineTabs.stateOf(tab).id, "window.focusClicks"), "Read Chromium focus clicks")) == 1,
            "The focus click reaches Chromium once");
          }
          info(`Chromium after ${route}: ${chromeFocusSnapshot(tab)}`);
          await TestUtils.waitForCondition(() => !gURLBar.focused && !gURLBar.view.isOpen &&
            !gURLBar.matches(":popover-open"), "Chromium page focus releases and collapses the URL bar");
          assertChromeReleasedForEngine();
          Assert.ok(WhimsyEngineTabs.isTabFocused(tab), "Chromium retains native focus after the chrome handoff");
        }
        await TestUtils.waitForCondition(() => frames.at(-1)?.length == 0,
          "The collapsed URL bar leaves no Chromium paint exclusion");
        const toast = gZenUIManager.toasts.open("whimsy-copy-toast", {
          timeout: 0, l10nArgs: { count: 1, stripped: "no" },
        });
        try {
          await shortcutStep(toast.shown, "Chromium toast entrance");
          await TestUtils.waitForCondition(() => frames.at(-1)?.some(r => r[4] > 0),
            "Chromium receives the rounded toast paint region automatically");
          logFrame("shown");
          Assert.ok(frames.at(-1).every(r => r[4] == "hit" || r[4] > 0),
            "Chromium has no rectangular paint wrapper behind the toast");
          await whimsyShot(`chromium-copy-toast-${dark ? "dark" : "light"}`);
          await shortcutStep(toast.close(), "Chromium toast exit");
          logFrame("exit finished");
          try {
            await TestUtils.waitForCondition(() => frames.at(-1)?.length == 0,
              "The final Chromium toast exit sends an empty native exclusion list");
          } finally {
            logFrame("final");
          }
          Assert.deepEqual(WhimsyEngineTabs.collectOverlayExclusions(window), [],
            "The empty toast container leaves no Chromium hole");
        } finally {
          await toast.close({ instant: true });
        }
      } finally {
        await SpecialPowers.popPrefEnv();
      }
    }
  } finally {
    WhimsyChromiumSpike._service = realService;
    gURLBar.view.close();
    gURLBar.handleRevert();
    await SpecialPowers.popPrefEnv();
  }
});

// ---------------------------------------------------------------------------
// Discards

add_parity_task(async function test_discard_frees_browser_and_restores_by_url() {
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

add_parity_task(async function test_unloader_sees_chromium_sound() {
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

add_parity_task(async function test_crash_shows_tabcrashed_and_restores() {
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
    // Its buttons answer clicks once the page's DOMContentLoaded handler has
    // run. The page is in this process, so a document past "loading" has
    // finished that dispatch. (An error page never reaches "complete".)
    () =>
      browser.contentDocument &&
      browser.contentDocument.readyState != "loading" &&
      browser.contentDocument.getElementById("restoreTab"),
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

add_parity_task(async function test_right_click_shows_geckos_context_menu() {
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
  // Only Windows and Linux group Back, Forward, and Reload in
  // context-navigation; macOS's menu has no such group.
  let popup = await openContextMenuOn(tab, "#heading");
  Assert.ok(gContextMenu, "Gecko's nsContextMenu built the menu");
  for (const id of [
    ...(AppConstants.platform == "macosx" ? [] : ["context-navigation"]),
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

// ---------------------------------------------------------------------------
// W32 gaps: the rows that need the engine's frame, its cookies, or its
// checker; per-frame sound; and the renderer's process.

const { Subprocess } = ChromeUtils.importESModule(
  "resource://gre/modules/Subprocess.sys.mjs"
);
const { Downloads } = ChromeUtils.importESModule(
  "resource://gre/modules/Downloads.sys.mjs"
);

// The screen centre of the element aExpr names in the page's script (`fr`
// is the <iframe>'s document when it has one).
async function screenCenterOf(tab, expr) {
  const state = WhimsyEngineTabs.stateOf(tab);
  const r = JSON.parse(
    await evalIn(
      tab,
      `JSON.stringify((() => {
        const frame = document.getElementById("fr");
        const fr = frame ? frame.contentDocument : document;
        const off = frame ? frame.getBoundingClientRect() : { left: 0, top: 0 };
        const r = (${expr}).getBoundingClientRect();
        return { x: off.left + r.left + r.width / 2, y: off.top + r.top + r.height / 2 };
      })())`
    )
  );
  const b = state.browser.getBoundingClientRect();
  return {
    x: window.mozInnerScreenX + b.left + r.x,
    y: window.mozInnerScreenY + b.top + r.y,
  };
}

async function rightClickAt(expr, tab) {
  const popup = document.getElementById("contentAreaContextMenu");
  const shown = BrowserTestUtils.waitForEvent(popup, "popupshown");
  const { x, y } = await screenCenterOf(tab, expr);
  await nativeMouse("mousemove", x, y);
  await nativeMouse("mousedown", x, y, 2);
  await nativeMouse("mouseup", x, y, 2);
  await shown;
  return popup;
}

async function clickAt(expr, tab) {
  const { x, y } = await screenCenterOf(tab, expr);
  await nativeMouse("mousemove", x, y);
  await nativeMouse("mousedown", x, y);
  await nativeMouse("mouseup", x, y);
}

function clipboardHasImage() {
  return Services.clipboard.hasDataMatchingFlavors(
    ["image/png", "application/x-moz-nativeimage"],
    Ci.nsIClipboard.kGlobalClipboard
  );
}

// Save … As: the engine downloads aURL, and Firefox's Save dialog (the mock
// file picker) asks where, even with the download folder pref on.
async function saveThroughMenu(popup, rowId, leaf) {
  const dir = PathUtils.join(PathUtils.tempDir, `whimsy-gaps-${Date.now()}`);
  await IOUtils.makeDirectory(dir);
  const target = PathUtils.join(dir, leaf);
  await SpecialPowers.pushPrefEnv({
    set: [
      ["browser.download.useDownloadDir", true],
      ["browser.download.alwaysOpenPanel", false],
    ],
  });
  const MockFilePicker = SpecialPowers.MockFilePicker;
  MockFilePicker.init(window.browsingContext);
  let picked = 0;
  MockFilePicker.showCallback = () => {
    picked++;
  };
  MockFilePicker.returnValue = MockFilePicker.returnOK;
  MockFilePicker.setFiles([new FileUtils.File(target)]);
  const list = await Downloads.getList(Downloads.ALL);
  const added = [];
  const view = { onDownloadAdded: d => added.push(d) };
  await list.addView(view);
  try {
    await activate(popup, rowId);
    try {
      // Chromium, like Firefox, finishes a download only after macOS has
      // recorded where the file came from, through Spotlight's server,
      // which can take seconds to answer. The bytes are already in place,
      // so the wait covers that, not the transfer.
      await TestUtils.waitForCondition(
        () => added.some(d => d.target.path == target && d.stopped),
        `${rowId} saved through the engine`,
        250,
        240
      );
    } catch (e) {
      // Where it stopped, in the failure itself (the harness prints only
      // that): Firefox's downloads, what the folder holds (a .crdownload or
      // the final name, and how much of it), and the last of what Chromium
      // said.
      let files = [];
      try {
        for (const path of await IOUtils.getChildren(dir)) {
          const info = await IOUtils.stat(path).catch(() => null);
          files.push(`${PathUtils.filename(path)}:${info?.size ?? "?"}`);
        }
      } catch (x) {
        files = [`unreadable: ${x}`];
      }
      const downloads = added.map(d => ({
        path: d.target.path == target ? "<target>" : d.target.path,
        stopped: d.stopped,
        succeeded: d.succeeded,
        error: d.error?.message,
        bytes: d.currentBytes,
      }));
      const log = (stats().downloadLog || []).slice(-6).map(l => {
        const { fullPath, ...rest } = l;
        return fullPath == target ? { ...rest, fullPath: "<target>" } : l;
      });
      throw new Error(
        `${e?.message ?? e} [folder ${JSON.stringify(files)}; downloads ${JSON.stringify(
          downloads
        )}; Chromium ${JSON.stringify(log)}]`
      );
    }
    const download = added.find(d => d.target.path == target);
    Assert.ok(download.succeeded, `${rowId}'s download succeeded`);
    Assert.equal(picked, 1, `${rowId} asked where to save`);
    return await IOUtils.read(target);
  } finally {
    await list.removeView(view);
    for (const d of added) {
      await list.remove(d);
      await d.finalize(true).catch(() => {});
    }
    MockFilePicker.cleanup();
    await SpecialPowers.popPrefEnv();
    await IOUtils.remove(dir, { recursive: true, ignoreAbsent: true });
  }
}

function isPNG(bytes) {
  return (
    bytes.length > 8 &&
    String.fromCharCode(bytes[1], bytes[2], bytes[3]) == "PNG"
  );
}

add_parity_task(async function test_save_and_copy_use_the_engines_cookies() {
  if (!requireChromium()) {
    return;
  }
  const tab = await openChromiumTab("/gate", "Parity Gate");
  await TestUtils.waitForCondition(
    async () =>
      (await evalIn(tab, "document.getElementById('gimg').naturalWidth")) == "4",
    "The cookie-gated image loaded in Chromium"
  );

  let popup = await rightClickAt(`document.getElementById("gimg")`, tab);
  Assert.ok(visible("context-saveimage"), "The image menu shows Save Image As…");
  const bytes = await saveThroughMenu(popup, "context-saveimage", "gated.png");
  Assert.ok(isPNG(bytes), "Save Image As… saved the image the page's cookie unlocks");

  SpecialPowers.clipboardCopyString("not an image");
  popup = await rightClickAt(`document.getElementById("gimg")`, tab);
  await activate(popup, "context-copyimage-contents");
  // Copy Image downloads through Chromium too, which waits on macOS's
  // metadata (Spotlight) like the save above.
  await TestUtils.waitForCondition(
    clipboardHasImage,
    "Copy Image copied the cookie-gated image",
    250,
    240
  );
  BrowserTestUtils.removeTab(tab);
});

add_parity_task(async function test_frame_canvas_and_password_rows() {
  if (!requireChromium()) {
    return;
  }
  const tab = await openChromiumTab("/frames", "Parity Frames");
  const state = WhimsyEngineTabs.stateOf(tab);
  await TestUtils.waitForCondition(
    async () =>
      (await evalIn(
        tab,
        "document.getElementById('fr').contentDocument?.title || ''"
      )) == "Inner Frame",
    "The frame loaded"
  );

  // The frame submenu, about the frame.
  let popup = await rightClickAt(`fr.getElementById("ih")`, tab);
  Assert.ok(gContextMenu.inFrame, "The menu knows the click was in a frame");
  Assert.ok(visible("frame"), "The This Frame submenu shows");
  Assert.equal(
    gContextMenu.contentData.docLocation,
    gServer.url("/inner"),
    "The frame rows act on the frame's address"
  );
  for (const id of [
    "context-showonlythisframe",
    "context-openframeintab",
    "context-reloadframe",
    "context-bookmarkframe",
    "context-saveframe",
  ]) {
    Assert.ok(!document.getElementById(id).hidden, `The frame submenu has ${id}`);
  }
  for (const id of [
    "context-printframe",
    "context-viewframeinfo",
    "context-frameOsPid",
  ]) {
    Assert.ok(!visible(id), `${id} (Gecko's DOM of the frame) isn't shown`);
  }
  const loads = gInnerLoads;
  await activate(popup, "context-reloadframe");
  await TestUtils.waitForCondition(
    () => gInnerLoads > loads,
    "Reload Frame reloads the frame in Chromium"
  );
  Assert.equal(state.title, "Parity Frames", "Only the frame reloaded");
  await TestUtils.waitForCondition(
    async () =>
      (await evalIn(
        tab,
        "document.getElementById('fr').contentDocument?.readyState || ''"
      )) == "complete",
    "The frame loaded again"
  );

  // A canvas: Firefox's canvas rows, from the canvas's pixels.
  popup = await rightClickAt(`fr.getElementById("cv")`, tab);
  Assert.ok(gContextMenu.onCanvas, "The menu knows a canvas was clicked");
  Assert.ok(visible("context-copyimage-contents"), "Copy Image shows for a canvas");
  SpecialPowers.clipboardCopyString("not an image");
  const canvasFrame = stats().lastContextFrame;
  await activate(popup, "context-copyimage-contents");
  await TestUtils.waitForCondition(
    clipboardHasImage,
    // Which frame the right-click named (CEF's, and the one matching the
    // menu's frame address), should the copy read the wrong document.
    `Copy Image copied the canvas (frame ${JSON.stringify(canvasFrame)})`
  );
  popup = await rightClickAt(`fr.getElementById("cv")`, tab);
  const opened = BrowserTestUtils.waitForNewTab(gBrowser, url =>
    url.startsWith("data:image/png")
  );
  await activate(popup, "context-viewimage");
  BrowserTestUtils.removeTab(await opened);
  gBrowser.selectedTab = tab;

  // A password field: Reveal Password, checked once revealed.
  popup = await rightClickAt(`fr.getElementById("pw")`, tab);
  Assert.ok(visible("context-reveal-password"), "Reveal Password shows");
  Assert.ok(
    !document.getElementById("context-reveal-password").hasAttribute("checked"),
    "It isn't checked yet"
  );
  await activate(popup, "context-reveal-password");
  const typeOf = () =>
    evalIn(tab, "document.getElementById('fr').contentDocument.getElementById('pw').type");
  await TestUtils.waitForCondition(
    async () => (await typeOf()) == "text",
    "Reveal Password shows the password"
  );
  popup = await rightClickAt(`fr.getElementById("pw")`, tab);
  Assert.ok(
    document.getElementById("context-reveal-password").hasAttribute("checked"),
    "Reveal Password is checked while revealed"
  );
  await activate(popup, "context-reveal-password");
  await TestUtils.waitForCondition(
    async () => (await typeOf()) == "password",
    "Reveal Password again hides it"
  );
  BrowserTestUtils.removeTab(tab);
});

add_parity_task(async function test_spell_languages_follow_the_menu() {
  if (!requireChromium()) {
    return;
  }
  const tab = await openChromiumTab();
  const state = WhimsyEngineTabs.stateOf(tab);
  const languages = JSON.parse(svc().spellLanguages(state.id));
  Assert.ok(languages.list.length, "The engine lists its spelling languages");
  await evalIn(tab, "(f => (f.focus(), true))(document.getElementById('field'))");
  const popup = await openContextMenuOn(tab, "#field");
  if (InlineSpellCheckerUI.canSpellCheck) {
    Assert.deepEqual(
      InlineSpellCheckerUI.mRemote.dictionaryList,
      languages.list,
      "The Languages submenu lists the engine's languages"
    );
  }
  await closeContextMenu(popup);
  const pick = languages.list.find(l => !languages.current.includes(l));
  if (pick) {
    try {
      svc().setSpellLanguages(state.id, JSON.stringify([pick]));
      Assert.deepEqual(
        JSON.parse(svc().spellLanguages(state.id)).current,
        [pick],
        "Choosing a language makes it the engine's"
      );
    } finally {
      svc().setSpellLanguages(state.id, "[]");
    }
  }
  Assert.throws(
    () => svc().editCommand(state.id, "ignoreWords", JSON.stringify(["zqxwhimsyprobe"])),
    /NS_ERROR_NOT_AVAILABLE/,
    "Chromium has no page spelling document to ignore Firefox's words in (macOS's dictionary stays as it was)"
  );
  BrowserTestUtils.removeTab(tab);
});

add_parity_task(async function test_web_audio_and_frame_sound() {
  if (!requireChromium()) {
    return;
  }
  const tab = await openChromiumTab("/frames", "Parity Frames");
  await TestUtils.waitForCondition(
    async () =>
      (await evalIn(
        tab,
        "document.getElementById('fr').contentDocument?.readyState || ''"
      )) == "complete",
    "The frame loaded"
  );
  const inner = js =>
    evalIn(tab, `(d => (${js}))(document.getElementById('fr').contentDocument)`);

  await clickAt(`fr.getElementById("iplay")`, tab);
  await TestUtils.waitForCondition(
    () => WhimsyEngineTabs.unloaderActivity(tab)?.audio,
    "An <audio> playing in a frame makes the tab one that plays sound"
  );
  await inner("d.getElementById('isnd').pause(), true");
  await TestUtils.waitForCondition(
    () => WhimsyEngineTabs.unloaderActivity(tab)?.audio === false,
    "Pausing it makes the tab quiet"
  );

  await clickAt(`fr.getElementById("beep")`, tab);
  await TestUtils.waitForCondition(
    () => WhimsyEngineTabs.unloaderActivity(tab)?.audio,
    "Web Audio in a frame makes the tab one that plays sound"
  );
  await inner("d.defaultView.ac.close(), true");
  await TestUtils.waitForCondition(
    () => WhimsyEngineTabs.unloaderActivity(tab)?.audio === false,
    "Closing the AudioContext makes the tab quiet"
  );
  BrowserTestUtils.removeTab(tab);
});

add_parity_task(async function test_activity_names_the_renderer_process() {
  if (!requireChromium()) {
    return;
  }
  const tab = await openChromiumTab();
  const state = WhimsyEngineTabs.stateOf(tab);
  let activity = null;
  try {
    await TestUtils.waitForCondition(() => {
      activity = JSON.parse(svc().tabActivity(state.id));
      return activity.pid > 0;
    }, "The tab names its content process");
  } catch (e) {
    // Which of the two sources (the frame's child id, the task manager's
    // memory) failed to name it.
    throw new Error(`${e?.message ?? e} (${JSON.stringify(activity?.why)})`);
  }
  Assert.ok(activity.footprint > 0, "and that process's memory footprint");
  const proc = await Subprocess.call({
    command: "/bin/ps",
    arguments: ["-o", "command=", "-p", String(activity.pid)],
  });
  let out = "";
  let chunk;
  while ((chunk = await proc.stdout.readString())) {
    out += chunk;
  }
  await proc.wait();
  Assert.ok(
    out.includes("--type=renderer"),
    `The process is a Chromium renderer helper (${out.trim().slice(0, 80)})`
  );
  BrowserTestUtils.removeTab(tab);
});

// W32: Firefox's saved logins in Chromium tabs, as in WebKit tabs
// (browser_whimsy_webkit_gaps.js).
function addLogin(origin, username, password) {
  const info = Cc["@mozilla.org/login-manager/loginInfo;1"].createInstance(
    Ci.nsILoginInfo
  );
  info.init(origin, origin, null, username, password, "user", "pass");
  return Services.logins.addLoginAsync(info);
}

// Records the login events the page sends (after the native checks).
function spyLoginEvents() {
  const events = [];
  const orig = WhimsyEngineLogins.onEvent;
  WhimsyEngineLogins.onEvent = function (engineTabs, tab, state, service, data) {
    events.push(data);
    return orig.call(this, engineTabs, tab, state, service, data);
  };
  events.restore = () => (WhimsyEngineLogins.onEvent = orig);
  return events;
}

// The unit-test profile turns password saving off (signon.rememberSignons);
// Firefox's default, and what a user has, is on.
const enableLogins = () =>
  SpecialPowers.pushPrefEnv({ set: [["signon.rememberSignons", true]] });

const fieldValues = tab =>
  evalIn(
    tab,
    "JSON.stringify([document.getElementById('u').value, document.getElementById('p').value])"
  ).then(JSON.parse);

add_parity_task(async function test_login_fill_uses_saved_logins_on_its_origin_only() {
  if (!requireChromium()) {
    return;
  }
  await enableLogins();
  await Services.logins.removeAllUserFacingLoginsAsync();
  await addLogin(gServer.origin, "alice", "alice-secret");
  const other = await addLogin(gServer.otherOrigin, "mallory", "other-secret");
  const events = spyLoginEvents();
  try {
    const tab = await openChromiumTab("/login", "Login Page");
    const state = WhimsyEngineTabs.stateOf(tab);
    await TestUtils.waitForCondition(
      async () =>
        (await evalIn(tab, "JSON.stringify(document.getElementById('frame').contentWindow != null)")) ==
        "true",
      "The frame is there"
    );
    await timeout(300);
    Assert.deepEqual(
      await fieldValues(tab),
      ["", ""],
      "Nothing is filled on load: only a login the user picks"
    );
    Assert.equal(
      await evalIn(
        tab,
        "JSON.stringify(typeof globalThis.__whimsyLogin == 'undefined' && !Object.getOwnPropertyNames(window).some(n => /login/i.test(n) && /whimsy/i.test(n)))"
      ),
      "true",
      "The page's scripts can't see the login bridge"
    );
    Assert.ok(svc().currentEpoch(state.id), "The page's document has an epoch");

    // A cross-origin frame's login field never reaches the browser.
    WhimsyEngineTabs.focusTab(tab);
    await evalIn(tab, "document.getElementById('frame').contentWindow.postMessage('focus', '*'), true");
    await TestUtils.waitForCondition(
      async () => (await evalIn(tab, "JSON.stringify(!!window.__frameFocused)")) == "true",
      "The frame's login field took focus"
    );
    await timeout(500);
    Assert.equal(events.length, 0, "A login field in a cross-origin frame sends nothing");

    // A focus event the page makes up is ignored, and so is a login message
    // the page writes itself (it doesn't know the document's secret).
    await evalIn(
      tab,
      "document.getElementById('u').dispatchEvent(new FocusEvent('focusin', { bubbles: true })), true"
    );
    await evalIn(
      tab,
      `console.debug("\\u0001whimsy-login:guess:" + JSON.stringify({ k: "show", role: "username", rect: { x: 0, y: 0, w: 10, h: 10 } })), true`
    );
    await timeout(300);
    Assert.equal(events.length, 0, "A page-made focus event or message opens nothing");

    // Focusing the username field opens Firefox's login popup with the
    // page's own saved login only.
    WhimsyEngineTabs.focusTab(tab);
    await evalIn(tab, "document.getElementById('u').focus(), true");
    await TestUtils.waitForCondition(
      () => events.some(e => e.k == "show"),
      "Focusing the username field asks for the popup"
    );
    const show = events.find(e => e.k == "show");
    Assert.equal(show.origin, gServer.origin, "The origin was set natively from the page");
    Assert.equal(show.e, svc().currentEpoch(state.id), "The event names the page's document");
    Assert.equal(show.role, "username", "The field is the username field");
    const session = WhimsyEngineLogins._sessions.get(tab);
    Assert.ok(session, "The tab has a login session");
    await TestUtils.waitForCondition(
      () => session.popupActor.openedPopup?.state == "open",
      "Firefox's login popup opens"
    );
    Assert.deepEqual(
      session.results.filter(r => r.style == "loginWithOrigin" || r.style == "login").map(r => r.value),
      ["alice"],
      "The popup lists the page's own login, not another origin's"
    );
    Assert.ok(
      !session.results.some(r => JSON.stringify(r).includes("mallory")),
      "Another origin's login is never offered"
    );
    Assert.deepEqual(await fieldValues(tab), ["", ""], "Opening the popup fills nothing");

    // A login of another origin, asked for by guid, is refused.
    Assert.equal(await session.findLogin(other.guid), null, "Another origin's login is refused by guid");
    await session.fill(other.guid);
    await timeout(300);
    Assert.deepEqual(await fieldValues(tab), ["", ""], "Another origin's login is never filled");

    // The native bridge refuses a fill for a different origin or document.
    // (NS_ERROR_INVALID_ARG and NS_ERROR_ILLEGAL_VALUE are one code, which
    // XPConnect names NS_ERROR_ILLEGAL_VALUE.)
    const fill = JSON.stringify({ k: "fill", username: "x", password: "y" });
    Assert.throws(
      () => svc().loginAction(state.id, session.epoch, gServer.otherOrigin, fill),
      /NS_ERROR_ILLEGAL_VALUE/,
      "A fill for another origin is refused natively"
    );
    Assert.throws(
      () => svc().loginAction(state.id, "not-the-epoch", gServer.origin, fill),
      /NS_ERROR_ILLEGAL_VALUE/,
      "A fill for another document is refused natively"
    );
    Assert.throws(
      () => svc().loginAction(state.id, session.epoch, gServer.origin, JSON.stringify({ k: "read" })),
      /NS_ERROR_ILLEGAL_VALUE/,
      "The bridge only fills and tracks the popup"
    );
    await timeout(300);
    Assert.deepEqual(await fieldValues(tab), ["", ""], "Refused fills change nothing");

    // Picking the login in the popup fills it.
    session.onKey("ArrowDown");
    Assert.equal(session.popupActor.openedPopup.selectedIndex, 0, "The arrow key selects the login");
    session.onKey("Enter");
    await TestUtils.waitForCondition(
      async () => (await fieldValues(tab))[1] == "alice-secret",
      "Choosing the login fills the page"
    );
    Assert.deepEqual(await fieldValues(tab), ["alice", "alice-secret"], "Both fields are filled");
    await TestUtils.waitForCondition(
      () => !session.popupActor.openedPopup,
      "The popup closes after a choice"
    );

    // A session from the previous page can't fill the next one.
    svc().loadURL(state.id, gServer.url("/login"));
    await TestUtils.waitForCondition(
      () => WhimsyEngineTabs.currentEpochOf(tab) && WhimsyEngineTabs.currentEpochOf(tab) != session.epoch,
      "The reloaded page has its own document"
    );
    Assert.ok(!session.isCurrent(), "The old session is stale");
    Assert.ok(!session.act({ k: "fill", username: "a", password: "b" }), "A stale session can't fill");
    await TestUtils.waitForCondition(
      () => !WhimsyEngineLogins._sessions.has(tab),
      "Navigating ends the tab's login session"
    );
    BrowserTestUtils.removeTab(tab);
  } finally {
    events.restore();
    await Services.logins.removeAllUserFacingLoginsAsync();
    await SpecialPowers.popPrefEnv();
  }
});

add_parity_task(async function test_login_submit_offers_to_save() {
  if (!requireChromium()) {
    return;
  }
  await enableLogins();
  await Services.logins.removeAllUserFacingLoginsAsync();
  try {
    const tab = await openChromiumTab("/login", "Login Page");
    await evalIn(
      tab,
      `document.getElementById('u').value = 'bob';
       document.getElementById('p').value = 'bob-secret';
       document.getElementById('form').requestSubmit(); true`
    );
    await TestUtils.waitForCondition(
      () => PopupNotifications.getNotification("password", tab.linkedBrowser),
      "Submitting a login offers to save it in Firefox's doorhanger"
    );
    const notification = PopupNotifications.getNotification("password", tab.linkedBrowser);
    Assert.equal(notification.options.passwordNotificationType, "password-save", "It is the save doorhanger");
    const shown = BrowserTestUtils.waitForEvent(PopupNotifications.panel, "popupshown");
    notification.reshow();
    await shown;
    Assert.equal(
      document.getElementById("password-notification-username").value,
      "bob",
      "The doorhanger shows the submitted username"
    );
    const hidden = BrowserTestUtils.waitForEvent(PopupNotifications.panel, "popuphidden");
    const doorhanger = document.getElementById("password-notification");
    Assert.ok(doorhanger?.button, "The doorhanger has its Save button");
    doorhanger.button.click();
    await hidden;
    await TestUtils.waitForCondition(async () => {
      const logins = await Services.logins.searchLoginsAsync({ origin: gServer.origin });
      return logins.some(l => l.username == "bob" && l.password == "bob-secret");
    }, "Saving stores the login for the page's origin");
    BrowserTestUtils.removeTab(tab);
  } finally {
    await Services.logins.removeAllUserFacingLoginsAsync();
    await SpecialPowers.popPrefEnv();
  }
});

// Chromium's work runs on Whimsy's main thread. After its last tab closes it
// mustn't keep waking that thread many times a second until Whimsy quits, and
// a tab opened after that still works.
add_parity_task(async function a_quiet_chromium_rests() {
  if (!requireChromium()) {
    return;
  }
  const measure = async what => {
    await timeout(5000);
    const cpu = async () => (await ChromeUtils.requestProcInfo()).cpuTime / 1e6;
    const from = { pump: stats().pump, cpu: await cpu(), at: ChromeUtils.now() };
    await timeout(5000);
    const to = { pump: stats().pump, cpu: await cpu(), at: ChromeUtils.now() };
    const seconds = (to.at - from.at) / 1000;
    const perSecond = n => Math.round((n / seconds) * 100) / 100;
    const result = {
      what,
      wakesPerSecond: perSecond(to.pump.workCalls - from.pump.workCalls),
      askedPerSecond: perSecond(to.pump.scheduleCalls - from.pump.scheduleCalls),
      workMsPerSecond: perSecond(to.pump.workTotalMs - from.pump.workTotalMs),
      cpuMsPerSecond: perSecond(to.cpu - from.cpu),
    };
    info(`PUMP ${JSON.stringify(result)}`);
    return result;
  };
  const other = gBrowser.selectedTab;
  const tab = await openChromiumTab();
  const still = await measure("a still page");
  const answered = ChromeUtils.now();
  Assert.equal(await evalIn(tab, "document.title"), "Parity One", "The page answers");
  info(`PUMP answer after resting ${Math.round(ChromeUtils.now() - answered)} ms`);
  gBrowser.selectedTab = other;
  const hidden = await measure("a page in the background");
  BrowserTestUtils.removeTab(tab);
  await TestUtils.waitForCondition(() => stats().openBrowsers == 0, "the browser closed");
  const closed = await measure("no Chromium tab");
  const opened = ChromeUtils.now();
  await openChromiumTab();
  info(`PUMP open after resting ${Math.round(ChromeUtils.now() - opened)} ms`);
  // Chromium doesn't say when all of an open page's delayed work is due.
  for (const { what, wakesPerSecond } of [still, hidden]) {
    Assert.greater(wakesPerSecond, 15, `Chromium keeps its tick with ${what}`);
  }
  // A resting Chromium still asks for work now and then, and each request
  // brings the tick back for a moment. The old tick was 30 a second.
  const allowed = Math.min(15, 4 + 12 * closed.askedPerSecond);
  Assert.less(closed.wakesPerSecond, allowed, "Chromium rests with no tab open");
});
