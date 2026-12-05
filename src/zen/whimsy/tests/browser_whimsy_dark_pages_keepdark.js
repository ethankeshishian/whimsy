/* Any copyright is dedicated to the Public Domain.
   https://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

// Generated dark pages must keep authored dark surfaces and their light ink.
// Sample Gecko's drawn pixels, since computed styles stay authored.
Services.scriptloader.loadSubScript(
  getRootDirectory(gTestPath) + "head_whimsy_dark_pages.js", this
);

const KEEP_DARK_PAGE = ROOT + "whimsy_dark_pages_keepdark.html";

function luminance(rgb) {
  const linear = rgb.map(c => {
    c /= 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}

async function paintedSurfaces(browser) {
  return SpecialPowers.spawn(browser, [], () => {
    const doc = content.document;
    const shot = doc.createElementNS("http://www.w3.org/1999/xhtml", "canvas");
    shot.width = content.innerWidth;
    shot.height = content.innerHeight;
    const ctx = shot.getContext("2d");
    ctx.drawWindow(content, 0, 0, shot.width, shot.height, "white");
    const at = (x, y) => [...ctx.getImageData(Math.floor(x), Math.floor(y), 1, 1).data].slice(0, 3);
    const distance = (a, b) => a.reduce((sum, c, i) => sum + Math.abs(c - b[i]), 0);
    const result = { page: at(content.innerWidth / 2, content.innerHeight - 4), cases: {} };
    for (const el of doc.querySelectorAll("[data-case]")) {
      const box = el.getBoundingClientRect();
      // Both ends of a gradient, clear of glyphs, rounded edges, and borders.
      const background = at(box.left + 12, box.top + 10);
      const farBackground = at(box.right - 12, box.top + 10);
      const span = el.querySelector("span").getBoundingClientRect();
      const data = ctx.getImageData(Math.floor(span.x), Math.floor(span.y), Math.ceil(span.width), Math.ceil(span.height)).data;
      let text = background;
      for (let i = 0; i < data.length; i += 4) {
        const pixel = [data[i], data[i + 1], data[i + 2]];
        if (distance(pixel, background) > distance(text, background)) {
          text = pixel;
        }
      }
      result.cases[el.dataset.case] = {
        background, farBackground, text,
        border: at(box.left + box.width / 2, box.top + 4),
      };
    }
    return result;
  });
}

add_task(async function dark_surfaces_and_light_text_stay_that_way() {
  await SpecialPowers.pushPrefEnv({ set: [[MODE, "off"]] });
  try {
    await BrowserTestUtils.withNewTab(KEEP_DARK_PAGE, async browser => {
      await darkState(browser, "original");
      const original = await paintedSurfaces(browser);
      Assert.greater(luminance(original.page), 0.9, "The fixture is a light page");
      Assert.less(luminance(original.cases.body.text), 0.02, "The body starts with black text");
      for (const name of ["banner", "menu", "navy", "gradient", "interpolated", "current"]) {
        Assert.less(luminance(original.cases[name].background), 0.06, `${name} starts dark`);
        Assert.greater(luminance(original.cases[name].text), 0.65, `${name} starts with light text`);
      }

      await SpecialPowers.pushPrefEnv({ set: [[MODE, "always"]] });
      try {
        await darkState(browser, "generated");
        const dark = await paintedSurfaces(browser);
        info(`Painted surfaces: ${JSON.stringify({ original, dark })}`);
        Assert.less(luminance(dark.page), 0.06, "The white page becomes dark");
        for (const [name, surface] of Object.entries(dark.cases)) {
          const before = original.cases[name];
          Assert.less(luminance(surface.background), 0.06, `${name}: background stays dark`);
          Assert.less(luminance(surface.farBackground), 0.06, `${name}: far background stays dark`);
          Assert.lessOrEqual(luminance(surface.background), luminance(before.background) + 0.002,
            `${name}: a background can only darken`);
          Assert.greater(luminance(surface.text), 0.65, `${name}: text stays light`);
          Assert.greaterOrEqual(luminance(surface.text) + 0.002, luminance(before.text),
            `${name}: a foreground can only lighten`);
          const ratio = (luminance(surface.text) + 0.05) / (luminance(surface.background) + 0.05);
          Assert.greaterOrEqual(ratio, 4.5, `${name}: text retains contrast (${ratio.toFixed(2)}:1)`);
        }
        for (const name of ["banner", "menu", "navy", "current"]) {
          Assert.deepEqual(dark.cases[name].background, original.cases[name].background,
            `${name}: its authored dark background is preserved`);
          Assert.deepEqual(dark.cases[name].text, original.cases[name].text,
            `${name}: its authored light text is preserved`);
        }
        for (const name of ["body", "menu", "border-gradient"]) {
          Assert.greater(luminance(dark.cases[name].border), 0.65,
            `${name}: borders are light foregrounds`);
        }
      } finally {
        await SpecialPowers.popPrefEnv();
      }
      await darkState(browser, "original");
      Assert.deepEqual(await paintedSurfaces(browser), original,
        "Switching adaptation off restores every painted colour");
    });
  } finally {
    await SpecialPowers.popPrefEnv();
  }
});
