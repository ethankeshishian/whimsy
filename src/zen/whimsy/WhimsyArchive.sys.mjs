/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// batch8: tab lifecycle — the shared archive store.
//
// Auto-archive, manual archive, snooze and "closing a tree branch archives
// it" all need the same thing: a durable, searchable list of "tabs that
// left a space, with enough state to recreate them." SessionStore already
// keeps this as the window's closed-tab list (undoCloseTab, the API behind
// Cmd+Shift+T); this module is a *view* over it, adding only a reason
// ("idle"/"manual"/"tree"/"snooze") and a group id for restoring a batch
// together, both stashed in the tab's own SessionStore custom value so they
// ride along in the closed tab's `extData` without a second store.
//
// Arc archives unpinned, silent, unselected tabs after 12 hours of disuse
// (adjustable); the appeal is that a space always looks the way you left
// it without manual cleanup, and nothing is truly lost — the archive is one
// click away. Arc's Archive view is a searchable, by-day list of everything
// that left a space, one click restoring it where it was.

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  SessionStore: "moz-src:///browser/components/sessionstore/SessionStore.sys.mjs",
  WhimsyUndo: "resource:///modules/whimsy/WhimsyUndo.sys.mjs",
  JSONFile: "resource://gre/modules/JSONFile.sys.mjs",
  SessionHistory: "resource://gre/modules/sessionstore/SessionHistory.sys.mjs",
  TabStateCache: "moz-src:///browser/components/sessionstore/TabStateCache.sys.mjs",
  PrivateBrowsingUtils: "resource://gre/modules/PrivateBrowsingUtils.sys.mjs",
  WhimsyLibrarySection: "resource:///modules/whimsy/WhimsyLibrarySection.sys.mjs",
  WhimsySnooze: "resource:///modules/whimsy/WhimsySnooze.sys.mjs",
  WhimsyFormProtection: "resource:///modules/whimsy/WhimsyFormProtection.sys.mjs",
  WhimsyScheduler: "resource:///modules/whimsy/WhimsyScheduler.sys.mjs",
});
ChromeUtils.defineLazyGetter(lazy, "l10n", () => new Localization(["browser/whimsy.ftl"], true));

// Private tabs (WhimsyPrivate) are never archived, like tabs in an Arc
// Incognito window: the idle sweep leaves them alone, and an explicit
// archive (fire button, closing a tree branch) just closes them, since
// SessionStore keeps private tabs out of the closed-tab list it's built on.
const PRIVATE_TAB_ATTR = "whimsy-private";

const SWEEP_FEATURE_PREF = "whimsy.feature.auto-archive-tabs";
const VIEW_FEATURE_PREF = "whimsy.feature.archive-view";
const IDLE_PREF = "whimsy.tabs.archive.idle-after";
const MINI_IDLE_PREF = "whimsy.mini.archive-after";
const MINI_IDLE_MS = {
  "6h": 6 * 3600 * 1000,
  "12h": 12 * 3600 * 1000,
  "24h": 24 * 3600 * 1000,
  never: Infinity,
};
const SWEEP_INTERVAL_MS = 5 * 60 * 1000;

// Custom tab values (SessionStore.setCustomTabValue): they're collected
// into the closed tab's `extData` by TabState, so they survive the close
// without any bookkeeping of our own.
export const REASON_KEY = "whimsy-archive-reason";
export const GROUP_KEY = "whimsy-archive-group";
// wave6: ties a stored entry to SessionStore's closed copy of the same tab.
export const ID_KEY = "whimsy-archive-id";

const STORE_FILENAME = "whimsy-archive.json";
// Closing or reopening one tab adds a line here instead of writing every
// archived tab again: {of, entry} or {of, gone: id}. The whole store is
// written, and this file deleted, whenever entries are forgotten, and once the
// lines pass a quarter of the store. `of` names the whole store the line adds
// to, so a line that outlives it (a crash before the delete) never brings a
// forgotten tab back.
const CHANGES_FILENAME = "whimsy-archive-changes.jsonl";
const MIN_FOLD = 200;
// Arc keeps the Archive until Clear Archive; this cap only stops a runaway
// file. Each entry keeps the tab's last few history steps, like a closed tab.
const MAX_ENTRIES = 5000;
const MAX_HISTORY = 10;
// Zen's window sync closes the same tab (same id) in every window.
const SYNC_DEDUPE_MS = 5000;
export const CHANGED_TOPIC = "whimsy-archive-changed";

const IDLE_MS = {
  "12h": 12 * 3600 * 1000,
  "24h": 24 * 3600 * 1000,
  "7d": 7 * 24 * 3600 * 1000,
  "30d": 30 * 24 * 3600 * 1000,
  never: Infinity,
};

export const WhimsyArchive = {
  get sweepEnabled() {
    return Services.prefs.getBoolPref(SWEEP_FEATURE_PREF, true);
  },

  get viewEnabled() {
    return Services.prefs.getBoolPref(VIEW_FEATURE_PREF, true);
  },

  idleThresholdMs() {
    const choice = Services.prefs.getStringPref(IDLE_PREF, "12h");
    return IDLE_MS[choice] ?? IDLE_MS["12h"];
  },

  initWindow(win) {
    this.initPurgeObservers();
    if (this.sweepEnabled) {
      this.initSweep(win);
    }
    if (this.viewEnabled) {
      this.initArchiveAction(win);
      this.initStore(win);
    }
  },

  // --- wave6: the durable store ---

  get store() {
    if (!this._store) {
      let failed = false;
      const store = new lazy.JSONFile({
        path: PathUtils.join(PathUtils.profileDir, STORE_FILENAME),
        dataPostProcessor: data => (data && Array.isArray(data.entries) ? data : { version: 1, entries: [] }),
        saveFailureHandler: ex => {
          failed = true;
          console.error("Whimsy: saving the archive", ex);
        },
      });
      store.ensureDataReady();
      this._lines = [];
      this._writes = Promise.resolve();
      this._changes = this.readChanges(store.data);
      this._unsaved = false;
      // Kept here too: at shutdown the store lets go of its data while lines
      // may still be waiting for their turn.
      this._of = store.data.of;
      this._whole = store.data.entries.length;
      const saveWhole = store._save.bind(store);
      // In turn with the added lines, so none is written between the two
      // steps and lost. What the whole store holds needs no line of its own.
      store._save = () => this.inTurn(async () => {
        const { data } = store;
        failed = false;
        const waiting = this._lines;
        this._lines = [];
        this._whole = data.entries.length;
        data.of = Services.uuid.generateUUID().toString().slice(1, -1);
        await saveWhole();
        this._unsaved = failed;
        if (failed) {
          data.of = this._of;
          // They aren't on disk after all, so they still need their lines,
          // except a tab forgotten in the meantime: that one never gets there.
          const kept = new Set(data.entries.map(e => e.id));
          this._lines = [...waiting.filter(c => c.gone || kept.has(c.entry.id)), ...this._lines];
          this.writeLines().catch(() => {});
          return;
        }
        this._of = data.of;
        await IOUtils.remove(this.changesPath, { ignoreAbsent: true });
        this._changes = 0;
      });
      IOUtils.profileBeforeChange.addBlocker("Whimsy: archive changes", () => this.writeLines());
      this._store = store;
    }
    return this._store;
  },

  get changesPath() {
    return PathUtils.join(PathUtils.profileDir, CHANGES_FILENAME);
  },

  inTurn(task) {
    const result = this._writes.then(task);
    this._writes = result.catch(e => console.error("Whimsy: archive write", e));
    return result;
  },

  // Applies the added lines to `data`; returns how many there were.
  // Synchronous, like the store's own first read.
  readChanges(data) {
    let text = "";
    try {
      const file = Cc["@mozilla.org/file/local;1"].createInstance(Ci.nsIFile);
      file.initWithPath(this.changesPath);
      if (!file.exists()) {
        return 0;
      }
      text = Cu.readUTF8File(file);
    } catch (e) {
      console.error("Whimsy: archive changes", e);
      return 0;
    }
    const added = new Map();
    const gone = new Set();
    let count = 0;
    for (const line of text.split("\n")) {
      if (!line) {
        continue;
      }
      count++;
      try {
        const change = JSON.parse(line);
        if (change.of != data.of) {
          continue;
        }
        if (change.gone) {
          gone.add(change.gone);
        } else if (change.entry?.id) {
          added.set(change.entry.id, change.entry);
        }
      } catch (e) {
        // Cut short when the Mac lost power: only that tab is missing.
      }
    }
    if (count) {
      // Newest first, as recordClose keeps them.
      data.entries = [...[...added.values()].reverse(), ...data.entries.filter(e => !added.has(e.id))]
        .filter(e => !gone.has(e.id))
        .slice(0, MAX_ENTRIES);
    }
    return count;
  },

  // One closed or reopened tab. Tabs closed together share one write.
  addChange(change) {
    const { store } = this;
    this._lines.push(change);
    if (this._unsaved) {
      store.saveSoon();
    } else if (this._lines.length == 1) {
      this.writeLines().catch(() => store.saveSoon());
    }
    Services.obs.notifyObservers(null, CHANGED_TOPIC);
  },

  writeLines() {
    return this.inTurn(async () => {
      if (!this._lines.length) {
        return;
      }
      const changes = this._lines;
      const lines = changes.map(change => JSON.stringify({ of: this._of, ...change }));
      this._lines = [];
      try {
        // A line break on both sides: one cut short can't spoil the next.
        await IOUtils.writeUTF8(this.changesPath, `\n${lines.join("\n")}\n`, { mode: "appendOrCreate" });
      } catch (e) {
        this._lines = [...changes, ...this._lines];
        throw e;
      }
      this._changes += lines.length;
      if (this._changes > Math.max(MIN_FOLD, this._whole / 4)) {
        this._store.saveSoon();
      }
    });
  },

  get storedEntries() {
    return this.store.data.entries;
  },

  changed() {
    this.store.saveSoon();
    Services.obs.notifyObservers(null, CHANGED_TOPIC);
  },

  initStore(win) {
    // Capturing on the window runs before SessionStore's own TabClose
    // listener (capturing on the tab container), so the archive id set
    // here rides along into SessionStore's closed-tab copy.
    const onClose = event => {
      // A tab moving to another window, or one its closer asked SessionStore
      // not to keep, isn't leaving.
      if (event.detail?.adoptedBy || event.detail?.skipSessionStore) {
        return;
      }
      try {
        this.recordClose(win, event.target);
      } catch (e) {
        console.error("Whimsy: archive record", e);
      }
    };
    // A tab coming back by any route (Cmd+Shift+T, Firefox's Recently
    // Closed menu, the Archive) leaves the Archive.
    const onRestoring = event => {
      try {
        const id = lazy.SessionStore.getCustomTabValue(event.target, ID_KEY);
        if (id) {
          lazy.SessionStore.deleteCustomTabValue(event.target, ID_KEY);
          this.removeStored(id);
        }
      } catch (e) {
        console.error("Whimsy: archive restore tracking", e);
      }
    };
    win.addEventListener("TabClose", onClose, true);
    win.addEventListener("SSTabRestoring", onRestoring);
    win.addEventListener(
      "unload",
      () => {
        win.removeEventListener("TabClose", onClose, true);
        win.removeEventListener("SSTabRestoring", onRestoring);
      },
      { once: true }
    );
  },

  // SessionStore copies a closing tab's history from its cache, which the
  // parent fills in asynchronously after a navigation. A tab closed right
  // after its page loaded can still have an empty cache, so SessionStore
  // and the Archive would both lose it. Collect it now, the way SessionStore
  // does, into that cache (this runs before SessionStore's own TabClose).
  ensureHistoryCollected(tab) {
    const browser = tab.linkedBrowser;
    const sh = browser?.browsingContext?.sessionHistory;
    if (!sh?.count) {
      return;
    }
    try {
      const cached = JSON.parse(lazy.SessionStore.getTabState(tab));
      if (cached.entries?.length) {
        return;
      }
      const history = lazy.SessionHistory.collectFromParent(browser.currentURI?.spec, true, sh);
      if (history?.entries?.length) {
        lazy.TabStateCache.update(browser.permanentKey, { history });
      }
    } catch (e) {
      console.error("Whimsy: archive history", e);
    }
  },

  // What SessionStore itself would keep (no private, empty or Glance tabs),
  // trimmed to what restoring needs: no form data or session storage.
  recordClose(win, tab) {
    if (
      !this.viewEnabled ||
      win._whimsyMiniMovedTabs?.has(tab) ||
      lazy.PrivateBrowsingUtils.isWindowPrivate(win) ||
      tab.hasAttribute(PRIVATE_TAB_ATTR) ||
      tab.hasAttribute("zen-empty-tab") ||
      tab.hasAttribute("zen-glance-tab") ||
      // wave9/mini: a site's popup (a sign-in popup closing itself) is not
      // a tab you closed; Zen's session manager skips popups too.
      (!win._whimsyQuickWindow && !win.toolbar.visible)
    ) {
      return null;
    }
    const now = Date.now();
    if (tab.id && this.storedEntries.some(e => e.tabId == tab.id && now - e.closedAt < SYNC_DEDUPE_MS)) {
      return null;
    }
    this.ensureHistoryCollected(tab);
    const id = `a${now.toString(36)}${Math.random().toString(36).slice(2, 8)}`;
    lazy.SessionStore.setCustomTabValue(tab, ID_KEY, id);
    const full = JSON.parse(lazy.SessionStore.getTabState(tab));
    if (full.isPrivate) {
      return null;
    }
    const entries = (full.entries ?? []).filter(e => e?.url);
    if (!entries.length || entries.every(e => /^about:(blank|newtab|home)$/.test(e.url))) {
      return null;
    }
    const index = Math.min(Math.max(full.index || entries.length, 1), entries.length);
    const start = Math.max(0, index - MAX_HISTORY);
    const kept = entries.slice(start, start + MAX_HISTORY);
    const state = {
      entries: kept,
      index: index - start,
      userContextId: full.userContextId || 0,
      extData: full.extData ?? {},
    };
    if (full.zenWorkspace) {
      state.zenWorkspace = full.zenWorkspace;
    }
    let image = win.gBrowser.getIcon(tab) || "";
    if (image.startsWith("data:") && image.length > 4096) {
      image = "";
    }
    const active = kept[state.index - 1] ?? kept.at(-1);
    const entry = {
      id,
      tabId: tab.id || "",
      title: tab.label || active?.title || active?.url || "",
      url: active?.url || "",
      image,
      closedAt: now,
      reason: win._whimsyQuickWindow ? "mini" : state.extData[REASON_KEY] || "closed",
      groupId: state.extData[GROUP_KEY] || null,
      zenWorkspace: full.zenWorkspace || tab.getAttribute("zen-workspace-id") || "",
      state,
    };
    const list = this.storedEntries;
    list.unshift(entry);
    if (list.length > MAX_ENTRIES) {
      list.length = MAX_ENTRIES;
    }
    this.addChange({ entry });
    return entry;
  },

  removeStored(id) {
    const list = this.storedEntries;
    const i = list.findIndex(e => e.id == id);
    if (i < 0) {
      return null;
    }
    const [entry] = list.splice(i, 1);
    this.addChange({ gone: id });
    return entry;
  },

  // SessionStore's own closed copy of a stored entry, while it has one.
  findClosed(id) {
    for (const win of Services.wm.getEnumerator("navigator:browser")) {
      let data = [];
      try {
        data = lazy.SessionStore.getClosedTabDataForWindow(win) || [];
      } catch (e) {
        continue;
      }
      const found = data.find(d => d.state?.extData?.[ID_KEY] == id);
      if (found) {
        return { win, closedId: found.closedId };
      }
    }
    return null;
  },

  // W32 perf (C3): every window's sweep is one maintenance job on the
  // scheduler's shared timer; it waits while Battery Saver or Low Power
  // Mode is on (owner, 2026-11-26).
  initSweep(win) {
    this._sweeps = (this._sweeps ?? 0) + 1;
    const job = lazy.WhimsyScheduler.schedule(`archive-sweep:${this._sweeps}`, {
      every: SWEEP_INTERVAL_MS,
      priority: "maintenance",
      run: () => {
        try {
          this.sweepTick(win);
        } catch (e) {
          console.error("Whimsy: archive sweep", e);
        }
      },
    });
    win.addEventListener("unload", () => job.cancel(), { once: true });
  },

  sweepTick(win) {
    if (win.closed || !this.sweepEnabled) {
      return;
    }
    if (win._whimsyQuickWindow) {
      this.sweepMiniWindow(win);
    } else {
      this.sweepWindow(win);
    }
  },

  sweepMiniWindow(win) {
    const choice = Services.prefs.getStringPref(MINI_IDLE_PREF, "6h");
    const threshold = MINI_IDLE_MS[choice] ?? MINI_IDLE_MS["6h"];
    const now = Date.now();
    if (
      !Number.isFinite(threshold) ||
      win.document.hasFocus() ||
      !Number.isFinite(win._whimsyMiniLastActive) ||
      now - win._whimsyMiniLastActive < threshold
    ) {
      return;
    }
    const tabs = [...win.gBrowser.tabs];
    if (tabs.some(tab => this.isSweepExempt(tab, { includeSelected: false }))) {
      return;
    }
    this.archiveTabs(win, tabs, { reason: "mini", groupId: `mini-${now}` });
    if (!win.closed) {
      win.close();
    }
  },

  // Tabs that stay out of the sweep no matter how long they've sat: pinned,
  // Essentials, playing or showing picture-in-picture, the selected tab,
  // and anything in a split view.
  isSweepExempt(tab, { includeSelected = true } = {}) {
    return (
      (includeSelected && tab.selected) ||
      tab.hasAttribute(PRIVATE_TAB_ATTR) ||
      tab.pinned ||
      tab.hasAttribute("zen-essential") ||
      tab.soundPlaying ||
      tab.pictureinpicture ||
      tab.closing ||
      tab.hasAttribute("zen-glance-tab") ||
      tab.hasAttribute("zen-empty-tab") ||
      !!tab.group?.hasAttribute("split-view-group") ||
      lazy.WhimsyFormProtection.isFormProtected(tab)
    );
  },

  sweepWindow(win) {
    if (!this.sweepEnabled || win._whimsyQuickWindow) {
      return;
    }
    const threshold = this.idleThresholdMs();
    if (!Number.isFinite(threshold)) {
      return; // "Never"
    }
    const now = Date.now();
    const idle = [];
    for (const tab of win.gBrowser.tabs) {
      if (this.isSweepExempt(tab)) {
        continue;
      }
      if (now - (tab.lastAccessed || 0) >= threshold) {
        idle.push(tab);
      }
    }
    if (idle.length) {
      this.archiveTabs(win, idle, { reason: "idle", groupId: `idle-${now}` });
    }
  },

  // Tags each tab with the reason (and group, for a batch that should
  // restore or undo together) before closing it, so the tagging survives
  // into SessionStore's closed-tab data without a second store. Suppresses
  // WhimsyUndo's generic close-tracking (it would otherwise also push a
  // plain "close" entry for the same tabs) and pushes its own
  // reason-labeled one instead.
  archiveTabs(win, tabs, { reason, groupId = null } = {}) {
    tabs = tabs.filter(tab => tab && tab.isConnected && !tab.closing);
    const privateTabs = tabs.filter(tab => tab.hasAttribute(PRIVATE_TAB_ATTR));
    if (privateTabs.length) {
      tabs = tabs.filter(tab => !privateTabs.includes(tab));
      // Suppressed, so tree tabs' removeTab wrapper doesn't route these
      // straight back here.
      lazy.WhimsyUndo.runSuppressed(() => win.gBrowser.removeTabs(privateTabs, { animate: false }));
    }
    if (!tabs.length) {
      return;
    }
    for (const tab of tabs) {
      try {
        lazy.SessionStore.setCustomTabValue(tab, REASON_KEY, reason);
        if (groupId) {
          lazy.SessionStore.setCustomTabValue(tab, GROUP_KEY, groupId);
        }
      } catch (e) {
        console.error("Whimsy: archive tag", e);
      }
    }
    const selected = win.gBrowser.selectedTab;
    const count = tabs.length;
    lazy.WhimsyUndo.runSuppressed(() => {
      if (count > 1) {
        win.gBrowser.removeTabs(tabs, { animate: false });
      } else {
        win.gBrowser.removeTab(tabs[0], { animate: false });
      }
    });
    if (selected && selected.isConnected && !selected.closing && !tabs.includes(selected)) {
      win.gBrowser.selectedTab = selected;
    }
    // wave7/small: the idle sweep happens on its own, so it says so in a
    // toast with Undo (Arc does), which brings back exactly the swept tabs
    // (by their batch), even after other tabs were closed since.
    if (reason == "idle" && groupId) {
      lazy.WhimsyUndo.showToast(
        win,
        "whimsy-archive-swept-toast",
        {
          type: `archive:${reason}`,
          undo: () => this.undoGroup(win, groupId, count),
          redo: null,
        },
        { count }
      );
      return;
    }
    // W10-06 (user, 2026-10-31): archiving a tab yourself shows no toast.
    // Cmd+Z and Edit → Undo Archive Tab still bring it back.
    lazy.WhimsyUndo.push(win, {
      type: `archive:${reason}`,
      undo: () => this.undoLastArchive(win, count),
      redo: null, // the original tab objects are gone; nothing sane to redo.
    });
    // wave7/teach: lets Teach once explain the first auto-archive.
    Services.obs.notifyObservers(win, "whimsy-tabs-archived", reason);
  },

  // wave7/small: restores every tab archived in one batch (the sweep's
  // groupId) into its space, without changing the selected tab. Falls back
  // to the last `count` closed tabs if the batch can't be found. Returns
  // the restored tabs.
  undoGroup(win, groupId, count) {
    const batch = this.listEntries(win).filter(e => e.groupId == groupId);
    if (!batch.length) {
      this.undoLastArchive(win, count);
      return [];
    }
    const selected = win.gBrowser.selectedTab;
    const restored = [];
    // Oldest first, so the tabs come back in the order they had.
    for (const entry of batch.reverse()) {
      const tab = this.restore(win, entry.closedId, { select: false });
      if (tab) {
        restored.push(tab);
      }
    }
    if (selected?.isConnected && !selected.closing) {
      win.gBrowser.selectedTab = selected;
    }
    return restored;
  },

  // Cmd+Shift+T-style: the most recently closed tabs are always index 0,
  // so restoring `count` of them in a row un-archives the whole batch, the
  // same trick Firefox's own "Undo Close Tabs" menu item uses.
  undoLastArchive(win, count) {
    for (let i = 0; i < count; i++) {
      try {
        lazy.SessionStore.undoCloseTab(win, 0, win);
      } catch (e) {
        break; // Someone else's close got in the way; stop rather than guess.
      }
    }
  },

  // Archived tabs, newest first, optionally filtered by title/URL: the
  // durable store (every window, like Arc's one Archive), plus any of this
  // window's SessionStore closed tabs from before the store existed.
  listEntries(win, { query = "" } = {}) {
    const q = query.trim().toLowerCase();
    const matches = e =>
      !q || e.title.toLowerCase().includes(q) || e.url.toLowerCase().includes(q);
    const entries = this.viewEnabled
      ? this.storedEntries.map(e => ({
          closedId: e.id,
          title: e.title,
          url: e.url,
          image: e.image || "",
          reason: e.reason || "closed",
          groupId: e.groupId || null,
          closedAt: e.closedAt,
          zenWorkspace: e.zenWorkspace || "",
        }))
      : [];
    let raw = [];
    try {
      raw = lazy.SessionStore.getClosedTabDataForWindow(win) || [];
    } catch (e) {
      // An untracked window (closing, or not a browser window).
    }
    for (const data of raw) {
      const state = data.state;
      if (this.viewEnabled && state.extData?.[ID_KEY]) {
        continue; // Listed from the store.
      }
      const active = state.entries?.[(state.index || state.entries.length) - 1] || state.entries?.at(-1);
      entries.push({
        closedId: data.closedId,
        title: active?.title || data.title || active?.url || "",
        url: active?.url || "",
        image: data.image || "",
        reason: state.extData?.[REASON_KEY] || "closed",
        groupId: state.extData?.[GROUP_KEY] || null,
        closedAt: data.closedAt || Date.now(),
        zenWorkspace: state.zenWorkspace || "",
      });
    }
    return entries.filter(matches).sort((a, b) => b.closedAt - a.closedAt);
  },

  // Restores one archived tab by its closedId (stable, unlike an index) and
  // forces it back into the space it left, in case the restore's own
  // placement landed it in whichever space is currently active instead.
  restore(win, closedId, { targetWin = win, select = true } = {}) {
    const entry = this.listEntries(win).find(e => e.closedId == closedId);
    let tab = null;
    if (typeof closedId == "number") {
      try {
        tab = lazy.SessionStore.undoClosedTabFromClosedWindow(win, closedId, targetWin);
      } catch (e) {
        console.error("Whimsy: archive restore", e);
        return null;
      }
    } else {
      const stored = this.storedEntries.find(e => e.id == closedId);
      if (!stored) {
        return null;
      }
      // SessionStore's copy, while it has one, so Cmd+Shift+T's list loses
      // it too; otherwise the stored state.
      const closed = this.findClosed(closedId);
      if (closed) {
        try {
          tab = lazy.SessionStore.undoClosedTabFromClosedWindow(closed.win, closed.closedId, targetWin);
        } catch (e) {
          tab = null;
        }
      }
      if (!tab) {
        try {
          // In the archived tab's own container: setTabState keeps the
          // tab's container, so a blank tab of another one would get this
          // tab's history in the wrong cookie jar (wave8/isolation).
          tab = targetWin.gBrowser.addTrustedTab("about:blank", {
            skipAnimation: true,
            userContextId: Number(stored.state?.userContextId) || 0,
          });
          lazy.SessionStore.setTabState(tab, stored.state);
        } catch (e) {
          console.error("Whimsy: archive restore", e);
          if (tab) {
            targetWin.gBrowser.removeTab(tab, { animate: false });
          }
          return null;
        }
      }
      this.removeStored(closedId);
    }
    if (tab && entry?.zenWorkspace && targetWin.gZenWorkspaces) {
      try {
        targetWin.gZenWorkspaces.moveTabToWorkspace(tab, entry.zenWorkspace);
      } catch (e) {
        // Best-effort: SessionStore's own restore usually gets this right.
      }
    }
    if (tab && select) {
      targetWin.gBrowser.selectedTab = tab;
    }
    return tab;
  },

  // A command-bar action; no persistent toolbar button to avoid a second
  // place for the same control (see no-duplicate-controls).
  initArchiveAction(win) {
    const { WhimsyCommands } = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsyCommands.sys.mjs");
    WhimsyCommands.register(win, {
      id: "cmd_whimsyViewArchive",
      l10nId: "whimsy-action-show-archive",
      run: w => this.openPanel(w),
      icon: "chrome://browser/skin/zen-icons/history.svg",
      isAvailable: () => this.viewEnabled,
    });
    // wave6: Arc's Archive menu → Clear Archive.
    WhimsyCommands.register(win, {
      id: "cmd_whimsyClearArchive",
      l10nId: "whimsy-action-clear-archive",
      run: w => this.clear(w),
      icon: "chrome://browser/skin/zen-icons/trash.svg",
      isAvailable: w => this.viewEnabled && this.listEntries(w).length > 0,
    });
    this.initHistoryMenu(win);
  },

  // Arc's "Archive" menu is its History menu (Back, Forward, View History,
  // View Archive…, Clear Archive), so both go in Firefox's History menu,
  // after Show All History.
  initHistoryMenu(win) {
    const { document } = win;
    const anchor = document.getElementById("menu_showAllHistory");
    if (!anchor || document.getElementById("menu_whimsyViewArchive")) {
      return;
    }
    const items = [
      ["menu_whimsyViewArchive", "whimsy-menu-view-archive", "cmd_whimsyViewArchive"],
      ["menu_whimsyClearArchive", "whimsy-menu-clear-archive", "cmd_whimsyClearArchive"],
    ].map(([id, l10nId, command]) => {
      const item = document.createXULElement("menuitem");
      item.id = id;
      item.setAttribute("data-l10n-id", l10nId);
      item.setAttribute("command", command);
      return item;
    });
    anchor.after(...items);
    anchor.parentElement.addEventListener("popupshowing", event => {
      if (event.target == anchor.parentElement) {
        items[1].disabled = !this.listEntries(win).length;
      }
    });
  },

  // System pass: the Archive is History's "Closed" filter in the Library
  // (content/whimsy-library-space-history.mjs). "View Archive…" opens the
  // Library on History with that filter on.
  openPanel(win) {
    if (!this.viewEnabled) {
      return false;
    }
    return lazy.WhimsyLibrarySection.openHistory(win, "closed");
  },

  // Drops one entry from the Archive for good (SessionStore forgets it).
  forget(win, closedId) {
    try {
      if (typeof closedId == "number") {
        lazy.SessionStore.forgetClosedTabById(closedId, win);
        return;
      }
      const closed = this.findClosed(closedId);
      if (closed) {
        lazy.SessionStore.forgetClosedTabById(closed.closedId, closed.win);
      }
      this.removeStored(closedId);
      this.store.saveSoon(); // Off the disk too, not just marked gone.
    } catch (e) {
      console.error("Whimsy: archive forget", e);
    }
  },

  // --- wave9/secfix (security-full-1 H2): forgetting reaches the Archive ---
  // The Archive and the Snooze list keep closed tabs (with their history)
  // in their own files, so whatever forgets closed tabs must forget them
  // here too: Fire (WhimsyFireButton.purgeClosed), Firefox's Clear History
  // and Forget About This Site (the observers below).

  // Does a closed tab's state (entries, with children) touch `domain` or
  // one of its subdomains? The same test SessionStore uses for closed tabs.
  stateTouchesDomain(state, domain) {
    const touches = entry => {
      let host = "";
      try {
        host = Services.io.newURI(entry.url).host;
      } catch (e) {
        // No host (about:, data:...).
      }
      if (host && Services.eTLD.hasRootDomain(host, domain)) {
        return true;
      }
      return (entry.children ?? []).some(touches);
    };
    return (state?.entries ?? []).some(touches);
  },

  // Drops every stored entry `matches(state, closedAt)` accepts, and writes
  // the file now rather than soon. Returns how many went.
  async purgeStored(matches) {
    const list = this.storedEntries;
    const kept = list.filter(e => {
      try {
        return !matches(e.state ?? {}, e.closedAt ?? 0);
      } catch (err) {
        return false; // Can't tell: forget it rather than keep it.
      }
    });
    const removed = list.length - kept.length;
    if (removed) {
      this.store.data.entries = kept;
      Services.obs.notifyObservers(null, CHANGED_TOPIC);
    }
    await this._writes; // A line on its way to disk counts too.
    if (removed || this.store._saver?.isArmed || this._changes || this._lines.length) {
      this.store._saver?.disarm();
      await this.store._save();
    }
    return removed;
  },

  // Snoozed tabs first: their records are matched through the entries
  // they share with the Archive.
  async purge(matches) {
    try {
      await lazy.WhimsySnooze.purge(matches);
    } catch (e) {
      console.error("Whimsy: snooze purge", e);
    }
    return this.purgeStored(matches);
  },

  initPurgeObservers() {
    if (this._purgeObserver) {
      return;
    }
    this._purgeObserver = (subject, topic, data) => {
      let matches;
      if (topic == "browser:purge-session-history-for-domain") {
        if (!data) {
          return;
        }
        matches = state => this.stateTouchesDomain(state, data);
      } else {
        // Clear History: everything, or (a time range, in microseconds)
        // what closed in that range.
        const since = data ? Number(data) / 1000 : 0;
        matches = since > 0 ? (state, closedAt) => closedAt >= since : () => true;
      }
      this.purge(matches).catch(e => console.error("Whimsy: archive purge", e));
    };
    Services.obs.addObserver(this._purgeObserver, "browser:purge-session-history");
    Services.obs.addObserver(this._purgeObserver, "browser:purge-session-history-for-domain");
  },

  // Arc's Archive → Clear Archive: empties the Archive and every window's
  // closed-tab list (Cmd+Shift+T), after asking, since it can't be undone.
  clear(win, { confirm = true } = {}) {
    if (confirm) {
      const [title, message, button] = lazy.l10n.formatValuesSync([
        "whimsy-archive-clear-title",
        "whimsy-archive-clear-message",
        "whimsy-archive-clear-button",
      ]);
      const flags =
        Services.prompt.BUTTON_POS_0 * Services.prompt.BUTTON_TITLE_IS_STRING +
        Services.prompt.BUTTON_POS_1 * Services.prompt.BUTTON_TITLE_CANCEL +
        Services.prompt.BUTTON_POS_1_DEFAULT;
      const choice = Services.prompt.confirmEx(win, title, message, flags, button, null, null, null, {});
      if (choice != 0) {
        return false;
      }
    }
    for (const w of Services.wm.getEnumerator("navigator:browser")) {
      let data = [];
      try {
        data = lazy.SessionStore.getClosedTabDataForWindow(w) || [];
      } catch (e) {
        continue;
      }
      for (const d of data) {
        try {
          lazy.SessionStore.forgetClosedTabById(d.closedId, w);
        } catch (e) {
          // Already gone.
        }
      }
    }
    this.store.data.entries = [];
    this.changed();
    if (confirm) {
      win.gZenUIManager?.showToast?.("whimsy-archive-cleared-toast");
    }
    return true;
  },
};
