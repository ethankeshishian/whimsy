/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// A window's recently closed tabs, to read and not to change.
//
// SessionStore.getClosedTabDataForWindow() hands out a deep copy: every page
// in every closed tab's history, with its icon, scroll positions, and the
// rest. That's right for a caller that changes or keeps the data. Reading an
// address or a title out of it doesn't need the copy, and some of Whimsy's
// readers run each time a tab closes or the command bar opens.

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  SessionStore: "moz-src:///browser/components/sessionstore/SessionStore.sys.mjs",
});

/**
 * The same tabs in the same order as getClosedTabDataForWindow(), without
 * the copy. The array is the caller's own; the tabs in it are SessionStore's.
 * Never change one, and never hold on to one: a tab forgotten later stays
 * in memory for as long as something points at it.
 *
 * @param {Window} win
 * @returns {object[]}
 */
export function readClosedTabs(win) {
  const state = lazy.SessionStore.getInternalObjectState(win);
  if (!state) {
    // Not tracked: a window that's closing, or not a browser window.
    // SessionStore answers for the first and throws for the second.
    return lazy.SessionStore.getClosedTabDataForWindow(win);
  }
  const tabs = state._closedTabs ?? [];
  const groups = state.closedGroups ?? [];
  if (!groups.length) {
    return tabs.slice();
  }
  const list = [];
  let t = 0;
  for (const group of groups) {
    while (t < tabs.length && !(group.closedAt > tabs[t].closedAt)) {
      list.push(tabs[t++]);
    }
    list.push(...group.tabs);
  }
  return list.concat(tabs.slice(t));
}
