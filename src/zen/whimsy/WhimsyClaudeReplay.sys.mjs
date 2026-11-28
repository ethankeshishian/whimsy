/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Activity (W23; was agent replay): every agent run, Whimsy's own and
// outside apps', is kept as a timeline of steps (the tool, its target, the
// page's address and title, a small thumbnail) so the person can look back
// at what an agent did. Settings › AI › Activity and whimsy://replay
// ("Agent runs") list the runs; one run is one task (WhimsyAgentTasks).
//
// - Local only: <profile>/whimsy-ai/agent-runs.json, mode 0600, bounded
//   (runs, steps, bytes) and kept 7, 30 (default), or 90 days, or forever
//   (whimsy.ai.activity.days: 7|30|90|0).
// - Private tabs, private windows, and Scratch are never captured, not even
//   their address. Thumbnails are taken with card, password, and code
//   fields masked first (WhimsyAIContext.withMask), never blurred later.
// - The Fire button (WhimsyAIStore "activity"), Clear history, and Delete
//   Run clear it; clearing a time range clears that range.
// - whimsy.claude.replay turns recording off.

import { SECRET_LABEL, redactText } from "resource:///modules/whimsy/WhimsyAISensitive.sys.mjs";

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  PrivateBrowsingUtils: "resource://gre/modules/PrivateBrowsingUtils.sys.mjs",
  WhimsyAIContext: "resource:///modules/whimsy/WhimsyAIContext.sys.mjs",
  WhimsyAIStore: "resource:///modules/whimsy/WhimsyAIStore.sys.mjs",
  WhimsyClaude: "resource:///modules/whimsy/WhimsyClaude.sys.mjs",
  WhimsyPrivate: "resource:///modules/whimsy/WhimsyPrivate.sys.mjs",
  WhimsyUpdates: "resource:///modules/whimsy/WhimsyUpdates.sys.mjs",
  Downloads: "resource://gre/modules/Downloads.sys.mjs",
  clearTimeout: "resource://gre/modules/Timer.sys.mjs",
  setTimeout: "resource://gre/modules/Timer.sys.mjs",
});

const FEATURE_PREF = "whimsy.feature.ai-activity";
const REPORT_FEATURE_PREF = "whimsy.feature.ai-run-report";
const FEEDBACK_PREF = "app.feedback.baseURL";
const FEEDBACK_URL = "https://github.com/ethankeshishian/whimsy/issues";

// W32 Ask 8: a problem report's file keeps only what debugs a run. Nothing
// the person saw, typed, or is named by leaves: no pages, addresses,
// titles, targets, snapshots, chat text, app names, or error text. Every
// value is from a fixed list, a number, or checked against a narrow shape.
const REPORT_TOOLS = new Set([
  "tabs_list", "tabs_create", "tabs_close", "navigate", "read_page", "get_page_text", "find",
  "click", "type", "key", "form_input", "scroll", "screenshot", "save_pdf",
]);
// Error codes: the first that matches a step's error text, else "other".
const REPORT_ERRORS = [
  ["read-only", /read only/i],
  ["ended", /\b(ended|stopped)\b/i],
  ["not-started", /hasn't been started|not been started/i],
  ["timeout", /time(d)? ?out/i],
  ["not-found", /not found|no (such|element|match)|couldn'?t find/i],
  ["denied", /denied|not allowed|blocked|declined|refused/i],
  ["private", /private/i],
  ["network", /network|offline|connection/i],
  ["unknown-tool", /unknown tool/i],
];
const SAFE_WORD = /^[a-z][a-z0-9-]{0,39}$/;
// Provider ids and model names: letters, digits, dots, dashes, colons,
// underscores, and one slash (org/model), nothing like a path or a key.
const SAFE_MODEL = /^(?!sk-)[A-Za-z0-9][A-Za-z0-9._:-]{0,62}(\/[A-Za-z0-9][A-Za-z0-9._:-]{0,62})?$/;
const safeWord = v => (typeof v == "string" && SAFE_WORD.test(v) ? v : undefined);
const safeModel = v => (typeof v == "string" && SAFE_MODEL.test(v) ? v : undefined);
function errorCode(text) {
  return REPORT_ERRORS.find(([, re]) => re.test(text || ""))?.[0] ?? "other";
}
const KEEP_PREF = "whimsy.claude.replay";
const DAYS_PREF = "whimsy.ai.activity.days";
const DAY_MS = 24 * 60 * 60 * 1000;
const RETENTION_CHOICES = [7, 30, 90, 0];

const LIMITS = {
  runs: 500,
  steps: 300,
  bytes: 20 * 1024 * 1024,
  // Only the newest runs keep thumbnails.
  thumbRuns: 60,
};

function retentionMs() {
  const days = Services.prefs.getIntPref(DAYS_PREF, 30);
  return RETENTION_CHOICES.includes(days) && days > 0 ? days * DAY_MS : days == 0 ? Infinity : 30 * DAY_MS;
}
const THUMB_WIDTH = 320;
const SAVE_DELAY_MS = 1000;
const CLIP = 120;

// A page's address without its query or fragment, where magic-link tokens
// and one-time codes travel (like the audit log's; security L5).
function pageURL(spec) {
  if (!spec) {
    return "";
  }
  try {
    const uri = Services.io.newURI(String(spec));
    return uri.prePath + uri.filePath;
  } catch {
    return String(spec ?? "").split(/[?#]/)[0];
  }
}

// W30 S9: what the agent typed, with anything secret-shaped masked. The
// tool already hides a value meant for a field the page marks as a
// password, card, or one-time code (`sensitive`); this also catches the
// same values typed into a plain field (a code box with no autocomplete,
// a password mirrored into a text input): a 4-8 digit code, and a single
// run of 8+ characters with letters and digits or a long token.
function maskTyped(value, args = {}) {
  if (args.sensitive) {
    return SECRET_LABEL;
  }
  return redactText(String(value ?? ""))
    .text.replace(/(?<![\w-])\d{4,8}(?![\w-])/g, SECRET_LABEL)
    .replace(/(?<!\S)(?=\S{8,})(?=\S*\d)(?=\S*[A-Za-z])\S+/g, SECRET_LABEL)
    .replace(/(?<!\S)[A-Za-z0-9_-]{20,}(?!\S)/g, SECRET_LABEL);
}

function clip(value, max = CLIP) {
  const text = String(value ?? "")
    .replace(/\s+/g, " ")
    .trim();
  return text.length > max ? text.slice(0, max - 1) + "…" : text;
}

function filePath() {
  return PathUtils.join(lazy.WhimsyAIStore.dir, "agent-runs.json");
}

// Before W23.
function oldFilePath() {
  return PathUtils.join(PathUtils.profileDir, "whimsy-claude", "runs.json");
}

const state = {
  runs: null,
  loading: null,
  saveTimer: null,
  saving: Promise.resolve(),
  pending: new Set(),
  observing: false,
};

export const WhimsyClaudeReplay = {
  LIMITS,
  RETENTION_CHOICES,

  get enabled() {
    return Services.prefs.getBoolPref(FEATURE_PREF, true) && Services.prefs.getBoolPref(KEEP_PREF, true);
  },

  /** Days runs are kept: 7, 30, 90, or 0 (forever). */
  get retentionDays() {
    const days = Services.prefs.getIntPref(DAYS_PREF, 30);
    return RETENTION_CHOICES.includes(days) ? days : 30;
  },

  set retentionDays(days) {
    if (!RETENTION_CHOICES.includes(days)) {
      throw new Error(`Activity is kept 7, 30, or 90 days, or forever (0), not ${days}`);
    }
    Services.prefs.setIntPref(DAYS_PREF, days);
  },

  // Once per session: Clear history and the Fire button clear it.
  init() {
    if (state.observing) {
      return;
    }
    state.observing = true;
    Services.obs.addObserver(this, "browser:purge-session-history");
    Services.obs.addObserver(this, "quit-application-granted");
    Services.prefs.addObserver(DAYS_PREF, this);
    lazy.WhimsyAIStore.registerClearer("activity", ({ since }) => this.clear(since ?? 0));
  },

  observe(subject, topic, data) {
    if (topic == "nsPref:changed") {
      // A shorter time takes older runs away now.
      this.load().then(() => this.save()).catch(e => console.error("Whimsy: Activity", e));
      return;
    }
    if (topic == "quit-application-granted") {
      this.flush().catch(e => console.error("Whimsy: Claude replay", e));
      return;
    }
    // data is the start of the cleared range (microseconds), if any.
    const since = data ? Number(data) / 1000 : 0;
    this.clear(Number.isFinite(since) ? since : 0).catch(e => console.error("Whimsy: Claude replay", e));
  },

  // --- Recording ---

  // Never a private tab, a tab in a private window, or Scratch.
  capturable(tab) {
    if (!tab) {
      return true;
    }
    const win = tab.documentGlobal;
    return !(
      !win ||
      lazy.PrivateBrowsingUtils.isWindowPrivate(win) ||
      lazy.WhimsyAIContext.isPrivate(tab) ||
      lazy.WhimsyPrivate.isScratchId(win, tab.getAttribute("zen-workspace-id")) ||
      win._whimsyQuickWindow
    );
  },

  // What a step acted on, in a few words.
  target(tool, args = {}) {
    switch (tool) {
      case "tabs_create":
      case "navigate":
        return clip(pageURL(args.url));
      case "click":
        return args.ref ? clip(args.ref) : Array.isArray(args.coordinate) ? `(${args.coordinate.map(Math.round).join(", ")})` : "";
      case "type":
        return `“${clip(maskTyped(args.text, args), 60)}”${args.ref ? ` → ${clip(args.ref, 20)}` : ""}`;
      case "key":
        return clip(args.keys, 60);
      case "form_input":
        return `${clip(args.ref, 20)} = ${clip(maskTyped(args.value, args), 40)}`;
      case "scroll":
        return clip(`${args.direction || "down"}${args.amount ? ` ×${args.amount}` : ""}`);
      case "find":
        return `“${clip(args.query, 60)}”`;
      case "read_page":
        return clip([args.filter, args.ref].filter(Boolean).join(" "));
      case "shield":
        return clip(args.reasons?.join(", "));
    }
    return "";
  },

  // One step of a task's run. `tab` is the tab the agent used (null for
  // tabs_list or a closed tab); its page and a masked thumbnail are kept
  // unless it's private.
  record(step, tab = null) {
    if (!this.enabled || !this.capturable(tab)) {
      return Promise.resolve();
    }
    const promise = this._record(step, tab)
      .catch(e => console.error("Whimsy: Activity", e))
      .finally(() => state.pending.delete(promise));
    state.pending.add(promise);
    return promise;
  },

  async _record({ tool, args, ok = true, error = "", url = "", title = "", task = null }, tab) {
    const uri = tab?.linkedBrowser?.currentURI;
    const web = uri && (uri.schemeIs("http") || uri.schemeIs("https"));
    const entry = {
      t: Date.now(),
      tool: String(tool),
      target: this.target(tool, args),
      url: web ? pageURL(uri.spec) : clip(pageURL(url), 2000),
      title: clip(web ? tab.label : title, 200),
      ok: !!ok,
    };
    if (error) {
      entry.error = clip(error, 200);
    }
    const thumb = web && tool != "tabs_close" ? await this.thumbnail(tab).catch(() => null) : null;
    if (thumb) {
      entry.thumb = thumb;
    }
    const runs = await this.load();
    const taskId = task?.id ?? "";
    let run = runs.find(r => r.taskId == taskId);
    if (!run) {
      run = {
        id: `${entry.t.toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
        taskId,
        client: task?.client == "whimsy" ? "whimsy" : "outside",
        clientName: clip(task?.clientName ?? "", 60),
        mode: task?.mode ?? "drive",
        readOnly: !!task?.readOnly || undefined,
        kind: task?.kind == "routine" ? "routine" : "",
        threadId: task?.threadId ?? null,
        title: clip(task?.title ?? "", 120),
        start: entry.t,
        end: entry.t,
        steps: [],
      };
      runs.unshift(run);
    }
    run.threadId ??= task?.threadId ?? null;
    // Which model ran it, for a problem report (Ask 8).
    if (task?.provider) {
      run.provider = String(task.provider).slice(0, 64);
    }
    if (task?.model) {
      run.model = String(task.model).slice(0, 128);
    }
    run.pauses = Math.max(run.pauses ?? 0, task?.approvals ?? 0);
    run.steps.push(entry);
    run.end = entry.t;
    if (run.steps.length > LIMITS.steps) {
      run.steps.splice(0, run.steps.length - LIMITS.steps);
      run.trimmed = true;
    }
    this.scheduleSave();
  },

  async thumbnail(tab) {
    if (!this.capturable(tab)) {
      return null;
    }
    const browser = tab.linkedBrowser;
    const wg = browser?.browsingContext?.currentWindowGlobal;
    if (!wg) {
      return null;
    }
    const width = browser.clientWidth || browser.getBoundingClientRect().width || 1280;
    const shot = await lazy.WhimsyClaude.capture(tab, Math.min(1, THUMB_WIDTH / width));
    if (!shot) {
      return null;
    }
    const canvas = tab.ownerDocument.createElementNS("http://www.w3.org/1999/xhtml", "canvas");
    canvas.width = Math.min(THUMB_WIDTH, shot.width);
    canvas.height = Math.max(1, Math.round((shot.height * canvas.width) / shot.width));
    canvas.getContext("2d").drawImage(shot, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", 0.6);
  },

  // --- Storage ---

  load() {
    if (state.runs) {
      return Promise.resolve(state.runs);
    }
    state.loading ??= (async () => {
      let runs = [];
      try {
        const path = (await IOUtils.exists(filePath())) ? filePath() : oldFilePath();
        if (await IOUtils.exists(path)) {
          const data = await IOUtils.readJSON(path);
          runs = Array.isArray(data?.runs) ? data.runs : [];
        }
        await IOUtils.remove(oldFilePath(), { ignoreAbsent: true });
      } catch (e) {
        console.error("Whimsy: Claude replay file", e);
      }
      // Something recorded (or cleared) while the file was loading wins.
      state.runs ??= this.prune(runs);
      state.loading = null;
      return state.runs;
    })();
    return state.loading;
  },

  // Bounded: recent runs only, a step cap per run, and a byte cap
  // (oldest runs go first, then the oldest thumbnails).
  prune(runs, now = Date.now()) {
    const keep = retentionMs();
    runs = runs
      .filter(run => run && Array.isArray(run.steps) && run.steps.length && now - run.end <= keep)
      .sort((a, b) => b.end - a.end)
      .slice(0, LIMITS.runs);
    for (const run of runs.slice(LIMITS.thumbRuns)) {
      for (const step of run.steps) {
        delete step.thumb;
      }
    }
    for (const run of runs) {
      if (run.steps.length > LIMITS.steps) {
        run.steps.splice(0, run.steps.length - LIMITS.steps);
        run.trimmed = true;
      }
    }
    const size = () => JSON.stringify({ runs }).length;
    while (runs.length > 1 && size() > LIMITS.bytes) {
      runs.pop();
    }
    for (const step of runs[0]?.steps ?? []) {
      if (size() <= LIMITS.bytes) {
        break;
      }
      delete step.thumb;
    }
    return runs;
  },

  scheduleSave() {
    lazy.clearTimeout(state.saveTimer);
    state.saveTimer = lazy.setTimeout(() => this.save(), SAVE_DELAY_MS);
  },

  save() {
    lazy.clearTimeout(state.saveTimer);
    state.saveTimer = null;
    state.saving = state.saving
      .catch(() => {})
      .then(async () => {
        if (!state.runs) {
          return;
        }
        state.runs = this.prune(state.runs);
        const path = filePath();
        const dir = PathUtils.parent(path);
        await IOUtils.makeDirectory(dir, { permissions: 0o700, createAncestors: true });
        if (!state.runs.length) {
          await IOUtils.remove(path, { ignoreAbsent: true });
          return;
        }
        await IOUtils.writeJSON(path, { version: 1, runs: state.runs }, { tmpPath: path + ".tmp" });
        await IOUtils.setPermissions(path, 0o600, false);
      })
      .catch(e => console.error("Whimsy: Claude replay save", e));
    return state.saving;
  },

  // Everything recorded so far is on disk.
  async flush() {
    await Promise.all([...state.pending]);
    if (state.saveTimer || state.runs) {
      await this.save();
    }
  },

  // --- Reading (whimsy://replay) ---

  /** Runs, newest first; `client` "whimsy" or "outside" filters them. */
  async runs({ client = null } = {}) {
    await Promise.all([...state.pending]);
    const runs = structuredClone(await this.load());
    return client ? runs.filter(run => (run.client ?? "outside") == client) : runs;
  },

  // Clears every run, or only steps from `since` (ms) on.
  async clear(since = 0) {
    await Promise.all([...state.pending]);
    const runs = await this.load();
    if (since > 0) {
      for (const run of runs) {
        run.steps = run.steps.filter(step => step.t < since);
        run.end = run.steps.at(-1)?.t ?? run.end;
      }
      state.runs = runs.filter(run => run.steps.length);
    } else {
      state.runs = [];
      await lazy.WhimsyClaude.clearAudit();
    }
    await this.save();
    Services.obs.notifyObservers(null, "whimsy-claude-replay-changed");
  },

  async deleteRun(id) {
    const runs = await this.load();
    state.runs = runs.filter(run => run.id != id);
    await this.save();
    Services.obs.notifyObservers(null, "whimsy-claude-replay-changed");
  },

  // ---- Report a problem (W32 Ask 8, option A) ----

  get reportAvailable() {
    return this.enabled && Services.prefs.getBoolPref(REPORT_FEATURE_PREF, true);
  },

  /**
   * What a problem report attaches for `run`, scrubbed: `steps` adds each
   * step's tool, time from the start, result, and an error code; `chat`
   * adds the chat's message roles, card types, and states (never text).
   * Nothing is attached when neither is ticked.
   *
   * @param {object} run  A run from runs().
   * @param {{steps?: boolean, chat?: boolean, messages?: object[], version?: string}} opts
   * @returns {object|null}
   */
  reportData(run, { steps = false, chat = false, messages = [], version = "" } = {}) {
    if (!run || (!steps && !(chat && run.threadId))) {
      return null;
    }
    const start = Number(run.start) || 0;
    const at = t => Math.max(0, Math.round((Number(t) || start) - start));
    const report = {
      whimsy: /^[0-9A-Za-z.+-]{1,40}$/.test(version) ? version : undefined,
      firefox: Services.appinfo.version,
      os: Services.appinfo.OS,
      run: {
        agent: run.client == "whimsy" ? "whimsy" : "outside",
        mode: run.mode == "background" ? "background" : "drive",
        readOnly: !!run.readOnly,
        routine: run.kind == "routine",
        provider: safeModel(run.provider),
        model: safeModel(run.model),
        steps: run.steps?.length ?? 0,
        failed: (run.steps ?? []).filter(step => !step.ok).length,
        pauses: Number(run.pauses) || 0,
        trimmed: !!run.trimmed,
        durationMs: at(run.end),
      },
    };
    if (steps) {
      report.steps = (run.steps ?? []).map(step => {
        const out = { tool: REPORT_TOOLS.has(step.tool) ? step.tool : "other", atMs: at(step.t), ok: !!step.ok };
        if (!step.ok) {
          out.error = errorCode(step.error);
        }
        return out;
      });
    }
    if (chat && run.threadId) {
      report.chat = (messages ?? []).map(m => {
        const out = { role: ["user", "assistant", "card", "system"].includes(m.role) ? m.role : "other" };
        if (m.role == "card") {
          out.card = safeWord(m.card) ?? "other";
          out.state = safeWord(m.state);
        }
        if (Number(m.time)) {
          out.atMs = Math.round(Number(m.time) - start);
        }
        return out;
      });
    }
    return report;
  },

  /** The report file's exact text, as the sheet shows it and saves it. */
  reportText(run, opts) {
    const data = this.reportData(run, opts);
    return data ? JSON.stringify(data, null, 2) + "\n" : "";
  },

  /** The report's inputs for `run`: the chat's messages and Whimsy's version. */
  async reportInputs(run) {
    const messages = run?.threadId ? await lazy.WhimsyAIStore.messages(run.threadId).catch(() => []) : [];
    const version = (await lazy.WhimsyUpdates.readVersion().catch(() => null))?.version ?? "";
    return { messages, version };
  },

  /**
   * Saves `text` (from reportText) as a new file in Downloads, or `dir`.
   * Returns its path.
   */
  async saveReport(text, dir = null) {
    dir ??= await lazy.Downloads.getPreferredDownloadsDirectory();
    const path = await IOUtils.createUniqueFile(dir, "whimsy-agent-run.json", 0o600);
    await IOUtils.writeUTF8(path, text);
    return path;
  },

  /** The new GitHub issue's address, carrying only the person's own text. */
  issueURL(text) {
    let base = Services.prefs.getStringPref(FEEDBACK_PREF, FEEDBACK_URL).replace(/\/+$/, "");
    if (!/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/issues$/.test(base)) {
      base = FEEDBACK_URL;
    }
    const url = new URL(`${base}/new`);
    if (text?.trim()) {
      url.searchParams.set("body", text.trim().slice(0, 4000));
    }
    return url.href;
  },

  // A run as plain text, for Copy log.
  logText(run) {
    const time = t => new Date(t).toISOString().replace("T", " ").replace(/\.\d+Z$/, "Z");
    const who = run.client == "whimsy" ? "Whimsy" : run.clientName || "Outside agent";
    const lines = [`${who} run ${time(run.start)} – ${time(run.end)}`];
    run.steps.forEach((step, i) => {
      let line = `${i + 1}. ${time(step.t)} ${step.tool}`;
      if (step.target) {
        line += ` ${step.target}`;
      }
      if (step.url) {
        line += ` — ${step.url}`;
      }
      if (!step.ok) {
        line += ` [failed${step.error ? `: ${step.error}` : ""}]`;
      }
      lines.push(line);
    });
    return lines.join("\n");
  },
};
