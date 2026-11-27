/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Per-site user agent (Safari's Develop > User Agent; the "User-Agent
// Switcher" extensions): "Pretend to Be" in This Site (the site panel; the
// command bar's action opens it there, W10-16) sets the current site to
// Chrome, Safari (macOS or iPhone) or a custom string, reloading once. People use this for sites that block Firefox outright
// ("best viewed in Chrome") or to get a site's mobile layout.
// Built on BrowsingContext.customUserAgent (the same pref-free mechanism
// Responsive Design Mode uses); no engine patch. Per-site overrides are
// marked with a permission (so the permission manager's own UI/APIs can
// list and clear them) plus a JSON pref for the string itself.
// whimsy.feature.site-user-agent.

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  WhimsyProfiles: "resource:///modules/whimsy/WhimsyProfiles.sys.mjs",
  WhimsyTabEvents: "resource:///modules/whimsy/WhimsyTabEvents.sys.mjs",
});

const FEATURE_PREF = "whimsy.feature.site-user-agent";
const SITES_PREF = "whimsy.useragent.sites";
const PERM_TYPE = "whimsy-useragent";

export const PRESETS = {
  "chrome-mac":
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) " +
    "Chrome/129.0.0.0 Safari/537.36",
  "safari-mac":
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) " +
    "Version/17.5 Safari/605.1.15",
  "safari-iphone":
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) " +
    "Version/17.5 Mobile/15E148 Safari/604.1",
};

function readSites() {
  try {
    const raw = JSON.parse(Services.prefs.getStringPref(SITES_PREF, "{}"));
    if (!raw || typeof raw !== "object") {
      return { default: {} };
    }
    // Backward compatibility: if raw has host keys directly (e.g. raw["example.com"] = { preset: "..." })
    // wrap it into { default: raw }
    const firstVal = Object.values(raw)[0];
    if (firstVal && (firstVal.preset !== undefined || typeof firstVal !== "object")) {
      return { default: raw };
    }
    return raw;
  } catch (e) {
    return { default: {} };
  }
}

function writeSites(sites) {
  Services.prefs.setStringPref(SITES_PREF, JSON.stringify(sites));
}

// wave8/isolation & W8-49: a choice made in a private tab stays in memory and
// applies to private tabs only (host -> entry, or null for "Default"). Gone
// when the last private tab closes.
const privateSites = new Map();
let watchingPrivate = false;
// Browsing contexts whose user agent Whimsy set, so a navigation clears only
// Whimsy's own choice (Responsive Design Mode sets one too).
const applied = new WeakSet();

function watchPrivateEnd() {
  if (watchingPrivate) {
    return;
  }
  watchingPrivate = true;
  Services.obs.addObserver(() => privateSites.clear(), "last-pb-context-exited");
}

function parseOptions(opts) {
  if (typeof opts === "boolean") {
    return { isPrivate: opts, profileKey: "default" };
  }
  if (typeof opts === "string") {
    return { isPrivate: false, profileKey: opts };
  }
  return {
    isPrivate: !!opts?.isPrivate,
    profileKey: opts?.profileKey || "default",
  };
}

function entryFor(host, opts = {}) {
  const { isPrivate, profileKey } = parseOptions(opts);
  if (isPrivate && privateSites.has(host)) {
    return privateSites.get(host);
  }
  const sites = readSites();
  return sites[profileKey]?.[host] ?? null;
}

// Whether any profile (or, for a private tab, the private session) has a
// choice for `host`.
function hasAnyRule(host, isPrivate) {
  if (isPrivate && privateSites.has(host)) {
    return privateSites.get(host) != null;
  }
  return Object.values(readSites()).some(sites => sites?.[host]);
}

export const WhimsyUserAgent = {
  get enabled() {
    return Services.prefs.getBoolPref(FEATURE_PREF, true);
  },

  // W9-04: the stored choice for a host ({ preset, custom }), or null. The
  // site panel's "This Site" section shows it and can put it back on Undo.
  entry(host, options = {}) {
    return entryFor(host, options);
  },

  // Returns the stored UA string for a host, or null.
  uaFor(host, options = {}) {
    const entry = entryFor(host, options);
    if (!entry) {
      return null;
    }
    return entry.preset == "custom" ? entry.custom || null : PRESETS[entry.preset] || null;
  },

  set(host, preset, custom, options = {}) {
    const { isPrivate, profileKey } = parseOptions(options);
    if (isPrivate) {
      watchPrivateEnd();
      privateSites.set(host, preset == "custom" ? { preset, custom } : { preset });
      return;
    }
    const sites = readSites();
    sites[profileKey] ??= {};
    sites[profileKey][host] = preset == "custom" ? { preset, custom } : { preset };
    writeSites(sites);
    try {
      const uri = Services.io.newURI(`https://${host}/`);
      const userContextId = lazy.WhimsyProfiles.idForKey(profileKey);
      const principal = Services.scriptSecurityManager.createContentPrincipal(uri, {
        userContextId,
      });
      Services.perms.addFromPrincipal(principal, PERM_TYPE, Services.perms.ALLOW_ACTION);
    } catch (e) {}
  },

  clear(host, options = {}) {
    const { isPrivate, profileKey } = parseOptions(options);
    if (isPrivate) {
      watchPrivateEnd();
      privateSites.set(host, null);
      return;
    }
    const sites = readSites();
    if (sites[profileKey]) {
      delete sites[profileKey][host];
      writeSites(sites);
    }
    try {
      const uri = Services.io.newURI(`https://${host}/`);
      const userContextId = lazy.WhimsyProfiles.idForKey(profileKey);
      const principal = Services.scriptSecurityManager.createContentPrincipal(uri, {
        userContextId,
      });
      Services.perms.removeFromPrincipal(principal, PERM_TYPE);
    } catch (e) {}
  },

  removeProfile(profileKey) {
    if (!profileKey || profileKey === "default") {
      return;
    }
    const sites = readSites();
    if (sites[profileKey]) {
      delete sites[profileKey];
      writeSites(sites);
    }
  },

  // Each new top-level page in a tab gets its site's user agent. W32 perf:
  // through the window's one tab progress listener (WhimsyTabEvents), new
  // documents only (a same-document change keeps its host). The listener
  // this replaced took the tabs listener's first argument (the <browser>)
  // for the web progress, so it never applied anything; it does now.
  initWindow(win) {
    lazy.WhimsyTabEvents.on(win, {
      events: ["LocationChange"],
      topLevel: true,
      newDocument: true,
      pref: FEATURE_PREF,
      handler: ({ webProgress, location }) => this.onNewPage(webProgress?.browsingContext, location),
    });
  },

  onNewPage(bc, location) {
    if (!bc) {
      return;
    }
    let host = "";
    try {
      host = location?.asciiHost ?? "";
    } catch (e) {
      // No host (about:, data:, file:).
    }
    const attrs = bc.top?.originAttributes ?? {};
    const isPrivate = (attrs.privateBrowsingId || 0) > 0;
    const popover = !!bc.top?.embedderElement?._whimsySidePanelUA;
    // Every page load in every tab comes through here: a host no profile has
    // a rule for, in a tab Whimsy never set, is done before the profile key
    // is looked up (that lookup can create a sync id for the container).
    if (!popover && !applied.has(bc) && !(host && hasAnyRule(host, isPrivate))) {
      return;
    }
    const profileKey = lazy.WhimsyProfiles.keyFor(attrs.userContextId || 0);
    const options = { isPrivate, profileKey };
    const ours = popover || (!!host && !!this.uaFor(host, options));
    // Nothing to set and nothing of Whimsy's to clear: someone else's user
    // agent (Responsive Design Mode) stays.
    if (!ours && !applied.has(bc)) {
      return;
    }
    this.applyTo(bc, host, options);
  },

  applyTo(browsingContext, host, options = null) {
    if (!browsingContext) {
      return;
    }
    if (!options) {
      const attrs = browsingContext.top?.originAttributes ?? {};
      const isPrivate = (attrs.privateBrowsingId || 0) > 0;
      const userContextId = attrs.userContextId || 0;
      const profileKey = lazy.WhimsyProfiles.keyFor(userContextId);
      options = { isPrivate, profileKey };
    }
    // W29 side panels: a page shown in the side panel popover keeps the
    // iPhone preset WhimsySidePanel gave it, whatever the site's own choice.
    const popover = browsingContext.top?.embedderElement?._whimsySidePanelUA;
    const ua = popover || (host ? this.uaFor(host, options) : null);
    const current = browsingContext.customUserAgent || "";
    if ((ua || "") != current) {
      browsingContext.customUserAgent = ua || "";
    }
    if (ua) {
      applied.add(browsingContext);
    } else {
      applied.delete(browsingContext);
    }
  },

  // Reload the given tab's browser once, after the pref change above has
  // committed, so onLocationChange picks up the new UA before the request.
  reload(win, tab) {
    tab.linkedBrowser.reload();
  },
};

// W8-49: clean up per-site UA overrides when a custom profile is deleted.
try {
  lazy.WhimsyProfiles.onDelete?.((id, key) => WhimsyUserAgent.removeProfile(key));
} catch (e) {}
