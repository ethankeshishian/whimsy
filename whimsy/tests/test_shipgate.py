"""The ship gate takes a green full verify of HEAD, or of an ancestor when only
release notes changed since. Run with python3 whimsy/tests/test_shipgate.py."""
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tools"))
import shipgate  # noqa: E402

NOTES = sorted(shipgate.NOTES)


class ShipGate(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.repo = Path(tmp.name)
        self.git("init", "-q")
        self.records = {}
        self.base = self.commit("src/app.js", *NOTES)

    def git(self, *args):
        return shipgate.git(self.repo, "-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", *args)

    def commit(self, *paths):
        for path in paths:
            file = self.repo / path
            file.parent.mkdir(parents=True, exist_ok=True)
            file.write_text(file.read_text() + "x" if file.exists() else "x")
        self.git("add", "--", *paths)
        self.git("commit", "-qm", "c")
        return self.git("rev-parse", "HEAD").strip()

    def record(self, sha, **changes):
        self.records[sha] = {"mode": "all", "status": 0, "dirty": False, "built_commit": sha, "build_dirty": False, **changes}
        path = self.repo / ".surfer/verify/verified.json"
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(self.records))

    def refused(self):
        green, why = shipgate.check(self.repo)
        self.assertIsNone(green)
        return why

    def test_head_verified(self):
        self.record(self.base)
        self.assertEqual(shipgate.check(self.repo), (self.base, None))

    def test_nothing_recorded(self):
        self.assertIn("no verify run", self.refused())

    def test_notes_only_commits_use_the_verified_ancestor(self):
        self.record(self.base)
        self.commit(*NOTES)
        self.commit(NOTES[0])
        self.assertEqual(shipgate.check(self.repo), (self.base, None))

    def test_any_other_file_needs_its_own_verify(self):
        self.record(self.base)
        self.commit(*NOTES, "src/app.js")
        self.commit(*NOTES)
        self.assertIn("no verify run", self.refused())

    def test_the_notes_must_stay_ordinary_files(self):
        self.record(self.base)
        notes = self.repo / NOTES[0]

        def linked():
            notes.unlink()
            notes.symlink_to("app.js")

        for change in (lambda: notes.chmod(0o755), linked, notes.unlink):
            with self.subTest(change):
                change()
                self.git("add", "-A")
                self.git("commit", "-qm", "c")
                self.assertIn("no verify run", self.refused())
                self.git("reset", "-q", "--hard", self.base)

    def test_the_ancestor_must_be_a_clean_green_full_verify(self):
        self.commit(*NOTES)
        for bad in ({"mode": "quick"}, {"status": 1}, {"dirty": True}, {"build_dirty": True}, {"built_commit": "other"}):
            with self.subTest(bad):
                self.record(self.base, **bad)
                self.assertIsNotNone(self.refused())

    def test_heads_own_red_run_is_not_excused(self):
        self.record(self.base)
        head = self.commit(*NOTES)
        for mode in ("all", "quick"):
            with self.subTest(mode):
                self.record(head, mode=mode, status=1)
                self.assertIsNotNone(self.refused())


if __name__ == "__main__":
    unittest.main()
