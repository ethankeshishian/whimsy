/* Any copyright is dedicated to the Public Domain.
   https://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

// One observer left behind keeps a whole window in memory: its document, its
// scripts, and every collector pass over them from then on.

const { WhimsyQuickWindow } = ChromeUtils.importESModule(
  "resource:///modules/whimsy/WhimsyQuickWindow.sys.mjs"
);
const memory = Cc["@mozilla.org/memory-reporter-manager;1"].getService(Ci.nsIMemoryReporterManager);
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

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
  for (let i = 0; i < 20 && alive; i++) {
    await new Promise(resolve => memory.minimizeMemoryUsage(resolve));
    await pause(250);
    alive = refs.filter(ref => ref.get()).length;
  }
  return alive;
}

add_task(async function test_closed_windows_leave_memory() {
  for (const [kind, open] of Object.entries(KINDS)) {
    const refs = [];
    for (let i = 0; i < 2; i++) {
      refs.push(await openAndClose(open));
    }
    is(await countAlive(refs), 0, `No closed ${kind} is still in memory`);
  }
});
