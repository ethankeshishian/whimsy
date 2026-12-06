W33 Meet PiP — uncommitted implementation on lane/w33-meetpip

Gecko 159 already implements Document Picture-in-Picture, including its
single-window bookkeeping, but MediaSession.webidl has no
`enterpictureinpicture` action. Its PictureInPicture TabSelect handler only
closes automatic video PiP; it does not invoke a site's MediaSession handler.
DocumentPictureInPicture::RequestWindow rejects requests without transient
activation. Those are the missing browser pieces, rather than a Meet-specific
video selector.

Chrome documents the parity flow: a camera/microphone-capturing app registers
`enterpictureinpicture`, tab departure dispatches that action, its callback
may open PiP without a gesture, and returning to the visible opener closes
an automatic window:
https://developer.chrome.com/blog/automatic-picture-in-picture
Google's current Meet help explicitly limits its own PiP to Chrome:
https://support.google.com/meet/answer/13665919?hl=en
This supports a browser-gating risk; it does not establish whether Meet's
current production bundle checks UA, capabilities, or both. No authenticated
Meet session was inspected. There is no UA spoofing or site list in this change.

The engine changes live exclusively in five patches: MediaSession.webidl,
MediaSession.h/.cpp, and DocumentPictureInPicture.h/.cpp. The new action can
be registered normally. A ChromeOnly `requestAutoPictureInPicture()` method
queues a main-thread MediaSession dispatch, like existing media-key dispatch.
It returns whether the callback synchronously created a Document PiP window.
The dispatch requires a secure, fully active, hidden top-level document and
the Document PiP preference. The parent supplies the existing capture,
feature-switch, background-tab, split-view, and deliberate-close eligibility.
This action is deliberately excluded from OS hardware-key conversion, whose
switch only understands existing media keys.

A callback-scoped, one-use flag lets Document PiP consume one automatic
request. It grants no general activation for popups, clipboard, or other APIs,
and expires when dispatch returns, including exceptions. It does not wait
for arbitrary asynchronous page work. A callback should call requestWindow
before awaiting other work; awaiting requestWindow itself is supported because
Gecko creates its window synchronously before resolving that promise.

WhimsyCallPip tries the site's handler once per departure, before asking for
video PiP. Missing, throwing, no-op, and failed-window handlers fall back.
An opened site window suppresses video retries for that departure, including
when the user closes the site window by hand. Returning to the opener,
ending capture, closing the tab, or destroying its actor releases the owned
window. Existing manually opened site windows are preserved. Attempt identity
and actor-local cancellation handle rapid returns and navigation. The actor
waits for the real visibility update, with cancellation, so IPC ordering does
not turn an eligible site into an accidental fallback. Automatic video
fallback also rechecks background visibility after waiting for clone teardown.

Fallback ranking keeps remote participants ahead of self-view, and stopped
videos behind playing peers. Within that ordering it prefers visible English
speaking/talking accessible labels, then unfocused painted outlines or
saturated borders/shadows on ancestors containing exactly one video, then
area. Exact ties retain the current floated tile. FOLLOW_HOLD_MS remains
1500 ms, and swaps reuse the same player. No page monkey-patching, audio
capture, peer-connection enumeration, or site selectors are introduced.
Receiver audio levels alone cannot generally identify a participant in an
SFU's mixed-audio stream, and the web API does not enumerate an application's
peer connections. Limits: decorative or selected colored rings can be false
positives; canvas indicators, neutral CSS borders without labels, non-English
labels, and containers with multiple videos can be missed. This heuristic is
best-effort, and is not evidence that live Meet will follow correctly.

Changed Whimsy files: WhimsyCallPip.sys.mjs, WhimsyPageChild.sys.mjs,
tests/browser.toml, tests/browser_whimsy_call_pip_document.js, and
tests/whimsy_call_auto_pip.html. All are under src/zen/whimsy. No new browser
controls or styling are added; the site supplies its own floating UI.

The registered fixture uses fake getUserMedia, equal-size video tiles, and a
real MediaSession callback and Document PiP request, with no gesture injection
for automatic cases. Assertions cover the site's window and controls, no
video clone, return closure, one-use permission, no leaked activation, missing
and failed handlers, outline/shadow/accessible-label speaker following, the
hold, same-player swaps, rapid return, feature-off behavior, manual-window
preservation, and no dispatch after capture ends.

Static validation passed: JavaScript syntax (including the fixture's inline
script), tomllib parsing and fixture registration, git diff --check, and
combined git apply --check for all five patches in ~/Repos/whimsy/engine.
No engine or Zen original was edited. No builds, browser tests, imports,
commits, or app runs were performed, as instructed. C++ compilation and
runtime behavior, including native window focus/placement and live Meet
registration, remain unverified. This is not a green-run claim.

Owner validation should include the new document suite, existing call_pip,
call_pip_follow, call_controls, call_options_panel, call_share_tab,
call_captions, pip_cursor, and link_accel_click suites (direct references to
these modules/messages), plus Gecko's MediaSession and Document PiP suites.
Live Meet should be checked for handler registration without spoofing, its
own controls, speaking changes in tiled layout, return closure, and no focus
steal when opening. Native Document PiP window focus/placement is inherited
from Gecko; this patch does not add a separate focus policy.
