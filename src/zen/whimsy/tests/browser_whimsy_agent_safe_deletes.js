/* Any copyright is dedicated to the Public Domain.
   https://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

// W32 ask-2: safe deletes. The agent counts before it deletes; the pause
// says how many, what's kept, and where they go (or that the site has no
// trash). Once it ran, the card is the step line, with Undo when the site
// keeps deleted items.

const { WhimsyAI } = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsyAI.sys.mjs");
const { WhimsyClaude } = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsyClaude.sys.mjs");
const { WhimsyAgentTasks } = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsyAgentTasks.sys.mjs");
const { WhimsyAgentGuard } = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsyAgentGuard.sys.mjs");
const { WhimsyChatPanel } = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsyChatPanel.sys.mjs");
const { WhimsyChatAgent } = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsyChatAgent.sys.mjs");
const { WhimsyAIProviders } = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsyAIProviders.sys.mjs");
const { WhimsyAIStore } = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsyAIStore.sys.mjs");

const ROOT = getRootDirectory(gTestPath).replace("chrome://mochitests/content", "https://example.com");
const SEND = ROOT + "whimsy_agent_send.html";
const ARTICLE = ROOT + "whimsy_chat_article.html";
const JIRA = { count: 14, things: "emails", deletes: "14 emails from Jira, older than 30 days", keeps: "2 starred emails", trash: "Trash" };
const DRAFTS = { count: 3, things: "drafts", deletes: "3 drafts from 2024", keeps: "1 draft from this week", trash: "" };

const textOf = result => result.content.filter(c => c.type == "text").map(c => c.text).join("\n");
const own = (task, name, args = {}) => WhimsyClaude.callTool(name, args, { taskId: task.id });
const waitForPause = (task, kind) =>
  TestUtils.waitForCondition(() => task.pause && !task.pause.choice && task.pause.kind == kind && task.pause, `The task pauses (${kind})`);
const valueOf = (preview, label) => preview.fields.find(f => f.label == label)?.value;
const resultOf = tab => SpecialPowers.spawn(tab.linkedBrowser, [], () => content.document.getElementById("result").textContent);
const chat = () => WhimsyChatPanel.forWindow(window);
const el = () => document.getElementById("whimsy-chat");
const part = sel => el().querySelector(sel);
const parts = sel => [...el().querySelectorAll(sel)];

let calls = [];

add_setup(async function () {
  await SpecialPowers.pushPrefEnv({ set: [["whimsy.ai.enabled", true], ["whimsy.feature.ai-hints", false], ["whimsy.ai.order", "claude"], ["whimsy.ai.off", ""]] });
  WhimsyAgentGuard._setSiteKnownForTesting(() => true);
  WhimsyAIProviders.setTestProvider(async function* (provider, request) {
    calls.push({ provider, request });
    if (request.system.includes("browser agent, carrying out")) {
      yield { type: "text", delta: JSON.stringify({ done: "Restored." }) };
      return;
    }
    yield { type: "text", delta: "Answer to " + request.lastUserText };
  });
  registerCleanupFunction(async () => {
    WhimsyAgentGuard._setSiteKnownForTesting(null);
    WhimsyAgentTasks._resetForTesting();
    WhimsyChatAgent._resetForTesting();
    if (chat().isOpen) {
      chat().close({ reason: "key" });
    }
    WhimsyAIProviders.setTestProvider(null);
    WhimsyClaude.shutdown();
    await WhimsyAI.pending;
  });
});

add_task(async function deleting_is_checked() {
  Assert.deepEqual(WhimsyAgentGuard.deleting(JIRA), JIRA, "A count, what, what's kept, and the trash");
  is(WhimsyAgentGuard.deleting({ count: 0, things: "emails" }), null, "Nothing to delete isn't a count");
  is(WhimsyAgentGuard.deleting({ count: 3 }), null, "A count needs what it counts");
  is(WhimsyAgentGuard.deleting({ count: "lots", things: "emails" }), null, "and a number");
  is(WhimsyAgentGuard.deleting(null), null, "No count, no counted delete");
  is(WhimsyAgentGuard.deleting({ count: 2, things: "x".repeat(90) }).things.length <= 40, true, "What it counts is kept short");
});

add_task(async function counted_delete_pauses_with_count_keeps_and_trash() {
  const task = WhimsyAgentTasks.start({ mode: "drive" });
  const opened = await own(task, "tabs_create", { url: SEND });
  const { tabId } = JSON.parse(textOf(opened));
  const tab = WhimsyClaude.tabById(tabId);
  const tree = textOf(await own(task, "read_page", { tabId }));
  const ref = tree.split("\n").find(l => /button "Delete draft"/.test(l)).match(/\[(ref_\d+)\]/)[1];

  let pending = own(task, "click", { tabId, ref, deleting: JIRA });
  let pause = await waitForPause(task, "delete");
  is(pause.preview.title, "Delete 14 emails on example.com?", "The title has the count");
  is(valueOf(pause.preview, "Deletes"), JIRA.deletes, "Deletes says which");
  is(valueOf(pause.preview, "Keeps"), JIRA.keeps, "Keeps says what stays");
  is(valueOf(pause.preview, "Then"), "They go to Trash on example.com. You can undo it from this chat.", "Then says where they go");
  ok(!pause.preview.press, "No press row");
  is(pause.preview.count, 14, "The card knows the count");
  is(pause.preview.trash, "Trash", "and the trash");
  Assert.deepEqual(pause.choices, ["do", "skip"], "Delete 14 or Don't delete");
  is(await resultOf(tab), "", "Nothing is deleted until the person chooses");
  WhimsyAgentTasks.decide(task.id, "do");
  ok(!(await pending).isError, "Delete 14 presses it");
  is((await resultOf(tab)).trim(), "deleted", "once");

  pending = own(task, "click", { tabId, ref, deleting: DRAFTS });
  pause = await waitForPause(task, "delete");
  is(valueOf(pause.preview, "Then"), "example.com has no trash, so this can’t be undone.", "A site with no trash says it can't be undone");
  ok(!pause.preview.trash, "and offers no Undo later");
  WhimsyAgentTasks.decide(task.id, "skip");
  await pending;

  pending = own(task, "click", { tabId, ref });
  pause = await waitForPause(task, "delete");
  is(pause.preview.press, "Delete draft", "Without a count, the card is as before");
  ok(!pause.preview.count, "with no count");
  WhimsyAgentTasks.decide(task.id, "skip");
  await pending;

  await SpecialPowers.pushPrefEnv({ set: [["whimsy.feature.ai-agent-safe-deletes", false]] });
  pending = own(task, "click", { tabId, ref, deleting: JIRA });
  pause = await waitForPause(task, "delete");
  ok(!pause.preview.count, "With the feature off, a count is ignored");
  WhimsyAgentTasks.decide(task.id, "skip");
  await pending;
  await SpecialPowers.popPrefEnv();

  await own(task, "tabs_close", { tabId });
  WhimsyAgentTasks.finish(task.id);
});

async function openChat() {
  await WhimsyAIStore._resetForTesting(PathUtils.join(PathUtils.tempDir, "whimsy-safe-deletes-" + Math.random().toString(16).slice(2)));
  WhimsyAgentTasks._resetForTesting();
  WhimsyChatAgent._resetForTesting();
  calls = [];
  const tab = await BrowserTestUtils.openNewForegroundTab(gBrowser, ARTICLE);
  if (!chat().isOpen) {
    EventUtils.synthesizeKey("e", { accelKey: true });
  }
  await TestUtils.waitForCondition(() => chat().isOpen && chat().ready, "Chat is open");
  chat().composer.focus();
  EventUtils.sendString("What is this page about?");
  EventUtils.synthesizeKey("KEY_Enter");
  await TestUtils.waitForCondition(() => chat().thread?.id && part(".whimsy-chat-msg[data-role='ai']:not([busy])"), "A saved thread");
  return tab;
}

async function deletePause(deleting) {
  const task = WhimsyAgentTasks.start({ client: "whimsy", mode: "drive", threadId: chat().thread.id, title: "Clear out old Jira emails" });
  const verdict = WhimsyAgentGuard.classify("click", { host: "mail.google.com", url: "https://mail.google.com/", role: "button", text: "Delete", deleting: WhimsyAgentGuard.deleting(deleting) });
  is(verdict?.kind, "delete", "The guard sees a delete");
  const pause = WhimsyAgentTasks.pause(task.id, { ...verdict, host: "mail.google.com" });
  const card = await TestUtils.waitForCondition(() => part(".whimsy-agent-card[data-card='agent-pause'][data-focus]"), "The pause card is in");
  return { task, pause, card };
}

add_task(async function deleted_line_with_undo() {
  const tab = await openChat();
  const { task, pause, card } = await deletePause(JIRA);
  const labels = [...card.querySelectorAll(".whimsy-agent-actions > .whimsy-agent-btn")].map(b => b.getAttribute("data-l10n-id"));
  Assert.deepEqual(labels, ["whimsy-agent-chat-verb-delete-count", "whimsy-agent-chat-verb-dont-delete"], "Delete 14 and Don't delete");
  await TestUtils.waitForCondition(() => card.querySelector("[data-choice='do']").textContent.includes("14"), "The button says how many");
  card.querySelector("[data-choice='do']").click();
  is(pause.choice, "do", "Delete 14");
  WhimsyAgentTasks.patchCard(task, pause, { deleted: Date.now() });
  const line = await TestUtils.waitForCondition(() => part(".whimsy-agent-card[data-card='agent-pause'][data-deleted]"), "The card is the step line");
  is(line.querySelector("[data-l10n-id='whimsy-agent-chat-deleted']")?.getAttribute("data-l10n-id"), "whimsy-agent-chat-deleted", "Deleted 14 emails, with the time");
  const undo = line.querySelector("[data-choice='undo']");
  ok(undo, "with Undo");
  WhimsyAgentTasks.finish(task.id);
  await TestUtils.waitForCondition(() => !WhimsyAgentTasks.isActive(WhimsyAgentTasks.get(task.id)), "The task ended");

  undo.click();
  const plan = await TestUtils.waitForCondition(() => parts(".whimsy-agent-card[data-card='agent-plan']").at(-1), "Undo starts a restore task");
  ok(plan, "in this chat");
  ok(plan.textContent.includes("Restore 14 emails from Trash on mail.google.com") ||
    (await TestUtils.waitForCondition(() => calls.some(c => JSON.stringify(c.request).includes("Restore 14 emails from Trash on mail.google.com")), "The agent is asked")),
    "Its one step restores them from the trash");
  await TestUtils.waitForCondition(() => !part(".whimsy-agent-card[data-card='agent-pause'][data-deleted] [data-choice='undo']"), "Undo goes once used");

  WhimsyAgentTasks._resetForTesting();
  chat().close({ reason: "key" });
  await TestUtils.waitForCondition(() => el().hidden, "Chat closed");
  BrowserTestUtils.removeTab(tab);
});

add_task(async function no_trash_no_undo() {
  const tab = await openChat();
  const { task, pause, card } = await deletePause(DRAFTS);
  card.querySelector("[data-choice='do']").click();
  WhimsyAgentTasks.patchCard(task, pause, { deleted: Date.now() });
  const line = await TestUtils.waitForCondition(() => part(".whimsy-agent-card[data-card='agent-pause'][data-deleted]"), "The step line");
  ok(!line.querySelector("[data-choice='undo']"), "A site with no trash has no Undo");
  WhimsyAgentTasks._resetForTesting();
  chat().close({ reason: "key" });
  await TestUtils.waitForCondition(() => el().hidden, "Chat closed");
  BrowserTestUtils.removeTab(tab);
});
