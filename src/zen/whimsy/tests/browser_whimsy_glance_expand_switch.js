/* Any copyright is dedicated to the Public Domain.
   https://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

// W30 (owner: "I can't Ctrl+Tab out of a tab when I opened a Glance from a
// link in a pinned tab, it opens as a normal tab, and now Ctrl+Tab doesn't
// work. Switching from the command bar doesn't work either."). After a Glance
// is expanded into its own tab, from any kind of parent, every way of
// switching tabs leaves it: Ctrl+Tab, selecting a tab (the command bar's
// switch-to-tab and the sidebar do this), and the page shown follows.

const { openGlanceOnTab } = ChromeUtils.importESModule("resource://testing-common/GlanceTestUtils.sys.mjs");
const { WhimsySidePanel } = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsySidePanel.sys.mjs");

async function expandFrom(parent) {
  gBrowser.selectedTab = parent;
  let expanded;
  await openGlanceOnTab(
    window,
    async glanceTab => {
      await gZenGlanceManager.fullyOpenGlance();
      expanded = glanceTab;
    },
    false
  );
  return expanded;
}

function panelOf(tab) {
  return tab.linkedBrowser.closest(".browserSidebarContainer");
}

async function assertShown(tab, label) {
  is(gBrowser.selectedTab, tab, `${label}: selected`);
  await TestUtils.waitForCondition(
    () => gBrowser.tabpanels.selectedPanel == panelOf(tab) && panelOf(tab).classList.contains("deck-selected"),
    `${label}: its page is the one shown`
  );
}

async function select(tab) {
  const onSelect = BrowserTestUtils.waitForEvent(gBrowser.tabContainer, "TabSelect");
  gBrowser.selectedTab = tab;
  await onSelect;
}

async function quickCtrlTab() {
  const onSelect = BrowserTestUtils.waitForEvent(gBrowser.tabContainer, "TabSelect");
  EventUtils.synthesizeKey("VK_TAB", { ctrlKey: true });
  EventUtils.synthesizeKey("VK_CONTROL", { type: "keyup" });
  await onSelect;
}

async function heldCtrlTab() {
  const shown = BrowserTestUtils.waitForPopupEvent(ctrlTab.panel, "shown");
  EventUtils.synthesizeKey("VK_TAB", { ctrlKey: true });
  await shown;
  const onSelect = BrowserTestUtils.waitForEvent(gBrowser.tabContainer, "TabSelect");
  EventUtils.synthesizeKey("VK_CONTROL", { type: "keyup" });
  await onSelect;
}

function clickParent(parent, target, label) {
  const panel = WhimsySidePanel.forWindow(window);
  const rect = target.getBoundingClientRect();
  const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
  const selected = gBrowser.selectedTab;
  const tile = panel.tileFor({ target: hit, button: 0, getModifierState: () => false });
  info(`${label}: ${JSON.stringify({
    parent: parent.id, hit: hit?.className, hitTab: hit?.closest("tab")?.id,
    selected: selected.id, selectedItem: gBrowser.tabContainer.selectedItem?.id,
    parentSelected: parent.selected, popoverRoute: tile?.id ?? null,
    floating: panel.tab?.id ?? null, activeSpace: gZenWorkspaces.activeWorkspace,
    expandedSpace: selected.getAttribute("zen-workspace-id"),
    parentSection: parent.parentElement.className,
    rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
  })}`);
  is(hit?.closest("tab"), parent, `${label}: the mouse hits the actual parent tile`);
  ok(!tile, `${label}: the popover handler lets native selection receive the click`);
  EventUtils.synthesizeMouseAtCenter(target, {});
}

// Unlike openGlanceOnTab, this exercises BrowserDOMWindow's existing-tab
// external-link path for pins/Essentials, and the content actor for normal tabs.
async function expandClickedLink(parent, externalLink, refreshMRU = false) {
  await SpecialPowers.spawn(parent.linkedBrowser, [externalLink], external => {
    const link = content.document.createElement("a");
    link.id = "whimsy-expand-link";
    link.href = "https://example.org/?expanded-glance";
    link.textContent = "Open a link in Glance";
    if (external) {
      link.target = "_blank";
    }
    content.document.body.replaceChildren(link);
  });
  const opened = BrowserTestUtils.waitForEvent(gBrowser.tabContainer, "GlanceOpen");
  await BrowserTestUtils.synthesizeMouseAtCenter(
    "#whimsy-expand-link",
    externalLink ? {} : { altKey: true },
    parent.linkedBrowser
  );
  const tab = (await opened).target;
  is(gBrowser.selectedTab, tab, "The clicked link's Glance is selected");
  ok(!parent.selected, "The Glance parent is visually highlighted, not logically selected");
  if (refreshMRU) {
    // Space/session history refreshes deliberately exclude Glances. Promotion
    // must make this tab eligible even if no further TabSelect is dispatched.
    ctrlTab._initRecentlyUsedTabs();
    ok(!ctrlTab.tabList.includes(tab), "An active Glance is excluded from refreshed MRU");
  }
  const expand = gZenGlanceManager.browserWrapper.querySelector(".zen-glance-sidebar-open");
  await TestUtils.waitForCondition(() => BrowserTestUtils.isVisible(expand), "The expand button is visible");
  EventUtils.synthesizeMouseAtCenter(expand, {});
  // This must hold synchronously, before the animation's first await.
  is(gBrowser.selectedTab, tab, "Clicking Expand immediately selects the expanded tab");
  ok(tab.selected && !parent.selected, "Only the expanded tab is logically selected");
  await TestUtils.waitForCondition(
    () => !gZenGlanceManager.animatingFullOpen && !tab.hasAttribute("zen-glance-tab"),
    "The expansion finishes"
  );
  return tab;
}

async function checkOwnerSteps(kind, refreshMRU = false) {
  const originalTabs = new Set(gBrowser.tabs);
  await SpecialPowers.pushPrefEnv({ set: [
    ["browser.ctrlTab.sortByRecentlyUsed", true],
    ["zen.ctrlTab.show-pending-tabs", true],
    ["whimsy.feature.ctrl-tab", true],
    ["zen.glance.enabled", true],
    ["zen.glance.open-essential-external-links", true],
    ["zen.glance.activation-method", "alt"],
    ["zen.tabs.rename-tabs", true],
    ["zen.view.sidebar-expanded", true],
    ["whimsy.feature.side-panels", true],
  ] });
  const tabs = [];
  try {
    // Keep normal tabs in this same space, including more than two MRU entries
    // so Ctrl+Tab takes the switcher path, not just its two-tab shortcut.
    for (let i = 0; i < 2; i++) {
      tabs.push(await BrowserTestUtils.openNewForegroundTab(gBrowser, `data:text/plain,normal${i}`));
    }
    const parent = await BrowserTestUtils.openNewForegroundTab(gBrowser, "https://example.com/");
    tabs.push(parent);
    if (kind == "pinned") {
      gBrowser.pinTab(parent);
    } else if (kind == "essential") {
      gZenPinnedTabManager.addToEssentials(parent);
    }
    ok(tabs.slice(0, 2).every(t => !t.pinned && t.getAttribute("zen-workspace-id") == gZenWorkspaces.activeWorkspace),
      `${kind}: normal tabs remain in the parent's space`);
    const expanded = await expandClickedLink(parent, kind != "normal", refreshMRU);
    tabs.push(expanded);
    await assertShown(expanded, `${kind}: expanded from a real link`);
    is(gZenGlanceManager.getTabOrGlanceChild(parent), parent, `${kind}: the parent no longer redirects to a Glance`);
    ok(gBrowser.tabs.includes(expanded), `${kind}: expanded tab belongs to the strip`);
    is(expanded.parentElement, gZenWorkspaces.activeWorkspaceStrip, `${kind}: expanded tab is in the active normal-tab section`);
    is(expanded.getAttribute("zen-workspace-id"), gZenWorkspaces.activeWorkspace, `${kind}: expansion keeps the active space`);
    if (kind == "essential") {
      is(parent.parentElement, gZenWorkspaces.getCurrentEssentialsContainer(), "The parent stays in the active Essentials container");
      ok(!parent.hasAttribute(WhimsySidePanel.OFF_ATTR), "Essential popover preference remains on");
    }
    Assert.deepEqual(ctrlTab.tabList.slice(0, 2), [expanded, parent], `${kind}: expansion immediately records MRU`);

    // The owner's first action: no intervening programmatic tab selection.
    await quickCtrlTab();
    await assertShown(parent, `${kind}: first Ctrl+Tab returns to the parent`);
    await quickCtrlTab();
    await assertShown(expanded, `${kind}: Ctrl+Tab returns to the expanded page`);
    await heldCtrlTab();
    await assertShown(parent, `${kind}: the visible MRU switcher returns to the parent`);
    await quickCtrlTab();
    await assertShown(expanded, `${kind}: back before clicking the parent`);

    const target = kind == "essential" ? parent : parent.querySelector(".tab-label-container");
    parent.scrollIntoView({ block: "nearest" });
    await TestUtils.waitForCondition(() => BrowserTestUtils.isVisible(target), `${kind}: parent click target is visible`);
    clickParent(parent, parent, `${kind}: first parent click`);
    await assertShown(parent, `${kind}: clicking the parent selects it`);
    ok(!document.getElementById("tab-label-input"), `${kind}: first parent click opens no rename editor`);
    ok(!document.documentElement.hasAttribute("zen-renaming-tab"), `${kind}: no rename mode`);

    // Verify the mouse route directly from a newly expanded Glance too.
    const second = await expandClickedLink(parent, kind != "normal", refreshMRU);
    tabs.push(second);
    clickParent(parent, target, `${kind}: direct parent click`);
    await assertShown(parent, `${kind}: direct click after expanding selects the parent`);
    ok(!document.getElementById("tab-label-input"), `${kind}: direct click opens no editor`);
    ok(!document.documentElement.hasAttribute("zen-renaming-tab"), `${kind}: direct click leaves rename mode off`);
    if (kind == "essential") {
      // The exception belongs to the promoted child/parent pair. Clicking the
      // same Essential from an unrelated page still follows its saved setting.
      await select(tabs[0]);
      EventUtils.synthesizeMouseAtCenter(parent, {});
      const panel = WhimsySidePanel.forWindow(window);
      await TestUtils.waitForCondition(() => panel.tab == parent && panelOf(parent).hasAttribute("whimsy-popover"),
        "The Essential still opens as a popover from an unrelated page");
      is(gBrowser.selectedTab, tabs[0], "Default popover routing leaves the unrelated page selected");
      ok(!parent.hasAttribute(WhimsySidePanel.OFF_ATTR), "Returning to the parent did not save a popover opt-out");
      panel.hide({ animate: false });
    }
  } finally {
    EventUtils.synthesizeKey("VK_CONTROL", { type: "keyup" });
    ctrlTab.close();
    EventUtils.synthesizeKey("KEY_Escape", {});
    // Include a tab whose opening/expansion failed before it could be recorded.
    for (const tab of gBrowser.tabs.filter(t => !originalTabs.has(t)).reverse()) {
      if (tab.hasAttribute("zen-essential")) {
        gZenPinnedTabManager.removeEssentials(tab);
      }
      if (tab.isConnected) {
        BrowserTestUtils.removeTab(tab);
      }
    }
    await SpecialPowers.popPrefEnv();
  }
}

add_task(async function owner_steps_from_pinned_with_normal_tabs() {
  await checkOwnerSteps("pinned");
});

add_task(async function owner_steps_from_essential_with_normal_tabs() {
  await checkOwnerSteps("essential");
});

add_task(async function owner_steps_from_normal_tab() {
  await checkOwnerSteps("normal");
});

add_task(async function from_pinned_after_history_refresh_during_glance() {
  await checkOwnerSteps("pinned", true);
});

async function checkSwitching(makeParent, cleanupParent, label, { onlyPinned = false } = {}) {
  await SpecialPowers.pushPrefEnv({ set: [["browser.ctrlTab.sortByRecentlyUsed", true]] });
  const other = await BrowserTestUtils.openNewForegroundTab(gBrowser, "data:text/plain,other");
  // A space with only pinned tabs (Arc-style): no normal tab to sit above.
  const pinnedHere = [];
  if (onlyPinned) {
    for (const t of gBrowser.tabs.filter(t => !t.pinned && !t.hasAttribute("zen-empty-tab"))) {
      gBrowser.pinTab(t);
      pinnedHere.push(t);
    }
  }
  const parent = await BrowserTestUtils.openNewForegroundTab(gBrowser, "https://example.com/");
  await makeParent(parent);

  const tab = await expandFrom(parent);
  await assertShown(tab, `${label}: expanded`);
  ok(!tab.hasAttribute("glance-id") && !parent.hasAttribute("glance-id"), `${label}: no Glance link is left`);
  ok(gBrowser.tabs.includes(tab), `${label}: it is one of the window's tabs`);

  // Selecting a tab: the command bar's switch-to-tab, the sidebar, and
  // every other picker go through this.
  await select(other);
  await assertShown(other, `${label}: selecting another tab`);
  ok(!panelOf(tab).classList.contains("deck-selected"), `${label}: the expanded page is hidden`);

  await select(tab);
  await assertShown(tab, `${label}: selecting it again`);

  // Ctrl+Tab flips to the last-used tab and back.
  await quickCtrlTab();
  await assertShown(other, `${label}: Ctrl+Tab out`);
  await quickCtrlTab();
  await assertShown(tab, `${label}: Ctrl+Tab back`);
  await quickCtrlTab();
  await assertShown(other, `${label}: Ctrl+Tab out again`);

  // The parent is reachable too.
  await select(parent);
  await assertShown(parent, `${label}: the parent`);

  BrowserTestUtils.removeTab(tab);
  await cleanupParent(parent);
  for (const t of pinnedHere) {
    if (t != other) {
      gBrowser.unpinTab(t);
    }
  }
  BrowserTestUtils.removeTab(other);
  await SpecialPowers.popPrefEnv();
}

add_task(async function from_pinned_tab() {
  await checkSwitching(
    p => gBrowser.pinTab(p),
    p => BrowserTestUtils.removeTab(p),
    "pinned"
  );
});

add_task(async function from_pinned_tab_in_a_space_of_pinned_tabs() {
  await checkSwitching(
    p => gBrowser.pinTab(p),
    p => BrowserTestUtils.removeTab(p),
    "only pinned",
    { onlyPinned: true }
  );
});

add_task(async function from_essential_in_a_space_of_pinned_tabs() {
  await checkSwitching(
    p => gZenPinnedTabManager.addToEssentials(p),
    p => {
      gZenPinnedTabManager.removeEssentials(p);
      BrowserTestUtils.removeTab(p);
    },
    "essential, only pinned",
    { onlyPinned: true }
  );
});

add_task(async function from_essential() {
  await checkSwitching(
    p => gZenPinnedTabManager.addToEssentials(p),
    p => {
      gZenPinnedTabManager.removeEssentials(p);
      BrowserTestUtils.removeTab(p);
    },
    "essential"
  );
});

add_task(async function from_normal_tab() {
  await checkSwitching(
    () => {},
    p => BrowserTestUtils.removeTab(p),
    "normal"
  );
});
