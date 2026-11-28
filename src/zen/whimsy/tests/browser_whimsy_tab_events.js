/* Any copyright is dedicated to the Public Domain.
   https://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

// W32 perf (lane P3): one tab-event dispatcher and one tabs progress
// listener per window (WhimsyTabEvents), one HTTP observer for all of
// Whimsy that watches a topic only while a feature needs it
// (WhimsyNetObserver), and Year in tabs' counter kept in memory and written
// later rather than on every new tab.

const { WhimsyTabEvents } = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsyTabEvents.sys.mjs");
const { WhimsyNetObserver } = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsyNetObserver.sys.mjs");
const { WhimsyAdultHistory } = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsyAdultHistory.sys.mjs");
const { WhimsySubtitleSniffer } = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsySubtitleSniffer.sys.mjs");
const { WhimsyStats } = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsyStats.sys.mjs");

const TEST_PREF = "whimsy.test.tab-events-gate";
const TEST_EVENT = "WhimsyTestTabEvent";
const COUNTER_PREF = "whimsy.stats.tabs-opened";

// Closing a second window can leave a stray about:blank tab in this window
// (Zen's tab sync hits "Error swapping browsers ... during close" in
// Tabbrowser.sys.mjs); close any tab the test didn't start with.
async function removeTabsNotIn(win, keep) {
  for (const tab of [...win.gBrowser.tabs]) {
    if (!keep.has(tab) && !tab.closing) {
      await BrowserTestUtils.removeTab(tab);
    }
  }
}

const startingTabs = new Set(gBrowser.tabs);
registerCleanupFunction(() => removeTabsNotIn(window, startingTabs));

// Tabbrowser keeps its tabs progress listeners in a private field, so count
// what reaches it: wrap add/removeTabsProgressListener on `win.gBrowser`.
function watchProgressListenerCalls(win) {
  const { gBrowser: browser } = win;
  const calls = { added: 0, removed: 0 };
  const hadOwn = Object.hasOwn(browser, "addTabsProgressListener") ||
    Object.hasOwn(browser, "removeTabsProgressListener");
  const add = browser.addTabsProgressListener;
  const remove = browser.removeTabsProgressListener;
  browser.addTabsProgressListener = function (...args) {
    calls.added++;
    return add.apply(this, args);
  };
  browser.removeTabsProgressListener = function (...args) {
    calls.removed++;
    return remove.apply(this, args);
  };
  calls.restore = () => {
    if (hadOwn) {
      browser.addTabsProgressListener = add;
      browser.removeTabsProgressListener = remove;
    } else {
      delete browser.addTabsProgressListener;
      delete browser.removeTabsProgressListener;
    }
  };
  return calls;
}

// Loads `url` in a new background tab of `win` and returns how many times a
// LocationChange subscriber heard its top-level page.
async function locationChangesFor(win, url) {
  let heard = 0;
  const off = WhimsyTabEvents.on(win, {
    events: ["LocationChange"],
    topLevel: true,
    newDocument: true,
    handler: info => {
      if (info.location?.spec == url) {
        heard++;
      }
    },
  });
  const tab = BrowserTestUtils.addTab(win.gBrowser, url);
  await BrowserTestUtils.browserLoaded(tab.linkedBrowser, false, url);
  off();
  BrowserTestUtils.removeTab(tab);
  return heard;
}

async function checkOneListener(win, label) {
  await TestUtils.waitForCondition(() => WhimsyTabEvents._countsForTesting(win).hasProgressListener,
    `Whimsy has a tabs progress listener in ${label}`);
  is(WhimsyTabEvents._countsForTesting(win).progressListeners, 1,
    `${label} has one Whimsy tabs progress listener registered with tabbrowser`);

  // More progress subscribers share it: tabbrowser sees no new listener.
  const calls = watchProgressListenerCalls(win);
  const offs = [];
  try {
    for (const events of [["LocationChange"], ["StateChange"], ["LocationChange", "StateChange"]]) {
      offs.push(WhimsyTabEvents.on(win, { events, handler: () => {} }));
    }
    is(calls.added, 0, `New progress subscribers in ${label} add no tabs progress listener`);
    for (const off of offs.splice(0)) {
      off();
    }
    is(calls.removed, 0, `...and removing them keeps the shared one while others still use it`);
  } finally {
    for (const off of offs) {
      off();
    }
    calls.restore();
  }
  is(WhimsyTabEvents._countsForTesting(win).progressListeners, 1, `${label} still has one`);
}

add_task(async function one_progress_listener_per_window() {
  await checkOneListener(window, "the main window");
  // Registered once, so a page's location change reaches a subscriber once.
  // (Checked before a second window opens, so Zen's window sync adds no twin.)
  is(await locationChangesFor(window, "https://example.com/?whimsy-tab-events-once"), 1,
    "A page load reaches a subscriber once");
  const win = await BrowserTestUtils.openNewBrowserWindow();
  await checkOneListener(win, "a new window");
  await BrowserTestUtils.closeWindow(win);
  await removeTabsNotIn(window, startingTabs);
});

add_task(async function selected_only_skips_background_tabs() {
  const all = [];
  const selected = [];
  const offAll = WhimsyTabEvents.on(window, {
    events: ["LocationChange"],
    topLevel: true,
    newDocument: true,
    handler: info => all.push(info.browser),
  });
  const offSelected = WhimsyTabEvents.on(window, {
    events: ["LocationChange"],
    selectedOnly: true,
    topLevel: true,
    newDocument: true,
    handler: info => {
      if (!info.isSelected) {
        ok(false, "A selected-only subscriber is never called for a background tab");
      }
      selected.push(info.browser);
    },
  });

  const background = BrowserTestUtils.addTab(gBrowser, "https://example.com/?whimsy-tab-events-bg");
  await BrowserTestUtils.browserLoaded(background.linkedBrowser, false, url => url.includes("whimsy-tab-events-bg"));
  ok(all.includes(background.linkedBrowser), "Every-tab subscribers hear a background tab's page");
  ok(!selected.includes(background.linkedBrowser), "Selected-only subscribers don't");

  const foreground = await BrowserTestUtils.openNewForegroundTab(gBrowser, "https://example.com/?whimsy-tab-events-fg");
  ok(selected.includes(foreground.linkedBrowser), "Selected-only subscribers hear the selected tab's page");

  const tabEvents = [];
  const offTabEvent = WhimsyTabEvents.on(window, {
    events: [TEST_EVENT],
    selectedOnly: true,
    handler: event => tabEvents.push(event.target),
  });
  background.dispatchEvent(new CustomEvent(TEST_EVENT, { bubbles: true }));
  foreground.dispatchEvent(new CustomEvent(TEST_EVENT, { bubbles: true }));
  Assert.deepEqual(tabEvents, [foreground], "A selected-only tab event skips background tabs");

  offAll();
  offSelected();
  offTabEvent();
  BrowserTestUtils.removeTab(background);
  BrowserTestUtils.removeTab(foreground);
});

add_task(async function pref_gating_and_off() {
  const before = WhimsyTabEvents._countsForTesting(window);
  await SpecialPowers.pushPrefEnv({ set: [[TEST_PREF, false]] });
  const calls = [];
  const off = WhimsyTabEvents.on(window, {
    events: [TEST_EVENT],
    pref: TEST_PREF,
    handler: event => calls.push(event),
  });
  const tab = gBrowser.selectedTab;
  tab.dispatchEvent(new CustomEvent(TEST_EVENT, { bubbles: true }));
  is(calls.length, 0, "A subscriber whose pref is off isn't called");

  Services.prefs.setBoolPref(TEST_PREF, true);
  tab.dispatchEvent(new CustomEvent(TEST_EVENT, { bubbles: true }));
  is(calls.length, 1, "It's called once its pref is on");

  const throwing = WhimsyTabEvents.on(window, {
    events: [TEST_EVENT],
    handler: () => {
      throw new Error("whimsy-tab-events test: a subscriber that throws");
    },
  });
  const after = [];
  const later = WhimsyTabEvents.on(window, { events: [TEST_EVENT], handler: () => after.push(1) });
  tab.dispatchEvent(new CustomEvent(TEST_EVENT, { bubbles: true }));
  is(after.length, 1, "A subscriber that throws doesn't stop the ones after it");
  throwing();
  later();

  const during = WhimsyTabEvents._countsForTesting(window);
  is(during.tabListeners, before.tabListeners + 1, "One listener for the new event type, however many subscribe");
  off();
  off();
  tab.dispatchEvent(new CustomEvent(TEST_EVENT, { bubbles: true }));
  is(calls.length, 2, "off() unsubscribes");
  Assert.deepEqual(WhimsyTabEvents._countsForTesting(window), before, "...and removes the listener it no longer needs");
  await SpecialPowers.popPrefEnv();
});

add_task(async function adult_history_watches_requests_only_when_on() {
  WhimsyAdultHistory.init();
  await SpecialPowers.pushPrefEnv({ set: [["whimsy.feature.adult-history", true], [WhimsyAdultHistory.PREF, true]] });
  ok(WhimsyNetObserver.isObserving("http-on-opening-request"), "Requests are watched while adult history is on");
  await SpecialPowers.pushPrefEnv({ set: [["whimsy.feature.adult-history", false]] });
  ok(!WhimsyNetObserver.isObserving("http-on-opening-request"), "...and not while it's off");
  await SpecialPowers.popPrefEnv();
  await SpecialPowers.popPrefEnv();
});

add_task(async function subtitle_sniffer_watches_responses_only_when_it_can_run() {
  WhimsySubtitleSniffer.init();
  const merged = "http-on-examine-merged-response";
  await SpecialPowers.pushPrefEnv({ set: [["whimsy.feature.ai-video-summary", true], ["whimsy.ai.enabled", true]] });
  ok(WhimsyNetObserver.isObserving(merged), "Responses are watched while Summarize on videos can run");
  await SpecialPowers.pushPrefEnv({ set: [["whimsy.feature.ai-video-summary", false]] });
  ok(!WhimsyNetObserver.isObserving(merged), "...not with its switch off");
  await SpecialPowers.popPrefEnv();
  await SpecialPowers.pushPrefEnv({ set: [["whimsy.ai.enabled", false]] });
  ok(!WhimsyNetObserver.isObserving(merged), "...and not with AI off");
  await SpecialPowers.popPrefEnv();
  await SpecialPowers.popPrefEnv();
});

add_task(async function form_protection_watches_saves_only_with_unsaved_input() {
  ok(!WhimsyNetObserver.isObserving("http-on-modify-request"), "No request is watched while no form has unsaved input");
});

add_task(async function stats_counter_is_written_later() {
  const original = Services.prefs.prefHasUserValue(COUNTER_PREF) ? Services.prefs.getStringPref(COUNTER_PREF) : null;
  WhimsyStats.allowInAutomation = true;
  registerCleanupFunction(() => {
    WhimsyStats.allowInAutomation = false;
    if (original == null) {
      Services.prefs.clearUserPref(COUNTER_PREF);
    } else {
      Services.prefs.setStringPref(COUNTER_PREF, original);
    }
  });
  await SpecialPowers.pushPrefEnv({ set: [["whimsy.feature.year-in-tabs", true]] });
  const total = WhimsyStats.getCounter().total;
  const stored = Services.prefs.getStringPref(COUNTER_PREF, "");
  const tab = await BrowserTestUtils.openNewForegroundTab(gBrowser, "https://example.com/?whimsy-tab-events-stats");
  is(WhimsyStats.getCounter().total, total + 1, "A new tab counts at once");
  is(Services.prefs.getStringPref(COUNTER_PREF, ""), stored, "...without writing prefs.js on the new tab");
  WhimsyStats.flushCounter();
  let written = null;
  try {
    written = JSON.parse(Services.prefs.getStringPref(COUNTER_PREF, ""));
  } catch (e) {
    ok(false, `The written counter is JSON: ${e}`);
  }
  is(written?.total, total + 1, "Flushing writes the count");
  BrowserTestUtils.removeTab(tab);

  WhimsyStats.allowInAutomation = false;
  Services.prefs.setStringPref(COUNTER_PREF, JSON.stringify({ total: 7, bySpace: {}, since: 1 }));
  is(WhimsyStats.getCounter().total, 7, "A write from elsewhere replaces the kept count");
  await SpecialPowers.popPrefEnv();
});
