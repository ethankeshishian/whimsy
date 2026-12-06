/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// wave3/cmdbar: DuckDuckGo-style bangs ("!w black holes", "jazz !yt")
// resolved on this machine. DuckDuckGo resolves a bang on its own server and
// redirects; here the command bar maps it straight to the destination's
// search URL, so it works with whatever search engine is the default, costs
// no round trip and tells no search engine what you looked up. The catalog
// is plain text ("!key https://...{{{s}}}" per line): ~100 curated bangs
// ship in WhimsyBangsData, and Settings → Search edits the list.
import { UrlbarProvider } from "moz-src:///browser/components/urlbar/UrlbarUtils.sys.mjs";
import { UrlbarShared } from "chrome://browser/content/urlbar/UrlbarShared.mjs";
import { BANG_SITE_NAMES, DEFAULT_BANGS } from "resource:///modules/whimsy/WhimsyBangsData.sys.mjs";

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  ProvidersManager: "moz-src:///browser/components/urlbar/UrlbarProvidersManager.sys.mjs",
  UrlbarResult: "chrome://browser/content/urlbar/UrlbarResult.mjs",
  getSearchFavicon: "resource:///modules/whimsy/WhimsyCommandBar.sys.mjs",
});

const FEATURE = "whimsy.feature.offline-bangs";
const HTML = "http://www.w3.org/1999/xhtml";
const CUSTOM = "whimsy.bangs.custom";
const SLOT = "{{{s}}}";
const MAX_TEXT = 100000;
const KEY = "[a-z0-9_.-]+";
const LEADING = new RegExp(`^!(${KEY})(?:\\s+([^]*))?$`, "i");
const TRAILING = new RegExp(`^([^]*?)\\s+!(${KEY})$`, "i");
const ANY_BANG = new RegExp(`(^|\\s)!${KEY}(?=\\s|$)`, "i");

function siteHost(url) {
  try {
    const parsed = new URL(url);
    return ["http:", "https:"].includes(parsed.protocol) && !parsed.username && !parsed.password
      ? parsed.host.replace(/^www\./, "") : null;
  } catch {
    return null;
  }
}

let cachedText = null;
let cachedTable = new Map();

export const WhimsyBangs = {
  DEFAULT_BANGS,

  // No user value means the bundled list. A saved empty list means "no
  // bangs"; Restore Defaults clears the pref.
  get text() {
    return Services.prefs.prefHasUserValue(CUSTOM) ? Services.prefs.getStringPref(CUSTOM, "") : DEFAULT_BANGS;
  },

  // Throws an Error whose message is the 1-based bad line ("limit" when the
  // text is too long), so a typo can never replace a working list.
  parse(text) {
    if (text.length > MAX_TEXT) {
      throw new Error("limit");
    }
    const table = new Map();
    for (const [index, raw] of text.split(/\r?\n/).entries()) {
      const line = raw.trim();
      if (!line) {
        continue;
      }
      const match = line.match(new RegExp(`^!(${KEY})\\s+(\\S+)$`, "i"));
      const key = match?.[1].toLowerCase();
      const template = match?.[2];
      let url = null;
      if (template && template.split(SLOT).length == 2) {
        try {
          url = new URL(template.replace(SLOT, "q"));
        } catch {}
      }
      if (!url || !["https:", "http:"].includes(url.protocol) || url.username || url.password || table.has(key)) {
        throw new Error(String(index + 1));
      }
      table.set(key, template);
    }
    return table;
  },

  table() {
    const text = this.text;
    if (text !== cachedText) {
      cachedText = text;
      try {
        cachedTable = this.parse(text);
      } catch {
        // A hand-edited pref that doesn't parse: no bangs, normal search.
        cachedTable = new Map();
      }
    }
    return cachedTable;
  },

  save(text) {
    this.parse(text);
    Services.prefs.setStringPref(CUSTOM, text);
  },

  reset() {
    Services.prefs.clearUserPref(CUSTOM);
  },

  // "!w query", "query !w" or a bare "!w" (the site's home page). Returns
  // null for anything else, including two bangs or an unknown one, so the
  // text goes to the normal search engine untouched.
  resolve(input) {
    if (!Services.prefs.getBoolPref(FEATURE, true) || typeof input != "string") {
      return null;
    }
    const text = input.trim();
    let key, query;
    let match = text.match(LEADING);
    if (match) {
      [, key, query = ""] = match;
    } else if ((match = text.match(TRAILING))) {
      [, query, key] = match;
    } else {
      return null;
    }
    query = query.trim();
    if (ANY_BANG.test(query)) {
      return null;
    }
    key = key.toLowerCase();
    return this.resolveKey(key, query);
  },

  resolveKey(key, query) {
    const template = this.table().get(key);
    if (!Services.prefs.getBoolPref(FEATURE, true) || !template) {
      return null;
    }
    try {
      const url = query ? template.replace(SLOT, encodeURIComponent(query)) : new URL(template.replace(SLOT, "")).origin + "/";
      return { key, query, url };
    } catch {
      // encodeURIComponent throws on lone surrogates.
      return null;
    }
  },

  get tabSearchEnabled() {
    return Services.prefs.getBoolPref(FEATURE, true);
  },

  siteForKey(key) {
    const template = this.table().get(key);
    const host = template && siteHost(template.replace(SLOT, ""));
    return host ? { key, name: Object.hasOwn(BANG_SITE_NAMES, host) ? BANG_SITE_NAMES[host] : host, host } : null;
  },

  siteForURL(url) {
    if (!this.tabSearchEnabled) {
      return null;
    }
    const host = siteHost(url);
    if (!host) {
      return null;
    }
    // Catalog order picks the primary search when several bangs share a
    // host (Google before Images/Maps, for example). Honor the saved list.
    for (const key of this.table().keys()) {
      const site = this.siteForKey(key);
      if (site?.host == host) {
        return site;
      }
    }
    return null;
  },

  searchMode(key) {
    return this.tabSearchEnabled && this.siteForKey(key)
      ? { source: UrlbarShared.RESULT_SOURCE.SEARCH, whimsyBang: key, entry: "other", isPreview: false }
      : null;
  },

  updateSearchModeUI(input, mode) {
    const site = this.siteForKey(mode.whimsyBang);
    if (input._searchModeIndicatorTitle) {
      input._searchModeIndicatorTitle.textContent = site?.name ?? "";
    }
    input.document.l10n.setAttributes(input.inputField, "whimsy-bang-search-placeholder", { site: site?.name ?? "" });
  },

  clearHint(view) {
    for (const hint of view.panel.querySelectorAll(".whimsy-bang-tab-hint")) {
      hint.remove();
    }
  },

  updateHint(view) {
    this.clearHint(view);
    if (view.input.sapName != "urlbar" || view.input.searchMode || !view.queryContext?.searchString?.trim()) {
      return;
    }
    const result = view.visibleResults[0];
    if (![UrlbarShared.RESULT_TYPE.URL, UrlbarShared.RESULT_TYPE.TAB_SWITCH].includes(result?.type)) {
      return;
    }
    const site = this.siteForURL(result.payload.url);
    const row = [...view.panel.querySelectorAll(".urlbarView-row")].find(item => item.result === result);
    if (!site || !row || row.hasAttribute("stale")) {
      return;
    }
    const doc = row.ownerDocument;
    const hint = doc.createElementNS(HTML, "span");
    hint.className = "whimsy-bang-tab-hint";
    hint.dataset.bang = site.key;
    hint.dataset.query = view.queryContext.searchString;
    const key = doc.createElementNS(HTML, "kbd");
    key.className = "whimsy-cmdbar-key";
    doc.l10n.setAttributes(key, "whimsy-bang-tab-key");
    const text = doc.createElementNS(HTML, "span");
    doc.l10n.setAttributes(text, "whimsy-bang-tab-hint", { site: site.name });
    hint.append(key, " ", text);
    row.querySelector(".urlbarView-row-inner")?.append(hint);
  },

  onTab(input, event) {
    const view = input.view;
    if (event.key != "Tab" || event.shiftKey || event.ctrlKey || event.altKey || event.metaKey ||
        event.isComposing || input.isComposing || input.searchMode || !this.tabSearchEnabled ||
        !view.isOpen || view.isResultMenuOpen() || view.selectedResult !== view.visibleResults[0] ||
        !view.selectedElement?.classList.contains("urlbarView-row-inner")) {
      return false;
    }
    const hint = view.selectedElement.querySelector(".whimsy-bang-tab-hint");
    const site = this.siteForURL(view.selectedResult?.payload.url);
    if (!hint || !site || hint.dataset.bang != site.key || hint.dataset.query != input.lastSearchString) {
      return false;
    }
    event.preventDefault();
    input.value = "";
    input.userTypedValue = ""; // Do not restore an autofilled site prefix.
    input.setResultForCurrentValue(null);
    input.searchMode = this.searchMode(site.key);
    input.startQuery({ allowAutofill: false, event });
    return true;
  },

  resolveContext(context) {
    if (context.searchMode?.whimsyBang) {
      return this.tabSearchEnabled ? this.resolveKey(context.searchMode.whimsyBang, context.searchString.trim()) : null;
    }
    return !context.searchMode && !context.restrictSource ? this.resolve(context.searchString) : null;
  },

  init() {
    const manager = lazy.ProvidersManager.getInstanceForSap("urlbar");
    if (!manager.getProvider("WhimsyBangs")) {
      manager.registerProvider(new WhimsyBangsProvider());
    }
  },
};

export class WhimsyBangsProvider extends UrlbarProvider {
  get name() {
    return "WhimsyBangs";
  }

  get type() {
    return UrlbarShared.PROVIDER_TYPE.HEURISTIC;
  }

  // Above everything else (engine aliases, search suggestions): a bang is
  // an explicit command, like a bookmark keyword, and Enter must follow it.
  getPriority() {
    return 100;
  }

  async isActive(context) {
    return !!WhimsyBangs.resolveContext(context);
  }

  async startQuery(context, addCallback) {
    const bang = WhimsyBangs.resolveContext(context);
    if (!bang) {
      return;
    }
    const host = new URL(bang.url).host;
    addCallback(
      this,
      new lazy.UrlbarResult({
        type: UrlbarShared.RESULT_TYPE.KEYWORD,
        source: UrlbarShared.RESULT_SOURCE.OTHER_LOCAL,
        group: UrlbarShared.RESULT_GROUP.HEURISTIC_BOOKMARK_KEYWORD,
        heuristic: true,
        payload: {
          title: bang.query ? `${host}: ${bang.query}` : host,
          url: bang.url,
          keyword: `!${bang.key}`,
          input: context.searchString,
          // W10-37: a site's home page is often not in history with an
          // icon, so page-icon: alone fell back to the blank globe (e.g. !yt).
          icon: lazy.getSearchFavicon(null, host) ?? `page-icon:${new URL(bang.url).origin}/`,
        },
      })
    );
  }
}
