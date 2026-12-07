"""Offline regression checks; never launch a browser or a measurement tool."""
from pathlib import Path
import signal
from types import SimpleNamespace
import unittest
from unittest.mock import Mock, patch

try:
    from . import bench, compare
except ImportError:
    import bench
    import compare


def process(parent=1, group=100, started="Mon Dec 7 01:00:00 2026"):
    return {"ppid": parent, "pgid": group, "rss_kb": 1024, "cpu_s": 1, "started": started}


def clock_fixture():
    return {"parent_open_ms": 100, "parent_observed_ms": 250, "parent_first_paint_ms": 151,
            "clocks": [{"parent_before_ms": 199, "parent_after_ms": 201,
                        "time_origin_ms": 1700000000000, "content_clock_ms": 1700000000080}]}


class MeasurementTests(unittest.TestCase):
    def test_footprint_units_and_peak(self):
        for raw, expected in (("3,015,088 B", 3015088), ("3015088", 3015088),
                              ("1.5 KB", 1536), ("2 MB", 2097152), ("2 MiB", 2097152)):
            with self.subTest(raw=raw):
                text = f"zsh [42]: 64-bit Footprint: 999999 B\nAuxiliary data:\n phys_footprint: {raw}\n phys_footprint_peak: 9999999 B\n"
                self.assertEqual(bench.parse_footprints(text, [42]), {42: expected})
        with self.assertRaises(ValueError):
            bench.parse_footprints("phys_footprint_peak: 999 B", [42])

    def test_batch_footprint_maps_pids_not_total(self):
        raw = "helper [12]:\nphys_footprint: 2 MB\napp [11]:\nphys_footprint: 1 MB\nTOTAL: 2 MB\n"
        self.assertEqual(bench.parse_footprints(raw, [11, 12]), {12: 2**21, 11: 2**20})
        with self.assertRaises(ValueError):
            bench.parse_footprints(raw, [11, 12, 13])

    def test_memory_errors_keep_rss_separate(self):
        with patch.object(bench, "process_tree", return_value={100: process()}), \
                patch.object(bench, "command", side_effect=RuntimeError("footprint denied")):
            result = bench.memory(100)
        self.assertIsNone(result["memory_mb"])
        self.assertEqual(result["rss_mb"], 1)
        self.assertIn("footprint denied", result["error"])

    def test_unsupported_batch_retries_per_pid(self):
        with patch.object(bench, "process_tree", return_value={100: process(), 101: process(100)}), \
                patch.object(bench, "command", side_effect=[RuntimeError("unsupported"),
                     "phys_footprint: 1 MB", "phys_footprint: 2 MB"]) as command:
            result = bench.memory(100)
        self.assertEqual(command.call_count, 3)
        self.assertEqual(result["memory_mb"], 3)
        self.assertEqual(result["method"], "phys_footprint_sum")

    def test_descendants_with_other_groups_are_owned(self):
        raw = "100 1 100 1024 0:01.0 Mon Dec 7 01:00:00 2026\n"
        raw += "101 100 200 1024 0:00.1 Mon Dec 7 01:00:00 2026\n"
        raw += "102 101 300 1024 0:00.1 Mon Dec 7 01:00:00 2026\n"
        raw += "103 1 100 1024 0:00.1 Mon Dec 7 01:00:00 2026\n"
        raw += "999 1 999 1024 0:00.1 Mon Dec 7 01:00:00 2026\n"
        with patch.object(bench, "command", return_value=raw):
            self.assertEqual(set(bench.process_tree(100)), {100, 101, 102, 103})

    def test_idle_uses_second_interval_once(self):
        raw = "PID %CPU IDLEW\n100 99 1000\n101 99 2000\n999 99 9999\n"
        raw += "PID %CPU IDLEW\n100 0.4 60\n101 0.2 120\n999 99 9999\n"
        tree = {100: process(), 101: process(100, 200)}
        with patch.object(bench, "process_tree", return_value=tree), \
                patch.object(bench, "command", return_value=raw):
            result = bench.idle(100)
        self.assertEqual(result["idle_wakeups_per_s"], 3)
        self.assertAlmostEqual(result["idle_cpu_pct"], 0.6)
        self.assertEqual(result["per_pid"][101]["idlew"], 120)
        self.assertNotIn(999, result["per_pid"])

    def test_fcp_alignment_cancels_skewed_epoch(self):
        timing = clock_fixture()
        report = {"fcp_start_ms": 30, "time_origin_ms": 1700000000000}
        result = bench.fcp_measurement(report, timing)
        self.assertEqual(result["ms"], 50)
        self.assertEqual(result["open_to_navigation_ms"], 20)
        # Arbitrary cross-process epoch shifts do not affect the interval.
        for key in ("time_origin_ms", "content_clock_ms"):
            timing["clocks"][0][key] -= 100000
        report["time_origin_ms"] -= 100000
        self.assertEqual(bench.fcp_measurement(report, timing)["ms"], 50)

    def test_unavailable_idle_counter_is_null(self):
        before, after = {100: process()}, {100: process()}
        after[100]["cpu_s"] += 1
        with patch.object(bench, "process_tree", side_effect=[before, after]), \
                patch.object(bench, "command", return_value="PID %CPU\n100 0.1\n"), \
                patch.object(bench.time, "monotonic", side_effect=[0, 60, 60]), \
                patch.object(bench.time, "sleep"):
            result = bench.idle(100)
        self.assertIsNone(result["idle_wakeups_per_s"])
        self.assertAlmostEqual(result["idle_cpu_pct"], 100 / 60)

    def test_invalid_alignment_falls_back_to_parent_paint(self):
        timing = clock_fixture()
        timing["clocks"][0]["parent_after_ms"] = 230
        result = bench.fcp_measurement({"fcp_start_ms": 30, "time_origin_ms": 1700000000000}, timing)
        self.assertEqual(result["ms"], 51)
        self.assertEqual(result["method"], "parent_content_moz_after_paint_receipt")

    def test_loaded_without_fcp_retries_only_once(self):
        browser = bench.Browser(Path("unused"), {})
        browser.js = Mock()
        browser.async_js = Mock(return_value=clock_fixture())
        pages = Mock()
        pages.target.side_effect = [("url1", "token1"), ("url2", "token2")]
        pages.wait.return_value = {"loaded": True, "paint_timeout": True}
        result = browser.open_page(pages, 0)
        self.assertEqual(pages.wait.call_count, 2)
        self.assertEqual(len(result["attempts"]), 2)
        self.assertEqual(result["method"], "parent_content_moz_after_paint_receipt")
        browser.js.assert_any_call(bench.FINISH_PAGE, ["token1", True])
        browser.js.assert_any_call(bench.FINISH_PAGE, ["token2", False])

    def test_teardown_uses_pids_and_ignores_exited_permission_error(self):
        tree = {100: process(), 101: process(100, 200)}
        child = Mock(pid=100)
        identities = [SimpleNamespace(returncode=0, stdout=tree[101]["started"]),
                      SimpleNamespace(returncode=1, stdout=""),  # gone after denied kill
                      SimpleNamespace(returncode=0, stdout=tree[100]["started"]),
                      SimpleNamespace(returncode=1, stdout=""),
                      SimpleNamespace(returncode=1, stdout="")]
        with patch.object(bench, "process_tree", return_value=tree), \
                patch.object(bench.subprocess, "run", side_effect=identities), \
                patch.object(bench.os, "kill", side_effect=[PermissionError("exited"), None]) as kill, \
                patch.object(bench.os, "killpg") as killpg:
            bench.terminate_tree(child, tree)
        self.assertEqual(kill.call_args_list[0].args, (101, signal.SIGTERM))
        killpg.assert_not_called()

    def test_cleanup_failures_do_not_replace_measurement_or_exception(self):
        browser = bench.Browser(Path("unused"), {})
        browser.client = Mock()
        browser.client.close.side_effect = PermissionError("socket")
        browser.process = Mock(pid=100)
        browser.profile = Path("unused-temp-profile")
        with patch.object(bench, "terminate_tree", side_effect=PermissionError("gone")), \
                patch.object(bench.shutil, "rmtree", side_effect=PermissionError("cleanup")):
            browser.__exit__(None, None, None)
        self.assertEqual(len(browser.cleanup_errors), 3)

    def test_page_cleanup_failure_keeps_completed_sample(self):
        browser = bench.Browser(Path("unused"), {})
        browser.js = Mock(side_effect=[True, PermissionError("cleanup")])
        browser.async_js = Mock(return_value=clock_fixture())
        pages = Mock()
        pages.target.return_value = ("url", "token")
        pages.wait.return_value = {"loaded": True, "paint_timeout": False,
                                  "fcp_start_ms": 30, "time_origin_ms": 1700000000000}
        self.assertEqual(browser.open_page(pages, 0)["ms"], 50)
        self.assertEqual(len(browser.cleanup_errors), 1)

    def test_speedometer_context_cleanup_keeps_score(self):
        browser = bench.Browser(Path("unused"), {})
        browser.client = Mock()
        browser.client.set_context.side_effect = [None, PermissionError("already exited")]
        browser.client.cmd.side_effect = [["old"], None, {"handle": "new"}, None, None, None]
        browser.client.execute.return_value = {"score": 22.5, "text": "22.5"}
        self.assertEqual(bench.speedometer(browser)["score"], 22.5)
        self.assertEqual(len(browser.cleanup_errors), 1)

    def test_comparison_labels_ratio_and_old_rss_fallback(self):
        a = {"label": "Before", "summary": {"speedometer": {"median": 20},
             "memory_mb_1": {"median": 1000, "method": "rss_sum_fallback"}}}
        b = {"label": "After", "summary": {"speedometer": {"median": 25}}}
        table = compare.comparison(a, b)
        self.assertIn("A: Before | B: After | B/A ratio", table)
        self.assertIn("| Speedometer 3.1 | 20 | 25 | 1.250× |", table)
        self.assertIn("RSS fallback; see RSS rows", table)


if __name__ == "__main__":
    unittest.main()
