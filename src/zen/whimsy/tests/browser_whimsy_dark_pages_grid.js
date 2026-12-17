/* Any copyright is dedicated to the Public Domain.
   https://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

Services.scriptloader.loadSubScript(
  getRootDirectory(gTestPath) + "head_whimsy_dark_pages.js", this
);

const GRID_PAGE = ROOT + "whimsy_dark_pages_grid.html";

function gridLuminance(rgb) {
  const channels = rgb.map(value => {
    const c = value / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

function gridContrast(a, b) {
  const x = gridLuminance(a);
  const y = gridLuminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

async function gridPixels(browser, label) {
  const geometry = await SpecialPowers.spawn(browser, [], () => {
    const doc = content.document;
    const boxes = {};
    for (const el of doc.querySelectorAll("#grid .cell, [id]")) {
      const box = el.getBoundingClientRect();
      const id = el.id || `cell-${Object.keys(boxes).length}`;
      boxes[id] = {
        x: box.x, y: box.y, width: box.width, height: box.height,
        clientWidth: el.clientWidth,
        black: ["black", "zero", "tinted"].some(name => el.classList.contains(name)),
        zero: el.classList.contains("zero"), tinted: el.classList.contains("tinted"),
      };
    }
    return {
      boxes, width: content.innerWidth, height: content.innerHeight,
      rootClientWidth: doc.documentElement.clientWidth,
      scheme: content.getComputedStyle(doc.documentElement).colorScheme,
      scrollbar: content.getComputedStyle(doc.getElementById("auto")).scrollbarColor,
      adaptive: content.browsingContext.isWhimsyAdaptiveDark,
      computedColors: ["light-dark", "system-color"].map(id => {
        const style = content.getComputedStyle(doc.getElementById(id));
        return [style.backgroundColor, style.color, style.colorScheme];
      }),
    };
  });
  // Snapshot the compositor's painted viewport, including native scrollbars.
  // scale=1 gives CSS pixels even on a Retina display.
  const bitmap = await whimsySnapshot(browser.browsingContext.currentWindowGlobal, null, 1, "white");
  const canvas = document.createElementNS("http://www.w3.org/1999/xhtml", "canvas");
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const ctx = canvas.getContext("2d");
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();
  const at = (x, y) => [...ctx.getImageData(Math.floor(x), Math.floor(y), 1, 1).data].slice(0, 3);
  const center = box => at(box.x + box.width / 2, box.y + box.height / 2);
  const bar = (x, y, width, height) => ({
    width,
    // Well below the thumb and above any end button, inside the track fill.
    track: at(x + width / 2, y + height * 0.75),
    pixels: width > 0 ? [...ctx.getImageData(x, y, width, height).data] : [],
  });
  const bars = {};
  for (const id of ["auto", "custom"]) {
    const box = geometry.boxes[id];
    bars[id] = bar(box.x + box.clientWidth, box.y, box.width - box.clientWidth, box.height);
  }
  bars.root = bar(geometry.rootClientWidth, 0,
    geometry.width - geometry.rootClientWidth, geometry.height);
  const menu = geometry.boxes.menu;
  const result = {
    cells: Object.entries(geometry.boxes).filter(([id]) => id.startsWith("cell-")).map(([, box]) => ({
      pixel: center(box), black: box.black, zero: box.zero, tinted: box.tinted,
      visible: box.x >= 0 && box.y >= 0 && box.x + box.width <= canvas.width && box.y + box.height <= canvas.height,
    })),
    page: at(230, 440), menu: at(menu.x + 12, menu.y + 12),
    menuBorder: at(menu.x + menu.width / 2, menu.y + 4),
    darkOnDark: center(geometry.boxes["dark-on-dark"]),
    zeroOnDark: center(geometry.boxes["zero-on-dark"]),
    field: center(geometry.boxes.field), check: center(geometry.boxes.check), bars,
  };
  const dir = Services.env.get("MOZ_UPLOAD_DIR");
  if (dir) {
    await IOUtils.write(PathUtils.join(dir, `whimsy-dark-grid-${label}.png`),
      Uint8Array.from(atob(canvas.toDataURL().split(",")[1]), c => c.charCodeAt(0)));
  }
  return { geometry, pixels: result };
}

let gridFontInfoUpdates = 0;
let gridFontInfoWindowDiscarded = false;

async function gridPaintIdle(browser) {
  const fontUpdates = [];
  const fontInfoUpdated = () => {
    gridFontInfoUpdates++;
    fontUpdates.push(ChromeUtils.dateNow());
    dump("WHIMSYDIAG pfont@" + ChromeUtils.dateNow().toFixed(0) + "\n");
  };
  Services.obs.addObserver(fontInfoUpdated, "font-info-updated");
  const measure = () => SpecialPowers.spawn(browser, [], async () => {
    // A parent font-info update reaches this process ahead of this task (same
    // IPC channel), but its reflow runs on the next refresh tick, before any
    // paint is pending. Let that tick run, then wait for its paint.
    await new Promise(resolve =>
      content.requestAnimationFrame(() => content.requestAnimationFrame(resolve)));
    await ContentTaskUtils.waitForCondition(
      () => !content.windowUtils.isMozAfterPaintPending,
      "The adaptation paint has finished"
    );
    let count = 0;
    const DIAG = [];
    const cfont = (subj, topic, data) => DIAG.push("cfont@" + ChromeUtils.dateNow().toFixed(0) + ":" + JSON.stringify(data));
    Services.obs.addObserver(cfont, "font-info-updated");
    DIAG.push("fonts0=" + content.document.fonts.status + "/" + content.document.fonts.size);
    for (const ev of ["loading", "loadingdone", "loadingerror"]) {
      content.document.fonts.addEventListener(ev, () => DIAG.push(ev + "@" + ChromeUtils.dateNow().toFixed(0)));
    }
    const ro = () => DIAG.push("reflow@" + ChromeUtils.dateNow().toFixed(0));
    const ds = content.docShell;
    const obs = { reflow: ro, reflowInterruptible: ro, QueryInterface: ChromeUtils.generateQI(["nsIReflowObserver", "nsISupportsWeakReference"]) };
    ds.addWeakReflowObserver(obs);
    content.__whimsyDiagObs = obs;
    const painted = e => { count++; DIAG.push("paint@" + ChromeUtils.dateNow().toFixed(0) + " rects=" + JSON.stringify([...e.clientRects].map(r => [r.x, r.y, r.width, r.height].map(Math.round))) + " reason=" + (e.paintCount ?? "")); };
    content.addEventListener("MozAfterPaint", painted);
    try {
      // Use the same unrounded wall clock as the parent observer, so IPC
      // before/after this interval cannot qualify as an in-window update.
      const start = ChromeUtils.dateNow();
      // This is the measurement interval, not a settling sleep: every paint
      // in the full second fails, even if it eventually stops on its own.
      await new Promise(resolve => content.setTimeout(resolve, 1000));
      const end = ChromeUtils.dateNow();
      dump("WHIMSYDIAG start=" + start.toFixed(0) + " end=" + end.toFixed(0) + " " + DIAG.join(" ") + "\n");
      return { count, start, end };
    } finally {
      Services.obs.removeObserver(cfont, "font-info-updated");
      content.removeEventListener("MozAfterPaint", painted);
    }
  });
  try {
    let result = await measure();
    // gfxFontInfoLoader has no JS completion barrier; font-info-updated is
    // conditional on a global reflow. Only that startup event may invalidate
    // one window; a fresh full second must still contain zero paints.
    if (!gridFontInfoWindowDiscarded && gridFontInfoUpdates == 1 &&
        // Its reflow paints on a later refresh tick, so a notification just
        // before the window opens can still land its one paint inside it.
        fontUpdates.some(time => time >= result.start - 250 && time <= result.end)) {
      gridFontInfoWindowDiscarded = true;
      info("Platform font-info reflow invalidated the idle window; measuring a fresh full second");
      result = await measure();
    }
    Assert.lessOrEqual(gridFontInfoUpdates, 1,
      "The one-time platform font-info update does not repeat");
    is(result.count, 0, "A settled adapted page emits no MozAfterPaint for one second");
  } finally {
    Services.obs.removeObserver(fontInfoUpdated, "font-info-updated");
  }
}

async function gridFlagPaint(browser, active) {
  await SpecialPowers.spawn(browser, [active], async value => {
    let painted = false;
    const onPaint = () => { painted = true; };
    content.addEventListener("MozAfterPaint", onPaint);
    try {
      const bc = content.browsingContext;
      Assert.ok(bc.isZenBoostsInverted, "Inversion stays enabled during the isolated flag change");
      bc.isWhimsyAdaptiveDark = value;
      await ContentTaskUtils.waitForCondition(() => painted,
        "Changing only the adaptive flag repaints existing native display items");
      Assert.ok(bc.isZenBoostsInverted, "The repaint needs no inversion change");
    } finally {
      content.removeEventListener("MozAfterPaint", onPaint);
    }
  });
}

add_task(async function contrasting_squares_and_dark_native_appearance() {
  await SpecialPowers.pushPrefEnv({ set: [
    [MODE, "off"], ["ui.useOverlayScrollbars", 0],
    ["widget.disable-dark-scrollbar", false],
    ["widget.non-native-theme.scrollbar.size.override", 20],
    ["widget.non-native-theme.scrollbar.dark-themed", false],
  ] });
  try {
    // Exercise Cocoa, the common Windows 10 path, and the Windows 11 overrides
    // on every platform. Non-overlay bars stay visible without hover or sleeps.
    for (const style of [1, 4, 5]) {
      await SpecialPowers.pushPrefEnv({ set: [["widget.non-native-theme.scrollbar.style", style]] });
      try {
        await BrowserTestUtils.withNewTab(GRID_PAGE, async browser => {
          await darkState(browser, "original");
          const original = await gridPixels(browser, `${style}-original`);
          is(original.geometry.scheme, "normal", "The page does not opt in to a native dark scheme");
          is(original.geometry.scrollbar, "auto", "The inner scrollbar uses automatic colours");
          is(original.pixels.cells.length, 25, "The fixture has a 5 by 5 grid");
          for (const cell of original.pixels.cells) {
            ok(cell.visible, "Every cell is inside the snapshot");
            const expected = cell.tinted ? [13, 21, 35] : cell.zero ? [0, 0, 0] : cell.black ? [21, 21, 21] : [255, 255, 255];
            Assert.deepEqual(cell.pixel, expected,
              "Cells start with their authored colours");
          }
          Assert.deepEqual(original.pixels.menu, [48, 48, 48], "The authored menu starts #303030");
          Assert.deepEqual(original.pixels.darkOnDark, [21, 21, 21], "The menu's dark square starts #151515");
          Assert.deepEqual(original.pixels.zeroOnDark, [0, 0, 0], "The menu's black square starts #000");
          for (const [name, scrollbar] of Object.entries(original.pixels.bars)) {
            Assert.greater(scrollbar.width, 0, `${name}: a non-overlay scrollbar is painted`);
          }
          for (const name of ["root", "auto"]) {
            Assert.greater(gridLuminance(original.pixels.bars[name].track), 0.7,
              `${name}: the unadapted scrollbar track is light`);
          }
          for (const name of ["field", "check"]) {
            Assert.greater(gridLuminance(original.pixels[name]), 0.7, `${name}: native control starts light`);
          }
          // Verify both explicit colours actually occur, including currentColor.
          const custom = original.pixels.bars.custom.pixels;
          for (const expected of [[53, 121, 181], [235, 220, 191]]) {
            let count = 0;
            for (let i = 0; i < custom.length; i += 4) {
              if (expected.every((c, channel) => Math.abs(custom[i + channel] - c) <= 2)) {
                count++;
              }
            }
            Assert.greater(count, 3, `The explicit scrollbar paints ${expected}`);
          }

          await SpecialPowers.pushPrefEnv({ set: [[MODE, "always"]] });
          try {
            await darkState(browser, "generated");
            const dark = await gridPixels(browser, `${style}-generated`);
            ok(dark.geometry.adaptive, "Native appearance uses the adaptive document flag");
            is(dark.geometry.scheme, "normal", "Used dark appearance leaves authored color-scheme unchanged");
            Assert.deepEqual(dark.geometry.computedColors, original.geometry.computedColors,
              "Adaptation preserves computed light-dark(), Canvas, CanvasText, and color-scheme");
            const white = dark.pixels.cells.find(cell => !cell.black).pixel;
            Assert.less(gridLuminance(white), 0.05, "White cells still map to the dark page surface");
            for (const cell of dark.pixels.cells) {
              if (cell.black) {
                Assert.greaterOrEqual(gridContrast(cell.pixel, white), 1.8,
                  `A dark square remains distinct (${cell.pixel} against ${white})`);
                Assert.less(gridLuminance(cell.pixel), 0.35, "The rescued square is muted, never near-white");
                if (cell.tinted) {
                  Assert.deepEqual([cell.pixel[1] - cell.pixel[0], cell.pixel[2] - cell.pixel[1]], [8, 14],
                    "The tinted square retains its authored hue and chroma while lightening");
                }
              } else {
                Assert.deepEqual(cell.pixel, white, "Every white cell maps to the same dark surface");
              }
            }
            for (const name of ["menu", "menuBorder", "darkOnDark", "zeroOnDark"]) {
              Assert.deepEqual(dark.pixels[name], original.pixels[name],
                `${name}: sufficient contrast and authored-dark parent surfaces keep today's pixels`);
            }
            for (const name of ["root", "auto"]) {
              Assert.less(gridLuminance(dark.pixels.bars[name].track), 0.2,
                `${name}: adaptive generation paints a dark scrollbar track`);
            }
            Assert.deepEqual(dark.pixels.bars.custom, original.pixels.bars.custom,
              "Explicit scrollbar-color preserves every track/thumb pixel, including currentColor");
            for (const name of ["field", "check"]) {
              Assert.less(gridLuminance(dark.pixels[name]), 0.2, `${name}: native control also uses dark appearance`);
            }
            // A retained Boost need not change when adaptation toggles. The
            // adaptive flag must itself invalidate native-widget display items.
            try {
              await gridFlagPaint(browser, false);
              const flagOff = await gridPixels(browser, `${style}-flag-off`);
              Assert.deepEqual(flagOff.geometry.computedColors, original.geometry.computedColors,
                "Clearing only the paint flag leaves computed CSS unchanged");
              Assert.greater(gridLuminance(flagOff.pixels.check), 0.7,
                "Clearing only the paint flag redraws the native checkbox light");
            } finally {
              await gridFlagPaint(browser, true);
            }
            const flagOn = await gridPixels(browser, `${style}-flag-on`);
            Assert.deepEqual(flagOn.pixels, dark.pixels,
              "Restoring only the flag repaints the same dark controls and scrollbars");
            await gridPaintIdle(browser);
          } finally {
            await SpecialPowers.popPrefEnv();
          }
          await darkState(browser, "original");
          const restored = await gridPixels(browser, `${style}-restored`);
          ok(!restored.geometry.adaptive, "Turning adaptation off clears the native appearance gate");
          Assert.deepEqual(restored.geometry.computedColors, original.geometry.computedColors,
            "Turning adaptation off restores the same computed CSS colours");
          Assert.deepEqual(restored.pixels, original.pixels,
            "Off restores all sampled surfaces, controls, and every root/inner scrollbar pixel exactly");
        });
      } finally {
        await SpecialPowers.popPrefEnv();
      }
    }
  } finally {
    await SpecialPowers.popPrefEnv();
  }
});

add_task(async function system_color_background_does_not_feed_back_into_detection() {
  await SpecialPowers.pushPrefEnv({ set: [[MODE, "off"]] });
  try {
    await BrowserTestUtils.withNewTab(GRID_PAGE, async browser => {
      const original = await SpecialPowers.spawn(browser, [], () => {
        const doc = content.document;
        doc.body.replaceChildren();
        doc.documentElement.style.colorScheme = "only light";
        for (const el of [doc.documentElement, doc.body]) {
          el.style.backgroundColor = "Canvas";
          el.style.color = "CanvasText";
        }
        return content.getComputedStyle(doc.body).backgroundColor;
      });
      await darkState(browser, "original");
      await SpecialPowers.pushPrefEnv({ set: [[MODE, "always"]] });
      try {
        await darkState(browser, "generated");
        const samples = await SpecialPowers.spawn(browser, [], () => {
          const actor = content.windowGlobalChild.getActor("WhimsyDarkPages");
          // Re-run the real decision, as a page theme/stylesheet event would.
          // A paint-only flag cannot make Canvas switch to dark and trick this
          // detector into clearing generation on the next refresh.
          return Array.from({ length: 4 }, () => {
            actor.refresh();
            return [content.getComputedStyle(content.document.body).backgroundColor,
              content.document.documentElement.getAttribute("data-whimsy-dark-page"),
              content.browsingContext.isWhimsyAdaptiveDark];
          });
        });
        for (const sample of samples) {
          Assert.deepEqual(sample, [original, "generated", true],
            "A system-colour page stays generated across repeated detector decisions");
        }
        await gridPaintIdle(browser);
      } finally {
        await SpecialPowers.popPrefEnv();
      }
    });
  } finally {
    await SpecialPowers.popPrefEnv();
  }
});
