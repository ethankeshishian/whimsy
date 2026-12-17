/* Any copyright is dedicated to the Public Domain.
   https://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

// wave6/parity: history, open tabs and search results must reach the real
// view hook. Calling a controller stand-in hid the Firefox 159 regression.
const {
  dedupResults,
  DEDUP_HOSTS,
  getEngineFavicon,
  getSearchFavicon,
  KNOWN_ENGINE_FAVICONS,
  SEARCH_FAVICONS_FEATURE_PREF,
} = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsyCommandBar.sys.mjs");
const { UrlbarShared } = ChromeUtils.importESModule("chrome://browser/content/urlbar/UrlbarShared.mjs");
ChromeUtils.defineESModuleGetters(this, {
  PlacesTestUtils: "resource://testing-common/PlacesTestUtils.sys.mjs",
  PlacesUtils: "resource://gre/modules/PlacesUtils.sys.mjs",
  SearchTestUtils: "resource://testing-common/SearchTestUtils.sys.mjs",
  UrlbarTestUtils: "resource://testing-common/UrlbarTestUtils.sys.mjs",
});
SearchTestUtils.init(this);

const DEDUP_PREF = "whimsy.feature.command-bar-dedup";
const PR = "https://github.com/nodejs/node/pull/1";
const PR_TITLE = "deps: update openssl to 1.0.1j by indutny · Pull Request #1 · nodejs/node";
const visits = [
  { uri: PR + "#issuecomment-71359175", title: PR_TITLE },
  { uri: PR + "/commits", title: PR_TITLE },
  { uri: PR + "/files", title: PR_TITLE + " · GitHub" },
  { uri: PR, title: PR_TITLE },
  { uri: "https://github.com/nodejs/node/pull/2", title: "PR #2 · nodejs/node" },
  { uri: "https://notion.so/whimsy-dedup/a", title: "nodejs/node notes" },
  { uri: "https://notion.so/whimsy-dedup/b", title: "nodejs/node notes | Notion" },
  { uri: "https://example.com/nodejs/node/a", title: "nodejs/node first" },
  { uri: "https://example.com/nodejs/node/b", title: "nodejs/node second" },
  { uri: "https://example.com/nodejs/node/c#one", title: "nodejs/node fragment one" },
  { uri: "https://example.com/nodejs/node/c#two", title: "nodejs/node fragment two" },
];

async function popupRows(value) {
  await UrlbarTestUtils.promiseAutocompleteResultPopup({ window, waitForFocus: SimpleTest.waitForFocus, value });
  const rows = [];
  for (let i = 0; i < UrlbarTestUtils.getResultCount(window); i++) {
    rows.push(await UrlbarTestUtils.getDetailsOfResultAt(window, i));
  }
  return rows;
}

async function closePopup() {
  await UrlbarTestUtils.promisePopupClose(window, () => gURLBar.blur());
}

async function closeCommandBar() {
  EventUtils.synthesizeKey("KEY_Escape");
  if (gURLBar.focused) {
    EventUtils.synthesizeKey("KEY_Escape");
  }
  gBrowser.selectedBrowser.focus();
  await TestUtils.waitForTick();
  if (gURLBar.hasAttribute("zen-newtab") && !gURLBar.matches(":popover-open")) {
    gURLBar._zenHandleUrlbarClose?.();
  }
  await TestUtils.waitForCondition(() => !gURLBar.hasAttribute("zen-newtab") && !gURLBar.view.isOpen, "The command bar closed");
}

add_task(async function test_history_and_open_tab_in_real_popup() {
  await SpecialPowers.pushPrefEnv({ set: [
    [DEDUP_PREF, true],
    ["browser.urlbar.maxRichResults", 30],
    ["browser.urlbar.autoFill", false],
    ["browser.urlbar.suggest.history", true],
    ["browser.urlbar.suggest.openpage", true],
    ["browser.urlbar.suggest.searches", false],
  ] });
  await PlacesTestUtils.addVisits(visits);
  // A real background lazy tab registers with OpenTabs through tabbrowser
  // and SessionStore, without depending on a live GitHub network response.
  const tab = gBrowser.addTab(PR + "/files", {
    triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal(),
    createLazyBrowser: true,
    lazyTabTitle: PR_TITLE + " · GitHub",
  });
  try {
    // Capture Firefox's own ranked rows with the feature off, then compare
    // the visible result of the real hook. No result provider is replaced.
    Services.prefs.setBoolPref(DEDUP_PREF, false);
    const off = (await popupRows("nodejs/node")).filter(r => !r.heuristic);
    const prRows = rows => rows.filter(r => /^https:\/\/github\.com\/nodejs\/node\/pull\/1(?:[/#]|$)/.test(r.url));
    // Firefox itself may fold a #fragment variant into its page's row, so
    // the baseline has three or four rows; distinct paths always appear.
    Assert.greaterOrEqual(prRows(off).length, 3, "Pref off: the PR shows several URL variants");
    for (const visit of visits.filter(v => !v.uri.includes("#"))) {
      ok(off.some(r => r.url == visit.uri), "Pref off includes " + visit.uri);
    }
    ok(prRows(off).some(r => r.type == UrlbarShared.RESULT_TYPE.TAB_SWITCH), "The real open tab has a switch-to-tab row");
    await closePopup();
    Services.prefs.setBoolPref(DEDUP_PREF, true);

    const assertDedup = rows => {
      const ordinary = rows.filter(r => !r.heuristic);
      is(prRows(ordinary).length, 1, "PR #1 appears once, including the Files title suffix");
      is(prRows(ordinary)[0]?.type, UrlbarShared.RESULT_TYPE.TAB_SWITCH, "The open tab survives");
      is(prRows(ordinary)[0]?.url, PR + "/files", "The surviving row targets the open variant");
      const pageKey = r => {
        if (prRows([r]).length) {
          return "pr1";
        }
        if (r.url?.startsWith("https://notion.so/whimsy-dedup/")) {
          return "notion";
        }
        return r.url?.replace(/#.*/, "");
      };
      Assert.deepEqual(ordinary.map(pageKey), [...new Set(off.map(pageKey))], "Each page keeps its first-ranked position");
      ok(ordinary.some(r => r.url == "https://github.com/nodejs/node/pull/2"), "PR #2 stays");
      is(ordinary.filter(r => r.url?.startsWith("https://notion.so/whimsy-dedup/")).length, 1, "Notion's site suffix collapses");
      for (const path of ["a", "b"]) {
        ok(ordinary.some(r => r.url == "https://example.com/nodejs/node/" + path), "Non-DEDUP host keeps distinct page " + path);
      }
      is(ordinary.filter(r => r.url?.startsWith("https://example.com/nodejs/node/c#")).length, 1, "Fragment variants collapse on a non-DEDUP host with different titles");
    };
    assertDedup(await popupRows("nodejs/node"));
    await closePopup();

    // Cmd+T uses the same input and view, with Zen's floating/new-tab state.
    const testing = gZenUIManager.testingEnabled;
    gZenUIManager.testingEnabled = false;
    try {
      document.getElementById("cmd_newNavigatorTab").doCommand();
    } finally {
      gZenUIManager.testingEnabled = testing;
    }
    await TestUtils.waitForCondition(() => gURLBar.hasAttribute("zen-newtab"), "The floating new-tab bar opened");
    assertDedup(await popupRows("nodejs/node"));
    await closeCommandBar();

    Services.prefs.setBoolPref(DEDUP_PREF, false);
    const restored = (await popupRows("nodejs/node")).filter(r => !r.heuristic);
    Assert.deepEqual(restored.map(r => r.url), off.map(r => r.url), "Disabling again restores every original row in order");
    await closePopup();
  } finally {
    if (gURLBar.view.isOpen) {
      await closePopup();
    }
    if (gURLBar.hasAttribute("zen-newtab")) {
      await closeCommandBar();
    }
    BrowserTestUtils.removeTab(tab);
    await PlacesUtils.history.remove(visits.map(v => v.uri));
    await SpecialPowers.popPrefEnv();
  }
});

add_task(async function test_search_favicon_in_real_popup() {
  // A real engine without a supplied icon exercises attachSearchFavicons,
  // rather than the bang provider which already supplies its own icon.
  await SearchTestUtils.installSearchExtension({ name: "YouTube", search_url: "https://example.com/search" }, { setAsDefault: true });
  for (const enabled of [false, true, false]) {
    await SpecialPowers.pushPrefEnv({ set: [[SEARCH_FAVICONS_FEATURE_PREF, enabled]] });
    try {
      const rows = await popupRows("whimsy favicon regression");
      const first = rows[0];
      ok(first.heuristic, "The search heuristic stays first");
      is(first.type, UrlbarShared.RESULT_TYPE.SEARCH, "A real search result");
      is(first.result.payload.engine, "YouTube", "The installed engine produced the row");
      is(first.image, enabled ? KNOWN_ENGINE_FAVICONS.get("youtube") : UrlbarShared.ICON.SEARCH_GLASS, "The visible favicon respects the feature pref: " + enabled);
      await closePopup();
    } finally {
      if (gURLBar.view.isOpen) {
        await closePopup();
      }
      await SpecialPowers.popPrefEnv();
    }
  }
});

const row = (url, title, heuristic = false) => ({ payload: { url, title }, heuristic });
add_task(function test_dedup_edges() {
  is(DEDUP_HOSTS.size, 10, "Arc's 10 hosts");
  const heuristic = row(PR, PR_TITLE, true);
  const history = row(PR + "/commits", PR_TITLE);
  const tab = { ...row(PR + "/files", PR_TITLE + " - GitHub"), type: UrlbarShared.RESULT_TYPE.TAB_SWITCH };
  const other = row("https://example.com/other", "Other");
  Assert.deepEqual(dedupResults([heuristic, history, other, tab]), [heuristic, tab, other], "Heuristic untouched; open tab replaces the first duplicate in place");
  for (const [host, suffix] of [["maps.google.com", " - Google Maps"], ["zillow.com", " – Zillow"], ["app.notion.com", " | Notion"], ["www.opentable.com", " — OpenTable"]]) {
    is(dedupResults([row(`https://${host}/a`, "Page"), row(`https://${host}/b`, "Page" + suffix)]).length, 1, "Site suffix for " + host);
  }
  is(dedupResults([row(PR, "Title - Other"), row(PR + "/files", "Title")]).length, 2, "Other title suffixes are preserved");
  is(dedupResults([row(PR, "Title · GitHub"), row(PR + "/files", "Title · GitHub · GitHub")]).length, 2, "Only one site suffix is stripped");
  is(dedupResults([row("https://example.com/a", "Same"), row("https://example.com/b", "Same")]).length, 2, "Non-DEDUP hosts do not dedup by title");
  is(dedupResults([row("https://example.com/a?q=1", "Same"), row("https://example.com/a?q=2", "Same")]).length, 2, "Query differences stay");
  const fragments = [row("https://example.com/a#one", ""), row("https://example.com/a#two", "Different")];
  Assert.deepEqual(dedupResults(fragments), [fragments[0]], "Fragment matching does not require a title");
  const bridge = [
    row(PR, "First"),
    row(PR + "/files", "Second"),
    row(PR + "#fragment", "Second"),
  ];
  Assert.deepEqual(dedupResults(bridge), [bridge[0]], "URL and title keys merge overlapping groups");
  const tabIn = (url, title, id) => ({ ...row(url, title), type: UrlbarShared.RESULT_TYPE.TAB_SWITCH, userContext: id });
  const twins = [row(PR, PR_TITLE), tabIn(PR, PR_TITLE, 0), tabIn(PR + "#x", PR_TITLE + " · GitHub", 1)];
  Assert.deepEqual(dedupResults(twins), [twins[1], twins[2]], "Two open tabs on one page stay two rows; the history row folds into the first");
  const lone = [tabIn(PR, PR_TITLE, 0), tabIn(PR, PR_TITLE, 2)];
  Assert.deepEqual(dedupResults(lone), lone, "Tabs never merge with each other, even with no other row");
  const invalid = [row(null, "x"), row("not a url", "x")];
  Assert.deepEqual(dedupResults(invalid), invalid, "Missing and invalid URLs stay");
  is(getSearchFavicon("SearXNG"), null, "Engine names match whole words");
  is(getEngineFavicon("No Such Engine"), null, "Unknown engine keeps the search glass");
});
