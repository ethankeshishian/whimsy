/* Any copyright is dedicated to the Public Domain.
   https://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

// W25 hover cards: one card for a tab and for a link. A picture on top (the
// tab itself, or the link's preview image; with none, the site tile in the
// same space), then the title, the address, and a one- or two-sentence AI
// description. It opens after resting 500ms and swaps with no delay as you
// move along. AI off: no description. A private tab: a tab gets no
// description, and a link shows only its text and address (nothing is
// loaded). One switch, Settings › General › Hover cards. No real network or
// AI: the page fetch, the reader, and the provider are stand-ins.

const { WhimsyHoverCards } = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsyHoverCards.sys.mjs");
const { WhimsyLinkHover } = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsyLinkHover.sys.mjs");
const { WhimsyAIProviders } = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsyAIProviders.sys.mjs");
const { WhimsyAIReader } = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsyAIReader.sys.mjs");
const { WhimsyAIPage } = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsyAIPage.sys.mjs");
const { WhimsyConnectors } = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsyConnectors.sys.mjs");
const { WhimsyTabs } = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsyTabs.sys.mjs");
const { WhimsyAIContext } = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsyAIContext.sys.mjs");

const ROOT = getRootDirectory(gTestPath).replace("chrome://mochitests/content", "https://example.com");
const PAGE = ROOT + "whimsy_ai_page.html";
const LINKS = ROOT + "whimsy_ai_links.html";
const IMAGE = ROOT + "whimsy_test_image.png";
const DESCRIPTION = "Planning notes for the Lisbon offsite on March 14, with the budget and the espresso machine.";
const POINTS = ["The offsite is in Lisbon on March 14.", "The espresso machine costs $129.", "The budget is still open."];
// A linked page with enough text to describe (W30: thin text with no
// summary of its own gets no description at all).
const PAGE_TEXT = "The offsite is on March 14 in Lisbon. The espresso machine costs $129. ".repeat(4);

const linkPanel = () => document.getElementById(WhimsyLinkHover.PANEL_ID);
const tabPanel = () => document.getElementById(WhimsyHoverCards.TAB_PANEL_ID);
const host = WhimsyLinkHover.forWindow(window);

let asked = [];
let reads = [];
let fetches = [];
let imageBytes = null;
let answer = () => JSON.stringify({ title: "Planning notes", description: DESCRIPTION, points: POINTS });
// Diagnostic only (temporary): records every fillExtra() call so a timeout
// waiting for ".whimsy-hc-extra" can say whether fillExtra ran at all, and
// with what state, instead of just "timed out".
let fillExtraCalls = [];
const realFillExtra = WhimsyHoverCards.fillExtra.bind(WhimsyHoverCards);

add_setup(async () => {
  await SimpleTest.promiseFocus(window);
  await SpecialPowers.pushPrefEnv({
    set: [
      ["whimsy.feature.hover-cards", true],
      ["whimsy.feature.people-cards", false],
      ["whimsy.ai.enabled", true],
      ["zen.view.sidebar-expanded", true],
    ],
  });
  // The pointer starts in the window's corner, away from the tabs and the
  // page. An earlier file can leave it over the tab strip, and a tab laid
  // out under it then gets a real hover, which reopens a card this file has
  // just closed.
  pointerAway();
  imageBytes = new Uint8Array(await (await fetch(IMAGE)).arrayBuffer());
  // Descriptions kept from an earlier run go (as Fire does), so each run reads.
  Services.obs.notifyObservers(null, "whimsy-ai-store-cleared");
  WhimsyHoverCards.fillExtra = (win, card, state) => {
    fillExtraCalls.push(state ? { ...state } : state);
    return realFillExtra(win, card, state);
  };
  WhimsyAIProviders.setTestProvider(request => {
    asked.push(request);
    return answer(request);
  });
  WhimsyAIReader.setTestReader((url, options) => {
    reads.push({ url, ...options });
    return PAGE_TEXT;
  });
  WhimsyHoverCards.setTestFetcher(async (url, { kind }) => {
    fetches.push({ url, kind });
    if (kind == "image") {
      return { bytes: imageBytes, type: "image/png" };
    }
    return {
      text: `<html><head><title>Quarterly planning</title>
        <meta property="og:title" content="Quarterly planning notes">
        <meta property="og:image" content="${IMAGE}"></head><body></body></html>`,
    };
  });
  registerCleanupFunction(() => {
    host.hide({ animate: false });
    WhimsyHoverCards.forWindow(window)?.hide();
    WhimsyAIProviders.setTestProvider(null);
    WhimsyAIReader.setTestReader(null);
    WhimsyHoverCards.setTestFetcher(null);
    WhimsyHoverCards.fillExtra = realFillExtra;
  });
});

// Gecko's pointer to the window's corner, off the tabs and the page. A
// synthesized mouse event leaves it where it went, and a tab the strip
// then lays out under it gets a real TabHoverStart (tab.mjs _mouseenter,
// also when the tab moves under a still pointer), whose card replaces the
// one a test opened with hoverTab.
function pointerAway() {
  EventUtils.synthesizeMouse(document.documentElement, 2, 2, { type: "mousemove" });
}

function reset() {
  asked = [];
  reads = [];
  fetches = [];
  fillExtraCalls = [];
  answer = () => JSON.stringify({ title: "Planning notes", description: DESCRIPTION, points: POINTS });
}

const described = request => /hover card/.test(request.system);

// The AI summary's three bullets, right under the description.
function checkPoints(card, what) {
  const desc = card.querySelector(".whimsy-hc-desc.is-text");
  const list = card.querySelector("ul.whimsy-hc-points");
  ok(list, `${what}: the bullets show`);
  is(desc.nextElementSibling, list, `${what}: under the description`);
  Assert.deepEqual([...list.children].map(li => li.localName), ["li", "li", "li"], `${what}: exactly three`);
  Assert.deepEqual([...list.children].map(li => li.textContent), POINTS, `${what}: the AI's bullets`);
}

// Every shadow on `el`, as how far it reaches past each side.
function shadowExtent(el) {
  const extent = { top: 0, right: 0, bottom: 0, left: 0 };
  const value = getComputedStyle(el).boxShadow;
  if (value == "none") {
    return extent;
  }
  for (const shadow of value.split(/,(?![^(]*\))/)) {
    if (/inset/.test(shadow)) {
      continue;
    }
    const [x = 0, y = 0, blur = 0, spread = 0] = shadow.replace(/rgba?\([^)]*\)/, "").match(/-?[\d.]+px/g).map(parseFloat);
    extent.top = Math.max(extent.top, blur + spread - y);
    extent.bottom = Math.max(extent.bottom, blur + spread + y);
    extent.left = Math.max(extent.left, blur + spread - x);
    extent.right = Math.max(extent.right, blur + spread + x);
  }
  return extent;
}

// -moz-window-shadow is chrome-only, so getComputedStyle can't read it:
// take the winning declaration from the rules that match `el` (cascade
// order, !important last).
function windowShadow(el) {
  let value = "auto";
  let important = false;
  for (const rule of InspectorUtils.getMatchingCSSRules(el)) {
    for (const [, v, imp] of rule.style.cssText.matchAll(/-moz-window-shadow:\s*([a-z-]+)\s*(!important)?/g)) {
      if (imp || !important) {
        value = v;
        important ||= !!imp;
      }
    }
  }
  return value;
}

// The look of a card's surface and of everything around it in its popup.
function surfaceLook(panel) {
  const frame = panel.querySelector(".whimsy-link-hover-card");
  const content = panel.shadowRoot?.querySelector("[part~='content']");
  const pick = (el, names) => Object.fromEntries(names.map(n => [n, el ? getComputedStyle(el).getPropertyValue(n) : null]));
  return {
    card: pick(frame, ["background-color", "border-top-width", "border-top-style", "border-top-color", "border-radius", "box-shadow", "width", "padding-top", "padding-left"]),
    panel: pick(panel, ["appearance", "background-color", "border-top-width", "box-shadow", "margin-top", "margin-left", "padding-top"]),
    content: pick(content, ["appearance", "background-color", "border-top-width", "box-shadow", "padding-top", "margin-top", "border-radius"]),
    stack: pick(panel.querySelector(".whimsy-link-hover-stack"), ["background-color", "box-shadow", "padding-top", "padding-left", "padding-bottom"]),
    windowShadow: windowShadow(panel),
    attributes: [...panel.attributes].map(a => a.name).filter(n => !["id", "whimsy-open", "whimsy-hc-input", "side", "state", "style"].includes(n)).sort(),
  };
}

// Nothing between the card and its popup's window cuts its shadow: the
// card inflated by its shadow's reach fits in every clipping box around it
// and in the popup itself, on all four sides.
function checkShadowRoom(panel, what) {
  const frame = panel.querySelector(".whimsy-link-hover-card");
  const reach = shadowExtent(frame);
  ok(reach.bottom > 0, `${what}: the card has a shadow`);
  const box = frame.getBoundingClientRect();
  const needed = {
    top: box.top - reach.top,
    right: box.right + reach.right,
    bottom: box.bottom + reach.bottom,
    left: box.left - reach.left,
  };
  const clips = [panel];
  const content = panel.shadowRoot?.querySelector("[part~='content']");
  if (content) {
    clips.push(content);
  }
  for (let el = frame.parentElement; el && el != panel; el = el.parentElement) {
    if (getComputedStyle(el).overflow != "visible") {
      clips.push(el);
    }
  }
  for (const clip of clips) {
    const room = clip.getBoundingClientRect();
    const name = clip == panel ? "the popup" : clip.getAttribute?.("part") || clip.className;
    Assert.lessOrEqual(room.top, needed.top + 0.5, `${what}: ${name} leaves the shadow room above`);
    Assert.greaterOrEqual(room.right, needed.right - 0.5, `${what}: ...on the right`);
    Assert.greaterOrEqual(room.bottom, needed.bottom - 0.5, `${what}: ...below`);
    Assert.lessOrEqual(room.left, needed.left + 0.5, `${what}: ...on the left`);
  }
  // The popup's own window is as big as the popup.
  const outer = panel.getOuterScreenRect();
  const inner = panel.getBoundingClientRect();
  Assert.greaterOrEqual(outer.width + 0.5, inner.width, `${what}: the popup's window holds the room across`);
  Assert.greaterOrEqual(outer.height + 0.5, inner.height, `${what}: ...and down`);
  info(`${what}: card ${JSON.stringify(box)} reach ${JSON.stringify(reach)} popup ${JSON.stringify(inner)} window ${JSON.stringify(outer)}`);
}

async function closeAll() {
  host.hide({ animate: false });
  WhimsyHoverCards.forWindow(window)?.hide();
  await TestUtils.waitForCondition(
    () => (!linkPanel() || linkPanel().state == "closed") && (!tabPanel() || tabPanel().state == "closed"),
    "The cards are closed"
  ).catch(e => {
    // Which card stayed up, and in what state, says what kept it there.
    throw new Error(`${e.message} (link: ${linkPanel()?.state}, tab: ${tabPanel()?.state} for ${WhimsyHoverCards.forWindow(window)?.tab?.label})`);
  });
}

function hoverTab(tab) {
  // What the tab strip itself dispatches when the pointer enters a tab.
  tab.dispatchEvent(new CustomEvent("TabHoverStart", { bubbles: true }));
}

function leaveTab(tab) {
  tab.dispatchEvent(new CustomEvent("TabHoverEnd", { bubbles: true }));
}

async function openTabCard() {
  await TestUtils.waitForCondition(() => tabPanel()?.state == "open" && tabPanel().querySelector(".whimsy-hc"), "The tab's card opens");
  return tabPanel().querySelector(".whimsy-hc");
}

async function openLinkCard() {
  await TestUtils.waitForCondition(() => linkPanel()?.state == "open" && linkPanel().querySelector(".whimsy-hc"), "The link's card opens");
  return linkPanel().querySelector(".whimsy-hc");
}

async function hoverLink(browser, selector = "#link") {
  await BrowserTestUtils.synthesizeMouseAtCenter("#away", { type: "mousemove" }, browser);
  await BrowserTestUtils.synthesizeMouseAtCenter(selector, { type: "mousemove" }, browser);
}

add_task(async function switch_is_on_by_default_and_firefox_preview_is_off() {
  ok(Services.prefs.getDefaultBranch("").getBoolPref("whimsy.feature.hover-cards"), "Hover cards are on by default");
  ok(!Services.prefs.getDefaultBranch("").getBoolPref("browser.tabs.hoverPreview.enabled"),
    "Firefox's tab hover preview is off: the hover card replaces it");
  ok(WhimsyHoverCards.forWindow(window), "Every window has the tab card");
});

// H.1: a tab. The card opens after the delay, with the tab's picture, its
// title and address, and a description of the page already loaded.
add_task(async function tab_card() {
  reset();
  const tab = await BrowserTestUtils.openNewForegroundTab(gBrowser, PAGE);
  const other = await BrowserTestUtils.openNewForegroundTab(gBrowser, LINKS);
  try {
    const started = Date.now();
    hoverTab(tab);
    const card = await openTabCard();
    Assert.greaterOrEqual(Date.now() - started, WhimsyHoverCards.ENTER_DELAY_MS - 50, "It opened after resting 500ms");
    is(card.dataset.kind, "tab", "A tab's card");
    is(card.querySelector(".whimsy-hc-title").textContent, tab.label, "Its title");
    is(card.querySelector(".whimsy-hc-host").textContent, "example.com", "Its address");
    ok(card.querySelector(".whimsy-hc-picture"), "The picture's space is on top");
    is(card.firstElementChild, card.querySelector(".whimsy-hc-picture"), "...first in the card");
    await TestUtils.waitForCondition(
      () => card.querySelector('.whimsy-hc-picture[data-kind="image"] canvas'),
      "The picture is the tab itself"
    );
    const desc = await TestUtils.waitForCondition(
      () => card.querySelector(".whimsy-hc-desc.is-text"),
      "The description arrives"
    ).catch(error => {
      const now = card.querySelector(".whimsy-hc-desc");
      info(`Description state: ${now?.className} "${now?.textContent}"; asked ${asked.length}; card connected ${card.isConnected}`);
      throw error;
    });
    is(desc.textContent, DESCRIPTION, "It's the AI's description");
    checkPoints(card, "A tab");
    is(asked.filter(described).length, 1, "The description and its bullets came from one request");
    const request = asked.find(described);
    ok(request?.prompt.includes("espresso machine"), "Written from the loaded page's own text");
    is(reads.length, 0, "Nothing was fetched for a tab");
    ok(!tabPanel().querySelector("button, menu, [role='menu']"), "No buttons or menus on the card");

    // Moving to the next tab: the card swaps at once, with no delay.
    leaveTab(tab);
    hoverTab(other);
    is(tabPanel().querySelector(".whimsy-hc-title").textContent, other.label, "The card swapped to the next tab at once");
    ok(tabPanel().state == "open" || tabPanel().state == "showing", "...without closing");

    // Choosing a tab closes the card.
    gBrowser.selectedTab = tab;
    await TestUtils.waitForCondition(() => tabPanel().state == "closed", "Selecting a tab closes it");
  } finally {
    await closeAll();
    BrowserTestUtils.removeTab(other);
    BrowserTestUtils.removeTab(tab);
  }
});

// The tab's tooltip gives way to the card (the speaker's tips stay).
add_task(async function tab_tooltip_gives_way() {
  const tab = gBrowser.selectedTab;
  const event = new Event("popupshowing", { cancelable: true });
  Object.defineProperty(event, "target", { value: { triggerNode: tab, removeAttribute() {} } });
  gBrowser.createTooltip(event);
  ok(event.defaultPrevented, "No tooltip over the tab while hover cards are on");
});

// H.8: a tab that isn't loaded says when its description will come.
add_task(async function unloaded_tab() {
  reset();
  const tab = gBrowser.addTab("https://example.com/?whimsy-hover-unloaded", {
    createLazyBrowser: true,
    triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal(),
  });
  try {
    hoverTab(tab);
    const card = await openTabCard();
    const note = await TestUtils.waitForCondition(() => card.querySelector(".whimsy-hc-desc.is-note"), "A note");
    is(note.dataset.note, "unloaded", "Not loaded: the description comes once it has loaded");
    is(card.querySelector(".whimsy-hc-picture").dataset.kind, "site", "No saved picture: the site tile");
    is(asked.filter(described).length, 0, "Nothing is asked");
  } finally {
    await closeAll();
    BrowserTestUtils.removeTab(tab);
  }
});

// H.2: a link. Every link gets the card after resting 500ms: the link's own
// preview image, its text and real address, and a description of the public
// page, read without sign-ins.
add_task(async function link_card() {
  reset();
  await BrowserTestUtils.withNewTab(LINKS, async browser => {
    await SpecialPowers.spawn(browser, [], () => {
      const p = content.document.createElement("p");
      p.innerHTML = '<a id="link2" href="https://example.org/browser/zen/whimsy/tests/whimsy_ai_page.html?second">Second link</a>';
      content.document.getElementById("link").parentElement.after(p);
    });
    const started = Date.now();
    await hoverLink(browser);
    const card = await openLinkCard();
    Assert.greaterOrEqual(Date.now() - started, WhimsyLinkHover.ENTER_DELAY_MS - 50, "It opened after resting 500ms");
    is(card.dataset.kind, "link", "A link's card");
    is(card.querySelector(".whimsy-hc-title").textContent, "Quarterly planning notes", "The link's text");
    is(card.querySelector(".whimsy-hc-host").textContent, "example.com", "Where it really goes");
    await TestUtils.waitForCondition(
      () => card.querySelector('.whimsy-hc-picture[data-kind="image"] img.whimsy-hc-image'),
      "The picture is the page's own preview image"
    );
    Assert.deepEqual(fetches.map(f => f.kind), ["page", "image"], "Fetched the page's tags, then its image");
    const desc = await TestUtils.waitForCondition(() => card.querySelector(".whimsy-hc-desc.is-text"), "The description");
    is(desc.textContent, DESCRIPTION, "The AI's one- or two-sentence description");
    checkPoints(card, "A link");
    is(asked.filter(described).length, 1, "The description and its bullets came from one request");
    is(reads[0]?.url, PAGE, "The linked page was read");
    ok(reads[0].anonymous, "...without sign-ins");
    is(reads[0].userContextId, WhimsyAIReader.anonymousContextId(), "...in Firefox's background container");
    ok(!linkPanel().querySelector("button, menu, [role='menu']"), "No buttons or menus on the card");

    // Moving on to another link swaps the card with no delay.
    const moved = Date.now();
    await BrowserTestUtils.synthesizeMouseAtCenter("#link2", { type: "mousemove" }, browser);
    await TestUtils.waitForCondition(
      () => linkPanel()?.state == "open" && linkPanel().querySelector(".whimsy-hc-host")?.textContent == "example.org",
      "The card swapped to the next link"
    );
    // W30: its title is the page's own once its tags are read.
    is(linkPanel().querySelector(".whimsy-hc-title").textContent, "Quarterly planning notes", "...titled by the page it opens");
    Assert.less(Date.now() - moved, WhimsyLinkHover.ENTER_DELAY_MS, "...without waiting the delay again");

    // Again: the description comes from the cache, with no second read.
    await BrowserTestUtils.synthesizeMouseAtCenter("#away", { type: "mousemove" }, browser);
    await TestUtils.waitForCondition(() => linkPanel().state == "closed", "Leaving the link closes the card");
    const readsBefore = reads.length;
    await hoverLink(browser);
    const again = await openLinkCard();
    await TestUtils.waitForCondition(() => again.querySelector(".whimsy-hc-desc.is-text"), "Described again");
    is(reads.length, readsBefore, "from the cache");
  });
  await closeAll();
});

// H.4, W30: a page with no preview image gets no picture space.
// H.7: a description that can't be made says so in one muted line.
add_task(async function link_without_image_and_failed_description() {
  reset();
  WhimsyHoverCards.setTestFetcher(async (url, { kind }) => {
    fetches.push({ url, kind });
    return { text: "<html><head><title>No image here</title></head></html>" };
  });
  answer = () => "{}";
  try {
    const url = PAGE + "?no-image";
    host.enter({ source: "link", browser: gBrowser.selectedBrowser, url, title: "No image", x: 200, y: 200, width: 80, height: 18 });
    const card = await openLinkCard();
    await TestUtils.waitForCondition(() => fetches.length, "The page's tags were read");
    // W30: no site tile filling a big empty box; the card is compact.
    is(card.querySelector(".whimsy-hc-picture").dataset.kind, "none", "No image: no picture space");
    is(card.querySelector(".whimsy-hc-picture").getBoundingClientRect().height, 0, "...it takes no room");
    ok(!card.querySelector(".whimsy-hc-site-icon"), "...and no site tile");
    const note = await TestUtils.waitForCondition(() => card.querySelector(".whimsy-hc-desc.is-note"), "A muted note");
    is(note.dataset.note, "failed", "It couldn't be described");
    ok(!card.querySelector(".whimsy-hc-points"), "...and has no bullets");
    ok(!fetches.some(f => f.kind == "image"), "No image was fetched");
  } finally {
    await closeAll();
    WhimsyHoverCards.setTestFetcher(async (url, { kind }) => {
      fetches.push({ url, kind });
      return kind == "image"
        ? { bytes: imageBytes, type: "image/png" }
        : { text: `<html><head><meta property="og:image" content="${IMAGE}"></head></html>` };
    });
  }
});

// A hover never reads a local-network page (security M5): the card shows
// the link's text and address only.
add_task(async function local_links_load_nothing() {
  reset();
  host.enter({
    source: "link",
    browser: gBrowser.selectedBrowser,
    url: "http://192.168.1.1/apply.cgi?reset=1",
    title: "Router",
    x: 200,
    y: 200,
    width: 80,
    height: 18,
  });
  const card = await openLinkCard();
  is(card.querySelector(".whimsy-hc-host").textContent, "192.168.1.1", "The address");
  ok(!card.querySelector(".whimsy-hc-desc"), "No description");
  is(fetches.length, 0, "Nothing was fetched");
  is(reads.length, 0, "Nothing was read");
  await closeAll();
});

// A public name that resolves to a private address is refused when the
// fetch connects (DNS rebinding).
add_task(async function connected_address_must_be_public() {
  for (const ip of ["127.0.0.1", "10.0.0.2", "192.168.1.1", "169.254.169.254", "::1", "fd00::1", ""]) {
    ok(!WhimsyHoverCards.isPublicAddress(ip), `${ip || "(none)"} is not public`);
  }
  for (const ip of ["93.184.215.14", "2606:2800:21f:cb07:6820:80da:af6b:8b2c"]) {
    ok(WhimsyHoverCards.isPublicAddress(ip), `${ip} is public`);
  }
});

// H.5: with AI off, the card keeps the picture, title, and address, and
// drops the description, with no note.
add_task(async function ai_off() {
  reset();
  Services.prefs.setBoolPref("whimsy.ai.enabled", false);
  const tab = await BrowserTestUtils.openNewForegroundTab(gBrowser, PAGE);
  const other = await BrowserTestUtils.openNewForegroundTab(gBrowser, LINKS);
  try {
    hoverTab(tab);
    const card = await openTabCard();
    await TestUtils.waitForCondition(() => card.querySelector('.whimsy-hc-picture[data-kind="image"]'), "The picture");
    ok(!card.querySelector(".whimsy-hc-desc"), "A tab: no description and no note");
    ok(!card.querySelector(".whimsy-hc-points"), "...and no bullets");
    await closeAll();

    await hoverLink(other.linkedBrowser);
    const link = await openLinkCard();
    await TestUtils.waitForCondition(() => link.querySelector('.whimsy-hc-picture[data-kind="image"]'), "The link's picture");
    ok(!link.querySelector(".whimsy-hc-desc"), "A link: no description and no note");
    ok(!link.querySelector(".whimsy-hc-points"), "...and no bullets");
    is(reads.length, 0, "No page was read for AI");
    is(asked.length, 0, "Nothing was asked");
  } finally {
    Services.prefs.setBoolPref("whimsy.ai.enabled", true);
    await closeAll();
    BrowserTestUtils.removeTab(other);
    BrowserTestUtils.removeTab(tab);
  }
});

// H.6 and H.9: private tabs. A private tab's card has its picture, title,
// and address and says it gets no description; a link in a private tab
// shows only its text and address, and the linked page isn't loaded.
add_task(async function private_tabs() {
  reset();
  const tab = openWhimsyPrivateTab(window, { url: LINKS, force: true });
  let other;
  try {
    await BrowserTestUtils.browserLoaded(tab.linkedBrowser, false, LINKS);
    other = await BrowserTestUtils.openNewForegroundTab(gBrowser, PAGE);
    hoverTab(tab);
    const card = await openTabCard();
    const note = await TestUtils.waitForCondition(() => card.querySelector(".whimsy-hc-desc.is-note"), "A note");
    is(note.dataset.note, "private", "Private tabs don't get descriptions");
    ok(!card.querySelector(".whimsy-hc-points"), "...or bullets");
    await closeAll();
    BrowserTestUtils.removeTab(other);

    gBrowser.selectedTab = tab;
    await hoverLink(tab.linkedBrowser);
    const link = await openLinkCard();
    is(link.dataset.private, "true", "A link in a private tab");
    is(link.querySelector(".whimsy-hc-title").textContent, "Quarterly planning notes", "...shows its text");
    is(link.querySelector(".whimsy-hc-host").textContent, "example.com", "...and its address");
    is(link.querySelector(".whimsy-hc-picture").dataset.kind, "none", "...with no picture space");
    is(link.querySelector(".whimsy-hc-desc.is-note")?.dataset.note, "private-link", "...and says why");
    ok(!link.querySelector(".whimsy-hc-points"), "...with no bullets");
    is(fetches.length, 0, "The linked page isn't loaded");
    is(reads.length, 0, "...or read");
    is(asked.length, 0, "Nothing goes to AI");
  } finally {
    await closeAll();
    if (other?.isConnected && !other.closing) {
      await BrowserTestUtils.removeTab(other);
    }
    BrowserTestUtils.removeTab(tab);
  }
});

// The summary loads as one: quiet lines for the description and for its
// bullets, filled together from the one answer.
add_task(async function summary_loads_with_bullets() {
  reset();
  let release;
  const gate = new Promise(r => (release = r));
  answer = async () => {
    await gate;
    return JSON.stringify({ title: "Planning notes", description: DESCRIPTION, points: POINTS });
  };
  try {
    // A page not described before, so nothing comes from the cache.
    host.enter({ source: "link", browser: gBrowser.selectedBrowser, url: PAGE + "?loading", title: "Loading", x: 200, y: 200, width: 80, height: 18 });
    const card = await openLinkCard();
    await TestUtils.waitForCondition(() => card.querySelector(".whimsy-hc-desc.is-loading"), "The summary is loading");
    is(card.querySelectorAll(".whimsy-hc-points.is-loading > i").length, 3, "...with the bullets' place held");
    release();
    await TestUtils.waitForCondition(() => card.querySelector(".whimsy-hc-desc.is-text"), "Filled");
    checkPoints(card, "After loading");
    ok(!card.querySelector(".is-loading"), "No loading lines are left");
    is(asked.filter(described).length, 1, "One request");
    // A tall summary scrolls inside the card rather than growing past it.
    const frame = linkPanel().querySelector(".whimsy-link-hover-card");
    is(getComputedStyle(frame).overflowY, "auto", "The card scrolls when the summary is tall");
    Assert.lessOrEqual(frame.getBoundingClientRect().height, parseFloat(getComputedStyle(frame).maxHeight) + 0.5, "...within its max height");
  } finally {
    release();
    await closeAll();
  }
});

// One look for both: a tab's card and a link's card have the same single
// surface (background, border, radius, shadow) in hosts that add none of
// their own, and neither host clips the card's shadow on any side.
add_task(async function tab_and_link_cards_look_the_same() {
  reset();
  const tab = await BrowserTestUtils.openNewForegroundTab(gBrowser, PAGE);
  const other = await BrowserTestUtils.openNewForegroundTab(gBrowser, LINKS);
  try {
    hoverTab(tab);
    const tabCard = await openTabCard();
    await TestUtils.waitForCondition(() => tabPanel().hasAttribute("whimsy-open") && tabCard.querySelector(".whimsy-hc-desc.is-text"), "The tab's card is open");
    await whimsySettled();
    const tabLook = surfaceLook(tabPanel());
    info(`Tab card: ${JSON.stringify(tabLook)}`);
    const open = [...document.querySelectorAll("panel, menupopup, tooltip")].filter(p => p.state == "open").map(p => p.id || p.localName);
    Assert.deepEqual(open, [WhimsyHoverCards.TAB_PANEL_ID], "The tab's card is the only popup open: nothing is stacked around it");
    checkShadowRoom(tabPanel(), "Tab card");
    await closeAll();

    await hoverLink(other.linkedBrowser);
    const linkCard = await openLinkCard();
    await TestUtils.waitForCondition(() => linkPanel().hasAttribute("whimsy-open") && linkCard.querySelector(".whimsy-hc-desc.is-text"), "The link's card is open");
    await whimsySettled();
    const linkLook = surfaceLook(linkPanel());
    info(`Link card: ${JSON.stringify(linkLook)}`);
    checkShadowRoom(linkPanel(), "Link card");

    for (const name of ["background-color", "border-top-width", "border-top-style", "border-top-color", "border-radius", "box-shadow", "width"]) {
      is(tabLook.card[name], linkLook.card[name], `Same card ${name}`);
    }
    Assert.deepEqual(tabLook.panel, linkLook.panel, "The same host popup");
    Assert.deepEqual(tabLook.content, linkLook.content, "...with the same (bare) content box");
    Assert.deepEqual(tabLook.stack, linkLook.stack, "...and the same room around the card");
    Assert.deepEqual(tabLook.attributes, linkLook.attributes, "...made the same way");
    // Zen's widget.macos.native-popovers shows an anchored panel (the tab's)
    // as an NSPopover with its own material, arrow, and shadow, unless it
    // is nonnative.
    ok(tabPanel().hasAttribute("nonnative"), "The tab's card is never a native popover");
    ok(linkPanel().hasAttribute("nonnative"), "...nor is the link's");
    // One surface: nothing around the card paints a background, border, or shadow.
    for (const [what, look] of [["tab", tabLook], ["link", linkLook]]) {
      ok(/rgba\(0, 0, 0, 0\)|transparent/.test(look.content["background-color"]), `${what}: the popup's box has no background`);
      is(look.content["box-shadow"], "none", `${what}: ...no shadow`);
      is(look.content["border-top-width"], "0px", `${what}: ...no border`);
      is(look.panel.appearance, "none", `${what}: ...and no native material`);
      is(look.windowShadow, "none", `${what}: ...or window shadow`);
      ok(/rgba\(0, 0, 0, 0\)|transparent/.test(look.stack["background-color"]), `${what}: the shadow's room is see-through`);
    }
    is(getComputedStyle(linkPanel().querySelector(".whimsy-link-hover-stack")).pointerEvents, "none", "The shadow's room lets the pointer through");
    is(getComputedStyle(linkPanel().querySelector(".whimsy-link-hover-card")).pointerEvents, "auto", "...the card takes it");
  } finally {
    await closeAll();
    BrowserTestUtils.removeTab(other);
    BrowserTestUtils.removeTab(tab);
  }
});

// W26 hover-scroll: an open card never stops the page from scrolling
// ("scrolling breaks when the hover popup comes up"), loading or loaded:
// over the page, over the card's see-through shadow room, or over the card
// itself, which hands the wheel to the page (and closes) unless it can
// scroll that way itself. And a click on the next tab lands the first time.
const pageY = browser => SpecialPowers.spawn(browser, [], () => content.scrollY);

// Scrolls the page and waits until it has stopped: no scroll event for
// three frames. A scroll still settling (a smooth wheel scroll, or the
// event for a jump, which comes a frame later) would otherwise land on the
// next hover, and a scroll ends a hover.
function scrollPageTo(browser, y) {
  return SpecialPowers.spawn(browser, [y], async y => {
    let quiet = 0;
    const moved = () => (quiet = 0);
    content.addEventListener("scroll", moved, true);
    content.scrollTo({ top: y, behavior: "instant" });
    while (quiet < 3) {
      await new Promise(r => content.requestAnimationFrame(r));
      quiet++;
    }
    content.removeEventListener("scroll", moved, true);
  });
}

async function tallAndScrolled(browser) {
  await SpecialPowers.spawn(browser, [], () => {
    content.document.body.style.minHeight = "4000px";
  });
  await scrollPageTo(browser, 200);
}

async function pageScrolls(browser, what, wheel) {
  const before = await pageY(browser);
  await wheel();
  await TestUtils.waitForCondition(async () => (await pageY(browser)) != before, `${what}: the page scrolls`);
}

// The card on screen (its popup's window minus the shadow room).
function cardOnScreen(panel) {
  const room = parseFloat(getComputedStyle(panel).getPropertyValue("--whimsy-hc-shadow-room")) || 0;
  const r = panel.getOuterScreenRect();
  return { x: r.x + room, y: r.y + room, width: r.width - 2 * room, height: r.height - 2 * room };
}

// What closed or replaced the tab card (TabSelect, TabClose, blur, a key,
// another popup, the pointer leaving, a wheel, a click), for a failure
// message and for info() lines that point at the cause.
function tabCardDismissals() {
  const list = WhimsyHoverCards.forWindow(window)?.dismissals ?? [];
  return list.length
    ? list.map(d => `${d.reason} (card for "${d.tab}"${d.loading ? ", loading" : ""})`).join("; ")
    : "nothing closed or replaced it";
}

// Waits on the tab card; a timeout names whatever took the card away.
async function waitOnTabCard(condition, what, maxTries = 50) {
  try {
    await TestUtils.waitForCondition(condition, what, 100, maxTries);
  } catch (e) {
    ok(false, `${what}: ${e.message || e}. The tab card is ${tabPanel()?.state}; ${tabCardDismissals()}`);
    throw e;
  }
}

async function wheelEverywhere(panel, browser, what) {
  ok(panel.hasAttribute("noautohide"), `${what}: not a rollup popup, so nothing outside it is swallowed`);
  is(getComputedStyle(panel).pointerEvents, "none", `${what}: its window lets the pointer through`);
  const card = cardOnScreen(panel);
  const box = browser.getBoundingClientRect();
  const page = { x: window.mozInnerScreenX + box.right - 60, y: window.mozInnerScreenY + box.bottom - 60 };
  await pageScrolls(browser, `${what}, over the page`, () => whimsyNativeWheel(page.x, page.y, -3));
  const room = { x: card.x + card.width + 12, y: card.y + Math.min(40, card.height / 2) };
  await pageScrolls(browser, `${what}, over the shadow room`, () => whimsyWheelAt(room.x, room.y, 3));
  await pageScrolls(browser, `${what}, a real wheel over the shadow room`, () => whimsyNativeWheel(room.x, room.y, -3));
}

add_task(async function page_scrolls_under_open_cards() {
  reset();
  let release;
  const gate = new Promise(r => (release = r));
  answer = async () => {
    await gate;
    return JSON.stringify({ title: "Planning notes", description: DESCRIPTION, points: POINTS });
  };
  const tab = await BrowserTestUtils.openNewForegroundTab(gBrowser, PAGE + "?scroll");
  const other = await BrowserTestUtils.openNewForegroundTab(gBrowser, LINKS);
  const browser = other.linkedBrowser;
  try {
    await tallAndScrolled(browser);

    // The tab's card, still loading, then loaded with its bullets.
    WhimsyHoverCards.forWindow(window)?.dismissals.splice(0);
    hoverTab(tab);
    const card = await openTabCard();
    await waitOnTabCard(() => card.querySelector(".whimsy-hc-desc.is-loading"), "The tab's card is loading");
    await wheelEverywhere(tabPanel(), browser, "Tab card loading");
    info(`While it loaded and the page scrolled: ${tabCardDismissals()}`);
    is(tabPanel().state, "open", "The loading card stays while the page scrolls beside it");
    is(tabPanel().querySelector(".whimsy-hc"), card, "...and it is still the same card");
    release();
    await waitOnTabCard(() => card.querySelector(".whimsy-hc-desc.is-text"), "The tab's card has loaded");
    checkPoints(card, "Tab card");
    await wheelEverywhere(tabPanel(), browser, "Tab card loaded");
    info(`After the loaded card's wheels: ${tabCardDismissals()}`);
    is(tabPanel().state, "open", "The tab's card stays while the page scrolls beside it");

    // Over the card itself, which has nothing more to show: the page.
    const frame = tabPanel().querySelector(".whimsy-link-hover-card");
    EventUtils.synthesizeMouseAtCenter(frame, { type: "mousemove" });
    await TestUtils.waitForCondition(() => getComputedStyle(tabPanel()).pointerEvents == "auto", "On the card, its popup takes the mouse");
    const over = cardOnScreen(tabPanel());
    await pageScrolls(browser, "Over the tab's card", () => whimsyWheelAt(over.x + 20, over.y + 20, 3));
    await TestUtils.waitForCondition(() => tabPanel().state == "closed", "...and the card closed");
    leaveTab(tab);

    // A link's card, loaded with its bullets (from the cache now).
    await scrollPageTo(browser, 0);
    // The real pointer, which the native wheel above has moved.
    await whimsyNativeMoveTo(browser, "#away");
    await whimsyNativeMoveTo(browser, "#link");
    const linkCard = await openLinkCard();
    await TestUtils.waitForCondition(() => linkCard.querySelector(".whimsy-hc-desc.is-text"), "The link's card has loaded");
    checkPoints(linkCard, "Link card");
    const box = browser.getBoundingClientRect();
    await pageScrolls(browser, "Link card loaded, over the page", () =>
      whimsyNativeWheel(window.mozInnerScreenX + box.right - 60, window.mozInnerScreenY + box.bottom - 60, -3)
    );
    await TestUtils.waitForCondition(() => linkPanel().state == "closed", "The link scrolled away: its card closed");
  } finally {
    release();
    await closeAll();
    await whimsyParkPointer();
    BrowserTestUtils.removeTab(other);
    BrowserTestUtils.removeTab(tab);
  }
});

// w32/popup-flake: under load, the card's popup window took a wheel over
// its see-through room (its input region follows a style flush later), and
// the tab card closed as though the wheel were on the card: the page
// scrolled, but the description it was loading was thrown away. A wheel
// beside the card goes to the page and leaves the card, still loading, up.
add_task(async function wheel_beside_a_loading_tab_card_keeps_it() {
  reset();
  let release;
  const gate = new Promise(r => (release = r));
  answer = async () => {
    await gate;
    return JSON.stringify({ title: "Planning notes", description: DESCRIPTION, points: POINTS });
  };
  const tab = await BrowserTestUtils.openNewForegroundTab(gBrowser, PAGE + "?room-wheel");
  const other = await BrowserTestUtils.openNewForegroundTab(gBrowser, LINKS);
  try {
    WhimsyHoverCards.forWindow(window)?.dismissals.splice(0);
    hoverTab(tab);
    const card = await openTabCard();
    await waitOnTabCard(() => card.querySelector(".whimsy-hc-desc.is-loading"), "The tab's card is loading");
    const panel = tabPanel();
    const box = cardOnScreen(panel);
    const room = { x: box.x + box.width + 4, y: box.y + Math.min(40, box.height / 2) };
    // What the popup's window dispatches when it takes that wheel itself.
    panel.dispatchEvent(
      new WheelEvent("wheel", { bubbles: true, screenX: room.x, screenY: room.y, deltaY: 3, deltaMode: WheelEvent.DOM_DELTA_LINE })
    );
    info(`After the wheel beside the card: ${tabCardDismissals()}`);
    is(panel.state, "open", "A wheel beside the card leaves it open");
    release();
    // The description waits on a read of the background tab's page, which
    // takes 2–5 s on a busy machine.
    await waitOnTabCard(() => card.querySelector(".whimsy-hc-desc.is-text"), "The card still loads its description", 200);

    // On the card itself, which has nothing to scroll: it goes.
    const on = cardOnScreen(panel);
    panel
      .querySelector(".whimsy-link-hover-card")
      .dispatchEvent(new WheelEvent("wheel", { bubbles: true, screenX: on.x + 20, screenY: on.y + 20, deltaY: 3, deltaMode: WheelEvent.DOM_DELTA_LINE }));
    await waitOnTabCard(() => panel.state == "closed", "A wheel on the card closes it");
    ok(tabCardDismissals().includes("wheel on the card"), "...and says why");
  } finally {
    release();
    leaveTab(tab);
    await closeAll();
    BrowserTestUtils.removeTab(other);
    BrowserTestUtils.removeTab(tab);
  }
});

// A card taller than its 520px scrolls first; at its end, the next wheel
// goes to the page.
add_task(async function card_scrolls_first() {
  reset();
  try {
    await BrowserTestUtils.withNewTab(LINKS, async browser => {
      await tallAndScrolled(browser);
      host.enter({ source: "link", browser, url: PAGE + "?tall", title: "Tall", x: window.mozInnerScreenX + 200, y: window.mozInnerScreenY + 60, width: 80, height: 18 });
      await openLinkCard();
      const frame = linkPanel().querySelector(".whimsy-link-hover-card");
      const filler = document.createElementNS("http://www.w3.org/1999/xhtml", "div");
      // Rigid, as real text is: the card is a flex column and would squeeze it.
      filler.style.cssText = "height: 1200px; flex-shrink: 0";
      frame.append(filler);
      await TestUtils.waitForCondition(() => frame.scrollHeight > frame.clientHeight + 100, "The card overflows");

      EventUtils.synthesizeMouseAtCenter(frame, { type: "mousemove" });
      // overPanel tracks only the People card's hover bridge, not wheel input.
      await TestUtils.waitForCondition(() => getComputedStyle(linkPanel()).pointerEvents == "auto", "On the card, its popup takes the mouse");
      const at = cardOnScreen(linkPanel());
      const before = await pageY(browser);
      await whimsyWheelAt(at.x + 40, at.y + 40, 3);
      await TestUtils.waitForCondition(() => frame.scrollTop > 0, "The card scrolls first");
      is(await pageY(browser), before, "...and the page doesn't");
      is(linkPanel().state, "open", "...and the card stays");

      // At its end: once that wheel run is over, the next goes to the page.
      frame.scrollTop = frame.scrollHeight;
      await TestUtils.waitForCondition(() => frame.scrollTop >= frame.scrollHeight - frame.clientHeight - 1, "The card is at its end");
      await TestUtils.waitForCondition(() => !WhimsyHoverCards.cardHoldsWheel(linkPanel()), "The card's wheel run is over");
      await pageScrolls(browser, "Past the card's end", () => whimsyWheelAt(at.x + 40, at.y + 40, 3));
      await TestUtils.waitForCondition(() => linkPanel().state == "closed", "...and the card closed");
    });
  } finally {
    await closeAll();
    await whimsyParkPointer();
  }
});

// One click on the tab beside an open tab card, where the card's
// see-through room overlaps the tab strip.
add_task(async function one_click_on_the_next_tab() {
  reset();
  const first = await BrowserTestUtils.openNewForegroundTab(gBrowser, PAGE + "?first");
  const hovered = await BrowserTestUtils.openNewForegroundTab(gBrowser, PAGE + "?hovered");
  const last = await BrowserTestUtils.openNewForegroundTab(gBrowser, LINKS);
  try {
    hoverTab(hovered);
    await openTabCard();
    const room = tabPanel().getOuterScreenRect();
    const t = first.getBoundingClientRect();
    const tabBox = { x: window.mozInnerScreenX + t.left, y: window.mozInnerScreenY + t.top, width: t.width, height: t.height };
    const left = Math.max(room.x, tabBox.x);
    const right = Math.min(room.x + room.width, tabBox.x + tabBox.width);
    const top = Math.max(room.y, tabBox.y);
    const bottom = Math.min(room.y + room.height, tabBox.y + tabBox.height);
    Assert.less(left, right, "The card's popup window overlaps the next tab across");
    Assert.less(top, bottom, "...and down");
    // A spot there on the tab itself, not its close button.
    let at = null;
    for (let x = left + 1; x < right - 1 && !at; x += 2) {
      const y = (top + bottom) / 2;
      const hit = document.elementFromPoint(x - window.mozInnerScreenX, y - window.mozInnerScreenY);
      if (hit?.closest?.("tab") == first && !hit.closest(".tab-close-button")) {
        at = { x, y };
      }
    }
    ok(at, "A spot on the tab under the card's room");
    whimsyMouseAt(at.x, at.y);
    await TestUtils.waitForCondition(() => gBrowser.selectedTab == first, "One click selected the tab");
  } finally {
    // The click left the pointer on the tab strip, where later tasks' new
    // tabs are laid out.
    pointerAway();
    await closeAll();
    BrowserTestUtils.removeTab(last);
    BrowserTestUtils.removeTab(hovered);
    BrowserTestUtils.removeTab(first);
  }
});

// Shots: the tab's card and the link's card, described with bullets, in
// light and dark.
add_task(async function shots() {
  reset();
  const tab = await BrowserTestUtils.openNewForegroundTab(gBrowser, PAGE);
  const other = await BrowserTestUtils.openNewForegroundTab(gBrowser, LINKS);
  try {
    await whimsyBothSchemes("w25-hover-card-tab", async () => {
      hoverTab(tab);
      const card = await openTabCard();
      await TestUtils.waitForCondition(() => tabPanel().hasAttribute("whimsy-open") && card.querySelector("ul.whimsy-hc-points"), "Described");
      await whimsySettled();
      const undo = whimsyStandInPopups();
      return async () => {
        undo();
        leaveTab(tab);
        await closeAll();
      };
    });
    await whimsyBothSchemes("w25-hover-card-link", async () => {
      await hoverLink(other.linkedBrowser);
      const card = await openLinkCard();
      await TestUtils.waitForCondition(() => linkPanel().hasAttribute("whimsy-open") && card.querySelector("ul.whimsy-hc-points"), "Described");
      await whimsySettled();
      const undo = whimsyStandInPopups();
      return async () => {
        undo();
        await closeAll();
      };
    });
  } finally {
    await closeAll();
    BrowserTestUtils.removeTab(other);
    BrowserTestUtils.removeTab(tab);
  }
});

// H.10: one switch, Settings › General › Hover cards, for tabs and links.
add_task(async function the_one_switch() {
  reset();
  Services.prefs.setBoolPref("whimsy.feature.hover-cards", false);
  try {
    const tab = gBrowser.selectedTab;
    hoverTab(tab);
    const tabs = WhimsyHoverCards.forWindow(window);
    ok(!tabs.timer && !tabs.isOpen, "Off: hovering a tab starts no card");
    host.enter({ source: "link", browser: gBrowser.selectedBrowser, url: PAGE, title: "A link", x: 200, y: 200, width: 80, height: 18 });
    ok(!host.target, "Off: hovering a link starts no card");
    leaveTab(tab);
  } finally {
    Services.prefs.setBoolPref("whimsy.feature.hover-cards", true);
  }

  await BrowserTestUtils.withNewTab("about:preferences#general", async browser => {
    const doc = browser.contentDocument;
    const checkbox = await TestUtils.waitForCondition(() => doc.getElementById("whimsyHoverCards"), "The switch is in Settings");
    const group = doc.getElementById("whimsyHoverGroup");
    ok(group.contains(checkbox), "In the Hover cards group");
    ok(["paneGeneral", "paneSync"].includes(group.dataset.category), "...in General");
    is(checkbox.getAttribute("preference"), "whimsy.feature.hover-cards", "One switch for tabs and links");
    ok(!doc.getElementById("whimsyHoverLinks"), "W23's link card switch is gone");
    ok(!doc.getElementById("whimsyAILinkPreviews"), "...and so is 5-second previews'");
    checkbox.scrollIntoView();
    is(checkbox.checked, true, "It starts on");
    checkbox.click();
    await TestUtils.waitForCondition(() => !Services.prefs.getBoolPref("whimsy.feature.hover-cards"), "Turning it off");
    checkbox.click();
    await TestUtils.waitForCondition(() => Services.prefs.getBoolPref("whimsy.feature.hover-cards"), "...and on again");
  });
});

// One description path, kept per page and container.
add_task(async function descriptions_are_cached_per_container() {
  reset();
  WhimsyAIReader.setTestReader((_url, { userContextId }) => {
    reads.push(userContextId);
    return `Account ${userContextId} private dashboard. `.repeat(10);
  });
  answer = ({ prompt }) => JSON.stringify({
    title: "Dashboard",
    description: prompt.includes("Account 1 private") ? "Account one." : "Account two.",
  });
  try {
    const url = PAGE + "?cache-isolation";
    is((await WhimsyAIPage.describe(url, { userContextId: 1 })).description, "Account one.", "First account");
    is((await WhimsyAIPage.describe(url, { userContextId: 2 })).description, "Account two.", "Second account never sees the first's");
    await WhimsyAIPage.describe(url, { userContextId: 1 });
    Assert.deepEqual(reads, [1, 2], "Each container keeps its own");
    is(asked.filter(described).length, 2, "asked as hover-card descriptions");
    is(asked[0].task, "preview", "through the router's preview task");
  } finally {
    WhimsyAIReader.setTestReader((url, options) => {
      reads.push({ url, ...options });
      return PAGE_TEXT;
    });
  }
});

// W29: a Gmail or Outlook tab's card shows its 3 newest inbox messages
// (via the existing connectors, never AI) instead of an AI description; no
// connector, or nowhere to go for it, falls back to an unread count or a
// Connect button. Locked space and screen-sharing keep the card to its
// picture, title and address, same as everything else off limits.

// Patches WhimsyTabs' own mail detection for `tab` alone, so these tests
// don't need a real network load of a mail host to exercise the card.
// Like waiting for ".whimsy-hc-extra" directly, but a timeout carries
// diagnostic state in its message (card contents, the panel's state, and
// what the connector stub currently answers) instead of just "timed out".
async function waitForExtra(card, label) {
  // TestUtils.waitForCondition rejects with a plain string, not an Error, so
  // this stringifies `error` directly rather than reading a `.message` that
  // doesn't exist on a string. The most useful fields come first because the
  // lane summary truncates long failure messages.
  return TestUtils.waitForCondition(() => card.querySelector(".whimsy-hc-extra"), label).catch(async error => {
    const list = await WhimsyConnectors.list().then(
      entries => JSON.stringify(entries),
      e => `list() rejected: ${e}`
    );
    throw new Error(
      `${error} | fillExtra calls=${JSON.stringify(fillExtraCalls)} | list()=${list} | ` +
        `isConnected=${card.isConnected} panel=${tabPanel()?.state}`
    );
  });
}

function stubMailTab(tab, { provider = "google", count = 0, matches = true } = {}) {
  const real = {
    provider: WhimsyTabs.mailProvider,
    count: WhimsyTabs.mailUnreadCount,
    matches: WhimsyTabs.mailAccountMatches,
  };
  WhimsyTabs.mailProvider = t => (t == tab ? provider : real.provider(t));
  WhimsyTabs.mailUnreadCount = t => (t == tab ? count : real.count(t));
  WhimsyTabs.mailAccountMatches = (t, account) => (t == tab ? matches : real.matches(t, account));
  return function restoreMailTab() {
    WhimsyTabs.mailProvider = real.provider;
    WhimsyTabs.mailUnreadCount = real.count;
    WhimsyTabs.mailAccountMatches = real.matches;
  };
}

// Patches WhimsyConnectors.list/recentInbox/connect; restore() undoes all three.
function stubConnectors({ entries = [], inbox = {}, connect = null } = {}) {
  const real = { list: WhimsyConnectors.list, recentInbox: WhimsyConnectors.recentInbox, connect: WhimsyConnectors.connect };
  let inboxCalls = 0;
  WhimsyConnectors.list = async () => entries;
  WhimsyConnectors.recentInbox = async id => {
    inboxCalls++;
    return inbox[id] ?? [];
  };
  WhimsyConnectors.connect = connect ?? (async () => {});
  const restore = function restoreConnectors() {
    WhimsyConnectors.list = real.list;
    WhimsyConnectors.recentInbox = real.recentInbox;
    WhimsyConnectors.connect = real.connect;
  };
  restore.inboxCalls = () => inboxCalls;
  return restore;
}

async function openMailTab(url = PAGE + "?mail-hover") {
  const tab = await BrowserTestUtils.openNewForegroundTab(gBrowser, url);
  // A native hover during loading can open a card before the mail stubs
  // exist. Close it so enter() doesn't reuse that same tab's ordinary card.
  await closeAll();
  return tab;
}

add_task(async function mail_hover_shows_three_newest_rows_and_no_ai_request() {
  reset();
  const tab = await openMailTab();
  const rows = [
    { from: "Ada", subject: "Standup notes", at: Date.now() - 1000, unread: true },
    { from: "Bo", subject: "Re: Lunch", at: Date.now() - 2000, unread: false },
    { from: "Cy", subject: "Invoice", at: Date.now() - 3000, unread: true },
  ];
  const restoreMail = stubMailTab(tab, { provider: "google", count: 5, matches: true });
  const restoreConnectors = stubConnectors({
    entries: [{ id: "google", connected: true, account: "me@gmail.com", status: "ok", scopes: [{ id: "gmail", on: true }] }],
    inbox: { google: rows },
  });
  try {
    hoverTab(tab);
    const card = await openTabCard();
    const extra = await TestUtils.waitForCondition(() => card.querySelector(".whimsy-hc-extra"), "The inbox block arrives");
    is(extra.dataset.kind, "rows", "Rows, not a count or a Connect button");
    const items = extra.querySelectorAll(".whimsy-hc-inbox-row");
    is(items.length, 3, "Exactly 3 rows");
    Assert.deepEqual([...items].map(li => li.querySelector(".whimsy-hc-inbox-from").textContent), ["Ada", "Bo", "Cy"],
      "Newest first, in the connector's own order");
    is(items[0].dataset.unread, "true", "The unread dot shows");
    ok(!items[1].dataset.unread, "...and only for unread rows");
    ok(!card.querySelector(".whimsy-hc-desc"), "No AI description on a mail tab");
    ok(!card.querySelector(".whimsy-hc-points"), "...and no bullets");
    is(asked.length, 0, "The AI was never asked (today's inbox never reaches it)");
    is(reads.length, 0, "Nothing was read for AI either");
  } finally {
    restoreConnectors();
    restoreMail();
    await closeAll();
    BrowserTestUtils.removeTab(tab);
  }
});

add_task(async function mail_hover_inbox_is_cached_for_60_seconds() {
  Services.obs.notifyObservers(null, "whimsy-connectors-changed");
  const realApi = WhimsyConnectors._api;
  let calls = 0;
  WhimsyConnectors._api = async (_id, path) => {
    calls++;
    if (path.includes("maxResults")) {
      return { messages: [{ id: "m1" }] };
    }
    return {
      payload: { headers: [{ name: "Subject", value: "Hi" }, { name: "From", value: "A" }, { name: "Date", value: "Mon, 1 Jan 2026 00:00:00 +0000" }] },
      labelIds: [],
    };
  };
  try {
    const first = await WhimsyConnectors.recentInbox("google");
    const afterFirst = calls;
    Assert.greater(afterFirst, 0, "The first call fetches from the connector");
    const second = await WhimsyConnectors.recentInbox("google");
    is(calls, afterFirst, "A second call within 60 seconds reuses the cached rows, not the API");
    Assert.deepEqual(second, first, "Same rows, from the cache");
  } finally {
    WhimsyConnectors._api = realApi;
    Services.obs.notifyObservers(null, "whimsy-connectors-changed");
  }
});

add_task(async function mail_hover_shows_connect_button_when_disconnected() {
  reset();
  const tab = await openMailTab();
  const restoreMail = stubMailTab(tab, { provider: "google", count: 0, matches: true });
  const calls = [];
  const restoreConnectors = stubConnectors({
    entries: [{ id: "google", connected: false, account: "", status: "off", scopes: [{ id: "gmail", on: true }] }],
    connect: async (win, id, options) => {
      calls.push({ win, id, options });
    },
  });
  try {
    hoverTab(tab);
    const card = await openTabCard();
    const extra = await waitForExtra(card, "An extra block arrives");
    is(extra.dataset.kind, "connect", "A Connect button, not a count");
    const btn = extra.querySelector(".whimsy-hc-connect");
    ok(btn, "The button is there");
    ok(btn.classList.contains("whimsy-surface-text-button"), "Styled with the shared quiet-button class");
    is(btn.dataset.provider, "google", "For the right provider");
    is(btn.getAttribute("data-l10n-id"), "whimsy-connectors-connect", "The existing Connect string, not new copy");
    is(asked.length, 0, "No AI description on a mail tab, connected or not");
    btn.click();
    await TestUtils.waitForCondition(() => calls.length == 1, "Clicking it starts that provider's connect flow");
    is(calls[0].id, "google", "...for Gmail");
    Assert.deepEqual(calls[0].options.scopes, ["gmail"], "...asking for the mail scope");
  } finally {
    restoreConnectors();
    restoreMail();
    await closeAll();
    BrowserTestUtils.removeTab(tab);
  }
});

add_task(async function mail_hover_falls_back_to_a_count_when_mismatched_or_expired() {
  reset();
  for (const entries of [
    [{ id: "google", connected: true, account: "someone-else@gmail.com", status: "ok", scopes: [{ id: "gmail", on: true }] }],
    [{ id: "google", connected: true, account: "me@gmail.com", status: "expired", scopes: [{ id: "gmail", on: true }] }],
  ]) {
    const tab = await openMailTab();
    const restoreMail = stubMailTab(tab, { provider: "google", count: 4, matches: entries[0].account == "me@gmail.com" });
    const restoreConnectors = stubConnectors({ entries, inbox: { google: [{ from: "X", subject: "Y", at: Date.now(), unread: true }] } });
    try {
      hoverTab(tab);
      const card = await openTabCard();
      const extra = await waitForExtra(card, "An extra block arrives");
      is(extra.dataset.kind, "count", `Count fallback for status ${entries[0].status}`);
      is(restoreConnectors.inboxCalls(), 0, "The inbox itself is never fetched for the wrong or expired account");
    } finally {
      restoreConnectors();
      restoreMail();
      await closeAll();
      BrowserTestUtils.removeTab(tab);
    }
  }
});

add_task(async function mail_hover_shows_nothing_extra_for_a_mail_host_without_a_connector() {
  // Yahoo, Proton, iCloud, and AOL: WhimsyTabs still reads an unread count
  // from the title (so the AI gets no description, same privacy rule), but
  // there's no connector for these, so mailProvider is null and the card
  // gets nothing extra at all -- no count, no Connect button.
  reset();
  const tab = await openMailTab();
  const restoreMail = stubMailTab(tab, { provider: null, count: 3 });
  const restoreConnectors = stubConnectors({});
  try {
    hoverTab(tab);
    const card = await openTabCard();
    await new Promise(r => setTimeout(r, 200));
    ok(!card.querySelector(".whimsy-hc-extra"), "Nothing extra for a no-connector mail host");
    ok(!card.querySelector(".whimsy-hc-desc"), "Still no AI description");
    is(asked.length, 0, "Nothing was asked");
  } finally {
    restoreConnectors();
    restoreMail();
    await closeAll();
    BrowserTestUtils.removeTab(tab);
  }
});

add_task(async function mail_hover_shows_empty_message_for_an_empty_inbox() {
  reset();
  const tab = await openMailTab();
  const restoreMail = stubMailTab(tab, { provider: "microsoft", count: 0, matches: true });
  const restoreConnectors = stubConnectors({
    entries: [{ id: "microsoft", connected: true, account: "me@outlook.com", status: "ok", scopes: [{ id: "outlook", on: true }] }],
    inbox: { microsoft: [] },
  });
  try {
    hoverTab(tab);
    const card = await openTabCard();
    const extra = await waitForExtra(card, "An extra block arrives");
    is(extra.dataset.kind, "empty", "The empty-inbox message, not rows or a count");
    is(extra.querySelector(".whimsy-hc-extra-note").getAttribute("data-l10n-id"), "whimsy-hover-card-inbox-empty");
  } finally {
    restoreConnectors();
    restoreMail();
    await closeAll();
    BrowserTestUtils.removeTab(tab);
  }
});

add_task(async function mail_hover_shows_nothing_on_a_locked_space() {
  reset();
  const tab = await openMailTab();
  const restoreMail = stubMailTab(tab, { provider: "google", count: 2, matches: true });
  let listCalls = 0;
  const restoreConnectors = stubConnectors({
    entries: [{ id: "google", connected: true, account: "me@gmail.com", status: "ok", scopes: [{ id: "gmail", on: true }] }],
  });
  const realList = WhimsyConnectors.list;
  WhimsyConnectors.list = async () => {
    listCalls++;
    return realList();
  };
  const originalOffLimits = WhimsyAIContext.isOffLimits;
  WhimsyAIContext.isOffLimits = t => (t == tab ? "locked" : originalOffLimits(t));
  try {
    hoverTab(tab);
    const card = await openTabCard();
    await new Promise(r => setTimeout(r, 200));
    ok(!card.querySelector(".whimsy-hc-extra"), "A locked space's card gets no inbox block");
    ok(!card.querySelector(".whimsy-hc-desc"), "...and no AI description");
    is(listCalls, 0, "The connector is never even consulted for a locked space");
    is(asked.length, 0, "Nothing was asked");
  } finally {
    WhimsyAIContext.isOffLimits = originalOffLimits;
    restoreConnectors();
    restoreMail();
    await closeAll();
    BrowserTestUtils.removeTab(tab);
  }
});

add_task(async function mail_hover_shows_nothing_while_screen_sharing() {
  reset();
  const { webrtcUI } = ChromeUtils.importESModule("resource:///modules/webrtcUI.sys.mjs");
  const tab = await openMailTab();
  const restoreMail = stubMailTab(tab, { provider: "google", count: 2, matches: true });
  let listCalls = 0;
  const realList = WhimsyConnectors.list;
  WhimsyConnectors.list = async () => {
    listCalls++;
    return [{ id: "google", connected: true, account: "me@gmail.com", status: "ok", scopes: [{ id: "gmail", on: true }] }];
  };
  const wasSharing = webrtcUI.sharingScreen;
  webrtcUI.sharingScreen = true;
  try {
    hoverTab(tab);
    const card = await openTabCard();
    await new Promise(r => setTimeout(r, 200));
    ok(!card.querySelector(".whimsy-hc-extra"), "Nothing private while the screen is shared");
    ok(!card.querySelector(".whimsy-hc-desc"), "...and no AI description");
    is(listCalls, 0, "The connector is never consulted while screen-sharing");
  } finally {
    webrtcUI.sharingScreen = wasSharing;
    WhimsyConnectors.list = realList;
    restoreMail();
    await closeAll();
    BrowserTestUtils.removeTab(tab);
  }
});

add_task(async function mail_hover_private_mail_tab_makes_no_connector_request() {
  reset();
  const tab = openWhimsyPrivateTab(window, { url: PAGE, force: true });
  await BrowserTestUtils.browserLoaded(tab.linkedBrowser, false, PAGE);
  const restoreMail = stubMailTab(tab, { provider: "google", count: 2, matches: true });
  let listCalls = 0;
  const realList = WhimsyConnectors.list;
  WhimsyConnectors.list = async () => {
    listCalls++;
    return [];
  };
  try {
    hoverTab(tab);
    const card = await openTabCard();
    const note = await TestUtils.waitForCondition(() => card.querySelector(".whimsy-hc-desc.is-note"), "A note");
    is(note.dataset.note, "private", "A private tab still just says it gets no description");
    await new Promise(r => setTimeout(r, 200));
    ok(!card.querySelector(".whimsy-hc-extra"), "No inbox block in a private tab either");
    is(listCalls, 0, "The connector is never consulted for a private tab");
  } finally {
    WhimsyConnectors.list = realList;
    restoreMail();
    await closeAll();
    BrowserTestUtils.removeTab(tab);
  }
});

// W30 S5: a hover is not a request. With a cloud provider, a tab that looks
// signed in (Sign out on the page, an inbox, an account cookie) gets a
// note instead of a description, and nothing is sent. The open tab is read
// in place (readTab, not the stubbed readUrl), so the page itself carries
// the sign-in hints: a "Sign out" link and a "Statements" title.
add_task(async function signed_in_tabs_stay_off_the_cloud() {
  reset();
  Services.obs.notifyObservers(null, "whimsy-ai-store-cleared");
  const cloud = Object.getOwnPropertyDescriptor(WhimsyAIProviders, "isCloud");
  Object.defineProperty(WhimsyAIProviders, "isCloud", { configurable: true, get: () => true });
  const tab = await BrowserTestUtils.openNewForegroundTab(gBrowser, ROOT + "whimsy_secfix_account.html");
  const other = await BrowserTestUtils.openNewForegroundTab(gBrowser, LINKS);
  // As in openMailTab: a native hover while the tabs loaded may have opened
  // a card (for a page still at about:blank, which gets no description).
  // Close it so enter() starts this tab's card afresh.
  await closeAll();
  try {
    hoverTab(tab);
    const card = await openTabCard();
    // The note follows a read of the background tab, which takes 2-5 s
    // and longer on a busy machine (WhimsyAIReader.readTab).
    const note = await TestUtils.waitForCondition(() => card.querySelector(".whimsy-hc-desc.is-note"), "A note", 100, 200);
    is(note.dataset.note, "signed-in", "A signed-in page isn't described by a cloud model");
    is(note.querySelector("span")?.getAttribute("data-l10n-id"), "whimsy-hover-card-signed-in", "and says so");
    ok(!card.querySelector(".whimsy-hc-points"), "...with no bullets");
    is(asked.filter(described).length, 0, "and nothing went to the model");
  } finally {
    await closeAll();
    Object.defineProperty(WhimsyAIProviders, "isCloud", cloud);
    Services.obs.notifyObservers(null, "whimsy-ai-store-cleared");
    BrowserTestUtils.removeTab(other);
    BrowserTestUtils.removeTab(tab);
  }
});
