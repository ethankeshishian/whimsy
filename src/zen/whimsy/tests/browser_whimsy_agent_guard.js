/* Any copyright is dedicated to the Public Domain.
   https://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

// W23 agent-core: guardrail pauses. The agent acts freely but pauses with
// an exact preview before paying, sending, deleting, changing settings,
// submitting, typing your data on a new site, downloading, or signing in;
// security settings are handed over; unsure means pause; captchas wait for
// the page to move on; outside apps' held calls return before 120s.

const { WhimsyAI } = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsyAI.sys.mjs");
const { WhimsyClaude } = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsyClaude.sys.mjs");
const { WhimsyAgentTasks } = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsyAgentTasks.sys.mjs");
const { WhimsyAgentGuard } = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsyAgentGuard.sys.mjs");

const ENABLED = "whimsy.ai.outside-agents";
const AI_ENABLED = "whimsy.ai.enabled";
const PORT = "whimsy.claude.port";
const ROOT = getRootDirectory(gTestPath).replace("chrome://mochitests/content", "https://example.com");
const CHECKOUT = ROOT + "whimsy_agent_checkout.html";
const SEND = ROOT + "whimsy_agent_send.html";
const SETTINGS = ROOT + "whimsy_agent_settings.html";
const CAPTCHA = ROOT + "whimsy_agent_captcha.html";

const aiHadUserValue = Services.prefs.prefHasUserValue(AI_ENABLED);
const aiValue = Services.prefs.getBoolPref(AI_ENABLED, false);

function textOf(result) {
  return result.content.filter(c => c.type == "text").map(c => c.text).join("\n");
}

function own(task, name, args = {}) {
  return WhimsyClaude.callTool(name, args, { taskId: task.id });
}

async function open(task, url) {
  const result = await own(task, "tabs_create", { url });
  ok(!result.isError, `Opened ${url}`);
  const { tabId } = JSON.parse(textOf(result));
  const tab = WhimsyClaude.tabById(tabId);
  const tree = textOf(await own(task, "read_page", { tabId }));
  return { tabId, tab, tree };
}

function refIn(tree, pattern) {
  const line = tree.split("\n").find(l => pattern.test(l));
  ok(line, `The outline has ${pattern}`);
  return line?.match(/\[(ref_\d+)\]/)?.[1];
}

function waitForPause(task, kind) {
  return TestUtils.waitForCondition(() => task.pause && !task.pause.choice && task.pause.kind == kind && task.pause,
    `The task pauses (${kind})`);
}

function resultOf(tab) {
  return SpecialPowers.spawn(tab.linkedBrowser, [], () => content.document.getElementById("result").textContent);
}

function fieldValue(preview, label) {
  return preview.fields.find(f => f.label == label)?.value;
}

add_setup(async function () {
  Services.prefs.setBoolPref(AI_ENABLED, true);
  WhimsyAgentGuard._setSiteKnownForTesting(() => true);
  registerCleanupFunction(async () => {
    WhimsyAgentGuard._setSiteKnownForTesting(null);
    WhimsyAgentTasks._resetForTesting();
    WhimsyClaude.timing.captchaPoll = 1000;
    Services.prefs.clearUserPref(ENABLED);
    Services.prefs.clearUserPref(PORT);
    WhimsyClaude.shutdown();
    if (aiHadUserValue) {
      Services.prefs.setBoolPref(AI_ENABLED, aiValue);
    } else {
      Services.prefs.clearUserPref(AI_ENABLED);
    }
    await WhimsyAI.pending;
  });
});

add_task(async function pay_button_pauses_with_amount() {
  const task = WhimsyAgentTasks.start({ mode: "drive" });
  const { tabId, tab, tree } = await open(task, CHECKOUT);
  const place = refIn(tree, /button "Place order"/);
  let pending = own(task, "click", { tabId, ref: place });
  const pause = await waitForPause(task, "pay");
  is(pause.preview.amount, "$38.40", "The preview has the exact amount");
  is(pause.preview.title, "Pay $38.40 on example.com?", "and says it in the title");
  is(fieldValue(pause.preview, "Total"), "$38.40", "Total row");
  const card = pause.preview.fields.find(f => f.sensitive == "card");
  ok(card?.hidden && !card.value, "The card shows only as filled for you, never its number");
  is(fieldValue(pause.preview, "Ship to"), "1200 Valencia St", "Filled fields are listed");
  is(pause.preview.press, "Place order", "and the button it will press");
  ok(!pause.allowForTask, "No don't-ask-again for paying");
  is(await resultOf(tab), "", "Nothing happens until the person chooses");
  WhimsyAgentTasks.decide(task.id, "skip");
  ok(textOf(await pending).includes("chose not to"), "Don't pay skips the step");
  is(await resultOf(tab), "", "and nothing was paid");

  pending = own(task, "click", { tabId, ref: place });
  await waitForPause(task, "pay");
  WhimsyAgentTasks.decide(task.id, "do");
  ok(!(await pending).isError, "Pay presses the button");
  is((await resultOf(tab)).trim(), "ordered", "once");
  await own(task, "tabs_close", { tabId });
  WhimsyAgentTasks.finish(task.id);
});

add_task(async function send_pauses() {
  // I'll edit it, as before W32 ask-1 made the card's fields editable.
  await SpecialPowers.pushPrefEnv({ set: [["whimsy.feature.ai-agent-edit-pauses", false]] });
  const task = WhimsyAgentTasks.start({ mode: "drive" });
  const { tabId, tab, tree } = await open(task, SEND);
  const pending = own(task, "click", { tabId, ref: refIn(tree, /button "Send"/) });
  const pause = await waitForPause(task, "send");
  is(fieldValue(pause.preview, "To"), "Maya Chen <maya@example.org>", "Every recipient");
  is(fieldValue(pause.preview, "Message"), "Dec 12 to 15 works for me.", "and the full text, under its label alone");
  WhimsyAgentTasks.decide(task.id, "self");
  is(task.pause.yours, true, "I'll edit it: the step is the person's");
  let settled = false;
  pending.then(() => (settled = true));
  await new Promise(r => setTimeout(r, 200));
  ok(!settled, "and the agent waits for Continue");
  WhimsyAgentTasks.resume(task.id);
  ok(textOf(await pending).includes("did this step themselves"), "Continue: the agent reads on");
  is(await resultOf(tab), "", "The agent never pressed Send itself");

  const deleting = own(task, "click", { tabId, ref: refIn(tree, /button "Delete draft"/) });
  is((await waitForPause(task, "delete")).preview.press, "Delete draft", "Deleting pauses with what it deletes");
  WhimsyAgentTasks.decide(task.id, "skip");
  await deleting;
  await own(task, "tabs_close", { tabId });
  WhimsyAgentTasks.finish(task.id);
  await SpecialPowers.popPrefEnv();
});

add_task(async function security_settings_hand_over() {
  const task = WhimsyAgentTasks.start({ mode: "drive" });
  const { tabId, tab, tree } = await open(task, SETTINGS);
  for (const name of ["Turn off two-factor authentication", "Change password"]) {
    const pending = own(task, "click", { tabId, ref: refIn(tree, new RegExp(`button "${name}"`)) });
    const pause = await waitForPause(task, "security");
    ok(pause.handOver, `${name}: handed over`);
    Assert.deepEqual(pause.choices, ["self", "skip"], "never done by the agent");
    ok(!WhimsyAgentTasks.decide(task.id, "do"), "even when told to");
    WhimsyAgentTasks.decide(task.id, "skip");
    await pending;
  }
  is(await resultOf(tab), "", "Nothing was pressed");

  const saving = own(task, "click", { tabId, ref: refIn(tree, /button "Save changes"/) });
  is((await waitForPause(task, "account")).kind, "account", "Other settings pause as a setting change");
  WhimsyAgentTasks.decide(task.id, "skip");
  await saving;
  const signing = own(task, "click", { tabId, ref: refIn(tree, /button "Sign in"/) });
  const signIn = await waitForPause(task, "sign-in");
  ok(signIn.preview.fields.some(f => f.sensitive == "password" && !f.value), "Sign in: the password is never shown");
  ok(signIn.preview.fields.some(f => /you type it/.test(f.value)), "and codes are the person's to type");
  WhimsyAgentTasks.decide(task.id, "skip");
  await signing;
  await own(task, "tabs_close", { tabId });
  WhimsyAgentTasks.finish(task.id);
});

add_task(async function unsure_control_pauses() {
  const task = WhimsyAgentTasks.start({ mode: "drive" });
  const { tabId, tab, tree } = await open(task, CHECKOUT);
  const pending = own(task, "click", { tabId, ref: refIn(tree, /button "Confirm"/) });
  const pause = await waitForPause(task, "unsure");
  is(pause.preview.title, "I’m not sure what “Confirm” does here", "It says it can't tell");
  is(pause.preview.amount, "€492", "and what it might cost");
  WhimsyAgentTasks.decide(task.id, "skip");
  await pending;
  is(await resultOf(tab), "", "It never guesses its way past");
  await own(task, "tabs_close", { tabId });
  WhimsyAgentTasks.finish(task.id);
});

add_task(async function dont_ask_again_only_for_submit_newsite_download() {
  // Submits a form starts off (W32 ask-1); turn it on to test its pause.
  await SpecialPowers.pushPrefEnv({ set: [["whimsy.ai.agent.pause.submit", true]] });
  const at = (kind, extra = {}) => WhimsyAgentGuard.classify("click", { host: "example.com", url: "https://example.com/", ...extra })?.kind ?? null;
  is(at("click", { role: "button", text: "Pay $12.00" }), "pay", "Pay");
  is(at("click", { role: "link", text: "Go to checkout", href: "https://example.com/checkout" }), null, "Going to the checkout is free");
  is(at("click", { role: "button", text: "Search", submits: true, form: { role: "search", fields: [{ type: "search", name: "q" }] } }), null, "Searching is free");
  is(at("click", { role: "link", text: "Get it", href: "https://example.com/a.dmg" }), "download", "A file link downloads");
  is(WhimsyAgentGuard.classify("type", { host: "new.example", role: "textbox", label: "Email", autocomplete: "email", value: "a@b.co", newSite: true })?.kind,
    "new-site-data", "Your email on a site you haven't used");
  is(WhimsyAgentGuard.classify("type", { host: "new.example", role: "textbox", label: "Email", value: "a@b.co", newSite: false }), null, "but not on one you have");

  const task = WhimsyAgentTasks.start({ mode: "drive" });
  const { tabId, tab, tree } = await open(task, SEND);
  const book = refIn(tree, /button "Request booking"/);
  let pending = own(task, "click", { tabId, ref: book });
  const submit = await waitForPause(task, "submit");
  ok(submit.allowForTask, "Submit offers don't ask again on this site for this task");
  WhimsyAgentTasks.decide(task.id, "do", { allowForTask: true });
  await pending;
  pending = own(task, "click", { tabId, ref: book });
  ok(!(await pending).isError, "The next submit on the site goes ahead");
  ok(!task.pause, "without a pause");
  is((await resultOf(tab)).trim(), "booking booking", "both went through");

  pending = own(task, "click", { tabId, ref: refIn(tree, /link "Download for macOS"/) });
  const download = await waitForPause(task, "download");
  ok(download.allowForTask, "Downloads offer it too");
  is(download.preview.fields[0].value, "Figma-Desktop.dmg", "with the file name");
  WhimsyAgentTasks.decide(task.id, "skip");
  await pending;

  const send = own(task, "click", { tabId, ref: refIn(tree, /button "Send"/) });
  const sendPause = await waitForPause(task, "send");
  ok(!sendPause.allowForTask, "Sending never does");
  WhimsyAgentTasks.decide(task.id, "do", { allowForTask: true });
  await send;
  ok(!task.allowed.has("send|example.com"), "and nothing is remembered for it");

  // A new task uses its own tab (H2: a task never acts in another task's tab).
  const other = WhimsyAgentTasks.start({ mode: "drive" });
  const refused = await own(other, "click", { tabId, ref: book });
  ok(refused.isError && /not this task's/.test(textOf(refused)), "The first task's tab is refused to it");
  const second = await open(other, SEND);
  const again = own(other, "click", { tabId: second.tabId, ref: refIn(second.tree, /button "Request booking"/) });
  await waitForPause(other, "submit");
  ok(true, "A new task asks again: nothing outlives the task");
  WhimsyAgentTasks.decide(other.id, "skip");
  await again;
  is(await resultOf(second.tab), "", "and nothing was submitted there");
  await own(other, "tabs_close", { tabId: second.tabId });
  await own(task, "tabs_close", { tabId });
  WhimsyAgentTasks.finish(task.id);
  WhimsyAgentTasks.finish(other.id);
  await SpecialPowers.popPrefEnv();
});

add_task(async function mcp_hold_returns_waiting_before_120s() {
  Services.prefs.setBoolPref(ENABLED, true);
  await WhimsyClaude.start();
  const session = "hold-session";
  const call = (name, args) => WhimsyClaude.callTool(name, args, { session, clientName: "Claude Code" });
  const { tabId } = JSON.parse(textOf(await call("tabs_create", { url: CHECKOUT })));
  const tab = WhimsyClaude.tabById(tabId);
  const place = textOf(await call("read_page", { tabId })).split("\n").find(l => /button "Place order"/.test(l)).match(/\[(ref_\d+)\]/)[1];
  const holds = [];
  // A fake clock: the hold's timer fires at once, recording how long it was.
  const restore = WhimsyAgentTasks._setTimerForTesting((ms, fn) => {
    if (ms == WhimsyAgentTasks.approvalTimeoutMs) {
      return () => {};
    }
    holds.push(ms);
    Promise.resolve().then(fn);
    return () => {};
  });
  const task = WhimsyAgentTasks.forSession(session);
  try {
    let result = await call("click", { tabId, ref: place });
    is(textOf(result), "Waiting for the person to approve; call again to keep waiting", "The held call returns the waiting text");
    ok(!result.isError, "not as an error");
    ok(holds[0] > 0 && holds[0] < 110000, `before the bridge's 120s limit (${holds[0]}ms)`);
    is(task.pause?.kind, "pay", "and the pause stays");
    result = await call("click", { tabId, ref: place });
    is(textOf(result), WhimsyAgentGuard.WAITING_TEXT, "Calling again keeps waiting");
    is(holds.length, 2, "one hold per call");
    is(await resultOf(tab), "", "Nothing was pressed");
  } finally {
    restore();
  }
  WhimsyAgentTasks.decide(task.id, "do");
  const done = await call("click", { tabId, ref: place });
  ok(!done.isError, "After Pay, the next call acts");
  is((await resultOf(tab)).trim(), "ordered", "and the order goes through once");
  await call("tabs_close", { tabId });
});

add_task(async function captcha_waits_no_click() {
  WhimsyClaude.timing.captchaPoll = 100;
  const task = WhimsyAgentTasks.start({ mode: "drive" });
  const { tabId, tab, tree } = await open(task, CAPTCHA);
  const pending = own(task, "click", { tabId, ref: refIn(tree, /checkbox "I'm not a robot"/) });
  const pause = await waitForPause(task, "captcha");
  Assert.deepEqual(pause.choices, ["self", "skip"], "Show the tab or Skip this site; the agent never answers it");
  await new Promise(r => setTimeout(r, 300));
  is(await resultOf(tab), "", "The check wasn't clicked");
  const loaded = BrowserTestUtils.browserLoaded(tab.linkedBrowser, false, CAPTCHA + "?passed");
  BrowserTestUtils.startLoadingURIString(tab.linkedBrowser, CAPTCHA + "?passed");
  await loaded;
  const result = await pending;
  ok(textOf(result).includes("moved on"), "Once the page moves on, the task carries on");
  await own(task, "tabs_close", { tabId });
  WhimsyAgentTasks.finish(task.id);
});

// --- W30 agentplus: Sign in fills the saved login ---

const LOGIN_FORM = ROOT + "whimsy_login_form.html";
const LoginInfo = Components.Constructor("@mozilla.org/login-manager/loginInfo;1", Ci.nsILoginInfo, "init");
const SECRET = "s3cret-pw-XYZ-never-shown";
const OTHER_SECRET = "other-site-pw-QQQ";

function savedLogin(origin, username, password) {
  return new LoginInfo(origin, origin, null, username, password, "username", "password");
}

async function withLogins(logins, fn) {
  // The form starts empty (no autofill on load), so the fill is the card's.
  await SpecialPowers.pushPrefEnv({
    set: [
      ["signon.rememberSignons", true],
      ["signon.autofillForms", false],
      ["signon.testOnlyUserHasInteractedByPrefValue", true],
      ["signon.testOnlyUserHasInteractedWithDocument", true],
    ],
  });
  for (const login of logins) {
    await Services.logins.addLoginAsync(login);
  }
  try {
    await fn();
  } finally {
    await Services.logins.removeAllUserFacingLoginsAsync();
    await SpecialPowers.popPrefEnv();
  }
}

const formValues = tab => SpecialPowers.spawn(tab.linkedBrowser, [], () => ({
  username: content.document.getElementById("username").value,
  password: content.document.getElementById("password").value,
  type: content.document.getElementById("password").type,
}));

function neverLeaks(task, results, pause) {
  const everything = [JSON.stringify(task.steps), ...results.map(textOf), JSON.stringify({ ...pause, waiters: null })].join("\n");
  ok(!everything.includes(SECRET), "The password is in no tool result, Activity step, or pause card");
  ok(!everything.includes(OTHER_SECRET), "nor another site's password");
}

add_task(async function sign_in_fills_the_saved_login_and_submits() {
  await withLogins([
    savedLogin("https://example.com", "ethan", SECRET),
    savedLogin("https://example.org", "other", OTHER_SECRET),
    savedLogin("https://test1.example.com", "sub", OTHER_SECRET),
  ], async () => {
    const task = WhimsyAgentTasks.start({ mode: "drive" });
    const { tabId, tab, tree } = await open(task, LOGIN_FORM);
    const results = [];
    const typing = own(task, "type", { tabId, ref: refIn(tree, /textbox "Password"/), text: "whatever" });
    const pause = await waitForPause(task, "sign-in");
    Assert.deepEqual(pause.preview.logins.map(l => l.username), ["ethan"], "Only this origin's saved login is offered, never example.org's or a subdomain's");
    is(fieldValue(pause.preview, "Account"), "ethan", "The Account row names the saved username");
    Assert.deepEqual(pause.choices, ["do", "self", "skip"], "Sign in joins I’ll sign in and Don’t sign in");
    ok(pause.preview.fields.some(f => f.sensitive == "password" && !f.value), "The password row stays hidden");
    WhimsyAgentTasks.decide(task.id, "do");
    const typed = await typing;
    results.push(typed);
    ok(textOf(typed).includes("filled the saved login"), "Claude learns only that it was filled");
    ok(!textOf(typed).includes("ethan"), "not even the username");
    Assert.deepEqual(await formValues(tab), { username: "ethan", password: SECRET, type: "password" }, "The login manager filled both fields in the page");
    neverLeaks(task, results, pause);

    // Submitting what was just filled is the same approved step.
    const clicked = await own(task, "click", { tabId, ref: refIn(tree, /button "Sign in"/) });
    results.push(clicked);
    ok(!task.pause, "No second card for pressing Sign in");
    is(textOf(clicked), 'Clicked button "Sign in".', "The agent submitted");
    is(task.loginFilled ?? null, null, "and the allowance was one-time");
    neverLeaks(task, results, pause);
    await own(task, "tabs_close", { tabId });
    WhimsyAgentTasks.finish(task.id);
  });
});

add_task(async function sign_in_button_fills_first_then_presses() {
  await withLogins([savedLogin("https://example.com", "ethan", SECRET)], async () => {
    const task = WhimsyAgentTasks.start({ mode: "drive" });
    const { tabId, tab, tree } = await open(task, LOGIN_FORM);
    const pressing = own(task, "click", { tabId, ref: refIn(tree, /button "Sign in"/) });
    const pause = await waitForPause(task, "sign-in");
    is(fieldValue(pause.preview, "Account"), "ethan", "Pressing Sign in with empty fields offers the saved login");
    const loaded = BrowserTestUtils.browserLoaded(tab.linkedBrowser, false, url => url.startsWith("https://example.com/whimsy-login"));
    WhimsyAgentTasks.decide(task.id, "do");
    const clicked = await pressing;
    is(textOf(clicked), 'Whimsy filled the saved login for this site first. Clicked button "Sign in".', "Filled, then pressed");
    await loaded;
    neverLeaks(task, [clicked], pause);
    await own(task, "tabs_close", { tabId });
    WhimsyAgentTasks.finish(task.id);
  });
});

add_task(async function several_saved_logins_make_a_chooser() {
  await withLogins([
    savedLogin("https://example.com", "ethan", SECRET),
    savedLogin("https://example.com", "work", SECRET + "-work"),
  ], async () => {
    const task = WhimsyAgentTasks.start({ mode: "drive" });
    const { tabId, tab, tree } = await open(task, LOGIN_FORM);
    const typing = own(task, "type", { tabId, ref: refIn(tree, /textbox "Password"/), text: "x" });
    const pause = await waitForPause(task, "sign-in");
    is(pause.preview.logins.length, 2, "Both logins are offered");
    is(pause.preview.login, pause.preview.logins[0].guid, "the first picked");
    const work = pause.preview.logins.find(l => l.username == "work");
    ok(!WhimsyAgentTasks.chooseLogin(task.id, pause.id, "not-a-saved-guid"), "Only the card's own logins can be chosen");
    ok(WhimsyAgentTasks.chooseLogin(task.id, pause.id, work.guid), "Choosing work");
    is(fieldValue(pause.preview, "Account"), "work", "renames the Account row");
    WhimsyAgentTasks.decide(task.id, "do");
    const typed = await typing;
    is((await formValues(tab)).username, "work", "and that login is the one filled");
    neverLeaks(task, [typed], pause);
    await own(task, "tabs_close", { tabId });
    WhimsyAgentTasks.finish(task.id);
  });
});

add_task(async function no_saved_login_is_todays_hand_over() {
  await withLogins([savedLogin("https://example.org", "other", OTHER_SECRET), savedLogin("https://test1.example.com", "sub", OTHER_SECRET)], async () => {
    const task = WhimsyAgentTasks.start({ mode: "drive" });
    const { tabId, tree } = await open(task, LOGIN_FORM);
    const typing = own(task, "type", { tabId, ref: refIn(tree, /textbox "Password"/), text: "x" });
    const pause = await waitForPause(task, "sign-in");
    ok(!pause.preview.logins, "Another site's login is never offered here");
    ok(!fieldValue(pause.preview, "Account"), "and no Account is named");
    Assert.deepEqual(pause.choices, ["self", "skip"], "I’ll sign in or Don’t sign in, as before");
    WhimsyAgentTasks.decide(task.id, "skip");
    const typed = await typing;
    neverLeaks(task, [typed], pause);
    await own(task, "tabs_close", { tabId });
    WhimsyAgentTasks.finish(task.id);
  });
});

add_task(async function private_windows_never_fill() {
  await withLogins([savedLogin("https://example.com", "ethan", SECRET)], async () => {
    const win = await BrowserTestUtils.openNewBrowserWindow({ private: true });
    const tab = await BrowserTestUtils.openNewForegroundTab(win.gBrowser, LOGIN_FORM);
    const verdict = { kind: "sign-in", host: "example.com", handOver: true, preview: { fields: [{ l10nId: "whimsy-agent-field-site", label: "Site", value: "example.com" }] } };
    await WhimsyClaude.offerSavedLogin(tab, verdict);
    ok(!verdict.preview.logins, "No saved login is offered in a private window");
    ok(!verdict.choices, "so the card stays a hand-over");
    const guid = (await Services.logins.searchLoginsAsync({ origin: "https://example.com" }))[0].QueryInterface(Ci.nsILoginMetaInfo).guid;
    const forced = { preview: { login: guid, logins: [{ guid, username: "ethan" }] } };
    is(await WhimsyClaude.fillSavedLogin(tab, forced, { locator: {} }), false, "and nothing fills there even when asked");
    is((await formValues(tab)).password, "", "The form stays empty");
    await BrowserTestUtils.closeWindow(win);
  });
});
