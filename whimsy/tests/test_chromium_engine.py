"""W32 lane 3 (W9): the Chromium engine package. Its manifest lists every
file's SHA-256, its archive holds exactly those files, its code is signed
inside-out with Whimsy's identity, and its manifest is signed with a key
whose public half WhimsyChromiumEngine.sys.mjs pins (whimsy-mar.der's).
Signing here uses a throwaway test key; Whimsy's own key is never read."""
import base64
import importlib.util
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tarfile
import tempfile
import unittest

ROOT = Path(__file__).parents[2]
sys.path.insert(0, str(ROOT / "whimsy"))
spec = importlib.util.spec_from_file_location("chromium_engine", ROOT / "whimsy" / "chromium_engine.py")
engine = importlib.util.module_from_spec(spec)
spec.loader.exec_module(engine)
publish = engine.publish

JS = (ROOT / "src" / "zen" / "whimsy" / "WhimsyChromiumEngine.sys.mjs").read_text()
MACHO = b"\xcf\xfa\xed\xfe" + b"\0" * 60


def js_string(name):
    m = re.search(rf'export const {name} =\s*((?:"[^"]*"\s*\+?\s*)+);', JS)
    return "".join(re.findall(r'"([^"]*)"', m.group(1)))


def fake_runtime(root):
    """A runtime/Frameworks folder shaped like build_helper.sh's output."""
    fw = Path(root) / "Frameworks"
    framework = fw / engine.FRAMEWORK
    (framework / "Libraries").mkdir(parents=True)
    (framework / "Resources").mkdir()
    (framework / "Chromium Embedded Framework").write_bytes(MACHO)
    (framework / "Libraries" / "libEGL.dylib").write_bytes(MACHO)
    (framework / "Libraries" / "vk_swiftshader_icd.json").write_text("{}")
    (framework / "Resources" / "Info.plist").write_text("<plist/>")
    for v in engine.HELPER_VARIANTS:
        macos = fw / f"{engine.HELPER}{v}.app" / "Contents" / "MacOS"
        macos.mkdir(parents=True)
        (macos / f"{engine.HELPER}{v}").write_bytes(MACHO)
        (macos.parent / "Info.plist").write_text("<plist/>")
    return str(fw)


class TestKey:
    """A throwaway RSA key and self-signed DER certificate."""

    def __init__(self, tmp):
        self.key = os.path.join(tmp, "key.pem")
        self.der = os.path.join(tmp, "cert.der")
        pem = os.path.join(tmp, "cert.pem")
        subprocess.run(["openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", self.key,
                        "-out", pem, "-subj", "/CN=whimsy-test", "-days", "1"],
                       check=True, capture_output=True)
        subprocess.run(["openssl", "x509", "-in", pem, "-outform", "DER", "-out", self.der],
                       check=True, capture_output=True)

    def sign(self, data):
        return subprocess.run(["openssl", "dgst", "-sha384", "-sign", self.key],
                              input=data, check=True, capture_output=True).stdout


class PackageTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = self.tmp.name
        self.runtime = fake_runtime(os.path.join(self.root, "runtime"))
        self.work = os.path.join(self.root, "work")

    def tearDown(self):
        self.tmp.cleanup()

    def test_stage_normalizes_modes_and_resolves_links(self):
        os.symlink(os.path.join(self.runtime, engine.FRAMEWORK, "Libraries", "libEGL.dylib"),
                   os.path.join(self.runtime, engine.FRAMEWORK, "Libraries", "liblink.dylib"))
        frameworks = engine.stage(self.runtime, self.work)
        lib = os.path.join(frameworks, engine.FRAMEWORK, "Libraries")
        self.assertFalse(os.path.islink(os.path.join(lib, "liblink.dylib")))
        self.assertEqual(os.stat(os.path.join(lib, "libEGL.dylib")).st_mode & 0o7777, 0o755)
        self.assertEqual(os.stat(os.path.join(lib, "vk_swiftshader_icd.json")).st_mode & 0o7777, 0o644)

    def test_signs_inside_out_with_identity_then_verifies(self):
        frameworks = engine.stage(self.runtime, self.work)
        calls = []
        engine.sign_tree(frameworks, run=lambda cmd, **kw: calls.append(cmd))
        signed = [c[3] for c in calls if c[:3] == ["sh", publish.SIGN_SH, "--code"]]
        verified = [c[-1] for c in calls if c[0] == "codesign"]
        self.assertEqual(signed, verified)
        names = [os.path.basename(p) for p in signed]
        # Nested code first (dylibs), then the framework, then the helpers.
        self.assertEqual(names[0], "libEGL.dylib")
        self.assertNotIn("vk_swiftshader_icd.json", names)
        self.assertEqual(names[1], engine.FRAMEWORK)
        self.assertEqual(names[2:], engine.helper_apps())
        for c in calls:
            if c[0] == "codesign":
                self.assertEqual(c[:3], ["codesign", "--verify", "--strict"])

    def test_manifest_archive_and_envelope(self):
        frameworks = engine.stage(self.runtime, self.work)
        entries = engine.file_entries(self.work)
        paths = [e["path"] for e in entries]
        self.assertEqual(paths, sorted(paths))
        for p in engine.required_files():
            self.assertIn(p, paths)
        archive = os.path.join(self.root, "engine.tar.xz")
        engine.write_archive(self.work, entries, archive)
        with tarfile.open(archive) as tar:
            members = tar.getmembers()
            files = {m.name: m for m in members if m.isfile()}
            self.assertEqual(sorted(files), paths)
            for m in members:
                self.assertTrue(m.isfile() or m.isdir(), m.name)
                self.assertEqual((m.uid, m.gid, m.mtime), (0, 0, 0))
                self.assertFalse(m.name.startswith("/") or ".." in m.name.split("/"))
            for e in entries:
                self.assertEqual(files[e["path"]].mode, e["mode"])
        # The same files give the same archive.
        again = os.path.join(self.root, "again.tar.xz")
        engine.write_archive(self.work, entries, again)
        self.assertEqual(engine.sha256_file(archive), engine.sha256_file(again))

        key = TestKey(self.root)
        manifest = engine.make_manifest(channel="dev", serial=20261127000000, version="158.0.6",
                                        apis=[15800], archive_url="https://example.invalid/e.tar.xz",
                                        archive_path=archive, entries=entries)
        engine.check_manifest(manifest, 15800)
        with self.assertRaises(SystemExit):
            engine.check_manifest(manifest, 15900)
        signed = engine.envelope(manifest, sign=key.sign)
        self.assertEqual((signed["schema"], signed["alg"]), (1, "RSASSA-PKCS1-v1_5-SHA384"))
        self.assertEqual(json.loads(signed["manifest"]), manifest)
        sig = base64.b64decode(signed["signature"])
        publish.verify_detached(signed["manifest"].encode(), sig, cert=key.der)
        with self.assertRaises(SystemExit):
            publish.verify_detached(signed["manifest"].encode() + b" ", sig, cert=key.der)
        # Whimsy's certificate doesn't accept the test key's signature.
        with self.assertRaises(SystemExit):
            publish.verify_detached(signed["manifest"].encode(), sig)
        self.assertTrue(os.path.isdir(frameworks))

    def test_missing_helper_is_refused(self):
        frameworks = engine.stage(self.runtime, self.work)
        os.remove(os.path.join(frameworks, engine.helper_apps()[2], "Contents", "MacOS",
                               f"{engine.HELPER} (Renderer)"))
        entries = engine.file_entries(self.work)
        archive = os.path.join(self.root, "engine.tar.xz")
        engine.write_archive(self.work, entries, archive)
        manifest = engine.make_manifest(channel="dev", serial=1, version="v", apis=[15800],
                                        archive_url="https://example.invalid/e", archive_path=archive,
                                        entries=entries)
        with self.assertRaises(SystemExit):
            engine.check_manifest(manifest)


class PublishTests(unittest.TestCase):
    def test_release_needs_owner_and_no_hold(self):
        manifest = {"channel": "release", "serial": 5, "version": "v"}
        calls = []
        saved = (engine.load_package, publish.on_hold)
        engine.load_package = lambda out: ({}, manifest, "/x.tar.xz")
        try:
            publish.on_hold = lambda: False
            with self.assertRaises(SystemExit):
                engine.publish_engine("out", gh=calls.append, pages=calls.append)
            publish.on_hold = lambda: True
            with self.assertRaises(SystemExit):
                engine.publish_engine("out", owner_approved=True, gh=calls.append, pages=calls.append)
            self.assertEqual(calls, [])
        finally:
            engine.load_package, publish.on_hold = saved

    def test_dev_publishes_prerelease_and_manifest(self):
        manifest = {"channel": "dev", "serial": 7, "version": "v"}
        gh_calls, pages_calls = [], []
        saved = engine.load_package
        engine.load_package = lambda out: ({"schema": 1}, manifest, "/x.tar.xz")
        try:
            engine.publish_engine("out", gh=lambda *a: gh_calls.append(a),
                                  pages=lambda *a: pages_calls.append(a))
        finally:
            engine.load_package = saved
        self.assertEqual(gh_calls[0][:3], ("release", "create", "engine-chromium-7"))
        self.assertIn("--prerelease", gh_calls[0])
        self.assertIn("--latest=false", gh_calls[0])
        self.assertEqual(pages_calls[0][0], engine.pages_path("dev"))

    def test_pruned_dev_copies_are_unregistered_before_removal(self):
        work = Path(tempfile.mkdtemp())
        log = work / "ls.log"
        stub = work / "lsregister"
        stub.write_text(f"#!/bin/sh\necho \"$@\" >> {log}\n")
        stub.chmod(0o755)
        for n in (1, 2, 3):
            (work / f"v1.0-dev.{n}" / "Whimsy.app" / "Contents" / "Helper.app").mkdir(parents=True)
        (work / "v1.0").mkdir()
        saved = (publish.WORK, publish.LSREGISTER)
        publish.WORK, publish.LSREGISTER = str(work), str(stub)
        try:
            publish.prune_local_dev_copies(keep=2)
        finally:
            publish.WORK, publish.LSREGISTER = saved
        self.assertEqual(sorted(x.name for x in work.iterdir() if x.is_dir()), ["v1.0", "v1.0-dev.2", "v1.0-dev.3"])
        self.assertEqual(log.read_text().split("\n")[:-1], [f"-u {work}/v1.0-dev.1/Whimsy.app"])
        shutil.rmtree(work)


class AgreementTests(unittest.TestCase):
    """The browser and the publisher agree."""

    def test_pinned_key_is_whimsy_mar_der(self):
        pem = subprocess.run(["openssl", "x509", "-inform", "DER", "-in", publish.PUBLIC_DER,
                              "-pubkey", "-noout"], check=True, capture_output=True, text=True).stdout
        spki = "".join(l for l in pem.splitlines() if "-----" not in l)
        self.assertEqual(js_string("MANIFEST_KEY_SPKI"), spki)

    def test_host_and_target_match_publish_json(self):
        self.assertEqual(js_string("UPDATE_HOST"), "https://" + publish.CONFIG["update_host"])
        self.assertEqual(js_string("BUILD_TARGET"), publish.CONFIG["build_target"])
        self.assertTrue(engine.manifest_url("dev").startswith(js_string("UPDATE_HOST") + "/updates/engines/"))

    def test_required_files_match(self):
        self.assertIn('`Frameworks/Whimsy Chromium Helper${v}.app/Contents/MacOS/Whimsy Chromium Helper${v}`', JS)
        self.assertIn('"Frameworks/Chromium Embedded Framework.framework/Chromium Embedded Framework"', JS)
        for v in ['""', '" (GPU)"', '" (Renderer)"', '" (Plugin)"', '" (Alerts)"']:
            self.assertIn(v, JS)

    def test_compiled_api_version(self):
        self.assertEqual(engine.compiled_api_version(), 15800)

    def test_sign_sh_code_mode_anchors_to_certificate(self):
        sh = Path(publish.SIGN_SH).read_text()
        self.assertIn('"$app" = "--code"', sh)
        self.assertIn('certificate leaf = H\\"$hash\\"', sh)
        self.assertNotIn("--deep", sh.split('if [ -n "$code_path" ]')[1].split("\nfi\n")[0])


if __name__ == "__main__":
    unittest.main()
