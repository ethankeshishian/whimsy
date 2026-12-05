/* Any copyright is dedicated to the Public Domain.
   https://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

const {
  WhimsyLocalProjects: Projects,
  LocalProjectsTesting: ProjectTesting,
  LOCAL_PROJECTS_PREF,
  PROJECT_SUPERVISOR,
  parseProcessArgv,
  quoteArg,
  projectLaunchOptions,
} = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsyLocalProjects.sys.mjs");
const { WhimsyLocalProjectsUI: ProjectUI } = ChromeUtils.importESModule(
  "resource:///modules/whimsy/WhimsyLocalProjectsUI.sys.mjs"
);
const { WhimsyLiveFolders } = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsyLiveFolders.sys.mjs");
const { PORTS_PREF, BONJOUR_PREF } = ChromeUtils.importESModule(
  "resource:///modules/whimsy/WhimsyLocalServersLiveFolder.sys.mjs"
);
const { HttpServer } = ChromeUtils.importESModule("resource://testing-common/httpd.sys.mjs");
const { Subprocess } = ChromeUtils.importESModule("resource://gre/modules/Subprocess.sys.mjs");
const { AppConstants } = ChromeUtils.importESModule("resource://gre/modules/AppConstants.sys.mjs");
const PROJECT_CWD = PathUtils.join(Services.dirsvc.get("Home", Ci.nsIFile).path, "Repos", "api");
const initialProjectState = {};
let storedProjects = [];
let discoveries = new Map();
let launches = [];
let prompts = [];
let accept = true;

// Explicitly controlled pipes: waits use process/pipe state, never delays.
class ProjectTestPipe {
  chunks = [];
  pending = null;
  closed = false;

  read() {
    if (this.chunks.length) {
      return Promise.resolve(this.chunks.shift());
    }
    if (this.closed) {
      return Promise.resolve(new ArrayBuffer(0));
    }
    return new Promise(resolve => { this.pending = resolve; });
  }

  push(text) {
    const bytes = typeof text == "string" ? new TextEncoder().encode(text).buffer : text;
    if (this.pending) {
      const resolve = this.pending;
      this.pending = null;
      resolve(bytes);
    } else {
      this.chunks.push(bytes);
    }
  }

  close() {
    this.closed = true;
    this.pending?.(new ArrayBuffer(0));
    this.pending = null;
  }
}

function projectProcess(project) {
  let exited;
  const done = new Promise(resolve => { exited = resolve; });
  const proc = {
    project,
    stdout: new ProjectTestPipe(),
    stderr: new ProjectTestPipe(),
    stops: 0,
    holdDrain: false,
    wait: () => done,
    drain() { this.stdout.close(); this.stderr.close(); },
    finish() { exited({ exitCode: 0 }); this.drain(); },
    async stop() {
      this.stops++;
      exited({ exitCode: -9 });
      if (!this.holdDrain) {
        this.drain();
      }
    },
  };
  launches.push(proc);
  return proc;
}

async function resetProjects() {
  for (const proc of launches) {
    proc.holdDrain = false;
    proc.finish();
  }
  await Promise.all([...Projects._operations.values()].map(op => op.catch(() => {})));
  await Promise.all([...Projects._runs.values()].map(run => run.done.catch(() => {})));
  await Projects._saving.catch(() => {});
  Projects._projects = new Map();
  Projects._runs = new Map();
  Projects._operations = new Map();
  Projects._loaded = null;
  Projects._saving = Promise.resolve();
  storedProjects = [];
  discoveries = new Map();
  launches = [];
  prompts = [];
  accept = true;
  ProjectTesting.read = async () => structuredClone(storedProjects);
  ProjectTesting.write = async rows => { storedProjects = structuredClone(rows); };
  ProjectTesting.discover = async () => discoveries;
  ProjectTesting.spawn = async project => {
    ok(storedProjects.find(row => row.cwd == project.cwd)?.approved.includes(project.command),
      "The exact command and cwd are approved durably before spawn");
    return projectProcess(project);
  };
  ProjectTesting.confirm = async (_win, options) => {
    prompts.push(options);
    return accept;
  };
  Projects.changed();
}

async function remember({ cwd = PROJECT_CWD, command = "npm run dev", port = 3000 } = {}) {
  discoveries = new Map([[port, { cwd, command }]]);
  const running = await Projects.observe([{ id: String(port), port, title: "Untrusted page title", url: `http://localhost:${port}/` }]);
  discoveries = new Map();
  const stopped = await Projects.observe([]);
  return { running, stopped };
}

add_setup(async function () {
  for (const key of ["_projects", "_runs", "_operations", "_loaded", "_saving"]) {
    initialProjectState[key] = Projects[key];
  }
  const testing = { ...ProjectTesting };
  registerCleanupFunction(async () => {
    await resetProjects();
    Object.assign(ProjectTesting, testing);
    Object.assign(Projects, initialProjectState);
    Projects.changed();
    Services.clipboard.emptyClipboard(Ci.nsIClipboard.kGlobalClipboard);
  });
  await SpecialPowers.pushPrefEnv({ set: [
    [LOCAL_PROJECTS_PREF, true],
    ["whimsy.feature.live-folders-local-servers", true],
    [BONJOUR_PREF, false],
  ] });
  await resetProjects();
});

add_task(async function test_process_argv_and_login_shell_boundary() {
  const argv = ["/path with spaces/node", "dev.js", "a'b; $(touch unwanted)", ""];
  const body = new TextEncoder().encode(`/executable\0\0\0${argv.join("\0")}\0SECRET_ENV=not-an-argument\0`);
  const bytes = new Uint8Array(4 + body.length);
  new DataView(bytes.buffer).setInt32(0, argv.length, true);
  bytes.set(body, 4);
  Assert.deepEqual(parseProcessArgv(bytes), argv, "Native argv preserves argument boundaries and excludes the environment");
  is(parseProcessArgv(new Uint8Array(3)), null, "Truncated process records are rejected");
  is(quoteArg(argv[2]), "'a'\\''b; $(touch unwanted)'", "Process arguments are quoted as literal arguments");
  const command = "npm run dev -- --label 'api; a b'";
  const options = projectLaunchOptions({ cwd: PROJECT_CWD, command });
  is(options.command, "/bin/bash", "Subprocess runs the group supervisor");
  is(options.workdir, PROJECT_CWD, "The folder is the working directory, not shell syntax");
  Assert.deepEqual(options.arguments.slice(4), ["-l", "-c", command], "The user's login shell receives the exact approved command");
  is(options.arguments[3], Services.env.get("SHELL") || "/bin/zsh", "The user's shell is retained");
  ok(options.environment.PATH, "The session environment is inherited before loading the login environment");
});

add_task(async function test_remember_approval_restart_stop_and_restore() {
  await resetProjects();
  const { running, stopped } = await remember();
  is(running[0].title, "api · :3000", "Running row has exactly the project and port");
  is(stopped[0].title, "api · stopped", "A previously seen project stays with the exact stopped copy");
  is(running[0].id, stopped[0].id, "Stopping preserves the row and tab identity");
  is(launches.length, 0, "Discovery and restoration never execute a command");
  accept = false;
  ok(!(await Projects.start(PROJECT_CWD, window)), "Declining first approval does not run");
  is(launches.length, 0, "No subprocess after cancellation");
  is(prompts[0].title, "api isn’t running", "The prompt retains the curly apostrophe");
  ok(prompts[0].body.includes(PROJECT_CWD) && prompts[0].body.includes("npm run dev"), "Approval shows the cwd and complete command");
  ok(prompts[0].cancelDefault, "An unconsidered Return cannot approve a discovered command");

  accept = true;
  Assert.deepEqual(await Promise.all([Projects.start(PROJECT_CWD, window), Projects.start(PROJECT_CWD, window)]),
    [true, false], "Double Start creates exactly one process");
  is(prompts.length, 2, "First accepted start asks once");
  is(launches.length, 1, "Only one owned process exists");
  const first = launches[0];
  first.stdout.push("ready\nError: API failed\n");
  first.stderr.push("fatal: dependency unavailable\n");
  await TestUtils.waitForCondition(() => Projects._runs.get(PROJECT_CWD).lines.length == 3, "Both streams are read as they arrive");
  const errors = Projects.formatErrors(PROJECT_CWD, "http://localhost:3000/", ["page console error"]);
  ok(errors.includes("Folder: " + PROJECT_CWD) && errors.includes("Command: npm run dev"), "Agent handoff identifies the project and command");
  ok(errors.includes("Console errors:\npage console error"), "Page console errors are included");
  ok(errors.includes("Error: API failed") && errors.includes("fatal: dependency unavailable"), "Both streams' errors are included");
  ok(!errors.includes("\nready\n"), "Ordinary log output is excluded from Copy errors");

  first.holdDrain = true;
  const restarting = Projects.restart(PROJECT_CWD, window);
  await TestUtils.waitForCondition(() => first.stops == 1, "Restart stops the original group first");
  is(launches.length, 1, "A restart waits for the old group's pipes to drain");
  first.drain();
  ok(await restarting, "Restart starts after the original process and pipes finish");
  is(launches.length, 2, "Restart starts exactly one replacement");
  is(prompts.length, 2, "An approved command is not prompted for again");
  ok(await Projects.stop(PROJECT_CWD), "Stop terminates an owned group");
  is(launches[1].stops, 1, "Stop targets the replacement process");
  ok(!Projects.get(PROJECT_CWD).running, "The project returns to stopped");

  Projects._projects = new Map();
  Projects._loaded = null;
  await Projects.load();
  ok(!Projects.get(PROJECT_CWD).running, "A browser restart never restores a process as running");
  is(launches.length, 2, "Loading saved state never starts anything");
  ok(await Projects.start(PROJECT_CWD, window), "The saved approved command can be started explicitly");
  is(prompts.length, 2, "Approval survives a browser restart");
  await Projects.stop(PROJECT_CWD);
});

add_task(async function test_approval_scope_and_pending_change() {
  await resetProjects();
  await remember();
  let answer;
  ProjectTesting.confirm = async () => new Promise(resolve => { answer = resolve; });
  const starting = Projects.start(PROJECT_CWD, window);
  await TestUtils.waitForCondition(() => !!answer, "The approval sheet is pending");
  await remember({ command: "npm run different" });
  answer(true);
  ok(!(await starting), "Approval for an old command cannot approve its replacement");
  is(launches.length, 0, "No changed command was launched");
  ProjectTesting.confirm = async (_win, options) => { prompts.push(options); return true; };
  await Projects.start(PROJECT_CWD, window);
  await Projects.stop(PROJECT_CWD);
  const other = PathUtils.join(PathUtils.profileDir, "other-api");
  await remember({ cwd: other, command: "npm run different", port: 3001 });
  await Projects.start(other, window);
  is(prompts.length, 2, "An identical command in a different cwd requires separate approval");
  await Projects.stop(other);
  await remember();
  await Projects.start(PROJECT_CWD, window);
  is(prompts.length, 3, "A new command in an approved cwd requires approval");
  await Projects.stop(PROJECT_CWD);
  await remember({ command: "npm run different" });
  await Projects.start(PROJECT_CWD, window);
  is(prompts.length, 3, "A previously approved exact command needs approval only once");
  await Projects.stop(PROJECT_CWD);
  discoveries = new Map([[3000, { cwd: PROJECT_CWD, command: "npm run dev" }]]);
  await Projects.observe([{ id: "3000", port: 3000 }]);
  ok(!(await Projects.stop(PROJECT_CWD)), "Externally started servers cannot be killed by Whimsy");
  ok(!(await Projects.restart(PROJECT_CWD, window)), "Externally started servers cannot be restarted by Whimsy");
  await SpecialPowers.pushPrefEnv({ set: [[LOCAL_PROJECTS_PREF, false]] });
  is(await Projects.start(PROJECT_CWD, window), false, "The disabled feature cannot launch");
  is(prompts.length, 3, "The disabled feature does not prompt");
  await SpecialPowers.popPrefEnv();
});

add_task(async function test_port_changes_utf8_and_bounded_logs() {
  await resetProjects();
  const { running } = await remember();
  discoveries = new Map([[5173, { cwd: PROJECT_CWD, command: "npm run dev" }]]);
  const moved = await Projects.observe([{ id: "5173", port: 5173 }]);
  is(moved.length, 1, "A project on a new port keeps one row");
  is(moved[0].id, running[0].id, "Port changes preserve the project identity");
  is(moved[0].title, "api · :5173", "The row follows the new port");
  discoveries = new Map();
  await Projects.observe([]);
  await Projects.start(PROJECT_CWD, window);
  const run = Projects._runs.get(PROJECT_CWD);
  const bytes = new TextEncoder().encode("Error: isn’t ready\n");
  const split = bytes.indexOf(0xe2) + 1;
  launches[0].stdout.push(bytes.slice(0, split).buffer);
  launches[0].stdout.push(bytes.slice(split).buffer);
  await TestUtils.waitForCondition(() => run.lines.length == 1, "Split UTF-8 arrives as one line");
  is(run.lines[0].text, "Error: isn’t ready", "Streaming preserves curly punctuation");
  for (let i = 0; i < 2010; i++) {
    Projects.appendLog(PROJECT_CWD, run, `line ${i}`, false);
  }
  is(run.lines.length, 2000, "A long-running project's log stays bounded");
  is(run.lines.at(-1).text, "line 2009", "The newest lines remain available");
  await Projects.stop(PROJECT_CWD);
});

function plainCopy(value) {
  return value.replace(/[\u2066-\u2069]/g, "");
}

function aa(element, under, description) {
  const canvas = document.createElementNS("http://www.w3.org/1999/xhtml", "canvas");
  canvas.width = canvas.height = 1;
  const ctx = canvas.getContext("2d");
  const rgb = (color, base) => {
    for (const fill of [base, color]) {
      ctx.fillStyle = fill;
      ctx.fillRect(0, 0, 1, 1);
    }
    return [...ctx.getImageData(0, 0, 1, 1).data.slice(0, 3)];
  };
  const lum = channels => channels.map(n => n / 255).map(n => n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4)
    .reduce((sum, n, i) => sum + n * [0.2126, 0.7152, 0.0722][i], 0);
  const style = getComputedStyle(element);
  const bg = rgb(style.backgroundColor, under);
  const fg = rgb(style.color, `rgb(${bg.join(",")})`);
  const [hi, lo] = [lum(fg), lum(bg)].sort((a, b) => b - a);
  Assert.greaterOrEqual((hi + 0.05) / (lo + 0.05), 4.5, description);
}

async function translated(element) {
  await document.l10n.translateFragment(element);
  await whimsySettled();
}

async function clickProjectButton(root, suffix) {
  const button = root.querySelector(`[data-l10n-id="whimsy-local-project-${suffix}"]`);
  ok(button && BrowserTestUtils.isVisible(button), `${suffix} is visible`);
  EventUtils.synthesizeMouseAtCenter(button, {}, window);
  return button;
}

add_task(async function test_approved_ui_copy_logs_clipboard_and_boundaries() {
  await resetProjects();
  const server = new HttpServer();
  server.registerPathHandler("/", (_req, response) => {
    response.setHeader("Content-Type", "text/html", false);
    response.write(`<!doctype html><title>api page</title><script>console.error("only this project’s console error");</script><iframe src="http://127.0.0.1:${server.identity.primaryPort}/frame"></iframe>`);
  });
  server.registerPathHandler("/frame", (_req, response) => {
    response.setHeader("Content-Type", "text/html", false);
    response.write('<!doctype html><script>console.error("embedded frame error");</script>');
  });
  server.start(-1);
  let provider;
  let otherTab;
  let privateWin;
  registerCleanupFunction(async () => {
    if (privateWin && !privateWin.closed) {
      await BrowserTestUtils.closeWindow(privateWin);
    }
    if (otherTab?.isConnected) {
      BrowserTestUtils.removeTab(otherTab);
    }
    if (provider?.manager.getFolderForLiveFolder(provider)) {
      provider.manager.deleteFolder(provider.id);
    }
    await new Promise(resolve => server.stop(resolve));
  });
  const port = server.identity.primaryPort;
  await SpecialPowers.pushPrefEnv({ set: [[PORTS_PREF, String(port)]] });
  discoveries = new Map([[port, { cwd: PROJECT_CWD, command: "npm run dev" }]]);
  provider = await WhimsyLiveFolders.createLocalServersFolder(window);
  ok(provider, "The existing Local servers live folder is reused");
  const folder = provider.manager.getFolderForLiveFolder(provider);
  const composite = `${provider.id}:project:${encodeURIComponent(PROJECT_CWD)}`;
  await TestUtils.waitForCondition(() => folder.tabs.some(tab => tab.getAttribute("zen-live-folder-item-id") == composite), "A project row appears");
  const tab = folder.tabs.find(t => t.getAttribute("zen-live-folder-item-id") == composite);
  const url = `http://localhost:${port}/`;
  const loaded = BrowserTestUtils.browserLoaded(tab.linkedBrowser, false, url);
  await BrowserTestUtils.switchTab(gBrowser, tab);
  await loaded;
  const stack = tab.linkedBrowser.closest(".browserStack");
  // DIAG-TEMP
  const diag = async (label, ctx) => {
    const g = ctx.currentWindowGlobal;
    info(`DIAG ${label} ctx=${ctx.id} uri=${g?.documentURI?.spec} inner=${g?.innerWindowId} pid=${g?.osPid} content=${g?.documentPrincipal?.isContentPrincipal}`);
    try {
      info(`DIAG ${label} actor=` + JSON.stringify(await g.getActor("WhimsyLocalProjectErrors").sendQuery("WhimsyLocalProjectErrors:Read")));
    } catch (e) {
      info(`DIAG ${label} actor threw ${e}`);
    }
    try {
      info(`DIAG ${label} spawn=` + JSON.stringify(await SpecialPowers.spawn(ctx, [], () => {
        const s = Cc["@mozilla.org/consoleAPI-storage;1"].getService(Ci.nsIConsoleAPIStorage);
        return {
          inner: content.windowGlobalChild.innerWindowId,
          all: s.getEvents().map(e => [e.innerID, e.level, e.filename, String(e.arguments?.[0]).slice(0, 80)]),
          html: content.document.documentElement.outerHTML.slice(0, 300),
          cs: content.document.characterSet,
        };
      })));
    } catch (e) {
      info(`DIAG ${label} spawn threw ${e}`);
    }
    for (const child of ctx.children) {
      await diag(label, child);
    }
  };
  await diag("first-load", tab.linkedBrowser.browsingContext);
  is(tab.label, `api · :${port}`, "The sidebar uses the approved running copy");
  is(tab.getAttribute("whimsy-local-project-status"), "running", "The row has the green running dot");
  ok(!stack.querySelector(".whimsy-local-project-log"), "No drawer for an externally launched process");

  let online = false;
  const originalProbe = provider.probe.bind(provider);
  provider.probe = p => online ? originalProbe(p) : Promise.resolve(null);
  discoveries = new Map();
  await provider.refresh();
  const card = stack.querySelector(".whimsy-local-project-card");
  ok(card, "Opening a stopped project shows the stopped card");
  await translated(card);
  is(plainCopy(card.querySelector("h1").textContent), "api isn’t running", "Exact stopped title, including its curly apostrophe");
  is(plainCopy(card.querySelector("p").textContent), "~/Repos/api · last started with", "Exact path and command source copy");
  is(card.querySelector("pre").textContent, "npm run dev", "The complete command is in a monospace box");
  is(card.querySelector(".whimsy-chromium-card-note").textContent, "Runs only commands you typed or approved", "Exact safety note");
  is(card.querySelectorAll("moz-button, button").length, 1, "Only the approved Start button is present");
  is(card.querySelector("moz-button").textContent, "Start", "Exact Start copy");
  is(tab.label, "api · stopped", "A stopped row remains in the same tab");
  is(tab.getAttribute("whimsy-local-project-status"), "stopped", "The stopped dot is grey");
  for (const dark of [false, true]) {
    await whimsySetScheme(dark);
    await translated(card);
    const button = card.querySelector("moz-button");
    await TestUtils.waitForCondition(() => !!button.shadowRoot?.querySelector("button"), "The standard moz-button is rendered");
    aa(button.shadowRoot.querySelector("button"), dark ? "#1c1b22" : "#f9f9fb", "Start text meets AA");
    for (const node of [card.querySelector("h1"), card.querySelector("p"), card.querySelector("pre"), card.querySelector(".whimsy-chromium-card-note")]) {
      ok(node.scrollWidth <= node.clientWidth + 1, "The approved card copy wraps without clipping");
    }
    await whimsyShot(`local-project-stopped-${dark ? "dark" : "light"}`);
    await SpecialPowers.popPrefEnv();
  }

  folder.collapsed = true;
  document.dispatchEvent(new Event("visibilitychange"));
  await TestUtils.waitForCondition(() => !provider.isPolling, "The existing folder poll stops while collapsed");
  await clickProjectButton(card, "start");
  await TestUtils.waitForCondition(() => launches.length == 1 && !!stack.querySelector(".whimsy-local-project-log"), "Explicit Start creates the log drawer");
  let drawer = stack.querySelector(".whimsy-local-project-log");
  await translated(drawer);
  is(plainCopy(drawer.querySelector("h2").textContent), "Log · api", "Exact drawer header");
  Assert.deepEqual([...drawer.querySelectorAll("moz-button")].map(button => button.textContent),
    ["Restart", "Stop", "Copy errors"], "Only the three approved controls, with exact copy");
  launches[0].stdout.push("server ready\nError: log error\n");
  launches[0].stderr.push("stderr failure\n");
  await TestUtils.waitForCondition(() => drawer.querySelector("pre").textContent.includes("stderr failure"), "The drawer streams both pipes");
  is(drawer.querySelectorAll(".whimsy-local-project-error").length, 2, "Both error sources are red");
  online = true;
  discoveries = new Map([[port, { cwd: PROJECT_CWD, command: "node child-server.js" }]]);
  const reloaded = BrowserTestUtils.browserLoaded(tab.linkedBrowser, false, url);
  await provider.refresh();
  await reloaded;
  is(Projects.get(PROJECT_CWD).command, "npm run dev", "A child listener cannot replace the approved launch command");
  is(launches.length, 1, "Readiness never launches another command");

  otherTab = await BrowserTestUtils.openNewForegroundTab(gBrowser, url);
  await SpecialPowers.spawn(otherTab.linkedBrowser, [], () => content.console.error("unrelated tab error"));
  await BrowserTestUtils.switchTab(gBrowser, tab);
  await diag("pre-copy", tab.linkedBrowser.browsingContext);
  const copied = await SimpleTest.promiseClipboardChange(
    text => text.includes("only this project’s console error") && text.includes("embedded frame error") && text.includes("stderr failure"),
    () => clickProjectButton(drawer, "copy-errors")
  );
  // promiseClipboardChange resolves after the predicate, not with its value.
  void copied;
  const clip = SpecialPowers.getClipboardData("text/unicode");
  ok(clip.includes("Error: log error") && clip.includes("Command: npm run dev"), "Copy errors produces an agent-ready console and log handoff");
  ok(!clip.includes("unrelated tab error") && !clip.includes("\nserver ready\n"), "The handoff excludes other tabs and ordinary logs");
  for (const dark of [false, true]) {
    await whimsySetScheme(dark);
    await translated(drawer);
    const pre = drawer.querySelector("pre");
    aa(pre, "#1c1b22", "Log text meets AA on its dark surface");
    aa(pre.querySelector(".whimsy-local-project-error"), "#1c1b22", "Red errors meet AA");
    for (const button of drawer.querySelectorAll("moz-button")) {
      aa(button.shadowRoot.querySelector("button"), "#1c1b22", "Drawer button text meets AA");
      ok(button.scrollWidth <= button.clientWidth + 1, "Every drawer control keeps its complete label");
    }
    await whimsyShot(`local-project-running-${dark ? "dark" : "light"}`);
    await SpecialPowers.popPrefEnv();
  }

  await clickProjectButton(drawer, "restart");
  await TestUtils.waitForCondition(() => launches.length == 2, "Restart replaces the owned process");
  is(prompts.length, 1, "The same approved command is not prompted for on restart");
  drawer = stack.querySelector(".whimsy-local-project-log");
  await translated(drawer);

  privateWin = await BrowserTestUtils.openNewBrowserWindow({ private: true });
  const privateTab = await BrowserTestUtils.openNewForegroundTab(privateWin.gBrowser, url);
  privateTab.setAttribute("whimsy-local-project", PROJECT_CWD);
  const privateState = ProjectUI.initWindow(privateWin);
  ProjectUI.renderTab(privateState, privateTab);
  ok(!privateState.views.has(privateTab), "Private pages cannot expose a remembered project's controls or errors");
  await BrowserTestUtils.closeWindow(privateWin);
  privateWin = null;
  await BrowserTestUtils.switchTab(gBrowser, tab);

  await BrowserTestUtils.loadURIString(tab.linkedBrowser, "https://example.com/");
  await BrowserTestUtils.browserLoaded(tab.linkedBrowser, false, "https://example.com/");
  ok(!stack.querySelector(".whimsy-local-project-log"), "Navigating away removes the drawer");
  ok(!(await ProjectUI.copyErrors(tab)), "Copy errors cannot read a page outside this project");
  await BrowserTestUtils.loadURIString(tab.linkedBrowser, url);
  await BrowserTestUtils.browserLoaded(tab.linkedBrowser, false, url);
  drawer = stack.querySelector(".whimsy-local-project-log");
  ok(drawer, "Returning to the project restores its owned drawer");
  await translated(drawer);
  online = false;
  discoveries = new Map();
  await clickProjectButton(drawer, "stop");
  await TestUtils.waitForCondition(() => !Projects._runs.has(PROJECT_CWD), "Stop finishes the owned process group");
  await provider.refresh();
  ok(stack.querySelector(".whimsy-local-project-card"), "Stop returns to the same stopped project card");
  is(folder.tabs.filter(t => t.getAttribute("zen-live-folder-item-id") == composite).length, 1, "Stop and Restart never duplicate the row");
  await SpecialPowers.pushPrefEnv({ set: [[LOCAL_PROJECTS_PREF, false]] });
  ok(!stack.querySelector(".whimsy-local-project-card"), "The feature switch removes its chrome");
  await SpecialPowers.popPrefEnv();
  provider.manager.deleteFolder(folder.id);
  provider = null;
  if (tab.isConnected) {
    BrowserTestUtils.removeTab(tab);
  }
  BrowserTestUtils.removeTab(otherTab);
  otherTab = null;
  await SpecialPowers.popPrefEnv();
});

add_task(async function test_supervisor_stops_the_process_group() {
  if (AppConstants.platform != "macosx" && AppConstants.platform != "linux") {
    return;
  }
  const dir = PathUtils.join(PathUtils.profileDir, `local-project-group-${Services.uuid.generateUUID()}`);
  await IOUtils.makeDirectory(dir, { permissions: 0o700 });
  const file = PathUtils.join(dir, "output.txt");
  await IOUtils.writeUTF8(file, "");
  let supervisor;
  registerCleanupFunction(async () => {
    await supervisor?.kill();
    await IOUtils.remove(dir, { recursive: true, ignoreAbsent: true });
  });
  // This fixture deliberately uses a non-login shell, so a test cannot
  // execute the person's profile. tail holds a real grandchild open.
  supervisor = await Subprocess.call({
    command: "/bin/bash",
    arguments: ["-c", PROJECT_SUPERVISOR, "project-test", "/bin/sh", "-c",
      '/usr/bin/tail -f "$1" & child=$!; printf "child:%s\\n" "$child"; wait "$child"', "project-test", file],
    workdir: dir,
    stderr: "pipe",
  });
  const readErrors = (async () => {
    while ((await supervisor.stderr.read()).byteLength) {}
  })();
  const leader = (await supervisor.stdout.readString()).trim();
  ok(/^[1-9]\d*$/.test(leader), "The job leader is announced before project output");
  await supervisor.stdin.write("start\n");
  await supervisor.stdin.close();
  let line = "";
  while (!line.includes("\n")) {
    const chunk = await supervisor.stdout.readString();
    if (!chunk) {
      throw new Error("The group fixture ended before announcing its child");
    }
    line += chunk;
  }
  const child = /^child:(\d+)/.exec(line)?.[1];
  ok(child, "The project spawned a real grandchild");
  await supervisor.kill();
  await readErrors;
  await TestUtils.waitForCondition(async () => {
    const check = await Subprocess.call({ command: "/bin/kill", arguments: ["-0", child], stderr: "pipe" });
    await check.stderr.readString();
    return (await check.wait()).exitCode != 0;
  }, "Stopping the supervisor also kills its project grandchild");
  await IOUtils.remove(dir, { recursive: true });
});
