/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// W32 perf (plan C1-C5, 4.1): one queue for Whimsy's background work.
//
// Features used to run their own setInterval or nsITimer each (meeting
// notes, connectors, next meeting, routines, page watch, the archive sweep
// per window, local servers per folder), so N features woke the browser N
// times. Here every periodic job shares one one-shot timer armed at the
// earliest deadline, and a job that is nearly due runs with the one that
// woke the timer (up to a tenth of its period early, at most 15 s; a
// quarter, at most 1 min, for maintenance). Jobs that ran together stay
// together, so after the first round N jobs cost about one wakeup.
//
//   const handle = WhimsyScheduler.schedule(id, {
//     every,                    // ms between runs
//     delay = every,            // ms until the first run
//     priority = "background",  // or "maintenance"
//     run,                      // () => void | Promise
//   });
//   handle.cancel();            // or WhimsyScheduler.cancel(id)
//   WhimsyScheduler.wake(id);   // run it at the next turn instead
//
// A job runs on the same cadence as the interval it replaced; nothing backs
// off (owner, 2026-11-26). "maintenance" jobs (the archive sweep) skip their
// run while Battery Saver is on or the Mac is in Low Power Mode, and run
// from an idle callback; "background" jobs always run.
//
// Memory pressure (owner, 2026-11-26): Gecko, WebKit, and Chromium tabs
// sleep under memory pressure (discardBrowser frees an engine tab's view),
// never the ones WhimsyTabSleep's awakeReason keeps awake (Essentials, pinned
// tabs, calls, sound, picture-in-picture, agent and routine tabs, live
// folder items, typing). One discarder owns each tab:
// - Gecko's TabUnloader, whenever the memory watcher calls it (bit 1 of
//   browser.lowMemoryResponseMask, which Whimsy sets to 3 in whimsy.yaml;
//   Firefox's own default is 0 outside Nightly, which turned the whole
//   response off): it ranks every tab, engine tabs included, by memory, and
//   asks keepsAwake() (whimsy-TabUnloader-sys-mjs.patch). The watcher only
//   sends low-memory (bit 2) after TabUnloader found nothing to unload, so
//   here every tab is TabUnloader's and this module discards none.
// - This module, when bit 1 is off and bit 2 on (mask 2):
//   on low-memory it discards the least recently used tab that may sleep,
//   one per few seconds, under the same rules plus Firefox's (the selected
//   tab, private tabs, undiscardable tabs, and tabs used in the last
//   browser.tabs.min_inactive_duration_before_unload ms).
//
// Dev-only instrumentation, no UI: WhimsyScheduler.stats() from the browser
// console or Marionette lists the jobs, wakeups, and discards; with
// whimsy.perf.instrument on it also times each run.

import { AppConstants } from "resource://gre/modules/AppConstants.sys.mjs";

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  PrivateBrowsingUtils: "resource://gre/modules/PrivateBrowsingUtils.sys.mjs",
  Subprocess: "resource://gre/modules/Subprocess.sys.mjs",
  WhimsyAgentTasks: "resource:///modules/whimsy/WhimsyAgentTasks.sys.mjs",
  WhimsyBatterySaver: "resource:///modules/whimsy/WhimsyBatterySaver.sys.mjs",
  WhimsyEngineTabs: "resource:///modules/whimsy/WhimsyEngineTabs.sys.mjs",
});

export const PRIORITIES = Object.freeze(["background", "maintenance"]);
const INSTRUMENT_PREF = "whimsy.perf.instrument";
const DISCARD_PREF = "whimsy.perf.discard-on-pressure";
const FIREFOX_DISCARD_PREF = "browser.tabs.unloadOnLowMemory";
const MIN_INACTIVE_PREF = "browser.tabs.min_inactive_duration_before_unload";
// macOS's memory watcher: bit 1 calls TabUnloader, bit 2 sends low-memory.
// Read as set (whimsy.yaml ships 3); the fallback is Firefox's own default
// outside Nightly, only used if the pref were missing.
const RESPONSE_MASK_PREF = "browser.lowMemoryResponseMask";
const RESPONSE_MASK_DEFAULT = 0;
const RESPONSE_TAB_UNLOAD = 1;
const MIN_INACTIVE_DEFAULT_MS = 10 * 60 * 1000;
// One discard per this long, however often low-memory repeats.
const DISCARD_GAP_MS = 5000;
const LOW_POWER_CACHE_MS = 5 * 60 * 1000;
const MAINTENANCE_IDLE_TIMEOUT_MS = 60 * 1000;
// The sleep module (W32 Elaris E2), used only once something has loaded it
// (Cu.isESModuleLoaded), so a build without it never imports it.
const TAB_SLEEP_URL = "resource:///modules/whimsy/WhimsyTabSleep.sys.mjs";

/** pmset -g output -> whether Low Power Mode is on. */
export function parsePmset(text) {
  const match = /^\s*(lowpowermode|powermode)\s+(\d+)/m.exec(String(text ?? ""));
  // powermode (some Macs): 0 automatic, 1 low power, 2 high power.
  return !!match && Number(match[2]) == 1;
}

function earlyMs(job) {
  if (!job.every) {
    return 0;
  }
  return job.priority == "maintenance"
    ? Math.min(job.every / 4, 60 * 1000)
    : Math.min(job.every / 10, 15 * 1000);
}

function defaultTimer() {
  const timer = Cc["@mozilla.org/timer;1"].createInstance(Ci.nsITimer);
  return {
    arm(delay, callback) {
      timer.cancel();
      timer.initWithCallback(callback, Math.max(0, Math.round(delay)), Ci.nsITimer.TYPE_ONE_SHOT);
    },
    cancel() {
      timer.cancel();
    },
  };
}

function defaultIdle(fn) {
  ChromeUtils.idleDispatch(fn, { timeout: MAINTENANCE_IDLE_TIMEOUT_MS });
}

/**
 * The queue. WhimsyScheduler is the one the browser uses; tests make their
 * own with a fake clock, timer, and idle callback.
 */
export class Scheduler {
  constructor({ now = () => Date.now(), timer = null, idle = defaultIdle, saverActive = null, lowPower = null } = {}) {
    this._now = now;
    this._timerImpl = timer;
    this._idle = idle;
    this._saverActive = saverActive;
    this._lowPowerFn = lowPower;
    this._jobs = new Map();
    // When the timer is armed to fire, or null.
    this._armedFor = null;
    this._wakeups = 0;
    this._lowPowerTest = null;
    this._lowPowerCache = { value: false, at: -Infinity, pending: null };
  }

  get _timer() {
    this._timerImpl ??= defaultTimer();
    return this._timerImpl;
  }

  get instrumented() {
    return Services.prefs.getBoolPref(INSTRUMENT_PREF, false);
  }

  /**
   * Runs `run` every `every` ms, first after `delay` (default `every`).
   * Scheduling an id again replaces it.
   *
   * @returns {{ id: string, cancel: () => void }}
   */
  schedule(id, { every = 0, delay = every, priority = "background", run } = {}) {
    if (typeof run != "function" || !PRIORITIES.includes(priority)) {
      throw new Error(`WhimsyScheduler: bad job ${id}`);
    }
    this._ensureObservers();
    const job = {
      id,
      every: Math.max(0, Number(every) || 0),
      priority,
      run,
      due: this._now() + Math.max(0, Number(delay) || 0),
      runs: 0,
      skipped: 0,
      lastRun: null,
      lastMs: null,
      totalMs: 0,
    };
    this._jobs.set(id, job);
    this._arm();
    return {
      id,
      cancel: () => {
        // A stale handle never cancels the job that replaced it.
        if (this._jobs.get(id) === job) {
          this.cancel(id);
        }
      },
    };
  }

  cancel(id) {
    if (this._jobs.delete(id)) {
      this._arm();
    }
  }

  has(id) {
    return this._jobs.has(id);
  }

  /** Runs a job at the next turn instead of at its deadline. */
  wake(id) {
    const job = this._jobs.get(id);
    if (job) {
      job.due = this._now();
      this._arm();
    }
  }

  _arm() {
    let next = Infinity;
    for (const job of this._jobs.values()) {
      next = Math.min(next, job.due);
    }
    if (next == Infinity) {
      if (this._armedFor != null) {
        this._timer.cancel();
        this._armedFor = null;
      }
      return;
    }
    if (this._armedFor === next) {
      return;
    }
    this._armedFor = next;
    this._timer.arm(next - this._now(), () => this._fire());
  }

  _fire() {
    this._armedFor = null;
    this._wakeups++;
    const now = this._now();
    const ready = [...this._jobs.values()].filter(job => job.due - earlyMs(job) <= now);
    for (const job of ready) {
      if (this._jobs.get(job.id) !== job) {
        // Cancelled or replaced by a job that ran before it.
        continue;
      }
      if (job.every) {
        job.due = now + job.every;
      } else {
        this._jobs.delete(job.id);
      }
      if (job.priority == "maintenance") {
        this._runMaintenance(job);
      } else {
        this._run(job);
      }
    }
    this._arm();
  }

  async _runMaintenance(job) {
    let paused = false;
    try {
      paused = await this.maintenancePaused();
    } catch (e) {
      console.error("WhimsyScheduler: pause check", e);
    }
    if (paused) {
      job.skipped++;
      return;
    }
    this._idle(() => {
      if (this._jobs.get(job.id) === job || !job.every) {
        this._run(job);
      }
    });
  }

  _run(job) {
    job.runs++;
    job.lastRun = this._now();
    const timed = this.instrumented;
    const start = timed ? Cu.now() : 0;
    const done = () => {
      if (timed) {
        job.lastMs = Cu.now() - start;
        job.totalMs += job.lastMs;
      }
    };
    let result;
    try {
      result = job.run();
    } catch (e) {
      console.error(`WhimsyScheduler: ${job.id}`, e);
      done();
      return;
    }
    if (result && typeof result.then == "function") {
      result.then(done, e => {
        done();
        console.error(`WhimsyScheduler: ${job.id}`, e);
      });
    } else {
      done();
    }
  }

  // ---- pausing maintenance ---------------------------------------------------

  /** Whether maintenance jobs skip their runs: Battery Saver or Low Power Mode. */
  async maintenancePaused() {
    if (this.saverActive()) {
      return true;
    }
    return this.isLowPower();
  }

  saverActive() {
    if (this._saverActive) {
      return !!this._saverActive();
    }
    try {
      return !!lazy.WhimsyBatterySaver.active;
    } catch (e) {
      return false;
    }
  }

  /** macOS Low Power Mode, read from pmset at most every 5 minutes. */
  async isLowPower() {
    if (this._lowPowerTest != null) {
      return this._lowPowerTest;
    }
    if (this._lowPowerFn) {
      return !!(await this._lowPowerFn());
    }
    if (AppConstants.platform != "macosx") {
      return false;
    }
    const cache = this._lowPowerCache;
    if (this._now() - cache.at < LOW_POWER_CACHE_MS) {
      return cache.value;
    }
    cache.pending ??= this._readPmset()
      .then(value => {
        cache.value = value;
        cache.at = this._now();
        return value;
      })
      .finally(() => {
        cache.pending = null;
      });
    return cache.pending;
  }

  async _readPmset() {
    try {
      const proc = await lazy.Subprocess.call({ command: "/usr/bin/pmset", arguments: ["-g"] });
      let out = "";
      let chunk;
      while ((chunk = await proc.stdout.readString())) {
        out += chunk;
      }
      await proc.wait();
      return parsePmset(out);
    } catch (e) {
      return false;
    }
  }

  /** Tests: true or false stands in for Low Power Mode; null reads it again. */
  setLowPowerForTesting(value) {
    this._lowPowerTest = value == null ? null : !!value;
  }

  // ---- memory pressure ------------------------------------------------------

  _ensureObservers() {
    if (this._observing || this !== WhimsyScheduler) {
      return;
    }
    this._observing = true;
    Services.obs.addObserver(this, "memory-pressure");
  }

  observe(subject, topic, data) {
    if (topic == "memory-pressure") {
      this.onMemoryPressure(data).catch(e => console.error("WhimsyScheduler: memory pressure", e));
    }
  }

  get discardEnabled() {
    return Services.prefs.getBoolPref(FIREFOX_DISCARD_PREF, true) && Services.prefs.getBoolPref(DISCARD_PREF, true);
  }

  /** Whether the memory watcher calls Gecko's TabUnloader on pressure. */
  get tabUnloaderActive() {
    if (!Services.prefs.getBoolPref(FIREFOX_DISCARD_PREF, true)) {
      return false;
    }
    if (AppConstants.platform != "macosx") {
      return true;
    }
    return !!(Services.prefs.getIntPref(RESPONSE_MASK_PREF, RESPONSE_MASK_DEFAULT) & RESPONSE_TAB_UNLOAD);
  }

  /**
   * Whether TabUnloader, not this module, puts this tab to sleep under
   * memory pressure. It sees every tab this module does (Zen's
   * allStoredTabs), engine tabs included, so while it's active it owns all.
   */
  tabUnloaderOwns(tab) {
    return !!tab && this.tabUnloaderActive;
  }

  /**
   * low-memory and low-memory-ongoing put one tab to sleep (heap-minimize,
   * about:memory's button, doesn't).
   *
   * @returns {Promise<Tab|null>} the tab discarded
   */
  async onMemoryPressure(data) {
    if (data != "low-memory" && data != "low-memory-ongoing") {
      return null;
    }
    if (!this.discardEnabled || this._discarding) {
      return null;
    }
    const now = this._now();
    if (this._lastDiscard != null && now - this._lastDiscard < DISCARD_GAP_MS) {
      return null;
    }
    const tab = this.discardCandidate();
    if (!tab) {
      return null;
    }
    this._discarding = true;
    this._lastDiscard = now;
    try {
      return (await this.discard(tab, "memory")) ? tab : null;
    } finally {
      this._discarding = false;
    }
  }

  /** The tab low memory would put to sleep: the least recently used that may. */
  discardCandidate(now = Date.now()) {
    const minInactive = Services.prefs.getIntPref(MIN_INACTIVE_PREF, MIN_INACTIVE_DEFAULT_MS);
    let best = null;
    for (const win of Services.wm.getEnumerator("navigator:browser")) {
      if (win.closed || !win.gBrowser) {
        continue;
      }
      const tabs = win.gZenWorkspaces?.allStoredTabs ?? win.gBrowser.tabs;
      for (const tab of tabs) {
        if (this.tabUnloaderOwns(tab) || !this.mayDiscard(tab) || now - (tab.lastAccessed || 0) < minInactive) {
          continue;
        }
        if (!best || tab.lastAccessed < best.lastAccessed) {
          best = tab;
        }
      }
    }
    return best;
  }

  /** Whether low memory may put this tab to sleep. */
  mayDiscard(tab) {
    if (!tab?.linkedPanel || tab.selected || tab.closing || !tab.isConnected) {
      return false;
    }
    const browser = tab.linkedBrowser;
    if (!browser?.isConnected || tab.undiscardable || tab.zenModeActive) {
      return false;
    }
    if (tab.hasAttribute("pending") || tab.hasAttribute("busy")) {
      return false;
    }
    try {
      if (lazy.PrivateBrowsingUtils.isBrowserPrivate(browser)) {
        return false;
      }
    } catch (e) {
      return false;
    }
    return this.awakeReason(tab) == null;
  }

  _tabSleep() {
    try {
      if (Cu.isESModuleLoaded(TAB_SLEEP_URL)) {
        return ChromeUtils.importESModule(TAB_SLEEP_URL).WhimsyTabSleep ?? null;
      }
    } catch (e) {
      // Not in this build.
    }
    return null;
  }

  /**
   * What keeps a tab awake, or null. WhimsyTabSleep's answer when that
   * module is loaded; otherwise the same rules, kept in step with it.
   */
  awakeReason(tab) {
    const sleep = this._tabSleep();
    if (sleep?.awakeReason) {
      return sleep.awakeReason(tab);
    }
    if (!tab || !tab.linkedPanel || tab.selected) {
      return null;
    }
    let engine = null;
    try {
      engine = lazy.WhimsyEngineTabs.unloaderActivity(tab);
    } catch (e) {
      // Not an engine tab.
    }
    if (tab.soundPlaying || engine?.audio) {
      return "sound";
    }
    const sharing = tab.getAttribute("sharing");
    if (sharing == "screen") {
      return "screen";
    }
    let peers = false;
    try {
      peers = !!tab.linkedBrowser?.browsingContext?.currentWindowGlobal?.hasActivePeerConnections();
    } catch (e) {
      // No window global yet.
    }
    if (sharing == "camera" || sharing == "microphone" || peers || engine?.capture) {
      return "call";
    }
    if (tab.hasAttribute("pictureinpicture")) {
      return "pip";
    }
    if (tab.hasAttribute("zen-essential")) {
      return "essential";
    }
    if (tab.pinned) {
      return "pinned";
    }
    const taskId = tab.getAttribute("whimsy-agent-task");
    if (taskId) {
      try {
        const task = lazy.WhimsyAgentTasks.get(taskId);
        if (lazy.WhimsyAgentTasks.isActive(task)) {
          return task.kind == "routine" ? "routine" : "agent";
        }
      } catch (e) {
        // No task list.
      }
    }
    if (tab.hasAttribute("zen-live-folder-item-id") || tab.group?.isLiveFolder) {
      return "live-folder";
    }
    if (tab._whimsyFormUndiscardable) {
      return "typing";
    }
    return null;
  }

  /**
   * Whether Whimsy keeps this tab awake; what Gecko's TabUnloader asks
   * (whimsy-TabUnloader-sys-mjs.patch). Never throws.
   */
  keepsAwake(tab) {
    try {
      return this.awakeReason(tab) != null;
    } catch (e) {
      console.error("WhimsyScheduler: awakeReason", e);
      return false;
    }
  }

  /** Puts one tab to sleep, telling WhimsyTabSleep why when it's there. */
  async discard(tab, reason = "memory") {
    const sleep = this._tabSleep();
    if (sleep?.willSleep) {
      try {
        await sleep.willSleep([tab], reason);
      } catch (e) {
        console.error("WhimsyScheduler: willSleep", e);
      }
    }
    // Things may have changed while it measured.
    if (!this.mayDiscard(tab)) {
      return false;
    }
    const gBrowser = tab.ownerDocument?.defaultView?.gBrowser;
    try {
      gBrowser?.discardBrowser(tab);
    } catch (e) {
      console.error("WhimsyScheduler: discard", e);
    }
    // discardBrowser is synchronous; a tab it kept (a beforeunload, a
    // private tab) still has its panel.
    const done = !tab.linkedPanel;
    if (done) {
      this._discards = (this._discards ?? 0) + 1;
    }
    return done;
  }

  // ---- instrumentation ------------------------------------------------------

  /** Dev-only, machine-readable: the jobs, wakeups, and discards. */
  stats() {
    const now = this._now();
    return {
      wakeups: this._wakeups,
      armed: this._armedFor != null,
      armedIn: this._armedFor == null ? null : this._armedFor - now,
      discards: this._discards ?? 0,
      instrumented: this.instrumented,
      jobs: [...this._jobs.values()].map(job => ({
        id: job.id,
        priority: job.priority,
        every: job.every,
        dueIn: job.due - now,
        runs: job.runs,
        skipped: job.skipped,
        lastRun: job.lastRun,
        lastMs: job.lastMs,
        totalMs: job.totalMs,
      })),
    };
  }
}

export const WhimsyScheduler = new Scheduler();
