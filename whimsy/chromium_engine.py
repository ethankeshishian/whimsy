#!/usr/bin/env python3
"""Packages and publishes Whimsy's Chromium engine (W32 lane 3, W9).

Chromium tabs run CEF in Whimsy's process, but the engine (CEF's framework,
about 340 MB unpacked) isn't in the app bundle: Whimsy downloads it the
first time someone opens a Chromium tab, and keeps it updated on its own
(engine-only updates, for CEF security releases), through
src/zen/whimsy/WhimsyChromiumEngine.sys.mjs.

  python3 whimsy/chromium_engine.py package <cef-dist> [--channel dev|release] [--out DIR]
  python3 whimsy/chromium_engine.py publish <out-dir> [--dry-run] [--owner-approved]

package:
  1. builds the five "Whimsy Chromium Helper" apps (chromium/helper/build_helper.sh);
  2. copies the framework and the helpers into a staging folder (links
     resolved: the archive holds regular files and folders only);
  3. signs them with Whimsy's stable identity, inside-out, each with its own
     identifier and a designated requirement anchored to the certificate
     (sign.sh --code): the framework's dylibs, the framework, then the
     helpers; codesign --verify --strict checks each;
  4. writes a deterministic .tar.xz and a manifest listing the archive's and
     every file's SHA-256, size, and mode;
  5. signs the manifest with Whimsy's MAR key (RSASSA-PKCS1-v1_5, SHA-384;
     the key goes to openssl on stdin only, as for MARs) and checks the
     signature against whimsy/signing/whimsy-mar.der.

publish uploads the archive as a GitHub pre-release (tag
engine-chromium-<serial>) and the signed manifest to GitHub Pages:
  updates/engines/chromium/<build target>/<channel>/manifest.json
Release-channel engines need the owner's go (--owner-approved) and are
refused while control.json has hold, like every Release publish.
"""

import base64
import hashlib
import json
import os
import re
import shutil
import stat
import subprocess
import sys
import tarfile
import tempfile
import time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "whimsy"))
import publish  # noqa: E402

SCHEMA = 1
ALG = "RSASSA-PKCS1-v1_5-SHA384"
FRAMEWORK = "Chromium Embedded Framework.framework"
HELPER = "Whimsy Chromium Helper"
HELPER_VARIANTS = ["", " (GPU)", " (Renderer)", " (Plugin)", " (Alerts)"]
BUILD_HELPER = os.path.join(ROOT, "src", "zen", "whimsy", "chromium", "helper", "build_helper.sh")
CHROMIUM_MOZ_BUILD = os.path.join(ROOT, "src", "zen", "whimsy", "chromium", "moz.build")
# Never more than this; WhimsyChromiumEngine.sys.mjs refuses bigger archives.
MAX_ARCHIVE = 1024 * 1024 * 1024
MACHO_MAGICS = {b"\xcf\xfa\xed\xfe", b"\xce\xfa\xed\xfe", b"\xca\xfe\xba\xbe", b"\xfe\xed\xfa\xcf"}


def helper_apps():
    return [f"{HELPER}{v}.app" for v in HELPER_VARIANTS]


def required_files():
    """Matches REQUIRED_FILES in WhimsyChromiumEngine.sys.mjs."""
    return [f"Frameworks/{FRAMEWORK}/Chromium Embedded Framework"] + [
        f"Frameworks/{HELPER}{v}.app/Contents/MacOS/{HELPER}{v}" for v in HELPER_VARIANTS]


def manifest_url(channel, config=publish.CONFIG):
    return (f"https://{config['update_host']}/updates/engines/chromium/"
            f"{config['build_target']}/{channel}/manifest.json")


def pages_path(channel, config=publish.CONFIG):
    return f"updates/engines/chromium/{config['build_target']}/{channel}/manifest.json"


def compiled_api_version(moz_build=CHROMIUM_MOZ_BUILD):
    """The CEF_API_VERSION Whimsy compiles against (chromium/moz.build)."""
    m = re.search(r'DEFINES\["CEF_API_VERSION"\]\s*=\s*(\d+)', open(moz_build).read())
    if not m:
        raise SystemExit("chromium_engine: no CEF_API_VERSION in chromium/moz.build")
    return int(m.group(1))


def cef_version(dist):
    text = open(os.path.join(dist, "include", "cef_version.h")).read()
    m = re.search(r'#define CEF_VERSION "([^"]+)"', text)
    if not m:
        raise SystemExit("chromium_engine: no CEF_VERSION in include/cef_version.h")
    return m.group(1)


def api_versions(dist):
    """Every CEF API version the framework answers to (cef_api_versions.h),
    without the experimental 999999."""
    text = open(os.path.join(dist, "include", "cef_api_versions.h")).read()
    found = sorted({int(v) for v in re.findall(r"#define CEF_API_VERSION_\d+ (\d+)\b", text)})
    return [v for v in found if v < 999999]


def sha256_file(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def is_macho(path):
    with open(path, "rb") as f:
        return f.read(4) in MACHO_MAGICS


def stage(runtime_frameworks, out):
    """Copies the framework and the helpers into out/Frameworks, links
    resolved, and normalizes modes (0755 for executables and Mach-O, 0644
    otherwise). Refuses anything that isn't a file or a folder."""
    dest = os.path.join(out, "Frameworks")
    os.makedirs(dest)
    for name in [FRAMEWORK, *helper_apps()]:
        src = os.path.join(runtime_frameworks, name)
        if not os.path.isdir(src):
            raise SystemExit(f"chromium_engine: {src} is missing")
        shutil.copytree(src, os.path.join(dest, name), symlinks=False)
    for top, dirs, files in os.walk(dest):
        for d in dirs:
            path = os.path.join(top, d)
            if os.path.islink(path):
                raise SystemExit(f"chromium_engine: {path} is a link")
            os.chmod(path, 0o755)
        for f in files:
            path = os.path.join(top, f)
            st = os.lstat(path)
            if not stat.S_ISREG(st.st_mode):
                raise SystemExit(f"chromium_engine: {path} isn't a regular file")
            executable = bool(st.st_mode & 0o111) or is_macho(path)
            os.chmod(path, 0o755 if executable else 0o644)
    return dest


def sign_order(frameworks):
    """What to sign, inside-out: every Mach-O file in the framework's
    Libraries, the framework, then each helper app."""
    order = []
    libraries = os.path.join(frameworks, FRAMEWORK, "Libraries")
    if os.path.isdir(libraries):
        for top, dirs, files in os.walk(libraries):
            dirs.sort()
            for f in sorted(files):
                path = os.path.join(top, f)
                if is_macho(path):
                    order.append(path)
    order.append(os.path.join(frameworks, FRAMEWORK))
    order += [os.path.join(frameworks, app) for app in helper_apps()]
    return order


def sign_tree(frameworks, run=publish.run):
    for path in sign_order(frameworks):
        run(["sh", publish.SIGN_SH, "--code", path])
        run(["codesign", "--verify", "--strict", path])


def file_entries(root):
    """The manifest's files: every regular file under root/Frameworks."""
    entries = []
    for top, dirs, files in os.walk(os.path.join(root, "Frameworks")):
        dirs.sort()
        for f in sorted(files):
            path = os.path.join(top, f)
            st = os.lstat(path)
            if not stat.S_ISREG(st.st_mode):
                raise SystemExit(f"chromium_engine: {path} isn't a regular file")
            mode = stat.S_IMODE(st.st_mode)
            if mode not in (0o644, 0o755):
                raise SystemExit(f"chromium_engine: {path} has mode {oct(mode)}")
            entries.append({"path": os.path.relpath(path, root).replace(os.sep, "/"),
                            "sha256": sha256_file(path), "size": st.st_size, "mode": mode})
    entries.sort(key=lambda e: e["path"])
    return entries


def write_archive(root, entries, out):
    """A .tar.xz of exactly the manifest's files (and their folders), owned
    by 0:0 with fixed times, so the same files give the same archive."""
    def info(name, mode, size=0, kind=tarfile.REGTYPE):
        ti = tarfile.TarInfo(name)
        ti.type, ti.mode, ti.size = kind, mode, size
        ti.uid = ti.gid = 0
        ti.uname = ti.gname = ""
        ti.mtime = 0
        return ti

    folders = sorted({"/".join(e["path"].split("/")[:i])
                      for e in entries for i in range(1, e["path"].count("/") + 1)})
    with tarfile.open(out, "w:xz", format=tarfile.PAX_FORMAT) as tar:
        for d in folders:
            tar.addfile(info(d, 0o755, kind=tarfile.DIRTYPE))
        for e in entries:
            with open(os.path.join(root, e["path"]), "rb") as f:
                tar.addfile(info(e["path"], e["mode"], e["size"]), f)
    if os.path.getsize(out) > MAX_ARCHIVE:
        raise SystemExit("chromium_engine: the archive is over 1 GB")


def make_manifest(*, channel, serial, version, apis, archive_url, archive_path, entries,
                  config=publish.CONFIG):
    return {
        "schema": SCHEMA,
        "engine": "chromium",
        "channel": channel,
        "serial": serial,
        "version": version,
        "apiVersions": apis,
        "target": config["build_target"],
        "archive": {"url": archive_url, "sha256": sha256_file(archive_path),
                    "size": os.path.getsize(archive_path)},
        "files": entries,
    }


def envelope(manifest, sign=publish.sign_detached):
    text = json.dumps(manifest, sort_keys=True, separators=(",", ":"))
    signature = sign(text.encode())
    return {"schema": SCHEMA, "alg": ALG, "manifest": text,
            "signature": base64.b64encode(signature).decode()}


def check_manifest(manifest, compiled_api=None):
    paths = [e["path"] for e in manifest["files"]]
    for path in required_files():
        entry = next((e for e in manifest["files"] if e["path"] == path), None)
        if not entry or entry["mode"] != 0o755:
            raise SystemExit(f"chromium_engine: no executable {path}")
    if len(set(p.lower() for p in paths)) != len(paths):
        raise SystemExit("chromium_engine: two files differ only in case")
    if compiled_api is not None and compiled_api not in manifest["apiVersions"]:
        raise SystemExit(f"chromium_engine: the engine doesn't speak CEF API {compiled_api}")


def serial_now():
    return int(time.strftime("%Y%m%d%H%M%S", time.gmtime()))


def archive_name(serial):
    return f"whimsy-chromium-{serial}-{publish.CONFIG['build_target']}.tar.xz"


def release_tag(serial):
    return f"engine-chromium-{serial}"


def package(dist, channel="dev", out=None, run=publish.run, sign=publish.sign_detached):
    if channel not in ("release", "dev"):
        raise SystemExit("chromium_engine: --channel is release or dev")
    dist = os.path.realpath(dist)
    serial = serial_now()
    out = out or os.path.join(publish.WORK, "chromium-engine", str(serial))
    os.makedirs(out, exist_ok=False)
    runtime = run(["sh", BUILD_HELPER, dist], capture=True).strip().splitlines()[-1]
    work = tempfile.mkdtemp(prefix="chromium-engine-")
    try:
        frameworks = stage(runtime, work)
        sign_tree(frameworks, run=run)
        entries = file_entries(work)
        name = archive_name(serial)
        archive = os.path.join(out, name)
        write_archive(work, entries, archive)
        url = f"https://github.com/{publish.CONFIG['github_repo']}/releases/download/{release_tag(serial)}/{name}"
        manifest = make_manifest(channel=channel, serial=serial, version=cef_version(dist),
                                 apis=api_versions(dist), archive_url=url, archive_path=archive,
                                 entries=entries)
        check_manifest(manifest, compiled_api_version())
        signed = envelope(manifest, sign=sign)
        with open(os.path.join(out, "manifest.json"), "w") as f:
            json.dump(signed, f, indent=1)
            f.write("\n")
    finally:
        shutil.rmtree(work, ignore_errors=True)
    print(f"chromium_engine: packaged {serial} ({channel}) in {out}")
    return out


def load_package(out):
    with open(os.path.join(out, "manifest.json")) as f:
        signed = json.load(f)
    if signed.get("schema") != SCHEMA or signed.get("alg") != ALG:
        raise SystemExit("chromium_engine: the envelope isn't one Whimsy reads")
    publish.verify_detached(signed["manifest"].encode(), base64.b64decode(signed["signature"]))
    manifest = json.loads(signed["manifest"])
    archive = os.path.join(out, os.path.basename(manifest["archive"]["url"]))
    if sha256_file(archive) != manifest["archive"]["sha256"]:
        raise SystemExit("chromium_engine: the archive doesn't match the manifest")
    return signed, manifest, archive


def publish_engine(out, dry=False, owner_approved=False, gh=publish.gh,
                   pages=publish.publish_pages_file):
    signed, manifest, archive = load_package(out)
    channel = manifest["channel"]
    if channel == "release":
        if publish.on_hold():
            raise SystemExit("chromium_engine: control.json has hold: not publishing to Release")
        if not owner_approved:
            raise SystemExit("chromium_engine: a Release engine needs the owner's go (--owner-approved)")
    tag = release_tag(manifest["serial"])
    repo = publish.CONFIG["github_repo"]
    if dry:
        print(f"chromium_engine: would publish {tag} ({channel}) and {pages_path(channel)}")
        return
    gh("release", "create", tag, archive, "--repo", repo, "--prerelease", "--latest=false",
       "--title", f"Chromium engine {manifest['version']} ({manifest['serial']})",
       "--notes", f"Whimsy's Chromium engine (CEF {manifest['version']}) for the {channel} channel. "
                  "Whimsy downloads and checks it on its own; there's nothing to install by hand.")
    pages(pages_path(channel), json.dumps(signed, indent=1) + "\n",
          f"Chromium engine {manifest['serial']} ({channel})")
    print(f"chromium_engine: published {tag} to {manifest_url(channel)}")


def main(argv):
    if len(argv) < 2 or argv[0] not in ("package", "publish"):
        raise SystemExit(__doc__)
    if argv[0] == "package":
        channel = argv[argv.index("--channel") + 1] if "--channel" in argv else "dev"
        out = argv[argv.index("--out") + 1] if "--out" in argv else None
        package(argv[1], channel=channel, out=out)
    else:
        publish_engine(argv[1], dry="--dry-run" in argv, owner_approved="--owner-approved" in argv)


if __name__ == "__main__":
    main(sys.argv[1:])
