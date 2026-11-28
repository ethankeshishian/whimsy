/* Any copyright is dedicated to the Public Domain.
   https://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

// W32 ask-1: a pause card's text values are fields. An edit goes into the
// page as typed input, the guard checks the step again, and the agent is
// told what changed. Settings › AI › Agent turns pauses other than paying,
// sending, and security on and off.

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
const PAUSE = "whimsy.ai.agent.pause.";
const NEW_TEXT = "Thursday at 2 works. See you then!";

const textOf = result => result.content.filter(c => c.type == "text").map(c => c.text).join("\n");
const own = (task, name, args = {}) => WhimsyClaude.callTool(name, args, { taskId: task.id });
const waitForPause = (task, kind) =>
  TestUtils.waitForCondition(() => task.pause && !task.pause.choice && task.pause.kind == kind && task.pause, `The task pauses (${kind})`);
const chat = () => WhimsyChatPanel.forWindow(window);
const el = () => document.getElementById("whimsy-chat");
const part = sel => el().querySelector(sel);

async function open(task, url) {
  const result = await own(task, "tabs_create", { url });
  ok(!result.isError, `Opened ${url}`);
  const { tabId } = JSON.parse(textOf(result));
  return { tabId, tab: WhimsyClaude.tabById(tabId), tree: textOf(await own(task, "read_page", { tabId })) };
}

function refIn(tree, pattern) {
  const line = tree.split("\n").find(l => pattern.test(l));
  ok(line, `The outline has ${pattern}`);
  return line?.match(/\[(ref_\d+)\]/)?.[1];
}

const valueOf = (tab, id) => SpecialPowers.spawn(tab.linkedBrowser, [id], i => content.document.getElementById(i).value);
const resultOf = tab => SpecialPowers.spawn(tab.linkedBrowser, [], () => content.document.getElementById("result").textContent);

add_setup(async function () {
  await SpecialPowers.pushPrefEnv({ set: [["whimsy.ai.enabled", true], ["whimsy.feature.ai-hints", false]] });
  WhimsyAgentGuard._setSiteKnownForTesting(() => true);
  registerCleanupFunction(async () => {
    WhimsyAgentGuard._setSiteKnownForTesting(null);
    WhimsyAgentTasks._resetForTesting();
    for (const kind of ["delete", "account", "submit", "new-site-data", "download", "sign-in"]) {
      Services.prefs.clearUserPref(PAUSE + kind);
    }
    WhimsyClaude.shutdown();
    await WhimsyAI.pending;
  });
});

add_task(async function send_card_fields_are_editable() {
  const task = WhimsyAgentTasks.start({ mode: "drive" });
  const { tabId, tab, tree } = await open(task, SEND);
  const send = refIn(tree, /button "Send"/);
  let pending = own(task, "click", { tabId, ref: send });
  let pause = await waitForPause(task, "send");
  const message = pause.preview.fields.find(f => f.label == "Message");
  ok(message?.editable && Number.isInteger(message.index), "The message is a field on the card");
  is(message.value, "Dec 12 to 15 works for me.", "holding the page's text");
  ok(message.multiline, "as a text area, like the page's");
  ok(pause.preview.fields.every(f => f.editable), "Every value on a send card can be changed there");
  Assert.deepEqual(pause.choices, ["do", "skip"], "so Send and Don't send, without I'll edit it");

  ok(!WhimsyAgentTasks.decide(task.id, "do", { edits: [{ index: 99, value: "x" }] }), "An edit to a field that isn't on the card is refused");
  ok(!WhimsyAgentTasks.decide(task.id, "do", { edits: [{ index: message.index, value: 5 }] }), "and so is one that isn't text");
  is(task.pause.choice, null, "and the pause waits");

  ok(WhimsyAgentTasks.decide(task.id, "do", { edits: [{ index: message.index, value: NEW_TEXT }] }), "Send with an edit");
  const result = await pending;
  ok(!result.isError, "The step went ahead");
  is(await valueOf(tab, "body"), NEW_TEXT, "with the person's text in the page");
  is((await resultOf(tab)).trim(), "compose", "and it sent once");
  const note = textOf(result);
  ok(note.includes("edited the step") && note.includes(NEW_TEXT), "The agent is told what the person changed");

  // An unchanged value isn't an edit.
  pending = own(task, "click", { tabId, ref: send });
  pause = await waitForPause(task, "send");
  const again = pause.preview.fields.find(f => f.label == "Message");
  is(again.value, NEW_TEXT, "The next card shows the page as it is");
  WhimsyAgentTasks.decide(task.id, "do", { edits: [{ index: again.index, value: NEW_TEXT }] });
  ok(!pause.edits, "Nothing changed, so nothing is sent back as an edit");
  ok(!textOf(await pending).includes("edited the step"), "and the agent isn't told of one");

  await own(task, "tabs_close", { tabId });
  WhimsyAgentTasks.finish(task.id);
});

add_task(async function off_switches_skip_their_pause_only() {
  const task = WhimsyAgentTasks.start({ mode: "drive" });
  const { tabId, tab, tree } = await open(task, SEND);
  ok(!Services.prefs.getBoolPref(PAUSE + "submit"), "Submits a form starts off");
  Services.prefs.setBoolPref(PAUSE + "delete", false);
  const booked = await own(task, "click", { tabId, ref: refIn(tree, /button "Request booking"/) });
  ok(!booked.isError && !task.pause, "With Submits a form off, a submit goes ahead without a pause");
  const deleted = await own(task, "click", { tabId, ref: refIn(tree, /button "Delete draft"/) });
  ok(!deleted.isError && !task.pause, "and so does a delete with Deletes something off");
  is((await resultOf(tab)).trim(), "booking deleted", "Both ran");

  const sending = own(task, "click", { tabId, ref: refIn(tree, /button "Send"/) });
  await waitForPause(task, "send");
  ok(true, "Sending always pauses");
  WhimsyAgentTasks.decide(task.id, "skip");
  await sending;

  await SpecialPowers.pushPrefEnv({ set: [["whimsy.feature.ai-agent-edit-pauses", false]] });
  const submitting = own(task, "click", { tabId, ref: refIn(tree, /button "Request booking"/) });
  await waitForPause(task, "submit");
  ok(true, "With the feature off, every pause is on again");
  ok(!task.pause.preview.fields.some(f => f.editable), "and the card's values are plain text");
  WhimsyAgentTasks.decide(task.id, "skip");
  await submitting;
  await SpecialPowers.popPrefEnv();

  Services.prefs.setBoolPref(PAUSE + "submit", true);
  Services.prefs.clearUserPref(PAUSE + "delete");
  const back = own(task, "click", { tabId, ref: refIn(tree, /button "Request booking"/) });
  await waitForPause(task, "submit");
  ok(true, "Turned on, submit pauses");
  WhimsyAgentTasks.decide(task.id, "skip");
  await back;
  Services.prefs.clearUserPref(PAUSE + "submit");
  await own(task, "tabs_close", { tabId });
  WhimsyAgentTasks.finish(task.id);
});

add_task(async function card_fields_edit_and_tag() {
  // The chat answers only on a provider in the order, and a fresh profile's
  // order is empty: without one, the question gets an error, not an answer.
  await SpecialPowers.pushPrefEnv({ set: [["whimsy.ai.order", "claude"], ["whimsy.ai.off", ""]] });
  await WhimsyAIStore._resetForTesting(PathUtils.join(PathUtils.tempDir, "whimsy-edit-pauses-" + Math.random().toString(16).slice(2)));
  WhimsyAgentTasks._resetForTesting();
  WhimsyChatAgent._resetForTesting();
  WhimsyAIProviders.setTestProvider(async function* (provider, request) {
    yield { type: "text", delta: "Answer to " + request.lastUserText };
  });
  const tab = await BrowserTestUtils.openNewForegroundTab(gBrowser, ARTICLE);
  try {
    if (!chat().isOpen) {
      EventUtils.synthesizeKey("e", { accelKey: true });
    }
    await TestUtils.waitForCondition(() => chat().isOpen && chat().ready, "Chat is open");
    chat().composer.focus();
    EventUtils.sendString("What is this page about?");
    EventUtils.synthesizeKey("KEY_Enter");
    await TestUtils.waitForCondition(() => chat().thread?.id && part(".whimsy-chat-msg[data-role='ai']:not([busy])"), "A saved thread");

    const task = WhimsyAgentTasks.start({ client: "whimsy", mode: "drive", threadId: chat().thread.id, title: "Reply to Sam" });
    WhimsyAgentTasks.pause(task.id, {
      kind: "send", host: "mail.google.com",
      preview: { title: "Send this on mail.google.com?", press: "Send", fields: [
        { label: "To", value: "sam@acme.co", editable: true, index: 0 },
        { label: "Message", value: "Thursday works.", editable: true, index: 2, multiline: true },
      ] },
    });
    const card = await TestUtils.waitForCondition(() => part(".whimsy-agent-card[data-card='agent-pause'][data-focus]"), "The pause card is in");
    const inputs = [...card.querySelectorAll(".whimsy-agent-edit")];
    is(inputs.length, 2, "Each value is a field");
    is(inputs[0].localName, "input", "a line for To");
    is(inputs[1].localName, "textarea", "and a text area for the message");
    is(inputs[1].value, "Thursday works.", "holding the value");
    is(card.querySelector(".whimsy-agent-edit-note")?.getAttribute("data-l10n-id"), "whimsy-agent-chat-edit-note", "The note says it's checked again");
    const labels = [...card.querySelectorAll(".whimsy-agent-actions > .whimsy-agent-btn")].map(b => b.getAttribute("data-l10n-id"));
    ok(!labels.includes("whimsy-agent-chat-verb-edit-it"), "No I'll edit it: the card is where you edit");
    const tag = card.querySelector(".whimsy-agent-tag-edited");
    ok(tag?.hidden, "No You edited tag yet");

    inputs[1].focus();
    inputs[1].select();
    EventUtils.sendString("Thursday at 2 works. See you then!");
    ok(!tag.hidden, "Typing shows You edited");
    EventUtils.synthesizeKey("KEY_Enter");
    is(task.pause.choice, null, "Return in a field never sends");
    const decided = WhimsyAgentTasks.wait(task, task.pause);
    card.querySelector("[data-choice='do']").click();
    is(await decided, "do", "Send");
    Assert.deepEqual(task.pause.edits.map(e => e.index), [2], "Only the changed field goes back");
    ok(task.pause.edits[0].value.startsWith("Thursday at 2 works."), "with what the person wrote");
  } finally {
    WhimsyAgentTasks._resetForTesting();
    if (chat().isOpen) {
      chat().close({ reason: "key" });
      await TestUtils.waitForCondition(() => el().hidden, "Chat closed");
    }
    BrowserTestUtils.removeTab(tab);
    WhimsyAIProviders.setTestProvider(null);
    await SpecialPowers.popPrefEnv();
  }
});

add_task(async function settings_pauses_are_switches() {
  const settingsTab = await BrowserTestUtils.openNewForegroundTab(gBrowser, "about:preferences#whimsyAI");
  const win = settingsTab.linkedBrowser.contentWindow;
  const doc = win.document;
  await TestUtils.waitForCondition(() => win.WhimsyAISettings?.root && doc.getElementById("whimsyAIAgentPauses"), "The Agent section shows");
  const list = doc.getElementById("whimsyAIAgentPauses");
  const rows = [...list.querySelectorAll(".whimsy-ai-agent-pause")];
  Assert.deepEqual(rows.map(r => r.dataset.pause),
    ["money", "send", "security", "delete", "settings", "submit", "new-site", "download", "sign-in"], "Every pause has a row");
  for (const id of ["money", "send", "security"]) {
    const row = list.querySelector(`[data-pause='${id}']`);
    ok(!row.querySelector("moz-toggle") && row.querySelector(".whimsy-ai-pill"), `${id}: always on, with no switch`);
  }
  const toggle = doc.getElementById("whimsyAIAgentPause-submit");
  ok(toggle && !toggle.pressed, "Submits a form starts off");
  ok(doc.getElementById("whimsyAIAgentPause-delete")?.pressed, "while Deletes something starts on");
  toggle.scrollIntoView({ block: "center" });
  EventUtils.synthesizeMouseAtCenter(toggle, {}, win);
  await TestUtils.waitForCondition(() => Services.prefs.getBoolPref(PAUSE + "submit", false), "Turning it on sets the pref");
  Services.prefs.setBoolPref(PAUSE + "submit", false);
  await TestUtils.waitForCondition(() => !toggle.pressed, "and the switch follows the pref");
  BrowserTestUtils.removeTab(settingsTab);
  Services.prefs.clearUserPref(PAUSE + "submit");
});
