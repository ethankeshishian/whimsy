"""Evaluate the real overlaid mozconfigs without mach or a build.

    python3 -m unittest whimsy.tests.test_overlay_mozconfig
"""
import importlib.util
import os
from pathlib import Path
import re
import subprocess
import tempfile
import unittest
from unittest import mock

ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location("overlay", ROOT / "whimsy/overlay.py")
overlay = importlib.util.module_from_spec(spec)
spec.loader.exec_module(overlay)
BLOCK = re.compile(
    r"# Whimsy: local C/C\+\+ PGO and ThinLTO \(begin\)\.\n.*?"
    r"# Whimsy: local C/C\+\+ PGO and ThinLTO \(end\)\.\n?", re.S
)


class MozconfigOptimizationTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(prefix="whimsy mozconfig ")
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        self.home = self.root / "home with spaces"
        self.home.mkdir()
        for platform in ("common", "macos"):
            rel = Path("configs") / platform / "mozconfig"
            text = BLOCK.sub("", (ROOT / rel).read_text())
            text = text.replace(
                'if test "$ZEN_RELEASE" -a -z "$ZEN_DISABLE_LTO"; then\n    # override LTO settings',
                'if test "$ZEN_RELEASE"; then\n    # override LTO settings',
            )
            (self.root / rel).parent.mkdir(parents=True)
            (self.root / rel).write_text(text)
        self.patch = mock.patch.object(overlay, "ROOT", str(self.root))
        self.patch.start()
        self.addCleanup(self.patch.stop)
        self.apply()

    def apply(self, dry=False):
        report = {"overrides": [], "problems": []}
        overlay.apply_mozconfig(report, dry)
        self.assertEqual(report["problems"], [])
        return report

    def profile(self, jarlog=False):
        store = self.home / ".whimsy-pgo"
        store.mkdir(exist_ok=True)
        (store / "merged.profdata").write_text("fixture, never passed to a compiler")
        if jarlog:
            (store / "en-US.log").write_text("jar entry\n")

    def evaluate(self, **variables):
        # Use the same common -> macos ordering as Surfer, with no inherited
        # build settings, real user profile, key files, or external tool calls.
        script = '''
uname() { case "$1" in -s) echo Darwin;; -m) echo arm64;; esac; }
ac_add_options() { for option do printf 'AC=%s\\n' "$option"; done; }
mk_add_options() { for option do printf 'MK=%s\\n' "$option"; done; }
. "$1/configs/common/mozconfig"
. "$1/configs/macos/mozconfig"
printf 'CFLAGS=%s\\nCXXFLAGS=%s\\nLDFLAGS=%s\\nCARGO_BUILD_JOBS=%s\\nCARGO_RUSTCFLAGS=%s\\n' \\
  "$CFLAGS" "$CXXFLAGS" "$LDFLAGS" "$CARGO_BUILD_JOBS" "$CARGO_RUSTCFLAGS"
'''
        env = {"HOME": str(self.home), "PATH": os.defpath,
               "CFLAGS": "-existing-c", "CXXFLAGS": "-existing-cxx",
               "LDFLAGS": "-existing-ld", **variables}
        result = subprocess.run(["/bin/sh", "-e", "-c", script, "test", str(self.root)],
                                env=env, capture_output=True, text=True, check=True)
        options, values, make = {}, {}, []
        for line in result.stdout.splitlines():
            key, value = line.split("=", 1)
            if key == "AC":
                name = value.split("=", 1)[0]
                # Gecko's CommandLineHelper: the last enable/disable wins.
                name = name.replace("--disable-", "--enable-", 1)
                options[name] = value
            elif key == "MK":
                make.append(value)
            else:
                values[key] = value
        return options, values, make

    def assert_bounded(self, values, make):
        self.assertIn("MOZ_MAKE_FLAGS=-j6", make)
        self.assertIn("export CARGO_BUILD_JOBS=4", make)
        self.assertIn("export CARGO_RUSTCFLAGS= -Clto=off", make)
        self.assertEqual(values["CARGO_BUILD_JOBS"], "4")
        self.assertIn("-Clto=off", values["CARGO_RUSTCFLAGS"])
        self.assertEqual(values["LDFLAGS"], "-existing-ld -Wl,--threads=4 -Wl,--thinlto-jobs=4 -Wl,-cache_path_lto," + str(self.home) + "/.whimsy-pgo/thinlto-cache -Wl,--thinlto-cache-policy=cache_size_bytes=3g")
        self.assertIn("-existing-c", values["CFLAGS"])
        self.assertIn("-existing-cxx", values["CXXFLAGS"])

    def test_the_bootstrap_linker_accepts_every_flag(self):
        # ld64.lld spells some flags differently from ELF lld, and an unknown one
        # only fails minutes into a build.
        clang = Path.home() / ".mozbuild/clang/bin/clang"
        if not clang.exists():
            self.skipTest("no bootstrap clang")
        self.profile()
        _, values, _ = self.evaluate(LDFLAGS="")
        flags = [f for f in values["LDFLAGS"].replace(str(self.home), "/nonexistent").split() if f]
        self.assertGreaterEqual(len(flags), 4)
        result = subprocess.run([str(clang), "--target=arm64-apple-macos", "-fuse-ld=lld", "-nostdlib",
                                 *flags, "-Wl,--help"], capture_output=True, text=True)
        self.assertNotRegex(result.stderr, "unknown argument|error:")
        self.assertEqual(result.returncode, 0, result.stderr)

    def test_no_profile_keeps_lane_build_uninstrumented_and_unbounded(self):
        options, values, make = self.evaluate()
        self.assertEqual(options["--enable-lto"], "--disable-lto")
        self.assertEqual(options["--enable-profile-use"], "--disable-profile-use")
        self.assertEqual(options["--enable-profile-generate"], "--disable-profile-generate")
        self.assertNotIn("--with-pgo-profile-path", options)
        self.assertEqual(values["CFLAGS"], "-existing-c")
        self.assertEqual(values["LDFLAGS"], "-existing-ld")
        self.assertEqual(values["CARGO_BUILD_JOBS"], "")
        self.assertNotIn("MOZ_MAKE_FLAGS=-j6", make)

    def test_generate_wins_even_with_a_profile_and_no_opt(self):
        self.profile(jarlog=True)
        options, values, make = self.evaluate(WHIMSY_PGO_GENERATE="1", WHIMSY_NO_OPT="1")
        self.assertEqual(options["--enable-profile-generate"], "--enable-profile-generate")
        self.assertEqual(options["--enable-profile-use"], "--disable-profile-use")
        self.assertEqual(options["--enable-lto"], "--disable-lto")
        self.assertNotIn("--with-pgo-profile-path", options)
        self.assertNotIn("--with-pgo-jarlog", options)
        self.assertIn("-mcpu=apple-m1", values["CFLAGS"])
        self.assertIn("-mcpu=apple-m1", values["CXXFLAGS"])
        self.assert_bounded(values, make)

    def test_profile_use_selects_thin_cpp_only_and_optional_jarlog(self):
        self.profile()
        for jarlog in (False, True):
            with self.subTest(jarlog=jarlog):
                if jarlog:
                    self.profile(jarlog=True)
                options, values, make = self.evaluate()
                self.assertEqual(options["--enable-lto"], "--enable-lto=thin")
                self.assertEqual(options["--enable-profile-use"], "--enable-profile-use")
                self.assertEqual(options["--enable-profile-generate"], "--disable-profile-generate")
                self.assertEqual(options["--with-pgo-profile-path"],
                                 f"--with-pgo-profile-path={self.home}/.whimsy-pgo/merged.profdata")
                self.assertEqual("--with-pgo-jarlog" in options, jarlog)
                if jarlog:
                    self.assertEqual(options["--with-pgo-jarlog"],
                                     f"--with-pgo-jarlog={self.home}/.whimsy-pgo/en-US.log")
                self.assertIn("-mcpu=apple-m1", values["CFLAGS"])
                self.assertIn("-mcpu=apple-m1", values["CXXFLAGS"])
                self.assert_bounded(values, make)

    def test_no_opt_with_profile_restores_fast_lane_defaults(self):
        self.profile(jarlog=True)
        options, values, make = self.evaluate(WHIMSY_NO_OPT="1")
        self.assertEqual(options["--enable-lto"], "--disable-lto")
        self.assertEqual(options["--enable-profile-use"], "--disable-profile-use")
        self.assertNotIn("--with-pgo-profile-path", options)
        self.assertNotIn("--with-pgo-jarlog", options)
        self.assertEqual(values["CARGO_BUILD_JOBS"], "")
        self.assertEqual(values["CFLAGS"], "-existing-c")
        self.assertNotIn("MOZ_MAKE_FLAGS=-j6", make)

    def test_later_zen_release_platform_options_cannot_restore_cross(self):
        self.profile(jarlog=True)
        for arch in ("aarch64", "x86_64"):
            for mode in ({}, {"WHIMSY_PGO_GENERATE": "1"}, {"WHIMSY_NO_OPT": "1"}):
                with self.subTest(arch=arch, mode=mode):
                    options, values, _ = self.evaluate(ZEN_RELEASE="1", SURFER_COMPAT=arch, **mode)
                    self.assertNotIn("cross", options["--enable-lto"])
                    self.assertNotIn("cross", options["--enable-profile-use"])
                    self.assertNotIn("cross", options["--enable-profile-generate"])
                    self.assertNotIn("/artifact/", " ".join(options.values()))
                    if arch == "x86_64":
                        self.assertNotIn("apple-m1", values["CFLAGS"])

    def test_overlay_is_idempotent_and_check_detects_a_stale_block(self):
        common = self.root / "configs/common/mozconfig"
        before = common.read_text()
        self.assertEqual(len(BLOCK.findall(before)), 1)
        self.assertEqual(self.apply()["overrides"], [])
        self.assertEqual(self.apply(dry=True)["overrides"], [])
        self.assertEqual(common.read_text(), before)
        common.write_text(before.replace("--thinlto-jobs=4", "--thinlto-jobs=8"))
        report = self.apply(dry=True)
        self.assertEqual(report["overrides"], [{"file": "configs/common/mozconfig", "status": "missing"}])
        self.assertNotEqual(common.read_text(), before)
        self.apply()
        self.assertEqual(common.read_text(), before)


if __name__ == "__main__":
    unittest.main()
