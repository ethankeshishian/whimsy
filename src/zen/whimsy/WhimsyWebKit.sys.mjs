/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// W29: WebKit tabs (lane 1: engine-tab model, switching, indicator).
// Gecko stays the engine everywhere by default; WebKit is used only for a tab
// you switch or a site you add to Engines for Sites (whimsy.webkit.sites).
// W32: what any engine's tabs share lives in WhimsyEngineTabs; this module
// keeps WebKit's own parts (its service, data stores, site rules, cookies,
// and UI) and still exports everything it did.
// W32 Chromium entry points: the engine UI (the address-bar pill, the
// Engine rows, the ⌘K verbs, and the site rules) covers Chromium tabs too,
// so every engine is chosen in the same places. One site has one engine:
// whimsy.webkit.sites and whimsy.chromium.sites never share a host.

import { WhimsyEngineTabs } from "resource:///modules/whimsy/WhimsyEngineTabs.sys.mjs";

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  AppConstants: "resource://gre/modules/AppConstants.sys.mjs",
  PanelMultiView: "moz-src:///browser/components/customizableui/PanelMultiView.sys.mjs",
  PrivateBrowsingUtils: "resource://gre/modules/PrivateBrowsingUtils.sys.mjs",
  ReaderMode: "moz-src:///toolkit/components/reader/ReaderMode.sys.mjs",
  WhimsyChromiumPrompts: "resource:///modules/whimsy/WhimsyChromiumPrompts.sys.mjs",
  WhimsyChromiumSpike: "resource:///modules/whimsy/WhimsyChromiumSpike.sys.mjs",
  WhimsyCommands: "resource:///modules/whimsy/WhimsyCommands.sys.mjs",
  WhimsyPanels: "resource:///modules/whimsy/WhimsyPanels.sys.mjs",
  WhimsyPrivate: "resource:///modules/whimsy/WhimsyPrivate.sys.mjs",
  WhimsyProfiles: "resource:///modules/whimsy/WhimsyProfiles.sys.mjs",
  WhimsySiteSettings: "resource:///modules/whimsy/WhimsySiteSettings.sys.mjs",
  WhimsySurface: "resource:///modules/whimsy/WhimsySurface.sys.mjs",
  WhimsyVerbs: "resource:///modules/whimsy/WhimsyVerbs.sys.mjs",
  WhimsyWebKitCookies: "resource:///modules/whimsy/WhimsyWebKitCookies.sys.mjs",
});

const FEATURE_PREF = "whimsy.feature.webkit-tabs";
const SITES_PREF = "whimsy.webkit.sites";
const DATASTORES_PREF = "whimsy.webkit.datastores";
// W32 Chromium entry points (U22, U23).
const CHROMIUM_FEATURE_PREF = "whimsy.feature.chromium-tabs";
const CHROMIUM_SITES_PREF = "whimsy.chromium.sites";
// Engines a site rule can pick, each with its own list in the same format.
const RULE_ENGINES = ["webkit", "chromium"];
const RULE_PREFS = { webkit: SITES_PREF, chromium: CHROMIUM_SITES_PREF };

// U6: one pill for every engine; Firefox tabs show none.
const PILL_ID = "whimsy-engine-pill";
const EXT_PANEL_ID = "unified-extensions-panel";
const EXT_SECTION_ID = "whimsy-webkit-extensions-engine-section";
const SITE_PANEL_ID = "zen-unified-site-data-panel";
const HTML_NS = "http://www.w3.org/1999/xhtml";
// The engine verbs use Whimsy's globe (Library's "Open site" mark); Zen has no compass.
const GLOBE = "chrome://browser/content/whimsy/icons/globe-line.svg";

function isWebURI(uri) {
  return !!uri && (uri.schemeIs("http") || uri.schemeIs("https"));
}

// NSURLErrorDomain certificate failures (NSURLErrorSecureConnectionFailed
// through NSURLErrorClientCertificateRejected).
const CERT_ERROR_CODES = new Set([-1200, -1201, -1202, -1203, -1204, -1205]);

// NSURLErrorDomain connection failures Gecko has an error page for: timed
// out, host not found, can't connect, connection lost, DNS lookup failed,
// and not connected to the internet.
const NET_ERROR_CODES = new Set([-1001, -1003, -1004, -1005, -1006, -1009]);

function safeNewURI(spec) {
  if (!spec || typeof spec != "string") {
    return null;
  }
  try {
    return Services.io.newURI(spec);
  } catch {
    return null;
  }
}

export const WhimsyWebKit = {
  _service: undefined,
  _verbsRegistered: false,

  get enabled() {
    return Services.prefs.getBoolPref(FEATURE_PREF, true);
  },

  get service() {
    if (this._service === undefined) {
      try {
        // W32: WebKit's engine tab service.
        this._service =
          Cc["@mozilla.org/whimsy/engine-tab;1?engine=webkit"]?.getService(
            Ci.nsIWhimsyEngineTab
          ) ?? null;
      } catch {
        this._service = null;
      }
    }
    return this._service;
  },

  isWindowPrivate(win) {
    return !!win && lazy.PrivateBrowsingUtils.isWindowPrivate(win);
  },

  isTabPrivate(tab) {
    if (!tab) {
      return false;
    }
    const win = tab.ownerDocument?.defaultView;
    if (this.isWindowPrivate(win)) {
      return true;
    }
    if (lazy.WhimsyPrivate?.isPrivateTab?.(tab)) {
      return true;
    }
    const browser = tab.linkedBrowser;
    return !!(browser && lazy.PrivateBrowsingUtils.isBrowserPrivate(browser));
  },

  available(win = null) {
    if (!this.enabled) {
      return false;
    }
    if (win && (this.isWindowPrivate(win) || win._whimsyQuickWindow)) {
      return false;
    }
    try {
      return !!this.service?.available(win);
    } catch {
      return false;
    }
  },

  availableForTab(tab) {
    const win = tab?.ownerDocument?.defaultView;
    return !!win && this.available(win) && !this.isTabPrivate(tab);
  },

  // W32: whether the window offers any engine besides Firefox (the puzzle
  // button's Engine section).
  engineUIAvailable(win) {
    if (this.available(win)) {
      return true;
    }
    const tab = win?.gBrowser?.selectedTab;
    return this.chromiumOfferedForTab(tab) || this.isChromiumTab(tab);
  },

  isWebKitTab(tab) {
    return this.stateOf(tab)?.engine == "webkit";
  },


  // -------------------------------------------------------------------------
  // Per-profile persistent WKWebsiteDataStore UUIDs.

  profileKeyOf(userContextId = 0) {
    try {
      return lazy.WhimsyProfiles.keyFor(userContextId || 0) || "default";
    } catch {
      return userContextId ? `uc-${userContextId}` : "default";
    }
  },

  dataStoreIdForTab(tab) {
    const userContextId =
      tab?.userContextId ||
      tab?.linkedBrowser?.browsingContext?.originAttributes?.userContextId ||
      0;
    return this.dataStoreIdForProfile(userContextId);
  },

  dataStoreIdForProfile(userContextId = 0) {
    const key = this.profileKeyOf(userContextId);
    let map = {};
    try {
      const raw = Services.prefs.getStringPref(DATASTORES_PREF, "{ }").trim();
      const parsed = raw ? JSON.parse(raw) : {};
      if (parsed && typeof parsed == "object" && !Array.isArray(parsed)) {
        map = parsed;
      }
    } catch {}
    let uuid = map[key];
    if (
      typeof uuid != "string" ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        uuid
      )
    ) {
      uuid = Services.uuid
        .generateUUID()
        .toString()
        .replace(/^\{|\}$/g, "");
      map[key] = uuid;
      Services.prefs.setStringPref(DATASTORES_PREF, JSON.stringify(map));
    }
    return uuid;
  },

  // -------------------------------------------------------------------------
  // Engine choice model: whimsy.webkit.sites and whimsy.chromium.sites (JSON
  // lists of host patterns, per profile) and per-tab override.

  _readSitesPref(engine = "webkit") {
    try {
      const raw = Services.prefs
        .getStringPref(RULE_PREFS[engine] ?? SITES_PREF, "[]")
        .trim();
      if (!raw) {
        return [];
      }
      return JSON.parse(raw);
    } catch {
      return [];
    }
  },

  normalizePattern(pattern) {
    return String(pattern ?? "")
      .trim()
      .toLowerCase()
      .replace(/^https?:\/\//, "")
      .replace(/\/.*$/, "");
  },

  getSites(userContextId = 0, engine = "webkit") {
    const parsed = this._readSitesPref(engine);
    const key = this.profileKeyOf(userContextId);
    let list = [];
    if (Array.isArray(parsed)) {
      list = parsed;
    } else if (parsed && typeof parsed == "object") {
      list =
        parsed[key] ??
        parsed[String(userContextId || 0)] ??
        (userContextId == 0 ? parsed.default : null) ??
        [];
    }
    if (!Array.isArray(list)) {
      return [];
    }
    const out = [];
    for (const item of list) {
      const norm = this.normalizePattern(item);
      if (norm && !out.includes(norm)) {
        out.push(norm);
      }
    }
    return out;
  },

  setSites(sites, userContextId = 0, engine = "webkit") {
    const pref = RULE_PREFS[engine] ?? SITES_PREF;
    const clean = [];
    for (const item of sites ?? []) {
      const norm = this.normalizePattern(item);
      if (norm && !clean.includes(norm)) {
        clean.push(norm);
      }
    }
    const parsed = this._readSitesPref(engine);
    const key = this.profileKeyOf(userContextId);
    if (
      userContextId == 0 &&
      (Array.isArray(parsed) || !parsed || typeof parsed != "object")
    ) {
      Services.prefs.setStringPref(pref, JSON.stringify(clean));
      return clean;
    }
    const map =
      parsed && typeof parsed == "object" && !Array.isArray(parsed)
        ? { ...parsed }
        : { [this.profileKeyOf(0)]: Array.isArray(parsed) ? parsed : [] };
    map[key] = clean;
    Services.prefs.setStringPref(pref, JSON.stringify(map));
    return clean;
  },

  matchesHostPattern(host, pattern) {
    const h = String(host ?? "").trim().toLowerCase();
    const p = this.normalizePattern(pattern);
    if (!h || !p) {
      return false;
    }
    if (h == p) {
      return true;
    }
    if (p.startsWith("*.")) {
      const suffix = p.slice(2);
      return !!suffix && (h == suffix || h.endsWith(`.${suffix}`));
    }
    return false;
  },

  isSiteIn(host, userContextId = 0, engine = "webkit") {
    if (!host) {
      return false;
    }
    return this.getSites(userContextId, engine).some(pattern =>
      this.matchesHostPattern(host, pattern)
    );
  },

  isSiteInWebKit(host, userContextId = 0) {
    return this.isSiteIn(host, userContextId, "webkit");
  },

  // The engine a site's rule picks ("webkit" or "chromium"), or null.
  siteEngine(host, userContextId = 0) {
    return (
      RULE_ENGINES.find(engine => this.isSiteIn(host, userContextId, engine)) ??
      null
    );
  },

  // Adding a site to one engine's list takes it out of the other's, so a
  // site has one engine ("Always Open in Chromium" on a WebKit site swaps).
  addSite(host, userContextId = 0, engine = "webkit") {
    const norm = this.normalizePattern(host);
    if (!norm || !RULE_PREFS[engine]) {
      return false;
    }
    for (const other of RULE_ENGINES) {
      if (other != engine) {
        this.removeSite(norm, userContextId, other);
      }
    }
    const sites = this.getSites(userContextId, engine);
    if (!sites.includes(norm)) {
      sites.push(norm);
      this.setSites(sites, userContextId, engine);
    }
    return true;
  },

  removeSite(host, userContextId = 0, engine = "webkit") {
    const norm = this.normalizePattern(host);
    if (!norm || !RULE_PREFS[engine]) {
      return false;
    }
    const before = this.getSites(userContextId, engine);
    const sites = before.filter(
      pattern => pattern != norm && !this.matchesHostPattern(norm, pattern)
    );
    if (sites.length != before.length) {
      this.setSites(sites, userContextId, engine);
    }
    return true;
  },

  // No rule for the site: it uses Firefox.
  clearSite(host, userContextId = 0) {
    for (const engine of RULE_ENGINES) {
      this.removeSite(host, userContextId, engine);
    }
  },

  // U23 Engines for Sites (Settings): every profile's rules as one list.
  // An engine's pref is a list (the Default profile's) or a map of profile
  // key to list; _ruleLists reads both as a map and _writeRuleLists keeps
  // the list form while only the Default profile has rules.
  _ruleLists(engine) {
    const parsed = this._readSitesPref(engine);
    if (Array.isArray(parsed)) {
      return { [this.profileKeyOf(0)]: parsed };
    }
    const lists = {};
    if (parsed && typeof parsed == "object") {
      for (const [key, list] of Object.entries(parsed)) {
        if (Array.isArray(list)) {
          lists[key] = list;
        }
      }
    }
    return lists;
  },

  _writeRuleLists(engine, lists) {
    const keys = Object.keys(lists);
    const value =
      !keys.length || (keys.length == 1 && keys[0] == this.profileKeyOf(0))
        ? lists[keys[0]] ?? []
        : lists;
    Services.prefs.setStringPref(RULE_PREFS[engine], JSON.stringify(value));
  },

  // [{ host, engine }], each host once, in the order the rules were added
  // (WebKit's first).
  listSiteRules() {
    const rules = [];
    const seen = new Set();
    for (const engine of RULE_ENGINES) {
      for (const list of Object.values(this._ruleLists(engine))) {
        for (const item of list) {
          const host = this.normalizePattern(item);
          if (host && !seen.has(host)) {
            seen.add(host);
            rules.push({ host, engine });
          }
        }
      }
    }
    return rules;
  },

  // Moves a host's rule, in every profile that has one, to `engine`
  // ("webkit" or "chromium"), or removes it (null).
  setSiteRuleEverywhere(host, engine) {
    const norm = this.normalizePattern(host);
    if (!norm || (engine && !RULE_PREFS[engine])) {
      return;
    }
    const keys = new Set();
    for (const from of RULE_ENGINES) {
      if (from == engine) {
        continue;
      }
      const lists = this._ruleLists(from);
      let changed = false;
      for (const [key, list] of Object.entries(lists)) {
        const kept = list.filter(item => this.normalizePattern(item) != norm);
        if (kept.length != list.length) {
          lists[key] = kept;
          keys.add(key);
          changed = true;
        }
      }
      if (changed) {
        this._writeRuleLists(from, lists);
      }
    }
    if (!engine || !keys.size) {
      return;
    }
    const lists = this._ruleLists(engine);
    for (const key of keys) {
      const list = lists[key] ?? [];
      if (!list.some(item => this.normalizePattern(item) == norm)) {
        lists[key] = [...list, norm];
      }
    }
    this._writeRuleLists(engine, lists);
  },

  currentURIOf(tab) {
    if (!tab) {
      return null;
    }
    if (this.isWebKitTab(tab)) {
      return this.stateOf(tab).uri ?? null;
    }
    let uri = tab.linkedBrowser?.currentURI ?? null;
    if (uri?.spec.startsWith("about:reader")) {
      try {
        const orig = lazy.ReaderMode.getOriginalUrl(uri.spec);
        uri = orig ? Services.io.newURI(orig) : null;
      } catch {
        uri = null;
      }
    }
    return uri;
  },

  currentHostOf(tab) {
    const uri = this.currentURIOf(tab);
    if (!isWebURI(uri)) {
      return "";
    }
    try {
      return (uri.asciiHost || "").toLowerCase();
    } catch {
      return "";
    }
  },

  // -------------------------------------------------------------------------
  // Switching a tab between Firefox (Gecko) and WebKit in place.

  // W32: the engine a tab uses now: "firefox", "webkit", or "chromium".
  engineOf(tab) {
    return this.stateOf(tab)?.engine ?? "firefox";
  },

  isChromiumTab(tab) {
    return this.stateOf(tab)?.engine == "chromium";
  },

  get chromiumEnabled() {
    return Services.prefs.getBoolPref(CHROMIUM_FEATURE_PREF, true);
  },

  // Whether this tab can be offered Chromium (the ⌘K verbs, the Engine
  // segment): the switch on, a tab that isn't private, and an engine that
  // runs or can be downloaded.
  chromiumOfferedForTab(tab) {
    if (!tab || !this.chromiumEnabled) {
      return false;
    }
    const win = tab.ownerDocument?.defaultView;
    if (!win || this.isWindowPrivate(win) || win._whimsyQuickWindow) {
      return false;
    }
    if (this.isTabPrivate(tab)) {
      return false;
    }
    return lazy.WhimsyChromiumSpike.offeredForWindow(win);
  },

  // Whether a tab may switch to `engine` from where it is.
  canUseEngine(tab, engine) {
    if (engine == "webkit") {
      return this.availableForTab(tab);
    }
    if (engine == "chromium") {
      return this.chromiumOfferedForTab(tab);
    }
    if (engine == "firefox") {
      return (
        this.engineOf(tab) != "firefox" ||
        this.availableForTab(tab) ||
        this.chromiumOfferedForTab(tab)
      );
    }
    return false;
  },

  // U19, U20: Chromium's first use downloads it (Firefox's tab prompt asks
  // first). Asked before anything changes, so Cancel leaves the tab's
  // engine and the site's rule as they were.
  async _readyForChromium(tab) {
    if (this.isChromiumTab(tab)) {
      return true;
    }
    return !!(await lazy.WhimsyChromiumPrompts.ensureEngine(tab));
  },

  async setTabEngine(tab, engine, { persistSite = null, waitForLoad = true } = {}) {
    // Any engine other than WebKit or Chromium is Firefox ("gecko" too).
    if (engine != "webkit" && engine != "chromium") {
      engine = "firefox";
    }
    if (!tab || !this.canUseEngine(tab, engine)) {
      return false;
    }
    if (engine == "chromium" && !(await this._readyForChromium(tab))) {
      return false;
    }
    const host = this.currentHostOf(tab);
    const userContextId = tab.userContextId || 0;
    if (persistSite === true && host) {
      if (engine == "firefox") {
        this.clearSite(host, userContextId);
      } else {
        this.addSite(host, userContextId, engine);
      }
    } else if (persistSite === false && host) {
      this.removeSite(host, userContextId, engine == "chromium" ? "chromium" : "webkit");
    }

    tab._whimsyWebKitOverride = engine;
    tab._whimsyWebKitOverrideHost = host;
    WhimsyEngineTabs.saveEngineChoice(tab);
    return this._moveTab(tab, engine, { waitForLoad });
  },

  // Puts the tab in `engine`. A tab uses one engine at a time, so WebKit
  // and Chromium switch through Firefox: the engine it leaves loads the
  // page in Gecko, and the tab's override (set by the caller) has the
  // other engine's onGeckoLocationChange take it from there.
  async _moveTab(tab, engine, { waitForLoad = true } = {}) {
    const current = this.engineOf(tab);
    const win = tab.ownerDocument?.defaultView;
    if (current == engine && engine != "webkit") {
      this.refreshUI(win);
      return true;
    }
    if (current == "chromium") {
      return lazy.WhimsyChromiumSpike.switchTab(tab, "firefox", {
        keepOverride: true,
      });
    }
    if (engine == "chromium") {
      if (current == "webkit") {
        return this.switchTab(tab, "firefox", { waitForLoad: false });
      }
      return lazy.WhimsyChromiumSpike.switchTab(tab, "chromium", { waitForLoad });
    }
    return this.switchTab(tab, engine, { waitForLoad });
  },

  // "Always use for this site" (U10) and the ⌘K "Always Open … in" verbs.
  // `engine` is the rule's engine; it defaults to the tab's own (WebKit for
  // a Firefox tab, as before Chromium).
  async setAlwaysUseForTab(tab, alwaysUse, engine = null) {
    if (!tab) {
      return false;
    }
    engine ??= this.isChromiumTab(tab) ? "chromium" : "webkit";
    if (alwaysUse && !this.canUseEngine(tab, engine)) {
      return false;
    }
    if (!alwaysUse && !this.canUseEngine(tab, "firefox")) {
      return false;
    }
    const host = this.currentHostOf(tab);
    if (!host) {
      return false;
    }
    const userContextId = tab.userContextId || 0;
    const current = this.engineOf(tab);
    if (alwaysUse) {
      if (engine == "chromium" && !(await this._readyForChromium(tab))) {
        return false;
      }
      this.addSite(host, userContextId, engine);
      tab._whimsyWebKitOverride = engine;
      tab._whimsyWebKitOverrideHost = host;
      WhimsyEngineTabs.saveEngineChoice(tab);
      if (current != engine) {
        await this._moveTab(tab, engine);
      } else {
        this.refreshUI(tab.ownerDocument?.defaultView);
      }
      return true;
    }
    this.removeSite(host, userContextId, engine);
    tab._whimsyWebKitOverride = null;
    tab._whimsyWebKitOverrideHost = null;
    WhimsyEngineTabs.saveEngineChoice(tab);
    if (current == engine) {
      await this._moveTab(tab, "firefox");
    } else {
      this.refreshUI(tab.ownerDocument?.defaultView);
    }
    return true;
  },

  // U10: a Firefox tab's "Always use for this site" turned on: the site's
  // WebKit or Chromium rule goes, so it opens in Firefox like every other.
  useFirefoxForSite(tab) {
    const host = this.currentHostOf(tab);
    if (!host) {
      return false;
    }
    this.clearSite(host, tab.userContextId || 0);
    this.refreshUI(tab.ownerDocument?.defaultView);
    return true;
  },

  // A tab's override that was for another site goes (the tab navigated).
  clearStaleOverride(tab, host) {
    if (
      tab._whimsyWebKitOverrideHost &&
      tab._whimsyWebKitOverrideHost != host
    ) {
      tab._whimsyWebKitOverride = null;
      tab._whimsyWebKitOverrideHost = null;
      WhimsyEngineTabs.saveEngineChoice(tab);
    }
  },

  async switchTab(tab, engine, { url = null, waitForLoad = true } = {}) {
    const win = tab?.ownerDocument?.defaultView;
    if (!win || win.closed) {
      return false;
    }
    if (engine == "webkit") {
      if (!this.availableForTab(tab)) {
        return false;
      }
      const targetURI = url ? safeNewURI(url) : this.currentURIOf(tab);
      if (!isWebURI(targetURI)) {
        return false;
      }
      const targetSpec = targetURI.spec;
      if (this.isWebKitTab(tab)) {
        const state = this.stateOf(tab);
        if (state.url != targetSpec) {
          await this.loadURLInTab(tab, targetSpec, { waitForLoad });
        }
        this.refreshUI(win);
        return true;
      }
      return this._attachWebKitToTab(tab, targetURI, { waitForLoad });
    }

    if (engine == "firefox") {
      if (!this.isWebKitTab(tab)) {
        this.refreshUI(win);
        return true;
      }
      return this._detachWebKitFromTab(tab, { url, waitForLoad });
    }
    return false;
  },

  async _attachWebKitToTab(tab, targetURI, { waitForLoad = true } = {}) {
    const win = tab.ownerDocument.defaultView;
    const svc = this.service;
    if (!svc || !tab.linkedBrowser) {
      return false;
    }

    // W32: the engine-neutral half (state, events, layering) is
    // WhimsyEngineTabs'.
    const state = WhimsyEngineTabs._openTab(
      tab,
      "webkit",
      targetURI,
      this.dataStoreIdForTab(tab)
    );
    if (!state) {
      return false;
    }
    const isSelected = win.gBrowser.selectedTab == tab;

    // W30: bring the site's Firefox cookies along before WebKit loads it, so
    // you stay signed in. The tab is already a WebKit tab, so a second
    // switch can't race this one.
    await lazy.WhimsyWebKitCookies.copyToWebKit(tab, targetURI);
    if (this.stateOf(tab) != state) {
      // Closed or switched back while the cookies were copying.
      return false;
    }

    const loadPromise = this._waitForNextLoad(state);
    try {
      svc.loadURL(state.id, targetURI.spec);
    } catch (e) {
      console.error("WhimsyWebKit: loadURL failed", e);
    }

    if (isSelected) {
      try {
        svc.focus(state.id);
      } catch {}
    }
    this.refreshUI(win);

    if (waitForLoad) {
      await loadPromise;
    }
    return true;
  },

  async _detachWebKitFromTab(tab, { url = null, waitForLoad = true } = {}) {
    const state = this.stateOf(tab);
    if (!state || state.detaching) {
      return true;
    }
    const { win, browser } = state;
    const reloadSpec = url || state.url || "about:blank";

    // W30: bring the site's WebKit cookies back before Gecko loads it.
    // Read while the WKWebView still exists, so nothing it just set is
    // missed.
    state.detaching = true;
    const reloadURI = safeNewURI(reloadSpec);
    if (isWebURI(reloadURI)) {
      await lazy.WhimsyWebKitCookies.copyToFirefox(tab, reloadURI);
      if (this.stateOf(tab) != state) {
        // Closed while the cookies were copying.
        return true;
      }
    }
    // The page's load in Gecko goes after the park's about:blank, never
    // alongside it (see WhimsyChromiumSpike.switchTab).
    await WhimsyEngineTabs._whenParked(state);
    if (this.stateOf(tab) != state) {
      return true;
    }

    this._destroyTabState(tab);
    // W32: SessionStore follows the Gecko <browser> again.
    WhimsyEngineTabs._resyncGeckoSession(tab);

    let loadedPromise = null;
    if (waitForLoad && browser?.isConnected && reloadSpec != "about:blank") {
      loadedPromise = new Promise(resolve => {
        const timeout = win.setTimeout(resolve, 5000);
        const progressListener = {
          onStateChange(b, webProgress, request, flags) {
            const done =
              Ci.nsIWebProgressListener.STATE_STOP |
              Ci.nsIWebProgressListener.STATE_IS_WINDOW;
            if (b == browser && webProgress?.isTopLevel && (flags & done) == done) {
              win.clearTimeout(timeout);
              win.gBrowser.removeTabsProgressListener(progressListener);
              resolve();
            }
          },
        };
        win.gBrowser.addTabsProgressListener(progressListener);
      });
    }

    if (browser?.isConnected) {
      state.restoringGecko = true;
      try {
        browser.fixupAndLoadURIString(reloadSpec, {
          triggeringPrincipal:
            Services.scriptSecurityManager.getSystemPrincipal(),
        });
      } catch (e) {
        console.error("WhimsyWebKit: reload in Firefox failed", e);
      }
      if (win.gBrowser.selectedTab == tab) {
        browser.focus();
      }
    }

    this.refreshUI(win);
    if (loadedPromise) {
      await loadedPromise;
    }
    this.refreshUI(win);
    return true;
  },

  // -------------------------------------------------------------------------
  // W.2: Address-bar pill and Engine rows (in both the site panel and the
  // puzzle button's unified extensions panel).

  ensurePill(win) {
    const doc = win.document;
    let pill = doc.getElementById(PILL_ID);
    if (pill) {
      return pill;
    }
    const actions = doc.getElementById("page-action-buttons");
    if (!actions) {
      return null;
    }
    // Reuses the page-action sibling layout of #whimsy-annotations-button
    // (WhimsyAnnotations.sys.mjs:503-556, whimsy-browser.css:8215-8258) and
    // the accent token pair of #whimsy-pass-keys-pill
    // (whimsy-navigation.css:351-385).
    pill = doc.createXULElement("hbox");
    pill.id = PILL_ID;
    pill.className = "urlbar-page-action whimsy-engine-pill";
    pill.setAttribute("role", "button");
    pill.setAttribute("tabindex", "0");
    pill.setAttribute("align", "center");
    pill.hidden = true;

    // U6: one pill for every engine. updatePill gives it the engine's icon
    // (WhimsyEngineTabs' ENGINE_ICONS, so every engine pill draws its
    // engine the same way) and name.
    const label = doc.createXULElement("label");
    label.className = "whimsy-engine-pill-label";
    pill.append(label);

    const openEnginePanel = event => {
      event.stopPropagation();
      lazy.WhimsySiteSettings.open(win, { focus: "engine" });
    };
    pill.addEventListener("click", openEnginePanel);
    pill.addEventListener("keydown", event => {
      if (event.key == "Enter" || event.key == " ") {
        event.preventDefault();
        openEnginePanel(event);
      }
    });

    const sep = doc.getElementById("pageActionSeparator");
    if (sep && sep.parentNode == actions) {
      actions.insertBefore(pill, sep);
    } else {
      actions.append(pill);
    }
    return pill;
  },

  // The selected tab's engine for the pill: WebKit or Chromium, or null
  // (Firefox tabs show none).
  _pillEngine(tab) {
    const engine = this.engineOf(tab);
    if (engine == "webkit" && this.availableForTab(tab)) {
      return "webkit";
    }
    if (engine == "chromium" && this.chromiumEnabled) {
      return "chromium";
    }
    return null;
  },

  updatePill(win) {
    if (!win || win.closed) {
      return;
    }
    const pill = this.ensurePill(win);
    if (!pill) {
      return;
    }
    const engine = this._pillEngine(win.gBrowser?.selectedTab);
    pill.hidden = !engine;
    if (!engine || pill.getAttribute("engine") == engine) {
      return;
    }
    const doc = win.document;
    pill.setAttribute("engine", engine);
    doc.l10n.setAttributes(pill, `whimsy-${engine}-pill`);
    pill.querySelector(".whimsy-engine-pill-icon")?.remove();
    const svg = WhimsyEngineTabs.engineIcon(doc, engine, "whimsy-engine-pill-icon");
    const label = pill.querySelector(".whimsy-engine-pill-label");
    if (svg) {
      pill.insertBefore(svg, label);
    }
    doc.l10n.setAttributes(label, `whimsy-${engine}-pill-label`);
  },

  /**
   * Builds the WhimsySurface Engine rows ("Engine: Firefox | WebKit |
   * Chromium" segmented control, "Always use for this site" switch, and the
   * engine's feature note in a WebKit or Chromium tab). Reuses
   * WhimsySurface.row (WhimsySurface.sys.mjs:677), WhimsySurface.seg
   * (WhimsySurface.sys.mjs:750), and WhimsySurface.switch
   * (WhimsySurface.sys.mjs:821).
   */
  buildEngineRows(win, { idPrefix = "whimsy-site-settings" } = {}) {
    const tab = win?.gBrowser?.selectedTab;
    if (!tab) {
      return null;
    }
    const engine = this.engineOf(tab);
    // U8: Chromium is the third segment, last; each shows while its engine
    // can be used here (or the tab uses it).
    const engines = ["firefox"];
    if (this.availableForTab(tab) || engine == "webkit") {
      engines.push("webkit");
    }
    if (this.chromiumOfferedForTab(tab) || engine == "chromium") {
      engines.push("chromium");
    }
    if (engines.length < 2) {
      return null;
    }
    const host = this.currentHostOf(tab);
    if (!host) {
      return null;
    }
    const doc = win.document;
    const userContextId = tab.userContextId || 0;
    const isWebKit = engine == "webkit";
    const rule = this.siteEngine(host, userContextId);

    const engineLabelId = `${idPrefix}-engine-label`;
    // seg() returns { group, select }: the group is the element.
    const { group: seg, select } = lazy.WhimsySurface.seg(doc, {
      name: `${idPrefix}-engine`,
      options: engines.map(value => ({
        value,
        l10nId: `whimsy-webkit-engine-${value}`,
      })),
      onPick: value => {
        this.setTabEngine(tab, value).then(switched => {
          // Cancel (Chromium's download) leaves the tab where it was.
          if (!switched) {
            this.refreshUI(win);
          }
        });
      },
    });
    seg.id = `${idPrefix}-engine-seg`;
    seg.setAttribute("aria-labelledby", engineLabelId);
    select(engine);

    const { row: engineRow, label: engineLabel } = lazy.WhimsySurface.row(doc, {
      l10nId: "whimsy-webkit-engine-label",
      trailing: [seg],
    });
    engineLabel.id = engineLabelId;
    engineRow.classList.add(
      "whimsy-site-settings-item",
      "whimsy-site-settings-engine"
    );
    engineRow.setAttribute("whimsy-site-setting", "engine");
    engineRow.setAttribute("state", engine == "firefox" ? "block" : "allow");
    doc.l10n.setAttributes(engineRow, "whimsy-webkit-engine-tooltip");

    // U10: the switch follows the engine picked above. In a Firefox tab it
    // is on (and locked) while the site has no rule, and turning it on
    // clears a WebKit or Chromium rule.
    let alwaysUse = false;
    let checked = false;
    let locked = false;
    const tooltip = `whimsy-${engine}-always-use-tooltip`;
    if (engine == "firefox") {
      checked = !rule;
      locked = !rule;
    } else {
      alwaysUse = checked = rule == engine;
    }
    const alwaysLabelId = `${idPrefix}-engine-always-label`;
    const toggle = lazy.WhimsySurface.switch(doc, {
      id: `${idPrefix}-engine-always-switch`,
      checked,
      disabled: locked,
      labelledBy: alwaysLabelId,
      onChange: on => {
        if (engine == "firefox") {
          if (on) {
            this.useFirefoxForSite(tab);
          }
          return;
        }
        this.setAlwaysUseForTab(tab, on, engine).then(done => {
          if (!done) {
            this.refreshUI(win);
          }
        });
      },
    });
    const { row: alwaysRow, label: alwaysLabel } = lazy.WhimsySurface.row(doc, {
      l10nId: "whimsy-webkit-always-use",
      trailing: [toggle],
    });
    alwaysLabel.id = alwaysLabelId;
    alwaysRow.classList.add(
      "whimsy-site-settings-item",
      "whimsy-site-settings-engine-always"
    );
    alwaysRow.setAttribute("whimsy-site-setting", "engine-always");
    alwaysRow.setAttribute("state", checked ? "allow" : "block");
    if (locked) {
      // whimsy-webkit-other-sites-firefox is a sentence (Settings shows
      // it too), so the row takes it as its tooltip text.
      doc.l10n
        .formatValue("whimsy-webkit-other-sites-firefox")
        .then(text => alwaysRow.setAttribute("tooltiptext", text))
        .catch(console.error);
    } else {
      doc.l10n.setAttributes(alwaysRow, tooltip);
    }

    // U11: the engine's note, only in its tabs.
    let note = null;
    if (engine != "firefox") {
      note = doc.createElementNS(HTML_NS, "p");
      note.className = "whimsy-webkit-engine-note";
      doc.l10n.setAttributes(note, `whimsy-${engine}-engine-note`);
    }

    return {
      engine,
      isWebKit,
      alwaysUse,
      host,
      engineRow,
      alwaysRow,
      note,
      seg,
      toggle,
    };
  },

  updateSitePanelProtections(win) {
    const doc = win?.document;
    if (!doc) {
      return;
    }
    const item = doc.querySelector(
      ".permission-popup-permission-item-site-protection"
    );
    if (!item) {
      return;
    }
    // U12: "Off in WebKit" or "Off in Chromium", dimmed.
    const engine = this._pillEngine(win.gBrowser?.selectedTab);
    item.toggleAttribute("whimsy-webkit-off", engine == "webkit");
    item.toggleAttribute("whimsy-chromium-off", engine == "chromium");
    const stateLabel = item.querySelector(
      ".zen-permission-popup-permission-state-label"
    );
    if (stateLabel && engine) {
      doc.l10n.setAttributes(stateLabel, `whimsy-${engine}-protections-off`);
    }
  },

  // Puzzle button's panel (#unified-extensions-button / #unified-extensions-panel):
  // Zen's ZenSiteDataPanel removes #unified-extensions-panel-template when
  // merging extensions into #zen-unified-site-data-panel. We ensure a dedicated
  // #unified-extensions-panel exists for #unified-extensions-button and render
  // the exact same WhimsySurface Engine section in both panels.
  ensureExtensionsPanel(win) {
    if (!win || win._whimsyQuickWindow) {
      return null;
    }
    const doc = win.document;
    const tmpl = doc.getElementById("unified-extensions-panel-template");
    if (tmpl) {
      tmpl.replaceWith(tmpl.content);
    }
    let panel = doc.getElementById(EXT_PANEL_ID);
    if (!panel) {
      const popupSet =
        doc.getElementById("mainPopupSet") || doc.documentElement;
      panel = doc.createXULElement("panel");
      panel.id = EXT_PANEL_ID;
      panel.className =
        "panel-no-padding whimsy-surface-tokens whimsy-webkit-extensions-panel";
      panel.setAttribute("type", "arrow");
      panel.setAttribute("role", "group");
      popupSet.append(panel);
    }
    if (!panel._whimsyWebKitWired) {
      panel._whimsyWebKitWired = true;
      panel.addEventListener("popupshowing", event => {
        if (event.target == panel) {
          this.renderExtensionsPanel(win);
          this.syncLayout(win);
        }
      });
      panel.addEventListener("popupshown", event => {
        if (event.target == panel) {
          this.syncLayout(win);
        }
      });
      panel.addEventListener("popuphidden", event => {
        if (event.target == panel) {
          this.syncLayout(win);
        }
      });
    }
    return panel;
  },

  renderExtensionsPanel(win) {
    if (!win || win._whimsyQuickWindow) {
      return null;
    }
    const doc = win.document;
    const panel = this.ensureExtensionsPanel(win);
    if (!panel) {
      return null;
    }
    let section = doc.getElementById(EXT_SECTION_ID);
    if (!section) {
      section = doc.createXULElement("vbox");
      section.id = EXT_SECTION_ID;
      section.className =
        "zen-site-data-section whimsy-site-settings-section whimsy-webkit-engine-section whimsy-surface-tokens";
      const { caption, detail } = lazy.WhimsySurface.caption(doc, {
        l10nId: "whimsy-webkit-engine-heading",
        id: "whimsy-webkit-extensions-engine-heading",
        detail: "",
      });
      caption.classList.add("whimsy-site-settings-caption");
      detail.classList.add("whimsy-site-settings-caption-who");
      const list = lazy.WhimsySurface.group(doc);
      list.id = "whimsy-webkit-extensions-engine-list";
      list.setAttribute("role", "group");
      list.setAttribute(
        "aria-labelledby",
        "whimsy-webkit-extensions-engine-heading"
      );
      const note = doc.createElementNS(HTML_NS, "p");
      note.className = "whimsy-webkit-engine-note";
      doc.l10n.setAttributes(note, "whimsy-webkit-engine-note");
      note.hidden = true;
      section.append(caption, list, note);
      panel.prepend(section);
    }

    const list = section.querySelector("#whimsy-webkit-extensions-engine-list");
    const note = section.querySelector(".whimsy-webkit-engine-note");
    const who = section.querySelector(".whimsy-site-settings-caption-who");
    list.replaceChildren();

    const parts = this.buildEngineRows(win, {
      idPrefix: "whimsy-extensions-panel",
    });
    if (!parts) {
      section.hidden = true;
      note.hidden = true;
      return section;
    }
    section.hidden = false;
    who.textContent = parts.host;
    list.append(parts.engineRow, parts.alwaysRow);
    note.hidden = parts.engine == "firefox";
    if (!note.hidden) {
      doc.l10n.setAttributes(note, `whimsy-${parts.engine}-engine-note`);
    }
    return section;
  },

  async openExtensionsPanel(win) {
    if (!win || !this.engineUIAvailable(win)) {
      return null;
    }
    const doc = win.document;
    const panel = this.ensureExtensionsPanel(win);
    if (!panel) {
      return null;
    }
    this.renderExtensionsPanel(win);
    if (panel.state == "open") {
      return panel;
    }
    // Hang it where Zen hangs its own site panel. In the sidebar's address
    // bar Zen collapses the site-data icon until hover but keeps its box
    // "to still be able to open popups" (panel.js then marks the bar
    // has-popup-open, which shows it), so it only needs a box. Never fall
    // back to #urlbar: panel.js marks the anchor open, an open #urlbar is
    // Zen's floating bar, the next press in the panel drops the bar back
    // into the sidebar, and the panel jumps with it mid-click, so the
    // click lands off the control it was aimed at.
    const siteData = doc.getElementById("zen-site-data-icon-button");
    const hasBox = el => {
      const rect = el?.isConnected ? el.getBoundingClientRect() : null;
      return !!rect && rect.width > 0 && rect.height > 0;
    };
    const anchor =
      lazy.WhimsyPanels.visibleAnchor(win, ["unified-extensions-button"]) ||
      (hasBox(siteData) ? siteData : null) ||
      lazy.WhimsyPanels.visibleAnchor(win, ["navigator-toolbox"]) ||
      doc.documentElement;
    const shown = new Promise(resolve =>
      panel.addEventListener("popupshown", resolve, { once: true })
    );
    panel.openPopup(anchor, "bottomright topright", 0, 0, false, false);
    const timedOut = new Promise(resolve =>
      win.setTimeout(() => resolve("timeout"), 3000)
    );
    await Promise.race([shown, timedOut]);
    return panel;
  },

  hideExtensionsPanel(win) {
    const panel = win?.document?.getElementById(EXT_PANEL_ID);
    if (!panel || panel.state == "closed") {
      return Promise.resolve();
    }
    return new Promise(resolve => {
      panel.addEventListener("popuphidden", () => resolve(), { once: true });
      panel.hidePopup();
    });
  },

  // W32: refreshUI (WhimsyEngineTabs') runs this for every window, then
  // syncs the selected engine tab.
  refreshWindowUI(win) {
    this.updatePill(win);
    this.updateSitePanelProtections(win);
    lazy.WhimsySiteSettings.renderIfOpen?.(win);
    const extPanel = win.document?.getElementById(EXT_PANEL_ID);
    if (extPanel && extPanel.state == "open") {
      this.renderExtensionsPanel(win);
    }
  },

  refreshUI(win) {
    WhimsyEngineTabs.refreshUI(win);
  },


  // -------------------------------------------------------------------------
  // W.1: ⌘K verbs and command bar commands.

  registerVerbs() {
    if (this._verbsRegistered) {
      return;
    }
    this._verbsRegistered = true;

    // 1. "Open in WebKit" / "Open in Firefox" (This tab)
    lazy.WhimsyVerbs.registerVerb({
      id: "webkit:switch-tab",
      group: "page",
      scope: "page",
      icon: GLOBE,
      isAvailable: win => {
        const tab = win?.gBrowser?.selectedTab;
        return this.availableForTab(tab) && !!this.currentHostOf(tab);
      },
      l10n: win => {
        const isWebKit = this.isWebKitTab(win?.gBrowser?.selectedTab);
        return {
          id: isWebKit
            ? "whimsy-webkit-cmd-open-firefox"
            : "whimsy-webkit-cmd-open",
        };
      },
      tag: () =>
        lazy.WhimsyVerbs.labelFor({ l10nId: "whimsy-webkit-cmd-tag-tab" }, {}),
      run: async win => {
        win.gURLBar?.view?.close();
        const tab = win.gBrowser.selectedTab;
        const next = this.isWebKitTab(tab) ? "firefox" : "webkit";
        await this.setTabEngine(tab, next);
      },
    });

    // 2. "Always Open {host} in WebKit" / "Stop Opening {host} in WebKit" (This site)
    lazy.WhimsyVerbs.registerVerb({
      id: "webkit:toggle-site",
      group: "page",
      scope: "page",
      icon: GLOBE,
      isAvailable: win => {
        const tab = win?.gBrowser?.selectedTab;
        return this.availableForTab(tab) && !!this.currentHostOf(tab);
      },
      l10n: win => {
        const tab = win?.gBrowser?.selectedTab;
        const host = this.currentHostOf(tab);
        const inList = this.isSiteInWebKit(host, tab?.userContextId || 0);
        return {
          id: inList
            ? "whimsy-webkit-cmd-stop-opening"
            : "whimsy-webkit-cmd-always-open",
          args: { host },
        };
      },
      tag: () =>
        lazy.WhimsyVerbs.labelFor({ l10nId: "whimsy-webkit-cmd-tag-site" }, {}),
      run: async win => {
        win.gURLBar?.view?.close();
        const tab = win.gBrowser.selectedTab;
        const host = this.currentHostOf(tab);
        const inList = this.isSiteInWebKit(host, tab?.userContextId || 0);
        await this.setAlwaysUseForTab(tab, !inList, "webkit");
      },
    });

    // W32 Chromium entry points (U1-U4), after WebKit's rows in the same
    // order. Each engine's "Open in" row reads "Open in Firefox" only in
    // that engine's tabs, so it never shows twice.
    // 3. "Open in Chromium" / "Open in Firefox" (This tab)
    lazy.WhimsyVerbs.registerVerb({
      id: "chromium:switch-tab",
      group: "page",
      scope: "page",
      icon: GLOBE,
      isAvailable: win => {
        const tab = win?.gBrowser?.selectedTab;
        return (
          (this.chromiumOfferedForTab(tab) || this.isChromiumTab(tab)) &&
          !!this.currentHostOf(tab)
        );
      },
      l10n: win => ({
        id: this.isChromiumTab(win?.gBrowser?.selectedTab)
          ? "whimsy-webkit-cmd-open-firefox"
          : "whimsy-chromium-cmd-open",
      }),
      tag: () =>
        lazy.WhimsyVerbs.labelFor({ l10nId: "whimsy-webkit-cmd-tag-tab" }, {}),
      run: async win => {
        win.gURLBar?.view?.close();
        const tab = win.gBrowser.selectedTab;
        await this.setTabEngine(
          tab,
          this.isChromiumTab(tab) ? "firefox" : "chromium"
        );
      },
    });

    // 4. "Always Open {host} in Chromium" / "Stop Opening {host} in
    // Chromium" (This site). On a WebKit site it swaps the rule.
    lazy.WhimsyVerbs.registerVerb({
      id: "chromium:toggle-site",
      group: "page",
      scope: "page",
      icon: GLOBE,
      isAvailable: win => {
        const tab = win?.gBrowser?.selectedTab;
        return (
          (this.chromiumOfferedForTab(tab) || this.isChromiumTab(tab)) &&
          !!this.currentHostOf(tab)
        );
      },
      l10n: win => {
        const tab = win?.gBrowser?.selectedTab;
        const host = this.currentHostOf(tab);
        const inList = this.isSiteIn(host, tab?.userContextId || 0, "chromium");
        return {
          id: inList
            ? "whimsy-chromium-cmd-stop-opening"
            : "whimsy-chromium-cmd-always-open",
          args: { host },
        };
      },
      tag: () =>
        lazy.WhimsyVerbs.labelFor({ l10nId: "whimsy-webkit-cmd-tag-site" }, {}),
      run: async win => {
        win.gURLBar?.view?.close();
        const tab = win.gBrowser.selectedTab;
        const host = this.currentHostOf(tab);
        const inList = this.isSiteIn(host, tab?.userContextId || 0, "chromium");
        await this.setAlwaysUseForTab(tab, !inList, "chromium");
      },
    });
  },

  initCommands(win) {
    this.registerVerbs();

    lazy.WhimsyCommands.register(win, {
      id: "cmd_whimsyOpenInWebKit",
      l10nId: "whimsy-webkit-cmd-open",
      icon: GLOBE,
      isAvailable: w => {
        const tab = w.gBrowser?.selectedTab;
        return (
          this.availableForTab(tab) &&
          !this.isWebKitTab(tab) &&
          !!this.currentHostOf(tab)
        );
      },
      run: w => this.setTabEngine(w.gBrowser.selectedTab, "webkit"),
    });

    lazy.WhimsyCommands.register(win, {
      id: "cmd_whimsyOpenInFirefox",
      l10nId: "whimsy-webkit-cmd-open-firefox",
      icon: GLOBE,
      isAvailable: w => {
        const tab = w.gBrowser?.selectedTab;
        return (
          (this.availableForTab(tab) && this.isWebKitTab(tab)) ||
          this.isChromiumTab(tab)
        );
      },
      run: w => this.setTabEngine(w.gBrowser.selectedTab, "firefox"),
    });

    // U5: Chromium's, with no shortcut and no menu-bar item.
    lazy.WhimsyCommands.register(win, {
      id: "cmd_whimsyOpenInChromium",
      l10nId: "whimsy-chromium-cmd-open",
      icon: GLOBE,
      isAvailable: w => {
        const tab = w.gBrowser?.selectedTab;
        return (
          this.chromiumOfferedForTab(tab) &&
          !this.isChromiumTab(tab) &&
          !!this.currentHostOf(tab)
        );
      },
      run: w => this.setTabEngine(w.gBrowser.selectedTab, "chromium"),
    });
  },

  // -------------------------------------------------------------------------
  // Window wiring.

  initWindow(win) {
    if (!win || win._whimsyWebKitInitialized) {
      return;
    }
    win._whimsyWebKitInitialized = true;
    this.initCommands(win);

    if (this.isWindowPrivate(win) || win._whimsyQuickWindow) {
      return;
    }

    const { gBrowser, document: doc } = win;
    this.ensurePill(win);
    this.ensureExtensionsPanel(win);

    // Intercept the same press events as Firefox before they reach its
    // delegated toolbar handlers. Click/command are follow-ups, not toggles.
    const puzzleBtn = doc.getElementById("unified-extensions-button");
    const onPuzzleCommand = event => {
      if (event.currentTarget == win && event.target != puzzleBtn) {
        return;
      }
      if (win._whimsyQuickWindow || !this.engineUIAvailable(win)) {
        return;
      }
      if (
        (event.type == "mousedown" || event.type == "click") &&
        (event.button != 0 ||
          (lazy.AppConstants.platform == "macosx" && event.ctrlKey))
      ) {
        return;
      }
      if (
        event.type == "keypress" &&
        event.charCode != win.KeyEvent.DOM_VK_SPACE &&
        event.keyCode != win.KeyEvent.DOM_VK_RETURN
      ) {
        return;
      }
      event.preventDefault();
      event.stopImmediatePropagation();
      if (event.type == "click" || event.type == "command") {
        return;
      }
      const panel = this.ensureExtensionsPanel(win);
      if (panel?.state == "open" || panel?.state == "showing") {
        panel.hidePopup();
      } else {
        this.openExtensionsPanel(win);
      }
    };
    puzzleBtn?.addEventListener("mousedown", onPuzzleCommand, true);
    // Firefox takes toolbar keys in the capture phase on navigator-toolbox,
    // which runs before the button's own listeners, so catch them on the
    // window first.
    if (puzzleBtn) {
      win.addEventListener("keypress", onPuzzleCommand, true);
    }
    puzzleBtn?.addEventListener("command", onPuzzleCommand, true);
    puzzleBtn?.addEventListener("click", onPuzzleCommand, true);

    // W32: engine tabs' own wiring (navigation, selection, close, discards,
    // commands, focus, and layout).
    WhimsyEngineTabs.initWindow(win);
    // W32 Chromium entry points: Chromium's adapter registers when its
    // module loads, so a Firefox tab can follow a Chromium rule.
    lazy.WhimsyChromiumSpike.initWindow(win);

    // Pref observer so changes to whimsy.feature.webkit-tabs or
    // whimsy.webkit.sites refresh the window's UI immediately.
    const onPrefChange = (_subject, _topic, data) => {
      if (data == FEATURE_PREF && !this.enabled) {
        for (const tab of gBrowser.tabs) {
          if (this.isWebKitTab(tab)) {
            this.switchTab(tab, "firefox", { waitForLoad: false });
          }
        }
      }
      // U22: Chromium switched off moves its tabs to Firefox.
      if (data == CHROMIUM_FEATURE_PREF && !this.chromiumEnabled) {
        for (const tab of gBrowser.tabs) {
          if (this.isChromiumTab(tab)) {
            lazy.WhimsyChromiumSpike.switchTab(tab, "firefox", {
              waitForLoad: false,
            });
          }
        }
      }
      this.refreshUI(win);
    };
    const observed = [
      FEATURE_PREF,
      SITES_PREF,
      CHROMIUM_FEATURE_PREF,
      CHROMIUM_SITES_PREF,
    ];
    for (const pref of observed) {
      Services.prefs.addObserver(pref, onPrefChange);
    }

    win.addEventListener(
      "unload",
      () => {
        for (const pref of observed) {
          Services.prefs.removeObserver(pref, onPrefChange);
        }
        puzzleBtn?.removeEventListener("mousedown", onPuzzleCommand, true);
        win.removeEventListener("keypress", onPuzzleCommand, true);
        puzzleBtn?.removeEventListener("command", onPuzzleCommand, true);
        puzzleBtn?.removeEventListener("click", onPuzzleCommand, true);
      },
      { once: true }
    );
  },

  // -------------------------------------------------------------------------
  // W32: WebKit's engine adapter for WhimsyEngineTabs.

  tabAttribute: "whimsy-webkit",

  isCertError(info) {
    return (
      info.domain == "NSURLErrorDomain" &&
      CERT_ERROR_CODES.has(Number(info.code))
    );
  },

  // Which Gecko error page a failed WebKit load shows: "certerror",
  // "neterror" (no connection), or null (cancelled loads, policy changes,
  // and errors with no Gecko page stay in WebKit).
  netErrorKind(info) {
    if (this.isCertError(info)) {
      return "certerror";
    }
    if (
      info.domain == "NSURLErrorDomain" &&
      NET_ERROR_CODES.has(Number(info.code))
    ) {
      return "neterror";
    }
    return null;
  },

  // W32: SessionStore keeps a tab's engine choice for its site: the
  // per-tab override ("webkit", "chromium", or "firefox") and, for a WebKit
  // or Chromium tab, its engine.
  sessionChoice(tab) {
    const override = tab._whimsyWebKitOverride;
    if (override == "webkit" || override == "firefox") {
      return { override, host: tab._whimsyWebKitOverrideHost || "" };
    }
    if (override == "chromium") {
      return { override, host: tab._whimsyWebKitOverrideHost || "" };
    }
    if (this.isWebKitTab(tab)) {
      return { override: "webkit", host: this.currentHostOf(tab) };
    }
    if (this.isChromiumTab(tab)) {
      return { override: "chromium", host: this.currentHostOf(tab) };
    }
    return null;
  },

  // A restored tab gets its override back. Its page then loads in Gecko
  // and onGeckoLocationChange opens it in WebKit, as when the tab was
  // switched; a different site than the one chosen for clears it there.
  restoreSessionChoice(tab, choice, url) {
    if (!choice || !["webkit", "firefox", "chromium"].includes(choice.override)) {
      return;
    }
    let host = String(choice.host || "").toLowerCase();
    if (!host) {
      const uri = safeNewURI(url);
      host = isWebURI(uri) ? (uri.asciiHost || "").toLowerCase() : "";
    }
    if (!host) {
      return;
    }
    tab._whimsyWebKitOverride = choice.override;
    tab._whimsyWebKitOverrideHost = host;
  },

  // A Firefox tab navigated: opening a URL whose host is in
  // whimsy.webkit.sites automatically switches that tab to WebKit.
  onGeckoLocationChange(tab, location) {
    if (!this.availableForTab(tab) || !isWebURI(location)) {
      return;
    }
    const host = (location.asciiHost || "").toLowerCase();
    if (!host) {
      return;
    }
    this.clearStaleOverride(tab, host);
    // Firefox or Chromium (whose adapter takes it) picked for this tab.
    if (
      tab._whimsyWebKitOverride == "firefox" ||
      tab._whimsyWebKitOverride == "chromium"
    ) {
      return;
    }
    if (
      tab._whimsyWebKitOverride == "webkit" ||
      this.isSiteInWebKit(host, tab.userContextId || 0)
    ) {
      this.switchTab(tab, "webkit", {
        url: location.spec,
        waitForLoad: false,
      });
    }
  },
};

WhimsyEngineTabs.registerEngine("webkit", WhimsyWebKit);

// W32: WhimsyWebKit stays the module everyone imports. What moved to
// WhimsyEngineTabs (tab state, page calls, layering, and the requests) is
// reached through it, bound to WhimsyEngineTabs; assigning one (a test's
// stand-in) replaces WhimsyEngineTabs' own.
{
  const bound = new WeakMap();
  for (const key of Object.keys(WhimsyEngineTabs)) {
    if (Object.hasOwn(WhimsyWebKit, key)) {
      continue;
    }
    Object.defineProperty(WhimsyWebKit, key, {
      configurable: true,
      enumerable: false,
      get() {
        const value = WhimsyEngineTabs[key];
        if (typeof value != "function") {
          return value;
        }
        let fn = bound.get(value);
        if (!fn) {
          fn = value.bind(WhimsyEngineTabs);
          bound.set(value, fn);
        }
        return fn;
      },
      set(value) {
        WhimsyEngineTabs[key] = value;
      },
    });
  }
}
