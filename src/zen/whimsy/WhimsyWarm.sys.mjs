/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// W32 perf (P10, plan §4.8): warming that makes the next click feel faster.
//
// Speculative connect on link hover. Firefox already does this on http
// pages (nsDocShell::OnOverLink), and on https pages only with
// network.predictor.enable-hover-on-ssl, which is off. This covers the
// https page case: when the pointer rests on an http(s) link for a moment,
// Firefox's own nsISpeculativeConnect opens the connection (DNS, TCP, and
// TLS) to the link's host. It never sends a request or starts a load, and
// it's made exactly the way OnOverLink makes it: the link's origin with the
// page's origin attributes, through the page's docShell. Necko still
// applies its own rules (no speculative connect through a proxy, the
// parallel limit, HTTPS-Only upgrades).
//
// It stays off wherever Firefox's own switches say no to speculative work,
// in private windows, and while battery saver is on.
//
// Tab warming needs nothing from Whimsy: Firefox warms a tab's layers on
// tab hover and for the Ctrl+Tab target (browser.tabs.remote.warmup.*,
// on by default, not overridden in prefs/).
//
// This module runs in the content process. WhimsyPeopleChild, which the
// page hub creates on the first link hover, loads it on first use.

import { clearTimeout, setTimeout } from "resource://gre/modules/Timer.sys.mjs";

const ENABLED_PREF = "whimsy.hover-connect.enabled";
const DELAY_PREF = "whimsy.hover-connect.delay-ms";
const DELAY_MS = 150;
// One connection per host per page for this long: a second hover on the
// same host while the first connection is fresh would only ask Necko for a
// connection it already has.
const REPEAT_MS = 10000;

function boolPref(name, fallback) {
  try {
    return Services.prefs.getBoolPref(name, fallback);
  } catch {
    // Set to another type: treat it as off.
    return false;
  }
}

function intPref(name, fallback) {
  try {
    return Services.prefs.getIntPref(name, fallback);
  } catch {
    return fallback;
  }
}

export const WhimsyWarm = {
  ENABLED_PREF,
  DELAY_PREF,
  DELAY_MS,
  REPEAT_MS,

  // Whether prefs allow a hover connection at all.
  hoverConnectAllowed() {
    return (
      boolPref(ENABLED_PREF, true) &&
      // Firefox's switch for every speculative connection: 0 turns them off.
      intPref("network.http.speculative-parallel-limit", 20) > 0 &&
      // The old predictor's switch, which privacy guides still turn off.
      boolPref("network.predictor.enabled", true) &&
      // Someone who turned off DNS prefetching wants no early lookups.
      !boolPref("network.dns.disablePrefetch", false) &&
      !boolPref("network.dns.disablePrefetchFromHTTPS", false) &&
      // With this on, Firefox connects on hover itself (OnOverLink).
      !boolPref("network.predictor.enable-hover-on-ssl", false) &&
      !boolPref("whimsy.battery-saver.active", false) &&
      !Services.io.offline
    );
  },

  get delay() {
    return Math.max(0, intPref(DELAY_PREF, DELAY_MS));
  },
};

// One per WhimsyPeopleChild: the link the pointer is resting on, and the
// hosts this page has already connected to.
export class WhimsyHoverConnect {
  #actor;
  #timer = null;
  #link = null;
  #uri = null;
  #recent = new Map();

  constructor(actor) {
    this.#actor = actor;
  }

  // The link URL a connection is waiting on, or null. For tests.
  get pending() {
    return this.#uri?.spec ?? null;
  }

  // The pointer entered a link: connect if it's still there after the delay.
  over(link) {
    this.cancel();
    const uri = this.#target(link);
    if (!uri) {
      return;
    }
    this.#link = link;
    this.#uri = uri;
    this.#timer = setTimeout(() => {
      this.#timer = null;
      this.#link = null;
      this.#uri = null;
      this.#connect(link, uri);
    }, WhimsyWarm.delay);
  }

  // The pointer left a link.
  out(link) {
    if (link == this.#link) {
      this.cancel();
    }
  }

  cancel() {
    if (this.#timer) {
      clearTimeout(this.#timer);
    }
    this.#timer = null;
    this.#link = null;
    this.#uri = null;
  }

  // The link's URI when a connection to it is wanted, or null.
  #target(link) {
    const actor = this.#actor;
    if (actor.browsingContext.usePrivateBrowsing) {
      return null;
    }
    const doc = actor.document;
    // Firefox already connects on hover on http pages; other pages (file,
    // about) get nothing, as in Firefox.
    if (!doc?.documentURIObject?.schemeIs("https")) {
      return null;
    }
    // OnOverLink skips links being edited.
    if (link.isContentEditable || !WhimsyWarm.hoverConnectAllowed()) {
      return null;
    }
    let uri;
    try {
      uri = Services.io.newURI(link.href);
    } catch {
      return null;
    }
    if (!uri.schemeIs("http") && !uri.schemeIs("https")) {
      return null;
    }
    // The page's own host is already connected.
    if (uri.prePath == doc.documentURIObject.prePath) {
      return null;
    }
    const last = this.#recent.get(uri.prePath);
    if (last !== undefined && Date.now() - last < REPEAT_MS) {
      return null;
    }
    return uri;
  }

  #connect(link, uri) {
    try {
      const actor = this.#actor;
      // The page may have gone, the link with it, or a pref changed.
      if (!link.isConnected || link.ownerDocument != actor.document || !this.#target(link)) {
        return;
      }
      // As OnOverLink: this would be a navigation, so the connection is for
      // the link's origin, with the page's origin attributes.
      const principal = Services.scriptSecurityManager.createContentPrincipal(
        uri,
        actor.document.nodePrincipal.originAttributes
      );
      this.#recent.set(uri.prePath, Date.now());
      Services.io.speculativeConnect(uri, principal, actor.docShell, false);
    } catch {
      // The actor was torn down while waiting.
    }
  }
}
