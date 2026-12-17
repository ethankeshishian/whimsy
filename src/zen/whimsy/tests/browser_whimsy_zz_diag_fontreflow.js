"use strict";
// TEMP diagnostic, never landed.
Services.scriptloader.loadSubScript(getRootDirectory(gTestPath) + "head_whimsy_dark_pages.js", this);
const GRID_PAGE = ROOT + "whimsy_dark_pages_grid.html";
async function probe(browser, label) {
  const out = await SpecialPowers.spawn(browser, [], async () => {
    await new Promise(r => content.requestAnimationFrame(() => content.requestAnimationFrame(r)));
    await ContentTaskUtils.waitForCondition(() => !content.windowUtils.isMozAfterPaintPending, "idle");
    await new Promise(r => content.setTimeout(r, 1500));
    const log = [];
    const t0 = ChromeUtils.dateNow();
    const p = () => log.push("paint+" + (ChromeUtils.dateNow() - t0).toFixed(0));
    const ro = () => log.push("reflow+" + (ChromeUtils.dateNow() - t0).toFixed(0));
    const obs = { reflow: ro, reflowInterruptible: ro, QueryInterface: ChromeUtils.generateQI(["nsIReflowObserver", "nsISupportsWeakReference"]) };
    content.docShell.addWeakReflowObserver(obs);
    const f = () => log.push("cfont+" + (ChromeUtils.dateNow() - t0).toFixed(0));
    Services.obs.addObserver(f, "font-info-updated");
    const anims = () => content.document.getAnimations().length;
    content.addEventListener("MozAfterPaint", p);
    content.__diag = { log, p, f, obs, t0, anims };
    return true;
  });
  const cur = Services.prefs.getCharPref("font.name.serif.x-western", "");
  Services.prefs.setCharPref("font.name.serif.x-western", cur == "Georgia" ? "Times" : "Georgia");
  const log = await SpecialPowers.spawn(browser, [], async () => {
    await new Promise(r => content.setTimeout(r, 2500));
    const d = content.__diag;
    content.removeEventListener("MozAfterPaint", d.p);
    Services.obs.removeObserver(d.f, "font-info-updated");
    return d.log.join(" ") + " anims=" + d.anims();
  });
  Services.prefs.setCharPref("font.name.serif.x-western", cur);
  dump(`WHIMSYDIAG ${label}: ${log}\n`);
}
add_task(async function diag() {
  for (const mode of ["always", "off", "always", "off"]) {
    await SpecialPowers.pushPrefEnv({ set: [["whimsy.feature.dark-pages", true], [MODE, mode], [SITES, "{}"], ["whimsy.dark-pages.offered", true], ["whimsy.dark-pages.dim-images", false], ["ui.useOverlayScrollbars", 0]] });
    await BrowserTestUtils.withNewTab(GRID_PAGE, async browser => {
      await darkState(browser, mode == "always" ? "generated" : "original");
      await probe(browser, mode);
    });
    await SpecialPowers.popPrefEnv();
  }
  ok(true, "diag");
});
