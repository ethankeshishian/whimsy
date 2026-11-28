/* Any copyright is dedicated to the Public Domain.
   https://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

// W32 perf (P10, plan §4.8): resting the pointer on a link on an https page
// opens the connection to its host through Firefox's own speculative
// connect (WhimsyWarm.sys.mjs, from WhimsyPeopleChild), and never a load.
// Passing over a link, private windows, and the prefs that turn
// speculative work off all leave the host untouched.
//
// Necko reports each speculative connection on "speculative-connect-request"
// (with network.http.debug-observations) by its connection key, which holds
// host:port. The links point at local servers: the test proxy sends
// 127.0.0.1 direct, and Necko skips speculative connects through a proxy.

const { HttpServer } = ChromeUtils.importESModule("resource://testing-common/httpd.sys.mjs");
const { WhimsyWarm } = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsyWarm.sys.mjs");

const PAGE = "https://example.com/browser/";
const TOPIC = "speculative-connect-request";
// Long enough that a connection waiting on a hover can't fire mid-check.
const LONG = 600000;

// The test profile turns speculative connections off (parallel limit 0).
const ON = [
  ["network.http.speculative-parallel-limit", 20],
  ["network.http.debug-observations", true],
  ["network.predictor.enable-hover-on-ssl", false],
  ["network.dns.disablePrefetch", false],
  ["network.dns.disablePrefetchFromHTTPS", false],
  [WhimsyWarm.ENABLED_PREF, true],
  [WhimsyWarm.DELAY_PREF, WhimsyWarm.DELAY_MS],
  ["whimsy.battery-saver.active", false],
  ["whimsy.feature.hover-cards", false],
];

// ON with some prefs changed (no pref named twice in one pushPrefEnv).
function on(changes = []) {
  const names = new Set(changes.map(([name]) => name));
  return [...ON.filter(([name]) => !names.has(name)), ...changes];
}

function startServer() {
  const server = new HttpServer();
  const counts = { requests: 0 };
  server.registerPrefixHandler("/", (request, response) => {
    ++counts.requests;
    response.setStatusLine(request.httpVersion, 200, "OK");
    response.write("ok");
  });
  server.start(-1);
  const port = server.identity.primaryPort;
  server.identity.add("http", "127.0.0.1", port);
  return { server, counts, key: `127.0.0.1:${port}`, url: `http://127.0.0.1:${port}/next` };
}

// Every speculative connection Necko starts while the test runs.
const seen = [];
function onConnect(_subject, _topic, data) {
  seen.push(String(data));
}
const connected = key => seen.some(hash => hash.includes(key));

let servers;

add_setup(async function () {
  servers = [startServer(), startServer()];
  Services.obs.addObserver(onConnect, TOPIC);
  registerCleanupFunction(async () => {
    Services.obs.removeObserver(onConnect, TOPIC);
    for (const { server } of servers) {
      await server.stop();
    }
  });
});

// A page with a spot to rest the pointer on, each server's link, and links
// that are not http(s).
async function openPage(win = window) {
  const tab = await BrowserTestUtils.openNewForegroundTab(win.gBrowser, PAGE);
  await SpecialPowers.spawn(tab.linkedBrowser, [servers.map(s => s.url)], urls => {
    const doc = content.document;
    doc.body.innerHTML = "";
    const block = (el, id, text) => {
      el.id = id;
      el.textContent = text;
      el.style.cssText = "display: block; width: 200px; height: 40px; margin: 30px 0;";
      doc.body.append(el);
      return el;
    };
    block(doc.createElement("p"), "rest", "Nothing to hover");
    urls.forEach((href, i) => {
      block(doc.createElement("a"), `link${i}`, `Link ${i}`).href = href;
    });
    block(doc.createElement("a"), "mail", "Mail").href = "mailto:someone@example.org";
    block(doc.createElement("a"), "same", "Same host").href = "https://example.com/elsewhere";
  });
  return tab;
}

const hover = (browser, id) => BrowserTestUtils.synthesizeMouseAtCenter(`#${id}`, { type: "mousemove" }, browser);

// The link URL a connection is waiting on in the tab, or null; and whether
// the people actor (which hears every link hover) exists at all.
function hoverState(browser) {
  return SpecialPowers.spawn(browser, [], () => {
    let actor = null;
    try {
      actor = content.windowGlobalChild.getExistingActor("WhimsyPeople");
    } catch {}
    return { actor: !!actor, pending: actor?.hoverConnect?.pending ?? null };
  });
}

add_task(async function warmup_stays_on() {
  // Firefox's tab warming on tab hover and for the Ctrl+Tab target; Whimsy
  // ships without overriding it.
  ok(Services.prefs.getDefaultBranch("").getBoolPref("browser.tabs.remote.warmup.enabled"), "Tab warming is on");
  ok(WhimsyWarm.DELAY_MS > 0, "Hover connect waits for the pointer to rest");
  is(Services.prefs.getDefaultBranch("").getIntPref(WhimsyWarm.DELAY_PREF), WhimsyWarm.DELAY_MS, "...as shipped");
  ok(Services.prefs.getDefaultBranch("").getBoolPref(WhimsyWarm.ENABLED_PREF), "Hover connect is on by default");
});

add_task(async function resting_on_a_link_connects_and_never_loads() {
  await SpecialPowers.pushPrefEnv({ set: on() });
  const [server] = servers;
  const tab = await openPage();
  const browser = tab.linkedBrowser;
  await hover(browser, "rest");
  ok(!connected(server.key), "No connection before the hover");

  await hover(browser, "link0");
  await TestUtils.waitForCondition(() => connected(server.key), "Resting on the link connects to its host");
  // The connection is all: no request reached the server, and the tab
  // didn't go anywhere.
  await SpecialPowers.spawn(browser, [], () => {});
  is(server.counts.requests, 0, "No request was sent");
  is(browser.currentURI.spec, PAGE, "The page didn't navigate");
  is((await hoverState(browser)).pending, null, "Nothing left waiting");

  // Back on the same host soon after: the connection is fresh, so no second.
  await hover(browser, "rest");
  await hover(browser, "link0");
  is((await hoverState(browser)).pending, null, "A fresh host isn't connected twice");

  await hover(browser, "rest");
  BrowserTestUtils.removeTab(tab);
  await SpecialPowers.popPrefEnv();
});

add_task(async function passing_over_a_link_waits_then_cancels() {
  await SpecialPowers.pushPrefEnv({ set: on([[WhimsyWarm.DELAY_PREF, LONG]]) });
  const [first, second] = servers;
  const tab = await openPage();
  const browser = tab.linkedBrowser;
  await hover(browser, "rest");

  await hover(browser, "link0");
  is((await hoverState(browser)).pending, first.url, "Hovering a link waits before connecting");
  await hover(browser, "link1");
  is((await hoverState(browser)).pending, second.url, "Moving to another link drops the first");
  await hover(browser, "rest");
  is((await hoverState(browser)).pending, null, "Leaving the link drops it");

  // Links that are not http(s), or on the page's own host.
  for (const id of ["mail", "same"]) {
    await hover(browser, id);
    const state = await hoverState(browser);
    ok(state.actor, `${id}: the link was heard`);
    is(state.pending, null, `${id}: no connection`);
    await hover(browser, "rest");
  }

  BrowserTestUtils.removeTab(tab);
  await SpecialPowers.popPrefEnv();
  ok(!connected(second.key), "The second host was never connected");
});

add_task(async function prefs_that_turn_speculative_work_off() {
  const OFF = [
    [WhimsyWarm.ENABLED_PREF, false],
    ["network.http.speculative-parallel-limit", 0],
    ["network.predictor.enabled", false],
    ["network.dns.disablePrefetch", true],
    ["network.dns.disablePrefetchFromHTTPS", true],
    // Firefox then connects on hover itself; Whimsy steps aside.
    ["network.predictor.enable-hover-on-ssl", true],
    ["whimsy.battery-saver.active", true],
  ];
  await SpecialPowers.pushPrefEnv({ set: on([[WhimsyWarm.DELAY_PREF, LONG]]) });
  const tab = await openPage();
  const browser = tab.linkedBrowser;
  await hover(browser, "rest");
  // The control: with every switch on, the hover waits to connect.
  await hover(browser, "link1");
  is((await hoverState(browser)).pending, servers[1].url, "Control: the hover waits to connect");
  await hover(browser, "rest");

  for (const [name, value] of OFF) {
    await SpecialPowers.pushPrefEnv({ set: [[name, value]] });
    await hover(browser, "link1");
    const state = await hoverState(browser);
    ok(state.actor, `${name}=${value}: the link was heard`);
    is(state.pending, null, `${name}=${value}: no connection`);
    await hover(browser, "rest");
    await SpecialPowers.popPrefEnv();
  }

  BrowserTestUtils.removeTab(tab);
  await SpecialPowers.popPrefEnv();
});

add_task(async function private_windows_never_connect() {
  await SpecialPowers.pushPrefEnv({ set: on([[WhimsyWarm.DELAY_PREF, LONG]]) });
  const win = await BrowserTestUtils.openNewBrowserWindow({ private: true });
  const tab = await openPage(win);
  const browser = tab.linkedBrowser;
  await hover(browser, "rest");
  await hover(browser, "link1");
  const state = await hoverState(browser);
  ok(state.actor, "Private window: the link was heard");
  is(state.pending, null, "Private window: no connection");
  await hover(browser, "rest");
  await BrowserTestUtils.closeWindow(win);
  await SpecialPowers.popPrefEnv();
});
