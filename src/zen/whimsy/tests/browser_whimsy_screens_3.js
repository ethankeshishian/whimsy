/* Any copyright is dedicated to the Public Domain.
   https://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

// Whimsy: a screenshot tool, so changes can be checked by eye without macOS
// Screen Recording permission. It draws the real window from inside Gecko.
//   WHIMSY_SHOTS=/some/dir npm test -- ui/browser_whimsy_screens_3.js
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

// Helpers shared with browser_whimsy_screens.js.

// wave5/uxfix: dark shots must really be dark. The system pref alone flips
// prefers-color-scheme, but Zen paints the window from its space theme in
// JS, so repaint it and wait for the change to land before drawing.
async function setScheme(dark) {
  await SpecialPowers.pushPrefEnv({ set: [
    ["ui.systemUsesDarkTheme", dark],
    ["browser.theme.toolbar-theme", dark ? 0 : 1],
    ["browser.theme.content-theme", dark ? 0 : 1],
  ] });
  const want = dark ? "dark" : "light";
  await TestUtils.waitForCondition(() =>
    window.matchMedia(`(prefers-color-scheme: ${want})`).matches, `The window is ${want}`);
  window.gZenThemePicker?.onWorkspaceChange?.(window.gZenWorkspaces?.getActiveWorkspace?.());
  await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
}

// Waits until every finite animation in the window has finished, so a
// sheet or dialog isn't caught mid-fade.
async function settled(doc = document) {
  await TestUtils.waitForCondition(() =>
    doc.getAnimations().every(a =>
      a.playState != "running" || a.effect?.getComputedTiming().iterations == Infinity),
  "Animations have settled").catch(() => info("Some animation kept running"));
}

// wave7: the shots wave 7 added, split from browser_whimsy_screens.js so
// each file stays under the harness's time limit.

// fix7/tabs: pinned tabs in the space's own container (no line), in another
// container (a short pill on the leading edge), and an Essential with an
// unread count on its tile's corner.
add_task(async function fix7_pinned_marks_and_essential_badge() {
  const space = gZenWorkspaces.getActiveWorkspaceFromCache();
  const oldContainer = space.containerTabId;
  space.containerTabId = 1;
  const tabs = [];
  try {
    // wave8/isolation sorts out a tab of another container (it goes to its
    // own profile's space or reopens here); held off for the shot, as in a
    // synced tab's moment before the guard runs.
    const { WhimsyIsolation } = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsyIsolation.sys.mjs");
    for (const [url, userContextId] of [["https://example.com/?own", 1], ["https://example.org/?other", 2]]) {
      const tab = WhimsyIsolation.quietly(window, () => {
        const added = BrowserTestUtils.addTab(gBrowser, url, { userContextId });
        gBrowser.pinTab(added);
        return added;
      });
      tabs.push(tab);
      await TestUtils.waitForCondition(() => !tab.hasAttribute("busy") && tab.linkedBrowser.currentURI.spec != "about:blank", "Pinned page loaded");
      is(tab.linkedBrowser.documentURI.scheme, "https", `${url} loaded, not an error page`);
    }
    // One page at a time, each checked for an error page. W11-10: the
    // "load never comes" hang was the mail page landing on netReset when
    // three https pages loaded at once: the harness's ssltunnel listened
    // with a backlog of 1, and macOS resets an overflowing queue (fixed in
    // src/testing/mochitest/ssltunnel/whimsy-ssltunnel-cpp.patch).
    // In the space's own container (1), so wave8/isolation has nothing to
    // reopen when it's selected.
    const MAIL = "https://example.com/?mail";
    const essential = await BrowserTestUtils.openNewForegroundTab({
      gBrowser,
      opening: () => (gBrowser.selectedTab = BrowserTestUtils.addTab(gBrowser, MAIL, { userContextId: 1 })),
    });
    gZenPinnedTabManager.addToEssentials(essential);
    tabs.push(essential);
    await SpecialPowers.spawn(essential.linkedBrowser, [], () => {
      content.document.title = "Inbox (12) - Mail";
    });
    await BrowserTestUtils.openNewForegroundTab({
      gBrowser,
      opening: () => (gBrowser.selectedTab = BrowserTestUtils.addTab(gBrowser, "https://example.net/", { userContextId: 1 })),
    }).then(t => tabs.push(t));
    ok(!essential.closing && essential.linkedBrowser, "The mail tab is the one the test opened (not reopened)");
    await TestUtils.waitForCondition(() => essential.hasAttribute("whimsy-unread"), "Badge");
    await new Promise(resolve => setTimeout(resolve, 300)); // eslint-disable-line mozilla/no-arbitrary-setTimeout
    await shot("fix7-pinned-marks-essential-badge");
  } finally {
    space.containerTabId = oldContainer;
    for (const tab of tabs) {
      if (tab.hasAttribute("zen-essential")) {
        gZenPinnedTabManager.removeEssentials(tab);
      }
      BrowserTestUtils.removeTab(tab);
    }
  }
});

// wave7/focus: the paste guard's sheet under a field, in light and dark.
add_task(async function paste_guard_sheet() {
  const tab = await BrowserTestUtils.openNewForegroundTab(gBrowser, "https://example.com/?whimsy-paste-guard-shot");
  const browser = tab.linkedBrowser;
  await SpecialPowers.spawn(browser, [], () => {
    content.document.body.innerHTML =
      '<label style="font: 15px system-ui; display: block; margin: 40px 40px 6px">Message</label>' +
      '<input id="field" style="margin: 0 40px; width: 360px; font: 15px system-ui; padding: 8px">';
  });
  const key = "AKIAIOSFODNN7EXAMPLE";
  await SimpleTest.promiseClipboardChange(key, () => SpecialPowers.clipboardCopyString(key));
  try {
    for (const dark of [0, 1]) {
      await SpecialPowers.pushPrefEnv({ set: [["ui.systemUsesDarkTheme", dark]] });
      await SpecialPowers.spawn(browser, [], () => content.document.getElementById("field").focus());
      browser.focus();
      goDoCommand("cmd_paste");
      await TestUtils.waitForCondition(() => document.getElementById("whimsy-paste-guard")?.state == "open");
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      await shot(`wave7-paste-guard-${dark ? "dark" : "light"}`);
      document.getElementById("whimsy-paste-guard").hidePopup();
      await TestUtils.waitForCondition(() => !document.getElementById("whimsy-paste-guard"));
      await SpecialPowers.popPrefEnv();
    }
  } finally {
    BrowserTestUtils.removeTab(tab);
  }
});

// wave7/season: the floating command bar's seasonal trim for every look
// (Halloween, autumn, holidays, winter, spring, summer), light and dark;
// the changelog's header in each; Balloon Dash at Halloween and over the
// holidays. Reduced motion, so the lights are caught still.
add_task(async function wave7_seasonal_trim() {
  const { WhimsySeasons } = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsySeasons.sys.mjs");
  const { UrlbarTestUtils } = ChromeUtils.importESModule("resource://testing-common/UrlbarTestUtils.sys.mjs");
  const original = WhimsySeasons._now;
  const looks = [
    ["halloween", [2026, 10, 30]], ["autumn", [2026, 11, 10]], ["holidays", [2026, 12, 20]],
    ["winter", [2027, 2, 10]], ["spring", [2026, 4, 15]], ["summer", [2026, 7, 15]],
  ];
  const mock = ([y, m, d]) => {
    WhimsySeasons._now = () => new Date(y, m - 1, d, 12);
  };
  await SpecialPowers.pushPrefEnv({ set: [
    ["whimsy.feature.seasonal-themes", true], ["whimsy.seasons.enabled", true],
    ["whimsy.feature.home", true], ["whimsy.feature.game", true],
    ["ui.prefersReducedMotion", 1],
  ] });
  const tab = await BrowserTestUtils.openNewForegroundTab(gBrowser, "https://example.com/");
  try {
    for (const dark of [0, 1]) {
      await setScheme(dark);
      for (const [look, date] of looks) {
        mock(date);
        WhimsySeasons.apply(window);
        gURLBar.blur();
        await SimpleTest.promiseFocus(window);
        document.getElementById("Browser:OpenLocation").doCommand();
        await UrlbarTestUtils.promiseAutocompleteResultPopup({ window, waitForFocus: SimpleTest.waitForFocus, value: "whimsy" });
        await TestUtils.waitForCondition(() => gURLBar.getAttribute("zen-floating-urlbar") == "true", "The bar floats");
        is(gURLBar.querySelector(".whimsy-season-trim") && getComputedStyle(gURLBar.querySelector(".whimsy-season-trim")).display,
          "block", `${look}: the trim shows`);
        await settled();
        // Let the SVGs decode before the snapshot.
        await new Promise(resolve => setTimeout(resolve, 200)); // eslint-disable-line mozilla/no-arbitrary-setTimeout
        await shot(`wave7-command-bar-${look}-${dark ? "dark" : "light"}`);
        await UrlbarTestUtils.promisePopupClose(window);
        gURLBar.blur();
      }
      await SpecialPowers.popPrefEnv();
    }

    for (const [look, date] of looks) {
      mock(date);
      await BrowserTestUtils.withNewTab("about:whimsy?tab=changelog", async browser => {
        await browser.contentDocument.l10n.ready;
        await new Promise(resolve => setTimeout(resolve, 200)); // eslint-disable-line mozilla/no-arbitrary-setTimeout
        await shot(`wave7-changelog-${look}`, browser.browsingContext.currentWindowGlobal);
      });
    }

    await BrowserTestUtils.withNewTab("about:whimsy?game", async browser => {
      const win = browser.contentWindow;
      const wg = browser.browsingContext.currentWindowGlobal;
      const game = await TestUtils.waitForCondition(() => win.__whimsyGame, "The game has loaded");
      game.freeze();
      game.setAutoSpawn(false);
      await browser.contentDocument.l10n.ready;
      for (const look of ["halloween", "holidays"]) {
        game.setSeason(look);
        for (const style of ["gradient", "retro"]) {
          browser.contentDocument.getElementById(`whimsy-game-style-${style}`).click();
          game.start();
          game.clear();
          game.spawn("bird", { cx: 420, cy: 70, R: 16, a: 1, vx: -40 });
          game.spawn("seed", { x: 300, y: 80, vx: -30 });
          game.spawn("sparkle", { x: 170, y: 100 });
          game.spawn("sparkle", { x: 210, y: 70 });
          game.state.player.invuln = 0;
          game.tick(0.05);
          await new Promise(r => win.requestAnimationFrame(() => win.requestAnimationFrame(r)));
          await shot(`wave7-game-${look}-${style}`, wg);
        }
      }
    });
  } finally {
    WhimsySeasons._now = original;
    WhimsySeasons.apply(window);
    BrowserTestUtils.removeTab(tab);
    await SpecialPowers.popPrefEnv();
    for (const pref of ["whimsy.game.style", "whimsy.game.high-score"]) {
      Services.prefs.clearUserPref(pref);
    }
  }
});

// wave10/redact (W10-57, W10-59): the screenshot bar with Redact on over a
// page with an email, a phone number, a key and a card, in light and dark.
// Black Out is the default style; the click hint shows under the bar.
add_task(async function w10_screenshot_bar_redact() {
  const { ScreenshotsUtils } = ChromeUtils.importESModule("moz-src:///browser/components/screenshots/ScreenshotsUtils.sys.mjs");
  const { WhimsyRedact } = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsyRedactParent.sys.mjs");
  const page = getRootDirectory(gTestPath).replace("chrome://mochitests/content", "https://example.com") + "whimsy_redact.html";
  await SpecialPowers.pushPrefEnv({ set: [
    ["screenshots.browser.component.enabled", true],
    ["whimsy.feature.redact", true],
    // The bar's toggle (W13 F04: only without the capture card).
    ["whimsy.feature.capture-card", false],
    ["whimsy.capture.redact", true],
    ["whimsy.capture.redact-style", "black"],
  ] });
  const tab = await BrowserTestUtils.openNewForegroundTab(gBrowser, page);
  const browser = tab.linkedBrowser;
  const buttons = () => ScreenshotsUtils.panelForBrowser(browser)?.querySelector("screenshots-buttons")?.shadowRoot;
  try {
    for (const dark of [0, 1]) {
      await setScheme(dark);
      await ScreenshotsUtils.start(browser, "Shortcut");
      await TestUtils.waitForCondition(() => {
        const panel = ScreenshotsUtils.panelForBrowser(browser);
        return panel && !panel.hidden && buttons()?.getElementById("whimsy-redact");
      }, "The screenshot bar shows with Redact");
      const redact = buttons().getElementById("whimsy-redact");
      is(redact.getAttribute("aria-pressed"), "true", "Redact is on");
      await TestUtils.waitForCondition(async () => ((await WhimsyRedact.state(browser))?.rects ?? []).length >= 5,
        "The sensitive text is covered");
      await document.l10n.translateFragment(ScreenshotsUtils.panelForBrowser(browser));
      await settled();
      await new Promise(resolve => setTimeout(resolve, 300)); // eslint-disable-line mozilla/no-arbitrary-setTimeout
      await shot(`w10-screenshot-redact-${dark ? "dark" : "light"}`);
      ScreenshotsUtils.cancel(browser, "Escape");
      await TestUtils.waitForCondition(async () => !(await WhimsyRedact.state(browser))?.active, "Redaction is cleared");
    }
  } finally {
    BrowserTestUtils.removeTab(tab);
    await SpecialPowers.popPrefEnv();
  }
});
