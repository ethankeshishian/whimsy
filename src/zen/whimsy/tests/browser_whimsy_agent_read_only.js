/* Any copyright is dedicated to the Public Domain.
 * http://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

// W32 Ask 7 (B): Read only is a switch per chat beside Drive and
// Background. While it's on, the plan reads only, a task that needs to act
// stops at its plan and says so, and a running task's clicks and typing
// are refused.

const { WhimsyChatPanel } = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsyChatPanel.sys.mjs");
const { WhimsyChatAgent } = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsyChatAgent.sys.mjs");
const { WhimsyAgentTasks } = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsyAgentTasks.sys.mjs");
const { WhimsyAIProviders } = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsyAIProviders.sys.mjs");
const { WhimsyAIStore } = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsyAIStore.sys.mjs");
const { WhimsyClaude } = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsyClaude.sys.mjs");

const ROOT = "https://example.com/browser/zen/whimsy/tests/";
const ARTICLE = ROOT + "whimsy_chat_article.html";
const MODE = "whimsy.ai.agent.mode";
const chat = () => WhimsyChatPanel.forWindow(window);
const el = () => document.getElementById("whimsy-chat");
const part = sel => el().querySelector(sel);

let planReply = null;
let actions = [];
let calls = [];

const READS = {
  act: true,
  readsOnly: true,
  title: "Coffee notes",
  line: "I’ll open a coffee guide and read it.",
  steps: [{ text: "Open the guide" }, { text: "Read it" }],
};

const PLAN = {
  act: true,
  title: "Coffee reorder",
  line: "I’ll open your Hearth Coffee orders, add two bags to the cart and stop before paying.",
  steps: [{ text: "Open hearthcoffee.com › Orders" }, { text: "Add Ethiopia Guji × 2 to the cart" }, { text: "Place order, $38.40", pauses: "pay" }],
  template: "Order {count} more bags of {coffee}",
};

async function fresh() {
  await WhimsyAIStore._resetForTesting(PathUtils.join(PathUtils.tempDir, "whimsy-chat-agent-" + Math.random().toString(16).slice(2)));
  WhimsyAgentTasks._resetForTesting();
  WhimsyChatAgent._resetForTesting();
  // Each task starts in Drive: a task that set Background and then failed
  // must not leave every later task in Background.
  Services.prefs.clearUserPref(MODE);
  planReply = PLAN;
  actions = [{ done: "Done." }];
  calls = [];
}

async function openOn(url = ARTICLE) {
  const tab = await BrowserTestUtils.openNewForegroundTab(gBrowser, url);
  if (!chat().isOpen) {
    EventUtils.synthesizeKey("e", { accelKey: true });
  }
  await TestUtils.waitForCondition(() => chat().isOpen && chat().ready, "Chat is open");
  await TestUtils.waitForCondition(() => el().getAnimations({ subtree: true }).every(a => a.playState != "running" || a.effect?.getComputedTiming().iterations == Infinity), "Chat settled");
  return tab;
}

async function closeAll(...tabs) {
  WhimsyAgentTasks._resetForTesting();
  if (chat().isOpen) {
    chat().close({ reason: "key" });
    await TestUtils.waitForCondition(() => el().hidden, "Chat closed");
  }
  for (const tab of tabs) {
    if (tab.isConnected) {
      BrowserTestUtils.removeTab(tab);
    }
  }
}

function type(text) {
  chat().composer.focus();
  EventUtils.sendString(text);
  EventUtils.synthesizeKey("KEY_Enter");
}

function click(node) {
  node.scrollIntoView({ block: "nearest" });
  EventUtils.synthesizeMouseAtCenter(node, {});
}

const executorCalls = () => calls.filter(c => c.request.system.includes("browser agent, carrying out"));
const readyPlan = () => TestUtils.waitForCondition(() => part(".whimsy-agent-card[data-card='agent-plan'] [data-choice='start']"), "The plan is ready");

add_setup(async function () {
  await SpecialPowers.pushPrefEnv({
    set: [
      ["whimsy.ai.enabled", true],
      ["whimsy.feature.ai-hints", false],
      ["whimsy.ai.order", "claude"],
      ["whimsy.ai.off", ""],
    ],
  });
  WhimsyAIProviders.setTestProvider(async function* (provider, request) {
    calls.push({ provider, request });
    if (request.system.includes("You plan tasks")) {
      yield { type: "text", delta: JSON.stringify(planReply) };
      return;
    }
    if (request.system.includes("browser agent, carrying out")) {
      const next = actions.shift() ?? { done: "Done." };
      yield { type: "text", delta: JSON.stringify(typeof next == "function" ? await next() : next) };
      return;
    }
    yield { type: "text", delta: "Answer to " + request.lastUserText };
  });
  registerCleanupFunction(async () => {
    WhimsyAgentTasks._resetForTesting();
    WhimsyChatAgent._resetForTesting();
    if (chat().isOpen) {
      chat().close({ reason: "key" });
    }
    while (gBrowser.tabs.length > 1) {
      BrowserTestUtils.removeTab(gBrowser.tabs.at(-1));
    }
    WhimsyAIProviders.setTestProvider(null);
    Services.prefs.clearUserPref(MODE);
    Services.prefs.clearUserPref("whimsy.ai.hints.seen");
  });
});


const chip = () => part(".whimsy-chat-model-end .whimsy-agent-read-only");
const plannerCalls = () => calls.filter(c => c.request.system.includes("You plan tasks"));

add_task(async function chip_sits_beside_mode_and_is_per_chat() {
  await fresh();
  const tab = await openOn();
  const seg = part(".whimsy-chat-model-end .whimsy-agent-mode");
  ok(chip(), "Read only sits in the model line");
  is(seg.nextElementSibling, chip(), "right after Drive and Background");
  is(chip().getAttribute("aria-pressed"), "false", "Off by default");
  click(chip());
  await TestUtils.waitForCondition(() => chip().getAttribute("aria-pressed") == "true", "Clicking turns it on");
  ok(WhimsyChatAgent.readOnlyOf(chat().thread), "for this chat");
  is(Services.prefs.getStringPref(MODE, "drive"), "drive", "The mode is untouched");

  planReply = READS;
  type("Find a coffee guide and open it");
  await readyPlan();
  const id = chat().thread.id;
  ok(id, "The chat was saved on send");
  ok((await WhimsyAIStore.thread(id)).readOnly, "and kept Read only");
  is(chip().getAttribute("aria-pressed"), "true", "The saved chat still shows it on");

  click(document.getElementById("whimsy-chat-new-button"));
  await TestUtils.waitForCondition(() => chat().ready && chat().thread?.draft, "A new chat");
  is(chip().getAttribute("aria-pressed"), "false", "A new chat starts with Read only off");
  await closeAll(tab);
});

add_task(async function needs_act_stops_at_the_plan() {
  await fresh();
  const tab = await openOn();
  click(chip());
  await TestUtils.waitForCondition(() => chip().getAttribute("aria-pressed") == "true", "Read only is on");
  type("Order two more bags of the coffee I got last time");
  const card = await TestUtils.waitForCondition(
    () => part(".whimsy-agent-card[data-card='agent-plan'] [data-l10n-id='whimsy-agent-chat-needs-act']")?.closest(".whimsy-agent-card"),
    "The plan says the task needs to act"
  );
  ok(plannerCalls().at(-1).request.system.includes("Read only is on"), "The planner was told");
  is(card.querySelector(".whimsy-agent-tag").getAttribute("data-l10n-id"), "whimsy-agent-chat-tag-reads-only", "Tagged Reads only");
  ok(card.querySelector("[data-l10n-id='whimsy-agent-chat-needs-act-b']"), "and says to turn off Read only below");
  ok(!card.querySelector("[data-choice='start']"), "No Start");
  is(WhimsyAgentTasks.list().length, 0, "No task was made");
  is(executorCalls().length, 0, "and nothing ran");
  await closeAll(tab);
});

add_task(async function reads_only_task_runs_and_clicks_are_refused() {
  await fresh();
  const tab = await openOn();
  click(chip());
  await TestUtils.waitForCondition(() => chip().getAttribute("aria-pressed") == "true", "Read only is on");
  planReply = READS;
  actions = [
    { step: 0, say: "Opening a guide", tool: "tabs_create", args: { url: ARTICLE } },
    () => {
      const guide = gBrowser.tabs.findLast(t => t.linkedBrowser.currentURI.spec == ARTICLE);
      return { step: 1, say: "Clicking", tool: "click", args: { tabId: WhimsyClaude.tabId(guide), ref: "ref_1" } };
    },
    { done: "Done. It needs clicking." },
  ];
  type("Find a coffee guide and open it");
  await readyPlan();
  const card = part(".whimsy-agent-card[data-card='agent-plan']");
  is(card.querySelector(".whimsy-agent-tag").getAttribute("data-l10n-id"), "whimsy-agent-chat-tag-reads-only", "The plan reads PLAN · Reads only");
  const [task] = WhimsyAgentTasks.list();
  ok(task.readOnly, "The task is Read only");
  click(part("[data-choice='start']"));
  await TestUtils.waitForCondition(() => part(".whimsy-agent-end"), "The task ends");
  const system = executorCalls()[0].request.system;
  ok(system.includes("- read_page:") && system.includes("- navigate:"), "Read tools are offered");
  ok(!/^- (click|type|key|form_input|save_pdf):/m.test(system), "Act tools aren't");
  const after = JSON.stringify(executorCalls().at(-1).request.messages);
  ok(after.includes("Read only is on in this chat"), "The click was refused");
  await closeAll(tab);
});

add_task(async function turning_it_off_lets_a_running_task_act() {
  await fresh();
  const tab = await openOn();
  click(chip());
  await TestUtils.waitForCondition(() => chip().getAttribute("aria-pressed") == "true", "Read only is on");
  planReply = READS;
  type("Find a coffee guide and open it");
  await readyPlan();
  const [task] = WhimsyAgentTasks.list();
  ok(task.readOnly, "The task starts Read only");
  click(chip());
  await TestUtils.waitForCondition(() => !task.readOnly, "Turning it off reaches the task");
  is(task.steps.at(-1).step, "read-only", "and is logged");
  ok(!(await WhimsyAIStore.thread(chat().thread.id)).readOnly, "The chat keeps it off");

  // Enforcement itself: WhimsyClaude refuses act tools for a Read only task.
  task.readOnly = true;
  task.state = "running";
  const result = await WhimsyClaude.callTool("click", { tabId: WhimsyClaude.tabId(tab), ref: "ref_1" }, { taskId: task.id });
  ok(result.isError && result.content[0].text.includes("Read only"), "A click is refused");
  await closeAll(tab);
});
