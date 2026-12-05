/* Any copyright is dedicated to the Public Domain.
   https://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

// W33 (Amazon: on a generated dark page, the yellow Add to cart and orange
// Buy now buttons stayed bright while their black text turned near-white,
// about 1.6:1 and 2.3:1). The paint-time inversion flipped HSL lightness,
// which barely moves a bright saturated colour. Text must stay readable on
// whatever it is painted on, and ordinary colours must stay as they were.

Services.scriptloader.loadSubScript(getRootDirectory(gTestPath) + "head_whimsy_dark_pages.js", this);

const CONTRAST_PAGE = ROOT + "whimsy_dark_pages_contrast.html";

function luminance(rgb) {
  const [r, g, b] = rgb.map(c => {
    c /= 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

function hue([r, g, b]) {
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  if (!d) {
    return 0;
  }
  const h = max == r ? ((g - b) / d) % 6 : max == g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (h * 60 + 360) % 360;
}

// For each case: its painted background, and the text pixel that stands out
// most from it (the solid inside of a bold glyph, not its antialiased edge).
async function paintedCases(browser) {
  return SpecialPowers.spawn(browser, [], () => {
    const doc = content.document;
    const canvas = doc.createElementNS("http://www.w3.org/1999/xhtml", "canvas");
    canvas.width = content.innerWidth;
    canvas.height = content.innerHeight;
    const ctx = canvas.getContext("2d");
    ctx.drawWindow(content, 0, 0, canvas.width, canvas.height, "white");
    const at = (x, y) => [...ctx.getImageData(Math.round(x), Math.round(y), 1, 1).data].slice(0, 3);
    const distance = (a, b) => a.reduce((sum, v, i) => sum + Math.abs(v - b[i]), 0);
    const result = { page: at(content.innerWidth - 4, content.innerHeight - 4), cases: {} };
    for (const el of doc.querySelectorAll("[data-case]")) {
      const box = el.getBoundingClientRect();
      const background = at(box.x + 10, box.y + 5);
      const span = el.querySelector("span").getBoundingClientRect();
      const data = ctx.getImageData(Math.round(span.x), Math.round(span.y), Math.round(span.width), Math.round(span.height)).data;
      let text = background;
      for (let i = 0; i < data.length; i += 4) {
        const px = [data[i], data[i + 1], data[i + 2]];
        if (distance(px, background) > distance(text, background)) {
          text = px;
        }
      }
      result.cases[el.dataset.case] = { background, text };
    }
    return result;
  });
}

add_task(async function text_stays_readable_on_saturated_backgrounds() {
  await SpecialPowers.pushPrefEnv({ set: [[MODE, "off"]] });
  await BrowserTestUtils.withNewTab(CONTRAST_PAGE, async browser => {
    await darkState(browser, "original");
    const light = await paintedCases(browser);

    await SpecialPowers.pushPrefEnv({ set: [[MODE, "always"]] });
    await darkState(browser, "generated");
    const dark = await paintedCases(browser);

    ok(Math.max(...dark.page) < 60, `The page is dark (${dark.page})`);
    for (const [name, { background, text }] of Object.entries(dark.cases)) {
      const before = light.cases[name];
      info(`${name}: light ${before.background} / ${before.text}, dark ${background} / ${text}`);
      Assert.greaterOrEqual(contrast(before.text, before.background), 4.5, `${name}: readable on the light page`);
      Assert.greaterOrEqual(contrast(text, background), 4.5,
        `${name}: text is readable on the dark page (${text} on ${background}, ${contrast(text, background).toFixed(2)}:1)`);
    }

    // The buttons keep their colour and still stand apart from the page.
    for (const [name, [lo, hi]] of [["yellow button", [35, 65]], ["orange button", [20, 45]], ["amber badge", [30, 60]], ["cyan badge", [175, 205]]]) {
      const { background } = dark.cases[name];
      const h = hue(background);
      ok(h >= lo && h <= hi, `${name} keeps its hue on the dark page (${background}, hue ${Math.round(h)})`);
      Assert.greater(contrast(background, dark.page), 1.4, `${name} still stands out from the dark page`);
    }
    // Ordinary text becomes light, and dark navigation keeps its light text.
    Assert.greater(luminance(dark.cases["body text"].text), luminance(dark.cases["body text"].background),
      "Body text is light on the dark page");
    Assert.greater(luminance(dark.cases["dark nav"].text), luminance(dark.cases["dark nav"].background),
      "A dark bar keeps its light text on its dark background");
    Assert.deepEqual(dark.cases["dark nav"], light.cases["dark nav"],
      "The dark bar and its already-light text keep their authored colours");
    ok(hue(dark.cases["blue link"].text) >= 200 && hue(dark.cases["blue link"].text) <= 260, "The link stays blue");
  });
  await SpecialPowers.popPrefEnv();
  await SpecialPowers.popPrefEnv();
});
