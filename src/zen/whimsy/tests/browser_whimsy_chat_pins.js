/* Any copyright is dedicated to the Public Domain.
   https://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

// W32 ask-3: pins and unread in the Chats list. A Pinned section leads;
// hovering a row shows its one pin button; a chat that finished while you
// were elsewhere has a dot and a bold title until you open it.

const { WhimsyChatPanel } = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsyChatPanel.sys.mjs");
const { WhimsyChatThreads } = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsyChatThreads.sys.mjs");
const { WhimsyChat } = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsyChat.sys.mjs");
const { WhimsyAIProviders } = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsyAIProviders.sys.mjs");
const { WhimsyAIStore } = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsyAIStore.sys.mjs");
const { WhimsyAIContext } = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsyAIContext.sys.mjs");

const PAGE_A = "https://example.com/?pins-a";
const PAGE_B = "https://example.org/?pins-b";

const chat = () => WhimsyChatPanel.forWindow(window);
const el = () => document.getElementById("whimsy-chat");
const part = sel => el().querySelector(sel);
const parts = sel => [...el().querySelectorAll(sel)];
const row = id => part(`.whimsy-chat-conv-row[data-thread-id="${id}"]`);

let release = null;

async function settle() {
  await TestUtils.waitForCondition(() => el().getAnimations({ subtree: true }).every(a => a.playState != "running"), "The panel's motion has finished");
}

async function freshStore() {
  await WhimsyAIStore._resetForTesting(PathUtils.join(PathUtils.tempDir, "whimsy-chat-pins-" + Math.random().toString(16).slice(2)));
}

async function openChat() {
  if (!chat().isOpen) {
    EventUtils.synthesizeKey("e", { accelKey: true });
  }
  await TestUtils.waitForCondition(() => chat().isOpen && chat().ready, "Chat is open");
  await settle();
}

async function closeChat() {
  if (chat().isOpen) {
    chat().close({ reason: "key" });
    await settle();
  }
}

async function openList() {
  EventUtils.synthesizeMouseAtCenter(part("#whimsy-chat-list-button"), {});
  await TestUtils.waitForCondition(() => chat().listOpen && parts(".whimsy-chat-conv").length, "The Chats list is open");
  await settle();
}

add_setup(async function () {
  registerCleanupFunction(() => Services.prefs.clearUserPref("whimsy.ai.hints.seen"));
  await SpecialPowers.pushPrefEnv({ set: [["whimsy.ai.enabled", true], ["whimsy.feature.ai-hints", false]] });
  WhimsyAIProviders.setTestProvider(async function* (provider, request) {
    yield { type: "text", delta: "Answer to " };
    if (release) {
      await release.promise;
    }
    yield { type: "text", delta: request.lastUserText };
  });
  WhimsyAIProviders.setOrder(["claude"]);
  registerCleanupFunction(async () => {
    await closeChat();
    WhimsyAIProviders.setTestProvider(null);
    Services.prefs.clearUserPref("whimsy.ai.order");
    await WhimsyAIStore._resetForTesting(null);
  });
});

add_task(async function pinned_section_leads_in_pin_order() {
  await freshStore();
  const tab = await BrowserTestUtils.openNewForegroundTab(gBrowser, PAGE_A);
  const now = Date.now();
  const trip = await WhimsyAIStore.createThread({ kind: "cmdbar", title: "Trip plan for Lisbon", updated: now - 86400000 });
  const metrics = await WhimsyAIStore.createThread({ kind: "routine", title: "Weekly metrics routine", updated: now - 3600000 });
  const desks = await WhimsyAIStore.createThread({ kind: "cmdbar", title: "Compare standing desks", updated: now - 7200000 });
  await WhimsyChatThreads.setPinned(trip.id, true);
  await WhimsyChatThreads.setPinned(metrics.id, true);
  is((await WhimsyAIStore.thread(trip.id)).updated, now - 86400000, "Pinning keeps the chat's time");

  let list = await WhimsyChatThreads.list(window, {});
  Assert.deepEqual(list.pinned.map(t => t.id), [trip.id, metrics.id], "Pinned, in the order they were pinned");
  ok(!list.routines.some(t => t.id == metrics.id) && !list.all.some(t => t.id == trip.id), "and only there");
  Assert.deepEqual(list.all.map(t => t.id), [desks.id], "The rest stay in their sections");

  await openChat();
  await openList();
  const labels = parts(".whimsy-chat-group-label").map(l => l.getAttribute("data-l10n-id"));
  is(labels[0], "whimsy-chat-list-pinned", "The Pinned section leads the list");
  const pin = row(desks.id).querySelector(".whimsy-chat-conv-pin");
  is(pin.getAttribute("data-l10n-id"), "whimsy-chat-list-pin", "Each row has one pin button");
  is(getComputedStyle(pin).opacity, "0", "hidden until the row is hovered");
  is(row(desks.id).querySelectorAll("button").length, 2, "the row and its pin, nothing more");
  is(row(trip.id).querySelector(".whimsy-chat-conv-pin").getAttribute("data-l10n-id"), "whimsy-chat-list-unpin", "A pinned row offers Unpin");

  EventUtils.synthesizeMouseAtCenter(row(desks.id).querySelector(".whimsy-chat-conv"), { type: "mousemove" });
  await TestUtils.waitForCondition(() => getComputedStyle(row(desks.id).querySelector(".whimsy-chat-conv-pin")).opacity == "1", "Hovering shows the pin");
  is(getComputedStyle(row(desks.id).querySelector(".whimsy-chat-conv-time")).visibility, "hidden", "in place of the time");
  EventUtils.synthesizeMouseAtCenter(row(desks.id).querySelector(".whimsy-chat-conv-pin"), {});
  await TestUtils.waitForCondition(async () => (await WhimsyAIStore.thread(desks.id)).pinned, "Pin pins it");
  await TestUtils.waitForCondition(() => row(desks.id)?.closest(".whimsy-chat-list-body") &&
    parts(".whimsy-chat-conv").map(c => c.dataset.threadId).indexOf(desks.id) == 2, "It moves to the end of Pinned");
  ok(chat().listOpen, "The list stays open");

  row(trip.id).querySelector(".whimsy-chat-conv-pin").focus();
  EventUtils.synthesizeKey("KEY_Enter");
  await TestUtils.waitForCondition(async () => !(await WhimsyAIStore.thread(trip.id)).pinned, "Unpin unpins it");
  list = await WhimsyChatThreads.list(window, {});
  ok(list.all.some(t => t.id == trip.id), "back in its section");
  await TestUtils.waitForCondition(() => document.activeElement?.classList.contains("whimsy-chat-conv-pin") &&
    document.activeElement.parentElement.dataset.threadId == trip.id, "Focus stays on its pin button");

  await SpecialPowers.pushPrefEnv({ set: [["whimsy.feature.ai-chat-pins", false]] });
  list = await WhimsyChatThreads.list(window, {});
  ok(!list.pinned.length, "With the feature off, nothing is pinned");
  await SpecialPowers.popPrefEnv();
  await closeChat();
  BrowserTestUtils.removeTab(tab);
});

add_task(async function finished_elsewhere_is_unread_until_opened() {
  await freshStore();
  const a = await BrowserTestUtils.openNewForegroundTab(gBrowser, PAGE_A);
  const b = await BrowserTestUtils.openNewForegroundTab(gBrowser, PAGE_B);
  await BrowserTestUtils.switchTab(gBrowser, a);
  await openChat();

  // An answer that lands while you're on another tab.
  release = Promise.withResolvers();
  chat().composer.focus();
  EventUtils.sendString("slow question");
  EventUtils.synthesizeKey("KEY_Enter");
  await TestUtils.waitForCondition(() => chat().thread?.id && !chat().thread.draft, "The chat is saved");
  const threadId = chat().thread.id;
  await BrowserTestUtils.switchTab(gBrowser, b);
  await TestUtils.waitForCondition(() => chat().thread?.id != threadId, "Tab B's chat shows");
  release.resolve();
  release = null;
  await TestUtils.waitForCondition(async () => (await WhimsyAIStore.thread(threadId))?.unread, "The answer landed unread");

  await openList();
  const r = row(threadId);
  ok(r.querySelector(".whimsy-chat-conv[unread]"), "The row is unread");
  const dot = r.querySelector(".whimsy-chat-conv-dot:not([data-none])");
  is(dot?.getAttribute("data-l10n-id"), "whimsy-chat-list-unread", "with a dot labelled Unread");
  is(getComputedStyle(r.querySelector(".whimsy-chat-conv-title")).fontWeight, "600", "and a bold title");

  // Something you're looking at is never unread.
  await WhimsyChat.finished(threadId);
  EventUtils.synthesizeMouseAtCenter(r.querySelector(".whimsy-chat-conv"), {});
  await TestUtils.waitForCondition(() => chat().thread?.id == threadId && !chat().listOpen, "Opening it shows the chat");
  await TestUtils.waitForCondition(async () => !(await WhimsyAIStore.thread(threadId)).unread, "and reads it");
  await WhimsyChat.finished(threadId);
  ok(!(await WhimsyAIStore.thread(threadId)).unread, "A chat on screen doesn't turn unread");

  // A routine or background task that finishes while chat is closed.
  await closeChat();
  const routine = await WhimsyAIStore.createThread({ kind: "routine", title: "Weekly metrics routine" });
  await WhimsyChat.finished(routine.id);
  ok((await WhimsyAIStore.thread(routine.id)).unread, "A routine that ran while chat was closed is unread");
  await SpecialPowers.pushPrefEnv({ set: [["whimsy.feature.ai-chat-pins", false]] });
  const other = await WhimsyAIStore.createThread({ kind: "routine", title: "Daily brief" });
  await WhimsyChat.finished(other.id);
  ok(!(await WhimsyAIStore.thread(other.id)).unread, "With the feature off, nothing turns unread");
  await SpecialPowers.popPrefEnv();

  BrowserTestUtils.removeTab(a);
  BrowserTestUtils.removeTab(b);
});
