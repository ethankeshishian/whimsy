/* Any copyright is dedicated to the Public Domain.
   https://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

const { AddonManager } = ChromeUtils.importESModule("resource://gre/modules/AddonManager.sys.mjs");
const { WhimsyCookieBanners } = ChromeUtils.importESModule(
  "resource:///modules/whimsy/WhimsyCookieBanners.sys.mjs"
);
const { PromiseTestUtils } = ChromeUtils.importESModule("resource://testing-common/PromiseTestUtils.sys.mjs");
// Turning the add-on off while autoconsent's content script is mid-message
// drops that message; the extension framework reports it as a rejection.
PromiseTestUtils.allowMatchingRejectionsGlobally(/Receiving end does not exist/);
const UNKNOWN_PAGE = "https://example.com/browser/zen/whimsy/tests/cookie_banner_unknown.html";

async function noticeState(browser) {
  return SpecialPowers.spawn(browser, [], () => ({
    choice: content.document.body.dataset.choice || null,
    visible: !!content.document.getElementById("notice")?.getBoundingClientRect().height,
  }));
}

add_task(async function test_builtin_unknown_banner() {
  await WhimsyCookieBanners.sync();
  await BrowserTestUtils.withNewTab(UNKNOWN_PAGE, async browser => {
    await TestUtils.waitForCondition(async () => (await noticeState(browser)).choice === "dismiss",
      "The built-in add-on dismisses an unknown CMP after rule detection finishes");
    is((await noticeState(browser)).choice, "dismiss", "Accept was never clicked");
  });
  await BrowserTestUtils.withNewTab(`${UNKNOWN_PAGE}?mode=accept`, async browser => {
    await TestUtils.waitForCondition(async () => !(await noticeState(browser)).visible,
      "An unknown Accept-only notice is hidden");
    is((await noticeState(browser)).choice, null, "Hiding does not accept cookies");
  });
});

add_task(async function test_existing_switches_disable_fallback() {
  for (const pref of [WhimsyCookieBanners.PREF, "whimsy.feature.cookie-banners"]) {
    await SpecialPowers.pushPrefEnv({ set: [[pref, false]] });
    try {
      await WhimsyCookieBanners.sync();
      const addon = await AddonManager.getAddonByID(WhimsyCookieBanners.ADDON_ID);
      ok(!addon.isActive, `${pref} disables all content scripts`);
      await BrowserTestUtils.withNewTab(UNKNOWN_PAGE, async browser => {
        const result = await noticeState(browser);
        is(result.choice, null, "The disabled add-on makes no choice");
        ok(result.visible, "The disabled add-on leaves the unknown banner visible");
      });
    } finally {
      await SpecialPowers.popPrefEnv();
      await WhimsyCookieBanners.sync();
    }
  }
});

// Run the packaged fallback in a test extension, with an acknowledged scan.
// Negative assertions then prove that detection ran, without fixed sleeps or
// a production-only test hook. The built-in integration is exercised above.
add_task(async function test_fallback_safety() {
  const addon = await AddonManager.getAddonByID(WhimsyCookieBanners.ADDON_ID);
  const source = await (await fetch(addon.getResourceURI("fallback.js").spec)).text();
  await SpecialPowers.pushPrefEnv({ set: [[WhimsyCookieBanners.PREF, false]] });
  await WhimsyCookieBanners.sync();
  const extension = ExtensionTestUtils.loadExtension({
    manifest: {
      permissions: ["tabs", "https://example.com/*"],
      content_scripts: [{ matches: ["https://example.com/*"], js: ["fallback.js", "probe.js"] }],
    },
    files: {
      "fallback.js": source,
      "probe.js": function () {
        browser.runtime.onMessage.addListener(message => {
          if (message.type === "snapshot") {
            return Promise.resolve({
              choice: document.body.dataset.choice || null,
              visible: !!document.getElementById("notice")?.getBoundingClientRect().height,
              url: location.href,
            });
          }
          return undefined;
        });
        browser.runtime.sendMessage({ type: "ready" });
      },
    },
    background() {
      // Content scripts also run in older example.com documents. Bind each
      // scan to its fixture document, not whichever ready message ran last.
      const pages = new Map();
      const waiting = new Map();
      browser.runtime.onMessage.addListener((message, sender) => {
        if (message.type === "ready" && sender.tab && sender.frameId === 0) {
          pages.set(sender.url, sender.tab.id);
          waiting.get(sender.url)?.(sender.tab.id);
          waiting.delete(sender.url);
        }
      });
      browser.test.onMessage.addListener(async (command, { url, enabled }) => {
        if (command === "scan") {
          const tabId = pages.has(url) ? pages.get(url) : await new Promise(resolve => waiting.set(url, resolve));
          await browser.tabs.sendMessage(tabId, { type: "whimsyCookieFallback", enabled });
          browser.test.sendMessage("scanned", await browser.tabs.sendMessage(tabId, { type: "snapshot" }));
        }
      });
    },
  });
  await extension.startup();
  let probe = 0;
  const probeId = Services.uuid.generateUUID().toString();
  try {
    for (const [mode, enabled, expectedChoice, expectedVisible] of [
      ["dismiss", true, "dismiss", false],
      ["accept", true, null, false],
      ["acknowledge", true, "dismiss", false],
      ["close", true, "dismiss", false],
      ["cross", true, "dismiss", false],
      ["thanks", true, "dismiss", false],
      ["misleading", true, null, false],
      ["implied", true, null, false],
      ["ordinary", true, null, true],
      ["login", true, null, true],
      ["payment", true, null, true],
      ["modal", true, null, true],
      ["blocked", true, null, true],
      // A notice in the page flow (not fixed or sticky) is never touched.
      ["inline", true, null, true],
      ["dismiss", false, null, true],
    ]) {
      const url = `${UNKNOWN_PAGE}?mode=${mode}&probe=${encodeURIComponent(probeId)}-${probe++}`;
      await BrowserTestUtils.withNewTab(url, async () => {
        extension.sendMessage("scan", { url, enabled });
        const result = await extension.awaitMessage("scanned");
        is(result.url, url, "The scan answered for this fixture, not an earlier example.com tab");
        is(result.choice, expectedChoice, `${mode}, enabled=${enabled}: only non-consent actions`);
        is(result.visible, expectedVisible, `${mode}, enabled=${enabled}: expected visibility`);
      });
    }
    const url = `${UNKNOWN_PAGE}?mode=late&probe=${encodeURIComponent(probeId)}-${probe++}`;
    await BrowserTestUtils.withNewTab(url, async browser => {
      extension.sendMessage("scan", { url, enabled: true });
      await extension.awaitMessage("scanned");
      await SpecialPowers.spawn(browser, [], () => content.wrappedJSObject.showNotice());
      await TestUtils.waitForCondition(async () => (await noticeState(browser)).choice === "dismiss",
        "Mutation observation handles a late banner");
    });
  } finally {
    await extension.unload();
    await SpecialPowers.popPrefEnv();
    await WhimsyCookieBanners.sync();
  }
});

add_task(async function test_builtin_delayed_banner() {
  await WhimsyCookieBanners.sync();
  await BrowserTestUtils.withNewTab(`${UNKNOWN_PAGE}?mode=delayed`, async browser => {
    await TestUtils.waitForCondition(async () => (await noticeState(browser)).choice === "dismiss",
      "A notice shown 1.5 s after load is still dismissed");
  });
});

// The fallback watches a page for a bounded window, at a bounded rate. The
// packaged source runs with a shorter window (so the test needs no long
// waits) and a scan counter; the scan interval is the shipped one.
add_task(async function test_fallback_window() {
  const addon = await AddonManager.getAddonByID(WhimsyCookieBanners.ADDON_ID);
  const packaged = await (await fetch(addon.getResourceURI("fallback.js").spec)).text();
  const WINDOW = 3000;
  const shipped = Number(/const WINDOW_MS = (\d+);/.exec(packaged)?.[1]);
  const interval = Number(/const SCAN_INTERVAL_MS = (\d+);/.exec(packaged)?.[1]);
  ok(shipped >= 10000 && shipped <= 15000, `The shipped window (${shipped} ms) is 10 to 15 s`);
  ok(interval >= 250, `Scans are at least ${interval} ms apart`);
  const source = packaged
    .replace(/const WINDOW_MS = \d+;/, `const WINDOW_MS = ${WINDOW};`)
    .replace("function scan() {", "function scan() { globalThis.whimsyScans = (globalThis.whimsyScans || 0) + 1;");
  ok(source.includes(`WINDOW_MS = ${WINDOW};`) && source.includes("whimsyScans"), "The test build is instrumented");
  await SpecialPowers.pushPrefEnv({ set: [[WhimsyCookieBanners.PREF, false]] });
  await WhimsyCookieBanners.sync();
  const extension = ExtensionTestUtils.loadExtension({
    manifest: {
      permissions: ["tabs", "https://example.com/*"],
      content_scripts: [{ matches: ["https://example.com/*"], js: ["fallback.js", "probe.js"] }],
    },
    files: {
      "fallback.js": source,
      "probe.js": function () {
        browser.runtime.onMessage.addListener(message => {
          if (message.type === "snapshot") {
            return Promise.resolve({ scans: globalThis.whimsyScans || 0, url: location.href });
          }
          return undefined;
        });
        browser.runtime.sendMessage({ type: "ready" });
      },
    },
    background() {
      const pages = new Map();
      const waiting = new Map();
      browser.runtime.onMessage.addListener((message, sender) => {
        if (message.type === "ready" && sender.tab && sender.frameId === 0) {
          pages.set(sender.url, sender.tab.id);
          waiting.get(sender.url)?.(sender.tab.id);
          waiting.delete(sender.url);
        }
      });
      const tab = async url => pages.has(url) ? pages.get(url) : new Promise(resolve => waiting.set(url, resolve));
      browser.test.onMessage.addListener(async (command, { url }) => {
        const tabId = await tab(url);
        if (command === "enable") {
          await browser.tabs.sendMessage(tabId, { type: "whimsyCookieFallback", enabled: true });
        }
        browser.test.sendMessage(command, await browser.tabs.sendMessage(tabId, { type: "snapshot" }));
      });
    },
  });
  await extension.startup();
  const probeId = Services.uuid.generateUUID().toString();
  const snapshot = async (command, url) => {
    extension.sendMessage(command, { url });
    const result = await extension.awaitMessage(command);
    is(result.url, url, "The snapshot came from this fixture");
    return result.scans;
  };
  try {
    // A page that toggles a class every frame.
    let url = `${UNKNOWN_PAGE}?mode=busy&probe=${encodeURIComponent(probeId)}-busy`;
    await BrowserTestUtils.withNewTab(url, async browser => {
      const start = performance.now();
      await snapshot("enable", url);
      // eslint-disable-next-line mozilla/no-arbitrary-setTimeout
      await new Promise(resolve => setTimeout(resolve, WINDOW + 500));
      const atEnd = await snapshot("snapshot", url);
      const elapsed = performance.now() - start;
      ok(atEnd >= 3, `The busy page was scanned while watched (${atEnd} scans)`);
      ok(atEnd <= Math.ceil(WINDOW / interval) + 2,
        `Scans are throttled: ${atEnd} in ${Math.round(elapsed)} ms, not one per frame`);
      // eslint-disable-next-line mozilla/no-arbitrary-setTimeout
      await new Promise(resolve => setTimeout(resolve, 2000));
      is(await snapshot("snapshot", url), atEnd, "After the window, page changes no longer trigger scans");
      // A notice shown after the window gets one look on the first scroll.
      await SpecialPowers.spawn(browser, [], () => content.wrappedJSObject.showNotice());
      // eslint-disable-next-line mozilla/no-arbitrary-setTimeout
      await new Promise(resolve => setTimeout(resolve, 1000));
      is(await snapshot("snapshot", url), atEnd, "A late notice alone triggers no scan");
      await SpecialPowers.spawn(browser, [], () => content.scrollBy(0, 200));
      await TestUtils.waitForCondition(async () => (await noticeState(browser)).choice === "dismiss",
        "The first scroll after the window handles a late notice");
      await SpecialPowers.spawn(browser, [], () => content.scrollBy(0, 200));
      // eslint-disable-next-line mozilla/no-arbitrary-setTimeout
      await new Promise(resolve => setTimeout(resolve, 1000));
      is(await snapshot("snapshot", url), atEnd + 1, "Only the first scroll scans");
    });
    // A notice shown 1.5 s after the fallback switches on.
    url = `${UNKNOWN_PAGE}?mode=delayed&probe=${encodeURIComponent(probeId)}-delayed`;
    await BrowserTestUtils.withNewTab(url, async browser => {
      await snapshot("enable", url);
      ok(!(await noticeState(browser)).visible, "The notice is not shown yet");
      await TestUtils.waitForCondition(async () => (await noticeState(browser)).choice === "dismiss",
        "A delayed notice is dismissed while the window is open");
    });
  } finally {
    await extension.unload();
    await SpecialPowers.popPrefEnv();
    await WhimsyCookieBanners.sync();
  }
});

// Autoconsent's state reports and per-frame port are answered inside the
// content script, so an idle page never wakes the background for them. The
// packaged fallback and Autoconsent run here against a background that only
// counts what reaches it and answers "init" with no rules, so nothing is
// detected and the fallback must still switch itself on.
add_task(async function test_reports_stay_in_the_frame() {
  const addon = await AddonManager.getAddonByID(WhimsyCookieBanners.ADDON_ID);
  const read = async path => (await fetch(addon.getResourceURI(path).spec)).text();
  const [fallback, autoconsent] = await Promise.all([read("fallback.js"), read("autoconsent/content.js")]);
  ok(/chrome\.runtime\.sendMessage\(msg\)/.test(autoconsent) && /type: "report"/.test(autoconsent),
    "Autoconsent still sends its reports through chrome.runtime.sendMessage");
  await SpecialPowers.pushPrefEnv({ set: [[WhimsyCookieBanners.PREF, false]] });
  await WhimsyCookieBanners.sync();
  const extension = ExtensionTestUtils.loadExtension({
    manifest: {
      permissions: ["tabs", "https://example.com/*"],
      content_scripts: [{ matches: ["https://example.com/*"], js: ["fallback.js", "content.js"],
        run_at: "document_start" }],
    },
    files: { "fallback.js": fallback, "content.js": autoconsent },
    background() {
      const counts = {};
      browser.runtime.onConnect.addListener(port => {
        counts.connect = (counts.connect || 0) + 1;
        port.disconnect();
      });
      browser.runtime.onMessage.addListener((message, sender) => {
        counts[message.type] = (counts[message.type] || 0) + 1;
        if (message.type === "init") {
          browser.tabs.sendMessage(sender.tab.id, {
            type: "initResp",
            config: { enabled: true, autoAction: "optOut", enablePrehide: true,
              enableCosmeticRules: true, enableHeuristicDetection: false, logs: { errors: false } },
            rules: { autoconsent: [], compact: { v: 1, s: [], r: [] } },
          }, { frameId: sender.frameId });
        }
      });
      browser.test.onMessage.addListener(() => browser.test.sendMessage("counts", counts));
    },
  });
  await extension.startup();
  try {
    const url = `${UNKNOWN_PAGE}?mode=dismiss&probe=${Services.uuid.generateUUID()}`;
    await BrowserTestUtils.withNewTab(url, async browser => {
      await TestUtils.waitForCondition(async () => (await noticeState(browser)).choice === "dismiss",
        "The fallback switched on from Autoconsent's own report");
      extension.sendMessage("counts");
      const counts = await extension.awaitMessage("counts");
      ok(counts.init >= 1, "Each frame still asks the background for its rules");
      is(counts.report, undefined, "No state report reached the background");
      is(counts.cmpDetected, undefined, "No detection message reached the background");
      is(counts.connect, undefined, "No per-frame port was opened");
    });
  } finally {
    await extension.unload();
    await SpecialPowers.popPrefEnv();
    await WhimsyCookieBanners.sync();
  }
});
