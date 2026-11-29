/* Any copyright is dedicated to the Public Domain.
   https://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

// W11-P1: the harness ends every test file by waiting up to 5s for vsync to
// switch off (no animation or paint still running), then fails the file.
// On a loaded machine (the parallel verify, or a busy Mac) an animation the
// test's last step started (a panel closing, a Glance, a toast leaving) can
// take longer than that to finish. Wait for that same state, longer, as the
// file's very last cleanup; a real endless animation still fails the
// harness's check afterwards.
// wave13/toast: toasts stack and some stay for seconds, so one a file left
// up would sit above the next file's toasts. Each file starts clean.
registerCleanupFunction(function whimsyCloseToasts() {
  for (const win of Services.wm.getEnumerator("navigator:browser")) {
    win.gZenUIManager?.toasts?.getToasts({ includeClosing: true }).forEach(toast => toast.close({ instant: true }));
  }
  for (const pref of [
    "whimsy.annotations.color",
    "whimsy.annotations.pen-width",
    "whimsy.annotations.pen-hint-shown",
  ]) {
    if (Services.prefs.prefHasUserValue(pref)) {
      Services.prefs.clearUserPref(pref);
    }
  }
});

// W23 secfix H2: the agent pauses before going to a site its task hasn't
// been on. Agent tests load their own pages on the test hosts, so those go
// ahead; browser_whimsy_secfix_agent.js turns the pause back on.
{
  const { WhimsyAgentGuard } = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsyAgentGuard.sys.mjs");
  WhimsyAgentGuard._setTrustedSitesForTesting(["example.com", "example.org", "example.net", "mochi.test", "127.0.0.1", "localhost"]);
  registerCleanupFunction(() => WhimsyAgentGuard._setTrustedSitesForTesting(null));
}

// W32 verify: a finished download waits for macOS to tag the file (its
// Spotlight "where from" and quarantine metadata, DownloadPlatform.cpp). That
// call goes through Spotlight's mds, and when mds is slow or stuck each tag
// waits out a 10s timeout, so every download took ~21s and the tests that
// wait for one timed out. Whimsy's tests check Whimsy, not Spotlight: a
// finished download only gets its usual permissions here.
{
  const { DownloadIntegration } = ChromeUtils.importESModule("resource://gre/modules/DownloadIntegration.sys.mjs");
  const realDownloadDone = DownloadIntegration.downloadDone;
  DownloadIntegration.downloadDone = async download => {
    await IOUtils.setPermissions(download.target.path, 0o666).catch(() => {});
  };
  registerCleanupFunction(() => (DownloadIntegration.downloadDone = realDownloadDone));
}

// Form drafts and AI keys are encrypted with OSKeyStore. The real Keychain
// item only answers the build that made it: a rebuilt (ad-hoc signed) binary
// gets an "allow access" prompt nobody answers, and OSKeyStore's one serial
// queue then hangs every later call, the drafts' shutdown write too. Like
// Firefox's own tests (OSKeyStoreTestUtils), every file gets its own
// throwaway item, deleted after the file's own cleanups.
{
  const { OSKeyStore } = ChromeUtils.importESModule("resource://gre/modules/OSKeyStore.sys.mjs");
  const realLabel = OSKeyStore.STORE_LABEL;
  OSKeyStore.STORE_LABEL = "test-whimsy-" + Math.random().toString(36).slice(2);
  registerCleanupFunction(() => registerCleanupFunction(async function whimsyDropTestKeyStore() {
    const { WhimsyFormDrafts } = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsyFormProtection.sys.mjs");
    await WhimsyFormDrafts.flush();
    await OSKeyStore.cleanup().catch(() => {});
    OSKeyStore.STORE_LABEL = realLabel;
  }));
}

registerCleanupFunction(function whimsyQueueSettle() {
  // Registered from inside a cleanup, so it runs after the test's own.
  registerCleanupFunction(async function whimsySettleVsync() {
    if (!ChromeUtils.vsyncEnabled()) {
      return;
    }
    await TestUtils.waitForCondition(() => !ChromeUtils.vsyncEnabled(), "Animations have finished", 100, 300)
      .catch(() => {});
  });
});

// A snapshot of a window paints each remote frame in its own process. When
// one of those frames goes away or is replaced mid-paint (a tab closing or
// switching process, a page committing), Gecko drops its fragment and the
// whole snapshot rejects with NS_ERROR_LOSS_OF_SIGNIFICANT_DATA
// (CrossProcessPaint::LostFragment). That's a race with the page, not a
// failed check: paint again, once the frames have settled.
async function whimsySnapshot(windowGlobal, rect, scale = 1, background = "white") {
  for (let attempt = 1; ; attempt++) {
    try {
      return await windowGlobal.drawSnapshot(rect, scale, background);
    } catch (e) {
      if (e?.result != Cr.NS_ERROR_LOSS_OF_SIGNIFICANT_DATA || attempt >= 5) {
        throw e;
      }
      info(`Snapshot lost a frame mid-paint (attempt ${attempt}); painting again`);
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    }
  }
}

// W27: a handful of prefs get written by almost every test as a side effect
// of ordinary browsing (opening a tab, ctrl-tab, an update/teach tip banner
// being marked seen) rather than by anything the test is actually checking.
// checkPreferencesAfterTest compares against a snapshot taken when the file
// starts, so each test file otherwise has to restore these itself; doing it
// once here means a new test doesn't need to know about them at all. Restore
// runs last, so a test's own cleanup (which may write them again) goes
// first: cleanup functions run in the order they were registered, so this
// one, registered first, queues the restore behind all the others.
const WHIMSY_SHARED_LEAK_PREFS = [
  "whimsy.stats.tabs-opened",
  "whimsy.updates.seen-install",
  "whimsy.teach.seen",
  "browser.engagement.ctrlTab.has-used",
  // Zen's URL bar learner records every pick (ZenUBResultsLearner).
  "zen.urlbar.suggestions-learner",
  // Opening about:preferences lazily caches a default device name (from the
  // FxAccounts device list) the first time anything reads it.
  "identity.fxaccounts.account.device.name",
  // wave13: several Library-opening tests leave the Library on whichever tab
  // they last switched to.
  "zen.library.last-tab",
  // migrateDefaults() bumps this to the current version; several files
  // exercise it directly.
  "whimsy.menus.defaults-version",
  // Toggling real Picture-in-Picture, as the pip_* tests do, is Firefox's
  // own first-run bookkeeping for the feature.
  "media.videocontrols.picture-in-picture.video-toggle.has-used",
  "media.videocontrols.picture-in-picture.video-toggle.first-seen-secs",
  // Side effects of opening windows, panels and profiles that the files
  // after them never look at.
  "whimsy.quick-window.size",
  "whimsy.profiles.login-tags",
  "whimsy.profiles.download-dirs",
  "whimsy.profiles.search-engines",
  "whimsy.profiles.extensions",
  "whimsy.useragent.sites",
  "whimsy.webkit.sites",
  "whimsy.chromium.sites",
  "whimsy.chromium.remove-pending",
  "whimsy.webkit.datastores",
  "whimsy.stats.zapped",
  "screenshots.browser.component.last-screenshot-method",
  "screenshots.browser.component.last-saved-method",
  // Firefox's VPN panel records its own first open and dismisses its
  // location badge whenever any file opens it.
  "browser.ipProtection.everOpenedPanel",
  "browser.ipProtection.locationButtonBadgeDismissed",
  "browser.ipProtection.added",
  // ETP's own record that its exceptions settings were touched.
  "privacy.trackingprotection.allow_list.hasUserInteractedWithETPSettings",
  // Zen's last active space, written by every window that opens or switches
  // space; each window keeps its own active space in memory.
  "zen.workspaces.active",
];

function whimsyReadPref(name, type) {
  switch (type) {
    case Services.prefs.PREF_BOOL:
      return Services.prefs.getBoolPref(name);
    case Services.prefs.PREF_INT:
      return Services.prefs.getIntPref(name);
    default:
      return Services.prefs.getStringPref(name);
  }
}

function whimsyWritePref(name, type, value) {
  switch (type) {
    case Services.prefs.PREF_BOOL:
      Services.prefs.setBoolPref(name, value);
      break;
    case Services.prefs.PREF_INT:
      Services.prefs.setIntPref(name, value);
      break;
    default:
      Services.prefs.setStringPref(name, value);
      break;
  }
}

// Whimsy's builds require signing for extensions; the test profile doesn't.
// This makes the add-on manager judge extensions the way a real build does
// until the returned function is called, except the add-ons installed
// before it: the harness's own unsigned mochikit and special-powers. The
// add-on manager re-judges every add-on at times a file doesn't choose (the
// signature check timer first fires about 30 s after startup), and judged
// strictly they're disabled: SpecialPowers can't reach the parent any more,
// and the harness hangs after the file's last task. (Turning on
// xpinstall.signatures.required would do the same at once.)
async function whimsyRequireSigning() {
  const { AddonManager } = ChromeUtils.importESModule("resource://gre/modules/AddonManager.sys.mjs");
  const { XPIDatabase } = ChromeUtils.importESModule("resource://gre/modules/addons/XPIDatabase.sys.mjs");
  const before = new Set((await AddonManager.getAllAddons()).map(addon => addon.id));
  const { mustSign, isUsableAddon } = XPIDatabase;
  const strict = type => type == "extension";
  XPIDatabase.mustSign = strict;
  XPIDatabase.isUsableAddon = function (addon) {
    if (!before.has(addon.id)) {
      return isUsableAddon.call(this, addon);
    }
    this.mustSign = mustSign;
    try {
      return isUsableAddon.call(this, addon);
    } finally {
      this.mustSign = strict;
    }
  };
  return () => {
    XPIDatabase.mustSign = mustSign;
    XPIDatabase.isUsableAddon = isUsableAddon;
  };
}

add_setup(function whimsySnapshotLeakedPrefs() {
  const snapshot = WHIMSY_SHARED_LEAK_PREFS.map(name => {
    const hadUserValue = Services.prefs.prefHasUserValue(name);
    const type = Services.prefs.getPrefType(name);
    return { name, hadUserValue, type, value: hadUserValue ? whimsyReadPref(name, type) : undefined };
  });

  registerCleanupFunction(() => registerCleanupFunction(function whimsyRestoreLeakedPrefs() {
    // W32: browser.toml keeps the AI hints off; a file that turned them on
    // for its own tests has them off again from here, so no hint can come up
    // (and count itself in hints.today) between the clearing below and the
    // harness's pref check. Its popPrefEnv puts back the same false.
    Services.prefs.setBoolPref("whimsy.feature.ai-hints", false);
    ChromeUtils.importESModule("resource:///modules/whimsy/WhimsyAIHints.sys.mjs").WhimsyAIHints._settleForTesting();
    // W23: the chat's ⌘E hint (watchForHint) runs off a timer on the shared
    // window, not torn down per file, so it can fire between a file's true
    // start and this snapshot's own add_setup (which runs after head.js's).
    // A snapshot taken then bakes the already-bumped count in as the
    // "original" value, so restoring to it never looks like a change here -
    // while Firefox's own before/after check saw the pref change. Clearing
    // unconditionally instead of restoring a snapshot sidesteps that: the
    // end state doesn't depend on when the hint happened to fire.
    Services.prefs.clearUserPref("whimsy.ai.hints.seen");
    Services.prefs.clearUserPref("whimsy.ai.hints.today");
    const { WhimsySyncedMap } = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsyProfileSync.sys.mjs");
    for (const pref of snapshot) {
      // A synced map (whimsy.profiles.*) would merge its cache straight back.
      if (WhimsySyncedMap.restoreForTesting(pref.name, pref.value)) {
        continue;
      }
      if (!pref.hadUserValue) {
        Services.prefs.clearUserPref(pref.name);
      } else {
        whimsyWritePref(pref.name, pref.type, pref.value);
      }
    }
  }));
});

// These are instance wrappers, not disposable test stubs. Losing addTab
// leaves _whimsyPrivateHooks set while private tabs silently become normal;
// losing changeWorkspace bypasses the lock and space-switch queue.
add_setup(function whimsySnapshotWindowHooks() {
  const hooks = [
    [gBrowser, "addTab"],
    [gBrowser, "createBrowser"],
    [gZenWorkspaces, "changeWorkspace"],
    [gZenGlanceManager, "fullyOpenGlance"],
    [gZenGlanceManager, "splitGlance"],
  ].map(([object, name]) => ({
    object, name, own: Object.getOwnPropertyDescriptor(object, name), value: object[name],
  }));
  registerCleanupFunction(() => registerCleanupFunction(function whimsyRestoreWindowHooks() {
    const changed = [];
    for (const { object, name, own, value } of hooks) {
      if (object[name] != value) {
        changed.push(name);
      }
      if (own) {
        Object.defineProperty(object, name, own);
      } else {
        delete object[name];
      }
    }
    Assert.deepEqual(changed, [], "The file restored the window's private-tab, space, and Glance hooks");
  }));
});

// W32 popup flake: an arrow panel follows its anchor, and Gecko hides it at
// once when the anchor has no box (nsMenuPopupFrame::CheckForAnchorChange).
// A file that switches spaces and comes back after the home space's last
// selected tab closed leaves Zen's hidden empty tab selected
// (ZenSpaceManager._handleTabSelection picks _emptyTab, display: none,
// although the harness's own tab is still there). Every later file that
// anchors a panel or card on gBrowser.selectedTab (the tab volume panel,
// the history and people cards) then saw it never open. This selects a tab
// that is really shown (opening one if there is none), and says when it had
// to, so a log names the state.
// Every file starts from it (the setup below); tasks that anchor on the
// selected tab call it again, after their own earlier tasks.
async function whimsyShowSelectedTab(win = window, { required = true } = {}) {
  const gBrowser = win.gBrowser;
  const shown = tab =>
    tab && !tab.closing && tab.isConnected && !tab.hasAttribute("zen-empty-tab") && tab.checkVisibility();
  if (!shown(gBrowser.selectedTab)) {
    let tab = gBrowser.visibleTabs.find(t => shown(t) && !t.pinned) ?? gBrowser.visibleTabs.find(shown);
    if (!tab) {
      // Only hidden tabs (Zen's empty tab and tabs of other spaces): a task
      // that anchors on the selected tab needs one with a box, so it gets a
      // blank tab of its own, closed when the file ends. A file's start
      // just says so and leaves the window as it is.
      if (!required) {
        info("No shown tab to select: the window has only hidden tabs");
        return gBrowser.selectedTab;
      }
      info("No shown tab to select: the window has only hidden tabs; opening one");
      const opened = (tab = BrowserTestUtils.addTab(gBrowser, "about:blank"));
      registerCleanupFunction(() => {
        if (opened.isConnected && !opened.closing) {
          BrowserTestUtils.removeTab(opened);
        }
      });
    }
    info(`The selected tab was hidden (${gBrowser.selectedTab.hasAttribute("zen-empty-tab") ? "Zen's empty tab" : gBrowser.selectedTab.label}); selecting "${tab.label}"`);
    gBrowser.selectedTab = tab;
    await TestUtils.waitForCondition(() => gBrowser.selectedTab == tab && shown(tab), "A shown tab is selected");
  }
  return gBrowser.selectedTab;
}

// Closes the tabs a file opened, keeping the window's own tab. Zen's hidden
// empty tab is in gBrowser.tabs, first in the space's strip
// (ZenSpaceManager.makeSureEmptyTabIsFirst), so the old cleanup
// `while (gBrowser.tabs.length > 1) removeTab(gBrowser.tabs.at(-1))` (or
// tabs[1]) closed the harness's tab and kept only the empty one: every
// later file in the run started with only hidden tabs selected ("No shown
// tab to select" in the log), and hover cards' background-tab reads there
// took 5s or more. This keeps the first real tab, unpinned and in this
// space if there is one, selects it before the others close (so Zen
// doesn't fall back to its empty tab), and closes the rest.
function whimsyCloseExtraTabs(win = window) {
  const gBrowser = win.gBrowser;
  const real = gBrowser.tabs.filter(t => !t.closing && !t.hasAttribute("zen-empty-tab"));
  const keep = real.find(t => !t.pinned && !t.hidden) ?? real.find(t => !t.pinned) ?? real[0];
  if (!keep) {
    return Promise.resolve();
  }
  if (gBrowser.selectedTab != keep) {
    gBrowser.selectedTab = keep;
  }
  return Promise.all(real.filter(t => t != keep).reverse().map(t => BrowserTestUtils.removeTab(t)));
}

// Panels and cards anchored on the selected tab: a focused window and a
// selected tab with a box. Returns the tab.
async function whimsyReadyForTabPopup(win = window) {
  await SimpleTest.promiseFocus(win);
  return whimsyShowSelectedTab(win);
}

add_setup(async function whimsyStartOnAShownTab() {
  await whimsyShowSelectedTab(window, { required: false });
});

// Check the actual Gecko context before a privacy assertion can accidentally
// exercise a normal document. Own the tab even if this check or the task fails.
function openWhimsyPrivateTab(win = window, options = {}) {
  const { WhimsyPrivate } = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsyPrivate.sys.mjs");
  const tab = WhimsyPrivate.openPrivateTab(win, options);
  if (tab) {
    registerCleanupFunction(async () => {
      if (!win.closed && tab.isConnected && !tab.closing) {
        // Bulk close bypasses the per-tab unsaved-typing warning, including
        // when a form task failed before its second close confirmation.
        win.gBrowser.removeTabs([tab], { skipPermitUnload: true, animate: false });
        await TestUtils.waitForCondition(() => !win.gBrowser.tabs.includes(tab),
          "The helper's private tab finished closing");
      }
    });
  }
  if (!tab || !WhimsyPrivate.isPrivateTab(tab)) {
    throw new Error("openPrivateTab must return a marked private tab; check for a lost gBrowser.addTab wrapper");
  }
  if (!tab.linkedBrowser.browsingContext?.usePrivateBrowsing) {
    throw new Error("openPrivateTab must create a real private BrowsingContext, never a normal document");
  }
  return tab;
}

// Several files put a real image or text on the system clipboard to test
// copy/paste (the capture card, chat answers, the upload picker's Cmd+V).
// Registered first and re-registering itself from inside its own callback,
// like whimsyRestoreLeakedPrefs above, so it runs after every test's own
// cleanup and always leaves the clipboard empty, win or lose.
registerCleanupFunction(() => registerCleanupFunction(function whimsyEmptyClipboard() {
  try {
    Services.clipboard.emptyClipboard(Services.clipboard.kGlobalClipboard);
  } catch (e) {
    // Not every platform/build has a global clipboard to empty.
  }
}));

// A test that downloads a real file (Fire, Quick Look, the upload picker,
// a page load that triggers a save) needs its own download folder: without
// one, Firefox saves into the person's real Downloads folder. That's what
// browser_whimsy_private_followups.js did before this helper existed,
// leaving 173 whimsy-slow.bin files there. Pushes the prefs and makes the
// folder; it (and anything written into it) is removed for you.
async function useTempDownloadDir() {
  const dir = await IOUtils.createUniqueDirectory(PathUtils.tempDir, "whimsy-dl");
  await SpecialPowers.pushPrefEnv({
    set: [
      ["browser.download.folderList", 2],
      ["browser.download.dir", dir],
      ["browser.download.useDownloadDir", true],
    ],
  });
  registerCleanupFunction(() => IOUtils.remove(dir, { recursive: true, ignoreAbsent: true }));
  return dir;
}

// wave13/toast: Whimsy's toasts are Zen's (gZenUIManager.toasts,
// WhimsyZenToasts.sys.mjs). The newest toast showing in `win`, as the
// handle open() returned (element, messageId, update(), close()), or null.
function currentToast(win = window) {
  return win.gZenUIManager.toasts.getToasts()[0] ?? null;
}

// The toast showing in `win` for this message, or null.
function toastFor(messageId, win = window) {
  return win.gZenUIManager.toasts.getToasts().find(t => t.messageId == messageId) ?? null;
}

// Takes every toast down at once, without motion, including any still
// fading out.
function closeToasts(win = window) {
  for (const toast of win.gZenUIManager.toasts.getToasts({ includeClosing: true })) {
    toast.close({ instant: true });
  }
}

// W23: screenshot helpers shared by every browser_whimsy_screens*.js file.
// Without WHIMSY_SHOTS they only run the setup (a quick smoke check).
const WHIMSY_SHOTS_DIR = Services.env.get("WHIMSY_SHOTS");

async function whimsyShot(name, windowGlobal = window.browsingContext.currentWindowGlobal) {
  if (!WHIMSY_SHOTS_DIR) {
    return;
  }
  // A page's snapshot defaults to the window's size; crop it to the page's
  // own viewport so no white margin shows beside or below it.
  const embedder = windowGlobal.browsingContext.embedderElement;
  const rect = embedder?.localName == "browser" ?
    new DOMRect(0, 0, embedder.clientWidth, embedder.clientHeight) : null;
  // W23 polish (MUST 5): the window's see-through parts (the Library sheet,
  // the sidebar) sit on macOS's window material, which a snapshot can't
  // paint; it paints them on this colour instead. White made every dark
  // shot of them a light grey with light text, so dark shots use the dark
  // material's colour.
  const dark = window.matchMedia("(prefers-color-scheme: dark)").matches;
  const bitmap = await whimsySnapshot(windowGlobal, rect, 1, dark ? "rgb(30, 30, 32)" : "white");
  const canvas = document.createElementNS("http://www.w3.org/1999/xhtml", "canvas");
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  canvas.getContext("2d").drawImage(bitmap, 0, 0);
  const blob = await new Promise(resolve => canvas.toBlob(resolve));
  const path = PathUtils.join(WHIMSY_SHOTS_DIR, `${name}.png`);
  await IOUtils.write(path, new Uint8Array(await blob.arrayBuffer()));
  info(`Saved ${path}`);
}

// Dark shots must really be dark. The system pref alone flips
// prefers-color-scheme, but Zen paints the window from its space theme in
// JS, so repaint it and wait for the change to land before drawing. Pops
// with SpecialPowers.popPrefEnv().
async function whimsySetScheme(dark) {
  await SpecialPowers.pushPrefEnv({ set: [
    ["ui.systemUsesDarkTheme", dark ? 1 : 0],
    ["browser.theme.toolbar-theme", dark ? 0 : 1],
    ["browser.theme.content-theme", dark ? 0 : 1],
  ] });
  const want = dark ? "dark" : "light";
  await TestUtils.waitForCondition(() =>
    window.matchMedia(`(prefers-color-scheme: ${want})`).matches, `The window is ${want}`);
  window.gZenThemePicker?.onWorkspaceChange?.(window.gZenWorkspaces?.getActiveWorkspace?.());
  await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
}

// Waits until every finite animation in the document has finished, so a
// sheet or dialog isn't caught mid-fade.
async function whimsySettled(doc = document) {
  await TestUtils.waitForCondition(() =>
    doc.getAnimations().every(a =>
      a.playState != "running" || a.effect?.getComputedTiming().iterations == Infinity),
  "Animations have settled").catch(() => info("Some animation kept running"));
}

// drawSnapshot paints the window's own widget, and an open panel is a
// widget of its own, so it never shows in a shot. For the shot, each open
// panel is copied into the window where it sits, with its content box's
// look and its custom properties, and taken out again afterwards (W23
// routines-ui; shared for every popup shot since the W23 polish pass).
// Call it just before the shot; it returns the function that undoes it.
function whimsyStandInPopups(doc = document) {
  const win = doc.defaultView;
  const made = [];
  for (const panel of doc.querySelectorAll("panel")) {
    if (panel.state != "open") {
      continue;
    }
    const box = panel.shadowRoot?.querySelector("[part~='content']") ?? panel;
    const outer = panel.getOuterScreenRect();
    const inPanel = panel.getBoundingClientRect();
    const rect = box.getBoundingClientRect();
    const stand = doc.createElementNS("http://www.w3.org/1999/xhtml", "div");
    stand.id = panel.id;
    stand.className = `${panel.className} whimsy-surface-tokens`;
    // The panel's state attributes ([whimsy-open], [side], data-*) drive its look.
    for (const { name, value } of panel.attributes) {
      if (!["id", "class", "style", "hidden"].includes(name)) {
        stand.setAttribute(name, value);
      }
    }
    const look = win.getComputedStyle(panel);
    for (let i = 0; i < look.length; i++) {
      const name = look.item(i);
      if (name.startsWith("--")) {
        stand.style.setProperty(name, look.getPropertyValue(name));
      }
    }
    const boxLook = win.getComputedStyle(box);
    for (const name of ["background-color", "background-image", "border-top", "border-right", "border-bottom", "border-left", "border-radius", "box-shadow", "padding", "color", "font-family", "font-size", "font-weight", "line-height"]) {
      stand.style.setProperty(name, boxLook.getPropertyValue(name));
    }
    // A panel with no surface of its own (the link preview's cards) gets none.
    const bare = look.getPropertyValue("--panel-background").trim() == "transparent";
    // The OS draws a real panel's shadow; the stand-in draws its own.
    if (boxLook.boxShadow == "none" && !bare) {
      stand.style.boxShadow = "0 0 0 0.5px rgba(0, 0, 0, 0.18), 0 8px 24px rgba(0, 0, 0, 0.16)";
    }
    if (/rgba\(.*, 0\)|transparent/.test(boxLook.backgroundColor) && !bare) {
      stand.style.backgroundColor = "var(--zen-dialog-background, var(--arrowpanel-background, Canvas))";
    }
    Object.assign(stand.style, {
      position: "fixed",
      zIndex: "2147483647",
      boxSizing: "border-box",
      display: "flex",
      flexDirection: "column",
      overflow: "hidden",
      left: `${outer.left - win.mozInnerScreenX + rect.left - inPanel.left}px`,
      top: `${outer.top - win.mozInnerScreenY + rect.top - inPanel.top}px`,
      width: `${rect.width}px`,
      height: `${rect.height}px`,
    });
    for (const child of panel.children) {
      const copy = child.cloneNode(true);
      // cloneNode copies markup, but not the extension object required by
      // connectedCallback. Rebuild these widgets from their extension before
      // inserting them, rather than connecting uninitialized clones (or
      // appending a second copy of their generated template).
      const items = [child, ...child.querySelectorAll("unified-extensions-item")];
      const copies = [copy, ...copy.querySelectorAll("unified-extensions-item")];
      items.forEach((item, i) => {
        if (item.localName == "unified-extensions-item") {
          copies[i].replaceChildren();
          copies[i].setExtension(item.extension);
        }
      });
      const from = child.querySelectorAll("input, textarea");
      copy.querySelectorAll("input, textarea").forEach((field, i) => {
        field.value = from[i]?.value ?? field.value;
      });
      stand.append(copy);
    }
    doc.documentElement.append(stand);
    made.push(stand);
  }
  return () => made.forEach(s => s.remove());
}

// Shoots `<name>-light` and `<name>-dark`. `prepare(dark)` shows the state
// and may return a cleanup function, run before the scheme is popped.
async function whimsyBothSchemes(name, prepare) {
  for (const dark of [false, true]) {
    await whimsySetScheme(dark);
    let cleanup = null;
    try {
      cleanup = await prepare(dark);
      await whimsySettled();
      await whimsyShot(`${name}-${dark ? "dark" : "light"}`);
    } finally {
      await cleanup?.();
      await SpecialPowers.popPrefEnv();
    }
  }
}

// Holds the animation `getAnimation()` returns at `ms` and shoots
// `<name>-mid-<ms>`, then lets it finish. A Web Animation or Motion's
// controls (whimsyCaptureMotion).
async function whimsyShotMid(name, getAnimation, ms) {
  // Motion's controls are thenable: waitForCondition would await them.
  await TestUtils.waitForCondition(() => !!getAnimation(), `${name}: the animation started`);
  const animation = getAnimation();
  animation.pause();
  if ("currentTime" in animation) {
    animation.currentTime = ms;
  } else {
    animation.time = ms / 1000;
  }
  await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
  try {
    await whimsyShot(`${name}-mid-${ms}`);
  } finally {
    animation.play();
  }
}

// Zen animates with Motion (JS, no Web Animation to hold). Until the
// returned stop() runs, Motion's controls for `element` (or the first
// element `match` accepts) are kept; get() returns the latest.
function whimsyCaptureMotion(match, win = window) {
  const real = win.gZenUIManager.motion;
  let latest = null;
  win.Motion = {
    ...real,
    animate(target, ...rest) {
      const controls = real.animate(target, ...rest);
      if (typeof match == "function" ? match(target) : target == match) {
        latest = controls;
      }
      return controls;
    },
  };
  return {
    get: () => latest,
    stop() {
      win.Motion = real;
    },
  };
}

// W26 hover-scroll: a wheel notch at a point on screen (CSS px), from the
// OS's side of Gecko on macOS: it goes through the window's own scrollWheel
// handling (and a rollup popup's chance to swallow it), as a real mouse
// wheel does. Elsewhere, the window's synthesized wheel at that point.
async function whimsyNativeWheel(screenX, screenY, deltaY, win = window) {
  if (AppConstants.platform != "macosx") {
    await new Promise(resolve =>
      EventUtils.synthesizeWheel(win.document.documentElement, screenX - win.mozInnerScreenX, screenY - win.mozInnerScreenY,
        { deltaMode: WheelEvent.DOM_DELTA_LINE, deltaY }, win, resolve)
    );
    return;
  }
  const scale = win.devicePixelRatio;
  const utils = win.windowUtils;
  await new Promise(resolve =>
    utils.sendNativeMouseScrollEvent(
      Math.round(screenX * scale), Math.round(screenY * scale),
      0, 0, deltaY, 0, 0, utils.MOUSESCROLL_SCROLL_LINES,
      win.document.documentElement, { onCompleteDispatch: () => resolve() }
    )
  );
}

// The window's own synthesized wheel at a point on screen (CSS px): it goes
// to whatever takes the mouse there, a popup that does or the page under it.
// `modifiers`: { ctrlKey, metaKey, ... } for a zooming wheel.
async function whimsyWheelAt(screenX, screenY, deltaY, win = window, modifiers = {}) {
  await new Promise(resolve =>
    EventUtils.synthesizeWheel(win.document.documentElement, screenX - win.mozInnerScreenX, screenY - win.mozInnerScreenY,
      { deltaMode: WheelEvent.DOM_DELTA_LINE, deltaY, ...modifiers }, win, resolve)
  );
}

// A pointer event at a point on screen (CSS px), through the window, so an
// open popup that takes the mouse there gets it.
function whimsyMouseAt(screenX, screenY, event = {}, win = window) {
  EventUtils.synthesizeMouse(win.document.documentElement, screenX - win.mozInnerScreenX, screenY - win.mozInnerScreenY, event, win);
}

// The screen box (CSS px) of an element in a tab's page.
async function whimsyContentRect(browser, selector) {
  const r = await SpecialPowers.spawn(browser, [selector], sel => {
    const box = content.document.querySelector(sel).getBoundingClientRect();
    return { x: content.mozInnerScreenX + box.left, y: content.mozInnerScreenY + box.top, width: box.width, height: box.height };
  });
  return r;
}

// Moves the real (native) pointer to a point on screen (CSS px). The native
// wheel above moves it too, and the OS, the popups, and the page then go by
// where it really is, so tests that use the native wheel move with it.
async function whimsyNativeMove(screenX, screenY, win = window) {
  await new Promise(resolve =>
    EventUtils.synthesizeNativeMouseEvent(
      { type: "mousemove", screenX, screenY, win, elementOnWidget: win.document.documentElement },
      resolve
    )
  );
}

// The real pointer to the screen centre of an element in a tab's page.
async function whimsyNativeMoveTo(browser, selector, win = window) {
  const r = await whimsyContentRect(browser, selector);
  await whimsyNativeMove(r.x + r.width / 2, r.y + r.height / 2, win);
}

// Parks the real pointer where it hovers nothing: the bottom left corner
// of the selected tab's page, so the next test doesn't start under it.
async function whimsyParkPointer(win = window) {
  const box = win.gBrowser.selectedBrowser.getBoundingClientRect();
  await whimsyNativeMove(win.mozInnerScreenX + box.left + 4, win.mozInnerScreenY + box.bottom - 4, win);
}
