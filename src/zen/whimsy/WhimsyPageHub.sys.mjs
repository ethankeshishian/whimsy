/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// W32 perf (P4, plan §4.2): one small actor per page hears the common page
// events (load, pointer, focus, right-click) for the feature actors listed
// in ROUTES, and creates a feature's actor only when that feature could act
// on the event (WhimsyPageHubChild.sys.mjs has each feature's test). Before,
// every one of these actors was created, and its module loaded into the
// content process, on the first such event in every page and frame.
//
// The feature actors keep their own registrations, parents, and messages:
// the hub reaches them with getActor(), so each one's own matches,
// allFrames, and message manager groups still decide where it may exist,
// and their parents keep checking everything a child sends. The hub has no
// parent and sends nothing. Events a feature only needs once its actor
// exists (pagehide, mouseout) stay on the feature's own registration with
// createActor: false.
//
// This module is plain data plus register(); the child imports ROUTES from
// it, so it must stay free of imports.

// Every event the hub listens for, with the options each routed feature
// registered it with before. A feature can move here only if its options
// for the event are exactly these.
export const HUB_EVENTS = Object.freeze({
  DOMContentLoaded: {},
  pageshow: {},
  mouseover: {},
  focusin: { capture: true },
  focusout: { capture: true },
  contextmenu: { capture: true },
});

// [actor name, events the hub routes to it]. The order is the order the
// actors were registered in, so features hear an event in the same order
// as before.
export const ROUTES = Object.freeze([
  ["WhimsyPeople", ["mouseover"]],
  ["WhimsyEmailAliases", ["focusin"]],
  ["WhimsyTOTP", ["focusin", "contextmenu"]],
  ["WhimsyAIPreview", ["mouseover"]],
  ["WhimsyScamCheck", ["pageshow"]],
  ["WhimsyAdultHistory", ["DOMContentLoaded", "pageshow"]],
  ["WhimsyImageText", ["DOMContentLoaded", "pageshow"]],
  ["WhimsySvgSave", ["contextmenu"]],
  ["WhimsyFieldEditor", ["focusin", "focusout"]],
].map(([actor, events]) => Object.freeze([actor, Object.freeze(events)])));

// The union of the routed actors' own matches (each is still checked by
// getActor). The hub runs in every frame; top-only features are top-only
// through their own registration.
export const HUB_MATCHES = Object.freeze(["https://*/*", "http://*/*", "file:///*"]);

export const WhimsyPageHub = {
  register() {
    if (this._registered) {
      return;
    }
    this._registered = true;
    const events = {};
    for (const [name, options] of Object.entries(HUB_EVENTS)) {
      events[name] = { ...options };
    }
    ChromeUtils.registerWindowActor("WhimsyPageHub", {
      child: {
        esModuleURI: "resource:///modules/whimsy/WhimsyPageHubChild.sys.mjs",
        events,
      },
      matches: [...HUB_MATCHES],
      allFrames: true,
      // No parent: nothing from the page goes anywhere through the hub.
      safeForUntrustedWebProcess: true,
    });
  },
};
