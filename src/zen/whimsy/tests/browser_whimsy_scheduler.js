/* Any copyright is dedicated to the Public Domain.
   https://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

// W32 P5 (perf plan C1-C5, 4.1): one timer for Whimsy's background work.
// Covers: no timer with nothing scheduled; N periodic jobs sharing one
// wakeup (a job nearly due runs with the one that woke the timer, and the
// group stays together); a far-off job isn't pulled early; cancel, stale
// handles, wake, and a throwing job; maintenance jobs skipping their run on
// Battery Saver and Low Power Mode while background jobs keep running;
// pmset parsing; the archive sweep as one maintenance job per window, gone
// when the window closes; memory pressure putting the least recently used
// tab to sleep, never the selected, pinned, Essential, or recent one; and one
// owner per tab: Gecko's TabUnloader never unloads pinned tabs, Essentials,
// or the tabs Whimsy keeps awake, and while the memory watcher calls it the
// scheduler discards nothing, so one pressure event unloads at most one tab;
// and the memory response Whimsy ships (W33) unloads tabs and sends
// low-memory, which Firefox's own default outside Nightly did neither of.

const { Scheduler, WhimsyScheduler, parsePmset } = ChromeUtils.importESModule(
  "resource:///modules/whimsy/WhimsyScheduler.sys.mjs"
);
const { WhimsyBatterySaver } = ChromeUtils.importESModule(
  "resource:///modules/whimsy/WhimsyBatterySaver.sys.mjs"
);
const { TabUnloader } = ChromeUtils.importESModule(
  "moz-src:///browser/components/tabbrowser/TabUnloader.sys.mjs"
);

// Two tasks load nine pages in fresh content processes, which take
// seconds each to start on a busy machine.
requestLongerTimeout(2);

const MINUTE = 60 * 1000;

// A scheduler on a fake clock and a fake timer; idle callbacks run at once.
function makeScheduler() {
  const env = { clock: 0, saver: false };
  const timer = {
    delay: null,
    callback: null,
    arms: 0,
    arm(delay, callback) {
      this.delay = delay;
      this.callback = callback;
      this.arms++;
    },
    cancel() {
      this.delay = null;
      this.callback = null;
    },
  };
  const scheduler = new Scheduler({
    now: () => env.clock,
    timer,
    idle: fn => fn(),
    saverActive: () => env.saver,
  });
  scheduler.setLowPowerForTesting(false);
  env.timer = timer;
  env.scheduler = scheduler;
  // Moves the clock to `to` and fires the timer, as nsITimer would.
  env.fireAt = to => {
    env.clock = to;
    const callback = timer.callback;
    ok(callback, `the timer is armed at ${to}`);
    timer.callback = null;
    timer.delay = null;
    callback();
  };
  env.job = id => scheduler.stats().jobs.find(j => j.id == id);
  return env;
}

add_task(async function test_one_wakeup_for_many_jobs() {
  const env = makeScheduler();
  const { scheduler, timer } = env;
  ok(!scheduler.stats().armed, "Nothing scheduled: no timer");
  is(timer.arms, 0, "and it was never armed");

  const runs = [];
  scheduler.schedule("a", { every: MINUTE, run: () => runs.push("a") });
  env.clock = 3000;
  scheduler.schedule("b", { every: MINUTE, run: () => runs.push("b") });
  env.clock = 5000;
  scheduler.schedule("c", { every: MINUTE, run: () => runs.push("c") });
  is(timer.arms, 1, "Three jobs, one timer armed once");
  is(timer.delay, MINUTE, "for the earliest deadline");
  is(scheduler.stats().jobs.length, 3, "three jobs listed");

  env.fireAt(MINUTE);
  Assert.deepEqual(runs.sort(), ["a", "b", "c"], "the jobs a few seconds from due ran with the first");
  is(scheduler.stats().wakeups, 1, "one wakeup");
  is(timer.delay, MINUTE, "the next one is a minute later, for all three");

  runs.length = 0;
  env.fireAt(2 * MINUTE);
  Assert.deepEqual(runs.sort(), ["a", "b", "c"], "they stay together");
  is(scheduler.stats().wakeups, 2, "still one wakeup a minute");
  for (const id of ["a", "b", "c"]) {
    is(env.job(id).runs, 2, `${id} ran on its cadence`);
  }

  // Half a minute off: too far to pull early.
  runs.length = 0;
  scheduler.schedule("late", { every: MINUTE, delay: MINUTE / 2, run: () => runs.push("late") });
  is(timer.delay, MINUTE / 2, "the timer moves up to the new earliest deadline");
  env.fireAt(2.5 * MINUTE);
  Assert.deepEqual(runs, ["late"], "only the job that was due ran");
  is(env.job("a").runs, 2, "a job half a period away waits for its own time");
  runs.length = 0;
  env.fireAt(3 * MINUTE);
  Assert.deepEqual(runs.sort(), ["a", "b", "c"], "the group ran at its time");
  is(env.job("late").runs, 1, "and the late job, half a period off, waits for its own");

  for (const id of ["a", "b", "c", "late"]) {
    scheduler.cancel(id);
  }
  ok(!scheduler.stats().armed, "Everything cancelled: no timer");
  is(timer.callback, null, "the timer was cancelled");
});

add_task(async function test_cancel_wake_and_errors() {
  const env = makeScheduler();
  const { scheduler, timer } = env;
  let runs = 0;
  const first = scheduler.schedule("x", { every: MINUTE, run: () => runs++ });
  const second = scheduler.schedule("x", { every: MINUTE, run: () => (runs += 10) });
  first.cancel();
  ok(scheduler.has("x"), "A stale handle doesn't cancel the job that replaced it");
  scheduler.wake("x");
  is(timer.delay, 0, "wake runs the job at the next turn");
  env.fireAt(0);
  is(runs, 10, "the replacement ran, once");
  is(timer.delay, MINUTE, "and keeps its cadence");
  second.cancel();
  ok(!scheduler.has("x"), "its own handle cancels it");
  ok(!scheduler.stats().armed, "no timer left");

  let good = 0;
  scheduler.schedule("bad", {
    every: MINUTE,
    run: () => {
      throw new Error("expected test error");
    },
  });
  scheduler.schedule("good", { every: MINUTE, run: () => good++ });
  env.fireAt(MINUTE);
  is(good, 1, "A job that throws doesn't stop the others");
  ok(scheduler.has("bad"), "and stays scheduled");
  scheduler.cancel("bad");
  scheduler.cancel("good");

  let once = 0;
  scheduler.schedule("once", { delay: 1000, run: () => once++ });
  env.fireAt(env.clock + 1000);
  is(once, 1, "A job with no period runs once");
  ok(!scheduler.has("once"), "and is gone");
  ok(!scheduler.stats().armed, "with no timer left");

  Assert.throws(() => scheduler.schedule("nope", { every: MINUTE }), /bad job/, "A job needs a run function");
  Assert.throws(
    () => scheduler.schedule("nope", { every: MINUTE, priority: "user", run() {} }),
    /bad job/,
    "and a known priority"
  );
});

add_task(async function test_maintenance_pauses() {
  const env = makeScheduler();
  const { scheduler } = env;
  let sweeps = 0;
  let polls = 0;
  const period = 5 * MINUTE;
  scheduler.schedule("sweep", { every: period, priority: "maintenance", run: () => sweeps++ });
  scheduler.schedule("poll", { every: period, run: () => polls++ });

  env.saver = true;
  env.fireAt(period);
  is(polls, 1, "Battery Saver: background jobs keep running");
  await TestUtils.waitForCondition(() => env.job("sweep").skipped == 1, "Battery Saver: maintenance skips its run");
  is(sweeps, 0, "the sweep didn't run");

  env.saver = false;
  scheduler.setLowPowerForTesting(true);
  env.fireAt(2 * period);
  is(polls, 2, "Low Power Mode: background jobs keep running");
  await TestUtils.waitForCondition(() => env.job("sweep").skipped == 2, "Low Power Mode: maintenance skips its run");
  is(sweeps, 0, "the sweep still didn't run");

  scheduler.setLowPowerForTesting(false);
  env.fireAt(3 * period);
  await TestUtils.waitForCondition(() => sweeps == 1, "Neither on: the sweep runs");
  is(env.job("sweep").runs, 1, "counted as a run");
  is(polls, 3, "the poll ran every time");
  scheduler.cancel("sweep");
  scheduler.cancel("poll");
});

add_task(async function test_pmset_and_battery_saver() {
  ok(parsePmset(" standby              1\n lowpowermode         1\n hibernatemode        3\n"), "lowpowermode 1 is on");
  ok(!parsePmset(" lowpowermode         0\n"), "lowpowermode 0 is off");
  ok(parsePmset(" powermode            1\n"), "powermode 1 is low power");
  ok(!parsePmset(" powermode            2\n"), "powermode 2 is high power");
  ok(!parsePmset(" hibernatemode        1\n"), "other settings don't count");
  ok(!parsePmset(""), "no output, off");
  ok(!parsePmset(null), "no output at all, off");

  // The browser's scheduler reads Whimsy's Battery Saver.
  ok(!WhimsyScheduler.saverActive(), "Battery Saver off at the start");
  WhimsyBatterySaver.activate({ reason: "test" });
  registerCleanupFunction(() => WhimsyBatterySaver.resetBatteryForTesting());
  ok(WhimsyScheduler.saverActive(), "Battery Saver on pauses maintenance");
  WhimsyScheduler.setLowPowerForTesting(false);
  ok(await WhimsyScheduler.maintenancePaused(), "maintenancePaused says so");
  WhimsyBatterySaver.resetBatteryForTesting();
  ok(!(await WhimsyScheduler.maintenancePaused()), "Off again: maintenance runs");
  WhimsyScheduler.setLowPowerForTesting(true);
  ok(await WhimsyScheduler.maintenancePaused(), "Low Power Mode pauses maintenance");
  WhimsyScheduler.setLowPowerForTesting(null);
});

add_task(async function test_archive_sweep_is_one_job_per_window() {
  const sweeps = () =>
    WhimsyScheduler.stats().jobs.filter(job => job.id.startsWith("archive-sweep:"));
  const before = sweeps();
  ok(before.length >= 1, "The window's archive sweep is on the scheduler");
  ok(before.every(job => job.priority == "maintenance"), "as a maintenance job");
  ok(before.every(job => job.every == 5 * MINUTE), "every five minutes, as before");
  ok(WhimsyScheduler.stats().armed, "and one timer is armed for it");

  const win = await BrowserTestUtils.openNewBrowserWindow();
  await TestUtils.waitForCondition(() => sweeps().length == before.length + 1, "A new window adds its sweep");
  await BrowserTestUtils.closeWindow(win);
  await TestUtils.waitForCondition(() => sweeps().length == before.length, "Closing the window removes it");
});

add_task(async function test_awake_reasons() {
  // The rules used when WhimsyTabSleep isn't loaded.
  const rules = new Scheduler();
  rules._tabSleep = () => null;
  const fakeTab = (props = {}, attrs = {}) => ({
    linkedPanel: "panel",
    selected: false,
    soundPlaying: false,
    pinned: false,
    linkedBrowser: null,
    getAttribute: name => (name in attrs ? attrs[name] : null),
    hasAttribute: name => name in attrs,
    ...props,
  });
  is(rules.awakeReason(fakeTab()), null, "A plain background tab may sleep");
  is(rules.awakeReason(fakeTab({ soundPlaying: true })), "sound", "Sound keeps it awake");
  is(rules.awakeReason(fakeTab({}, { sharing: "screen" })), "screen", "so does sharing the screen");
  is(rules.awakeReason(fakeTab({}, { sharing: "camera" })), "call", "and a call");
  is(rules.awakeReason(fakeTab({}, { pictureinpicture: "true" })), "pip", "and picture-in-picture");
  is(rules.awakeReason(fakeTab({}, { "zen-essential": "true" })), "essential", "and Essentials");
  is(rules.awakeReason(fakeTab({ pinned: true })), "pinned", "and pinned tabs");
  is(
    rules.awakeReason(fakeTab({}, { "zen-live-folder-item-id": "x" })),
    "live-folder",
    "and live folder items"
  );
  is(rules.awakeReason(fakeTab({ _whimsyFormUndiscardable: true })), "typing", "and typing");
  is(
    rules.awakeReason(fakeTab({}, { "whimsy-agent-task": "no-such-task" })),
    null,
    "A finished or unknown agent task doesn't"
  );
});

add_task(async function test_tab_unloader_and_scheduler_agree() {
  await SpecialPowers.pushPrefEnv({
    set: [
      ["browser.tabs.min_inactive_duration_before_unload", 0],
      ["browser.tabs.unloadOnLowMemory", true],
      ["browser.lowMemoryResponseMask", 3],
      ["whimsy.perf.discard-on-pressure", true],
    ],
  });
  const open = async url => {
    const tab = BrowserTestUtils.addTab(gBrowser, url);
    await BrowserTestUtils.browserLoaded(tab.linkedBrowser);
    return tab;
  };
  const plain = await open("https://example.com/?unloader-plain");
  const pinned = await open("https://example.org/?unloader-pinned");
  const essential = await open("https://example.net/?unloader-essential");
  const typing = await open("https://example.com/?unloader-typing");
  gBrowser.pinTab(pinned);
  gZenPinnedTabManager.addToEssentials(essential);
  typing._whimsyFormUndiscardable = true;
  const front = await BrowserTestUtils.openNewForegroundTab(gBrowser, "https://example.org/?unloader-front");
  registerCleanupFunction(() => {
    delete typing._whimsyFormUndiscardable;
    if (essential.isConnected && essential.hasAttribute("zen-essential")) {
      gZenPinnedTabManager.removeEssentials(essential);
    }
    for (const tab of [pinned, essential]) {
      if (tab.isConnected && tab.pinned) {
        gBrowser.unpinTab(tab);
      }
    }
    // Every tab the task opened, and any Zen opened for it when the
    // Essential or the selected tab went away.
    return whimsyCloseExtraTabs();
  });
  ok(essential.hasAttribute("zen-essential"), "The Essential is an Essential");

  // The plain tab is older than any other tab that may unload (the
  // window's first tab was used when the test began), but newer than the
  // pinned, Essential, and typing tabs, so TabUnloader has to pass over them.
  const now = Date.now();
  essential.updateLastAccessed(now - 8 * 60 * MINUTE);
  pinned.updateLastAccessed(now - 7 * 60 * MINUTE);
  typing.updateLastAccessed(now - 6 * 60 * MINUTE);
  plain.updateLastAccessed(now - 5 * 60 * MINUTE);

  const discardable = async which => {
    const sorted = await TabUnloader.getSortedTabs(null);
    const entry = sorted.find(t => t.tab == which);
    return !!entry && TabUnloader.isDiscardable(entry);
  };
  for (const [tab, what, expected] of [
    [plain, "a plain background tab", true],
    [pinned, "a pinned tab", false],
    [essential, "an Essential", false],
    [typing, "a tab being typed in", false],
    [front, "the selected tab", false],
  ]) {
    is(await discardable(tab), expected, `TabUnloader: ${what} ${expected ? "may" : "may never"} unload`);
    is(WhimsyScheduler.mayDiscard(tab), expected, `the scheduler agrees about ${what}`);
  }

  // The default memory response calls TabUnloader, which owns every tab.
  ok(WhimsyScheduler.tabUnloaderActive, "The memory watcher calls TabUnloader by default");
  ok(WhimsyScheduler.tabUnloaderOwns(plain), "so it owns the plain tab");
  ok(WhimsyScheduler.tabUnloaderOwns(essential), "and every other tab");
  WhimsyScheduler._lastDiscard = null;
  is(WhimsyScheduler.discardCandidate(), null, "The scheduler has no tab of its own to discard");

  // One pressure event: TabUnloader unloads one tab, then the low-memory
  // signal that follows finds nothing more for the scheduler.
  const discarded = BrowserTestUtils.waitForEvent(plain, "TabBrowserDiscarded");
  ok(await TabUnloader.unloadLeastRecentlyUsedTab(null), "TabUnloader unloads a tab");
  await discarded;
  ok(!plain.linkedPanel, "the plain tab, though newer than the rest");
  is(await WhimsyScheduler.onMemoryPressure("low-memory"), null, "The scheduler doesn't discard a second tab");
  ok(pinned.linkedPanel, "The pinned tab stays awake");
  ok(essential.linkedPanel, "the Essential stays awake");
  ok(typing.linkedPanel, "and so does the tab being typed in");

  // With tab unloading off in the response mask, the scheduler owns them.
  await SpecialPowers.pushPrefEnv({ set: [["browser.lowMemoryResponseMask", 2]] });
  ok(!WhimsyScheduler.tabUnloaderActive, "Tab unloading off in the memory response");
  ok(!WhimsyScheduler.tabUnloaderOwns(typing), "the scheduler owns the tabs");
  await SpecialPowers.popPrefEnv();

  WhimsyScheduler._lastDiscard = null;
  await SpecialPowers.popPrefEnv();
});

add_task(async function test_memory_pressure_discards_lru() {
  // The memory response sends low-memory without calling TabUnloader, so
  // the scheduler owns the tabs.
  await SpecialPowers.pushPrefEnv({
    set: [
      ["browser.tabs.min_inactive_duration_before_unload", 0],
      ["browser.tabs.unloadOnLowMemory", true],
      ["browser.lowMemoryResponseMask", 2],
      ["whimsy.perf.discard-on-pressure", true],
    ],
  });
  const open = async url => {
    const tab = BrowserTestUtils.addTab(gBrowser, url);
    await BrowserTestUtils.browserLoaded(tab.linkedBrowser);
    return tab;
  };
  const oldest = await open("https://example.com/");
  const older = await open("https://example.org/");
  const pinned = await open("https://example.net/");
  gBrowser.pinTab(pinned);
  registerCleanupFunction(() => {
    if (pinned.isConnected && pinned.pinned) {
      gBrowser.unpinTab(pinned);
    }
    return whimsyCloseExtraTabs();
  });
  const now = Date.now();
  pinned.updateLastAccessed(now - 3 * 60 * MINUTE);
  oldest.updateLastAccessed(now - 2 * 60 * MINUTE);
  older.updateLastAccessed(now - 60 * MINUTE);
  ok(oldest.linkedPanel && older.linkedPanel && pinned.linkedPanel, "All three tabs are awake");

  WhimsyScheduler._lastDiscard = null;
  is(await WhimsyScheduler.onMemoryPressure("heap-minimize"), null, "Minimizing memory puts nothing to sleep");
  ok(oldest.linkedPanel, "the oldest tab is still awake");

  is(WhimsyScheduler.discardCandidate(), oldest, "The least recently used tab that may sleep is next");
  const discarded = BrowserTestUtils.waitForEvent(oldest, "TabBrowserDiscarded");
  is(await WhimsyScheduler.onMemoryPressure("low-memory"), oldest, "Low memory puts it to sleep");
  await discarded;
  ok(!oldest.linkedPanel, "it's asleep");
  ok(pinned.linkedPanel, "the pinned tab, older still, stays awake");
  ok(older.linkedPanel, "one tab per low-memory signal");

  is(
    await WhimsyScheduler.onMemoryPressure("low-memory-ongoing"),
    null,
    "Another signal a moment later waits"
  );
  ok(older.linkedPanel, "so the next tab stays awake");

  // A tab used recently stays awake.
  await SpecialPowers.pushPrefEnv({ set: [["browser.tabs.min_inactive_duration_before_unload", 10 * 60 * MINUTE]] });
  WhimsyScheduler._lastDiscard = null;
  is(WhimsyScheduler.discardCandidate(), null, "Nothing unused for long enough");
  is(await WhimsyScheduler.onMemoryPressure("low-memory-ongoing"), null, "so nothing sleeps");
  await SpecialPowers.popPrefEnv();

  // The switch off: nothing sleeps.
  await SpecialPowers.pushPrefEnv({ set: [["whimsy.perf.discard-on-pressure", false]] });
  WhimsyScheduler._lastDiscard = null;
  is(await WhimsyScheduler.onMemoryPressure("low-memory"), null, "With the switch off nothing sleeps");
  ok(older.linkedPanel, "the older tab is still awake");
  await SpecialPowers.popPrefEnv();

  // The selected tab never sleeps.
  await BrowserTestUtils.switchTab(gBrowser, older);
  WhimsyScheduler._lastDiscard = null;
  ok(!WhimsyScheduler.mayDiscard(older), "The tab you're on may not sleep");
  ok(!WhimsyScheduler.mayDiscard(pinned), "nor a pinned tab");
  ok(!WhimsyScheduler.mayDiscard(oldest), "nor one already asleep");

  WhimsyScheduler._lastDiscard = null;
  await SpecialPowers.popPrefEnv();
});

add_task(async function test_shipped_memory_response() {
  // W33: Firefox ships browser.lowMemoryResponseMask 0 outside Nightly, so
  // macOS memory pressure unloaded nothing and sent no low-memory. Whimsy
  // ships 3. Leave the mask as shipped; the test profile turns
  // unloadOnLowMemory off, so turn that back on (its shipped value on macOS).
  is(
    Services.prefs.getDefaultBranch("").getIntPref("browser.lowMemoryResponseMask", -1),
    3,
    "Whimsy ships the memory response with tab unloading and low-memory"
  );
  ok(!Services.prefs.prefHasUserValue("browser.lowMemoryResponseMask"), "and the test runs with that value");
  await SpecialPowers.pushPrefEnv({
    set: [
      ["browser.tabs.min_inactive_duration_before_unload", 0],
      ["browser.tabs.unloadOnLowMemory", true],
      ["whimsy.perf.discard-on-pressure", true],
    ],
  });
  ok(WhimsyScheduler.tabUnloaderActive, "The memory watcher calls TabUnloader as shipped");

  const open = async url => {
    const tab = BrowserTestUtils.addTab(gBrowser, url);
    await BrowserTestUtils.browserLoaded(tab.linkedBrowser);
    return tab;
  };
  const plain = await open("https://example.com/?shipped-plain");
  const pinned = await open("https://example.org/?shipped-pinned");
  const essential = await open("https://example.net/?shipped-essential");
  const typing = await open("https://example.com/?shipped-typing");
  gBrowser.pinTab(pinned);
  gZenPinnedTabManager.addToEssentials(essential);
  typing._whimsyFormUndiscardable = true;
  const front = await BrowserTestUtils.openNewForegroundTab(gBrowser, "https://example.org/?shipped-front");
  registerCleanupFunction(() => {
    delete typing._whimsyFormUndiscardable;
    if (essential.isConnected && essential.hasAttribute("zen-essential")) {
      gZenPinnedTabManager.removeEssentials(essential);
    }
    for (const tab of [pinned, essential]) {
      if (tab.isConnected && tab.pinned) {
        gBrowser.unpinTab(tab);
      }
    }
    return whimsyCloseExtraTabs();
  });
  // Every exempt tab is older than the plain one, so only the exemptions
  // keep them awake.
  const now = Date.now();
  for (const tab of gBrowser.tabs) {
    if (![plain, pinned, essential, typing, front].includes(tab)) {
      tab.updateLastAccessed(now - MINUTE);
    }
  }
  essential.updateLastAccessed(now - 8 * 60 * MINUTE);
  pinned.updateLastAccessed(now - 7 * 60 * MINUTE);
  typing.updateLastAccessed(now - 6 * 60 * MINUTE);
  plain.updateLastAccessed(now - 5 * 60 * MINUTE);

  // Under pressure the watcher calls TabUnloader's unloadTabAsync (mask bit
  // 1), as here; it puts the idle background tab to sleep.
  const discarded = BrowserTestUtils.waitForEvent(plain, "TabBrowserDiscarded");
  await TabUnloader.unloadTabAsync(0);
  await discarded;
  ok(!plain.linkedPanel, "Memory pressure puts the idle background tab to sleep");
  ok(pinned.linkedPanel, "not the pinned tab");
  ok(essential.linkedPanel, "nor the Essential");
  ok(typing.linkedPanel, "nor the tab being typed in");
  ok(front.linkedPanel, "nor the selected tab");

  // When TabUnloader finds nothing, the watcher sends low-memory (mask bit
  // 2), which the rest of the browser frees memory on. The scheduler leaves
  // every tab to TabUnloader.
  const watcher = Cc["@mozilla.org/xpcom/memory-watcher;1"].getService(Ci.nsIAvailableMemoryWatcherBase);
  const lowMemory = TestUtils.topicObserved("memory-pressure", (subject, data) => data == "low-memory");
  watcher.onUnloadAttemptCompleted(Cr.NS_ERROR_NOT_AVAILABLE);
  await lowMemory;
  ok(true, "Nothing to unload sends low-memory");
  WhimsyScheduler._lastDiscard = null;
  is(await WhimsyScheduler.onMemoryPressure("low-memory"), null, "and the scheduler discards nothing more");
  ok(pinned.linkedPanel && essential.linkedPanel && typing.linkedPanel, "The exempt tabs stay awake");

  WhimsyScheduler._lastDiscard = null;
  await SpecialPowers.popPrefEnv();
});

add_task(async function test_stats_are_machine_readable() {
  const stats = WhimsyScheduler.stats();
  is(typeof stats.wakeups, "number", "wakeups is a count");
  is(typeof stats.discards, "number", "discards is a count");
  ok(Array.isArray(stats.jobs), "jobs is a list");
  for (const job of stats.jobs) {
    ok(typeof job.id == "string" && typeof job.runs == "number", `${job.id} has an id and a run count`);
  }
  ok(!stats.instrumented, "Run timing is off unless whimsy.perf.instrument is on");
  JSON.stringify(stats);
  ok(true, "and it serialises");
});
