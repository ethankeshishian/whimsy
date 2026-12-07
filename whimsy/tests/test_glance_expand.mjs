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
  return {
    name, linkedBrowser: { closest: () => container },
    getAttribute: key => attrs.get(key) ?? "",
    setAttribute: (key, value) => attrs.set(key, value),
    removeAttribute: key => attrs.delete(key),
    hasAttribute: key => attrs.has(key),
    get selected() { return attrs.has("selected"); },
    set _selected(value) { value ? attrs.set("selected", true) : attrs.delete("selected"); },
    querySelector: () => ({ appendChild() {} }),
  };
}

function fixture(source, kind) {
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
  const win = { gBrowser: browser, ctrlTab: {
    _recentlyUsedTabs: [parent, other],
    attachTab(value, pos) {
      this._recentlyUsedTabs = this._recentlyUsedTabs.filter(t => t != value);
      this._recentlyUsedTabs.splice(pos, 0, value);
    },
  } };
  const context = vm.createContext({ window: win, gBrowser: browser,
    nsZenDOMOperatedFeature: class {},
    Services: { prefs: { getIntPref: () => 0 }, io: { newURI: spec => ({ spec }) } },
    gZenUIManager: { generateUuidv4: () => "glance" },
    ChromeUtils: { importESModule: () => ({ WhimsyGlance: context.WhimsyGlance }) },
  });
  vm.runInContext(readFileSync(new URL("src/zen/whimsy/WhimsyGlance.sys.mjs", root), "utf8")
    .replaceAll("export const ", "globalThis."), context);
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
  return { parent, expanded, other, browser, manager, win,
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
