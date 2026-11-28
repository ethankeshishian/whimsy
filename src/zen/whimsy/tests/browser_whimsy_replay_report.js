/* Any copyright is dedicated to the Public Domain.
   https://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

// W32 Ask 8 (A): Report a Problem… on the Agent runs page opens a sheet.
// Nothing is ticked at first; Open GitHub Issue saves it to Downloads and opens an issue with
// only the person's text. The file keeps what debugs a run (tools, times,
// error codes, model, version) and nothing identifying.

const { WhimsyClaudeReplay } = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsyClaudeReplay.sys.mjs");
const { WhimsyAIStore } = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsyAIStore.sys.mjs");

const KEEP = "whimsy.claude.replay";

// Identifying data seeded into a run and its chat; none of it may reach
// the report file.
const SEED = {
  host: "mail.private-bank.example",
  path: "/accounts/ACCT-55120/statements",
  query: "SECRET-QUERY-9137",
  fragment: "FRAGMENT-4410",
  first: "Jordan",
  last: "Avery",
  email: "jordan.avery@example.org",
  typed: "my-typed-passphrase-ox7",
  home: "/Users/jordanavery/Documents/taxes.pdf",
  key: "sk-ant-api03-SEEDEDKEY0000",
  cookie: "sessionid=COOKIE-77aa",
  account: "acct_8812345",
  client: "Casey Morgan's Agent",
  chat: "Pay my rent to my landlord Riley Brooks",
  thumb: "data:image/jpeg;base64,THUMBSEEDTHUMBSEED",
};
const LEAKS = [
  SEED.host, "private-bank", "ACCT-55120", "statements", SEED.query, SEED.fragment, SEED.first, SEED.last,
  "jordan", "avery", SEED.email, "@example.org", SEED.typed, "passphrase", SEED.home, "/Users/", "jordanavery",
  "taxes", SEED.key, "sk-ant", "SEEDEDKEY", "sessionid", "COOKIE-77aa", SEED.account, "8812345", "Casey",
  "Morgan", "Riley", "Brooks", "landlord", "rent", "THUMBSEED", "data:image", "https://", "Inbox",
];

let thread = null;

async function seed() {
  await WhimsyClaudeReplay.clear();
  thread = await WhimsyAIStore.createThread({ title: `Rent for ${SEED.first} ${SEED.last}` });
  await WhimsyAIStore.append(thread.id, { role: "user", text: SEED.chat });
  await WhimsyAIStore.append(thread.id, { role: "assistant", text: `I’ll email ${SEED.email} the receipt.` });
  await WhimsyAIStore.append(thread.id, {
    role: "card", card: "agent-plan", state: "ready", request: SEED.chat, line: `Open ${SEED.host} for ${SEED.first}`,
  });
  const task = {
    id: "seeded-task", client: "whimsy", clientName: SEED.client, mode: "background", threadId: thread.id,
    title: `Pay rent for ${SEED.first} ${SEED.last}`, provider: "claude", model: "claude-opus-5-5", approvals: 1,
  };
  const page = `https://${SEED.host}${SEED.path}?q=${SEED.query}&email=${encodeURIComponent(SEED.email)}#${SEED.fragment}`;
  const title = `${SEED.first} ${SEED.last} – Inbox (${SEED.email})`;
  await WhimsyClaudeReplay.record({ tool: "navigate", args: { url: page }, url: page, title, task });
  await WhimsyClaudeReplay.record({ tool: "type", args: { text: SEED.typed, ref: "ref_3" }, url: page, title, task });
  await WhimsyClaudeReplay.record({ tool: "find", args: { query: SEED.email }, url: page, title, task });
  await WhimsyClaudeReplay.record({
    tool: "click", args: { ref: "ref_9" }, url: page, title, task, ok: false,
    error: `Element not found for ${SEED.email} at ${SEED.home} (${SEED.cookie}; ${SEED.key}; ${SEED.account})`,
  });
  await WhimsyClaudeReplay.record({ tool: SEED.typed, args: {}, url: page, title, task });
  await WhimsyClaudeReplay.flush();
  const [run] = await WhimsyClaudeReplay.runs();
  // A snapshot, as a captured web step would have.
  run.steps[0].thumb = SEED.thumb;
  return run;
}

function assertClean(text, what) {
  for (const leak of LEAKS) {
    ok(!text.toLowerCase().includes(leak.toLowerCase()), `${what} has no “${leak}”`);
  }
}

add_setup(async function () {
  await SpecialPowers.pushPrefEnv({ set: [[KEEP, true]] });
  registerCleanupFunction(async () => {
    await WhimsyClaudeReplay.clear();
    if (thread) {
      await WhimsyAIStore.deleteThread(thread.id);
    }
  });
});

add_task(async function report_file_has_nothing_identifying() {
  const run = await seed();
  is(run.clientName, SEED.client, "The seeded run carries identifying data");
  ok(run.steps[0].url.includes(SEED.host) && run.steps[0].title.includes(SEED.first), "in its steps");
  is(run.provider, "claude", "The run keeps which provider ran it");
  is(run.model, "claude-opus-5-5", "and which model");

  const { messages } = await WhimsyClaudeReplay.reportInputs(run);
  is(messages.length, 3, "The chat's messages are read for the report");
  is(WhimsyClaudeReplay.reportText(run, { messages, version: "1.2.3" }), "", "Nothing ticked attaches nothing");

  const text = WhimsyClaudeReplay.reportText(run, { steps: true, chat: true, messages, version: "1.2.3" });
  assertClean(text, "The report");
  const data = JSON.parse(text);
  is(data.whimsy, "1.2.3", "It names Whimsy's version");
  is(data.run.provider, "claude", "the provider");
  is(data.run.model, "claude-opus-5-5", "and the model");
  is(data.run.agent, "whimsy", "whose agent ran it, not the app's name");
  is(data.run.mode, "background", "the mode");
  is(data.run.steps, 5, "and how many steps");
  Assert.deepEqual(data.steps.map(s => s.tool), ["navigate", "type", "find", "click", "other"], "Each step's tool, or other");
  ok(data.steps.every(s => Number.isInteger(s.atMs) && s.atMs >= 0), "with its time from the start");
  is(data.steps[3].error, "not-found", "A failed step keeps only an error code");
  ok(data.steps.every(s => Object.keys(s).every(k => ["tool", "atMs", "ok", "error"].includes(k))), "No other step fields");
  Assert.deepEqual(data.chat.map(m => m.role), ["user", "assistant", "card"], "The chat keeps its message roles");
  ok(data.chat.every(m => Object.keys(m).every(k => ["role", "card", "state", "atMs"].includes(k))), "and never their text");
  is(data.chat[2].card, "agent-plan", "A card keeps its type");

  // A key pasted where a model name goes is dropped.
  const odd = { ...run, provider: SEED.home, model: SEED.key };
  const oddData = WhimsyClaudeReplay.reportData(odd, { steps: true, version: SEED.home });
  ok(!oddData.run.provider && !oddData.run.model && !oddData.whimsy, "Odd provider, model, and version values are dropped");

  const dir = await IOUtils.createUniqueDirectory(PathUtils.tempDir, "whimsy-report");
  const path = await WhimsyClaudeReplay.saveReport(text, dir);
  ok(PathUtils.filename(path).startsWith("whimsy-agent-run") && path.endsWith(".json"), "Saved as a run file");
  const saved = await IOUtils.readUTF8(path);
  is(saved, text, "The file is exactly the report");
  assertClean(saved, "The saved file");
  const again = await WhimsyClaudeReplay.saveReport(text, dir);
  isnot(again, path, "A second report doesn't overwrite the first");
  await IOUtils.remove(dir, { recursive: true });

  const issue = new URL(WhimsyClaudeReplay.issueURL("  It stopped at step 4  "));
  is(issue.origin + issue.pathname, "https://github.com/ethankeshishian/whimsy/issues/new", "The issue opens on GitHub");
  is(issue.searchParams.get("body"), "It stopped at step 4", "with only the person's text");
  ok(!new URL(WhimsyClaudeReplay.issueURL("")).search, "and no text when none was typed");
});

add_task(async function report_sheet_saves_only_what_is_ticked() {
  const seeded = await seed();
  const saves = [];
  const issues = [];
  const { saveReport, issueURL } = WhimsyClaudeReplay;
  WhimsyClaudeReplay.saveReport = async text => {
    saves.push(text);
    return "";
  };
  WhimsyClaudeReplay.issueURL = text => {
    issues.push(text);
    return "about:blank#whimsy-report";
  };
  try {
    await BrowserTestUtils.withNewTab("about:whimsy?replay", async browser => {
      const doc = browser.contentDocument;
      const $ = id => doc.getElementById(id);
      await TestUtils.waitForCondition(() => doc.documentElement.hasAttribute("data-ready"), "The page loads its runs");
      // Every string on the page, the closed sheet's included, has the
      // arguments it needs (the steps row once had no $count).
      const label = $("whimsy-replay-report-steps-label");
      Assert.deepEqual(doc.l10n.getAttributes(label), { id: "whimsy-replay-report-steps", args: { count: 0 } }, "The steps row has a count before any run is open");
      await doc.l10n.translateFragment(doc.documentElement);
      ok(true, "The whole page translates without a resolver error");
      const report = $("whimsy-replay-report");
      ok(!report.hidden, "Report a Problem… is shown");
      is(report.previousElementSibling, $("whimsy-replay-copy"), "after Copy Log");
      is(report.nextElementSibling, $("whimsy-replay-delete"), "and before Delete Run");

      report.click();
      const sheet = $("whimsy-replay-report-sheet");
      await TestUtils.waitForCondition(() => sheet.open, "The sheet opens");
      ok(!$("whimsy-replay-report-steps").checked && !$("whimsy-replay-report-chat").checked, "Nothing is ticked at first");
      ok(!$("whimsy-replay-report-chat-row").hidden, "This chat is offered for a run from a chat");
      await TestUtils.waitForCondition(
        () => $("whimsy-replay-report-steps-label").textContent.includes("(5)"),
        "The steps row counts the run's steps"
      );
      ok(!doc.querySelector("#whimsy-replay-report-sheet [data-l10n-id='whimsy-replay-report-note']"), "No snapshots to attach");

      $("whimsy-replay-report-steps").click();
      $("whimsy-replay-report-chat").click();
      const inputs = await WhimsyClaudeReplay.reportInputs(seeded);

      $("whimsy-replay-report-what").value = "The click never landed";
      const opened = BrowserTestUtils.waitForNewTab(gBrowser, "about:blank#whimsy-report");
      $("whimsy-replay-report-open").click();
      const tab = await opened;
      ok(!sheet.open, "The sheet closes");
      is(saves.length, 1, "The file is saved");
      is(saves[0], WhimsyClaudeReplay.reportText(seeded, { steps: true, chat: true, ...inputs }), "with what was ticked");
      assertClean(saves[0], "The saved file");
      Assert.deepEqual(issues, ["The click never landed"], "The issue carries the person's text");
      BrowserTestUtils.removeTab(tab);

      report.click();
      await TestUtils.waitForCondition(() => sheet.open, "The sheet opens again");
      ok(!$("whimsy-replay-report-steps").checked, "Unticked again");
      $("whimsy-replay-report-cancel").click();
      ok(!sheet.open, "Cancel closes it");
      is(saves.length, 1, "without saving anything");
    });
  } finally {
    WhimsyClaudeReplay.saveReport = saveReport;
    WhimsyClaudeReplay.issueURL = issueURL;
  }
});
