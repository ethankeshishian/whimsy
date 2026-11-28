/* Any copyright is dedicated to the Public Domain.
   https://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

// W32 perf (P4, plan §4.2): WhimsyPageHub hears the load, pointer, focus,
// and right-click events of the routed feature actors, and creates a
// feature's actor (loading its module into the page's process) only when
// that feature could act on the event. This checks that a page that never
// gives a feature anything to do never gets its actor, and that each feature
// still gets its actor, and acts, the moment it has something to do.

const { ROUTES, HUB_EVENTS } = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsyPageHub.sys.mjs");
const { WhimsyFieldEditor } = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsyFieldEditor.sys.mjs");

const DIR = getRootDirectory(gTestPath).replace("chrome://mochitests/content", "https://example.com");
const PAGE = DIR + "whimsy_page_hub.html";
const SCAM = DIR + "whimsy_page_hub_scam.html";
// The scam check watches every page from the moment it shows (the parent
// decides), so it's the one routed actor every page gets; the others are
// created only when their feature has something to do.
const ALWAYS = ["WhimsyScamCheck"];
const ROUTED = ROUTES.map(([name]) => name).filter(name => !ALWAYS.includes(name));

// Every pref a routed feature's test reads, off unless a task turns it on.
const QUIET = [
  ["whimsy.feature.ai-scam-warning", false],
  ["whimsy.feature.image-text", false],
  ["whimsy.feature.svg-save", false],
  ["whimsy.feature.totp", false],
  ["whimsy.feature.email-aliases", false],
  ["whimsy.feature.hover-cards", false],
];

// The routed actors that exist in the tab's top document.
function existing(browser, names = ROUTED) {
  return SpecialPowers.spawn(browser, [names], names =>
    names.filter(name => {
      try {
        return !!content.windowGlobalChild.getExistingActor(name);
      } catch {
        return false;
      }
    })
  );
}

function hubExists(browser) {
  return SpecialPowers.spawn(browser, [], () => !!content.windowGlobalChild.getExistingActor("WhimsyPageHub"));
}

function focus(browser, id) {
  return SpecialPowers.spawn(browser, [id], target => content.document.getElementById(target).focus());
}

async function open(prefs = []) {
  await SpecialPowers.pushPrefEnv({ set: [...QUIET, ...prefs] });
  const tab = await BrowserTestUtils.openNewForegroundTab(gBrowser, PAGE);
  return tab;
}

async function close(tab) {
  BrowserTestUtils.removeTab(tab);
  await SpecialPowers.popPrefEnv();
}

add_task(async function hub_routes_only_events_registered_with_the_same_options() {
  for (const [name, events] of ROUTES) {
    for (const type of events) {
      ok(type in HUB_EVENTS, `${name}: the hub listens for ${type}`);
    }
  }
  // The routed actors no longer register their routed events themselves,
  // so a page gets each one only through the hub.
  Assert.deepEqual(
    Object.keys(HUB_EVENTS).sort(),
    ["DOMContentLoaded", "contextmenu", "focusin", "focusout", "mouseover", "pageshow"],
    "The hub hears exactly the routed events"
  );
});

add_task(async function a_page_with_nothing_to_do_gets_no_feature_actors() {
  const tab = await open();
  const browser = tab.linkedBrowser;
  ok(await hubExists(browser), "The page hub is in the page");
  Assert.deepEqual(await existing(browser, ALWAYS), ALWAYS, "The scam check watches the page even with its warning off");
  Assert.deepEqual(await existing(browser), [], "Loading a page creates no routed feature actor");

  await focus(browser, "button");
  Assert.deepEqual(await existing(browser), [], "Focusing a button creates none");

  await BrowserTestUtils.synthesizeMouseAtCenter("#plain", { type: "mousemove" }, browser);
  Assert.deepEqual(await existing(browser), [], "Hovering plain text creates none");

  await focus(browser, "email");
  Assert.deepEqual(await existing(browser), [], "With e-mail aliases and codes off, an e-mail field creates none");
  await close(tab);
});

add_task(async function focus_creates_the_actors_that_can_act() {
  const tab = await open([
    ["whimsy.feature.email-aliases", true],
    ["whimsy.email-aliases.button", true],
    ["whimsy.feature.totp", true],
  ]);
  const browser = tab.linkedBrowser;
  await focus(browser, "button");
  Assert.deepEqual(await existing(browser), [], "A button gives no feature anything to do");

  await focus(browser, "email");
  const onEmail = await existing(browser);
  ok(onEmail.includes("WhimsyEmailAliases"), "An e-mail field creates the e-mail aliases actor");
  ok(onEmail.includes("WhimsyTOTP"), "and the code-fill actor (it reads every input)");
  ok(!onEmail.includes("WhimsyFieldEditor"), "but not the field editor (a one-line field)");

  await focus(browser, "notes");
  ok((await existing(browser)).includes("WhimsyFieldEditor"), "A text area creates the field editor actor");
  // The fresh actor acted on that same focus: the parent heard "Qualified".
  await TestUtils.waitForCondition(() => WhimsyFieldEditor.qualifiedFor(browser), "The field editor reports the text area");

  // Once it exists, it hears focus leaving through the hub too.
  await focus(browser, "button");
  await TestUtils.waitForCondition(() => !WhimsyFieldEditor.qualifiedFor(browser), "and the focus leaving it");
  await close(tab);
});

add_task(async function hovering_a_link_creates_the_link_actors() {
  const tab = await open([["whimsy.feature.hover-cards", true]]);
  const browser = tab.linkedBrowser;
  await BrowserTestUtils.synthesizeMouseAtCenter("#plain", { type: "mousemove" }, browser);
  const before = await existing(browser);
  ok(!before.includes("WhimsyPeople") && !before.includes("WhimsyAIPreview"), "Plain text creates no link actor");

  await BrowserTestUtils.synthesizeMouseAtCenter("#link", { type: "mousemove" }, browser);
  await TestUtils.waitForCondition(async () => {
    const now = await existing(browser);
    return now.includes("WhimsyPeople") && now.includes("WhimsyAIPreview");
  }, "Hovering a link creates the people and hover-card actors");
  await BrowserTestUtils.synthesizeMouseAtCenter("#plain", { type: "mousemove" }, browser);
  await close(tab);
});

add_task(async function right_click_creates_only_enabled_features() {
  const popup = document.getElementById("contentAreaContextMenu");
  const rightClick = async browser => {
    const shown = BrowserTestUtils.waitForPopupEvent(popup, "shown");
    await BrowserTestUtils.synthesizeMouseAtCenter("#plain", { type: "contextmenu", button: 2 }, browser);
    await shown;
    const hidden = BrowserTestUtils.waitForPopupEvent(popup, "hidden");
    popup.hidePopup();
    await hidden;
  };

  let tab = await open();
  await rightClick(tab.linkedBrowser);
  let now = await existing(tab.linkedBrowser);
  ok(!now.includes("WhimsySvgSave"), "With SVG saving off, a right-click creates no SVG actor");
  ok(!now.includes("WhimsyTOTP"), "With codes off, it creates no code-fill actor");
  await close(tab);

  tab = await open([["whimsy.feature.svg-save", true]]);
  await rightClick(tab.linkedBrowser);
  now = await existing(tab.linkedBrowser);
  ok(now.includes("WhimsySvgSave"), "With SVG saving on, a right-click creates the SVG actor");
  ok(!now.includes("WhimsyTOTP"), "and still no code-fill actor");
  await close(tab);
});

add_task(async function load_creates_the_image_text_actor_when_on() {
  const tab = await open([["whimsy.feature.image-text", true]]);
  ok((await existing(tab.linkedBrowser)).includes("WhimsyImageText"), "With image text on, a page load creates its actor");
  await close(tab);
});

// On dev before the hub, the scam check watched every page from pageshow
// whatever the prefs, so turning AI on mid-page still caught a form the
// page drew after that. It still does.
add_task(async function turning_ai_on_mid_page_still_checks_a_late_form() {
  const { WhimsyScamCheck } = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsyScamCheck.sys.mjs");
  await SpecialPowers.pushPrefEnv({
    set: [
      ["whimsy.feature.ai-hints", false],
      ["whimsy.feature.ai-scam-warning", true],
      ["whimsy.ai.enabled", false],
    ],
  });
  WhimsyScamCheck._visitCount = () => 0;
  const tab = await BrowserTestUtils.openNewForegroundTab(gBrowser, SCAM);
  const browser = tab.linkedBrowser;
  Assert.deepEqual(await existing(browser, ALWAYS), ALWAYS, "The page is watched while AI is off");

  await SpecialPowers.pushPrefEnv({ set: [["whimsy.ai.enabled", true]] });
  await SpecialPowers.spawn(browser, [], () => {
    content.document.getElementById("main").insertAdjacentHTML(
      "beforeend",
      '<form onsubmit="return false"><label>Account email<input type="email"></label><label>Password<input type="password"></label><button>Verify now</button></form>'
    );
  });
  const box = gBrowser.getNotificationBox(browser);
  await TestUtils.waitForCondition(
    () => box.getNotificationWithValue("whimsy-scam-warning"),
    "The form drawn after AI came on gets the scam warning"
  );
  WhimsyScamCheck._visitCount = null;
  BrowserTestUtils.removeTab(tab);
  await SpecialPowers.popPrefEnv();
  await SpecialPowers.popPrefEnv();
});
