/* Any copyright is dedicated to the Public Domain.
   https://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

// W32 perf (plan §4.4, lane P6): WhimsyCache is bounded (entries, bytes,
// age), gives memory back on "memory-pressure", reports each cache by name
// only, and the features moved onto it keep behaving as before.

const { WhimsyCache } = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsyCache.sys.mjs");

const made = [];
function make(name, options) {
  const cache = WhimsyCache.create(`test-${name}`, options);
  made.push(cache);
  return cache;
}

function heapMinimize() {
  Services.obs.notifyObservers(null, "memory-pressure", "heap-minimize");
}

registerCleanupFunction(() => {
  for (const cache of made) {
    cache.destroy();
  }
});

add_task(async function lru_keeps_the_most_recent() {
  const cache = make("lru", { maxEntries: 3 });
  cache.set("a", 1).set("b", 2).set("c", 3);
  is(cache.get("a"), 1, "a is there");
  cache.set("d", 4);
  is(cache.size, 3, "Never more than maxEntries");
  ok(!cache.has("b"), "The least recently used entry went first");
  ok(cache.has("a") && cache.has("c") && cache.has("d"), "The recent ones stay");
  Assert.deepEqual([...cache.keys()], ["c", "a", "d"], "Order is recency, oldest first");
  is(cache.peek("c"), 3, "peek reads");
  Assert.deepEqual([...cache.keys()], ["c", "a", "d"], "without touching recency");
  ok(cache.delete("c"), "delete says it removed");
  ok(!cache.delete("c"), "and says so when there was nothing");
  is(WhimsyCache.get("test-lru"), cache, "The cache is registered by name");
  cache.destroy();
  is(WhimsyCache.get("test-lru"), null, "destroy unregisters it");
});

add_task(async function entries_age_out() {
  const cache = make("ttl", { maxEntries: 10, ttlMs: 30 });
  cache.set("a", { x: 1 });
  is(cache.get("a")?.x, 1, "A fresh entry reads");
  await TestUtils.waitForCondition(() => !cache.has("a"), "The entry ages out");
  is(cache.get("a"), undefined, "and reads as missing");
  is(cache.size, 0, "and is dropped");
});

add_task(async function byte_budget() {
  const cache = make("bytes", { maxEntries: 100, maxBytes: 1000, sizeOf: v => v.length });
  cache.set("a", "x".repeat(400)).set("b", "x".repeat(400));
  is(cache.bytes, 800, "Bytes are counted with the sizeOf hook");
  cache.set("c", "x".repeat(400));
  ok(!cache.has("a"), "Over budget the oldest goes");
  is(cache.bytes, 800, "and the count follows");
  cache.set("big", "x".repeat(5000));
  is(cache.size, 1, "One entry over budget alone stays, alone");
  ok(cache.has("big"), "the newest");
});

add_task(async function low_memory_keeps_a_quarter() {
  const copy = make("pressure-copy", { maxEntries: 100 });
  const state = make("pressure-state", { maxEntries: 100, pressure: false });
  for (let i = 0; i < 8; i++) {
    copy.set(i, i);
    state.set(i, i);
  }
  WhimsyCache.onMemoryPressure("low-memory");
  is(copy.size, 8 * WhimsyCache.LOW_MEMORY_KEEP, "A cache keeps a quarter on low memory");
  Assert.deepEqual([...copy.keys()], [6, 7], "the newest");
  is(state.size, 8, "A pressure: false cache keeps everything");
});

add_task(async function heap_minimize_empties_caches() {
  const copy = make("minimize-copy", { maxEntries: 100 });
  const state = make("minimize-state", { maxEntries: 100, pressure: false });
  copy.set("a", 1);
  state.set("a", 1);
  heapMinimize();
  is(copy.size, 0, "The memory-pressure observer empties a cache on heap-minimize");
  is(state.size, 1, "but leaves a pressure: false cache");
});

add_task(async function memory_report_names_only() {
  const cache = make("report/x", { maxEntries: 10 });
  cache.set("https://secret.example/path?token=1", "value");
  const reporter = WhimsyCache._reporter;
  ok(reporter, "An about:memory reporter is registered");
  const rows = [];
  reporter.collectReports((process, path, kind, units, amount) => rows.push({ path, kind, units, amount }), null, false);
  const entries = rows.find(r => r.path == "whimsy-caches/test-report\\x/entries");
  const bytes = rows.find(r => r.path == "whimsy-caches/test-report\\x/bytes");
  ok(entries, "Each cache has an entries row");
  is(entries?.amount, 1, "with its count");
  is(entries?.units, Ci.nsIMemoryReporter.UNITS_COUNT, "as a count");
  ok(bytes?.amount > 0, "and an estimated bytes row");
  is(bytes?.kind, Ci.nsIMemoryReporter.KIND_OTHER, "outside explicit (it is part of the JS heap)");
  ok(!rows.some(r => r.path.includes("secret")), "No key reaches the report");
  const data = WhimsyCache.report().find(r => r.name == "test-report/x");
  is(data?.entries, 1, "report() gives the same as data");
  ok(!JSON.stringify(WhimsyCache.report()).includes("secret"), "with no keys or values");
});

// The feature caches moved in lane P6.

add_task(async function hover_card_meta_is_a_cache() {
  const { WhimsyHoverCards } = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsyHoverCards.sys.mjs");
  let fetches = 0;
  WhimsyHoverCards.setTestFetcher(async () => {
    fetches++;
    return { text: "<html><head><title>Whimsy cache test article</title></head><body></body></html>" };
  });
  try {
    const url = "https://example.com/whimsy-cache-test";
    is((await WhimsyHoverCards.linkMeta(window, url)).title, "Whimsy cache test article", "A link's title is read");
    is((await WhimsyHoverCards.linkMeta(window, url)).title, "Whimsy cache test article", "and read again");
    is(fetches, 1, "from memory the second time");
    const cache = WhimsyCache.get("hover-card-meta");
    ok(cache, "Hover cards' link details are a WhimsyCache");
    is(cache?.maxEntries, 60, "capped at 60 links");
    is(cache?.ttlMs, 30 * 60 * 1000, "for 30 minutes each");
    heapMinimize();
    is((await WhimsyHoverCards.linkMeta(window, url)).title, "Whimsy cache test article", "After heap-minimize the title still reads");
    is(fetches, 2, "fetched again");
  } finally {
    WhimsyHoverCards.setTestFetcher(null);
  }
});

add_task(async function email_alias_status_is_a_cache() {
  const { WhimsyEmailAliases } = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsyEmailAliases.sys.mjs");
  WhimsyEmailAliases.clearStatus();
  // The test profile has no iCloud cookie: signed out, with no request.
  is((await WhimsyEmailAliases.iCloudStatus(0)).state, "signed-out", "Signed out");
  const cache = WhimsyCache.get("email-alias-status");
  ok(cache, "iCloud status is a WhimsyCache");
  is(cache?.size, 1, "remembered for the container");
  is(cache?.ttlMs, 60 * 1000, "for a minute");
  is((await WhimsyEmailAliases.iCloudStatus(0)).state, "signed-out", "A second look reads the same");
  heapMinimize();
  is(cache?.size, 0, "heap-minimize gives it back");
  is((await WhimsyEmailAliases.iCloudStatus(0)).state, "signed-out", "and the next look asks again");
  WhimsyEmailAliases.clearStatus();
  is(cache?.size, 0, "clearStatus empties it");
});

add_task(async function icon_pack_map_is_a_cache() {
  const { WhimsyIconPack } = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsyIconPack.sys.mjs");
  const first = await WhimsyIconPack.previewURL("lucide", "back");
  const cache = WhimsyCache.get("icon-pack-map");
  ok(cache, "The icon pack map is a WhimsyCache");
  is(cache?.size, 1, "holding the map once read");
  heapMinimize();
  is(cache?.size, 0, "heap-minimize gives it back");
  is(await WhimsyIconPack.previewURL("lucide", "back"), first, "The next preview reads the same URL");
  is(cache?.size, 1, "from the map read again");
});

add_task(async function passkey_back_off_is_kept_under_pressure() {
  const { WhimsyPasskeys } = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsyPasskeys.sys.mjs");
  const origin = "https://cache-test.example";
  WhimsyPasskeys._cancels.clear();
  try {
    for (let i = 0; i < 3; i++) {
      WhimsyPasskeys._noteCancel(origin);
    }
    ok(WhimsyPasskeys._blocked(origin), "Three cancels block the origin");
    const cache = WhimsyCache.get("passkey-cancels");
    ok(cache, "The back-off is a WhimsyCache");
    ok(!cache?.pressure, "that memory pressure leaves alone");
    is(cache?.ttlMs, 120_000, "and that forgets an origin once nothing of it can block");
    WhimsyCache.onMemoryPressure("low-memory");
    heapMinimize();
    ok(WhimsyPasskeys._blocked(origin), "Still blocked after memory pressure");
    ok(!WhimsyPasskeys._blocked("https://other.example"), "Another origin isn't");
    ok(!cache?.has("https://other.example"), "and leaves no entry behind");
  } finally {
    WhimsyPasskeys._cancels.clear();
  }
});

add_task(async function login_pending_profile_is_kept_under_pressure() {
  const { WhimsyProfilePasswords } = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsyProfilePasswords.sys.mjs");
  const origin = "https://cache-test.example";
  try {
    WhimsyProfilePasswords._pending.set(origin, { key: "work", time: Date.now() });
    const cache = WhimsyCache.get("login-pending-profiles");
    ok(cache, "A save prompt's profile is a WhimsyCache");
    ok(!cache?.pressure, "that memory pressure leaves alone");
    is(cache?.ttlMs, 30 * 60 * 1000, "kept as long as a prompt can sit open");
    heapMinimize();
    is(WhimsyProfilePasswords._pending.get(origin)?.key, "work", "Still there after heap-minimize");
  } finally {
    WhimsyProfilePasswords._pending.clear();
  }
});

add_task(async function ai_command_prompts_are_a_cache() {
  const { WhimsyAICommands } = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsyAICommands.sys.mjs");
  const before = WhimsyAICommands._promptOf;
  WhimsyAICommands._promptOf = null;
  try {
    const promptOf = WhimsyAICommands._promptOf;
    is(WhimsyCache.get("ai-command-prompts"), promptOf, "Reused prompts are a WhimsyCache");
    ok(!promptOf.pressure, "that memory pressure leaves alone");
    promptOf.set("msg42", "Summarize");
    heapMinimize();
    ok(WhimsyAICommands.reused({ id: "msg42" }), "An answer to a reused prompt still offers Save as a command");
  } finally {
    WhimsyAICommands._promptOf.clear();
    WhimsyAICommands._promptOf = before;
  }
});
