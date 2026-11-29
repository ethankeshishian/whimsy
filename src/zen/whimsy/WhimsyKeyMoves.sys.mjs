/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// W32 Elaris E4: in about:keyboard, a key another action already has moves
// to the action you give it, at once, with no dialog. The action that lost
// it is cleared (and marked with whimsy-key-conflict, naming the new
// owner), and Whimsy's Undo toast puts both keys back as they were. A key
// that can't change (Hide Whimsy, Copy, Quit) never moves; the page keeps
// recording and says why.
//
// The page (whimsy-customkeys-js.patch) asks for a move with
// "CustomKeys:WhimsyMove"; CustomKeysParent hands every message here first
// (whimsy-CustomKeysParent-sys-mjs.patch). Undo tells the page with
// "CustomKeys:WhimsyUndone" so its rows show the keys again. The Undo
// offer lasts until another shortcut changes or the page goes away.

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  CustomKeys: "moz-src:///browser/components/customkeys/CustomKeys.sys.mjs",
  WhimsyCommands: "resource:///modules/whimsy/WhimsyCommands.sys.mjs",
  WhimsyUndo: "resource:///modules/whimsy/WhimsyUndo.sys.mjs",
});

const FEATURE_PREF = "whimsy.feature.key-moves";
const MOVE_MESSAGE = "CustomKeys:WhimsyMove";
const UNDONE_MESSAGE = "CustomKeys:WhimsyUndone";
// Messages that change a shortcut some other way: the Undo offer goes.
const CHANGES = new Set(["CustomKeys:ChangeKey", "CustomKeys:ClearKey", "CustomKeys:ResetAll", "CustomKeys:ResetKey"]);

// actor -> { win, entry, toast }: the move Undo is offered for.
const pending = new WeakMap();

function browserWindows(actor) {
  const top = actor.browsingContext?.topChromeWindow;
  return [top, ...Services.wm.getEnumerator("navigator:browser")].filter(
    (w, i, all) => w && !w.closed && all.indexOf(w) == i
  );
}

function keyElements(actor, id) {
  return browserWindows(actor)
    .map(win => win.document.getElementById(id))
    .filter(el => el?.localName == "key");
}

export const WhimsyKeyMoves = {
  get enabled() {
    return Services.prefs.getBoolPref(FEATURE_PREF, true);
  },

  /**
   * A key as it is: its binding (as CustomKeys.changeKey takes it), whether
   * it's customized, and its whimsy-key-conflict mark in each window.
   */
  snapshot(actor, id) {
    const els = keyElements(actor, id);
    const el = els[0];
    const binding = {};
    for (const attr of ["modifiers", "key", "keycode"]) {
      if (el?.hasAttribute(attr)) {
        binding[attr] = el.getAttribute(attr);
      }
    }
    return {
      id,
      binding,
      customized: !!lazy.CustomKeys.getDefaultKey(id),
      marks: els.map(keyEl => [keyEl, keyEl.getAttribute(lazy.WhimsyCommands.CONFLICT_ATTR)]),
    };
  },

  restore(snap) {
    if (snap.customized) {
      lazy.CustomKeys.changeKey(snap.id, snap.binding);
    } else {
      lazy.CustomKeys.resetKey(snap.id);
    }
    for (const [keyEl, mark] of snap.marks) {
      if (mark == null) {
        keyEl.removeAttribute(lazy.WhimsyCommands.CONFLICT_ATTR);
      } else {
        keyEl.setAttribute(lazy.WhimsyCommands.CONFLICT_ATTR, mark);
      }
    }
  },

  /**
   * Move a taken key: clear `conflictId`, then give `id` the key (or, with
   * `reset`, its default). Offers Undo in a toast.
   *
   * @param {JSWindowActorParent} actor - about:keyboard's CustomKeysParent
   * @param {object} data - { id, conflictId, modifiers, key, keycode,
   *   reset, shortcut, label }: shortcut and label name the key and the
   *   action that gets it, for the toast
   * @returns {{ key: object, conflict: object }|null} both rows' new data
   */
  move(actor, data) {
    const { id, conflictId } = data ?? {};
    if (!this.enabled || !id || !conflictId || id == conflictId) {
      return null;
    }
    const conflictEl = keyElements(actor, conflictId)[0];
    if (!conflictEl || conflictEl.getAttribute("internal") == "true") {
      return null; // A key that can't change never moves.
    }
    this.forget(actor);
    const before = [this.snapshot(actor, id), this.snapshot(actor, conflictId)];
    lazy.CustomKeys.clearKey(conflictId);
    if (data.reset) {
      lazy.CustomKeys.resetKey(id);
    } else {
      lazy.CustomKeys.changeKey(id, { modifiers: data.modifiers, key: data.key, keycode: data.keycode });
    }
    for (const keyEl of keyElements(actor, conflictId)) {
      keyEl.setAttribute(lazy.WhimsyCommands.CONFLICT_ATTR, id);
    }

    const win = actor.browsingContext.topChromeWindow;
    const entry = {
      type: "key-move",
      undo: () => {
        pending.delete(actor);
        for (const snap of before) {
          this.restore(snap);
        }
        try {
          actor.sendAsyncMessage(UNDONE_MESSAGE, {
            keys: [id, conflictId].map(keyId => ({ id: keyId, ...actor.getKeyData(keyId) })),
          });
        } catch (e) {
          // The page has gone; the keys are back regardless.
        }
      },
    };
    const toast = lazy.WhimsyUndo.showToast(win, "whimsy-customkeys-moved-to", entry, {
      shortcut: String(data.shortcut ?? ""),
      action: String(data.label ?? ""),
    });
    pending.set(actor, { win, entry, toast });
    return { key: actor.getKeyData(id), conflict: actor.getKeyData(conflictId) };
  },

  /** The move's Undo is no longer offered (another change, or the page left). */
  forget(actor) {
    const shown = pending.get(actor);
    if (!shown) {
      return;
    }
    pending.delete(actor);
    lazy.WhimsyUndo.removeEntry(shown.win, shown.entry);
    if (shown.toast && !shown.toast.closing) {
      shown.toast.close();
    }
  },

  /** Whether a move's Undo is still offered on this page. */
  offered(actor) {
    return pending.has(actor);
  },

  /**
   * CustomKeysParent's receiveMessage hook. Returns the reply for Whimsy's
   * own message, or undefined to let CustomKeysParent handle the message.
   */
  receiveMessage(actor, message) {
    if (message.name == MOVE_MESSAGE) {
      return this.move(actor, message.data);
    }
    if (CHANGES.has(message.name)) {
      this.forget(actor);
    }
    return undefined;
  },
};
