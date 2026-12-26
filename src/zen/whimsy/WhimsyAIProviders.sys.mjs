/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// AI v1: the providers every Whimsy AI feature talks to (Tidy Tabs, tab
// titles, Ask on Page, previews, Watch a page, chat):
//   - "apple":  Apple's on-device model (Foundation Models, macOS 26+). The
//               framework is Swift-only, so a tiny helper is compiled with
//               the Xcode command line tools on first use and cached in the
//               profile. Nothing leaves the Mac.
//   - "claude": the Claude Messages API with the person's own API key, or
//               the Claude plan through Claude Code.
//   - "ollama": a local Ollama server.
//   - "openai": OpenAI's Responses API with the person's own API key, or the
//               ChatGPT plan.
//   - "gemini": Google's Gemini API with the person's own API key.
//   - "lmstudio", "openrouter", "custom" (W32 ask-4): OpenAI-compatible
//               Chat Completions servers. LM Studio is a local server and
//               only ever talks to this Mac unless a hidden pref says
//               otherwise; OpenRouter takes the person's own API key; a
//               custom endpoint is any address the person types (with an
//               optional key), so it counts as cloud. Model lists and
//               answers from these servers are untrusted data.
// W23: every connected provider is in one order (whimsy.ai.order), each
// with its own switch (whimsy.ai.off); WhimsyAIRouter tries them in order,
// skips what can't do the task, and hands off on quota with a note. The AI
// kill switch (Enable AI, whimsy.ai.enabled, WhimsyAI.sys.mjs) refuses
// every request and aborts the ones in flight; it stays off until the
// first provider connects. API keys never go into prefs: each is encrypted
// with OSKeyStore (the macOS Keychain) and the ciphertext lives in the
// profile.

import { clearTimeout, setTimeout } from "resource://gre/modules/Timer.sys.mjs";

const lazy = {};
ChromeUtils.defineLazyGetter(lazy, "l10n", () => new Localization(["browser/whimsy.ftl"], true));
ChromeUtils.defineESModuleGetters(lazy, {
  OSKeyStore: "resource://gre/modules/OSKeyStore.sys.mjs",
  Subprocess: "resource://gre/modules/Subprocess.sys.mjs",
  WhimsyAI: "resource:///modules/whimsy/WhimsyAI.sys.mjs",
  WhimsyAIClaudeCode: "resource:///modules/whimsy/WhimsyAIClaudeCode.sys.mjs",
  WhimsyAIRouter: "resource:///modules/whimsy/WhimsyAIRouter.sys.mjs",
  WhimsyMCPClient: "resource:///modules/whimsy/WhimsyMCPClient.sys.mjs",
  ndjson: "resource:///modules/whimsy/WhimsyAIStream.sys.mjs",
  sseJSON: "resource:///modules/whimsy/WhimsyAIStream.sys.mjs",
});

const FEATURE_PREF = "whimsy.feature.ai-providers";
const PROVIDER_PREF = "whimsy.ai.provider";
const CLAUDE_MODEL_PREF = "whimsy.ai.claude.model";
const OLLAMA_ENDPOINT_PREF = "whimsy.ai.ollama.endpoint";
const OLLAMA_MODEL_PREF = "whimsy.ai.ollama.model";
const OPENAI_MODEL_PREF = "whimsy.ai.openai.model";
const GEMINI_MODEL_PREF = "whimsy.ai.gemini.model";
const LMSTUDIO_ENDPOINT_PREF = "whimsy.ai.lmstudio.endpoint";
const LMSTUDIO_MODEL_PREF = "whimsy.ai.lmstudio.model";
// Hidden: LM Studio is loopback-only unless this is set in about:config.
const LMSTUDIO_REMOTE_PREF = "whimsy.ai.lmstudio.allow-remote";
const OPENROUTER_MODEL_PREF = "whimsy.ai.openrouter.model";
const CUSTOM_ENDPOINT_PREF = "whimsy.ai.custom.endpoint";
const CUSTOM_MODEL_PREF = "whimsy.ai.custom.model";
const DEFAULT_LMSTUDIO_ENDPOINT = "http://127.0.0.1:1234/v1";
// OpenRouter's own router, picked first when the key can use it.
const OPENROUTER_DEFAULT_MODEL = "openrouter/auto";
// The most model ids kept from one server's list, and the longest id.
const MAX_LISTED_MODELS = 500;
const MAX_MODEL_ID = 200;
// The longest /models answer read (OpenRouter's whole list is a few MB).
const MAX_MODEL_LIST_CHARS = 16 * 1024 * 1024;
// Tool calls a Chat Completions answer may make in one round, and the
// longest arguments kept for one.
const MAX_TOOL_CALLS = 32;
const MAX_TOOL_ARGUMENTS = 1024 * 1024;
// W10-28: Settings → AI's Enable AI (WhimsyAI.PREF).
const AI_ENABLED_PREF = "whimsy.ai.enabled";
// W23: set once the first connection has turned AI on, so a later
// connection never turns it back on after the person turned it off.
const AUTO_ENABLED_PREF = "whimsy.ai.auto-enabled";
export const ORDER_PREF = "whimsy.ai.order";
export const ACCOUNTS_PREF = "whimsy.ai.accounts";
export const OFF_PREF = "whimsy.ai.off";
export const QUICK_TEXT_APPLE_PREF = "whimsy.ai.quick-text-apple";
export const USAGE_PREF = "whimsy.ai.usage";
export const RESTING_PREF = "whimsy.ai.resting";
export const CHANGED_TOPIC = "whimsy-ai-providers-changed";
// A limit message with no reset time rests the provider this long.
const DEFAULT_REST_MS = { "plan-limit": 60 * 60 * 1000, "rate-limited": 60 * 1000, "daily-quota": 60 * 1000 };
// Thinking levels, as Settings and the model menu name them.
export const THINKING_LEVELS = ["light", "normal", "deep"];
const CLAUDE_EFFORT = { light: "low", normal: "medium", deep: "high" };
const OPENAI_EFFORT = { light: "low", normal: "medium", deep: "high" };
const GEMINI_BUDGET = { light: 1024, normal: 8192, deep: 24576 };
const OLLAMA_THINK = { light: false, normal: true, deep: true };
const USAGE_URLS = {
  claude: "https://platform.claude.com/usage",
  openai: "https://platform.openai.com/usage",
  gemini: "https://aistudio.google.com/usage",
  openrouter: "https://openrouter.ai/activity",
};

export const PROVIDERS = ["apple", "claude", "ollama", "openai", "gemini", "lmstudio", "openrouter", "custom"];
// The providers that send text off the computer. A custom endpoint can be
// anywhere, so it always counts.
export const CLOUD_PROVIDERS = ["claude", "openai", "gemini", "openrouter", "custom"];
// The providers whose API key Whimsy keeps (whimsy-ai-keys.json, one field
// each, encrypted with OSKeyStore). A custom endpoint's key is optional.
export const KEY_PROVIDERS = ["claude", "openai", "gemini", "openrouter", "custom"];
// The providers that speak OpenAI's Chat Completions API (W32 ask-4).
export const COMPATIBLE_PROVIDERS = ["lmstudio", "openrouter", "custom"];
const DEFAULT_PROVIDER = "apple";
// Settings → AI's list of every provider, and the order an old profile's
// connections are seeded in (whimsy.ai.order has the real order).
export const ACCOUNT_ORDER = ["apple", "claude", "openai", "gemini", "openrouter", "ollama", "lmstudio", "custom"];
// Providers with a subscription path (L7b registers each one's plan).
export const PLAN_PROVIDERS = ["openai", "claude"];
const PLAN_GATES = { openai: "whimsy.feature.ai-openai-plan", claude: "whimsy.feature.ai-claude-plan" };
// How a plan-capable provider is connected: "plan" or "key".
const authPref = provider => `whimsy.ai.${provider}.auth`;
const MODEL_PREFS = {
  claude: CLAUDE_MODEL_PREF,
  openai: OPENAI_MODEL_PREF,
  gemini: GEMINI_MODEL_PREF,
  ollama: OLLAMA_MODEL_PREF,
  lmstudio: LMSTUDIO_MODEL_PREF,
  openrouter: OPENROUTER_MODEL_PREF,
  custom: CUSTOM_MODEL_PREF,
};
// Ids of models that don't write text (embeddings, speech, images, ...).
const NOT_TEXT_MODEL = /embed|tts|whisper|dall-e|moderation|image|audio|realtime|transcribe|search|computer-use|davinci|babbage|aqa/i;
// Latest Claude (user: "Default model: latest Claude").
const DEFAULT_CLAUDE_MODEL = "claude-opus-5-5";
// The most tool rounds one API answer may take (every API-key provider).
const TOOL_TURNS = 8;
// The tool names each API takes (Claude's, OpenAI's and Ollama's are alike;
// Gemini's must start with a letter or underscore).
const TOOL_NAME = /^[a-zA-Z0-9_-]{1,64}$/;
const GEMINI_TOOL_NAME = /^[a-zA-Z_][a-zA-Z0-9_.:-]{0,63}$/;
// What the person's own servers offer (`keepTools`), by address and sign-in,
// so a chat doesn't wait to hear the same list before every message. Memory
// only, for TOOL_LIST_MS, and dropped when any connector changes.
const TOOL_LIST_MS = 5 * 60 * 1000;
const TOOL_LISTS_MAX = 50;
let toolLists = new Map(); // key -> { at, tools }
Services.obs.addObserver(() => (toolLists = new Map()), "whimsy-connectors-changed");

function keptTools(key) {
  const entry = toolLists.get(key);
  return entry && Date.now() - entry.at < TOOL_LIST_MS ? entry.tools : null;
}

// `lists` is the store from before the server was asked: a list that arrives
// after its connector changed goes nowhere.
function keepTools(lists, key, tools) {
  for (const [old, { at }] of lists) {
    if (old == key || lists.size >= TOOL_LISTS_MAX || Date.now() - at >= TOOL_LIST_MS) {
      lists.delete(old);
    }
  }
  lists.set(key, { at: Date.now(), tools });
}
// Tests point these at a local server.
export const ENDPOINTS = {
  claude: "https://api.anthropic.com/v1",
  openai: "https://api.openai.com/v1",
  gemini: "https://generativelanguage.googleapis.com/v1beta",
  openrouter: "https://openrouter.ai/api/v1",
};
const KEY_FILE = "whimsy-ai-keys.json";
// How long a request may go without a word (streams reset it).
export const REQUEST_TIMEOUT_MS = 90 * 1000;

// Apple's on-device model has a 4,096-token window shared by the prompt and
// the answer, so its inputs are cut much shorter than the others'.
const MAX_INPUT_CHARS = { apple: 7000, claude: 60000, ollama: 24000, openai: 60000, gemini: 60000, lmstudio: 24000, openrouter: 60000, custom: 24000, test: 60000 };

// Bump when the Swift source changes so a stale helper is rebuilt.
// 2 (W10-07): helpers built before were quarantined, and macOS remembers
// that it refused to run them even once the flag is gone, so they're
// rebuilt under a new name.
// 3 (W12-F22): exit(0) on completion so the process exits cleanly instead of
// hanging Swift concurrency runtime in proc.wait().
const HELPER_VERSION = 3;
// How long the helper's availability check may take before Whimsy decides
// macOS is holding it back (a quarantined helper hangs at launch).
const HELPER_CHECK_TIMEOUT_MS = 20 * 1000;
// W10-07: toolchains tried before giving up (each build takes seconds).
const MAX_BUILD_ATTEMPTS = 4;
// FoundationModels (Apple's on-device model) needs macOS 26. Below that,
// the SDK's headers still exist (so the helper would build), but the
// framework traps at runtime, so this is checked first.
const MIN_MACOS_VERSION = 26;
// Tests only: pretend to be on this macOS major version instead of asking
// sw_vers, so the OS gate can be exercised without depending on the host.
const MACOS_VERSION_OVERRIDE_PREF = "whimsy.ai.test.macos-version";
const HELPER_SOURCE = String.raw`import Foundation
import FoundationModels

@main
struct WhimsyFM {
  static func main() async {
    let model = SystemLanguageModel.default
    if CommandLine.arguments.contains("--check") {
      switch model.availability {
      case .available:
        print("available")
      case .unavailable(let reason):
        print("unavailable \(reason)")
      }
      exit(0)
    }
    guard case .available = model.availability else {
      FileHandle.standardError.write("unavailable\n".data(using: .utf8)!)
      exit(3)
    }
    let input = FileHandle.standardInput.readDataToEndOfFile()
    guard let object = try? JSONSerialization.jsonObject(with: input) as? [String: Any],
          let prompt = object["prompt"] as? String else {
      exit(2)
    }
    let instructions = object["system"] as? String ?? ""
    let session = LanguageModelSession(instructions: instructions)
    do {
      let response = try await session.respond(to: prompt)
      FileHandle.standardOutput.write(response.content.data(using: .utf8)!)
      exit(0)
    } catch {
      FileHandle.standardError.write("\(error)\n".data(using: .utf8)!)
      exit(1)
    }
  }
}
`;

// Errors carry a code the UI turns into a string (whimsy-ai-error-<code>).
export class WhimsyAIError extends Error {
  constructor(code, message = code) {
    super(message);
    this.name = "WhimsyAIError";
    this.code = code;
  }
}

// Every code has a toast string, whimsy-ai-error-<code>.
export const AI_ERROR_CODES = [
  "blocked",
  "no-key",
  "bad-key",
  "rate-limited",
  "credit-used-up",
  "daily-quota",
  "network",
  "unavailable",
  "no-model",
  "apple-needs-tools",
  // fix7: what exactly is missing when the helper can't be built.
  "apple-tools-outdated",
  // W10-07: the Swift compiler is older than the SDK it was given.
  "apple-tools-mismatch",
  "apple-tools-path-invalid",
  "apple-needs-license",
  "apple-build-failed",
  // W10-07: macOS wouldn't start the helper.
  "apple-helper-blocked",
  // W13-B11: the helper started but crashed (a signal other than SIGKILL)
  // before saying anything, usually because this Mac can't run the model.
  "apple-helper-crashed",
  // W13-B11: Apple's on-device model needs macOS 26+; older Macs never
  // reach the helper (no build is even attempted).
  "apple-unavailable-os",
  "apple-intelligence-off",
  "apple-not-ready",
  "apple-not-set-up",
  "refused",
  // W14: a subscription plan's share ran out, or its sign-in ended.
  "plan-limit",
  "signed-out",
  "plan-ineligible",
  "sign-in-cancelled",
  "claude-code-missing",
  "claude-code-signed-out",
  "claude-code-outdated",
  "install-failed",
  "bad-response",
  "timeout",
  "failed",
  // W23 (WhimsyAIRouter): no enabled provider can do this, every one that
  // could failed, or the Mac is offline and nothing on it can.
  "none-capable",
  "all-failed",
  "offline",
];

// W23 secfix L7: an owner-only file, written whole: the temporary file is
// made 0600 before anything goes in it, then moved into place.
async function writeOwnerOnlyJSON(path, value) {
  const tmp = await IOUtils.createUniqueFile(PathUtils.parent(path), `${PathUtils.filename(path)}.tmp`, 0o600);
  try {
    await IOUtils.setPermissions(tmp, 0o600, false);
    await IOUtils.writeJSON(tmp, value);
    await IOUtils.move(tmp, path);
  } finally {
    await IOUtils.remove(tmp, { ignoreAbsent: true });
  }
  await IOUtils.setPermissions(path, 0o600, false);
}

export const WhimsyAIProviders = {
  // Tests only: a fake provider, (request) => text or Promise<text>.
  _testProvider: null,
  _inflight: new Set(),
  _observing: false,
  _helperPromise: null,
  _helperCheckTimeoutMs: HELPER_CHECK_TIMEOUT_MS,
  _appleReady: null,
  // W10-07: more about the last Apple status, shown in Settings: what the
  // Swift compiler said when the helper failed to build, or the folders
  // searched when no usable tools were found ("" otherwise).
  appleDetail: "",
  _macOSVersionCache: null,

  get enabled() {
    return Services.prefs.getBoolPref(FEATURE_PREF, true) && !lazy.WhimsyAI.blocked;
  },

  // The provider tried first: the first switched-on one in the order (the
  // on-device one while nothing is connected).
  get provider() {
    if (this._testProvider && !this._testStreams) {
      return "test";
    }
    return this.order.find(id => this.isOn(id)) ?? DEFAULT_PROVIDER;
  },

  // ---- Order, switches, capabilities, resting (W23) ----

  // Extra plan accounts only. Legacy provider ids remain the first entries,
  // so order, off, resting, and usage prefs need no destructive migration.
  get accounts() {
    try {
      const value = JSON.parse(Services.prefs.getStringPref(ACCOUNTS_PREF, "{}"));
      return Object.fromEntries(Object.entries(value ?? {}).filter(([id, entry]) =>
        /^(claude|openai)-[a-f0-9-]{36}$/.test(id) && PLAN_PROVIDERS.includes(entry?.provider) && id.startsWith(`${entry.provider}-`)));
    } catch { return {}; }
  },

  providerId(id) {
    return PROVIDERS.includes(id) || id == "test" ? id : this.accounts[id]?.provider ?? this._pendingEntries[id] ?? null;
  },

  _pendingEntries: {},
  _connecting: {},

  get multiAccountPlans() {
    return Services.prefs.getBoolPref("whimsy.feature.ai-plan-accounts", true);
  },

  accountIds(provider) {
    return this.order.filter(id => this.providerId(id) == provider);
  },

  accountLabel(id) {
    return String(this.accounts[id]?.label ?? this._accountLabels()[id] ?? "");
  },

  _accountLabels() {
    try {
      const value = JSON.parse(Services.prefs.getStringPref("whimsy.ai.account-labels", "{}"));
      return value && typeof value == "object" && !Array.isArray(value) ? value : {};
    } catch { return {}; }
  },

  setAccountLabel(id, label) {
    const labels = this._accountLabels();
    labels[id] = String(label ?? "").trim().slice(0, 80);
    Services.prefs.setStringPref("whimsy.ai.account-labels", JSON.stringify(labels));
    const accounts = this.accounts;
    if (accounts[id]) {
      accounts[id].label = labels[id];
      Services.prefs.setStringPref(ACCOUNTS_PREF, JSON.stringify(accounts));
    }
    this._changed("label");
  },

  // Factories isolate mutable sign-in state as well as on-disk credentials.
  planFor(id) {
    if (!this._plans[id] && this.accounts[id]) {
      const provider = this.providerId(id);
      this._plans[id] = this._plans[provider]?.forAccount(id);
    }
    return this._plans[id];
  },

  // Connected providers in the order Whimsy tries them.
  get order() {
    const ids = Services.prefs.getStringPref(ORDER_PREF, "").split(",").map(id => id.trim());
    return [...new Set(ids.filter(id => id != "test" && this.providerId(id)))];
  },

  setOrder(ids) {
    const next = [...new Set((ids ?? []).filter(id => id != "test" && this.providerId(id)))];
    if (next.join(",") == this.order.join(",") && Services.prefs.prefHasUserValue(ORDER_PREF)) {
      return;
    }
    Services.prefs.setStringPref(ORDER_PREF, next.join(","));
    this._changed("order");
  },

  // A new connection goes last; one already in the order keeps its place.
  _addToOrder(id) {
    this._seedOrderSync();
    if (!this.order.includes(id)) {
      this.setOrder([...this.order, id]);
    }
  },

  _removeFromOrder(id) {
    this._seedOrderSync();
    this.setOrder(this.order.filter(other => other != id));
    this.setOn(id, true);
    this.clearResting(id);
  },

  // Once per profile: the providers an older Whimsy had connected, the one
  // it used (whimsy.ai.provider) first.
  async seedOrder() {
    if (Services.prefs.prefHasUserValue(ORDER_PREF)) {
      return;
    }
    const connected = await this.connectedProviders();
    if (Services.prefs.prefHasUserValue(ORDER_PREF)) {
      return;
    }
    const used = Services.prefs.getStringPref(PROVIDER_PREF, "");
    Services.prefs.setStringPref(ORDER_PREF, (connected.includes(used) ? [used, ...connected.filter(id => id != used)] : connected).join(","));
  },

  // A connection made before seeding finished: start from an empty order
  // rather than from nothing.
  _seedOrderSync() {
    if (!Services.prefs.prefHasUserValue(ORDER_PREF)) {
      Services.prefs.setStringPref(ORDER_PREF, "");
    }
  },

  _offList() {
    return Services.prefs.getStringPref(OFF_PREF, "").split(",").filter(id => id != "test" && this.providerId(id));
  },

  // Off means connected but never tried, handoff included.
  isOn(id) {
    return !this._offList().includes(id);
  },

  setOn(id, on) {
    const off = new Set(this._offList());
    if (on == !off.has(id)) {
      return;
    }
    if (on) {
      off.delete(id);
    } else {
      off.add(id);
    }
    if (off.size) {
      Services.prefs.setStringPref(OFF_PREF, [...off].join(","));
    } else {
      Services.prefs.clearUserPref(OFF_PREF);
    }
    this._changed("switch");
  },

  // Short rewrite, translate, and summarize tasks go to Apple first.
  get quickTextOnApple() {
    return Services.prefs.getBoolPref(QUICK_TEXT_APPLE_PREF, true);
  },

  set quickTextOnApple(value) {
    Services.prefs.setBoolPref(QUICK_TEXT_APPLE_PREF, !!value);
    this._changed("quick-text");
  },

  _changed(what) {
    Services.obs.notifyObservers(null, CHANGED_TOPIC, what);
  },

  async anyConnected() {
    if (this.order.length) {
      return true;
    }
    return (await this.connectedProviders()).length > 0;
  },

  // What a provider (and model) can do. Ollama's labels come from its
  // model details (refreshCapabilities); the Claude plan streams only once
  // Claude Code's stream-json probe said so.
  capabilities(id, model = this.modelOf(id)) {
    const usesPlan = this._usesPlan(id);
    id = this.providerId(id);
    const base = {
      text: true,
      images: false,
      video: false,
      thinking: null,
      research: false,
      imageGen: false,
      code: false,
      tools: false,
      streaming: false,
      onDevice: false,
      maxInputChars: MAX_INPUT_CHARS[id] ?? 20000,
    };
    const name = String(model ?? "").toLowerCase();
    switch (id) {
      case "test":
        return { ...base, images: true, video: true, thinking: [...THINKING_LEVELS], research: true, imageGen: true, code: true, tools: true, streaming: true };
      case "apple":
        return { ...base, onDevice: true };
      case "ollama": {
        const details = this._ollamaDetails.get(name);
        const can = new Set(details ?? []);
        return {
          ...base,
          images: can.has("vision"),
          thinking: can.has("thinking") ? [...THINKING_LEVELS] : null,
          tools: can.has("tools"),
          streaming: true,
          onDevice: /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:|\/|$)/.test(this.ollamaEndpoint),
        };
      }
      case "claude":
        if (usesPlan) {
          return { ...base, tools: true, streaming: this._claudePlanStreams === true };
        }
        return { ...base, images: true, thinking: /haiku/.test(name) ? null : [...THINKING_LEVELS], code: true, tools: true, streaming: true };
      case "openai": {
        const reasoning = /^(o\d|gpt-5)/.test(name) || (usesPlan && !name);
        return {
          ...base,
          images: true,
          thinking: reasoning ? [...THINKING_LEVELS] : null,
          research: /deep-research/.test(name),
          imageGen: !usesPlan,
          code: true,
          tools: !usesPlan,
          streaming: true,
        };
      }
      case "lmstudio":
      case "openrouter":
      case "custom": {
        // What a model can do is only known from OpenRouter's model list;
        // LM Studio and custom servers get text only.
        const can = this._compatibleDetails.get(`${id}:${name}`);
        return {
          ...base,
          images: !!can?.images,
          thinking: can?.thinking ? [...THINKING_LEVELS] : null,
          tools: !!can?.tools,
          streaming: true,
          onDevice: id == "lmstudio" ? isLoopback(this.lmstudioEndpoint) : false,
        };
      }
      case "gemini":
        return {
          ...base,
          images: true,
          video: true,
          thinking: /gemini-(2\.5|[3-9])/.test(name) ? [...THINKING_LEVELS] : null,
          imageGen: /image/.test(name),
          code: true,
          tools: true,
          streaming: true,
        };
      default:
        return base;
    }
  },

  // Ollama model names to their capability labels, from /api/show.
  _ollamaDetails: new Map(),
  // "<provider>:<model id>" to { images, tools, thinking }, from OpenRouter's
  // model list (lower-cased ids, like _ollamaDetails).
  _compatibleDetails: new Map(),
  // Whether Claude Code streams (null: not probed yet).
  _claudePlanStreams: null,

  // Looks up what capabilities() can't know offline: an Ollama model's
  // details, or whether Claude Code can stream on the plan.
  async refreshCapabilities(id) {
    if (id == "ollama") {
      const model = this.modelOf("ollama");
      if (!model) {
        return;
      }
      try {
        const response = await fetch(`${this.ollamaEndpoint}/api/show`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ model }),
          credentials: "omit",
        });
        const data = response.ok ? await response.json() : null;
        if (Array.isArray(data?.capabilities)) {
          this._ollamaDetails.set(model.toLowerCase(), data.capabilities.map(String));
        } else {
          this._ollamaDetails.delete(model.toLowerCase());
        }
      } catch {
        this._ollamaDetails.delete(model.toLowerCase());
      }
    } else if (id == "openrouter") {
      if (!this.modelOf("openrouter")) {
        return;
      }
      try {
        await this._compatibleList("openrouter");
      } catch {}
    } else if (this.providerId(id) == "claude" && this._usesPlan(id)) {
      try {
        this._claudePlanStreams = !!(await this.planFor(id).supportsStreamJson?.());
      } catch {
        this._claudePlanStreams = false;
      }
    } else {
      return;
    }
    this._changed("capabilities");
  },

  _readResting() {
    try {
      const value = JSON.parse(Services.prefs.getStringPref(RESTING_PREF, "{}"));
      return value && typeof value == "object" ? value : {};
    } catch {
      return {};
    }
  },

  _writeResting(all) {
    if (Object.keys(all).length) {
      Services.prefs.setStringPref(RESTING_PREF, JSON.stringify(all));
    } else {
      Services.prefs.clearUserPref(RESTING_PREF);
    }
  },

  // Whether a provider is out of room: until when (null: unknown) and its
  // last limit message in its own words. Ends by itself at reset time.
  resting(id) {
    const all = this._readResting();
    const entry = all[id];
    if (!entry) {
      return null;
    }
    const ends = entry.until ?? (entry.at ?? 0) + (DEFAULT_REST_MS[entry.code] ?? DEFAULT_REST_MS["plan-limit"]);
    if (Date.now() >= ends) {
      delete all[id];
      this._writeResting(all);
      this._changed("resting");
      return null;
    }
    return { until: entry.until ?? null, message: String(entry.message ?? "") };
  },

  setResting(id, { until = null, message = "", code = "plan-limit" } = {}) {
    const all = this._readResting();
    all[id] = { until: Number.isFinite(until) ? until : null, message: String(message ?? "").slice(0, 300), code, at: Date.now() };
    this._writeResting(all);
    this._changed("resting");
  },

  clearResting(id) {
    const all = this._readResting();
    if (all[id]) {
      delete all[id];
      this._writeResting(all);
      this._changed("resting");
    }
  },

  // Only observations from ordinary requests are stored. Separate auth paths
  // keep a plan's cached limits from appearing on an API key (and vice versa).
  cacheUsage(id, limits, method = "key", at = Date.now()) {
    if (!CLOUD_PROVIDERS.includes(this.providerId(id)) || !limits.length) {
      return;
    }
    let all;
    try { all = JSON.parse(Services.prefs.getStringPref(USAGE_PREF, "{}")); } catch {}
    if (!all || typeof all != "object") { all = {}; }
    const key = `${id}:${method}`;
    const previous = all[key]?.limits ?? [];
    const merged = new Map(previous.map(limit => [limit.id, limit]));
    for (const limit of limits) { merged.set(limit.id, { ...limit, checkedAt: at }); }
    all[key] = { checkedAt: at, limits: [...merged.values()] };
    Services.prefs.setStringPref(USAGE_PREF, JSON.stringify(all));
    this._changed("usage");
  },

  // Writes only when there was something to forget: saving or removing a
  // key with no usage on record leaves the pref as it was, and the last
  // entry going clears it rather than leaving "{}" behind.
  clearUsage(id, method = null) {
    let all;
    try { all = JSON.parse(Services.prefs.getStringPref(USAGE_PREF, "{}")); } catch { return; }
    if (!all || typeof all != "object") { return; }
    const keys = (method ? [method] : ["key", "plan"]).map(auth => `${id}:${auth}`).filter(key => Object.hasOwn(all, key));
    if (!keys.length) { return; }
    for (const key of keys) { delete all[key]; }
    if (Object.keys(all).length) {
      Services.prefs.setStringPref(USAGE_PREF, JSON.stringify(all));
    } else {
      Services.prefs.clearUserPref(USAGE_PREF);
    }
  },

  usage(id) {
    if (!CLOUD_PROVIDERS.includes(this.providerId(id))) { return null; }
    const method = this._usesPlan(id) ? "plan" : "key";
    try {
      const entry = JSON.parse(Services.prefs.getStringPref(USAGE_PREF, "{}"))[`${id}:${method}`];
      if (!entry?.limits?.length) { return null; }
      const limits = entry.limits.filter(limit => Number.isFinite(limit.usedPercent) && (method == "plan" || limit.usedPercent >= 80));
      // The fullest windows matter most; keep ties in the provider's order.
      return limits.length ? { ...entry, limits: limits.sort((a, b) => b.usedPercent - a.usedPercent) } : null;
    } catch { return null; }
  },

  observeUsage(id, headers, method = "key") {
    const limits = parseUsageHeaders(this.providerId(id), headers, method);
    this.cacheUsage(id, limits, method);
    return limits;
  },

  // The provider's own usage page (a plan's when connected that way).
  usageUrl(id) {
    if (this._usesPlan(id)) {
      return this.planFor(id)?.usageUrl ?? null;
    }
    return USAGE_URLS[this.providerId(id)] ?? null;
  },

  // Whether text leaves the computer with the current provider. Automatic
  // features (tab titles, search-page previews) skip private tabs then.
  get isCloud() {
    const id = this.providerId(this.provider);
    return CLOUD_PROVIDERS.includes(id) || (id == "lmstudio" && !isLoopback(this.lmstudioEndpoint));
  },

  get maxInputChars() {
    return MAX_INPUT_CHARS[this.providerId(this.provider)] ?? 20000;
  },

  // A provider's name as Settings and the errors say it.
  providerName(provider = this.provider, { account = true } = {}) {
    const id = this.providerId(provider);
    const name = lazy.l10n.formatValueSync(`whimsy-ai-name-${PROVIDERS.includes(id) ? id : "other"}`);
    const label = account && this.accountIds(id).length > 1 ? this.accountLabel(provider) : "";
    return label ? `${name} (${label})` : name;
  },

  // The string for an error code, with the provider it came from.
  errorL10n(code, provider = this.provider, failure = {}) {
    let variant = code;
    const args = { provider: this.providerName(provider) };
    if (Number.isFinite(failure.until) && ["plan-limit", "daily-quota"].includes(code)) {
      variant += "-until";
      args.time = formatUsageReset(failure.until);
    } else if (code == "rate-limited" && Number.isFinite(failure.until) && failure.until > Date.now()) {
      variant = "rate-limited-retry";
      args.seconds = Math.ceil((failure.until - Date.now()) / 1000);
    }
    return {
      id: `whimsy-ai-error-${AI_ERROR_CODES.includes(code) ? variant : "failed"}`,
      args,
    };
  },

  // The toast for a failed request (nothing when the person cancelled). A
  // spent plan gets one action, Manage usage.
  showError(win, error) {
    const code = error?.code;
    if (code == "aborted" || !win?.gZenUIManager) {
      return;
    }
    const { id, args } = this.errorL10n(code, error?.provider, error);
    if (code == "plan-limit" && win.gZenUIManager.toasts) {
      win.gZenUIManager.toasts.open(id, {
        key: "whimsy-ai-plan-limit",
        l10nArgs: args,
        descriptionId: "whimsy-ai-error-plan-limit-detail",
        buttons: [{ l10nId: "whimsy-ai-manage-usage", command: () => this.manageUsage(win, error?.provider) }],
      });
      return;
    }
    win.gZenUIManager.showToast(id, { l10nArgs: args });
  },

  // ---- Accounts (W14 v2: connect once, disconnect, use for AI) ----

  // Plan sign-ins: { connect(win), cancel(), disconnect(), status(), complete(request), isReady(), models(),
  // manageUsage?(win), userStartedOnly }.
  _plans: {},

  // The built-in sign-ins: ChatGPT (Sign in with ChatGPT) and Claude
  // (through Claude Code).
  _registerBuiltInPlans() {
    if (this._builtInPlans) {
      return;
    }
    this._builtInPlans = true;
    const { WhimsyAIOpenAIAuth } = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsyAIOpenAIAuth.sys.mjs");
    const { WhimsyAIClaudeCode } = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsyAIClaudeCode.sys.mjs");
    this._plans.openai ??= WhimsyAIOpenAIAuth;
    this._plans.claude ??= WhimsyAIClaudeCode;
  },

  registerPlan(provider, plan) {
    if (!PLAN_PROVIDERS.includes(provider)) {
      throw new Error(`No plan for ${provider}`);
    }
    this._plans[provider] = plan || null;
    Services.obs.notifyObservers(null, "whimsy-ai-accounts-changed", provider);
  },

  // Whether Settings can offer a provider's plan (its feature gate is on and
  // its sign-in is built in).
  planAvailable(provider) {
    return !!(PLAN_GATES[this.providerId(provider)] && Services.prefs.getBoolPref(PLAN_GATES[this.providerId(provider)], false) && this.planFor(provider));
  },

  anyPlanAvailable() {
    return PLAN_PROVIDERS.some(provider => this.planAvailable(provider));
  },

  _usesPlan(provider) {
    return this.planAvailable(provider) && (!!this.accounts[provider] || Services.prefs.getStringPref(authPref(provider), "") == "plan");
  },

  // The provider in use when it's connected through a plan, else null
  // ("Using ChatGPT plan" in the Ask on Page card and Settings).
  get planInUse() {
    const provider = this.provider;
    return this._usesPlan(provider) ? provider : null;
  },

  // Whether a plan has a usage page of its own to open.
  canManageUsage(provider) {
    return !!this.planFor(provider)?.manageUsage;
  },

  // Opens Settings → AI; a plan's own usage page when it has one.
  manageUsage(win, provider = this.planInUse) {
    const plan = provider && this.planFor(provider);
    if (plan?.manageUsage) {
      plan.manageUsage(win);
      return;
    }
    this.openSettings(win);
  },

  // Settings → AI, optionally opening one sheet there ("add-provider", or a
  // provider's own: "claude", "openai", "gemini", "ollama", "apple") or
  // jumping to a section by its id.
  openSettings(win, action = null) {
    this.pendingSettingsAction = action;
    win?.openPreferences?.("paneWhimsyAI");
    Services.obs.notifyObservers(null, "whimsy-ai-settings-action", action ?? "");
  },

  pendingSettingsAction: null,

  initWindow(win) {
    this._registerBuiltInPlans();
    if (!this._seeded) {
      this._seeded = true;
      this.seedOrder()
        .then(() => Promise.all(["ollama", "claude", "openrouter"].filter(id => this.order.includes(id)).map(id => this.refreshCapabilities(id))))
        .catch(e => console.error("Whimsy AI: the provider order", e));
    }
    const { WhimsyCommands } = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsyCommands.sys.mjs");
    const isAvailable = () => this.enabled;
    WhimsyCommands.register(win, {
      id: "cmd_whimsyAISignInChatGPT",
      l10nId: "whimsy-action-ai-sign-in-chatgpt",
      run: w => this.openSettings(w, "plan-openai"),
      icon: "chrome://browser/skin/zen-icons/selectable/chat.svg",
      menu: "tools-menu",
      isAvailable: () => this.enabled && this.planAvailable("openai"),
    });
    WhimsyCommands.register(win, {
      id: "cmd_whimsyAIConnect",
      l10nId: "whimsy-action-ai-connect",
      run: w => this.openSettings(w, "add-provider"),
      icon: "chrome://browser/skin/zen-icons/selectable/key.svg",
      menu: "tools-menu",
      isAvailable,
    });
  },

  takeSettingsAction() {
    const action = this.pendingSettingsAction;
    this.pendingSettingsAction = null;
    return action;
  },

  /**
   * How a provider is connected, or null.
   *
   * @returns {Promise<{ method: "plan" | "key" | "local", label?: string } | null>}
   */
  async connection(provider) {
    if (this._usesPlan(provider)) {
      try {
        const status = await this.planFor(provider).status();
        if (status?.connected) {
          return { method: "plan", label: status.label ?? "", planName: status.planName ?? "", signedOut: !!status.signedOut };
        }
      } catch (error) {
        console.error(`Whimsy AI: the ${provider} plan's status`, error);
      }
      return null;
    }
    switch (provider) {
      case "apple":
        return (await IOUtils.exists(this._helperPath)) ? { method: "local" } : null;
      case "ollama":
        return Services.prefs.getStringPref(OLLAMA_MODEL_PREF, "") ? { method: "local" } : null;
      case "lmstudio":
        if (!Services.prefs.getStringPref(LMSTUDIO_MODEL_PREF, "")) {
          return null;
        }
        return isLoopback(this.lmstudioEndpoint) ? { method: "local" } : { method: "endpoint", host: hostOf(this.lmstudioEndpoint) };
      case "custom":
        return this.customEndpoint && Services.prefs.getStringPref(CUSTOM_MODEL_PREF, "")
          ? { method: "endpoint", host: hostOf(this.customEndpoint), key: await this.hasKey("custom") }
          : null;
      default:
        return KEY_PROVIDERS.includes(provider) && (await this.hasKey(provider)) ? { method: "key" } : null;
    }
  },

  async connectedProviders() {
    const connected = [];
    for (const provider of [...ACCOUNT_ORDER, ...Object.keys(this.accounts)]) {
      if (await this.connection(provider)) {
        connected.push(provider);
      }
    }
    return connected;
  },

  // The last four characters of a saved key, to tell keys apart.
  async keyHint(provider) {
    const key = await this.getKey(provider);
    return key.length > 8 ? key.slice(-4) : "";
  },

  /**
   * Connects a provider with an API key: checks it (by listing the models
   * it can use; Claude's too), saves it and picks the first model when none
   * is picked. A key the service turns down isn't saved.
   */
  async connectKey(provider, key) {
    const value = String(key ?? "").trim();
    if (!value) {
      throw new WhimsyAIError("no-key");
    }
    const previous = await this.getKey(provider);
    await this.setKey(provider, value);
    let models;
    try {
      models = await this.listModels(provider);
    } catch (error) {
      await this.setKey(provider, previous);
      throw error;
    }
    if (PLAN_PROVIDERS.includes(provider)) {
      Services.prefs.setStringPref(authPref(provider), "key");
    }
    if (provider != "claude" && models.length && !Services.prefs.getStringPref(MODEL_PREFS[provider], "")) {
      Services.prefs.setStringPref(MODEL_PREFS[provider], provider == "openrouter" && models.includes(OPENROUTER_DEFAULT_MODEL) ? OPENROUTER_DEFAULT_MODEL : models[0]);
    }
    this._connected(provider);
    Services.obs.notifyObservers(null, "whimsy-ai-accounts-changed", provider);
    return models;
  },

  // Signs a provider's plan in (L7b's sign-in does the work).
  async connectPlan(win, provider, { additional = false } = {}) {
    if (!this.planAvailable(provider)) {
      throw new WhimsyAIError("unavailable");
    }
    // Serialize sign-ins for each provider, including the duplicate check.
    const base = this.providerId(provider);
    if (additional && !this.multiAccountPlans) { throw new WhimsyAIError("unavailable"); }
    if (this._connecting[base]) { return this._connecting[base].promise; }
    const id = additional ? `${base}-${Services.uuid.generateUUID().toString().slice(1, -1)}` : provider;
    if (additional && !this._plans[base]?.forAccount) { throw new WhimsyAIError("unavailable"); }
    if (additional) {
      this._pendingEntries[id] = base;
      this._plans[id] = this._plans[base].forAccount(id);
    }
    const plan = this.planFor(id);
    const pending = { id, cancelled: false };
    this._connecting[base] = pending;
    pending.promise = (async () => {
      let kept = false;
      try {
        // Snapshot identities before sign-in can change any stored credential.
        const others = await Promise.all(this.accountIds(base).filter(other => other != id).map(async other => ({ id: other, connection: await this.connection(other) })));
        const validateAccount = label => {
          const email = String(label ?? "").trim().toLowerCase();
          if (email && others.some(({ connection: c }) => c?.method == "plan" && c.label.trim().toLowerCase() == email)) {
            throw new WhimsyAIError("duplicate-account");
          }
        };
        if (pending.cancelled) { throw new WhimsyAIError("sign-in-cancelled"); }
        const result = await plan.connect(win, { validateAccount });
        if (pending.cancelled) { throw new WhimsyAIError("sign-in-cancelled"); }
        const email = String(result?.label ?? "").trim().toLowerCase();
        if (email && others.some(({ connection: c }) => c?.method == "plan" && c.label.trim().toLowerCase() == email)) {
          throw new WhimsyAIError("duplicate-account");
        }
        if (additional) {
          const accounts = this.accounts;
          accounts[id] = { provider: base, label: String(result?.label ?? "").trim().split("@")[0] || this.providerName(base, { account: false }) };
          Services.prefs.setStringPref(ACCOUNTS_PREF, JSON.stringify(accounts));
        } else if (!this.accounts[id]) {
          Services.prefs.setStringPref(authPref(id), "plan");
        }
        for (const { id: other, connection: c } of others) {
          if (!this.accountLabel(other) && c?.label) { this.setAccountLabel(other, c.label.split("@")[0]); }
        }
        if (!this.accountLabel(id)) { this.setAccountLabel(id, String(result?.label ?? "").trim().split("@")[0] || this.providerName(base, { account: false })); }
        kept = true;
        this._connected(id);
        if (base == "claude") { this.refreshCapabilities(id).catch(() => {}); }
        Services.obs.notifyObservers(null, "whimsy-ai-accounts-changed", id);
        return { ...result, id };
      } finally {
        try {
          if (additional && !kept) { await plan.discard?.(); }
        } finally {
          if (additional && !kept) { delete this._plans[id]; }
          delete this._pendingEntries[id];
          delete this._connecting[base];
        }
      }
    })();
    return pending.promise;
  },

  // Connects Ollama at an address: it has to answer with at least one model.
  async connectOllama(endpoint) {
    const address = String(endpoint ?? "").trim();
    const previous = Services.prefs.getStringPref(OLLAMA_ENDPOINT_PREF, "");
    Services.prefs.setStringPref(OLLAMA_ENDPOINT_PREF, address);
    let models = [];
    try {
      models = await this.ollamaModels();
    } catch {}
    if (!models.length) {
      Services.prefs.setStringPref(OLLAMA_ENDPOINT_PREF, previous);
      throw new WhimsyAIError("unavailable");
    }
    const current = Services.prefs.getStringPref(OLLAMA_MODEL_PREF, "");
    if (!models.includes(current)) {
      Services.prefs.setStringPref(OLLAMA_MODEL_PREF, models[0]);
    }
    this._connected("ollama");
    await this.refreshCapabilities("ollama");
    Services.obs.notifyObservers(null, "whimsy-ai-accounts-changed", "ollama");
    return models;
  },

  /**
   * W32 ask-4: connects LM Studio or a custom endpoint at an address (and,
   * for a custom one, an optional key). The server has to list at least one
   * model; nothing is saved otherwise.
   *
   * @returns {Promise<string[]>} The models it lists.
   */
  async connectEndpoint(provider, { endpoint, key = "", model = "" } = {}) {
    if (provider != "lmstudio" && provider != "custom") {
      throw new Error(`No address for ${provider}`);
    }
    const value = String(key ?? "").trim();
    const address = this.checkEndpoint(provider, endpoint, { key: provider == "custom" && !!value });
    const models = await this._fetchCompatibleModels(provider, address, provider == "custom" ? value : "");
    if (!models.length) {
      throw Object.assign(new WhimsyAIError("unavailable"), { problem: "no-models" });
    }
    if (provider == "custom") {
      await this.setKey("custom", value);
    }
    Services.prefs.setStringPref(provider == "lmstudio" ? LMSTUDIO_ENDPOINT_PREF : CUSTOM_ENDPOINT_PREF, address);
    const chosen = models.includes(model) ? model : models.includes(this.modelOf(provider)) ? this.modelOf(provider) : models[0];
    Services.prefs.setStringPref(MODEL_PREFS[provider], chosen);
    this._connected(provider);
    Services.obs.notifyObservers(null, "whimsy-ai-accounts-changed", provider);
    return models;
  },

  /**
   * An address for LM Studio or a custom endpoint, cleaned up, or a
   * WhimsyAIError("unavailable") whose problem says why not: "invalid" (not
   * an http(s) address, or it carries a user name, query, or fragment),
   * "not-local" (LM Studio off this Mac), or "insecure" (a key sent over
   * plain http to another computer).
   */
  checkEndpoint(provider, endpoint, { key = false } = {}) {
    const refuse = problem => Object.assign(new WhimsyAIError("unavailable"), { problem });
    let text = String(endpoint ?? "").trim();
    // "localhost:1234" means http://localhost:1234.
    if (text && !/^[a-z][a-z0-9+.-]*:\/\//i.test(text)) {
      text = `http://${text}`;
    }
    let url;
    try {
      url = new URL(text);
    } catch {
      throw refuse("invalid");
    }
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || url.search || url.hash || !url.hostname) {
      throw refuse("invalid");
    }
    // LM Studio's API is under /v1.
    if (provider == "lmstudio" && url.pathname == "/") {
      url.pathname = "/v1";
    }
    const address = url.href.replace(/\/+$/, "");
    if (provider == "lmstudio" && !isLoopback(address) && !Services.prefs.getBoolPref(LMSTUDIO_REMOTE_PREF, false)) {
      throw refuse("not-local");
    }
    if (key && url.protocol == "http:" && !isLoopback(address)) {
      throw refuse("insecure");
    }
    return address;
  },

  // The models LM Studio or a custom endpoint lists at an address, for its
  // sheet (nothing is saved).
  async endpointModels(provider, endpoint, key = "") {
    const value = String(key ?? "").trim();
    const address = this.checkEndpoint(provider, endpoint, { key: provider == "custom" && !!value });
    return this._fetchCompatibleModels(provider, address, provider == "custom" ? value : "");
  },

  // A provider just connected: it goes last in the order, and the first
  // connection ever turns AI on (W23: off until connected).
  _connected(provider) {
    this._addToOrder(provider);
    if (!Services.prefs.getBoolPref(AUTO_ENABLED_PREF, false)) {
      Services.prefs.setBoolPref(AUTO_ENABLED_PREF, true);
      if (!lazy.WhimsyAI.enabled) {
        Services.prefs.setBoolPref(AI_ENABLED_PREF, true);
      }
    }
    this._changed("connected");
  },

  // Apple's helper is built by Settings' Set Up; that counts as connecting.
  appleConnected() {
    this._connected("apple");
  },

  // Ends a plan sign-in that's waiting.
  cancelPlan(provider) {
    const pending = this._connecting[this.providerId(provider)];
    if (pending) { pending.cancelled = true; }
    this.planFor(pending?.id ?? provider)?.cancel?.();
  },

  async disconnect(provider) {
    this.clearUsage(provider);
    if (this.accounts[provider]) {
      await this.planFor(provider)?.disconnect();
      await this.planFor(provider)?.discard?.();
      // Remove pref references while the id still resolves, including an off
      // switch. Removing metadata first would hide it from the pref readers.
      this._removeFromOrder(provider);
      const accounts = this.accounts;
      delete accounts[provider];
      Services.prefs.setStringPref(ACCOUNTS_PREF, JSON.stringify(accounts));
      delete this._plans[provider];
      const labels = this._accountLabels();
      if (Object.hasOwn(labels, provider)) {
        delete labels[provider];
        Services.prefs.setStringPref("whimsy.ai.account-labels", JSON.stringify(labels));
      }
      Services.obs.notifyObservers(null, "whimsy-ai-accounts-changed", provider);
      return;
    }
    // Revoked even while the plan's feature gate is off.
    if (this._plans[provider] && Services.prefs.getStringPref(authPref(provider), "") == "plan") {
      await this._plans[provider].disconnect();
      Services.prefs.clearUserPref(authPref(provider));
    }
    if (KEY_PROVIDERS.includes(provider)) {
      await this.setKey(provider, "");
      Services.prefs.clearUserPref(authPref(provider));
      Services.prefs.clearUserPref(MODEL_PREFS[provider]);
      if (provider == "custom") {
        Services.prefs.clearUserPref(CUSTOM_ENDPOINT_PREF);
      }
      if (COMPATIBLE_PROVIDERS.includes(provider)) {
        this._forgetDetails(provider);
      }
    } else if (provider == "lmstudio") {
      Services.prefs.clearUserPref(LMSTUDIO_MODEL_PREF);
      Services.prefs.clearUserPref(LMSTUDIO_ENDPOINT_PREF);
      this._forgetDetails(provider);
    } else if (provider == "apple") {
      await IOUtils.remove(this._helperPath, { ignoreAbsent: true });
      this._helperPromise = null;
      this._appleReady = null;
    } else if (provider == "ollama") {
      Services.prefs.clearUserPref(OLLAMA_MODEL_PREF);
      Services.prefs.clearUserPref(OLLAMA_ENDPOINT_PREF);
    }
    this._removeFromOrder(provider);
    const labels = this._accountLabels();
    if (Object.hasOwn(labels, provider)) {
      delete labels[provider];
      Services.prefs.setStringPref("whimsy.ai.account-labels", JSON.stringify(labels));
    }
    Services.obs.notifyObservers(null, "whimsy-ai-accounts-changed", provider);
  },

  // The models a connected provider offers, for Settings' model picker.
  async models(provider) {
    if (provider == "ollama") {
      return this.ollamaModels();
    }
    if (COMPATIBLE_PROVIDERS.includes(provider)) {
      return this._compatibleList(provider);
    }
    if (this._usesPlan(provider)) {
      return (await this.planFor(provider).models?.()) ?? [];
    }
    return this.listModels(provider);
  },

  modelOf(provider) {
    provider = this.providerId(provider);
    if (provider == "claude") {
      return this.claudeModel;
    }
    return MODEL_PREFS[provider] ? Services.prefs.getStringPref(MODEL_PREFS[provider], "") : "";
  },

  setModel(provider, model) {
    provider = this.providerId(provider);
    if (MODEL_PREFS[provider]) {
      Services.prefs.setStringPref(MODEL_PREFS[provider], String(model ?? ""));
      if (provider == "ollama") {
        this.refreshCapabilities("ollama").catch(() => {});
      }
    }
  },

  // Tests only. An async generator fn(provider, request) stands in for
  // every real provider (the order and switches still apply) and yields
  // AIEvents; a plain fn(request) returning text is the one provider "test".
  setTestProvider(fn) {
    if (fn && !Cu.isInAutomation) {
      throw new Error("The test provider is for automated tests only");
    }
    this._testProvider = fn || null;
    this._testStreams = fn?.constructor?.name == "AsyncGeneratorFunction";
  },

  _testStreams: false,

  // Ends every request in flight the moment the kill switch goes on.
  _observe() {
    if (this._observing) {
      return;
    }
    this._observing = true;
    const abortAll = () => {
      if (!this.enabled) {
        for (const controller of this._inflight) {
          controller.abort(new WhimsyAIError("blocked"));
        }
      }
    };
    Services.prefs.addObserver(AI_ENABLED_PREF, abortAll);
    Services.prefs.addObserver(FEATURE_PREF, abortAll);
  },

  /**
   * One completion through WhimsyAIRouter (the order, switches, and
   * handoff apply), as text.
   *
   * @param {object} request
   * @param {string} request.prompt
   * @param {string} [request.system]
   * @param {number} [request.maxTokens]
   * @param {string} [request.task] An AIRequest task ("ask" by default).
   * @param {AbortSignal} [request.signal]
   * @returns {Promise<string>} The answer's text.
   */
  async complete({ prompt, system = "", maxTokens = 1024, signal, userStarted = false, task = "ask", thinking } = {}) {
    const result = await lazy.WhimsyAIRouter.run({
      task,
      messages: [{ role: "user", content: String(prompt ?? "") }],
      system,
      maxTokens,
      signal,
      userStarted,
      // Short, simple tasks: light thinking keeps them quick and cheap.
      thinking: thinking ?? "light",
    });
    // Callers here need the whole answer.
    if (result.partial) {
      throw Object.assign(new WhimsyAIError(result.stopped || "failed"), { provider: result.provider });
    }
    return String(result.text ?? "").trim();
  },

  /**
   * One provider's answer as AIEvents ({ type: "text", delta },
   * { type: "thinking", text }, { type: "citation", n, source }). The
   * router calls this; errors are WhimsyAIErrors (until and detail say
   * when a spent provider resets, in its own words).
   */
  async *stream(provider, request) {
    if (this._testProvider) {
      if (this._testStreams) {
        yield* this._testProvider(provider, request);
        return;
      }
      const text = await Promise.race([this._testProvider(request), aborted(request.signal)]);
      yield { type: "text", delta: String(text ?? "") };
      return;
    }
    if (provider != this.providerId(provider) && !this._usesPlan(provider)) {
      throw new WhimsyAIError("unavailable");
    }
    if (this._usesPlan(provider)) {
      const plan = this.planFor(provider);
      if (plan.stream && (this.providerId(provider) != "claude" || this._claudePlanStreams === true)) {
        yield* plan.stream(request);
      } else {
        yield { type: "text", delta: String((await plan.complete(request)) ?? "") };
      }
      return;
    }
    switch (provider) {
      case "claude":
        yield* this._claudeStream(request);
        return;
      case "ollama":
        yield* this._ollamaStream(request);
        return;
      case "openai":
        yield* this._openaiStream(request);
        return;
      case "gemini":
        yield* this._geminiStream(request);
        return;
      case "lmstudio":
      case "openrouter":
      case "custom":
        yield* this._compatibleStream(provider, request);
        return;
      default:
        yield { type: "text", delta: String((await this._apple(request)) ?? "") };
    }
  },

  /**
   * Whether a switched-on provider is set up, without setting anything up
   * (never builds the Apple helper or contacts a server). Automatic features
   * (tab titles, search-page previews, watches) wait for this, so nothing
   * happens on its own until the person has connected a provider.
   *
   * @returns {Promise<boolean>}
   */
  async isReady() {
    if (!this.enabled) {
      return false;
    }
    for (const id of lazy.WhimsyAIRouter._enabled()) {
      if (await this._ready(id)) {
        return true;
      }
    }
    return false;
  },

  async _ready(provider) {
    if (provider == "test") {
      return true;
    }
    if (this._testProvider) {
      return true;
    }
    if (provider != this.providerId(provider) && !this._usesPlan(provider)) { return false; }
    if (this._usesPlan(provider)) {
      try {
        return !!(await this.planFor(provider).isReady());
      } catch {
        return false;
      }
    }
    switch (provider) {
      case "claude":
      case "openai":
      case "gemini":
        return this.hasKey(provider);
      case "ollama":
        return !!Services.prefs.getStringPref(OLLAMA_MODEL_PREF, "");
      case "openrouter":
        return !!this.modelOf("openrouter") && this.hasKey("openrouter");
      case "lmstudio":
      case "custom":
        return !!(await this.connection(provider));
      default:
        if (!(await IOUtils.exists(this._helperPath))) {
          return false;
        }
        this._appleReady ??= this.appleStatus().then(status => status == "available");
        return this._appleReady;
    }
  },

  // Asks for JSON and parses the first object or array in the answer.
  async completeJSON(request) {
    const text = await this.complete(request);
    const match = text.match(/[[{][\s\S]*[\]}]/);
    if (!match) {
      throw new WhimsyAIError("bad-response");
    }
    try {
      return JSON.parse(match[0]);
    } catch {
      throw new WhimsyAIError("bad-response");
    }
  },

  // Cuts page text to what the provider can take.
  clip(text, share = 1) {
    const max = Math.floor(this.maxInputChars * share);
    const value = String(text ?? "");
    return value.length > max ? value.slice(0, max) : value;
  },

  // ---- Claude ----

  get claudeModel() {
    return Services.prefs.getStringPref(CLAUDE_MODEL_PREF, "") || DEFAULT_CLAUDE_MODEL;
  },

  // W31 (aievals builder): request.tools (MCP servers: connectors, the
  // plugin writer, the run's guard) reach the model here too, not only on
  // the Claude Code plan path. The API path runs the tools itself, with the
  // same permission rules as Claude Code (WhimsyAIClaudeCode._mcpConfig).
  async *_claudeStream({ messages, system, maxTokens, signal, thinking, model: chosen, tools: servers = [] }) {
    const key = await this.getClaudeKey();
    if (!key) {
      throw new WhimsyAIError("no-key");
    }
    const model = chosen || this.claudeModel;
    const body = {
      model,
      max_tokens: Math.max(2048, maxTokens * 2),
      stream: true,
      messages: messages.map(m => ({
        role: m.role,
        content:
          typeof m.content == "string"
            ? m.content
            : partsOf(m.content).map(part =>
                part.type == "image"
                  ? { type: "image", source: { type: "base64", media_type: part.mediaType, data: part.data } }
                  : { type: "text", text: part.text }
              ),
      })),
    };
    if (this.capabilities("claude", model).thinking) {
      body.thinking = { type: "adaptive", display: "summarized" };
      body.output_config = { effort: CLAUDE_EFFORT[thinking] ?? "low" };
    }
    if (system) {
      body.system = system;
    }
    const toolbox = servers?.length ? await this._claudeToolbox(servers, signal) : null;
    if (toolbox?.tools.length) {
      body.tools = toolbox.tools;
    }
    const turn = { citations: 0, wrote: false };
    for (let round = 0; ; round++) {
      const response = await this._post(
        `${ENDPOINTS.claude}/messages`,
        { "x-api-key": key, "anthropic-version": "2023-06-01" },
        body,
        signal
      );
      this.observeUsage("claude", response.headers);
      if (!response.ok) {
        throw await this._httpError("claude", response);
      }
      const out = { content: [], stop: null };
      yield* this._claudeTurn(response, out, turn);
      const uses = out.content.filter(block => block.type == "tool_use");
      if (out.stop != "tool_use" || !uses.length || !body.tools || round >= TOOL_TURNS) {
        return;
      }
      body.messages.push({ role: "assistant", content: out.content });
      body.messages.push({ role: "user", content: await toolbox.run(uses, signal) });
    }
  },

  // One Messages answer as AIEvents; out gets its content blocks (to send
  // back after a tool round) and its stop reason.
  async *_claudeTurn(response, out, turn) {
    const text = delta => {
      const lead = turn.wrote && !out.wrote ? "\n\n" : "";
      turn.wrote = out.wrote = true;
      return { type: "text", delta: lead + delta };
    };
    if (!isStream(response)) {
      const data = await response.json();
      if (data.stop_reason == "refusal") {
        throw new WhimsyAIError("refused");
      }
      out.stop = data.stop_reason ?? null;
      for (const block of data.content || []) {
        if (block.type == "thinking" && block.thinking) {
          yield { type: "thinking", text: block.thinking };
        } else if (block.type == "text" && block.text) {
          yield text(block.text);
        }
        if (block.type != "text" || block.text) {
          out.content.push(block.type == "text" ? { type: "text", text: block.text } : block);
        }
      }
      return;
    }
    const blocks = [];
    for await (const { json } of lazy.sseJSON(response.body)) {
      switch (json.type) {
        case "content_block_start": {
          const block = { ...(json.content_block ?? {}) };
          if (block.type == "tool_use") {
            block.partial = "";
          } else if (block.type == "text") {
            block.text = block.text ?? "";
            delete block.citations;
          }
          blocks[json.index] = block;
          break;
        }
        case "content_block_delta": {
          const delta = json.delta ?? {};
          const block = blocks[json.index];
          if (delta.type == "text_delta") {
            if (delta.text) {
              yield text(delta.text);
            }
            if (block) {
              block.text += delta.text ?? "";
            }
          } else if (delta.type == "thinking_delta") {
            if (delta.thinking) {
              yield { type: "thinking", text: delta.thinking };
            }
            if (block) {
              block.thinking = (block.thinking ?? "") + (delta.thinking ?? "");
            }
          } else if (delta.type == "signature_delta" && block) {
            block.signature = (block.signature ?? "") + (delta.signature ?? "");
          } else if (delta.type == "input_json_delta" && block) {
            block.partial += delta.partial_json ?? "";
          } else if (delta.type == "citations_delta" && delta.citation?.url) {
            yield { type: "citation", n: ++turn.citations, source: { url: delta.citation.url, title: delta.citation.title ?? "" } };
          }
          break;
        }
        case "message_delta":
          if (json.delta?.stop_reason == "refusal") {
            throw new WhimsyAIError("refused");
          }
          out.stop = json.delta?.stop_reason ?? out.stop;
          break;
        case "error":
          throw this._withReportedReset(streamError(json.error?.type, json.error?.message), "claude", response.headers);
        case "message_stop":
          for (const block of blocks.filter(Boolean)) {
            if (block.type == "text" && !block.text) {
              continue;
            }
            if (block.type == "tool_use") {
              try {
                block.input = block.partial ? JSON.parse(block.partial) : (block.input ?? {});
              } catch {
                block.input = {};
              }
              delete block.partial;
            }
            out.content.push(block);
          }
          return;
      }
    }
    throw new WhimsyAIError("bad-response", "The Claude stream ended early");
  },

  /**
   * The request's MCP servers as Messages API tools: { tools, run(uses, signal) }.
   */
  async _claudeToolbox(servers, signal) {
    const toolbox = await this._toolbox(servers, signal);
    return {
      tools: toolbox.tools.map(tool => ({ name: tool.name, description: tool.description, input_schema: tool.schema })),
      run: async uses => {
        const results = await toolbox.run(uses.map(use => ({ id: use.id, name: use.name, input: use.input && typeof use.input == "object" ? use.input : {} })));
        return results.map(result => ({ type: "tool_result", tool_use_id: result.id, content: result.content, ...(result.isError ? { is_error: true } : {}) }));
      },
    };
  },

  /**
   * The request's MCP servers as tools any API can offer: { tools: [{ name,
   * description, schema }], run(calls) }. run takes [{ id, name, input }]
   * (input null: the model's arguments weren't valid JSON) and answers each
   * in order with { id, content, isError }.
   * A tool runs without asking only when Claude Code would allow it
   * (a read-only server or tool); any other asks the run's guard, and is
   * refused when the run has none. The guard itself isn't offered.
   */
  async _toolbox(servers, signal, valid = TOOL_NAME) {
    const { config, allowed, permissionTool } = lazy.WhimsyAIClaudeCode._mcpConfig(servers);
    const guardName = permissionTool ? permissionTool.slice("mcp__".length, -"__confirm".length) : null;
    const guard = guardName ? config.mcpServers[guardName] : null;
    const clean = value => String(value ?? "").replace(/[^A-Za-z0-9_-]/g, "_");
    const keep = new Set(servers.filter(s => s?.keepTools && s.url).map(s => String(s.url)));
    // Every server is asked at once; the tools stay in the servers' order.
    const listings = await Promise.all(Object.entries(config.mcpServers).map(async ([name, entry]) => {
      if (name == guardName || entry.type != "http") {
        return [];
      }
      const key = keep.has(entry.url) ? JSON.stringify([entry.url, entry.headers ?? null]) : null;
      const held = { session: null };
      let tools = key && keptTools(key);
      const lists = toolLists;
      if (!tools) {
        try {
          const listed = await lazy.WhimsyMCPClient.connect(entry.url, { headers: entry.headers ?? {}, signal });
          tools = listed.tools;
          held.session = listed.session;
          key && keepTools(lists, key, tools);
        } catch (e) {
          if (signal?.aborted) {
            throw new WhimsyAIError("aborted");
          }
          console.warn(`Whimsy AI: couldn't list the tools of ${name}`, e);
          return [];
        }
      }
      return tools.map(tool => {
        const full = `mcp__${name}__${clean(tool.name)}`;
        return { server: entry, held, key, tool: tool.name, full, allowed: allowed.includes(`mcp__${name}`) || allowed.includes(full), description: String(tool.description ?? ""), schema: tool.inputSchema };
      });
    }));
    const found = listings.flat();
    // The model sees a tool's own name unless two servers share it.
    const count = new Map();
    for (const item of found) {
      count.set(item.tool, (count.get(item.tool) ?? 0) + 1);
    }
    const byName = new Map();
    for (const item of found) {
      let name = count.get(item.tool) == 1 && valid.test(item.tool) ? item.tool : item.full.slice("mcp__".length, "mcp__".length + 64);
      if (!valid.test(name)) {
        name = `_${name}`.slice(0, 64);
      }
      while (byName.has(name)) {
        name = name.slice(0, 63) + "_";
      }
      byName.set(name, item);
    }
    const guardHeld = { session: null };
    const ask = async (item, input) => {
      if (!guard) {
        return false;
      }
      const said = await lazy.WhimsyMCPClient.callTool(guard.url, "confirm", { tool_name: item.full, input }, { headers: guard.headers ?? {}, signal, held: guardHeld });
      try {
        return JSON.parse(said)?.behavior == "allow";
      } catch {
        return false;
      }
    };
    return {
      tools: [...byName].map(([name, item]) => ({
        name,
        description: item.description.slice(0, 10000),
        schema: item.schema && typeof item.schema == "object" && item.schema.type == "object" ? item.schema : { type: "object", properties: {} },
      })),
      run: async calls => {
        const results = [];
        for (const call of calls) {
          const item = byName.get(call.name);
          let content;
          let isError = false;
          try {
            if (!item) {
              throw new Error(`There is no tool named ${call.name}.`);
            }
            if (!call.input || typeof call.input != "object" || Array.isArray(call.input)) {
              throw new Error("The arguments weren't a JSON object, so the tool didn't run.");
            }
            if (!item.allowed && !(await ask(item, call.input))) {
              throw new Error("The person didn't allow this. Don't try it another way; say what you would have done.");
            }
            content = await lazy.WhimsyMCPClient.callTool(item.server.url, item.tool, call.input, { headers: item.server.headers ?? {}, signal, held: item.held });
          } catch (e) {
            // A server that failed is listed again next time. A tool's own error, or the person's no, says nothing about the list.
            if (item?.key && e?.name == "WhimsyMCPError" && e.code != "tool-failed") {
              toolLists.delete(item.key);
            }
            if (signal?.aborted) {
              throw new WhimsyAIError("aborted");
            }
            content = String(e?.message || e || "The tool failed.");
            isError = true;
          }
          results.push({ id: call.id, content: String(content ?? "") || "(no output)", isError });
        }
        return results;
      },
    };
  },

  get _keyPath() {
    return PathUtils.join(PathUtils.profileDir, KEY_FILE);
  },

  async _readKeys() {
    try {
      const saved = await IOUtils.readJSON(this._keyPath);
      return saved && typeof saved == "object" ? saved : {};
    } catch {
      return {};
    }
  },

  async hasKey(provider) {
    return !!(await this._readKeys())[provider];
  },

  async getKey(provider) {
    const saved = (await this._readKeys())[provider];
    if (!saved) {
      return "";
    }
    try {
      return await lazy.OSKeyStore.decrypt(saved);
    } catch (error) {
      console.error(`Whimsy AI: couldn't decrypt the ${provider} API key`, error);
      return "";
    }
  },

  // Saves (or, with an empty key, forgets) one provider's API key; the
  // others' stay as they are.
  async setKey(provider, key) {
    if (!KEY_PROVIDERS.includes(provider)) {
      throw new Error(`No API key for ${provider}`);
    }
    const value = String(key ?? "").trim();
    const saved = await this._readKeys();
    this.clearUsage(provider, "key");
    if (value) {
      // Creates the Keychain secret on first use; no prompt (reauth = false).
      await lazy.OSKeyStore.ensureLoggedIn(false);
      saved[provider] = await lazy.OSKeyStore.encrypt(value);
    } else {
      delete saved[provider];
    }
    if (!Object.keys(saved).length) {
      await IOUtils.remove(this._keyPath, { ignoreAbsent: true });
      return;
    }
    await writeOwnerOnlyJSON(this._keyPath, saved);
  },

  hasClaudeKey() {
    return this.hasKey("claude");
  },

  getClaudeKey() {
    return this.getKey("claude");
  },

  setClaudeKey(key) {
    return this.setKey("claude", key);
  },

  // ---- OpenAI (API key; the Responses API) ----

  // W31: request.tools reach OpenAI as function tools, run by the same
  // bounded loop and permission rules as the Claude API path (_toolbox).
  async *_openaiStream({ messages, system, maxTokens, signal, thinking, model: chosen, tools: servers = [] }) {
    const key = await this.getKey("openai");
    if (!key) {
      throw new WhimsyAIError("no-key");
    }
    const model = chosen || Services.prefs.getStringPref(OPENAI_MODEL_PREF, "");
    if (!model) {
      throw new WhimsyAIError("no-model");
    }
    const body = {
      model,
      input: openaiInput(messages),
      max_output_tokens: Math.max(2048, maxTokens * 2),
      // Nothing is kept on OpenAI's side.
      store: false,
      stream: true,
    };
    if (system) {
      body.instructions = system;
    }
    if (this.capabilities("openai", model).thinking) {
      body.reasoning = { effort: OPENAI_EFFORT[thinking] ?? "low", summary: "auto" };
    }
    const toolbox = servers?.length ? await this._toolbox(servers, signal) : null;
    if (toolbox?.tools.length) {
      body.tools = toolbox.tools.map(tool => ({ type: "function", name: tool.name, description: tool.description, parameters: tool.schema, strict: false }));
      if (typeof body.input == "string") {
        body.input = [{ role: "user", content: body.input }];
      }
      // Nothing is stored, so a tool round sends the reasoning back itself.
      if (body.reasoning) {
        body.include = ["reasoning.encrypted_content"];
      }
    }
    const turn = { wrote: false };
    for (let round = 0; ; round++) {
      const response = await this._post(`${ENDPOINTS.openai}/responses`, { authorization: `Bearer ${key}` }, body, signal);
      this.observeUsage("openai", response.headers);
      if (!response.ok) {
        throw await this._httpError("openai", response);
      }
      const out = { output: null };
      if (!isStream(response)) {
        out.output = (await response.json())?.output ?? [];
        yield* roundText([{ type: "text", delta: responsesText(out.output) }], turn);
      } else {
        try {
          yield* roundText(responsesEvents(response.body, null, out), turn);
        } catch (failure) {
          throw this._withReportedReset(failure, "openai", response.headers);
        }
      }
      const output = Array.isArray(out.output) ? out.output : [];
      const calls = output.filter(item => item?.type == "function_call");
      if (!calls.length || !body.tools || round >= TOOL_TURNS) {
        return;
      }
      body.input.push(...output);
      const results = await toolbox.run(calls.map(call => ({ id: call.call_id, name: call.name, input: toolInput(call.arguments) })));
      body.input.push(...results.map(result => ({ type: "function_call_output", call_id: result.id, output: result.content })));
    }
  },

  // ---- Gemini (API key; the Generative Language API) ----

  // W31: request.tools reach Gemini as function declarations, run by the
  // same bounded loop and permission rules as the Claude API path.
  async *_geminiStream({ messages, system, maxTokens, signal, thinking, model: chosen, tools: servers = [] }) {
    const key = await this.getKey("gemini");
    if (!key) {
      throw new WhimsyAIError("no-key");
    }
    const model = chosen || Services.prefs.getStringPref(GEMINI_MODEL_PREF, "");
    if (!model) {
      throw new WhimsyAIError("no-model");
    }
    const body = {
      contents: messages.map(m => ({
        role: m.role == "assistant" ? "model" : "user",
        parts: partsOf(m.content).map(part =>
          part.type == "image" ? { inlineData: { mimeType: part.mediaType, data: part.data } } : { text: part.text }
        ),
      })),
      generationConfig: { maxOutputTokens: Math.max(2048, maxTokens * 2) },
    };
    if (this.capabilities("gemini", model).thinking) {
      body.generationConfig.thinkingConfig = { thinkingBudget: GEMINI_BUDGET[thinking] ?? GEMINI_BUDGET.light, includeThoughts: true };
    }
    if (system) {
      body.systemInstruction = { parts: [{ text: system }] };
    }
    const toolbox = servers?.length ? await this._toolbox(servers, signal, GEMINI_TOOL_NAME) : null;
    if (toolbox?.tools.length) {
      body.tools = [{ functionDeclarations: toolbox.tools.map(tool => ({ name: tool.name, description: tool.description, parametersJsonSchema: tool.schema })) }];
    }
    // The key goes in a header, never the address (logs, history).
    const url = `${ENDPOINTS.gemini}/models/${encodeURIComponent(model.replace(/^models\//, ""))}:streamGenerateContent?alt=sse`;
    const turn = { wrote: false };
    for (let round = 0; ; round++) {
      const response = await this._post(url, { "x-goog-api-key": key }, body, signal);
      this.observeUsage("gemini", response.headers);
      if (!response.ok) {
        throw await this._httpError("gemini", response);
      }
      const out = { parts: [], malformed: false };
      yield* roundText(this._geminiTurn(response, out), turn);
      const calls = out.parts.filter(part => part.functionCall);
      if (!calls.length || !body.tools || round >= TOOL_TURNS) {
        // A call Gemini couldn't form ends the answer; with nothing said,
        // that's a failed answer, not an empty one.
        if (out.malformed && !turn.wrote) {
          throw new WhimsyAIError("bad-response", "Gemini's tool call was malformed");
        }
        return;
      }
      body.contents.push({ role: "model", parts: out.parts });
      const results = await toolbox.run(calls.map(({ functionCall: call }) => ({ id: call.id, name: call.name, input: toolInput(call.args) })));
      body.contents.push({
        role: "user",
        parts: results.map((result, i) => ({
          functionResponse: {
            ...(calls[i].functionCall.id ? { id: calls[i].functionCall.id } : {}),
            name: String(calls[i].functionCall.name ?? ""),
            response: result.isError ? { error: result.content } : { result: result.content },
          },
        })),
      });
    }
  },

  // One generateContent answer as AIEvents; out gets its parts (sent back,
  // thought signatures included, after a tool round).
  async *_geminiTurn(response, out) {
    const chunks = isStream(response) ? lazy.sseJSON(response.body) : oneChunk(response);
    for await (const { json } of chunks) {
      if (json.error) {
        throw await this._httpError("gemini", {
          status: json.error.code ?? (json.error.status == "RESOURCE_EXHAUSTED" ? 429 : json.error.status == "UNAVAILABLE" ? 503 : 400),
          headers: response.headers, json: async () => json,
        });
      }
      if (json.promptFeedback?.blockReason) {
        throw new WhimsyAIError("refused");
      }
      const candidate = json.candidates?.[0];
      if (!candidate) {
        continue;
      }
      if (candidate.finishReason == "SAFETY") {
        throw new WhimsyAIError("refused");
      }
      if (/MALFORMED_FUNCTION_CALL/.test(candidate.finishReason ?? "")) {
        out.malformed = true;
      }
      for (const part of candidate.content?.parts || []) {
        if (part && typeof part == "object") {
          out.parts.push(part);
        }
        if (part?.thought && part.text) {
          yield { type: "thinking", text: part.text };
        } else if (part?.text) {
          yield { type: "text", delta: part.text };
        }
      }
    }
  },

  // A JSON POST that never carries cookies; a failed connection is
  // "network" (an abort passes through).
  async _post(url, headers, body, signal) {
    try {
      return await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json", ...headers },
        body: JSON.stringify(body),
        credentials: "omit",
        signal,
      });
    } catch (error) {
      if (signal.aborted) {
        throw error;
      }
      throw new WhimsyAIError("network");
    }
  },

  // Stream failures share the response's reset headers with HTTP failures.
  _withReportedReset(failure, provider, headers) {
    if (!["plan-limit", "rate-limited", "daily-quota"].includes(failure.code)) { return failure; }
    const resets = parseUsageHeaders(provider, headers).filter(limit => limit.usedPercent >= 100 && limit.resetAt).map(limit => limit.resetAt);
    failure.until ??= resets.length ? Math.max(...resets) : (failure.code == "daily-quota" ? null : retryAt(headers));
    failure.until ??= parseResetTime(failure.detail ?? failure.message);
    return failure;
  },

  // A failed HTTP answer as a WhimsyAIError, with the provider's own words
  // (detail) and, for a limit, when it resets (until).
  async _httpError(provider, response) {
    let data = null;
    try {
      data = await response.json();
    } catch {}
    const status = response.status;
    let code;
    if (status == 401 || status == 403) {
      code = "bad-key";
    } else if (status == 400) {
      code = provider == "claude" && /credit balance is too low/i.test(JSON.stringify(data ?? "")) ? "credit-used-up" : provider == "gemini" && /API_KEY_INVALID/.test(JSON.stringify(data?.error ?? "")) ? "bad-key" : "failed";
    } else if (status == 404) {
      code = "no-model";
    } else if (status == 429) {
      const said = JSON.stringify(data ?? "");
      code = provider == "gemini" && /RESOURCE_EXHAUSTED/.test(said) && /per.?day|daily|PerDay/i.test(said)
        ? "daily-quota" : /insufficient_quota|credit balance/i.test(said) ? "plan-limit" : "rate-limited";
    } else if (status >= 500) {
      code = "unavailable";
    } else {
      code = "failed";
    }
    const detail = typeof data?.error == "string" ? data.error : String(data?.error?.message ?? "");
    const failure = new WhimsyAIError(code, detail || `${provider} ${status}`);
    failure.detail = detail;
    failure.provider = provider;
    // A RetryInfo delay is a retry hint, not a daily quota's reset time.
    const retry = data?.error?.details?.find(item => /RetryInfo$/.test(item?.["@type"] ?? ""))?.retryDelay;
    const delay = typeof retry == "string" && /^(\d+(?:\.\d+)?)s$/.test(retry) ? Number(retry.slice(0, -1)) : null;
    const limits = parseUsageHeaders(provider, response.headers);
    const exhausted = limits.filter(limit => limit.usedPercent >= 100 && limit.resetAt).map(limit => limit.resetAt);
    const until = exhausted.length ? Math.max(...exhausted) : (code == "daily-quota" ? parseResetTime(detail) : retryAt(response.headers) ?? (delay != null ? Date.now() + delay * 1000 : parseResetTime(detail)));
    if (until && ["plan-limit", "rate-limited", "daily-quota"].includes(code)) {
      failure.until = until;
    }
    return failure;
  },

  // The models a key can use, for the Settings picker.
  async listModels(provider) {
    if (COMPATIBLE_PROVIDERS.includes(provider)) {
      if (provider == "openrouter") {
        await this._checkOpenRouterKey();
      }
      return this._compatibleList(provider);
    }
    const key = await this.getKey(provider);
    if (!key) {
      throw new WhimsyAIError("no-key");
    }
    const [url, headers] = {
      claude: [`${ENDPOINTS.claude}/models?limit=100`, { "x-api-key": key, "anthropic-version": "2023-06-01" }],
      openai: [`${ENDPOINTS.openai}/models`, { authorization: `Bearer ${key}` }],
      gemini: [`${ENDPOINTS.gemini}/models?pageSize=1000`, { "x-goog-api-key": key }],
    }[provider];
    let response;
    try {
      response = await fetch(url, { headers, credentials: "omit" });
    } catch {
      throw new WhimsyAIError("network");
    }
    if (response.status == 401 || response.status == 403 || response.status == 400) {
      throw new WhimsyAIError("bad-key");
    }
    if (!response.ok) {
      throw new WhimsyAIError("failed", `${provider} models ${response.status}`);
    }
    const data = await response.json();
    const text = id => !!id && !NOT_TEXT_MODEL.test(id);
    if (provider == "claude") {
      // Newest first already.
      return (data.data || []).map(m => m.id).filter(text);
    }
    if (provider == "openai") {
      // Newest first, so the first one (the default) is the latest model.
      return (data.data || [])
        .map((m, i) => ({ id: m.id, created: Number(m.created) || 0, i }))
        .sort((a, b) => b.created - a.created || a.i - b.i)
        .map(m => m.id)
        .filter(text);
    }
    return (data.models || [])
      .filter(m => (m.supportedGenerationMethods || []).includes("generateContent"))
      .map(m => String(m.name || "").replace(/^models\//, ""))
      .filter(text);
  },

  // ---- Ollama ----

  get ollamaEndpoint() {
    return (Services.prefs.getStringPref(OLLAMA_ENDPOINT_PREF, "") || "http://127.0.0.1:11434").replace(/\/+$/, "");
  },

  // W31: request.tools reach Ollama as function tools, run by the same
  // bounded loop and permission rules as the Claude API path. A model that
  // can't call tools (Ollama refuses it by name, "does not support tools")
  // is asked once more without them, as before tools were sent, so chat
  // with connectors on still works on it.
  async *_ollamaStream({ messages, system, signal, thinking, model: chosen, tools: servers = [] }) {
    const model = chosen || Services.prefs.getStringPref(OLLAMA_MODEL_PREF, "");
    if (!model) {
      throw new WhimsyAIError("no-model");
    }
    const chat = [];
    if (system) {
      chat.push({ role: "system", content: system });
    }
    for (const m of messages) {
      const parts = partsOf(m.content);
      const message = { role: m.role, content: parts.filter(p => p.type == "text").map(p => p.text).join("\n") };
      const images = parts.filter(p => p.type == "image").map(p => p.data);
      if (images.length) {
        message.images = images;
      }
      chat.push(message);
    }
    const body = { model, messages: chat, stream: true };
    if (this.capabilities("ollama", model).thinking) {
      body.think = OLLAMA_THINK[thinking] ?? false;
    }
    const toolbox = servers?.length ? await this._toolbox(servers, signal) : null;
    if (toolbox?.tools.length) {
      body.tools = toolbox.tools.map(tool => ({ type: "function", function: { name: tool.name, description: tool.description, parameters: tool.schema } }));
    }
    const turn = { wrote: false };
    for (let round = 0; ; round++) {
      let response;
      try {
        response = await fetch(`${this.ollamaEndpoint}/api/chat`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
          credentials: "omit",
          signal,
        });
      } catch (error) {
        if (signal.aborted) {
          throw error;
        }
        throw new WhimsyAIError("unavailable");
      }
      if (!response.ok) {
        if (response.status == 400 && body.tools && !round) {
          let said = "";
          try {
            said = String((await response.clone().json())?.error ?? "");
          } catch {}
          if (/does not support tools/i.test(said)) {
            delete body.tools;
            round--;
            continue;
          }
        }
        throw await this._httpError("ollama", response);
      }
      const out = { content: "", calls: [] };
      yield* roundText(this._ollamaTurn(response, out), turn);
      if (!out.calls.length || !body.tools || round >= TOOL_TURNS) {
        return;
      }
      chat.push({ role: "assistant", content: out.content, tool_calls: out.calls });
      const results = await toolbox.run(out.calls.map((call, i) => ({ id: call.id ?? i, name: call.function?.name, input: toolInput(call.function?.arguments) })));
      chat.push(
        ...results.map((result, i) => ({
          role: "tool",
          content: result.content,
          tool_name: String(out.calls[i].function?.name ?? ""),
          ...(out.calls[i].id ? { tool_call_id: out.calls[i].id } : {}),
        }))
      );
    }
  },

  // One /api/chat answer as AIEvents; out gets its words and tool calls.
  async *_ollamaTurn(response, out) {
    const lines = isStream(response) ? lazy.ndjson(response.body) : oneObject(response);
    for await (const line of lines) {
      if (line.error) {
        throw streamError("", String(line.error));
      }
      if (line.message?.thinking) {
        yield { type: "thinking", text: line.message.thinking };
      }
      if (line.message?.content) {
        out.content += line.message.content;
        yield { type: "text", delta: line.message.content };
      }
      if (Array.isArray(line.message?.tool_calls)) {
        out.calls.push(...line.message.tool_calls.filter(call => call && typeof call == "object"));
      }
      if (line.done) {
        return;
      }
    }
  },

  // The models the local Ollama server has, for the Settings picker.
  // Settings' Ollama sheet: each installed model with its size and, when
  // Ollama's model details say, whether it reads images or thinks.
  async ollamaModelDetails(endpoint = this.ollamaEndpoint) {
    const base = String(endpoint || "").replace(/\/+$/, "");
    const response = await fetch(`${base}/api/tags`, { credentials: "omit" });
    if (!response.ok) {
      throw new WhimsyAIError("unavailable");
    }
    const data = await response.json();
    const models = (data.models || []).filter(m => m?.name);
    return Promise.all(
      models.map(async m => {
        let caps = null;
        try {
          const show = await fetch(`${base}/api/show`, { method: "POST", credentials: "omit", body: JSON.stringify({ model: m.name }) });
          const list = show.ok ? (await show.json())?.capabilities : null;
          if (Array.isArray(list)) {
            caps = { images: list.includes("vision"), thinking: list.includes("thinking") };
          }
        } catch {}
        return { name: m.name, size: Number(m.size) || 0, caps };
      })
    );
  },

  async ollamaModels() {
    const response = await fetch(`${this.ollamaEndpoint}/api/tags`, { credentials: "omit" });
    if (!response.ok) {
      throw new WhimsyAIError("unavailable");
    }
    const data = await response.json();
    return (data.models || []).map(m => m.name).filter(Boolean);
  },

  // ---- OpenAI-compatible servers: LM Studio, OpenRouter, custom (W32 ask-4) ----

  get lmstudioEndpoint() {
    return (Services.prefs.getStringPref(LMSTUDIO_ENDPOINT_PREF, "") || DEFAULT_LMSTUDIO_ENDPOINT).replace(/\/+$/, "");
  },

  get customEndpoint() {
    return Services.prefs.getStringPref(CUSTOM_ENDPOINT_PREF, "").replace(/\/+$/, "");
  },

  // The API address a compatible provider uses with this key, checked again
  // on every use (a pref edited by hand gets no further than Settings would
  // let it).
  _compatibleBase(provider, key = "") {
    if (provider == "openrouter") {
      return ENDPOINTS.openrouter;
    }
    const address = provider == "lmstudio" ? this.lmstudioEndpoint : this.customEndpoint;
    if (!address) {
      throw new WhimsyAIError("no-model");
    }
    return this.checkEndpoint(provider, address, { key: !!key });
  },

  async _compatibleKey(provider) {
    if (!KEY_PROVIDERS.includes(provider)) {
      return "";
    }
    const key = await this.getKey(provider);
    if (provider == "openrouter" && !key) {
      throw new WhimsyAIError("no-key");
    }
    return key;
  },

  // OpenRouter lists its models to anyone, so a key is checked on its own.
  async _checkOpenRouterKey() {
    const key = await this._compatibleKey("openrouter");
    let response;
    try {
      response = await fetch(`${ENDPOINTS.openrouter}/key`, { headers: { authorization: `Bearer ${key}` }, credentials: "omit", redirect: "error" });
    } catch {
      throw new WhimsyAIError("network");
    }
    if (response.status == 401 || response.status == 403) {
      throw new WhimsyAIError("bad-key");
    }
    if (!response.ok) {
      throw new WhimsyAIError("failed", `openrouter key ${response.status}`);
    }
  },

  async _compatibleList(provider) {
    const key = await this._compatibleKey(provider);
    return this._fetchCompatibleModels(provider, this._compatibleBase(provider, key), key);
  },

  /**
   * GET <base>/models. The answer is untrusted: only string ids are kept,
   * stripped of control and direction characters, at most MAX_MODEL_ID
   * long, without duplicates or models that don't write text, and at most
   * MAX_LISTED_MODELS of them. OpenRouter's entries also say whether a
   * model reads images, calls tools, or reasons (for capabilities()).
   */
  async _fetchCompatibleModels(provider, base, key = "") {
    let response;
    try {
      response = await fetch(`${base}/models`, { headers: key ? { authorization: `Bearer ${key}` } : {}, credentials: "omit", redirect: "error" });
    } catch {
      throw new WhimsyAIError(provider == "openrouter" ? "network" : "unavailable");
    }
    if (response.status == 401 || response.status == 403) {
      throw new WhimsyAIError("bad-key");
    }
    if (!response.ok) {
      throw new WhimsyAIError("unavailable", `${provider} models ${response.status}`);
    }
    let data;
    try {
      const text = await response.text();
      if (text.length > MAX_MODEL_LIST_CHARS) {
        throw new Error("too long");
      }
      data = JSON.parse(text);
    } catch {
      throw new WhimsyAIError("bad-response", `${provider} models`);
    }
    const list = Array.isArray(data?.data) ? data.data : [];
    const models = [];
    const seen = new Set();
    const details = new Map();
    for (const item of list) {
      const id = cleanModelId(item?.id);
      if (!id || seen.has(id) || NOT_TEXT_MODEL.test(id) || /embed/i.test(String(item?.type ?? ""))) {
        continue;
      }
      seen.add(id);
      models.push(id);
      if (provider == "openrouter") {
        const inputs = Array.isArray(item.architecture?.input_modalities) ? item.architecture.input_modalities : [];
        const params = Array.isArray(item.supported_parameters) ? item.supported_parameters : [];
        details.set(`${provider}:${id.toLowerCase()}`, { images: inputs.includes("image"), tools: params.includes("tools"), thinking: params.includes("reasoning") });
      }
      if (models.length >= MAX_LISTED_MODELS) {
        break;
      }
    }
    if (provider == "openrouter") {
      this._forgetDetails(provider);
      for (const [name, can] of details) {
        this._compatibleDetails.set(name, can);
      }
    }
    return models;
  },

  _forgetDetails(provider) {
    for (const name of [...this._compatibleDetails.keys()]) {
      if (name.startsWith(`${provider}:`)) {
        this._compatibleDetails.delete(name);
      }
    }
  },

  // POST <base>/chat/completions, streamed. Tools are offered only to a
  // model OpenRouter says can call them, through the same bounded loop and
  // permission rules as the other APIs. Requests never carry cookies and
  // never follow a redirect (so a local server can't send them elsewhere).
  async *_compatibleStream(provider, { messages, system, signal, thinking, model: chosen, tools: servers = [] }) {
    const model = chosen || this.modelOf(provider);
    if (!model) {
      throw new WhimsyAIError("no-model");
    }
    const key = await this._compatibleKey(provider);
    let base;
    try {
      base = this._compatibleBase(provider, key);
    } catch (error) {
      throw error?.code == "no-model" ? error : new WhimsyAIError("unavailable");
    }
    const can = this.capabilities(provider, model);
    const chat = system ? [{ role: "system", content: system }] : [];
    chat.push(...messages.map(m => chatMessage(m, can.images)));
    const body = { model, messages: chat, stream: true };
    if (provider == "openrouter" && can.thinking) {
      body.reasoning = { effort: OPENAI_EFFORT[thinking] ?? "low" };
    }
    const toolbox = can.tools && servers?.length ? await this._toolbox(servers, signal) : null;
    if (toolbox?.tools.length) {
      body.tools = toolbox.tools.map(tool => ({ type: "function", function: { name: tool.name, description: tool.description, parameters: tool.schema } }));
    }
    const headers = { "content-type": "application/json", ...(key ? { authorization: `Bearer ${key}` } : {}) };
    const turn = { wrote: false };
    for (let round = 0; ; round++) {
      let response;
      try {
        response = await fetch(`${base}/chat/completions`, { method: "POST", headers, body: JSON.stringify(body), credentials: "omit", redirect: "error", signal });
      } catch (error) {
        if (signal?.aborted) {
          throw error;
        }
        throw new WhimsyAIError(provider == "lmstudio" ? "unavailable" : "network");
      }
      if (!response.ok) {
        throw await this._httpError(provider, response);
      }
      const out = { content: "", calls: [] };
      yield* roundText(this._compatibleTurn(response, out), turn);
      if (!out.calls.length || !body.tools || round >= TOOL_TURNS) {
        return;
      }
      chat.push({
        role: "assistant",
        content: out.content || null,
        tool_calls: out.calls.map(call => ({ id: call.id, type: "function", function: { name: call.name, arguments: call.arguments } })),
      });
      const results = await toolbox.run(out.calls.map(call => ({ id: call.id, name: call.name, input: toolInput(call.arguments) })));
      chat.push(...results.map(result => ({ role: "tool", tool_call_id: String(result.id), content: result.content })));
    }
  },

  // One Chat Completions answer (streamed or whole) as AIEvents; out gets
  // its words and tool calls (pieced together from their deltas).
  async *_compatibleTurn(response, out) {
    const calls = new Map();
    const chunks = isStream(response) ? lazy.sseJSON(response.body) : oneChunk(response);
    for await (const { json } of chunks) {
      if (json?.error) {
        throw streamError(String(json.error?.type ?? json.error?.code ?? ""), String(json.error?.message ?? json.error));
      }
      const choice = Array.isArray(json?.choices) ? json.choices[0] : null;
      if (!choice || typeof choice != "object") {
        continue;
      }
      const delta = choice.delta ?? choice.message ?? {};
      if (typeof delta.refusal == "string" && delta.refusal) {
        throw new WhimsyAIError("refused");
      }
      const reasoning = delta.reasoning ?? delta.reasoning_content;
      if (typeof reasoning == "string" && reasoning) {
        yield { type: "thinking", text: reasoning };
      }
      if (typeof delta.content == "string" && delta.content) {
        out.content += delta.content;
        yield { type: "text", delta: delta.content };
      }
      for (const [i, call] of (Array.isArray(delta.tool_calls) ? delta.tool_calls : []).entries()) {
        if (!call || typeof call != "object") {
          continue;
        }
        const index = Number.isInteger(call.index) ? call.index : i;
        if (!calls.has(index) && calls.size >= MAX_TOOL_CALLS) {
          continue;
        }
        const entry = calls.get(index) ?? { id: "", name: "", arguments: "" };
        if (typeof call.id == "string" && !entry.id) {
          entry.id = call.id.slice(0, 200);
        }
        if (typeof call.function?.name == "string") {
          entry.name = (entry.name + call.function.name).slice(0, 200);
        }
        if (typeof call.function?.arguments == "string" && entry.arguments.length < MAX_TOOL_ARGUMENTS) {
          entry.arguments += call.function.arguments;
        }
        calls.set(index, entry);
      }
      if (choice.finish_reason == "content_filter") {
        throw new WhimsyAIError("refused");
      }
    }
    out.calls = [...calls.values()].filter(call => call.name).map((call, i) => ({ ...call, id: call.id || `call_${i}` }));
  },

  // ---- Apple on-device ----

  get _helperPath() {
    return PathUtils.join(PathUtils.profileDir, "whimsy-ai", `whimsy-fm-${HELPER_VERSION}`);
  },

  // fix7: Settings said the command line tools were missing on a Mac where
  // "xcode-select --install" says they're installed. The old check only
  // looked in the folder xcode-select points at (often an Xcode that was
  // moved, renamed or deleted, while the tools sit in
  // /Library/Developer/CommandLineTools), and any failed build (tools too
  // old to have the FoundationModels SDK, Xcode's license not accepted)
  // was reported as "tools missing" too. Now each developer folder is
  // checked for swiftc and for an SDK with FoundationModels, the build
  // uses the folder that has both, and each failure says what's missing.
  _developerDirCandidates: ["/Library/Developer/CommandLineTools", "/Applications/Xcode.app/Contents/Developer"],

  // Runs a tool (never one that prompts) and returns { exitCode, output }.
  async _run(command, args, options = {}) {
    const proc = await lazy.Subprocess.call({ command, arguments: args, stderr: "stdout", ...options });
    const output = await proc.stdout.readString();
    const { exitCode } = await proc.wait();
    return { exitCode, output };
  },

  // The macOS major version (e.g. 26 for Tahoe), or null off Darwin or if it
  // can't be read. Services.sysinfo's "version" is the Darwin kernel release
  // (uname -r), not the macOS product version the two no longer track with a
  // fixed offset, so this asks sw_vers directly, like _run asks xcode-select.
  // Cached: it can't change while Whimsy runs. Tests override the pref
  // instead of mocking sw_vers, so they don't depend on the host Mac.
  async _macOSVersion() {
    const testVersion = Services.prefs.getIntPref(MACOS_VERSION_OVERRIDE_PREF, 0);
    if (testVersion) {
      return testVersion;
    }
    if (Services.appinfo.OS != "Darwin") {
      return null;
    }
    if (this._macOSVersionCache != null) {
      return this._macOSVersionCache;
    }
    try {
      const { exitCode, output } = await this._run("/usr/bin/sw_vers", ["-productVersion"]);
      const major = exitCode == 0 ? parseInt(output.trim(), 10) : NaN;
      this._macOSVersionCache = Number.isNaN(major) ? null : major;
    } catch (e) {
      console.error("Whimsy AI: reading the macOS version", e);
      this._macOSVersionCache = null;
    }
    return this._macOSVersionCache;
  },

  // The SDK folders a developer folder may have (command line tools, Xcode).
  _sdkPaths(dir) {
    return [
      PathUtils.join(dir, "SDKs", "MacOSX.sdk"),
      PathUtils.join(dir, "Platforms", "MacOSX.platform", "Developer", "SDKs", "MacOSX.sdk"),
    ];
  },

  // W10-07: every macOS SDK in a developer folder, the default first
  // (MacOSX.sdk, the one its compiler came with), then the versioned ones
  // newest first. Software Update can leave several (MacOSX26.5.sdk,
  // MacOSX27.0.sdk...) and move MacOSX.sdk to one the compiler can't read.
  async _allSdks(dir) {
    const sdks = [];
    for (const defaultSdk of this._sdkPaths(dir)) {
      const folder = PathUtils.parent(defaultSdk);
      let names = [];
      try {
        names = (await IOUtils.getChildren(folder)).map(child => PathUtils.filename(child));
      } catch {
        continue;
      }
      const version = name => (name.match(/^MacOSX([\d.]+)\.sdk$/)?.[1] ?? "").split(".").map(Number);
      const versioned = names
        .filter(name => /^MacOSX[\d.]+\.sdk$/.test(name))
        .sort((a, b) => {
          const [va, vb] = [version(a), version(b)];
          for (let i = 0; i < Math.max(va.length, vb.length); i++) {
            if ((va[i] ?? 0) != (vb[i] ?? 0)) {
              return (vb[i] ?? 0) - (va[i] ?? 0);
            }
          }
          return 0;
        });
      for (const name of [...(names.includes("MacOSX.sdk") ? ["MacOSX.sdk"] : []), ...versioned]) {
        sdks.push(PathUtils.join(folder, name));
      }
    }
    return sdks;
  },

  // Finds the tools to build the helper with: { developerDir, sdk } or a
  // WhimsyAIError code: "apple-needs-tools" (no swiftc anywhere) or
  // "apple-tools-outdated" (swiftc, but no SDK with FoundationModels).
  // Never runs xcrun: without the tools it pops up macOS's install dialog.
  async _findToolchain() {
    const found = await this._findToolchains();
    if (typeof found == "string") {
      return found;
    }
    const [{ developerDir, sdk }] = found;
    return { developerDir, sdk };
  },

  // W10-07: every way to build the helper, best first: [{ developerDir,
  // swiftc, sdk }], or the code above. The folder xcode-select picks comes
  // first, then the command line tools, then Xcode; in each, every SDK
  // with FoundationModels. One that fails to build (an SDK newer than its
  // compiler, an Xcode that needs its first launch) falls back to the next.
  async _findToolchains() {
    const dirs = [];
    try {
      const { exitCode, output } = await this._run("/usr/bin/xcode-select", ["-p"]);
      if (exitCode == 0 && output.trim()) {
        dirs.push(output.trim());
      }
    } catch {}
    for (const dir of this._developerDirCandidates) {
      if (!dirs.includes(dir)) {
        dirs.push(dir);
      }
    }
    let hasSwiftc = false;
    const toolchains = [];
    for (const developerDir of dirs) {
      let swiftc = null;
      for (const rel of ["usr/bin/swiftc", "Toolchains/XcodeDefault.xctoolchain/usr/bin/swiftc"]) {
        const candidate = PathUtils.join(developerDir, ...rel.split("/"));
        if (!swiftc && (await IOUtils.exists(candidate))) {
          swiftc = candidate;
        }
      }
      if (!swiftc) {
        continue;
      }
      hasSwiftc = true;
      for (const sdk of await this._allSdks(developerDir)) {
        if (await IOUtils.exists(PathUtils.join(sdk, "System", "Library", "Frameworks", "FoundationModels.framework"))) {
          toolchains.push({ developerDir, swiftc, sdk });
        }
      }
    }
    if (toolchains.length) {
      return toolchains;
    }
    // Settings names the folders searched.
    this.appleDetail = dirs.join(", ");
    return hasSwiftc ? "apple-tools-outdated" : "apple-needs-tools";
  },

  // W10-07: Whimsy's Info.plist has LSFileQuarantineEnabled (as Firefox's
  // does), so every file the browser or a tool it runs writes is flagged
  // com.apple.quarantine, the helper swiftc links included. macOS won't
  // launch an ad-hoc-signed quarantined executable: it hangs at dyld start
  // (or is killed), so Set Up never finished even though the tools were
  // there. The helper is our own build, so drop the flag before it runs.
  async _unquarantine(path) {
    if (Services.appinfo.OS != "Darwin") {
      return;
    }
    try {
      if (await IOUtils.hasMacXAttr(path, "com.apple.quarantine")) {
        await IOUtils.delMacXAttr(path, "com.apple.quarantine");
      }
    } catch (e) {
      console.error("Whimsy AI: couldn't clear the helper's quarantine flag", e);
    }
  },

  // W10-07: the compiler's own words, for Settings: its first error line
  // (or last line), without the source path.
  _buildDetail(output) {
    const lines = (output ?? "").split("\n").map(line => line.trim()).filter(Boolean);
    const line = lines.find(l => /\berror:/i.test(l)) ?? lines.at(-1) ?? "";
    return line.replace(/^\S*WhimsyFM\.swift:\d+:\d+:\s*/, "").slice(0, 300);
  },

  // What a failed swiftc build means, from its output.
  _buildFailure(output) {
    if (/license/i.test(output)) {
      return "apple-needs-license";
    }
    if (/SDK is not supported by the compiler|select a toolchain which matches the SDK|compiled with a newer version of the compiler|module compiled with Swift [\d.]+ cannot be imported/i.test(output)) {
      return "apple-tools-mismatch";
    }
    if (/no such module ['"]FoundationModels['"]|cannot find ['"]SystemLanguageModel['"]|cannot find ['"]LanguageModelSession['"]/i.test(output)) {
      return "apple-tools-outdated";
    }
    if (/active developer path.*does not exist|unable to find utility ['"]swiftc['"]/i.test(output)) {
      return "apple-tools-path-invalid";
    }
    return "apple-build-failed";
  },

  // Builds the helper once (swiftc from the command line tools or Xcode),
  // then reuses it. W10-07: tries each toolchain in turn (swiftc itself,
  // not the xcrun shim, with its own module cache), and when none builds,
  // keeps what the compiler said (appleDetail) so Settings can show it
  // instead of advice that doesn't apply.
  _ensureHelper() {
    if (Services.appinfo.OS != "Darwin") {
      return Promise.reject(new WhimsyAIError("unavailable"));
    }
    this._helperPromise ??= (async () => {
      const path = this._helperPath;
      if (await IOUtils.exists(path)) {
        await this._unquarantine(path);
        return path;
      }
      const version = await this._macOSVersion();
      if (version != null && version < MIN_MACOS_VERSION) {
        throw new WhimsyAIError("apple-unavailable-os");
      }
      this.appleDetail = "";
      const toolchains = await this._findToolchains();
      if (typeof toolchains == "string") {
        throw new WhimsyAIError(toolchains);
      }
      const dir = PathUtils.parent(path);
      await IOUtils.makeDirectory(dir, { ignoreExisting: true });
      // Older helpers (blocked by quarantine) are never used again.
      for (const child of await IOUtils.getChildren(dir).catch(() => [])) {
        if (/\/whimsy-fm-\d+$/.test(child) && child != path) {
          await IOUtils.remove(child).catch(() => {});
        }
      }
      const source = PathUtils.join(dir, "WhimsyFM.swift");
      await IOUtils.writeUTF8(source, HELPER_SOURCE);
      const failures = [];
      for (const toolchain of toolchains.slice(0, MAX_BUILD_ATTEMPTS)) {
        let result;
        try {
          result = await this._run(
            toolchain.swiftc,
            [
              "-O",
              "-parse-as-library",
              "-sdk",
              toolchain.sdk,
              "-module-cache-path",
              PathUtils.join(dir, "ModuleCache"),
              "-o",
              path,
              source,
            ],
            { environment: { DEVELOPER_DIR: toolchain.developerDir, SDKROOT: toolchain.sdk }, environmentAppend: true }
          );
        } catch (e) {
          result = { exitCode: -1, output: String(e?.message ?? e) };
        }
        if (result.exitCode == 0 && (await IOUtils.exists(path))) {
          await this._unquarantine(path);
          return path;
        }
        console.error("Whimsy AI: building the on-device helper failed", toolchain, result.output);
        failures.push({ code: this._buildFailure(result.output), detail: this._buildDetail(result.output) });
      }
      // The most telling failure: a specific cause over "build failed".
      const failure = failures.find(f => f.code != "apple-build-failed") ?? failures[0];
      this.appleDetail = failure?.detail ?? "";
      throw new WhimsyAIError(failure?.code ?? "apple-build-failed", this.appleDetail || undefined);
    })();
    // A failed build may succeed later (tools installed), so don't cache it.
    this._helperPromise.catch(() => (this._helperPromise = null));
    return this._helperPromise;
  },

  // "available", or why not: "unavailable", "apple-needs-tools",
  // "apple-tools-outdated", "apple-needs-license", "apple-build-failed",
  // "apple-helper-blocked", "apple-helper-crashed", "apple-unavailable-os",
  // "apple-intelligence-off", "apple-not-ready", or (with build: false,
  // before the helper exists) "not-set-up".
  // appleDetail says more (folders searched, compiler error).
  async appleStatus({ build = true } = {}) {
    this._appleReady = null;
    this.appleDetail = "";
    if (!build && !(await IOUtils.exists(this._helperPath))) {
      if (Services.appinfo.OS != "Darwin") {
        return "unavailable";
      }
      // W13-B11: below macOS 26 this never has a helper to find, so say
      // why up front instead of waiting for a Set Up click to fail.
      const version = await this._macOSVersion();
      if (version != null && version < MIN_MACOS_VERSION) {
        return "apple-unavailable-os";
      }
      return "not-set-up";
    }
    let path;
    try {
      path = await this._ensureHelper();
    } catch (error) {
      return error.code || "unavailable";
    }
    try {
      const proc = await lazy.Subprocess.call({ command: path, arguments: ["--check"], stderr: "stdout" });
      let timer;
      const timedOut = new Promise(resolve => {
        timer = setTimeout(() => resolve(null), this._helperCheckTimeoutMs);
      });
      const output = await Promise.race([proc.stdout.readString(), timedOut]);
      clearTimeout(timer);
      if (output === null) {
        // macOS is holding the helper at launch (quarantine, Gatekeeper).
        proc.kill();
        console.error("Whimsy AI: the on-device helper didn't start", path);
        return "apple-helper-blocked";
      }
      // F22: a helper that has answered but doesn't exit (the Swift runtime
      // can stay up after main returns) must not leave Set Up on
      // "Checking…": its answer counts, and it's stopped.
      let waitTimer;
      const exited = await Promise.race([
        proc.wait(),
        new Promise(resolve => {
          waitTimer = setTimeout(() => resolve(null), this._helperCheckTimeoutMs);
        }),
      ]);
      clearTimeout(waitTimer);
      if (!exited) {
        proc.kill();
      }
      const exitCode = exited?.exitCode ?? 0;
      if (!output.trim() && exitCode < 0) {
        // Negative exitCode means a signal (Subprocess reports it as
        // -signalNumber). SIGKILL (-9) with no output is macOS (or our own
        // proc.kill() above) refusing to let it run. Any other signal is
        // the helper itself crashing (a Swift trap, usually), a different
        // problem that "allow it in Privacy & Security" doesn't fix.
        return exitCode == -9 ? "apple-helper-blocked" : "apple-helper-crashed";
      }
      if (output.trim() == "available") {
        if (!this.order.includes("apple")) {
          this.appleConnected();
        }
        return "available";
      }
      if (/appleIntelligenceNotEnabled/.test(output)) {
        return "apple-intelligence-off";
      }
      if (/modelNotReady/.test(output)) {
        return "apple-not-ready";
      }
      return "unavailable";
    } catch {
      return "unavailable";
    }
  },

  async _apple({ prompt, system, signal }) {
    // Settings → Set Up builds the helper; requests never start a build.
    if (!(await IOUtils.exists(this._helperPath))) {
      throw new WhimsyAIError(Services.appinfo.OS == "Darwin" ? "apple-not-set-up" : "unavailable");
    }
    const path = await this._ensureHelper();
    const proc = await lazy.Subprocess.call({ command: path, arguments: [], stderr: "pipe" });
    const kill = () => proc.kill();
    signal.addEventListener("abort", kill, { once: true });
    try {
      await proc.stdin.write(JSON.stringify({ prompt, system }));
      await proc.stdin.close();
      const [output, errors] = await Promise.all([proc.stdout.readString(), proc.stderr.readString()]);
      const { exitCode } = await proc.wait();
      if (signal.aborted) {
        throw signal.reason;
      }
      if (exitCode == 3) {
        throw new WhimsyAIError("unavailable");
      }
      if (exitCode != 0) {
        const detail = errors.trim() || `exit ${exitCode}`;
        // W26: after a burst of requests (hovering one link after another)
        // macOS refuses every request for several minutes with
        // ModelManagerError 1013, often wrapped in a SensitiveContentAnalysis
        // error: the provider rests rather than being asked again and again.
        if (/ModelManagerError Code=1013|rateLimited|rate limit/i.test(detail)) {
          throw Object.assign(new WhimsyAIError("rate-limited", detail), { detail: "" });
        }
        // The guardrail says no to this text: asking again won't change it.
        if (/unsafe content|guardrailViolation/i.test(detail)) {
          throw Object.assign(new WhimsyAIError("failed", detail), { transient: false });
        }
        throw new WhimsyAIError("failed", detail);
      }
      return output;
    } finally {
      signal.removeEventListener("abort", kill);
    }
  },
};

// Whether an address is on this Mac (127.x.x.x, localhost, or [::1]).
export function isLoopback(address) {
  let host;
  try {
    host = new URL(address).hostname;
  } catch {
    return false;
  }
  return host == "localhost" || host == "[::1]" || /^127(\.\d{1,3}){3}$/.test(host);
}

// An address's host (and port), for Settings and the chat's destination.
export function hostOf(address) {
  try {
    return new URL(address).host;
  } catch {
    return "";
  }
}

// A model id from a server's list, or "" when it isn't a usable one.
function cleanModelId(value) {
  if (typeof value != "string") {
    return "";
  }
  const id = value.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/g, "").trim();
  return id.length <= MAX_MODEL_ID ? id : "";
}

// A message for Chat Completions; images go only to a model that reads them.
function chatMessage(m, images) {
  const parts = partsOf(m.content);
  const text = parts.filter(part => part.type == "text").map(part => part.text).join("\n");
  const pictures = images && m.role == "user" ? parts.filter(part => part.type == "image") : [];
  if (!pictures.length) {
    return { role: m.role, content: text };
  }
  return {
    role: m.role,
    content: [...(text ? [{ type: "text", text }] : []), ...pictures.map(part => ({ type: "image_url", image_url: { url: `data:${part.mediaType};base64,${part.data}` } }))],
  };
}

// Parts of a message: [{ type: "text", text }, { type: "image", mediaType, data }].
function partsOf(content) {
  if (typeof content == "string") {
    return [{ type: "text", text: content }];
  }
  return (Array.isArray(content) ? content : []).filter(part => part?.type == "text" || part?.type == "image");
}

// A model's tool arguments (an object or its JSON) as an object; null when
// they aren't one.
function toolInput(args) {
  if (args == null || args === "") {
    return {};
  }
  let value = args;
  if (typeof args == "string") {
    try {
      value = JSON.parse(args);
    } catch {
      return null;
    }
  }
  return value && typeof value == "object" && !Array.isArray(value) ? value : null;
}

// One tool round's AIEvents; its first words start a new paragraph when an
// earlier round of the same answer already wrote some.
async function* roundText(events, turn) {
  let wrote = false;
  for await (const event of events) {
    if (event?.type == "text") {
      if (!event.delta) {
        continue;
      }
      const lead = turn.wrote && !wrote ? "\n\n" : "";
      turn.wrote = wrote = true;
      yield { ...event, delta: lead + event.delta };
    } else {
      yield event;
    }
  }
}

function isStream(response) {
  return /event-stream|ndjson/i.test(response.headers.get("content-type") ?? "");
}

// A whole JSON answer read like a one-chunk stream.
async function* oneChunk(response) {
  yield { json: await response.json() };
}

async function* oneObject(response) {
  yield await response.json();
}

// An error that arrived inside a stream.
function streamError(type, message) {
  const text = `${type ?? ""} ${message ?? ""}`;
  let code = "failed";
  if (/overloaded|UNAVAILABLE|api_error|server_error/i.test(text)) {
    code = "unavailable";
  } else if (/credit balance is too low/i.test(text)) {
    code = "credit-used-up";
  } else if (/RESOURCE_EXHAUSTED/i.test(text) && /per.?day|daily|PerDay/i.test(text)) {
    code = "daily-quota";
  } else if (/rate_limit|RESOURCE_EXHAUSTED|rate limit/i.test(text)) {
    code = "rate-limited";
  } else if (/insufficient_quota|usage limit|credit balance/i.test(text)) {
    code = "plan-limit";
  }
  const failure = new WhimsyAIError(code, String(message || type || code));
  failure.detail = String(message ?? "");
  const until = parseResetTime(message);
  if (until && ["plan-limit", "rate-limited", "daily-quota"].includes(code)) { failure.until = until; }
  return failure;
}

// When a limit resets, from Retry-After (seconds or a date) or Anthropic's
// reset header.
function retryAt(headers) {
  const after = headers.get("retry-after");
  if (after) {
    const seconds = Number(after);
    if (Number.isFinite(seconds)) {
      return Date.now() + seconds * 1000;
    }
    const date = Date.parse(after);
    if (Number.isFinite(date)) {
      return date;
    }
  }
  const reset = Date.parse(headers.get("anthropic-ratelimit-requests-reset") ?? "");
  return Number.isFinite(reset) ? reset : null;
}

/**
 * When a limit message says it resets ("resets 10pm", "resets at 10:30 PM",
 * "resets in 2 hours", or Claude Code's "|<seconds since 1970>"), as a
 * time; null when it doesn't say.
 */
export function parseResetTime(text, now = Date.now()) {
  const value = String(text ?? "");
  const epoch = value.match(/\|(\d{10})\b/);
  if (epoch) {
    return Number(epoch[1]) * 1000;
  }
  const iso = value.match(/resets?\s+(?:at\s+)?(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2}))/i);
  if (iso) { const parsed = Date.parse(iso[1]); return Number.isFinite(parsed) ? parsed : null; }
  const inMatch = value.match(/resets?\s+in\s+(\d+)\s*(seconds?|secs?|minutes?|mins?|hours?|hrs?|days?|h|m|s)\b/i);
  if (inMatch) {
    const unit = /^d/i.test(inMatch[2]) ? 86400000 : /^h/i.test(inMatch[2]) ? 3600000 : /^s/i.test(inMatch[2]) ? 1000 : 60000;
    return now + Number(inMatch[1]) * unit;
  }
  const at = value.match(/resets?\s+(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?(?![\d:])/i);
  if (at) {
    let hours = Number(at[1]);
    const minutes = Number(at[2] ?? 0);
    const half = at[3]?.toLowerCase();
    if (half == "pm" && hours < 12) {
      hours += 12;
    } else if (half == "am" && hours == 12) {
      hours = 0;
    }
    if (hours > 23 || minutes > 59) {
      return null;
    }
    // Respect an explicit IANA timezone in Claude Code's clock message.
    const zone = value.slice(at.index + at[0].length).match(/^\s*\(([^)]+)\)/)?.[1];
    if (zone) {
      try {
        const formatter = new Intl.DateTimeFormat("en-US", { timeZone: zone, year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric", hourCycle: "h23" });
        const parts = time => Object.fromEntries(formatter.formatToParts(time).filter(part => part.type != "literal").map(part => [part.type, Number(part.value)]));
        const current = parts(now);
        const day = new Date(Date.UTC(current.year, current.month - 1, current.day));
        if (hours * 60 + minutes <= current.hour * 60 + current.minute) { day.setUTCDate(day.getUTCDate() + 1); }
        const target = Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate(), hours, minutes);
        let result = target;
        for (let pass = 0; pass < 3; pass++) {
          const local = parts(result);
          result += target - Date.UTC(local.year, local.month - 1, local.day, local.hour, local.minute, local.second);
        }
        const checked = parts(result);
        return checked.hour == hours && checked.minute == minutes ? result : null;
      } catch { return null; }
    }
    const date = new Date(now);
    date.setHours(hours, minutes, 0, 0);
    if (date.getTime() <= now) {
      date.setDate(date.getDate() + 1);
    }
    return date.getTime();
  }
  return null;
}

// The Responses API's input: plain text for one user message, else turns.
function openaiInput(messages) {
  if (messages.length == 1 && messages[0].role == "user" && typeof messages[0].content == "string") {
    return messages[0].content;
  }
  return messages.map(m => ({
    role: m.role,
    content: partsOf(m.content).map(part =>
      part.type == "image"
        ? { type: "input_image", image_url: `data:${part.mediaType};base64,${part.data}` }
        : { type: m.role == "assistant" ? "output_text" : "input_text", text: part.text }
    ),
  }));
}

// The answer text in a finished Responses API output (refusals throw).
export function responsesText(output) {
  const parts = (output || []).flatMap(item => (item.type == "message" ? item.content || [] : []));
  if (parts.some(part => part.type == "refusal")) {
    throw new WhimsyAIError("refused");
  }
  return parts.filter(part => part.type == "output_text").map(part => part.text).join("");
}

// A Responses API stream as AIEvents. mapCode turns OpenAI's error codes
// into Whimsy's (the ChatGPT plan has its own).
// out.output gets the finished response's output items (a tool round sends
// them back).
export async function* responsesEvents(body, mapCode = null, out = null) {
  let streamed = false;
  let refused = false;
  let citations = 0;
  const failed = async (code, message) => {
    const mapped = (mapCode && (await mapCode(code))) || null;
    if (mapped) {
      return Object.assign(new WhimsyAIError(mapped, message || mapped), { detail: String(message ?? "") });
    }
    return streamError(code, message);
  };
  for await (const { event, json } of lazy.sseJSON(body)) {
    switch (json?.type || event) {
      case "response.output_text.delta":
        if (typeof json.delta == "string" && json.delta) {
          streamed = true;
          yield { type: "text", delta: json.delta };
        }
        break;
      case "response.reasoning_summary_text.delta":
        if (typeof json.delta == "string" && json.delta) {
          yield { type: "thinking", text: json.delta };
        }
        break;
      case "response.output_text.annotation.added":
        if (json.annotation?.type == "url_citation" && json.annotation.url) {
          yield { type: "citation", n: ++citations, source: { url: json.annotation.url, title: json.annotation.title ?? "" } };
        }
        break;
      case "response.refusal.delta":
      case "response.refusal.done":
        refused = true;
        break;
      case "response.completed": {
        if (refused) {
          throw new WhimsyAIError("refused");
        }
        if (out) {
          out.output = json.response?.output ?? [];
        }
        if (!streamed) {
          const text = responsesText(json.response?.output);
          if (text) {
            yield { type: "text", delta: text };
          }
        }
        return;
      }
      case "response.failed":
        throw await failed(json.response?.error?.code, json.response?.error?.message);
      case "response.incomplete":
        throw new WhimsyAIError("bad-response", "The answer stopped before it was complete");
      case "error":
        throw await failed(json.code ?? json.error?.code, json.message ?? json.error?.message);
    }
  }
  // Only response.completed means the answer is whole.
  throw new WhimsyAIError("bad-response", "The stream ended early");
}

function aborted(signal) {
  return new Promise((_, reject) => {
    if (signal.aborted) {
      reject(signal.reason);
    }
    signal.addEventListener("abort", () => reject(signal.reason), { once: true });
  });
}

// Missing, empty, negative, and non-finite fields never become usage numbers.
function headerNumber(headers, name) {
  const raw = headers.get(name);
  if (raw == null || !raw.trim()) { return null; }
  const value = Number(raw);
  return Number.isFinite(value) && value >= 0 ? value : null;
}

function headerReset(value, now) {
  if (!value) { return null; }
  // OpenAI API duration headers, e.g. 1m30s or 250ms.
  if (/^(?:\d+(?:\.\d+)?(?:ms|s|m|h|d))+$/.test(value)) {
    let ms = 0;
    for (const match of value.matchAll(/(\d+(?:\.\d+)?)(ms|s|m|h|d)/g)) {
      ms += Number(match[1]) * { ms: 1, s: 1000, m: 60000, h: 3600000, d: 86400000 }[match[2]];
    }
    return now + ms;
  }
  const numeric = Number(value);
  if (!Number.isNaN(numeric)) { return Number.isFinite(numeric * 1000) && numeric > 0 ? numeric * 1000 : null; }
  if (!/^\d{4}-\d{2}-\d{2}T/.test(value)) { return null; }
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export function parseUsageHeaders(provider, headers, method = "key", now = Date.now()) {
  const limits = [];
  if (provider == "openai" && method == "plan") {
    for (const slot of ["primary", "secondary"]) {
      const prefix = `x-codex-${slot}`;
      const usedPercent = headerNumber(headers, `${prefix}-used-percent`);
      const minutes = headerNumber(headers, `${prefix}-window-minutes`);
      if (usedPercent == null || !minutes) { continue; }
      const after = headerNumber(headers, `${prefix}-reset-after-seconds`);
      const resetAt = after != null ? now + after * 1000 : headerReset(headers.get(`${prefix}-reset-at`), now);
      limits.push({ id: slot, label: minutes == 300 ? "5-hour limit" : minutes == 10080 ? "Weekly limit" : `${minutes}-minute limit`, usedPercent, resetAt });
    }
    return limits;
  }
  // Only explicit limit/remaining pairs; token counts from a completion are
  // not account quota. Gemini often reports no such headers at all.
  for (const prefix of ["anthropic-ratelimit", "x-ratelimit"]) {
    for (const unit of ["requests", "tokens", "input-tokens", "output-tokens"]) {
      const limit = headerNumber(headers, `${prefix}-${unit}-limit`) ?? headerNumber(headers, `${prefix}-limit-${unit}`);
      const remaining = headerNumber(headers, `${prefix}-${unit}-remaining`) ?? headerNumber(headers, `${prefix}-remaining-${unit}`);
      if (!limit || remaining == null || remaining > limit) { continue; }
      const resetAt = headerReset(headers.get(`${prefix}-${unit}-reset`) ?? headers.get(`${prefix}-reset-${unit}`), now);
      limits.push({ id: `${prefix}-${unit}`, label: `${unit[0].toUpperCase()}${unit.slice(1).replaceAll("-", " ")} limit`, usedPercent: (limit - remaining) / limit * 100, resetAt });
    }
  }
  return limits;
}

export function formatUsageReset(when, now = Date.now()) {
  const date = new Date(when);
  const sameDay = date.toDateString() == new Date(now).toDateString();
  return date.toLocaleString(undefined, { ...(sameDay ? {} : { weekday: "short" }), hour: "numeric", minute: "2-digit" });
}
