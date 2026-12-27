/* Any copyright is dedicated to the Public Domain.
   https://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

// The small cookie banner script tries a signal only when the page has the id
// class, tag, or attribute it needs. That must give the same answer as trying every signal, on
// ordinary and quirks-mode pages. The real vendored rules, Gecko's own selector
// engine, and the packaged script are used; only the pages are made up.

const { AddonManager } = ChromeUtils.importESModule("resource://gre/modules/AddonManager.sys.mjs");
const { WhimsyCookieBanners } = ChromeUtils.importESModule(
  "resource:///modules/whimsy/WhimsyCookieBanners.sys.mjs"
);

function comparePages() {
  const PAGES = 1500;
  const result = { matched: 0, unmatched: 0, different: [], signals: 0 };
  let seed = 7;
  const random = n => ((seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff) >> 8) % n;
  const pick = list => list[random(list.length)];
  const matches = (doc, selector) => selector.startsWith("xpath/")
    ? !!doc.evaluate(selector.slice(6), doc, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null).singleNodeValue
    : !!doc.querySelector(selector);
  (async () => {
    const { bootstrapPlan, groupSelectors, planSignals } = await import("./bootstrap-rules.mjs");
    const { filterCompactRules } = await import("./autoconsent/autoconsent.mjs");
    const rules = await (await fetch(browser.runtime.getURL("autoconsent/compact-rules.json"))).json();
    const url = "https://example.com/";
    const plan = bootstrapPlan(filterCompactRules(rules, { url, mainFrame: true }), url, true);
    const all = [...plan.selectors, ...plan.chains];
    const names = mark => all.flatMap(s => [...s.matchAll(new RegExp(`\\${mark}([\\w-]+)`, "g"))].map(m => m[1]));
    const ids = names("#");
    const classes = names(".");
    const attributes = all.flatMap(s => [...s.matchAll(/\[([\w-]+)[~|^$*]?=["']?([\w -]+)/g)].map(m => [m[1], m[2]]));
    const tags = [...new Set(all.flatMap(s => s.match(/(?<![\w.#:=[-])[a-z]+(?:-[a-z]+)+(?![\w-]*[=\]"'])/g) ?? []))];
    const kinds = [plan.selectors, plan.chains].map(list => ({ every: groupSelectors(list), planned: planSignals(list) }));
    result.signals = all.length;
    const flip = s => s.replace(/[a-z]/gi, c => (c === c.toLowerCase() ? c.toUpperCase() : c.toLowerCase()));
    for (let page = 0; page < PAGES; page++) {
      const doc = new DOMParser().parseFromString(
        `${page % 2 ? "" : "<!doctype html>"}<html><head></head><body class="home page"></body></html>`, "text/html");
      let parent = doc.body;
      for (let i = 0; i <= random(6); i++) {
        const element = doc.createElement(random(8) ? pick(["div", "a", "button", "section", "iframe", "dialog"]) : pick(tags));
        const spelled = name => (random(4) ? name : flip(name));
        if (random(2)) {
          element.id = spelled(pick(random(5) ? ids : classes));
        }
        element.className = Array.from({ length: random(4) }, () => spelled(pick(random(5) ? classes : ids))).join(pick([" ", "\n", "\t "]));
        if (!random(3)) {
          element.setAttribute(...pick(attributes));
        }
        parent.append(element);
        parent = random(2) ? element : parent;
      }
      const present = new Set([...doc.querySelectorAll("[id], [class]")].flatMap(element =>
        `${element.id} ${element.className}`.toLowerCase().split(/\s+/)));
      for (const { every, planned } of kinds) {
        const before = every.some(s => matches(doc, s));
        const now = [...[...present].flatMap(name => planned.named.get(name) ?? []),
          ...[...planned.gated].flatMap(([gate, signals]) => (matches(doc, gate) ? signals : [])),
          ...planned.always].some(s => matches(doc, s));
        result[before ? "matched" : "unmatched"]++;
        if (before !== now) {
          result.different.push(doc.body.innerHTML);
        }
      }
    }
    browser.test.sendMessage("compared", result);
  })().catch(e => browser.test.sendMessage("compared", { error: String(e) }));
}

add_task(async function test_same_answers() {
  const addon = await AddonManager.getAddonByID(WhimsyCookieBanners.ADDON_ID);
  const files = {};
  for (const path of ["bootstrap-rules.mjs", "autoconsent/autoconsent.mjs", "autoconsent/compact-rules.json"]) {
    files[path] = await (await fetch(addon.getResourceURI(path).spec)).text();
  }
  files["compare.js"] = `(${comparePages})();`;
  const extension = ExtensionTestUtils.loadExtension({
    manifest: { background: { scripts: ["compare.js"], type: "module" } }, files,
  });
  await extension.startup();
  const result = await extension.awaitMessage("compared");
  await extension.unload();
  is(result.error, undefined, "The comparison ran");
  info(`${result.matched} pages matched, ${result.unmatched} didn't, ${result.signals} signals`);
  Assert.greater(result.matched, 200, "Many of the pages match a real signal");
  Assert.greater(result.unmatched, 200, "Many of them don't");
  Assert.deepEqual(result.different, [], "Trying only the signals a page can match changes no answer");
});

// A page without a banner tries few of the signals, and a banner added late,
// under a name in another case on a quirks page, is still seen.
add_task(async function test_page_without_a_banner() {
  const addon = await AddonManager.getAddonByID(WhimsyCookieBanners.ADDON_ID);
  const files = {};
  for (const path of ["manifest.json", "background.js", "bootstrap-rules.mjs", "bootstrap.js",
    "fallback.js", "autoconsent/content.js", "autoconsent/autoconsent.mjs", "autoconsent/compact-rules.json"]) {
    files[path] = await (await fetch(addon.getResourceURI(path).spec)).text();
  }
  const manifest = JSON.parse(files["manifest.json"]);
  delete files["manifest.json"];
  delete manifest.browser_specific_settings;
  // Count the signal queries this copy of the packaged script makes.
  files["bootstrap.js"] = files["bootstrap.js"].replace("  function matches(selector, chain = false) {", `$&
    globalThis.whimsyTried = (globalThis.whimsyTried || 0) + selector.length;`);
  files["fallback.js"] = "globalThis.whimsyLoaded = true;";
  files["autoconsent/content.js"] = "";
  manifest.content_scripts[0].js.push("probe.js");
  files["probe.js"] = `setInterval(() => {
    document.documentElement.dataset.tried = globalThis.whimsyTried || 0;
    document.documentElement.dataset.loaded = globalThis.whimsyLoaded === true;
  }, 50);`;
  await SpecialPowers.pushPrefEnv({ set: [[WhimsyCookieBanners.PREF, false]] });
  await WhimsyCookieBanners.sync();
  const extension = ExtensionTestUtils.loadExtension({ manifest, files });
  await extension.startup();
  await BrowserTestUtils.withNewTab("https://example.com/browser/zen/whimsy/tests/cookie_signals_quirks.html", async browser => {
    const state = () => SpecialPowers.spawn(browser, [], () => ({ ...content.document.documentElement.dataset, mode: content.document.compatMode }));
    await TestUtils.waitForCondition(async () => Number((await state()).tried) > 0, "The page was checked");
    const { tried, loaded, mode } = await state();
    is(mode, "BackCompat", "The page is in quirks mode");
    is(loaded, "false", "No banner, no full script");
    // Every signal together is about 90,000 characters of selectors.
    const checks = 3;
    Assert.less(Number(tried), 20000 * checks, `A page without a banner tries few signals (${tried} characters)`);
    await SpecialPowers.spawn(browser, [], () => {
      const banner = content.document.createElement("div");
      banner.id = "ONETRUST-Banner-SDK";
      content.document.body.append(banner);
    });
    await TestUtils.waitForCondition(async () => (await state()).loaded == "true", "A late banner in another case loads the full script");
  });
  await extension.unload();
  await SpecialPowers.popPrefEnv();
  await WhimsyCookieBanners.sync();
});
