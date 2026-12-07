# Whimsy performance kit

Python 3.10+ standard library only, for macOS. Uses the system `ps`, `lsof`,
`footprint`, and `top` tools. Recreates the comparison-table
rows from `~/Repos/whimsy-handoff/perf/baseline.md` (2026-11-26). The old scripts
and exact page assets were lost, so compare newly measured browser/configuration
pairs on this harness; historical values are context, not an identical workload.
No browser has been launched to validate this reconstruction yet.

Before each batch, run `sh whimsy/tools/queue.sh status`: there must be no running
or pending tickets, and the Whimsy engine/build/verify/publish queue must be idle.
Keep the machine quiet throughout: no builds, updates, other benchmark instances,
or heavy applications. Keep the display awake, the test window visible and
unobscured, and don't interact with the test browser. Record machine/load/memory
pressure separately. This kit does not stop other programs or manage the queue.

From the repository root:

```sh
python3 whimsy/tools/perf/bench.py --out whimsy/tools/perf/whimsy.json
python3 whimsy/tools/perf/bench.py --features-off --out whimsy/tools/perf/whimsy-off.json
python3 whimsy/tools/perf/bench.py --app /Applications/Zen.app --out whimsy/tools/perf/zen.json
python3 whimsy/tools/perf/bench.py --app /Applications/Firefox.app --out whimsy/tools/perf/firefox.json
python3 whimsy/tools/perf/bench.py --only new_tab_fcp_ms,tab_switch_ms --runs 3 --out whimsy/tools/perf/quick.json
python3 whimsy/tools/perf/bench.py --prefs whimsy.feature.image-text=false --out whimsy/tools/perf/ocr-off.json
python3 whimsy/tools/perf/bench.py --prefs 'whimsy.ai.enabled=true,example.string="a,b"' --out whimsy/tools/perf/ai.json
python3 whimsy/tools/perf/bench.py --only speedometer --out whimsy/tools/perf/speedometer.json
```

Default: five fresh-profile runs of everything except Speedometer. Allow 20+
minutes for a full batch. `--only` accepts `cold_launch_ms`, `new_tab_fcp_ms`,
`tab_switch_ms`, `new_window_ms`, `memory_mb`, `idle_wakeups_per_s`,
`idle_cpu_pct`, and `speedometer`. Either idle metric still requires the same
60-second sample. Speedometer is opt-in and **needs the network**; allow up to
15 minutes per run after page navigation. It may also be combined with other
metrics. Run it alone for the cleanest comparison.

`--features-off` reads every `whimsy.feature.*` name in the repo's
`prefs/whimsy/*.yaml`; it does not infer installed-app defaults. Use a checkout
matching the app when comparing feature sets. Explicit `--prefs` values override
`--features-off` and the quiet prefs. Values are JSON booleans/32-bit integers,
quoted JSON strings, or unquoted strings. The Marionette port and host-mapping
prefs are reserved. The harness retains all ordinary feature defaults, including
AI's default-off state, unless explicitly overridden.

For less drift, interleave app/configuration runs using `--runs 1` and a distinct
output filename each time. Results are per app/configuration; no browsers are
run concurrently by this script. The default JSON file is `results.json` beside
`bench.py`; each invocation replaces its output file. Copy stdout's Markdown table
columns side by side. JSON records raw samples, per-row median/min/max/n, prefs,
process IDs, tool methods/fallback reasons, and errors. It checkpoints atomically
after every run, including failures/Ctrl-C. A failed run may retain completed
metrics; check each row's `n` and run status. Exit codes: 0 completed, 1 run error,
2 invalid arguments, 130 interrupted. An unavailable wakeup counter is null/—,
not zero; inspect idle details even when a run completes.

## Profile and process isolation

**Never touch the owner's profile or running browser.** Do not substitute a real
profile, fixed profile directory, or an owner's Marionette port. There is no
option for any of these. Every run creates a new `tempfile.mkdtemp` profile and a
free loopback Marionette port in its `user.js`, then directly spawns the bundle's
`Contents/MacOS/zen` (or `firefox`) with:

```text
-no-remote --new-instance -profile TEMP_PROFILE -marionette
MOZ_REMOTE_ALLOW_SYSTEM_ACCESS=1
```

It never launches through `open`, attaches to a running browser, or sends any
quit/kill command to a browser discovered by name. Cleanup sends TERM, then KILL
if needed, only to the new process group, and removes only that run's temp
profile. Before connecting, `lsof` must identify the listener as the launched
parent PID; the new session's `moz:processID` must also match. This covers
normal completion, exceptions, and Ctrl-C (including startup
failure). An uncatchable SIGKILL or machine crash cannot run Python cleanup.
Logs live inside that profile and are deleted with it; startup failures print a
short log tail. The tiny port-release/spawn race is the usual free-port race;
startup/connection failure aborts that run and cleans it up.

The network-quiet pref list was copied intact from
`realcheck-launch-reference.sh`, which this kit replaces. These prefs suppress
updates, telemetry, welcome UI, connectivity probes, and common background
fetches; they are not a network firewall. No security/automation bypass prefs
from that reference's optional automation mode are used.

## Measurement details

* **Pages:** a loopback `http.server` thread generates 30 pages, each with eight
  text sections, eight 640×320 PNGs, and links. The browser window is 1440×900.
  URLs use `http://perf.example.com:PORT/`, mapped to loopback with
  `network.dns.localDomains="perf.example.com"`. Using localhost/127.0.0.1 as
  the page host triggers Whimsy's dev bar and sync layouts (baseline footnote).
* **Cold launch:** `Services.startup.getStartupInfo()` `firstPaint - process`.
  Session-restored uses the same `process` origin for the baseline table, whose
  row says "spawn" although its values use browser startup timestamps. JSON
  additionally records Python's actual pre-spawn epoch and literal
  `spawn_to_session_restored_ms`. Fresh profile does not mean cold disk cache.
* **New tab FCP:** parent `performance.timeOrigin + performance.now()` immediately
  before `gBrowser.addTab(url)` plus select, to the page's buffered paint
  `PerformanceObserver` FCP (`timeOrigin + startTime`). The page reports that
  epoch through the local server; HTTP arrival latency is excluded. Five samples
  per run; the run value is their median. Pages must report both load and FCP.
* **Tab switch:** ten switches between two loaded tabs. Arm listeners before
  assigning `gBrowser.selectedTab`; measure until the first `MozAfterPaint` with
  the target's layers displayed, excluding blank/spinner states. Cached-layer
  tabs need not emit `MozLayerTreeReady`; the selected/visible/layer state also
  gates the paint. `TabSwitched` supplies a target-specific shown signal, and
  `TabSwitchDone` is recorded separately and awaited outside the timing to let
  teardown finish. Baseline warns that `TabSwitchDone` itself is ~300 ms late.
  In the current engine, the requested `content/tabbrowser.js` has moved to
  `browser/components/tabbrowser/Tabbrowser.sys.mjs` and
  `AsyncTabSwitcher.sys.mjs`: both dispatch bubbling `TabSwitchDone`, and the
  async switcher dispatches `TabSwitched` with `detail.tab`. The baseline used
  ten loaded tabs, while this requested kit uses two; layer caching may change
  the result. Median of ten samples per run.
* **New window:** three samples from `OpenBrowserWindow()` to the opened window's
  first `MozAfterPaint`, attaching through `domwindowopened` before the open call.
  Each new window closes after its paint. Median per run.
* **Memory:** 1 → 10 → 20 → back to 1 loaded tabs. Before each reading: 10 seconds
  settle, `Services.obs.notifyObservers(null,"memory-pressure","heap-minimize")`,
  then two seconds for asynchronous consumers. This is a GC/CC request, not a
  guarantee that every process has completed collection. Enumerate the spawned
  process group and descendants through `ps`. Query `/usr/bin/footprint -p PID
  -f bytes --noCategories` for each owned PID and sum the current
  `phys_footprint` ledger, including GPU/helpers, rather than its deduplicated
  shared-memory TOTAL. If denied/unparseable, sum `ps` RSS and explicitly mark
  `rss_sum_fallback`. JSON always retains RSS and process count. Units labeled
  MB match the baseline's conventional binary MB (MiB). Footprint and RSS are
  never mixed in a summary; mixed batches summarize available footprint runs
  only and report excluded fallback counts. All-fallback rows say **RSS fallback**.
* **Idle:** at 1 and 20 tabs, wait 30 seconds, then run `top -l 2 -s 60 -c d
  -stats pid,cpu,idlew` filtered to the owned PIDs. Sum the second sample's CPU
  percentages (100% = one core) and idle wakeup deltas / 60. Raw top output and
  PID snapshots are retained. If top is denied, lacks IDLEW, or the process tree
  changes, report CPU from before/after `ps` CPU-time deltas and mark wakeups
  unavailable. That fallback excludes processes which exit before the second
  snapshot; process churn is labeled. No polling of Marionette during sampling.
* **Speedometer:** public [Speedometer 3.1](https://browserbench.org/Speedometer3.1/?startAutomatically=true),
  polling `document.querySelector('#result-number')` only once `#summary.valid`
  exists; fail on the page's Error result. This exposure and auto-start parameter
  are defined by upstream [main.mjs](https://github.com/WebKit/Speedometer/blob/release/3.1/resources/main.mjs).
  Poll every five seconds for up to 15 minutes. Unlike the historical local
  Speedometer clone, this needs browser network access.

Settle/idle durations, memory minimization, generated assets, and two-tab switching
follow this kit's requested protocol; the historical baseline used different
settle times, a 15-second idle sample, and ten tabs for switching. Re-measure all
comparison columns with the same kit and machine state before attributing a gap
to a perf lane. The kit does not recreate attribution/profiling or long-session
experiments outside the baseline's comparison table.

`mn.py` also remains a standalone CLI and an importable `Client` module. Importing
it performs no I/O and does not connect or run scripts. Example (only against a
separate test browser you intentionally launched):

```python
from whimsy.tools.perf.mn import Client
with Client(port=YOUR_TEST_PORT) as client:
    info = client.execute('return Services.startup.getStartupInfo();')
```

Static validation (does not launch a browser):

```sh
python3 -m py_compile whimsy/tools/perf/*.py
python3 whimsy/tools/perf/bench.py --help
```
