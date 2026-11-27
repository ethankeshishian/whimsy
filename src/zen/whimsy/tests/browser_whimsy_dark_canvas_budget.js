/* Any copyright is dedicated to the Public Domain.
   https://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

// W32 perf (plan H1): on a recoloured page, a canvas that can't recolour as
// it draws (WebGL, a bitmap renderer) gets the lightness flip, invert(1)
// hue-rotate(180deg), on the software paint path. Past a per-refresh pixel
// budget the flip runs in fixed point instead of float, and an image-backed
// canvas keeps its flipped frame between paints. Both must show the same
// colours as the exact flip, and a kept frame must never outlive the frame
// it came from.

Services.scriptloader.loadSubScript(getRootDirectory(gTestPath) + "head_whimsy_dark_pages.js", this);

const BUDGET_PAGE = ROOT + "whimsy_dark_canvas_budget.html";
const BLUE = [51, 102, 204];
const ORANGE = [230, 80, 40];

// invert(1) hue-rotate(180deg) of an opaque colour, as WhimsyDarkCanvas.cpp
// and WebRender compute it.
function flipped([r, g, b]) {
  const [fr, fg, fb] = [r / 255, g / 255, b / 255];
  const channel = v => Math.round(Math.min(Math.max(v, 0), 1) * 255);
  return [
    channel(1 + 0.574 * fr - 1.43 * fg - 0.144 * fb),
    channel(1 - 0.426 * fr - 0.43 * fg - 0.144 * fb),
    channel(1 - 0.426 * fr - 1.43 * fg + 0.856 * fb),
  ];
}

function near(actual, expected, what) {
  const off = Math.max(...actual.map((v, i) => Math.abs(v - expected[i])));
  ok(off <= 3, `${what}: ${actual} is ${expected} (off by ${off})`);
}

// Each canvas's centre pixel as the page paints it (drawWindow takes the
// software paint path, nsDisplayCanvas::Paint).
function shown(browser) {
  return SpecialPowers.spawn(browser, [], () => {
    const doc = content.document;
    const shot = doc.createElementNS("http://www.w3.org/1999/xhtml", "canvas");
    shot.width = content.innerWidth;
    shot.height = content.innerHeight;
    const ctx = shot.getContext("2d");
    ctx.drawWindow(content, 0, 0, shot.width, shot.height, "white");
    const centre = id => {
      const rect = doc.getElementById(id).getBoundingClientRect();
      return [...ctx.getImageData(Math.round(rect.x + rect.width / 2), Math.round(rect.y + rect.height / 2), 1, 1).data].slice(0, 3);
    };
    return { big: centre("big"), small: centre("small"), bitmap: centre("bitmap") };
  });
}

function draw(browser, colour) {
  return SpecialPowers.spawn(browser, [colour], async c => {
    await content.wrappedJSObject.drawAll(Cu.cloneInto(c, content));
  });
}

add_task(async function large_canvases_flip_like_small_ones_and_kept_frames_follow_redraws() {
  await SpecialPowers.pushPrefEnv({ set: [[MODE, "off"]] });
  await BrowserTestUtils.withNewTab(BUDGET_PAGE, async browser => {
    await darkState(browser, "original");
    await draw(browser, BLUE);
    const light = await shown(browser);
    info(`light: ${JSON.stringify(light)}`);
    near(light.big, BLUE, "Light: the large WebGL canvas keeps its colour");
    near(light.small, BLUE, "Light: the small WebGL canvas keeps its colour");
    near(light.bitmap, BLUE, "Light: the bitmap canvas keeps its colour");

    await SpecialPowers.pushPrefEnv({ set: [[MODE, "always"]] });
    await darkState(browser, "generated");
    const expected = flipped(BLUE);
    const dark = await shown(browser);
    info(`dark: ${JSON.stringify(dark)}`);
    near(dark.small, expected, "The small WebGL canvas gets the exact flip");
    near(dark.big, expected, "The WebGL canvas past the pixel budget gets the same flip");
    near(dark.bitmap, expected, "The bitmap canvas gets the same flip");
    near(dark.big, dark.small, "Past the budget matches within the budget");

    // Painting again reuses the bitmap canvas's flipped frame; it's the same.
    const again = await shown(browser);
    near(again.bitmap, expected, "The kept flipped frame shows the same colours");

    // A new frame is flipped afresh, never the kept one.
    await draw(browser, ORANGE);
    const redrawn = await shown(browser);
    info(`redrawn: ${JSON.stringify(redrawn)}`);
    const orange = flipped(ORANGE);
    near(redrawn.bitmap, orange, "The bitmap canvas shows its new frame flipped, not the old one");
    near(redrawn.big, orange, "The large WebGL canvas shows its new drawing flipped");
    near(redrawn.small, orange, "The small WebGL canvas shows its new drawing flipped");
    await SpecialPowers.popPrefEnv();
  });
  await SpecialPowers.popPrefEnv();
});
