/* Any copyright is dedicated to the Public Domain.
   https://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

Services.scriptloader.loadSubScript(getRootDirectory(gTestPath) + "head_whimsy_dark_pages.js", this);

const BADGES_PAGE = ROOT + "whimsy_dark_pages_badges.html";

async function prepareBadgePNGs(browser) {
  await SpecialPowers.spawn(browser, [], async () => {
    await content.wrappedJSObject.imagesReady;
    const doc = content.document;
    const ready = [];
    for (const badge of content.wrappedJSObject.badges) {
      // Generate transparent PNGs in-test from authored paths, using a
      // detached canvas so no page mapping can affect the source pixels.
      const canvas = doc.createElement("canvas");
      canvas.width = canvas.height = 56;
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = badge.colour;
      ctx.beginPath();
      ctx.arc(28, 28, 24, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = badge.light;
      for (const d of badge.paths) {
        ctx.fill(new content.Path2D(d));
      }
      ctx.fillStyle = "#202124";
      for (const d of badge.dark || []) {
        ctx.fill(new content.Path2D(d));
      }
      ctx.strokeStyle = badge.light;
      ctx.lineWidth = 3;
      ctx.lineCap = "round";
      for (const d of badge.strokes || []) {
        ctx.stroke(new content.Path2D(d));
      }
      const url = canvas.toDataURL();
      const image = doc.querySelector(`[data-form="png-img"][data-badge="${badge.name}"]`);
      image.src = url;
      ready.push(image.decode());
      doc.querySelector(`[data-form="png-bg"][data-badge="${badge.name}"]`).style.backgroundImage = `url("${url}")`;
    }
    // Regressions for the former >=90%-dark shortcut, and for selectively
    // lightening neutral details that are inside dark multicolour artwork.
    for (const name of ["small-light", "multihue", "colour-interior"]) {
      const canvas = doc.createElement("canvas");
      canvas.width = canvas.height = 56;
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = name == "colour-interior" ? "#287dce" : "#082d64";
      ctx.beginPath();
      ctx.arc(28, 28, 24, 0, Math.PI * 2);
      ctx.fill();
      if (name == "multihue") {
        ctx.save();
        ctx.clip();
        ctx.fillStyle = "#3f195f";
        ctx.fillRect(28, 4, 24, 48);
        ctx.restore();
      }
      if (name == "small-light") {
        ctx.fillStyle = "#e4efff";
        ctx.fillRect(26, 26, 4, 4);
      } else {
        ctx.fillStyle = "#202124";
        ctx.fillRect(20, 20, 16, 16);
      }
      const url = canvas.toDataURL();
      const image = doc.querySelector(`[data-raster="${name}/img"]`);
      image.src = url;
      ready.push(image.decode());
      doc.querySelector(`[data-raster="${name}/bg"]`).style.backgroundImage = `url("${url}")`;
    }
    await Promise.all(ready);
  });
}

async function badgePixels(browser, name) {
  const { pixels, png } = await SpecialPowers.spawn(browser, [], async () => {
    await new Promise(resolve => content.requestAnimationFrame(() => content.requestAnimationFrame(resolve)));
    const doc = content.document;
    const canvas = doc.createElement("canvas");
    canvas.width = content.innerWidth;
    canvas.height = content.innerHeight;
    const ctx = canvas.getContext("2d");
    ctx.drawWindow(content, 0, 0, canvas.width, canvas.height, "white");
    const at = (x, y) => [...ctx.getImageData(Math.round(x), Math.round(y), 1, 1).data].slice(0, 3);
    const pixels = { badges: {}, controls: {}, controlCircles: {}, rasters: {}, page: at(content.innerWidth - 4, 4) };
    for (const el of doc.querySelectorAll("[data-badge]")) {
      const spec = content.wrappedJSObject.badges.find(badge => badge.name == el.dataset.badge);
      const rect = el.getBoundingClientRect();
      pixels.badges[`${el.dataset.form}/${el.dataset.badge}`] = {
        circle: at(rect.x + 9, rect.y + 28),
        expectedCircle: [1, 3, 5].map(i => parseInt(spec.colour.slice(i, i + 2), 16)),
        glyph: at(rect.x + spec.point[0], rect.y + spec.point[1]),
        clear: at(rect.x + 1, rect.y + 1),
        detail: at(rect.x + 28, rect.y + 34),
        visible: rect.bottom <= content.innerHeight && rect.right <= content.innerWidth,
      };
    }
    for (const el of doc.querySelectorAll("[data-control]")) {
      const rect = el.getBoundingClientRect();
      pixels.controls[el.dataset.control] = at(rect.x + 28, rect.y + 28);
      pixels.controlCircles[el.dataset.control] = at(rect.x + 9, rect.y + 28);
    }
    for (const el of doc.querySelectorAll("[data-raster]")) {
      const rect = el.getBoundingClientRect();
      pixels.rasters[el.dataset.raster] = {
        left: at(rect.x + 16, rect.y + 28),
        right: at(rect.x + 40, rect.y + 28),
        detail: at(rect.x + 28, rect.y + 28),
      };
    }
    return { pixels, png: canvas.toDataURL() };
  });
  const dir = Services.env.get("MOZ_UPLOAD_DIR");
  if (dir) {
    await IOUtils.write(PathUtils.join(dir, `whimsy-dark-badges-${name}.png`),
      Uint8Array.from(atob(png.split(",")[1]), c => c.charCodeAt(0)));
  }
  return pixels;
}

function badgePixelEqual(before, after, message) {
  ok(before.every((value, i) => Math.abs(value - after[i]) <= 3), `${message}: ${before} -> ${after}`);
}

for (const cold of [false, true]) {
  add_task(async function coloured_badges_keep_their_light_glyphs() {
    await SpecialPowers.pushPrefEnv({ set: [[MODE, cold ? "always" : "off"]] });
    try {
      await BrowserTestUtils.withNewTab(BADGES_PAGE, async browser => {
        await prepareBadgePNGs(browser);
        await darkState(browser, cold ? "generated" : "original");
        const first = await badgePixels(browser, `${cold}-first`);
        let second;
        await SpecialPowers.pushPrefEnv({ set: [[MODE, cold ? "off" : "always"]] });
        try {
          await darkState(browser, cold ? "original" : "generated");
          second = await badgePixels(browser, `${cold}-second`);
        } finally {
          await SpecialPowers.popPrefEnv();
        }
        const light = cold ? second : first;
        const dark = cold ? first : second;
        ok(Math.min(...light.page) > 240 && Math.max(...dark.page) < 60,
          "Compare original and generated dark pages");
        is(Object.keys(dark.badges).length, 36, "Six shapes in all six paint paths are sampled");
        for (const [kind, before] of Object.entries(light.badges)) {
          const after = dark.badges[kind];
          ok(before.visible && after.visible, `${kind}: sample is in the viewport`);
          badgePixelEqual(before.expectedCircle, before.circle, `${kind}: source circle has the authored colour`);
          ok(Math.min(...before.glyph) >= 170, `${kind}: source glyph is light (${before.glyph})`);
          badgePixelEqual(before.circle, after.circle, `${kind}: the circle keeps its exact colour and hue`);
          badgePixelEqual(before.glyph, after.glyph, `${kind}: the light glyph keeps its original pixels`);
          ok(Math.min(...after.glyph) >= 170, `${kind}: the glyph stays light`);
          if (kind.endsWith("/face")) {
            badgePixelEqual([32, 33, 36], before.detail, `${kind}: source has a dark mouth interior`);
            badgePixelEqual(before.detail, after.detail, `${kind}: dark details also keep their pixels`);
          }
          badgePixelEqual(dark.page, after.clear, `${kind}: the transparent corner shows the dark page`);
        }
        ok(Math.max(...light.controls.mono) < 96 && Math.min(...dark.controls.mono) > 150,
          "The navy monochrome SVG still lightens, ignoring unused defs");
        for (const [kind, before] of Object.entries(light.rasters)) {
          const blue = kind.startsWith("colour-interior") ? [40, 125, 206] : [8, 45, 100];
          badgePixelEqual(blue, before.left, `${kind}: source has the expected blue area`);
          badgePixelEqual(kind.startsWith("multihue") ? [63, 25, 95] : blue,
            before.right, `${kind}: source has the expected second area`);
          badgePixelEqual(kind.startsWith("small-light") ? [228, 239, 255] : [32, 33, 36],
            before.detail, `${kind}: source has its authored interior`);
          for (const point of ["left", "right", "detail"]) {
            badgePixelEqual(before[point], dark.rasters[kind][point], `${kind}: ${point} remains original artwork`);
          }
        }
        await darkState(browser, cold ? "generated" : "original");
        const restored = await badgePixels(browser, `${cold}-restored`);
        for (const [kind, before] of Object.entries(first.badges)) {
          badgePixelEqual(before.circle, restored.badges[kind].circle, `${kind}: mode switch restores the circle`);
          badgePixelEqual(before.glyph, restored.badges[kind].glyph, `${kind}: mode switch restores the glyph`);
        }
      });
    } finally {
      await SpecialPowers.popPrefEnv();
    }
  });
}

add_task(async function artwork_classification_tracks_authored_paint_changes() {
  await BrowserTestUtils.withNewTab(BADGES_PAGE, async browser => {
    await prepareBadgePNGs(browser);
    await darkState(browser, "generated");
    const before = await badgePixels(browser, "dynamic-mono");
    ok(Math.min(...before.controls.changing) > 150, "A monochrome SVG initially lightens");
    await SpecialPowers.spawn(browser, [], () => {
      content.document.getElementById("changing-glyph").setAttribute("fill", "#e4efff");
    });
    const artwork = await badgePixels(browser, "dynamic-artwork");
    badgePixelEqual([228, 239, 255], artwork.controls.changing, "An authored light glyph makes the navy badge artwork immediately");
    badgePixelEqual([4, 30, 73], artwork.controlCircles.changing, "The circle also returns to its authored navy when the glyph becomes light");
    await SpecialPowers.spawn(browser, [], () => {
      content.document.getElementById("changing-glyph").setAttribute("fill", "#041e49");
    });
    const mono = await badgePixels(browser, "dynamic-restored");
    badgePixelEqual(before.controls.changing, mono.controls.changing, "Returning to monochrome restores lightening");
    badgePixelEqual(before.controlCircles.changing, mono.controlCircles.changing, "The monochrome circle lightens again, too");
  });
});
