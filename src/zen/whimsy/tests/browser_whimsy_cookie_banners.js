/* Any copyright is dedicated to the Public Domain.
   https://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

// Reject cookie banners: Whimsy's built-in Autoconsent add-on clicks "Reject"
// on consent popups, in normal and private windows, and the Settings toggle
// and the feature switch turn it off.

const { AddonManager } = ChromeUtils.importESModule("resource://gre/modules/AddonManager.sys.mjs");
const { WhimsyCookieBanners } = ChromeUtils.importESModule(
  "resource:///modules/whimsy/WhimsyCookieBanners.sys.mjs"
);

const PAGE = "https://example.com/browser/zen/whimsy/tests/cookie_banner.html";

function choice(browser) {
  return SpecialPowers.spawn(browser, [], () => content.document.body.dataset.choice || null);
}

async function waitForChoice(browser) {
  await TestUtils.waitForCondition(async () => (await choice(browser)) !== null, "The banner was answered", 100, 100);
  return choice(browser);
}

async function waitForAddon(active) {
  await TestUtils.waitForCondition(async () => {
    const addon = await AddonManager.getAddonByID(WhimsyCookieBanners.ADDON_ID);
    return addon?.isActive == active;
  }, `The add-on is ${active ? "on" : "off"}`);
}

add_task(async function test_builtin_addon() {
  ok(Services.prefs.getBoolPref("whimsy.feature.cookie-banners"), "The feature switch is on");
  ok(Services.prefs.getBoolPref(WhimsyCookieBanners.PREF), "Rejecting is on by default");
  const addon = await AddonManager.getAddonByID(WhimsyCookieBanners.ADDON_ID);
  ok(addon, "The add-on is built in");
  ok(addon.isActive, "It runs");
  ok(addon.hidden, "It doesn't show in Add-ons and Themes");
  ok(addon.isPrivileged, "It is privileged");
  ok(!(addon.permissions & AddonManager.PERM_CAN_UNINSTALL), "It can't be uninstalled");
});

add_task(async function test_rejects_banner() {
  await BrowserTestUtils.withNewTab(PAGE, async browser => {
    is(await waitForChoice(browser), "reject", "Autoconsent clicked Reject, not Accept");
    is(await SpecialPowers.spawn(browser, [], () => content.document.body.dataset.prehidden),
      "true", "The banner was prehidden while it was rejected");
  });
});

add_task(async function test_private_window() {
  const win = await BrowserTestUtils.openNewBrowserWindow({ private: true });
  const tab = await BrowserTestUtils.openNewForegroundTab(win.gBrowser, PAGE);
  is(await waitForChoice(tab.linkedBrowser), "reject", "Banners are rejected in private windows too");
  await BrowserTestUtils.closeWindow(win);
});

async function expectBannerLeftAlone(message) {
  await BrowserTestUtils.withNewTab(PAGE, async browser => {
    // Give Autoconsent the time it needs on the page above (well under 1 s).
    // eslint-disable-next-line mozilla/no-arbitrary-setTimeout
    await new Promise(resolve => setTimeout(resolve, 2000));
    is(await choice(browser), null, message);
  });
}

add_task(async function test_toggle_off() {
  Services.prefs.setBoolPref(WhimsyCookieBanners.PREF, false);
  await waitForAddon(false);
  await expectBannerLeftAlone("With the toggle off, the banner is left alone");
  Services.prefs.clearUserPref(WhimsyCookieBanners.PREF);
  await waitForAddon(true);
  await BrowserTestUtils.withNewTab(PAGE, async browser => {
    is(await waitForChoice(browser), "reject", "Turning it back on rejects again");
  });
});

add_task(async function test_feature_switch_off() {
  Services.prefs.setBoolPref("whimsy.feature.cookie-banners", false);
  await waitForAddon(false);
  Services.prefs.clearUserPref("whimsy.feature.cookie-banners");
  await waitForAddon(true);
});

add_task(async function test_settings_toggle() {
  await BrowserTestUtils.withNewTab("about:preferences#privacy", async browser => {
    const doc = browser.contentDocument;
    const checkbox = await TestUtils.waitForCondition(() => doc.getElementById("whimsyRejectCookieBanners"));
    ok(checkbox.checked, "The Settings toggle is on");
    checkbox.click();
    await TestUtils.waitForCondition(() => !Services.prefs.getBoolPref(WhimsyCookieBanners.PREF), "Unchecking turns it off");
    await waitForAddon(false);
    checkbox.click();
    await TestUtils.waitForCondition(() => Services.prefs.getBoolPref(WhimsyCookieBanners.PREF), "Checking turns it on");
    await waitForAddon(true);
  });
  Services.prefs.clearUserPref(WhimsyCookieBanners.PREF);
});

// Exercise the packaged loader and background in a test extension so a marker
// in the full script's own sandbox can prove the negative case. Only the test
// copy is instrumented; production does not expose a probe or change the vendor.
add_task(async function test_lazy_frame_loading() {
  const addon = await AddonManager.getAddonByID(WhimsyCookieBanners.ADDON_ID);
  const files = {};
  for (const path of ["manifest.json", "background.js", "bootstrap-rules.mjs", "bootstrap.js",
    "fallback.js", "autoconsent/content.js", "autoconsent/autoconsent.mjs", "autoconsent/compact-rules.json"]) {
    files[path] = await (await fetch(addon.getResourceURI(path).spec)).text();
  }
  // 3ed451c8 (18.23.0) removed the generic frame-only Piano rule. Use the
  // current Truecaller rule, changing only its URL in this test copy so the
  // real frame flags, detectors and opt-out steps run on our local fixture.
  const fixtureRules = JSON.parse(files["autoconsent/compact-rules.json"]);
  const frameRule = fixtureRules.r.find(rule => rule[1] === "truecaller");
  ok(frameRule, "The vendored Truecaller frame rule exists");
  frameRule[3] = "^https://example\\.org/browser/zen/whimsy/tests/cookie_banner_frame\\.html(?:[?]|$)";
  files["autoconsent/compact-rules.json"] = JSON.stringify(fixtureRules);
  const manifest = JSON.parse(files["manifest.json"]);
  delete files["manifest.json"];
  delete manifest.browser_specific_settings;
  manifest.background.scripts.push("test-background.js");
  manifest.content_scripts[0].js.push("probe.js");
  Assert.deepEqual(manifest.content_scripts[0].js, ["bootstrap.js", "probe.js"],
    "Only the small bootstrap is registered for every frame");
  ok(manifest.content_scripts[0].all_frames, "Real HTTP(S) iframe documents are covered");
  ok(!manifest.content_scripts[0].match_origin_as_fallback && !manifest.content_scripts[0].match_about_blank,
    "Initial about:blank and srcdoc are not matched");
  // Instrument only this extension copy. Track actual scheduled callbacks and
  // the native observer, rather than inferring quiescence from a load marker.
  files["bootstrap.js"] = files["bootstrap.js"].replace("  let loading = false;", `
    const pending = new Set();
    const setTimeout = (callback, delay) => {
      const id = globalThis.setTimeout(() => { pending.delete(id); callback(); }, delay);
      pending.add(id);
      return id;
    };
    const clearTimeout = id => { pending.delete(id); globalThis.clearTimeout(id); };
    class MutationObserver extends globalThis.MutationObserver {
      observe(...args) { super.observe(...args); this.observing = true; }
      disconnect() { super.disconnect(); this.observing = false; }
    }
    let loading = false;
  `).replace("  function prehide() {", `
    globalThis.whimsyCookieWatchSnapshot = () => ({
      pendingTimers: pending.size, observing: !!observer.observing, active,
    });
    browser.runtime.onMessage.addListener(message => {
      if (message.type === "testWatchTiming") {
        timing.checks = message.checks;
        timing.end = message.end;
        if (active && document.readyState === "complete") {
          onLoad();
        }
        return Promise.resolve(true);
      }
      return undefined;
    });
    function prehide() {
  `).replace("function check() {",
    "function check() { globalThis.whimsyCookieChecks = (globalThis.whimsyCookieChecks || 0) + 1;");
  files["autoconsent/content.js"] =
    'globalThis.whimsyPrehideBeforeFull = !!document.querySelector("#autoconsent-prehide");\n' +
    'globalThis.whimsyCookieInjectionReadyState = document.readyState;\n' +
    files["autoconsent/content.js"].replace("Object.assign(this.state, change);",
      "Object.assign(this.state, change); globalThis.whimsyCookieRunnerState = { ...this.state };") +
    '\nglobalThis.whimsyCookieFullScriptLoaded = true;';
  files["probe.js"] = function () {
    browser.runtime.onMessage.addListener(message => {
      if (message.type !== "snapshot") {
        return undefined;
      }
      return Promise.resolve({
        ...globalThis.whimsyCookieWatchSnapshot?.(),
        url: location.href,
        checks: globalThis.whimsyCookieChecks || 0,
        full: globalThis.whimsyCookieFullScriptLoaded === true,
        injectionReadyState: globalThis.whimsyCookieInjectionReadyState,
        runner: globalThis.whimsyCookieRunnerState,
        prehideBeforeFull: globalThis.whimsyPrehideBeforeFull === true,
        choice: document.body?.dataset.choice || null,
        prehidden: document.body?.dataset.prehidden,
      });
    });
    browser.runtime.sendMessage({ type: "probeReady" });
  };
  files["test-background.js"] = `
    import { bootstrapPlan, DYNAMIC_SIGNALS } from "./bootstrap-rules.mjs";
    import AutoConsent, { filterCompactRules } from "./autoconsent/autoconsent.mjs";
    const pages = new Map();
    const waiting = new Map();
    const loads = new Map();
    browser.runtime.onMessage.addListener((message, sender) => {
      if (message.type === "whimsyCookieLoad") {
        loads.set(sender.url, (loads.get(sender.url) || 0) + 1);
      }
      if (message.type === "probeReady") {
        const page = { tabId: sender.tab.id, documentId: sender.documentId };
        pages.set(sender.url, page);
        waiting.get(sender.url)?.(page);
        waiting.delete(sender.url);
      }
    });
    browser.test.onMessage.addListener(async (command, url) => {
      if (command === "plans") {
        const dynamic = { rules: [] };
        AutoConsent.prototype.addDynamicRules.call(dynamic);
        const rules = await (await fetch(browser.runtime.getURL("autoconsent/compact-rules.json"))).json();
        const plan = bootstrapPlan(filterCompactRules(rules, { url, mainFrame: true }), url, true);
        browser.test.sendMessage("plans", {
          dynamic: dynamic.rules.map(cmp => cmp.name).sort(),
          signals: Object.keys(DYNAMIC_SIGNALS).sort(), eager: plan.eager, apis: plan.apis,
          empty: bootstrapPlan({ v: 1, s: [], r: [] }, url, false),
          sourcepoint: bootstrapPlan(filterCompactRules(rules,
            { url: "https://example.org/index.html?message_id=test", mainFrame: false }),
            "https://example.org/index.html?message_id=test", false),
        });
        return;
      }
      const page = pages.get(url) || await new Promise(resolve => waiting.set(url, resolve));
      if (command === "shortWindow") {
        await browser.tabs.sendMessage(page.tabId,
          { type: "testWatchTiming", checks: [100, 200, 300], end: 800 },
          { documentId: page.documentId });
        browser.test.sendMessage("shortWindow");
        return;
      }
      const state = await browser.tabs.sendMessage(page.tabId, { type: "snapshot" },
        { documentId: page.documentId });
      browser.test.sendMessage("snapshot", { ...state, loads: loads.get(url) || 0 });
    });
  `;
  await SpecialPowers.pushPrefEnv({ set: [[WhimsyCookieBanners.PREF, false]] });
  await WhimsyCookieBanners.sync();
  const extension = ExtensionTestUtils.loadExtension({ manifest, files });
  const base = "https://example.com/browser/zen/whimsy/tests/";
  const probe = encodeURIComponent(Services.uuid.generateUUID().toString());
  const snapshot = async url => {
    extension.sendMessage("snapshot", url);
    const state = await extension.awaitMessage("snapshot");
    is(state.url, url, "The probe answered for this document");
    return state;
  };
  const waitForSnapshotChoice = async (url, message, choice = "reject") => {
    let state;
    try {
      // 500 ms bootstrap throttle + up to 500 ms idle scheduling + 1 s eval
      // response deadlines in the first findCmp pass. This fixture's Reject
      // button already exists, so its 10 s waitForElement limit is not spent.
      // Keep the 5 s condition deadline; no load event/retry wait is needed.
      await TestUtils.waitForCondition(async () => (state = await snapshot(url)).choice === choice,
        message, 100, 50);
    } catch (error) {
      throw new Error(`${error}; snapshot=${JSON.stringify(state)}`);
    }
    return state;
  };
  try {
    await extension.startup();
    extension.sendMessage("plans", `${base}cookie_banner_none.html`);
    const plans = await extension.awaitMessage("plans");
    Assert.deepEqual(plans.dynamic, plans.signals, "Every dynamic CMP has an audited lazy signal");
    ok(!plans.eager, "Ordinary pages do not need an unconditional load");
    // 18.23.0 removed gdpr-legal-cookie, including its GDPR_LC API path;
    // Conversant also left addDynamicRules and the audited signal map.
    Assert.deepEqual(plans.apis.sort(), ["Cookiebot", "__cmp"].sort(),
      "API-only detection paths also have lazy signals");
    ok(!plans.empty.eager, "An empty declarative ruleset still waits for dynamic signals");
    ok(plans.empty.selectors.includes("#sp_privacy_manager_container"),
      "Dynamic frame detectors survive an empty declarative ruleset");
    ok(plans.sourcepoint.eager, "A Sourcepoint URL loads even without matching declarative rules");

    const empty = `${base}cookie_banner_none.html?probe=${probe}`;
    await BrowserTestUtils.withNewTab(empty, async browser => {
      let state;
      await TestUtils.waitForCondition(async () => (state = await snapshot(empty)).checks > 0,
        "The initial DOM check completed");
      ok(!state.full, "A page without a CMP never loaded the full script");
      is(state.loads, 0, "It did not even request a full injection");
      const before = state.checks;
      await SpecialPowers.spawn(browser, [], () => {
        content.document.querySelector("main").append(content.document.createElement("p"));
        content.document.body.classList.add("ordinary-update");
      });
      await TestUtils.waitForCondition(async () => (state = await snapshot(empty)).checks > before,
        "Mutation detection completed on the ordinary page");
      ok(!state.full, "DOM changes without CMP signals still leave the full script unloaded");
      is(state.loads, 0, "Mutation checks did not request an injection");

      // A late CMP must still load, even in a different site's frame. The
      // Truecaller rule is explicitly frame-only in the shipped compact rules.
      const frame = `https://example.org/browser/zen/whimsy/tests/cookie_banner_frame.html?probe=${probe}`;
      await SpecialPowers.spawn(browser, [frame], url => {
        const child = content.document.createElement("iframe");
        child.src = url;
        content.document.body.append(child);
      });
      state = await waitForSnapshotChoice(frame,
        "A known CMP in a cross-origin iframe was rejected");
      ok(state.full, "Only the CMP frame loaded Autoconsent");
      is(state.loads, 1, "The frame loaded exactly once");
      ok(!(await snapshot(empty)).full, "The ordinary parent still did not load Autoconsent");
    });

    const expired = `${base}cookie_banner_none.html?probe=${probe}-expired`;
    await BrowserTestUtils.withNewTab(expired, async browser => {
      await TestUtils.waitForCondition(async () => (await snapshot(expired)).active === true,
        "The ordinary page has an active bootstrap watch");
      extension.sendMessage("shortWindow", expired);
      await extension.awaitMessage("shortWindow");
      let state;
      await TestUtils.waitForCondition(async () => (state = await snapshot(expired)).active === false,
        "The test-only post-load window ended");
      is(state.pendingTimers, 0, "The CMP-free bootstrap has no pending timers after expiry");
      ok(!state.observing, "The childList observer is disconnected after expiry");
      ok(!state.full, "Expiry leaves the full script unloaded");
      const before = state.checks;
      await SpecialPowers.spawn(browser, [], () => {
        content.document.body.append("This site uses cookies");
        content.dispatchEvent(new content.Event("DOMContentLoaded"));
        content.dispatchEvent(new content.Event("load"));
      });
      state = await snapshot(expired);
      is(state.checks, before, "Post-window mutations and lifecycle events do not check");
      is(state.pendingTimers, 0, "Post-window activity cannot schedule work");
      is(state.loads, 0, "The expired ordinary page never requested the heavy scripts");
    });

    const known = `${PAGE}?probe=${probe}`;
    await BrowserTestUtils.withNewTab(known, async () => {
      let state;
      state = await waitForSnapshotChoice(known,
        "Lazy loading still rejects the known WordPress CMP");
      ok(state.full, "The full script itself set its execution marker");
      ok(state.prehideBeforeFull, "Prehide was installed before the full script ran");
      is(state.prehidden, "true", "The banner stayed prehidden through rejection");
      is(state.loads, 1, "Concurrent signals did not duplicate the injection");
    });

    // Most pages only mention cookies. They get the small fallback for unknown
    // notices, and the rule runner only once something it knows turns up.
    const mention = `${base}cookie_banner_none.html?probe=${probe}-mention`;
    await BrowserTestUtils.withNewTab(mention, async browser => {
      await SpecialPowers.spawn(browser, [], () => {
        const doc = content.document;
        const notice = doc.createElement("div");
        notice.style = "position: fixed; bottom: 0; left: 0; width: 300px; height: 80px";
        notice.innerHTML = "This site uses cookies. <button>Accept</button><button>Dismiss</button>";
        notice.lastChild.addEventListener("click", () => {
          doc.body.dataset.choice = "dismissed";
          notice.remove();
        });
        doc.body.append(notice);
      });
      let state = await waitForSnapshotChoice(mention, "The fallback dismissed the unknown notice", "dismissed");
      ok(!state.full, "Mentioning cookies did not load Autoconsent");
      is(state.loads, 1, "Only the fallback was requested");
      ok(state.active, "The page is still watched for a known CMP");
      await SpecialPowers.spawn(browser, [], () => {
        const doc = content.document;
        // Nothing is added: an element already there becomes the notice.
        const banner = doc.body.appendChild(doc.createElement("div"));
        banner.innerHTML = '<span id="cn-notice-buttons"><button id="cn-refuse-cookie">Reject</button></span>';
        banner.querySelector("#cn-refuse-cookie").addEventListener("click", () => {
          doc.body.dataset.choice = "reject";
          banner.remove();
        });
        content.setTimeout(() => {
          banner.id = "cookie-notice";
          banner.className = "cookie-notice-visible";
        }, 1000);
      });
      state = await waitForSnapshotChoice(mention, "A known CMP that turns up later is still rejected");
      ok(state.full, "The known CMP brought in Autoconsent");
      is(state.loads, 2, "Nothing was injected twice");
    });

    const late = `${base}cookie_banner_none.html?probe=${probe}-late`;
    await BrowserTestUtils.withNewTab(late, async browser => {
      let state;
      await TestUtils.waitForCondition(async () => (state = await snapshot(late)).checks > 0,
        "The late-banner document initially has no CMP");
      ok(!state.full, "The late-banner document starts without the full script");
      await SpecialPowers.spawn(browser, [], () => {
        const doc = content.document;
        const banner = doc.createElement("div");
        banner.id = "cookie-notice";
        banner.className = "cookie-notice-visible";
        banner.innerHTML = '<span id="cn-notice-buttons"><button id="cn-accept-cookie">Accept</button><button id="cn-refuse-cookie">Reject</button></span>';
        banner.querySelector("#cn-refuse-cookie").addEventListener("click", () => {
          doc.body.dataset.choice = "reject";
          banner.remove();
        });
        doc.body.append(banner);
      });
      state = await waitForSnapshotChoice(late,
        "Mutation detection loads and rejects a late known CMP without notice text");
      is(state.injectionReadyState, "complete", "Autoconsent starts after the load event has fired");
      ok(state.full, "The late selector match loaded the full script");
      is(state.loads, 1, "The late CMP was injected exactly once");
    });
  } finally {
    await extension.unload();
    await SpecialPowers.popPrefEnv();
    await WhimsyCookieBanners.sync();
  }
});
