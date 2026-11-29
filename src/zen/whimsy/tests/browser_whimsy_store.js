/* Any copyright is dedicated to the Public Domain.
   https://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

// W32 perf (plan §4.5, lane P6): WhimsyStore writes a burst of changes as
// one atomic file write, keeps what was on disk, flushes every dirty store
// at quit and idle-daily, and coalesces sharedData flushes.

const { WhimsyStore } = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsyStore.sys.mjs");

const names = [];
function open(name, options) {
  names.push(name);
  return WhimsyStore.open(name, options);
}

registerCleanupFunction(async () => {
  for (const name of names) {
    await WhimsyStore._removeForTesting(name);
  }
});

add_task(async function one_write_per_burst() {
  const store = open("test-burst", { delayMs: 50 });
  await store.load();
  for (let i = 0; i < 100; i++) {
    store.set("count", i);
    store.update("total", n => n + 1, 0);
  }
  ok(store.dirty, "A change marks the store dirty");
  is(store.writeCount, 0, "and writes nothing right away");
  await TestUtils.waitForCondition(() => store.writeCount > 0 && !store.dirty, "The burst is written");
  is(store.writeCount, 1, "in one write");
  ok(!store._task.isArmed, "with nothing more queued");
  Assert.deepEqual(await IOUtils.readJSON(store.path), { count: 99, total: 100 }, "The file holds the last values");
  ok(!(await IOUtils.exists(`${store.path}.tmp`)), "and no temporary file is left");
  ok(store.path.startsWith(PathUtils.profileDir), "The file is in the profile");
  is(WhimsyStore.open("test-burst"), store, "One store per name");
  ok(WhimsyStore.report().some(r => r.name == "test-burst" && r.writes == 1), "report() lists it");
});

add_task(async function changes_before_load_keep_the_file() {
  const name = "test-early";
  const path = PathUtils.join(PathUtils.profileDir, WhimsyStore.DIR_NAME, `${name}.json`);
  await IOUtils.makeDirectory(PathUtils.parent(path), { ignoreExisting: true });
  await IOUtils.writeJSON(path, { kept: "yes", gone: 1 });
  const store = open(name, { delayMs: 50 });
  store.set("added", 2);
  store.delete("gone");
  is(store.get("added"), 2, "A change reads back before the file loads");
  await store.flush();
  Assert.deepEqual(await IOUtils.readJSON(path), { kept: "yes", added: 2 }, "The file keeps what it had, with the changes");
  is(store.get("kept"), "yes", "and the store reads the file's values");
  store.delete("missing");
  ok(!store.dirty, "Deleting what isn't there changes nothing");
});

add_task(async function quit_flushes_dirty_stores() {
  const store = open("test-quit");
  await store.load();
  store.set("at", "quit");
  ok(store._task.isArmed, "The default write waits");
  // The observer itself, not a broadcast: the rest of the browser mustn't
  // think it is quitting.
  WhimsyStore.observe(null, "quit-application-granted");
  await TestUtils.waitForCondition(() => store.writeCount == 1 && !store.dirty, "quit-application-granted writes it");
  Assert.deepEqual(await IOUtils.readJSON(store.path), { at: "quit" }, "with the change");

  store.set("at", "idle");
  WhimsyStore.observe(null, "idle-daily");
  await TestUtils.waitForCondition(() => store.writeCount == 2 && !store.dirty, "idle-daily writes it");

  store.set("at", "maintenance");
  await WhimsyStore.flushAll();
  is(store.writeCount, 3, "flushAll writes it");
  await WhimsyStore.flushAll();
  is(store.writeCount, 3, "and a clean store isn't written again");
  Assert.deepEqual(await IOUtils.readJSON(store.path), { at: "maintenance" }, "The file has the last value");
});

add_task(async function compressed_store() {
  const store = open("test-lz4", { delayMs: 50, compress: true });
  await store.load();
  store.set("big", "x".repeat(1000));
  await store.flush();
  ok(store.path.endsWith(".json.lz4"), "A compressed store is .json.lz4");
  Assert.deepEqual(await IOUtils.readJSON(store.path, { decompress: true }), { big: "x".repeat(1000) }, "and reads back");
});

add_task(async function bad_names_are_refused() {
  Assert.throws(() => WhimsyStore.open("../escape"), /bad store name/, "A path in the name is refused");
  Assert.throws(() => WhimsyStore.open(""), /bad store name/, "An empty name is refused");
});

add_task(async function shared_data_flushes_coalesce() {
  const first = WhimsyStore.flushSharedData();
  const second = WhimsyStore.flushSharedData();
  is(first, second, "Flushes asked for in one turn are one flush");
  await first;
  const third = WhimsyStore.flushSharedData();
  isnot(third, first, "A later ask is a new flush");
  await third;
});

add_task(async function maintenance_tier_flushes() {
  const { WhimsyScheduler } = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsyScheduler.sys.mjs");
  const store = open("test-maintenance");
  await store.load();
  const job = WhimsyScheduler.stats().jobs.find(j => j.id == "store-flush");
  ok(job, "Opening a store schedules one flush job");
  is(job.priority, "maintenance", "in the maintenance tier");

  // Plugged in for the test: maintenance skips in Low Power Mode.
  const lowPower = WhimsyScheduler._lowPowerTest;
  WhimsyScheduler._lowPowerTest = false;
  registerCleanupFunction(() => (WhimsyScheduler._lowPowerTest = lowPower));

  const before = store.writeCount;
  store.set("at", "maintenance tier");
  WhimsyScheduler.wake("store-flush");
  await TestUtils.waitForCondition(() => store.writeCount == before + 1 && !store.dirty, "The job writes the dirty store");
  Assert.deepEqual(await IOUtils.readJSON(store.path), { at: "maintenance tier" }, "with the change");
});
