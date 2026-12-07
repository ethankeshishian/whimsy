#!/usr/bin/env python3
"""Fresh-profile macOS browser benchmarks. Never connects to an existing browser."""
import argparse
from datetime import datetime, timezone
import html
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import math
import os
from pathlib import Path
import platform
import re
import shutil
import signal
import socket
import statistics
import struct
import subprocess
import sys
import tempfile
import threading
import time
import traceback
from urllib.parse import parse_qs, urlsplit
import uuid
import zlib

try:
    from .mn import Client
except ImportError:
    from mn import Client

ROOT = Path(__file__).resolve().parents[3]
METRICS = ("cold_launch_ms", "new_tab_fcp_ms", "tab_switch_ms", "new_window_ms",
           "memory_mb", "idle_wakeups_per_s", "idle_cpu_pct", "speedometer")
# Copied from realcheck-launch-reference.sh; no automation/security bypass prefs.
QUIET_PREFS = {
    "browser.shell.checkDefaultBrowser": False,
    "app.update.auto": False,
    "app.update.enabled": False,
    "datareporting.policy.dataSubmissionEnabled": False,
    "browser.aboutwelcome.enabled": False,
    "browser.startup.homepage_override.mstone": "ignore",
    "browser.startup.page": 0,
    "app.update.disabledForTesting": True,
    "app.update.url.override": "http://127.0.0.1:1/",
    "app.update.background.enabled": False,
    "app.update.checkInstallTime": False,
    "services.settings.server": "http://127.0.0.1:1/",
    "app.normandy.enabled": False,
    "browser.safebrowsing.update.enabled": False,
    "network.connectivity-service.enabled": False,
    "network.captive-portal-service.enabled": False,
    "browser.region.network.url": "",
    "extensions.update.enabled": False,
    "toolkit.telemetry.enabled": False,
    "media.gmp-manager.url": "http://127.0.0.1:1/",
    "media.gmp-manager.updateEnabled": False,
    "media.gmp-gmpopenh264.autoupdate": False,
    "media.gmp-widevinecdm.autoupdate": False,
    "extensions.blocklist.enabled": False,
}
RESERVED_PREFS = {"marionette.port", "network.dns.localDomains", "marionette.enabled"}
CHROME = """
const win = Services.wm.getMostRecentWindow('navigator:browser');
const gb = win?.gBrowser;
"""
ROWS = [
    ("memory_mb_1", "Memory, 1 tab: footprint (MB)"),
    ("memory_mb_10", "Memory, 10 tabs: footprint (MB)"),
    ("memory_mb_20", "Memory, 20 tabs: footprint (MB)"),
    ("memory_mb_back_to_1", "Memory, back to 1 tab: footprint (MB)"),
    ("rss_mb_1", "Memory, 1 tab: RSS sum (MB)"),
    ("rss_mb_10", "Memory, 10 tabs: RSS sum (MB)"),
    ("rss_mb_20", "Memory, 20 tabs: RSS sum (MB)"),
    ("rss_mb_back_to_1", "Memory, back to 1 tab: RSS sum (MB)"),
    ("processes_20", "Processes at 20 tabs"),
    ("cold_launch_ms", "Cold launch, process start to first paint (ms)"),
    ("session_restored_ms", "Launch, spawn to session restored (ms)"),
    ("new_tab_fcp_ms", "New tab to first contentful paint (ms)"),
    ("tab_switch_ms", "Tab switch to shown (ms)"),
    ("new_window_ms", "New window to first paint (ms)"),
    ("idle_wakeups_per_s_1", "Idle wakeups/s, 1 tab"),
    ("idle_wakeups_per_s_20", "Idle wakeups/s, 20 tabs"),
    ("idle_cpu_pct_1", "Idle CPU %, 1 tab"),
    ("idle_cpu_pct_20", "Idle CPU %, 20 tabs"),
    ("speedometer", "Speedometer 3.1"),
]


def command(args, timeout=30):
    result = subprocess.run(args, capture_output=True, text=True, timeout=timeout,
                            env={**os.environ, "LC_ALL": "C"})
    if result.returncode:
        raise RuntimeError(f"{args[0]} exited {result.returncode}: {result.stderr.strip()[:800]}")
    return result.stdout


def extra_prefs(value):
    """CSV-like k=v list; quoted JSON strings may contain commas."""
    prefs = {}
    decoder = json.JSONDecoder()
    remaining = value.strip()
    while remaining:
        key, sep, tail = remaining.partition("=")
        key = key.strip()
        if not sep or not re.fullmatch(r"[A-Za-z0-9_.-]+", key):
            raise argparse.ArgumentTypeError("prefs must be comma-separated name=value pairs")
        tail = tail.lstrip()
        if tail.startswith('"'):
            try:
                parsed, end = decoder.raw_decode(tail)
            except ValueError as error:
                raise argparse.ArgumentTypeError(str(error)) from error
            rest = tail[end:].lstrip()
            if rest and not rest.startswith(","):
                raise argparse.ArgumentTypeError("expected comma after quoted pref value")
        else:
            raw, comma, rest = tail.partition(",")
            raw = raw.strip()
            try:
                parsed = json.loads(raw)
            except ValueError:
                parsed = raw
            rest = comma + rest
        if not isinstance(parsed, (str, bool, int)) or isinstance(parsed, int) and not isinstance(parsed, bool) and not -(2**31) <= parsed < 2**31:
            raise argparse.ArgumentTypeError("pref values must be strings, booleans, or 32-bit integers")
        if key in RESERVED_PREFS:
            raise argparse.ArgumentTypeError(f"{key} is managed by the harness")
        prefs[key] = parsed
        remaining = rest[1:].strip() if rest else ""
    return prefs


def feature_prefs():
    # Deliberately parse only this repo's simple '- name:' YAML format; no PyYAML needed.
    prefs = {}
    files = sorted((ROOT / "prefs/whimsy").glob("*.yaml"))
    for path in files:
        for name in re.findall(r'^\s*-\s*name:\s*[\'\"]?(whimsy\.feature\.[\w.-]+)',
                               path.read_text(), re.MULTILINE):
            prefs[name] = False
    if not prefs:
        raise ValueError(f"no feature pref names found under {ROOT / 'prefs/whimsy'}")
    return prefs


def png_image():
    def chunk(kind, data):
        return struct.pack("!I", len(data)) + kind + data + struct.pack("!I", zlib.crc32(kind + data))
    rows = b"".join(b"\0" + bytes((50 + y % 120, 110, 180)) * 640 for y in range(320))
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack("!2I5B", 640, 320, 8, 2, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(rows)) + chunk(b"IEND", b""))


class Pages:
    """Loopback server, addressed through a public-looking hostname in Gecko."""
    def __enter__(self):
        self.records = {}
        self.condition = threading.Condition()
        owner = self
        image = png_image()

        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *_):
                pass

            def do_GET(self):
                parts = urlsplit(self.path)
                if parts.path == "/image.png":
                    body, mime = image, "image/png"
                elif parts.path == "/" or re.fullmatch(r"/page/(?:[1-9]|[12][0-9]|30)", parts.path):
                    token = parse_qs(parts.query).get("token", [""])[0]
                    body = owner.page(parts.path, token).encode()
                    mime = "text/html; charset=utf-8"
                else:
                    self.send_error(404)
                    return
                self.send_response(200)
                self.send_header("Content-Type", mime)
                self.send_header("Content-Length", str(len(body)))
                self.send_header("Cache-Control", "no-store")
                self.end_headers()
                self.wfile.write(body)

            def do_POST(self):
                if self.path != "/report":
                    self.send_error(404)
                    return
                size = int(self.headers.get("Content-Length", "0"))
                if not 0 < size < 4096:
                    self.send_error(400)
                    return
                report = json.loads(self.rfile.read(size))
                with owner.condition:
                    if report.get("token") in owner.records:
                        owner.records[report["token"]].update(report)
                        owner.condition.notify_all()
                self.send_response(204)
                self.end_headers()

        self.server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.server.daemon_threads = True
        self.url = f"http://perf.example.com:{self.server.server_port}"
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()
        return self

    def page(self, title, token):
        return """<!doctype html><meta charset="utf-8"><title>Perf %s</title>
<script>
const token = %s;
function report(data) {
  fetch('/report', {method:'POST', body:JSON.stringify({token, ...data})});
}
new PerformanceObserver((list, observer) => {
  const fcp = list.getEntries().find(e => e.name === 'first-contentful-paint');
  if (fcp) {
    report({fcp_start_ms:fcp.startTime, time_origin_ms:performance.timeOrigin,
            content_clock_ms:performance.timeOrigin + performance.now()});
    observer.disconnect();
  }
}).observe({type:'paint', buffered:true});
addEventListener('load', () => report({loaded:true}), {once:true});
</script>
<style>body{font:18px system-ui;max-width:900px;margin:32px auto;background:#f4f6fb;color:#243047}
section{padding:12px}img{width:640px;height:320px}a{color:#184fa0}</style>
<h1>Whimsy performance test %s</h1>%s""" % (
            html.escape(title), json.dumps(token), html.escape(title),
            "".join(f'<section><h2>Section {i}</h2><p>'
                    + "A repeatable page with text, images, and ordinary navigation links. " * 12
                    + f'</p><img src="/image.png?section={i}" width="640" height="320" alt="Landscape {i}">'
                    + f'<p><a href="/page/{i+1}">Next page</a></p></section>' for i in range(8)))

    def target(self, index):
        token = uuid.uuid4().hex
        with self.condition:
            self.records[token] = {}
        return f"{self.url}/page/{index % 30 + 1}?token={token}", token

    def wait(self, token, timeout=60):
        with self.condition:
            ok = self.condition.wait_for(lambda: self.records[token].get("loaded")
                                          and "fcp_start_ms" in self.records[token], timeout)
            record = self.records.pop(token)
        if not ok and not record.get("loaded"):
            raise TimeoutError(f"page did not report load and FCP within {timeout}s: {record}")
        record["paint_timeout"] = not ok
        return record

    def __exit__(self, *_):
        self.server.shutdown()
        self.server.server_close()
        self.thread.join(timeout=2)


# The content clock is navigation-relative; ChromeUtils.now() is process-relative.
# A request/reply bracket aligns them without assuming process wall-clock origins
# agree. HTTP report receipt time is never used as the FCP timestamp.
OPEN_PAGE = r"""
const [url, token] = arguments;
const principal = Services.scriptSecurityManager.getSystemPrincipal();
const start = ChromeUtils.now();
const startEpoch = win.performance.timeOrigin + win.performance.now();
const tab = gb.addTab(url, {triggeringPrincipal: principal});
win.__whimsyPerf.tabs.push(tab);
gb.selectedTab = tab;
const mm = tab.linkedBrowser.messageManager;
const name = 'WhimsyPerf:' + token;
const state = {tab, mm, name, start, startEpoch, firstPaint: null};
(win.__whimsyPerf.pages ??= {})[token] = state;
state.listener = message => {
  if (message.data.kind === 'paint' && state.firstPaint === null)
    state.firstPaint = ChromeUtils.now();
  if (message.data.kind === 'clock') state.clockReply?.(message.data);
};
mm.addMessageListener(name, state.listener);
const frame = function(name, url) {
  let painted = false;
  function paint(event) {
    if (painted || content.location.href !== url || event.target !== content) return;
    painted = true;
    sendAsyncMessage(name, {kind:'paint'});
    removeEventListener('MozAfterPaint', paint, true);
  }
  function clock(message) {
    if (content.location.href !== url) return;
    const origin = content.performance.timeOrigin;
    const now = content.performance.now();
    sendAsyncMessage(name, {kind:'clock', sequence:message.data.sequence, time_origin_ms:origin,
                           content_clock_ms:origin + now, content_now_ms:now});
  }
  function stop() {
    removeEventListener('MozAfterPaint', paint, true);
    removeMessageListener(name + ':clock', clock);
    removeMessageListener(name + ':stop', stop);
  }
  addEventListener('MozAfterPaint', paint, true);
  addMessageListener(name + ':clock', clock);
  addMessageListener(name + ':stop', stop);
};
state.frameURL = 'data:application/javascript,' + encodeURIComponent(
  '(' + frame.toString() + ')(' + JSON.stringify(name) + ',' + JSON.stringify(url) + ')');
mm.loadFrameScript(state.frameURL, true);
return true;
"""

PAGE_CLOCK = r"""
const state = win.__whimsyPerf.pages[arguments[0]];
const clocks = [];
for (let i = 0; i < 3; i++) {
  const sequence = i;
  const reading = await new Promise(resolve => {
    const timer = win.setTimeout(() => { state.clockReply = null; resolve(null); }, 2000);
    state.clockReply = data => {
      if (data.sequence !== sequence) return;
      const end = ChromeUtils.now();
      win.clearTimeout(timer); state.clockReply = null;
      resolve({...data, parent_before_ms:begin, parent_after_ms:end});
    };
    const begin = ChromeUtils.now();
    state.mm.sendAsyncMessage(state.name + ':clock', {sequence});
  });
  if (reading) clocks.push(reading);
}
return {parent_open_ms:state.start, parent_open_epoch_ms:state.startEpoch,
        parent_observed_ms:ChromeUtils.now(), clocks,
        parent_first_paint_ms:state.firstPaint};
"""

FINISH_PAGE = r"""
const [token, remove] = arguments;
const state = win.__whimsyPerf.pages[token];
try {
  state.mm.sendAsyncMessage(state.name + ':stop');
  state.mm.removeMessageListener(state.name, state.listener);
  state.mm.removeDelayedFrameScript(state.frameURL);
} finally {
  delete win.__whimsyPerf.pages[token];
  if (remove) {
    gb.removeTab(state.tab, {animate:false, skipPermitUnload:true});
    win.__whimsyPerf.tabs = win.__whimsyPerf.tabs.filter(t => t.isConnected);
  }
}
return true;
"""


def fcp_measurement(report, timing):
    """Map the content navigation origin into the parent's monotonic clock."""
    reason = "content clock unavailable or no FCP entry"
    clocks = timing["clocks"]
    if clocks and "fcp_start_ms" in report:
        clock = min(clocks, key=lambda c: c["parent_after_ms"] - c["parent_before_ms"])
        rtt = clock["parent_after_ms"] - clock["parent_before_ms"]
        midpoint = (clock["parent_before_ms"] + clock["parent_after_ms"]) / 2
        # The subtraction cancels the content's epoch offset (including any
        # cross-process skew), leaving navigation age at the clock exchange.
        navigation = midpoint - (clock["content_clock_ms"] - clock["time_origin_ms"])
        delay = navigation - timing["parent_open_ms"]
        elapsed = delay + report["fcp_start_ms"]
        same_origin = abs(clock["time_origin_ms"] - report["time_origin_ms"]) <= 1
        if (same_origin and 0 <= rtt <= 10 and delay >= 0
                and math.isfinite(elapsed) and 0 < elapsed
                <= timing["parent_observed_ms"] - timing["parent_open_ms"] + rtt / 2):
            return {"ms": elapsed, "method": "content_fcp_parent_monotonic_alignment",
                    "open_to_navigation_ms": delay, "fcp_start_ms": report["fcp_start_ms"],
                    "clock_round_trip_ms": rtt, "clock_uncertainty_ms": rtt / 2}
        reason = f"clock alignment rejected: round trip={rtt}, navigation delay={delay}, same origin={same_origin}"
    paint = timing.get("parent_first_paint_ms")
    if paint is not None:
        elapsed = paint - timing["parent_open_ms"]
        if math.isfinite(elapsed) and elapsed > 0:
            return {"ms": elapsed, "method": "parent_content_moz_after_paint_receipt",
                    "reason": reason}
    raise RuntimeError(f"FCP unavailable and no browser-specific MozAfterPaint: {reason}")


class Browser:
    def __init__(self, binary, prefs):
        self.binary, self.prefs = binary, prefs
        self.process = self.client = None
        self.profile = None
        self.cleanup_errors = []
        self.page_samples = []

    def __enter__(self):
        self.profile = Path(tempfile.mkdtemp(prefix="whimsy-perf-"))
        try:
            with socket.socket() as reservation:
                reservation.bind(("127.0.0.1", 0))
                port = reservation.getsockname()[1]
                prefs = {**QUIET_PREFS, **self.prefs, "marionette.port": port,
                         "network.dns.localDomains": "perf.example.com"}
                (self.profile / "user.js").write_text("".join(
                    f"user_pref({json.dumps(k)}, {json.dumps(v)});\n" for k, v in sorted(prefs.items())))
            # A new session isolates the process group from the owner's browser and this runner.
            with (self.profile / "browser.log").open("wb") as log:
                self.spawn_epoch_ms = time.time() * 1000
                self.process = subprocess.Popen(
                    [str(self.binary), "-no-remote", "--new-instance", "-profile", str(self.profile), "-marionette"],
                    stdout=log, stderr=subprocess.STDOUT, start_new_session=True,
                    env={**os.environ, "MOZ_REMOTE_ALLOW_SYSTEM_ACCESS": "1"})
            self.initial_tree = process_tree(self.process.pid)
            deadline = time.monotonic() + 90
            last_error = None
            while time.monotonic() < deadline:
                if self.process.poll() is not None:
                    raise RuntimeError(f"browser exited {self.process.returncode}")
                # Avoid connecting to anyone else if the released free port was raced.
                listener = subprocess.run(
                    ["/usr/sbin/lsof", "-nP", "-a", f"-iTCP:{port}", "-sTCP:LISTEN", "-t"],
                    capture_output=True, text=True, timeout=5)
                owners = {int(pid) for pid in listener.stdout.split() if pid.isdecimal()}
                if owners and owners != {self.process.pid}:
                    raise RuntimeError("refusing Marionette connection: port belongs to another process")
                if not owners:
                    last_error = listener.stderr.strip() or "own Marionette listener not ready"
                    time.sleep(0.1)
                    continue
                try:
                    self.client = Client(port, timeout=10)
                    self.client.socket.settimeout(120)
                    capabilities = self.client.session.get("capabilities", {})
                    if capabilities.get("moz:processID") != self.process.pid:
                        raise RuntimeError("Marionette process ID does not match the launched browser")
                    break
                except (OSError, ConnectionError) as error:
                    last_error = error
                    time.sleep(0.1)
            else:
                raise TimeoutError(f"Marionette did not start: {last_error}")
            deadline = time.monotonic() + 60
            while time.monotonic() < deadline:
                info = self.js("""
const s = Services.startup.getStartupInfo();
return {process: s.process?.getTime(), firstPaint: s.firstPaint?.getTime(),
        sessionRestored: s.sessionRestored?.getTime(), ready:!!win?.gBrowser};
""")
                if info["ready"] and info.get("firstPaint") and info.get("sessionRestored"):
                    self.startup = info
                    break
                time.sleep(0.1)
            else:
                raise TimeoutError("startup firstPaint/sessionRestored timestamps unavailable")
            self.js("""
win.resizeTo(1440, 900); win.focus();
win.__whimsyPerf = {tabs: Array.from(gb.tabs)};
return true;
""")
            return self
        except BaseException:
            log = (self.profile / "browser.log").read_text(errors="replace") if (self.profile / "browser.log").exists() else ""
            if log:
                print("Browser startup log (tail):\n" + log[-3000:], file=sys.stderr)
            self.__exit__()
            raise

    def js(self, source, args=None):
        return self.client.execute(CHROME + source, args)

    def async_js(self, source, args=None, timeout=30000):
        script = (CHROME + "const done = arguments[arguments.length-1];\n"
                  + "(async () => {\n" + source
                  + "\n})().then(done, e => done({perf_error: String(e), stack: e.stack}));")
        result = self.client.execute(script, args, asynchronous=True, timeout=timeout)
        if isinstance(result, dict) and "perf_error" in result:
            raise RuntimeError(result["perf_error"])
        return result

    def open_page(self, pages, index):
        attempts = []
        sample = {"attempts": attempts}
        self.page_samples.append(sample)
        for attempt in range(2):
            url, token = pages.target(index)
            self.js(OPEN_PAGE, [url, token])
            retry = False
            try:
                report = pages.wait(token)
                timing = self.async_js(PAGE_CLOCK, [token], timeout=15000)
                detail = {"report": report, **timing}
                attempts.append(detail)
                retry = report["paint_timeout"] and attempt == 0
                if retry:
                    detail["retry_reason"] = "loaded page did not report FCP within 60s"
                    continue
                sample.update(fcp_measurement(report, timing))
                return sample
            finally:
                # A retried tab must not change the requested memory/idle tab count.
                try:
                    self.js(FINISH_PAGE, [token, retry])
                except Exception as error:
                    message = f"page observer cleanup: {type(error).__name__}: {error}"
                    self.cleanup_errors.append(message)
                    print("Teardown: " + message, file=sys.stderr)
                    if retry:
                        raise  # Cannot safely retry if the previous tab stayed open.

    def keep_tabs(self, count):
        self.js("""
const keep = win.__whimsyPerf.tabs.filter(t => t.isConnected).slice(-arguments[0]);
gb.selectedTab = keep[0];
for (const tab of Array.from(gb.tabs)) if (!keep.includes(tab))
  gb.removeTab(tab, {animate:false, skipPermitUnload:true});
win.__whimsyPerf.tabs = keep;
return true;
""", [count])

    def __exit__(self, *_):
        def cleanup(action, callback):
            try:
                callback()
            except Exception as error:
                message = f"{action}: {type(error).__name__}: {error}"
                self.cleanup_errors.append(message)
                print("Teardown: " + message, file=sys.stderr)

        if self.client:
            cleanup("close Marionette socket", self.client.close)
        if self.process:
            cleanup("terminate owned process tree", lambda: terminate_tree(
                self.process, getattr(self, "initial_tree", {})))
        if self.profile:
            cleanup("remove temporary profile", lambda: shutil.rmtree(self.profile))


def process_tree(root, missing_ok=False):
    rows = {}
    # -A includes helpers with a different process group; walk ppid recursively.
    for line in command(["/bin/ps", "-A", "-o", "pid=,ppid=,pgid=,rss=,time=,lstart="]).splitlines():
        fields = line.split(maxsplit=5)
        if len(fields) == 6:
            pid, parent, group, rss = map(int, fields[:4])
            days, separator, clock = fields[4].partition("-")
            pieces = (clock if separator else days).split(":")
            cpu = (int(days) * 86400 if separator else 0) + sum(
                float(p) * 60**i for i, p in enumerate(reversed(pieces)))
            rows[pid] = {"ppid": parent, "pgid": group, "rss_kb": rss, "cpu_s": cpu,
                         "started": fields[5]}
    owned = {pid for pid, row in rows.items() if pid == root or row["pgid"] == root}
    while True:
        more = {pid for pid, row in rows.items() if row["ppid"] in owned}
        if more <= owned:
            break
        owned |= more
    if not owned and not missing_ok:
        raise RuntimeError("benchmark process tree disappeared")
    return {pid: rows[pid] for pid in sorted(owned)}


def terminate_tree(process, initial):
    """Signal individual owned PIDs, rechecking identity before each signal."""
    errors = []
    try:
        tree = process_tree(process.pid, missing_ok=True)
    except Exception as error:
        tree = initial
        errors.append(f"process snapshot: {error}")
    if process.pid in tree and process.pid in initial:
        if tree[process.pid]["started"] != initial[process.pid]["started"]:
            raise RuntimeError("refusing teardown: launched PID was reused")

    def same_process(pid, row):
        result = subprocess.run(["/bin/ps", "-p", str(pid), "-o", "lstart="],
                                capture_output=True, text=True, timeout=5)
        return result.returncode == 0 and result.stdout.strip() == row["started"]

    def send(pid, row, sig):
        if pid <= 1 or pid == os.getpid():
            return
        try:
            if not same_process(pid, row):
                return
            os.kill(pid, sig)
        except ProcessLookupError:
            pass
        except PermissionError as error:
            try:
                alive = same_process(pid, row)
            except Exception:
                alive = True
            if alive:
                errors.append(f"PID {pid} signal {sig}: {error}")
        except Exception as error:
            errors.append(f"PID {pid} signal {sig}: {error}")

    # Retain the snapshot so reparented helpers are still ours after TERM.
    for pid, row in sorted(tree.items(), key=lambda item: item[0] == process.pid):
        send(pid, row, signal.SIGTERM)
    if process.pid not in tree:
        # Popen checks/reaps its own child before signaling, so this remains safe
        # even if ps was unavailable during startup or the child already exited.
        try:
            process.terminate()
        except ProcessLookupError:
            pass
        except PermissionError as error:
            if process.poll() is None:
                errors.append(f"terminate launched child: {error}")
    try:
        process.wait(timeout=2)
    except subprocess.TimeoutExpired:
        pass
    for pid, row in tree.items():
        send(pid, row, signal.SIGKILL)
    if process.pid not in tree:
        try:
            process.kill()
        except ProcessLookupError:
            pass
        except PermissionError as error:
            if process.poll() is None:
                errors.append(f"kill launched child: {error}")
    try:
        process.wait(timeout=10)
    except subprocess.TimeoutExpired as error:
        errors.append(str(error))
    if errors:
        raise RuntimeError("; ".join(errors))


def parse_footprints(raw, pids):
    """Read current per-process ledgers, never peak or shared-memory TOTAL."""
    pids = set(pids)
    sections = {}
    current = next(iter(pids)) if len(pids) == 1 else None
    for line in raw.splitlines():
        header = re.match(r"^.*\[(\d+)\]:", line)
        if header:
            current = int(header[1])
        value = re.fullmatch(r"\s*phys_footprint\s*[:=]?\s+([\d,]+(?:\.\d+)?)\s*([KMGT]?i?B)?\s*",
                             line, re.IGNORECASE)
        if value and current in pids:
            unit = (value[2] or "B").upper().replace("I", "")
            amount = float(value[1].replace(",", "")) * 1024 ** ("B", "KB", "MB", "GB", "TB").index(unit)
            if current in sections or not math.isfinite(amount):
                raise ValueError(f"invalid/duplicate phys_footprint for PID {current}")
            sections[current] = round(amount)
    if sections.keys() != pids:
        raise ValueError(f"missing phys_footprint ledger for PID(s) {sorted(pids - sections.keys())}")
    return sections


def memory(root):
    tree = process_tree(root)
    rss = sum(p["rss_kb"] for p in tree.values()) / 1024
    result = {"pids": list(tree), "rss_mb": rss, "processes": len(tree), "process_tree": tree,
              "memory_mb": None, "method": "phys_footprint_error", "footprint_queries": []}

    def query(pids):
        args = ["/usr/bin/footprint", "-f", "bytes", "--noCategories"]
        for pid in pids:
            args += ["-p", str(pid)]
        query_record = {"command": args}
        result["footprint_queries"].append(query_record)
        try:
            query_record["raw"] = command(args)
            return parse_footprints(query_record["raw"], pids)
        except (OSError, subprocess.SubprocessError, RuntimeError, ValueError) as error:
            query_record["error"] = f"{type(error).__name__}: {error}"
            return None

    # footprint's help permits repeated -p. Older variants may not emit separate
    # ledgers in a batch, so retry individually if the output cannot be mapped.
    footprints = query(list(tree))
    if footprints is None and len(tree) > 1:
        footprints = {}
        for pid in tree:
            value = query([pid])
            if value is not None:
                footprints.update(value)
    result["per_pid_footprint_bytes"] = footprints or {}
    if footprints is not None and footprints.keys() == tree.keys():
        result.update(memory_mb=sum(footprints.values()) / 2**20, method="phys_footprint_sum")
    else:
        result["error"] = "physical footprint unavailable: " + "; ".join(
            q["error"] for q in result["footprint_queries"] if "error" in q)
    return result


def parse_top_samples(raw):
    samples = []
    for line in raw.splitlines():
        if re.match(r"^\s*PID\s+%?CPU\s+IDLEW\b", line):
            samples.append({})
        elif samples:
            match = re.fullmatch(r"\s*(\d+)\s+([\d.]+)%?\s+(\d+)[+\-]?\s*", line)
            if match:
                pid, cpu, wakeups = match.groups()
                samples[-1][int(pid)] = {"cpu_pct": float(cpu), "idlew": int(wakeups)}
    return samples


def idle(root):
    before = process_tree(root)
    started = time.monotonic()
    # Sample all PIDs so newly spawned GPU/content descendants can be identified
    # by the second ps snapshot, without a stale top -pid filter or row limit.
    args = ["/usr/bin/top", "-l", "2", "-s", "60", "-c", "d", "-ncols", "512",
            "-n", "100000", "-stats", "pid,cpu,idlew"]
    reason = None
    raw = ""
    samples = []
    after = None
    try:
        raw = command(args, timeout=85)
        samples = parse_top_samples(raw)
        if len(samples) != 2 or not samples[-1]:
            raise ValueError("top did not return two PID/CPU/IDLEW samples")
        elapsed = time.monotonic() - started
        after = process_tree(root)
        per_pid = {pid: values for pid, values in samples[1].items() if pid in before or pid in after}
        if not after.keys() <= per_pid.keys():
            raise ValueError("top second sample is missing owned processes")
        if (set(after) != set(before)
                or any(after[p]["started"] != before[p]["started"] for p in before)):
            raise ValueError("process tree changed during top sample")
        # man top: -c d already counts events since the previous sample.
        # Do not difference IDLEW again, and divide the interval count just once.
        return {"idle_cpu_pct": sum(v["cpu_pct"] for v in per_pid.values()),
                "idle_wakeups_per_s": sum(v["idlew"] for v in per_pid.values()) / 60,
                "per_pid": per_pid, "process_tree_before": before, "process_tree_after": after,
                "method": "top_second_delta_sample", "sample_seconds": 60,
                "wall_seconds": elapsed, "pids": list(before), "command": args,
                "raw_top": raw}
    except (OSError, subprocess.SubprocessError, RuntimeError, ValueError) as error:
        reason = str(error)
    time.sleep(max(0, 60 - (time.monotonic() - started)))
    after = after if after is not None else process_tree(root)
    elapsed = time.monotonic() - started
    common = {p for p in before.keys() & after.keys() if before[p]["started"] == after[p]["started"]}
    cpu_seconds = sum(max(0, after[p]["cpu_s"] - before[p]["cpu_s"]) for p in common)
    return {"idle_cpu_pct": cpu_seconds / elapsed * 100, "idle_wakeups_per_s": None,
            "method": "ps_cpu_time_delta_wakeups_unavailable", "reason": reason,
            "sample_seconds": elapsed, "pids_before": list(before), "pids_after": list(after),
            "process_churn": set(before) != set(after) or len(common) != len(before),
            "process_tree_before": before, "process_tree_after": after,
            "per_pid": {p: v for p, v in (samples[-1] if samples else {}).items() if p in before or p in after},
            "command": args, "raw_top": raw}


TAB_SWITCH = r"""
const tabs = win.__whimsyPerf.tabs;
const target = tabs.find(t => t !== gb.selectedTab);
if (!target) throw Error('need two loaded tabs');
const browser = target.linkedBrowser;
return await new Promise((resolve, reject) => {
  let shown = false, painted = null, doneMs = null;
  const start = win.performance.now();
  const timer = win.setTimeout(() => finish(Error('tab switch paint timed out')), 10000);
  function cleanup() {
    win.clearTimeout(timer); win.removeEventListener('MozLayerTreeReady', layers);
    win.removeEventListener('TabSwitched', switched); win.removeEventListener('TabSwitchDone', done);
    win.removeEventListener('MozAfterPaint', paint);
  }
  function finish(error) {
    cleanup();
    if (error) reject(error);
    else resolve({ms:painted, tab_switch_done_ms:doneMs});
  }
  function isShown() {
    const s = gb._switcher;
    return gb.selectedTab === target && (!browser.isRemoteBrowser || browser.hasLayers) &&
      (!s || (s.visibleTab === target && s.blankTab !== target && s.spinnerTab !== target));
  }
  function layers(e) { if (e.originalTarget === browser || e.target === browser) shown = isShown(); }
  function switched(e) { if (e.detail?.tab === target) shown = isShown(); }
  function done() {
    if (gb.selectedTab !== target) return;
    doneMs = win.performance.now() - start;
    if (painted !== null) finish();
  }
  function paint() {
    if (painted !== null || !(shown || isShown())) return;
    painted = win.performance.now() - start;
    // Await teardown for the next sample, keeping its delay out of the metric.
    if (doneMs !== null || !gb._switcher) finish();
  }
  win.addEventListener('MozLayerTreeReady', layers);
  win.addEventListener('TabSwitched', switched);
  win.addEventListener('TabSwitchDone', done);
  win.addEventListener('MozAfterPaint', paint);
  gb.selectedTab = target;
  shown = isShown();
});
"""
NEW_WINDOW = r"""
return await new Promise((resolve, reject) => {
  let opened = null;
  const start = win.performance.timeOrigin + win.performance.now();
  const timer = win.setTimeout(() => finish(Error('new window paint timed out')), 15000);
  function paint() { finish(null, opened.performance.timeOrigin + opened.performance.now() - start); }
  function finish(error, ms) {
    Services.obs.removeObserver(observer, 'domwindowopened'); win.clearTimeout(timer);
    if (opened) { opened.removeEventListener('MozAfterPaint', paint); opened.close(); }
    if (error) reject(error); else resolve(ms);
  }
  function observer(subject) {
    // This connection only has access to our isolated process/profile.
    if (opened) return;
    opened = subject;
    opened.addEventListener('MozAfterPaint', paint, {once:true});
  }
  Services.obs.addObserver(observer, 'domwindowopened');
  try { win.OpenBrowserWindow(); } catch (error) { finish(error); }
});
"""


def speedometer(browser):
    client = browser.client
    client.set_context("content")
    try:
        # Chrome-driven tab cleanup may have closed Marionette's original content context.
        handles = client.cmd("WebDriver:GetWindowHandles")
        if not handles:
            raise RuntimeError("no content tab available for Speedometer")
        client.cmd("WebDriver:SwitchToWindow", {"handle": handles[0]})
        new = client.cmd("WebDriver:NewWindow", {"type": "tab", "focus": True})
        client.cmd("WebDriver:SwitchToWindow", {"handle": new["handle"]})
        # A short page-load timeout doesn't bound the benchmark, which runs asynchronously.
        client.cmd("WebDriver:SetTimeouts", {"pageLoad": 60000, "script": 30000})
        client.cmd("WebDriver:Navigate", {
            "url": "https://browserbench.org/Speedometer3.1/?startAutomatically=true"})
        deadline = time.monotonic() + 15 * 60
        while time.monotonic() < deadline:
            score = client.execute("""
const text = document.querySelector('#result-number')?.textContent.trim();
if (text === 'Error') return {error:'Speedometer reported invalid results'};
if (!document.querySelector('#summary.valid')) return null;
const score = Number(text);
return Number.isFinite(score) && score > 0 ? {score, text} : null;
""")
            if score:
                if "error" in score:
                    raise RuntimeError(score["error"])
                return score
            time.sleep(5)
        raise TimeoutError("Speedometer did not finish within 15 minutes (network required)")
    finally:
        try:
            client.set_context("chrome")
        except Exception as error:
            message = f"restore chrome context: {type(error).__name__}: {error}"
            browser.cleanup_errors.append(message)
            print("Teardown: " + message, file=sys.stderr)


def run(browser, pages, selected, record):
    values, details = record["values"], record["details"]
    if "cold_launch_ms" in selected:
        s = browser.startup
        values["cold_launch_ms"] = s["firstPaint"] - s["process"]
        # Preserve the baseline's startup process epoch, plus the literal Python-spawn interval.
        values["session_restored_ms"] = s["sessionRestored"] - s["process"]
        details["startup"] = {**s, "spawn_epoch_ms": browser.spawn_epoch_ms,
                              "spawn_to_session_restored_ms": s["sessionRestored"] - browser.spawn_epoch_ms}
    if selected != {"speedometer"}:
        browser.open_page(pages, 0)
        browser.keep_tabs(1)
    if "new_tab_fcp_ms" in selected:
        samples = [browser.open_page(pages, i + 1) for i in range(5)]
        values["new_tab_fcp_ms"] = statistics.median(s["ms"] for s in samples)
        details["new_tab_fcp_ms"] = samples
        browser.keep_tabs(1)
    if "tab_switch_ms" in selected:
        browser.open_page(pages, 1)
        samples = [browser.async_js(TAB_SWITCH) for _ in range(10)]
        values["tab_switch_ms"] = statistics.median(s["ms"] for s in samples)
        details["tab_switch_ms"] = samples
        browser.keep_tabs(1)
    if "new_window_ms" in selected:
        samples = [browser.async_js(NEW_WINDOW) for _ in range(3)]
        values["new_window_ms"] = statistics.median(samples)
        details["new_window_ms"] = samples
    idle_requested = bool(selected & {"idle_wakeups_per_s", "idle_cpu_pct"})
    if "memory_mb" in selected or idle_requested:
        count = 1
        for label, target in [("1", 1), ("10", 10), ("20", 20), ("back_to_1", 1)]:
            if label == "10" and "memory_mb" not in selected:
                continue
            if label == "back_to_1" and "memory_mb" not in selected:
                continue
            while count < target:
                browser.open_page(pages, count)
                count += 1
            if count > target:
                browser.keep_tabs(target)
                count = target
            if "memory_mb" in selected:
                time.sleep(10)
                browser.js('Services.obs.notifyObservers(null, "memory-pressure", "heap-minimize"); return true;')
                time.sleep(2)  # Allow asynchronous memory-pressure consumers to run.
                sample = memory(browser.process.pid)
                details[f"memory_{label}"] = sample
                values[f"memory_mb_{label}"] = sample["memory_mb"]
                values[f"rss_mb_{label}"] = sample["rss_mb"]
                if label == "20":
                    values["processes_20"] = sample["processes"]
                if "error" in sample:
                    error = f"memory_{label}: {sample['error']}"
                    record.setdefault("errors", []).append(error)
                    print(error, file=sys.stderr, flush=True)
            if idle_requested and label in ("1", "20"):
                time.sleep(30)
                sample = idle(browser.process.pid)
                details[f"idle_{label}"] = sample
                for key in ("idle_wakeups_per_s", "idle_cpu_pct"):
                    if key in selected:
                        values[f"{key}_{label}"] = sample[key]
    if "speedometer" in selected:
        details["speedometer"] = speedometer(browser)
        values["speedometer"] = details["speedometer"]["score"]


def summarize(records):
    summary = {}
    for key, _ in ROWS:
        eligible = [r for r in records if isinstance(r["values"].get(key), (int, float))]
        method = None
        if key.startswith("memory_mb_"):
            label = key.removeprefix("memory_mb_")
            eligible = [r for r in eligible if r["details"][f"memory_{label}"]["method"] == "phys_footprint_sum"]
            method = "phys_footprint_sum"
        values = [r["values"][key] for r in eligible]
        if values:
            summary[key] = {"median": statistics.median(values), "min": min(values),
                            "max": max(values), "n": len(values)}
            if method:
                summary[key].update(method=method)
    return summary


def print_table(data):
    print("\n| Metric | " + data.get("label", data["app_name"]).replace("|", "\\|") + " |\n|---|---|")
    for key, name in ROWS:
        summary = data["summary"].get(key)
        text = "—"
        if summary:
            text = f"{summary['median']:.1f} [{summary['min']:.1f}–{summary['max']:.1f}]"
        print(f"| {name} | {text} |")
    print(f"\nCompleted runs: {sum(r['status'] == 'ok' for r in data['runs'])}/{data['requested_runs']}. "
          "Ranges summarize per-run values; see JSON for sample counts, methods, and errors.")


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog="Metrics: " + ", ".join(METRICS) + "\nDefault: all except speedometer. Speedometer requires network access.")
    parser.add_argument("--app", type=Path, default=Path("/Applications/Whimsy.app"), help="app bundle (default: /Applications/Whimsy.app); also Zen/Firefox")
    parser.add_argument("--runs", type=int, default=5, help="fresh-profile runs (default: 5)")
    parser.add_argument("--label", metavar="NAME", help="name for this app/configuration in tables and comparisons")
    parser.add_argument("--only", help="comma-separated metric names (default: all except speedometer)")
    parser.add_argument("--prefs", type=extra_prefs, default={}, metavar="K=V,...", help="extra user.js prefs; JSON booleans/integers or strings")
    parser.add_argument("--features-off", action="store_true", help="set every whimsy.feature.* in repo prefs/whimsy/*.yaml to false")
    parser.add_argument("--out", type=Path, default=Path(__file__).with_name("results.json"), metavar="FILE.json", help="results JSON (default: alongside bench.py as results.json)")
    options = parser.parse_args()
    if options.runs < 1:
        parser.error("--runs must be positive")
    selected = set(options.only.split(",")) if options.only is not None else set(METRICS) - {"speedometer"}
    selected = {m.strip() for m in selected}
    if not selected or selected - set(METRICS):
        parser.error("unknown --only metric(s): " + ", ".join(sorted(selected - set(METRICS))))
    app = options.app.expanduser().resolve()
    binary = next((app / "Contents/MacOS" / name for name in ("zen", "firefox")
                   if (app / "Contents/MacOS" / name).is_file()), None)
    if not binary or not os.access(binary, os.X_OK):
        parser.error(f"no executable Contents/MacOS/zen or firefox in {app}")
    if sys.platform != "darwin":
        parser.error("this benchmark kit targets macOS")
    prefs = feature_prefs() if options.features_off else {}
    prefs.update(options.prefs)  # Explicit overrides win over --features-off.
    data = {"schema_version": 2, "created_utc": datetime.now(timezone.utc).isoformat(),
            "baseline": "2026-11-26", "app": str(app), "binary": str(binary),
            "app_name": app.stem + (" (features off)" if options.features_off else ""),
            "label": options.label or app.stem + (" (features off)" if options.features_off else ""),
            "machine": {"platform": platform.platform(), "machine": platform.machine()},
            "metrics": sorted(selected), "requested_runs": options.runs, "prefs": {**QUIET_PREFS, **prefs},
            "methods": {"host": "perf.example.com mapped to loopback via network.dns.localDomains",
                        "launch": "startup firstPaint/sessionRestored minus process; literal spawn interval also retained",
                        "fcp": "content FCP startTime + open-to-navigation delay calibrated to parent ChromeUtils.now; <=10ms clock round trip; browser-specific MozAfterPaint receipt fallback; retry loaded/no-FCP once; 5 samples/run",
                        "tab_switch": "2 loaded tabs, 10 switches, first MozAfterPaint with target layers shown; TabSwitchDone diagnostic only",
                        "window": "OpenBrowserWindow to domwindowopened window first MozAfterPaint; 3 samples/run",
                        "memory": "10s settle, heap-minimize memory-pressure notification, 2s drain; sum current per-PID phys_footprint / 2^20; errors recorded; RSS separate",
                        "idle": "30s settle then top -l 2 -s 60 -c d PID/CPU/IDLEW for owned tree; second CPU sum, IDLEW sum / 60; ps CPU-time fallback has no wakeup estimate",
                        "speedometer": "network required; public Speedometer3.1 startAutomatically; poll #summary.valid #result-number up to 15min"},
            "runs": [], "summary": {}}
    out = options.out.expanduser().resolve()
    out.parent.mkdir(parents=True, exist_ok=True)

    def save():
        data["summary"] = summarize(data["runs"])
        # Atomic checkpoint after each run, including failures and Ctrl-C.
        temporary = out.with_name(out.name + ".tmp")
        temporary.write_text(json.dumps(data, indent=2, allow_nan=False) + "\n")
        temporary.replace(out)

    exit_code = 0
    save()  # Check output writability before spawning anything.
    try:
        with Pages() as pages:
            for index in range(options.runs):
                record = {"run": index + 1, "values": {}, "details": {}, "status": "running"}
                data["runs"].append(record)
                print(f"Run {index + 1}/{options.runs}: {app.name}", file=sys.stderr, flush=True)
                try:
                    with Browser(binary, prefs) as browser:
                        record["details"]["pid"] = browser.process.pid
                        record["details"]["pages"] = browser.page_samples
                        record["details"]["cleanup_errors"] = browser.cleanup_errors
                        record["details"]["marionette_port"] = browser.js('return Services.prefs.getIntPref("marionette.port");')
                        run(browser, pages, selected, record)
                    record["status"] = "error" if record.get("errors") else "ok"
                    if record.get("errors"):
                        exit_code = 1
                except KeyboardInterrupt:
                    record.update(status="interrupted", error="KeyboardInterrupt")
                    raise
                except Exception as error:
                    record.update(status="error", error=f"{type(error).__name__}: {error}",
                                  traceback=traceback.format_exc())
                    print(record["error"], file=sys.stderr)
                    exit_code = 1
                finally:
                    save()
    except KeyboardInterrupt:
        print("Interrupted; isolated browser cleaned up and partial results saved.", file=sys.stderr)
        exit_code = 130
    finally:
        save()
        print_table(data)
        print(f"JSON: {out}", file=sys.stderr)
    return exit_code


if __name__ == "__main__":
    raise SystemExit(main())
