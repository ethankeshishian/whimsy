#!/usr/bin/env python3
"""Run the signed, packaged macOS app in disposable profiles. Stdlib only."""
import argparse
import datetime
import hashlib
import http.server
import json
import os
from pathlib import Path
import re
import shutil
import signal
import socket
import subprocess
import sys
import tempfile
import threading
import time
import traceback
import uuid
from urllib.parse import urlsplit, parse_qs

if __package__:
    from .marionette import Marionette
    from .pixels import lit, read_png, crop, background_box, corner_masks, nonblank
else:
    from marionette import Marionette
    from pixels import lit, read_png, crop, background_box, corner_masks, nonblank

HERE = Path(__file__).resolve().parent
RESULTS = HERE/'results'
# Matches exactly the folders main() creates: results/<version>/<run-id>,
# where <run-id> is a UTC timestamp plus an 8-hex uuid suffix (see `output`
# below). Anything that doesn't match this shape -- a stray file, someone's
# own notes, a symlink -- is never touched by the prune.
RUN_ID_RE = re.compile(r'^\d{8}T\d{6}Z-[0-9a-f]{8}$')
KEEP_RUNS_PER_VERSION = 3
KEEP_VERSIONS = 3


def prune_old_results(keep_runs=KEEP_RUNS_PER_VERSION, keep_versions=KEEP_VERSIONS, keep=()):
    """Delete all but the newest `keep_runs` run folders in each of the
    newest `keep_versions` version folders directly under RESULTS, plus
    whatever's in `keep` (the run just written and anything report.json
    still points at). Every run writes ~25 MB of screenshots and nothing
    else prunes them, which emptied disk on a build Mac before. Best
    effort, like publish.py's prune_local_dev_copies: a run must never fail
    because housekeeping did. Only ever removes a run-id folder (matched by
    RUN_ID_RE) directly inside a version folder directly inside RESULTS;
    never follows a symlink at either level."""
    keep_paths = {Path(p).resolve() for p in keep}
    try:
        version_names = os.listdir(RESULTS)
    except OSError:
        return
    versions = []
    for name in version_names:
        path = RESULTS/name
        if path.is_symlink() or not path.is_dir():
            continue  # not a version folder this script owns (e.g. <version>.json, a symlink)
        try:
            mtime = path.stat().st_mtime
        except OSError:
            continue
        versions.append((mtime, name, path))
    versions.sort(reverse=True)  # newest first
    for _, _, version_path in versions[keep_versions:]:
        _prune_version_folder(version_path, keep=0, keep_paths=keep_paths)
        try:
            next(version_path.iterdir())
        except StopIteration:
            try:
                version_path.rmdir()  # nothing left (not rmtree: only removes it if truly empty)
            except OSError as error:
                print(f'smoke: WARNING: could not remove emptied version folder {version_path} ({error})',
                      file=sys.stderr, flush=True)
        except OSError:
            pass  # listing failed; leave it, harmless
    for _, _, version_path in versions[:keep_versions]:
        _prune_version_folder(version_path, keep=keep_runs, keep_paths=keep_paths)


def _prune_version_folder(version_path, keep, keep_paths):
    try:
        names = os.listdir(version_path)
    except OSError:
        return
    runs = []
    for name in names:
        if not RUN_ID_RE.match(name):
            continue
        path = version_path/name
        if path.is_symlink() or not path.is_dir():
            continue
        runs.append((name, path))
    runs.sort(key=lambda item: item[0], reverse=True)  # the run-id sorts chronologically
    for name, path in runs[keep:]:
        if path.resolve() in keep_paths:
            continue
        try:
            shutil.rmtree(path)
        except OSError as error:
            print(f'smoke: WARNING: could not prune old results {path} ({error})', file=sys.stderr, flush=True)
    # A version folder that still has something in it (a non-matching
    # folder/file, something kept, or a removal that failed) is left in
    # place; only an empty one is cleaned up by the caller.


ENGINES = ('firefox', 'webkit', 'chromium')
SCENARIOS = ('meet', 'pixels', 'pip', 'gum', 'resolution', 'jitsi', 'youtube', 'wikipedia', 'github')
# Floating calls (WhimsyCallPip) exist only in Firefox tabs.
ENGINE_SCENARIOS = {'webkit': set(SCENARIOS)-{'pip'}, 'chromium': set(SCENARIOS)-{'pip'}}
MODULES = '''
// A document PiP window is also a navigator:browser window, so prefer the
// window that holds the smoke tab over whichever was focused last.
const W = [...Services.wm.getEnumerator('navigator:browser')].find(w => w.__smokeTab) ||
  Services.wm.getMostRecentWindow('navigator:browser');
const {WhimsyWebKit: WK} = ChromeUtils.importESModule('resource:///modules/whimsy/WhimsyWebKit.sys.mjs');
const {WhimsyEngineTabs: ET} = ChromeUtils.importESModule('resource:///modules/whimsy/WhimsyEngineTabs.sys.mjs');
const T = W.__smokeTab;
'''
MEET = {'width': {'ideal': 1280}, 'height': {'ideal': 720},
        'aspectRatio': {'ideal': 1.7777777778}, 'frameRate': {'ideal': 30},
        'resizeMode': 'crop-and-scale', 'advanced': [{'resizeMode': 'none'}, {'facingMode': 'user'}]}
AUDIO = {'echoCancellation': True, 'noiseSuppression': True, 'autoGainControl': True}
VARIANTS = [True, {'width': {'exact': 640}, 'height': {'exact': 480}},
            {'width': {'ideal': 1920}, 'height': {'ideal': 1080}},
            {'aspectRatio': {'exact': 4/3}}, MEET]


def gate_passed(report, engines, scenarios):
    """Every result passed and every scenario each engine runs has a PASS
    (WebKit and Chromium don't run pip: ENGINE_SCENARIOS)."""
    results = report['results']
    return (not report.get('error') and bool(results) and
            all(r['status'] == 'PASS' for r in results) and
            all(any(r['engine'] == e and r['scenario'] == s and r['status'] == 'PASS' for r in results)
                for e in engines for s in scenarios if s in ENGINE_SCENARIOS.get(e, SCENARIOS)))


def wait_for(test, seconds=10, description='condition'):
    end = time.monotonic()+seconds
    while True:
        result = test()
        if result:
            return result
        if time.monotonic() >= end:
            raise TimeoutError(f'Timed out after {seconds}s: {description}')
        time.sleep(.1)


def free_port():
    with socket.socket() as s:
        s.bind(('127.0.0.1', 0))
        return s.getsockname()[1]


class Fixture(http.server.BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def do_GET(self):
        if urlsplit(self.path).path != '/meet':
            self.send_error(404)
            return
        data = (HERE/'meet.html').read_bytes()
        self.send_response(200)
        self.send_header('Content-Type', 'text/html; charset=utf-8')
        self.send_header('Content-Length', str(len(data)))
        self.send_header('Cache-Control', 'no-store')
        self.end_headers()
        self.wfile.write(data)

    def do_POST(self):
        if urlsplit(self.path).path != '/record':
            self.send_error(404)
            return
        length = int(self.headers.get('Content-Length', '0'))
        if not 0 < length <= 32*1024*1024:
            self.send_error(413)
            return
        data = self.rfile.read(length)
        if len(data) != length:
            self.send_error(400)
            return
        media_type = parse_qs(urlsplit(self.path).query).get('type', [''])[0]
        suffix = '.mp4' if 'mp4' in media_type else '.webm'
        target = self.server.recordings/(str(uuid.uuid4())+suffix)
        target.write_bytes(data)
        self.server.records.append({'file': str(target), 'bytes': length, 'mime': media_type,
                                    'sha256': hashlib.sha256(data).hexdigest()})
        self.send_response(200)
        self.send_header('Content-Length', '0')
        self.end_headers()


def signed_app_info(app):
    if sys.platform != 'darwin':
        raise RuntimeError('Smoke requires macOS and an interactive desktop')
    subprocess.run(['codesign', '--verify', '--deep', '--strict', str(app)], check=True,
                   capture_output=True, text=True, timeout=120)
    signing = subprocess.run(['codesign', '-dvv', str(app)], check=True,
                             capture_output=True, text=True, timeout=30).stderr
    if 'Authority=' not in signing or 'Signature=adhoc' in signing:
        raise RuntimeError('App must have a real signing identity')
    # Before launching, prove this binary contains every new mock hook. Do not
    # request media from an older build: it might fall through to real devices.
    markers = [b'WHIMSY_SMOKE_CAMERA_TABLES', b'whimsy.webkit.testing.mockCaptureDevices',
               b'whimsy.chromium.testing.mockCaptureDevices']
    binaries = [p for p in (app/'Contents').rglob('*')
                if p.is_file() and p.name in ('XUL', 'libxul.dylib', 'zen')]
    hashes = {}
    found = set()
    for binary in binaries:
        digest = hashlib.sha256()
        with binary.open('rb') as f:
            tail = b''
            while block := f.read(1024*1024):
                digest.update(block)
                data = tail+block
                found.update(m for m in markers if m in data)
                tail = data[-128:]
        hashes[str(binary.relative_to(app))] = digest.hexdigest()
    missing = [m.decode() for m in markers if m not in found]
    if missing:
        raise RuntimeError('App lacks safe mock support; rebuild before smoke: '+', '.join(missing))
    return {'signing': signing, 'binary_sha256': hashes}


class Browser:
    def __init__(self, app, engine, output, local):
        self.app, self.engine, self.output, self.local = app, engine, output, local
        self.mn = self.process = self.profile = self.log = None
        self.evidence = {'prompts': [], 'captures': [], 'activity': []}
        self.capture_index = 0

    def __enter__(self):
        try:
            self.profile = tempfile.TemporaryDirectory(prefix='whimsy-smoke-')
            port = free_port()
            prefs = {
                'marionette.port': port, 'marionette.enabled': True,
                'browser.shell.checkDefaultBrowser': False,
                'browser.startup.page': 0, 'browser.startup.homepage': 'about:blank',
                'browser.startup.firstrunSkipsHomepage': True,
                'browser.aboutwelcome.enabled': False,
                'whimsy.feature.webkit-tabs': True, 'whimsy.feature.chromium-tabs': True,
                'whimsy.feature.chromium-media-firefox': False,
                'whimsy.feature.chromium-vpn-ask': False,
                'whimsy.webkit.testing.mockCaptureDevices': True,
                'whimsy.chromium.testing.mockCaptureDevices': True,
                # streams.fake supplies ONLY audio after our MediaManager patch.
                'media.navigator.streams.fake': True,
                'media.getusermedia.camera.fake.force': True,
                'media.getusermedia.camera.fake.no_capabilities': False,
                'media.navigator.permission.fake': True,
                'media.navigator.permission.disabled': False,
                'media.navigator.permission.force': True,
            }
            Path(self.profile.name, 'user.js').write_text(''.join(
                f'user_pref({json.dumps(k)}, {json.dumps(v)});\n' for k, v in prefs.items()))
            env = os.environ.copy()
            env.update(MOZ_REMOTE_ALLOW_SYSTEM_ACCESS='1', WHIMSY_SMOKE_CAMERA_TABLES='1')
            # Do not inherit arbitrary automation overrides, sanitizer paths,
            # fake-UI switches, or another instance's profile selection.
            for key in ('MOZ_MARIONETTE_PORT', 'MOZ_HEADLESS', 'MOZ_PROFILE', 'MOZ_AUTOMATION', 'WHIMSY_CHROMIUM_RUNTIME',
                        'WHIMSY_CHROMIUM_NO_HARDENING', 'WHIMSY_CHROMIUM_REAL_KEYCHAIN'):
                env.pop(key, None)
            self.log = (self.output/f'{self.engine}-app.log').open('w')
            self.process = subprocess.Popen([str(self.app/'Contents/MacOS/zen'), '-no-remote',
                '--new-instance', '-profile', self.profile.name, '-marionette'],
                env=env, stdout=self.log, stderr=subprocess.STDOUT, start_new_session=True)
            self.mn = Marionette(port, self.process)
            identity = self.mn.script("return {profile:Services.dirsvc.get('ProfD',Ci.nsIFile).path,pid:Services.appinfo.processID};")
            if Path(identity['profile']).resolve() != Path(self.profile.name).resolve() or identity['pid'] != self.process.pid:
                raise RuntimeError('Marionette connected to a different process/profile; refusing to control it')
            # The self-signed app can't read the user's "Whimsy Encrypted
            # Storage" item without a keychain password dialog. Like
            # OSKeyStoreTestUtils, use a throwaway item this app creates
            # (and so may read), and delete it on exit.
            self.chrome('''const {OSKeyStore}=ChromeUtils.importESModule('resource://gre/modules/OSKeyStore.sys.mjs');
OSKeyStore.STORE_LABEL='Whimsy Smoke '+Services.uuid.generateUUID().toString().slice(1,9); return true;''')
            self.keystore = True
            self.chrome('''W.focus(); W.moveTo(W.screen.availLeft+16,W.screen.availTop+16);
W.resizeTo(Math.min(1100,W.screen.availWidth-32),Math.min(800,W.screen.availHeight-32));
W.__smokeCrashes=[];
W.__smokeCrashObserver=new W.MutationObserver(records=>{
  for(const record of records) if(record.oldValue===null)
    W.__smokeCrashes.push({type:'tab-crashed',time:Date.now()});
});
W.__smokeCrashObserver.observe(W.gBrowser.tabContainer,{subtree:true,attributes:true,attributeOldValue:true,attributeFilter:['crashed']});
W.gBrowser.addEventListener('oop-browser-crashed',e=>W.__smokeCrashes.push({type:e.type,time:Date.now()}),true);
W.__smokeShutdownObserver={observe(subject){try{
  if(subject.QueryInterface(Ci.nsIPropertyBag2).getPropertyAsBool('abnormal'))
    W.__smokeCrashes.push({type:'abnormal-content-shutdown',time:Date.now()});
}catch{}}};
Services.obs.addObserver(W.__smokeShutdownObserver,'ipc:content-shutdown');
return true;''')
            if self.engine == 'chromium':
                self.chrome('''const {WhimsyChromiumEngine:E}=ChromeUtils.importESModule('resource:///modules/whimsy/WhimsyChromiumEngine.sys.mjs');
if (!E.root.startsWith(PathUtils.profileDir+'/')) throw Error('Chromium engine storage is not isolated');
W.__smokeRuntime={pending:true};
E.install().then(v=>{W.__smokeRuntime={value:v};},e=>{W.__smokeRuntime={error:String(e)};}); return true;''')
                def installed():
                    state = self.chrome('return W.__smokeRuntime;')
                    if state.get('error'):
                        raise RuntimeError('Signed Chromium engine install: '+state['error'])
                    return state if not state.get('pending') else None
                self.evidence['runtime_install'] = wait_for(installed, 300, 'signed Chromium engine download')
                self.evidence['runtime'] = self.chrome('''const {WhimsyChromiumEngine:E}=ChromeUtils.importESModule('resource:///modules/whimsy/WhimsyChromiumEngine.sys.mjs');
const installed=await E.verifiedInstall(); return installed?.manifest;''', asynchronous=True)
            return self
        except BaseException:
            self.__exit__(None, None, None)
            raise

    def __exit__(self, *_):
        if self.mn and getattr(self, 'keystore', False):
            try:
                self.chrome('''const {OSKeyStore}=ChromeUtils.importESModule('resource://gre/modules/OSKeyStore.sys.mjs');
if (!OSKeyStore.STORE_LABEL.startsWith('Whimsy Smoke ')) throw Error('refusing to delete '+OSKeyStore.STORE_LABEL);
// Sessions that never touched encrypted storage never made the item.
const native=Cc['@mozilla.org/security/oskeystore;1'].getService(Ci.nsIOSKeyStore);
if (await native.asyncSecretAvailable(OSKeyStore.STORE_LABEL)) await OSKeyStore.cleanup();
return true;''', asynchronous=True)
            except Exception as error:
                print(f'smoke: throwaway keychain item not removed: {error}', file=sys.stderr)
        if self.mn:
            self.mn.close()
        if self.process:
            # This session was created by us. Never use pkill, an app name,
            # a system-wide PID search, or an installed profile for cleanup.
            try:
                os.killpg(self.process.pid, signal.SIGTERM)
                self.process.wait(timeout=5)
            except subprocess.TimeoutExpired:
                os.killpg(self.process.pid, signal.SIGKILL)
                self.process.wait(timeout=5)
            except ProcessLookupError:
                self.process.wait(timeout=5)
        if self.log:
            self.log.close()
        if self.profile:
            self.profile.cleanup()

    def chrome(self, body, args=None, asynchronous=False):
        self.mn.context('chrome')
        if asynchronous:
            body = MODULES+'''const done=arguments[arguments.length-1];
(async()=>{'''+body+'''})().then(v=>done({value:v}),e=>done({error:String(e),stack:e.stack}));'''
        else:
            body = MODULES+body
        result = self.mn.script(body, args, asynchronous)
        if asynchronous:
            if not isinstance(result, dict) or result.get('error'):
                raise RuntimeError(f'Chrome script failed: {result}')
            return result.get('value')
        return result

    def page(self, body):
        # undefined becomes null, so every engine returns JSON text.
        source = 'JSON.stringify((()=>{'+body+'})() ?? null)'
        if self.engine == 'firefox':
            self.mn.context('content')
            try:
                value = self.mn.script('return '+source)
            finally:
                self.mn.context('chrome')
        else:
            value = self.chrome('return await ET.evaluateInTab(T,arguments[0]);', [source], True)
        return json.loads(value) if value is not None else None

    def click(self, selector):
        # A real, trusted click through WebDriver, the way a person starts
        # playback; it also gives the page user activation.
        if self.engine != 'firefox':
            return False
        self.mn.context('content')
        try:
            element = self.mn.command('WebDriver:FindElement', {'using': 'css selector', 'value': selector})
            element = element.get('value', element)
            self.mn.command('WebDriver:ElementClick', {'id': next(iter(element.values()))})
        finally:
            self.mn.context('chrome')
        return True

    def open(self, url):
        self.chrome('''
if (T) W.gBrowser.removeTab(T);
W.__smokeTab=W.gBrowser.addTab(arguments[0],{triggeringPrincipal:Services.scriptSecurityManager.getSystemPrincipal()});
W.gBrowser.selectedTab=W.__smokeTab; W.focus(); return true;
''', [self.local])
        # Marionette's content context stays on the tab it last switched to,
        # not the selected one, so point it at the fixture tab.
        handle = self.chrome('''const {NavigableManager}=ChromeUtils.importESModule('chrome://remote/content/shared/NavigableManager.sys.mjs');
return NavigableManager.getIdForBrowser(W.__smokeTab.linkedBrowser);''')
        self.mn.context('content')
        self.mn.command('WebDriver:SwitchToWindow', {'handle': handle, 'focus': False})
        self.mn.context('chrome')
        wait_for(lambda: self.page('return document.readyState==="complete" && !!window.smoke;'),
                 15, 'fixture load') if self.engine == 'firefox' else None
        if self.engine != 'firefox':
            # The native engine service comes up a moment after the window;
            # until then the Engine menu doesn't offer it either.
            # Only a tab showing a web page can switch engines, so wait for
            # the fixture to commit first, as a person would.
            wait_for(lambda: self.chrome('return WK.canUseEngine(T,arguments[0]) && /^https?:/.test(T.linkedBrowser.currentURI.spec);', [self.engine]),
                     20, self.engine+' engine available for the loaded tab')
        self.chrome('''
const ok=await WK.setTabEngine(T,arguments[0],{persistSite:false,waitForLoad:false});
if (!ok) throw Error('Engine selection refused: '+arguments[0]); return true;
''', [self.engine], True)
        wait_for(lambda: self.chrome('return WK.engineOf(T)===arguments[0];', [self.engine]),
                 15, 'engine selection')
        if self.engine != 'firefox':
            wait_for(lambda: self.page('return document.readyState==="complete" && !!window.smoke;'),
                     15, 'native fixture load')
        if url != self.local:
            if self.engine == 'firefox':
                self.mn.context('content')
                try:
                    self.mn.command('WebDriver:Navigate', {'url': url})
                finally:
                    self.mn.context('chrome')
            else:
                self.chrome('return await ET.loadURLInTab(T,arguments[0],{waitForLoad:false});', [url], True)
        expected_host = urlsplit(url).hostname
        def loaded():
            state = self.page('return {ready:document.readyState,url:location.href};')
            return state if state and state['ready'] == 'complete' and urlsplit(state['url']).hostname == expected_host else None
        wait_for(loaded, 30, 'page load on '+expected_host)
        self.alive()

    def alive(self):
        if self.process.poll() is not None:
            raise RuntimeError('App process exited')
        state = self.chrome('''
const s=ET.stateOf(T); const b=T.linkedBrowser;
return {engine:WK.engineOf(T),uri:b.currentURI.spec,crashed:T.hasAttribute('crashed'),crashes:W.__smokeCrashes,
    native:s?{engine:s.engine,id:s.id,geckoPage:!!s.geckoPage,suspended:!!s.suspended}:null,
    activity:ET.unloaderActivity(T),geckoPid:b.browsingContext?.currentWindowGlobal?.osPid};
''')
        self.evidence['activity'].append(state)
        if state['engine'] != self.engine or state['crashed'] or state['crashes'] or 'about:tabcrashed' in state['uri']:
            raise RuntimeError(f'Engine/tab crashed or switched: {state}')
        if self.engine != 'firefox':
            native = state['native']
            if not native or native['engine'] != self.engine or not native['id'] or native['geckoPage'] or native['suspended']:
                raise RuntimeError(f'Native engine is not live: {state}')
            pid = (state['activity'] or {}).get('pid')
        else:
            pid = state.get('geckoPid')
        if not pid:
            raise RuntimeError(f'No content process PID: {state}')
        os.kill(pid, 0)  # Read-only existence check; never kill a discovered PID.

    def allow_prompt(self, required=False):
        start = time.monotonic()
        seen = False
        while time.monotonic()-start < 5:
            result = self.chrome('''
const panel=W.PopupNotifications.panel;
const notification=W.PopupNotifications.getNotification('webRTC-shareDevices',T.linkedBrowser);
if (notification && panel.state==='open') {
    const popup=panel.firstElementChild;
    if (!popup?.button || popup.button.disabled) return 'waiting';
    if (popup.checkbox) popup.checkbox.checked=false;
    popup.button.click(); return 'allowed';
}
return panel.state==='open' ? 'other' : 'none';
''')
            if result == 'allowed':
                seen = True
                self.evidence['prompts'].append({'elapsed': time.monotonic()-start, 'action': 'Allow'})
                wait_for(lambda: self.chrome("return W.PopupNotifications.panel.state==='closed';"),
                         max(.1, 5-(time.monotonic()-start)), 'permission prompt resolution')
                return True
            if not required and result == 'none':
                # Cached session permission is allowed AFTER the initial prompt.
                return False
            time.sleep(.05)
        if required and not seen:
            raise TimeoutError('Camera/mic permission prompt did not appear and resolve within 5s')
        return False

    def local_task(self, body, initial=False):
        requested = time.monotonic()
        self.page(body+'; return true;')
        if initial:
            self.allow_prompt(required=True)
        def finished():
            self.allow_prompt()
            stats = self.page('return smokeStats();')
            if stats['error']:
                raise RuntimeError(stats['error'])
            return stats if not stats['pending'] else None
        stats = wait_for(finished, max(.1, 10-(time.monotonic()-requested)), 'getUserMedia/record/applyConstraints')
        self.video(local=True, seconds=max(.1, 10-(time.monotonic()-requested)))
        if {t['kind'] for t in stats['tracks'] if t['state'] == 'live'} != {'audio','video'}:
            raise AssertionError(f'Live camera and microphone tracks required: {stats["tracks"]}')
        if not stats['recorded']:
            raise AssertionError('No recorded capture data')
        self.alive()
        return stats

    def video(self, local=False, seconds=10):
        last = {}
        def ready():
            if local:
                stats = last['stats'] = self.page('return smokeStats();')
                if stats['error']:
                    raise RuntimeError(stats['error'])
                if stats['width'] <= 0 or stats['paused'] or not stats['hash']:
                    return None
                # A real camera's frame has detail. Gecko's fake camera paints
                # one solid color that shifts every frame, so accept that only
                # once two different non-black frames have arrived.
                hashes = last.setdefault('hashes', set())
                hashes.add(stats['hash'])
                return stats if stats['colors'] >= 8 or len(hashes) >= 2 else None
            return self.page('''const v=[...document.querySelectorAll('video')].find(v=>v.videoWidth>0 && !v.paused && v.readyState>=2);
return v?{width:v.videoWidth,height:v.videoHeight,time:v.currentTime}:null;''')
        try:
            first = wait_for(ready, seconds, 'video plays with videoWidth > 0')
        except TimeoutError as error:
            raise TimeoutError(f'{error}; last stats {last.get("stats")}') from None
        # Network video may still be buffering its next segment.
        wait_for(lambda: (s := ready()) and s['time'] > first['time']+.1, 5 if local else 15, 'advancing video frames')
        return first

    def os_windows(self):
        helper = Path(__file__).with_name('windows.swift')
        out = subprocess.run(['swift', str(helper), str(self.process.pid)], check=True,
                             capture_output=True, text=True, timeout=60).stdout
        return [json.loads(line) for line in out.splitlines() if line.strip()]

    def capture_window(self, rect, path):
        # Capture only this app's window, never a screen region: a region
        # also grabs whatever of the owner's desktop overlaps it.
        error = None
        for attempt in range(3):
            found = self.os_windows()
            near = lambda w: sum(abs(a-b) for a,b in zip(w['rect'], rect))
            wins = [w for w in found if near(w) <= 8]
            if not wins:
                error = f'No window of pid {self.process.pid} at {rect}; windows {found}'
            else:
                # A window that was just replaced (e.g. one PiP closing as
                # another opens) can vanish between listing and capture.
                done = subprocess.run(['screencapture', '-x', '-o', '-t', 'png', '-l', str(min(wins, key=near)['id']), str(path)],
                                      capture_output=True, text=True, timeout=15)
                if done.returncode == 0 and path.exists():
                    return
                error = f'screencapture failed for {rect}: {done.stderr.strip()}'
            time.sleep(.5)
        raise RuntimeError(error)

    def capture(self, name, check_background=False):
        self.chrome('W.focus(); return true;')
        # radii: the rounded corners of whichever frame clips the page, read
        # from each ancestor that shares that corner with the browser.
        geometry = self.chrome('''const b=T.linkedBrowser, r=b.getBoundingClientRect();
const radii=[0,0,0,0], near=(a,c)=>Math.abs(a-c)<=1;
for (let el=b; el && el.nodeType==1; el=el.parentNode) {
  const q=el.getBoundingClientRect(), s=W.getComputedStyle(el);
  const corners=[[q.left,q.top,r.left,r.top,s.borderTopLeftRadius],
    [q.right,q.top,r.right,r.top,s.borderTopRightRadius],
    [q.right,q.bottom,r.right,r.bottom,s.borderBottomRightRadius],
    [q.left,q.bottom,r.left,r.bottom,s.borderBottomLeftRadius]];
  corners.forEach(([x,y,bx,by,v],i)=>{ if (near(x,bx)&&near(y,by)) radii[i]=Math.max(radii[i],parseFloat(v)||0); });
}
return {window:[W.screenX,W.screenY,W.outerWidth,W.outerHeight],
viewport:[W.mozInnerScreenX+r.x,W.mozInnerScreenY+r.y,r.width,r.height],radii};''')
        self.capture_index += 1
        prefix = f'{self.engine}-{self.capture_index:03}-{name}'
        files = {}
        images = {}
        path = self.output/f'{prefix}-window.png'
        self.capture_window(geometry['window'], path)
        files['window'] = files['viewport'] = str(path)
        images['window'] = read_png(path)
        scale = images['window'][0]/geometry['window'][2]
        vx, vy, vw, vh = geometry['viewport']
        wx, wy, _, _ = geometry['window']
        images['viewport'] = crop(images['window'], [(vx-wx)*scale,(vy-wy)*scale,vw*scale,vh*scale])
        for kind, image in images.items():
            if not nonblank(image):
                raise AssertionError(f'Blank {kind} capture: {path}')
        entry = {'files': files, 'geometry': geometry}
        self.evidence['captures'].append(entry)
        if check_background:
            stats = self.page('return smokeStats();')
            expected = stats['viewport']
            for kind, image in images.items():
                gw = geometry[kind][2]
                scale = image[0]/gw
                if kind == 'window':
                    vx, vy, vw, vh = geometry['viewport']
                    wx, wy, _, _ = geometry['window']
                    image = crop(image, [(vx-wx)*scale,(vy-wy)*scale,vw*scale,vh*scale])
                # Reject a mistaken host/viewport measurement instead of masking
                # browser UI or silently checking only a fraction of the page.
                if abs(image[0]/scale-expected[0]) > 2 or abs(image[1]/scale-expected[1]) > 2:
                    raise AssertionError(f'Viewport geometry mismatch: {expected}, {image[:2]}, scale {scale}')
                allowed = [[(x-2)*scale,(y-2)*scale,(w+4)*scale,(h+4)*scale]
                           for x,y,w,h in stats['rects']]
                allowed += corner_masks(image[0], image[1], geometry['radii'], scale)
                box = background_box(image, allowed)
                if box:
                    entry['foreign_box'] = {'capture': kind, 'pixels': box}
                    raise AssertionError(f'Foreign pixels in {kind}: bounding box {box}; {files[kind]}')
        return entry

    def meet(self):
        self.open(self.local)
        stats = self.local_task("document.getElementById('preview').click()", initial=True)
        devices = stats['devices']
        if len(devices) < 2:
            raise AssertionError(f'Cannot test device switch: {devices}')
        if self.engine == 'firefox' and not all(any(name in d['label'] for d in devices)
                                                for name in ('C920', 'FaceTime')):
            raise AssertionError(f'Recorded low-level camera tables missing: {devices}')
        self.local_task("document.getElementById('join').click()")
        for device in devices:
            for variant in VARIANTS:
                video = {'deviceId': {'exact': device['id']}}
                if isinstance(variant, dict):
                    video.update(variant)
                self.local_task('smokeAcquire('+json.dumps({'video': video, 'audio': AUDIO})+')')
                for constraints in [v for v in VARIANTS if isinstance(v, dict)]+[{}]:
                    self.local_task('smokeApply('+json.dumps(constraints)+')')
        # Re-enter the joined state, then test a real page control twice.
        self.local_task("document.getElementById('join').click()")
        self.page("document.getElementById('camera').click(); return true;")
        if any(t['enabled'] for t in self.page('return smokeStats().tracks;') if t['kind'] == 'video'):
            raise AssertionError('Camera toggle did not disable video track')
        self.page("document.getElementById('camera').click(); return true;")
        self.video(local=True)
        self.evidence['local'] = self.page('return smokeStats();')

    def pip(self):
        modes = ['call']
        if self.page("return 'documentPictureInPicture' in window;"):
            modes.append('document')
        evidence = []
        for mode in modes:
            if mode == 'document':
                self.page("smokeDocumentPip(); return true;")
            before = self.chrome("return [...Services.wm.getEnumerator(null)].map(w=>w.windowUtils.outerWindowID);")
            os_before = {w['id'] for w in self.os_windows()}
            self.chrome('''W.__smokeOther=W.gBrowser.addTab('about:blank',{triggeringPrincipal:Services.scriptSecurityManager.getSystemPrincipal()});
W.gBrowser.selectedTab=W.__smokeOther; return true;''')
            def windows():
                return self.chrome('''return [...Services.wm.getEnumerator(null)].filter(w=>w!==W && !w.closed &&
!arguments[0].includes(w.windowUtils.outerWindowID) &&
w.location.href!=='chrome://browser/content/webrtcIndicator.xhtml').map(w=>({
id:w.windowUtils.outerWindowID,url:w.location.href,state:w.document.readyState,rect:[w.screenX,w.screenY,w.outerWidth,w.outerHeight]}));''', [before])
            # A new PiP window first appears at a placeholder size; wait
            # until every new window has laid out and stopped resizing.
            seen = {}
            def settled():
                found = windows()
                if not found or any(min(w['rect'][2:]) < 100 or document_busy(w) for w in found):
                    seen.clear()
                    return None
                key = json.dumps([w['rect'] for w in found])
                if seen.get('key') != key:
                    seen['key'] = key
                    return None
                return found
            document_busy = lambda w: w.get('state') not in (None, 'complete')
            try:
                wins = wait_for(settled, 10, 'automatic '+mode+' PiP window')
            except TimeoutError as error:
                raise TimeoutError(f'{error}; new windows {windows()}') from None
            # Gecko can report a document PiP window at its opener's frame
            # before macOS places it, so take the windows macOS shows as new.
            def opened():
                found = [w for w in self.os_windows() if w['id'] not in os_before and min(w['rect'][2:]) >= 100]
                return found if len(found) >= len(wins) else None
            wins = wait_for(opened, 5, 'on-screen '+mode+' PiP window')
            captures = []
            for index, win in enumerate(wins):
                rect = [round(v) for v in win['rect']]
                images = []
                for frame in range(2):
                    path = self.output/f'{self.engine}-{mode}-pip-{index}-{frame}.png'
                    self.capture_window(rect, path)
                    image = read_png(path)
                    scale = image[0]/rect[2]
                    # Inspect the video area, excluding the title bar, window
                    # borders, and bottom controls. This works for remote Gecko
                    # player browsers and native/document players alike.
                    image = crop(image, [8*scale,36*scale,image[0]-16*scale,image[1]-100*scale])
                    # Gecko's fake camera paints one shifting color, so a lit
                    # solid frame counts; the frozen check below still applies.
                    if not nonblank(image) and not lit(image):
                        raise AssertionError(f'PiP video area is blank: {path}')
                    images.append(image)
                    captures.append(str(path))
                    if frame == 0:
                        time.sleep(.5)
                if images[0][:2] != images[1][:2]:
                    raise AssertionError('PiP changed size during frame check')
                changed = sum(any(abs(a[i+j]-b[i+j]) > 10 for j in range(3))
                              for a,b in zip(images[0][2],images[1][2]) for i in range(0,len(a),3))
                if changed < max(10,images[0][0]*images[0][1]*.001):
                    raise AssertionError(f'PiP video frames are frozen: {captures}')
            self.chrome('W.gBrowser.selectedTab=T; W.gBrowser.removeTab(W.__smokeOther); return true;')
            wait_for(lambda: not windows(), 5, 'PiP closes on returning to call')
            self.video(local=True)
            evidence.append({'mode':mode,'windows':wins,'captures':captures})
            self.alive()
        self.evidence['pip'] = evidence

    def site(self, name):
        urls = {
            'gum': 'https://webrtc.github.io/samples/src/content/getusermedia/gum/',
            'resolution': 'https://webrtc.github.io/samples/src/content/getusermedia/resolution/',
            'jitsi': 'https://meet.jit.si/'+str(uuid.uuid4()),
            'youtube': 'https://www.youtube.com/watch?v=aqz-KE-bpKQ',
            'wikipedia': 'https://en.wikipedia.org', 'github': 'https://github.com',
        }
        self.open(urls[name])
        if name == 'gum':
            self.page("const b=document.querySelector('button#showVideo'); if(!b) throw Error('gum button missing'); b.click(); return true;")
            self.allow_prompt(required=True)
            self.video()
        elif name == 'resolution':
            for index, selector in enumerate(('#qvga', '#vga', '#hd', '#full-hd')):
                self.page('const b=document.querySelector('+json.dumps(selector)+"); if(!b) throw Error('resolution button missing'); b.click(); return true;")
                if index == 0:
                    self.allow_prompt(required=True)
                self.video()
        elif name == 'jitsi':
            # Only the prejoin page's own preview. No join/name/form selectors,
            # keyboard events, or form submission anywhere here. Jitsi may
            # first show its own "Allow microphone and camera" primer; that
            # button only asks the browser for access, so click just it.
            def primer():
                if self.chrome("return !!W.PopupNotifications.getNotification('webRTC-shareDevices',T.linkedBrowser);"):
                    return 'prompt'
                return self.page('''const b=[...document.querySelectorAll('[role=dialog] button,[role=dialog] [role=button]')]
.find(b=>/^allow microphone and camera$/i.test(b.textContent.trim()));
if (b) { b.click(); return 'clicked'; }
return null;''')
            wait_for(primer, 15, 'Jitsi prejoin page')
            self.allow_prompt(required=True)
            self.video()
            if not self.page("return !!document.querySelector('[data-testid=\\'prejoin.screen\\'],[data-testid=prejoin-screen],#prejoinVideo,.prejoin-screen');"):
                hints = self.page('''return [...new Set([...document.querySelectorAll('[class*=prejoin i],[data-testid*=prejoin i],[id*=prejoin i]')]
.map(e=>e.localName+(e.id?'#'+e.id:'')+'['+(e.dataset.testid||'')+'] .'+String(e.className).slice(0,60)))].slice(0,15);''')
                raise AssertionError(f'Jitsi prejoin screen not found; refusing further interaction; candidates {hints}')
        elif name == 'youtube':
            # Start it the way a person does: click the player's play button.
            # Without user activation YouTube can reset an autoplayed video
            # to "unstarted" at 0:00 right after it starts.
            wait_for(lambda: self.page("return !!document.querySelector('#movie_player video');"), 15, 'YouTube player')
            self.page("const v=document.querySelector('#movie_player video'); v.muted=true; return true;")
            self.click('#movie_player .ytp-large-play-button')
            # Other engines have no WebDriver click yet; ask the video itself.
            def playing():
                return self.page('''const v=document.querySelector('video'); if(!v) return null;
v.muted=true; if (v.paused) v.play().catch(()=>{});
return !v.paused && v.readyState>=2 && v.videoWidth>0;''')
            try:
                wait_for(playing, 20, 'YouTube video starts playing')
                self.video(seconds=20)
            except TimeoutError as error:
                state = self.page('''const v=document.querySelector('video'), p=document.querySelector('#movie_player');
return v && {paused:v.paused,time:v.currentTime,ready:v.readyState,width:v.videoWidth,ended:v.ended,
error:v.error?.code, player:p && String(p.className).match(/(ad-showing|paused-mode|playing-mode|buffering-mode|unstarted-mode|ended-mode)/g),
activation:navigator.userActivation?.hasBeenActive};''')
                raise TimeoutError(f'{error}; player {state}') from None
        self.alive()
        self.capture(name)
        self.evidence[name] = self.page('return {url:location.href,title:document.title,text:document.body.innerText.slice(0,200)};')


def selection(text):
    if not text:
        return ENGINES, SCENARIOS
    parts = text.split(',')
    engines = tuple(e for e in ENGINES if e in parts)
    scenarios = tuple(s for s in SCENARIOS if s in parts)
    unknown = set(parts)-set(ENGINES)-set(SCENARIOS)
    if unknown:
        raise ValueError('--only: unknown selectors: '+', '.join(sorted(unknown)))
    return engines or ENGINES, scenarios or SCENARIOS


class Interrupted(BaseException):
    pass


def interrupted(signum, _frame):
    # Unwind Browser's context manager before writing the failed report.
    raise Interrupted(f'Smoke interrupted by signal {signum}')


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--app', required=True, type=Path)
    parser.add_argument('--only', help='Comma-separated engines and/or scenarios; partial runs are diagnostic')
    options = parser.parse_args(argv)
    try:
        engines, scenarios = selection(options.only)
    except ValueError as error:
        parser.error(str(error))
    app = options.app.expanduser().resolve()
    version_file = app/'Contents/Resources/whimsy-version.json'
    version_error = None
    try:
        version = json.loads(version_file.read_text())['version']
        if not isinstance(version, str) or not version:
            raise ValueError('Empty or invalid version')
    except (OSError, ValueError, KeyError, TypeError) as error:
        version, version_error = 'unknown', f'Invalid signed-app version metadata: {error}'
    version = re.sub(r'[^a-zA-Z0-9._+-]', '_', version)
    output = RESULTS/version
    # Keep each run's evidence; latest JSON points at this unique directory.
    output = output/(datetime.datetime.now(datetime.timezone.utc).strftime('%Y%m%dT%H%M%SZ')+'-'+uuid.uuid4().hex[:8])
    output.mkdir(parents=True)
    report = {'version': version, 'app': str(app), 'started': datetime.datetime.now(datetime.timezone.utc).isoformat(),
              'complete_gate': not bool(options.only), 'results': [], 'output': str(output)}
    server = None
    previous_handlers = {sig: signal.signal(sig, interrupted)
                         for sig in (signal.SIGTERM, signal.SIGINT, signal.SIGHUP)}
    try:
        if version_error:
            raise RuntimeError(version_error)
        report['app_identity'] = signed_app_info(app)
        server = http.server.ThreadingHTTPServer(('127.0.0.1', 0), Fixture)
        server.recordings = output/'recordings'
        server.recordings.mkdir()
        server.records = []
        threading.Thread(target=server.serve_forever, daemon=True).start()
        local = f'http://127.0.0.1:{server.server_port}/meet'
        print(f'{"Engine":10} {"Scenario":12} {"Result":4} {"Time":>8}', flush=True)
        for engine in engines:
            try:
                with Browser(app, engine, output, local) as browser:
                    prepared = False
                    for scenario in (s for s in scenarios if s in ENGINE_SCENARIOS.get(engine, SCENARIOS)):
                        entry = {'engine': engine, 'scenario': scenario, 'status': 'FAIL'}
                        start = time.monotonic()
                        record_start = len(server.records)
                        try:
                            if scenario in ('meet','pixels','pip') and not prepared:
                                browser.meet()
                                prepared = True
                            if scenario == 'pixels':
                                browser.capture('meet', check_background=True)
                            elif scenario == 'pip':
                                browser.pip()
                            elif scenario not in ('meet','pixels','pip'):
                                if prepared:
                                    browser.page("document.getElementById('leave').click(); return true;")
                                    prepared = False
                                browser.site(scenario)
                            browser.alive()
                            entry['status'] = 'PASS'
                        except Exception as error:
                            entry.update(error=str(error), traceback=traceback.format_exc())
                            try:
                                browser.capture(scenario+'-failure')
                            except Exception as capture_error:
                                entry['capture_error'] = str(capture_error)
                        entry['seconds'] = round(time.monotonic()-start, 3)
                        entry['recordings'] = server.records[record_start:]
                        # Snapshot instead of sharing mutable evidence across rows.
                        entry['evidence'] = json.loads(json.dumps(browser.evidence))
                        report['results'].append(entry)
                        print(f"{engine:10} {scenario:12} {entry['status']:4} {entry['seconds']:7.1f}s {entry.get('error','')}", flush=True)
                    if prepared:
                        browser.page("document.getElementById('leave').click(); return true;")
                        if browser.page('return smokeStats().tracks;') is not None:
                            raise AssertionError('Leave did not release media')
                        browser.alive()
            except Exception as error:
                print(f'{engine:10} {"lifecycle":12} FAIL {error}', flush=True)
                report['results'].append({'engine': engine, 'scenario': 'lifecycle', 'status': 'FAIL',
                                          'error': str(error), 'traceback': traceback.format_exc()})
    except (Exception, Interrupted) as error:
        report['error'] = str(error)
        print(f'smoke: {error}', file=sys.stderr)
    finally:
        for sig, handler in previous_handlers.items():
            signal.signal(sig, handler)
        if server:
            server.shutdown()
            server.server_close()
        report['finished'] = datetime.datetime.now(datetime.timezone.utc).isoformat()
        report['passed'] = gate_passed(report, engines, scenarios)
        path = RESULTS/f'{version}.json'
        temporary = path.with_suffix('.json.tmp')
        temporary.write_text(json.dumps(report, indent=2)+'\n')
        temporary.replace(path)
        (output/'report.json').write_text(json.dumps(report, indent=2)+'\n')
        print(f"smoke: {'PASS' if report['passed'] else 'FAIL'}; report: {path}", flush=True)
        # Keep this run and whatever the report we just wrote points at
        # (normally the same folder); best effort, never fails the run.
        try:
            prune_old_results(keep={output, Path(report.get('output', output))})
        except Exception as error:
            print(f'smoke: WARNING: results prune failed ({error})', file=sys.stderr, flush=True)
    return 0 if report['passed'] else 1


if __name__ == '__main__':
    raise SystemExit(main())
