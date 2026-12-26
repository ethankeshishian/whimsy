/* Any copyright is dedicated to the Public Domain.
   https://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

// What a chat waits for from the person's connected servers: they're asked
// for their tools side by side, a server's list is kept between messages,
// and an answer's calls share one session per server. Four stand-in servers
// on this Mac answer after LATENCY_MS, like servers across a network.

const { HttpServer } = ChromeUtils.importESModule("resource://testing-common/httpd.sys.mjs");
const { NetUtil } = ChromeUtils.importESModule("resource://gre/modules/NetUtil.sys.mjs");
const { WhimsyAIProviders } = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsyAIProviders.sys.mjs");
const { WhimsyMCPClient } = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsyMCPClient.sys.mjs");

const LATENCY_MS = 100;
const NAMES = ["Alpha", "Beta", "Gamma", "Delta"];
let server;
let base;
let log = []; // "Alpha initialize", in arrival order
let ran = []; // "Alpha look", each time a tool really ran
let open = 0;
let mostOpen = 0;
let sessions = 0;
const known = new Set();
const broken = new Map(); // `${name} ${method}` -> the error status it answers with

function register(name) {
  server.registerPathHandler(`/${name}`, (request, response) => {
    const message = JSON.parse(NetUtil.readInputStreamToString(request.bodyInputStream, request.bodyInputStream.available()));
    const { method } = message;
    log.push(`${name} ${method}`);
    const session = request.hasHeader("Mcp-Session-Id") ? request.getHeader("Mcp-Session-Id") : null;
    let status = 200;
    let result = {};
    if (broken.has(`${name} ${method}`)) {
      status = broken.get(`${name} ${method}`);
    } else if (method == "initialize") {
      const id = `s${++sessions}`;
      known.add(id);
      response.setHeader("Mcp-Session-Id", id);
      result = { protocolVersion: "2025-06-18", capabilities: { tools: {} }, serverInfo: { name } };
    } else if (!known.has(session)) {
      status = 404;
    } else if (method == "tools/list") {
      result = { tools: ["look", `${name.toLowerCase()}_only`, "write"].map(tool => ({ name: tool, description: `${name} ${tool}`, inputSchema: { type: "object" } })) };
    } else if (method == "tools/call") {
      ran.push(`${name} ${message.params.name}`);
      result = { content: [{ type: "text", text: `${name} ran ${message.params.name}` }], isError: message.params.arguments.fail === true };
    }
    response.processAsync();
    open++;
    mostOpen = Math.max(mostOpen, open);
    // eslint-disable-next-line mozilla/no-arbitrary-setTimeout
    setTimeout(() => {
      open--;
      response.setStatusLine("1.1", message.id === undefined ? 202 : status, "x");
      response.setHeader("Content-Type", "application/json");
      if (message.id !== undefined) {
        response.write(JSON.stringify({ jsonrpc: "2.0", id: message.id, result }));
      }
      response.finish();
    }, LATENCY_MS);
  });
}

const servers = (extra = {}) => NAMES.map(name => ({
  name, url: `${base}/${name}`, keepTools: true, headers: { Authorization: "Bearer one" },
  readOnlyTools: ["look", `${name.toLowerCase()}_only`], ...extra,
}));

// One message's wait: its time and what the servers were asked.
async function timed(label, fn) {
  log = [];
  ran = [];
  mostOpen = 0;
  const started = ChromeUtils.now();
  const value = await fn();
  info(`10WH ${label}: ${Math.round(ChromeUtils.now() - started)} ms, ${log.length} requests, ${mostOpen} at once`);
  return value;
}
const count = method => log.filter(l => l.endsWith(` ${method}`)).length;
const only = (name, id = "c") => ({ id, name: `${name.toLowerCase()}_only`, input: {} });

add_setup(async function () {
  server = new HttpServer();
  server.start(-1);
  base = `http://127.0.0.1:${server.identity.primaryPort}`;
  NAMES.forEach(register);
  registerCleanupFunction(() => new Promise(resolve => server.stop(resolve)));
});

add_task(async function servers_are_asked_together_once() {
  Services.obs.notifyObservers(null, "whimsy-connectors-changed");
  const first = await timed("first message", () => WhimsyAIProviders._toolbox(servers()));
  Assert.deepEqual(
    first.tools.map(t => t.name),
    NAMES.flatMap(name => [`${name}__look`, `${name.toLowerCase()}_only`, `${name}__write`]),
    "Every server's tools, in the servers' order, with shared names told apart"
  );
  is(count("tools/list"), 4, "Each server is asked for its tools");
  is(mostOpen, 4, "All four at the same time");

  const results = await timed("eight calls", () => first.run([...NAMES, ...NAMES].map((name, i) => only(name, `c${i}`))));
  Assert.deepEqual(results.map(r => [r.id, r.content, r.isError]), [...NAMES, ...NAMES].map((name, i) => [`c${i}`, `${name} ran ${name.toLowerCase()}_only`, false]), "Every call answered, in order");
  Assert.deepEqual(log, [...NAMES, ...NAMES].map(name => `${name} tools/call`), "A call is one request, on the session already open");

  const second = await timed("second message", () => WhimsyAIProviders._toolbox(servers()));
  Assert.deepEqual(second.tools, first.tools, "The next message offers the same tools");
  is(log.length, 0, "without asking the servers again");
  await timed("two calls after it", () => second.run([only("Beta"), only("Beta")]));
  Assert.deepEqual(log, ["Beta initialize", "Beta notifications/initialized", "Beta tools/call", "Beta tools/call"], "Its first call opens its own session, the next shares it");
});

add_task(async function a_forgotten_session_is_opened_again_once() {
  const box = await WhimsyAIProviders._toolbox(servers());
  await box.run([only("Alpha")]);
  known.clear();
  let [result] = await timed("forgotten session", () => box.run([only("Alpha")]));
  is(result.content, "Alpha ran alpha_only", "The call still works");
  Assert.deepEqual(ran, ["Alpha alpha_only"], "and ran once");

  // Any other failure is never repeated: the tool may have run.
  for (const status of [400, 500]) {
    broken.set("Alpha tools/call", status);
    [result] = await timed(`HTTP ${status}`, () => box.run([only("Alpha")]));
    broken.clear();
    ok(result.isError, `HTTP ${status} is an error for the model`);
    is(count("tools/call"), 1, "and the call isn't repeated");
    [result] = await box.run([only("Alpha")]);
    is(result.content, "Alpha ran alpha_only", "The next call opens its own session and works");
  }
  await timed("after a failure", () => WhimsyAIProviders._toolbox(servers()));
  is(count("tools/list"), 1, "The server that failed is listed again for the next message");

  [result] = await box.run([{ ...only("Beta"), input: { fail: true } }]);
  ok(result.isError && result.content == "Beta ran beta_only", "A tool's own error reaches the model");
  await timed("after a tool's own error", () => WhimsyAIProviders._toolbox(servers()));
  is(log.length, 0, "and doesn't drop the list");
});

add_task(async function a_kept_list_follows_its_connector() {
  await WhimsyAIProviders._toolbox(servers());
  await timed("another sign-in", () => WhimsyAIProviders._toolbox(servers({ headers: { Authorization: "Bearer two" } })));
  is(count("tools/list"), 4, "Another sign-in hears its own list");
  Services.obs.notifyObservers(null, "whimsy-connectors-changed");
  await timed("a changed connector", () => WhimsyAIProviders._toolbox(servers()));
  is(count("tools/list"), 4, "A changed connector is asked again");
  // Changed while a list is on its way: that list isn't kept.
  Services.obs.notifyObservers(null, "whimsy-connectors-changed");
  log = [];
  const late = WhimsyAIProviders._toolbox(servers());
  await TestUtils.waitForCondition(() => count("tools/list") == 4, "The servers are being asked");
  Services.obs.notifyObservers(null, "whimsy-connectors-changed");
  await late;
  await timed("changed while asking", () => WhimsyAIProviders._toolbox(servers()));
  is(count("tools/list"), 4, "A list that came after the change isn't used");
  for (let i = 0; i < 2; i++) {
    await timed("a run's own server", () => WhimsyAIProviders._toolbox(servers({ keepTools: undefined })));
    is(count("tools/list"), 4, "A list that isn't to be kept is asked for every time");
  }
});

add_task(async function one_dead_server_costs_only_itself() {
  Services.obs.notifyObservers(null, "whimsy-connectors-changed");
  broken.set("Beta initialize", 500);
  let box = await WhimsyAIProviders._toolbox(servers());
  ok(!box.tools.some(t => t.name == "beta_only") && box.tools.some(t => t.name == "gamma_only"), "The others' tools are offered without it");
  broken.clear();
  box = await timed("dead server back", () => WhimsyAIProviders._toolbox(servers()));
  ok(box.tools.some(t => t.name == "beta_only"), "The next message finds it again");
  ok(log.length && log.every(l => l.startsWith("Beta ")), "asking only that one");

  Services.obs.notifyObservers(null, "whimsy-connectors-changed");
  const controller = new AbortController();
  const stopped = WhimsyAIProviders._toolbox(servers(), controller.signal);
  controller.abort();
  await Assert.rejects(stopped, e => e.code == "aborted", "Stop ends the wait");
});

add_task(async function a_write_still_needs_a_yes() {
  const box = await WhimsyAIProviders._toolbox(servers());
  const [result] = await timed("a write, nobody to ask", () => box.run([{ id: "w", name: "Alpha__write", input: {} }]));
  ok(result.isError && !ran.length, "With nobody to ask, a tool that may change something never runs");
  is(log.length, 0, "and the server never hears of it");
  await timed("after a no", () => WhimsyAIProviders._toolbox(servers()));
  is(log.length, 0, "and its list stays");
  is(await WhimsyMCPClient.callTool(`${base}/Alpha`, "look"), "Alpha ran look", "A single call outside a chat works as before");
});
