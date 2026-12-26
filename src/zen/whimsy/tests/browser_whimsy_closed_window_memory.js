/* Any copyright is dedicated to the Public Domain.
   https://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

// One observer left behind keeps a whole window in memory: its document, its
// scripts, and every collector pass over them from then on.

const { WhimsyQuickWindow } = ChromeUtils.importESModule(
  "resource:///modules/whimsy/WhimsyQuickWindow.sys.mjs"
);
const { WhimsySpaces } = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsySpaces.sys.mjs");
const { globalActions } = ChromeUtils.importESModule("resource:///modules/ZenUBGlobalActions.sys.mjs");
const memory = Cc["@mozilla.org/memory-reporter-manager;1"].getService(Ci.nsIMemoryReporterManager);
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

// Zen's window sync copies a new window's blank tab into this one.
const ownTabs = new Set(gBrowser.tabs);
registerCleanupFunction(() => {
  for (const tab of [...gBrowser.tabs]) {
    if (!ownTabs.has(tab)) {
      BrowserTestUtils.removeTab(tab);
    }
  }
});

const KINDS = {
  "normal window": () => BrowserTestUtils.openNewBrowserWindow(),
  "private window": () => BrowserTestUtils.openNewBrowserWindow({ private: true }),
  async "mini window"() {
    const win = WhimsyQuickWindow.open("about:blank");
    await WhimsyQuickWindow.whenReady(win);
    return win;
  },
};

// Hands back only a weak reference, so nothing here holds the window.
async function openAndClose(open) {
  let win = await open();
  await pause(500); // Deferred startup work holds the window until it has run.
  ok(win.document.querySelector("zen-library"), "The window has a Library");
  const ref = Cu.getWeakReference(win.document);
  await BrowserTestUtils.closeWindow(win);
  win = null;
  return ref;
}

async function countAlive(refs) {
  let alive = refs.length;
  for (let i = 0; i < 40 && alive; i++) {
    await new Promise(resolve => memory.minimizeMemoryUsage(resolve));
    await pause(250);
    alive = refs.filter(ref => ref.get()).length;
  }
  return alive;
}

add_task(async function test_closed_windows_leave_memory() {
  requestLongerTimeout(4); // Only a leak uses it: each kind then waits its full time.
  for (const [kind, open] of Object.entries(KINDS)) {
    const refs = [];
    for (let i = 0; i < 2; i++) {
      refs.push(await openAndClose(open));
    }
    is(await countAlive(refs), 0, `No closed ${kind} is still in memory`);
  }
});

// The command bar's "Move to" rows outlive the window that added them.
add_task(async function test_move_to_rows_follow_an_open_window() {
  const isMoveRow = action => action.commandId?.startsWith("whimsy:move-to-space-");
  const ids = () => globalActions.filter(isMoveRow).map(action => action.commandId);

  WhimsySpaces.syncSpaceActions(window);
  const before = ids();
  const privateWin = await BrowserTestUtils.openNewBrowserWindow({ private: true });
  WhimsySpaces.syncSpaceActions(privateWin);
  await BrowserTestUtils.closeWindow(privateWin);
  Assert.deepEqual(ids(), before, "A closed private window leaves no rows behind");

  // Rows that a second window added, for spaces this window has too.
  const own = globalActions.filter(isMoveRow);
  Assert.greater(own.length, 0, "This window's spaces have rows");
  const names = own.map(action => action.extraPayload.prettyName);
  const second = await BrowserTestUtils.openNewBrowserWindow();
  for (const action of own) {
    globalActions.splice(globalActions.indexOf(action), 1);
  }
  WhimsySpaces.syncSpaceActions(second);
  const added = globalActions.filter(isMoveRow);
  const order = ids();
  await BrowserTestUtils.closeWindow(second);
  const kept = globalActions.filter(isMoveRow);
  Assert.deepEqual(ids(), order, "The rows stay, in the same order");
  ok(!kept.some(action => added.includes(action)), "None still reads the closed window");
  Assert.deepEqual(kept.map(action => action.extraPayload.prettyName).sort(), names.sort(), "They still show their names");
});
