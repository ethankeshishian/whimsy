/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// W32 perf (plan §4.5, lane P6): coalesced writes for Whimsy's own state.
//
// A pref write dirties all of prefs.js, so state that changes often (a
// counter, a provider's cached answer, a running session) belongs in a file
// of its own, written once per burst. Prefs stay for settings the person
// toggles.
//
// - WhimsyStore.open(name, { delayMs, compress }) returns one store per
//   name, kept in <profile>/whimsy-store/<name>.json (.json.lz4 when
//   compressed). `await store.load()` before reading; get/set/delete/
//   update work on an in-memory object, and a set marks it dirty and arms
//   one DeferredTask (5 s, then idle).
// - The file is written whole and atomically (IOUtils.writeJSON with a
//   tmpPath), never more than once per burst. Every dirty store is flushed
//   at quit-application-granted, at idle-daily, by flushAll() (which
//   WhimsyScheduler's maintenance tier calls), and by a profileBeforeChange
//   blocker that waits for the writes.
// - flushSharedData() is the one place Services.ppmm.sharedData.flush()
//   should be called from: calls in the same turn of the event loop become
//   one flush.
//
// Nothing secret belongs here: the files are plain JSON. Passwords,
// passkeys, and anything else encrypted today keep their own stores.

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  AsyncShutdown: "resource://gre/modules/AsyncShutdown.sys.mjs",
  DeferredTask: "resource://gre/modules/DeferredTask.sys.mjs",
  WhimsyScheduler: "resource:///modules/whimsy/WhimsyScheduler.sys.mjs",
});

const DIR_NAME = "whimsy-store";
const DELAY_MS = 5000;
// The maintenance tier's flush: a backstop for a write the DeferredTask is
// still holding when the Mac sleeps or the app is killed.
const MAINTENANCE_FLUSH_MS = 10 * 60 * 1000;
const NAME_RE = /^[a-z0-9][a-z0-9._-]{0,63}$/i;

// name → Store
const stores = new Map();
let started = false;
let sharedDataQueued = false;

function start() {
  if (started) {
    return;
  }
  started = true;
  Services.obs.addObserver(WhimsyStore, "quit-application-granted", true);
  Services.obs.addObserver(WhimsyStore, "idle-daily", true);
  lazy.WhimsyScheduler.schedule("store-flush", {
    every: MAINTENANCE_FLUSH_MS,
    priority: "maintenance",
    run: () => WhimsyStore.flushAll(),
  });
  try {
    lazy.AsyncShutdown.profileBeforeChange.addBlocker(
      "WhimsyStore: write every dirty store",
      () => WhimsyStore.flushAll(),
      { fetchState: () => ({ dirty: [...stores.values()].filter(s => s.dirty).map(s => s.name) }) }
    );
  } catch (e) {
    // Already shutting down: flush now, best effort.
    WhimsyStore.flushAll().catch(() => {});
  }
}

class Store {
  constructor(name, { delayMs = DELAY_MS, compress = false } = {}) {
    this.name = name;
    this.compress = !!compress;
    this.path = PathUtils.join(PathUtils.profileDir, DIR_NAME, `${name}.json${this.compress ? ".lz4" : ""}`);
    this.data = null;
    this.dirty = false;
    // Writes done (for tests and instrumentation).
    this.writeCount = 0;
    this._loading = null;
    this._writing = null;
    // Changes made before the file finished loading, applied over it.
    this._early = new Map();
    this._task = new lazy.DeferredTask(() => this._write(), delayMs);
  }

  get loaded() {
    return this.data !== null;
  }

  /** Reads the file once; resolves to the data object. */
  load() {
    this._loading ??= (async () => {
      let data = {};
      try {
        const read = await IOUtils.readJSON(this.path, { decompress: this.compress });
        if (read && typeof read == "object" && !Array.isArray(read)) {
          data = read;
        }
      } catch (e) {
        if (!DOMException.isInstance(e) || e.name != "NotFoundError") {
          console.error(`Whimsy: store ${this.name} couldn't be read; starting empty`, e);
        }
      }
      for (const [key, value] of this._early) {
        if (value === undefined) {
          delete data[key];
        } else {
          data[key] = value;
        }
      }
      this._early.clear();
      this.data = data;
      return data;
    })();
    return this._loading;
  }

  get(key, fallback = undefined) {
    if (!this.loaded) {
      return this._early.has(key) ? this._early.get(key) ?? fallback : fallback;
    }
    return Object.hasOwn(this.data, key) ? this.data[key] : fallback;
  }

  set(key, value) {
    if (value === undefined) {
      return this.delete(key);
    }
    if (this.loaded) {
      this.data[key] = value;
    } else {
      this._early.set(key, value);
      this.load();
    }
    this.markDirty();
    return this;
  }

  delete(key) {
    if (this.loaded) {
      if (!Object.hasOwn(this.data, key)) {
        return this;
      }
      delete this.data[key];
    } else {
      this._early.set(key, undefined);
      this.load();
    }
    this.markDirty();
    return this;
  }

  /** set(key, fn(current)) in one step. */
  update(key, fn, fallback = undefined) {
    return this.set(key, fn(this.get(key, fallback)));
  }

  /** Arms the coalesced write (for callers that change `data` in place). */
  markDirty() {
    this.dirty = true;
    this._task.arm();
  }

  /** Writes now if anything changed; resolves when the file is on disk. */
  async flush() {
    if (this._task.isArmed) {
      this._task.disarm();
    }
    if (this._writing) {
      await this._writing;
    }
    if (this.dirty) {
      await this._write();
    }
  }

  async _write() {
    if (this._writing) {
      // A write is in flight: wait for it, then write what changed since.
      await this._writing;
      if (!this.dirty) {
        return;
      }
    }
    this._writing = (async () => {
      await this.load();
      this.dirty = false;
      try {
        await IOUtils.makeDirectory(PathUtils.parent(this.path), { ignoreExisting: true });
        await IOUtils.writeJSON(this.path, this.data, { tmpPath: `${this.path}.tmp`, compress: this.compress });
        this.writeCount++;
      } catch (e) {
        // Try again on the next change or flush.
        this.dirty = true;
        console.error(`Whimsy: store ${this.name} couldn't be written`, e);
      }
    })();
    try {
      await this._writing;
    } finally {
      this._writing = null;
    }
  }
}

export const WhimsyStore = {
  QueryInterface: ChromeUtils.generateQI(["nsIObserver", "nsISupportsWeakReference"]),
  DIR_NAME,

  /** The store of that name (one per name, made on first open). */
  open(name, options = {}) {
    if (!NAME_RE.test(name)) {
      throw new Error(`WhimsyStore: bad store name ${name}`);
    }
    let store = stores.get(name);
    if (!store) {
      start();
      store = new Store(name, options);
      stores.set(name, store);
    }
    return store;
  },

  /** Writes every dirty store. */
  async flushAll() {
    await Promise.all([...stores.values()].map(store =>
      store.flush().catch(e => console.error(`Whimsy: store ${store.name} flush`, e))));
  },

  /** Every store's name, path, dirtiness, and write count, as data. */
  report() {
    return [...stores.values()].map(s => ({ name: s.name, path: s.path, dirty: s.dirty, writes: s.writeCount }));
  },

  /**
   * One Services.ppmm.sharedData.flush() for every call made in this turn
   * of the event loop. Resolves after the flush.
   */
  flushSharedData() {
    if (!sharedDataQueued) {
      sharedDataQueued = new Promise(resolve => {
        Services.tm.dispatchToMainThread(() => {
          sharedDataQueued = false;
          try {
            Services.ppmm.sharedData.flush();
          } catch (e) {
            console.error("Whimsy: sharedData flush", e);
          }
          resolve();
        });
      });
    }
    return sharedDataQueued;
  },

  observe(subject, topic) {
    if (topic == "quit-application-granted" || topic == "idle-daily") {
      this.flushAll().catch(e => console.error("Whimsy: store flush", e));
    }
  },

  /** Tests: forgets a store and deletes its file. */
  async _removeForTesting(name) {
    const store = stores.get(name);
    if (!store) {
      return;
    }
    store._task.disarm();
    await store._writing;
    stores.delete(name);
    await IOUtils.remove(store.path, { ignoreAbsent: true });
    await IOUtils.remove(`${store.path}.tmp`, { ignoreAbsent: true });
  },
};
