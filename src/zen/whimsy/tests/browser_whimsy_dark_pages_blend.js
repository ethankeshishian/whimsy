/* Any copyright is dedicated to the Public Domain.
   https://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

// W33 (owner: "amazon listing looks funny"). A store draws its white-
// background product photos with mix-blend-mode: multiply over a light-grey
// panel so the white melts into the panel. On a generated dark page the panel
// paints dark while the photo keeps its colours, so the multiply turned the
// photo into a near-black silhouette. Every blended image (an <img>, one whose
// author style is !important, and an SVG <image>) now paints its real colours,
// exactly like a plain image beside it, and the page's own blend comes back
// when dark mode is off.

Services.scriptloader.loadSubScript(getRootDirectory(gTestPath) + "head_whimsy_dark_pages.js", this);

const BLEND_PAGE = ROOT + "whimsy_dark_pages_blend.html";
const luma = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

async function sample(browser) {
  return SpecialPowers.spawn(browser, [], async () => {
    const doc = content.document;
    await ContentTaskUtils.waitForCondition(
      () => [...doc.images].every(img => img.complete && img.naturalWidth), "Photos loaded");
    await new Promise(resolve => content.requestAnimationFrame(() => content.requestAnimationFrame(resolve)));
    const canvas = doc.createElementNS("http://www.w3.org/1999/xhtml", "canvas");
    canvas.width = content.innerWidth;
    canvas.height = content.innerHeight;
    const ctx = canvas.getContext("2d");
    ctx.drawWindow(content, 0, 0, canvas.width, canvas.height, "white");
    const pixel = (x, y) => [...ctx.getImageData(Math.round(x), Math.round(y), 1, 1).data].slice(0, 3);
    const result = { photos: {}, blend: {} };
    for (const id of ["blended", "important", "svg", "plain", "cart"]) {
      const el = doc.getElementById(id);
      const rect = el.getBoundingClientRect();
      // The photo's white margin (a corner) and its silver subject (the centre).
      result.photos[id] = { white: pixel(rect.x + 8, rect.y + 8), subject: pixel(rect.x + rect.width / 2, rect.y + rect.height / 2) };
      result.blend[id] = content.getComputedStyle(id == "svg" ? el.querySelector("image") : el).mixBlendMode;
    }
    const gallery = doc.querySelector(".gallery").getBoundingClientRect();
    result.panel = pixel(gallery.x + 6, gallery.y + 6);
    return result;
  });
}

function near(actual, expected, message, tolerance = 12) {
  ok(actual.every((c, i) => Math.abs(c - expected[i]) <= tolerance),
    `${message}: ${JSON.stringify(actual)} vs ${JSON.stringify(expected)}`);
}

add_task(async function blended_photos_keep_their_colours() {
  await BrowserTestUtils.withNewTab(BLEND_PAGE, async browser => {
    await darkState(browser, "generated");
    const dark = await sample(browser);
    Assert.less(luma(dark.panel), 100, "The light-grey panel paints dark");
    const plain = dark.photos.plain;
    Assert.greater(luma(plain.white), 230, "A plain photo keeps its white margin");
    near(plain.subject, [154, 160, 166], "A plain photo keeps its silver subject");
    near(dark.photos.cart.subject, [154, 160, 166], "The cart column's photo keeps its colours");
    for (const id of ["blended", "important", "svg"]) {
      near(dark.photos[id].white, plain.white, `The ${id} photo keeps its white margin, not the dark panel's`);
      near(dark.photos[id].subject, plain.subject, `The ${id} photo keeps its silver subject, not a dark silhouette`);
    }

    WhimsyDarkPages.setChoice(browser, "off");
    await darkState(browser, "original");
    const light = await sample(browser);
    for (const id of ["blended", "important", "svg"]) {
      is(light.blend[id], "multiply", `The page's own blend is back on the ${id} photo with dark mode off`);
    }
    near(light.photos.blended.white, light.panel, "Off, the blended photo's white melts into the panel as authored", 4);
    WhimsyDarkPages.setChoice(browser, "automatic");
  });
});
