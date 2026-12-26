"""The nightly checks Whimsy's patches against a new Firefox before it deletes
the engine (with the build in it) and spends over an hour preparing the new one.

  python3 -m unittest discover -s whimsy/updater/tests
"""
import json
import os
import shutil
import tempfile
import unittest

from _env import git, updater


def write(root, rel, text):
    path = os.path.join(root, rel)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w") as f:
        f.write(text)


def patch(rel, old, new):
    return f"diff --git a/{rel} b/{rel}\n--- a/{rel}\n+++ b/{rel}\n@@ -1 +1 @@\n-{old}\n+{new}\n"


class PatchCheck(unittest.TestCase):
    """A fake Mozilla repository tagged 159.0 and 160.0.1, and a checkout whose
    engine is 159.0 with a build in it."""

    def setUp(self):
        self.tmp = tempfile.mkdtemp(prefix="whimsy-patch-check-")
        self.addCleanup(shutil.rmtree, self.tmp, True)
        self.firefox = os.path.join(self.tmp, "firefox")
        self.repo = os.path.join(self.tmp, "whimsy")
        os.makedirs(self.firefox)
        git(self.firefox, "init", "-q", "-b", "main")
        git(self.firefox, "config", "uploadpack.allowFilter", "true")
        git(self.firefox, "config", "uploadpack.allowAnySHA1InWant", "true")
        self.release("159.0", "one", "same")
        self.release("160.0.1", "two", "same")
        write(self.repo, "src/browser/tabs.patch", patch("browser/tabs.js", "same", "zen"))
        write(self.repo, "src/browser/whimsy-tabs.patch", patch("browser/tabs.js", "zen", "whimsy"))
        write(self.repo, "engine/config/milestone.txt", "159.0\n")
        write(self.repo, "engine/obj-x/build", "the build")
        self.commands = []
        for name, value in {"FIREFOX_GIT": "file://" + self.firefox,
                            "sh": lambda cmd, **kw: self.commands.append(cmd)}.items():
            self.addCleanup(setattr, updater, name, getattr(updater, name))
            setattr(updater, name, value)

    def release(self, version, session, tabs):
        write(self.firefox, "browser/session.js", session + "\n")
        write(self.firefox, "browser/tabs.js", tabs + "\n")
        write(self.firefox, "unpatched.txt", version + "\n")
        git(self.firefox, "add", "-A")
        git(self.firefox, "commit", "-qm", version)
        git(self.firefox, "tag", f"FIREFOX_{version.replace('.', '_')}_RELEASE")

    def want(self, version):
        write(self.repo, "surfer.json", json.dumps({"version": {"version": version}}))

    def build_kept(self):
        return os.path.exists(os.path.join(self.repo, "engine", "obj-x", "build"))

    def test_patches_on_top_of_each_other_apply(self):
        self.assertEqual(updater.patches_that_fail(self.repo, "160.0.1"), [])

    def test_every_failing_patch_is_named(self):
        write(self.repo, "src/browser/session.patch", patch("browser/session.js", "one", "zen"))
        write(self.repo, "src/gone.patch", patch("removed.js", "x", "y"))
        self.assertEqual(updater.patches_that_fail(self.repo, "159.0")[0][0], "src/gone.patch")
        failing = updater.patches_that_fail(self.repo, "160.0.1")
        self.assertEqual([p for p, _ in failing], ["src/browser/session.patch", "src/gone.patch"])
        self.assertIn("browser/session.js", failing[0][1])

    def test_a_failing_patch_keeps_the_engine_and_its_build(self):
        write(self.repo, "src/browser/session.patch", patch("browser/session.js", "one", "zen"))
        self.want("160.0.1")
        with self.assertRaises(RuntimeError) as e:
            updater.ensure_engine(self.repo, check_patches=True)
        self.assertIn("src/browser/session.patch", str(e.exception))
        self.assertTrue(self.build_kept())
        self.assertEqual(self.commands, [])
        self.want("159.0")  # restore_repo puts the old version back: nothing to download
        updater.ensure_engine(self.repo)
        self.assertTrue(self.build_kept())
        self.assertEqual(self.commands, [])

    def test_patches_that_apply_download_as_before(self):
        self.want("160.0.1")
        updater.ensure_engine(self.repo, check_patches=True)
        self.assertFalse(self.build_kept())
        self.assertEqual(self.commands[0], "npm run download")

    def test_when_it_cant_tell_it_downloads_as_before(self):
        self.want("161.0")  # Mozilla hasn't tagged it yet
        self.assertIsNone(updater.patches_that_fail(self.repo, "161.0"))
        updater.ensure_engine(self.repo, check_patches=True)
        self.assertEqual(self.commands[0], "npm run download")


if __name__ == "__main__":
    unittest.main()
