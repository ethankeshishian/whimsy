/* Any copyright is dedicated to the Public Domain.
   https://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

// Generated dark pages keep dark surfaces and light ink, rescuing collapsed edges.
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

function near(a, b, tolerance = 2) {
  return a.every((c, i) => Math.abs(c - b[i]) <= tolerance);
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
        visible: box.left >= 0 && box.top >= 0 && box.right <= shot.width && box.bottom <= shot.height,
      };
    }
    const stroke = doc.getElementById("menu-stroke").getBoundingClientRect();
    result.menuStroke = at(stroke.left + 60, stroke.top + 12);
    const card = doc.getElementById("card").getBoundingClientRect();
    // Capture the straight top edge. Compare the exact authored dash positions
    // across modes, so a dark gap cannot masquerade as a darkened border.
    result.cardBorder = [];
    for (let x = 12; x < card.width - 12; ++x) {
      result.cardBorder.push(at(card.left + x, card.top + 3));
    }
    result.cardVisible = card.left >= 0 && card.right <= shot.width && card.bottom <= shot.height;
    result.textPaints = {};
    for (const el of doc.querySelectorAll("[data-text-paint]")) {
      const box = el.getBoundingClientRect();
      const background = at(box.left - 4, box.top + 10);
      // Include marks below the line box, such as emphasis and underlining.
      const data = ctx.getImageData(Math.floor(box.left), Math.floor(box.top),
        Math.ceil(box.width), Math.ceil(box.height) + 8).data;
      let ink = background;
      for (let i = 0; i < data.length; i += 4) {
        const pixel = [data[i], data[i + 1], data[i + 2]];
        if (distance(pixel, background) > distance(ink, background)) {
          ink = pixel;
        }
      }
      result.textPaints[el.dataset.textPaint] = ink;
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
      Assert.deepEqual(original.cases["svg-page"].background, [255, 255, 255],
        "The inline SVG page starts white");
      Assert.less(luminance(original.cases["svg-page"].text), 0.02,
        "The transparent text over the SVG page starts black");
      Assert.deepEqual(original.menuStroke, [221, 221, 221], "The menu has an authored light SVG stroke");
      for (const [name, ink] of Object.entries(original.textPaints)) {
        // Antialiased glyph edges can round a channel by one level.
        Assert.ok(near(ink, [238, 238, 238]), `${name}: starts with authored light text ink (${ink})`);
      }
      const dashPositions = original.cardBorder.flatMap((pixel, i) =>
        pixel.every(c => c == 229) ? [i] : []);
      Assert.greater(dashPositions.length, 10, "Sample solid pixels of the authored #e5e5e5 dashes");
      for (const name of ["banner", "menu", "navy", "gradient", "interpolated", "current"]) {
        Assert.less(luminance(original.cases[name].background), 0.06, `${name} starts dark`);
        Assert.greater(luminance(original.cases[name].text), 0.65, `${name} starts with light text`);
      }

      await SpecialPowers.pushPrefEnv({ set: [[MODE, "always"]] });
      try {
        await darkState(browser, "generated");
        const dark = await paintedSurfaces(browser);
        info(`Painted surfaces: ${JSON.stringify({ original, dark })}`);
        ok(original.cardVisible && dark.cardVisible, "The dashed card is in the viewport");
        Assert.less(luminance(dark.page), 0.06, "The white page becomes dark");
        for (const [name, surface] of Object.entries(dark.cases)) {
          const before = original.cases[name];
          // These near-black backgrounds formerly vanished against the mapped
          // white page. The contrast rescue deliberately lifts them to muted grey.
          const rescued = ["banner", "navy", "gradient", "interpolated", "current"].includes(name);
          ok(before.visible && surface.visible, `${name}: samples are in the viewport`);
          Assert.less(luminance(surface.background), rescued ? 0.1 : 0.06, `${name}: background stays dark`);
          Assert.less(luminance(surface.farBackground), rescued ? 0.1 : 0.06, `${name}: far background stays dark`);
          if (rescued) {
            Assert.greaterOrEqual((luminance(surface.background) + 0.05) / (luminance(dark.page) + 0.05),
              1.8, `${name}: a muted background stays distinct from the dark page`);
          } else {
            Assert.lessOrEqual(luminance(surface.background), luminance(before.background) + 0.002,
              `${name}: a background with sufficient contrast can only darken`);
          }
          Assert.greater(luminance(surface.text), 0.65, `${name}: text stays light`);
          Assert.greaterOrEqual(luminance(surface.text) + 0.002, luminance(before.text),
            `${name}: a foreground can only lighten`);
          const ratio = (luminance(surface.text) + 0.05) / (luminance(surface.background) + 0.05);
          Assert.greaterOrEqual(ratio, 4.5, `${name}: text retains contrast (${ratio.toFixed(2)}:1)`);
        }
        for (const name of ["banner", "menu", "navy", "current"]) {
          if (name == "menu") {
            Assert.deepEqual(dark.cases[name].background, original.cases[name].background,
              `${name}: its authored dark background already has sufficient contrast`);
          }
          Assert.deepEqual(dark.cases[name].text, original.cases[name].text,
            `${name}: its authored light text is preserved`);
        }
        for (const name of ["body", "menu", "border-gradient"]) {
          Assert.greater(luminance(dark.cases[name].border), 0.65,
            `${name}: dark lines lighten, and light lines on a dark box stay light`);
        }
        Assert.less(luminance(dark.cases["svg-page"].background), 0.2,
          "The white inline SVG page maps dark on an authored white page");
        Assert.greater(luminance(dark.cases["svg-page"].text), 0.65,
          "Black text in the transparent element above the SVG page stays light");
        Assert.less(Math.max(...dashPositions.map(i => luminance(dark.cardBorder[i]))), 0.3,
          "Every sampled light card dash maps to a subtle dark line on the white page");
        Assert.deepEqual(dark.menuStroke, original.menuStroke,
          "The #dddddd SVG stroke on the authored #303030 menu stays exactly light");
        for (const [name, ink] of Object.entries(dark.textPaints)) {
          Assert.greater(luminance(ink), 0.65, `${name}: text paint only lightens on the white surface`);
          Assert.ok(near(ink, original.textPaints[name]),
            `${name}: already-light text paint is preserved (${ink} vs ${original.textPaints[name]})`);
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
