/* Any copyright is dedicated to the Public Domain.
   https://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

// Whimsy: a screenshot tool, so changes can be checked by eye without macOS
// Screen Recording permission. It draws the real window from inside Gecko.
//   WHIMSY_SHOTS=/some/dir npm test -- ui/browser_whimsy_screens.js
// Without WHIMSY_SHOTS it only does a quick smoke check.

// Screenshot tasks open and close windows and spaces; Zen can leave a
// blank placeholder tab behind in this window. Take any extra tabs along.
const screensStartTabs = new Set(gBrowser.tabs);
registerCleanupFunction(() => {
  for (const tab of gBrowser.tabs.filter(t => !screensStartTabs.has(t))) {
    BrowserTestUtils.removeTab(tab);
  }
});

// Forty-odd screenshot tasks in one file.
requestLongerTimeout(2);

const SHOTS = Services.env.get("WHIMSY_SHOTS");

async function shot(name, windowGlobal = window.browsingContext.currentWindowGlobal) {
  if (!SHOTS) {
    return;
  }
  // A page's snapshot defaults to the window's size; crop it to the page's
  // own viewport so no white margin shows beside or below it.
  const embedder = windowGlobal.browsingContext.embedderElement;
  const rect = embedder?.localName == "browser" ?
    new DOMRect(0, 0, embedder.clientWidth, embedder.clientHeight) : null;
  const bitmap = await whimsySnapshot(windowGlobal, rect);
  const canvas = document.createElementNS("http://www.w3.org/1999/xhtml", "canvas");
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  canvas.getContext("2d").drawImage(bitmap, 0, 0);
  const blob = await new Promise(resolve => canvas.toBlob(resolve));
  const path = PathUtils.join(SHOTS, `${name}.png`);
  await IOUtils.write(path, new Uint8Array(await blob.arrayBuffer()));
  info(`Saved ${path}`);
}

add_task(async function window_with_tabs() {
  const tabs = [];
  for (const url of ["https://example.com/", "https://example.org/"]) {
    tabs.push(await BrowserTestUtils.openNewForegroundTab(gBrowser, url));
  }
  await shot("01-window");

  // The tab context menu: every item labelled, and wide enough to read.
  const menu = document.getElementById("tabContextMenu");
  const shown = BrowserTestUtils.waitForPopupEvent(menu, "shown");
  EventUtils.synthesizeMouseAtCenter(tabs[0], { type: "contextmenu", button: 2 });
  await shown;
  const items = [...menu.children].filter(
    el => el.localName == "menuitem" && !el.hidden && el.checkVisibility()
  );
  ok(items.length > 3, "The tab context menu has items");
  // Some labels (like Mute Tab) are set as the menu opens and arrive a moment later.
  await TestUtils.waitForCondition(
    () => items.every(item => item.getAttribute("label")),
    "Every menu item gets a label"
  ).catch(() => {});
  for (const item of items) {
    ok(item.getAttribute("label"), `Menu item ${item.id} has a label`);
  }
  Assert.greater(menu.getBoundingClientRect().width, 150, "The menu is wide enough to read");
  const hidden = BrowserTestUtils.waitForPopupEvent(menu, "hidden");
  menu.hidePopup();
  await hidden;

  for (const tab of tabs) {
    BrowserTestUtils.removeTab(tab);
  }
});

add_task(async function settings_app_icon() {
  await BrowserTestUtils.withNewTab("about:preferences#zenLooks", async browser => {
    const doc = browser.contentDocument;
    const group = await TestUtils.waitForCondition(() => doc.getElementById("whimsyAppIconGroup"));
    await TestUtils.waitForCondition(() => group.checkVisibility(), "App icon settings visible");
    group.scrollIntoView({ block: "start" });
    await new Promise(resolve => browser.contentWindow.requestAnimationFrame(resolve));
    await shot("02-settings-app-icon", browser.browsingContext.currentWindowGlobal);
  });
});

add_task(async function settings_updates() {
  const { WhimsyUpdates } = ChromeUtils.importESModule(
    "resource:///modules/whimsy/WhimsyUpdates.sys.mjs"
  );
  const dir = await IOUtils.createUniqueDirectory(PathUtils.tempDir, "whimsy-shots");
  await IOUtils.writeJSON(PathUtils.join(dir, "state.json"), {
    status: "idle",
    last_run: new Date().toISOString(),
    last_result: "up-to-date",
    installed: { id: "b", version: "1.24b-w2" },
    previous: { id: "a", version: "1.24b-w1" },
  });
  await IOUtils.writeJSON(PathUtils.join(dir, "whimsy-version.json"), {
    version: "1.24b-w2",
    zen: "1.24b",
    zen_label: "dev (2026-10-27)",
    firefox: "159.0",
    released: true,
    history: [
      {
        version: "1.24b-w2", zen: "1.24b", date: "2026-10-28",
        notes: ["GitHub live folders: My Review Requests, Team Review Requests", "Version history in Settings"],
      },
      { version: "1.24b-w1", zen: "1.24b", date: "2026-10-28", notes: ["First public release"] },
      { version: "1.23.4b-w3", zen: "1.23.4b", date: "2026-10-20", notes: [] },
    ],
  });
  await IOUtils.makeDirectory(PathUtils.join(dir, "logs"));
  await IOUtils.writeUTF8(
    PathUtils.join(dir, "logs", "update.log"),
    "[03:30] Checking Zen releases\n[03:31] Zen 1.24b is newer than 1.23.4b\n[04:12] Build passed, tests passed\n[04:13] Staged Zen 1.24b\n"
  );
  const saved = {
    dataDir: WhimsyUpdates.dataDir,
    versionFile: WhimsyUpdates.versionFile,
    isInstalled: WhimsyUpdates.isInstalled,
  };
  WhimsyUpdates.dataDir = dir;
  WhimsyUpdates.versionFile = PathUtils.join(dir, "whimsy-version.json");
  WhimsyUpdates.isInstalled = () => true;
  try {
    await BrowserTestUtils.withNewTab("about:preferences#about", async browser => {
      const doc = browser.contentDocument;
      const group = await TestUtils.waitForCondition(() => doc.getElementById("whimsyUpdatesGroup"));
      await TestUtils.waitForCondition(() => group.checkVisibility(), "Updates settings visible");
      const firefox = group.closest('setting-group[groupid="updates"]');
      const info = firefox.querySelector("update-information");
      await TestUtils.waitForCondition(() => info.distribution?.includes("Based on Zen"), "Whimsy's version line");
      await TestUtils.waitForCondition(() =>
        doc.getElementById("whimsyUpdatesRollback").getAttribute("label")?.includes("1.24b-w1")
      );
      firefox.scrollIntoView({ block: "start" });
      await new Promise(resolve => browser.contentWindow.requestAnimationFrame(resolve));
      await shot("03-settings-updates", browser.browsingContext.currentWindowGlobal);
    });
  } finally {
    Object.assign(WhimsyUpdates, saved);
    await IOUtils.remove(dir, { recursive: true });
  }
});

// Firefox's About window, with Whimsy's logo and name.
add_task(async function about_dialog() {
  const opened = BrowserTestUtils.domWindowOpenedAndLoaded(null, win => win.document.documentURI == "chrome://browser/content/aboutDialog.xhtml");
  window.openAboutDialog();
  const dialog = await opened;
  const logo = dialog.getComputedStyle(dialog.document.getElementById("leftBox")).backgroundImage;
  ok(logo.includes("about-logo"), "The About window shows the branding logo");
  // legacy: Whimsy's wording, no Mozilla donation ask (overlay.py hotfixes).
  await dialog.document.l10n.ready;
  const community = dialog.document.getElementById("communityDesc");
  await TestUtils.waitForCondition(() => community.textContent.includes("built on"), "Whimsy's About wording");
  await new Promise(resolve => dialog.requestAnimationFrame(() => dialog.setTimeout(resolve, 300)));
  await shot("03b-about-dialog", dialog.browsingContext.currentWindowGlobal);
  await BrowserTestUtils.closeWindow(dialog);
});

add_task(async function updated_notice() {
  const notification = await window.WhimsyWindow.showUpdatedNotice(
    { id: "shot", version: "1.24b-w2", zen: "1.24b", notes_url: "https://example.com/notes" },
    { force: true }
  );
  ok(notification, "The after-update notice appears in the sidebar");
  await TestUtils.waitForCondition(
    () => notification.shadowRoot?.textContent.includes("What’s new"),
    "The notice is labelled"
  );
  // Let its slide-in animation finish.
  await Promise.all(notification.getAnimations({ subtree: true }).map(a => a.finished.catch(() => {})));
  await new Promise(resolve => setTimeout(resolve, 600));
  await shot("04-updated-notice");
  notification.remove();
});

add_task(async function copy_link_toast() {
  const tab = await BrowserTestUtils.openNewForegroundTab(gBrowser, "https://example.com/");
  await SpecialPowers.pushPrefEnv({ set: [["ui.popup.disable_autohide", true]] });
  document.getElementById("cmd_zenCopyCurrentURL").doCommand();
  const container = document.getElementById("zen-toast-container");
  const toast = await TestUtils.waitForCondition(() =>
    [...container.children].find(t => t._messageId == "whimsy-copy-toast")
  );
  await TestUtils.waitForCondition(() => toast.querySelector("label").textContent, "Toast text arrives");
  await Promise.all(toast.getAnimations({ subtree: true }).map(a => a.finished.catch(() => {})));
  await new Promise(resolve => setTimeout(resolve, 400));
  ok(toast.checkVisibility(), "The copy toast shows");
  await shot("05-copy-toast");
  toast.remove();
  container.setAttribute("hidden", true);
  await SpecialPowers.popPrefEnv();
  BrowserTestUtils.removeTab(tab);
});

add_task(async function settings_strip_tracking() {
  await BrowserTestUtils.withNewTab("about:preferences#privacy", async browser => {
    const doc = browser.contentDocument;
    const group = await TestUtils.waitForCondition(() => doc.getElementById("whimsyStripTrackingGroup"));
    await TestUtils.waitForCondition(() => group.checkVisibility(), "Tracking in links visible");
    group.scrollIntoView({ block: "center" });
    await new Promise(resolve => browser.contentWindow.requestAnimationFrame(resolve));
    await shot("06-settings-strip-tracking", browser.browsingContext.currentWindowGlobal);
  });
});

add_task(async function settings_cookie_banners() {
  await BrowserTestUtils.withNewTab("about:preferences#privacy", async browser => {
    const doc = browser.contentDocument;
    const group = await TestUtils.waitForCondition(() => doc.getElementById("whimsyCookieBannersGroup"));
    await TestUtils.waitForCondition(() => group.checkVisibility(), "Cookie banners visible");
    group.scrollIntoView({ block: "center" });
    await new Promise(resolve => browser.contentWindow.requestAnimationFrame(resolve));
    await shot("07-settings-cookie-banners", browser.browsingContext.currentWindowGlobal);
  });
});

add_task(async function private_window() {
  const win = await BrowserTestUtils.openNewBrowserWindow({ private: true });
  await win.gZenWorkspaces?.promiseInitialized;
  BrowserTestUtils.startLoadingURIString(win.gBrowser.selectedBrowser, "https://example.com/");
  await BrowserTestUtils.browserLoaded(win.gBrowser.selectedBrowser);
  await BrowserTestUtils.openNewForegroundTab(win.gBrowser, "https://example.org/");
  await new Promise(resolve => win.requestAnimationFrame(resolve));
  await shot("08-private-window", win.browsingContext.currentWindowGlobal);
  await BrowserTestUtils.closeWindow(win);
});

add_task(async function settings_tabs() {
  await BrowserTestUtils.withNewTab("about:preferences#zenTabManagement", async browser => {
    const doc = browser.contentDocument;
    const group = await TestUtils.waitForCondition(() => doc.getElementById("whimsyTabsGroup"));
    await TestUtils.waitForCondition(() => group.checkVisibility(), "Tabs group visible");
    group.scrollIntoView({ block: "center" });
    await new Promise(resolve => browser.contentWindow.requestAnimationFrame(resolve));
    await shot("09-settings-tabs", browser.browsingContext.currentWindowGlobal);
  });
});

add_task(async function dim_sleeping_tabs() {
  await SpecialPowers.pushPrefEnv({ set: [["whimsy.tabs.dim-sleeping", true]] });
  const awake = await BrowserTestUtils.openNewForegroundTab(gBrowser, "https://example.com/");
  const asleep = await BrowserTestUtils.openNewForegroundTab(gBrowser, "https://example.org/");
  gBrowser.selectedTab = awake;
  await gBrowser.explicitUnloadTabs([asleep]);
  await TestUtils.waitForCondition(() => asleep.hasAttribute("pending"), "Tab asleep");
  // Let the fade finish.
  // eslint-disable-next-line mozilla/no-arbitrary-setTimeout
  await new Promise(resolve => setTimeout(resolve, 400));
  await shot("10-dim-sleeping-tabs");
  BrowserTestUtils.removeTab(asleep);
  BrowserTestUtils.removeTab(awake);
  await SpecialPowers.popPrefEnv();
});

add_task(async function tab_title_lines() {
  await SpecialPowers.pushPrefEnv({ set: [["whimsy.tabs.title-lines", 2]] });
  const tab = await BrowserTestUtils.openNewForegroundTab(gBrowser, "https://example.com/");
  const long = await BrowserTestUtils.openNewForegroundTab(gBrowser, "https://example.org/");
  long.setAttribute("label", "A very long page title that needs more than one line to read in full");
  gBrowser._setTabLabel?.(long, "A very long page title that needs more than one line to read in full");
  await new Promise(resolve => requestAnimationFrame(resolve));
  await shot("11-tab-title-lines");
  BrowserTestUtils.removeTab(long);
  BrowserTestUtils.removeTab(tab);
  await SpecialPowers.popPrefEnv();
});

add_task(async function newtab_button_bottom() {
  await SpecialPowers.pushPrefEnv({ set: [["whimsy.tabs.newtab-button-bottom", true]] });
  const tabs = [];
  for (const url of ["https://example.com/", "https://example.org/"]) {
    tabs.push(await BrowserTestUtils.openNewForegroundTab(gBrowser, url));
  }
  await new Promise(resolve => requestAnimationFrame(resolve));
  await shot("12-newtab-bottom");
  for (const tab of tabs) {
    BrowserTestUtils.removeTab(tab);
  }
  await SpecialPowers.popPrefEnv();
  Services.prefs.clearUserPref("zen.view.show-newtab-button-top");
});

add_task(async function folder_colors() {
  const folders = [];
  const colors = {};
  for (const [label, color] of [["Work", "blue"], ["Reading", "orange"], ["Fun", "pink"], ["Plain", null]]) {
    const tab = BrowserTestUtils.addTab(gBrowser, "about:blank");
    const folder = await gZenFolders.createFolder([tab], { renameFolder: false, label });
    folders.push(folder);
    if (color) {
      colors[folder.id] = color;
    }
  }
  Services.prefs.setStringPref("whimsy.folders.colors", JSON.stringify(colors));
  // wave7/ux: wait for the newest folder to finish expanding; a shot taken
  // mid-animation drew the pinned/normal line through its child.
  await settled();
  await shot("13-folder-colors");
  for (const folder of folders) {
    const removed = BrowserTestUtils.waitForEvent(folder, "TabGroupRemoved");
    folder.delete();
    await removed;
  }
  Services.prefs.clearUserPref("whimsy.folders.colors");
});

add_task(async function loading_line() {
  const tab = await BrowserTestUtils.openNewForegroundTab(gBrowser, "https://example.com/");
  const url = "http://mochi.test:8888/browser/zen/whimsy/tests/whimsy_slow_load.sjs?delay=3000";
  const loaded = BrowserTestUtils.browserLoaded(tab.linkedBrowser, false, url);
  BrowserTestUtils.startLoadingURIString(tab.linkedBrowser, url);
  await TestUtils.waitForCondition(() => document.getElementById("zen-loading-progress-bar"), "Loading");
  await new Promise(resolve => setTimeout(resolve, 1200)); // eslint-disable-line mozilla/no-arbitrary-setTimeout
  await shot("14-loading-line");
  await loaded;
  BrowserTestUtils.removeTab(tab);
});

add_task(async function tab_badges() {
  const setTitle = (tab, title) =>
    SpecialPowers.spawn(tab.linkedBrowser, [title], t => {
      content.document.title = t;
    });
  const tabs = [];
  for (const [url, essential] of [["https://example.com/?e1", true], ["https://example.org/?e2", true], ["https://example.com/?p1", false], ["https://example.org/?p2", false]]) {
    const tab = await BrowserTestUtils.openNewForegroundTab(gBrowser, url);
    if (essential) {
      gZenPinnedTabManager.addToEssentials(tab);
    } else {
      gBrowser.pinTab(tab);
    }
    tabs.push(tab);
  }
  const current = await BrowserTestUtils.openNewForegroundTab(gBrowser, "https://example.net/");
  for (const tab of tabs) {
    tab._whimsyLoadFinishedAt = Date.now() - 6000;
  }
  await setTitle(tabs[0], "(3) Chat");
  await setTitle(tabs[2], "Inbox (128) - Mail");
  await setTitle(tabs[1], "Something changed");
  await setTitle(tabs[3], "Also changed");
  await TestUtils.waitForCondition(() => tabs[1].hasAttribute("titlechanged"), "Essential dot");
  await TestUtils.waitForCondition(() => tabs[3].hasAttribute("titlechanged"), "Pinned dot");
  for (const dark of [0, 1]) {
    await SpecialPowers.pushPrefEnv({
      set: [
        ["ui.systemUsesDarkTheme", dark],
        ["browser.theme.toolbar-theme", dark ? 0 : 1],
        ["browser.theme.content-theme", dark ? 0 : 1],
      ],
    });
    await new Promise(resolve => setTimeout(resolve, 300)); // eslint-disable-line mozilla/no-arbitrary-setTimeout
    await shot(`15-tab-badges-${dark ? "dark" : "light"}`);
    await SpecialPowers.popPrefEnv();
  }
  await shot("15-tab-badges");
  for (const tab of tabs) {
    if (tab.hasAttribute("zen-essential")) {
      gZenPinnedTabManager.removeEssentials(tab);
    }
    BrowserTestUtils.removeTab(tab);
  }
  BrowserTestUtils.removeTab(current);
});

add_task(async function group_by_domain() {
  const { WhimsyTabs } = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsyTabs.sys.mjs");
  const tabs = [];
  for (const url of ["https://example.com/a", "https://example.org/", "https://example.com/b", "https://example.com/c"]) {
    tabs.push(await BrowserTestUtils.openNewForegroundTab(gBrowser, url));
  }
  const folder = WhimsyTabs.groupByDomain(window, tabs[0]);
  await new Promise(resolve => setTimeout(resolve, 500)); // eslint-disable-line mozilla/no-arbitrary-setTimeout
  await shot("16-group-by-domain");
  const removed = BrowserTestUtils.waitForEvent(folder, "TabGroupRemoved");
  folder.delete();
  await removed;
  for (const tab of tabs.filter(t => !t.closing && t.isConnected)) {
    BrowserTestUtils.removeTab(tab);
  }
});

add_task(async function space_drop_target() {
  const space = await gZenWorkspaces.createAndSaveWorkspace("Work", "💼", true);
  const button = await TestUtils.waitForCondition(() =>
    document.querySelector(`#zen-workspaces-button toolbarbutton[zen-workspace-id="${space.uuid}"]`)
  );
  button.setAttribute("whimsy-drop-target", "");
  await new Promise(resolve => setTimeout(resolve, 300)); // eslint-disable-line mozilla/no-arbitrary-setTimeout
  await shot("17-space-drop-target");
  button.removeAttribute("whimsy-drop-target");
  await gZenWorkspaces.removeWorkspace(space.uuid);
});

add_task(async function settings_look() {
  await BrowserTestUtils.withNewTab("about:preferences#zenLooks", async browser => {
    const doc = browser.contentDocument;
    const group = await TestUtils.waitForCondition(() => doc.getElementById("whimsyLookGroup"));
    await TestUtils.waitForCondition(() => group.checkVisibility(), "Look group visible");
    group.scrollIntoView({ block: "center" });
    await new Promise(resolve => browser.contentWindow.requestAnimationFrame(resolve));
    await shot("18-settings-look", browser.browsingContext.currentWindowGlobal);
  });
});

add_task(async function tab_volume_panel() {
  // A focused window, and a selected tab with a box to anchor on.
  const tab = await whimsyReadyForTabPopup();
  const { WhimsyMedia } = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsyMedia.sys.mjs");
  const panel = WhimsyMedia.openVolumePanel(window, tab);
  try {
    await TestUtils.waitForCondition(() => panel.state == "open");
    await document.l10n.translateFragment(panel);
    await shot("19-tab-volume");
  } finally {
    const hidden = BrowserTestUtils.waitForPopupEvent(panel, "hidden");
    panel.hidePopup();
    await hidden;
  }
});

// wave1/fun: both about:neterror layouts and a real certificate warning.
add_task(async function whimsy_network_errors() {
  for (const felt of [false, true]) {
    await SpecialPowers.pushPrefEnv({ set: [
      ["security.certerrors.felt-privacy-v1", felt],
      ["whimsy.feature.net-error-branding", true],
      ["browser.netError.searchCTA.enabled", false],
    ] });
    try {
      for (const error of ["dnsNotFound", "netOffline", "certificate"]) {
        const tab = await BrowserTestUtils.openNewForegroundTab(gBrowser, "about:blank");
        const browser = tab.linkedBrowser;
        try {
          const loaded = BrowserTestUtils.waitForErrorPage(browser);
          if (error === "certificate") {
            BrowserTestUtils.startLoadingURIString(browser, "https://expired.example.com/");
          } else {
            await SpecialPowers.spawn(browser, [error], error => {
              content.location = `about:neterror?e=${error}&u=https%3A%2F%2Fexample.com%2F&d=Connection%20failed`;
            });
          }
          await loaded;
          await SpecialPowers.spawn(browser, [], async () => {
            const doc = content.document;
            const root = doc.querySelector("net-error-card")?.shadowRoot || doc;
            await ContentTaskUtils.waitForCondition(
              () => root.querySelector("#whimsy-neterror-brand"), "Whimsy error branding is ready"
            );
            await doc.l10n.translateRoots();
            await ContentTaskUtils.waitForCondition(
              () => root.querySelector("#whimsy-neterror-style")?.sheet, "Whimsy error stylesheet loaded"
            );
            await content.document.fonts.ready;
            await new Promise(resolve => content.requestAnimationFrame(() => content.requestAnimationFrame(resolve)));
          });
          await shot(`20-neterror-${felt ? "felt" : "legacy"}-${error}`, browser.browsingContext.currentWindowGlobal);
        } finally {
          BrowserTestUtils.removeTab(tab);
        }
      }
    } finally {
      await SpecialPowers.popPrefEnv();
    }
  }
});

// wave2/wave4: Mini Whimsy in Arc's Little Arc layout (one slim bar on the
// space's colours over the page card), in light and dark, plus its blank
// state with the command bar open.
add_task(async function mini_whimsy_destination() {
  const { WhimsyQuickWindow } = ChromeUtils.importESModule(
    "resource:///modules/whimsy/WhimsyQuickWindow.sys.mjs"
  );
  for (const dark of [0, 1]) {
    await SpecialPowers.pushPrefEnv({ set: [["ui.systemUsesDarkTheme", dark]] });
    const scheme = dark ? "dark" : "light";
    let win = WhimsyQuickWindow.open("https://example.com/", { opener: window });
    try {
      await WhimsyQuickWindow.whenReady(win);
      const button = () => win.document.getElementById("whimsy-quick-window-move-to-space");
      await TestUtils.waitForCondition(() => button()?.getAttribute("label"));
      await TestUtils.waitForCondition(() =>
        win.document.l10n.getAttributes(button()).args?.space == gZenWorkspaces.getActiveWorkspace().name
      );
      const host = win.document.querySelector("#whimsy-quick-window-address .whimsy-mini-host");
      await TestUtils.waitForCondition(() => host.textContent == "example.com", "Mini shows the host");
      ok(win.document.getElementById("whimsy-quick-window-bar").checkVisibility(), `Mini's bar shows (${scheme})`);
      await new Promise(resolve => win.requestAnimationFrame(resolve));
      await shot(`mini-whimsy-${scheme}`, win.browsingContext.currentWindowGlobal);

      // fix7: the space dropdown from the caret (also Cmd+Shift+O).
      const picker = () => win.document.getElementById("whimsy-quick-window-space-picker");
      win.document.getElementById("whimsy-quick-window-choose-space").doCommand();
      await TestUtils.waitForCondition(() => picker()?.state == "open", `Space dropdown opens (${scheme})`);
      ok([...picker().querySelectorAll(".whimsy-mini-picker-space")].every(row => row.checkVisibility()),
        `Every space row is visible (${scheme})`);
      await new Promise(resolve => win.requestAnimationFrame(resolve));
      await shot(`mini-whimsy-space-dropdown-${scheme}`, win.browsingContext.currentWindowGlobal);
      const hidden = BrowserTestUtils.waitForEvent(picker(), "popuphidden");
      picker().hidePopup();
      await hidden;
    } finally {
      await BrowserTestUtils.closeWindow(win);
    }

    win = WhimsyQuickWindow.open(null, { opener: window });
    try {
      await WhimsyQuickWindow.whenReady(win);
      await SimpleTest.promiseFocus(win);
      await TestUtils.waitForCondition(() => win.gURLBar.focused, "Blank Mini opens into the command bar");
      EventUtils.sendString("example", win);
      await TestUtils.waitForCondition(() => win.gURLBar.view.isOpen, "Mini command bar opens");
      const bounds = win.gURLBar.panel.getBoundingClientRect();
      ok(win.gURLBar.panel.checkVisibility() && bounds.width > 0 && bounds.height > 0,
        "Command bar is visible with nonzero bounds");
      await new Promise(resolve => win.requestAnimationFrame(resolve));
      await shot(`mini-whimsy-command-bar-${scheme}`, win.browsingContext.currentWindowGlobal);
    } finally {
      await BrowserTestUtils.closeWindow(win);
    }
    await SpecialPowers.popPrefEnv();
  }
});

// wave10/mini W10-13: Mini with three pages: the pill row under the bar
// (the current page lit like the address strip), and "Open 3 Tabs in".
add_task(async function mini_whimsy_tabs() {
  const { WhimsyQuickWindow } = ChromeUtils.importESModule(
    "resource:///modules/whimsy/WhimsyQuickWindow.sys.mjs"
  );
  for (const dark of [0, 1]) {
    await SpecialPowers.pushPrefEnv({ set: [["ui.systemUsesDarkTheme", dark], ["whimsy.feature.mini-tabs", true]] });
    const scheme = dark ? "dark" : "light";
    const win = WhimsyQuickWindow.open("https://example.com/", { opener: window });
    try {
      await WhimsyQuickWindow.whenReady(win);
      await TestUtils.waitForCondition(() => win.gBrowser.selectedBrowser.currentURI.spec == "https://example.com/");
      for (const url of ["https://example.org/", "https://example.net/"]) {
        const added = BrowserTestUtils.waitForNewTab(win.gBrowser, url, true);
        WhimsyQuickWindow.openLinkTab(win, url);
        await added;
      }
      win.gBrowser.selectedTab = WhimsyQuickWindow.pages(win)[1];
      const row = win.document.getElementById("whimsy-quick-window-tabs");
      await TestUtils.waitForCondition(() => row.checkVisibility() && row.children.length == 3, `Pill row shows (${scheme})`);
      const button = win.document.getElementById("whimsy-quick-window-move-to-space");
      await TestUtils.waitForCondition(() => button.getAttribute("label")?.startsWith("Open 3 Tabs in "),
        `Open in counts the pages (${scheme})`);
      // Let the row's entrance finish.
      await Promise.all(win.document.getAnimations()
        .filter(a => ["whimsy-mini-tabs-in", "whimsy-mini-tab-in"].includes(a.animationName))
        .map(a => a.finished.catch(() => {})));
      await new Promise(resolve => win.requestAnimationFrame(resolve));
      await shot(`mini-whimsy-tabs-${scheme}`, win.browsingContext.currentWindowGlobal);
    } finally {
      await BrowserTestUtils.closeWindow(win);
    }
    await SpecialPowers.popPrefEnv();
  }
});

// batch hist: the existing History tab with visit-time space labels.
add_task(async function library_space_history() {
  await SpecialPowers.pushPrefEnv({ set: [
    ["whimsy.feature.space-history", true],
    ["zen.library.history.closed-tabs", false],
  ] });
  const library = document.querySelector("zen-library");
  const previous = library.activeTab;
  const tab = await BrowserTestUtils.openNewForegroundTab(gBrowser,
    "https://example.com/?whimsy-history-screenshot");
  try {
    library.activeTab = "history";
    await library.constructor.animateProgress(1);
    await TestUtils.waitForCondition(() => library.querySelector("whimsy-space-history-section"));
    const section = library.querySelector("whimsy-space-history-section");
    await TestUtils.waitForCondition(async () => {
      await section.refresh();
      return section._flatVisits?.some(visit => visit.url.includes("whimsy-history-screenshot") && visit.spaceId);
    }, "The screenshot includes a recorded space label");
    await section.updateComplete;
    await document.l10n.translateFragment(section);
    section.filtersOpen = true;
    await section.updateComplete;
    await document.l10n.translateFragment(section);
    ok(section.querySelector('[data-l10n-id="whimsy-history-space-filter"]'),
      "History offers spaces beside date and sort filters");
    await shot("history-spaces");
  } finally {
    await library.constructor.animateProgress(0);
    library.activeTab = previous;
    BrowserTestUtils.removeTab(tab);
    await SpecialPowers.popPrefEnv();
  }
});

// home: every tab, light and dark, ready for the integration build's
// screenshot review (legacy: 22-privacy is the About dialog's Privacy Notice).
// Reduced motion keeps the hero's floating balloon still for the shot.
add_task(async function whimsy_home_and_changelog() {
  for (const dark of [0, 1]) {
    await SpecialPowers.pushPrefEnv({ set: [
      ["whimsy.feature.home", true],
      ["ui.systemUsesDarkTheme", dark],
      ["ui.prefersReducedMotion", 1],
    ] });
    try {
      for (const [suffix, name] of [["", "20-home"], ["?tab=changelog", "21-changelog"], ["?tab=privacy", "22-privacy"]]) {
        await BrowserTestUtils.withNewTab(`about:whimsy${suffix}`, async browser => {
          const doc = browser.contentDocument;
          await doc.l10n.ready;
          if (suffix == "?tab=changelog") {
            await TestUtils.waitForCondition(() => doc.getElementById("whimsy-changelog-list").children.length);
            await doc.l10n.translateRoots();
          }
          await new Promise(r => browser.contentWindow.requestAnimationFrame(() => browser.contentWindow.requestAnimationFrame(r)));
          await shot(`${name}-${dark ? "dark" : "light"}`, browser.browsingContext.currentWindowGlobal);
        });
      }
    } finally {
      await SpecialPowers.popPrefEnv();
    }
  }
});

// W14 3c: Firefox's own VPN panel, opened from the address bar's chevron.
add_task(async function vpn_panel() {
  if (!SHOTS) {
    return;
  }
  const { WhimsyVPN } = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsyVPN.sys.mjs");
  if (!(await WhimsyVPN.openPanel(window))) {
    return;
  }
  const panel = WhimsyVPN.getPanel(window)?.panel;
  try {
    await TestUtils.waitForCondition(() => panel?.state === "open");
    await shot("vpn-panel");
  } finally {
    panel?.hidePopup();
  }
});

// batch3glance: a Compact and a Wide Glance (Standard is Zen's own).
add_task(async function glance_sizes() {
  const { openGlanceOnTab } = ChromeUtils.importESModule("resource://testing-common/GlanceTestUtils.sys.mjs");
  await SpecialPowers.pushPrefEnv({ set: [["whimsy.feature.glance-size", true]] });
  const parent = await BrowserTestUtils.openNewForegroundTab(gBrowser, "https://example.org/");
  try {
    for (const size of ["compact", "wide"]) {
      Services.prefs.setStringPref("whimsy.glance.size", size);
      await openGlanceOnTab(window, async glanceTab => {
        const wrapper = glanceTab.linkedBrowser.closest(".browserContainer");
        await TestUtils.waitForCondition(() => wrapper.getAttribute("has-finished-animation") == "true");
        ok(wrapper.getBoundingClientRect().width > 0, `${size} Glance is drawn`);
        await shot(`30-glance-${size}`);
      });
    }
  } finally {
    Services.prefs.clearUserPref("whimsy.glance.size");
    BrowserTestUtils.removeTab(parent);
    await SpecialPowers.popPrefEnv();
  }
});

// wave3/tree: Tree/Islands disclosure buttons and a folded branch.
add_task(async function tree_disclosure() {
  const { WhimsyTreeTabs } = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsyTreeTabs.sys.mjs");
  await SpecialPowers.pushPrefEnv({ set: [["whimsy.feature.tree-tabs", true]] });
  const root = await BrowserTestUtils.openNewForegroundTab(gBrowser, "https://example.com/?tree-root");
  const child = BrowserTestUtils.addTab(gBrowser, "https://example.com/?tree-child", { openerBrowser: root.linkedBrowser });
  await BrowserTestUtils.browserLoaded(child.linkedBrowser);
  try {
    WhimsyTreeTabs.render(window);
    await document.l10n.translateFragment(root);
    await shot("24-tree-expanded");
    WhimsyTreeTabs.toggleBranch(window, root);
    await shot("24-tree-collapsed");
    await SpecialPowers.pushPrefEnv({ set: [["whimsy.tabs.tree-style", "islands"]] });
    WhimsyTreeTabs.toggleBranch(window, root);
    await shot("24-islands-expanded");
    await SpecialPowers.popPrefEnv();
  } finally {
    await BrowserTestUtils.removeTab(child);
    await BrowserTestUtils.removeTab(root);
    await SpecialPowers.popPrefEnv();
  }
});

// batch3glance: a three-pane split built Arc's way (Add Bottom Split), then
// turned with Change Orientation.
add_task(async function split_layouts() {
  const { WhimsySplitLayouts } = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsySplitLayouts.sys.mjs");
  await SpecialPowers.pushPrefEnv({ set: [["whimsy.feature.split-layouts", true]] });
  const tabs = [];
  try {
    for (let i = 0; i < 3; i++) {
      tabs.push(await BrowserTestUtils.openNewForegroundTab(gBrowser, `data:text/html,<h1>Pane ${i + 1}</h1>`));
    }
    gZenViewSplitter.splitTabs(tabs.slice(0, 2), "vsep", 0);
    await TestUtils.waitForCondition(() => tabs[0].splitView);
    WhimsySplitLayouts.insertBeside(window, tabs[0], tabs[2], "bottom");
    ok(tabs[2].splitView, "Three panes");
    await new Promise(resolve => setTimeout(resolve, 400));
    await shot("31-split-add-bottom");
    WhimsySplitLayouts.changeOrientation(window);
    await new Promise(resolve => setTimeout(resolve, 400));
    await shot("32-split-change-orientation");
  } finally {
    if (gZenViewSplitter.currentView >= 0) {
      gZenViewSplitter.unsplitCurrentView();
    }
    for (const tab of tabs) {
      BrowserTestUtils.removeTab(tab);
    }
    await SpecialPowers.popPrefEnv();
  }
});

// wave3/cmdbar: recent tabs when the command bar opens empty.
add_task(async function command_bar_recent_tabs() {
  const { UrlbarTestUtils } = ChromeUtils.importESModule("resource://testing-common/UrlbarTestUtils.sys.mjs");
  const tab = await BrowserTestUtils.openNewForegroundTab(gBrowser, "https://example.com/?recent-screenshot");
  const anchor = await BrowserTestUtils.openNewForegroundTab(gBrowser, "https://example.org/");
  try {
    gURLBar.value = "";
    await UrlbarTestUtils.promiseAutocompleteResultPopup({ window, waitForFocus, value: "" });
    await TestUtils.waitForCondition(
      () => UrlbarTestUtils.getResultCount(window) && UrlbarTestUtils.getRowAt(window, 0).result.providerName == "WhimsyRecentTabs"
    );
    await document.l10n.translateFragment(gURLBar.view.panel);
    await shot("command-recent-tabs");
  } finally {
    await UrlbarTestUtils.promisePopupClose(window);
    BrowserTestUtils.removeTab(tab);
    BrowserTestUtils.removeTab(anchor);
  }
});

// wave3/cmdbar: a bang in the command bar, and Settings → Search → Bang Shortcuts.
add_task(async function offline_bangs() {
  const { UrlbarTestUtils } = ChromeUtils.importESModule("resource://testing-common/UrlbarTestUtils.sys.mjs");
  try {
    await UrlbarTestUtils.promiseAutocompleteResultPopup({ window, waitForFocus, value: "!w black holes" });
    await TestUtils.waitForCondition(
      () => UrlbarTestUtils.getResultCount(window) && UrlbarTestUtils.getRowAt(window, 0).result.providerName == "WhimsyBangs"
    );
    await shot("command-bang");
  } finally {
    // Closing the popup keeps the typed text (and the usertyping state that
    // hides the page action buttons) on this tab for the next file.
    await UrlbarTestUtils.promisePopupClose(window);
    gURLBar.handleRevert();
  }
  await BrowserTestUtils.withNewTab("about:preferences#search", async browser => {
    const doc = browser.contentDocument;
    await TestUtils.waitForCondition(() => doc.getElementById("whimsyBangsList"));
    await doc.l10n.ready;
    doc.getElementById("whimsyBangsGroup").scrollIntoView();
    await shot("settings-bangs", browser.browsingContext.currentWindowGlobal);
  });
});
// wave3/tree: the full, grouped shortcut list and a search.
add_task(async function full_shortcut_catalogue() {
  const { WhimsyCheatSheet } = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsyCheatSheet.sys.mjs");
  await SpecialPowers.pushPrefEnv({ set: [["whimsy.feature.cheatsheet", true]] });
  const shown = BrowserTestUtils.waitForEvent(document, "popupshown", true,
    event => event.target.id == "whimsy-cheatsheet-panel");
  WhimsyCheatSheet.open(window);
  await shown;
  const panel = document.getElementById("whimsy-cheatsheet-panel");
  try {
    await TestUtils.waitForCondition(() => panel.querySelectorAll(".whimsy-cheatsheet-group").length > 2);
    await shot("25-shortcuts-full");
    const search = panel.querySelector("input");
    search.value = "tab";
    search.dispatchEvent(new Event("input"));
    await shot("25-shortcuts-search");
  } finally {
    const hidden = BrowserTestUtils.waitForPopupEvent(panel, "hidden");
    panel.hidePopup();
    await hidden;
    await SpecialPowers.popPrefEnv();
  }
});

// batch hover: the History hover card's text fallback (no saved thumbnail).
add_task(async function hover_card_history() {
  // A focused window, and a selected tab with a box to anchor on.
  const tab = await whimsyReadyForTabPopup();
  const { WhimsyHoverCard } = ChromeUtils.importESModule(
    "resource:///modules/whimsy/WhimsyHoverCard.sys.mjs"
  );
  const card = WhimsyHoverCard.forWindow(window);
  card.show(tab, {
    title: "A page you visited last week",
    url: "https://example.com/history",
    emptyImageL10nId: "whimsy-hover-no-preview",
  });
  try {
    await TestUtils.waitForCondition(() => card.panel.state == "open");
    await document.l10n.translateFragment(card.panel);
    await shot("hover-card-history");
  } finally {
    card.hide();
  }
});

// fixB: every rebuilt panel ("sheet"), in light and dark, plus Zen's
// Delete Space confirm (now in-window) and the Archive in the Library.
// wave5/uxfix: dark shots must really be dark. The system pref alone flips
// prefers-color-scheme, but Zen paints the window from its space theme in
// JS, so repaint it and wait for the change to land before drawing.

// Waits until every finite animation in the window has finished, so a
// sheet or dialog isn't caught mid-fade.
async function settled(doc = document) {
  await TestUtils.waitForCondition(() =>
    doc.getAnimations().every(a =>
      a.playState != "running" || a.effect?.getComputedTiming().iterations == Infinity),
  "Animations have settled").catch(() => info("Some animation kept running"));
}

add_task(async function tidy_title_on_pin() {
  await SpecialPowers.pushPrefEnv({ set: [
    ["whimsy.feature.tidy-titles", true],
    ["whimsy.ai.enabled", false],
  ] });
  const tab = await BrowserTestUtils.openNewForegroundTab(gBrowser, "https://example.com/?tidy-title-shot");
  try {
    await SpecialPowers.spawn(tab.linkedBrowser, [], () => {
      content.document.title = "(5) Launch Plan | Example";
    });
    await TestUtils.waitForCondition(() => tab.label == "(5) Launch Plan | Example" && !tab.hasAttribute("busy"), "Page title ready");
    gBrowser.pinTab(tab);
    await TestUtils.waitForCondition(() => tab.label == "Launch Plan", "Pinned title tidied locally");
    await Promise.all(tab.querySelector(".tab-label").getAnimations().map(a => a.finished.catch(() => {})));
    await shot("w24-tidy-title-on-pin");
    ok(tab.hasAttribute("whimsy-title-tidied"), "Tidy reveal marker is present");
  } finally {
    await BrowserTestUtils.removeTab(tab);
    await SpecialPowers.popPrefEnv();
  }
});
