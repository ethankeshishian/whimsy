// Run with: node --test whimsy/tests/test_glance_expand.mjs
// Execute Zen's actual creation/promotion methods and the actual overlay, with
// tabbox's selected-attribute guard and gBrowser's identity guard modeled below.
// Browser event dispatch, layout, and native keys belong to the mochitest.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import vm from "node:vm";

const root = new URL("../../", import.meta.url);
const helperSource = readFileSync(new URL("src/zen/whimsy/WhimsyGlance.sys.mjs", root), "utf8");
const fixes = JSON.parse(execFileSync("python3", ["-c", `
import json
from whimsy.overlay import HOTFIXES
print(json.dumps([f for f in HOTFIXES if f['id'] in {
    'glance-parent-logical-selection', 'glance-expand-selection-and-mru'}]))
`], { cwd: root, encoding: "utf8", env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1" } }));
assert.equal(fixes.length, 2);
let original = readFileSync(new URL("src/zen/glance/ZenGlanceManager.mjs", root), "utf8");
for (const fix of fixes) {
  original = original.replace(fix.new, fix.old);
  assert.equal(original.split(fix.old).length, 2, `${fix.id}: unique upstream anchor`);
}
let patched = original;
for (const fix of fixes) {
  patched = patched.replace(fix.old, fix.new);
}

function tab(name) {
  const attrs = new Map();
  const container = { style: { inset: "" }, removeAttribute() {}, classList: { remove() {} } };
  const self = {
    name, linkedBrowser: { closest: () => container },
    closest: selector => selector == ".tabbrowser-tab" ? self : null,
    contains: value => value == self,
    getAttribute: key => attrs.get(key) ?? "",
    setAttribute: (key, value) => attrs.set(key, value),
    removeAttribute: key => attrs.delete(key),
    hasAttribute: key => attrs.has(key),
    get selected() { return attrs.has("selected"); },
    set _selected(value) { value ? attrs.set("selected", true) : attrs.delete("selected"); },
    querySelector: () => ({ appendChild() {} }),
  };
  return self;
}

function fixture(source, kind, helper = helperSource) {
  const parent = tab(kind);
  const expanded = tab("expanded");
  if (kind != "normal") {
    parent.setAttribute("pinned", true);
  }
  if (kind == "essential") {
    parent.setAttribute("zen-essential", true);
  }
  const other = tab("other normal tab");
  let selected = expanded;
  expanded._selected = true;
  let events = 0;
  let invalidations = 0;
  const browser = {
    get selectedTab() { return selected; },
    set selectedTab(value) {
      // Tabbrowser.setSelectedTab and TabsBase.selectedItem respectively.
      if (selected == value || value.selected) {
        return;
      }
      selected._selected = false;
      value._selected = true;
      selected = value;
      events++;
    },
    TabStateFlusher: { flush() {} },
    tabContainer: { _invalidateCachedTabs() { invalidations++; } },
  };
  const win = { document: { getElementById: () => null }, gBrowser: browser, ctrlTab: {
    _recentlyUsedTabs: [parent, other],
    attachTab(value, pos) {
      this._recentlyUsedTabs = this._recentlyUsedTabs.filter(t => t != value);
      this._recentlyUsedTabs.splice(pos, 0, value);
    },
  } };
  const context = vm.createContext({ window: win, gBrowser: browser,
    nsZenDOMOperatedFeature: class {},
    Ci: { nsIWebNavigation: { LOAD_FLAGS_BYPASS_PROXY: 1, LOAD_FLAGS_BYPASS_CACHE: 2 } },
    Services: { prefs: { getIntPref: () => 0, getBoolPref: () => true }, io: { newURI: spec => ({ spec }) } },
    gZenUIManager: { generateUuidv4: () => "glance" },
    ChromeUtils: {
      importESModule: () => ({ WhimsyGlance: context.WhimsyGlance, WhimsySidePanel: context.WhimsySidePanel }),
      defineESModuleGetters(lazy) {
        lazy.PrivateBrowsingUtils = { isWindowPrivate: () => false };
        lazy.WhimsyTabs = { contentOwner: value => value };
      },
    },
  });
  vm.runInContext(`{${readFileSync(new URL("src/zen/whimsy/WhimsySidePanel.sys.mjs", root), "utf8")
    .replace("export const WhimsySidePanel =", "globalThis.WhimsySidePanel =")}}`, context);
  const panel = context.WhimsySidePanel.forWindow(win);
  vm.runInContext(helper.replaceAll("export const ", "globalThis."), context);
  vm.runInContext(source.replace(/^import .*;$/m, "")
    .replace("  // Animation state", `
  createExistingForTest(parent, existing) {
    return this.#createBrowserElement({ url: "https://example.org/" }, parent, existing);
  }
  promoteForTest() {
    this.browserWrapper = { style: { inset: "" }, removeAttribute() {} };
    this.#prepareTabForFullOpen();
  }
  // Animation state`), context);
  const manager = win.gZenGlanceManager;
  manager.createExistingForTest(parent, expanded);
  return { parent, expanded, other, browser, manager, win, panel,
    events: () => events, invalidations: () => invalidations,
    selectParentWithStaleChild() { selected = parent; parent._selected = true; },
  };
}

for (const kind of ["pinned", "essential", "normal"]) {
  test(`${kind}: existing-tab Glance does not logically select its parent`, () => {
    const old = fixture(original, kind);
    assert.equal(old.parent.selected, true, "baseline sets two selected attributes");
    const fixed = fixture(patched, kind);
    assert.equal(fixed.parent.selected, false);
    assert.equal(fixed.browser.selectedTab, fixed.expanded);
    assert.equal(fixed.expanded.selected, true);
  });

  test(`${kind}: promotion immediately joins MRU without another TabSelect`, () => {
    const old = fixture(original, kind);
    old.manager.promoteForTest();
    assert.equal(old.win.ctrlTab._recentlyUsedTabs.includes(old.expanded), false);
    const fixed = fixture(patched, kind);
    fixed.manager.promoteForTest();
    assert.deepEqual(fixed.win.ctrlTab._recentlyUsedTabs, [fixed.expanded, fixed.parent, fixed.other]);
    assert.equal(fixed.parent.selected, false);
    assert.equal(fixed.events(), 0, "no artificial TabSelect is needed");
    assert.equal(fixed.invalidations(), 1);
    assert.equal(fixed.expanded.hasAttribute("glance-id"), false);
    assert.equal(fixed.parent.hasAttribute("glance-id"), false);
  });

  test(`${kind}: promotion repairs a stale selected attribute through real tab selection`, () => {
    const old = fixture(original, kind);
    old.selectParentWithStaleChild();
    old.manager.promoteForTest();
    assert.equal(old.browser.selectedTab, old.parent, "baseline hits the tabbox guard");
    const fixed = fixture(patched, kind);
    fixed.selectParentWithStaleChild();
    fixed.manager.promoteForTest();
    assert.equal(fixed.browser.selectedTab, fixed.expanded);
    assert.equal(fixed.parent.selected, false);
    assert.equal(fixed.expanded.selected, true);
    assert.equal(fixed.events(), 1, "a genuine selection updates the browser");
  });
}

test("promotion works when MRU switching has never initialized", () => {
  const fixed = fixture(patched, "pinned");
  fixed.win.ctrlTab._recentlyUsedTabs = null;
  fixed.manager.promoteForTest();
  assert.equal(fixed.browser.selectedTab, fixed.expanded);
  assert.equal(fixed.win.ctrlTab._recentlyUsedTabs, null);
});

function mouseClick(f, target) {
  let stopped = false;
  const event = { target, button: 0, getModifierState: () => false,
    stopPropagation() { stopped = true; }, preventDefault() {} };
  // Execute the real window-capture handlers before modeled native selection.
  // Showing a popover deliberately leaves gBrowser.selectedTab unchanged.
  f.panel.toggle = value => { f.panel.tab = value; };
  f.panel.onMouseDown(event);
  if (!stopped) {
    f.browser.selectedTab = target;
  }
  f.panel.onClick(event);
  return stopped;
}

test("Essential: the baseline click is intercepted by default popover routing", () => {
  // Reconstruct the landed helper without consulting Git history (also works
  // in source archives). Its only difference here is the new routing handoff.
  const landedHelper = helperSource.replace(/    if \(parent.hasAttribute\("zen-essential"\)\) \{[\s\S]*?\n    \}\n/, "");
  assert.notEqual(landedHelper, helperSource);
  const old = fixture(patched, "essential", landedHelper);
  old.manager.promoteForTest();
  assert.equal(old.parent.selected, false, "the landed fix already cleared the logical flag");
  assert.equal(mouseClick(old, old.parent), true);
  assert.equal(old.browser.selectedTab, old.expanded);
  assert.equal(old.panel.tab, old.parent, "the correct tile opens as a popover instead");
});

test("Essential: clicks from a promoted Glance return to its full-page parent", () => {
  const fixed = fixture(patched, "essential");
  fixed.manager.promoteForTest();
  assert.equal(mouseClick(fixed, fixed.parent), false);
  assert.equal(fixed.browser.selectedTab, fixed.parent);
  assert.equal(fixed.panel.tab, null);
  assert.equal(fixed.parent.hasAttribute("whimsy-side-panel-off"), false);
  fixed.browser.selectedTab = fixed.expanded;
  assert.equal(mouseClick(fixed, fixed.parent), false, "still works after Ctrl+Tab back to the child");
});

test("Essential: unrelated pages retain default popover routing", () => {
  const fixed = fixture(patched, "essential");
  fixed.manager.promoteForTest();
  fixed.browser.selectedTab = fixed.other;
  assert.equal(mouseClick(fixed, fixed.parent), true);
  assert.equal(fixed.browser.selectedTab, fixed.other);
  assert.equal(fixed.panel.tab, fixed.parent);
});

test("Essential: expansion from a floating parent retains popover routing", () => {
  const fixed = fixture(patched, "essential");
  fixed.panel.glanceSession = { tab: fixed.parent, page: fixed.other };
  fixed.manager.promoteForTest();
  fixed.panel.glanceSession = null;
  assert.equal(mouseClick(fixed, fixed.parent), true);
  assert.equal(fixed.browser.selectedTab, fixed.expanded);
});

for (const kind of ["pinned", "normal"]) {
  test(`${kind}: parent clicks continue to use native selection`, () => {
    const fixed = fixture(patched, kind);
    fixed.manager.promoteForTest();
    assert.equal(mouseClick(fixed, fixed.parent), false);
    assert.equal(fixed.browser.selectedTab, fixed.parent);
    assert.equal(fixed.panel.tab, null);
  });
}
