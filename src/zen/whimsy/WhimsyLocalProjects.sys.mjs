/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Local servers supplies HTTP discoveries; this module supplies process
// identity, remembered projects, explicit approval, and owned process groups.
// No command from a page, a filename, or a process is implicitly trusted.
import { AppConstants } from "resource://gre/modules/AppConstants.sys.mjs";

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  Subprocess: "resource://gre/modules/Subprocess.sys.mjs",
  ctypes: "resource://gre/modules/ctypes.sys.mjs",
  WhimsyPanels: "resource:///modules/whimsy/WhimsyPanels.sys.mjs",
  AsyncShutdown: "resource://gre/modules/AsyncShutdown.sys.mjs",
});

export const LOCAL_PROJECTS_PREF = "whimsy.feature.local-projects";
export const LocalProjectsTesting = { discover: null, spawn: null, confirm: null, read: null, write: null };
const MAX_LINES = 2000;
const MAX_LINE = 16000;
const STORE = "whimsy-local-projects.json";
const SHELLS = new Set(["sh", "bash", "zsh", "fish", "dash", "tcsh", "csh", "login"]);

// The noninteractive supervisor's monitor mode gives the background job its
// own process group. The job waits for our stdin handshake before exec, so
// its PID is delivered before any user output. The supervisor remains alive
// until the job exits; TERM and normal exit both reap the entire group.
// Job control is deliberately NOT enabled in the user's
// shell: npm and its children must remain in this group.
export const PROJECT_SUPERVISOR = `set -m
(
  IFS= read -r ready || exit 1
  [ "$ready" = start ] || exit 1
  exec "$@"
) <&0 &
child=$!
group=$(/bin/ps -p "$child" -o pgid=)
group=\${group//[[:space:]]/}
[ "$group" = "$child" ] || { kill -KILL "$child" 2>/dev/null; exit 1; }
cleanup() { kill -KILL -- "-$child" 2>/dev/null || :; }
trap 'cleanup; exit 143' TERM HUP INT
trap cleanup EXIT
printf '%s\\n' "$child"
wait "$child"
`;

export function quoteArg(value) {
  const text = String(value);
  return /^[a-zA-Z0-9_./:@%+=,-]+$/.test(text) ? text : `'${text.replace(/'/g, "'\\''")}'`;
}

export function projectLabel(project) {
  return `${project.name} · ${project.running ? `:${project.port}` : "stopped"}`;
}

function validCommand(value) {
  return typeof value == "string" && !!value.trim() && value.length <= 65536 && !value.includes("\0");
}

function validProject(project) {
  return project && typeof project.cwd == "string" && project.cwd.startsWith("/") &&
    !project.cwd.includes("\0") && validCommand(project.command) &&
    Number.isInteger(project.port) && project.port > 0 && project.port < 65536;
}

function lsofFields(output) {
  return output.split("\0").map(field => field.replace(/^\n/, "")).filter(Boolean);
}

async function capture(command, args) {
  const proc = await lazy.Subprocess.call({ command, arguments: args, stderr: "pipe" });
  const read = async pipe => {
    let text = "";
    const decoder = new TextDecoder();
    for (;;) {
      const chunk = await pipe.read();
      if (!chunk.byteLength) {
        return text + decoder.decode();
      }
      text += decoder.decode(chunk, { stream: true });
    }
  };
  const [stdout] = await Promise.all([read(proc.stdout), read(proc.stderr), proc.wait()]);
  return stdout;
}

let native = null;
function darwin() {
  if (!native) {
    const { ctypes } = lazy;
    const lib = ctypes.open("/usr/lib/libSystem.B.dylib");
    native = {
      lib,
      uid: lib.declare("getuid", ctypes.default_abi, ctypes.uint32_t),
      sysctl: lib.declare("sysctl", ctypes.default_abi, ctypes.int, ctypes.int.ptr,
        ctypes.uint, ctypes.voidptr_t, ctypes.size_t.ptr, ctypes.voidptr_t, ctypes.size_t),
    };
  }
  return native;
}

// KERN_PROCARGS2 preserves the argv boundaries (ps's flattened command does
// not). Never parse that output as shell syntax, and never read its env tail.
function processArgv(pid) {
  const { ctypes } = lazy;
  const api = darwin();
  const mib = ctypes.int.array(3)([1, 49, pid]); // CTL_KERN, KERN_PROCARGS2
  const size = ctypes.size_t(2 * 1024 * 1024);
  const buffer = ctypes.uint8_t.array(Number(size.value))();
  if (api.sysctl(mib, 3, buffer, size.address(), null, 0)) {
    return null;
  }
  const bytes = new Uint8Array(Number(size.value));
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = buffer[i];
  }
  return parseProcessArgv(bytes);
}

export function parseProcessArgv(bytes) {
  if (bytes.length < 5) {
    return null;
  }
  const argc = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getInt32(0, true);
  if (argc < 1 || argc > 4096) {
    return null;
  }
  let offset = bytes.indexOf(0, 4) + 1; // executable path, followed by padding
  if (offset <= 4) {
    return null;
  }
  while (bytes[offset] === 0) {
    offset++;
  }
  const argv = [];
  const decoder = new TextDecoder("utf-8", { fatal: true });
  for (let i = 0; i < argc; i++) {
    const end = bytes.indexOf(0, offset);
    if (end < 0) {
      return null;
    }
    argv.push(decoder.decode(bytes.subarray(offset, end)));
    offset = end + 1;
  }
  return argv;
}

async function processInfo(pid) {
  if (!Number.isInteger(pid) || pid <= 1 || pid == Services.appinfo.processID) {
    return null;
  }
  const argv = processArgv(pid);
  if (!argv?.length) {
    return null;
  }
  const fields = lsofFields(await capture("/usr/sbin/lsof", ["-a", "-p", String(pid), "-d", "cwd", "-F0n"]));
  const cwd = fields.find(field => field[0] == "n")?.slice(1);
  if (!cwd?.startsWith("/")) {
    return null;
  }
  const [parent, group] = (await capture("/bin/ps", ["-p", String(pid), "-o", "ppid=", "-o", "pgid="]))
    .trim().split(/\s+/).map(Number);
  if (!Number.isInteger(group) || group <= 0) {
    return null;
  }
  return { pid, parent, group, cwd, argv, shell: SHELLS.has(PathUtils.filename(argv[0]).replace(/^-/, "")) };
}

async function discover(ports) {
  if (LocalProjectsTesting.discover) {
    return LocalProjectsTesting.discover(ports);
  }
  if (AppConstants.platform != "macosx" || !ports.length) {
    return new Map();
  }
  const output = await capture("/usr/sbin/lsof", ["-nP", "-a", "-u", String(darwin().uid()),
    `-iTCP:${ports.join(",")}`, "-sTCP:LISTEN", "-F0pn"]);
  const listeners = new Map();
  let pid = null;
  for (const field of lsofFields(output)) {
    if (field[0] == "p") {
      pid = Number(field.slice(1));
    } else if (field[0] == "n") {
      const port = Number(/:(\d+)$/.exec(field)?.[1]);
      if (ports.includes(port) && pid) {
        listeners.set(port, pid);
      }
    }
  }
  const infos = new Map();
  const info = async id => {
    if (!infos.has(id)) {
      infos.set(id, processInfo(id).catch(() => null));
    }
    return infos.get(id);
  };
  const result = new Map();
  await Promise.all([...listeners].map(async ([port, listener]) => {
    let launch = await info(listener);
    if (!launch) {
      return;
    }
    if (launch.shell) {
      return;
    }
    let ancestor = launch;
    // npm/pnpm -> sh -> node is common. A shell is a boundary unless its
    // parent is a launcher in this same folder; never capture an interactive
    // shell, an unrelated cwd, or Whimsy itself as a restart command.
    for (let depth = 0; depth < 12; depth++) {
      const parent = await info(ancestor.parent);
      if (!parent || parent.cwd != launch.cwd || parent.group != launch.group) {
        break;
      }
      if (parent.shell && !parent.argv.includes("-c")) {
        break;
      }
      ancestor = parent;
      if (!parent.shell) {
        launch = parent;
      }
    }
    const command = launch.argv.map(quoteArg).join(" ");
    if (validCommand(command)) {
      result.set(port, { cwd: launch.cwd, command });
    }
  }));
  return result;
}

export function projectLaunchOptions(project) {
  // SHELL is inherited from the user's login session. -l loads its login
  // environment (including PATH); cwd and command are separate argv values.
  const shell = Services.env.get("SHELL") || "/bin/zsh";
  if (!shell.startsWith("/") || shell.includes("\0")) {
    throw new Error("Invalid login shell");
  }
  return {
    command: "/bin/bash",
    arguments: ["-c", PROJECT_SUPERVISOR, "whimsy-local-project", shell, "-l", "-c", project.command],
    workdir: project.cwd,
    environment: lazy.Subprocess.getEnvironment(),
    stderr: "pipe",
  };
}

async function spawn(project) {
  if (LocalProjectsTesting.spawn) {
    return LocalProjectsTesting.spawn({ ...project });
  }
  const proc = await lazy.Subprocess.call(projectLaunchOptions(project));
  try {
    // A byte stream lets us preserve UTF-8 sequences across chunk boundaries.
    const decoder = new TextDecoder();
    let initial = "";
    while (!initial.includes("\n")) {
      const bytes = await proc.stdout.read();
      if (!bytes?.byteLength) {
        throw new Error("Project supervisor exited before launch");
      }
      initial += decoder.decode(bytes, { stream: true });
      if (initial.length > 128) {
        throw new Error("Invalid project process group");
      }
    }
    if (!/^[1-9]\d*\n$/.test(initial)) {
      throw new Error("Invalid project process group");
    }
    await proc.stdin.write("start\n");
    await proc.stdin.close();
    return {
      stdout: proc.stdout,
      stderr: proc.stderr,
      wait: () => proc.wait(),
      // TERM runs the supervisor's trap; killing only npm would orphan node.
      stop: () => proc.kill(),
    };
  } catch (e) {
    await proc.stdin.close().catch(() => {});
    await proc.kill();
    await Promise.allSettled([proc.stdout.close(), proc.stderr.close()]);
    throw e;
  }
}

export const WhimsyLocalProjects = {
  _projects: new Map(),
  _runs: new Map(),
  _operations: new Map(),
  _listeners: new Set(),
  _loaded: null,
  _saving: Promise.resolve(),
  _shutdownRegistered: false,

  get enabled() {
    return Services.prefs.getBoolPref(LOCAL_PROJECTS_PREF, true) &&
      Services.prefs.getBoolPref("whimsy.feature.live-folders-local-servers", true);
  },

  get path() {
    return PathUtils.join(PathUtils.profileDir, STORE);
  },

  async load() {
    if (!this._shutdownRegistered) {
      this._shutdownRegistered = true;
      lazy.AsyncShutdown.profileBeforeChange.addBlocker("Whimsy local project process groups", async () => {
        await Promise.all([...this._operations.values()].map(op => op.catch(() => {})));
        await Promise.all([...this._runs.keys()].map(cwd => this.stop(cwd)));
        await this._saving.catch(() => {});
      });
    }
    this._loaded ??= (async () => {
      let rows = [];
      try {
        rows = LocalProjectsTesting.read ? await LocalProjectsTesting.read() : await IOUtils.readJSON(this.path);
      } catch (e) {
        if (!e.name?.includes("NotFound")) {
          console.error("Whimsy: read local projects", e);
        }
      }
      for (const row of Array.isArray(rows) ? rows : []) {
        if (validProject(row)) {
          this._projects.set(row.cwd, { cwd: row.cwd, command: row.command,
            port: row.port, name: PathUtils.filename(row.cwd), running: false, ready: false,
            approved: Array.isArray(row.approved) ? row.approved.filter(validCommand) :
              (row.approved === row.command ? [row.command] : []) });
        }
      }
    })();
    return this._loaded;
  },

  save() {
    const rows = [...this._projects.values()].map(({ cwd, command, port, approved }) =>
      ({ cwd, command, port, approved: [...approved] }));
    const write = () => LocalProjectsTesting.write ? LocalProjectsTesting.write(rows) :
      IOUtils.writeJSON(this.path, rows, { mode: 0o600, tmpPath: `${this.path}.tmp` });
    const saved = this._saving.catch(() => {}).then(write);
    this._saving = saved;
    return saved;
  },

  subscribe(listener) {
    this._listeners.add(listener);
    return () => this._listeners.delete(listener);
  },

  changed() {
    for (const listener of this._listeners) {
      try {
        listener();
      } catch (e) {
        console.error("Whimsy: local project listener", e);
      }
    }
  },

  get(cwd) {
    return this._projects.get(cwd);
  },

  async observe(items) {
    if (!this.enabled) {
      return items;
    }
    await this.load();
    const before = JSON.stringify([...this._projects.values()]);
    let found = new Map();
    try {
      found = await discover(items.map(item => item.port));
    } catch (e) {
      console.error("Whimsy: discover local projects", e);
    }
    const seen = new Set();
    const unowned = [];
    for (const item of items) {
      const identity = found.get(item.port);
      if (!identity || !validProject({ ...identity, port: item.port })) {
        unowned.push(item);
        continue;
      }
      const old = this._projects.get(identity.cwd);
      // A running owned command stays its approved command even when the
      // listener is a descendant with a different argv.
      const command = this._runs.has(identity.cwd) ? old.command : identity.command;
      const project = { cwd: identity.cwd, command, port: item.port,
        name: PathUtils.filename(identity.cwd), running: true, ready: true,
        approved: old?.approved || [] };
      this._projects.set(project.cwd, project);
      seen.add(project.cwd);
    }
    for (const project of this._projects.values()) {
      project.running = seen.has(project.cwd) || this._runs.has(project.cwd);
      project.ready = seen.has(project.cwd);
    }
    if (before != JSON.stringify([...this._projects.values()])) {
      await this.save();
      this.changed();
    }
    return [...unowned, ...this.items()].sort((a, b) => a.port - b.port);
  },

  items() {
    return [...this._projects.values()].map(project => ({
      id: `project:${encodeURIComponent(project.cwd)}`,
      project: project.cwd,
      port: project.port,
      title: projectLabel(project),
      url: `http://localhost:${project.port}/`,
      running: project.running,
      ready: project.ready,
    }));
  },

  // An operation per cwd serializes double clicks, approval, Stop, and
  // Restart. Restart waits for the old group's exit AND its drained pipes.
  operation(cwd, action) {
    const promise = (this._operations.get(cwd) ?? Promise.resolve()).catch(() => {}).then(action);
    this._operations.set(cwd, promise);
    promise.finally(() => {
      if (this._operations.get(cwd) === promise) {
        this._operations.delete(cwd);
      }
    }).catch(() => {});
    return promise;
  },

  start(cwd, win) {
    return this.operation(cwd, () => this._start(cwd, win));
  },

  async _start(cwd, win) {
    if (!this.enabled || win?.closed || !win) {
      return false;
    }
    await this.load();
    const project = this.get(cwd);
    if (!validProject(project) || project.running || this._runs.has(cwd)) {
      return false;
    }
    const command = project.command;
    if (!project.approved.includes(command)) {
      const options = { title: `${project.name} isn’t running`,
        body: `${project.cwd}\n\n${command}\n\nRuns only commands you typed or approved`,
        accept: "Start", cancelDefault: true };
      const accepted = LocalProjectsTesting.confirm ? await LocalProjectsTesting.confirm(win, options) :
        await lazy.WhimsyPanels.confirm(win, options);
      // Discovery or a pref change while the sheet was open can't approve
      // a different command, cwd, or a command from another window.
      if (!accepted || !this.enabled || win.closed || this.get(cwd)?.command !== command) {
        return false;
      }
      this.get(cwd).approved.push(command);
      await this.save(); // approval must be durable before executing
    }
    if (!this.enabled || win.closed || this.get(cwd)?.command !== command || this.get(cwd).running) {
      return false;
    }
    const run = { lines: [], process: null, done: null };
    const launch = { ...this.get(cwd) };
    const proc = await spawn(launch);
    this._projects.set(cwd, launch);
    run.process = proc;
    this._runs.set(cwd, run);
    this.get(cwd).running = true;
    this.get(cwd).ready = false;
    const drains = Promise.all([this.readLog(cwd, run, proc.stdout, false), this.readLog(cwd, run, proc.stderr, true)]);
    run.done = (async () => {
      try {
        await proc.wait();
        await drains;
      } finally {
        if (this._runs.get(cwd) === run) {
          this._runs.delete(cwd);
          this.get(cwd).running = false;
          this.changed();
        }
      }
    })();
    run.done.catch(e => console.error("Whimsy: local project exit", e));
    this.changed();
    return true;
  },

  stop(cwd) {
    return this.operation(cwd, () => this._stop(cwd));
  },

  async _stop(cwd) {
    const run = this._runs.get(cwd);
    if (!run) {
      return false; // never signal a discovered, externally owned process
    }
    await run.process.stop();
    await run.done;
    return true;
  },

  restart(cwd, win) {
    return this.operation(cwd, async () => {
      if (!this._runs.has(cwd)) {
        return false;
      }
      await this._stop(cwd);
      return this._start(cwd, win);
    });
  },

  appendLog(cwd, run, text, stderr) {
    // Strip terminal control sequences; never interpret terminal markup.
    const clean = text.replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, "").replace(/[\x00-\x08\x0b-\x1f\x7f]/g, "").slice(0, MAX_LINE);
    run.lines.push({ text: clean, error: stderr || /\b(error|exception|fatal|failed|traceback)\b/i.test(clean) });
    if (run.lines.length > MAX_LINES) {
      run.lines.splice(0, run.lines.length - MAX_LINES);
    }
    this.changed();
  },

  async readLog(cwd, run, pipe, stderr) {
    const decoder = new TextDecoder();
    let pending = "";
    try {
      for (;;) {
        const bytes = await pipe.read();
        if (!bytes?.byteLength) {
          break;
        }
        pending += decoder.decode(bytes, { stream: true });
        const lines = pending.split(/\r\n|[\n\r]/);
        pending = lines.pop();
        for (const line of lines) {
          this.appendLog(cwd, run, line, stderr);
        }
        if (pending.length >= MAX_LINE) {
          this.appendLog(cwd, run, pending, stderr);
          pending = "";
        }
      }
      pending += decoder.decode();
      if (pending) {
        this.appendLog(cwd, run, pending, stderr);
      }
    } catch (e) {
      this.appendLog(cwd, run, String(e), true);
    }
  },

  formatErrors(cwd, url, errors = []) {
    const project = this.get(cwd);
    if (!project) {
      return "";
    }
    const page = errors.filter(value => typeof value == "string").slice(-MAX_LINES).join("\n");
    const logs = this._runs.get(cwd)?.lines.filter(line => line.error).map(line => line.text).join("\n") || "";
    return `Project: ${project.name}\nFolder: ${project.cwd}\nCommand: ${project.command}\nPage: ${url}\n\nConsole errors:\n${page}\n\nLog errors:\n${logs}`;
  },
};
