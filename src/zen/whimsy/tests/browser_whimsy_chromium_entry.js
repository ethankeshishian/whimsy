/* Any copyright is dedicated to the Public Domain.
   https://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

// W32 Chromium entry points (owner-approved sign-off, 2026-11-26):
// - U1-U4: ⌘K's Chromium rows ("Open in Chromium", "Always Open {host} in
//   Chromium" / "Stop Opening {host} in Chromium"), after WebKit's, in the
//   order the sign-off gives for each engine; on a WebKit site "Always Open
//   in Chromium" swaps the rule. U5: cmd_whimsyOpenInChromium has no key.
// - U6, U7: one #whimsy-engine-pill (WebKit or Chromium, none in Firefox),
//   with Chromium's aperture.
// - U8, U10, U11, U13: the Engine control's third segment, "Always use for
//   this site" following the engine picked, and Chromium's note, in the
//   site panel and the puzzle panel. U19/U20: Cancel on the download leaves
//   the tab where it was.
// - U21, U23: Settings › Tab Management › Engines for Sites (change and
//   remove a site's engine) and Remove Chromium. U22: the feature switch.

const { WhimsyWebKit } = ChromeUtils.importESModule(
  "resource:///modules/whimsy/WhimsyWebKit.sys.mjs"
);
const { WhimsyEngineTabs } = ChromeUtils.importESModule(
  "resource:///modules/whimsy/WhimsyEngineTabs.sys.mjs"
);
const { WhimsyChromiumSpike } = ChromeUtils.importESModule(
  "resource:///modules/whimsy/WhimsyChromiumSpike.sys.mjs"
);
const { WhimsyChromiumPrompts } = ChromeUtils.importESModule(
  "resource:///modules/whimsy/WhimsyChromiumPrompts.sys.mjs"
);
const { WhimsyChromiumEngine } = ChromeUtils.importESModule(
  "resource:///modules/whimsy/WhimsyChromiumEngine.sys.mjs"
);
const { WhimsyVerbs } = ChromeUtils.importESModule(
  "resource:///modules/whimsy/WhimsyVerbs.sys.mjs"
);
const { WhimsySiteSettings } = ChromeUtils.importESModule(
  "resource:///modules/whimsy/WhimsySiteSettings.sys.mjs"
);

requestLongerTimeout(4);

const HOST = "127.0.0.1";
const RULE_PREFS = ["whimsy.webkit.sites", "whimsy.chromium.sites"];

function startLocalServer() {
  const srv = Cc["@mozilla.org/network/server-socket;1"].createInstance(
    Ci.nsIServerSocket
  );
  srv.init(-1, true, -1);
  const port = srv.port;
  const connections = [];
  srv.asyncListen({
    onSocketAccepted(_socket, transport) {
      connections.push(transport);
      const input = transport
        .openInputStream(0, 0, 0)
        .QueryInterface(Ci.nsIAsyncInputStream);
      const output = transport.openOutputStream(0, 0, 0);
      const scriptable = Cc[
        "@mozilla.org/scriptableinputstream;1"
      ].createInstance(Ci.nsIScriptableInputStream);
      scriptable.init(input);
      let request = "";
      const read = () =>
        input.asyncWait(
          {
            onInputStreamReady() {
              try {
                const avail = scriptable.available();
                if (avail > 0) {
                  request += scriptable.read(avail);
                }
              } catch {
                return;
              }
              if (!request.includes("\r\n\r\n")) {
                read();
                return;
              }
              const body =
                `<!doctype html><html><head><meta charset="utf-8"><title>Entry One</title></head>` +
                `<body><h1>Entry One</h1></body></html>`;
              const head =
                `HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\n` +
                `Cache-Control: no-store\r\nContent-Length: ${body.length}\r\n` +
                `Connection: close\r\n\r\n`;
              const finish = rest => {
                try {
                  output.write(rest, rest.length);
                  output.close();
                  input.close();
                } catch {}
              };
              try {
                output.write(head, head.length);
              } catch {
                return;
              }
              if (request.startsWith("GET /slow ")) {
                // The page commits, then keeps loading for a while.
                const cut = body.indexOf("<body>");
                try {
                  output.write(body.slice(0, cut), cut);
                } catch {}
                // eslint-disable-next-line mozilla/no-arbitrary-setTimeout
                setTimeout(() => finish(body.slice(cut)), 1500);
                return;
              }
              finish(body);
            },
          },
          0,
          0,
          Services.tm.mainThread
        );
      read();
    },
    onStopListening() {},
  });
  return {
    url: (path = "/one") => `http://${HOST}:${port}${path}`,
    close() {
      for (const t of connections) {
        try {
          t.close(Cr.NS_OK);
        } catch {}
      }
      try {
        srv.close();
      } catch {}
    },
  };
}

let gServer = null;

function requireChromium() {
  const service = WhimsyChromiumSpike.spike;
  if (!service) {
    Assert.ok(false, "the Chromium engine service is in this build");
    return false;
  }
  const init = JSON.parse(service.initializeForTesting());
  Assert.equal(init.state, "ready", `CEF started (${init.error || ""})`);
  if (init.state != "ready") {
    return false;
  }
  if (!gServer) {
    gServer = startLocalServer();
    registerCleanupFunction(() => gServer.close());
  }
  return true;
}

// Each stubbed method's own original, put back when the file ends, so a
// task that fails before its restore doesn't leave a stand-in for the
// files after it (a later stub would otherwise save the stand-in).
const gOriginals = [];
registerCleanupFunction(() => {
  for (const { object, name, had, original } of gOriginals.reverse()) {
    if (had) {
      object[name] = original;
    } else {
      delete object[name];
    }
  }
});

// Swaps in a stand-in for a module method until the task ends.
function stub(object, name, value) {
  const had = Object.prototype.hasOwnProperty.call(object, name);
  const original = object[name];
  if (!gOriginals.some(o => o.object == object && o.name == name)) {
    gOriginals.push({ object, name, had, original });
  }
  object[name] = value;
  return () => {
    if (had) {
      object[name] = original;
    } else {
      delete object[name];
    }
  };
}

function clearRules() {
  for (const pref of RULE_PREFS) {
    Services.prefs.clearUserPref(pref);
  }
}

// The engine download's prompt answered yes (the engine is already here in
// a test build); every task puts it back.
function acceptDownload() {
  return stub(WhimsyChromiumPrompts, "ensureEngine", async () => true);
}

async function openFirefoxTab() {
  const tab = await BrowserTestUtils.openNewForegroundTab(gBrowser, gServer.url());
  Assert.equal(WhimsyWebKit.engineOf(tab), "firefox", "The tab starts in Firefox");
  return tab;
}

function chromiumLoaded(tab) {
  const state = WhimsyEngineTabs.stateOf(tab);
  return state?.engine == "chromium" && state.title == "Entry One" && !state.loading;
}

async function waitForEngine(tab, engine, path = "/one") {
  try {
    await TestUtils.waitForCondition(
      () =>
        engine == "chromium"
          ? chromiumLoaded(tab)
          : WhimsyWebKit.engineOf(tab) == engine &&
            (engine != "firefox" || tab.linkedBrowser.currentURI?.spec == gServer.url(path)),
      `The tab is in ${engine}`
    );
  } catch (e) {
    const state = WhimsyEngineTabs.stateOf(tab);
    info(
      `waitForEngine(${engine}) gave up: engineOf=${WhimsyWebKit.engineOf(tab)} ` +
        `currentURI=${tab.linkedBrowser.currentURI?.spec} ` +
        `gecko=${tab.linkedBrowser.browsingContext?.currentURI?.spec} ` +
        `loading=${tab.linkedBrowser.webProgress?.isLoadingDocument} ` +
        `override=${tab._whimsyWebKitOverride} rule=${WhimsyWebKit.siteEngine(HOST)} ` +
        `state=${state ? JSON.stringify({ engine: state.engine, url: state.url, title: state.title, loading: state.loading, parking: state.parkingGecko }) : null}`
    );
    throw e;
  }
}

// ⌘K's engine rows (WebKit's and Chromium's) for the selected tab, in order.
async function engineRows() {
  const subject = await WhimsyVerbs.subjectFor(window);
  return WhimsyVerbs.verbsFor(window, subject)
    .filter(v => /^(webkit|chromium):/.test(v.id))
    .map(v => WhimsyVerbs.labelFor(v, subject, window));
}

async function removeTab(tab) {
  if (tab?.isConnected) {
    BrowserTestUtils.removeTab(tab);
  }
}

// U1-U4: the rows and their order for each engine, and the rule swap.
add_task(async function test_cmdk_rows_per_engine() {
  if (!requireChromium()) {
    return;
  }
  clearRules();
  const restore = acceptDownload();
  const tab = await openFirefoxTab();
  const webkit = WhimsyWebKit.availableForTab(tab);

  Assert.deepEqual(
    await engineRows(),
    [
      ...(webkit ? ["Open in WebKit", `Always Open ${HOST} in WebKit`] : []),
      "Open in Chromium",
      `Always Open ${HOST} in Chromium`,
    ],
    "A Firefox tab: WebKit's rows, then Chromium's"
  );

  if (webkit) {
    await WhimsyWebKit.setAlwaysUseForTab(tab, true, "webkit");
    await TestUtils.waitForCondition(() => WhimsyWebKit.isWebKitTab(tab), "The tab is in WebKit");
    Assert.deepEqual(
      await engineRows(),
      [
        "Open in Firefox",
        `Stop Opening ${HOST} in WebKit`,
        "Open in Chromium",
        `Always Open ${HOST} in Chromium`,
      ],
      "A WebKit tab: Open in Firefox, Stop Opening in WebKit, then Chromium's"
    );

    // On a WebKit site, Always Open in Chromium swaps the rule.
    const subject = await WhimsyVerbs.subjectFor(window);
    await WhimsyVerbs.runVerb(window, "chromium:toggle-site", subject);
    await waitForEngine(tab, "chromium");
    Assert.equal(WhimsyWebKit.siteEngine(HOST), "chromium", "The site's rule is Chromium's now");
    Assert.ok(!WhimsyWebKit.isSiteIn(HOST, 0, "webkit"), "WebKit's rule for the site went");
  } else {
    const subject = await WhimsyVerbs.subjectFor(window);
    await WhimsyVerbs.runVerb(window, "chromium:toggle-site", subject);
    await waitForEngine(tab, "chromium");
    Assert.equal(WhimsyWebKit.siteEngine(HOST), "chromium", "Always Open in Chromium adds the rule");
  }

  Assert.deepEqual(
    await engineRows(),
    [
      ...(webkit ? ["Open in WebKit", `Always Open ${HOST} in WebKit`] : []),
      "Open in Firefox",
      `Stop Opening ${HOST} in Chromium`,
    ],
    "A Chromium tab: WebKit's rows, then Open in Firefox and Stop Opening in Chromium"
  );

  // U5: Open in Firefox works in a Chromium tab, and Open in Chromium has
  // no shortcut.
  const toFirefox = document.getElementById("cmd_whimsyOpenInFirefox");
  Assert.ok(toFirefox, "Open in Firefox is a command");
  toFirefox.doCommand();
  await waitForEngine(tab, "firefox");
  Assert.equal(WhimsyWebKit.siteEngine(HOST), "chromium", "Open in Firefox keeps the site's rule");

  Assert.ok(document.getElementById("cmd_whimsyOpenInChromium"), "Open in Chromium is a command");
  const key = document.querySelector('key[command="cmd_whimsyOpenInChromium"]');
  Assert.ok(
    !key?.getAttribute("key") && !key?.getAttribute("keycode"),
    "Open in Chromium has no shortcut"
  );
  document.getElementById("cmd_whimsyOpenInChromium").doCommand();
  await waitForEngine(tab, "chromium");

  // Stop Opening in Chromium: the rule goes and the tab moves to Firefox.
  const subject = await WhimsyVerbs.subjectFor(window);
  await WhimsyVerbs.runVerb(window, "chromium:toggle-site", subject);
  await waitForEngine(tab, "firefox");
  Assert.equal(WhimsyWebKit.siteEngine(HOST), null, "Stop Opening in Chromium removes the rule");

  // U22: the feature switch takes every entry point away.
  await SpecialPowers.pushPrefEnv({ set: [["whimsy.feature.chromium-tabs", false]] });
  Assert.ok(!WhimsyWebKit.chromiumOfferedForTab(tab), "Chromium isn't offered with the switch off");
  Assert.ok(
    !(await engineRows()).some(label => label.includes("Chromium")),
    "⌘K has no Chromium rows with the switch off"
  );
  await SpecialPowers.popPrefEnv();

  await removeTab(tab);
  clearRules();
  restore();
});

// Open in Firefox while the Chromium tab's Gecko <browser> is still on its
// way to about:blank: the page loads in Firefox, not the blank page.
add_task(async function test_firefox_while_gecko_parks() {
  if (!requireChromium()) {
    return;
  }
  clearRules();
  const restore = acceptDownload();
  const tab = await openFirefoxTab();
  let toFirefox = null;
  const realPark = WhimsyEngineTabs._parkGecko;
  const restorePark = stub(WhimsyEngineTabs, "_parkGecko", function (t, state) {
    realPark.call(this, t, state);
    if (t == tab && state.parkingGecko && !toFirefox) {
      toFirefox = new Promise(resolve =>
        // eslint-disable-next-line mozilla/no-arbitrary-setTimeout
        setTimeout(() => resolve(WhimsyWebKit.setTabEngine(tab, "firefox")), 0)
      );
    }
  });
  try {
    await WhimsyWebKit.setTabEngine(tab, "chromium");
    await TestUtils.waitForCondition(() => toFirefox, "Gecko started parking");
    Assert.ok(await toFirefox, "Open in Firefox went ahead");
    await waitForEngine(tab, "firefox");
  } finally {
    restorePark();
    await removeTab(tab);
    clearRules();
    restore();
  }
});

// Open in Firefox loads the page in Gecko only once the park is done, so
// the two top-level loads never overlap.
add_task(async function test_firefox_load_waits_for_the_park() {
  if (!requireChromium()) {
    return;
  }
  clearRules();
  const restore = acceptDownload();
  const tab = await openFirefoxTab();
  try {
    await WhimsyWebKit.setTabEngine(tab, "chromium");
    await waitForEngine(tab, "chromium");
    const state = WhimsyEngineTabs.stateOf(tab);
    await TestUtils.waitForCondition(() => !state.parkingGecko, "Gecko parked");
    // A park still on its way.
    state.parkingGecko = true;
    let done = false;
    const toFirefox = WhimsyWebKit.setTabEngine(tab, "firefox").then(ok => {
      done = true;
      return ok;
    });
    for (let i = 0; i < 5; i++) {
      await TestUtils.waitForTick();
    }
    Assert.ok(!done, "Open in Firefox waits for the park");
    Assert.equal(WhimsyWebKit.engineOf(tab), "chromium", "The tab stays in Chromium meanwhile");
    WhimsyEngineTabs._parked(state);
    Assert.ok(await toFirefox, "Open in Firefox went ahead once Gecko parked");
    await waitForEngine(tab, "firefox");
  } finally {
    await removeTab(tab);
    clearRules();
    restore();
  }
});

// Open in Firefox while the parked Gecko page's about:blank load is still
// held up behind a busy content process (a slow page script; the verify
// saw autoconsent's run past the slow-script limit): the page loads in
// Firefox, not the blank page the park lands on afterwards.
add_task(async function test_firefox_while_content_is_busy_parking() {
  if (!requireChromium()) {
    return;
  }
  clearRules();
  const restore = acceptDownload();
  const tab = await openFirefoxTab();
  // Keeps the page's content process busy, so the park's about:blank
  // waits behind it.
  const busy = SpecialPowers.spawn(tab.linkedBrowser, [], () => {
    const end = Date.now() + 2500;
    while (Date.now() < end) {
      // Busy on purpose.
    }
  }).catch(() => {});
  try {
    await WhimsyWebKit.setTabEngine(tab, "chromium");
    await waitForEngine(tab, "chromium");
    Assert.ok(await WhimsyWebKit.setTabEngine(tab, "firefox"), "Open in Firefox went ahead");
    await waitForEngine(tab, "firefox");
    await busy;
    await TestUtils.waitForTick();
    Assert.equal(
      tab.linkedBrowser.currentURI?.spec,
      gServer.url(),
      "The page stays in Firefox once the park settles"
    );
  } finally {
    await busy;
    await removeTab(tab);
    clearRules();
    restore();
  }
});

// The page's own script hogs its content process (like a cookie-banner
// script on a heavy page): the park's navigation has to cancel it.
add_task(async function test_firefox_while_page_script_is_busy_parking() {
  if (!requireChromium()) {
    return;
  }
  clearRules();
  const restore = acceptDownload();
  const tab = await openFirefoxTab();
  try {
    for (const delay of [0, 200]) {
      await SpecialPowers.spawn(tab.linkedBrowser, [], () => {
        content.wrappedJSObject.eval(
          "setTimeout(() => { const end = Date.now() + 3000; while (Date.now() < end) {} }, 0)"
        );
      });
      await TestUtils.waitForTick();
      await WhimsyWebKit.setTabEngine(tab, "chromium");
      await waitForEngine(tab, "chromium");
      // eslint-disable-next-line mozilla/no-arbitrary-setTimeout
      await new Promise(r => setTimeout(r, delay));
      await WhimsyWebKit.setTabEngine(tab, "firefox");
      await waitForEngine(tab, "firefox");
      // eslint-disable-next-line mozilla/no-arbitrary-setTimeout
      await new Promise(r => setTimeout(r, 1500));
      Assert.equal(
        tab.linkedBrowser.currentURI?.spec,
        gServer.url(),
        `Delay ${delay}: the page stays in Firefox`
      );
    }
  } finally {
    await removeTab(tab);
    clearRules();
    restore();
  }
});

// Open in Chromium while the Firefox page is still loading parks Gecko a
// beat later; Open in Firefox right after must still land on the page.
add_task(async function test_firefox_after_chromium_on_a_loading_page() {
  if (!requireChromium()) {
    return;
  }
  clearRules();
  const restore = acceptDownload();
  const tab = await BrowserTestUtils.openNewForegroundTab(gBrowser, gServer.url("/slow"));
  try {
    for (let round = 0; round < 2; round++) {
      await WhimsyWebKit.setTabEngine(tab, "chromium");
      await waitForEngine(tab, "chromium");
      // Firefox's load commits and keeps going: Chromium takes the tab
      // while it does.
      WhimsyWebKit.setTabEngine(tab, "firefox");
      await TestUtils.waitForCondition(
        () =>
          WhimsyWebKit.engineOf(tab) == "firefox" &&
          tab.linkedBrowser.currentURI?.spec == gServer.url("/slow"),
        "Firefox committed the page"
      );
      if (round > 0) {
        // The page's own script hogs its process too.
        await SpecialPowers.spawn(tab.linkedBrowser, [], () => {
          content.wrappedJSObject.eval(
            "setTimeout(() => { const end = Date.now() + 3000; while (Date.now() < end) {} }, 0)"
          );
        });
      }
      await WhimsyWebKit.setTabEngine(tab, "chromium");
      await waitForEngine(tab, "chromium");
      await WhimsyWebKit.setTabEngine(tab, "firefox");
      await waitForEngine(tab, "firefox", "/slow");
      await BrowserTestUtils.browserLoaded(tab.linkedBrowser, false, null, true).catch(() => {});
      Assert.equal(
        tab.linkedBrowser.currentURI?.spec,
        gServer.url("/slow"),
        `Round ${round}: the page stays in Firefox`
      );
    }
  } finally {
    await removeTab(tab);
    clearRules();
    restore();
  }
});

// U6, U7: one pill, per engine.
add_task(async function test_engine_pill_per_engine() {
  if (!requireChromium()) {
    return;
  }
  clearRules();
  const restore = acceptDownload();
  const tab = await openFirefoxTab();
  const pill = document.getElementById("whimsy-engine-pill");
  Assert.ok(pill, "There's one engine pill");
  Assert.ok(!document.getElementById("whimsy-webkit-pill"), "WebKit's own pill is gone");
  Assert.ok(pill.hidden, "Firefox tabs show no pill");

  await WhimsyWebKit.setTabEngine(tab, "chromium");
  await waitForEngine(tab, "chromium");
  await TestUtils.waitForCondition(() => !pill.hidden, "The pill shows in a Chromium tab");
  Assert.equal(pill.getAttribute("engine"), "chromium", "The pill is Chromium's");
  Assert.equal(
    pill.querySelector(".whimsy-engine-pill-icon")?.getAttribute("whimsy-engine-icon"),
    "chromium",
    "The pill draws Chromium's aperture"
  );
  const label = pill.querySelector(".whimsy-engine-pill-label");
  await document.l10n.translateElements([label, pill]);
  Assert.equal(label.textContent.trim(), "Chromium", "The pill reads Chromium");
  Assert.equal(
    pill.getAttribute("tooltiptext"),
    "This tab is using Chromium. Click for Engine settings.",
    "The pill's tooltip names Chromium"
  );

  if (WhimsyWebKit.availableForTab(tab)) {
    await WhimsyWebKit.setTabEngine(tab, "webkit");
    await TestUtils.waitForCondition(
      () => WhimsyWebKit.isWebKitTab(tab) && pill.getAttribute("engine") == "webkit",
      "The same pill shows WebKit in a WebKit tab"
    );
    Assert.equal(
      pill.querySelector(".whimsy-engine-pill-icon")?.getAttribute("whimsy-engine-icon"),
      "webkit",
      "The pill draws WebKit's icon"
    );
    Assert.equal(pill.querySelectorAll(".whimsy-engine-pill-icon").length, 1, "The pill has one icon");
  }

  await WhimsyWebKit.setTabEngine(tab, "firefox");
  await waitForEngine(tab, "firefox");
  await TestUtils.waitForCondition(() => pill.hidden, "The pill hides in Firefox");
  await removeTab(tab);
  clearRules();
  restore();
});

function segmentOf(panel, prefix) {
  return [...panel.querySelectorAll(`#${prefix}-engine-seg .whimsy-surface-segment`)];
}

async function segmentLabels(buttons) {
  const labels = buttons.map(b => b.querySelector(".whimsy-surface-segment-label"));
  await document.l10n.translateElements(labels);
  return labels.map(l => l.textContent.trim());
}

function alwaysSwitch(panel, prefix) {
  return panel.querySelector(`#${prefix}-engine-always-switch`);
}

async function renderSitePanel() {
  WhimsySiteSettings.render(window);
  const panel = document.getElementById("zen-unified-site-data-panel");
  await TestUtils.waitForCondition(
    () => panel.querySelector("#whimsy-site-settings-engine-seg"),
    "The site panel has its Engine rows"
  );
  return panel;
}

// U8-U13, U19/U20: the three-way control and the always switch.
add_task(async function test_engine_control_and_always_switch() {
  if (!requireChromium()) {
    return;
  }
  clearRules();
  let restore = acceptDownload();
  const tab = await openFirefoxTab();
  const webkit = WhimsyWebKit.availableForTab(tab);
  const engines = ["Firefox", ...(webkit ? ["WebKit"] : []), "Chromium"];

  await WhimsySiteSettings.open(window);
  let panel = await renderSitePanel();
  const prefix = "whimsy-site-settings";
  Assert.deepEqual(
    await segmentLabels(segmentOf(panel, prefix)),
    engines,
    "The Engine control ends with Chromium"
  );

  // A Firefox tab whose site has no rule: on, and locked.
  let toggle = alwaysSwitch(panel, prefix);
  Assert.ok(toggle.checked && toggle.disabled, "With no rule, Firefox's switch is on and locked");
  const alwaysRow = panel.querySelector('[whimsy-site-setting="engine-always"]');
  await TestUtils.waitForCondition(
    () => alwaysRow.getAttribute("tooltiptext") == "Every other site uses Firefox.",
    "The locked switch says every other site uses Firefox"
  );

  // A Firefox tab whose site has a rule: off; turning it on clears it.
  WhimsyWebKit.addSite(HOST, 0, "chromium");
  panel = await renderSitePanel();
  toggle = alwaysSwitch(panel, prefix);
  Assert.ok(!toggle.checked && !toggle.disabled, "With a Chromium rule, Firefox's switch is off");
  toggle.click();
  await TestUtils.waitForCondition(() => WhimsyWebKit.siteEngine(HOST) == null, "Turning it on clears the rule");
  Assert.equal(WhimsyWebKit.engineOf(tab), "firefox", "The tab stays in Firefox");

  // U19/U20: Cancel on the download leaves the tab's engine.
  restore();
  restore = stub(WhimsyChromiumPrompts, "ensureEngine", async () => false);
  panel = await renderSitePanel();
  segmentOf(panel, prefix).find(b => b.dataset.value == "chromium").click();
  await TestUtils.waitForTick();
  await TestUtils.waitForCondition(
    () =>
      segmentOf(panel, prefix).find(b => b.dataset.value == "firefox")?.getAttribute("aria-checked") == "true",
    "Cancel puts the control back on Firefox"
  );
  Assert.equal(WhimsyWebKit.engineOf(tab), "firefox", "Cancel leaves the tab in Firefox");
  Assert.equal(WhimsyWebKit.siteEngine(HOST), null, "Cancel adds no rule");
  restore();
  restore = acceptDownload();

  // Pick Chromium: the tab moves, and the switch means "always Chromium".
  panel = await renderSitePanel();
  segmentOf(panel, prefix).find(b => b.dataset.value == "chromium").click();
  await waitForEngine(tab, "chromium");
  panel = await renderSitePanel();
  Assert.equal(
    segmentOf(panel, prefix).find(b => b.dataset.value == "chromium").getAttribute("aria-checked"),
    "true",
    "Chromium is picked"
  );
  toggle = alwaysSwitch(panel, prefix);
  Assert.ok(!toggle.checked && !toggle.disabled, "Chromium's switch starts off");
  const chromiumRow = panel.querySelector('[whimsy-site-setting="engine-always"]');
  await document.l10n.translateElements([chromiumRow]);
  Assert.equal(
    chromiumRow.getAttribute("tooltiptext"),
    "Open this site in Chromium whenever you visit it",
    "Chromium's switch has Chromium's tooltip"
  );
  const note = panel.querySelector(".whimsy-webkit-engine-note");
  await document.l10n.translateElements([note]);
  Assert.equal(
    note.textContent.trim(),
    "Some Whimsy features don’t work in Chromium tabs, like extensions, Dark Pages, and annotations.",
    "Chromium tabs show Chromium's note"
  );
  const protections = document.querySelector(".permission-popup-permission-item-site-protection");
  if (protections) {
    WhimsyWebKit.updateSitePanelProtections(window);
    Assert.ok(protections.hasAttribute("whimsy-chromium-off"), "Tracking protection is off in Chromium (U12)");
  }
  toggle.click();
  await TestUtils.waitForCondition(() => WhimsyWebKit.siteEngine(HOST) == "chromium", "Turning it on adds Chromium's rule");
  await WhimsySiteSettings.hidePanel(window);

  // U13: the puzzle panel has the same control.
  const extPanel = await WhimsyWebKit.openExtensionsPanel(window);
  Assert.ok(extPanel && extPanel.state == "open", "The puzzle panel opened");
  const extSeg = segmentOf(extPanel, "whimsy-extensions-panel");
  Assert.deepEqual(await segmentLabels(extSeg), engines, "The puzzle panel's control ends with Chromium");
  Assert.equal(
    extSeg.find(b => b.dataset.value == "chromium").getAttribute("aria-checked"),
    "true",
    "The puzzle panel shows Chromium picked"
  );
  const extToggle = alwaysSwitch(extPanel, "whimsy-extensions-panel");
  Assert.ok(extToggle.checked, "The puzzle panel's switch shows the rule");
  // Off in a Chromium tab: the rule goes and the tab moves to Firefox.
  extToggle.click();
  await waitForEngine(tab, "firefox");
  Assert.equal(WhimsyWebKit.siteEngine(HOST), null, "Turning it off removes the rule");
  await WhimsyWebKit.hideExtensionsPanel(window);

  await removeTab(tab);
  clearRules();
  restore();
});

// U23, U21: Settings › Tab Management › Engines for Sites, and Remove
// Chromium.
add_task(async function test_engine_sites_settings_and_remove_chromium() {
  if (!requireChromium()) {
    return;
  }
  clearRules();
  const restoreDownload = acceptDownload();
  let installed = true;
  let uninstalls = 0;
  const restoreInstalled = stub(WhimsyChromiumEngine, "isInstalled", async () => installed);
  const restoreUninstall = stub(WhimsyChromiumEngine, "uninstall", async () => {
    uninstalls++;
    installed = false;
  });
  WhimsyChromiumSpike._installed = null;
  WhimsyWebKit.addSite("webkit.example", 0, "webkit");
  WhimsyWebKit.addSite("chromium.example", 0, "chromium");

  // A Chromium tab, which Remove Chromium moves to Firefox.
  const tab = await openFirefoxTab();
  await WhimsyWebKit.setTabEngine(tab, "chromium");
  await waitForEngine(tab, "chromium");
  const settingsTab = await BrowserTestUtils.openNewForegroundTab(
    gBrowser,
    "about:preferences#zenTabManagement"
  );
  const doc = settingsTab.linkedBrowser.contentDocument;
  const rows = () => [...doc.querySelectorAll("#whimsyEngineSitesList .whimsy-engine-site-row")];
  await TestUtils.waitForCondition(() => rows().length == 2, "Both sites are listed");
  Assert.deepEqual(
    rows().map(r => [r.dataset.host, r.querySelector("menulist").value]),
    [
      ["webkit.example", "webkit"],
      ["chromium.example", "chromium"],
    ],
    "Each site shows its engine"
  );

  // Change a site's engine: one site, one engine.
  const menulist = rows()[0].querySelector("menulist");
  menulist.value = "chromium";
  menulist.dispatchEvent(new doc.defaultView.Event("command", { bubbles: true }));
  await TestUtils.waitForCondition(
    () => WhimsyWebKit.siteEngine("webkit.example") == "chromium",
    "The site's engine changed"
  );
  Assert.ok(!WhimsyWebKit.isSiteIn("webkit.example", 0, "webkit"), "It left WebKit's list");
  await TestUtils.waitForCondition(
    () => rows().find(r => r.dataset.host == "webkit.example")?.querySelector("menulist").value == "chromium",
    "The list shows the change"
  );

  // Remove both: the empty state shows.
  for (const host of ["webkit.example", "chromium.example"]) {
    const remove = rows().find(r => r.dataset.host == host).querySelector(".whimsy-engine-site-remove");
    await doc.l10n.translateElements([remove]);
    Assert.equal(remove.getAttribute("aria-label"), `Remove ${host}`, "The remove button names the site");
    remove.click();
    await TestUtils.waitForCondition(() => !rows().some(r => r.dataset.host == host), `${host} is gone`);
  }
  Assert.equal(WhimsyWebKit.listSiteRules().length, 0, "No rules are left");
  Assert.ok(doc.getElementById("whimsyEngineSitesList").hidden, "The empty list hides");
  Assert.ok(!doc.getElementById("whimsyEngineSitesEmpty").hidden, "The empty state shows");

  // Remove Chromium: only while it's downloaded; its tabs move to Firefox.
  const removeRow = doc.getElementById("whimsyChromiumRemoveRow");
  await TestUtils.waitForCondition(() => !removeRow.hidden, "Remove Chromium shows while it's downloaded");
  doc.getElementById("whimsyChromiumRemove").click();
  await TestUtils.waitForCondition(() => uninstalls == 1, "Remove Chromium removes the engine");
  await TestUtils.waitForCondition(() => removeRow.hidden, "Remove Chromium hides once it's gone");
  await waitForEngine(tab, "firefox");

  await removeTab(settingsTab);
  await removeTab(tab);
  restoreUninstall();
  restoreInstalled();
  restoreDownload();
  WhimsyChromiumSpike._installed = null;
  Services.prefs.clearUserPref("whimsy.chromium.remove-pending");
  clearRules();
});

// U11: the site panel of a Chromium tab, for the owner's look before ship.
add_task(async function screenshots_chromium_engine_panel() {
  if (!requireChromium()) {
    return;
  }
  clearRules();
  const restore = acceptDownload();
  const tab = await openFirefoxTab();
  await WhimsyWebKit.setTabEngine(tab, "chromium");
  await waitForEngine(tab, "chromium");
  await whimsyBothSchemes("w32-chromium-engine-panel", async () => {
    gNavToolbox.setAttribute("zen-has-implicit-hover", "true");
    const panel = document.getElementById("zen-unified-site-data-panel");
    const shown = BrowserTestUtils.waitForEvent(panel, "popupshown");
    WhimsySiteSettings.open(window);
    await shown;
    await renderSitePanel();
    const note = panel.querySelector(".whimsy-webkit-engine-note");
    await TestUtils.waitForCondition(
      () => note?.textContent.includes("Chromium tabs"),
      "The panel shows Chromium's note"
    );
    await document.l10n.translateFragment(panel);
    const undo = whimsyStandInPopups();
    return async () => {
      undo();
      await WhimsySiteSettings.hidePanel(window);
      gNavToolbox.removeAttribute("zen-has-implicit-hover");
    };
  });
  await removeTab(tab);
  restore();
  clearRules();
});
