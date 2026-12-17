"""Harness server preflight tests; never signal real processes."""
import contextlib
import io
import signal
import subprocess
import sys
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tools"))
import orphans


class OrphansTests(unittest.TestCase):
    command = "python3 /Users/me/Repos/whimsy/engine/obj-aarch64-apple-darwin/_tests/testing/mochitest/pywebsocket_wrapper.py --port 9988"

    def test_only_orphaned_whimsy_mochitest_paths_are_selected(self):
        rows = [
            (10, 1, self.command),
            (11, 500, self.command),
            (12, 1, "python3 /tmp/unrelated.py"),
            (13, 1, self.command.replace("/whimsy/", "/whimsy-wt/x/")),
            (14, 1, self.command.replace("pywebsocket_wrapper.py", "moz-http2.js")),
            (15, 1, self.command.replace("pywebsocket_wrapper.py", "ssltunnel")),
            (16, 1, self.command.replace("/whimsy/", "/firefox/")),
            (17, 1, self.command.replace("/_tests/testing/mochitest/", "/other/")),
            (18, 1, self.command.replace("/obj-aarch64-apple-darwin/", "/src/")),
            (19, 1, "python3 /tmp/script.py --root /whimsy/engine/obj-x/ --path /tmp/_tests/testing/mochitest/server.py"),
        ]
        self.assertEqual([row[0] for row in orphans.select_orphans(rows)], [10, 13, 14, 15])

    def test_rechecks_before_signaling_and_logs_the_selected_pid(self):
        orphan = (10, 1, self.command)
        with mock.patch.object(orphans, "processes", side_effect=[[orphan], [orphan], []]), \
                mock.patch.object(orphans.os, "kill") as kill, contextlib.redirect_stdout(io.StringIO()) as out:
            orphans.reap()
        kill.assert_called_once_with(10, signal.SIGTERM)
        self.assertIn("reaped orphan pid 10: python3", out.getvalue())
        with mock.patch.object(orphans, "processes", side_effect=[[orphan], [(10, 500, self.command)]]), \
                mock.patch.object(orphans.os, "kill") as kill:
            orphans.reap()
        kill.assert_not_called()

    def test_stubborn_orphan_is_rechecked_before_kill(self):
        orphan = (10, 1, self.command)
        with mock.patch.object(orphans, "processes", return_value=[orphan]), \
                mock.patch.object(orphans.os, "kill") as kill, \
                mock.patch.object(orphans.time, "monotonic", side_effect=[0, 3]), \
                mock.patch.object(orphans.time, "sleep"), contextlib.redirect_stdout(io.StringIO()):
            orphans.reap()
        self.assertEqual(kill.call_args_list, [mock.call(10, signal.SIGTERM), mock.call(10, signal.SIGKILL)])

    def test_reused_pid_is_not_killed(self):
        orphan = (10, 1, self.command)
        replacement = (10, 1, "python3 /tmp/other.py")
        with mock.patch.object(orphans, "processes", side_effect=[[orphan], [orphan], [orphan], [replacement]]), \
                mock.patch.object(orphans.os, "kill") as kill, \
                mock.patch.object(orphans.time, "monotonic", side_effect=[0, 3]), \
                mock.patch.object(orphans.time, "sleep"), contextlib.redirect_stdout(io.StringIO()):
            orphans.reap()
        kill.assert_called_once_with(10, signal.SIGTERM)

    def test_listeners_use_full_ps_command_and_lsof_addresses(self):
        out = subprocess.CompletedProcess([], 0, "p99\ncPython\nn*:9988\nn127.0.0.1:8888\n", "")
        with mock.patch.object(orphans.subprocess, "run", return_value=out) as run, \
                mock.patch.object(orphans, "processes", return_value=[(99, 80, self.command)]):
            self.assertEqual(orphans.listeners(), [(99, self.command, "*:9988"), (99, self.command, "127.0.0.1:8888")])
        self.assertIn("-iTCP:9988,8888,4443", run.call_args.args[0])

    def test_port_conflict_fails_fast_with_pid_and_command(self):
        with mock.patch.object(orphans, "reap"), \
                mock.patch.object(orphans, "listeners", return_value=[(99, self.command, "*:4443")]), \
                contextlib.redirect_stdout(io.StringIO()) as out:
            self.assertEqual(orphans.main(), 1)
        self.assertIn("RESULT red", out.getvalue())
        self.assertIn("*:4443: pid 99: python3", out.getvalue())

    def test_clear_ports_and_inspection_failure(self):
        with mock.patch.object(orphans, "reap"), mock.patch.object(orphans, "listeners", return_value=[]):
            self.assertEqual(orphans.main(), 0)
        with mock.patch.object(orphans, "reap", side_effect=OSError("ps unavailable")), \
                contextlib.redirect_stdout(io.StringIO()) as out:
            self.assertEqual(orphans.main(), 1)
        self.assertIn("preflight failed: ps unavailable", out.getvalue())

    def test_lsof_failure_is_not_treated_as_clear_ports(self):
        for status, stdout, stderr in [(1, "", ""), (1, "", "permission denied")]:
            with mock.patch.object(orphans.subprocess, "run", return_value=subprocess.CompletedProcess([], status, stdout, stderr)), \
                    mock.patch.object(orphans, "processes", return_value=[]):
                if stderr:
                    with self.assertRaisesRegex(RuntimeError, "cannot check harness ports"):
                        orphans.listeners()
                else:
                    self.assertEqual(orphans.listeners(), [])


if __name__ == "__main__":
    unittest.main()
