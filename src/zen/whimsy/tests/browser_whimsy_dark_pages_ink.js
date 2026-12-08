/* Any copyright is dedicated to the Public Domain.
   https://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

Services.scriptloader.loadSubScript(
  getRootDirectory(gTestPath) + "head_whimsy_dark_pages.js", this
);

const INK_PAGE = ROOT + "whimsy_dark_pages_ink.html";
const INK_FORMS = ["png", "webp", "retina", "background", "svg-image", "svg-colour-neighbour", "picture",
  "cross-img", "cross-background", "cross-svg", "cross-picture"];
const INK_CONTROLS = ["dark-img", "dark-background", "dark-svg", "emoji", "photo",
  "colour", "colour-background"];
function inkLuma([r, g, b]) {
  const linear = value => {
    const c = value / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

async function inkReady(browser) {
  await SpecialPowers.spawn(browser, [], async () => {
    await content.wrappedJSObject.imagesReady;
    await new Promise(resolve => content.requestAnimationFrame(() => content.requestAnimationFrame(resolve)));
  });
}

async function inkShot(browser, label) {
  const shot = await SpecialPowers.spawn(browser, [], () => {
    const doc = content.document;
    const canvas = doc.createElement("canvas");
    canvas.width = content.innerWidth;
    canvas.height = content.innerHeight;
    const ctx = canvas.getContext("2d");
    // Privileged rendering snapshot: exercise Gecko's paint, not drawImage's
    // original pixels. Product classification never uses a page canvas.
    ctx.drawWindow(content, 0, 0, canvas.width, canvas.height, "white");
    const boxes = {};
    for (const el of doc.querySelectorAll("[data-ink]")) {
      const r = el.getBoundingClientRect();
      const at = (x, y) => [...ctx.getImageData(
        Math.floor(r.x + x * r.width / 1042),
        Math.floor(r.y + y * r.height / 399), 1, 1).data];
      boxes[el.dataset.ink] = {
        stem: at(100, 100), lettering: at(510, 106), cup: at(84, 280),
        half: at(245, 270), clear: at(20, 20), interior: at(504, 270),
        // The entire painted image rectangle must restore byte for byte.
        pixels: [...ctx.getImageData(Math.floor(r.x), Math.floor(r.y),
          Math.ceil(r.width), Math.ceil(r.height)).data],
      };
    }
    return {
      boxes, png: canvas.toDataURL(),
      raw: content.wrappedJSObject.sourcePixels("png"),
      crossRaw: content.wrappedJSObject.sourcePixels("cross-img"),
      adaptive: content.browsingContext.isWhimsyAdaptiveDark,
      inverted: content.browsingContext.isZenBoostsInverted,
    };
  });
  const dir = Services.env.get("MOZ_UPLOAD_DIR");
  if (dir) {
    const bytes = Uint8Array.from(atob(shot.png.split(",")[1]), c => c.charCodeAt(0));
    await IOUtils.write(PathUtils.join(dir, `whimsy-dark-ink-${label}.png`), bytes);
  }
  delete shot.png;
  return shot;
}

function inkUnchanged(before, after, names) {
  for (const name of names) {
    // These points are opaque in both the ink and control fixtures; comparing
    // them excludes the deliberately darkened transparent backdrop.
    for (const point of ["stem", "lettering", "cup"]) {
      Assert.deepEqual(after.boxes[name][point], before.boxes[name][point],
        `${name}: ${point} retains its exact source colour`);
    }
    if (name.startsWith("colour")) {
      Assert.deepEqual(after.boxes[name].interior, before.boxes[name].interior,
        `${name}: dark interior remains part of the colourful artwork`);
    }
  }
}

add_task(async function transparent_ink_reads_light_and_restores_exactly() {
  await SpecialPowers.pushPrefEnv({ set: [[MODE, "off"]] });
  try {
    await BrowserTestUtils.withNewTab(INK_PAGE, async browser => {
      await darkState(browser, "original");
      await inkReady(browser);
      const original = await inkShot(browser, "original");
      ok(!original.adaptive, "Original has no generated-dark image gate");
      is(original.crossRaw, "SecurityError", "Alternate-origin fixture is genuinely canvas-tainted");
      Assert.deepEqual(original.raw, [16, 16, 16, 255], "Source ink is dark before generation");
      for (const name of INK_FORMS) {
        for (const point of ["stem", "lettering", "cup"]) {
          ok(inkLuma(original.boxes[name][point]) < 0.2, `${name}/${point}: starts as dark ink`);
        }
      }
      WhimsyDarkPages.setChoice(browser, "on");
      try {
        await darkState(browser, "generated");
        const generated = await inkShot(browser, "generated");
        ok(generated.adaptive, "Native gate distinguishes generated dark from authored Boosts");
        for (const name of INK_FORMS) {
          for (const point of ["stem", "lettering", "cup"]) {
            ok(inkLuma(generated.boxes[name][point]) > 0.6,
              `${name}/${point}: transparent ink renders light (${generated.boxes[name][point]})`);
          }
          ok(inkLuma(generated.boxes[name].clear) < 0.2, `${name}: alpha still exposes the dark page`);
          // The 50%-alpha stroke stays translucent, rather than becoming solid.
          const half = inkLuma(generated.boxes[name].half);
          ok(half > 0.15 && half < 0.4, `${name}: half-alpha ink stays translucent (${half})`);
        }
        inkUnchanged(original, generated, INK_CONTROLS);
        Assert.deepEqual(generated.raw, original.raw, "The display copy never changes page drawImage/readback");
        is(generated.crossRaw, "SecurityError", "Native cross-origin classification never bypasses canvas taint");

        // A shared decoded image must be judged against its current use's
        // authored surface; the image cache cannot retain the old eligibility.
        await SpecialPowers.spawn(browser, [], () => {
          content.document.querySelector('[data-ink="png"]').classList.add("authored-dark");
        });
        await inkReady(browser);
        const moved = await inkShot(browser, "changed-surface");
        inkUnchanged(original, moved, ["png"]);
        await SpecialPowers.spawn(browser, [], () => {
          content.document.querySelector('[data-ink="png"]').classList.remove("authored-dark");
        });
        await inkReady(browser);
        ok(inkLuma((await inkShot(browser, "light-surface-again")).boxes.png.stem) > 0.6,
          "The same cached image lightens again over an adapted light surface");

        WhimsyDarkPages.setChoice(browser, "off");
        await darkState(browser, "original");
        const restored = await inkShot(browser, "restored");
        ok(!restored.adaptive && !restored.inverted, "Disabling adaptation removes both native gates");
        for (const name of [...INK_FORMS, ...INK_CONTROLS]) {
          const before = original.boxes[name].pixels;
          const after = restored.boxes[name].pixels;
          const mismatch = after.findIndex((value, i) => value != before[i]);
          ok(after.length == before.length && mismatch == -1,
            `${name}: off restores every painted pixel exactly (first differing byte: ${mismatch})`);
        }

        // A user's Boost may keep colour inversion on when adaptation stops.
        // It must not accidentally keep the adaptive image copy on screen.
        WhimsyDarkPages.setChoice(browser, "on");
        await darkState(browser, "generated");
        await SpecialPowers.spawn(browser, [], () => {
          const { darkPagesInversion } = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsyDarkPagesConfig.sys.mjs");
          const bc = content.browsingContext;
          bc.isZenBoostsInverted = darkPagesInversion(bc, true);
        });
        try {
          WhimsyDarkPages.setChoice(browser, "off");
          await darkState(browser, "original");
          const boost = await inkShot(browser, "authored-boost");
          ok(boost.inverted && !boost.adaptive, "An authored Boost survives without the adaptive artwork gate");
          inkUnchanged(original, boost, INK_FORMS);
        } finally {
          await SpecialPowers.spawn(browser, [], () => {
            const { darkPagesInversion } = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsyDarkPagesConfig.sys.mjs");
            const bc = content.browsingContext;
            bc.isZenBoostsInverted = darkPagesInversion(bc, false);
          });
        }
      } finally {
        WhimsyDarkPages.setChoice(browser, "automatic");
      }
    });
  } finally {
    await SpecialPowers.popPrefEnv();
  }
});

add_task(async function css_dark_pages_keep_authored_ink() {
  await BrowserTestUtils.withNewTab(INK_PAGE + "?native", async browser => {
    await darkState(browser, "native");
    await inkReady(browser);
    const native = await inkShot(browser, "css-native");
    ok(!native.adaptive && !native.inverted, "CSS-dark sites never enable either native gate");
    for (const name of INK_FORMS) {
      ok(inkLuma(native.boxes[name].stem) < 0.2, `${name}: CSS-dark keeps its authored dark ink`);
    }
    is(native.crossRaw, "SecurityError", "CSS-dark leaves cross-origin readback blocked");
  });
});
