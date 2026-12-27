/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// batch hist: Places owns the visits; this sidecar stores only their space.
// A new visit is added to the end of its own file (FILE_ADDED), so opening a
// page never writes every visit again. FILE is written whole, and FILE_ADDED
// deleted, when visits are removed or the additions reach a quarter of it.
// Reading an addition twice is harmless, and prune() drops any whose visit
// is gone from Places.
// Never infer a space from a container (several spaces can share one).
import { setTimeout } from "resource://gre/modules/Timer.sys.mjs";

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  JSONFile: "resource://gre/modules/JSONFile.sys.mjs",
  PlacesUtils: "resource://gre/modules/PlacesUtils.sys.mjs",
  PrivateBrowsingUtils: "resource://gre/modules/PrivateBrowsingUtils.sys.mjs",
  WhimsyPrivate: "resource:///modules/whimsy/WhimsyPrivate.sys.mjs",
  WhimsyProfiles: "resource:///modules/whimsy/WhimsyProfiles.sys.mjs",
  WhimsyQuickWindow: "resource:///modules/whimsy/WhimsyQuickWindow.sys.mjs",
  WhimsySyncedMap: "resource:///modules/whimsy/WhimsyProfileSync.sys.mjs",
});
// Places can notify a visit up to this long before the tab's location
// change lands (slow commits, busy startup); later attempts let it catch up.
const RECORD_ATTEMPTS_MS = [250, 1000, 2500];
const PREF = "whimsy.feature.space-history";
const TOPIC = "whimsy-space-history-changed";
const FILE = "whimsy-space-history.json";
const FILE_ADDED = "whimsy-space-history-added.jsonl";
const MIN_FOLD = 1000;
const EVENTS = ["page-visited", "page-removed", "history-cleared", "purge-caches"];

// Several snapshots that disagree on the space still name one profile only
// when they all carry one.
function allNameAProfile(candidates) {
  return candidates.every(item => item.profile);
}

// Adds to a map of sets.
function addTo(map, key, value) {
  let set = map.get(key);
  if (!set) {
    set = new Set();
    map.set(key, set);
  }
  set.add(value);
}

export const HISTORY_PROFILES_PREF = "whimsy.profiles.history-places";

export const WhimsySpaceHistory = {
  // wave5/profiles: which profiles visited a page (Places guid → profile
  // keys), synced so another device filters the same way. Firefox Sync's
  // history records carry no profile, and the visit sidecar is per device,
  // so this page-level map (recent pages only, newest wins) is what travels.
  get placeProfiles() {
    if (!this._placeProfiles) {
      this._placeProfiles = new lazy.WhimsySyncedMap({
        pref: HISTORY_PROFILES_PREF, file: "whimsy-history-profiles.json",
        maxEntries: 1500, maxAgeMs: 90 * 86400000, shareDelayMs: 30000,
      });
      // A page visited here is already in the index (indexVisit), and prune()
      // rebuilds it itself. Only another device's pages, coming or going, need
      // a rebuild. In the queue, so it can't miss a visit recorded meanwhile.
      this._placeProfiles.onChange(({ incoming, dropped }) => {
        const gone = () => dropped.some(([guid, keys]) => Array.isArray(keys) &&
          keys.some(profile => !this._visitedHere?.has(`${guid} ${profile}`)));
        if (this._filePromise && (incoming || gone())) {
          this.enqueue(async () => this.rebuildIndex(await this.file())).catch(() => {});
        }
      });
    }
    return this._placeProfiles;
  },
  _candidates: [],
  _queue: Promise.resolve(),
  get enabled() {
    return Services.prefs.getBoolPref(PREF, true);
  },
  get recording() {
    return this.enabled && Services.prefs.getBoolPref("places.history.enabled", true);
  },
  async file() {
    this._filePromise ??= (async () => {
      let failed = false;
      const file = new lazy.JSONFile({
        path: PathUtils.join(PathUtils.profileDir, FILE),
        dataPostProcessor: data => ({ visits: data?.visits || {} }),
        saveFailureHandler: ex => {
          failed = true;
          console.error("Whimsy: saving space history", ex);
        },
      });
      await file.load();
      this._whole = Object.keys(file.data.visits).length;
      this._added = await this.readAdded(file.data.visits);
      // In the queue, so no visit is added between the write and the delete.
      const saveWhole = file._save.bind(file);
      file._save = () => this.enqueue(async () => {
        failed = false;
        this._whole = Object.keys(file.data.visits).length;
        await saveWhole();
        this._unsaved = failed;
        if (!failed) {
          await IOUtils.remove(this.addedPath, { ignoreAbsent: true });
          this._added = 0;
        }
      });
      await this.rebuildIndex(file).catch(console.error);
      return file;
    })();
    return this._filePromise;
  },
  get addedPath() {
    return PathUtils.join(PathUtils.profileDir, FILE_ADDED);
  },
  /** Puts the visits added since FILE was written into `visits`; returns how many. */
  async readAdded(visits) {
    let count = 0;
    const text = await IOUtils.readUTF8(this.addedPath).catch(() => "");
    for (const line of text.split("\n")) {
      if (line) {
        count++;
        try {
          const visit = JSON.parse(line);
          visits[visit.id] = visit;
        } catch {
          // Cut short when the Mac lost power: that visit has no space.
        }
      }
    }
    return count;
  },
  async addVisit(file, visit) {
    try {
      // A line break on both sides: one cut short can't spoil the next.
      await IOUtils.writeUTF8(this.addedPath, `\n${JSON.stringify(visit)}\n`, { mode: "appendOrCreate" });
      // After a failed whole write, the next visit tries it again: an earlier
      // visit may be in neither file.
      if (++this._added > Math.max(MIN_FOLD, this._whole / 4) || this._unsaved) {
        file.saveSoon();
      }
    } catch (e) {
      console.error(e);
      file.saveSoon();
    }
  },
  enqueue(task) {
    const result = this._queue.then(task);
    this._queue = result.catch(console.error);
    return result;
  },
  changed() {
    Services.obs.notifyObservers(null, TOPIC);
  },
  init() {
    if (this._initialized) {
      return;
    }
    this._initialized = true;
    this._placesListener = events => {
      this.pagesArrived(events);
      // Copy event data before crossing an async boundary.
      for (const event of events) {
        if (event.type === "page-visited") {
          if (event.hidden) {
            continue;
          }
          const visit = { id: event.visitId, time: event.visitTime,
            guid: event.pageGuid, url: event.url };
          this.captureOpenVisit(visit);
          // Places and progress notifications can arrive in either order.
          // A few one-shot tasks let the location change catch up; the
          // first one that finds a snapshot records it, the rest no-op.
          for (const delay of RECORD_ATTEMPTS_MS) {
            setTimeout(() => {
              this.enqueue(() => this.recordVisit(visit)).catch(console.error);
            }, delay);
          }
        } else {
          this.enqueue(() => this.prune()).catch(console.error);
        }
      }
    };
    lazy.PlacesUtils.observers.addListener(EVENTS, this._placesListener);
    this._prefObserver = () => {
      this._candidates = [];
      this.changed();
    };
    Services.prefs.addObserver(PREF, this._prefObserver);
    Services.prefs.addObserver("places.history.enabled", this._prefObserver);
    // Prune stale sidecar entries from expiry/deletion while we were closed.
    Promise.all([PathUtils.join(PathUtils.profileDir, FILE), this.addedPath].map(path => IOUtils.exists(path)))
      .then(exist => exist.includes(true) && this.enqueue(() => this.prune({ atLaunch: true }))).catch(console.error);
  },
  // A space by id from any window: spaces are shared between windows, and
  // a window that has none of its own (Mini Whimsy, popups) still has
  // visits that belong to one.
  findSpace(spaceId) {
    if (!spaceId) {
      return null;
    }
    for (const win of Services.wm.getEnumerator("navigator:browser")) {
      const space = win.gZenWorkspaces?.getWorkspaceFromId?.(spaceId);
      if (space) {
        return space;
      }
    }
    return null;
  },
  // Which space a browser's navigation belongs to, or "" when nowhere.
  // Every way a page can be shown resolves to the space it's shown in:
  // - an essential is shared by every space, so its visit is in whichever
  //   space is showing it (its zen-workspace-id can be another space's);
  // - a Glance always opens over the active space, whatever its parent;
  // - a tab whose id isn't a known space falls back to the window's
  //   active space, except at startup, before the window's spaces load,
  //   when the id is kept and resolved when the visit is recorded;
  // - a window without spaces (Mini Whimsy, a site's popup) belongs to
  //   the page that opened it, or to the space Mini Whimsy would move into.
  spaceIdFor(win, browser, tab, depth = 0) {
    const spaces = win.gZenWorkspaces;
    const hasSpaces = !!spaces?.workspaceEnabled && !win._whimsyQuickWindow;
    const active = hasSpaces ? spaces.activeWorkspace || "" : "";
    if (hasSpaces) {
      if (tab.hasAttribute("zen-essential") || tab.hasAttribute("zen-glance-tab")) {
        return active;
      }
      const own = tab.getAttribute("zen-workspace-id");
      if (own && (spaces.getWorkspaceFromId(own) || !spaces.getWorkspaces().length)) {
        return own;
      }
      return active;
    }
    const opener = browser.browsingContext?.opener?.top?.embedderElement;
    const openerWin = opener?.documentGlobal;
    const openerTab = openerWin?.gBrowser?.getTabForBrowser?.(opener);
    if (openerTab && openerWin !== win && depth < 3) {
      return this.spaceIdFor(openerWin, opener, openerTab, depth + 1);
    }
    if (win._whimsyQuickWindow) {
      return lazy.WhimsyQuickWindow.defaultSpaceId(win) || "";
    }
    const main = Services.wm.getMostRecentNonPBWindow?.("navigator:browser") ||
      Services.wm.getMostRecentWindow("navigator:browser");
    return main && main !== win && main.gZenWorkspaces?.workspaceEnabled ?
      main.gZenWorkspaces.activeWorkspace || "" : "";
  },
  capture(win, browser, uri, visitId = null) {
    if (!this.recording || !uri || !lazy.PlacesUtils.history.canAddURI(uri)) {
      return;
    }
    const tab = win.gBrowser.getTabForBrowser(browser);
    if (!tab || lazy.PrivateBrowsingUtils.isWindowPrivate(win) ||
        browser.browsingContext?.usePrivateBrowsing ||
        lazy.WhimsyPrivate.isPrivateTab(tab)) {
      return;
    }
    const spaceId = this.spaceIdFor(win, browser, tab);
    const space = this.findSpace(spaceId);
    // A space that isn't loaded yet (session restore at startup) keeps its
    // id; recordVisit names it, or drops it if it never turns up.
    if (!spaceId || space?.whimsyScratch) {
      return;
    }
    // wave5/profiles: the profile is the tab's own container (what Gecko
    // really used), not the space's current one.
    const profile = lazy.WhimsyProfiles.keyFor(tab.userContextId ?? 0);
    const now = Date.now();
    this._candidates = this._candidates.filter(item => now - item.time < 10000);
    // A snapshot taken for a known Places visit belongs to that visit only;
    // an earlier visit to the same URL must not consume it.
    this._candidates.push({ url: uri.spec, time: now,
      spaceId, spaceName: space?.name || "", profile, ...(visitId == null ? {} : { visitId }) });
    this._candidates = this._candidates.slice(-256);
  },
  captureOpenVisit(visit) {
    if (!this.recording) {
      return;
    }
    // Snapshot synchronously, before the queued write: tabs can close or move
    // while Places is being queried. Restored/already-open browsers may not
    // have emitted a location change after initWindow. Only consider browsers
    // displaying this new visit's URL; never backfill older history.
    if (!this._candidates.some(item => item.url === visit.url &&
        (item.visitId == null || item.visitId === visit.id) &&
        Math.abs(item.time - visit.time) < 2000)) {
      for (const win of Services.wm.getEnumerator("navigator:browser")) {
        for (const browser of win.gBrowser?.browsers || []) {
          if (browser.currentURI?.spec === visit.url) {
            this.capture(win, browser, browser.currentURI, visit.id);
          }
        }
      }
    }
  },
  async recordVisit(visit) {
    if (!this.recording) {
      return;
    }
    // Gecko's PlacesVisit has no browsingContext id. Only attribute a visit
    // when the navigation snapshots agree. Concurrent visits to the same URL
    // in different spaces remain unknown, rather than attaching a wrong space.
    const candidates = this._candidates.filter(item => item.url === visit.url &&
      (item.visitId == null || item.visitId === visit.id) &&
      Math.abs(item.time - visit.time) < 2000);
    if (!candidates.length) {
      return;
    }
    // wave5/profiles: two spaces of one profile can't tell the space, but
    // still tell the profile.
    const oneSpace = new Set(candidates.map(item => item.spaceId)).size === 1;
    if (!oneSpace && (!allNameAProfile(candidates) ||
        new Set(candidates.map(item => item.profile)).size !== 1)) {
      return;
    }
    const candidate = candidates.reduce((a, b) =>
      Math.abs(a.time - visit.time) < Math.abs(b.time - visit.time) ? a : b);
    const file = await this.file();
    if (!this.recording || file.data.visits[visit.id]) {
      return;
    }
    // A snapshot taken before its window's spaces loaded is named now; one
    // whose space never turned up (or is Scratch) is left unattributed.
    // (wave5/profiles: with no single space, only the profile is kept.)
    const space = oneSpace ? this.findSpace(candidate.spaceId) : null;
    const spaceName = oneSpace ? space?.name || candidate.spaceName : null;
    if (oneSpace && (space?.whimsyScratch || !spaceName)) {
      return;
    }
    const db = await lazy.PlacesUtils.promiseDBConnection();
    const live = await db.execute(`SELECT v.id FROM moz_historyvisits v
      JOIN moz_places p ON p.id = v.place_id WHERE v.id = :id
      AND CAST(v.visit_date / 1000 AS INTEGER) = :time AND p.guid = :guid`,
    { id: visit.id, time: visit.time, guid: visit.guid });
    if (!live.length || !this.recording) {
      return;
    }
    // Consume one snapshot per visit. Removing every matching snapshot loses
    // later same-URL visits delivered in the same Places notification batch.
    this._candidates = this._candidates.filter(item => item !== candidate);
    file.data.visits[visit.id] = { id: visit.id, time: visit.time, guid: visit.guid,
      spaceId: oneSpace ? candidate.spaceId : null, spaceName,
      ...(candidate.profile ? { profile: candidate.profile } : {}) };
    this.indexVisit(file.data.visits[visit.id], visit.url);
    if (candidate.profile) {
      this._visitedHere?.add(`${visit.guid} ${candidate.profile}`);
    }
    // Every default-container visit carries a profile key (WhimsyProfiles.
    // keyFor(0)), so this would otherwise sync-write whimsy.profiles.
    // history-places on practically any page load — including ordinary
    // browser-chrome tests that have nothing to do with profiles — and the
    // write is queued behind RECORD_ATTEMPTS_MS, so it can land after the
    // test file that triggered it has already finished, leaking into
    // whichever one is running next as a "changed preference" todo.
    // browser_whimsy_profile_sync.js exercises placeProfiles directly.
    if (candidate.profile && !Cu.isInAutomation) {
      const keys = this.placeProfiles.get(visit.guid) ?? [];
      if (!keys.includes(candidate.profile)) {
        this.placeProfiles.set(visit.guid, [...keys, candidate.profile].sort());
      }
    }
    this.changed();
    await this.addVisit(file, file.data.visits[visit.id]);
  },
  async prune({ atLaunch = false } = {}) {
    const file = await this.file();
    const db = await lazy.PlacesUtils.promiseDBConnection();
    const rows = await db.execute(`
      SELECT v.id FROM moz_historyvisits v JOIN moz_places p ON p.id = v.place_id
      JOIN json_each(:metadata) m ON v.id = CAST(m.key AS INTEGER)
        AND CAST(v.visit_date / 1000 AS INTEGER) = json_extract(m.value, '$.time')
        AND p.guid = json_extract(m.value, '$.guid')`,
    { metadata: JSON.stringify(file.data.visits) });
    const live = new Set(rows.map(row => row.getResultByName("id")));
    let removed = false;
    for (const id of Object.keys(file.data.visits)) {
      if (!live.has(Number(id))) {
        delete file.data.visits[id];
        removed = true;
      }
    }
    // Pages gone from history (deleted here, or by history sync) leave the
    // synced page map too.
    const mapped = this.placeProfiles.entries().map(([guid]) => guid);
    if (mapped.length) {
      const existing = new Set((await db.execute(`SELECT guid FROM moz_places
        WHERE guid IN (SELECT value FROM json_each(:guids))`, { guids: JSON.stringify(mapped) }))
        .map(row => row.getResultByName("guid")));
      for (const guid of mapped) {
        // A day's grace: history sync may not have brought the page yet.
        if (!existing.has(guid) && Date.now() - this.placeProfiles.time(guid) > 86400000) {
          this.placeProfiles.set(guid, null);
        }
      }
    }
    // At launch the index was only just built, and most launches find nothing
    // to remove.
    if (!atLaunch || removed || !this._urlProfiles || this.placeProfiles.entries().length != mapped.length) {
      await this.rebuildIndex(file);
    }
    if (removed) {
      file.saveSoon();
    }
    this.changed();
  },
  // wave5/profiles: which profiles visited a URL (and an origin), from the
  // visits recorded since profiles, kept in memory only (the sidecar never
  // copies URLs: they're looked up in Places). Unattributed history isn't in
  // here.
  async rebuildIndex(file) {
    // Each page once, however many visits it has.
    const pages = new Map();
    const visitedHere = new Set();
    for (const { guid, profile } of Object.values(file.data.visits)) {
      if (profile) {
        addTo(pages, guid, profile);
        visitedHere.add(`${guid} ${profile}`);
      }
    }
    // Pages other devices attributed (synced).
    const synced = this.placeProfiles.entries().filter(([, keys]) => Array.isArray(keys));
    for (const [guid, keys] of synced) {
      for (const profile of keys) {
        addTo(pages, guid, profile);
      }
    }
    const urls = new Map();
    if (pages.size) {
      const db = await lazy.PlacesUtils.promiseDBConnection();
      const rows = await db.execute(`SELECT p.guid, p.url FROM moz_places p
        WHERE p.guid IN (SELECT value FROM json_each(:guids))`,
      { guids: JSON.stringify([...pages.keys()]) });
      for (const row of rows) {
        urls.set(row.getResultByName("guid"), row.getResultByName("url"));
      }
    }
    this._visitedHere = visitedHere;
    this._urlProfiles = new Map();
    this._originProfiles = new Map();
    for (const [guid, profiles] of pages) {
      for (const profile of profiles) {
        this.indexVisit({ guid, profile }, urls.get(guid));
      }
    }
    // Firefox Sync brings the page map before the history it's about.
    this._awaited = new Map(synced.filter(([guid]) => !urls.has(guid)));
  },
  // Indexes pages the page map named before they were in Places. In the
  // queue, so a rebuild that read Places too early can't miss one.
  pagesArrived(events) {
    const arrived = events.filter(event => event.type === "page-visited")
      .map(event => [event.pageGuid, event.url]);
    if (!arrived.length || !this._filePromise) {
      return;
    }
    this.enqueue(async () => {
      await this._filePromise;
      for (const [guid, url] of arrived) {
        for (const profile of this._awaited?.get(guid) ?? []) {
          this.indexVisit({ guid, profile }, url);
        }
        this._awaited?.delete(guid);
      }
    }).catch(() => {});
  },
  indexVisit(visit, url) {
    if (!url || !visit?.profile || !this._urlProfiles) {
      return;
    }
    addTo(this._urlProfiles, url, visit.profile);
    try {
      addTo(this._originProfiles, new URL(url).origin, visit.profile);
    } catch {}
  },
  /** Profile keys that visited `url` (or its origin), or null if unknown. */
  profilesFor(url, { origin = false } = {}) {
    if (!this._urlProfiles) {
      return null;
    }
    if (origin) {
      try {
        return this._originProfiles.get(new URL(url).origin) ?? null;
      } catch {
        return null;
      }
    }
    return this._urlProfiles.get(url) ?? null;
  },
  async query({ spaceId = "", search = "", days = 120, sort = "date", limit = 100, profile = "", activeSpaces = null } = {}) {
    await this._queue;
    if (activeSpaces == null && spaceId === "deleted") {
      const win = Services.wm.getMostRecentWindow("navigator:browser");
      activeSpaces = (win?.gZenWorkspaces?.getWorkspaces() || [])
        .filter(s => !s.whimsyScratch)
        .map(s => s.uuid);
    }
    const file = await this.file();
    const db = await lazy.PlacesUtils.promiseDBConnection();
    const rows = await db.execute(`
      SELECT v.id, v.visit_date, p.guid, p.url, p.title,
        json_extract(m.value, '$.spaceId') AS space_id,
        json_extract(m.value, '$.spaceName') AS space_name,
        COUNT(*) OVER (PARTITION BY p.id) AS visits
      FROM moz_historyvisits v JOIN moz_places p ON p.id = v.place_id
      LEFT JOIN json_each(:metadata) m ON v.id = CAST(m.key AS INTEGER)
        AND CAST(v.visit_date / 1000 AS INTEGER) = json_extract(m.value, '$.time')
        AND p.guid = json_extract(m.value, '$.guid')
      WHERE p.hidden = 0 AND v.visit_date >= :cutoff
        AND (:space = ''
          OR (:space = 'deleted' AND json_extract(m.value, '$.spaceId') IS NOT NULL AND (
             json_extract(m.value, '$.spaceId') NOT IN (SELECT value FROM json_each(:activeSpaces))
          ))
          OR json_extract(m.value, '$.spaceId') = :space
          OR (:space = 'unknown' AND json_extract(m.value, '$.spaceId') IS NULL))
        AND (:profile = '' OR (json_extract(m.value, '$.profile') IS NOT NULL
            AND json_extract(m.value, '$.profile') = :profile)
          OR (json_extract(m.value, '$.profile') IS NULL AND (
            CASE WHEN json_type(:places, '$."' || p.guid || '"') IS NULL THEN :profile = 'default'
              ELSE EXISTS (SELECT 1 FROM json_each(:places, '$."' || p.guid || '"') WHERE value = :profile)
            END)))
        AND (:search = '' OR AUTOCOMPLETE_MATCH(:search, p.url, p.title,
          NULL, 1, 1, 1, 1, :matchBehavior, :searchBehavior, NULL))
      ORDER BY ${sort === "mostvisited" ? "visits DESC," : ""} v.visit_date DESC, v.id DESC
      LIMIT :limit`, {
      metadata: JSON.stringify(file.data.visits), space: spaceId, profile,
      activeSpaces: JSON.stringify(Array.isArray(activeSpaces) ? activeSpaces : []),
      places: JSON.stringify(Object.fromEntries(this.placeProfiles.entries())),
      cutoff: (Date.now() - days * 86400000) * 1000,
      search, limit,
      matchBehavior: Ci.mozIPlacesAutoComplete.MATCH_ANYWHERE_UNMODIFIED,
      searchBehavior: Ci.mozIPlacesAutoComplete.BEHAVIOR_HISTORY,
    });
    return rows.map(row => {
      const get = name => row.getResultByName(name);
      return { visitId: get("id"), guid: `${get("guid")}-${get("id")}`,
        date: new Date(get("visit_date") / 1000), url: get("url"), title: get("title"),
        spaceId: get("space_id"), spaceName: get("space_name") };
    });
  },
  initWindow(win) {
    this._windows ??= new WeakSet();
    if (this._windows.has(win) || !win.gBrowser || lazy.PrivateBrowsingUtils.isWindowPrivate(win)) {
      return;
    }
    this._windows.add(win);
    this.init();
    const listener = {
      onLocationChange: (browser, progress, request, uri, flags) => {
        if (!progress.isTopLevel || flags & Ci.nsIWebProgressListener.LOCATION_CHANGE_ERROR_PAGE) {
          return;
        }
        this.capture(win, browser, uri);
      },
    };
    win.gBrowser.addTabsProgressListener(listener);
    const restored = event => {
      const browser = event.target.linkedBrowser;
      if (browser) {
        this.capture(win, browser, browser.currentURI);
      }
    };
    win.gBrowser.tabContainer.addEventListener("SSTabRestored", restored);
    win.addEventListener("unload", () => {
      win.gBrowser.removeTabsProgressListener(listener);
      win.gBrowser.tabContainer.removeEventListener("SSTabRestored", restored);
    }, { once: true });
  },
};
