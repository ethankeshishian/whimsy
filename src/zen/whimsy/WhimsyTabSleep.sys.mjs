/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// W32 Elaris E2: why a tab is asleep, how much memory that freed, and why
// a tab stays awake. Heavy Tabs reads it; anything that puts tabs to sleep
// feeds it.
//
// Feeding it (the one interface every sleep path uses):
//
//   await WhimsyTabSleep.willSleep(tabs, reason)
//     Call just before the tabs are discarded. Measures each tab's share of
//     its process now, while it still has one, and keeps the reason. The
//     record is kept when tabbrowser fires TabBrowserDiscarded for the tab;
//     a tab that doesn't sleep after all (a beforeunload kept it) is dropped
//     the next time anything asks.
//   WhimsyTabSleep.stage(tab, reason, bytes)
//     The same for one tab whose size the caller already knows (the
//     low-memory unloader has the process list in hand).
//
// Reasons: "memory" (Whimsy put it to sleep when memory ran low, E1),
// "you" (you put the tab, or its folder, to sleep), "space" (you put its
// space to sleep). Sleeping by hand already reports itself:
// gBrowser.explicitUnloadTabs is wrapped per window, and Zen's two space
// commands mark the calls they make.
//
// Reading it: sleptReason(tab), sleepingTabs(win), freedBytes(win), and
// awakeReason(tab), the list of things that keep a tab awake (E1's
// "always stays awake": the low-memory unloader asks the same question).
//
// Records last until the tab wakes up (TabBrowserInserted) or closes, and
// reset on restart: a tab restored asleep from the last session has none.

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  WhimsyAgentTasks: "resource:///modules/whimsy/WhimsyAgentTasks.sys.mjs",
  WhimsyEngineTabs: "resource:///modules/whimsy/WhimsyEngineTabs.sys.mjs",
  setTimeout: "resource://gre/modules/Timer.sys.mjs",
  clearTimeout: "resource://gre/modules/Timer.sys.mjs",
});

const FEATURE_PREF = "whimsy.feature.sleep-reasons";
export const SLEEP_REASONS = Object.freeze(["memory", "you", "space"]);
// Measuring must never hold a sleep up for long.
const MEASURE_TIMEOUT_MS = 1000;

// tab -> { reason, bytes, time }: tabs asleep, and why.
const records = new WeakMap();
// tab -> { reason, bytes }: about to sleep, waiting for TabBrowserDiscarded.
const staged = new WeakMap();
const windows = new WeakSet();

export const WhimsyTabSleep = {
  get enabled() {
    return Services.prefs.getBoolPref(FEATURE_PREF, true);
  },

  /**
   * Each tab's share of its content process's memory, in bytes (null for a
   * tab with no process in Gecko's list, such as a WebKit or Chromium tab).
   * Same-site tabs share a process, so it's an estimate.
   *
   * @returns {Promise<Map<Tab, number|null>>}
   */
  async measure(tabs) {
    const out = new Map(tabs.map(tab => [tab, null]));
    let info;
    try {
      info = await ChromeUtils.requestProcInfo();
    } catch (e) {
      return out;
    }
    const byWindowId = new Map();
    for (const tab of tabs) {
      const id = tab.linkedBrowser?.outerWindowID;
      if (id) {
        byWindowId.set(id, tab);
      }
    }
    for (const proc of [info, ...(info.children || [])]) {
      const ids = new Set((proc.windows || []).map(w => w.outerWindowId));
      const ours = [...ids].map(id => byWindowId.get(id)).filter(Boolean);
      if (!ours.length) {
        continue;
      }
      // Its share: the process's memory over every tab it holds, in any
      // window, not just the ones going to sleep.
      const share = (proc.memory || 0) / Math.max(ids.size, 1);
      for (const tab of ours) {
        out.set(tab, share);
      }
    }
    return out;
  },

  /** Keep a reason (and size) for a tab that's about to sleep. */
  stage(tab, reason, bytes = null) {
    if (!tab || !SLEEP_REASONS.includes(reason)) {
      return;
    }
    staged.set(tab, { reason, bytes: Number.isFinite(bytes) && bytes > 0 ? bytes : null });
  },

  /** Measure, then stage, tabs that are about to sleep. */
  async willSleep(tabs, reason) {
    const awake = [...(tabs || [])].filter(tab => tab?.linkedPanel && !tab.closing);
    if (!awake.length || !SLEEP_REASONS.includes(reason)) {
      return;
    }
    // Staged at once, sized when the measure comes back, so a tab that
    // sleeps before then still keeps its reason.
    for (const tab of awake) {
      this.stage(tab, reason);
    }
    let timer;
    const sizes = await Promise.race([
      this.measure(awake),
      new Promise(resolve => {
        timer = lazy.setTimeout(() => resolve(null), MEASURE_TIMEOUT_MS);
      }),
    ]);
    lazy.clearTimeout(timer);
    for (const [tab, bytes] of sizes ?? []) {
      const entry = staged.get(tab) ?? records.get(tab);
      if (entry && entry.reason == reason && entry.bytes == null && bytes > 0) {
        entry.bytes = bytes;
      }
    }
  },

  /** Why a sleeping tab is asleep: "memory", "you", "space", or null. */
  sleptReason(tab) {
    return this.record(tab)?.reason ?? null;
  },

  /** The tab's sleep record ({ reason, bytes, time }), or null. */
  record(tab) {
    if (!tab || tab.linkedPanel || tab.closing || !tab.isConnected) {
      return null;
    }
    return records.get(tab) ?? null;
  },

  /** Tabs in this window that went to sleep since launch, largest first. */
  sleepingTabs(win) {
    const tabs = (win.gBrowser?.tabs ?? []).filter(tab => this.record(tab));
    return tabs.sort((a, b) => (this.record(b).bytes ?? 0) - (this.record(a).bytes ?? 0));
  },

  /** What sleeping tabs in this window free, in bytes (an estimate). */
  freedBytes(win) {
    return this.sleepingTabs(win).reduce((sum, tab) => sum + (this.record(tab).bytes ?? 0), 0);
  },

  /**
   * Why an awake tab can't sleep, or null if it could (the tab you're on
   * has no reason: it's simply the one you're on).
   *
   * @returns {string|null} sound, call, screen, pip, essential, pinned,
   *   agent, routine, live-folder, or typing
   */
  awakeReason(tab) {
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
      const task = lazy.WhimsyAgentTasks.get(taskId);
      if (lazy.WhimsyAgentTasks.isActive(task)) {
        return task.kind == "routine" ? "routine" : "agent";
      }
    }
    if (tab.hasAttribute("zen-live-folder-item-id") || tab.group?.isLiveFolder) {
      return "live-folder";
    }
    if (tab._whimsyFormUndiscardable) {
      return "typing";
    }
    return null;
  },

  initWindow(win) {
    const { gBrowser } = win;
    if (!gBrowser || windows.has(win)) {
      return;
    }
    windows.add(win);
    const container = gBrowser.tabContainer;
    container.addEventListener("TabBrowserDiscarded", event => {
      const tab = event.target;
      const entry = staged.get(tab);
      staged.delete(tab);
      if (entry) {
        records.set(tab, { ...entry, time: Date.now() });
      } else {
        // Slept some other way: listed, with no reason or size.
        records.set(tab, { reason: null, bytes: null, time: Date.now() });
      }
    });
    container.addEventListener("TabBrowserInserted", event => {
      records.delete(event.target);
      staged.delete(event.target);
    });
    container.addEventListener("TabClose", event => {
      records.delete(event.target);
      staged.delete(event.target);
    });

    // Space commands: the tabs a space sleep unloads say so.
    let spaceDepth = 0;
    const workspaces = win.gZenWorkspaces;
    for (const name of ["unloadWorkspace", "unloadAllOtherWorkspaces"]) {
      const own = workspaces?.[name];
      if (typeof own != "function") {
        continue;
      }
      workspaces[name] = function (...args) {
        spaceDepth++;
        try {
          // Zen calls explicitUnloadTabs before its first await.
          return own.apply(this, args);
        } finally {
          spaceDepth--;
        }
      };
    }

    const self = this;
    const explicitUnloadTabs = gBrowser.explicitUnloadTabs;
    gBrowser.explicitUnloadTabs = function (tabs, ...rest) {
      if (!self.enabled) {
        return explicitUnloadTabs.call(this, tabs, ...rest);
      }
      const reason = spaceDepth > 0 ? "space" : "you";
      const list = [...(tabs || [])];
      // The measure starts now, while every tab still has its process.
      const measured = self.willSleep(list, reason).catch(e => console.error("Whimsy: tab sleep", e));
      return measured.then(() => explicitUnloadTabs.call(this, list, ...rest)).finally(() => {
        // A tab a beforeunload kept awake isn't asleep.
        for (const tab of list) {
          if (tab.linkedPanel) {
            staged.delete(tab);
          }
        }
      });
    };
  },
};
