/* Any copyright is dedicated to the Public Domain.
   https://creativecommons.org/publicdomain/zero/1.0/ */
"use strict";

const { WhimsyBangs } = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsyBangs.sys.mjs");
const { UrlbarProvider } = ChromeUtils.importESModule("moz-src:///browser/components/urlbar/UrlbarUtils.sys.mjs");
const { UrlbarShared } = ChromeUtils.importESModule("chrome://browser/content/urlbar/UrlbarShared.mjs");
const { UrlbarResult } = ChromeUtils.importESModule("chrome://browser/content/urlbar/UrlbarResult.mjs");
const { UrlbarTestUtils } = ChromeUtils.importESModule("resource://testing-common/UrlbarTestUtils.sys.mjs");
const { ProvidersManager } = ChromeUtils.importESModule("moz-src:///browser/components/urlbar/UrlbarProvidersManager.sys.mjs");
const FEATURE = "whimsy.feature.offline-bangs";
const CUSTOM = "whimsy.bangs.custom";
const YOUTUBE = "https://www.youtube.com/";
const HINT = ".whimsy-bang-tab-hint";
let serial = 0;
let testTab;

// Control only the navigation results, leaving the real view, keyboard
// controller, search-mode storage, bang provider, and URL loading in use.
class SiteRowsProvider extends UrlbarProvider {
  rows = [];
  get name() { return "WhimsyTabHintFixture"; }
  get type() { return UrlbarShared.PROVIDER_TYPE.HEURISTIC; }
  getPriority() { return 200; }
  async isActive(context) {
    return !context.searchMode && /^(youtu|w33hint)/.test(context.searchString);
  }
  async startQuery(context, add) {
    for (const [index, row] of this.rows.entries()) {
      const result = new UrlbarResult({
        type: UrlbarShared.RESULT_TYPE.URL,
        source: UrlbarShared.RESULT_SOURCE.OTHER_LOCAL,
        heuristic: index == 0,
        autofill: row.autofill ? { value: "youtube.com/", selectionStart: 5, selectionEnd: 12, type: "origin" } : undefined,
        payload: { url: row.url, title: row.title ?? "YouTube", icon: "chrome://global/skin/icons/search-glass.svg" },
      });
      add(this, result);
    }
  }
}
const fixture = new SiteRowsProvider();

add_setup(async function () {
  UrlbarTestUtils.init(this);
  await SpecialPowers.pushPrefEnv({ set: [[FEATURE, true], ["browser.urlbar.suggest.searches", false]] });
  WhimsyBangs.init();
  const manager = ProvidersManager.getInstanceForSap("urlbar");
  manager.registerProvider(fixture);
  const hadCustom = Services.prefs.prefHasUserValue(CUSTOM);
  const custom = Services.prefs.getStringPref(CUSTOM, "");
  testTab = await BrowserTestUtils.openNewForegroundTab(gBrowser, "about:blank");
  registerCleanupFunction(async () => {
    manager.unregisterProvider(fixture);
    await closeBar(window);
    if (hadCustom) Services.prefs.setStringPref(CUSTOM, custom);
    else Services.prefs.clearUserPref(CUSTOM);
    BrowserTestUtils.removeTab(testTab);
  });
  Services.prefs.clearUserPref(CUSTOM);
});

async function closeBar(win) {
  if (win.gURLBar.view.isOpen) {
    await UrlbarTestUtils.promisePopupClose(win, () => win.gURLBar.view.close());
  }
  win.gURLBar.handleRevert();
  win.gURLBar.blur();
}

async function openRows(rows, win = window, value = `w33hint${++serial}`) {
  await closeBar(win);
  fixture.rows = rows.map(row => typeof row == "string" ? { url: row } : row);
  await UrlbarTestUtils.promiseAutocompleteResultPopup({ window: win, value });
  is(win.gURLBar.view.visibleResults[0].payload.url, fixture.rows[0].url, "The intended navigation row is first");
  const hints = [...win.gURLBar.view.panel.querySelectorAll(HINT)];
  await win.document.l10n.translateElements(hints.flatMap(hint => [...hint.children]));
  return hints;
}

async function enterSite(win = window) {
  const bar = win.gURLBar;
  const before = win.gBrowser.selectedBrowser.currentURI.spec;
  EventUtils.synthesizeKey("KEY_Tab", {}, win);
  await TestUtils.waitForCondition(() => bar.searchMode?.whimsyBang, "Tab enters the native site mode");
  await UrlbarTestUtils.promiseSearchComplete(win);
  await win.document.l10n.translateElements([bar.inputField]);
  is(bar.value, "", "The partial site name is cleared");
  is(win.gBrowser.selectedBrowser.currentURI.spec, before, "Tab does not navigate");
  is(bar.view.panel.querySelectorAll(HINT).length, 0, "Search mode has no Tab hint");
  const { result } = await UrlbarTestUtils.getDetailsOfResultAt(win, 0);
  is(result.providerName, "WhimsyBangs", "Empty site mode keeps the bang navigation row");
  ok(result.heuristic, "The site row remains the Enter destination in search mode");
  is(UrlbarTestUtils.getResultCount(win), 1, "Only the selected site's row appears after Tab");
}

add_task(async function catalog_and_exact_hosts() {
  is(WhimsyBangs.siteForURL(YOUTUBE).name, "YouTube", "Name comes from the catalog");
  is(WhimsyBangs.siteForURL("https://youtube.com/watch?v=example").key, "yt", "www and bare host share their primary bang");
  is(WhimsyBangs.siteForURL("https://github.com/example/repo").name, "GitHub", "Page titles do not become site names");
  is(WhimsyBangs.siteForURL("https://www.google.com/").key, "g", "Primary search wins over other services on that host");
  for (const url of ["https://youtube.com.example.org/", "https://notyoutube.com/", "https://studio.youtube.com/", "https://youtube.com:8443/", "https://user@youtube.com/", "file:///youtube.com", "not a URL"]) {
    is(WhimsyBangs.siteForURL(url), null, `No unrelated destination: ${url}`);
  }
  for (const key of WhimsyBangs.table().keys()) {
    const site = WhimsyBangs.siteForKey(key);
    ok(site?.name, `!${key} has a display name`);
  }
});

add_task(async function first_row_copy_and_search_mode() {
  const hints = await openRows([{ url: YOUTUBE, autofill: true }, "https://youtube.com/watch?v=lower", "https://github.com/"], window, "youtu");
  is(hints.length, 1, "Only the first row has a hint, even with other bang sites below it");
  is(hints[0].closest(".urlbarView-row").result, gURLBar.view.visibleResults[0], "Hint belongs to the first visible result");
  is(hints[0].querySelector("kbd").textContent, "Tab", "Exact keycap copy");
  is(hints[0].querySelector("span").textContent, "to search YouTube", "Exact hint copy");
  is(hints[0].textContent, "Tab to search YouTube", "No extra copy");
  ok(hints[0].querySelector("kbd").classList.contains("whimsy-cmdbar-key"), "Reuses the command-bar keycap");
  is(hints[0].querySelectorAll("button, [role=button], [tabindex]").length, 0, "Hint adds no control or tab stop");
  is(gURLBar.userTypedValue, "youtu", "The autofill path retains the typed prefix before Tab");
  await enterSite();
  is(gURLBar._searchModeIndicatorTitle.textContent, "YouTube", "The existing mode chip names the bang site");
  is(gURLBar.inputField.placeholder, "Search YouTube", "Exact placeholder copy");
  ok(gURLBar._searchModeIndicator.checkVisibility(), "Native chip is visible");
  await UrlbarTestUtils.promiseAutocompleteResultPopup({ window, value: "red & 雪 !gh" });
  const { result } = await UrlbarTestUtils.getDetailsOfResultAt(window, 0);
  is(result.providerName, "WhimsyBangs", "The existing local bang provider owns the search");
  ok(result.heuristic, "The site query retains its heuristic through provider filtering");
  is(result.payload.url, "https://www.youtube.com/results?search_query=red%20%26%20%E9%9B%AA%20!gh", "Query is encoded as site-search data, including bang-like text");
  is(UrlbarTestUtils.getResultCount(window), 1, "No default-engine search competes");
  await closeBar(window);
  is(gURLBar.searchMode, null, "Revert exits site mode");
});

// Owner report: "Tab to search Amazon" sat lower than the row's title and
// URL, in larger type. The hint shares the row's center line and text size.
add_task(async function hint_centered_with_row_text() {
  const [hint] = await openRows([{ url: YOUTUBE, title: "YouTube. Broadcast yourself." }]);
  const row = hint.closest(".urlbarView-row-inner");
  const title = row.querySelector(".urlbarView-title");
  const url = row.querySelector(".urlbarView-url");
  const text = hint.querySelector("span");
  const center = el => { const r = el.getBoundingClientRect(); return r.top + r.height / 2; };
  const rowRect = row.getBoundingClientRect();
  ok(rowRect.height > 0 && title.getBoundingClientRect().height > 0, "The row and its title are laid out");
  Assert.lessOrEqual(Math.abs(center(text) - center(title)), 1, `Hint text centered with the title (${center(text)} vs ${center(title)})`);
  if (url.getBoundingClientRect().height) {
    Assert.lessOrEqual(Math.abs(center(text) - center(url)), 1, "Hint text centered with the URL");
  }
  Assert.lessOrEqual(Math.abs(center(hint) - (rowRect.top + rowRect.height / 2)), 1, "Hint centered in the row");
  const size = el => parseFloat(getComputedStyle(el).fontSize);
  is(size(text), size(title), "Hint text uses the title's size");
  await closeBar(window);
});

add_task(async function native_tab_fallbacks_and_reused_rows() {
  await openRows([YOUTUBE, "https://github.com/"]);
  EventUtils.synthesizeKey("KEY_ArrowDown");
  is(gURLBar.view.selectedResult, gURLBar.view.visibleResults[1], "A lower row is selected");
  EventUtils.synthesizeKey("KEY_Tab");
  is(gURLBar.searchMode, null, "Tab on a lower bang-site row retains native behavior");

  await openRows([YOUTUBE, "https://example.org/"]);
  gURLBar.view.selectedRowIndex = -1;
  EventUtils.synthesizeKey("KEY_Tab");
  is(gURLBar.searchMode, null, "Tab without a selected row retains native behavior");

  await openRows([YOUTUBE, "https://example.org/"]);
  EventUtils.synthesizeKey("KEY_Tab", { shiftKey: true });
  is(gURLBar.searchMode, null, "Shift+Tab is not captured");

  // Keep the popup open so the native view actually reuses its old rows.
  fixture.rows = [{ url: "https://example.org/", title: "Unmatched site" }, { url: YOUTUBE }];
  await UrlbarTestUtils.promiseAutocompleteResultPopup({ window, value: `w33hint${++serial}` });
  const hints = gURLBar.view.panel.querySelectorAll(HINT);
  is(hints.length, 0, "A lower bang site does not offer a hint; reused rows lose old hints");
  EventUtils.synthesizeKey("KEY_Tab");
  is(gURLBar.searchMode, null, "Non-bang first row retains native Tab behavior");
  ok(gURLBar.view.selectedResult !== gURLBar.view.visibleResults[0], "Native Tab moves selection onward");

  await openRows([YOUTUBE]);
  await SpecialPowers.pushPrefEnv({ set: [[FEATURE, false]] });
  try {
    EventUtils.synthesizeKey("KEY_Tab");
    is(gURLBar.searchMode, null, "Disabling bangs also disables an already-rendered hint's action");
    is((await openRows([YOUTUBE])).length, 0, "Bangs off: no hint");
  } finally {
    await SpecialPowers.popPrefEnv();
  }
  await closeBar(window);
});

add_task(async function saved_catalog_and_real_navigation() {
  await SpecialPowers.pushPrefEnv({ set: [[CUSTOM, "!local https://example.com/?site-search={{{s}}}"]] });
  try {
    is((await openRows([YOUTUBE])).length, 0, "Removed bundled destinations do not qualify");
    const hints = await openRows(["https://example.com/"], window);
    is(hints[0].textContent, "Tab to search example.com", "A custom bang uses its host as its site name");
    await enterSite();
    is(gURLBar._searchModeIndicatorTitle.textContent, "example.com", "Custom destination gets the same chip");
    is(gURLBar.inputField.placeholder, "Search example.com", "Custom placeholder uses the same exact pattern");
    await UrlbarTestUtils.promiseAutocompleteResultPopup({ window, value: "red & blue" });
    const expected = "https://example.com/?site-search=red%20%26%20blue";
    is((await UrlbarTestUtils.getDetailsOfResultAt(window, 0)).result.payload.url, expected, "Uses the saved search template");
    const loaded = BrowserTestUtils.browserLoaded(gBrowser.selectedBrowser, false, expected);
    EventUtils.synthesizeKey("KEY_Enter");
    await loaded;
    is(gBrowser.selectedBrowser.currentURI.spec, expected, "Enter loads the bang destination directly");
    await closeBar(window);
    Services.prefs.setStringPref(CUSTOM, "");
    is((await openRows(["https://example.com/"])).length, 0, "An empty catalog offers no hint");
    Services.prefs.setStringPref(CUSTOM, "corrupt");
    is((await openRows(["https://example.com/"])).length, 0, "A corrupt catalog offers no hint");
  } finally {
    await closeBar(window);
    await SpecialPowers.popPrefEnv();
  }
});

add_task(async function private_window_and_per_tab_mode() {
  const win = await BrowserTestUtils.openNewBrowserWindow({ private: true });
  // The private window starts on about:blank, then loads about:privatebrowsing.
  await BrowserTestUtils.firstBrowserLoaded(win, false);
  try {
    is((await openRows([YOUTUBE], win)).length, 1, "Private results use the same hint");
    await enterSite(win);
    is(win.gURLBar.inputField.placeholder, "Search YouTube", "Private mode has the exact copy");
    is(gURLBar.searchMode, null, "The other window keeps its own mode");
  } finally {
    await BrowserTestUtils.closeWindow(win);
  }
  await openRows([YOUTUBE]);
  await enterSite();
  const other = await BrowserTestUtils.openNewForegroundTab(gBrowser, "about:blank");
  try {
    is(gURLBar.searchMode, null, "A new tab does not inherit the site mode");
  } finally {
    BrowserTestUtils.removeTab(other);
    await closeBar(window);
  }
});

function assertContrast(ink, fill, label) {
  const canvas = document.createElementNS("http://www.w3.org/1999/xhtml", "canvas");
  canvas.width = canvas.height = 1;
  const context = canvas.getContext("2d");
  const luminance = color => {
    context.clearRect(0, 0, 1, 1);
    context.fillStyle = color;
    context.fillRect(0, 0, 1, 1);
    const rgba = context.getImageData(0, 0, 1, 1).data;
    is(rgba[3], 255, `${label}: token is opaque`);
    const linear = [...rgba].slice(0, 3).map(n => {
      const s = n / 255;
      return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    });
    return linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722;
  };
  const a = luminance(ink), b = luminance(fill);
  ok((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) >= 4.5, `${label}: text meets AA`);
}

add_task(async function light_dark_default_width_copy_and_screenshots() {
  for (const dark of [false, true]) {
    await whimsySetScheme(dark);
    try {
      const [hint] = await openRows([{ url: YOUTUBE, title: "YouTube — a long page title that must yield space to the complete search hint" }], window, "youtu");
      const inner = hint.closest(".urlbarView-row-inner");
      const box = hint.getBoundingClientRect(), rowBox = inner.getBoundingClientRect();
      ok(box.width > 0 && box.left >= rowBox.left && box.right <= rowBox.right, "Complete hint fits at the bar's default width");
      ok(hint.scrollWidth <= hint.clientWidth + 1, "Hint copy is not clipped");
      const trailingPadding = parseFloat(getComputedStyle(inner).paddingRight);
      ok(Math.abs(box.right - (rowBox.right - trailingPadding)) <= 1, "Hint aligns with the row's trailing content edge");
      const key = hint.querySelector("kbd");
      const style = getComputedStyle(hint.closest(".urlbarView-row"));
      assertContrast(getComputedStyle(key).color, style.backgroundColor, "Selected keycap");
      assertContrast(getComputedStyle(hint.querySelector("span")).color, style.backgroundColor, "Selected hint");
      await whimsySettled();
      await whimsyShot(`w33-bang-tab-hint-${dark ? "dark" : "light"}`);
      await enterSite();
      const chip = gURLBar._searchModeIndicator;
      const chipStyle = getComputedStyle(chip);
      assertContrast(getComputedStyle(gURLBar._searchModeIndicatorTitle).color, chipStyle.backgroundColor, "Site chip");
      ok(chip.scrollWidth <= chip.clientWidth + 1, "Site chip copy is not clipped");
      await whimsySettled();
      await whimsyShot(`w33-bang-tab-mode-${dark ? "dark" : "light"}`);
    } finally {
      await closeBar(window);
      await SpecialPowers.popPrefEnv();
    }
  }
});
