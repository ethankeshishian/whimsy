/* Any copyright is dedicated to the Public Domain.
   https://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

// Tree tabs (off by default): a tab opened from another gets nested under
// it; closing a parent archives the whole branch as one group instead of
// leaving orphans, and the depth cap caps the *visual* indent, not the data.

const { WhimsyTreeTabs } = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsyTreeTabs.sys.mjs");
const { WhimsyArchive } = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsyArchive.sys.mjs");

const startTabs = new Set(gBrowser.tabs);
registerCleanupFunction(() => {
  for (const tab of gBrowser.tabs.filter(t => !startTabs.has(t))) {
    if (tab.isConnected && !tab.closing) {
      BrowserTestUtils.removeTab(tab);
    }
  }
});

function openChildOf(opener, url) {
  const tab = BrowserTestUtils.addTab(gBrowser, url, { openerBrowser: opener.linkedBrowser });
  return BrowserTestUtils.browserLoaded(tab.linkedBrowser).then(() => tab);
}

add_task(async function test_depth_and_branch_archive() {
  await SpecialPowers.pushPrefEnv({ set: [["whimsy.feature.tree-tabs", true]] });
  const root = await BrowserTestUtils.openNewForegroundTab(gBrowser, "https://example.com/?root");
  const child = await openChildOf(root, "https://example.com/?child");
  const grandchild = await openChildOf(child, "https://example.com/?grandchild");
  WhimsyTreeTabs.render(window);

  is(WhimsyTreeTabs.depthOf(root), 0, "The root has no opener");
  is(WhimsyTreeTabs.depthOf(child), 1, "One level under its opener");
  is(WhimsyTreeTabs.depthOf(grandchild), 2, "Two");
  ok(WhimsyTreeTabs.hasChildren(window, root), "The root has children");
  is(child.getAttribute("whimsy-tree-depth"), "1", "The attribute CSS reads matches");

  const before = gBrowser.tabs.length;
  const closedBefore = WhimsyArchive.listEntries(window).length;
  gBrowser.removeTab(root, { animate: false });
  await TestUtils.waitForCondition(() => gBrowser.tabs.length == before - 3, "The whole branch closed together");
  await TestUtils.waitForCondition(
    () => WhimsyArchive.listEntries(window).length >= closedBefore + 3,
    "SessionStore recorded the entire branch"
  );
  const entries = WhimsyArchive.listEntries(window).slice(0, 3);
  ok(entries.every(e => e.reason == "tree"), "All three tagged as a tree-close");
  const groupIds = new Set(entries.map(e => e.groupId));
  is(groupIds.size, 1, "...and share one group id");

  for (const entry of entries) {
    const tab = WhimsyArchive.restore(window, entry.closedId);
    if (tab) {
      await BrowserTestUtils.browserLoaded(tab.linkedBrowser, false, entry.url);
      await BrowserTestUtils.removeTab(tab);
    }
  }
  await SpecialPowers.popPrefEnv();
});

add_task(async function test_off_by_default_and_orphan() {
  ok(!Services.prefs.getBoolPref("whimsy.feature.tree-tabs"), "Off by default, per the build-plan answer");
  const orphan = await BrowserTestUtils.openNewForegroundTab(gBrowser, "https://example.com/?orphan");
  is(WhimsyTreeTabs.depthOf(orphan), 0, "No opener at all renders at depth 0");
  BrowserTestUtils.removeTab(orphan);
});

// Keep these deliberately straightforward: they describe the pre-map walks.
function referenceAncestors(tree, tab) {
  const seen = new Set([tab]);
  const result = [];
  for (let parent = tree.openerOf(tab); parent && !seen.has(parent); parent = tree.openerOf(parent)) {
    result.push(parent);
    seen.add(parent);
  }
  return result;
}

function referenceDescendants(tree, win, tab) {
  const result = [];
  const stack = [tab];
  while (stack.length) {
    const current = stack.pop();
    for (const t of win.gBrowser.tabs) {
      if (t != tab && !result.includes(t) && tree.openerOf(t) == current) {
        result.push(t);
        stack.push(t);
      }
    }
  }
  return result;
}

function referenceRender(tree, win) {
  const { gBrowser } = win;
  const islands = tree.style == "islands";
  win.document.documentElement.setAttribute("whimsy-tree-tabs", islands ? "islands" : "tree");
  for (const tab of gBrowser.tabs) {
    if (!tree.eligible(tab)) {
      tab.removeAttribute("whimsy-tree-hidden");
      tab.querySelector(".whimsy-tree-toggle")?.remove();
      tab.removeAttribute("whimsy-tree-depth");
      tab.removeAttribute("whimsy-tree-has-children");
      tab.style.removeProperty("--whimsy-tree-color");
      continue;
    }
    if (tab.selected) {
      for (const parent of referenceAncestors(tree, tab)) {
        parent.removeAttribute("whimsy-tree-collapsed");
      }
    }
  }
  for (const tab of gBrowser.tabs.filter(t => tree.eligible(t))) {
    let depth = 0;
    let current = tab;
    while (depth < 4) {
      const opener = tree.openerOf(current);
      if (!opener) {
        break;
      }
      depth++;
      current = opener;
    }
    const hasChildren = gBrowser.tabs.some(t => tree.openerOf(t) == tab);
    tree.setTreeHidden(tab, referenceAncestors(tree, tab).some(t => t.hasAttribute("whimsy-tree-collapsed")));
    let button = tab.querySelector(".whimsy-tree-toggle");
    if (hasChildren && !button) {
      button = win.document.createElementNS("http://www.w3.org/1999/xhtml", "button");
      button.className = "whimsy-tree-toggle";
      button.type = "button";
      tab.querySelector(".tab-content").prepend(button);
    }
    if (!hasChildren) {
      button?.remove();
      tab.removeAttribute("whimsy-tree-collapsed");
    } else {
      const collapsed = tab.hasAttribute("whimsy-tree-collapsed");
      button.setAttribute("aria-expanded", String(!collapsed));
      win.document.l10n.setAttributes(button, collapsed ? "whimsy-tree-expand" : "whimsy-tree-collapse");
    }
    tab.setAttribute("whimsy-tree-depth", islands ? Math.min(depth, 1) : depth);
    tab.toggleAttribute("whimsy-tree-has-children", hasChildren);
    if (depth > 0) {
      tab.style.setProperty("--whimsy-tree-color", tree.colorFor(referenceAncestors(tree, tab).at(-1) ?? tab));
    } else {
      tab.style.removeProperty("--whimsy-tree-color");
    }
  }
  gBrowser.tabContainer._invalidateCachedVisibleTabs();
}

function treeFixture(size, seed) {
  const trace = [];
  let calls = 0;
  let openerLookups = 0;
  const document = {};
  class Tab {
    constructor(id) {
      this.id = id;
      this.localName = "tab";
      this.isConnected = true;
      this.ownerDocument = document;
      this.userContextId = 0;
      this.linkedBrowser = { browsingContext: { usePrivateBrowsing: false } };
      this.attrs = new Map([["zen-workspace-id", "a"]]);
      this.style = {
        setProperty: (key, value) => trace.push([id, "style", key, value]),
        removeProperty: key => trace.push([id, "unstyle", key]),
      };
    }
    get visible() { return !this.hasAttribute("hidden"); }
    get openerTab() { calls++; return this.parent; }
    hasAttribute(key) { return this.attrs.has(key); }
    getAttribute(key) { return this.attrs.get(key) ?? ""; }
    setAttribute(key, value) {
      trace.push([this.id, "set", key, String(value)]);
      this.attrs.set(key, String(value));
    }
    removeAttribute(key) {
      trace.push([this.id, "remove", key]);
      this.attrs.delete(key);
    }
    toggleAttribute(key, value) {
      if (value) {
        this.setAttribute(key, "");
      } else {
        this.removeAttribute(key);
      }
    }
    querySelector(selector) {
      if (selector == ".tab-content") {
        return { prepend: button => {
          trace.push([this.id, "prepend"]);
          this.button = button;
          button.tab = this;
        } };
      }
      return this.button;
    }
  }
  const tabs = Array.from({ length: size }, (_, i) => new Tab(i));
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
  for (let i = 1; i < size; i++) {
    // A long chain, a wide branch, then random forests in two spaces.
    tabs[i].parent = i < size / 3 ? tabs[i - 1] :
      i < size / 2 ? tabs[0] : random() < 0.15 ? null : tabs[Math.floor(random() * i)];
    if (i > size / 2 && random() < 0.4) {
      tabs[i].attrs.set("zen-workspace-id", "b");
    }
    if (random() < 0.12) {
      tabs[i].attrs.set("whimsy-tree-collapsed", "");
    }
    if (i > size / 2 && random() < 0.08) {
      tabs[i].pinned = true;
    }
  }
  tabs[5].attrs.set("whimsy-tree-collapsed", "");
  tabs[Math.floor(size / 4)].selected = true;
  // Both a collapsed cycle and a tail entering it, plus a self-opener.
  tabs[size - 1].parent = tabs[size - 2];
  tabs[size - 2].parent = tabs[size - 3];
  tabs[size - 3].parent = tabs[size - 1];
  tabs[size - 4].parent = tabs[size - 2];
  for (const tab of tabs.slice(-4)) {
    tab.pinned = false;
    tab.attrs.set("zen-workspace-id", "a");
  }
  tabs[size - 2].attrs.set("whimsy-tree-collapsed", "");
  tabs[size - 5].parent = tabs[size - 5];
  tabs[size - 6].closing = true;
  tabs[size - 7].isConnected = false;
  tabs[size - 8].parent = tabs[size - 6];
  tabs[size - 9].parent = tabs[size - 7];
  tabs[size - 17].ownerDocument = {};
  tabs[size - 10].userContextId = 1;
  tabs[size - 11].linkedBrowser.browsingContext.usePrivateBrowsing = true;
  tabs[size - 12].splitview = true;
  tabs[size - 13].attrs.set("zen-essential", "");
  tabs[size - 14].attrs.set("zen-empty-tab", "");
  const external = new Tab(size);
  tabs[size - 15].parent = external;
  tabs[size - 15].pinned = false;
  tabs[size - 15].attrs.set("zen-workspace-id", "a");
  // A connected opener outside tabs can point back at a leaf rendered
  // earlier: its collapse attribute must be removed before hiding this tail.
  external.parent = tabs[size - 16];
  tabs[size - 16].parent = null;
  tabs[size - 16].pinned = false;
  tabs[size - 16].attrs.set("zen-workspace-id", "a");
  tabs[size - 16].attrs.set("whimsy-tree-collapsed", "");
  for (const t of tabs) {
    if (t.parent == tabs[size - 16]) {
      t.parent = null;
    }
  }
  const win = {
    gBrowser: { tabs, tabContainer: { _invalidateCachedVisibleTabs: () => trace.push(["invalidate"]) } },
    document: {
      documentElement: { setAttribute: (...args) => trace.push(["document", ...args]) },
      createElementNS: (...args) => {
        trace.push(["create", ...args]);
        return {
          setAttribute(key, value) { trace.push([this.tab.id, "button", key, value]); },
          remove() { trace.push([this.tab.id, "remove-button"]); this.tab.button = null; },
        };
      },
      l10n: { setAttributes: (button, key) => trace.push([button.tab.id, "l10n", key]) },
    },
  };
  // Count method accesses without replacing the predicate: render also
  // reads its identity once to choose the visibility-safe path.
  const tree = new Proxy(Object.create(WhimsyTreeTabs), {
    get(target, key, receiver) {
      if (key == "openerOf") {
        openerLookups++;
      }
      return Reflect.get(target, key, receiver);
    },
  });
  tree.colorFor = tab => `color-${tab.id}`;
  return {
    tree, win, tabs, trace,
    resetCalls: () => { calls = 0; openerLookups = 0; },
    calls: () => calls,
    openerLookups: () => openerLookups,
  };
}

add_task(async function test_render_matches_reference_and_linear_openers() {
  await SpecialPowers.pushPrefEnv({ set: [["whimsy.feature.tree-tabs", true]] });
  try {
    for (const style of ["tree", "islands"]) {
      await SpecialPowers.pushPrefEnv({ set: [["whimsy.tabs.tree-style", style]] });
      try {
        for (const size of [200, 1000, 3000]) {
          const actual = treeFixture(size, size);
          const expected = treeFixture(size, size);
          for (let pass = 0; pass < 2; pass++) {
            actual.trace.length = expected.trace.length = 0;
            actual.resetCalls();
            actual.tree.render(actual.win);
            referenceRender(expected.tree, expected.win);
            Assert.deepEqual(actual.trace, expected.trace, `${style}, ${size}, pass ${pass}: all writes in order`);
            Assert.lessOrEqual(actual.calls(), size + 1, "Each tab's opener is resolved once, including an external opener");
            Assert.lessOrEqual(actual.openerLookups(), size + 2, "Linear openerOf calls plus one identity check");
            Assert.deepEqual(actual.tabs.map(t => t.visible), expected.tabs.map(t => t.visible), "Visible overrides agree");
            // No state may survive a call; change relationships and selection.
            actual.tabs[20].parent = actual.tabs[0];
            expected.tabs[20].parent = expected.tabs[0];
            actual.tabs[10].selected = expected.tabs[10].selected = true;
          }
        }
      } finally {
        await SpecialPowers.popPrefEnv();
      }
    }
  } finally {
    await SpecialPowers.popPrefEnv();
  }
});

add_task(function test_descendants_match_reference_and_linear_openers() {
  for (const size of [200, 1000, 3000]) {
    const fixture = treeFixture(size, size + 7);
    for (const index of [0, 5, Math.floor(size / 2), size - 1, size - 5]) {
      const root = fixture.tabs[index];
      const expected = referenceDescendants(fixture.tree, fixture.win, root);
      fixture.resetCalls();
      const actual = fixture.tree.descendantsOf(fixture.win, root);
      Assert.deepEqual(actual.map(t => t.id), expected.map(t => t.id), "Exact discovery order, including cycles");
      ok(!actual.includes(root), "The root is excluded");
      is(fixture.calls(), size - 1, "One opener call per candidate, independent of branch size");
      is(fixture.openerLookups(), size - 1, "Exactly one openerOf call per candidate");
    }
  }
});

add_task(async function test_visibility_dependent_predicates_keep_write_order() {
  await SpecialPowers.pushPrefEnv({ set: [["whimsy.feature.tree-tabs", true]] });
  try {
    for (const method of ["eligible", "openerOf"]) {
      const actual = treeFixture(200, 42);
      const expected = treeFixture(200, 42);
      for (const fixture of [actual, expected]) {
        const original = fixture.tree[method];
        fixture.tree[method] = function (tab) {
          const value = original.call(this, tab);
          return fixture.tabs[10].visible ? value : method == "eligible" ? false : null;
        };
        fixture.tabs[0].attrs.set("whimsy-tree-collapsed", "");
        fixture.tabs.forEach(t => { t.selected = false; });
      }
      actual.tree.render(actual.win);
      referenceRender(expected.tree, expected.win);
      Assert.deepEqual(actual.trace, expected.trace, `${method} observes earlier visible overrides`);
    }
  } finally {
    await SpecialPowers.popPrefEnv();
  }
});
