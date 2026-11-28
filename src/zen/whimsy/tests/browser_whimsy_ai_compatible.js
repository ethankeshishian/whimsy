/* Any copyright is dedicated to the Public Domain.
   https://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

// W32 ask-4: LM Studio, OpenRouter, and a custom OpenAI-compatible server,
// all against a local stand-in (never the real network). LM Studio only
// talks to this Mac, model lists are untrusted, keys stay out of prefs,
// requests carry no cookies, and a custom server's key never goes over
// plain http to another computer. In Settings, each row has its own logo
// and LM Studio's sheet offers Get LM Studio just as Ollama's offers Get
// Ollama.

const { WhimsyAIProviders, ENDPOINTS, CLOUD_PROVIDERS, isLoopback } = ChromeUtils.importESModule(
  "resource:///modules/whimsy/WhimsyAIProviders.sys.mjs"
);
const { WhimsyAIContext } = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsyAIContext.sys.mjs");
const { OSKeyStoreTestUtils } = ChromeUtils.importESModule("resource://testing-common/OSKeyStoreTestUtils.sys.mjs");
const { HttpServer } = ChromeUtils.importESModule("resource://testing-common/httpd.sys.mjs");

const PREFS = [
  "whimsy.ai.auto-enabled",
  "whimsy.ai.account-labels",
  "whimsy.ai.order",
  "whimsy.ai.off",
  "whimsy.ai.resting",
  "whimsy.ai.provider",
  "whimsy.ai.lmstudio.endpoint",
  "whimsy.ai.lmstudio.model",
  "whimsy.ai.lmstudio.allow-remote",
  "whimsy.ai.openrouter.model",
  "whimsy.ai.custom.endpoint",
  "whimsy.ai.custom.model",
  "whimsy.ai.ollama.endpoint",
];
const USAGE_PREF = "whimsy.ai.usage";
const usageValue = Services.prefs.prefHasUserValue(USAGE_PREF) ? Services.prefs.getStringPref(USAGE_PREF) : null;
const savedEndpoints = { ...ENDPOINTS };

// The stand-in server: /v1/models and /v1/chat/completions, plus
// OpenRouter's /key. Each test sets what it answers.
const server = new HttpServer();
server.start(-1);
const BASE = `http://localhost:${server.identity.primaryPort}`;
const seen = [];
const reply = { status: 200, models: { data: [] }, chat: null, key: 200 };

// Not "record": a top-level function of that name replaces the test
// harness's own record(), which ok() and is() call.
function noteRequest(request) {
  let body = null;
  try {
    const stream = request.bodyInputStream;
    const text = NetUtil.readInputStreamToString(stream, stream.available());
    body = text ? JSON.parse(text) : null;
  } catch {}
  seen.push({
    path: request.path,
    method: request.method,
    auth: request.hasHeader("authorization") ? request.getHeader("authorization") : "",
    cookie: request.hasHeader("cookie"),
    body,
  });
}

// httpd writes a string's low bytes only, so "\u202e" would arrive as ".".
// Escaping non-ASCII keeps the characters intact on the wire.
function asciiJSON(value) {
  return JSON.stringify(value).replace(/[\u007f-\uffff]/g, c => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);
}

function sse(response, chunks) {
  response.setHeader("content-type", "text/event-stream");
  response.write(chunks.map(chunk => `data: ${typeof chunk == "string" ? chunk : JSON.stringify(chunk)}\n\n`).join(""));
}

for (const prefix of ["/v1/", "/router/"]) {
  server.registerPrefixHandler(prefix, (request, response) => {
    noteRequest(request);
    const path = request.path.slice(prefix.length - 1);
    if (path == "/key") {
      response.setStatusLine(request.httpVersion, reply.key, "x");
      response.setHeader("content-type", "application/json");
      response.write(JSON.stringify({ data: {} }));
      return;
    }
    response.setStatusLine(request.httpVersion, reply.status, "x");
    if (path == "/models") {
      response.setHeader("content-type", "application/json");
      response.write(typeof reply.models == "string" ? reply.models : asciiJSON(reply.models));
      return;
    }
    if (path == "/chat/completions") {
      if (reply.status != 200) {
        response.setHeader("content-type", "application/json");
        response.write(JSON.stringify({ error: { message: "nope" } }));
        return;
      }
      const chat = typeof reply.chat == "function" ? reply.chat(seen.at(-1).body) : reply.chat;
      sse(response, chat ?? []);
      return;
    }
    response.setStatusLine(request.httpVersion, 404, "x");
  });
}
// A redirect that would take a request off this Mac.
server.registerPathHandler("/moved/v1/models", (request, response) => {
  noteRequest(request);
  response.setStatusLine(request.httpVersion, 302, "Found");
  response.setHeader("location", "http://example.invalid/v1/models");
});

OSKeyStoreTestUtils.setup();
registerCleanupFunction(async () => {
  Object.assign(ENDPOINTS, savedEndpoints);
  for (const id of ["openrouter", "custom"]) {
    await WhimsyAIProviders.setKey(id, "");
  }
  for (const id of ["lmstudio", "openrouter", "custom"]) {
    WhimsyAIProviders.clearResting(id);
    WhimsyAIProviders._forgetDetails(id);
  }
  for (const pref of PREFS) {
    Services.prefs.clearUserPref(pref);
  }
  if (usageValue === null) {
    Services.prefs.clearUserPref(USAGE_PREF);
  } else {
    Services.prefs.setStringPref(USAGE_PREF, usageValue);
  }
  await new Promise(resolve => server.stop(resolve));
  await OSKeyStoreTestUtils.cleanup();
});

async function rejectsWith(promise, check, message) {
  try {
    await promise;
    ok(false, `${message}: expected a failure`);
  } catch (error) {
    for (const [field, value] of Object.entries(check)) {
      is(error?.[field], value, `${message} (${field})`);
    }
  }
}

async function collect(provider, request = {}) {
  const events = [];
  for await (const event of WhimsyAIProviders.stream(provider, { messages: [{ role: "user", content: "Hi" }], signal: new AbortController().signal, ...request })) {
    events.push(event);
  }
  return events;
}

// A /models entry (a helper, so ids aren't mistaken for string ids).
const model = (id, more = {}) => ({ ...more, id });

const textOf = events => events.filter(e => e.type == "text").map(e => e.delta).join("");

add_task(async function test_lists_and_defaults() {
  for (const id of ["lmstudio", "openrouter", "custom"]) {
    ok(WhimsyAIProviders.providerName(id).length && !/your AI provider/.test(WhimsyAIProviders.providerName(id)), `${id} has its own name`);
    is(await WhimsyAIProviders.connection(id), null, `${id} isn't connected yet`);
  }
  is(WhimsyAIProviders.lmstudioEndpoint, "http://127.0.0.1:1234/v1", "LM Studio's default address is on this Mac");
  ok(!Services.prefs.getBoolPref("whimsy.ai.lmstudio.allow-remote"), "and it stays there unless set by hand");
  is(WhimsyAIProviders.customEndpoint, "", "A custom server has no address until one's entered");
  ok(isLoopback("http://127.0.0.1:1234/v1") && isLoopback("http://localhost:9") && isLoopback("http://[::1]:9"), "Loopback addresses");
  ok(!isLoopback("http://192.168.1.4:1234") && !isLoopback("http://127.0.0.1.example.com") && !isLoopback("nonsense"), "Others aren't");
});

add_task(async function test_endpoint_rules() {
  const refuses = (provider, address, problem, options) => {
    try {
      WhimsyAIProviders.checkEndpoint(provider, address, options);
      ok(false, `${address}: expected ${problem}`);
    } catch (error) {
      is(error.problem, problem, `${provider} ${address}: ${problem}`);
    }
  };
  refuses("lmstudio", "http://192.168.1.4:1234/v1", "not-local");
  refuses("lmstudio", "https://models.example.com/v1", "not-local");
  refuses("custom", "ftp://example.com/v1", "invalid");
  refuses("custom", "https://user:pass@example.com/v1", "invalid");
  refuses("custom", "https://example.com/v1?x=1", "invalid");
  refuses("custom", "javascript:alert(1)", "invalid");
  refuses("custom", "http://example.com/v1", "insecure", { key: true });
  is(WhimsyAIProviders.checkEndpoint("custom", "http://example.com/v1/"), "http://example.com/v1", "No key: plain http is the person's call");
  is(WhimsyAIProviders.checkEndpoint("custom", "http://localhost:8080/v1", { key: true }), "http://localhost:8080/v1", "A key over http on this Mac is fine");
  is(WhimsyAIProviders.checkEndpoint("lmstudio", "localhost:1234"), "http://localhost:1234/v1", "LM Studio: no scheme means http, and its API is under /v1");
  Services.prefs.setBoolPref("whimsy.ai.lmstudio.allow-remote", true);
  is(WhimsyAIProviders.checkEndpoint("lmstudio", "http://192.168.1.4:1234/v1"), "http://192.168.1.4:1234/v1", "The hidden pref lets LM Studio leave this Mac");
  Services.prefs.clearUserPref("whimsy.ai.lmstudio.allow-remote");
  // A refused address is never fetched.
  const before = seen.length;
  await rejectsWith(WhimsyAIProviders.connectEndpoint("lmstudio", { endpoint: "http://10.0.0.2:1234/v1" }), { code: "unavailable", problem: "not-local" }, "Connecting LM Studio off this Mac");
  is(seen.length, before, "Nothing was sent");
  is(Services.prefs.getStringPref("whimsy.ai.lmstudio.model"), "", "and nothing was saved");
});

add_task(async function test_untrusted_model_list() {
  const long = "m".repeat(201);
  reply.models = {
    data: [
      model("qwen3-8b"),
      model("qwen3-8b"),
      { id: " llama\u202e-evil\u0007 " },
      { id: 42 },
      { id: { toString: "x" } },
      { id: long },
      model("text-embedding-nomic", { type: "embeddings" }),
      model("whisper-1"),
      null,
      "string",
      { id: "" },
    ],
  };
  const models = await WhimsyAIProviders.endpointModels("lmstudio", `${BASE}/v1`);
  Assert.deepEqual(models, ["qwen3-8b", "llama-evil"], "Only clean, unique, text model ids under the length limit");
  ok(!seen.at(-1).cookie, "No cookies");
  is(seen.at(-1).auth, "", "LM Studio gets no key");

  reply.models = { data: Array.from({ length: 700 }, (_, i) => ({ id: `model-${i}` })) };
  is((await WhimsyAIProviders.endpointModels("lmstudio", `${BASE}/v1`)).length, 500, "At most 500 models are kept");
  reply.models = "{ not json";
  await rejectsWith(WhimsyAIProviders.endpointModels("lmstudio", `${BASE}/v1`), { code: "bad-response" }, "A list that isn't JSON");
  reply.models = { data: "nope" };
  Assert.deepEqual(await WhimsyAIProviders.endpointModels("lmstudio", `${BASE}/v1`), [], "A list that isn't a list is empty");
  await rejectsWith(WhimsyAIProviders.endpointModels("custom", `${BASE}/moved/v1`), { code: "unavailable" }, "A redirect isn't followed");
});

add_task(async function test_lmstudio() {
  reply.models = { data: [model("qwen3-8b"), model("gemma-3")] };
  const models = await WhimsyAIProviders.connectEndpoint("lmstudio", { endpoint: `${BASE}/v1`, model: "gemma-3" });
  Assert.deepEqual(models, ["qwen3-8b", "gemma-3"], "Connecting lists the models");
  is(WhimsyAIProviders.modelOf("lmstudio"), "gemma-3", "the picked one is used");
  Assert.deepEqual(await WhimsyAIProviders.connection("lmstudio"), { method: "local" }, "On this Mac");
  ok(WhimsyAIProviders.order.includes("lmstudio"), "It joins the order");
  ok(WhimsyAIProviders.capabilities("lmstudio").onDevice, "and runs on this Mac");
  const dest = WhimsyAIContext.describeDestination("lmstudio", "gemma-3");
  is(dest.method, "local", "What AI sees: local");
  ok(!dest.leavesMac, "and nothing leaves the Mac");

  reply.chat = [
    { choices: [{ delta: { role: "assistant", reasoning_content: "hmm" } }] },
    { choices: [{ delta: { content: "Hello " } }] },
    { choices: [{ delta: { content: "there" }, finish_reason: "stop" }] },
    "[DONE]",
  ];
  const events = await collect("lmstudio", { system: "Be brief" });
  is(textOf(events), "Hello there", "The streamed answer");
  ok(events.some(e => e.type == "thinking" && e.text == "hmm"), "with its reasoning as thinking");
  const sent = seen.at(-1);
  is(sent.path, "/v1/chat/completions", "Chat Completions");
  is(sent.body.model, "gemma-3", "the picked model");
  is(sent.body.stream, true, "streamed");
  Assert.deepEqual(sent.body.messages, [{ role: "system", content: "Be brief" }, { role: "user", content: "Hi" }], "system first, then the messages");
  ok(!sent.body.tools, "No tools for LM Studio");
  ok(!sent.cookie, "No cookies");

  // A hand-edited address off this Mac is refused on use too.
  Services.prefs.setStringPref("whimsy.ai.lmstudio.endpoint", "http://10.0.0.2:1234/v1");
  const before = seen.length;
  await rejectsWith(collect("lmstudio"), { code: "unavailable" }, "LM Studio off this Mac, by hand");
  is(seen.length, before, "Nothing was sent");
  Services.prefs.setStringPref("whimsy.ai.lmstudio.endpoint", `${BASE}/v1`);

  await WhimsyAIProviders.disconnect("lmstudio");
  is(await WhimsyAIProviders.connection("lmstudio"), null, "Disconnected");
  ok(!Services.prefs.prefHasUserValue("whimsy.ai.lmstudio.endpoint"), "its address is forgotten");
  ok(!WhimsyAIProviders.order.includes("lmstudio"), "and it leaves the order");
});

add_task(async function test_openrouter() {
  ENDPOINTS.openrouter = `${BASE}/router`;
  const key = "sk-" + "or-" + "v1-" + "wxyz";
  reply.key = 401;
  reply.models = { data: [model("openrouter/auto")] };
  await rejectsWith(WhimsyAIProviders.connectKey("openrouter", key), { code: "bad-key" }, "A key OpenRouter refuses");
  ok(!(await WhimsyAIProviders.hasKey("openrouter")), "isn't kept");
  reply.key = 200;
  reply.models = {
    data: [
      model("anthropic/claude-test", { architecture: { input_modalities: ["text", "image"] }, supported_parameters: ["tools", "reasoning"] }),
      model("openrouter/auto", { architecture: { input_modalities: ["text"] }, supported_parameters: [] }),
    ],
  };
  await WhimsyAIProviders.connectKey("openrouter", key);
  is(WhimsyAIProviders.modelOf("openrouter"), "openrouter/auto", "OpenRouter's own router is the default");
  Assert.deepEqual(await WhimsyAIProviders.connection("openrouter"), { method: "key" }, "Connected with a key");
  const checked = seen.filter(r => r.path == "/router/key").at(-1);
  is(checked.auth, `Bearer ${key}`, "The key is checked with OpenRouter");
  for (const pref of Services.prefs.getChildList("whimsy.ai.")) {
    const value = Services.prefs.getPrefType(pref) == Services.prefs.PREF_STRING ? Services.prefs.getStringPref(pref) : "";
    ok(!value.includes(key), `${pref} doesn't hold the key`);
  }
  ok(CLOUD_PROVIDERS.includes("openrouter") && CLOUD_PROVIDERS.includes("custom"), "OpenRouter and a custom server count as cloud");
  ok(!CLOUD_PROVIDERS.includes("lmstudio"), "LM Studio doesn't");
  ok(!WhimsyAIProviders.capabilities("openrouter", "openrouter/auto").images, "The router's list says text only");
  const can = WhimsyAIProviders.capabilities("openrouter", "anthropic/claude-test");
  ok(can.images && can.tools && can.thinking, "A model's own entry says images, tools, and thinking");
  ok(!can.onDevice, "and it leaves the Mac");

  reply.chat = [{ choices: [{ delta: { content: "Hi" } }] }, "[DONE]"];
  const events = await collect("openrouter", {
    model: "anthropic/claude-test",
    thinking: "deep",
    messages: [{ role: "user", content: [{ type: "text", text: "What's this?" }, { type: "image", mediaType: "image/png", data: "AAAA" }] }],
  });
  is(textOf(events), "Hi", "The answer");
  const sent = seen.at(-1);
  is(sent.path, "/router/chat/completions", "OpenRouter's Chat Completions");
  is(sent.auth, `Bearer ${key}`, "with the key");
  Assert.deepEqual(sent.body.reasoning, { effort: "high" }, "Deep thinking asks for high effort");
  Assert.deepEqual(sent.body.messages[0].content[1], { type: "image_url", image_url: { url: "data:image/png;base64,AAAA" } }, "An image goes to a model that reads them");

  reply.status = 401;
  await rejectsWith(collect("openrouter"), { code: "bad-key" }, "401: a bad key");
  reply.status = 200;
  WhimsyAIProviders.clearResting("openrouter");

  await WhimsyAIProviders.disconnect("openrouter");
  ok(!(await WhimsyAIProviders.hasKey("openrouter")), "Disconnecting deletes the key");
  ok(!Services.prefs.prefHasUserValue("whimsy.ai.openrouter.model"), "and forgets the model");
});

add_task(async function test_custom_server() {
  reply.models = { data: [model("my-model")] };
  const key = "custom-" + "secret-" + "1234";
  await rejectsWith(WhimsyAIProviders.connectEndpoint("custom", { endpoint: "http://example.com/v1", key }), { problem: "insecure" }, "A key over plain http to another computer");
  ok(!(await WhimsyAIProviders.hasKey("custom")), "isn't kept");

  reply.status = 401;
  await rejectsWith(WhimsyAIProviders.connectEndpoint("custom", { endpoint: `${BASE}/v1`, key }), { code: "bad-key" }, "A key the server refuses");
  ok(!(await WhimsyAIProviders.hasKey("custom")), "isn't kept either");
  reply.status = 200;

  await WhimsyAIProviders.connectEndpoint("custom", { endpoint: `${BASE}/v1/`, key });
  is(Services.prefs.getStringPref("whimsy.ai.custom.endpoint"), `${BASE}/v1`, "The address is saved");
  is(WhimsyAIProviders.modelOf("custom"), "my-model", "with the only model");
  ok(await WhimsyAIProviders.hasKey("custom"), "The key is in the key store");
  for (const pref of Services.prefs.getChildList("whimsy.ai.")) {
    const value = Services.prefs.getPrefType(pref) == Services.prefs.PREF_STRING ? Services.prefs.getStringPref(pref) : "";
    ok(!value.includes(key), `${pref} doesn't hold the key`);
  }
  const connection = await WhimsyAIProviders.connection("custom");
  is(connection.method, "endpoint", "A server somewhere");
  is(connection.host, `localhost:${server.identity.primaryPort}`, "named by its host");
  ok(!WhimsyAIProviders.capabilities("custom").onDevice, "A custom server never counts as on this Mac");
  const dest = WhimsyAIContext.describeDestination("custom", "my-model");
  is(dest.method, "endpoint", "What AI sees: the server you added");

  reply.chat = body => [
    { choices: [{ delta: { content: `Echo ${body.messages.at(-1).content}` } }] },
    { error: { message: "server_error: it broke" } },
  ];
  await rejectsWith(collect("custom"), { code: "unavailable" }, "An error mid-stream");
  is(seen.at(-1).auth, `Bearer ${key}`, "The key goes as a bearer token");
  reply.chat = [{ choices: [{ delta: { content: "ok" } }] }, "[DONE]"];
  is(textOf(await collect("custom", { messages: [{ role: "user", content: [{ type: "image", mediaType: "image/png", data: "AAAA" }, { type: "text", text: "x" }] }] })), "ok", "Answers");
  is(seen.at(-1).body.messages[0].content, "x", "An image doesn't go to a model not known to read it");

  ok(!seen.at(-1).body.tools, "No tools for a custom server");

  await WhimsyAIProviders.disconnect("custom");
  ok(!(await WhimsyAIProviders.hasKey("custom")), "Disconnecting deletes the key");
  ok(!Services.prefs.prefHasUserValue("whimsy.ai.custom.endpoint"), "and the address");
  is(await WhimsyAIProviders.connection("custom"), null, "Disconnected");
});

add_task(async function test_tool_call_pieces() {
  // The turn parser on its own: tool calls in pieces, by index.
  const chunks = [
    { choices: [{ delta: { tool_calls: [{ index: 0, id: "call_a", function: { name: "sea", arguments: '{"q":' } }] } }] },
    { choices: [{ delta: { tool_calls: [{ index: 0, function: { name: "rch", arguments: '"x"}' } }] } }] },
    { choices: [{ delta: { tool_calls: [{ index: 1, function: { name: "other", arguments: "" } }] } }] },
    { choices: [{ delta: {}, finish_reason: "tool_calls" }] },
  ];
  const body = new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode(chunks.map(c => `data: ${JSON.stringify(c)}\n\n`).join("")));
      controller.close();
    },
  });
  const response = new Response(body, { headers: { "content-type": "text/event-stream" } });
  const out = { content: "", calls: [] };
  for await (const event of WhimsyAIProviders._compatibleTurn(response, out)) {
    ok(event.type != "text", "No words");
  }
  Assert.deepEqual(out.calls, [
    { id: "call_a", name: "search", arguments: '{"q":"x"}' },
    { id: "call_1", name: "other", arguments: "" },
  ], "Calls are pieced together");
});

add_task(async function test_settings_logos_and_get_lmstudio() {
  // Nothing answers at these addresses (the stand-in has no /none/ path).
  Services.prefs.setStringPref("whimsy.ai.lmstudio.endpoint", `${BASE}/none/v1`);
  Services.prefs.setStringPref("whimsy.ai.ollama.endpoint", `${BASE}/none`);
  const tab = await BrowserTestUtils.openNewForegroundTab(gBrowser, "about:preferences#whimsyAI");
  const win = tab.linkedBrowser.contentWindow;
  const doc = win.document;
  await TestUtils.waitForCondition(() => win.WhimsyAISettings?.root, "Settings › AI is built");
  const S = win.WhimsyAISettings;
  const opened = [];
  const realOpen = window.openTrustedLinkIn;
  window.openTrustedLinkIn = (url, where) => opened.push([url, where]);
  try {
    is(S.logo("lmstudio"), "chrome://browser/content/whimsy/ai/lmstudio.svg", "LM Studio has its own logo");
    is(S.logo("openrouter"), "chrome://browser/content/whimsy/ai/openrouter.svg", "OpenRouter has its own logo");
    is(S.logo("custom"), "chrome://browser/content/whimsy/ai/custom-server.svg", "A custom server has a server glyph");
    ok(!["lmstudio", "openrouter", "custom"].some(id => S.logo(id).includes("sparkles")), "None of them falls back to sparkles");

    // The failure note's buttons on a sheet, once its look has finished.
    // A sheet that's closing stays in the page while it animates out, so
    // only a fail note built after this open counts.
    let lastActions = null;
    const failActions = async id => {
      S.openSheet(id);
      lastActions = await TestUtils.waitForCondition(() => {
        const sheet = doc.getElementById("whimsyAISheet");
        const found = sheet?.dataset.sheet == id && sheet.querySelector('.whimsy-ai-note[data-tone="fail"] .whimsy-ai-actions');
        return found && found != lastActions ? found : null;
      }, `${id}: nothing answers`);
      return lastActions;
    };
    const describe = actions => [...actions.children].map(b => [b.dataset.l10nId ?? b.getAttribute("data-l10n-id"), b.className]);

    const ollama = describe(await failActions("ollama"));
    S.closeSheet({ restore: false });
    const actions = await failActions("lmstudio");
    const sheet = doc.getElementById("whimsyAISheet");
    const img = sheet.querySelector(".whimsy-ai-sheet-head .whimsy-ai-tile.is-logo img");
    is(img?.getAttribute("src"), "chrome://browser/content/whimsy/ai/lmstudio.svg", "The sheet shows LM Studio's logo");
    await TestUtils.waitForCondition(() => img.complete && img.naturalWidth > 0, "and it loads");
    const lmstudio = describe(actions);
    is(lmstudio.length, ollama.length, "As many buttons as Ollama's");
    Assert.deepEqual(
      lmstudio.map(([id, cls]) => [id.replace("lmstudio", "ollama"), cls]),
      ollama,
      "Get LM Studio sits where Get Ollama does, styled the same"
    );
    const get = actions.firstElementChild;
    is(get.getAttribute("data-l10n-id"), "whimsy-ai-lmstudio-get", "Get LM Studio comes first");
    await doc.l10n.translateFragment(get);
    is(get.textContent.trim(), "Get LM Studio", "with its label");
    get.click();
    Assert.deepEqual(opened.at(-1), ["https://lmstudio.ai", "tab"], "It opens lmstudio.ai in a tab");
    S.closeSheet({ restore: false });

    // An address off this Mac is a different problem; getting LM Studio
    // wouldn't fix it.
    Services.prefs.setStringPref("whimsy.ai.lmstudio.endpoint", "http://10.0.0.2:1234/v1");
    const offMac = await failActions("lmstudio");
    ok(!offMac.querySelector('[data-l10n-id="whimsy-ai-lmstudio-get"]'), "No Get LM Studio for an address off this Mac");
    S.closeSheet({ restore: false });

    S.openSheet("custom");
    const custom = await TestUtils.waitForCondition(() => {
      const node = doc.getElementById("whimsyAISheet");
      return node?.dataset.sheet == "custom" && node;
    }, "The custom server sheet opens");
    const glyph = custom.querySelector(".whimsy-ai-sheet-head .whimsy-ai-tile.is-logo img");
    is(glyph?.getAttribute("src"), "chrome://browser/content/whimsy/ai/custom-server.svg", "The custom server sheet shows the server glyph");
    await TestUtils.waitForCondition(() => glyph.complete && glyph.naturalWidth > 0, "and it loads");
    ok(!custom.querySelector('[data-l10n-id="whimsy-ai-lmstudio-get"]'), "No Get LM Studio on a custom server's sheet");
    S.closeSheet({ restore: false });
  } finally {
    window.openTrustedLinkIn = realOpen;
    BrowserTestUtils.removeTab(tab);
    Services.prefs.clearUserPref("whimsy.ai.lmstudio.endpoint");
    Services.prefs.clearUserPref("whimsy.ai.ollama.endpoint");
  }
});
