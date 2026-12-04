/* Any copyright is dedicated to the Public Domain.
   https://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

const { HttpServer } = ChromeUtils.importESModule("resource://testing-common/httpd.sys.mjs");
const { SessionStore } = ChromeUtils.importESModule("moz-src:///browser/components/sessionstore/SessionStore.sys.mjs");
const { TabStateFlusher } = ChromeUtils.importESModule("moz-src:///browser/components/sessionstore/TabStateFlusher.sys.mjs");

let server;
let origin;
const pages = new Map();
const ownedTabs = new Set();

add_setup(async function () {
  await SpecialPowers.pushPrefEnv({
    set: [
      ["browser.cache.disk.enable", true],
      ["browser.cache.memory.enable", true],
      ["whimsy.feature.webkit-tabs", false],
      ["whimsy.feature.chromium-tabs", false],
    ],
  });
  server = new HttpServer();
  server.registerPrefixHandler("/", (request, response) => {
    const page = pages.get(request.path);
    if (!page) {
      response.setStatusLine(request.httpVersion, 404, "Not Found");
      return;
    }
    const validator = request.hasHeader("If-None-Match") ? request.getHeader("If-None-Match") : null;
    const etag = `"${page.body}"`;
    const status = validator == etag ? 304 : 200;
    page.requests.push({ validator, status });
    response.setStatusLine(request.httpVersion, status, status == 304 ? "Not Modified" : "OK");
    // httpd.js supplies Content-Length for these synchronous responses. With
    // a stored ETag and no no-store/immutable, Gecko can validate with a 304.
    response.setHeader("Cache-Control", "max-age=3600", false);
    response.setHeader("ETag", etag, false);
    if (status == 200) {
      response.setHeader("Content-Type", "text/html; charset=utf-8", false);
      response.write(`<!doctype html><title>Wake fresh</title>
        <style>html { scroll-behavior: auto; } body { min-height: 6000px; }</style>
        <p id="status">${page.body}</p>`);
    }
  });
  server.start(-1);
  origin = `http://127.0.0.1:${server.identity.primaryPort}`;
  server.identity.add("http", "127.0.0.1", server.identity.primaryPort);
  registerCleanupFunction(async () => {
    for (const tab of ownedTabs) {
      if (tab.isConnected && !tab.closing) {
        await BrowserTestUtils.removeTab(tab);
      }
    }
    await server.stop();
  });
});

function pageFor(path) {
  const page = { body: "Draft", requests: [], url: origin + path };
  pages.set(path, page);
  return page;
}

async function openOwnedTab(url) {
  const tab = BrowserTestUtils.addTab(gBrowser, "about:blank");
  ownedTabs.add(tab);
  gBrowser.selectedTab = tab;
  await navigate(tab, url);
  return tab;
}

async function navigate(tab, url) {
  const loaded = BrowserTestUtils.browserLoaded(tab.linkedBrowser, false, url);
  BrowserTestUtils.startLoadingURIString(tab.linkedBrowser, url);
  await loaded;
}

async function traverse(tab, direction) {
  const shown = BrowserTestUtils.waitForContentEvent(tab.linkedBrowser, "pageshow");
  tab.linkedBrowser[direction]();
  await shown;
}

async function pageState(tab) {
  return SpecialPowers.spawn(tab.linkedBrowser, [], () => ({
    body: content.document.getElementById("status").textContent,
    scroll: content.scrollY,
    navigationType: content.performance.getEntriesByType("navigation")[0].type,
  }));
}

function historyState(tab) {
  const state = JSON.parse(SessionStore.getTabState(tab));
  return { index: state.index, urls: state.entries.map(entry => entry.url) };
}

async function wake(tab) {
  const restored = BrowserTestUtils.waitForEvent(tab, "SSTabRestored");
  gBrowser.selectedTab = tab;
  await restored;
  ok(!tab.hasAttribute("pending"), "SessionStore finishes the wake restore");
  await TestUtils.waitForCondition(() => !tab.hasAttribute("busy"), "The wake load finishes");
}

const SLEEP = {
  async explicitUnloadTabs(tab) {
    await gBrowser.explicitUnloadTabs([tab]);
  },
  async discardBrowser(tab) {
    // discardBrowser itself is synchronous; its caller must flush first.
    await gBrowser.prepareDiscardBrowser(tab);
    ok(gBrowser.discardBrowser(tab), "The non-forced discard succeeds");
  },
};

for (const [method, sleep] of Object.entries(SLEEP)) {
  add_task(async function slept_tab_revalidates_and_retains_session_state() {
    info(`Sleep path: ${method}`);
    const before = pageFor(`/${method}/before`);
    const current = pageFor(`/${method}/current`);
    const after = pageFor(`/${method}/after`);
    const keep = await openOwnedTab("about:blank");
    const tab = await openOwnedTab(before.url);
    await navigate(tab, current.url);
    await navigate(tab, after.url);
    await traverse(tab, "goBack");
    is((await pageState(tab)).body, "Draft", "The original cacheable response is Draft");

    await SpecialPowers.spawn(tab.linkedBrowser, [], async () => {
      content.scrollTo(0, 900);
      await ContentTaskUtils.waitForCondition(() => content.scrollY == 900, "The page has scrolled");
    });
    await TabStateFlusher.flush(tab.linkedBrowser);
    const history = historyState(tab);
    is(history.urls[history.index - 2], before.url, "There is a back entry");
    is(history.urls[history.index], after.url, "There is a forward entry");

    gBrowser.selectedTab = keep;
    await sleep(tab);
    ok(tab.hasAttribute("pending") && !tab.linkedPanel, "The browser really slept");
    if (method == "discardBrowser") {
      ok(!tab.hasAttribute("discarded"), "The fix must also cover non-forced discards");
    }
    const requests = current.requests.length;
    current.body = "Ready";
    await wake(tab);
    is(current.requests.length, requests + 1, "Waking sends exactly one new document request");
    is(current.requests.at(-1).validator, '"Draft"', "Wake revalidates the cached response");
    is((await pageState(tab)).body, "Ready", "Wake shows the updated server body (fails without the fix)");
    is((await pageState(tab)).navigationType, "back_forward", "Wake remains a history restore, not a native reload");
    await SpecialPowers.spawn(tab.linkedBrowser, [], async () => {
      await ContentTaskUtils.waitForCondition(() => content.scrollY == 900, "Wake restores the scroll position");
    });
    is((await pageState(tab)).scroll, 900, "Scroll survives the fresh response");
    is(tab.linkedBrowser.currentURI.spec, current.url, "Wake keeps the same URL");
    await TabStateFlusher.flush(tab.linkedBrowser);
    // The inactive forward entry becomes about:blank in the supplied lane
    // even when the wake flag is dropped. That separate discard/restore
    // behavior is outside the stale-body regression. Keep checking the saved
    // back/current entries and index, and traverse both below.
    const restoredHistory = historyState(tab);
    is(restoredHistory.index, history.index, "Wake preserves the active history index");
    Assert.deepEqual(
      restoredHistory.urls.slice(0, history.index),
      history.urls.slice(0, history.index),
      "Wake preserves the back entries and current entry"
    );

    // A second wake with unchanged content should validate cheaply with a 304.
    gBrowser.selectedTab = keep;
    await sleep(tab);
    const unchangedRequests = current.requests.length;
    await wake(tab);
    is(current.requests.length, unchangedRequests + 1, "Each discard is revalidated once");
    is(current.requests.at(-1).validator, '"Ready"', "The new validator is reused");
    is(current.requests.at(-1).status, 304, "An unchanged page uses a 304, not a forced cache bypass");
    is((await pageState(tab)).body, "Ready", "The validated cached body is retained");
    is((await pageState(tab)).navigationType, "back_forward", "A 304 wake also keeps history restore semantics");

    // Ordinary back/forward loads keep their history cache policy, and the
    // discard marker must not leak into a later traversal.
    const beforeRequests = before.requests.length;
    before.body = "Ready";
    await traverse(tab, "goBack");
    is(tab.linkedBrowser.currentURI.spec, before.url, "Back still reaches the saved URL");
    is((await pageState(tab)).body, "Draft", "Back retains the existing history behavior");
    is(before.requests.length, beforeRequests, "Back does not inherit wake validation");
    await traverse(tab, "goForward");
    is(tab.linkedBrowser.currentURI.spec, current.url, "Forward still reaches the current entry");
    await BrowserTestUtils.removeTab(tab);
    await BrowserTestUtils.removeTab(keep);
  });
}

add_task(async function setting_session_state_keeps_its_existing_cache_policy() {
  // This exercises the same SET_STATE restore used at startup, without
  // restarting the browser. Only a real discard earns wake validation.
  const page = pageFor("/session-state");
  const original = await openOwnedTab(page.url);
  await TabStateFlusher.flush(original.linkedBrowser);
  const state = SessionStore.getTabState(original);
  const copy = await openOwnedTab("about:blank");
  const requests = page.requests.length;
  page.body = "Ready";
  const restored = BrowserTestUtils.waitForEvent(copy, "SSTabRestored");
  SessionStore.setTabState(copy, state);
  await restored;
  is((await pageState(copy)).body, "Draft", "A session-state restore retains today's cache behavior");
  is(page.requests.length, requests, "A session-state restore does not inherit discard validation");
  await BrowserTestUtils.removeTab(copy);
  await BrowserTestUtils.removeTab(original);
});
