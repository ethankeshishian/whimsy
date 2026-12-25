"""Offline verification tests. No mach, browser, or real verify is invoked."""
import importlib.util
import itertools
import json
import os
from pathlib import Path
import random
import shlex
import subprocess
import tempfile
import tomllib
import unittest

ROOT = Path(__file__).resolve().parents[2]
TOOLS = ROOT / 'whimsy/tools'
spec = importlib.util.spec_from_file_location('verify_plan', TOOLS / 'verify_plan.py')
plan = importlib.util.module_from_spec(spec)
spec.loader.exec_module(plan)
VERIFY = (ROOT / 'whimsy/verify.sh').read_text()


class Planning(unittest.TestCase):
    def test_serial_directory_inventory_equals_parallel_chunks(self):
        # Independent inventory of every manifest the old directory runs used,
        # including headed and manual entries (headless skip rules still apply).
        for suite in ('zen/whimsy/tests', 'zen/tests/tabs', 'zen/tests/ui'):
            with (ROOT / 'src' / suite / 'browser.toml').open('rb') as stream:
                original = [f'{suite}/{name}' for name in tomllib.load(stream)
                            if name != 'DEFAULT']
            tests = plan.files(ROOT / 'src', suite)
            flattened = sum(plan.split(tests, 3, {}), [])
            self.assertEqual(original, flattened)
            self.assertEqual(len(flattened), len(set(flattened)))

    def test_balanced_contiguous_partition_is_optimal(self):
        rng = random.Random(33)
        for count in range(1, 11):
            tests = [str(i) for i in range(count)]
            weights = {test: rng.randint(1, 100) for test in tests}
            for n in range(1, min(count, 4) + 1):
                chunks = plan.split(tests, n, weights)
                self.assertEqual(sum(chunks, []), tests)
                self.assertEqual(len(chunks), n)
                self.assertTrue(all(chunks))
                actual = max(sum(weights[t] for t in chunk) for chunk in chunks)
                optimal = min(max(sum(weights[t] for t in tests[a:b])
                                  for a, b in zip((0,) + cuts, cuts + (count,)))
                              for cuts in itertools.combinations(range(1, count), n - 1))
                self.assertEqual(actual, optimal)

    def test_new_files_use_median_and_empty_history_is_balanced(self):
        tests = list('abcdefg')
        self.assertEqual(plan.split(tests, 3, {}), [list('abc'), list('def'), ['g']])
        times = {'a': 10, 'c': 30, 'e': 20}
        complete = dict.fromkeys(tests, 20)
        complete.update(times)
        self.assertEqual(plan.split(tests, 3, times), plan.split(tests, 3, complete))
        self.assertEqual(plan.split(['new'], 3, {}), [['new']])

    def test_timings_and_skips(self):
        with tempfile.TemporaryDirectory() as tmp:
            log = Path(tmp) / 'chunk.log'
            log.write_text(' 0:01.00 TEST_START: a\n 0:11.00 TEST_END: Test OK\n'
                           'TEST-SKIP | b | headless\n')
            raw = Path(tmp) / 'chunk.raw'
            raw.write_text(json.dumps({'action': 'test_end', 'test': 'c', 'status': 'SKIP'}) + '\n')
            self.assertEqual(plan.timings([log]), {'a': 10})
            self.assertEqual(plan.seen([log, raw, Path(tmp) / '*.log']), {'a', 'b', 'c'})

    def test_memory_guard(self):
        gb = 2**30
        for available, pressure, expected in [(8*gb, 1, 3), (3*gb, 1, 2),
                                              (gb, 1, 1), (8*gb, 2, 2),
                                              (8*gb, 4, 1), (None, 1, 1)]:
            self.assertEqual(plan.memory_chunks(3, available, pressure), expected)
        self.assertEqual(plan.memory_chunks(1, 8*gb, 1), 1)
        self.assertEqual(plan.memory_chunks(99, 8*gb, 1), 3)
        # Mid-run, the running browsers already count against what's available.
        for running, available, pressure, expected in [
                (2, 3*gb, 1, 3), (2, gb, 1, 2), (1, None, 1, 1), (3, 8*gb, 1, 3),
                (2, 8*gb, 2, 2), (2, 8*gb, 4, 1)]:
            self.assertEqual(plan.memory_chunks(3, available, pressure, running), expected)

    def test_no_browser_runs_too_many_files(self):
        self.assertEqual(plan.groups(555, 3, 36), 16)
        self.assertEqual(plan.groups(6, 3, 36), 3)
        tests = plan.files(ROOT / 'src', 'zen/whimsy/tests')
        result = subprocess.run(
            ['python3', str(TOOLS / 'verify_plan.py'), '--engine', str(ROOT / 'src'), 'split'],
            text=True, capture_output=True, check=True)
        chunks = [line.split() for line in result.stdout.splitlines()]
        self.assertEqual(sum(chunks, []), tests)
        self.assertLessEqual(max(map(len, chunks)), 36)

    def test_list_both_entrypoints_matches_serial_inventory_without_outputs(self):
        with tempfile.TemporaryDirectory() as tmp:
            (Path(tmp) / 'engine').symlink_to(ROOT / 'src', target_is_directory=True)
            expected = []
            for suite in ('zen/whimsy/tests', 'zen/tests/tabs', 'zen/tests/ui'):
                expected += plan.files(ROOT / 'src', suite)
            for entry in ('verify.sh', 'verify-parallel.sh'):
                result = subprocess.run(['sh', str(ROOT / 'whimsy' / entry), '--list'],
                                        env={**os.environ, 'WHIMSY_ROOT': tmp},
                                        text=True, capture_output=True)
                self.assertEqual(result.returncode, 0, result.stderr)
                self.assertEqual(result.stdout.splitlines(), expected)
                self.assertFalse((Path(tmp) / '.surfer').exists())

    def test_headed_and_zen_order_and_gate_policy(self):
        self.assertLess(VERIFY.index('run_parallel ||'), VERIFY.index('wait_for_foreground whimsy-native &&'))
        self.assertLess(VERIFY.index('run whimsy-native $('), VERIFY.index('run_with_retry zen-tabs'))
        self.assertIn('run_with_retry zen-tabs', VERIFY)
        self.assertIn('run zen-tabs zen/tests/tabs', VERIFY)
        self.assertIn('record-verify "$MODE" "$status"', VERIFY)


# A log fixture producer used ONLY by the unit harness below. The production
# mochitest function is never sourced or called.
FAKE = r'''
import json, os, pathlib, sys
out = pathlib.Path(sys.argv[1])
paths = sys.argv[2:]
retry = '-retry-' in out.name
scenario = os.environ['SCENARIO']
with out.open('w') as log, out.with_suffix('.raw').open('w') as raw:
    def event(action, test, **extra):
        raw.write(json.dumps(dict(action=action, test=test, **extra)) + '\n')
    log.write('Marionette is listening\n')
    if scenario == 'empty':
        log.write(' ERROR manifest preference rejected\n')
        sys.exit(1)
    if scenario == 'crash-clean-summary':
        log.write('PROCESS-CRASH | startup\nINFO Passed: 1\nINFO Failed: 0\n')
        sys.exit(0)
    if scenario == 'zero':
        log.write('INFO Passed: 0\nINFO Failed: 0\n')
        sys.exit(0)
    passed, failed = 0, 0
    for path in paths:
        if path.startswith('--'):
            continue
        log.write(' 0:00.00 TEST_START: ' + path + '\n')
        event('test_start', path)
        fail = path.endswith('browser_b.js') and (not retry or scenario == 'persistent')
        if fail and scenario == 'crash':
            log.write('PROCESS-CRASH | ' + path + '\n')
            log.write('INFO Passed: 1\nINFO Failed: 1\n')
            sys.exit(1)
        if fail and scenario == 'bind':
            log.write('Address already in use\n')
        status = 'TIMEOUT' if fail and scenario == 'timeout' else 'FAIL' if fail else 'OK'
        log.write(' 0:10.00 TEST_END: Test ' + status + '\n')
        if fail:
            event('test_end', path, status=status, expected='OK')
            failed += 1
        else:
            event('test_end', path, status='OK')
            passed += 1
        if fail and scenario == 'timeout':
            break
    log.write(f'INFO Passed: {passed}\nINFO Failed: {failed}\n')
    sys.exit(int(failed > 0))
'''


class Orchestration(unittest.TestCase):
    def scenario(self, scenario, chunks=3, files='abcdef', group=36):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            suite = root / 'engine/zen/whimsy/tests'
            suite.mkdir(parents=True)
            suite.joinpath('browser.toml').write_text('\n'.join(
                f'["browser_{c}.js"]' for c in files))
            out = root / '.surfer/verify'
            out.mkdir(parents=True)
            (out / 'flaky.txt').touch()
            fake = root / 'fixture.py'
            fake.write_text(FAKE)
            functions = VERIFY[VERIFY.index('counts() {'):VERIFY.index('secure_input_pid() {')]
            harness = f'''
TOOLS={shlex.quote(str(TOOLS))}
PLAN_PY="$TOOLS/verify_plan.py"
CHUNKS={chunks}
{functions}
# Deterministic memory and scheduling; delegate every other Python call.
python3() {{
  case "$*" in
    *verify_plan.py*memory*) echo {chunks};;
    *verify_plan.py*split*) command python3 "$@" --group-size {group};;
    *) command python3 "$@";;
  esac
}}
sleep() {{ command sleep 0.01; }}
mochitest() {{
  echo "start $(basename "$1")" >> order.txt
  python3 {shlex.quote(str(fake))} "$@"; code=$?
  command sleep 0.05
  echo "end $(basename "$1")" >> order.txt
  return $code
}}
. "$TOOLS/verify-parallel.inc.sh"
run_parallel
result=$?
python3 "$TOOLS/../vfail.py" --log-dir "$PWD/.surfer/verify"
exit "$result"
'''
            result = subprocess.run(['sh', '-c', harness], cwd=tmp,
                                    env={**os.environ, 'SCENARIO': scenario}, text=True,
                                    capture_output=True, timeout=30)
            self.order = (root / 'order.txt').read_text().split('\n')[:-1]
            return result, {p.name: p.read_text() for p in out.iterdir() if p.is_file()}

    def test_groups_share_a_limited_number_of_browsers(self):
        result, logs = self.scenario('ok', chunks=2, files='acdefghi', group=2)
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertEqual(sum(line.startswith('start') for line in self.order), 4)
        alive = most = 0
        for line in self.order:
            alive += 1 if line.startswith('start') else -1
            most = max(most, alive)
        self.assertEqual(most, 2)
        self.assertIn('whimsy: passed 8, failed 0', result.stdout)

    def test_failed_file_passed_on_retry_is_flaky(self):
        result, logs = self.scenario('flaky')
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertEqual(logs['flaky.txt'], 'zen/whimsy/tests/browser_b.js\n')
        self.assertEqual(logs['failed.txt'], '')
        self.assertIn('whimsy: passed ', result.stdout)

    def test_timeout_tail_is_first_attempt_before_retry(self):
        result, logs = self.scenario('timeout', chunks=1)
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertIn('browser_b.js', logs['flaky.txt'])
        self.assertIn('whimsy-rest1-1.log', logs)
        self.assertNotIn('browser_b.js', logs['whimsy-rest1-1.log'])
        self.assertIn('browser_c.js', logs['whimsy-rest1-1.log'])
        starts = []
        for name, text in logs.items():
            if name.endswith('.raw') and '-retry-' not in name:
                starts += [json.loads(line)['test'] for line in text.splitlines()
                           if json.loads(line)['action'] == 'test_start']
        self.assertEqual(sorted(starts), [f'zen/whimsy/tests/browser_{c}.js' for c in 'abcdef'])

    def test_persistent_failure_stays_red(self):
        result, logs = self.scenario('persistent')
        self.assertNotEqual(result.returncode, 0)
        self.assertEqual(logs['flaky.txt'], '')
        self.assertEqual(logs['failed.txt'], 'zen/whimsy/tests/browser_b.js\n')

    def test_crash_and_port_failure_cannot_be_retried_green(self):
        for scenario in ('crash', 'crash-clean-summary', 'bind'):
            result, logs = self.scenario(scenario)
            self.assertNotEqual(result.returncode, 0, scenario)
            self.assertEqual(logs['flaky.txt'], '')
            self.assertFalse(any('-retry-' in name for name in logs))
            self.assertIn('REASON whimsy-c', result.stdout)

    def test_manifest_rejection_and_zero_assertions_stay_red(self):
        for scenario in ('empty', 'zero'):
            result, logs = self.scenario(scenario)
            self.assertNotEqual(result.returncode, 0, result.stdout + result.stderr)
            self.assertIn('REASON whimsy-c', result.stdout)
            self.assertEqual(logs['failed.txt'], '')
            self.assertEqual(logs['flaky.txt'], '')
            if scenario == 'empty':
                self.assertIn('manifest preference rejected', result.stdout)


if __name__ == '__main__':
    unittest.main()
