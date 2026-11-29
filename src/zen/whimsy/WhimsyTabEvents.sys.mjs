/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// W32 perf (plan F5, F6, 4.3): one dispatcher per window for tab events and
// tab progress. Each feature used to add its own tab-container listener per
// event and its own tabs progress listener, so a new tab, a tab switch, or a
// navigation ran every feature's checks one listener at a time. Here each
// event type has one listener per window and the window has one tabs
// progress listener; subscribers say what they want and the dispatcher
// filters before calling them:
//
//   WhimsyTabEvents.on(win, {
//     events: ["TabSelect", "TabAttrModified", "LocationChange", "StateChange"],
//     handler,             // (event) for tab events, (info) for progress
//     selectedOnly: false, // only the selected tab / browser
//     pref: null,          // a bool pref (default true); off skips the call
//     capture: false,      // tab events: listen in the capture phase
//     topLevel: false,     // progress: top-level documents only
//     newDocument: false,  // LocationChange: skip same-document changes
//   }) -> off()
//
// A progress `info` is { win, browser, webProgress, request, location,
// flags, isTopLevel, sameDocument, isErrorPage, isSelected, tab } for
// LocationChange and { win, browser, webProgress, request, stateFlags,
// status, isTopLevel, isSelected, tab } for StateChange. Handlers run in the
// order they subscribed; one that throws is reported and the rest still run.
// Deferrals (setTimeout after TabOpen, while Zen adopts the tab) stay with
// the subscriber.

const PROGRESS_EVENTS = new Set(["LocationChange", "StateChange"]);

// Bool prefs subscribers are gated on, read once and kept current.
const prefValues = new Map();
function prefOn(name) {
  let value = prefValues.get(name);
  if (value === undefined) {
    const read = () => {
      try {
        return Services.prefs.getBoolPref(name, true);
      } catch (e) {
        return true;
      }
    };
    value = read();
    prefValues.set(name, value);
    Services.prefs.addObserver(name, () => prefValues.set(name, read()));
  }
  return value;
}

// win -> { tabListeners: Map(key -> { type, capture, subs, listener }),
//          progress: { LocationChange: [], StateChange: [] }, listener }
const windows = new WeakMap();

function stateFor(win) {
  let state = windows.get(win);
  if (state) {
    return state;
  }
  state = {
    tabListeners: new Map(),
    progress: { LocationChange: [], StateChange: [] },
    listener: null,
    // Live addTabsProgressListener registrations (for tests: always 0 or 1).
    registrations: 0,
  };
  windows.set(win, state);
  win.addEventListener("unload", () => teardown(win), { once: true });
  return state;
}

function teardown(win) {
  const state = windows.get(win);
  if (!state) {
    return;
  }
  windows.delete(win);
  const container = win.gBrowser?.tabContainer;
  for (const { type, capture, listener } of state.tabListeners.values()) {
    container?.removeEventListener(type, listener, capture);
  }
  state.tabListeners.clear();
  if (state.listener) {
    try {
      win.gBrowser?.removeTabsProgressListener(state.listener);
    } catch (e) {}
    state.listener = null;
    state.registrations--;
  }
}

function call(sub, arg) {
  try {
    sub.handler(arg);
  } catch (e) {
    console.error("WhimsyTabEvents:", e);
  }
}

function wants(sub) {
  return !sub.pref || prefOn(sub.pref);
}

function tabFor(win, browser) {
  try {
    return win.gBrowser.getTabForBrowser(browser);
  } catch (e) {
    return null;
  }
}

function progressListener(win, state) {
  const { gBrowser } = win;
  const LOCATION_CHANGE_SAME_DOCUMENT = Ci.nsIWebProgressListener.LOCATION_CHANGE_SAME_DOCUMENT;
  const LOCATION_CHANGE_ERROR_PAGE = Ci.nsIWebProgressListener.LOCATION_CHANGE_ERROR_PAGE;
  return {
    QueryInterface: ChromeUtils.generateQI(["nsIWebProgressListener", "nsISupportsWeakReference"]),
    onLocationChange(browser, webProgress, request, location, flags) {
      const subs = state.progress.LocationChange;
      if (!subs.length) {
        return;
      }
      const isTopLevel = !!webProgress?.isTopLevel;
      const sameDocument = !!(flags & LOCATION_CHANGE_SAME_DOCUMENT);
      const isSelected = browser == gBrowser.selectedBrowser;
      let tab;
      const info = {
        win, browser, webProgress, request, location, flags,
        isTopLevel, sameDocument, isSelected,
        isErrorPage: !!(flags & LOCATION_CHANGE_ERROR_PAGE),
        get tab() {
          return (tab ??= tabFor(win, browser));
        },
      };
      for (const sub of subs.slice()) {
        if ((sub.topLevel && !isTopLevel) || (sub.newDocument && sameDocument) ||
            (sub.selectedOnly && !isSelected) || !wants(sub)) {
          continue;
        }
        call(sub, info);
      }
    },
  };
}

function stateChange(win, state) {
  const { gBrowser } = win;
  return (browser, webProgress, request, stateFlags, status) => {
    const isTopLevel = !!webProgress?.isTopLevel;
    const isSelected = browser == gBrowser.selectedBrowser;
    let tab;
    const info = {
      win, browser, webProgress, request, stateFlags, status, isTopLevel, isSelected,
      get tab() {
        return (tab ??= tabFor(win, browser));
      },
    };
    for (const sub of state.progress.StateChange.slice()) {
      if ((sub.topLevel && !isTopLevel) || (sub.selectedOnly && !isSelected) || !wants(sub)) {
        continue;
      }
      call(sub, info);
    }
  };
}

// The tab-container listener for one event type (and phase).
function tabListener(win, entry) {
  return event => {
    for (const sub of entry.subs.slice()) {
      if (sub.selectedOnly) {
        const target = event.target;
        if (target?.localName == "tab" && target != win.gBrowser.selectedTab) {
          continue;
        }
      }
      if (wants(sub)) {
        call(sub, event);
      }
    }
  };
}

export const WhimsyTabEvents = {
  /**
   * Subscribes to tab events and tab progress in `win`. Returns a function
   * that unsubscribes.
   */
  on(win, options) {
    const { events, handler } = options ?? {};
    if (!win?.gBrowser || typeof handler != "function" || !events?.length) {
      return () => {};
    }
    const state = stateFor(win);
    const sub = {
      handler,
      selectedOnly: !!options.selectedOnly,
      pref: options.pref || null,
      capture: !!options.capture,
      topLevel: !!options.topLevel,
      newDocument: !!options.newDocument,
    };
    const removers = [];
    for (const type of new Set(events)) {
      if (PROGRESS_EVENTS.has(type)) {
        removers.push(this._addProgress(win, state, type, sub));
      } else {
        removers.push(this._addTabEvent(win, state, type, sub));
      }
    }
    let off = false;
    return () => {
      if (!off) {
        off = true;
        for (const remove of removers) {
          remove();
        }
      }
    };
  },

  _addTabEvent(win, state, type, sub) {
    const key = `${type}:${sub.capture}`;
    let entry = state.tabListeners.get(key);
    if (!entry) {
      entry = { type, capture: sub.capture, subs: [] };
      entry.listener = tabListener(win, entry);
      state.tabListeners.set(key, entry);
      win.gBrowser.tabContainer.addEventListener(type, entry.listener, sub.capture);
    }
    entry.subs.push(sub);
    return () => {
      const index = entry.subs.indexOf(sub);
      if (index != -1) {
        entry.subs.splice(index, 1);
      }
      if (!entry.subs.length && state.tabListeners.get(key) == entry) {
        state.tabListeners.delete(key);
        win.gBrowser?.tabContainer?.removeEventListener(type, entry.listener, entry.capture);
      }
    };
  },

  _addProgress(win, state, type, sub) {
    if (!state.listener) {
      state.listener = progressListener(win, state);
      win.gBrowser.addTabsProgressListener(state.listener);
      state.registrations++;
    }
    const list = state.progress[type];
    list.push(sub);
    // Tabbrowser calls a method only when the listener has it.
    if (type == "StateChange" && !state.listener.onStateChange) {
      state.listener.onStateChange = stateChange(win, state);
    }
    return () => {
      const index = list.indexOf(sub);
      if (index != -1) {
        list.splice(index, 1);
      }
      if (type == "StateChange" && !list.length && state.listener) {
        delete state.listener.onStateChange;
      }
      if (state.listener && !state.progress.LocationChange.length && !state.progress.StateChange.length) {
        try {
          win.gBrowser?.removeTabsProgressListener(state.listener);
        } catch (e) {}
        state.listener = null;
        state.registrations--;
      }
    };
  },

  // For tests: how many subscribers and DOM listeners a window has.
  _countsForTesting(win) {
    const state = windows.get(win);
    if (!state) {
      return { tabListeners: 0, subscribers: 0, progress: 0, hasProgressListener: false, progressListeners: 0 };
    }
    let subscribers = 0;
    for (const entry of state.tabListeners.values()) {
      subscribers += entry.subs.length;
    }
    return {
      tabListeners: state.tabListeners.size,
      subscribers,
      progress: state.progress.LocationChange.length + state.progress.StateChange.length,
      hasProgressListener: !!state.listener,
      progressListeners: state.registrations,
    };
  },
};
