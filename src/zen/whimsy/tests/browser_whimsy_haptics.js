/* Any copyright is dedicated to the Public Domain.
   https://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

// W32 haptics (Elaris item 5): a Force Touch tap when a split divider or the
// sidebar's edge reaches its stop, a dropped tab lands in a folder, or a
// space switch lands. Each moment taps exactly once; dragging on against a
// stop, moving short of it, grouping a tab without a drop, and every slide
// but a burst's last are silent. whimsy.haptics.enabled turns it all off.
// On macOS the native bridge's own counter must move with the front end's.

const { WhimsyHaptics } = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsyHaptics.sys.mjs");
const { WhimsySpaceSwitchQueue } = ChromeUtils.importESModule(
  "resource:///modules/whimsy/WhimsySpaceSwitchQueue.sys.mjs"
);

const PREF = "whimsy.haptics.enabled";
const IS_MAC = AppConstants.platform == "macosx";

function nativeCount() {
  return WhimsyHaptics.testNative?.performedCount ?? 0;
}

// Zeroes the counters and remembers the native count, so check() can say
// the native side was reached exactly as often as the front end tapped.
function begin() {
  WhimsyHaptics.testReset();
  return nativeCount();
}

function check(nativeBefore, expected, message) {
  const counts = WhimsyHaptics.testCounts();
  const total = Object.values(expected).reduce((sum, n) => sum + n, 0);
  is(counts.total, total, `${message}: ${total} tap(s) in all`);
  for (const [moment, n] of Object.entries(expected)) {
    is(counts.moments[moment] ?? 0, n, `${message}: ${moment} tapped ${n} time(s)`);
  }
  if (IS_MAC) {
    is(nativeCount() - nativeBefore, total, `${message}: the native bridge played each tap`);
  }
}

function count(moment) {
  return WhimsyHaptics.testCounts().moments[moment] ?? 0;
}

add_setup(async function () {
  registerCleanupFunction(() => {
    Services.prefs.clearUserPref(PREF);
    WhimsyHaptics.testReset();
  });
});

add_task(async function test_pref_and_bridge() {
  ok(Services.prefs.getBoolPref(PREF), "Haptics are on by default");
  Assert.throws(() => WhimsyHaptics.perform("nonsense"), /unknown moment/, "An unknown moment is a bug, not a silent no-op");

  let before = begin();
  ok(WhimsyHaptics.perform("split-stop"), "A moment plays while the pref is on");
  check(before, { "split-stop": 1 }, "One perform()");
  is(WhimsyHaptics.testCounts().patterns.alignment, 1, "A stop plays the alignment pattern");
  ok(WhimsyHaptics.perform("space-land"), "A landing plays");
  is(WhimsyHaptics.testCounts().patterns.levelChange, 1, "A landing plays the level change pattern");

  Services.prefs.setBoolPref(PREF, false);
  before = begin();
  ok(!WhimsyHaptics.perform("folder-drop"), "Nothing plays with the pref off");
  check(before, {}, "Pref off");
  Services.prefs.clearUserPref(PREF);

  if (IS_MAC) {
    const native = WhimsyHaptics.testNative;
    ok(native, "macOS has the native bridge (@whimsy/haptics;1)");
    if (native) {
      const start = native.performedCount;
      native.perform(Ci.nsIWhimsyHaptics.PATTERN_LEVEL_CHANGE);
      is(native.performedCount, start + 1, "The bridge counts what it hands to macOS");
      // NS_ERROR_INVALID_ARG and NS_ERROR_ILLEGAL_VALUE are the same code
      // (0x80070057) and XPConnect names it ILLEGAL_VALUE in the message, so
      // match the result, not the text.
      Assert.throws(
        () => native.perform(99),
        e => e.result == Cr.NS_ERROR_INVALID_ARG,
        "An unknown pattern is refused"
      );
      is(native.performedCount, start + 1, "A refused pattern isn't counted");
    }
  } else {
    is(WhimsyHaptics.testNative, null, "No native bridge off macOS, and nothing throws");
  }
});

// The split divider: dragging pushes the right pane down to its smallest
// size (zen.splitView.min-resize-width); reaching it taps once, dragging on
// against it is silent, backing off and coming back taps again.
add_task(async function test_split_divider_stop() {
  const left = await BrowserTestUtils.openNewForegroundTab(gBrowser, "https://example.com/?haptics-split-left");
  const right = await BrowserTestUtils.openNewForegroundTab(gBrowser, "https://example.com/?haptics-split-right");
  gZenViewSplitter.splitTabs([left, right], "vsep");
  let pressed = false;
  try {
    await TestUtils.waitForCondition(() => gZenViewSplitter.splitViewActive, "The split is open");
    const divider = await TestUtils.waitForCondition(() => {
      const el = gZenViewSplitter.overlay?.querySelector(".zen-split-view-splitter[orient='vertical']");
      const rect = el?.getBoundingClientRect();
      if (!rect?.width || !rect.height) {
        return null;
      }
      const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
      return hit == el ? el : null;
    }, "The divider is on screen and hit-testable");
    const node = divider.parentSplitNode;
    ok(node?.children?.length == 2, "The divider splits two panes");
    const min = gZenViewSplitter.minResizeWidth;
    ok(Number.isFinite(min) && min > 0, "Panes have a minimum size");
    const panel = gZenViewSplitter.tabBrowserPanel.getBoundingClientRect();
    const rect = divider.getBoundingClientRect();
    const startX = rect.x + rect.width / 2;
    const y = rect.y + rect.height / 2;
    const rightStart = node.children[1].sizeInParent;
    const toStop = rightStart - min;
    ok(toStop > 4, "The right pane starts well above its minimum");

    const before = begin();
    // Drags the divider right by `percent` of the panel and waits for Zen's
    // frame to lay the panes out.
    const dragTo = async percent => {
      EventUtils.synthesizeMouseAtPoint(startX + (panel.width * percent) / 100, y, { type: "mousemove" }, window);
      const expected = Math.max(min, rightStart - percent);
      await TestUtils.waitForCondition(
        () => Math.abs(node.children[1].sizeInParent - expected) < 0.2,
        `The right pane is ${expected.toFixed(1)}%`
      );
    };

    EventUtils.synthesizeMouseAtPoint(startX, y, { type: "mousedown" }, window);
    pressed = true;
    await TestUtils.waitForCondition(
      () => gZenViewSplitter.tabBrowserPanel.hasAttribute("zen-split-resizing"),
      "The divider drag started"
    );
    await dragTo(toStop * 0.3);
    await dragTo(toStop * 0.6);
    is(count("split-stop"), 0, "Moving short of the stop is silent");
    await dragTo(toStop + 1);
    is(count("split-stop"), 1, "Reaching the stop taps once");
    await dragTo(toStop + 2);
    await dragTo(toStop + 3);
    is(count("split-stop"), 1, "Dragging on against the stop is silent");
    await dragTo(toStop * 0.5);
    is(count("split-stop"), 1, "Backing off is silent");
    await dragTo(toStop + 2);
    is(count("split-stop"), 2, "Reaching it again taps again");
    EventUtils.synthesizeMouseAtPoint(startX + (panel.width * (toStop + 2)) / 100, y, { type: "mouseup" }, window);
    pressed = false;
    await TestUtils.waitForCondition(
      () => !gZenViewSplitter.tabBrowserPanel.hasAttribute("zen-split-resizing"),
      "The divider drag ended"
    );
    check(before, { "split-stop": 2 }, "Split divider drag");
  } finally {
    if (pressed) {
      EventUtils.synthesizeMouseAtPoint(1, 1, { type: "mouseup" }, window);
    }
    gZenViewSplitter.unsplitCurrentView();
    BrowserTestUtils.removeTab(right);
    BrowserTestUtils.removeTab(left);
  }
});

// The sidebar's edge: its widest width (zen.view.sidebar-expanded.max-width)
// and its narrowest (--zen-toolbox-min-width) each tap once when reached.
add_task(async function test_sidebar_width_stops() {
  ok(!gZenCompactModeManager.preference, "The sidebar is open (not compact mode)");
  const toolbox = gNavToolbox;
  const splitter = document.getElementById("zen-sidebar-splitter");
  ok(splitter, "Zen's sidebar splitter is there");
  const saved = {
    width: toolbox.style.width,
    variable: toolbox.style.getPropertyValue("--zen-sidebar-width"),
    attribute: toolbox.getAttribute("width"),
  };
  const min = parseFloat(toolbox.style.getPropertyValue("--zen-toolbox-min-width"));
  const max = parseFloat(toolbox.style.maxWidth);
  ok(Number.isFinite(min) && Number.isFinite(max) && max > min, "The sidebar has a narrowest and a widest width");
  // Below 60px the drag collapses the sidebar into compact mode; stay above.
  ok(min > 70, "There's room under the minimum before the drag collapses the sidebar");

  const rect = splitter.getBoundingClientRect();
  ok(rect.width && rect.height, "The splitter is on screen");
  const startX = rect.x + rect.width / 2;
  const y = rect.y + rect.height / 2;
  const startWidth = toolbox.getBoundingClientRect().width;
  const direction = document.documentElement.hasAttribute("zen-right-side") ? -1 : 1;
  let pressed = false;

  const widthNow = () => parseFloat(toolbox.style.width);
  const dragTo = async width => {
    EventUtils.synthesizeMouseAtPoint(startX + direction * (width - startWidth), y, { type: "mousemove" }, window);
    const expected = Math.round(Math.min(max, Math.max(min, width)));
    await TestUtils.waitForCondition(() => Math.abs(widthNow() - expected) <= 1, `The sidebar is ${expected}px wide`);
  };

  const before = begin();
  try {
    EventUtils.synthesizeMouseAtPoint(startX, y, { type: "mousedown" }, window);
    pressed = true;
    await TestUtils.waitForCondition(() => splitter.hasAttribute("zen-resizing"), "The sidebar drag started");
    await dragTo(max - 40);
    await dragTo(max - 20);
    is(count("sidebar-stop"), 0, "Widening short of the widest width is silent");
    await dragTo(max + 20);
    is(count("sidebar-stop"), 1, "Reaching the widest width taps once");
    await dragTo(max + 40);
    await dragTo(max + 60);
    is(count("sidebar-stop"), 1, "Dragging on past it is silent");
    await dragTo(max - 30);
    await dragTo(max + 30);
    is(count("sidebar-stop"), 2, "Backing off and reaching it again taps again");
    await dragTo(min + 30);
    is(count("sidebar-stop"), 2, "Narrowing short of the narrowest width is silent");
    await dragTo(min - 10);
    is(count("sidebar-stop"), 3, "Reaching the narrowest width taps once");
    await dragTo(Math.round((min + 62) / 2));
    is(count("sidebar-stop"), 3, "Dragging on past it (still above collapsing) is silent");
    EventUtils.synthesizeMouseAtPoint(startX + direction * (min - 10 - startWidth), y, { type: "mouseup" }, window);
    pressed = false;
    await TestUtils.waitForCondition(() => !splitter.hasAttribute("zen-resizing"), "The sidebar drag ended");
    check(before, { "sidebar-stop": 3 }, "Sidebar drag");
    ok(!gZenCompactModeManager.preference, "The drag never collapsed the sidebar");
  } finally {
    if (pressed) {
      EventUtils.synthesizeMouseAtPoint(startX, y, { type: "mouseup" }, window);
    }
    toolbox.style.width = saved.width;
    if (saved.variable) {
      toolbox.style.setProperty("--zen-sidebar-width", saved.variable);
    } else {
      toolbox.style.removeProperty("--zen-sidebar-width");
    }
    if (saved.attribute === null) {
      toolbox.removeAttribute("width");
    } else {
      toolbox.setAttribute("width", saved.attribute);
    }
    window.dispatchEvent(new Event("resize"));
  }
});

async function dropTab(tab, target) {
  await TestUtils.waitForCondition(
    () =>
      !document
        .getAnimations()
        .some(a => a.playState == "running" && a.effect?.target?.closest?.(".tabbrowser-tab")),
    "Tabs settled before dragging"
  );
  const rect = target.getBoundingClientRect();
  ok(rect.width && rect.height, "Drop target is visible");
  // The lower part of the first folder tab: after it, before the second, so
  // inside the folder.
  EventUtils.synthesizeDrop(tab, target, null, "move", window, window, {
    clientX: rect.x + rect.width / 2,
    clientY: rect.y + rect.height * 0.75,
  });
  const dataTransfer = new DataTransfer();
  dataTransfer.mozSetDataAt("application/x-moz-tabbrowser-tab", tab, 0);
  tab.dispatchEvent(new DragEvent("dragend", { bubbles: true, dataTransfer }));
}

// A tab dropped into a folder taps once; the same move from a menu (no
// drop) is silent.
add_task(async function test_folder_drop() {
  const first = await BrowserTestUtils.openNewForegroundTab(gBrowser, "https://example.com/?haptics-folder-1");
  const second = await BrowserTestUtils.openNewForegroundTab(gBrowser, "https://example.com/?haptics-folder-2");
  const dragged = await BrowserTestUtils.openNewForegroundTab(gBrowser, "https://example.com/?haptics-folder-dragged");
  const viaMenu = await BrowserTestUtils.openNewForegroundTab(gBrowser, "https://example.com/?haptics-folder-menu");
  const tabs = [first, second, dragged, viaMenu];
  let folder;
  try {
    folder = await gZenFolders.createFolder([first, second], { renameFolder: false, label: "Haptics" });
    await TestUtils.waitForCondition(() => first.group == folder && second.group == folder, "The folder holds two tabs");
    gBrowser.selectedTab = dragged;

    let before = begin();
    folder.addTabs([viaMenu]);
    await TestUtils.waitForCondition(() => viaMenu.group == folder, "Moved into the folder without a drop");
    check(before, {}, "Moving a tab into a folder from a menu");

    before = begin();
    await dropTab(dragged, first);
    await TestUtils.waitForCondition(() => dragged.group == folder, "The dropped tab landed in the folder");
    check(before, { "folder-drop": 1 }, "Dropping a tab into a folder");
  } finally {
    for (const tab of tabs) {
      if (tab.isConnected && !tab.closing) {
        BrowserTestUtils.removeTab(tab);
      }
    }
    if (folder?.isConnected) {
      folder.remove();
    }
  }
});

async function settleSpaces() {
  await TestUtils.waitForCondition(
    () => !WhimsySpaceSwitchQueue.isSwitching(window) && !gZenWorkspaces.isChangingWorkspace,
    "Space switches settled"
  );
}

// A space switch landing taps once; a burst taps once, when its last slide
// lands; a burst that comes back to where it began is silent.
add_task(async function test_space_switch_lands() {
  await TestUtils.waitForCondition(() => WhimsySpaceSwitchQueue.debugState(window), "Space switch queue installed");
  const original = gZenWorkspaces.getActiveWorkspace();
  const spaces = [];
  for (const name of ["Haptics A", "Haptics B", "Haptics C"]) {
    spaces.push(await gZenWorkspaces.createAndSaveWorkspace(name, undefined, true));
  }
  const [a, b, c] = spaces;
  try {
    await settleSpaces();
    if (gZenWorkspaces.activeWorkspace != a.uuid) {
      await gZenWorkspaces.changeWorkspaceWithID(a.uuid);
      await settleSpaces();
    }

    let before = begin();
    await gZenWorkspaces.changeWorkspace(b);
    await settleSpaces();
    is(gZenWorkspaces.activeWorkspace, b.uuid, "Landed on B");
    check(before, { "space-land": 1 }, "One switch");

    before = begin();
    let midway = -1;
    const onEnd = () => {
      if (midway < 0) {
        midway = count("space-land");
      }
    };
    window.addEventListener(WhimsySpaceSwitchQueue.END_EVENT, onEnd);
    try {
      const toC = gZenWorkspaces.changeWorkspace(c);
      const toA = gZenWorkspaces.changeWorkspace(a);
      await Promise.all([toC, toA]);
      await settleSpaces();
    } finally {
      window.removeEventListener(WhimsySpaceSwitchQueue.END_EVENT, onEnd);
    }
    is(gZenWorkspaces.activeWorkspace, a.uuid, "The burst landed on A");
    is(midway, 0, "The first slide's end, with another queued, was silent");
    check(before, { "space-land": 1 }, "A burst of two switches");

    before = begin();
    const away = gZenWorkspaces.changeWorkspace(b);
    const back = gZenWorkspaces.changeWorkspace(a);
    await Promise.all([away, back]);
    await settleSpaces();
    is(gZenWorkspaces.activeWorkspace, a.uuid, "Back where the burst began");
    check(before, {}, "A burst that lands where it began");

    Services.prefs.setBoolPref(PREF, false);
    before = begin();
    await gZenWorkspaces.changeWorkspace(c);
    await settleSpaces();
    check(before, {}, "A switch with haptics off");
    Services.prefs.clearUserPref(PREF);
  } finally {
    Services.prefs.clearUserPref(PREF);
    await settleSpaces();
    await gZenWorkspaces.changeWorkspaceWithID(original.uuid);
    await settleSpaces();
    for (const space of spaces) {
      await gZenWorkspaces.removeWorkspace(space.uuid);
    }
  }
});
