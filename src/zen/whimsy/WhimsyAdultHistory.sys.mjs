/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// W24: keep adult sites out of history (after the Lens browser; owner
// approved). The page itself loads normally; what changes is what's
// remembered. A visit to an adult site never lands in history, so it's
// never in the Library, the address bar's suggestions and autofill, or the
// command bar's Recent; a closed adult tab leaves Recently Closed (and the
// Archive, a view over it); the meaning index (Related), memory, and Year
// in tabs never record it.
//
// Two on-device signals, nothing sent anywhere:
//  1. Firefox's own list (FilterAdult, the Rust filter_adult component): a
//     static set of MD5-hashed base domains, checked when a top-level page
//     load opens, before the visit is written. The tab's browsing context
//     is told not to use global history for that load (the same switch the
//     docshell checks before every visit and title update).
//  2. A page that labels itself: <meta name="rating" content="adult"> or the
//     RTA label (Google's and ASACP's), found by WhimsyAdultHistoryChild at
//     DOMContentLoaded, or an HTTP Rating header. A visit already written is
//     removed (Places removal also clears its autocomplete, frecency and
//     icon), and only that page is remembered for the session, so a site
//     with one labelled page keeps the rest of its history.
//
// whimsy.feature.adult-history is the feature switch; the person's switch
// is Settings › Privacy › "Keep adult sites out of history"
// (whimsy.adult-history.enabled, on by default).

import { readClosedTabs } from "resource:///modules/whimsy/WhimsyClosedTabs.sys.mjs";

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  BrowserWindowTracker: "resource:///modules/BrowserWindowTracker.sys.mjs",
  FilterAdultComponent: "moz-src:///toolkit/components/uniffi-bindgen-gecko-js/components/generated/RustFilterAdult.sys.mjs",
  PlacesUtils: "resource://gre/modules/PlacesUtils.sys.mjs",
  PrivateBrowsingUtils: "resource://gre/modules/PrivateBrowsingUtils.sys.mjs",
  SessionStore: "moz-src:///browser/components/sessionstore/SessionStore.sys.mjs",
  Whimsy: "resource:///modules/whimsy/Whimsy.sys.mjs",
  WhimsyNetObserver: "resource:///modules/whimsy/WhimsyNetObserver.sys.mjs",
});

const FEATURE = "adult-history";
const PREF = "whimsy.adult-history.enabled";
// Google's and ASACP's self-labels, compared lower-case.
const LABELS = new Set(["adult", "rta-5042-1996-1400-1577-rta"]);

let filter = null;
// Hex MD5s of stand-in base domains, for tests only (never real domains).
const testHashes = new Set();
// Pages that labelled themselves this session (no fragment).
const labelled = new Set();
// Pages in closed tabs already found clean: SessionStore's own entry object,
// and the address it had. Weak, so nothing here outlives a forgotten tab.
// Started over whenever a page that was clean could have stopped being so.
let clean = new WeakMap();
// Tabs' browsers (or browsing contexts) this module took out of global history.
const disabled = new WeakSet();
// The same entries, held weakly so they can be listed: turning the feature
// off gives each open one its history back at once.
const disabledRefs = new Set();

function withoutRef(url) {
  try {
    return Services.io.newURI(url).specIgnoringRef;
  } catch {
    return String(url ?? "");
  }
}

function md5Hex(text) {
  const hash = Cc["@mozilla.org/security/hash;1"].createInstance(Ci.nsICryptoHash);
  hash.init(Ci.nsICryptoHash.MD5);
  const bytes = new TextEncoder().encode(text);
  hash.update(bytes, bytes.length);
  return [...hash.finish(false)].map(c => c.charCodeAt(0).toString(16).padStart(2, "0")).join("");
}

function baseDomain(uri) {
  try {
    return Services.eTLD.getBaseDomain(uri);
  } catch {
    return uri.asciiHost ?? "";
  }
}

function label(spec) {
  if (!labelled.has(spec)) {
    labelled.add(spec);
    clean = new WeakMap();
  }
}

export const WhimsyAdultHistory = {
  FEATURE,
  PREF,

  get on() {
    return lazy.Whimsy.featureEnabled(FEATURE) && Services.prefs.getBoolPref(PREF, true);
  },

  /** Whether a page's address is an adult site's (the list, or a page that labelled itself). */
  isAdultUrl(url) {
    return this._verdict(url) === true;
  },

  // true, false, or null when the list couldn't be asked.
  _verdict(url) {
    if (!url) {
      return false;
    }
    let uri;
    try {
      uri = typeof url == "string" ? Services.io.newURI(url) : url;
    } catch {
      return false;
    }
    if (!uri.schemeIs("http") && !uri.schemeIs("https")) {
      return false;
    }
    if (labelled.has(uri.specIgnoringRef)) {
      return true;
    }
    const domain = baseDomain(uri);
    if (!domain) {
      return false;
    }
    if (testHashes.size && testHashes.has(md5Hex(domain))) {
      return true;
    }
    try {
      filter ??= lazy.FilterAdultComponent.init();
      return filter.contains(domain);
    } catch {
      return null;
    }
  },

  // A closed tab's page, checked once rather than each time any tab closes.
  _isAdultEntry(entry) {
    if (!entry || (clean.has(entry) && clean.get(entry) === entry.url)) {
      return false;
    }
    const verdict = this._verdict(entry.url);
    if (verdict === false) {
      clean.set(entry, entry.url);
    }
    return verdict === true;
  },

  /** For the other history-like stores: false when this page must not be kept. */
  keeps(url) {
    return !(this.on && this.isAdultUrl(url));
  },

  /** The same for a tab: false when its page must not be kept. */
  keepsTab(tab) {
    return this.keeps(tab?.linkedBrowser?.currentURI?.spec);
  },

  init() {
    if (this._initialized) {
      return;
    }
    this._initialized = true;
    // W32 perf (G1): top-level document loads only, through Whimsy's one
    // HTTP observer, and not at all while the feature is off: turning it
    // off gives every tab it took out of history its history back.
    const prefs = [`whimsy.feature.${FEATURE}`, PREF];
    this._prefObserver = () => {
      if (!this.on) {
        this._giveHistoryBack();
      }
    };
    for (const pref of prefs) {
      Services.prefs.addObserver(pref, this._prefObserver);
    }
    lazy.WhimsyNetObserver.on({
      topics: ["http-on-opening-request"],
      documentOnly: true,
      prefs,
      active: () => this.on,
      handler: record => this.observe(record.channel, record.topic),
    });
    lazy.WhimsyNetObserver.on({
      topics: ["http-on-examine-response"],
      documentOnly: true,
      prefs,
      active: () => this.on,
      handler: record => this.observe(record.channel, record.topic),
    });
    Services.obs.addObserver(this, "sessionstore-closed-objects-changed");
    this._placesListener = events => {
      if (!this.on) {
        return;
      }
      for (const event of events) {
        // Backstop: a visit written anyway (a page found adult after its
        // load opened, or a browsing context swapped mid-load) goes again.
        if (event.type == "page-visited" && this.isAdultUrl(event.url)) {
          lazy.PlacesUtils.history.remove(event.url).catch(() => {});
        }
      }
    };
    lazy.PlacesUtils.observers.addListener(["page-visited"], this._placesListener);
  },

  // The browsing context a top-level page load lands in, or null.
  _topContext(channel) {
    try {
      const info = channel.loadInfo;
      if (info?.externalContentPolicyType != Ci.nsIContentPolicy.TYPE_DOCUMENT) {
        return null;
      }
      const bc = info.targetBrowsingContext ?? info.browsingContext;
      return bc?.isContent && !bc.parent ? bc : null;
    } catch {
      return null;
    }
  },

  _giveHistoryBack() {
    for (const ref of [...disabledRefs]) {
      const key = ref.deref();
      const bc = key?.localName == "browser" ? key.browsingContext : key;
      if (bc) {
        this._setHistory(bc, true);
      } else {
        key?.removeAttribute?.("disableglobalhistory");
      }
      disabledRefs.delete(ref);
    }
  },

  // The tab's <browser> carries it too (disableglobalhistory): a browsing
  // context replaced mid-load (a process switch that swaps it) takes its
  // history switch from the attribute, not from the old context.
  _setHistory(bc, use) {
    try {
      const browser = bc.embedderElement?.localName == "browser" ? bc.embedderElement : null;
      const key = browser ?? bc;
      if (!use && !disabled.has(key) && bc.useGlobalHistory) {
        disabled.add(key);
        disabledRefs.add(new WeakRef(key));
        browser?.setAttribute("disableglobalhistory", "true");
        bc.useGlobalHistory = false;
      } else if (use && disabled.has(key)) {
        disabled.delete(key);
        for (const ref of disabledRefs) {
          if (ref.deref() == key) {
            disabledRefs.delete(ref);
          }
        }
        browser?.removeAttribute("disableglobalhistory");
        bc.useGlobalHistory = true;
      } else if (!use && disabled.has(key) && bc.useGlobalHistory) {
        bc.useGlobalHistory = false;
      }
    } catch (e) {
      console.error("WhimsyAdultHistory: history switch", e);
    }
  },

  observe(subject, topic) {
    switch (topic) {
      case "http-on-opening-request": {
        // Before the visit: a redirect opens a new channel, so each hop is
        // decided as it opens (the redirect's source visit is written with
        // the switch its own load set).
        const channel = subject.QueryInterface(Ci.nsIChannel);
        const bc = this._topContext(channel);
        if (bc) {
          this._setHistory(bc, !(this.on && this.isAdultUrl(channel.URI)));
        }
        break;
      }
      case "http-on-examine-response": {
        if (!this.on) {
          break;
        }
        const channel = subject.QueryInterface(Ci.nsIHttpChannel);
        const bc = this._topContext(channel);
        if (!bc) {
          break;
        }
        let rating = "";
        try {
          rating = channel.getResponseHeader("Rating");
        } catch {
          // No header.
        }
        if (LABELS.has(rating.trim().toLowerCase())) {
          label(channel.URI.specIgnoringRef);
          this._setHistory(bc, false);
        }
        break;
      }
      case "sessionstore-closed-objects-changed":
        if (this.on) {
          this.scrubClosedTabs();
        }
        break;
    }
  },

  // Recently Closed (and the Archive over it): a closed tab that had an
  // adult page anywhere in its back/forward list is forgotten.
  scrubClosedTabs() {
    if (this._scrubbing) {
      return;
    }
    this._scrubbing = true;
    try {
      const adult = tabData => (tabData?.state?.entries ?? []).some(entry => this._isAdultEntry(entry));
      for (const win of lazy.BrowserWindowTracker.orderedWindows) {
        if (lazy.PrivateBrowsingUtils.isWindowPrivate(win)) {
          continue;
        }
        // The ids first: forgetting one changes the list being read.
        const ids = readClosedTabs(win).filter(adult).map(tabData => tabData.closedId);
        for (const id of ids) {
          lazy.SessionStore.forgetClosedTabById(id, win);
        }
      }
      for (const tabData of lazy.SessionStore.getClosedTabDataFromClosedWindows()) {
        if (adult(tabData)) {
          lazy.SessionStore.forgetClosedTabById(tabData.closedId, { sourceClosedId: tabData.sourceClosedId });
        }
      }
    } catch (e) {
      console.error("WhimsyAdultHistory: closed tabs", e);
    } finally {
      this._scrubbing = false;
    }
  },

  /**
   * A page that labelled itself after its visit was written: remember it,
   * keep the rest of its load out of history, and take back what's stored.
   */
  async forgetLabelledPage(browsingContext, url) {
    if (!this.on || !url) {
      return;
    }
    const spec = withoutRef(url);
    label(spec);
    if (browsingContext && !browsingContext.parent) {
      this._setHistory(browsingContext, false);
    }
    await lazy.PlacesUtils.history.remove(spec).catch(() => {});
    if (spec != url) {
      await lazy.PlacesUtils.history.remove(url).catch(() => {});
    }
    const { WhimsyAIIndex } = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsyAIIndex.sys.mjs");
    await WhimsyAIIndex.forget(spec).catch(() => {});
  },

  _addTestHashForTesting(hex) {
    testHashes.add(hex);
    clean = new WeakMap();
  },

  _md5ForTesting(text) {
    return md5Hex(text);
  },

  _resetForTesting() {
    testHashes.clear();
    labelled.clear();
    clean = new WeakMap();
  },
};

// The page's self-label, found by WhimsyAdultHistoryChild. The address is
// the parent's own record of the document, never the page's word.
export class WhimsyAdultHistoryParent extends JSWindowActorParent {
  receiveMessage(message) {
    if (message.name != "Labelled") {
      return;
    }
    const url = this.manager.documentURI?.spec;
    const bc = this.manager.browsingContext;
    if (!url || bc.parent || !/^https?:/.test(url)) {
      return;
    }
    WhimsyAdultHistory.forgetLabelledPage(bc, url).catch(console.error);
  }
}
