/* Any copyright is dedicated to the Public Domain.
   https://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

// W33: an installed Chromium engine stays offered when its runtime isn't
// available. nsWhimsyChromium only reports available once CEF can load the
// verified engine, so an installed engine whose start failed (macOS
// quarantine once blocked its framework) or that no ensureReady has handed
// to the runtime yet vanished from the puzzle panel's Engine control, and
// ensureReady, which repairs it, never ran. Picking Chromium goes through
// WhimsyChromiumPrompts.ensureEngine (ensureReady, then the download that
// replaces a damaged engine). No CEF here: a stand-in service plays the
// runtime.

const { WhimsyWebKit } = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsyWebKit.sys.mjs");
const { WhimsyChromiumSpike } = ChromeUtils.importESModule(
  "resource:///modules/whimsy/WhimsyChromiumSpike.sys.mjs"
);
const { WhimsyChromiumPrompts } = ChromeUtils.importESModule(
  "resource:///modules/whimsy/WhimsyChromiumPrompts.sys.mjs"
);
const { WhimsyChromiumEngine } = ChromeUtils.importESModule(
  "resource:///modules/whimsy/WhimsyChromiumEngine.sys.mjs"
);
const { HttpServer } = ChromeUtils.importESModule("resource://testing-common/httpd.sys.mjs");

const RULE_PREFS = ["whimsy.webkit.sites", "whimsy.chromium.sites"];

let gServer;
let gURL;
const gOriginals = [];

function stub(object, name, value) {
  const had = Object.prototype.hasOwnProperty.call(object, name);
  gOriginals.push({ object, name, had, original: object[name] });
  object[name] = value;
}

// The runtime: CEF's state ("unloaded" before anything starts it, "failed"
// once a start failed this session) and whether a tab can use it.
function fakeService(state) {
  const spike = { state, contextReady: () => false };
  return {
    available: () => false,
    QueryInterface: () => spike,
  };
}

// Records the recovery path: ensureReady's calls, the download question,
// what ensureEngine answered, and any switch to Chromium.
function recorder({ ready }) {
  const calls = [];
  const ensureEngine = WhimsyChromiumPrompts.ensureEngine;
  stub(WhimsyChromiumPrompts, "ensureEngine", async function (tab) {
    const result = await ensureEngine.call(this, tab);
    calls.push(`ensureEngine:${result}`);
    return result;
  });
  stub(WhimsyChromiumEngine, "ensureReady", async () => {
    calls.push("ensureReady");
    return ready;
  });
  stub(WhimsyChromiumPrompts, "_confirm", async (tab, bodyId) => {
    calls.push(`confirm:${bodyId}`);
    return false;
  });
  stub(WhimsyChromiumSpike, "switchTab", async (tab, engine) => {
    calls.push(`switchTab:${engine}`);
    return true;
  });
  return calls;
}

async function puzzleEngines() {
  const panel = await WhimsyWebKit.openExtensionsPanel(window);
  Assert.ok(panel && panel.state == "open", "The puzzle panel opened");
  const buttons = [
    ...panel.querySelectorAll("#whimsy-extensions-panel-engine-seg .whimsy-surface-segment"),
  ];
  return { panel, buttons, values: buttons.map(b => b.dataset.value) };
}

add_setup(async function () {
  gServer = new HttpServer();
  gServer.registerPathHandler("/page", (request, response) => {
    response.setHeader("Content-Type", "text/html");
    response.write("<!doctype html><title>Offer</title><p>Offer</p>");
  });
  gServer.start(-1);
  gURL = `http://127.0.0.1:${gServer.identity.primaryPort}/page`;
  await SpecialPowers.pushPrefEnv({ set: [["whimsy.feature.chromium-tabs", true]] });
  stub(WhimsyChromiumEngine, "isInstalled", async () => true);
  // Headless test runs stand in a window: the engine is offered only where
  // the download can ask first.
  stub(WhimsyChromiumSpike, "_headless", () => false);
  registerCleanupFunction(async () => {
    for (const { object, name, had, original } of gOriginals.reverse()) {
      if (had) {
        object[name] = original;
      } else {
        delete object[name];
      }
    }
    WhimsyChromiumSpike._service = undefined;
    WhimsyChromiumSpike._installed = null;
    for (const pref of RULE_PREFS) {
      Services.prefs.clearUserPref(pref);
    }
    await new Promise(resolve => gServer.stop(resolve));
  });
});

async function withState(state, ready, check) {
  WhimsyChromiumSpike._service = fakeService(state);
  WhimsyChromiumSpike._installed = null;
  await WhimsyChromiumSpike.checkInstalled();
  const calls = recorder({ ready });
  const tab = await BrowserTestUtils.openNewForegroundTab(gBrowser, gURL);
  try {
    Assert.ok(WhimsyChromiumSpike._installed, "the engine is installed");
    Assert.ok(WhimsyWebKit.chromiumOfferedForTab(tab), `Chromium is offered (CEF ${state})`);
    const { panel, buttons, values } = await puzzleEngines();
    Assert.ok(values.includes("chromium"), `The puzzle panel offers Chromium (CEF ${state})`);
    const chromium = buttons.find(b => b.dataset.value == "chromium");
    if (chromium) {
      chromium.click();
      await TestUtils.waitForCondition(
        () => calls.some(c => c.startsWith("ensureEngine:")),
        "Picking Chromium runs ensureEngine"
      );
      await check(calls, tab);
    }
    if (panel?.state == "open") {
      await WhimsyWebKit.hideExtensionsPanel(window);
    }
  } finally {
    BrowserTestUtils.removeTab(tab);
    for (const pref of RULE_PREFS) {
      Services.prefs.clearUserPref(pref);
    }
  }
}

// After a restart: the engine is installed but no ensureReady has handed it
// to the runtime, so it isn't available yet. Picking Chromium verifies it
// (ensureReady clears quarantine) and then switches.
add_task(async function test_installed_not_yet_loaded() {
  await withState("unloaded", { ok: true }, async calls => {
    await TestUtils.waitForCondition(() => calls.includes("switchTab:chromium"), "The tab switches");
    Assert.deepEqual(
      calls,
      ["ensureReady", "ensureEngine:true", "switchTab:chromium"],
      "ensureReady first, then the switch"
    );
  });
});

// A damaged engine: picking Chromium offers the download that replaces it.
add_task(async function test_installed_damaged() {
  await withState("unloaded", { ok: false, reason: "damaged" }, async (calls, tab) => {
    Assert.deepEqual(
      calls,
      ["ensureReady", "confirm:whimsy-chromium-download-body", "ensureEngine:false"],
      "ensureReady, then the download question"
    );
    Assert.equal(WhimsyWebKit.engineOf(tab), "firefox", "Cancel leaves the tab in Firefox");
  });
});

// CEF's start failed this session: it can't load again until a restart, so
// picking Chromium runs ensureReady and changes nothing (no switch, no rule).
add_task(async function test_installed_start_failed() {
  await withState("failed", { ok: true }, async (calls, tab) => {
    await TestUtils.waitForTick();
    Assert.deepEqual(calls, ["ensureReady", "ensureEngine:false"], "ensureReady ran and nothing switched");
    Assert.equal(WhimsyWebKit.engineOf(tab), "firefox", "The tab stays in Firefox");
    Assert.equal(WhimsyWebKit.siteEngine("127.0.0.1"), null, "No site rule");
  });
});
