// Engine-free checks of the real collector and scheduling code. Native key
// routing, CSS layout, and the composited mask are covered by the headed
// browser_whimsy_webkit_overlays.js test, not by these DOM/API fixtures.
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const source = fs.readFileSync(new URL("../../src/zen/whimsy/WhimsyEngineTabs.sys.mjs", import.meta.url), "utf8");
let denyShortcuts = false;
const permissionObservers = new Map();
const context = vm.createContext({
  ChromeUtils: { defineESModuleGetters() {} },
  Services: {
    scriptSecurityManager: { createContentPrincipal: () => ({}) },
    perms: { DENY_ACTION: 2, testPermissionFromPrincipal: () => denyShortcuts ? 2 : 0 },
    obs: { addObserver: (cb, topic) => permissionObservers.set(topic, cb) },
  },
});
vm.runInContext(source.replace("export const WhimsyEngineTabs", "const WhimsyEngineTabs") + "\nglobalThis.tabs = WhimsyEngineTabs;", context);
const tabs = context.tabs;
let checks = 0;
const equal = (a, b) => { checks++; assert.deepEqual(JSON.parse(JSON.stringify(a)), b); };
const style = () => ({ display: "block", visibility: "visible", opacity: "1", overflowX: "visible", overflowY: "visible", width: "200px", height: "80px", boxSizing: "border-box", borderTopLeftRadius: "14px", borderTopRightRadius: "14px", borderBottomLeftRadius: "14px", borderBottomRightRadius: "14px" });
const rect = (x = 100, y = 100, width = 200, height = 80) => ({ left: x, top: y, right: x + width, bottom: y + height, width, height });
function element(localName = "div", attrs = {}) {
  return {
    localName, id: attrs.id || "", isConnected: true, hidden: false,
    cs: style(), r: rect(), parentElement: null,
    getAttribute: name => attrs[name] ?? "",
    hasAttribute: name => name in attrs,
    matches(selector) { return selector == ":popover-open" && !!this.popoverOpen; },
    getBoundingClientRect() { return this.r; },
    checkVisibility() {
      // Only model box generation here. Ancestor opacity, clipping, and
      // viewport rejection must be done by the production collector.
      return this.cs.display != "none" && this.cs.visibility != "hidden";
    },
    closest() { return this.overlay ? this : null; },
    querySelector() { return null; },
  };
}
const toast = element();
const parent = element();
toast.parentElement = parent;
let toasts = [];
let panels = [];
let keys = [];
const doc = {
  getElementById: () => null,
  querySelectorAll(selector) {
    if (selector == "keyset key, key") return keys;
    if (selector == "panel") return panels;
    if (selector.startsWith("#zen-toast-container")) return toasts;
    return [];
  },
};
const win = { document: doc, innerWidth: 1000, innerHeight: 800, getComputedStyle: el => el.cs };
equal(tabs.collectOverlayExclusions(win), []);
toasts = [toast];
equal(tabs.collectOverlayExclusions(win), [[100, 100, 200, 80, 14]]);
parent.cs.opacity = "0";
equal(tabs.collectOverlayExclusions(win), []);
parent.cs.opacity = "0.005";
equal(tabs.collectOverlayExclusions(win), []);
parent.cs.opacity = "1";
parent.hidden = true;
equal(tabs.collectOverlayExclusions(win), []);
parent.hidden = false;
parent.cs.overflowX = parent.cs.overflowY = "hidden";
parent.r = rect(500, 500, 10, 10);
equal(tabs.collectOverlayExclusions(win), []);
parent.cs.overflowX = parent.cs.overflowY = "visible";
toast.r = rect(-500, 0);
equal(tabs.collectOverlayExclusions(win), []);
toast.r = rect(100, 100, 0, 0);
equal(tabs.collectOverlayExclusions(win), []);
toast.r = rect(100, 100, 100, 40);
equal(tabs.collectOverlayExclusions(win), [[100, 100, 100, 40, 7]]);
toasts = [];
equal(tabs.collectOverlayExclusions(win), []);
const panel = element("panel", { panelopen: "true" });
panels = [panel];
panel.state = "closed";
equal(tabs.collectOverlayExclusions(win), []);

// Zen paints its expanded URL bar on .urlbar-background. The results view
// has square transparent corners; emitting it too unmasks a backdrop square.
panels = [];
const bar = element("moz-urlbar", { id: "urlbar", open: "true", "breakout-extend": "true" });
const background = element("div");
const resultsView = element("div");
background.r = rect(300, 200, 400, 160);
background.cs.width = "400px"; background.cs.height = "160px";
background.cs.borderTopLeftRadius = background.cs.borderTopRightRadius =
  background.cs.borderBottomLeftRadius = background.cs.borderBottomRightRadius = "15px";
resultsView.r = rect(300, 240, 400, 120);
resultsView.cs.borderTopLeftRadius = resultsView.cs.borderTopRightRadius =
  resultsView.cs.borderBottomLeftRadius = resultsView.cs.borderBottomRightRadius = "0px";
bar.querySelector = selector => selector == ".urlbar-background" ? background : resultsView;
const container = element("vbox");
container.id = "zen-toast-container";
container.cs.borderTopLeftRadius = "0px";
const urlbarWin = { ...win, document: { ...doc,
  getElementById: id => id == "urlbar" ? bar : id == "zen-toast-container" ? container : null,
}, gURLBar: { view: { isOpen: true } } };
const sources = [];
equal(tabs.collectOverlayExclusions(urlbarWin, sources), [[300, 200, 400, 160, 15]]);
equal(sources.map(s => [s.selector, s.rect]), [["#urlbar .urlbar-background", [300, 200, 400, 160, 15]]]);
// Stale open/breakout attributes on a collapsed bar cannot keep an exclusion.
urlbarWin.gURLBar.view.isOpen = false;
equal(tabs.collectOverlayExclusions(urlbarWin), []);
bar.popoverOpen = true;
equal(tabs.collectOverlayExclusions(urlbarWin), [[300, 200, 400, 160, 15]]);
bar.popoverOpen = false;
toasts = [toast]; toast.r = rect();
equal(tabs.collectOverlayExclusions(urlbarWin), [[100, 100, 200, 80, 14]]);
toasts = [];
equal(tabs.collectOverlayExclusions(urlbarWin), []); // empty, visible container

// Execute the real chrome/native handoff for a hidden WebKit placeholder and
// a focusable Chromium placeholder. Zen's close path retries browser.focus();
// neither its failure nor focusin re-entry may leave the input focused.
const realSyncLayout = tabs.syncLayout;
for (const engine of ["webkit", "chromium"]) {
  const order = [];
  const input = { localName: "input" }, root = { localName: "window" };
  const focusDoc = { activeElement: input };
  let nativeFocused = false, clearMovesNative = true;
  const focusWin = { document: focusDoc, gBrowser: {} };
  const browser = { focus() {
    order.push("Zen browser.focus");
    if (engine == "chromium") {
      focusDoc.activeElement = browser;
      tabs.focusTab(focusTab); // actual focusin re-entry
    }
  } };
  const focusTab = { selected: true, _whimsyEngineState: {
    id: 18, engine, browser, win: focusWin,
  } };
  focusWin.gBrowser.selectedTab = focusTab;
  focusWin.gURLBar = {
    get focused() { return focusDoc.activeElement == input; },
    view: { isOpen: true, close() {
      order.push("close");
      this.isOpen = false;
      browser.focus(); // Zen's #closePopover
    } },
  };
  context.Services.focus = { activeWindow: focusWin, clearFocus(w) {
    assert.equal(w, focusWin);
    order.push("clear"); focusDoc.activeElement = root;
    if (clearMovesNative) nativeFocused = false;
  } };
  tabs.syncLayout = w => {
    assert.equal(w, focusWin);
    order.push("layout");
  };
  tabs.registerEngine(engine, { service: {
    focus(id) { order.push(`native:${id}`); nativeFocused = true; },
    isFocused() { return nativeFocused; },
  } });
  tabs.focusTab(focusTab);
  equal(focusWin.gURLBar.focused, false);
  equal(focusWin.gURLBar.view.isOpen, false);
  equal(focusDoc.activeElement === input, false);
  equal(nativeFocused, true);
  equal(order, ["clear", "close", "Zen browser.focus", "native:18", "layout"]);

  // The native click event uses the same handoff, even when Gecko still has
  // URL-bar focus. An event overtaken by chrome focus must not steal it back.
  order.length = 0;
  focusDoc.activeElement = input; focusWin.gURLBar.view.isOpen = true;
  tabs._onNativeEvent(focusTab, 18, "page-focus", "");
  equal(focusWin.gURLBar.focused, false);
  equal(focusWin.gURLBar.view.isOpen, false);
  equal(order, ["clear", "close", "Zen browser.focus", "native:18", "layout"]);
  order.length = 0;
  nativeFocused = false; focusDoc.activeElement = input;
  tabs._onNativeEvent(focusTab, 18, "page-focus", "");
  equal(order, []);
  equal(focusWin.gURLBar.focused, true);
  nativeFocused = true;
  context.Services.focus.activeWindow = {};
  tabs._onNativeEvent(focusTab, 18, "page-focus", ""); // window lost activation
  equal(order, []);
  equal(focusWin.gURLBar.focused, true);
  context.Services.focus.activeWindow = focusWin;
  tabs._onNativeEvent(focusTab, 19, "page-focus", ""); // old native id
  equal(order, []);
  focusTab.selected = false; focusWin.gBrowser.selectedTab = {};
  tabs._onNativeEvent(focusTab, 18, "page-focus", "");
  tabs.focusTab(focusTab);
  equal(order, []);
  focusTab.selected = true; focusWin.gBrowser.selectedTab = focusTab;
  focusTab._whimsyEngineState.geckoPage = "neterror";
  tabs._onNativeEvent(focusTab, 18, "page-focus", "");
  tabs.focusTab(focusTab);
  equal(order, []);
  delete focusTab._whimsyEngineState.geckoPage;
  focusTab._whimsyEngineState.id = 0; // discarded
  tabs.focusTab(focusTab);
  equal(order, []);
  focusTab._whimsyEngineState.id = 18;
  delete focusWin.gURLBar;
  tabs.focusTab(focusTab);
  equal(order, ["clear", "native:18", "layout"]);
  // No second makeFirstResponder/set_focus when chrome cleanup left the
  // native editor's responder intact (preserves the clicked field/iframe).
  order.length = 0;
  clearMovesNative = false;
  tabs.focusTab(focusTab);
  equal(order, ["clear", "layout"]);
  equal(nativeFocused, true);
}
tabs.syncLayout = realSyncLayout;
panels = [panel];
panel.state = "open";
equal(tabs.collectOverlayExclusions(win), [[100, 100, 200, 80, "hit"]]);
panel.state = "closed";
equal(tabs.collectOverlayExclusions(win), []);

keys = [
  element("key", { id: "copyURL", modifiers: "accel,shift", key: "C", command: "cmd_zenCopyCurrentURL" }),
  element("key", { id: "markdown", modifiers: "accel,alt,shift", key: "C", command: "cmd_zenCopyCurrentURLMarkdown" }),
  element("key", { id: "quote", modifiers: "accel,control,shift", key: "C", command: "cmd_whimsyCopyURLQuote" }),
  element("key", { id: "copy", modifiers: "accel", key: "C", command: "cmd_copy" }),
  element("key", { id: "pastePlain", modifiers: "accel,shift", key: "V", command: "cmd_pasteNoFormatting" }),
  element("key", { id: "internal", modifiers: "accel,shift", key: "X", internal: "true" }),
  element("key", { id: "disabled", modifiers: "accel", key: "Q", disabled: "true" }),
  element("key", { id: "enabled", modifiers: "accel", key: "L", disabled: "false" }),
  element("key", { id: "f6", keycode: "VK_F6" }),
  element("key", { id: "alt", modifiers: "alt", key: "X" }),
  element("key", { id: "newTab", modifiers: "accel", key: "T", reserved: "true" }),
  element("key", { id: "quit", modifiers: "accel", key: "Q", reserved: "true", internal: "true" }),
  element("key", { id: "never", modifiers: "accel", key: "B", reserved: "false" }),
  element("key", { id: "optionReserved", modifiers: "accel,alt", key: "C", reserved: "true" }),
];
equal(tabs.collectReservedShortcuts(win).map(s => s.id), ["key_ctrlTab", "key_ctrlShiftTab", "quote", "newTab", "quit", "optionReserved"]);
equal(tabs.collectReservedShortcuts(win).find(s => s.id == "optionReserved"), { id: "optionReserved", command: "", key: "c", keyCode: 0, ctrl: false, shift: false, alt: true, meta: true });
// Gecko's permission rule reserves unset/"pref" but respects reserved=false
// and the editing exemption. Each engine tab must use its own live principal.
denyShortcuts = true;
equal(tabs.collectReservedShortcuts(win, { uri: {}, browser: { contentPrincipal: { originAttributes: {} } } }).map(s => s.id),
  ["key_ctrlTab", "key_ctrlShiftTab", "copyURL", "markdown", "quote", "enabled", "f6", "alt", "newTab", "quit", "optionReserved"]);
denyShortcuts = false;

// Diagnose actual native synchronization, including tab recreation and a
// rejected service call; recollecting keys must not disguise a missing send.
const sent = [];
let rejectSend = false;
tabs.registerEngine("chromium", { service: {
  setReservedShortcuts(id, json) {
    if (rejectSend) throw new Error("native tab unavailable");
    sent.push({ id, shortcuts: JSON.parse(json) });
  },
} });
const nativeState = { id: 12, engine: "chromium" };
const nativeTab = { _whimsyEngineState: nativeState };
const syncWin = { ...win, gBrowser: { tabs: [nativeTab], selectedTab: nativeTab } };
equal(tabs.reservedShortcutsOf(nativeTab), []);
tabs.syncReservedShortcuts(syncWin, nativeState);
equal(tabs.reservedShortcutsOf(nativeTab), sent.at(-1).shortcuts);
equal(tabs.reservedShortcutsOf(nativeTab).some(s => s.key == "t" && s.meta), true);
// Returned diagnostics cannot mutate the snapshot.
tabs.reservedShortcutsOf(nativeTab)[0].key = "changed";
equal(tabs.reservedShortcutsOf(nativeTab)[0].key, "tab");
nativeState.id = 13;
equal(tabs.reservedShortcutsOf(nativeTab), []);
rejectSend = true;
tabs.syncReservedShortcuts(syncWin);
equal(tabs.reservedShortcutsOf(nativeTab), []);
rejectSend = false;
tabs.syncReservedShortcuts(syncWin);
equal(sent.at(-1).id, 13);
equal(tabs.reservedShortcutsOf(nativeTab), sent.at(-1).shortcuts);
nativeState.id = 0;
equal(tabs.reservedShortcutsOf(nativeTab), []);
equal(tabs.reservedShortcutsOf(null), []);

// Real command routing, including the parked remote browser's precedence over
// window controllers. Native focus, not Gecko's stale focused DOM, owns edits.
for (const engine of ["webkit", "chromium"]) {
  const edits = [], gecko = [], enabled = [];
  let focused = true, focusThrows = false, installed;
  tabs.registerEngine(engine, { service: {
    isFocused(id) {
      if (focusThrows) throw new Error("native view unavailable");
      return focused && id == 41;
    },
    editCommand: (...args) => edits.push(args),
  } });
  const editState = { id: 41, engine };
  const editTab = { _whimsyEngineState: editState };
  const editWin = {
    gBrowser: { selectedTab: editTab },
    controllers: {
      insertControllerAt(index, controller) { equal(index, 0); installed = controller; },
      removeController(controller) { equal(controller === installed, true); installed = null; },
    },
    goDoCommand(command, ...args) { gecko.push(["do", command, ...args]); return "Gecko"; },
    goUpdateCommand(command) { gecko.push(["update", command]); return "Gecko"; },
    goSetCommandEnabled: (command, value) => enabled.push([command, value]),
  };
  const originalDo = editWin.goDoCommand, originalUpdate = editWin.goUpdateCommand;
  const remove = tabs._installEditController(editWin);
  for (const [command, native] of Object.entries({
    cmd_copy: "copy", cmd_cut: "cut", cmd_paste: "paste",
    cmd_pasteNoFormatting: "pasteNoFormatting", cmd_selectAll: "selectAll",
    cmd_undo: "undo", cmd_redo: "redo", cmd_delete: "delete",
  })) {
    equal(installed.supportsCommand(command), true);
    equal(installed.isCommandEnabled(command), true);
    editWin.goUpdateCommand(command);
    equal(enabled.at(-1), [command, true]);
    editWin.goDoCommand(command);
    equal(edits.at(-1), [41, native, ""]);
  }
  equal(gecko, []);
  // Copy URL / New Tab never become edit commands.
  for (const command of ["cmd_zenCopyCurrentURL", "cmd_newNavigatorTab", "toString"]) {
    equal(installed.supportsCommand(command), false);
    equal(editWin.goDoCommand(command, "argument"), "Gecko");
    equal(gecko.at(-1), ["do", command, "argument"]);
  }
  const count = edits.length;
  const relinquishes = change => {
    change();
    equal(installed.supportsCommand("cmd_copy"), false);
    equal(installed.isCommandEnabled("cmd_copy"), false);
    installed.doCommand("cmd_copy"); // recheck even for a cached controller
    equal(editWin.goDoCommand("cmd_copy"), "Gecko");
    equal(editWin.goUpdateCommand("cmd_copy"), "Gecko");
    equal(edits.length, count);
  };
  relinquishes(() => { focused = false; }); // URL bar / find bar / chrome
  focused = true;
  relinquishes(() => { focusThrows = true; });
  focusThrows = false;
  relinquishes(() => { editState.geckoPage = "tabcrashed"; });
  delete editState.geckoPage;
  relinquishes(() => { editState.id = 0; }); // discarded native view
  editState.id = 41;
  relinquishes(() => { editWin.gBrowser.selectedTab = {}; }); // Firefox tab
  editWin.gBrowser.selectedTab = editTab;
  equal(installed.supportsCommand("cmd_copy"), true);
  installed.doCommand("cmd_copy");
  equal(edits.length, count + 1);
  remove();
  equal(installed, null);
  equal(editWin.goDoCommand === originalDo, true);
  equal(editWin.goUpdateCommand === originalUpdate, true);
}

// Run the actual window observer/scheduler block with controllable frames.
const pending = new Map();
const observers = [];
const listeners = new Map();
let nextFrame = 1;
let shown = true;
let syncs = 0;
let keySyncs = 0;
let animations = [];
let movingToasts = [];
const nativeFrames = [];
const roots = new Map(["urlbar", "zen-toast-container", "mainPopupSet", "zen-tabbox-wrapper"].map(id => [id, element()]));
const tabContainer = { addEventListener() {} };
const fixtureDoc = {
  documentElement: element(), getElementById: id => roots.get(id),
  querySelectorAll: selector => selector.startsWith("#zen-toast-container") ? movingToasts : [],
  getAnimations: () => animations,
  addEventListener: (type, cb) => listeners.set(type, cb),
};
const fixtureWin = {
  gBrowser: { selectedTab: {}, tabContainer }, document: fixtureDoc,
  innerWidth: 1000, innerHeight: 800, getComputedStyle: el => el.cs,
  requestAnimationFrame(cb) { const id = nextFrame++; pending.set(id, cb); return id; },
  MutationObserver: class {
    constructor(callback) { this.callback = callback; this.roots = []; observers.push(this); }
    observe(node, options) { this.roots.push([node, options]); }
  },
};
context.fixtureWin = fixtureWin;
context.fixtureOwner = { _engineShown: () => shown, syncLayout: () => {
  syncs++; nativeFrames.push(tabs.collectOverlayExclusions(fixtureWin));
}, syncReservedShortcuts: () => keySyncs++ };
const start = source.indexOf("    // Motion uses Web Animations");
const end = source.indexOf("    const onPopupChange", start);
vm.runInContext(`(function() { const win = fixtureWin, doc = win.document, gBrowser = win.gBrowser; ${source.slice(start, end)} }).call(fixtureOwner);`, context);
function tick() { const jobs = [...pending.values()]; pending.clear(); jobs.forEach(cb => cb()); }
equal(pending.size, 0);
observers[0].callback([]);
observers[0].callback([]);
equal(pending.size, 1);
const animated = element(); animated.overlay = true;
movingToasts = [animated];
const animation = { playState: "running", effect: { target: animated, getComputedTiming: () => ({ iterations: 1 }) } };
animations = [animation];
tick(); equal(syncs, 1); equal(pending.size, 1);
tick(); equal(syncs, 2); equal(pending.size, 1);
animation.playState = "finished";
tick(); equal(syncs, 3); equal(pending.size, 0);
equal(nativeFrames.at(-1), [[100, 100, 200, 80, 14]]);
// The toast removes itself after its exit Promise resolves. Its observer must
// send an empty final list even if the animation has already left getAnimations.
movingToasts = [];
observers[0].callback([{ type: "childList", removedNodes: [animated] }]);
tick(); equal(nativeFrames.at(-1), []); equal(pending.size, 0);
// Cancellation/end still requests a final sync, and idle has no frame loop.
listeners.get("transitioncancel")({ target: animated });
tick(); equal(syncs, 5); equal(pending.size, 0);
animation.playState = "running";
animation.effect.getComputedTiming = () => ({ iterations: Infinity });
listeners.get("animationstart")({ target: animated });
tick(); equal(syncs, 6); equal(pending.size, 0);
shown = false;
observers[0].callback([]); equal(pending.size, 0);
const keyset = element("keyset");
observers[1].callback([{ addedNodes: [keyset] }]);
equal(observers[1].roots.length, 2);
tick(); equal(keySyncs, 1);
equal(observers[1].roots[1][1].attributeFilter.includes("reserved"), true);
permissionObservers.get("perm-changed")(null, "perm-changed", "cleared");
equal(keySyncs, 2);

// Both headed tests use the same bounded-step helper. Execute their real
// helper with a fake clock so a missing native callback is a clear failure,
// and successful/error steps leave no deadline timer behind.
for (const file of ["browser_whimsy_chromium_parity.js", "browser_whimsy_webkit_overlays.js"]) {
  const testSource = fs.readFileSync(new URL(`../../src/zen/whimsy/tests/${file}`, import.meta.url), "utf8");
  const helper = testSource.slice(testSource.indexOf("async function shortcutStep("), testSource.indexOf("\n}\n", testSource.indexOf("async function shortcutStep(")) + 3);
  let deadline;
  let cleared = false;
  const clock = vm.createContext({
    setTimeout(callback, ms) { equal(ms, 10000); deadline = callback; return 1; },
    clearTimeout(id) { equal(id, 1); cleared = true; },
  });
  vm.runInContext(helper + "\nglobalThis.step = shortcutStep;", clock);
  equal(await clock.step(Promise.resolve("delivered"), "Native key"), "delivered");
  equal(cleared, true);
  cleared = false;
  const pendingStep = clock.step(new Promise(() => {}), "Reserved Cmd+T must open a new tab");
  const rejected = assert.rejects(pendingStep, /Reserved Cmd\+T must open a new tab timed out after 10 s/);
  deadline();
  await rejected;
  checks++;
  equal(cleared, true);

  const conditionStart = testSource.indexOf("function shortcutCondition(");
  const conditionHelper = testSource.slice(conditionStart, testSource.indexOf("\n}\n", conditionStart) + 3);
  const timers = new Map();
  let nextTimer = 0;
  const pollingClock = vm.createContext({
    setTimeout(callback, ms) { timers.set(++nextTimer, { callback, ms }); return nextTimer; },
    clearTimeout(id) { timers.delete(id); },
  });
  vm.runInContext(conditionHelper + "\nglobalThis.condition = shortcutCondition;", pollingClock);
  await pollingClock.condition(async () => true, "Immediate selection");
  equal(timers.size, 0);
  const timeoutCondition = pollingClock.condition(() => new Promise(() => {}), "Native edit evaluation");
  const conditionRejected = assert.rejects(timeoutCondition, /Native edit evaluation timed out after 10 s/);
  equal([...timers.values()].map(t => t.ms), [10000]);
  [...timers.values()][0].callback();
  await conditionRejected;
  checks++;
  equal(timers.size, 0);
  let releaseCheck;
  const lateCondition = pollingClock.condition(() => new Promise(resolve => { releaseCheck = resolve; }), "Late native result");
  const lateRejected = assert.rejects(lateCondition, /Late native result timed out after 10 s/);
  [...timers.values()][0].callback();
  await lateRejected;
  checks++;
  releaseCheck(false);
  await Promise.resolve();
  equal(timers.size, 0); // an in-flight check cannot restart polling after timeout
}
console.log(`PASS ${checks} engine overlay assertions (DOM/API fixtures; native browser test still required)`);
