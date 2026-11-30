/* Any copyright is dedicated to the Public Domain.
   https://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

// W33 perf: Zen's playing-media notes (the media card's and a sounding
// tab's) step a sprite at 30 fps while media plays. In a window that isn't
// active they hold their frame (whimsy-browser.css); in the active window
// they run as Zen draws them, with the same animation.

function isInactive(win) {
  return win.document.documentElement.matches(":-moz-window-inactive");
}

function notesAnimation(win, notes) {
  const cs = win.getComputedStyle(notes, "::before");
  return { name: cs.animationName, state: cs.animationPlayState, duration: cs.animationDuration };
}

const startTabs = new Set(gBrowser.tabs);
registerCleanupFunction(() => {
  for (const tab of gBrowser.tabs.filter(t => !startTabs.has(t))) {
    BrowserTestUtils.removeTab(tab);
  }
});

add_task(async function test_notes_pause_in_inactive_window() {
  // A playing media card, as ZenMediaController builds it.
  const toolbar = document.getElementById("zen-media-controls-toolbar");
  const template = document.getElementById("zen-media-card-template");
  ok(toolbar && template, "Zen's media toolbar and card template are here");
  const card = template.content.cloneNode(true).querySelector(".zen-media-card");
  card.classList.add("playing");
  card.setAttribute("whimsy-test-card", "true");
  toolbar.append(card);
  registerCleanupFunction(() => card.remove());
  const cardNotes = card.querySelector(".zen-media-notes");
  ok(cardNotes, "The card has its notes");

  // A tab playing sound shows notes on its icon.
  const tab = gBrowser.selectedTab;
  const tabNotes = tab.querySelector(".zen-media-notes");
  ok(tabNotes, "The tab has its notes");
  tab.toggleAttribute("soundplaying", true);
  registerCleanupFunction(() => tab.removeAttribute("soundplaying"));

  await SimpleTest.promiseFocus(window);
  await TestUtils.waitForCondition(() => !isInactive(window), "window is active");
  const active = notesAnimation(window, cardNotes);
  is(active.name, "zen-note-sprite", "The card's notes use Zen's sprite");
  is(active.duration, "3s", "at Zen's pace");
  is(active.state, "running", "and move in the active window");
  is(notesAnimation(window, tabNotes).state, "running", "The tab's notes move too");

  const other = await BrowserTestUtils.openNewBrowserWindow();
  await SimpleTest.promiseFocus(other);
  await TestUtils.waitForCondition(() => isInactive(window), "main window is inactive behind another window");
  const inactive = notesAnimation(window, cardNotes);
  is(inactive.state, "paused", "Behind another window the card's notes hold their frame");
  is(inactive.name, "zen-note-sprite", "on the same animation");
  is(notesAnimation(window, tabNotes).state, "paused", "and so do the tab's");

  await BrowserTestUtils.closeWindow(other);
  await SimpleTest.promiseFocus(window);
  await TestUtils.waitForCondition(() => !isInactive(window), "window is active again");
  is(notesAnimation(window, cardNotes).state, "running", "Active again, the card's notes move");
  // Zen's window sync swaps tab browsers when the other window closes, so
  // look the selected tab's notes up again.
  const shownNotes = gBrowser.selectedTab.querySelector(".zen-media-notes");
  info(`tab notes connected: ${tabNotes.isConnected}, same document: ${tabNotes.ownerDocument == document}`);
  is(notesAnimation(window, shownNotes).state, "running", "and the tab's");
});
