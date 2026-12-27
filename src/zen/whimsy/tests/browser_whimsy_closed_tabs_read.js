/* Any copyright is dedicated to the Public Domain.
   https://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

// The adult-site check runs on every closed tab, and the empty command bar
// lists the last two. Neither needs SessionStore's deep copy of every closed
// tab and its history: they read the live list (WhimsyClosedTabs).

const { readClosedTabs } = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsyClosedTabs.sys.mjs");
const { WhimsyAdultHistory } = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsyAdultHistory.sys.mjs");
const { WhimsyRecentTabs } = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsyRecentTabs.sys.mjs");
const { TabStateFlusher } = ChromeUtils.importESModule("moz-src:///browser/components/sessionstore/TabStateFlusher.sys.mjs");

const page = (tag, host = "example.com") => `https://${host}/?closedread=${tag}`;

const opened = [];

async function openTab(url) {
  const tab = await BrowserTestUtils.openNewForegroundTab(gBrowser, url);
  opened.push(tab);
  await TabStateFlusher.flush(tab.linkedBrowser);
  return tab;
}

async function closeTab(tab) {
  const changed = TestUtils.topicObserved("sessionstore-closed-objects-changed");
  BrowserTestUtils.removeTab(tab);
  await changed;
}

const urlsOf = tabs => tabs.flatMap(t => t.state.entries.map(e => e.url));

function forgetAll() {
  while (SessionStore.getClosedTabCountForWindow(window)) {
    SessionStore.forgetClosedTabById(SessionStore.getClosedTabDataForWindow(window)[0].closedId, window);
  }
}

// Each test starts with its own tabs gone and nothing closed, even if the one
// before it failed.
function startClean() {
  for (const tab of opened.splice(0)) {
    if (tab.isConnected && !tab.closing) {
      BrowserTestUtils.removeTab(tab);
    }
  }
  forgetAll();
}

// Counts the deep copies made while `run` does its work.
async function copiesDuring(run) {
  const real = SessionStore.getClosedTabDataForWindow;
  let copies = 0;
  SessionStore.getClosedTabDataForWindow = function (...args) {
    copies++;
    return real.apply(this, args);
  };
  try {
    await run();
  } finally {
    delete SessionStore.getClosedTabDataForWindow;
  }
  return copies;
}

add_setup(async function () {
  await SpecialPowers.pushPrefEnv({ set: [
    ["whimsy.feature.adult-history", true],
    [WhimsyAdultHistory.PREF, true],
    ["whimsy.feature.command-bar-recent-tabs", true],
  ] });
  WhimsyRecentTabs.init();
  WhimsyAdultHistory._addTestHashForTesting(WhimsyAdultHistory._md5ForTesting("example.net"));
  forgetAll();
  registerCleanupFunction(() => {
    WhimsyAdultHistory._resetForTesting();
    startClean();
  });
});

add_task(async function test_same_tabs_same_order() {
  startClean();
  Assert.deepEqual(readClosedTabs(window), [], "Nothing closed yet");
  await closeTab(await openTab(page("before")));
  const grouped = [await openTab(page("group-1")), await openTab(page("group-2"))];
  const group = gBrowser.addTabGroup(grouped, { label: "read", insertBefore: grouped[0] });
  await TabStateFlusher.flushWindow(window);
  const removed = BrowserTestUtils.waitForEvent(group, "TabGroupRemoved");
  await gBrowser.removeTabGroup(group);
  await removed;
  await closeTab(await openTab(page("after")));

  const copied = SessionStore.getClosedTabDataForWindow(window);
  const read = readClosedTabs(window);
  info(urlsOf(copied).join(" "));
  Assert.greaterOrEqual(copied.length, 2, "The closed tabs are there");
  Assert.deepEqual(read.map(t => t.closedId), copied.map(t => t.closedId), "The same tabs in the same order");
  Assert.deepEqual(urlsOf(read), urlsOf(copied), "...with the same pages");

  const count = SessionStore.getClosedTabCountForWindow(window);
  read.length = 0;
  is(SessionStore.getClosedTabCountForWindow(window), count, "The list is the reader's own: emptying it closes nothing");
  forgetAll();
});

// The merge with closed groups, wherever the group falls among the tabs.
add_task(function test_order_with_groups() {
  const state = SessionStore.getInternalObjectState(window);
  const { _closedTabs: tabs, closedGroups: groups } = state;
  const tab = (closedId, closedAt) => ({ closedId, closedAt, state: { entries: [] } });
  const cases = [
    [[], []],
    [[9, 5, 1], []],
    [[], [7, 3]],
    [[9, 5, 1], [10]],
    [[9, 5, 1], [6]],
    [[9, 5, 1], [5]],
    [[9, 5, 1], [0]],
    [[9, 5, 1], [10, 6, 6, 0]],
  ];
  try {
    for (const [tabTimes, groupTimes] of cases) {
      state._closedTabs = tabTimes.map((t, i) => tab(i + 1, t));
      state.closedGroups = groupTimes.map((t, i) => ({
        id: `g${i}`, closedAt: t, tabs: [tab(100 + i * 10, t), tab(101 + i * 10, t)],
      }));
      const want = SessionStore.getClosedTabDataForWindow(window).map(t => t.closedId);
      Assert.deepEqual(readClosedTabs(window).map(t => t.closedId), want,
        `Tabs closed at [${tabTimes}] and groups at [${groupTimes}]`);
    }
  } finally {
    state._closedTabs = tabs;
    state.closedGroups = groups;
  }
});

add_task(async function test_closing_a_tab_copies_nothing() {
  startClean();
  const plain = await openTab(page("plain"));
  const mixed = await openTab(page("adult", "example.net"));
  BrowserTestUtils.startLoadingURIString(mixed.linkedBrowser, page("later"));
  await BrowserTestUtils.browserLoaded(mixed.linkedBrowser, false, page("later"));
  await TabStateFlusher.flush(mixed.linkedBrowser);
  const adults = [await openTab(page("adult-1", "example.net")), await openTab(page("adult-2", "example.net"))];
  const last = await openTab(page("last"));

  const copies = await copiesDuring(async () => {
    for (const tab of [plain, mixed, ...adults, last]) {
      await closeTab(tab);
    }
    await TestUtils.waitForCondition(
      () => !urlsOf(readClosedTabs(window)).some(u => u.includes("example.net")),
      "Every tab with an adult page anywhere in its history is forgotten"
    );
  });
  is(copies, 0, "The check read the closed tabs without copying them");
  Assert.deepEqual(urlsOf(readClosedTabs(window)), [page("last"), page("plain")], "Only the plain tabs stay");
  forgetAll();
});

// Several at once: forgetting one while reading must not skip its neighbor.
add_task(async function test_neighbors_are_all_forgotten() {
  startClean();
  await SpecialPowers.pushPrefEnv({ set: [[WhimsyAdultHistory.PREF, false]] });
  for (const tag of ["a", "b", "c"]) {
    await closeTab(await openTab(page(tag, "example.net")));
  }
  await closeTab(await openTab(page("kept")));
  is(readClosedTabs(window).length, 4, "With the switch off, all four stay");
  await SpecialPowers.popPrefEnv();
  WhimsyAdultHistory.scrubClosedTabs();
  Assert.deepEqual(urlsOf(readClosedTabs(window)), [page("kept")], "One check forgets all three");
  forgetAll();
});

// A page found clean isn't looked up again each time another tab closes, but
// anything that could change the answer has it looked up again.
add_task(async function test_each_page_is_checked_once() {
  startClean();
  for (const tag of ["one", "two", "three"]) {
    await closeTab(await openTab(page(tag)));
  }
  WhimsyAdultHistory.scrubClosedTabs();
  const real = WhimsyAdultHistory._verdict;
  let asked = [];
  WhimsyAdultHistory._verdict = function (url) {
    asked.push(url);
    return real.call(this, url);
  };
  try {
    WhimsyAdultHistory.scrubClosedTabs();
    Assert.deepEqual(asked, [], "Nothing is looked up twice");

    const entry = readClosedTabs(window)[0].state.entries[0];
    const was = entry.url;
    entry.url = page("changed");
    WhimsyAdultHistory.scrubClosedTabs();
    Assert.deepEqual(asked, [page("changed")], "A page whose address changed is looked up again");
    entry.url = was;

    asked = [];
    WhimsyAdultHistory._verdict = url => (asked.push(url), null);
    WhimsyAdultHistory.scrubClosedTabs();
    WhimsyAdultHistory.scrubClosedTabs();
    Assert.deepEqual(asked, [was, was], "A lookup that failed is tried again next time");
  } finally {
    WhimsyAdultHistory._verdict = real;
  }

  await WhimsyAdultHistory.forgetLabelledPage(null, page("two"));
  WhimsyAdultHistory.scrubClosedTabs();
  Assert.deepEqual(urlsOf(readClosedTabs(window)), [page("three"), page("one")],
    "A page that labels itself after it was found clean is still forgotten");
  forgetAll();
});

add_task(async function test_command_bar_copies_nothing() {
  startClean();
  for (const tag of ["one", "two", "three"]) {
    await closeTab(await openTab(page(tag)));
  }
  const before = JSON.stringify(SessionStore.getClosedTabDataForWindow(window));
  const results = [];
  const copies = await copiesDuring(async () => {
    const context = { searchString: "", maxResults: 10, isPrivate: false };
    await WhimsyRecentTabs.provider.isActive(context);
    await WhimsyRecentTabs.provider.startQuery(context, (_, result) => results.push(result));
  });
  is(copies, 0, "The empty bar read the closed tabs without copying them");
  const ids = results.filter(r => r.payload.kind == "closed").map(r => r.payload.title);
  is(ids.length, 2, "It lists the last two closed tabs");
  is(JSON.stringify(SessionStore.getClosedTabDataForWindow(window)), before, "Reading changed nothing");
  forgetAll();
});

add_task(function test_windows_it_does_not_know() {
  Assert.throws(() => readClosedTabs({}), /not tracked/i, "Not a browser window: the same error as SessionStore's");
});
