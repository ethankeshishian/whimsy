/* Any copyright is dedicated to the Public Domain.
   https://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

// wave6: the Archive keeps every tab (not just SessionStore's newest 25)
// in its own store, until Clear Archive. Restoring by any route takes the
// tab out of the Archive.

const { WhimsyArchive, ID_KEY } = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsyArchive.sys.mjs");
const { SessionStore } = ChromeUtils.importESModule("moz-src:///browser/components/sessionstore/SessionStore.sys.mjs");

const BASE = "https://example.com/?archive-store-";

async function openAndClose(n) {
  const tab = await BrowserTestUtils.openNewForegroundTab(gBrowser, BASE + n);
  BrowserTestUtils.removeTab(tab);
  await TestUtils.waitForCondition(() => WhimsyArchive.listEntries(window).some(e => e.url == BASE + n), `Tab ${n} is archived`);
}

add_setup(async function () {
  WhimsyArchive.clear(window, { confirm: false });
  registerCleanupFunction(() => WhimsyArchive.clear(window, { confirm: false }));
});

add_task(async function test_keeps_more_than_sessionstore() {
  await SpecialPowers.pushPrefEnv({ set: [["browser.sessionstore.max_tabs_undo", 2]] });
  for (let i = 0; i < 4; i++) {
    await openAndClose(i);
  }
  ok(SessionStore.getClosedTabDataForWindow(window).length <= 2, "SessionStore keeps only its cap");
  const urls = WhimsyArchive.listEntries(window).map(e => e.url);
  for (let i = 0; i < 4; i++) {
    ok(urls.includes(BASE + i), `The Archive still has tab ${i}`);
  }
  is(urls[0], BASE + 3, "Newest first");
  ok(WhimsyArchive.listEntries(window, { query: "store-2" }).every(e => e.url == BASE + 2), "Search filters by URL");

  // Tab 0 fell out of SessionStore's list; it comes back from the store.
  const oldest = WhimsyArchive.listEntries(window).find(e => e.url == BASE + 0);
  is(typeof oldest.closedId, "string", "Stored entries use the archive id");
  const tab = WhimsyArchive.restore(window, oldest.closedId);
  ok(tab, "Restored from the store");
  await TestUtils.waitForCondition(() => tab.linkedBrowser.currentURI.spec == BASE + 0, "With its page");
  is(gBrowser.selectedTab, tab, "Selected");
  ok(!WhimsyArchive.listEntries(window).some(e => e.url == BASE + 0), "It left the Archive");
  BrowserTestUtils.removeTab(tab);
  await SpecialPowers.popPrefEnv();
});

add_task(async function test_reopen_closed_tab_leaves_archive() {
  await openAndClose("undo");
  const closed = SessionStore.getClosedTabDataForWindow(window)[0];
  ok(closed.state.extData?.[ID_KEY], "SessionStore's copy carries the archive id");
  const tab = SessionStore.undoCloseTab(window, 0);
  await TestUtils.waitForCondition(
    () => !WhimsyArchive.listEntries(window).some(e => e.url == BASE + "undo"),
    "Cmd+Shift+T takes it out of the Archive"
  );
  ok(!SessionStore.getCustomTabValue(tab, ID_KEY), "The reopened tab drops the id");
  BrowserTestUtils.removeTab(tab);
});

add_task(async function test_persists_to_profile() {
  await openAndClose("disk");
  await WhimsyArchive.store._save();
  const data = await IOUtils.readJSON(PathUtils.join(PathUtils.profileDir, "whimsy-archive.json"));
  ok(data.entries.some(e => e.url == BASE + "disk" && e.state?.entries?.length), "Saved with its history");
  ok(!data.entries.some(e => "formdata" in e.state || "storage" in e.state), "No form data or session storage");
});

add_task(async function test_clear_archive() {
  await openAndClose("clear");
  const menuItem = document.getElementById("menu_whimsyClearArchive");
  ok(menuItem, "History menu has Clear Archive");
  ok(document.getElementById("menu_whimsyViewArchive"), "and View Archive…");
  is(menuItem.getAttribute("command"), "cmd_whimsyClearArchive", "Runs the command");
  ok(WhimsyArchive.clear(window, { confirm: false }), "Cleared");
  is(WhimsyArchive.listEntries(window).length, 0, "The Archive is empty");
  is(SessionStore.getClosedTabDataForWindow(window).length, 0, "So is Reopen Closed Tab's list");
});

add_task(async function test_switch_off_stops_recording() {
  await SpecialPowers.pushPrefEnv({ set: [["whimsy.feature.archive-view", false]] });
  const tab = await BrowserTestUtils.openNewForegroundTab(gBrowser, BASE + "off");
  BrowserTestUtils.removeTab(tab);
  ok(!WhimsyArchive.storedEntries.some(e => e.url == BASE + "off"), "Nothing stored with the switch off");
  await SpecialPowers.popPrefEnv();
});

// The Archive as the next start would read it, from both of its files.
async function fromDisk() {
  await WhimsyArchive.writeLines();
  const path = PathUtils.join(PathUtils.profileDir, "whimsy-archive.json");
  const data = (await IOUtils.exists(path)) ? await IOUtils.readJSON(path) : { entries: [] };
  WhimsyArchive.readChanges(data);
  return data.entries;
}

function onDisk() {
  return Promise.all(
    [PathUtils.join(PathUtils.profileDir, "whimsy-archive.json"), WhimsyArchive.changesPath].map(async path =>
      (await IOUtils.exists(path)) ? IOUtils.readUTF8(path) : ""
    )
  );
}

add_task(async function test_one_tab_is_saved_on_its_own() {
  await openAndClose("whole");
  WhimsyArchive.store._saver.disarm();
  await WhimsyArchive.store._save();
  const [before, none] = await onDisk();
  is(none, "", "A whole save leaves no added lines");

  await openAndClose("added-1");
  await openAndClose("added-2");
  const tab = SessionStore.undoCloseTab(window, 0);
  await TestUtils.waitForCondition(() => !WhimsyArchive.listEntries(window).some(e => e.url == BASE + "added-2"), "Reopened");
  await WhimsyArchive.writeLines();
  ok(!WhimsyArchive.store._saver.isArmed, "No whole save is due");
  const [whole, lines] = await onDisk();
  is(whole, before, "The store wasn't written again");
  is(lines.split("\n").filter(Boolean).length, 3, "Two closed tabs and one reopened tab: three lines");
  Assert.deepEqual(await fromDisk(), JSON.parse(JSON.stringify(WhimsyArchive.storedEntries)), "The next start reads the same Archive, in the same order");

  // Power lost in the middle of a line, then another tab.
  await IOUtils.writeUTF8(WhimsyArchive.changesPath, '\n{"of":"x","entry":{"id":"cut', { mode: "append" });
  BrowserTestUtils.removeTab(tab);
  await openAndClose("after-cut");
  Assert.deepEqual(await fromDisk(), JSON.parse(JSON.stringify(WhimsyArchive.storedEntries)), "A line cut short costs only itself");
});

add_task(async function test_forgotten_tabs_stay_forgotten() {
  await openAndClose("forget-me");
  await WhimsyArchive.writeLines();
  const [, stale] = await onDisk();
  ok(stale.includes("forget-me"), "The tab was added as a line");
  await WhimsyArchive.purgeStored(state => state.entries.some(e => e.url.includes("forget-me")));
  ok(!(await onDisk()).join("").includes("forget-me"), "Neither file has it after a purge");

  // A crash between writing the store and deleting the lines.
  await IOUtils.writeUTF8(WhimsyArchive.changesPath, stale);
  ok(!(await fromDisk()).some(e => e.url.includes("forget-me")), "Lines older than the store are ignored");
  await IOUtils.remove(WhimsyArchive.changesPath);

  await openAndClose("reopened");
  WhimsyArchive.store._saver.disarm();
  await WhimsyArchive.store._save();
  const tab = SessionStore.undoCloseTab(window, 0);
  await TestUtils.waitForCondition(() => !WhimsyArchive.listEntries(window).some(e => e.url == BASE + "reopened"), "Reopened");
  await WhimsyArchive.purgeStored(() => false);
  ok(!(await onDisk()).join("").includes("reopened"), "A purge also drops a tab that had been reopened");
  BrowserTestUtils.removeTab(tab);

  // The same while the reopened tab's line is still being written.
  await openAndClose("mid-write");
  WhimsyArchive.store._saver.disarm();
  await WhimsyArchive.store._save();
  let go;
  WhimsyArchive.inTurn(() => new Promise(resolve => (go = resolve)));
  const second = SessionStore.undoCloseTab(window, 0);
  await TestUtils.waitForCondition(() => WhimsyArchive._lines.length, "Reopened, with its line waiting");
  go();
  for (let i = 0; WhimsyArchive._lines.length && i < 1000; i++) {
    await null;
  }
  ok(!WhimsyArchive._lines.length && !WhimsyArchive._changes, "The line is being written");
  await WhimsyArchive.purgeStored(() => false);
  ok(!(await onDisk()).join("").includes("mid-write"), "A purge in that moment drops it too");
  BrowserTestUtils.removeTab(second);

  await openAndClose("one");
  WhimsyArchive.forget(window, WhimsyArchive.listEntries(window).find(e => e.url == BASE + "one").closedId);
  ok(WhimsyArchive.store._saver.isArmed, "Removing one tab from the Archive writes the store");
  WhimsyArchive.store._saver.disarm();
  await WhimsyArchive.store._save();
  ok(!(await onDisk()).join("").includes(BASE + "one"), "So it leaves the disk");
});

// A whole save that can't work: the folder it's meant for is a file. (A
// folder that's only missing would be created.)
async function failWholeSave(during = () => {}) {
  const { store } = WhimsyArchive;
  const path = store.path;
  const notFolder = PathUtils.join(PathUtils.profileDir, "whimsy-not-a-folder");
  await IOUtils.writeUTF8(notFolder, "");
  store._saver.disarm();
  store.path = PathUtils.join(notFolder, "archive.json");
  try {
    const saved = store._save();
    await during();
    await saved;
  } finally {
    store.path = path;
    await IOUtils.remove(notFolder);
  }
  ok(WhimsyArchive._unsaved, "The whole save failed");
}

add_task(async function test_failed_write_is_made_up_for() {
  const { store } = WhimsyArchive;
  await failWholeSave();
  await openAndClose("after-failure");
  ok(store._saver.isArmed, "After a failed save, the next tab writes the store");
  store._saver.disarm();
  await store._save();
  Assert.deepEqual(await fromDisk(), JSON.parse(JSON.stringify(WhimsyArchive.storedEntries)), "Nothing is missing");
  await openAndClose("after-recovery");
  await WhimsyArchive.writeLines();
  ok(!store._saver.isArmed, "Then tabs are added as lines again");
});

// Quitting after a failed save must not lose the tabs closed around it.
add_task(async function test_failed_writes_lose_no_tab() {
  const { store } = WhimsyArchive;
  store._saver.disarm();
  await store._save();

  // The whole save fails with a closed tab still waiting for its line.
  let go;
  WhimsyArchive.inTurn(() => new Promise(resolve => (go = resolve)));
  await failWholeSave(async () => {
    await openAndClose("waiting");
    go();
  });
  await WhimsyArchive._writes;
  store._saver.disarm();
  ok((await onDisk())[1].includes("waiting"), "The waiting tab is on disk without another save");

  // Adding a line fails, then so does the whole save meant to make up for it.
  await store._save();
  await IOUtils.makeDirectory(WhimsyArchive.changesPath);
  await openAndClose("no-line");
  await TestUtils.waitForCondition(() => store._saver.isArmed, "A line that fails asks for a whole save");
  await failWholeSave();
  await WhimsyArchive._writes;
  await IOUtils.remove(WhimsyArchive.changesPath);
  Assert.deepEqual(await fromDisk(), JSON.parse(JSON.stringify(WhimsyArchive.storedEntries)), "The tab is still written once there's a way to");
  store._saver.disarm();
  await store._save();

  // A tab forgotten before it reached the disk doesn't get there this way.
  WhimsyArchive.inTurn(() => new Promise(resolve => (go = resolve)));
  await failWholeSave(async () => {
    await openAndClose("never-written");
    WhimsyArchive.store.data.entries = WhimsyArchive.storedEntries.filter(e => !e.url.includes("never-written"));
    go();
  });
  await WhimsyArchive._writes;
  store._saver.disarm();
  ok(!(await onDisk()).join("").includes("never-written"), "A forgotten tab isn't written when the save fails");
  await store._save();
});
