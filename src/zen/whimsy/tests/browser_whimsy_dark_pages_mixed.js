/* Any copyright is dedicated to the Public Domain.
   https://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

Services.scriptloader.loadSubScript(getRootDirectory(gTestPath) + "head_whimsy_dark_pages.js", this);

const MIXED_PAGE = ROOT + "whimsy_dark_pages_mixed.html";

async function mixedPixels(browser) {
  return SpecialPowers.spawn(browser, [], async () => {
    await content.wrappedJSObject.imagesReady;
    await new Promise(resolve => content.requestAnimationFrame(() => content.requestAnimationFrame(resolve)));
    const doc = content.document;
    const canvas = doc.createElement("canvas");
    canvas.width = content.innerWidth;
    canvas.height = content.innerHeight;
    const ctx = canvas.getContext("2d");
    ctx.drawWindow(content, 0, 0, canvas.width, canvas.height, "white");
    const at = (x, y) => [...ctx.getImageData(Math.round(x), Math.round(y), 1, 1).data].slice(0, 3);
    const images = {};
    for (const el of doc.querySelectorAll("[data-image]")) {
      const box = el.getBoundingClientRect();
      images[el.dataset.image] = {
        red: at(box.x + 16, box.y + 24),
        blue: at(box.x + 32, box.y + 24),
        saturatedDark: at(box.x + 46, box.y + 24),
        text: at(box.x + 140, box.y + 24),
        translucent: at(box.x + 152, box.y + 24),
        clear: at(box.x + 2, box.y + 2),
        word: [],
      };
      // Include real text, independently of the deterministic stroke sample.
      const pixels = ctx.getImageData(Math.round(box.x + 62), Math.round(box.y + 8), 70, 32).data;
      for (let i = 0; i < pixels.length; i += 4) {
        images[el.dataset.image].word.push([pixels[i], pixels[i + 1], pixels[i + 2]]);
      }
    }
    return { images, page: at(content.innerWidth - 4, content.innerHeight - 4) };
  });
}

function samePixel(before, after, message) {
  ok(before.every((v, i) => Math.abs(v - after[i]) <= 3), `${message}: ${before} -> ${after}`);
}

// Exercise both an existing decoded surface across mode switches and a cold
// load in generated mode. Returning to original must never reuse dark pixels.
for (const cold of [false, true]) {
  add_task(async function mixed_images_keep_colour_and_lighten_dark_glyphs() {
    await SpecialPowers.pushPrefEnv({ set: [[MODE, cold ? "always" : "off"]] });
    try {
      await BrowserTestUtils.withNewTab(MIXED_PAGE, async browser => {
        await darkState(browser, cold ? "generated" : "original");
        const first = await mixedPixels(browser);
        await SpecialPowers.pushPrefEnv({ set: [[MODE, cold ? "off" : "always"]] });
        let second;
        try {
          await darkState(browser, cold ? "original" : "generated");
          second = await mixedPixels(browser);
        } finally {
          await SpecialPowers.popPrefEnv();
        }
        const light = cold ? second : first;
        const dark = cold ? first : second;
        ok(Math.min(...light.page) > 240 && Math.max(...dark.page) < 60, "Samples come from original and generated dark pages");
        for (const name of ["mixed", "mixed-background"]) {
          const before = light.images[name];
          const after = dark.images[name];
          ok(Math.max(...before.text) < 96 && Math.min(...after.text) > 150, `${name}: grey text is lightened (${before.text} -> ${after.text})`);
          ok(before.word.some(px => Math.max(...px) < 96), `${name}: the original word has dark ink`);
          ok(after.word.some(px => Math.min(...px) > 150), `${name}: the painted word has light ink`);
          for (const point of ["red", "blue", "saturatedDark"]) {
            samePixel(before[point], after[point], `${name}: saturated ${point} keeps its colour`);
          }
          samePixel(dark.page, after.clear, `${name}: the transparent corner shows the dark page`);
          // Half-alpha grey text on the dark page must stay half-alpha.
          ok(after.translucent.every((v, i) => Math.abs(v - (after.text[i] + dark.page[i]) / 2) <= 5), `${name}: translucent ink keeps its alpha (${after.translucent})`);
        }
        for (const name of ["svg", "svg-background", "viewbox-svg"]) {
          const before = light.images[name].text;
          const after = dark.images[name].text;
          ok(Math.max(...before) < 96 && Math.min(...after) > 150, `${name}: navy icon is lightened (${before} -> ${after})`);
        }
        for (const name of ["navy-png", "navy-png-background"]) {
          const before = light.images[name].text;
          const after = dark.images[name].text;
          const luma = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
          ok(luma(before) < 60 && luma(after) > 150 && after[2] >= after[0], `${name}: one-colour navy icon is lightened and stays blue (${before} -> ${after})`);
        }
        for (const [name, points] of [["opaque", ["red", "blue", "text", "clear"]], ["saturated", ["red", "blue", "saturatedDark"]], ["saturated-background", ["red", "blue", "saturatedDark"]], ["badge", ["red", "text"]]]) {
          for (const point of points) {
            samePixel(light.images[name][point], dark.images[name][point], `${name}: ${point} is unchanged`);
          }
        }
        await darkState(browser, cold ? "generated" : "original");
        const restored = await mixedPixels(browser);
        for (const [name, pixels] of Object.entries(first.images)) {
          samePixel(pixels.text, restored.images[name].text, `${name}: switching back restores the original mode's pixels`);
        }
      });
    } finally {
      await SpecialPowers.popPrefEnv();
    }
  });
}
