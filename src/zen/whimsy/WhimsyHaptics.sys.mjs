/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// W32 haptics (Elaris item 5): Force Touch trackpad feedback at a handful of
// moments, the way Elaris (and macOS's own Finder and Keynote guides) tap
// the trackpad when something lines up or hits a limit:
// - split-stop: dragging a split divider pushes a pane to its smallest size
//   (zen.splitView.min-resize-width); one tap per pane that reaches it;
// - sidebar-stop: dragging the sidebar's edge reaches its narrowest or
//   widest width;
// - folder-drop: a dropped tab lands in a folder;
// - space-land: a space switch lands (once per burst, when the queue of
//   slides has played out, never mid-slide).
// A stop taps once when it is reached. Dragging on against it, or moving
// anywhere short of it, is silent; backing off and reaching it again taps
// again. Nothing here adds controls; whimsy.haptics.enabled turns it off.
//
// Everything hooks Zen from outside: the split divider by wrapping
// gZenViewSplitter.applyGridLayout (the one call each drag frame makes),
// the sidebar by reading the width Zen's resizer just wrote (it fires a
// window resize after each), folders by Firefox's TabGrouped event during
// a drop, and spaces by WhimsySpaceSwitchQueue's start/end events. The
// native side is haptics/ (nsIWhimsyHaptics, macOS only). Zen's own drag
// feedback (Services.zen.playHapticFeedback, zen.haptic-feedback.enabled)
// is separate and unchanged.

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  WhimsySpaceSwitchQueue: "resource:///modules/whimsy/WhimsySpaceSwitchQueue.sys.mjs",
});

const PREF = "whimsy.haptics.enabled";

// Which pattern each moment plays (nsIWhimsyHaptics.PATTERN_*): alignment
// for reaching a stop, level change for landing somewhere new.
const MOMENTS = {
  "split-stop": "alignment",
  "sidebar-stop": "alignment",
  "folder-drop": "levelChange",
  "space-land": "levelChange",
};
const PATTERN_IDS = { generic: 0, alignment: 1, levelChange: 2 };

// A size within this of a stop counts as at it (split sizes are percents;
// Zen clamps to exactly the stop, so this only absorbs float noise).
const SPLIT_EPSILON = 0.01;
// The sidebar's width is written rounded to whole pixels.
const SIDEBAR_EPSILON = 1;

// Undefined until first looked up; null where there is no native side.
let native;

function nativeService() {
  if (native === undefined) {
    native = null;
    try {
      if ("nsIWhimsyHaptics" in Ci) {
        native = Cc["@whimsy/haptics;1"]?.getService(Ci.nsIWhimsyHaptics) ?? null;
      }
    } catch (e) {
      native = null;
    }
  }
  return native;
}

// Test hook: how many times each moment and pattern played since the last
// testReset(). Plain counters, so nothing grows.
let counts;

function freshCounts() {
  return { total: 0, moments: {}, patterns: {} };
}
counts = freshCounts();

const windows = new WeakSet();

export const WhimsyHaptics = {
  PREF,
  MOMENTS,

  get enabled() {
    return Services.prefs.getBoolPref(PREF, true);
  },

  /**
   * Plays `moment`'s pattern on the trackpad. Returns whether it played
   * (false when whimsy.haptics.enabled is off).
   */
  perform(moment) {
    const pattern = MOMENTS[moment];
    if (!pattern) {
      throw new Error(`WhimsyHaptics: unknown moment "${moment}"`);
    }
    if (!this.enabled) {
      return false;
    }
    counts.total++;
    counts.moments[moment] = (counts.moments[moment] ?? 0) + 1;
    counts.patterns[pattern] = (counts.patterns[pattern] ?? 0) + 1;
    try {
      nativeService()?.perform(PATTERN_IDS[pattern]);
    } catch (e) {
      console.error("WhimsyHaptics:", e);
    }
    return true;
  },

  /** Tests: a copy of the counters ({ total, moments, patterns }). */
  testCounts() {
    return {
      total: counts.total,
      moments: { ...counts.moments },
      patterns: { ...counts.patterns },
    };
  },

  /** Tests: zero the counters. */
  testReset() {
    counts = freshCounts();
  },

  /** Tests: the native bridge, or null where there is none. */
  get testNative() {
    return nativeService();
  },

  initWindow(win) {
    if (windows.has(win)) {
      return;
    }
    windows.add(win);
    for (const [name, init] of [
      ["split", () => this.initSplit(win)],
      ["sidebar", () => this.initSidebar(win)],
      ["folders", () => this.initFolders(win)],
      ["spaces", () => this.initSpaces(win)],
    ]) {
      try {
        init();
      } catch (e) {
        console.error(`WhimsyHaptics: ${name}`, e);
      }
    }
  },

  // A split divider pushing a pane to its smallest size. Zen's divider drag
  // (ZenViewSplitter#handleSplitterMouseDown) resets the panes to where the
  // drag began each frame, clamps them to minResizeWidth and calls
  // applyGridLayout(splitNode); after that call, the number of the node's
  // panes at the minimum is what the person sees. It taps when that number
  // goes up, so each pane squeezed to its stop taps once.
  initSplit(win) {
    const splitter = win.gZenViewSplitter;
    const original = splitter?.applyGridLayout;
    if (typeof original != "function" || original._whimsyHaptics) {
      return;
    }
    let drag = null;
    const panesAtStop = node => {
      const min = splitter.minResizeWidth;
      if (!Number.isFinite(min) || !Array.isArray(node?.children)) {
        return 0;
      }
      return node.children.filter(child => child.sizeInParent <= min + SPLIT_EPSILON).length;
    };
    const doc = win.document;
    doc.addEventListener(
      "mousedown",
      event => {
        const target = event.target;
        if (event.button !== 0 || !target?.classList?.contains("zen-split-view-splitter")) {
          return;
        }
        const node = target.parentSplitNode;
        if (!node) {
          return;
        }
        drag = { node, atStop: panesAtStop(node) };
        doc.addEventListener(
          "mouseup",
          () => {
            drag = null;
          },
          { once: true, capture: true }
        );
      },
      true
    );
    const wrapped = function (splitNode, ...rest) {
      const result = original.call(this, splitNode, ...rest);
      if (drag && splitNode === drag.node) {
        const atStop = panesAtStop(splitNode);
        if (atStop > drag.atStop) {
          WhimsyHaptics.perform("split-stop");
        }
        drag.atStop = atStop;
      }
      return result;
    };
    wrapped._whimsyHaptics = true;
    splitter.applyGridLayout = wrapped;
  },

  // The sidebar's edge reaching its narrowest or widest width. Zen's
  // resizer (ZenCustomizableUI#initSidebarResizer) clamps the width to
  // --zen-toolbox-min-width and max-width, writes it, and fires a window
  // resize; this reads what it wrote while the splitter is [zen-resizing].
  // Dragging on past the stop, or toward compact mode's collapse, is silent.
  initSidebar(win) {
    const doc = win.document;
    const stops = () => {
      const toolbox = win.gNavToolbox;
      let width = parseFloat(toolbox?.style.width);
      if (!Number.isFinite(width)) {
        return null;
      }
      // In compact mode Zen writes the width less the window's margins.
      if (win.gZenCompactModeManager?.preference) {
        width += (win.ZenThemeModifier?.elementSeparation ?? 0) * 2;
      }
      const min = parseFloat(toolbox.style.getPropertyValue("--zen-toolbox-min-width"));
      const max = parseFloat(toolbox.style.maxWidth);
      return {
        atMin: Number.isFinite(min) && width <= min + SIDEBAR_EPSILON,
        atMax: Number.isFinite(max) && width >= max - SIDEBAR_EPSILON,
      };
    };
    let drag = null;
    win.addEventListener(
      "pointerdown",
      event => {
        if (event.button !== 0 || event.target?.id != "zen-sidebar-splitter") {
          return;
        }
        drag = stops() ?? { atMin: false, atMax: false };
      },
      true
    );
    win.addEventListener("resize", () => {
      if (!drag) {
        return;
      }
      if (!doc.getElementById("zen-sidebar-splitter")?.hasAttribute("zen-resizing")) {
        drag = null;
        return;
      }
      const now = stops();
      if (!now) {
        return;
      }
      if ((now.atMin && !drag.atMin) || (now.atMax && !drag.atMax)) {
        this.perform("sidebar-stop");
      }
      drag = now;
    });
  },

  // A dropped tab landing in a folder. Firefox's drop handler moves the
  // tabs synchronously, and a tab that changes group fires TabGrouped on
  // its new group; one tap per drop, however many tabs it carried.
  // Grouping outside a drop (menus, commands, restore) is silent.
  initFolders(win) {
    let drop = null;
    win.addEventListener(
      "drop",
      () => {
        if (drop) {
          return;
        }
        const current = { landed: false };
        drop = current;
        // The drop's own handlers have all run by the next task.
        win.setTimeout(() => {
          if (drop === current) {
            drop = null;
          }
        }, 0);
      },
      true
    );
    win.addEventListener("TabGrouped", event => {
      if (!drop || drop.landed || !event.target?.isZenFolder) {
        return;
      }
      drop.landed = true;
      this.perform("folder-drop");
    });
  },

  // A space switch landing. WhimsySpaceSwitchQueue plays switches one at a
  // time and fires its start and end events around each; a burst (keys
  // held, swipes queued) taps once, when the last queued slide ends on a
  // different space from where the burst began. Startup's switch is silent.
  initSpaces(win) {
    const queue = lazy.WhimsySpaceSwitchQueue;
    let from = null;
    win.addEventListener(queue.START_EVENT, () => {
      if (from === null) {
        from = win.gZenWorkspaces?.activeWorkspace ?? null;
      }
    });
    win.addEventListener(queue.END_EVENT, () => {
      const state = queue.debugState(win);
      if (state?.pending.length) {
        return;
      }
      const start = from;
      from = null;
      if (state?.lastRunOptions?.onInit) {
        return;
      }
      const now = win.gZenWorkspaces?.activeWorkspace;
      if (start && now && now != start) {
        this.perform("space-land");
      }
    });
  },
};
