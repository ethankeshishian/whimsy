/* Any copyright is dedicated to the Public Domain.
   https://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

// W33 webkit-overlay: what a WebKit page's layout sync sees when an overlay
// closes. The sync runs from a capture listener on the document, so on
// popuphidden it runs before the panel's own handler takes its "panelopen"
// attribute off. A closed panel must not count as an overlay then: its
// rectangle would stay cut into the page (the window's backdrop showing as
// a tinted box in the middle of the page) until something else resyncs.
// Also exercises the real WKWebView, AppKit key routing, and paint mask.

const { WhimsyEngineTabs } = ChromeUtils.importESModule(
  "resource:///modules/whimsy/WhimsyEngineTabs.sys.mjs"
);
const { WhimsyWebKit } = ChromeUtils.importESModule(
  "resource:///modules/whimsy/WhimsyWebKit.sys.mjs"
);
Services.scriptloader.loadSubScript(
  "chrome://mochikit/content/tests/SimpleTest/NativeKeyCodes.js", this
);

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


function nativeKey(code, modifiers, chars) {
  return shortcutStep(new Promise(resolve => EventUtils.synthesizeNativeKey(
    EventUtils.KEYBOARD_LAYOUT_EN_US, code, modifiers, chars, chars, resolve
  )), `WebKit native key ${chars}`);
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

function roundedRect(element) {
  const r = element.getBoundingClientRect();
  return [Math.floor(r.left), Math.floor(r.top), Math.ceil(r.width),
    Math.ceil(r.height), parseFloat(getComputedStyle(element).borderTopLeftRadius)];
}

function hasFinalRect(frames, rect) {
  return frames.at(-1)?.some(r => r.slice(0, 4).every((v, i) => v == rect[i]) &&
    typeof r[4] == "number" && Math.abs(r[4] - rect[4]) < 0.1);
}

function isPageColour(sample) {
  return Math.abs(sample.r - 32) < 8 && Math.abs(sample.g - 192) < 8 &&
    Math.abs(sample.b - 128) < 8;
}

// Log every candidate, including hidden/closed surfaces, on the actual idle
// WebKit window. A failure identifies the element and its ancestors rather
// than merely reporting an anonymous rectangle in the middle of the page.
function inventoryOverlays() {
  for (const el of document.querySelectorAll(
    "#urlbar, .urlbar-background, .urlbarView, #zen-toast-container, .zen-toast, .whimsy-toast, .zen-glance-overlay, #zen-glance-sidebar-container, .zen-glance-background, findbar, .whimsy-find-card, #whimsy-find-card, .whimsy-surface, .whimsy-surface-sheet, .whimsy-side-panel, dialog, panel, .dialogBox"
  )) {
    const r = el.getBoundingClientRect();
    const ancestors = [];
    for (let cur = el; cur; cur = cur.parentElement) {
      const cs = getComputedStyle(cur);
      ancestors.push(`${cur.localName}#${cur.id}.${cur.className?.baseVal ?? cur.className}: display=${cs.display}, visibility=${cs.visibility}, opacity=${cs.opacity}, overflow=${cs.overflow}, transform=${cs.transform}, hidden=${cur.hidden}, state=${cur.state ?? ""}`);
    }
    info(JSON.stringify({ rect: [r.x, r.y, r.width, r.height], ancestors }));
  }
}

function logOverlayFrame(frames, sentSources, phase) {
  const sources = [];
  const current = WhimsyEngineTabs.collectOverlayExclusions(window, sources);
  const container = document.getElementById("zen-toast-container");
  info(`${phase}: ${JSON.stringify({
    frame: frames.at(-1), sentSources: sentSources.at(-1), current, sources,
    urlbar: { focused: gURLBar.focused, isOpen: gURLBar.view.isOpen,
      popover: gURLBar.matches(":popover-open"),
      breakout: gURLBar.hasAttribute("breakout-extend") },
    container: { children: container.children.length, hidden: container.hidden,
      radius: getComputedStyle(container).borderTopLeftRadius },
  })}`);
}

async function noToasts() {
  closeToasts(window);
  await TestUtils.waitForCondition(
    () => !gZenUIManager.toasts.getToasts({ includeClosing: true }).length,
    "All toasts have left"
  );
}

async function exclusionsAtClose(type) {
  const panel = document.createXULElement("panel");
  if (type) {
    panel.setAttribute("type", type);
  }
  panel.setAttribute("noautohide", "true");
  const body = document.createElement("div");
  body.style.cssText = "width: 420px; height: 220px; background: #fff;";
  panel.appendChild(body);
  document.getElementById("mainPopupSet").appendChild(panel);
  try {
    const shown = BrowserTestUtils.waitForEvent(panel, "popupshown");
    panel.openPopupAtScreen(
      Math.round(window.mozInnerScreenX + window.innerWidth / 2 - 210),
      Math.round(window.mozInnerScreenY + window.innerHeight / 2 - 110),
      false
    );
    await shortcutStep(shown, "WebKit overlay popupshown");
    const open = WhimsyEngineTabs.collectOverlayExclusions(window);

    let atClose = null;
    let stillMarkedOpen = false;
    const onHidden = event => {
      if (event.target == panel) {
        stillMarkedOpen = panel.hasAttribute("panelopen");
        atClose = WhimsyEngineTabs.collectOverlayExclusions(window);
      }
    };
    document.addEventListener("popuphidden", onHidden, true);
    const hidden = BrowserTestUtils.waitForEvent(panel, "popuphidden");
    panel.hidePopup();
    await shortcutStep(hidden, "WebKit overlay popuphidden");
    document.removeEventListener("popuphidden", onHidden, true);
    const after = WhimsyEngineTabs.collectOverlayExclusions(window);
    return { open, atClose, after, stillMarkedOpen };
  } finally {
    if (panel.state != "closed") {
      panel.hidePopup();
    }
    panel.remove();
  }
}

add_task(async function test_a_closed_panel_is_not_an_overlay() {
  // A startup toast would come and go mid-test.
  closeToasts(window);
  await TestUtils.waitForCondition(
    () => !window.gZenUIManager.toasts.getToasts({ includeClosing: true }).length,
    "No toasts are up"
  );
  const baseline = WhimsyEngineTabs.collectOverlayExclusions(window);
  Assert.deepEqual(baseline, [], "Nothing is over the page to begin with");
  for (const type of ["arrow", null]) {
    const what = `${type || "plain"} panel`;
    const { open, atClose, after, stillMarkedOpen } = await exclusionsAtClose(type);
    info(`${what}: open ${JSON.stringify(open)}, at close ${JSON.stringify(atClose)} (panelopen still set: ${stillMarkedOpen}), after ${JSON.stringify(after)}`);
    Assert.equal(open.length, baseline.length + 1, `The open ${what} is an overlay`);
    Assert.equal(open.at(-1)[4], "hit",
      `The native ${what} takes hits without exposing Gecko's backdrop`);
    Assert.deepEqual(atClose, baseline, `When the ${what} closes the page sync no longer counts it`);
    Assert.deepEqual(after, baseline, `After the ${what} closed it isn't counted`);
  }
});

add_task(async function test_top_layer_exclusions_escape_toolbar_clipping() {
  // Like Zen's floating URL bar, a popover is painted by the viewport, not
  // inside its toolbar's clip/opacity. Exercise real layout and painted pixels.
  const ancestor = document.createElementNS("http://www.w3.org/1999/xhtml", "div");
  ancestor.style.cssText = "position:fixed;left:0;top:0;width:1px;height:1px;overflow:clip;opacity:0";
  const surface = document.createElementNS("http://www.w3.org/1999/xhtml", "div");
  surface.className = "whimsy-surface";
  surface.setAttribute("popover", "manual");
  surface.style.cssText = "position:fixed;inset:200px auto auto 300px;margin:0;width:240px;height:120px;padding:0;border:0;border-radius:0;background:rgb(32,192,128);color:rgb(32,192,128);opacity:1;visibility:visible";
  ancestor.appendChild(surface);
  document.documentElement.appendChild(ancestor);
  try {
    surface.showPopover();
    const r = surface.getBoundingClientRect();
    const expected = [Math.floor(r.left), Math.floor(r.top), Math.ceil(r.width), Math.ceil(r.height)];
    const containsSurface = () => WhimsyEngineTabs.collectOverlayExclusions(window)
      .some(rect => rect.slice(0, 4).every((v, i) => v == expected[i]));
    Assert.ok(surface.matches(":popover-open"), "The surface is in the top layer");
    Assert.equal(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2), surface,
      "The top-layer surface receives clicks outside its ancestor's clip");
    const bitmap = await window.browsingContext.currentWindowGlobal.drawSnapshot(
      new DOMRect(r.left + r.width / 2, r.top + r.height / 2, 1, 1), 1, "white"
    );
    try {
      const canvas = document.createElementNS("http://www.w3.org/1999/xhtml", "canvas");
      canvas.width = canvas.height = 1;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(bitmap, 0, 0);
      Assert.deepEqual([...ctx.getImageData(0, 0, 1, 1).data], [32, 192, 128, 255],
        "The surface is painted despite the clipped, transparent DOM ancestor");
    } finally {
      bitmap.close();
    }
    Assert.ok(containsSurface(), "The painted top-layer rectangle is excluded from the native hole");
    surface.style.opacity = "0";
    Assert.ok(!containsSurface(), "The surface's own zero opacity still removes its exclusion");
    surface.style.opacity = "1";
    surface.hidePopover();
    Assert.ok(!containsSurface(), "Closing the surface removes its exclusion");
  } finally {
    surface.remove();
    ancestor.remove();
  }
});


add_task(async function test_webkit_native_copy_and_rounded_toast_motion() {
  const { HttpServer } = ChromeUtils.importESModule("resource://testing-common/httpd.sys.mjs");
  const server = new HttpServer();
  server.registerPathHandler("/overlay", (_request, response) => {
    response.setHeader("Content-Type", "text/html", false);
    response.write(`<!doctype html><title>Overlay test</title>
      <body style="margin:0;background:#20c080"><input id="editor" value="Native editor copy">
      <script>
        window.keys = [];
        window.blockShortcuts = false;
        addEventListener("keydown", event => {
          const key = event.key.toLowerCase();
          keys.push({ key, meta: event.metaKey, shift: event.shiftKey });
          if (blockShortcuts && event.metaKey && ["b", "c", "k", "t"].includes(key)) {
            event.preventDefault();
          }
        });
      </script>`);
  });
  server.start(-1);
  const url = `http://127.0.0.1:${server.identity.primaryPort}/overlay`;
  let tab;
  const evaluate = script => shortcutStep(WhimsyWebKit.evaluateInTab(tab, script),
    "Evaluate in the WebKit shortcut tab");
  const realService = WhimsyWebKit.service;
  const frames = [];
  const sentSources = [];
  let reserved = [];
  const commands = [];
  const onCommand = event => commands.push(event.target.id);
  document.addEventListener("command", onCommand, true);
  try {
    await shortcutStep(SpecialPowers.pushPrefEnv({ set: [
      ["whimsy.feature.webkit-tabs", true], ["whimsy.feature.copy", true],
      ["zen.urlbar.replace-newtab", false],
      ["ui.prefersReducedMotion", 0],
    ] }), "WebKit shortcut preferences: SpecialPowers.pushPrefEnv");
    tab = await shortcutStep(BrowserTestUtils.openNewForegroundTab(gBrowser, url), "Open the WebKit shortcut tab");
    await shortcutStep(WhimsyWebKit.setTabEngine(tab, "webkit"), "Switch and load the WebKit shortcut tab");
    await TestUtils.waitForCondition(() => tab.label == "Overlay test" && !tab.hasAttribute("busy"), "The real WebKit page loaded");
    Assert.ok(WhimsyWebKit.isWebKitTab(tab), "Real WKWebView, not a service stand-in");
    Assert.equal(tab.linkedBrowser.currentURI.spec, url, "The browser URI hook exposes the WebKit URL");
    Assert.equal(gURLBar.zenStrippedURI[0].spec, url, "Zen's copy source is the real page URL");

    // Observe the actual frames sent to native code; forward every call.
    WhimsyWebKit._service = new Proxy(Object.create(null), {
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
        if (key == "setReservedShortcuts") {
          return (id, json) => {
            reserved = JSON.parse(json);
            return realService.setReservedShortcuts(id, json);
          };
        }
        const value = realService[key];
        return typeof value == "function" ? value.bind(realService) : value;
      },
    });
    await noToasts();
    gURLBar.view.close();
    gURLBar.handleRevert();
    tab.linkedBrowser.focus();
    WhimsyWebKit.focusTab(tab);
    inventoryOverlays();
    await TestUtils.waitForCondition(() => WhimsyEngineTabs.collectOverlayExclusions(window).length == 0, "The plain WebKit window has no overlays");
    WhimsyEngineTabs.syncLayout(window);
    Assert.deepEqual(frames.at(-1), [], "Native receives no exclusions at rest");
    const pageRect = WhimsyEngineTabs.measureBrowserRect(window, tab.linkedBrowser);
    await TestUtils.waitForCondition(() => isPageColour(JSON.parse(realService.sampleWindowColor(
      window, pageRect.x + pageRect.width / 2, pageRect.y + pageRect.height / 2, 2, 2
    ))), "The native page's middle has no stale/default paint square at rest");

    const shortcuts = WhimsyEngineTabs.collectReservedShortcuts(window);
    for (const id of ["zen-copy-url", "zen-copy-url-markdown", "focusURLBar"]) {
      Assert.ok(!shortcuts.some(s => s.id == id), `${id} is page-first, as in Gecko`);
    }
    Assert.ok(shortcuts.some(s => s.id == "key_whimsyCopyURLQuote"), "Whimsy's Control binding remains browser-first");
    Assert.ok(shortcuts.some(s => s.id == "key_newNavigatorTab"), "Gecko's reserved New Tab binding remains browser-first");
    const keyset = document.createXULElement("keyset");
    const key = document.createXULElement("key");
    const command = document.createXULElement("command");
    command.id = "cmd_whimsyOverlayTest";
    let activations = 0;
    command.addEventListener("command", () => activations++);
    key.id = "key_whimsyOverlayTest";
    key.setAttribute("key", "Y");
    key.setAttribute("modifiers", "accel,shift");
    key.setAttribute("reserved", "true");
    key.setAttribute("command", command.id);
    keyset.append(command, key);
    (document.getElementById("mainKeyset")?.parentElement ?? document.documentElement).append(keyset);
    try {
      await TestUtils.waitForCondition(() => reserved.some(s => s.id == key.id), "A late browser binding reaches the native monitor automatically");
      key.removeAttribute("reserved");
      await TestUtils.waitForCondition(() => !reserved.some(s => s.id == key.id), "Removing reserved returns the binding to page-first routing");
      WhimsyWebKit.focusTab(tab);
      await nativeKey(MAC_VK_ANSI_Y, { metaKey: true, shiftKey: true }, "Y");
      await TestUtils.waitForCondition(() => activations == 1, "An unhandled non-reserved binding runs its Gecko command");
      Assert.equal(activations, 1, "The unhandled shortcut runs exactly once");
    } finally {
      keyset.remove();
    }
    // Native editing still belongs to the page, including Cmd+A and Cmd+C.
    await evaluate("document.getElementById('editor').focus()");
    WhimsyWebKit.focusTab(tab);
    await nativeKey(MAC_VK_ANSI_A, { metaKey: true }, "a");
    SpecialPowers.clipboardCopyString("");
    await nativeKey(MAC_VK_ANSI_C, { metaKey: true }, "c");
    await shortcutCondition(() => SpecialPowers.getClipboardData("text/plain") == "Native editor copy", "Plain Cmd+C stays in WebKit's editor");

    SpecialPowers.clipboardCopyString("WebKit menu sentinel");
    goUpdateCommand("cmd_copy");
    Assert.ok(!document.getElementById("cmd_copy").hasAttribute("disabled"),
      "The Edit-menu Copy command is enabled with WebKit native focus");
    goDoCommand("cmd_copy");
    await shortcutCondition(() => SpecialPowers.getClipboardData("text/plain") == "Native editor copy",
      "Edit-menu cmd_copy copies the focused WebKit selection");
    SpecialPowers.clipboardCopyString("WebKit cut sentinel");
    await nativeKey(MAC_VK_ANSI_X, { metaKey: true }, "x");
    await shortcutCondition(async () =>
      SpecialPowers.getClipboardData("text/plain") == "Native editor copy" &&
      (await evaluate("document.getElementById('editor').value")) == "",
    "Cmd+X cuts the WebKit selection to the clipboard");
    await nativeKey(MAC_VK_ANSI_V, { metaKey: true }, "v");
    await shortcutCondition(async () =>
      (await evaluate("document.getElementById('editor').value")) == "Native editor copy",
    "Cmd+V restores the cut WebKit text");

    // Typed text, not a scripted value: a scripted value keeps the page-URL
    // state, and the URL bar then copies the page's URL instead.
    gURLBar.focus();
    gURLBar.select();
    EventUtils.sendString("WebKit URL bar copy", window);
    gURLBar.inputField.select();
    Assert.ok(!WhimsyEngineTabs.isTabFocused(tab), "The URL bar released WebKit native focus");
    SpecialPowers.clipboardCopyString("WebKit chrome sentinel");
    goDoCommand("cmd_copy");
    await shortcutCondition(() => SpecialPowers.getClipboardData("text/plain") == "WebKit URL bar copy",
      "cmd_copy with the URL bar focused copies Gecko chrome text");
    Assert.equal(await evaluate("document.getElementById('editor').value"), "Native editor copy",
      "Chrome copy leaves the WebKit editor intact");
    gURLBar.view.close();
    gURLBar.handleRevert();
    tab.linkedBrowser.focus();

    // A page consumes shortcuts before any XUL keyset command can run.
    // Add a real, non-reserved browser binding for Cmd+B to make this check
    // independent of which sidebar/bookmarks bindings Zen currently ships.
    key.setAttribute("key", "B");
    key.setAttribute("modifiers", "accel");
    keyset.append(command, key);
    (document.getElementById("mainKeyset")?.parentElement ?? document.documentElement).append(keyset);
    try {
      activations = 0;
      commands.length = 0;
      await evaluate("document.activeElement.blur(); window.keys = []; window.blockShortcuts = true; true");
      SpecialPowers.clipboardCopyString("page-handled sentinel");
      WhimsyWebKit.focusTab(tab);
      for (const [code, mods, chars] of [
        [MAC_VK_ANSI_B, { metaKey: true }, "b"],
        [MAC_VK_ANSI_K, { metaKey: true }, "k"],
        [MAC_VK_ANSI_C, { metaKey: true, shiftKey: true }, "C"],
        [MAC_VK_ANSI_C, { metaKey: true }, "c"],
      ]) {
        await nativeKey(code, mods, chars);
      }
      await TestUtils.waitForCondition(async () => {
        const seen = JSON.parse(await evaluate("JSON.stringify(window.keys)"));
        return ["b", "k", "c"].every(k => seen.some(e => e.key == k && e.meta)) &&
          seen.some(e => e.key == "c" && e.meta && !e.shift);
      }, "WebKit receives the non-reserved browser shortcuts");
      // A later native event/JS round trip is a queue barrier, not a sleep.
      await nativeKey(MAC_VK_ANSI_J, {}, "j");
      await TestUtils.waitForCondition(async () =>
        (await evaluate("JSON.stringify(keys.some(e => e.key == 'j'))")) == "true",
      "The following page event has been delivered");
      Assert.equal(activations, 0, "preventDefault stops the Cmd+B browser keyset");
      Assert.ok(!commands.includes("cmd_zenCopyCurrentURL"), "preventDefault stops Copy URL");
      Assert.equal(SpecialPowers.getClipboardData("text/plain"), "page-handled sentinel", "Handled Cmd+C and Cmd+Shift+C leave the clipboard alone");
      Assert.equal(gZenUIManager.toasts.getToasts().length, 0, "Handled Cmd+Shift+C shows no toast");

      info(`WebKit reserved shortcuts sent to tab: ${JSON.stringify(WhimsyEngineTabs.reservedShortcutsOf(tab))}`);
      info(`WebKit engine tab focused before Cmd+T: ${realService.isFocused(WhimsyEngineTabs.stateOf(tab).id)}`);
      Assert.ok(realService.isFocused(WhimsyEngineTabs.stateOf(tab).id), "WebKit owns native focus before reserved Cmd+T");
      // This assertion concerns TabOpen, not whether the new tab navigates.
      // The about:blank mode resolves on TabOpen even for an unloaded new tab.
      const opened = BrowserTestUtils.waitForNewTab(gBrowser, "about:blank");
      const count = gBrowser.tabs.length;
      await nativeKey(MAC_VK_ANSI_T, { metaKey: true }, "t");
      const newTab = await shortcutStep(opened, "Reserved WebKit Cmd+T must open a new tab");
      try {
        Assert.equal(gBrowser.tabs.length, count + 1, "Reserved Cmd+T opens exactly one tab despite the page handler");
        const seen = JSON.parse(await evaluate("JSON.stringify(window.keys)"));
        Assert.ok(!seen.some(e => e.key == "t" && e.meta), "The page never receives reserved Cmd+T");
      } finally {
        BrowserTestUtils.removeTab(newTab);
        gBrowser.selectedTab = tab;
      }
    } finally {
      keyset.remove();
      await evaluate("window.blockShortcuts = false; window.keys = []; true");
    }

    for (const dark of [false, true]) {
      await shortcutStep(whimsySetScheme(dark), "Apply the WebKit toast colour scheme");
      try {
        // Start with a genuinely open, typed URL bar for each route and
        // scheme; do not pre-close it or focus the hidden placeholder.
        for (const route of ["focusTab", "native click"]) {
          gURLBar.select();
          EventUtils.sendString("WebKit focus reconciliation", window);
          await TestUtils.waitForCondition(() => gURLBar.focused && gURLBar.view.isOpen &&
            gURLBar.matches(":popover-open"), "WebKit starts with focused, open URL-bar results");
          info(`WebKit before ${route}: ${chromeFocusSnapshot(tab)}`);
          if (route == "focusTab") {
            WhimsyWebKit.focusTab(tab);
          } else {
            await evaluate("window.focusClicks = 0; addEventListener('mousedown', () => ++window.focusClicks, { once: true }); true");
            const page = WhimsyEngineTabs.measureBrowserRect(window, tab.linkedBrowser);
            const x = page.x + page.width * 0.8, y = page.y + page.height * 0.8;
            Assert.equal(WhimsyWebKit.hitTestAtTab(tab, x, y), "webkit", "The focus click lands on the uncovered native page");
            for (const type of ["mousemove", "mousedown", "mouseup"]) {
              await shortcutStep(new Promise(resolve => EventUtils.synthesizeNativeMouseEvent({
                type, screenX: window.mozInnerScreenX + x, screenY: window.mozInnerScreenY + y,
                button: 0, win: window, elementOnWidget: document.documentElement,
              }, resolve)), `WebKit focus ${type}`);
            }
            await shortcutCondition(async () => (await evaluate("window.focusClicks")) == 1,
              "The focus click reaches WebKit once");
          }
          info(`WebKit after ${route}: ${chromeFocusSnapshot(tab)}`);
          await TestUtils.waitForCondition(() => !gURLBar.focused && !gURLBar.view.isOpen &&
            !gURLBar.matches(":popover-open"), "WebKit page focus releases and collapses the URL bar");
          assertChromeReleasedForEngine();
          Assert.ok(WhimsyWebKit.isTabFocused(tab), "WKWebView holds native firstResponder before Cmd+Shift+C");
        }
        SpecialPowers.clipboardCopyString("");
        commands.length = 0;
        await nativeKey(MAC_VK_ANSI_C, { metaKey: true, shiftKey: true }, "C");
        await TestUtils.waitForCondition(() => SpecialPowers.getClipboardData("text/plain") == url,
          `Native Cmd+Shift+C copied ${url}; routed commands: ${commands}`);
        await TestUtils.waitForCondition(() => gZenUIManager.toasts.getToasts().some(t => t.messageId.startsWith("whimsy-copy")), "Copy displayed the usual toast");
        Assert.equal(commands.filter(id => id == "cmd_zenCopyCurrentURL").length, 1, "Unhandled Cmd+Shift+C executes Copy URL exactly once");
        const seen = JSON.parse(await evaluate("JSON.stringify(window.keys)"));
        Assert.ok(seen.some(e => e.key == "c" && e.meta && e.shift), "The page sees Cmd+Shift+C before leaving it unhandled");
        const toast = gZenUIManager.toasts.getToasts().find(t => t.messageId.startsWith("whimsy-copy"));
        await shortcutStep(toast.shown, "WebKit copy toast entrance");
        const final = roundedRect(toast.element);
        Assert.greater(final[4], 0, "The existing toast has rounded corners");
        await TestUtils.waitForCondition(() => hasFinalRect(frames, final), "The automatic native sync reaches the final rounded toast rect");
        logOverlayFrame(frames, sentSources, "Toast fully shown");
        Assert.ok(frames.at(-1).every(r => r[4] == "hit" || r[4] > 0), "No hard rectangular paint region behind the toast");
        await shortcutStep(whimsyShot(`webkit-copy-toast-${dark ? "dark" : "light"}`), "Capture the WebKit copy toast");
        // Put the same real toast well inside the page for a deterministic
        // composited-corner check, independent of toolbar/sidebar placement.
        const page = WhimsyEngineTabs.measureBrowserRect(window, tab.linkedBrowser);
        Object.assign(toast.element.style, {
          position: "fixed", left: `${page.x + 60}px`, top: `${page.y + 60}px`,
          right: "auto", translate: "none",
        });
        await TestUtils.waitForCondition(() => hasFinalRect(frames, roundedRect(toast.element)), "Moving the overlay resyncs its native shape automatically");
        const r = toast.element.getBoundingClientRect();
        Assert.equal(WhimsyWebKit.hitTestAtTab(tab, r.x + r.width / 2, r.y + r.height / 2), "gecko", "Toast actions still hit Gecko");
        // Read the actual window composite, not drawSnapshot (which cannot
        // see WKWebView). An inset pixel in the rounded corner is the page.
        let sample;
        await TestUtils.waitForCondition(() => {
          sample = JSON.parse(realService.sampleWindowColor(window, r.x + 1, r.y + 1, 1, 1));
          return toast.element.isConnected && !toast.closing && isPageColour(sample);
        }, "The native window painted the page through the toast's rounded corner");
        info(`Toast corner (${dark ? "dark" : "light"}): ${JSON.stringify(sample)}`);
        Assert.ok(isPageColour(sample), "Rounded corner shows the native page, with no Gecko backdrop square");
        await shortcutStep(toast.close(), "WebKit copy toast exit");
        logOverlayFrame(frames, sentSources, "Toast exit finished, before final native sync");
        try {
          await TestUtils.waitForCondition(() => frames.at(-1)?.length == 0, "Animated exit removed the native exclusion");
        } finally {
          logOverlayFrame(frames, sentSources, "Toast exit final native frame");
        }
        Assert.deepEqual(WhimsyEngineTabs.collectOverlayExclusions(window), [], "The empty toast container leaves no hole");
      } finally {
        await shortcutStep(SpecialPowers.popPrefEnv(), "WebKit shortcut preferences: SpecialPowers.popPrefEnv");
      }
    }

    for (const [mods, expected, command] of [
      [{ metaKey: true, shiftKey: true, altKey: true }, `[Overlay test](${url})`, "cmd_zenCopyCurrentURLMarkdown"],
      [{ metaKey: true, shiftKey: true, ctrlKey: true }, `> Overlay test\n\n[Overlay test](${url})`, "cmd_whimsyCopyURLQuote"],
    ]) {
      WhimsyWebKit.focusTab(tab);
      SpecialPowers.clipboardCopyString("");
      await nativeKey(MAC_VK_ANSI_C, mods, "C");
      await TestUtils.waitForCondition(() => SpecialPowers.getClipboardData("text/plain") == expected, `${command} copies the WebKit URL through native key routing`);
      Assert.ok(commands.includes(command), `${command} reached the Gecko commandset`);
      await TestUtils.waitForCondition(() => gZenUIManager.toasts.getToasts().length > 0, `${command} shows its usual toast`);
      await noToasts();
    }
    await shortcutStep(SpecialPowers.pushPrefEnv({ set: [["whimsy.feature.copy", false], ["ui.prefersReducedMotion", 1]] }), "WebKit shortcut preferences: SpecialPowers.pushPrefEnv");
    try {
      WhimsyWebKit.focusTab(tab);
      SpecialPowers.clipboardCopyString("");
      await nativeKey(MAC_VK_ANSI_C, { metaKey: true, shiftKey: true }, "C");
      await TestUtils.waitForCondition(() => SpecialPowers.getClipboardData("text/plain") == url, "Zen's unwrapped Copy URL also copies the WebKit URI");
      await TestUtils.waitForCondition(() => gZenUIManager.toasts.getToasts().some(t => t.messageId == "zen-copy-current-url-confirmation"), "Zen shows its usual confirmation with Whimsy Copy disabled");
      const toast = gZenUIManager.toasts.getToasts().find(t => t.messageId == "zen-copy-current-url-confirmation");
      await shortcutStep(toast.shown, "WebKit copy toast entrance");
      await TestUtils.waitForCondition(() => hasFinalRect(frames, roundedRect(toast.element)), "Reduced-motion entrance also syncs the final shape");
      await shortcutStep(toast.close(), "WebKit copy toast exit");
      await TestUtils.waitForCondition(() => frames.at(-1)?.length == 0, "Reduced-motion exit clears the hole");
    } finally {
      await shortcutStep(SpecialPowers.popPrefEnv(), "WebKit shortcut preferences: SpecialPowers.popPrefEnv");
    }
    // A representative non-copy browser shortcut also goes through AppKit.
    WhimsyWebKit.focusTab(tab);
    await nativeKey(MAC_VK_ANSI_L, { metaKey: true }, "l");
    await TestUtils.waitForCondition(() => gURLBar.focused, "Native Cmd+L reaches Gecko chrome");
    gURLBar.view.close();
    gURLBar.handleRevert();
    tab.linkedBrowser.focus();
  } finally {
    SpecialPowers.clipboardCopyString("");
    WhimsyWebKit._service = realService;
    document.removeEventListener("command", onCommand, true);
    await noToasts();
    if (tab?.isConnected) {
      BrowserTestUtils.removeTab(tab);
    }
    await shortcutStep(new Promise(resolve => server.stop(resolve)), "Stop the WebKit shortcut HTTP server");
    await shortcutStep(SpecialPowers.popPrefEnv(), "WebKit shortcut preferences: SpecialPowers.popPrefEnv");
  }
});

add_task(async function test_hidden_ancestors_do_not_make_middle_squares() {
  await noToasts();
  const parent = document.createElementNS("http://www.w3.org/1999/xhtml", "div");
  const surface = document.createElementNS("http://www.w3.org/1999/xhtml", "div");
  surface.className = "whimsy-surface";
  surface.style.cssText = "position:absolute;left:0;top:0;width:160px;height:90px;opacity:1;visibility:visible;display:block";
  parent.style.cssText = "position:fixed;left:40%;top:40%;width:200px;height:120px";
  parent.appendChild(surface);
  document.getElementById("mainPopupSet").appendChild(parent);
  try {
    const baseline = WhimsyEngineTabs.collectOverlayExclusions(window);
    Assert.equal(baseline.length, 1, "A visible middle-of-page surface makes a paint region");
    for (const style of ["opacity:0", "visibility:hidden", "display:none", "transform:scale(0)", "transform:translateX(-10000px)"]) {
      parent.style.cssText = `position:fixed;left:40%;top:40%;width:200px;height:120px;${style}`;
      // Visibility can be overridden on a child; test an inherited value.
      surface.style.visibility = "inherit";
      Assert.deepEqual(WhimsyEngineTabs.collectOverlayExclusions(window), [], `${style} on an ancestor leaves no middle square`);
    }
    parent.style.cssText = "position:fixed;left:40%;top:40%;width:0;height:0;overflow:hidden";
    Assert.deepEqual(WhimsyEngineTabs.collectOverlayExclusions(window), [], "A fully clipped surface contributes no rectangle");
  } finally {
    parent.remove();
  }
});
