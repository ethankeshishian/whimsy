/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// W32 perf (plan §4.4, lane P6): one kind of in-memory cache for Whimsy's
// features, so none of them grows without bound over a long session and
// all of them give memory back when the system asks.
//
// - WhimsyCache.create(name, { maxEntries, maxBytes, ttlMs, sizeOf,
//   pressure }) returns a Map-like LRU cache (get/set/has/delete/clear/
//   size/keys/values/entries). A get() makes an entry the most recent; past
//   maxEntries (or maxBytes, when given) the least recent go first; an entry
//   older than ttlMs reads as missing and is dropped.
// - Every cache is in one registry. On "memory-pressure" each cache made
//   with pressure: true (the default) keeps its newest 25% on "low-memory"
//   and empties on "heap-minimize". A cache whose entries are state rather
//   than copies (a back-off, a pending prompt's profile) passes
//   pressure: false: it only drops expired entries there.
// - One about:memory reporter lists each cache's entry count and estimated
//   bytes under whimsy-caches/<name>/ (names only, never keys or values),
//   and WhimsyCache.report() gives the same as data for Marionette or the
//   Browser Console. Nothing here has UI.
//
// Sizes are estimates (strings at two bytes a character, typed arrays at
// their byteLength, objects walked a few levels deep). They are computed
// only when a cache has maxBytes, a sizeOf hook, or a report asks.

const LOW_MEMORY_KEEP = 0.25;
const SIZE_DEPTH = 4;
const SLOT_BYTES = 16;

// name → Cache
const registry = new Map();
let observing = false;
let reporter = null;

function now() {
  return ChromeUtils.now();
}

/** A rough byte estimate of a value, for budgets and the report. */
export function estimateSize(value, depth = SIZE_DEPTH) {
  switch (typeof value) {
    case "string":
      return SLOT_BYTES + value.length * 2;
    case "number":
    case "bigint":
      return 8;
    case "boolean":
    case "undefined":
    case "symbol":
    case "function":
      return SLOT_BYTES;
  }
  if (value === null) {
    return SLOT_BYTES;
  }
  if (ArrayBuffer.isView(value)) {
    return SLOT_BYTES + value.byteLength;
  }
  if (value instanceof ArrayBuffer) {
    return SLOT_BYTES + value.byteLength;
  }
  if (depth <= 0) {
    return SLOT_BYTES;
  }
  let bytes = SLOT_BYTES;
  try {
    if (Array.isArray(value)) {
      for (const item of value) {
        bytes += estimateSize(item, depth - 1);
      }
    } else if (value instanceof Map) {
      for (const [k, v] of value) {
        bytes += estimateSize(k, depth - 1) + estimateSize(v, depth - 1);
      }
    } else if (value instanceof Set) {
      for (const item of value) {
        bytes += estimateSize(item, depth - 1);
      }
    } else {
      for (const key of Object.keys(value)) {
        bytes += key.length * 2 + estimateSize(value[key], depth - 1);
      }
    }
  } catch {
    // A dead wrapper or an object that throws on enumeration: count a slot.
  }
  return bytes;
}

class Cache {
  constructor(name, { maxEntries = 100, maxBytes = 0, ttlMs = 0, sizeOf = null, pressure = true } = {}) {
    if (!(maxEntries > 0)) {
      throw new Error(`WhimsyCache ${name}: maxEntries must be positive`);
    }
    this.name = name;
    this.maxEntries = maxEntries;
    this.maxBytes = maxBytes > 0 ? maxBytes : 0;
    this.ttlMs = ttlMs > 0 ? ttlMs : 0;
    this.pressure = pressure !== false;
    this._sizeOf = typeof sizeOf == "function" ? sizeOf : null;
    // key → { value, at, bytes }; Map order is recency (oldest first).
    this._map = new Map();
    this._bytes = 0;
    this.stats = { hits: 0, misses: 0, evictions: 0, expirations: 0 };
  }

  get _measures() {
    return this.maxBytes > 0 || !!this._sizeOf;
  }

  _measure(key, value) {
    if (this._sizeOf) {
      try {
        return Math.max(0, Number(this._sizeOf(value, key)) || 0);
      } catch {
        return 0;
      }
    }
    return estimateSize(key) + estimateSize(value);
  }

  _expired(entry, at = now()) {
    return this.ttlMs > 0 && at - entry.at >= this.ttlMs;
  }

  _drop(key, entry) {
    this._map.delete(key);
    this._bytes -= entry.bytes;
  }

  get size() {
    return this._map.size;
  }

  /** Estimated bytes (measured on set for budgeted caches, else now). */
  get bytes() {
    if (this._measures) {
      return this._bytes;
    }
    let total = 0;
    for (const [key, entry] of this._map) {
      total += this._measure(key, entry.value);
    }
    return total;
  }

  has(key) {
    const entry = this._map.get(key);
    if (!entry) {
      return false;
    }
    if (this._expired(entry)) {
      this._drop(key, entry);
      this.stats.expirations++;
      return false;
    }
    return true;
  }

  get(key) {
    const entry = this._map.get(key);
    if (!entry) {
      this.stats.misses++;
      return undefined;
    }
    if (this._expired(entry)) {
      this._drop(key, entry);
      this.stats.expirations++;
      this.stats.misses++;
      return undefined;
    }
    // Most recent last.
    this._map.delete(key);
    this._map.set(key, entry);
    this.stats.hits++;
    return entry.value;
  }

  /** The value without touching recency (or undefined). */
  peek(key) {
    const entry = this._map.get(key);
    return entry && !this._expired(entry) ? entry.value : undefined;
  }

  set(key, value) {
    const old = this._map.get(key);
    if (old) {
      this._drop(key, old);
    }
    const bytes = this._measures ? this._measure(key, value) : 0;
    this._map.set(key, { value, at: now(), bytes });
    this._bytes += bytes;
    this._trim();
    return this;
  }

  delete(key) {
    const entry = this._map.get(key);
    if (!entry) {
      return false;
    }
    this._drop(key, entry);
    return true;
  }

  clear() {
    this._map.clear();
    this._bytes = 0;
  }

  *keys() {
    for (const [key] of this.entries()) {
      yield key;
    }
  }

  *values() {
    for (const [, value] of this.entries()) {
      yield value;
    }
  }

  *entries() {
    const at = now();
    for (const [key, entry] of [...this._map]) {
      if (this._expired(entry, at)) {
        this._drop(key, entry);
        this.stats.expirations++;
        continue;
      }
      yield [key, entry.value];
    }
  }

  [Symbol.iterator]() {
    return this.entries();
  }

  forEach(fn, thisArg) {
    for (const [key, value] of this.entries()) {
      fn.call(thisArg, value, key, this);
    }
  }

  /** Drops every expired entry. */
  prune() {
    if (!this.ttlMs) {
      return;
    }
    const at = now();
    for (const [key, entry] of [...this._map]) {
      if (this._expired(entry, at)) {
        this._drop(key, entry);
        this.stats.expirations++;
      }
    }
  }

  /** Keeps the newest `count` entries. */
  evictTo(count) {
    count = Math.max(0, Math.floor(count));
    while (this._map.size > count) {
      const [key, entry] = this._map.entries().next().value;
      this._drop(key, entry);
      this.stats.evictions++;
    }
  }

  _trim() {
    if (this._map.size > this.maxEntries) {
      this.evictTo(this.maxEntries);
    }
    // The newest entry always stays, even when it alone is over budget.
    while (this.maxBytes && this._bytes > this.maxBytes && this._map.size > 1) {
      const [key, entry] = this._map.entries().next().value;
      this._drop(key, entry);
      this.stats.evictions++;
    }
  }

  onMemoryPressure(data) {
    this.prune();
    if (!this.pressure) {
      return;
    }
    if (data == "heap-minimize") {
      const count = this._map.size;
      this.clear();
      this.stats.evictions += count;
    } else if (data == "low-memory" || data == "low-memory-ongoing") {
      this.evictTo(this._map.size * LOW_MEMORY_KEEP);
    }
  }

  /** Unregisters and empties this cache. */
  destroy() {
    this.clear();
    if (registry.get(this.name) === this) {
      registry.delete(this.name);
    }
  }

  toJSON() {
    return {
      name: this.name,
      entries: this.size,
      bytes: this.bytes,
      maxEntries: this.maxEntries,
      maxBytes: this.maxBytes,
      ttlMs: this.ttlMs,
      pressure: this.pressure,
      ...this.stats,
    };
  }
}

const observer = {
  QueryInterface: ChromeUtils.generateQI(["nsIObserver", "nsISupportsWeakReference"]),
  observe(subject, topic, data) {
    if (topic == "memory-pressure") {
      WhimsyCache.onMemoryPressure(data);
    }
  },
};

function makeReporter() {
  return {
    QueryInterface: ChromeUtils.generateQI(["nsIMemoryReporter"]),
    collectReports(callback, data) {
      const report = typeof callback == "function" ? callback : (...args) => callback.callback(...args);
      for (const cache of registry.values()) {
        // The name only: keys are addresses and origins.
        const path = `whimsy-caches/${cache.name.replace(/\//g, "\\")}`;
        report("", `${path}/entries`, Ci.nsIMemoryReporter.KIND_OTHER,
          Ci.nsIMemoryReporter.UNITS_COUNT, cache.size,
          "Entries in this Whimsy cache.", data);
        report("", `${path}/bytes`, Ci.nsIMemoryReporter.KIND_OTHER,
          Ci.nsIMemoryReporter.UNITS_BYTES, cache.bytes,
          "Estimated bytes held by this Whimsy cache (part of the JS heap).", data);
      }
    },
  };
}

function start() {
  if (!observing) {
    observing = true;
    Services.obs.addObserver(observer, "memory-pressure", true);
  }
  if (!reporter && Services.appinfo.processType == Services.appinfo.PROCESS_TYPE_DEFAULT) {
    reporter = makeReporter();
    try {
      Cc["@mozilla.org/memory-reporter-manager;1"]
        .getService(Ci.nsIMemoryReporterManager)
        .registerStrongReporter(reporter);
    } catch (e) {
      console.error("Whimsy: cache memory reporter", e);
    }
  }
}

export const WhimsyCache = {
  LOW_MEMORY_KEEP,

  /**
   * A new bounded cache, registered under `name` (a later create with the
   * same name takes over the name).
   */
  create(name, options = {}) {
    start();
    const cache = new Cache(String(name), options);
    registry.set(cache.name, cache);
    return cache;
  },

  /** The registered cache of that name, or null. */
  get(name) {
    return registry.get(name) ?? null;
  },

  /** Every cache's size and counters, as data (no keys, no values). */
  report() {
    return [...registry.values()].map(cache => cache.toJSON());
  },

  onMemoryPressure(data) {
    for (const cache of registry.values()) {
      try {
        cache.onMemoryPressure(data);
      } catch (e) {
        console.error(`Whimsy: cache ${cache.name} under memory pressure`, e);
      }
    }
  },

  get _reporter() {
    return reporter;
  },
};
