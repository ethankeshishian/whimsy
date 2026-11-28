/* Any copyright is dedicated to the Public Domain.
   https://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

// W32 Elaris E2: Heavy Tabs says what sleeping tabs free and why each tab
// slept or stays awake. WhimsyTabSleep is the record every sleep path
// feeds: putting a tab to sleep by hand says "you", a space's sleep says
// "space", and the low-memory unloader (E1) stages "memory" with its size.

const { WhimsyHeavyTabs } = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsyHeavyTabs.sys.mjs");
const { WhimsyTabSleep } = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsyTabSleep.sys.mjs");

const MB = 1024 * 1024;
const startTabs = new Set(gBrowser.tabs);
registerCleanupFunction(() => {
  for (const tab of gBrowser.tabs.filter(t => !startTabs.has(t))) {
    if (tab.isConnected && !tab.closing) {
      BrowserTestUtils.removeTab(tab);
    }
  }
});

async function backgroundTab(url) {
  const tab = BrowserTestUtils.addTab(gBrowser, url);
  await BrowserTestUtils.browserLoaded(tab.linkedBrowser);
  return tab;
}

async function sleepByHand(tab) {
  await gBrowser.explicitUnloadTabs([tab]);
  await TestUtils.waitForCondition(() => !tab.linkedPanel, "The tab is asleep");
}

async function openSheet() {
  const shown = BrowserTestUtils.waitForEvent(document, "popupshown", true, e => e.target.id == "whimsyHeavyTabsPanel");
  WhimsyHeavyTabs.openPanel(window);
  await shown;
  return document.getElementById("whimsyHeavyTabsPanel");
}

async function closeSheet(panel) {
  const hidden = BrowserTestUtils.waitForEvent(panel, "popuphidden");
  EventUtils.synthesizeKey("KEY_Escape", {}, window);
  await hidden;
}

function lineFor(panel, tab) {
  return [...panel.querySelectorAll(".whimsy-sheet-line")].find(l => l._whimsyTab == tab);
}

add_task(async function test_sleeping_by_hand_says_you_and_its_size() {
  ok(WhimsyTabSleep.enabled, "Sleep reasons are on by default");
  const tab = await backgroundTab("https://example.com/?sleep-you");
  is(WhimsyTabSleep.sleptReason(tab), null, "An awake tab has no sleep reason");
  await sleepByHand(tab);
  is(WhimsyTabSleep.sleptReason(tab), "you", "Sleeping it by hand says you put it to sleep");
  const { bytes } = WhimsyTabSleep.record(tab);
  ok(bytes > 0, `Its share of its process was measured before it slept (${bytes})`);
  ok(WhimsyTabSleep.sleepingTabs(window).includes(tab), "It is listed as sleeping");
  ok(WhimsyTabSleep.freedBytes(window) >= bytes, "Its size counts toward the total freed");

  // Opening it wakes it, and the record goes.
  gBrowser.selectedTab = tab;
  await TestUtils.waitForCondition(() => tab.linkedPanel, "It wakes when selected");
  is(WhimsyTabSleep.record(tab), null, "A woken tab has no sleep record");
  ok(!WhimsyTabSleep.sleepingTabs(window).includes(tab), "...and isn't listed as sleeping");
  BrowserTestUtils.removeTab(tab);
});

add_task(async function test_sleeping_a_space_says_space() {
  const space = await gZenWorkspaces.createAndSaveWorkspace("Sleep Reasons", undefined, true);
  registerCleanupFunction(() => gZenWorkspaces.removeWorkspace(space.uuid));
  const tab = await backgroundTab("https://example.com/?sleep-space");
  gZenWorkspaces.moveTabToWorkspace(tab, space.uuid);
  await gZenWorkspaces.unloadAllOtherWorkspaces();
  await TestUtils.waitForCondition(() => !tab.linkedPanel, "The other space's tab is asleep");
  is(WhimsyTabSleep.sleptReason(tab), "space", "A space put to sleep says so");

  BrowserTestUtils.removeTab(tab);
});

add_task(async function test_a_staged_reason_and_size_is_kept() {
  // The interface the low-memory unloader (E1) uses.
  const tab = await backgroundTab("https://example.com/?sleep-memory");
  WhimsyTabSleep.stage(tab, "memory", 300 * MB);
  ok(gBrowser.discardBrowser(tab), "The tab is discarded");
  is(WhimsyTabSleep.sleptReason(tab), "memory", "It slept when memory ran low");
  is(WhimsyTabSleep.record(tab).bytes, 300 * MB, "...with the size it was given");

  // A tab discarded by anything else is still listed, with no reason.
  const other = await backgroundTab("https://example.com/?sleep-unknown");
  ok(gBrowser.discardBrowser(other), "Another tab is discarded with no reason given");
  ok(WhimsyTabSleep.record(other), "It is recorded as sleeping");
  is(WhimsyTabSleep.sleptReason(other), null, "...with no reason");

  // An unknown reason is ignored.
  const third = await backgroundTab("https://example.com/?sleep-bogus");
  WhimsyTabSleep.stage(third, "bogus", MB);
  ok(gBrowser.discardBrowser(third), "A third tab is discarded");
  is(WhimsyTabSleep.sleptReason(third), null, "A reason Whimsy doesn't know isn't kept");
  for (const t of [tab, other, third]) {
    BrowserTestUtils.removeTab(t);
  }
});

add_task(async function test_why_a_tab_stays_awake() {
  const tab = await backgroundTab("https://example.com/?awake");
  is(WhimsyTabSleep.awakeReason(tab), null, "A plain background tab could sleep");
  is(WhimsyTabSleep.awakeReason(gBrowser.selectedTab), null, "The tab you're on gives no reason");

  tab._whimsyFormUndiscardable = true;
  is(WhimsyTabSleep.awakeReason(tab), "typing", "Unsent text keeps it awake");
  delete tab._whimsyFormUndiscardable;

  tab.setAttribute("pictureinpicture", "true");
  is(WhimsyTabSleep.awakeReason(tab), "pip", "Picture-in-Picture keeps it awake");
  tab.removeAttribute("pictureinpicture");

  tab.setAttribute("sharing", "camera");
  is(WhimsyTabSleep.awakeReason(tab), "call", "A camera or microphone means a call");
  tab.setAttribute("sharing", "screen");
  is(WhimsyTabSleep.awakeReason(tab), "screen", "Sharing the screen says so");
  tab.removeAttribute("sharing");

  gBrowser.pinTab(tab);
  is(WhimsyTabSleep.awakeReason(tab), "pinned", "A pinned tab stays awake");
  gBrowser.unpinTab(tab);
  is(WhimsyTabSleep.awakeReason(tab), null, "...and no longer once unpinned");
  BrowserTestUtils.removeTab(tab);
});

// Frame e2a: the total leads, awake rows say why after the site, and the
// Sleeping group comes last with each tab's size and reason.
add_task(async function test_the_sheet_shows_total_reasons_and_sleeping_group() {
  const asleep = await backgroundTab("https://example.com/?sheet-asleep");
  await sleepByHand(asleep);
  const pinned = await backgroundTab("https://example.org/?sheet-pinned");
  gBrowser.pinTab(pinned);

  const panel = await openSheet();
  await TestUtils.waitForCondition(() => panel.querySelector(".whimsy-heavy-tabs-sleeping"), "The Sleeping group renders");
  const body = panel.querySelector(".whimsy-sheet-body");

  const total = body.querySelector(".whimsy-heavy-tabs-freed");
  ok(total, "A total line shows");
  is(body.firstElementChild, total, "...first in the list");
  const totalL10n = document.l10n.getAttributes(total.querySelector("label"));
  is(totalL10n.id, "whimsy-heavy-tabs-freed", "It says what sleeping tabs free");
  is(totalL10n.args.size, WhimsyHeavyTabs.formatBytes(WhimsyTabSleep.freedBytes(window)), "...summed from the sleeping tabs");

  const sleepingCaption = body.querySelector(".whimsy-heavy-tabs-sleeping");
  const count = document.l10n.getAttributes(sleepingCaption.querySelector(".whimsy-sheet-caption-detail"));
  is(count.id, "whimsy-heavy-tabs-sleeping-count", "The Sleeping caption counts its tabs");
  is(count.args.count, WhimsyTabSleep.sleepingTabs(window).length, "...all of them");
  is(sleepingCaption.previousElementSibling?.localName, "toolbarseparator", "A line sets the group apart");

  const asleepLine = lineFor(panel, asleep);
  ok(asleepLine?.classList.contains("whimsy-heavy-tabs-asleep"), "The sleeping tab has a row in the group");
  ok(
    sleepingCaption.compareDocumentPosition(asleepLine) & Node.DOCUMENT_POSITION_FOLLOWING,
    "...after the Sleeping caption"
  );
  const sub = document.l10n.getAttributes(asleepLine.querySelector(".whimsy-sheet-item-subtitle"));
  is(sub.id, "whimsy-heavy-tabs-row-slept", "Its row says why it slept");
  Assert.deepEqual(sub.args, { host: "example.com", reason: "you" }, "...after its site");
  ok(/\d+ (MB|GB)/.test(asleepLine.querySelector(".whimsy-sheet-item-detail")?.value), "...and how much it freed");
  ok(asleepLine.querySelector(".whimsy-heavy-tabs-close"), "It can be closed from the row");

  await TestUtils.waitForCondition(() => lineFor(panel, pinned), "The pinned tab has a row");
  const pinnedLine = lineFor(panel, pinned);
  is(pinnedLine.dataset.awakeReason, "pinned", "The pinned tab says why it stays awake");
  const awakeSub = document.l10n.getAttributes(pinnedLine.querySelector(".whimsy-sheet-item-subtitle"));
  is(awakeSub.id, "whimsy-heavy-tabs-row-awake", "...with the awake line");
  is(awakeSub.args.reason, "pinned", "...naming the reason");
  ok(
    pinnedLine.compareDocumentPosition(sleepingCaption) & Node.DOCUMENT_POSITION_FOLLOWING,
    "Awake rows come before the Sleeping group"
  );
  const subtitle = await document.l10n.formatValue("whimsy-heavy-tabs-row-awake", { host: "example.org", reason: "pinned" });
  is(subtitle, "example.org · Stays awake: pinned", "The awake line reads as drawn");
  const slept = await document.l10n.formatValue("whimsy-heavy-tabs-row-slept", { host: "github.com", reason: "you" });
  is(slept, "github.com · You put it to sleep", "The sleeping line reads as drawn");

  // Clicking a sleeping row opens it.
  const hidden = BrowserTestUtils.waitForEvent(panel, "popuphidden");
  asleepLine.querySelector(".whimsy-heavy-tabs-row").doCommand();
  await hidden;
  is(gBrowser.selectedTab, asleep, "Clicking a sleeping row opens its tab");
  await TestUtils.waitForCondition(() => asleep.linkedPanel, "...and wakes it");

  gBrowser.unpinTab(pinned);
  BrowserTestUtils.removeTab(pinned);
  BrowserTestUtils.removeTab(asleep);
});

add_task(async function test_switch_off_hides_the_new_lines() {
  const asleep = await backgroundTab("https://example.com/?sheet-off");
  await sleepByHand(asleep);
  await SpecialPowers.pushPrefEnv({ set: [["whimsy.feature.sleep-reasons", false]] });
  const panel = await openSheet();
  await TestUtils.waitForCondition(() => panel.querySelector(".whimsy-heavy-tabs-group"), "Process captions render");
  ok(!panel.querySelector(".whimsy-heavy-tabs-freed"), "No total with the switch off");
  ok(!panel.querySelector(".whimsy-heavy-tabs-sleeping"), "...and no Sleeping group");
  await closeSheet(panel);
  await SpecialPowers.popPrefEnv();
  BrowserTestUtils.removeTab(asleep);
});
