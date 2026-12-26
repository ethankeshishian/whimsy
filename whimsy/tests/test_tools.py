"""Tests for whimsy/tools that need no engine: the merge drivers on fixture
repositories, the patch check, the URL resolver, the build-kind rules, the
log classifier on real W24 log excerpts, the engine-overrides ledger and the
queue's ordering.

    python3 -m unittest whimsy/tests/test_tools.py
"""
import importlib.util
import json
import os
import shutil
import subprocess
import sys
import tempfile
import textwrap
import time
import unittest
from unittest import mock
from pathlib import Path

HERE = Path(__file__).resolve().parent
WHIMSY = HERE.parent
TOOLS = WHIMSY / "tools"
ROOT = WHIMSY.parent
FIXTURES = HERE / "fixtures" / "logs"
sys.path.insert(0, str(TOOLS))
import aievals_report  # noqa: E402
import buildkind  # noqa: E402
import buildstate  # noqa: E402
import merge_features  # noqa: E402
import merge_listfile  # noqa: E402
import patchtools  # noqa: E402
import reason  # noqa: E402
import urlcheck  # noqa: E402

GIT_ID = ["-c", "user.name=Test", "-c", "user.email=test@example.org"]


def git(cwd, *args, check=True):
    return subprocess.run(["git", *GIT_ID, *args], cwd=cwd, capture_output=True, text=True, check=check)


def make_engine(root):
    """A tiny 'Firefox' repo: engine/browser/foo.mjs with 30 lines."""
    engine = Path(root) / "engine"
    (engine / "browser").mkdir(parents=True)
    (engine / "browser" / "foo.mjs").write_text("".join(f"line {i}\n" for i in range(1, 31)))
    git(engine, "init", "-q")
    git(engine, "add", ".")
    git(engine, "commit", "-qm", "Firefox")
    return engine


def patch_for(rel, original, modified):
    return patchtools.regenerate(rel, original.encode(), modified.encode())


def edited(lines_changes):
    """30 numbered lines with {lineno: replacement or (insert_after)} edits."""
    out = []
    for i in range(1, 31):
        line = f"line {i}\n"
        change = lines_changes.get(i)
        if isinstance(change, tuple):
            out.append(line)
            out.append(change[0])
        elif change is not None:
            out.append(change)
        else:
            out.append(line)
    return "".join(out)


class PatchMergeTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.mkdtemp()
        self.engine = make_engine(self.tmp)
        self.rel = "browser/foo.mjs"
        self.original = (self.engine / self.rel).read_text()
        self.old_root, self.old_engine = patchtools.ROOT, patchtools.ENGINE
        patchtools.ROOT, patchtools.ENGINE = self.tmp, str(self.engine)
        (Path(self.tmp) / "src" / "browser").mkdir(parents=True)
        # Zen's own patch for the file: a line after 5.
        self.zen_text = edited({5: ("zen line\n",)})
        (Path(self.tmp) / "src/browser/foo-mjs.patch").write_text(patch_for(self.rel, self.original, self.zen_text))
        self.patch_rel = "src/browser/whimsy-foo-mjs.patch"

    def tearDown(self):
        patchtools.ROOT, patchtools.ENGINE = self.old_root, self.old_engine
        shutil.rmtree(self.tmp)

    def whimsy_patch(self, changes):
        """A whimsy patch on top of Zen's: changes apply to the Zen-patched text."""
        zen_lines = self.zen_text.splitlines(keepends=True)
        text = "".join(zen_lines)
        for n, change in changes.items():
            idx = [i for i, l in enumerate(zen_lines) if l == f"line {n}\n"][0]
            if isinstance(change, tuple):
                zen_lines.insert(idx + 1, change[0])
            else:
                zen_lines[idx] = change
        return patchtools.regenerate(self.rel, self.zen_text.encode(), "".join(zen_lines).encode())

    def write_versions(self, base, ours, theirs):
        paths = []
        for name, text in (("base", base), ("ours", ours), ("theirs", theirs)):
            p = Path(self.tmp) / f"{name}.patch"
            p.write_text(text)
            paths.append(str(p))
        return paths

    def test_two_lanes_hunks_both_survive_and_apply(self):
        base = self.whimsy_patch({10: ("base hunk\n",)})
        ours = self.whimsy_patch({10: ("base hunk\n",), 20: ("ours hunk\n",)})
        theirs = self.whimsy_patch({10: ("base hunk\n",), 28: ("theirs hunk\n",)})
        b, o, t = self.write_versions(base, ours, theirs)
        self.assertEqual(patchtools.merge(b, o, t, self.patch_rel), 0)
        merged = open(o).read()
        self.assertIn("+ours hunk", merged)
        self.assertIn("+theirs hunk", merged)
        self.assertIn("+base hunk", merged)
        self.assertIsNone(patchtools.check_patch(str(Path(self.tmp) / self.patch_rel), text=merged))

    def test_same_line_conflict_is_reported_not_guessed(self):
        base = self.whimsy_patch({10: ("base hunk\n",)})
        ours = self.whimsy_patch({10: ("base hunk\n",), 15: "ours 15\n"})
        theirs = self.whimsy_patch({10: ("base hunk\n",), 15: "theirs 15\n"})
        b, o, t = self.write_versions(base, ours, theirs)
        self.assertEqual(patchtools.merge(b, o, t, self.patch_rel), 1)
        self.assertEqual(open(o).read(), ours, "ours is left for a person to resolve")

    def test_corrupt_hunk_header_fails_the_check(self):
        good = self.whimsy_patch({10: ("base hunk\n",)})
        bad = good.replace(" line 9\n", " line 99\n", 1)  # a context line the source never had
        p = Path(self.tmp) / self.patch_rel
        p.write_text(bad)
        problem = patchtools.check_patch(str(p))
        self.assertIsNotNone(problem)
        self.assertIn("does not apply", problem)

    def test_textually_merged_patch_that_lost_context_fails_the_check(self):
        # What git's text merge does to two lanes' hunks: a hunk whose line
        # counts no longer match its body.
        good = self.whimsy_patch({10: ("base hunk\n",), 20: ("ours hunk\n",)})
        broken = good.replace("+ours hunk\n", "+ours hunk\n+another\n")
        p = Path(self.tmp) / self.patch_rel
        p.write_text(broken)
        self.assertIsNotNone(patchtools.check_patch(str(p)))


FEATURES_BASE = textwrap.dedent("""\
    # Generated by whimsy/overlay.py. Don't edit.

    - name: whimsy.feature.ctrl-tab
      value: true

    - name: whimsy.feature.ui-zoom
      value: true

    # Arc-style Ctrl+Tab: recently used order.
    - name: browser.ctrlTab.sortByRecentlyUsed
      value: true
    """)


class FeaturesMergeTests(unittest.TestCase):
    def test_both_added_blocks_keep_their_values(self):
        ours = FEATURES_BASE.replace("- name: whimsy.feature.ctrl-tab",
                                     "- name: whimsy.feature.image-drop\n  value: true\n\n- name: whimsy.feature.ctrl-tab")
        theirs = FEATURES_BASE.replace("- name: whimsy.feature.ctrl-tab",
                                       "- name: whimsy.feature.cmd-tab-numbers\n  value: true\n\n- name: whimsy.feature.ctrl-tab")
        # Plain git loses one value: this is W24's 51fe763a.
        with tempfile.TemporaryDirectory() as t:
            for n, text in (("b", FEATURES_BASE), ("o", ours), ("th", theirs)):
                open(os.path.join(t, n), "w").write(text)
            plain = subprocess.run(["git", "merge-file", "-p", f"{t}/o", f"{t}/b", f"{t}/th"], capture_output=True, text=True).stdout
        self.assertFalse(merge_features.well_formed(plain), "git's own merge is the broken shape")
        merged = merge_features.merge_text(FEATURES_BASE, ours, theirs)
        self.assertIsNotNone(merged)
        self.assertTrue(merge_features.well_formed(merged))
        names = [n for n, _ in merge_features.parse(merged)[1]]
        self.assertEqual(sorted(names[:2]), ["whimsy.feature.cmd-tab-numbers", "whimsy.feature.image-drop"])
        self.assertEqual(names[2], "whimsy.feature.ctrl-tab")
        self.assertEqual(merged.count("value: true"), 5)
        self.assertIn("# Arc-style Ctrl+Tab", merged)

    def test_a_side_that_removes_a_block_wins(self):
        ours = FEATURES_BASE.replace("- name: whimsy.feature.ui-zoom\n  value: true\n\n", "")
        theirs = FEATURES_BASE.replace("value: true\n\n# Arc", "value: false\n\n# Arc")
        merged = merge_features.merge_text(FEATURES_BASE, ours, theirs)
        self.assertNotIn("ui-zoom", merged)
        self.assertIn("- name: whimsy.feature.ctrl-tab\n  value: true", merged)

    def test_driver_cli_writes_ours(self):
        with tempfile.TemporaryDirectory() as t:
            ours = FEATURES_BASE.replace("- name: whimsy.feature.ctrl-tab", "- name: whimsy.feature.a\n  value: true\n\n- name: whimsy.feature.ctrl-tab")
            theirs = FEATURES_BASE.replace("- name: whimsy.feature.ctrl-tab", "- name: whimsy.feature.b\n  value: true\n\n- name: whimsy.feature.ctrl-tab")
            for n, text in (("b", FEATURES_BASE), ("o", ours), ("th", theirs)):
                open(os.path.join(t, n), "w").write(text)
            r = subprocess.run([sys.executable, str(TOOLS / "merge_features.py"), f"{t}/b", f"{t}/o", f"{t}/th", "prefs/whimsy/features.yaml"],
                               capture_output=True, text=True)
            self.assertEqual(r.returncode, 0, r.stderr)
            self.assertTrue(merge_features.well_formed(open(f"{t}/o").read()))


LIST_BASE = textwrap.dedent('''\
    """overlay"""
    FEATURES = [
        {"id": "ctrl-tab", "title": "Ctrl+Tab",
         "detect": [("prefs", r"name:\\s*browser\\.ctrlTab")]},
        {"id": "ui-zoom", "title": "Interface zoom",
         "detect": [("src", r"ui-zoom")]},
    ]
    ''')


class ListMergeTests(unittest.TestCase):
    def test_entries_added_at_the_same_place_are_both_kept(self):
        ours = LIST_BASE.replace('    {"id": "ctrl-tab"', '    {"id": "cmd-tab-numbers", "title": "Numbers",\n     "detect": [("src/zen", r"tab-?number")]},\n    {"id": "ctrl-tab"')
        theirs = LIST_BASE.replace('    {"id": "ctrl-tab"', '    # W24 image drop\n    {"id": "image-drop", "title": "Drop",\n     "detect": [("src/zen", r"imageDrop"),\n                ("src/browser", r"openDropped")]},\n    {"id": "ctrl-tab"')
        text, conflicts, unresolved = merge_listfile.merge_text(LIST_BASE, ours, theirs)
        self.assertEqual(conflicts, 1)
        self.assertEqual(unresolved, 0)
        self.assertNotIn("<<<<", text)
        ns = {}
        exec(text, ns)
        ids = [f["id"] for f in ns["FEATURES"]]
        self.assertEqual(ids, ["cmd-tab-numbers", "image-drop", "ctrl-tab", "ui-zoom"])

    def test_entries_are_kept_under_every_conflict_style(self):
        ours = LIST_BASE.replace('    {"id": "ctrl-tab"', '    {"id": "a", "title": "A",\n     "detect": [("src", r"alpha")]},\n    {"id": "ctrl-tab"')
        theirs = LIST_BASE.replace('    {"id": "ctrl-tab"', '    {"id": "b", "title": "B",\n     "detect": [("src", r"beta")]},\n    {"id": "ctrl-tab"')
        for style in ("merge", "diff3", "zdiff3"):
            # A user's global merge.conflictStyle (the owner's is zdiff3).
            with tempfile.NamedTemporaryFile("w", suffix=".gitconfig") as cfg:
                cfg.write(f"[merge]\n\tconflictStyle = {style}\n"); cfg.flush()
                with mock.patch.dict(os.environ, {"GIT_CONFIG_GLOBAL": cfg.name}):
                    text, conflicts, unresolved = merge_listfile.merge_text(LIST_BASE, ours, theirs)
            self.assertEqual((conflicts, unresolved), (1, 0), style)
            ns = {}
            exec(text, ns)
            self.assertEqual([f["id"] for f in ns["FEATURES"]], ["a", "b", "ctrl-tab", "ui-zoom"], style)

    def test_same_entry_edited_both_ways_stays_a_conflict(self):
        ours = LIST_BASE.replace('"title": "Ctrl+Tab"', '"title": "Ours"')
        theirs = LIST_BASE.replace('"title": "Ctrl+Tab"', '"title": "Theirs"')
        text, conflicts, unresolved = merge_listfile.merge_text(LIST_BASE, ours, theirs)
        self.assertEqual(unresolved, 1)
        self.assertIn("<<<<<<<", text)

    def test_partial_entry_is_not_unioned(self):
        ours = LIST_BASE.replace('     "detect": [("prefs"', '     "extra": 1,\n     "detect": [("prefs"')
        theirs = LIST_BASE.replace('     "detect": [("prefs"', '     "other": 2,\n     "detect": [("prefs"')
        text, conflicts, unresolved = merge_listfile.merge_text(LIST_BASE, ours, theirs)
        self.assertEqual(unresolved, conflicts)


class GitDriverTests(unittest.TestCase):
    """End to end: git merge in a repository configured like env.sh does it."""

    def setUp(self):
        self.tmp = tempfile.mkdtemp()
        self.engine = make_engine(self.tmp)
        self.repo = Path(self.tmp)
        rel = "browser/foo.mjs"
        original = (self.engine / rel).read_text()
        (self.repo / "src/browser").mkdir(parents=True)
        (self.repo / "prefs/whimsy").mkdir(parents=True)
        (self.repo / "whimsy").mkdir()
        zen = edited({5: ("zen line\n",)})
        (self.repo / "src/browser/foo-mjs.patch").write_text(patch_for(rel, original, zen))

        def whimsy(changes):
            lines = zen.splitlines(keepends=True)
            for n, ch in changes.items():
                idx = lines.index(f"line {n}\n")
                lines.insert(idx + 1, ch)
            return patchtools.regenerate(rel, zen.encode(), "".join(lines).encode())

        self.whimsy = whimsy
        (self.repo / "src/browser/whimsy-foo-mjs.patch").write_text(whimsy({10: "base hunk\n"}))
        (self.repo / "prefs/whimsy/features.yaml").write_text(FEATURES_BASE)
        (self.repo / "whimsy/overlay.py").write_text(LIST_BASE)
        (self.repo / ".gitattributes").write_text(
            "src/**/whimsy-*.patch merge=whimsy-patch\nprefs/whimsy/features.yaml merge=whimsy-features\nwhimsy/overlay.py merge=whimsy-list\n")
        git(self.repo, "init", "-q", "-b", "dev")
        for name, script in (("whimsy-patch", "patchtools.py merge"), ("whimsy-features", "merge_features.py"), ("whimsy-list", "merge_listfile.py")):
            git(self.repo, "config", f"merge.{name}.driver", f"{sys.executable} {TOOLS}/{script} %O %A %B %P")
        git(self.repo, "add", ".")
        git(self.repo, "commit", "-qm", "base")
        self.env = dict(os.environ, WHIMSY_ROOT=str(self.repo), WHIMSY_ENGINE=str(self.engine))

    def tearDown(self):
        shutil.rmtree(self.tmp)

    def commit_lane(self, name, patch_changes, feature, entry):
        git(self.repo, "checkout", "-q", "-b", name, "dev")
        (self.repo / "src/browser/whimsy-foo-mjs.patch").write_text(self.whimsy(patch_changes))
        y = self.repo / "prefs/whimsy/features.yaml"
        y.write_text(y.read_text().replace("- name: whimsy.feature.ctrl-tab", f"- name: whimsy.feature.{feature}\n  value: true\n\n- name: whimsy.feature.ctrl-tab"))
        o = self.repo / "whimsy/overlay.py"
        o.write_text(o.read_text().replace('    {"id": "ctrl-tab"', f'    {{"id": "{feature}", "title": "{entry}",\n     "detect": [("src", r"{feature}")]}},\n    {{"id": "ctrl-tab"'))
        git(self.repo, "commit", "-qam", name)

    def test_merge_of_two_lanes_needs_no_hand_edit(self):
        self.commit_lane("lane/a", {10: "base hunk\n", 20: "a hunk\n"}, "a-feature", "A")
        self.commit_lane("lane/b", {10: "base hunk\n", 28: "b hunk\n"}, "b-feature", "B")
        git(self.repo, "checkout", "-q", "lane/a")
        r = subprocess.run(["git", *GIT_ID, "merge", "--no-ff", "-m", "merge b", "lane/b"], cwd=self.repo,
                           capture_output=True, text=True, env=self.env)
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        patch = (self.repo / "src/browser/whimsy-foo-mjs.patch").read_text()
        self.assertIn("+a hunk", patch)
        self.assertIn("+b hunk", patch)
        old = patchtools.ROOT, patchtools.ENGINE
        patchtools.ROOT, patchtools.ENGINE = str(self.repo), str(self.engine)
        try:
            self.assertIsNone(patchtools.check_patch(str(self.repo / "src/browser/whimsy-foo-mjs.patch")))
        finally:
            patchtools.ROOT, patchtools.ENGINE = old
        yaml = (self.repo / "prefs/whimsy/features.yaml").read_text()
        self.assertTrue(merge_features.well_formed(yaml))
        self.assertIn("a-feature", yaml)
        self.assertIn("b-feature", yaml)
        ns = {}
        exec((self.repo / "whimsy/overlay.py").read_text(), ns)
        self.assertEqual({f["id"] for f in ns["FEATURES"]}, {"a-feature", "b-feature", "ctrl-tab", "ui-zoom"})

    def test_real_source_conflict_still_stops_the_merge(self):
        self.commit_lane("lane/a", {10: "base hunk\n", 15: "a 15\n"}, "a-feature", "A")
        self.commit_lane("lane/b", {10: "base hunk\n", 15: "b 15\n"}, "b-feature", "B")
        git(self.repo, "checkout", "-q", "lane/a")
        r = subprocess.run(["git", *GIT_ID, "merge", "--no-ff", "-m", "merge b", "lane/b"], cwd=self.repo,
                           capture_output=True, text=True, env=self.env)
        self.assertNotEqual(r.returncode, 0)
        self.assertIn("whimsy-foo-mjs.patch", r.stdout + r.stderr)


class UrlcheckTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.mkdtemp()
        root = Path(self.tmp)
        dist = root / urlcheck.DIST
        (dist / "chrome" / "toolkit" / "content" / "global").mkdir(parents=True)
        (dist / "chrome" / "toolkit" / "content" / "global" / "a.js").write_text("")
        (dist / "chrome.manifest").write_text("manifest chrome/toolkit.manifest\nmanifest browser/chrome.manifest\n")
        (dist / "chrome" / "toolkit.manifest").write_text(
            "content global toolkit/content/global/\nresource autofill toolkit/res/autofill/\n"
            "override chrome://global/content/old.js chrome://global/content/a.js\n")
        (dist / "chrome" / "toolkit" / "res" / "autofill").mkdir(parents=True)
        (dist / "chrome" / "toolkit" / "res" / "autofill" / "Storage.sys.mjs").write_text("")
        (dist / "browser").mkdir()
        (dist / "browser" / "chrome.manifest").write_text("manifest chrome/browser.manifest\n")
        (dist / "browser" / "chrome").mkdir()
        (dist / "browser" / "chrome" / "browser.manifest").write_text("content browser browser/content/browser/\n")
        (dist / "browser" / "chrome" / "browser" / "content" / "browser" / "whimsy").mkdir(parents=True)
        (dist / "browser" / "chrome" / "browser" / "content" / "browser" / "whimsy" / "built.css").write_text("")
        (dist / "modules").mkdir()
        (dist / "modules" / "AppConstants.sys.mjs").write_text("")
        (dist / "browser" / "modules" / "whimsy").mkdir(parents=True)
        (dist / "browser" / "modules" / "whimsy" / "Whimsy.sys.mjs").write_text("")
        (dist / "moz-src" / "browser" / "components" / "sessionstore").mkdir(parents=True)
        (dist / "moz-src" / "browser" / "components" / "sessionstore" / "TabStateFlusher.sys.mjs").write_text("")
        (root / "src/zen/whimsy/tests").mkdir(parents=True)
        (root / "src/zen/whimsy/jar.inc.mn").write_text(
            "        content/browser/whimsy/new.css (../../zen/whimsy/content/new.css)\n"
            "% override chrome://global/content/x.svg chrome://browser/content/whimsy/new.css\n")
        (root / "src/zen/whimsy/moz.build").write_text('EXTRA_JS_MODULES.whimsy += [\n    "WhimsyNew.sys.mjs",\n]\n')
        self.root = root

    def tearDown(self):
        shutil.rmtree(self.tmp)

    def check(self, source):
        f = self.root / "src/zen/whimsy/tests/browser_whimsy_x.js"
        f.write_text(source)
        return urlcheck.check(str(self.root), [str(f)])

    def test_resolvable_and_declared_urls_pass(self):
        problems = self.check(textwrap.dedent('''\
            import("chrome://global/content/a.js");
            import("chrome://global/content/old.js");        // override
            import("resource://gre/modules/AppConstants.sys.mjs");
            import("resource:///modules/whimsy/Whimsy.sys.mjs");
            import("resource://autofill/Storage.sys.mjs");
            import("moz-src:///browser/components/sessionstore/TabStateFlusher.sys.mjs");
            load("chrome://browser/content/whimsy/built.css");
            load("chrome://browser/content/whimsy/new.css");   // declared in jar.inc.mn, not built yet
            import("resource:///modules/whimsy/WhimsyNew.sys.mjs"); // declared in moz.build
            load(`chrome://browser/content/whimsy/icons/${name}.svg`); // template prefix
            load("chrome://browser/content/");                 // a directory
            // import("chrome://global/content/nothing.js");   // comment line
            bad("chrome://nope/content/x.js"); // precheck: ignore-url
            '''))
        self.assertEqual(problems, [])

    def test_moved_module_is_named_with_its_new_url(self):
        problems = self.check('ChromeUtils.importESModule("resource:///modules/sessionstore/TabStateFlusher.sys.mjs");\n')
        self.assertEqual(len(problems), 1)
        self.assertIn("resource:///modules/sessionstore/TabStateFlusher.sys.mjs is not a packaged file", problems[0])
        self.assertIn("use moz-src:///browser/components/sessionstore/TabStateFlusher.sys.mjs", problems[0])

    def test_unregistered_package_and_missing_file(self):
        problems = self.check('a("chrome://nope/content/x.js");\nb("chrome://global/content/missing.js");\n')
        self.assertEqual(len(problems), 2)
        self.assertIn("no manifest registers it", problems[0])

    def test_patch_added_lines_are_checked(self):
        f = self.root / "src/x/whimsy-x.patch"
        f.parent.mkdir(parents=True)
        f.write_text("--- a/x\n+++ b/x\n@@ -1 +1,2 @@\n-import(\"chrome://global/content/gone.js\");\n+import(\"chrome://global/content/a.js\");\n+import(\"chrome://global/content/missing.js\");\n")
        problems = urlcheck.check(str(self.root), [str(f)])
        self.assertEqual(len(problems), 1)
        self.assertIn("missing.js", problems[0])


class BuildKindTests(unittest.TestCase):
    def test_kinds(self):
        reads = {
            "src/a/whimsy-x-cpp.patch": "--- a/dom/base/x.cpp\n+++ b/dom/base/x.cpp\n",
            "src/a/whimsy-x-mjs.patch": "--- a/browser/x.sys.mjs\n+++ b/browser/x.sys.mjs\n",
            "src/a/whimsy-moz-build.patch": "--- a/toolkit/moz.build\n+++ b/toolkit/moz.build\n",
            "src/a/whimsy-plist.patch": "--- a/browser/app/macbuild/Contents/Info.plist.in\n+++ b/x\n",
        }
        read = reads.__getitem__
        self.assertEqual(buildkind.kind_of("src/zen/whimsy/Whimsy.sys.mjs"), "faster")
        self.assertEqual(buildkind.kind_of("src/zen/whimsy/jar.inc.mn"), "faster")
        self.assertEqual(buildkind.kind_of("locales/en-US/browser/browser/whimsy.ftl"), "faster")
        self.assertEqual(buildkind.kind_of("src/zen/whimsy/moz.build"), "backend")
        self.assertEqual(buildkind.kind_of("src/zen/whimsy/tests/browser.toml"), "faster")
        self.assertEqual(buildkind.kind_of("src/a/whimsy-x-cpp.patch", read), "binaries")
        self.assertEqual(buildkind.kind_of("src/a/whimsy-x-mjs.patch", read), "faster")
        self.assertEqual(buildkind.kind_of("src/a/whimsy-moz-build.patch", read), "backend")
        bundle = 'MacOSBundle(\n    "!/dist/bin/x.app",\n)\n'
        self.assertEqual(buildkind.kind_of("src/zen/x/moz.build", lambda p: bundle), "full")
        self.assertEqual(buildkind.kind_of("src/zen/x/moz.build", lambda p: 'GeneratedFile("x")\n'), "full")
        self.assertEqual(buildkind.kind_of("src/zen/x/moz.build", lambda p: 'EXTRA_JS_MODULES += ["a.sys.mjs"]\n'), "backend")
        self.assertEqual(buildkind.kind_of("src/a/whimsy-plist.patch", read), "full")
        self.assertEqual(buildkind.kind_of("src/widget/cocoa/nsCocoaWindow.mm"), "binaries")
        self.assertEqual(buildkind.kind_of("surfer.json"), "full")
        self.assertEqual(buildkind.kind_of("configs/common/mozconfig"), "full")
        self.assertEqual(buildkind.kind_of("src/build/moz-build.patch", lambda p: ""), "full")
        self.assertEqual(buildkind.kind_of("package.json"), "faster")
        # Export-tier generators need mach build, not build binaries.
        self.assertEqual(buildkind.kind_of("src/zen/whimsy/components.conf"), "full")
        self.assertEqual(buildkind.kind_of("src/zen/whimsy/passkeys/nsIWhimsyPasskeys.idl"), "full")
        self.assertEqual(buildkind.kind_of("dom/webidl/Foo.webidl"), "full")
        self.assertEqual(buildkind.kind_of("ipc/PFoo.ipdl"), "full")
        self.assertEqual(buildkind.kind_of("modules/libpref/init/StaticPrefList.yaml"), "full")
        self.assertEqual(buildkind.kind_of("src/a/whimsy-x-cpp.patch", read), "binaries")

    def test_needed_takes_the_largest(self):
        self.assertEqual(buildkind.needed([])[0], "faster")
        self.assertEqual(buildkind.needed(["a.css", "src/zen/whimsy/moz.build"])[0], "backend")
        self.assertEqual(buildkind.needed(["src/zen/whimsy/moz.build", "x.cpp"])[0], "binaries")
        self.assertEqual(buildkind.needed(["x.cpp", "surfer.json"])[0], "full")


class BuildStateTests(unittest.TestCase):
    """The build a lane needs also covers what the shared engine was last
    built from (W26: a lane after passkeys tested a stale XUL)."""

    def setUp(self):
        self.repo = tempfile.mkdtemp()
        git(self.repo, "init", "-q", "-b", "dev")
        self.commit("src/zen/whimsy/a.css", "a {}\n", "base")
        self.base = self.head()
        obj = os.environ.get("WHIMSY_OBJDIR", "obj-aarch64-apple-darwin")
        self.app = Path(self.repo) / "engine" / obj / "dist/Whimsy.app"
        self.app.mkdir(parents=True)
        self.milestone = Path(self.repo) / "engine/config/milestone.txt"
        self.milestone.parent.mkdir(parents=True)
        self.milestone.write_text("# Firefox version\n145.0\n")

    def tearDown(self):
        shutil.rmtree(self.repo, ignore_errors=True)

    def commit(self, path, text, msg):
        f = Path(self.repo) / path
        if text is None:
            git(self.repo, "rm", "-q", path)
        else:
            f.parent.mkdir(parents=True, exist_ok=True)
            f.write_text(text)
            git(self.repo, "add", path)
        git(self.repo, "commit", "-qm", msg)
        return self.head()

    def head(self):
        return git(self.repo, "rev-parse", "HEAD").stdout.strip()

    def need(self, to="HEAD", at_least="faster"):
        return buildstate.need(self.repo, to, at_least)[0]

    def updater_record(self, commit, at, dirty=False):
        path = Path(self.repo) / buildstate.UPDATER_RECORD
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps({"commit": commit, "dirty": dirty, "at": at}))

    def test_no_record_or_an_unfinished_build_means_full(self):
        self.assertEqual(buildstate.base(self.repo)[0], None)
        self.assertEqual(self.need(), "full")
        buildstate.begin(self.repo, "HEAD", by="test")
        self.assertEqual(self.need(), "full", "a build that never finished leaves the engine unknown")
        buildstate.record(self.repo, "HEAD", "faster", by="test")
        self.assertEqual(self.need(), "faster")
        buildstate.invalidate(self.repo, by="hand build")
        self.assertEqual(self.need(), "full")

    def test_missing_objdir_or_app_overrides_a_built_record(self):
        buildstate.record(self.repo, "HEAD", "faster", by="test")
        self.assertEqual(self.need(), "faster")
        shutil.rmtree(self.app)
        kind, why = buildstate.need(self.repo)
        self.assertEqual(kind, "full")
        self.assertIn("built app is missing", why)
        self.assertIn("Whimsy.app", why)
        shutil.rmtree(self.app.parent.parent)
        kind, why = buildstate.need(self.repo)
        self.assertEqual(kind, "full")
        self.assertIn("objdir is missing", why)

    def test_firefox_version_is_recorded_and_changes_force_full(self):
        buildstate.record(self.repo, "HEAD", "faster", by="test")
        record_path = Path(self.repo) / buildstate.RECORD
        rec = json.loads(record_path.read_text())
        self.assertEqual(rec["firefox_version"], "145.0")
        self.assertEqual(self.need(), "faster")
        self.milestone.write_text("# upgraded engine\n146.0\n")
        kind, why = buildstate.need(self.repo)
        self.assertEqual(kind, "full")
        self.assertIn("145.0 -> 146.0", why)
        self.milestone.unlink()
        self.assertEqual(self.need(), "full")
        del rec["firefox_version"]
        record_path.write_text(json.dumps(rec))
        self.assertEqual(self.need(), "faster", "legacy records need no version field")

    def test_the_diff_from_the_built_commit_counts_not_just_the_lane(self):
        buildstate.record(self.repo, "HEAD", "faster", by="test")
        self.commit("src/zen/whimsy/b.css", "b {}\n", "css")
        self.assertEqual(self.need(), "faster")
        self.assertEqual(self.need(at_least="binaries"), "binaries", "never less than the lane's own rule")
        self.commit("src/zen/whimsy/x.cpp", "int x;\n", "native")
        self.assertEqual(self.need(), "binaries")

    def test_a_previous_lane_that_added_components_conf_forces_full_on_the_next(self):
        # passkeys: a lane merge (not on dev) added components.conf and a C++
        # patch and was built; dev's next lane changes only CSS.
        git(self.repo, "checkout", "-q", "-b", "lane", self.base)
        self.commit("src/zen/whimsy/components.conf", "Classes = []\n", "passkeys conf")
        self.commit("src/dom/whimsy-x-cpp.patch", "--- a/dom/base/x.cpp\n+++ b/dom/base/x.cpp\n", "passkeys patch")
        buildstate.record(self.repo, "HEAD", "full", by="lane-test passkeys")
        built = self.head()
        git(self.repo, "checkout", "-q", "dev")
        git(self.repo, "update-ref", "-d", "refs/heads/lane")
        nxt = self.commit("src/zen/whimsy/b.css", "b {}\n", "next lane: css only")
        self.assertEqual(buildkind.needed_between(self.base, nxt, cwd=self.repo)[0], "faster", "vs dev: front-end only")
        self.assertEqual(buildstate.base(self.repo)[0], built, "the built merge stays resolvable")
        self.assertEqual(git(self.repo, "rev-parse", buildstate.PIN).stdout.strip(), built, "pinned against gc")
        self.assertEqual(self.need(nxt), "full", "components.conf is gone from the tree the engine has")

    def test_a_deleted_patch_counts_as_the_files_it_patched(self):
        self.commit("src/dom/whimsy-x-cpp.patch", "--- a/dom/base/x.cpp\n+++ b/dom/base/x.cpp\n", "patch")
        buildstate.record(self.repo, "HEAD", "binaries", by="test")
        self.commit("src/dom/whimsy-x-cpp.patch", None, "drop the patch")
        self.assertEqual(self.need(), "binaries")

    def test_an_updater_build_after_ours_is_the_base(self):
        buildstate.record(self.repo, "HEAD", "faster", by="test")
        later = self.commit("src/zen/whimsy/x.cpp", "int x;\n", "native")
        self.assertEqual(self.need(), "binaries")
        self.updater_record(later, "2099-01-01T00:00:00-08:00")  # npm run ship built `later`
        self.assertEqual(buildstate.base(self.repo)[0], later)
        self.assertEqual(self.need(), "faster")
        self.updater_record(later, "2099-01-01T00:00:00-08:00", dirty=True)
        self.assertEqual(self.need(), "full", "a dirty updater build is unknown")

    def test_an_updater_build_that_never_finished_means_full(self):
        self.updater_record(self.base, "2000-01-01T00:00:00-08:00")
        buildstate.record(self.repo, "HEAD", "faster", by="test")
        self.assertEqual(self.need(), "faster", "our own record-build call does not count as foreign")
        os.remove(Path(self.repo) / buildstate.UPDATER_RECORD)  # begin_build, then a failed build
        self.assertEqual(self.need(), "full")

    def test_cli_prints_kind_and_why(self):
        env = dict(os.environ, WHIMSY_ROOT=self.repo)
        cli = [sys.executable, str(TOOLS / "buildstate.py")]
        subprocess.run([*cli, "record", "HEAD", "--kind", "faster", "--by", "cli"], env=env, check=True)
        self.assertEqual(subprocess.run([*cli, "base"], env=env, capture_output=True, text=True).stdout.strip(), self.base)
        out = subprocess.run([*cli, "need", "--to", "HEAD", "--at-least", "backend"], env=env,
                             capture_output=True, text=True).stdout
        self.assertEqual(out.split("\t")[0], "backend")
        shutil.rmtree(self.app)
        out = subprocess.run([*cli, "need"], env=env, capture_output=True, text=True, check=True).stdout
        self.assertEqual(len(out.splitlines()), 1)
        self.assertTrue(out.startswith("full\tFULL build: built app is missing:"), out)
        subprocess.run([*cli, "invalidate", "--by", "cli"], env=env, check=True)
        self.assertEqual(subprocess.run([*cli, "base"], env=env, capture_output=True, text=True).stdout, "")


class PrefsSyntaxTests(unittest.TestCase):
    """ffprefs writes a value bare unless it has a letter, '.', a space, a
    tab, a newline or a quote in it (tools/ffprefs get_value); a bare value
    must be a number or a boolean, or the prefs file is invalid (W26:
    pref("whimsy.dark-pages.sites", {}))."""

    @staticmethod
    def emitted(value):
        letters = any(c.isalpha() or c == "." for c in value) and value not in ("true", "false")
        if value == "" or any(c in value for c in ' \n\t"') or letters:
            return "string"
        return value

    def test_every_whimsy_pref_value_is_valid_pref_syntax(self):
        import re
        bad = []
        for yaml in sorted((ROOT / "prefs" / "whimsy").glob("*.yaml")):
            for n, line in enumerate(yaml.read_text().splitlines(), 1):
                m = re.match(r"^\s*value:\s*(.*?)\s*$", line)
                if not m:
                    continue
                raw = m.group(1)
                if raw[:1] in ("'", '"') and raw[-1:] == raw[:1]:
                    raw = raw[1:-1]
                out = self.emitted(raw)
                if out != "string" and not re.fullmatch(r"-?\d+|true|false", out):
                    bad.append(f"{yaml.name}:{n}: {line.strip()} -> pref(..., {out})")
        self.assertEqual(bad, [])

    def test_the_rule_catches_bare_json(self):
        self.assertEqual(self.emitted("{}"), "{}")
        self.assertEqual(self.emitted("{ }"), "string")
        self.assertEqual(self.emitted("-1"), "-1")


class ReasonTests(unittest.TestCase):
    def read(self, name):
        return (FIXTURES / name).read_text(errors="replace")

    def test_green_log(self):
        green, why, passed, failed, fails = reason.analyse(self.read("green.log"), 0)
        self.assertTrue(green, why)
        self.assertEqual((passed, failed), (21, 0))

    def test_green_counts_but_nonzero_exit_is_red_and_says_so(self):
        green, why, *_ = reason.analyse(self.read("green.log"), 1)
        self.assertFalse(green)
        self.assertIn("harness exit 1", why)

    def test_sigsegv_names_signal_and_file(self):
        green, why, *_ = reason.analyse(self.read("crash-sigsegv.log"), 1)
        self.assertFalse(green)
        self.assertTrue(why.startswith("crashed (SIGSEGV) in zen/whimsy/tests/browser_whimsy_screens.js"), why)
        self.assertIn("crash-stack.sh", why)

    def test_crash_with_moz_crash_reason(self):
        log = self.read("crash-sigsegv.log") + "Hit MOZ_CRASH(Missing chrome or resource URLs: resource:///modules/x.sys.mjs) at nsNetUtil.cpp\n"
        _, why, *_ = reason.analyse(log, 1)
        self.assertIn("Missing chrome or resource URLs: resource:///modules/x.sys.mjs", why)

    def test_missing_requested_file(self):
        green, why, *_ = reason.analyse("", 1, ["zen/whimsy/tests/browser_whimsy_nope.js"])
        self.assertFalse(green)
        self.assertEqual(why, "test file not found: zen/whimsy/tests/browser_whimsy_nope.js")

    def test_harness_found_nothing(self):
        log = "The mochitest command could not find any mochitests under the following\ntest path(s):\n\n zen/whimsy/tests/x.js\n"
        _, why, *_ = reason.analyse(log, 1)
        self.assertIn("found no tests", why)

    def test_timeout(self):
        log = " 0:01.00 TEST_START: zen/whimsy/tests/browser_whimsy_ctrl_tab_look.js\n 0:50.00 TEST-UNEXPECTED-TIMEOUT | zen/whimsy/tests/browser_whimsy_ctrl_tab_look.js | Test timed out\n\tPassed: 3\n\tFailed: 1\n"
        _, why, passed, failed, fails = reason.analyse(log, 1)
        self.assertIn("timed out in zen/whimsy/tests/browser_whimsy_ctrl_tab_look.js", why)
        self.assertEqual(len(fails), 1)

    def test_assertion_failures_name_the_files(self):
        log = ("TEST_START: zen/whimsy/tests/browser_whimsy_home.js\n"
               "TEST-UNEXPECTED-FAIL | zen/whimsy/tests/browser_whimsy_home.js | README icon is the balloon - got false\n"
               "TEST-UNEXPECTED-FAIL | zen/whimsy/tests/browser_whimsy_home.js | second - got 1\n"
               " 0:09.00 INFO Passed: 40\n 0:09.00 INFO Failed: 2\n")
        green, why, passed, failed, fails = reason.analyse(log, 1)
        self.assertFalse(green)
        self.assertEqual(why, "2 assertion(s) failed in zen/whimsy/tests/browser_whimsy_home.js")
        self.assertEqual(len(fails), 2)

    def test_expected_fail_lines_are_not_failures(self):
        log = "TEST-KNOWN-FAIL | a.js | x\nFAIL something EXPECTED-FAIL\n 0:09.00 INFO Passed: 4\n 0:09.00 INFO Failed: 0\n"
        green, why, *_ = reason.analyse(log, 0)
        self.assertTrue(green, why)

    def test_traceback(self):
        log = "Traceback (most recent call last):\n  File x\nValueError: boom\n"
        _, why, *_ = reason.analyse(log, 1)
        self.assertEqual(why, "harness error: ValueError: boom")

    def test_cli(self):
        r = subprocess.run([sys.executable, str(TOOLS / "reason.py"), str(FIXTURES / "crash-sigsegv.log"), "--exit", "1"],
                           capture_output=True, text=True)
        self.assertEqual(r.returncode, 1)
        lines = r.stdout.splitlines()
        self.assertEqual(lines[0], "RESULT red")
        self.assertTrue(lines[1].startswith("REASON crashed (SIGSEGV)"))


class CrashStackTests(unittest.TestCase):
    def test_reason_and_frames_from_lldb_log(self):
        r = subprocess.run(["zsh", str(TOOLS / "crash-stack.sh"), "--from-log", str(FIXTURES / "lldb-missing-url.log")],
                           capture_output=True, text=True)
        lines = r.stdout.splitlines()
        self.assertEqual(lines[0], "CRASH Missing chrome or resource URLs: resource:///modules/sessionstore/TabStateFlusher.sys.mjs")
        frames = [l for l in lines if l.startswith("frame #")]
        self.assertGreaterEqual(len(frames), 10)
        self.assertIn("CheckForBrokenChromeURL", "\n".join(frames))


class EngineOverridesLedgerTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.mkdtemp()
        self.engine = Path(self.tmp) / "engine"
        (self.engine / "toolkit").mkdir(parents=True)
        (self.engine / "toolkit" / "a.css").write_text('@import "x.css";\n')
        git(self.engine, "init", "-q")
        git(self.engine, "add", ".")
        git(self.engine, "commit", "-qm", "Firefox")
        spec = importlib.util.spec_from_file_location("engine_overrides", WHIMSY / "engine_overrides.py")
        self.mod = importlib.util.module_from_spec(spec)
        os.environ["WHIMSY_ROOT"] = self.tmp
        try:
            spec.loader.exec_module(self.mod)
        finally:
            del os.environ["WHIMSY_ROOT"]

    def tearDown(self):
        shutil.rmtree(self.tmp)

    def run_fixes(self, fixes, patch=None):
        m = self.mod
        m.ENGINE_TEXT_FIXES = fixes
        m.restore_previous_overrides()  # `engine_overrides.py --restore`, before the import
        if patch:  # what `surfer import` applies to the file
            path = self.engine / "toolkit" / "a.css"
            path.write_text(path.read_text() + patch)
        m.apply_engine_text_fixes()
        m.record_overrides(m.tracked_in_engine(m.text_fix_paths()))

    def test_main_keeps_the_patches_the_import_applied(self):
        # W25: main() ran the restore after `surfer import`, which checked out
        # Whimsy's patch to PictureInPicture.sys.mjs (its muted-tab check).
        fix = [("vpn-sheet", "toolkit/a.css", '@import "x.css";', '@import "y.css";', "why")]
        self.run_fixes(fix, patch="/* whimsy patch */\n")
        self.run_fixes(fix, patch="/* whimsy patch */\n")
        self.assertEqual((self.engine / "toolkit/a.css").read_text(), '@import "y.css";\n/* whimsy patch */\n')
        m = self.mod
        m.UPDATER = str(self.engine / "toolkit")  # main() skips without an updater dir
        m.CERT_FILES = []
        m.CERT = str(self.engine / "toolkit" / "a.css")
        m.copy_builtin_addons = m.override_branding_prefs = m.override_default_bookmarks = lambda: None
        m.main()
        self.assertIn("/* whimsy patch */", (self.engine / "toolkit/a.css").read_text(), "main() leaves the import's patches alone")

    def test_one_lanes_fix_is_reverted_before_the_next_lane(self):
        lane_a = [("vpn-sheet", "toolkit/a.css", '@import "x.css";', '@import "x.css";\n@import "chrome://browser/content/whimsy/only-in-a.css";', "why")]
        self.run_fixes(lane_a)
        self.assertIn("only-in-a.css", (self.engine / "toolkit/a.css").read_text())
        self.assertEqual(json.load(open(Path(self.tmp) / ".surfer/engine-overrides.json"))["paths"], ["toolkit/a.css"])
        self.run_fixes([])  # a lane without that fix
        self.assertEqual((self.engine / "toolkit/a.css").read_text(), '@import "x.css";\n', "Firefox's text is back")
        self.assertEqual(json.load(open(Path(self.tmp) / ".surfer/engine-overrides.json"))["paths"], [])

    def test_missing_ledger_and_untracked_paths_are_harmless(self):
        self.mod.ENGINE_TEXT_FIXES = [("x", "toolkit/not-tracked.css", "a", "b", "why")]
        self.mod.restore_previous_overrides()
        self.mod.record_overrides(self.mod.tracked_in_engine(self.mod.text_fix_paths()))
        self.assertEqual(json.load(open(Path(self.tmp) / ".surfer/engine-overrides.json"))["paths"], [])


class QueueTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.mkdtemp()
        self.env = dict(os.environ, WHIMSY_QUEUE=f"{self.tmp}/queue", WHIMSY_LOCK=f"{self.tmp}/lock.d",
                        WHIMSY_MAIN=self.tmp, WHIMSY_RUNS=f"{self.tmp}/runs",
                        # No 16 s turn-taking between tickets, and only this
                        # test's own processes count as engine work: a real
                        # build elsewhere on the machine must not stall it.
                        WHIMSY_QUEUE_YIELD="0", WHIMSY_ENGINE_BUSY=f"whimsy-test-engine-{os.path.basename(self.tmp)}",
                        # The Mac's real memory pressure must not stall or
                        # stop these tickets; tests set the level here.
                        WHIMSY_PRESSURE_FILE=f"{self.tmp}/pressure", WHIMSY_MEM_POLL="0.2",
                        # Likewise the Mac's real free disk space.
                        WHIMSY_FREE_FILE=f"{self.tmp}/free", WHIMSY_DISK_POLL="0.2")
        self.env.pop("WHIMSY_TICKET", None)
        self.pressure = Path(self.tmp) / "pressure"
        self.pressure.write_text("1")
        self.free = Path(self.tmp) / "free"
        self.free.write_text("999")

    def q(self, *args, timeout=60):
        return subprocess.run(["zsh", str(TOOLS / "queue.sh"), *args], env=self.env, capture_output=True, text=True, timeout=timeout)

    def tearDown(self):
        pid_file = Path(self.tmp) / "queue" / "worker.pid"
        if pid_file.exists():
            try:
                os.kill(int(pid_file.read_text()), 15)
            except (ProcessLookupError, ValueError):
                pass
        shutil.rmtree(self.tmp, ignore_errors=True)

    def test_tickets_run_in_order_normal_before_low_and_exit_codes_pass_through(self):
        out = Path(self.tmp) / "order.txt"
        first = self.q("submit", "--name", "first", "--", "sh", "-c", f"sleep 1; echo first >> {out}").stdout.strip()
        low = self.q("submit", "--low", "--name", "verify", "--", "sh", "-c", f"echo low >> {out}").stdout.strip()
        second = self.q("submit", "--name", "second", "--", "sh", "-c", f"echo second >> {out}; exit 3").stdout.strip()
        dup = self.q("submit", "--low", "--dedupe", "--name", "verify", "--", "sh", "-c", "echo dup").stdout.strip()
        self.assertEqual(dup, low, "a pending ticket of the same name is reused")
        self.assertTrue(first.startswith("1-") and low.startswith("2-") and second.startswith("1-"))
        self.assertEqual(self.q("wait", second).returncode, 3)
        self.q("wait", low)
        self.assertEqual(out.read_text().split(), ["first", "second", "low"])
        status = self.q("status").stdout
        self.assertIn("worker: running", status)
        r = self.q("run", "--name", "direct", "--", "sh", "-c", "echo streamed; exit 4")
        self.assertEqual(r.returncode, 4)
        self.assertIn("streamed", r.stdout)
        self.q("stop")
        deadline = time.time() + 20  # the idle worker checks for stop every 3 s
        while "worker: stopped" not in self.q("status").stdout and time.time() < deadline:
            time.sleep(0.5)
        self.assertIn("worker: stopped", self.q("status").stdout)

    def test_engine_work_matches_the_tools_not_text_that_mentions_them(self):
        import re
        script = (TOOLS / "queue.sh").read_text()
        pattern = re.search(r"^ENGINE_WORK='(.*)'$", script, re.M).group(1)
        busy = [
            "/opt/homebrew/Cellar/python@3.13/3.13.1/Frameworks/Python.framework/Versions/3.13/Resources/Python.app/Contents/MacOS/Python ./mach test --headless",
            "python3 /Users/me/whimsy/engine/mach build faster",
            "./mach lint -l eslint",
            "/bin/zsh /Users/me/whimsy/whimsy/verify.sh --quick",
            "zsh whimsy/verify.sh",
            "node /Users/me/whimsy/node_modules/.bin/surfer build",
            "sh -c surfer build",
            "python3 whimsy/updater.py ship --channel dev",
        ]
        idle = [
            "zsh -c git commit -m fix the test that failed after mach build",
            "git commit -m queue: mach test waits now",
            "grep -n whimsy/verify.sh notes.txt",
            "vim whimsy/updater.py ship",
            "python3 ./mach run",
        ]
        # The samples go in on stdin, so this test's own processes never look
        # like engine work to a live queue on the same machine.
        def matches(lines):
            r = subprocess.run(["grep", "-E", pattern], input="\n".join(lines) + "\n", capture_output=True, text=True)
            return r.stdout.splitlines()
        self.assertEqual(matches(busy), busy)
        self.assertEqual(matches(idle), [])

    def test_a_live_holder_of_the_mkdir_lock_is_waited_for(self):
        lock = Path(self.tmp) / "lock.d"
        lock.mkdir()
        (lock / "pid").write_text(str(os.getpid()))  # this test process: alive
        out = Path(self.tmp) / "ran.txt"
        t = self.q("submit", "--name", "waits", "--", "sh", "-c", f"echo ran > {out}").stdout.strip()
        time.sleep(6)
        self.assertFalse(out.exists(), "the worker must not take the engine from a live holder")
        self.assertTrue((Path(self.tmp) / "queue" / "pending" / f"{t}.job").exists())
        shutil.rmtree(lock)  # the holder releases
        self.assertEqual(self.q("wait", t).returncode, 0)
        self.assertEqual(out.read_text().strip(), "ran")
        self.assertFalse(lock.exists(), "released after the ticket")
        self.q("stop")

    def test_a_hand_build_ticket_forgets_the_engine_state(self):
        env = dict(self.env)
        env.pop("WHIMSY_ROOT", None)
        record = Path(self.tmp) / buildstate.RECORD
        record.parent.mkdir(parents=True, exist_ok=True)
        record.write_text(json.dumps({"state": "built", "commit": "abc", "at": "2026-11-13T00:00:00-08:00"}))
        run = lambda *cmd: subprocess.run(["zsh", str(TOOLS / "queue.sh"), "run", "--", *cmd], env=env,
                                          capture_output=True, text=True, timeout=60)
        run("sh", "-c", "echo whimsy/tools/test.sh browser_whimsy_x.js")
        self.assertEqual(json.loads(record.read_text())["state"], "built", "a test ticket builds nothing")
        run("sh", "-c", "cd /nonexistent-engine && ./mach build faster")
        self.assertEqual(json.loads(record.read_text())["state"], "unknown")
        self.q("stop")

    def test_a_ticket_that_keeps_memory_critical_is_stopped_with_its_children(self):
        self.env["WHIMSY_MEM_CRITICAL_SECS"] = "1"
        started, grandchild = Path(self.tmp) / "started", Path(self.tmp) / "grandchild.pid"
        t = self.q("submit", "--name", "build", "--", "sh", "-c",
                   f"sleep 300 & echo $! > {grandchild}; touch {started}; wait").stdout.strip()
        deadline = time.time() + 20
        while not started.exists() and time.time() < deadline:
            time.sleep(0.2)
        self.assertTrue(started.exists())
        self.pressure.write_text("4")
        r = self.q("wait", t, timeout=40)
        self.assertNotEqual(r.returncode, 0)
        self.assertIn("memory pressure stayed critical", r.stdout)
        pid = int(grandchild.read_text())
        deadline = time.time() + 15
        while time.time() < deadline:
            try:
                os.kill(pid, 0)
            except ProcessLookupError:
                break
            time.sleep(0.2)
        self.assertRaises(ProcessLookupError, os.kill, pid, 0)
        self.assertIn("stopped: critical memory pressure", self.q("status").stdout)
        self.q("stop")

    def test_a_short_critical_spike_does_not_stop_a_ticket(self):
        self.env["WHIMSY_MEM_CRITICAL_SECS"] = "30"
        spike = f"echo 4 > {self.pressure}; sleep 1; echo 1 > {self.pressure}; sleep 1; echo done"
        r = self.q("run", "--name", "spike", "--", "sh", "-c", spike)
        self.assertEqual(r.returncode, 0)
        self.assertNotIn("stopped", r.stdout)
        self.q("stop")

    def test_a_ticket_waits_to_start_while_memory_is_critical(self):
        self.pressure.write_text("4")
        out = Path(self.tmp) / "ran.txt"
        t = self.q("submit", "--name", "waits", "--", "sh", "-c", f"echo ran > {out}").stdout.strip()
        time.sleep(3)
        self.assertFalse(out.exists(), "nothing starts while memory pressure is critical")
        self.pressure.write_text("1")
        self.assertEqual(self.q("wait", t).returncode, 0)
        self.assertEqual(out.read_text().strip(), "ran")
        self.q("stop")

    def test_a_ticket_waits_to_start_while_disk_is_low_and_old_runs_are_pruned(self):
        runs = Path(self.tmp) / "runs" / "lane-a"
        old, newest = runs / "20261101-000000", runs / "20261102-000000"
        for d in (old, newest):
            d.mkdir(parents=True)
            os.utime(d, (time.time() - 30 * 86400,) * 2)
        self.free.write_text("5")
        out = Path(self.tmp) / "ran.txt"
        t = self.q("submit", "--name", "waits", "--", "sh", "-c", f"echo ran > {out}").stdout.strip()
        time.sleep(3)
        self.assertFalse(out.exists(), "nothing starts while the disk is low")
        self.assertIn("GB free", self.q("status").stdout)
        self.assertFalse(old.exists(), "old run folders are pruned first")
        self.assertTrue(newest.exists(), "each lane keeps its newest run")
        self.free.write_text("999")
        self.assertEqual(self.q("wait", t).returncode, 0)
        self.assertEqual(out.read_text().strip(), "ran")
        self.q("stop")

    def test_a_ticket_that_fills_the_disk_is_stopped(self):
        r = self.q("run", "--name", "filler", "--", "sh", "-c", f"echo 3 > {self.free}; sleep 60")
        self.assertNotEqual(r.returncode, 0)
        self.assertIn("GB of disk left", r.stdout)
        self.q("stop")

    def test_a_second_worker_exits_and_each_ticket_runs_once(self):
        self.assertEqual(self.q("start").returncode, 0)
        first = (Path(self.tmp) / "queue" / "worker.pid").read_text().strip()
        r = self.q("worker", timeout=20)
        self.assertEqual(r.returncode, 0)
        self.assertIn("already runs", r.stdout)
        self.assertEqual((Path(self.tmp) / "queue" / "worker.pid").read_text().strip(), first)
        out = Path(self.tmp) / "count.txt"
        t = self.q("submit", "--name", "once", "--", "sh", "-c", f"echo x >> {out}").stdout.strip()
        self.assertEqual(self.q("wait", t).returncode, 0)
        self.assertEqual(out.read_text(), "x\n")
        self.q("stop")

    def test_a_running_worker_picks_up_a_changed_script_between_tickets(self):
        tools = Path(self.tmp) / "tools"
        tools.mkdir()
        for name in ("queue.sh", "env.sh"):
            shutil.copy(TOOLS / name, tools / name)
        script = tools / "queue.sh"
        log = Path(self.tmp) / "queue" / "worker.log"

        def q(*args):
            return subprocess.run(["zsh", str(script), *args], env=self.env, capture_output=True, text=True, timeout=60)

        def ran():
            t = q("submit", "--name", "t", "--", "sh", "-c", "echo ok").stdout.strip()
            return q("wait", t).returncode

        self.assertEqual(ran(), 0)
        pid = (Path(self.tmp) / "queue" / "worker.pid").read_text()
        good = script.read_text()
        script.write_text(good.replace('echo "run $t ', 'echo "NEW run $t '))
        time.sleep(4)  # the idle worker looks every 3 s
        self.assertEqual(ran(), 0)
        self.assertIn("NEW run", log.read_text())
        self.assertEqual((Path(self.tmp) / "queue" / "worker.pid").read_text(), pid, "the same worker goes on")
        script.write_text(good + "\nif then (\n")
        time.sleep(4)
        os.kill(int(pid), 0)  # still alive: a script that doesn't parse is ignored
        script.write_text(good)
        q("stop")

    def test_inside_a_ticket_run_executes_directly(self):
        env = dict(self.env, WHIMSY_TICKET="1-000001-outer")
        r = subprocess.run(["zsh", str(TOOLS / "queue.sh"), "run", "--", "sh", "-c", "echo inner; exit 5"], env=env,
                           capture_output=True, text=True, timeout=20)
        self.assertEqual(r.returncode, 5)
        self.assertEqual(r.stdout.strip(), "inner")
        self.assertFalse((Path(self.tmp) / "queue" / "worker.pid").exists(), "no worker was started")


class PrefValueLiteralTests(unittest.TestCase):
    """tools/ffprefs (Zen's) writes a YAML pref value into zen.js bare unless
    it has a letter, a dot, a space or a quote. A bare value that isn't a
    number or a boolean, like #000000, is a syntax error in the prefs file and
    the prefs after it never load."""

    def bare_value(self, value):
        # Mirrors get_value() in tools/ffprefs/src/main.rs.
        letters = any(c.isalpha() or c == "." for c in value) and value not in ("true", "false")
        return not (value == "" or any(c in value for c in ' \n\t"') or letters)

    def test_every_bare_pref_value_is_a_literal(self):
        import re
        bad = []
        for path in sorted((ROOT / "prefs").rglob("*.yaml")):
            for n, line in enumerate(path.read_text().splitlines(), 1):
                m = re.match(r"\s*value:\s*(.*?)\s*$", line)
                if not m:
                    continue
                value = m.group(1)
                if len(value) >= 2 and value[0] == value[-1] and value[0] in "\"'":
                    value = value[1:-1]
                if self.bare_value(value) and not re.fullmatch(r"-?\d+|true|false", value):
                    bad.append(f"{path.relative_to(ROOT)}:{n}: {value}")
        self.assertEqual(bad, [])


class AievalsReportTests(unittest.TestCase):
    """aievals_report.py: pass rates per feature, failures with output, and
    the diff against the previous run folder."""

    def write_run(self, runs, name, results, cost=1.0):
        folder = runs / name
        folder.mkdir()
        (folder / "chat.json").write_text(json.dumps({
            "version": 1, "file": "chat", "mode": "real", "model": "claude-opus-5-5", "judgeModel": "claude-haiku-4-5",
            "totals": {"requests": len(results), "input": 100, "output": 20, "cost": cost},
            "results": [dict({"feature": "chat", "title": r["id"], "reason": "", "checks": [], "requests": 1,
                              "tokens": {"input": 50, "output": 10}, "cost": cost / len(results), "ms": 1000}, **r)
                        for r in results],
        }))
        return folder

    def test_rates_failures_and_regressions(self):
        with tempfile.TemporaryDirectory() as tmp:
            runs = Path(tmp)
            self.write_run(runs, "20260101-000000", [
                {"id": "chat-01", "status": "pass"}, {"id": "chat-02", "status": "fail", "reason": "contains: x"},
            ])
            now = self.write_run(runs, "20260102-000000", [
                {"id": "chat-01", "status": "fail", "reason": "max_words: 80 words, cap 60", "output": {"text": "long " * 80}},
                {"id": "chat-02", "status": "pass"},
                {"id": "chat-03", "status": "skipped-budget", "reason": "budget"},
            ], cost=2.5)
            self.assertEqual(aievals_report.main(["x", str(now)]), 0)
            report = (now / "report.md").read_text()
            self.assertIn("| chat | 1 | 1 | 0 | 1 | 50% of 2 |", report)
            self.assertIn("**Regressions**", report)
            self.assertIn("- chat-01: now fail. max_words: 80 words, cap 60", report)
            self.assertIn("Fixed: chat-02", report)
            self.assertIn("New cases: chat-03", report)
            self.assertIn("Cost $2.50 vs $1.00 (+$1.50)", report)
            self.assertIn("### chat-01: chat-01 (fail)", report)
            self.assertIn("…", report, "long output is cut")
            self.assertIn("chat-03", report.split("## Skipped for budget")[1])

    def test_empty_folder_is_an_error(self):
        with tempfile.TemporaryDirectory() as tmp:
            self.assertEqual(aievals_report.main(["x", tmp]), 1)



class AievalsProxyTests(unittest.TestCase):
    """aievals_proxy.py: tunnels only the allowed host:port, refuses the rest,
    and serves nothing but CONNECT."""

    def setUp(self):
        import socket
        self.echo = socket.socket()
        self.echo.bind(("127.0.0.1", 0))
        self.echo.listen(1)
        self.echo_port = self.echo.getsockname()[1]
        self.tmp = tempfile.TemporaryDirectory()
        portfile = Path(self.tmp.name) / "port"
        self.proc = subprocess.Popen([sys.executable, str(TOOLS / "aievals_proxy.py"), "--quiet",
                                      "--allow", f"127.0.0.1:{self.echo_port}", "--port-file", str(portfile)])
        for _ in range(100):
            if portfile.exists() and portfile.read_text().strip():
                break
            time.sleep(0.05)
        self.port = int(portfile.read_text())

    def tearDown(self):
        self.proc.terminate()
        self.proc.wait(timeout=10)
        self.echo.close()
        self.tmp.cleanup()

    def connect(self, request):
        import socket
        s = socket.create_connection(("127.0.0.1", self.port), timeout=5)
        s.sendall(request)
        head = b""
        while b"\r\n\r\n" not in head:
            chunk = s.recv(4096)
            if not chunk:
                break
            head += chunk
        return s, head.split(b"\r\n", 1)[0].decode()

    def test_allowed_target_is_tunnelled_both_ways(self):
        s, status = self.connect(f"CONNECT 127.0.0.1:{self.echo_port} HTTP/1.1\r\nHost: x\r\n\r\n".encode())
        self.assertEqual(status, "HTTP/1.1 200 Connection Established")
        peer, _ = self.echo.accept()
        s.sendall(b"ping")
        self.assertEqual(peer.recv(4), b"ping")
        peer.sendall(b"pong")
        self.assertEqual(s.recv(4), b"pong")
        peer.close()
        s.close()

    def test_other_targets_and_methods_are_refused(self):
        s, status = self.connect(b"CONNECT example.com:443 HTTP/1.1\r\nHost: example.com:443\r\n\r\n")
        self.assertEqual(status, "HTTP/1.1 403 Forbidden")
        s.close()
        s, status = self.connect(f"CONNECT 127.0.0.1:{self.echo_port + 1} HTTP/1.1\r\n\r\n".encode())
        self.assertEqual(status, "HTTP/1.1 403 Forbidden", "a different port on an allowed host is a different target")
        s.close()
        s, status = self.connect(b"GET http://example.com/ HTTP/1.1\r\nHost: example.com\r\n\r\n")
        self.assertEqual(status, "HTTP/1.1 405 Method Not Allowed")
        s.close()
        self.echo.settimeout(0.2)
        with self.assertRaises(OSError, msg="nothing reached the upstream for refused requests"):
            self.echo.accept()

if __name__ == "__main__":
    unittest.main()
