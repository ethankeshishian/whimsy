/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// W32 perf (P4): the page side of WhimsyPageHub.sys.mjs. For each event it
// hands the event, unchanged and in the same dispatch, to each routed
// feature actor in turn:
//
// - a feature whose actor already exists always gets the event, exactly as
//   it did from its own registration;
// - a feature with no actor yet gets one (getActor) only when WOULD_ACT
//   says a fresh actor could do something with this event. Each test below
//   is a copy (or a looser version) of that actor's own first checks, so it
//   is never stricter than the actor itself: whenever a fresh actor would
//   have acted, it's created and acts. When it says no, a fresh actor would
//   have returned without sending, drawing, or keeping anything.
//
// getActor() still applies each feature's own matches, allFrames, and
// message manager groups, so a feature never exists anywhere it couldn't
// before; where it may not, the getActor throw is the answer.

import { ROUTES } from "resource:///modules/whimsy/WhimsyPageHub.sys.mjs";

const pref = (name, fallback = true) => Services.prefs.getBoolPref(name, fallback);

// event type -> actor names, in registration order.
const BY_EVENT = new Map();
for (const [actor, events] of ROUTES) {
  for (const type of events) {
    if (!BY_EVENT.has(type)) {
      BY_EVENT.set(type, []);
    }
    BY_EVENT.get(type).push(actor);
  }
}

const isTop = hub => !hub.browsingContext.parent;
const isPrivate = hub => !!hub.browsingContext.usePrivateBrowsing;
const fieldOf = event => event.composedTarget ?? event.target;
const linkOf = event => event.target?.closest?.("a[href]") ?? null;

// The deepest focused element through same-origin frames: the walk
// WhimsyFieldEditorChild's own recheck starts from.
function deepActiveElement(doc) {
  let el = doc?.activeElement;
  while (el?.localName == "iframe") {
    let inner;
    try {
      inner = el.contentDocument;
    } catch {
      break;
    }
    if (!inner?.activeElement || inner.activeElement == inner.body) {
      break;
    }
    el = inner.activeElement;
  }
  return el;
}

// WhimsyFieldEditorChild's isMultilineBox: a textarea, or a contenteditable
// region's editing host. Its qualifies() starts with this.
function isMultilineBox(el) {
  if (!el) {
    return false;
  }
  if (el.localName == "textarea") {
    return true;
  }
  return !!el.isContentEditable && !el.parentElement?.isContentEditable;
}

export const WOULD_ACT = {
  // WhimsyPeopleChild: only links do anything.
  WhimsyPeople: (hub, event) => !!linkOf(event),

  // WhimsyEmailAliasesChild #onFocusIn: both prefs, not private, an input
  // (isEmailField takes inputs only).
  WhimsyEmailAliases: (hub, event) =>
    pref("whimsy.feature.email-aliases") &&
    pref("whimsy.email-aliases.button") &&
    !isPrivate(hub) &&
    HTMLInputElement.isInstance(fieldOf(event)),

  // WhimsyTOTPChild: #available, then focus needs an input (isCodeField
  // takes inputs only); a right-click reads whatever is under it.
  WhimsyTOTP: (hub, event) =>
    pref("whimsy.feature.totp") &&
    !isPrivate(hub) &&
    (event.type == "contextmenu" || HTMLInputElement.isInstance(fieldOf(event))),

  // WhimsyAIPreviewChild onOver: an http(s) link, with hover cards on. A
  // fresh actor has no link or rearm to leave.
  WhimsyAIPreview: (hub, event) => {
    const link = linkOf(event);
    return !!link && /^https?:/i.test(link.href) && pref("whimsy.feature.hover-cards");
  },

  // WhimsyScamCheckChild: its own page showing. What it finds goes to
  // WhimsyScamCheck.onSignals, which drops it unless the scam warning and
  // AI are on (WhimsyScamCheck.enabled); the parent still asks any page
  // itself (WhimsyScamCheck:Check) through getActor.
  WhimsyScamCheck: (hub, event) =>
    event.target == hub.document &&
    pref("whimsy.feature.ai-scam-warning") &&
    pref("whimsy.ai.enabled", false),

  // WhimsyAdultHistoryChild: the top document, both prefs, and a rating
  // label to read.
  WhimsyAdultHistory: (hub, event) => {
    const doc = hub.document;
    return (
      event.target == doc &&
      isTop(hub) &&
      pref("whimsy.feature.adult-history") &&
      pref("whimsy.adult-history.enabled") &&
      !!doc.querySelector('meta[name="rating" i], meta[http-equiv="rating" i]')
    );
  },

  // WhimsyImageTextChild start(): the feature on.
  WhimsyImageText: () => pref("whimsy.feature.image-text"),

  // WhimsySvgSaveChild: the feature on (it then always reports, even "not
  // an SVG", so the parent forgets the last one).
  WhimsySvgSave: () => pref("whimsy.feature.svg-save"),

  // WhimsyFieldEditorChild #recheck: a fresh actor reports and draws only
  // for a qualifying box, and qualifies() starts with isMultilineBox.
  WhimsyFieldEditor: hub => isMultilineBox(deepActiveElement(hub.document)),
};

export class WhimsyPageHubChild extends JSWindowActorChild {
  handleEvent(event) {
    const actors = BY_EVENT.get(event.type);
    if (!actors) {
      return;
    }
    for (const name of actors) {
      let actor = null;
      try {
        actor = this.manager.getExistingActor(name);
      } catch {}
      if (!actor) {
        let act = false;
        try {
          act = WOULD_ACT[name](this, event);
        } catch {
          // A page torn down mid-event: let the feature's own code decide.
          act = true;
        }
        if (!act) {
          continue;
        }
        try {
          actor = this.manager.getActor(name);
        } catch {
          // Not allowed in this document (its own matches, frames, or
          // group), or not registered.
          continue;
        }
      }
      try {
        actor.handleEvent(event);
      } catch (e) {
        console.error(`Whimsy page hub: ${name} ${event.type}`, e);
      }
    }
  }
}
