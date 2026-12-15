/* Any copyright is dedicated to the Public Domain.
   https://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

// W33: provider text belongs to the item's page. Reset-button text is transient
// hover state, and neither kind of text may leak onto an away tab across sleep,
// wake, session restore, or window sync. The provider never contacts GitHub.
const { ZenLiveFoldersManager } = ChromeUtils.importESModule(
  "resource:///modules/zen/ZenLiveFoldersManager.sys.mjs"
);
const { nsGithubLiveFolderProvider } = ChromeUtils.importESModule(
  "resource:///modules/zen/GithubLiveFolder.sys.mjs"
);
const { SessionStore } = ChromeUtils.importESModule(
  "moz-src:///browser/components/sessionstore/SessionStore.sys.mjs"
);
const { TabStateFlusher } = ChromeUtils.importESModule(
  "moz-src:///browser/components/sessionstore/TabStateFlusher.sys.mjs"
);

let sequence = 0;
function page(tag) {
  return `https://example.com/browser/whimsy-sublabel-${tag}-${Date.now()}-${++sequence}`;
}

function sublabel(tab) {
  return tab.querySelector(".zen-tab-sublabel:not(.whimsy-home-sublabel)");
}

function subtitle(tab) {
  return tab.documentGlobal.document.l10n.getAttributes(sublabel(tab)).args?.tabSubtitle;
}

function opacity(tab) {
  return Number(tab.documentGlobal.getComputedStyle(sublabel(tab)).opacity);
}

function moveOffTab(win = window) {
  EventUtils.synthesizeMouseAtCenter(
    win.document.getElementById("tabbrowser-tabpanels"),
    { type: "mousemove" },
    win
  );
}

async function assertHidden(tab, step, { movePointer = true } = {}) {
  const win = tab.documentGlobal;
  if (movePointer) {
    moveOffTab(win);
    ok(!tab.querySelector(".tab-reset-pin-button").matches(":hover"), `${step}: reset button is not hovered`);
  }
  ok(sublabel(tab), `${step}: the real Zen sublabel exists`);
  ok(!tab.hasAttribute("zen-show-sublabel"), `${step}: no persistent sublabel visibility`);
  // Wait on the CSS fade itself, rather than an arbitrary sleep.
  await TestUtils.waitForCondition(() => opacity(tab) === 0, `${step}: sublabel fades to zero opacity`);
  is(opacity(tab), 0, `${step}: no visible provider or reset text`);
}

async function assertProvider(tab, text, step) {
  moveOffTab(tab.documentGlobal);
  await TestUtils.waitForCondition(
    () => tab.getAttribute("zen-show-sublabel") === text && subtitle(tab) === text && opacity(tab) > 0,
    `${step}: provider subtitle is visible on its item page`
  );
  await tab.documentGlobal.document.l10n.translateElements([sublabel(tab)]);
  is(tab.getAttribute("zen-show-sublabel"), text, `${step}: visibility uses provider metadata`);
  is(subtitle(tab), text, `${step}: Fluent has the provider subtitle`);
  is(sublabel(tab).textContent.trim(), text, `${step}: rendered text is the provider subtitle`);
}

async function navigate(tab, url) {
  const loaded = BrowserTestUtils.browserLoaded(tab.linkedBrowser, false, url);
  BrowserTestUtils.startLoadingURIString(tab.linkedBrowser, url);
  await loaded;
  await TestUtils.waitForCondition(() => tab.hasAttribute("zen-pinned-changed"), "The first away navigation enables Reset Pinned Tab");
}

async function wake(tab, url) {
  const win = tab.documentGlobal;
  const restored = tab.hasAttribute("pending")
    ? BrowserTestUtils.waitForEvent(tab, "SSTabRestored") : null;
  win.gBrowser.selectedTab = tab;
  await restored;
  await TestUtils.waitForCondition(
    () => !tab.hasAttribute("pending") && !tab.hasAttribute("busy") && tab.linkedBrowser.currentURI.spec === url,
    "Waking preserves the tab's latest page"
  );
  is(tab.linkedBrowser.currentURI.spec, url, "Wake does not reset the pinned URL");
}

async function discard({ tab, keep, folder }, how = "browser") {
  if (how === "folder") {
    folder.collapsed = false;
    folder.unloadAllTabs(new CustomEvent("command"));
    await TestUtils.waitForCondition(
      () => folder.collapsed && !tab.selected && tab.hasAttribute("pending"),
      "The folder's Unload All Tabs finishes"
    );
    folder.collapsed = false;
  } else {
    gBrowser.selectedTab = keep;
    const discarded = BrowserTestUtils.waitForEvent(tab, "TabBrowserDiscarded");
    ok(gBrowser.discardBrowser(tab, true), "discardBrowser accepts the background pinned tab");
    await discarded;
  }
  await TestUtils.waitForCondition(() => tab.hasAttribute("pending"), "The tab is asleep");
}

async function withFixture(isLive, task) {
  const originalTabs = new Set(gBrowser.tabs);
  let folder;
  const windows = [];
  try {
    const keep = await BrowserTestUtils.openNewForegroundTab(gBrowser, page("keep"));
    let tab, live, item;
    const home = page(isLive ? "item" : "pin");
    if (isLive) {
      folder = gZenFolders.createFolder([], {
        renameFolder: false,
        label: "GitHub",
        isLiveFolder: true,
        collapsed: false,
      });
      live = new nsGithubLiveFolderProvider({
        id: folder.id,
        manager: ZenLiveFoldersManager,
        state: { type: "pull-requests", interval: 30 * 60 * 1000, lastFetched: Date.now(), options: {} },
      });
      live.start = () => {};
      live.stop = () => {};
      ZenLiveFoldersManager.liveFolders.set(folder.id, live);
      item = { id: "1", title: "Test pull request", subtitle: "alice", url: home };
      ZenLiveFoldersManager.onLiveFolderFetch(live, [item]);
      await TestUtils.waitForCondition(
        () => folder.tabs.some(t => t.getAttribute("zen-live-folder-item-id") === `${folder.id}:1`),
        "The fake GitHub provider creates an item tab"
      );
      tab = folder.tabs.find(t => t.getAttribute("zen-live-folder-item-id") === `${folder.id}:1`);
      await wake(tab, home);
    } else {
      tab = await BrowserTestUtils.openNewForegroundTab(gBrowser, home);
      gBrowser.pinTab(tab);
    }
    await TestUtils.waitForCondition(
      () => tab.pinned && tab._zenPinnedInitialState?.entry?.url === home,
      "The pinned tab records its original page"
    );
    await task({ keep, tab, home, folder, live, item, windows });
  } finally {
    for (const win of windows.reverse()) {
      if (!win.closed) {
        await BrowserTestUtils.closeWindow(win);
      }
    }
    if (folder) {
      ZenLiveFoldersManager.liveFolders.delete(folder.id);
      for (const id of ZenLiveFoldersManager.dismissedItems) {
        if (id.startsWith(`${folder.id}:`)) {
          ZenLiveFoldersManager.dismissedItems.delete(id);
        }
      }
      if (folder.isConnected) {
        const removed = BrowserTestUtils.waitForEvent(folder, "TabGroupRemoved");
        folder.delete();
        await removed;
      }
      ZenLiveFoldersManager.saveState();
    }
    for (const tab of [...gBrowser.tabs]) {
      if (!originalTabs.has(tab) && tab.isConnected && !tab.closing) {
        if (tab.pinned) {
          gBrowser.unpinTab(tab);
        }
        await BrowserTestUtils.removeTab(tab);
      }
    }
    moveOffTab();
  }
}

add_setup(async () => {
  await SpecialPowers.pushPrefEnv({ set: [
    ["zen.view.sidebar-expanded", true],
    ["zen.pinned-tab-manager.restore-pinned-tabs-to-pinned-url", false],
    ["zen.pinned-tab-manager.close-shortcut-behavior", "reset-unload-switch"],
    ["browser.sessionstore.restore_on_demand", true],
    ["whimsy.feature.side-panels", false],
  ] });
  await gZenWorkspaces.promiseInitialized;
  await ZenLiveFoldersManager.stateRestored.promise;
});

// Owner 12-15: closing a GitHub live-folder tab (Cmd+W resets and unloads a
// pinned tab) must keep the pull request's author under it, whether it was
// closed on the item page or after clicking around inside it.
for (const awayFirst of [false, true]) {
  add_task(async function close_keeps_live_folder_author() {
    await withFixture(true, async ({ tab, home }) => {
      gBrowser.selectedTab = tab;
      await assertProvider(tab, "alice", "Open item");
      if (awayFirst) {
        await navigate(tab, page("files-changed"));
        await assertHidden(tab, "Away inside the item");
      }
      await gZenPinnedTabManager.onCloseTabShortcut(new CustomEvent("command"), tab);
      await TestUtils.waitForCondition(() => tab.hasAttribute("pending") && !tab.selected, "Close unloads the pinned tab");
      await assertProvider(tab, "alice", awayFirst ? "Closed after navigating" : "Closed on the item page");
      await wake(tab, home);
      await assertProvider(tab, "alice", "Reopened after close");
    });
  });

  add_task(async function close_keeps_plain_pin_without_sublabel() {
    await withFixture(false, async ({ tab, home }) => {
      gBrowser.selectedTab = tab;
      await assertHidden(tab, "Open plain pinned tab");
      if (awayFirst) {
        await navigate(tab, page("plain-files-changed"));
        await assertHidden(tab, "Plain pin away from home");
      }
      await gZenPinnedTabManager.onCloseTabShortcut(new CustomEvent("command"), tab);
      await TestUtils.waitForCondition(() => tab.hasAttribute("pending") && !tab.selected, "Close unloads the plain pinned tab");
      await assertHidden(tab, awayFirst ? "Plain pin closed after navigating" : "Plain pin closed at home");
      await wake(tab, home);
      await assertHidden(tab, "Plain pin reopened after close");
    });
  });
}

for (const isLive of [false, true]) {
  add_task(async function first_navigation_discard_and_wake() {
    await withFixture(isLive, async setup => {
      const { tab, home } = setup;
      if (isLive) {
        await assertProvider(tab, "alice", "Fresh live item");
      } else {
        await assertHidden(tab, "Fresh plain pinned tab");
      }
      const away = page("away");
      await navigate(tab, away);
      await assertHidden(tab, "First navigation away");
      await discard(setup);
      await assertHidden(tab, "Direct discard");
      await wake(tab, away);
      await assertHidden(tab, "Wake after direct discard");

      // A second, same-document navigation must not resurrect metadata.
      const pushed = page("push-state");
      await SpecialPowers.spawn(tab.linkedBrowser, [pushed], url => content.history.pushState({}, "", url));
      await TestUtils.waitForCondition(() => tab.linkedBrowser.currentURI.spec === pushed, "The second navigation uses pushState");
      await assertHidden(tab, "Second navigation away");
      if (isLive) {
        await discard(setup, "folder");
        await assertHidden(tab, "Folder unload");
        await wake(tab, pushed);
        await assertHidden(tab, "Wake after folder unload");
      }
      const resetLoaded = BrowserTestUtils.browserLoaded(tab.linkedBrowser, false, home);
      gZenPinnedTabManager.resetPinnedTab(tab);
      await resetLoaded;
      if (isLive) {
        await assertProvider(tab, "alice", "Reset restores the live-folder subtitle");
      } else {
        await assertHidden(tab, "Plain pin stays without a provider subtitle after reset");
      }
    });
  });

  add_task(async function interrupted_reset_button_hover_does_not_survive_sleep() {
    await withFixture(isLive, async setup => {
      const { tab, keep } = setup;
      const away = page("hover-away");
      await navigate(tab, away);
      gBrowser.selectedTab = keep;
      tab.scrollIntoView({ block: "nearest" });
      const button = tab.querySelector(".tab-reset-pin-button");
      EventUtils.synthesizeMouseAtCenter(button, { type: "mousemove" });
      await TestUtils.waitForCondition(
        () => gZenPinnedTabManager._tabWithResetPinButtonHovered === tab && opacity(tab) > 0,
        "Mouseover shows the reset subtitle"
      );
      await document.l10n.translateElements([sublabel(tab)]);
      is(subtitle(tab), "zen-default-pinned", "Hover uses Back to pinned url");
      is(sublabel(tab).textContent.trim(), "Back to pinned url", "The localized reset text really appeared");
      ok(!tab.hasAttribute("zen-show-sublabel"), "Hover never sets persistent visibility");
      const controller = gZenPinnedTabManager._resetPinHoverController;
      // Keep the pointer on the button, and deliberately omit mouseout.
      const discarded = BrowserTestUtils.waitForEvent(tab, "TabBrowserDiscarded");
      ok(gBrowser.discardBrowser(tab, true), "Discard interrupts the hover");
      await discarded;
      ok(controller.signal.aborted, "Discard cancels the hover's pending modifier listener");
      ok(!tab.hasAttribute("zen-reset-pin-hovered"), "Discard revokes hover visibility");
      ok(gZenPinnedTabManager._tabWithResetPinButtonHovered !== tab, "Discard releases the hovered tab");
      await assertHidden(tab, "Interrupted hover while asleep", { movePointer: false });
      const accelKey = Services.appinfo.OS === "Darwin" ? "KEY_Meta" : "KEY_Control";
      EventUtils.synthesizeKey(accelKey, { type: "keydown" });
      EventUtils.synthesizeKey(accelKey, { type: "keyup" });
      await assertHidden(tab, "Modifier cannot revive the interrupted hover", { movePointer: false });
      moveOffTab();
      await wake(tab, away);
      await assertHidden(tab, "Interrupted hover after wake");
    });
  });
}

add_task(async function provider_refresh_restore_and_second_window_keep_only_canonical_text() {
  await withFixture(true, async setup => {
    const { tab, keep, home, live, item, windows } = setup;
    const away = page("restore-away");
    await navigate(tab, away);
    await discard(setup);
    ZenLiveFoldersManager.saveState();
    is(live.tabsState.find(t => t.itemId === `${live.id}:1`).label, "alice", "Saving an away tab retains its provider subtitle");
    is(live.tabsState.find(t => t.itemId === `${live.id}:1`).url, home, "Saving retains the item's canonical URL");

    // Refresh existing items while asleep, including a legacy save whose old
    // visibility-based metadata was lost. Neither case may show text away.
    tab.removeAttribute("zen-live-folder-sublabel");
    ZenLiveFoldersManager.onLiveFolderFetch(live, [{ ...item, subtitle: "bob" }]);
    await TestUtils.waitForCondition(() => tab.getAttribute("zen-live-folder-sublabel") === "bob", "A provider refresh repairs metadata on an existing sleeping tab");
    await assertHidden(tab, "Provider refresh while away and asleep");
    ZenLiveFoldersManager.saveState();
    is(live.tabsState.find(t => t.itemId === `${live.id}:1`).label, "bob", "The updated canonical subtitle is saved");

    // Exercise the restart inputs independently: SessionStore restores the
    // away history, then the live-folder UI restores provider metadata. Remove
    // all presentation and metadata attributes, as a new tab element would.
    const saved = SessionStore.getTabState(tab);
    for (const name of ["zen-show-sublabel", "zen-live-folder-sublabel", "zen-live-folder-url"]) {
      tab.removeAttribute(name);
    }
    info("Restoring the saved away history into the sleeping live item");
    SessionStore.setTabState(tab, saved);
    // A discarded browser is disconnected. setTabState updates its lazy
    // history synchronously; SSTabRestoring only fires after insertion on
    // wake. Waiting for that event here would prevent us from ever waking it.
    ok(!tab.linkedBrowser.isConnected, "Session restore keeps the sleeping browser lazy");
    ok(tab.hasAttribute("pending"), "Session restore keeps the live item pending");
    is(tab.linkedBrowser.currentURI.spec, away, "Session restore installs the saved away URL before wake");
    info("Restoring canonical provider metadata before waking the live item");
    gZenLiveFoldersUI.init();
    await TestUtils.waitForCondition(() => tab.getAttribute("zen-live-folder-sublabel") === "bob", "The restore UI reads the saved provider text");
    await assertHidden(tab, "Session restore does not show the saved provider subtitle away");
    info("Waking the live item after session and provider metadata restore");
    await wake(tab, away);
    await assertHidden(tab, "Wake after session restore");

    info("Flushing the restored live item before opening the second window");
    await TabStateFlusher.flush(tab.linkedBrowser);
    const win = await BrowserTestUtils.openNewBrowserWindow();
    windows.push(win);
    info("Waiting for the second window's workspace and live item");
    await win.gZenWorkspaces.promiseInitialized;
    await TestUtils.waitForCondition(() => win.document.getElementById(tab.id), "The second window restores the live item");
    const copy = win.document.getElementById(tab.id);
    await TestUtils.waitForCondition(() => copy.getAttribute("zen-live-folder-sublabel") === "bob", "Window sync carries canonical provider metadata");
    await assertHidden(copy, "Second-window restore while away");
    info("Focusing the second window and waking its live item");
    await SimpleTest.promiseFocus(win);
    await wake(copy, away);
    await assertHidden(copy, "Second-window wake while away");
    await assertHidden(tab, "Original window after the page moves to the second window");

    info("Resetting the second-window item to its canonical provider page");
    const loaded = BrowserTestUtils.browserLoaded(copy.linkedBrowser, false, home);
    win.gZenPinnedTabManager.resetPinnedTab(copy);
    await loaded;
    await assertProvider(copy, "bob", "Reset in the second window uses the saved provider text");
    await assertProvider(tab, "bob", "Reset updates the inactive window's subtitle too");
    await navigate(copy, page("second-window-away"));
    await assertHidden(copy, "Second-window navigation clears its subtitle");
    await assertHidden(tab, "Second-window navigation clears the inactive copy immediately");
    // Keep a background tab available while the second window closes.
    gBrowser.selectedTab = keep;
  });
});

add_task(async function legacy_restore_and_blank_navigation_do_not_reveal_stale_text() {
  await withFixture(true, async ({ tab, home, live, item }) => {
    const away = page("legacy-away");
    await navigate(tab, away);
    // Old profiles have no canonical URL field and can contain the provider
    // visibility attribute alongside the interrupted hover's default text.
    live.tabsState = [{ itemId: `${live.id}:1`, label: "alice" }];
    tab.removeAttribute("zen-live-folder-sublabel");
    tab.removeAttribute("zen-live-folder-url");
    tab.setAttribute("zen-show-sublabel", "alice");
    document.l10n.setArgs(sublabel(tab), { tabSubtitle: "zen-default-pinned" });
    gZenLiveFoldersUI.init();
    await TestUtils.waitForCondition(() => tab.getAttribute("zen-live-folder-sublabel") === "alice", "Legacy provider metadata is restored");
    await assertHidden(tab, "Legacy restore repairs mismatched visibility and hover text");

    const loaded = BrowserTestUtils.browserLoaded(tab.linkedBrowser, false, home);
    gZenPinnedTabManager.resetPinnedTab(tab);
    await loaded;
    await assertProvider(tab, "alice", "Legacy metadata survives reset");
    await SpecialPowers.spawn(tab.linkedBrowser, [], () => content.history.pushState({}, "", "#section"));
    await TestUtils.waitForCondition(() => tab.linkedBrowser.currentURI.ref === "section", "The item navigates within the same page");
    await assertProvider(tab, "alice", "A fragment is still the item's page");

    BrowserTestUtils.startLoadingURIString(tab.linkedBrowser, "about:blank");
    await TestUtils.waitForCondition(() => tab.linkedBrowser.currentURI.spec === "about:blank" && !tab.hasAttribute("busy"), "The tab deliberately leaves for about:blank");
    await assertHidden(tab, "A real blank-page navigation clears the provider text");

    // Earlier builds could save null after removing the visibility attribute.
    // That old record fails closed, and a normal refresh supplies the label.
    live.tabsState = [{ itemId: `${live.id}:1`, label: null }];
    gZenLiveFoldersUI.init();
    await TestUtils.waitForCondition(() => !tab.hasAttribute("zen-live-folder-sublabel"), "A legacy missing label is not replaced with reset-button text");
    await assertHidden(tab, "A missing legacy label stays hidden");
    ZenLiveFoldersManager.onLiveFolderFetch(live, [item]);
    await TestUtils.waitForCondition(() => tab.getAttribute("zen-live-folder-sublabel") === "alice", "Provider refresh repairs an old missing label");
    await assertHidden(tab, "Metadata repair does not show the subtitle away");
  });
});
