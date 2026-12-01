/* Any copyright is dedicated to the Public Domain.
   https://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

// W33 (owner, on a light marketing landing page shown as a generated dark
// page): its purple call-to-action buttons turned dark with dark text, the
// dark one-colour logos in its logo strips vanished into the dark page, and
// a newsletter modal's black scrim turned into a white haze that brightened
// the page instead of dimming it. Text stays readable on whatever it is
// painted on; a dark one-colour logo on a transparent background is
// lightened like a dark SVG icon, while colourful and opaque images keep
// their pixels; and a translucent scrim over the whole page still dims it.

Services.scriptloader.loadSubScript(getRootDirectory(gTestPath) + "head_whimsy_dark_pages.js", this);

const LANDING_PAGE = ROOT + "whimsy_dark_pages_landing.html";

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

function hueSat([r, g, b]) {
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  if (!d) {
    return { h: 0, s: 0 };
  }
  const h = max == r ? ((g - b) / d) % 6 : max == g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: (h * 60 + 360) % 360, s: d / max };
}

// The page as painted: for each visible [data-case], its background (inside
// its right edge, clear of the text) and the text pixel that stands out
// most from it; each logo's centre; and points on the page.
async function shoot(browser, name) {
  const { result, png } = await SpecialPowers.spawn(browser, [], () => {
    const doc = content.document;
    const canvas = doc.createElementNS("http://www.w3.org/1999/xhtml", "canvas");
    canvas.width = content.innerWidth;
    canvas.height = content.innerHeight;
    const ctx = canvas.getContext("2d");
    ctx.drawWindow(content, 0, 0, canvas.width, canvas.height, "white");
    const at = (x, y) => [...ctx.getImageData(Math.round(x), Math.round(y), 1, 1).data].slice(0, 3);
    const distance = (a, b) => a.reduce((sum, v, i) => sum + Math.abs(v - b[i]), 0);
    const result = { cases: {}, logos: {}, page: at(content.innerWidth - 4, content.innerHeight - 4) };
    for (const el of doc.querySelectorAll("[data-case]")) {
      const box = el.getBoundingClientRect();
      if (!box.width) {
        continue;
      }
      const background = at(box.right - 4, box.y + box.height / 2);
      const span = el.querySelector("span")?.getBoundingClientRect() ?? { x: box.x, y: box.y, width: box.width * 0.6, height: box.height };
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
    for (const img of doc.querySelectorAll("[data-logo]")) {
      const box = img.getBoundingClientRect();
      result.logos[img.dataset.logo] = {
        centre: at(box.x + box.width / 2, box.y + box.height / 2),
        left: at(box.x + box.width / 4, box.y + box.height / 2),
        right: at(box.x + (box.width * 3) / 4, box.y + box.height / 2),
        corner: at(box.x + 2, box.y + 2),
      };
    }
    // A point on the page under the scrim, away from the modal's panel.
    result.underScrim = at(content.innerWidth - 40, content.innerHeight / 2);
    return { result, png: canvas.toDataURL("image/png") };
  });
  const dir = Services.env.get("MOZ_UPLOAD_DIR");
  if (dir) {
    const bytes = Uint8Array.from(atob(png.split(",")[1]), c => c.charCodeAt(0));
    await IOUtils.write(PathUtils.join(dir, `whimsy-dark-landing-${name}.png`), bytes);
  }
  return result;
}

async function settled(browser) {
  await SpecialPowers.spawn(browser, [], async () => {
    await Promise.all([...content.document.images].map(img => img.decode().catch(() => {})));
    await new Promise(resolve => content.requestAnimationFrame(() => content.requestAnimationFrame(resolve)));
  });
}

async function setModal(browser, open) {
  await SpecialPowers.spawn(browser, [open], async value => {
    content.document.documentElement.classList.toggle("modal-open", value);
    await new Promise(resolve => content.requestAnimationFrame(() => content.requestAnimationFrame(resolve)));
  });
}

// Light, then generated dark, each without and with the modal open.
async function shots(browser) {
  await settled(browser);
  await darkState(browser, "original");
  const light = await shoot(browser, "light");
  await setModal(browser, true);
  const lightModal = await shoot(browser, "light-modal");
  await setModal(browser, false);

  await SpecialPowers.pushPrefEnv({ set: [[MODE, "always"]] });
  await darkState(browser, "generated");
  await settled(browser);
  const dark = await shoot(browser, "dark");
  await setModal(browser, true);
  const darkModal = await shoot(browser, "dark-modal");
  await setModal(browser, false);
  return { light, lightModal, dark, darkModal };
}

add_task(async function landing_page_reads_and_dims_on_a_generated_dark_page() {
  await SpecialPowers.pushPrefEnv({ set: [[MODE, "off"]] });
  await BrowserTestUtils.withNewTab(LANDING_PAGE, async browser => {
    const { light, lightModal, dark, darkModal } = await shots(browser);
    ok(Math.max(...dark.page) < 60, `The page is dark (${dark.page})`);

    // Text keeps at least the contrast it had (and 4.5:1 where it had it).
    const pairs = [
      ...Object.entries(dark.cases).map(([name, value]) => [name, light.cases[name], value]),
      ["subscribe button", lightModal.cases["subscribe button"], darkModal.cases["subscribe button"]],
    ];
    for (const [name, before, after] of pairs) {
      const was = contrast(before.text, before.background);
      const now = contrast(after.text, after.background);
      info(`${name}: light ${before.text} on ${before.background} (${was.toFixed(2)}), dark ${after.text} on ${after.background} (${now.toFixed(2)})`);
      Assert.greaterOrEqual(now, Math.min(4.5, was - 0.1), `${name}: text is as readable on the dark page (${now.toFixed(2)}:1, was ${was.toFixed(2)}:1)`);
    }
    // The purple buttons stay purple.
    for (const after of [dark.cases["purple button"], darkModal.cases["subscribe button"]]) {
      const { h, s } = hueSat(after.background);
      ok(h >= 235 && h <= 275 && s > 0.3, `The call to action stays purple (${after.background})`);
    }

    // Dark one-colour logos on transparent backgrounds are lightened; the
    // page shows through around them.
    for (const name of ["dark wordmark", "grey wordmark"]) {
      const before = light.logos[name].centre;
      const after = dark.logos[name].centre;
      ok(Math.max(...before) < 80, `${name}: dark on the light page (${before})`);
      ok(Math.min(...after) > 150, `${name}: lightened on the dark page (${after})`);
      ok(Math.max(...dark.logos[name].corner) < 60, `${name}: its transparent corner shows the dark page (${dark.logos[name].corner})`);
    }
    // A colourful logo, an opaque coloured one, and an opaque dark badge
    // keep their pixels.
    for (const [name, points] of [["colourful logo", ["left", "right"]], ["opaque logo", ["centre"]], ["dark badge", ["centre", "corner"]]]) {
      for (const point of points) {
        const before = light.logos[name][point];
        const after = dark.logos[name][point];
        ok(before.every((v, i) => Math.abs(v - after[i]) <= 6), `${name} keeps its ${point} pixel (${before} -> ${after})`);
      }
    }

    // The scrim dims what's under it, on the light page and the dark one.
    ok(luminance(lightModal.underScrim) < luminance(light.underScrim),
      `Light: the scrim dims the page (${light.underScrim} -> ${lightModal.underScrim})`);
    ok(luminance(darkModal.underScrim) <= luminance(dark.underScrim),
      `Dark: the scrim still dims the page (${dark.underScrim} -> ${darkModal.underScrim})`);
  });
  await SpecialPowers.popPrefEnv();
  await SpecialPowers.popPrefEnv();
});
