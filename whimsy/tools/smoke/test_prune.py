"""Old smoke results pile up (~25 MB of screenshots per run) with nothing to
remove them; prune_old_results must keep only the newest runs/versions and
never touch anything it didn't create itself."""
import os
import shutil
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from whimsy.tools.smoke.run import prune_old_results, RUN_ID_RE


class PruneOldResultsTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.results = Path(self.tmp.name)
        self.patcher = mock.patch('whimsy.tools.smoke.run.RESULTS', self.results)
        self.patcher.start()
        self.addCleanup(self.patcher.stop)

    def make_run(self, version, run_id, make_file=True):
        run = self.results/version/run_id
        run.mkdir(parents=True)
        if make_file:
            (run/'screenshot.png').write_bytes(b'x')
        return run

    def test_keeps_newest_three_runs_per_version_and_prunes_the_rest(self):
        runs = [self.make_run('v1', f'2026010{n}T000000Z-aaaaaaaa') for n in range(1, 6)]
        prune_old_results(keep_runs=3, keep_versions=3)
        remaining = sorted(p.name for p in (self.results/'v1').iterdir())
        self.assertEqual(remaining, [r.name for r in runs[-3:]])
        self.assertEqual(len(remaining), 3)

    def test_keeps_newest_three_versions_and_prunes_older_version_folders_entirely(self):
        versions = ['v1', 'v2', 'v3', 'v4', 'v5']
        for i, v in enumerate(versions):
            run = self.make_run(v, '20260101T000000Z-aaaaaaaa')
            # Space out mtimes so version-folder recency is unambiguous.
            stamp = 1700000000 + i * 1000
            os.utime(run, (stamp, stamp))
            os.utime(self.results/v, (stamp, stamp))
        prune_old_results(keep_runs=3, keep_versions=3)
        remaining_versions = sorted(p.name for p in self.results.iterdir())
        self.assertEqual(remaining_versions, ['v3', 'v4', 'v5'])
        self.assertEqual(len(remaining_versions), 3)

    def test_an_unrelated_file_and_a_symlinked_version_folder_survive(self):
        self.make_run('v1', '20260101T000000Z-aaaaaaaa')
        (self.results/'v1.json').write_text('{}')  # the aggregate report, a sibling file not a dir
        real_target = Path(self.tmp.name).parent/'outside-results-target'
        real_target.mkdir(exist_ok=True)
        self.addCleanup(lambda: shutil.rmtree(real_target, ignore_errors=True))
        link = self.results/'v0-link'
        link.symlink_to(real_target)
        for i in range(5):
            self.make_run('v1', f'2026020{i}T000000Z-bbbbbbbb')
        prune_old_results(keep_runs=1, keep_versions=5)
        self.assertTrue((self.results/'v1.json').exists(), "a plain file beside the version folders is untouched")
        self.assertTrue(link.is_symlink(), "a symlinked 'version folder' is never followed or removed")
        self.assertTrue(real_target.exists(), "the symlink's target survives too")

    def test_a_run_folder_that_does_not_match_the_naming_pattern_is_left_alone(self):
        self.make_run('v1', 'my-manual-notes', make_file=False)
        for i in range(5):
            self.make_run('v1', f'2026030{i}T000000Z-cccccccc')
        prune_old_results(keep_runs=1, keep_versions=5)
        remaining = sorted(p.name for p in (self.results/'v1').iterdir())
        self.assertIn('my-manual-notes', remaining, "a folder not matching RUN_ID_RE is never pruned")
        self.assertEqual(len(remaining), 2, "one kept run plus the untouched non-matching folder")

    def test_the_current_run_and_the_reports_own_output_are_always_kept_even_if_oldest(self):
        oldest = self.make_run('v1', '20260101T000000Z-aaaaaaaa')
        for i in range(1, 5):
            self.make_run('v1', f'2026010{i+1}T000000Z-aaaaaaaa')
        prune_old_results(keep_runs=1, keep_versions=1, keep={oldest})
        self.assertTrue(oldest.exists(), "the folder named in `keep` survives even though it sorts oldest")

    def test_a_removal_failure_does_not_raise(self):
        run = self.make_run('v1', '20260101T000000Z-aaaaaaaa')
        for i in range(1, 5):
            self.make_run('v1', f'2026010{i+1}T000000Z-aaaaaaaa')
        # Simulate a permission-style removal failure, portably and without
        # depending on running as non-root.
        original_rmtree = shutil.rmtree
        def flaky_rmtree(path, *a, **k):
            if str(path) == str(run):
                raise OSError("simulated permission denied")
            return original_rmtree(path, *a, **k)
        with mock.patch('whimsy.tools.smoke.run.shutil.rmtree', side_effect=flaky_rmtree):
            prune_old_results(keep_runs=1, keep_versions=1)  # must not raise
        self.assertTrue(run.exists(), "the folder whose removal failed is still there")

    def test_run_id_pattern_matches_the_real_shape_and_rejects_lookalikes(self):
        self.assertTrue(RUN_ID_RE.match('20261225T053854Z-8f78d2cc'))
        self.assertFalse(RUN_ID_RE.match('not-a-run-id'))
        self.assertFalse(RUN_ID_RE.match('20261225T053854Z-8f78d2cc-extra'))


if __name__ == '__main__':
    unittest.main()
