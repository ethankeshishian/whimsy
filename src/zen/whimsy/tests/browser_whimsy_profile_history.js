/* Any copyright is dedicated to the Public Domain.
   https://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

// wave5/profiles, phase 3: history per profile. Visits remember the
// profile they happened in (not the URL: the sidecar never copies URLs);
// the Library query and the address bar only show the current profile's
// pages; history from before profiles is Default's. A view filter, not
// isolation: "All Profiles" still shows everything.

const { WhimsySpaceHistory: SpaceHistory } = ChromeUtils.importESModule(
  "resource:///modules/whimsy/WhimsySpaceHistory.sys.mjs"
);
const { WhimsyProfiles } = ChromeUtils.importESModule(
  "resource:///modules/whimsy/WhimsyProfiles.sys.mjs"
);
const { WhimsyProfileHistory } = ChromeUtils.importESModule(
  "resource:///modules/whimsy/WhimsyProfileHistory.sys.mjs"
);
const { ContextualIdentityService } = ChromeUtils.importESModule(
  "moz-src:///toolkit/components/contextualidentity/ContextualIdentityService.sys.mjs"
);
const { PlacesUtils: HistoryPlaces } = ChromeUtils.importESModule(
  "resource://gre/modules/PlacesUtils.sys.mjs"
);
const { UrlbarTestUtils } = ChromeUtils.importESModule(
  "resource://testing-common/UrlbarTestUtils.sys.mjs"
);

const HOST = "profile-history.example.com";
let work, workKey;

add_setup(async function () {
  await SpecialPowers.pushPrefEnv({ set: [
    ["whimsy.feature.space-history", true], ["places.history.enabled", true],
    ["browser.urlbar.suggest.searches", false], ["browser.urlbar.autoFill", false],
  ] });
  SpaceHistory.initWindow(window);
  WhimsyProfileHistory.init();
  work = WhimsyProfiles.create("Whimsy History Work");
  workKey = WhimsyProfiles.keyFor(work);
  registerCleanupFunction(async () => {
    SpaceHistory._candidates = [];
    await HistoryPlaces.history.removeByFilter({ host: HOST });
    await SpaceHistory.enqueue(() => SpaceHistory.prune());
    ContextualIdentityService.remove(work);
  });
});

async function visitIn(path, profile, offset) {
  const url = `https://${HOST}/${path}`;
  const date = new Date(Date.now() - 10000 + offset);
  await HistoryPlaces.history.insert({ url, title: `Profile history ${path}`,
    visits: [{ date, transition: HistoryPlaces.history.TRANSITION_TYPED }] });
  const db = await HistoryPlaces.promiseDBConnection();
  const rows = await db.execute(`SELECT v.id, p.guid FROM moz_historyvisits v
    JOIN moz_places p ON p.id = v.place_id WHERE p.url = :url AND v.visit_date = :time`,
  { url, time: date.getTime() * 1000 });
  const visit = { id: rows[0].getResultByName("id"),
    guid: rows[0].getResultByName("guid"), time: date.getTime(), url };
  SpaceHistory._candidates = profile ? [{ url, time: visit.time, spaceId: `space-${profile}`,
    spaceName: "Space", profile }] : [];
  await SpaceHistory.enqueue(() => SpaceHistory.recordVisit(visit));
  return visit;
}

add_task(async function visits_remember_their_profile() {
  const workVisit = await visitIn("work", workKey, 0);
  await visitIn("home", "default", 100);
  await visitIn("old", null, 200);
  const record = (await SpaceHistory.file()).data.visits[workVisit.id];
  is(record.profile, workKey, "The visit carries the profile key");
  ok(!("url" in record), "…and still no copy of the URL");

  const inWork = await SpaceHistory.query({ profile: workKey, search: HOST });
  Assert.deepEqual(inWork.map(v => v.url), [`https://${HOST}/work`], "Work sees only its own page");
  const inDefault = (await SpaceHistory.query({ profile: "default", search: HOST })).map(v => v.url);
  ok(inDefault.includes(`https://${HOST}/home`) && inDefault.includes(`https://${HOST}/old`),
    "Default sees its pages and history from before profiles");
  ok(!inDefault.includes(`https://${HOST}/work`), "…but not Work's");
  is((await SpaceHistory.query({ search: HOST })).length, 3, "All Profiles shows everything");
});

add_task(async function two_spaces_one_profile_still_attributed() {
  const url = `https://${HOST}/shared`;
  const date = new Date();
  await HistoryPlaces.history.insert({ url, title: "Shared",
    visits: [{ date, transition: HistoryPlaces.history.TRANSITION_LINK }] });
  const db = await HistoryPlaces.promiseDBConnection();
  const [row] = await db.execute(`SELECT v.id, p.guid FROM moz_historyvisits v
    JOIN moz_places p ON p.id = v.place_id WHERE p.url = :url`, { url });
  const visit = { id: row.getResultByName("id"), guid: row.getResultByName("guid"),
    time: date.getTime(), url };
  SpaceHistory._candidates = ["a", "b"].map(spaceId => ({ url, time: visit.time, spaceId,
    spaceName: spaceId, profile: workKey }));
  await SpaceHistory.enqueue(() => SpaceHistory.recordVisit(visit));
  const record = (await SpaceHistory.file()).data.visits[visit.id];
  is(record?.spaceId, null, "The space stays unknown");
  is(record?.profile, workKey, "The profile is still known");
});

add_task(async function index_rules() {
  await SpaceHistory.enqueue(() => SpaceHistory.prune());
  ok(WhimsyProfileHistory.visibleIn(workKey, `https://${HOST}/work`), "Work page in Work");
  ok(!WhimsyProfileHistory.visibleIn("default", `https://${HOST}/work`), "…not in Default");
  ok(WhimsyProfileHistory.visibleIn("default", `https://${HOST}/old`), "Unattributed → Default");
  ok(!WhimsyProfileHistory.visibleIn(workKey, `https://${HOST}/old`), "…never in another profile");
  ok(WhimsyProfileHistory.visibleIn(workKey, `https://${HOST}/`, { origin: true }),
    "Autofill: the origin was visited in Work");
});

add_task(async function address_bar_filters_by_the_tab_profile() {
  const urls = async () => {
    const out = [];
    for (let i = 0; i < UrlbarTestUtils.getResultCount(window); i++) {
      out.push((await UrlbarTestUtils.getDetailsOfResultAt(window, i)).url);
    }
    await UrlbarTestUtils.promisePopupClose(window);
    return out;
  };
  // Type in a Work tab the way a user would: in a space of the Work profile,
  // where the new tab gets Work's container. The load listener goes on
  // before the page can load.
  const home = gZenWorkspaces.getActiveWorkspace();
  const space = await gZenWorkspaces.createAndSaveWorkspace("History Work", undefined, true, work);
  await gZenWorkspaces.changeWorkspace(space);
  const url = "https://example.com/";
  const tab = BrowserTestUtils.addTab(gBrowser, url, { userContextId: work });
  const loaded = BrowserTestUtils.browserLoaded(tab.linkedBrowser, false, url);
  gBrowser.selectedTab = tab;
  await loaded;
  is(tab.userContextId, work, "The tab is in Work's container");
  is(tab.getAttribute("zen-workspace-id"), space.uuid, "…in the Work space");
  is(gBrowser.selectedBrowser.getAttribute("usercontextid"), String(work), "Typing in a Work tab");
  try {
    await UrlbarTestUtils.promiseAutocompleteResultPopup({ window, waitForFocus: SimpleTest.waitForFocus,
      value: "Profile history" });
    const inWork = await urls();
    ok(inWork.includes(`https://${HOST}/work`), "Work's page is suggested in a Work tab");
    ok(!inWork.includes(`https://${HOST}/home`), "Default's page is not");
    ok(!inWork.includes(`https://${HOST}/old`), "Nor history from before profiles");
  } finally {
    BrowserTestUtils.removeTab(tab);
    await gZenWorkspaces.changeWorkspace(home);
    await gZenWorkspaces.removeWorkspace(space.uuid);
  }

  const plain = await BrowserTestUtils.openNewForegroundTab(gBrowser, "about:blank");
  try {
    await UrlbarTestUtils.promiseAutocompleteResultPopup({ window, waitForFocus: SimpleTest.waitForFocus,
      value: "Profile history" });
    const inDefault = await urls();
    ok(inDefault.includes(`https://${HOST}/home`) && inDefault.includes(`https://${HOST}/old`),
      "Default suggests its own and older pages");
    ok(!inDefault.includes(`https://${HOST}/work`), "…not Work's");

    await SpecialPowers.pushPrefEnv({ set: [["whimsy.feature.space-profiles", false]] });
    await UrlbarTestUtils.promiseAutocompleteResultPopup({ window, waitForFocus: SimpleTest.waitForFocus,
      value: "Profile history" });
    ok((await urls()).includes(`https://${HOST}/work`), "Feature off: no filtering");
    await SpecialPowers.popPrefEnv();
  } finally {
    BrowserTestUtils.removeTab(plain);
  }
});

async function writeNow(file) {
  file._saver.disarm();
  await file._save();
}

// A page visited here goes into the index by itself; only another device's
// pages rebuild it. Either way it matches a whole rebuild.
add_task(async function index_stays_exact_without_rebuilding_for_each_page() {
  const { WhimsySyncedMap } = ChromeUtils.importESModule(
    "resource:///modules/whimsy/WhimsyProfileSync.sys.mjs"
  );
  const file = await SpaceHistory.file();
  const map = SpaceHistory.placeProfiles;
  const prefBefore = Services.prefs.getStringPref(map.pref, undefined);
  const maxBefore = map.maxEntries;
  const realRebuild = SpaceHistory.rebuildIndex;
  let rebuilds = 0;
  SpaceHistory.rebuildIndex = function (...args) {
    rebuilds++;
    return realRebuild.apply(this, args);
  };
  const settle = () => SpaceHistory.enqueue(() => {});
  const plain = index => [...index].map(([key, set]) => [key, [...set].sort()])
    .sort(([a], [b]) => (a < b ? -1 : 1));
  const check = async (change, expected, message) => {
    await settle();
    rebuilds = 0;
    await change();
    await settle();
    is(rebuilds, expected, `${message}: index rebuilds`);
    const index = [plain(SpaceHistory._urlProfiles), plain(SpaceHistory._originProfiles)];
    await realRebuild.call(SpaceHistory, file);
    Assert.deepEqual(index, [plain(SpaceHistory._urlProfiles), plain(SpaceHistory._originProfiles)],
      `${message}: same as a whole rebuild`);
  };
  // recordVisit() leaves the map out under automation.
  const visitAndRemember = async (path, profile, offset) => {
    const visit = await visitIn(path, profile, offset);
    map.set(visit.guid, [profile]);
    map.sync();
    return visit;
  };
  const incoming = entries => Services.prefs.setStringPref(map.pref,
    JSON.stringify({ ...map.readPref(), ...entries }));
  const pageOnly = async path => {
    const url = `https://${HOST}/${path}`;
    await HistoryPlaces.history.insert({ url, visits: [{ date: new Date() }] });
    return (await HistoryPlaces.history.fetch(url)).guid;
  };
  try {
    WhimsySyncedMap.restoreForTesting(map.pref, undefined);
    await check(() => visitAndRemember("exact-1", workKey, 300), 0, "A first visit here");
    const remote = await pageOnly("exact-remote");
    await check(() => incoming({ [remote]: [[workKey], Date.now()] }), 1, "A page from another device");
    ok(SpaceHistory.profilesFor(`https://${HOST}/exact-remote`)?.has(workKey), "It is in the index");
    await check(() => incoming({ [remote]: [null, Date.now() + 5] }), 1, "Its removal there");
    ok(!SpaceHistory.profilesFor(`https://${HOST}/exact-remote`), "It leaves the index");

    // The pref changed underneath, and a visit here is what notices.
    const late = await pageOnly("exact-late");
    await check(async () => {
      map._writing++;
      incoming({ [late]: [["default"], Date.now()] });
      map._writing--;
      await visitAndRemember("exact-2", "default", 400);
    }, 1, "A visit here that brings in another device's page");
    ok(SpaceHistory.profilesFor(`https://${HOST}/exact-late`)?.has("default"), "It is in the index");

    // A full map drops its oldest page for each new one.
    const makeOldest = guid => {
      map.file.data.entries[guid][1] = Date.now() - 86400000;
      map._writing++;
      Services.prefs.setStringPref(map.pref, JSON.stringify(map.file.data.entries));
      map._writing--;
    };
    map.maxEntries = Object.keys(map.file.data.entries).length;
    const visited = await HistoryPlaces.history.fetch(`https://${HOST}/exact-1`);
    makeOldest(visited.guid);
    await check(() => visitAndRemember("exact-3", workKey, 500), 0, "Dropping a page visited here");
    is(map.get(visited.guid), undefined, "The oldest page was dropped");
    ok(SpaceHistory.profilesFor(`https://${HOST}/exact-1`)?.has(workKey), "...and its visit still counts");
    makeOldest(late);
    await check(() => visitAndRemember("exact-4", workKey, 600), 1, "Dropping a page only visited elsewhere");
    ok(!SpaceHistory.profilesFor(`https://${HOST}/exact-late`), "It leaves the index");
    map.maxEntries = maxBefore;

    // Firefox Sync brings the page map first and the history after it.
    const early = "whimsyEarly1";
    await check(() => incoming({ [early]: [[workKey], Date.now()] }), 1, "A page that isn't in history yet");
    await check(async () => {
      await HistoryPlaces.history.insert({ guid: early, url: `https://${HOST}/exact-early`,
        visits: [{ date: new Date() }] });
      is((await HistoryPlaces.history.fetch(early)).url.href, `https://${HOST}/exact-early`, "It arrives");
    }, 0, "Its history arriving");
    ok(SpaceHistory.profilesFor(`https://${HOST}/exact-early`)?.has(workKey), "It is in the index");
    await check(() => HistoryPlaces.history.remove(early), 1, "Deleting it, with no visit recorded here");
    ok(!SpaceHistory.profilesFor(`https://${HOST}/exact-early`), "It leaves the index");

    // Launch: the index is new, so checking for removed pages can leave it.
    const launch = () => SpaceHistory.enqueue(() => SpaceHistory.prune({ atLaunch: true }));
    await writeNow(file);
    await check(launch, 0, "A launch with nothing removed");
    ok(!file._saver.isArmed, "...and nothing to write");
    file.data.visits[99999999] = { id: 99999999, time: 1, guid: "whimsyGone01", spaceId: "a", spaceName: "a", profile: workKey };
    await check(launch, 1, "A launch after a page was removed");
    ok(!file.data.visits[99999999], "...drops its visit");
    ok(file._saver.isArmed, "...and writes the file");
    await writeNow(file);
  } finally {
    map.maxEntries = maxBefore;
    SpaceHistory.rebuildIndex = realRebuild;
    WhimsySyncedMap.restoreForTesting(map.pref, prefBefore);
    await settle();
  }
});
