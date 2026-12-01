/* Any copyright is dedicated to the Public Domain.
   https://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

Services.scriptloader.loadSubScript(getRootDirectory(gTestPath) + "head_side_panel.js", this);

// W33: while the Essentials popover has focus, page commands (reload, back,
// zoom, find, …) act on the popover's page, the way ⌘W already does; window
// commands (new tab, tab switching) still act on the window.

const mark = browser => SpecialPowers.spawn(browser, [], () => (content.wrappedJSObject.whimsyMark = 1));
const marked = browser => SpecialPowers.spawn(browser, [], () => content.wrappedJSObject.whimsyMark === 1);

async function focusPanel(tab) {
  await SimpleTest.promiseFocus(window);
  tab.linkedBrowser.focus();
  await TestUtils.waitForCondition(() => document.activeElement == tab.linkedBrowser, "The popover's page has focus");
  ok(sp().hasFocus(), "The side panel sees its focus");
}

async function openPanel(url) {
  const ess = await makeEssential(url);
  await clickTile(ess, true);
  await focusPanel(ess);
  return ess;
}

// Resolves to true once `browser` loads again, false if it doesn't in time.
async function loadsAgain(browser, why) {
  let loaded = false;
  BrowserTestUtils.browserLoaded(browser).then(() => (loaded = true));
  await TestUtils.waitForCondition(() => loaded, why).catch(() => {});
  return loaded;
}

addPanelTask(async function reload_follows_focus() {
  const ess = await openPanel("https://example.org/?reload");
  await mark(ess.linkedBrowser);
  await mark(home.linkedBrowser);
  EventUtils.synthesizeKey("r", { accelKey: true });
  ok(await loadsAgain(ess.linkedBrowser, "⌘R reloads the popover's page"), "The popover's page reloaded");
  ok(!(await marked(ess.linkedBrowser)), "The popover's page is a fresh load");
  ok(await marked(home.linkedBrowser), "The main tab did not reload");
  ok(shown(ess), "The popover stays open");

  await focusPanel(ess);
  await mark(ess.linkedBrowser);
  EventUtils.synthesizeKey("r", { accelKey: true, shiftKey: true });
  ok(await loadsAgain(ess.linkedBrowser, "⇧⌘R reloads the popover's page"), "Hard reload reached the popover");
  ok(await marked(home.linkedBrowser), "The main tab did not hard reload");
});

addPanelTask(async function back_and_forward_follow_focus() {
  const ess = await openPanel("https://example.org/?first");
  const browser = ess.linkedBrowser;
  const loaded = BrowserTestUtils.browserLoaded(browser, false, "https://example.org/?second");
  BrowserTestUtils.startLoadingURIString(browser, "https://example.org/?second");
  await loaded;
  // The main tab has history of its own, so a misrouted Back would show.
  const homeURL = home.linkedBrowser.currentURI.spec;
  await focusPanel(ess);
  EventUtils.synthesizeKey("[", { accelKey: true });
  await TestUtils.waitForCondition(() => browser.currentURI.spec == "https://example.org/?first", "⌘[ goes back in the popover");
  is(home.linkedBrowser.currentURI.spec, homeURL, "The main tab didn't go back");
  await focusPanel(ess);
  EventUtils.synthesizeKey("]", { accelKey: true });
  await TestUtils.waitForCondition(() => browser.currentURI.spec == "https://example.org/?second", "⌘] goes forward in the popover");
  ok(shown(ess), "The popover stays open");
});

addPanelTask(async function zoom_follows_focus() {
  const ess = await openPanel("https://example.org/?zoom");
  const zoom = tab => ZoomManager.getZoomForBrowser(tab.linkedBrowser);
  const before = zoom(home);
  EventUtils.synthesizeKey("+", { accelKey: true });
  await TestUtils.waitForCondition(() => zoom(ess) > 1, "⌘+ zooms the popover's page").catch(() => {});
  Assert.greater(zoom(ess), 1, "The popover's page zoomed in");
  is(zoom(home), before, "The main tab's zoom didn't change");
  await focusPanel(ess);
  EventUtils.synthesizeKey("0", { accelKey: true });
  await TestUtils.waitForCondition(() => zoom(ess) == 1, "⌘0 resets the popover's zoom").catch(() => {});
  is(zoom(ess), 1, "The popover's zoom reset");
  is(zoom(home), before, "The main tab's zoom still didn't change");
});

addPanelTask(async function find_follows_focus() {
  const ess = await openPanel("https://example.org/?find");
  EventUtils.synthesizeKey("f", { accelKey: true });
  await TestUtils.waitForCondition(
    () => gBrowser.isFindBarInitialized(ess) && !gBrowser.getCachedFindBar(ess).hidden,
    "⌘F opens the popover's find bar"
  ).catch(() => {});
  const findbar = gBrowser.isFindBarInitialized(ess) && gBrowser.getCachedFindBar(ess);
  ok(findbar && !findbar.hidden, "The popover has an open find bar");
  ok(findbar && box(ess).contains(findbar), "It sits inside the popover");
  ok(findbar && findbar.getBoundingClientRect().height > 0, "It is drawn");
  ok(!gBrowser.isFindBarInitialized(home) || gBrowser.getCachedFindBar(home).hidden, "The main tab's find bar stays closed");
  ok(shown(ess), "The popover stays open");
});

addPanelTask(async function window_commands_stay_on_the_window() {
  const ess = await openPanel("https://example.org/?window");
  const count = gBrowser.tabs.length;
  const opened = BrowserTestUtils.waitForEvent(gBrowser.tabContainer, "TabOpen");
  EventUtils.synthesizeKey("t", { accelKey: true });
  const { target: tab } = await opened;
  is(gBrowser.tabs.length, count + 1, "⌘T still opens a tab in the window");
  await TestUtils.waitForCondition(() => tab.selected, "...and selects it");
  await BrowserTestUtils.removeTab(tab);
  gBrowser.selectedTab = home;

  // Tab switching acts on the window's tabs, not the popover.
  const other = await BrowserTestUtils.openNewForegroundTab(gBrowser, "https://example.com/?other");
  gBrowser.selectedTab = home;
  // The popover floats across tab switches, so it may still be showing.
  if (!shown(ess)) {
    await clickTile(ess, true);
  }
  await focusPanel(ess);
  EventUtils.synthesizeKey("KEY_PageDown", { ctrlKey: true });
  await TestUtils.waitForCondition(() => gBrowser.selectedTab != home, "Ctrl+Page Down switches tabs in the window");
  ok(!ess.selected || !shown(ess), "The popover didn't take the switch");
  await BrowserTestUtils.removeTab(other);
});
