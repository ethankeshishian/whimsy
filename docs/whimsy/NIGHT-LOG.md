# Overnight log (Oct 29) — lead updates after each batch

## 2026-11-16 — W29 darksite (partial; runtime checks blocked)

- Confirmed the panel glitch: updateButton rebuilt the open panel on choice
  changes and child reports; the profile callback also rebuilt it. Update the
  existing site/profile switches, remembered markers, and Forget All instead.
  Retain existing WhimsySurface switches and SiteSettings rows; no UI copy or
  controls changed.
- Added browser regressions first in the already-registered profile panel
  file: real HTTPS pages, repeated on/off clicks, both directions of differing
  profile/global defaults, scheme overrides, no reload, same row/control nodes,
  external changes, and private isolation. They remain unrun.
- The refresh-required cause remains unconfirmed. A diagnostic harness using
  actual parent and child methods passes 96 flips across all modes, themes,
  profile defaults, and private/public choices. Parent/child effective values
  agree. No speculative actor fix was made; Gecko lifecycle/IPC/animation
  still needs browser investigation.
- Syntax, TOML parsing, and diff whitespace pass. Baseline panel rebuild
  reproduced in the harness; updated module keeps controls. Precheck reports
  only absent imported Zen strings (this worktree has no engine).
- Required /tmp/w13/w24run.sh is missing, and pgrep is denied. No mach,
  import, build, verify, browser tests, or screenshots. Pending consumers:
  browser_whimsy_site_panel_profiles.js and all browser_whimsy_dark_pages*.js.
  Full local handback: darksite-result.md.
- Commit blocked: git add cannot create the shared .git/worktrees/darksite
  index.lock (Operation not permitted). The requested handoff-directory write
  was also denied. Changes remain uncommitted on lane/w29-darksite; no denial
  was worked around.

- Batch 1 (01:20–): Copy & share DONE 331e019 (rich link, multi-tab, Copy Links menu, toast). Strip tracking DONE 596ab90 (on by default, Privacy toggle). Cookie banners: Firefox 159 removed its built-in handler → requeued as bundling DuckDuckGo autoconsent (MPL-2.0). Zen #8894 (sites eat Cmd+Shift+C) open, untouched.
- Batch 2: ALL DONE. Cookie banners f983365 (vendored DDG autoconsent 17.0.0 as hidden built-in add-on; whimsy/update-autoconsent.sh; engine_overrides copies addon files into engine/). Private indicator b34d62e (violet). AI kill switch 31abe45 (Privacy; translations stay on). Duplicate Cmd+Shift+D 6197c0a (Arc call: Pin/Unpin -> Cmd+D, Bookmark loses Cmd+D). New tabs below + in folder 1f12361. Dim sleeping 778c58d (off). Title lines 0506501.
- Batch 3: New-tab dock at bottom 01df3f3 (toggle OFF: Arc keeps New Tab at top). Collapse pinned: existed, test fb1e687. Folder colors fd7d2e4. Loading line 97c8f22. A/V badges: existed, test d14431c. Unread badges/dots 7de9553 (title-based). Rename: existed ("Change Label…"), test 364beb2. Group by domain 8bba8b0.
- Shipped 1.24b-w2-dev.32 at 02:49 (batches 1–2). Hit a session limit after batch 3; user said continue.
- Shipped 1.24b-w2-dev.41 at 07:21 (batches 1–3).
- Batch 4: drop tabs on space icons 0af5ef0 (gap: Zen may select another tab after drop; real drag untested). Last tab per space f163197. Emoji search polish 094a978 (Zen PR #16055). Hide switcher 920de53 (OFF). Reorder spaces existed, test 1b3e61a. Open Link in Space 7a193c1. Hex colors dfaf279. Transparency 5a19664 (check on real window). Menu icons c2d3e90. Interface font 043502e. Site-tinted toolbar DROPPED (window never tints).
- Fixed whimsy.folders.colors default that broke firefox.js parsing.
- Scouts (read-only research) in docs/whimsy/scout/batch5–8.md.
- Shipped 1.24b-w2-dev.52 at 08:40 (batches 1–4).
- 08:45 session at 88%: stopped scout batch 8 (Tier B research; partial file may exist, redo it). Batch 5 (media + page, from scout/batch5.md) running. After it: ship, then no new batch until the limit resets.
- Resume order: ship batch 5 → batch 6 (scout/batch6.md) → batch 7 (scout/batch7.md) → scout+build Tier B → Tier C (answers in BUILD-PLAN.md).
- 09:20 Codex CLI research running (launched by the lead via `codex exec`, prompt in the job tmp dir) → writes docs/whimsy/scout/batch8+.md, tier-c.md, INDEX.md. Plan to save Claude session budget: after batch 5 ships, hand BUILD batches to Codex too (`codex exec` with full access), one builder at a time; Claude reviews its log and ships.
- Batch 5 DONE (resumed after limit reset 12:10): mute bg tabs e1ab10e, remember muted 2fae29b, per-tab volume af48e0d (partial: no Web Audio, max 100%), PiP snaps back + auto-PiP on 247500a, speed d59412b, capture 19b6b5f (Cmd+Shift+2), edit text 4b05693, allow copy/paste b111566, wayback fc582b0, image info 0601814, translate selection 9745588 (Cmd+Opt+Shift+T), reader fonts 276c5e6, reading time f96cc4d, dark PDFs 5acb83d (off), Cmd+F prefill 07fecfa, update UI moved to About Whimsy 0a76b9f. 612 passed.
- Gotcha: overlay.py feature detectors can silently disable a feature if the regex matches anywhere in Zen; check features.yaml for "Zen ships" after apply.
- Shipped 1.24b-w2-dev.74 at 14:09 (through batch 5). Batches 6+7 on Sonnet, told to wrap up at 78% usage.
- Update bugs root-caused (scout/update-bugs.md). Fix batch (next): (1) apply channel at profile-after-change, before UpdateServiceStub's channelChanged (fixes false Install Failed + re-download loop); (2) same appVersion: Firefox accepts any different buildID → add a whimsy-*.patch making updateIsAtLeastAsOldAs compare buildIDs (publish-side checks can't protect hand builds); (3) stage/install: detect missing applier LaunchAgent, install directly if Whimsy closed or fail loudly; (4) --brand release in build/build:ui scripts via overlay; (5) merge update UI into Firefox's Updates group (keep Channel; fold local-updater pause/check into Firefox controls); (6) About window Zen logo; (7) app icon into bundle + re-apply after install.
- 14:45 Batch 6+7 (Sonnet) stopped at usage limit: only batch6 items 1,2,5,6 written (Peek setting, Glance shortcut + split key/action, external links in Glance), unbuilt/untested → `git stash` "WIP batch6 group1". Resume: pop stash, build faster + verify, commit, continue batch6 3–17 then batch7. Note: Sonnet agent spawned its own sub-agent; tell builders NOT to spawn agents.
- 15:xx Fix batch builder RUNNING (Opus): 7 fixes from update-bugs.md (channel early, buildID ordering patch, staging w/o applier, --brand, merged Updates settings, About logo, app icon into bundle). When it reports: ship.
- Scouts done: batch8 tab lifecycle, batch9 spaces, batch10 sidebar panels, batch11 live folders, batch12 links & media windows, batch13 page & reading (each with one shared model). Air Traffic Control already exists (src/zen/space-routing), PiP over full-screen exists, nsISystemStatusBar for menu bar extra.
- RESUME ORDER after fix batch ships: (a) `git stash pop` WIP batch6 group1 + rest of batch6 + batch7 (one builder, Sonnet ok, no sub-agents); (b) batches 8→13, one builder each, research for later batches only if missing; ship after each 1–2 batches. Tier C + homepage last. Release stays paused (user).
- Batch6 group1 DONE (stash popped + finished): Peek setting c6ccc8b/001fb93, external links → Glance setting 6271e65 (no quick window yet; falls back to tab), Split Glance from command bar b2a6f89. Glance shortcuts dropped (Zen already has the trigger dropdown; split key collides with Zoom In). Remaining batch6: items 3, 4, 7–17; then batch7.
- Wave mode: code-only Sonnet writers in worktrees ~/Repos/whimsy-wt/b{6,7,8} (branches wave1/b*, engine symlinked read-only, brief in job tmp WRITER-BRIEF.md). Lead merges into dev + one build/verify per wave after fix batch ships.
- Private-tabs research (agy): real privateBrowsingId=1 per tab NOT possible from chrome JS (MOZ_CRASH on mutation); needs ~60-line engine patch (4 files) or container approximation. Stopped per user rule; awaiting user call. Tier C agy run failed again (permission auto-deny); retry later on codex low.
- User chose ENGINE PATCH for private tabs (real privateBrowsingId=1). Writer in whimsy-wt/b9p.
- wave1/b6 written (ebcb69d f0d79b7 35feaa6): link→split Shift+click (off), close other panes, swap panes, split cmdbar actions, '/' actions filter, .new create actions; #4/#12 existed (tests added). Deferred to post-integration builder (needs build): #3 Glance size, Pin Glance, #8 new tab in split, #14 recent tabs + #17 offline bangs (new UrlbarProvider), #12 restore-in-new-window/#12403. #15 dropped (duplicates).
- wave1/b12 written (3773db3 Little Arc quick window, 4638222 follower tabs). Auto-PiP already on. Deferred: Meet/Zoom-specific floating calls (needs real-site testing). Call: quick window is a normal window, not always-on-top.
- wave1/b9 written (0f90e9e ATC+Space Manager settings entries & hide space; e5418e3 lock space via OSKeyStore). Gap: Cmd+1..9 don't skip hidden spaces. Deferred: space-aware history (needs user call: Library vs Whimsy panel).
- wave1/b10 written (3f26efb): Library sections Notes (TabNotes for page notes; pinnable-note dropped), Finder folders (polling), Screenshot→sidebar. Deferred: Next meeting (EventKit needs native XPCOM patch + entitlement; Google part could be done JS-only later).
- wave1/b13 written: 2cebf95 menu bar extra, b792b5d print clean page, 0cf302f split favorites, 6e01ec0 bionic reading (off). Deferred to post-merge builder: more split layouts (Zen private classes), WhimsyHoverCard + People cards (decision already in BUILD-PLAN) + Preview from history. Watch print-clean tab-close timing.
- wave1/b8 written (5 commits): auto-archive 12h + archive view, Undo (Cmd+Z), snooze, tree tabs+Islands (off; opener-based, not ZenFolder), fire button, heavy tabs. overlay.py gained FEATURES 'default' key; precheck l10n fix. MERGE NOTE: features.yaml is generated, resolve conflicts by rerunning overlay.py apply. Deferred: tree collapse/expand, drag-out reparent.
- Fix batch DONE: 284a04d 8c1603c ae1fe46 e0e5ffa 3fed3c1 665e47f d6eea18. ctrl_tab_native runs headed only (0484868). User must run updater/install.sh --publish (blocked for agent). Shipping.
- wave1/b9p written (f2f8ced): Scratch + private tabs, 4 engine patches (nsFrameLoader, ContentParent, PrivateBrowsingUtils, PrivacyFilter), needs mach build binaries. Merge note: archive/auto-archive must skip WhimsyPrivate.isPrivateTab(). Gaps: downloads panel, switch-to-tab leak.
- wave1/b7 written (13 features, 15 commits) + merged into wave1/merge (precheck 100 files clean). Partial: whimsy:// external links (needs Info.plist), Quick Look only in FF downloads panel, cheat sheet Whimsy-only. Game+Year in tabs → writer in whimsy-wt/fun. Linear live folder → writer in whimsy-wt/linear (user wants it).
- wave2/vpn written (e42f1f9): IP Protection on by default + site inclusions, command bar on/off, Settings card. Unverified: whether Mozilla's VPN backend (Guardian) accepts a fork. Deferred: per-space VPN (needs engine patch to IPPChannelFilter for userContextId).
- wave2/claude written (207b3f6): local MCP server on Remote Agent httpd (127.0.0.1, token), 13 tools, Claude space, per-site prompts, Stop bar, Settings with claude mcp add. Deferred: whimsy CLI. Limits: synthesized input in background tabs; token in prefs.js.
- wave2/meeting written (e1f22b3): nsIWhimsyCalendar EventKit component (cocoa), Info.plist usage strings patch, Google via secret iCal URL (multi-account, 5-min refresh). Manual checks after build: permission prompt, real events, Google secret URL, Join.
- wave1/fun written (a6247cf): about:whimsy module, Balloon Drift offline game + net-error button, Year in tabs (Places + WhimsyStats). Goes into wave 2 merge. Fixed 3 command-bar icon paths on dev (9d7a408).
- wave2/mini written (732619b): Mini Whimsy rename, alwaysontop (also joins all macOS Spaces), Cmd+O/Cmd+Opt+O, Esc. Gap: theme from target space; no remembered size. CSS brace fix taken to dev.
- wave2/ext written (62f3f9f): per-space extension visibility + container-scoped API isolation (userContextIsolation). Not isolated: content scripts, background, storage, spaces without containers.

- Wave 1 test repair: seasonal CSS ran a 9s infinite flourish during Halloween, keeping vsync enabled across the suite. Replaced it with a 900ms one-shot entrance and added finite-duration/iteration assertions. Precheck passes; Mach build/test execution is blocked by this session sandbox (os.nice / ps denied), so no passing post-fix counts are available.
- Additional Wave 1 repairs (unverified at runtime): explicit AppConstants imports in Downloads and platform-specific tests; archive reads closedTab.state and waits for asynchronous SessionStore recording/restoration; cookie edits/deletes keep the actual cookie host and tests wait for content-process propagation; dev-mode test obtains its tab from the browser callback; command-bar test clicks the URL bar to expand it; follower tabs use ownerDocument.defaultView, acknowledge actor setup, and tests synthesize real clicks; Glance persistence test uses distinct parent/other tabs and closes Glance; bionic actor waits for AboutReaderContentReady, permits reader web processes, checks its feature switch per page, and persists toggles through the parent actor. No tests skipped or assertions weakened. Final verify.sh quick could not launch either suite (PermissionError launching ps); after counts unknown. Git staging also blocked: .git/index.lock creation denied. All changes remain uncommitted on dev; no push or ship.

- Scratch/private-tab repair (code only, uncommitted): mark privacy before TabOpen observers; serialize Scratch closure, switch away first, close browsers before deleting workspace data, and suppress recursive last-tab removal. Keep-as-Space uses the supported tabIndex option, explicit destination/no routing, and waits for the replacement tab switch before removing private browsers; empty Scratch gets a normal replacement. Tests now settle initial pages/removal, flush session state before checking saved URLs, and require private process suffixes for HTTP(S), not privileged about: pages. Added concurrent-close and empty-conversion coverage; removed the suite skip. Supplied scratch-fail.txt was empty. node --check and whimsy/precheck.py pass; no build, browser tests, or commit run per user instruction.

- Remaining Wave 1 repair (code only, uncommitted on dev): Library Notes/Finder/Files DOM classes now load as window module scripts (Lit/customElements cannot run in a documentless system global); shared stores/services remain system modules. Jira tests now redirect the generated REST endpoint to the exact SJS fixture path; Push SJS uses persistent getState/setState instead of per-request globals and disables HTTP caching. Push probes use HEAD so validator checks do not download/count a second feed body. Quick-window reuse waits for delayed startup; tests wait before accessing gBrowser and use TestUtils.waitForCondition (also fixed URL-scheme test). Slash mode enters directly, avoiding Zen's animation-locked toggle. Cookie expiry now uses Gecko's milliseconds API. Developer Mode fixes the tabs-progress listener's (browser, progress) signature. Hardware decoding supports the redesigned Tabs & Browsing pane, registers its bool pref, and tests navigate to the active Settings layout. Inbox test obtains its tab from the browser callback; sidebar focus mode implements plain arrows/Enter/Delete rather than assuming Firefox binds them; menu-extra test explicitly disables the default-on feature before asserting removal and preserves native-service cleanup. No Zen files edited; no import/build/browser tests/commit run, as requested. Validation: node --check passed for all 24 changed JS/module/SJS files; python3 whimsy/precheck.py passed (26 changed files); git diff --check passed. New chrome module jar entries require import before the next build, left to the unrestricted runner.

- Wave 1 round 3 repairs (code only, uncommitted on dev): the URL-scheme log proves enabled typing passes; the disabled task triggered the fatal Google search. Its Enter probe now verifies pass-through before stopping search fallback. Scratch Invalid tab ID originates in UnifiedExtensions.updateAttention → OriginControls.getState → TabBase rejecting extensions without private permission, not dead tabs; guard that state lookup without exposing private tabs. Scratch's closure assertion now excludes Zen's non-user empty-tab sentinels (removeTabs explicitly excludes them). Quick-window readiness/current tracking now observe actual window closure, avoiding initial about:blank unload; keep quick windows unsynced and focus only after delayed startup. Cookie edits preserve SameSite/Secure/scheme/partition attributes and check validation results: the former default SameSite=None without Secure is rejected by Gecko. Hardware decoding explicitly writes its registered Preference on command. Screenshot-copy test creates/removes the real capture overlay needed by actor telemetry. Notes enable Firefox's canonical-URL/TabNotes machinery, wait for eligibility, and use ownerDocument.defaultView in UI handlers. Sidebar key handling captures at the window before built-in tab handling. Splits count actual closed panes rather than all window tabs, clean up additions on failure, settle initial layout, look up the selected group for swap, and fix the split-link actor's remaining ownerGlobal access. Tree tabs import the separately exported FOLDER_COLORS (the render exception also prevented pref cleanup), await branch recording and restored page loads. Snooze flushes before close and matches its archived URL; snooze/undo tests wait for restored URLs, and undo tests await SessionStore and explicitly focus chrome outside editable fields. Validation: node --check and python3 whimsy/precheck.py pass; no imports, builds, browser tests, commits, pushes, or ships run. Pref changes require the unrestricted runner's normal import/build step; runtime results remain unverified.

- Wave 1 round 4 repairs (code only, uncommitted on dev): screenshot-copy test uses Firefox's defined OverlayCopy telemetry event. Sidebar navigation follows Firefox's selected-tab DOM focus / ariaFocusedItem cursor model instead of assuming an unselected tab can receive keys; tests assert cursor movement, DOM key target, and selection before Enter. Undo tests focus the selected tab (the tab container is not focusable) and assert chrome focus before sending Cmd+Z. Split swap assertions wait for initial and swap CSS transitions, preserving movement and return-position checks. Window-close ignores internal empty-tab sentinels while retaining real/pinned/Essential/background tabs as blockers; tests use unsynced windows, await workspace initialization, explicitly close startup pages, count user tabs, and close the created page rather than a DOM sibling. Validation: node --check passed for all seven edited JS/module files; python3 whimsy/precheck.py passed. No Zen files edited, builds, browser tests, imports, or commits run; runtime fixes remain unverified under the requested sandbox restrictions. Existing prefs/whimsy/whimsy.yaml edit left intact.

- Undo/window-close root-cause repair (code only, uncommitted on dev): read both complete modules/tests, the prior reports and verify8 summary, and the relevant Firefox/Zen command, focus, tab removal, workspace, window-creation and test-helper implementations before editing. Undo's editable-field fixture closed its only live user tab, then tried focusing Zen's display:none empty sentinel; focus stayed in the URL bar, so the feature correctly preserved editor undo. Keep a visible anchor, verify actual DOM focus, and assert a real typed edit is undone before restoring the closed tab. Window close: Zen's shouldCloseWindow() forces normal unsynced windows closed regardless of browser.tabs.closeWindowWithLastTab; the Whimsy wrapper now honors that pref while enabled, retaining explicit removal options and popup policy. Empty-tab Cmd+W also respects remaining user-tab blockers. Tests exercise production sentinel selection (Zen disables selectEmptyTab in testing mode), isolate fixture removal with an explicit false close option, cover both feature-off Zen empty-window pref values and the explicit close-window setting, and use harness-owned timers so window closure cannot cancel the negative assertion. Removed both suite skips. Validation: node --check passed for all three edited JS/module files; python3 whimsy/precheck.py passed (5 changed files). No imports, builds, browser tests or commits run, and no Zen files edited.

- wave1/fun: Whimsy network/certificate error pages written (code-only). Extended the existing net-error actor for legacy and felt-privacy shadow layouts; original gradient deflated-balloon SVG, Whimsy label, localized game invitation, reduced-motion support. Scoped brand Fluent terms remove Firefox names even in certificate details and with the illustration switch off; tiny HTML/FTL patches keep native recovery/security controls and correct the inherited Mozilla-backing claim. No Arc shortcut/label conflict: this is requested Whimsy product branding. Browser mochitest covers DNS/offline/connection failure, real expired certificate, both layouts, switches off, repeated initialization, reduced motion and game navigation. Screenshot cases: 20-neterror-{felt,legacy}-{dnsNotFound,netOffline,certificate}. Precheck, node syntax checks and all three patch dry-runs pass; no engine writes, import, build, browser tests or screenshots run. Lead must run the new mochitest and inspect those screenshots. Zen GitHub issue/PR lookup unavailable (network connection failed).
- wave1/fun commit blocked by filesystem sandbox: git add could not create /Users/ethankeshishian/Repos/whimsy/.git/worktrees/fun/index.lock (Operation not permitted). Changes remain unstaged in the assigned worktree; no commit created. Requested subject: Error pages: brand network and certificate failures as Whimsy.
- Wave2 Mini Whimsy parity: destination button/tooltip now use Fluent `$space` (`Open in <Space name>`), follow workspace rename/switch, and inherit the destination window's rendered Zen gradient, grain and light/dark contrast without changing Mini's workspace/container. Arc size evidence: read-only inspection of installed `/Applications/Arc.app/Contents/MacOS/Arc` finds `LittleBrowserWindow_size`; `defaults read company.thebrowser.Browser LittleBrowserWindow_size` returns `{1260, 780}`. Added separate Mini size persistence (inner dimensions matching Gecko width/height features), retaining removal of shared XUL geometry persistence. Related upstream research: Zen discussions #5293/#4633, PR #13450 (closed; no existing Zen implementation to expose). Added name/rename/switch/theme, resize/reopen and corrupt-size browser coverage plus Mini screenshot case. Code-only checks: precheck, node --check on all three touched JS/MJS, git diff --check pass; browser/screenshot execution deferred to lead. No engine writes, import, build, verify or ship.

- wave2/mini merge resolution in merge2: retained dev delayed-startup readiness, actual-window-close tracking and TestUtils waits together with Mini own-Space floating, Cmd+O/Cmd+Shift+O, named Fluent destination, target theme and separate remembered size. Kept network-error and Mini screenshot tasks; repaired readiness/wait helpers in the auto-merged quick-window tests. Validation: node --check passed for all three files; conflict-marker scan and git diff --check passed. File edits only; no Git writes, build or browser tests.

- wave2/ext merge resolution in merge2 (file edits only): preserved all HEAD feature dispatch and settings blocks, added per-space extension startup inside initWindow, and retained the complete extension paneshown listener/Object.assign block. Reviewed every file in git diff HEAD; repaired auto-merged preferences template boundaries for Claude, Next Meeting and Extensions. Validation: node --check passed for all four merged JS/MJS files; preferences XHTML parsed with independent templates; conflict-marker scan and git diff --check passed. No CSS files changed. No Git writes, import, build or browser tests.
- wave2/hist written: space-aware history in the existing Library History tab (Whimsy subclass; no Zen/engine edits). Visit-ID/time/page-GUID sidecar stores space UUID and name at navigation; labels each row and adds All Spaces/space/Unknown space filtering before pagination. Reuses native History search, date/sort/source filters and row actions; Closed Tabs keeps Zen behavior. Feature: whimsy.feature.space-history (FEATURES detector + generated pref). Private windows/tabs and Scratch excluded; Places deletion/expiry/clear prune metadata. Arc flow: recall where a tab was by its space, then narrow History to that space; no new shortcut. PARITY LIMIT: PlacesVisit exposes no browsing-context identity; overlapping same-URL navigations in different spaces stay Unknown rather than guessing; older visits also Unknown. gh issue/PR lookup unavailable (network); scout found no matching issue. Static precheck/node syntax + extracted SQLite query checks pass. Lead must run browser_whimsy_space_history.js (real cross-space navigation, persistence, filtering, switches, privacy/Scratch, deletion/clear) and browser_whimsy_screens.js (history-spaces); no build/import/mach/verify/ship run, as required.
- wave2/hist commit BLOCKED by worktree sandbox: git add cannot create /Users/ethankeshishian/Repos/whimsy/.git/worktrees/hist/index.lock (Operation not permitted). Changes remain intact, uncommitted; lead must commit by path. Complete patch saved to /private/tmp/whimsy-space-history.patch.

- wave2/hist merge resolution in merge2 (file edits only): preserved HEAD CSS/screenshot tasks and appended complete history blocks at top level; retained history startup in initWindow, native History fallback and pref-observer cleanup. Ported Next Meeting and Space History Library sections to per-window content modules, wired imports/registration and jar entries, removed obsolete system section modules, consolidated moz.build into one sorted module list and restored its auto-merge-dropped macOS Calendar DIRS entry. Reviewed all auto-merged changes. Validation: node --check passed for merged/new JS/MJS and Library content modules; CSS braces and exact branch append preservation checked; packaging/references, conflict markers and git diff --check checked. No Git writes, import, build or browser tests.
- wave2/home: reviewed and finished homepage + Changelog WIP 6d08cf8. Trusted about:whimsy page, Home/Changelog keyboard tabs, Settings toggle, existing Firefox Arc importer, whimsy:// routes and update-notice link. Replaced NIGHT-LOG scraping with reviewed version-grouped notes plus published history; generator --check guards stale packaged data. Restored package.json, ZenLibrary.mjs and aboutDialog-xhtml.patch to their pre-WIP contents; Library/website/feedback changes are overlay declarations only. Kept the existing privacy-policy destination rather than mislabeling a repository as a policy. No new Arc shortcut or behavior override. Precheck passed with overlay applied locally and upstream-owned outputs then restored; node syntax, moz.build sorting and generator edge checks passed. Added mochitests (navigation, disabled fallback, Arc import, empty/malformed/long notes, text-only rendering, fetch failure) and two screenshot cases; browser tests/screenshots await the lead's integration build. Worktree commit metadata is outside the permitted write roots, so amending this branch is blocked; a clean replacement commit is provided in a temporary Git bundle. No engine writes, imports, builds, verify or ship commands.

- wave2/home merge resolution in merge2 (file edits only): combined game/year and Home/Changelog under the components.conf about:whimsy class, removed the superseded runtime registration, preserved legacy unknown-page fallback and trusted principals, and scoped the homepage-off fallback to Home/Changelog. Kept all four whimsy:// routes, network-error game links and both branches' complete screenshot tasks. Reviewed auto-merges; removed the duplicate moz.build module entry and kept game/year copyable. Added browser coverage for game/year with Home disabled. Validation: node --check passed for all eight changed JS/MJS files; CSS brace balance, XHTML/JSON/Python parsing, complete screenshot-block preservation, marker scan, changelog --check and git diff --check passed. Isolated module checks passed 12 route/fallback/channel/flags/principal cases and all four protocol routes. No Git writes, import, build or browser tests.

# vpnspace: per-space scope on Firefox's native VPN (wave2/vpnspace)
- Written: one native VPN toolbar control with a compact scope badge; the native panel retains its sign-in, large toggle, status, location picker and quota display. Added Whole browser / This space only radios. No Arc/Zen shortcut changes; Vivaldi's toolbar-to-connection-panel flow is the reference.
- Space scope saves the active space's default container ID at selection time; switching spaces/windows does not retarget it. Spaces without a container get a disabled choice and an Edit Space explanation. Shared containers are explicitly explained; tabs with other container IDs remain outside scope.
- Engine patch: IPPChannelFilter checks loadInfo.originAttributes.userContextId before site rules. Empty pref means all, malformed nonempty lists match nothing; both feature switches disable the extension. Original copied to /private/tmp/whimsy-vpnspace before editing; engine was never written.
- Checked: python3 whimsy/precheck.py, node --check on both modules, both touched browser tests and the patched scratch module; patch --dry-run -p1 -d engine; git diff --check. No build/import/verify/ship invoked.
- Lead must run browser_whimsy_vpnspace.js (scope selection, real channel filter calls, inclusion precedence, exclusions, private/container boundaries, feature switches, native panel controls) and browser_whimsy_screens.js (vpn-space-scope). Runtime/visual/service entitlement checks remain untested in code-only mode.
- Risks: protection follows containers rather than space UUIDs, including shared containers in other windows. Existing connections keep their route until reconnected. Native site exceptions/modes remain authoritative. Turning the extension off restores native browser-wide behavior; the saved restriction is retained for re-enabling.
- Reference: https://help.vivaldi.com/desktop/privacy/proton-vpn-for-vivaldi/ and Zen container-routing issue https://github.com/zen-browser/desktop/issues/14761 (closed; reinforces testing channel attributes rather than assuming space membership).
- Commit blocked by filesystem sandbox: git add cannot create /Users/ethankeshishian/Repos/whimsy/.git/worktrees/vpnspace/index.lock (Operation not permitted). All feature changes remain uncommitted in this worktree; no main-checkout files were edited.
- Follow-up: This space now adds/removes its container without replacing other selected spaces; All spaces clears the list. Removing the final space stores `none` (no channels match), avoiding accidental browser-wide protection. Popover names the covered spaces; toolbar state follows the active workspace container, not the selected tab. Tests cover two spaces together, removing one while retaining the other, last removal, and coverage names. Precheck and touched JS syntax checks pass; runtime tests remain for the wave lead under code-only rules.
- Follow-up validation: existing multi-space behavior retained; UI parsing now rejects nondecimal tokens just like the channel filter, preventing false active/coverage indicators. Expanded browser_whimsy_vpnspace.js to click the popover controls across two spaces, verify names and active/inactive buttons after removing one, restore All spaces, and check actual channel routing through two-space/one-space/no-space transitions. Precheck, node --check on both touched JS modules, and git diff --check pass. No engine writes, builds, import, verify, ship, or commit; changes left uncommitted per user instruction. Lead still needs to run browser_whimsy_vpnspace.js and the VPN screenshot case.
- wave3/glance (code only; reviewed the Codex WIP b7a073c, soft-reset and split per feature): Glance size fec0e4a (Compact/Standard/Wide; overlay hotfixes make Zen's arc + final width read the size, replacing the WIP's post-animation CSS override that jumped). Split new tab 870de65 (Cmd+T in a split → pick loads in the focused pane, Arc; Zen's kept as a Settings box). Split layouts f8c2e5e (Arc's Add Left/Right/Top/Bottom Split + Change Orientation; WIP's non-Arc "main pane" presets and duplicate layout menu dropped). Split restore d40c172 (zen#12403 hotfix: restored tree rebuilt when it lost a pane; legacy-split early return; WIP's copy-split-to-new-window command dropped, not Arc). Pin Glance deferred: Arc ties Peek to its tab (Zen already restores it on return); keeping it over other tabs meant overriding Zen's private Glance state machine, too risky unbuilt. No engine writes, import, build, verify or ship.
- wave3/cmdbar (code only, reviewed and reworked the Codex WIP e3e3c31): recent tabs in the empty command bar and offline bangs, one commit each. Fixed WIP bugs that would have broken the URL bar at runtime: nonexistent `UrlbarProvidersManager` import (it's `ProvidersManager.getInstanceForSap("urlbar")`), synchronous `isActive` (the manager calls `.then` on it), a heuristic recent-tab row that would hijack Enter on a focused page URL, bang results landing in the HEURISTIC_FALLBACK group with a console error, inits outside `run()`, and a hand comment in generated features.yaml. Settings bang editor now names the bad line. Tests: browser_whimsy_recent_tabs.js, browser_whimsy_bangs.js, screenshots command-recent-tabs, command-bang, settings-bangs. No engine writes/import/build/verify/ship.
- wave3/tree (code only; reviewed and split the Codex WIP): 63e36b6 Cmd+1-9 skip hidden spaces (wraps shortcutSwitchTo; next/prev cycling still includes hidden spaces). 5ab0bee tree tabs collapse/expand + drag-to-reparent by drop offset, default ON (fixed WIP drop timing: microtask ran before the native drop; now setTimeout). e433f12 cheat sheet reads all keysets, grouped Whimsy/Zen/Firefox menus/Other (replaced WIP flat alphabetical list; resolves Fluent-only headings). Lead: run browser_whimsy_space_shortcuts.js, browser_whimsy_tree_collapse.js, browser_whimsy_tree_tabs.js, browser_whimsy_cheatsheet*.js, shots 24-*/25-*; hand-test native tab drag left/right; tree default ON may affect other tests that close parent tabs (branch now archives).
- wave3/hover: reviewed the Codex WIP and split it. Hover cards: Firefox's tab hover preview on by default (PREF_OVERRIDES) + Settings checkbox; History hover card via a .whimsyVisit row hook (replaced index guessing). People cards: GitHub/LinkedIn/X via the tab container's session, 600 ms dwell, cache + 10 s/20 h⁻¹ limits, handle-only fallback without a request; Contacts deferred (native). whimsy:// from other apps: scheme folded into whimsy-Info-plist-in.patch (dropped the duplicate patch), command-line handler routes pages/open/new-tab/space, waits for the first window on cold start. Quick Look: Library Downloads via a .whimsyDownload hook, Space or row menu, Space toggles; native QLPreviewPanel deferred (C++). Code only; no build or tests run.

- Merge 3 split-restore repair (2026-10-30): traced the unchanged shortcuts/restore pair (38 passed, 1 failed) to a real Zen window-sync bug, not leaked spaces or prefs. Replacing a synced window's SessionStore state closes its cloned tabs/groups; queued sync events then close/unsplit the source. The standalone assertion could run before those events. Overlay hotfix tracks SSWindowStateBusy/Ready per window and drops restore events before enqueueing. Regression uses a post-restore tab create/close round trip to drain the queue and verify normal sync resumes, then checks source connectivity, split membership and widths; malformed-layout restore also preserves the source. Precheck, syntax, overlay check and build faster passed. Final logs: .surfer/verify/m3fix-pair.log = 41 passed/0 failed; whimsy.log = 2505/0; whimsy-native.log = 1/0. Existing skip count (1) and todos (228; native 2) unchanged; zero retries. No shipping/publishing/pushing or updater changes.

- W34 lane: merged wave3/icons; preserved the custom bangs no-default fix, checked JS junctions, syntax, sorted moz.build, Fluent/TOML uniqueness, overlay and precheck.

- W34 lane: merged wave3/speed; preserved both branch intents at junctions; checked touched JS syntax, sorted moz.build, Fluent/TOML uniqueness, overlay and precheck.

- W34 lane: merged wave3/glass; preserved both branch intents at junctions; checked touched JS syntax, sorted moz.build, Fluent/TOML uniqueness, overlay and precheck.

- W34 lane: merged wave3/fixautoconsent; preserved both branch intents at junctions; checked touched JS syntax, sorted moz.build, Fluent/TOML uniqueness, overlay and precheck.

- W34 lane: merged wave3/aliases; preserved both branch intents at junctions; checked touched JS syntax, sorted moz.build, Fluent/TOML uniqueness, overlay and precheck.

- W34 lane: merged wave3/handoff; preserved both branch intents at junctions; checked touched JS syntax, sorted moz.build, Fluent/TOML uniqueness, overlay and precheck.

- W34 lane: merged wave3/castplay; preserved both branch intents at junctions; checked touched JS syntax, sorted moz.build, Fluent/TOML uniqueness, overlay and precheck.

- W34 lane: merged wave3/zentests; preserved both branch intents at junctions; checked touched JS syntax, sorted moz.build, Fluent/TOML uniqueness, overlay and precheck.

- W34 lane: merged wave3/ai; preserved both branch intents at junctions; checked touched JS syntax, sorted moz.build, Fluent/TOML uniqueness, overlay and precheck.

- wave4/history written (code only): History now snapshots matching open browsers synchronously at a new Places visit and captures SSTabRestored; inherited window workspace remains the fallback for tabs without an explicit workspace. Fixed destructive candidate consumption (one visit previously removed every matching navigation snapshot). Older visits lack recoverable space metadata and now have no label. Truly ambiguous simultaneous same-URL visits across spaces still remain unlabeled rather than guessed. Search now uses native Places AUTOCOMPLETE_MATCH instead of a literal substring, preserving word-order/title/URL matching; sidecar searches no longer also launch the native search pipeline. Removed the header select and its CSS; Where was the tab? is an exclusive group rendered by Zen's existing date/sort filter chips. Arc wording was searched on the web and checked in whimsy-handoff/arc-ref/labels-and-shortcuts.md: neither verified this exact label, so retained the user's requested wording without claiming verification. Existing Zen Library filtering/search was reused; no replacement UI or shortcut. Mochitests expanded for window-space fallback, restored/open-tab visit recording, repeated snapshot consumption, real search input/clearing/empty results, unknown row labels and shared filter chips; history-spaces screenshot now opens the filter panel. Static precheck, all four touched JS/MJS node syntax checks and git diff --check pass. Lead must run browser_whimsy_space_history.js and history-spaces screenshot. No builds, mach, import, verify, app control or engine/main-checkout file writes. Pre-existing untracked node_modules left untouched.
- wave4/history commit blocked: git add and git commit cannot create /Users/ethankeshishian/Repos/whimsy/.git/worktrees/w4history/index.lock (Operation not permitted). Changes remain uncommitted on wave4/history; no commit hash. Complete patch: /private/tmp/whimsy-wave4-history.patch. Suggested subject: Space-aware history: preserve visit spaces and restore Library filters.

- W34 lane: merged wave4/history; preserved both branch intents at junctions; checked touched JS syntax, sorted moz.build, Fluent/TOML uniqueness, overlay and precheck.

- wave4/meeting: redesigned Next meeting after wave2 feedback (code only). Removed the Meetings Library section, its DOM module, jar entry and obsolete page CSS. Calendar connections now use native Settings moz-card/moz-fieldset/moz-checkbox controls in Look and Feel: Apple connect/disconnect and permission recovery, multiple Google secret iCal accounts with add/remove/error states and masked address entry. EventKit/iCal readers are retained. The sidebar card reuses Zen Library text/button classes, toolbar colors, pill backgrounds and radii, with visible dismiss, reduced-motion entrance and the existing 15-min-before/10-min-after window. Added a dynamic localized command-bar “Join <meeting>” using the same window, independent of the card toggle. Feature re-enable now immediately notifies cached UI. Arc-vs-Zen call: retain the one-click meeting-chip flow using Zen's visuals, with account setup in Settings rather than an extra Library destination; no shortcut changes. Existing-code/scout review found no upstream calendar UI to expose; gh issue/PR searches failed because api.github.com was unreachable. Mochitest additions cover Settings account controls/permission denial/errors/empty states/switches, no Library tab, timing boundaries, command label/join/availability, dismissal successor, untitled events and hidden Join. Screenshot cases: wave4-meeting-card-light/dark in browser_whimsy_screens.js. Validation: whimsy/precheck.py, node --check for all six touched JS/MJS files and git diff --check pass. No engine edits, import, build, mach, verify, browser tests, screenshots, recordings or app control run. Lead must run browser_whimsy_next_meeting.js and inspect the two card screenshots after merging.
- wave4/meeting commit blocked: git add could not create /Users/ethankeshishian/Repos/whimsy/.git/worktrees/w4meeting/index.lock (Operation not permitted). No commit created; changes remain unstaged on wave4/meeting. Full patch saved to /private/tmp/whimsy-wave4-meeting.patch. Requested subject: Meetings: move calendar setup to Settings and simplify joining. Pre-existing untracked node_modules was left untouched.


- W34 lane: merged wave4/meeting; preserved both branch intents at junctions; checked touched JS syntax, sorted moz.build, Fluent/TOML uniqueness, overlay and precheck.

- wave4/seasonal (code only): replaced the seasonal top border and leaves/snow/blossom layer entirely with seasonal gradients on the existing tab loading indicator and Zen pill/Whimsy progress line. Kept whimsy.feature.seasonal-themes and whimsy.seasons.enabled; Settings now says “Seasonal loading colors”. Local dates: autumn Sep 22–Nov 30 amber→rust, winter Dec 1–Feb 28 (including leap day) icy blue→white, spring Mar 1–May 31 pink→green, summer Jun 1–Sep 21 yellow→coral. Native loading.svg supplies tab motion/static reduced-motion artwork; reduced motion disables pill/line pulse, creep and transitions. Focus/navigation refresh date changes without polling; disabling either switch restores native accent styling. Reuses Zen/Firefox loading surfaces; no Arc behavior/shortcut conflict or new address-bar widget (none present). Zen issue lookup failed to connect to api.github.com. Mochitests cover boundaries/leap day, rollover, both live switches, all gradients on real busy tabs, line/pill, both motion preferences, accent restoration, load completion, border/overlay removal and Settings; four seasonal screenshot cases added for the lead. Static precheck, touched JS/module node syntax and diff whitespace checks pass. No engine writes, imports, builds, mach, browser tests, screen recordings or app control performed. Lead: run browser_whimsy_seasonal_themes.js, browser_whimsy_loading_line.js and seasonal-loading-* screenshot cases.
- Commit blocked: git add / git commit cannot create /Users/ethankeshishian/Repos/whimsy/.git/worktrees/w4seasonal/index.lock (Operation not permitted). Changes remain unstaged on wave4/seasonal; pre-existing untracked node_modules was left alone. Patch saved at /private/tmp/whimsy-wave4-seasonal.patch. Intended commit: Seasonal themes: tint loading indicators with seasonal gradients.

- W34 lane: merged wave4/seasonal; preserved both branch intents at junctions; checked touched JS syntax, sorted moz.build, Fluent/TOML uniqueness, overlay and precheck.

- wave4/ext (code only): shortened the extension Settings subtitle to “Each space can have its own extensions.” Confirmed reachability holes in 62f3f9f: only the unified gear popup was hooked (no toolbar/overflow context menus or about:addons); the old test injected the menu and set a singleton pending ID itself, bypassing real wiring. Menu entries now attach at popup time through capture, resolve descendant trigger IDs and keep the target per menu. about:addons extension-card gears open a space checklist, allowing recovery even when hidden in every space. Hooks install before visibility wrappers, with idempotent window startup. No added isolation and no Arc/profile equivalence claimed; existing container restrictions stay as-is. Exact original unified-gear absence remains unconfirmed without runtime reproduction; lead must run the actual gear tests before calling that report closed.
- Tests expanded: browser_whimsy_space_extensions.js opens real panel/toolbar menus, changes a space choice, restores an everywhere-hidden extension from about:addons, checks the feature switch and plain Settings subtitle. browser_whimsy_screens.js adds Settings and Add-ons picker cases. Precheck, all three touched JS/MJS syntax checks and diff whitespace pass; no engine writes/import/mach/build/verify/recording/app automation.
- Isolation decision note: docs/whimsy/ext-isolation.md (250 words), covering separate profiles vs containers and three options/costs. Sandbox denied writing the requested ~/Repos/whimsy-handoff/w4/ext-isolation.md; lead must copy the committed note there. Zen reference reviewed: desktop#2219 (per-workspace extensions); no upstream implementation found. True single-window profile isolation remains deferred pending user choice.
- Commit blocked: git add cannot create /Users/ethankeshishian/Repos/whimsy/.git/worktrees/w4ext/index.lock (Operation not permitted). Changes remain uncommitted on wave4/ext; pre-existing untracked node_modules is untouched. Complete patch (including the new isolation note) saved to /private/tmp/w4ext.patch for the lead to apply/commit by path.

- W34 lane: merged wave4/ext; preserved both branch intents at junctions; checked touched JS syntax, sorted moz.build, Fluent/TOML uniqueness, overlay and precheck.

- wave4/claude written: replaced token-bearing Claude HTTP commands/config with a shell-quoted stdio bridge path. Profile bridge/directory are 0700; token and endpoint files are 0600, atomically replaced. Legacy prefs tokens are retired and cleared; New Token rewrites the private file without changing the command/config. Stock macOS sh/curl reads credentials per request using a private header file (no token in process arguments), bypasses proxies, preserves Mcp-Session-Id, suppresses empty 202 responses, and cleans temporary files. Existing Origin checks, loopback bind, scope, permissions, Stop and AI kill switch remain. No Arc/Zen behavior conflict; this repairs Whimsy's existing connection flow. Zen issue lookup failed (network unavailable).
- Coverage: expanded browser_whimsy_claude_space.js for secret-free connection info/config, legacy token retirement, exact file modes, real executable initialize/tools/list with session reuse and notification 202, live token rotation/rejection, and Settings success/failure handling. Lead must run this mochitest on macOS. Validation: precheck, node --check on all three touched JS/MJS, git diff --check, generated /bin/sh syntax, quoted paths with spaces/apostrophes and malformed-token fail-closed checks pass. Standalone HTTP round-trip could not start: sandbox denies loopback socket bind (PermissionError). No builds, mach, import, verify, app control or screen recording run; browser execution remains unverified.
- Commit blocked: git add cannot create /Users/ethankeshishian/Repos/whimsy/.git/worktrees/w4claude/index.lock (Operation not permitted). Changes remain uncommitted on wave4/claude; pre-existing untracked node_modules is untouched. Patch saved to /private/tmp/whimsy-wave4-claude.patch. Intended commit: Claude: keep connection credentials in a private runtime bridge. Original flow: paste one safe Terminal command to connect Claude to the user's scoped browser tabs, without copying a secret into history/config.

- W34 lane: merged wave4/claude; preserved both branch intents at junctions; checked touched JS syntax, sorted moz.build, Fluent/TOML uniqueness, overlay and precheck.

- wave4/polish (code only): investigated dev.228 inactive-window colors before changing code. Preserved intentional Zen behavior: prefs/zen/view.yaml defaults zen.view.grey-out-inactive-windows=true; src/zen/common/styles/zen-browser-ui.css uses InactiveCaption on :-moz-window-inactive. Acrylic sidebar/omnibox also intentionally drop their active-window transparency rules. Whimsy seasonal themes only add dated accents/flourishes; transparency is preference-driven; Mini theme mirroring (00bf148) only affects Mini and does not repaint the source window; space themes update on workspace changes. Upstream references: Zen discussion #7928 and issue #7657. No theme override added.
- wave4/polish: Library glyphs for Notes (page), Files/Finder folders (folder), Captures (screenshot), Archive (restore arrow), and optional Meetings (clock). All five chrome paths verified against source SVGs and Zen jar.inc.mn. Fixed unselected fill-only glyphs disappearing under Zen’s transparent-fill sprite rule; disabled 36-frame animation for single-frame glyphs. Added browser_whimsy_library_icons.js (all registered tabs, packaged SVGs, selected/unselected states, feature-off removal) and batch4-library-rail-icons screenshot. Meetings is never imported or required by the new test. Precheck, node syntax and diff whitespace checks pass; no builds/import/mach/verify. Lead must run the browser test and inspect the screenshot.
- wave4/polish scout: docs/whimsy/scout/w4-picks-exist.md (170 words). Follower splits already exist in Whimsy; Firefox has current-page QR; page-content Markdown not found upstream; inherited Firefox tab notes differ from Whimsy’s Library notes and retired Arc Notes; live web blocks were Arc Easels. Sandbox denied writing ~/Repos/whimsy-handoff/w4/picks-exist.md, so the scout is committed here for the lead to copy. Pre-existing untracked node_modules left untouched.
- wave4/polish commit delivery: sandbox denied creating /Users/ethankeshishian/Repos/whimsy/.git/worktrees/w4polish/index.lock, so the actual branch cannot be committed here. An isolated temporary Git repository holds the same parent and a wave4/polish commit; /tmp/whimsy-w4polish.bundle and /tmp/whimsy-w4polish.patch deliver it for the lead to import. Working files remain ready to stage; main checkout and engine were not modified.

- W34 lane: merged wave4/polish; preserved both branch intents at junctions; checked touched JS syntax, sorted moz.build, Fluent/TOML uniqueness, overlay and precheck.

- W34 lane: merged wave4/mini; preserved both branch intents at junctions; checked touched JS syntax, sorted moz.build, Fluent/TOML uniqueness, overlay and precheck.

- W34 lane: merged wave4/home; preserved both branch intents at junctions; checked touched JS syntax, sorted moz.build, Fluent/TOML uniqueness, overlay and precheck.

- W34 lane: merged wave4/fun; preserved both branch intents at junctions; checked touched JS syntax, sorted moz.build, Fluent/TOML uniqueness, overlay and precheck.

- W34 resume — AI review: restricted hidden readers to PageExtractor's sandbox capabilities; separated preview caches and watches by container; excluded private tabs from Tidy metadata; stopped rearrangement and removed headers when Tidy/AI is disabled. Added regression coverage for all five w3ai findings and a hostile hidden-reader fixture. Full merged build previously passed; fresh browser verification cannot launch plugin-container (macOS sandbox_extension_issue_file_to_process: Operation not permitted), so no browser test pass is claimed. Static syntax/precheck passed.
- W34 resume — Import: treat patches sharing targets as connected groups and restore every tracked target in each group before surfer replays it. This prevents native_macos_popovers_fix.patch/nsCocoaWindow-h.patch reverse-check collisions from leaving partially restored files. Temporary-Git regression passes; two consecutive npm run import executions with Node 22 both exit 0 (w34-import-1.log, w34-import-2.log). Node 26 is incompatible with async-icns's recursive rmdir; used the already-installed Node 22 without changing dependencies.
- W34 resume — Hover cards: removed Whimsy's duplicate tab-preview checkbox; Firefox's browser.tabs.hoverPreview.enabled remains the sole tab-card switch. Kept History and People options. Added Settings regression coverage; browser execution remains blocked by the macOS process-launch failure noted above.
- W34 resume — Extensions review: preserve the toggled space's keyboard focus when rebuilding the about:addons picker; assert focus in the recovery flow. Limited mutation-driven rescans to inserted cards/options/panels instead of text/icon/picker updates. Syntax/precheck pass; browser execution blocked as above.
- W34 resume — Home review: bound automatic sky, balloon, string, sparkle and cloud animation to at most 4.5 seconds including delays. Click animation remains available. Added finite-duration and reduced-motion assertions. Syntax/precheck pass; visual/browser verification blocked as above.
- W34 resume — Seasonal review: restrict the static gradient-mask throbber replacement to reduced-motion mode, retaining Firefox's animated sprite under normal motion. Added assertions for the normal-motion sprite and spin, alongside existing reduced-motion checks. Syntax/precheck pass; browser execution blocked as above.
- W34 resume — Offline game review: resolve balloon clicks through the composed event path so felt-privacy shadow DOM works; exercise actual taps in both layouts. Reduced motion freezes clouds and star twinkle and suppresses friend, party-balloon and shooting-star objects while gameplay continues; added deterministic frame coverage. Syntax/precheck pass; browser execution blocked as above.
- W34 resume — Year review: immediately mark inactive slides inert and aria-hidden, move focus out of outgoing actions, and clear outgoing paint after the incoming wipe. Added coverage for leaving the finale and preventing invisible Copy focus. Syntax/precheck pass; browser execution blocked as above.
- W34 resume — History review: restore the explicit Unknown space filter and route it to the existing unattributed-visit query; add a filter-presence regression assertion. Syntax/precheck pass; browser execution blocked as above.
- W34 resume — Mini review/Arc measurements: make XUL controls tabbable and test Tab traversal/keyboard activation; require the screenshot command bar to open with visible nonzero bounds. Applied little-arc.md's 48pt bar, 1260x780 measured size (clamped to the screen), pointer-centered placement when available, 16px chrome radius, navy/plum tint independent of Space theme, flush page edge, centered host, profile pill, real Firefox extension control, Cmd+O hint and 309ms spring zoom with reduced-motion support. Uses macOS's native outer window shadow; exact recorded shadow kernel/native outer corner shape still needs visual comparison. Browser launch restrictions prevent screenshots and runtime measurement, so Arc parity is not certified. Incremental build and precheck pass.
- W34 resume — Final validation: two consecutive imports and mach build faster exited 0; import regression 1 passed/0 failed/0 skipped; all changed JS/MJS parse; overlay check 0 problems; precheck and packaged icon paths pass. Full verify attempted twice: Whimsy, native, Zen tabs and Zen UI all fail before tests because sandbox_extension_issue_file_to_process cannot issue plugin-container extensions (Operation not permitted). Zero browser tests executed; no valid assertion counts or screenshots. No new skip directives; fully green/runtime visual verification remains unresolved. Report written to ~/Repos/whimsy-handoff/lane-w34.md. Never shipped, published, pushed, installed or touched updater state.
- Crash lane: macOS's native crash report identifies CheckForBrokenChromeURL during lazy ES-module loading (SIGSEGV). Startup AI section restoration imported the removed resource:///modules/sessionstore/SessionStore.sys.mjs; Meetings imported the removed Localization.sys.mjs. Use this engine's moz-src SessionStore URL (including the Zen parity test) and built-in Localization global. Added a real SessionStore section save/restore/removal regression. Import, faster build, syntax/precheck pass; the formerly crashing home test now runs: 140 passed / 0 failed / 2 todo. LLDB launch stalled in debugserver task_for_pid; native crash reports supplied the stack. Full quick verification follows.
- Crash follow-up, Gecko DOM compatibility: replaced every remaining ownerGlobal access in the merged AI preview/title, alias positioning/menu, and Playlist link code with ownerDocument.defaultView; Node.webidl exposes documentGlobal rather than ownerGlobal in this engine. Enabled the aliases actor for web processes under Gecko's safeForUntrustedWebProcess enforcement. Targeted AI page/titles and email-alias tests now pass; no assertions weakened or skips added.
- Crash follow-up, AI: stop the watch timer synchronously when the last watch is removed, before awaiting persistence; create the regression's account-two tab through BrowserTestUtils.addTab (openNewForegroundTab ignores userContextId); load Settings through a browserLoaded-aware helper. The hostile hidden-reader fixture now catches Gecko's expected InvalidAccessError on blocked window.open and still attempts forms/downloads, with synchronous rendering markers. Targeted AI pages, watches, provider Settings, and tab tests all pass, including the new real SessionStore regression.
- Crash follow-up, Game: handle audio.resume's asynchronous rejection when closing a game with a pending autoplay request. The offline-game recovery assertion now finds the native retry control inside the felt-privacy shadow root as well as the legacy document. Targeted game and net-error suites pass, including actual balloon taps, keyboard startup, feature-off, and reduced-motion coverage.

- Wave 8 misc batch (code-only on wave8/misc): All 7 tickets completed and committed.
  - W8-16 (893e0872): Glance keeps Zen Option-click trigger over Arc Shift-click.
  - W8-31 (45739311): Auto PiP pops playing video out to floating window instead of only sidebar; min-video-secs: 0.
  - W8-32 (a05d2613): Apple Intelligence helper build failure explains exact reason (e.g. tools outdated or developer directory invalid) and remediation in UI.
  - W8-33 (22a18e72): Claude MCP registration specifies user scope (`claude mcp add -s user`) to avoid interactive CLI prompt.
  - W8-39 (a6e1a62e): Removed inert Browser theme section from Look and Feel (lightweight themes have no effect in Zen chrome).
  - W8-41 (0234fde5): Set Up VPN enables master pref, initiates connection if ready, opens native IP Protection panel, or presents sign-in guidance.
  - W8-49 (06f4704d): Partitioned Notes and per-site user agent strictly per profile and preserved private browsing isolation.
- Wave 9 Lens features (wave9/lens):
  - W9-05 (Zap undo granularity): fcc46c9. Added granular element undo/restore and restore-all on a site. Site panel actions menu now displays a "Zapped Elements (N)" submenu listing every selector with individual one-click restoration, plus a "Restore All Zapped Elements" item and registered command `cmd_whimsyZapRestoreAll`. Restores push to WhimsyUndo for full undo/redo. Extended browser_whimsy_zap.js.
  - W9-03 (Form protection): 637a2b5. Added form protection overlay module (WhimsyFormProtection, WhimsyFormProtectionChild) and Settings toggle. Tabs with half-filled forms or SessionStore cached form data are exempt from Whimsy's idle auto-archive sweep and display a subtle amber warning dot indicator. Registered `cmd_whimsyProtectForm` command. Added browser_whimsy_form_protection.js mochitest.
  - W9-08 (Checks: link tracking stripping & mini player skip controls): Confirmed link tracking stripping on navigation and Copy Link is fully enabled (privacy.query_stripping.enabled, privacy.query_stripping.enabled.pbmode, privacy.query_stripping.strip_on_share.enabled, strict list via RemoteSettings and StripOnShare.json). Mini player skip controls: Firefox PiP has seek buttons but delta is hardcoded to ±5s (SEEK_TIME_SECS=5 in engine PictureInPictureChild.sys.mjs) and sidebar mini player is deferred (tier M); ticketed missing ±10s seek pref/engine patch.
  - W9-04/06/07 skipped per user instruction (require design input).

- Wave 9 smart address bar buttons (code-only on wave9/smart):
  - W9-06: Contextual smart buttons beside address bar (Reader, Translate, media PiP/playback, and Downloads in progress). Reuses existing Firefox/Zen elements without duplicates: `#reader-mode-button`, `#translations-button`, `#picture-in-picture-button`, `#downloads-button`, and `#page-action-buttons` pill. Registers commands in `WhimsyCommands` with assignable shortcuts (`cmd_whimsyToggleReader`, `cmd_whimsyTranslatePage`, `cmd_whimsyToggleMedia`, `cmd_whimsyDownloads`). Added mochitest `browser_whimsy_smart_buttons.js`.
  - W9-07 verified: 'Change icon' already lets users pick a symbol icon for an Essential via `#context_zen-edit-tab-icon` (`src/zen/tabs/ZenPinnedTabManager.mjs:668-699`), which invokes `gZenEmojiPicker.open(..., { emojiAsSVG: true })` (`src/zen/common/emojis/ZenEmojiPicker.mjs:8-31`), offering Zen's 62 SVG vector icons or emojis. No build required.
  - Review fixes (R-D4-H3, R-D4-M8, R-D4-M9, R-D5-N5, R-D5-M8, security-full-2):
    - R-D4-H3: Never hide Firefox's Downloads button when feature is off (leave hidden alone and remove root attribute); never overwrite user's PiP-in-urlbar or download-autohide prefs; never move the button (placement left to toolbar customization). Respect user's autohide pref (never hide downloads button if browser.download.autohideButton is false).
    - R-D4-M8: Deleted duplicate Reader and Downloads commands (`cmd_whimsyToggleReader`, `cmd_whimsyDownloads`), retaining Firefox's native commands. Split media into separate Picture-in-Picture (`cmd_whimsyPictureInPicture`) and Play or Pause Media (`cmd_whimsyPlayPauseMedia`) commands, each with icons and `isAvailable` checks. Added translation support `isAvailable` check and icon to Translate Page (`cmd_whimsyTranslatePage`).
    - R-D4-M9: Dropped audio playback hijacking of the Picture-in-Picture urlbar button.
    - R-D5-N5: Plain language in Settings label ("Show Reader View, Translate, media and download buttons in the address bar when they apply").
    - R-D5-M8: Added `insertNavigationGroup` and `insertSearchDeckGroup` to `insertAllForSearch` in `whimsy-settings.js` so Settings search finds Smart buttons, navigation switches, and search deck.
    - Security-full-2: Scoped download listener to `lazy.Downloads.PUBLIC` in normal windows and `lazy.Downloads.ALL` in private windows to prevent private downloads from exposing activity in normal windows.
    - Tests: Updated `browser_whimsy_smart_buttons.js` to cover H3/M8/M9/security fixes.


- wave9/inspect (W9-01 follow-up): Font Inspector popover adds "Search for This Font" button and cmd_whimsySearchFont command (assignable shortcut) opening a search tab next to current one using default (or private) search engine. Moved all hard-coded user-visible strings in WhimsyInspector*.sys.mjs into whimsy.ftl. Values remain individually copyable. Extended browser_whimsy_font_inspector.js.
- wave9/inspect (Review fixes): Fixed design review findings H1, M1, M2, M3, L2, L7, and L6/L3 renames. Font Inspector copy-hint messages use .title only so Fluent translation doesn't wipe popover children; card and rows use <button> with .whimsy-sheet-item and focus rings for arrow navigation and keyboard copying; onGapMeasured shows whimsy-element-gap-toast and refreshes toast text on repeated copies; Element Info renamed to prevent clash with DevTools 'Inspect', contrast ratio truncated to 2 decimals floor, overlay Esc hint pill added, box-model and color chip labels added, tag in header with selector tooltip; settings switches added to Tab Management on-demand list; 11px minimum typography, sentence case, no tracking. Extended browser_whimsy_font_inspector.js and browser_whimsy_element_inspector.js.

- Wave 10 code-only fixes (wave10/agy2):
  - W10-46 (e7efd30f): Link lasso: open lassoed links as loaded tabs rather than unloaded. Removed `createLazyBrowser: true`, `lazyTabTitle`, and `noInitialLabel` in `openTabs` and `createFolder` in `WhimsyLinkLasso.sys.mjs`. Preserved immediate tab titles via `gBrowser.setInitialTabTitle(tab, link.title)`. Updated `browser_whimsy_link_lasso.js` assertions to verify `tab.linkedPanel` exists immediately.
  - W10-37 (397666c0): Command bar: show engine favicons on search results (e.g. YouTube). In `WhimsyCommandBar.sys.mjs`, hooked `controller.receiveResults` via `initResultsHook` to attach search engine favicons (`attachSearchFavicons`) to search results (`RESULT_TYPE.SEARCH`, `RESULT_TYPE.KEYWORD`, tab-to-search, search suggestions, and domain URL results) replacing generic search glass icons. Integrated built-in high-quality tippytop favicons for YouTube, Google, DuckDuckGo, Wikipedia, Bing, Reddit, etc., with dynamic engine resolution via `lazy.SearchService`. Added pref `whimsy.feature.command-bar-search-favicons`. Extended `browser_whimsy_command_bar_dedup.js`.

- Wave 11 features:
  - W11-16: Fast trackpad swiping skips hidden spaces and never wraps. Unified all relative space stepping into one shared helper in `WhimsySpaceSwitchQueue.sys.mjs` (`stepRelative`), called by `changeWorkspaceShortcut` (Next/Previous commands, trackpad swipe gestures, mid-flight swipe bursts, sidebar wheel scroll, mouse forward/back) and the space switcher's arrows (`#zen-workspaces-button` keydown). Steps across visible spaces only (`!space.whimsyHidden`). Enforces W10-03 edge rule on all paths: left stops at first space, right past last space opens New Space when settled or stops at last in a burst, never wraps. Wrapped `ZenSpaceAddSwipe.prototype.readySwipeAddSpace` to count visible spaces. Extended `browser_whimsy_space_edges.js` with fast bursts of synthetic swipe events and hidden space in middle, plus switcher arrow tests.


- 2026-11-06 Library Spaces idle rebuild fix: added and applied three targeted overlay hotfixes to ignore copy-backed group event detail, scope real pinned-section events to the enclosing workspace id, and correct the isLibraryCopy comment. Added browser_whimsy_library_spaces_idle.js and registered it in browser.toml: three pinned tabs, collapsed and expanded cases, one-second settling and two-second childList observation asserting zero rebuilds. node --check passed for all three touched JS/MJS files; git diff --check passed. Browser regression unrun per code-only instructions; no mach/npm/verify, engine writes, commits, stash or push.

- 2026-11-06 upload badge dialog fixture: replaced the blocked top-level data: URL in test_upload_badge_under_tab_dialog with the existing HTTPS PAGE fixture; inject the original title/body and dimensions into the loaded dialog and await resizeDialog. Badge occlusion/restoration assertions and real actor/chrome hit-tests remain intact. Required PATH precheck passed (135 changed files); node --check passed. No mochitests/build/import/verify run. Left with the existing uncommitted wave changes; did not commit pre-existing work.

- 2026-11-06 upload badge dialog CSP correction: use chrome://global/content/aboutAbout.html, a packaged standalone HTML page with no required dialog arguments, because the tab-dialog frame-src policy rejects the HTTPS fixture too. Keep PAGE for the underlying upload page, preserve _dialogReady, 80vw/70vh sizing, awaited resizeDialog, and both badge hide/restore assertions; leave the chrome page's content and styles intact. Required PATH precheck passed (138 changed files); node --check and scoped git diff --check passed. No mochitests/build/import/verify run. Changes remain uncommitted because the test and log already contain uncommitted wave work.

- 2026-11-06 finalverify26 Mini archive Settings fix: registered whimsyMiniArchiveAfter in WhimsySettingsCommands.SETTINGS with its string pref, auto-archive feature gate, all four existing localized choices, and a localized command title/search keywords. The new menu was omitted from the Settings registry. Required PATH precheck passed (142 changed files); no mochitests/build/import/verify run.
- 2026-11-06 finalverify26 VPN scope fix: moved the document ViewShowing listener and matching removal from capture to bubble phase. Firefox creates ipprotection-content in the target view handler; capture ran first, found no host and returned, so scope never rendered after its move into the native content slot. Existing tests already assert the intended after-status slot, both native branches, reopen uniqueness, and Lit re-render survival; selectors/assertions unchanged. Required PATH precheck passed (142 changed files); no mochitests/build/import/verify run. Commits for these two fixes blocked: git add cannot create .git/index.lock (Operation not permitted); all changes remain uncommitted.
- 2026-11-07 finalverify27 Scratch repair: summary log and matching .surfer/verify/whimsy.log show last-tab close entering leaveScratchForEssential from Tabbrowser.#blurTab, switching to the normal space, then null-browser switcher errors continuing into the next task. Zen's makeSureEmptyTabIsFirst only searched for a replacement sentinel in testing mode and could leave _emptyTab undefined; Scratch's existing Essential close fallback requires it. Added overlay hotfixes to recreate/reuse a live sentinel before workspace selection, reject closing/disconnected sentinels, and guard synchronous TabOpen reentry. Applied only through overlay.py. Added a scratch regression that removes the sentinel, switches away/back, closes the last private tab, and verifies Scratch stays on the replacement until left; existing assertions unchanged. Extracted-source Node checks passed for missing/closing/detached recovery, live reuse and reentry; syntax and overlay check passed. No mochitests/build/import/verify or commit run; browser behavior remains unverified.

- 2026-11-07 full verify #28 zoom/copy races (code-only): Reader:UpdateReaderButton and navigation schedule a site-settings render that replaces every row; the Reader zoom tests retained detached controls whose FullZoomChange listener stops updating. Changed the saved-zoom and Reader-shortcut tests to resolve live controls on each check/click, preserving every zoom assertion. Copy's clicked highlight toast starts an animated close, removes its owner listeners, and is excluded by getToast(); the next copy previously left its button in the DOM until motion completed. WhimsyCopy now instantly retires highlight toasts including closing ones at copy start and when showing plain feedback, and rejects superseded selection replies or replies from a navigated document. Added a closing-offer browser regression, awaited copy completion in the no-selection/field tests, and removed the Markdown test's arbitrary delay. Node syntax checks, scoped diff whitespace check, and precheck passed (177 changed files; its binaries-build recommendation concerns existing moz.build changes). A Node VM harness running the actual copy module passed closing-toast retirement, superseded-query, navigation-during-query, and empty-selection cases. No mochitests, build, import, verify or commit run; no Zen files edited.

- 2026-11-07 full verify #29 repairs (code only, uncommitted): traced all five Call Options failures to hidden row details and fallback wording that no longer explains the device block. Restored visible localized hints/missing-control reasons and aria-describedby, retaining current app-aware labels/tooltips; restored the device-block explanation in both Fluent branches. The fallback task aborted before restoreControls(), leaving the shared call without controls and causing the later two-panel camera failure; its finally now restores the controls too. Capture-card's density fixture opened a synced browser window: the log records its startup tab copied to the harness, a ZenWindowSync close-time docshell swap error, and the same tab id surviving as a non-sentinel about:blank. Made that measurement-only fixture explicitly unsynced (respecting Zen's inverted preference), awaited workspace initialization and asserted isolation; all density/coordinate checks remain. Settings search was selecting the standalone whimsyAutofillManagerNote description with data-category as a group, which can never satisfy groupLabel; wrapped the note in a labelled Autofill group. Audited all 31 template group labels against whimsy.ftl, including the Mini archive group's heading; all ids exist. No scratch/sentinel, copy, overlay or Zen-source edits were needed. Validation: precheck passed (181 changed files), scoped git diff --check passed, and a temporary Node harness exercising the actual Call Options module passed two-view hint/default/missing-control/restoration and camera-switch state checks. No mochitests, build, import, verify or commit run; runtime verification remains outstanding.

- 2026-11-07 verify workflow tools (wf1, uncommitted): added whimsy/vfail.py for compact text/mozlog failure reports, durations, load/leak hints and failed.txt; added vrerun.sh for two isolated headless runs per listed file with separate logs and explicit harness-error handling. Added opt-in tests/head-leakcheck.js (also linked as whimsy/leakcheck) to check file-end windows/tabs/popups/page and UI zoom after ordinary cleanup; existing shared head/manifest remain unchanged pending browser validation. verify.sh now prints vfail after recording results without changing status or gate semantics. Usage and limits: docs/superpowers/agy/wf1-notes.md. Python compilation, shell/JS syntax, synthetic parser and exact embedded classifier fixtures, and a Node cleanup mock passed. Parsed the existing live whimsy.log plus four raw logs and wrote failed.txt; results provisional. No mach, verify, mochitest, import/build, updater/control state changes or commit.

- 2026-11-07 settings/PiP mochitest repairs (source only): whimsyAutofillGroup contained only its heading and explanatory description; added localized payment/address moz-checkbox controls, bound through the existing observed preference helper to the actual autofill prefs. Native detailed management remains in Firefox's separate Passwords & Autofill pane. Extended the existing autofill Settings task to check containment, effective values, user changes and external preference changes; the settings-strings control selector/assertion is unchanged. Traced ordinary-video PiP suppression to Firefox's VideoTabHidden handler consuming the deliberate-close mark before Whimsy's TabSelect snapshot: preserve its skip decision via a narrowly anchored engine_overrides.py hook into WhimsyMedia, retain it through the delayed fallback, and reset it on returning to the tab. The log records a fresh player opening during the failing task, rather than only an old window surviving. The call module already has durable _closedByHand tracking; the call-only emptied-tile override does not apply to this sourced, ordinary MP4 fixture, and both remain unchanged. Also await preceding test's PiP attribute teardown/tab removals and replace the failure task's fixed delay with the post-grace background-muted condition; zero-player and one-switch-consumption assertions remain unchanged. Precheck, Node syntax, XHTML parse, scoped diff whitespace checks and an actual-module Node mock covering all three close-mark consumption orders, next departure and ordinary fallback passed. Verified the engine hook's unique anchor, application idempotence and resulting JS syntax in memory/a temporary file only. No mach/mochitest, build, import, overlay apply, verify or commit; no control.json or Updater-directory changes. The new engine text hook is applied by engine_overrides.py during the next normal import (overlay.py apply alone does not install engine-only hooks).


### 2026-11-07 — settings audit and order/load cleanup (no browser run)

Read the full-run order in `.surfer/verify/whimsy.log`, ran `python3
whimsy/vfail.py`, and inspected `.surfer/verify/rerun.a9077Q` (two isolated
runs per file). No mach, mochitest, import, build, verify, commit, control.json
change, or Updater change was made.

- Added Settings registry entries for payment/address autofill with the actual
  Firefox prefs and Fluent names/keywords; added search cases for “debit cards”
  and “shipping”. Existing settings strings/audit/search assertions remain.
- PiP: the full run records PictureInPicture:Close actor destruction immediately
  after the first task and Request/Close destruction after the final task.
  Added per-task finally cleanup tracking tabs before load, awaiting switch
  grace completion, pausing media, closing players, and waiting for parent
  bookkeeping and video cloning to clear before removing originating browsers.
  Replaced 1.5-second sleeps with the actual grace condition and allowed 30s
  for the deliberate-close/muting condition. No preceding file is proved to
  leak a PiP player by this log.
- Popup extension: the empty first message is a root-path example.com content
  script injection, shifting the opener/popup messages and leaving the final
  content message queued. Queues belong to each ExtensionTestUtils instance;
  this is not evidence of another extension's queue leaking. Limited this
  fixture's match patterns to the two actual OAuth pages, so unrelated existing
  pages cannot produce its messages; popup/tab removal is awaited in finally
  before unloading the extension. No messages are discarded or assertions
  weakened.
- Fullscreen: “Got 2” counts enterFullscreen calls, not tabs/windows. Removing
  the fixture while its example.com rule is on can select another example.com
  browser. Added a neutral keep tab selected before removal, awaited removals,
  and finally restoration of the stub, site rules, and tabs. The log contains
  no tab identities establishing which earlier file supplied that browser.
- Translate: Firefox restricts by the selected page's scheme/content type, not
  model readiness or language preferences. Test now opens an owned about:blank
  page, waits for the native button to reflect it, and restores selection by
  withNewTab cleanup. It no longer assumes the inherited selected page is
  restricted. No leaking Translations pref is established by this evidence.
- Reopen pinned: reset/unload and SessionStore updates are asynchronous. Poll
  freshly flushed tab state with 30s condition waits; replaced remaining
  arbitrary sleeps with completion conditions. Per-task finally removes owned
  restored/pinned/Essential tabs and closes the menu/toast even after failure.
- Adopted head-leakcheck for these five repaired files as a pilot, adding
  original-tab URL checks so navigation leaks are visible even when identities
  and counts match. Deferred DEFAULT/shared-head adoption: the helper has not
  been browser-validated, and browser runs are expressly forbidden here.

Validation: precheck passed (202 changed files, including pre-existing edits);
Node syntax checks passed. git diff --check reports only a pre-existing extra
blank line at whimsy-browser.css:7246, outside these changes. Browser behavior,
including the settings_strings/search regressions, remains unverified until an
authorized targeted run; isolated old passes are not validation of these edits.

### Follow-up: undo fix12 isolated-test regressions (2026-11-07)

- Compared the two test files with `git show HEAD:<path>` and inspected
  `.surfer/verify/rerun.THb0CP/{1-1,2-1}.log`. Restored HEAD's test flows,
  removing fix12's per-task wrappers, awaited tab cleanup, and extra waits.
- PiP cleanup now requests closure through PictureInPicture.closePipWindow
  and polls for no open player windows (100ms, 300 tries). It succeeds
  immediately if players are already gone; it does not await an unload
  event or require tab/WeakMap/clone state to clear. Product unload clears
  player state; the browser WeakMap decrement belongs to the actor's
  closeSinglePipWindow path, so window closure alone is not that predicate.
- Reopen-pinned retains only a 30s synchronous condition poll for the
  existing SessionStore reset assertion. Removed flushing inside that poll:
  TestUtils awaits the predicate, so a pending flush defeats maxTries.
  command_w_then_command_shift_t and its cleanup match HEAD exactly.
- Reviewed head.js and head-leakcheck.js: leak reporting is synchronous,
  contains no awaited cleanup or retries, and queues its report only once.
  The separate existing vsync settle wait is bounded to 300 tries. No shared
  helper changes were needed.
- Validation: Node syntax checks passed for both tests and head-leakcheck;
  scoped git diff --check passed. No mach/mochitest/build/verify was run;
  no commit, control.json, or Updater changes.

### PiP deliberate-close race (2026-11-07)

- Found a product ordering hole in the non-call fallback: its 400ms timer
  deletes Firefox's one-use deliberate-close mark. A later (or repeated)
  VideoTabHidden IPC checked only that consumed mark, ignoring Whimsy's
  retained skip, and could reopen the player. The full log's actor-close
  AbortError at test entry shows overlapping teardown, but does not identify
  the reopened player's browser or prove the exact IPC order in that run.
- WhimsyMedia now tracks/cancels pending fallback timers on deliberate close
  and return to the tab, rechecks suppression at timer fire and request time,
  and keeps suppression until the originating tab is selected again.
- Added narrowly scoped engine_overrides hooks: the native hidden handler
  checks the retained suppression; native deliberate close records it before
  teardown; automatic parent open requests check it after IPC, before player
  creation. Automatic requests use autoFocus=false, including call PiP;
  manual opens remain available. No test/assertion changes.
- Validation: Node syntax checks for WhimsyMedia and the in-memory patched
  native module; Python AST check and override anchor/idempotence checks.
  A temporary Node harness exercised delayed/repeated hidden IPC, close-time
  cancellation, fire-time checks, queued automatic open rejection, manual
  open, TabSelect reset, and normal fallback. All passed. Overrides were
  validated in memory only; no import, mach, mochitest, build, or verify run.
  No commit, control.json, or Updater changes.


### Pinned reopen / second-close restore ordering (2026-11-07)

- Read the release log around the failing navigated-pinned task and isolated
  rerun logs. The release task starts at 15:46.87, has unlabelled JS exceptions
  at 15:47.21 and "Given tab is not restoring" at 15:47.30, then times out at
  16:22.59. Isolated rerun.6VAC5d/2-1 has the same sequence at 0:06.96,
  0:07.03, and 0:37.10. These errors support overlapping restore teardown;
  they do not carry a stack/browser identity proving the exact IPC ordering.
- Product ordering hole (candidate a): WhimsyUndo restored saved history with
  setTabState and immediately selected the tab. SessionStore #restoreTab
  publishes cached history/lazy URI before asynchronous content restoration
  completes. URI/canGoBack therefore do not establish completion. A second
  Cmd+W entered Zen's explicitUnloadTabs (ZenPinnedTabManager:430), which
  flushes/discards before resetting at :449. SessionStore's asynchronous
  #restoreTabContentForBrowser completion calls #resetLocalTabRestoringState
  without an epoch check; an unload/another reset can already have cleared
  or replaced that state. The keep navigation has a different browser, and
  the test polls the same persistent pinned tab object.
- WhimsyUndo now tracks its own restores until SSTabRestored (or TabClose),
  registering before setTabState. A second pinned close and the Back to Pinned
  Page action wait on that completion; the reopen toast does too. No arbitrary
  longer restore wait, and no upstream Zen file edits.
- Test removals are awaited, with a registered failure-safe sweep of every
  tab absent from the starting set (including keep and implicit blank tabs).
  The reset assertion additionally requires the canonical pinned URL. Removed
  the 300-try workaround; requestLongerTimeout(2) covers the recorded 49s vs
  45s file limit, independently of the race fix.
- Validation: Node syntax checks, git diff --check, overlay.py check (zero
  problems), and four Node regression cases exercising the actual product
  wrapper with delayed restore completion all pass. This verifies the added
  serialization, not Gecko's full race: browser integration remains unrun as
  requested. No mach, mochitest, build, verify, commit, control.json, or Updater
  changes.

## 2026-11-07 — Favicon home (source and tests only)

- Added WhimsyFaviconHome and window/build registration. Ordinary HTTP(S)
  favicons navigate only the clicked tab to prePath + '/', selecting it and
  preserving history; Accel opens an adjacent home tab in the same container.
- Reused Zen's native sublabel class/transitions and exact pinned-reset hover
  transforms/opacity, with a house glyph (Zen's reset image is its stored site
  favicon). Kept icon stack, unread pseudo-element, audio controls and tree
  disclosure intact. Added drag and double-click guards, lifecycle/location
  refresh, pref-off cleanup and private/Essential/Glance/pinned exclusions.
- Added default-on FEATURES/pref, Tabs setting/search words, Fluent strings,
  Go to Site Home command, silent WhimsyUndo pushes, packaged house SVG, and
  browser_whimsy_favicon_home.js in browser.toml. No context-menu item/toast.
- Browser test source covers background click and Back, root/about:blank,
  exclusions, native pinned reset, Accel/container/adjacency, native favicon
  drag, double-click, pref off, localization and multi-selection isolation.
- Validation: python3 whimsy/precheck.py passes after correcting generated
  feature-pref order. Browser tests/builds remain unrun at the user's request;
  animation, native dragging, and split-view interactions need runtime review.
  No mach/mochitest, commit, control.json or whimsy/updater changes.


## 2026-11-11 — W25 flakes source fixes (Codex)

- Followed the intake W25 flakes brief; left changes uncommitted on the lane.
- Mini bar now identifies the selected moved page rather than the last tab,
  awaits removal, and registers failure-safe cleanup of newly created tabs.
- Live-folder uninit finalizes its old deferred JSONFile writer through
  overlay hotfixes; both restore reads await completion. The simulated restart
  drains writers, waits for the synced folder, checks a newly written save
  snapshot, and restores folder/tabs/prefs/store/manager through cleanup.
- Command hints now exercise a fresh window's real listener and native
  commands; its screenshots and cleanup target the same window. Logs establish
  a first-hold-only failure but do not identify the exact inherited input veto.
- Static JS/Python syntax, diff whitespace, and overlay check (0 problems)
  pass. Browser tests,
  builds, import, verify, install, ship, and commits were not run as directed.
- Full evidence, changes, proof plan, and limits: codex-flakes-report.md at
  the worktree root (handoff directory is outside writable roots).

## 2026-11-15 — Tab menu regrouping after upstream Tab Notes

- Regroup hidden rows as well as visible ones so asynchronously revealed
  upstream actions cannot precede New Tab Below. Unregistered tab/Essential
  actions keep their relative order after Share and Save, before AI/Archive.
- Restore reused separator positions and remove separators created for an
  opening, preserving the original child order when visible groups change.
- Existing browser test expectations remain unchanged. Node syntax check and
  a focused harness using the actual module passed for tab, Essential, page,
  and selection menus, late visibility, unknown rows, and exact restoration
  across three openings each. Browser integration tests were not run; no
  engine edits, mach, or git commands.

## 2026-11-16 — W28 TOTP/dev merge conflict resolution

- Root cause: independent additions shared insertion points in the privacy Settings initializer map and module/build declarations.
- Removed conflict markers while retaining TOTP and Safety Check initializers, TOTP modules and the QR decoder, and Lucide and Phosphor license declarations.
- Validation: Settings JavaScript passed node --check; moz.build passed Python AST parsing; static checks confirmed no conflict markers in either file and each conflicting addition retained exactly once. Referenced TOTP/QR files and icon licenses exist. No browser tests, mach, or git commands ran.



## 2026-11-16 — Pass Keys localization assertions

- Traced the pill and toast to asynchronous document.l10n.setAttributes calls: mounting/visibility does not establish translation completion. The tooltip assertion read immediately after visibility; the reported toast assertion failure also concerns localized words, though this checkout already contained a text-condition wait rather than that immediate assertion.
- Updated only browser_whimsy_pass_keys.js to await translateElements for the pill and translateFragment for the off toast before checking the original expected copy. Product strings, key handling, and timing remain unchanged; no sleeps added.
- Validation: node --check passed for the test. Browser tests were not run, so runtime confirmation remains outstanding. No engine, Zen-source, mach, or git operations.


## 2026-11-16 — Equalizer panel layout

- Root cause: the volume panel omitted orient="vertical". XUL panel content
  defaults to a row (also documented in WhimsySurface.create), so its newly
  added equalizer sat beside the volume row, outside the narrow popup's
  clickable area. This explains both the missed chevron and preset clicks.
- Set the panel's orientation to vertical, and added a geometric regression
  assertion: equalizer rows must sit below the volume row. DOM order alone
  did not detect the layout error. Existing interaction expectations remain.
- Validation: node --check passed for WhimsyMedia.sys.mjs and
  browser_whimsy_equalizer_panel.js. Browser tests cannot run here;
  no engine edits, mach, git, builds, or browser tests were run.


## 2026-11-16 — Mail-hover fixture reset

- Root cause: opening the foreground fixture can trigger a native hover
  before mail detection is stubbed. TabHover.enter reuses an already-open
  card for the same tab, so the synthetic hover can retain the ordinary
  fixture card and never call fillExtra.
- openMailTab closes pending or open hovers after loading, before returning
  the tab for stubbing and a fresh hover. Uses the existing closed-state
  wait; no delay or product change.
- Validation: Node reproduction using the product TabHover.enter/hide
  confirms stale-card reuse and the reset; node --check passes for the
  hover module and browser test. Browser tests were not run. No git or mach.


## 2026-11-16 — W29 context-group restart load wait

- Traced journey 4's timeout to its content-load wait: SSTabRestoring marks
  history restoration, but the test then allowed only TestUtils' default
  50 polls (about five seconds) for content restoration and page loading.
- Capture SSTabRestored before each setTabState call, then await the selected
  tab's completion. This handles eager and on-demand restoration without
  missing the event. Retained pending/document checks and tightened the URI
  assertion to the exact saved URL; removed the catch that hid spawn errors.
- Validation: node --check passes for browser_whimsy_chat_context_groups.js.
  Browser tests are unavailable here, so the runtime result remains unverified.
  No product changes, sleeps, engine edits, mach, or git commands.


## 2026-11-16 — card_scrolls_first wait correction

- Root cause: the test waited for LinkHover.overPanel, which W29 deliberately
  reserves for the People card's hover bridge. Plain link cards never set it.
- Wait for the popup's computed pointer-events to become auto instead, matching
  HostPointer's wheel-input behavior and the adjacent tab-card test. Product
  behavior and the existing card-first/page-next scroll assertions are unchanged.
- Validation: node --check passes for browser_whimsy_hover_cards.js. Browser
  tests, builds, and git commands were not run, as requested.



### 2026-11-16 — W29 focus failure investigation (partial, code only)

- Stay on this tab: the CSS nested state selectors prefixed an outer selector
  that already contained :root. Their expansion required one document root
  below another, so none of the fade/hide rules could match. Removed only
  the redundant outer root prefix; the nested state selectors still scope
  every declaration to the session window. Existing visibility assertions remain.
- Reopening paused tabs: replaced the test's unregistered HTTPS subdomain
  sub.example.org with test1.example.org, registered in Mozilla's
  build/pgo/server-locations.txt (including certificate generation). The load
  wait targets that exact destination, excluding a late paused-page load.
  Also register the repeated-navigation load wait before starting navigation.
- Open anyway: the timeout alone does not establish whether navigation failed
  or its event was missed. No corresponding failure log was found in this
  checkout or the main checkout's verify logs. Left product navigation and
  the Open anyway expectation unchanged; requested the relevant failure log.
- Validation: node --check passed for the focus test, WhimsyFocusSession,
  WhimsyFocusTab, and whimsy-focus.js. No browser tests, engine edits, mach,
  git, import, build, or verify run. Browser behavior remains unverified.



### 2026-11-16 — W29 darksite: ten-second site-switch stall

- Traced the repeated 10s delay to the child actor waiting for two rAFs in a
  view-transition update callback. Gecko suppresses rendering and rAF during
  that callback; its 10000ms transition timeout breaks the circular wait.
  The 26 normal flips and four private flips account for the supplied timings.
- Made the update synchronous, retaining the existing 240ms fade. The shared
  darkState helper waits only for the actor's fade and paint frames, avoiding
  unrelated/infinite page animations.
- Moved the two new site-switch tasks into browser_whimsy_dark_pages_site_switch.js
  with the same head/support files, and added click-to-state/fade/paint assertions
  under 2s. No timeout increases. Full cause, fix, and consumer suite list are
  in darksite-result2.md.
- Validation: node syntax checks, TOML parsing/support-file equality, and diff
  whitespace checks pass. Precheck is blocked by missing Zen strings in the
  engine-less worktree. Browser runs are blocked: /tmp/w13/w24run.sh is missing,
  and pgrep cannot access the process list in this sandbox. No mach, import,
  build, verify, commit, or background wait loop. Runtime durations and browser
  assertions still need the owner's harness. Changes remain on lane/w29-darksite.

### 2026-11-16 — W29 reader rich article repair (browser validation blocked)

- Added a registered local rich-article browser regression fixture/test before implementation: semantic tables/infoboxes, MathML and image fallbacks, figures/captions, references, clutter, and narrow-width scrolling. Added guided-reading MathML and optional light/dark screenshot coverage.
- Added Readability, AboutReader, and Reader CSS overlay patches; protected article structures, normalized formula presentation, removed publishing/navigation clutter, kept reference targets in Reader, and contained every table in its own scroll viewport. Excluded MathML from guided-reading HTML wrapping. No Zen source edits, added controls, or commits.
- Direct worker-parser checks: 13/13 pass; three existing fixture outputs unchanged. Syntax, manifest parsing, diff whitespace, and patch application checks pass.
- Browser/consumer/visual checks not run: mandated `/tmp/w13/w24run.sh` is missing. Precheck also reports missing Zen strings in the engine setup. No mach/build/import workaround was attempted. See root `RESULT.md` for cause, fix, coverage, and pending validation.

### 2026-11-16 — Reader table assertion repair

- Traced the four supplied containment failures to resizing the inline `.moz-reader-content`: Reader's `reader-show-element` rule sets `display: initial`, so the requested widths were ignored. Existing table wrappers size against the enclosing block.
- Updated the regression test to resize `.content`, assert its actual width, retain every original assertion, and additionally check wrapper edges and article scroll overflow. No product changes or weakened assertions.
- Node syntax and diff whitespace checks pass. Gecko rerun/screenshots remain pending because `/tmp/w13/w24run.sh` is missing. No mach, build, import, verify, or commit. Removed the supplied test-run.log; details are in RESULT.md.
## 2026-11-16 — W29 fixes worktree

Implemented the three owner-approved fixes on lane/w29-fixes, without commits: shared toolbar/command-bar extension visibility (overlay hotfix), four rounded timer corners plus mirrored entrance motion, and folder accel-click opening an unpinned tab outside folders according to loadInBackground. Added and registered browser_whimsy_w29_fixes.js before production edits. Static syntax/TOML/whitespace checks and overlay apply passed. Precheck is blocked by missing engine strings; browser tests and light/dark visual QA are blocked because the mandated /tmp/w13/w24run.sh is absent. No mach/build/verify was run. See RESULT.md for causes, fixes, coverage, consumer list, and required follow-up. Not verified green.

## 2026-11-16 — W29 timer consumer failure follow-up

The supplied real-build log has one failure: all_off_is_just_a_timer misses
the notch click while its new @starting-style entrance is still running.
Sheet closure/session activation do not guarantee entrance completion. Added
a shared local clickNotch helper for both mouse-panel checks, awaiting the
notch's actual animation.finished promises before synthesizing the mouse click.
Kept every assertion and the product's intended motion/radii. Node syntax and
diff whitespace checks pass. Browser rerun is pending: the mandated
/tmp/w13/w24run.sh is absent. No mach, build, import, verify, commit, background
job, or wait loop. Cause and validation limits are in RESULT.md; removed the
supplied test-run.log.


## 2026-11-17 — W29 private-tab polluter and repeat-flaky test isolation

- Confirmed focus_session's Stay on This Tab teardown deletes the existing private addTab wrapper and the space/Glance wrappers. Restored original instance descriptors in WhimsyFocusTab; added per-task cleanup restoration, exact method identity checks, and a real post-focus private-document regression.
- Added a shared hook leak guard and a strict private-tab helper with failure cleanup. Updated private-path consumers and cleaned failure leftovers in hover_cards, Handoff, isolation, lasso, and menus_review.
- Gave group_domain a temporary Default-profile space and competing baseline tab; dark_pages_offer a neutral selection plus an older generated-page regression; Mini adoption identity tracking plus an explicit trailing-tab precondition; cookie fallback URL-bound scan readiness; and menu suites explicit submenu-mark cleanup. Kept existing behavioral assertions and added no retries, sleeps, or timeout increases.
- RESULT.md covers all 13 reported files, source/raw-line evidence, fixes, ordered owner test runs, and explicit limits where the original tab/sender identity is not in the supplied logs. Primary focus pollution is source-confirmed; secondary runtime validation and minimal reproducing prefixes remain for the owner.
- Precheck reports only the expected missing engine strings, BUILD: faster. All 18 changed JS/module files pass node syntax; manifest parsing and diff whitespace checks pass. No mach/build/import/verify/browser runs, runner search on resume, commits, background jobs, or wait loops.


## 2026-11-18 — W29 red3 verify investigation (partial, uncommitted)

- Fixed the live-video test's unbuilt-actor dereference and speed-menu screenshot's DOM-before-popupshown race; preserved original behavior/shot assertions. Shared video helpers own tabs before loading, release media, and await final SessionStore shutdown flush (removeTab itself returns void). Summary private windows and overlay PiP windows have failure cleanup; provider/speech stubs restore on failure.
- Named Local plugins with its existing visible label for Settings search/breadcrumbs; recognized page/menu label forms in the test. Fixed old missing Preferences registrations in Look, Spaces, and Extensions, preserving int/string/bool types; added coverage of all nine affected switches.
- VPN setup selects/owns its profile-2 tab, explicitly forces fake devices independent of loopback prefs, exposes capture/offer phases, and owns cleanup before workspace creation. The old log cannot identify the stalled content operation. Private-video decoder initialization and shutdown-hang attribution also remain unresolved; no speculative product patch or timeout increase.
- Seven focused source checks, all seven changed JS syntax checks, TOML parsing, and diff whitespace pass. Precheck ran twice and reports only missing Zen strings in this engine-less worktree, BUILD: faster. Browser/consumer/visual validation is blocked by the missing mandated /tmp/w13/w24run.sh; requested an updated authorized runner. No mach/import/build/verify, commits, background jobs, or wait loops. RESULT.md contains evidence, source lines, ordered proof suites, all 92 direct Settings consumers, and explicit remaining work. Not verified green.


## 2026-12-04 — W33 cefnotice: explain refused Chromium picks

- Reused `WhimsyZenToasts.sys.mjs:721` (`gZenUIManager.toasts.open`), the same standard Zen toast used by Undo. Added the owner's exact restart explanation to `locales/en-US/browser/browser/whimsy.ftl`, with no buttons. The existing toast tokens, motion, and auto-hide apply; a narrow label rule in `content/whimsy-browser.css:6004` lets the complete message wrap within the existing width.
- The existing `nsIWhimsyChromiumSpike.state == "failed"` guard now shows the notice when a pick is refused, before changing tab engine, override, or site rule. Direct opens use the same guard. Automatic site-rule/session loads explicitly suppress the notice, so startup remains silent. Engine verification still runs for picker requests, but a failed process cannot offer a futile download.
- Added `test_failed_start_pick_shows_toast` to the already registered `browser_whimsy_chromium_ui.js`. Its existing service seam fakes failure without starting CEF. It covers repeated real puzzle-menu clicks, persistent picks, direct opens, exact text, no buttons, unchanged tabs/engine/overrides/rules, silent automatic loads, damaged-engine refusal, and healthy states. Includes light/dark screenshots and copy-clipping assertions for the owner's run.
- Static validation: all three changed JS/module files pass `node --check`; `browser.toml` parses with tomllib; `git diff --check` passes. No builds, tests, imports, app runs, commits, or background jobs were run, per the owner's instructions. Browser/consumer tests and light/dark screenshot inspection remain for the owner. Direct module consumers: chromium_ui, chromium_offer, chromium_entry, chromium_spike, chromium_netlog, and chromium_parity. Other direct stylesheet consumers can be found with `rg -l 'whimsy-browser\.css' src/zen/whimsy/tests`.
- Changes remain uncommitted on `lane/w33-cefnotice`; only Whimsy-owned paths changed.
## 2026-12-04 — W33 enginepaint (uncommitted; owner runs validation)

- Chromium paint: CEF is windowed, with native widgets, not OSR/PET_POPUP. Its installed `cef_types.h` explicitly says zero defaults to opaque white for windowed browsers, so zero settings alone are not a proven cause of desktop bleed-through. Added explicit opaque-white global/browser settings and a white host backing layer; Blink retains document-background and color-scheme control. The host previously stretched every direct subview to the page card; it now resizes only the browser's owning view and leaves popup geometry to CEF, without retaining views past close.
- Shared popup artifact: `collectOverlayExclusions` treated native XUL popup-window bounds as drawn ChildView exclusions, exposing Gecko's dark or themed backdrop underneath them. Panels now reserve hits only; in-window toasts, find cards, and modal boxes remain drawn exclusions. This is a source-confirmed artifact path and the best explanation for the black/blue squares; identifying the owner's exact rectangles still requires native view/mask diagnostics with the offending popup open.
- WebKit Retina: there is no snapshot-to-page rendering path. The custom host had no explicit backing-change handling, and standalone mask layers defaulted to 1x. Hosts and masks now follow the window's backing scale on attachment, frame updates, and backing-property changes; hosts do not rasterize the engine tree or draw an AppKit focus ring. WebKit retains its own layers and live view, explicitly fitted to the host in points. Whole-page blur is still a hypothesis pending Retina visual confirmation; `viewInfo` exposes actual host/page/mask scales and backing geometry to distinguish a host/mask problem from WebKit tile rendering.
- WebKit UA: replaced hardcoded `Version/17.6` with the installed Safari's CFBundleShortVersionString, located through Launch Services (including cryptex installs), normalized to major.minor. Uses WebKit's native UA prefix and Safari's compatibility suffix, with a validated Safari 27.0 fallback if the Safari bundle is unavailable. This Mac's installed Safari reports 27.0.1, so tabs request Version/27.0. No per-site behavior or injected page styling.
- Added regressions in `browser_whimsy_chromium_ui.js` for CEF settings, native host scale, light/dark canvases, explicit page backgrounds, popup hit/paint separation, and main-window pixels under an open/closed popup. Extended `browser_whimsy_webkit.js` for native geometry/Retina scale, popup-underlay pixels, runtime Safari UA format/version, and HTTP header agreement with navigator.userAgent. Extended `browser_whimsy_webkit_overlays.js` for native-popup hit-only exclusions.
- Static validation only: the four changed JS/module files pass `node --check`, and `git diff --check` passes. No browser, mach, build, import, precheck, test, commit, background job, or wait loop. All edits are in Whimsy-owned files; Zen originals and the root engine tree are untouched. Native compilation and runtime/visual results are unverified.
- Owner's direct consumer set: browser_whimsy_chromium_ui.js, browser_whimsy_chromium_spike.js, browser_whimsy_chromium_entry.js, browser_whimsy_chromium_offer.js, browser_whimsy_chromium_parity.js, browser_whimsy_chromium_netlog.js, browser_whimsy_chromium_engine.js, browser_whimsy_webkit.js, browser_whimsy_webkit_overlays.js, browser_whimsy_webkit_gaps.js, browser_whimsy_webkit_cookies.js, browser_whimsy_webkit_drm.js, and browser_whimsy_site_settings.js. The IDL and Objective-C++ changes require a native rebuild by the owner. Run the paint/scale suites headed on Retina; a move between Retina and 1x displays, the owner's sign-in page, and Google Docs remain the visual/compatibility confirmation.
## 2026-12-04 — W33 darkstay: preserve dark surfaces on generated pages

- Added an explicit paint role to WhimsyDarkContrast's CSS mapper. It runs the existing hue/luminance inversion, then chooses the lower-luminance candidate for a background and the higher-luminance candidate for a foreground. Already-dark backgrounds and already-light text retain their exact authored colours, and alpha is unchanged.
- Classified visited/currentColor backgrounds, direct background reads, the document canvas background, animated background values, and themed field backgrounds. Text, borders, outlines, and inline SVG shapes are foregrounds. CSS background gradients carry their background role through software and WebRender stop conversion; border gradients carry a foreground role in both paths.
- Engine changes live only in 11 whimsy-*.patch files under src/layout, src/gfx/layers, and src/widget. Kept the existing PresShell double-Escape change and emoji exemption. SVG image documents, raster/logo handling, 2D canvas drawing, and canvas image filters retain their existing image rules.
- Added browser_whimsy_dark_pages_keepdark.js and its registered HTML fixture. Drawn-pixel assertions cover a black banner, a floating dark-grey menu, light text on both, the white body becoming dark with light text, dark navy/currentColor surfaces, sRGB/Oklab gradients, foreground borders/border gradients, contrast, and exact restoration when adaptation is off. Updated the existing contrast test's obsolete expectation that dark navigation turns light.
- Validation: all 11 patches pass strict git apply --check using the shared engine's HEAD plus Zen patches in temporary preimages; all nine new patches also pass directly in ~/Repos/whimsy/engine. The two extended patches already exist in that imported engine, so their complete replacement patches were checked against reconstructed preimages. Correct hunk counts, JavaScript syntax, browser.toml parsing, and diff whitespace checks pass. The engine was never modified.
- No mach, imports, builds, tests, or commits were run, as instructed. C++ compilation and drawn-pixel behavior remain for the owner's harness. The CSS mapper shares Zen's inversion flag, so manually enabled Smart Invert also receives the role-aware CSS rule; image consumers keep their existing mapping.
## 2026-12-04 — W33 pinned and live-folder sublabels (uncommitted)

- Root causes: the first away navigation kept zen-show-sublabel; provider text
  was stored in that presentation attribute, so clearing it lost the label,
  restoring it re-exposed text away from the item page, and window sync could
  pair persistent visibility with default reset-button text. CSS :hover and
  pending modifier listeners also outlived an interrupted hover during unload.
- Added overlay HOTFIXES for ZenPinnedTabManager, ZenLiveFoldersManager,
  ZenLiveFoldersUI, ZenWindowSync, and vertical-tabs.css. Canonical provider
  text and item URL are saved independently; navigation, sleep, wake, restore,
  provider refresh, and window sync derive visibility from the current page.
  Explicit hover state and abortable key listeners are cleared on browser
  replacement. Inactive window placeholders consult the window holding the
  live page. No new UI, engine edits, or direct Zen edits.
- Added and registered browser_whimsy_pinned_sublabel.js. It covers ordinary
  pins and fake GitHub items, first and repeated navigation (including
  pushState, fragments, and about:blank), direct discard and folder unload,
  computed opacity before and after wake, interrupted hover, explicit reset,
  saved provider metadata, SessionStore/UI restore inputs, legacy records,
  provider refresh, and second-window restore, wake, reset, and navigation.
- Static validation: node syntax checks pass for the regression and all four
  affected JS modules; Python AST, browser.toml parsing/registration, exact
  presence of all 16 sublabel HOTFIX replacements, and git diff --check pass.
  Overlay apply and the final overlay check report 0 problems and 0 not applied.
  No mach, build, import,
  browser tests, or commits, per the owner. Browser behavior and full-process
  restart remain for owner validation; the regression exercises the saved
  SessionStore and live-folder UI restoration paths without restarting Gecko.
- Relevant existing consumers include browser_whimsy_folder_tab_latest.js,
  browser_whimsy_favicon_home.js, browser_whimsy_reopen_pinned.js,
  browser_whimsy_live_folders_restart.js, browser_whimsy_live_folders_restore.js,
  browser_whimsy_live_folders_reading.js, browser_whimsy_live_folders_resync.js,
  browser_whimsy_zen_parity.js, browser_whimsy_secfix_spaces_sync.js, and
  browser_whimsy_form_protection.js. All runtime/consumer runs are owner-only.

## 2026-12-04 — W33 pinned-sublabel restore timeout follow-up (uncommitted)

- The 106 passing assertions in the owner's lane log place the timeout at
  the test's SSTabRestoring wait after SessionStore.setTabState on the already
  discarded live item. SessionStore's restoreTab branch for a disconnected
  browser updates its lazy history synchronously, without sending restore
  history; SSTabRestoring is emitted by restoreHistoryComplete only after
  insertion. The test waited before selecting the tab, so wake never ran.
- Replaced that impossible event wait with assertions that the browser stays
  disconnected and pending, and exposes the saved away URL. Provider metadata
  still restores before wake, and all second-window, visibility, reset, and
  canonical-text checks remain. Added info milestones around restore, wake,
  flush, second-window startup, and reset for owner-run diagnostics.
- Changed only the Whimsy regression and this log. No product or overlay
  changes, direct Zen or engine edits, builds, tests, or commits. Runtime
  validation remains with the owner.

## 2026-12-04 — W33 darkicons: preserve coloured reaction artwork

- Inspected the owner's LinkedIn screenshot. The light-to-dark damage is
  explained by the SVG paint path: `SVGUtils::GetFallbackOrPaintColor` maps
  fills and strokes through `StyleColor` and `nsZenBoostsBackend`. SVG images
  and CSS SVG backgrounds inherit the host's Boosts inversion through
  `SVGImageContext` and `AutoRestoreSVGState`. The raster path instead only
  lightens eligible ink: `nsImageFrame` and `nsCSSRendering` call the shared
  `DarkGlyphSurface`/`DarkGlyphImage` classifier. The screenshot alone cannot
  identify LinkedIn's exact DOM representation; both SVG paths are covered.
- Added a general whole-artwork guard in `WhimsyDarkCanvas.{cpp,h}`, called
  from the shared resolver via two `overlay.py` HOTFIXES. Multiple saturated
  hues, or saturated colour with distinct light details, preserve every SVG
  paint, including currentColor and rendered use clones. Reads authored
  computed paints without re-entering mapping; no stale style cache. The
  walk skips non-display definitions and is bounded at 256 frames/32 levels;
  complex artwork, gradients, patterns, and context paints are conservatively
  preserved. The resolver returns the authored colour before darkstay's
  directional CSS mapping, without changing or duplicating that mapping.
- Hardened the cached raster classifier: a small light detail vetoes the
  former 90%-dark shortcut, whole-ink lightening requires a narrow colour
  range and one hue, and neutral ink inside the colour mark is protected.
  Separate dark neutral lettering beside a colour mark still qualifies, as
  required by the Gmail mixed fixture. The existing mixed/logo tests remain
  unchanged. Conservative bounds may also leave overlapping dark wordmarks
  unlightened; runtime compatibility and paint cost remain unverified.
- Added and registered `browser_whimsy_dark_pages_badges.js` and its HTML
  fixture. Six reaction shapes exercise inline SVG, SVG images, SVG CSS
  backgrounds, transparent PNG images generated in-test, PNG backgrounds,
  and use sprites. Pixel assertions cover exact circle/glyph colours, dark
  mouth details, transparent corners, both loading modes, mode restoration,
  tiny light details, dark multihue raster interiors, monochrome controls,
  unused definitions, and dynamic paint changes. Optional upload screenshots
  record original/generated/restored states for the owner's run.
- Static validation: JS/fixture script syntax, Python AST, TOML/support-file
  parsing, and diff whitespace pass. The initial full overlay check found
  only the two new missing hooks (zero problems); applied only those hooks
  using `overlay.apply_hotfixes`, generating the local Zen backend change
  through the overlay. Moved the include to an independent anchor after the
  full check exposed an interaction with the existing luminance include.
  Final full overlay check: zero problems, zero not applied. No engine patch files
  were added or modified. Direct `git apply --check` of the generated hook
  diff in `~/Repos/whimsy/engine` rejects the Zen source symlink; it passes
  against a dereferenced copy of that exact source in a temporary directory
  inside this worktree. No engine files or other checkouts were modified.
- No mach, builds, tests, imports, commits, or app runs, per the owner.
  Owner validation: badges, mixed, logo, emoji, canvas, dark_canvas_budget,
  landing, contrast, and the remaining dark-pages browser consumers. Browser
  pixel assertions and screenshot inspection have not been run. Changes
  remain uncommitted on `lane/w33-darkicons`.

## 2026-12-04 — W33 localdev: start, restart, and debug local projects

- Extended the existing Local servers provider with remembered project rows, green/grey status dots, and the owner's exact stopped-card and log-drawer copy. Reused the in-page Chromium card (`WhimsyChromiumPrompts.sys.mjs:145`, `content/whimsy-browser.css:9622`), its typography, motion, and standard `moz-button` controls. First-run command approval uses `WhimsyPanels.sys.mjs:500`, the existing in-window confirmation prompt. No extra commands, settings UI, or buttons were added.
- Added `WhimsyLocalProjects.sys.mjs`: macOS listener discovery through lsof, cwd discovery, native KERN_PROCARGS2 argv boundaries, and same-cwd/process-group launcher ancestry. Persisted commands and approvals stay in the browser profile. Observing/restoring a project never starts it. No Whimsy terminal implementation exists in this checkout, so discovered commands take the explicit approval path; approval is scoped to the exact cwd and command and persists across restarts.
- Starts use Subprocess, the project's cwd, and the user's login shell environment. A Bash supervisor creates and verifies a separate process group before the command is released; Stop kills that group, and Restart waits for exit and drained pipes before starting a replacement. Shutdown stops only Whimsy-owned groups. HTTP readiness reuses the visible folder poll, with a temporary shared-scheduler job for an explicitly started project's selected page when its folder is collapsed. Remembered custom ports remain probed.
- Added `WhimsyLocalProjectsUI.sys.mjs`, read-only console-error actors, and `content/whimsy-local-projects.css`. The drawer streams bounded UTF-8 stdout/stderr, marks error lines red, and copies this page's console errors plus log errors with project, cwd, command, and URL context. Navigation and private browsing prevent access to unrelated page errors or controls. New modules, CSS, strings, and the internal feature switch are registered in moz.build, jar.inc.mn, whimsy.ftl, features.yaml, and overlay.py; no Zen originals or engine files were edited.
- Added six tasks in registered `browser_whimsy_local_projects.js`: retained rows and copy; approval, cancellation, command/cwd scope, and pending changes; serialized Start/Restart/Stop and durable approval; port changes, UTF-8, and bounded logs; real UI clicks, console/clipboard isolation, private pages, navigation, light/dark screenshots, copy clipping, and AA contrast; and a real supervisor/grandchild group-stop fixture whose files stay in the test profile. Direct consumers for the owner's run: the new file, `browser_whimsy_live_folders_local_servers.js`, `browser_whimsy_live_folders_restart.js`, and `browser_whimsy_live_folders_restore.js`.
- Static validation only: Node syntax checks, tomllib manifest parsing/registration, Python AST parsing for overlay.py, and diff whitespace checking. Per the owner's instructions, no mach, builds, imports, tests, app runs, or commits were performed. Native discovery, group-stop behavior, browser tests, and light/dark screenshot inspection remain unverified until the owner runs them. All changes are left in `lane/w33-localdev` for the owner to commit.

## 2026-12-04 — W33 tidydl: tidy download names (uncommitted; owner validation pending)

- Reused the Undo toast's component and action style (`src/zen/whimsy/WhimsyUndo.sys.mjs:243`, `WhimsyZenToasts.sys.mjs:423`, and `content/whimsy-browser.css:5960`), the existing Downloads filename/second-line fields, and Settings' native `setting-control`/`moz-toggle` registration pattern (`content/whimsy-settings.js:3292`). Only the approved switch, `Renamed to “{name}”` with Undo, and `was {old name} · {size}` were added. Long rename messages wrap within the existing toast width. No generated Help entry or extra control was added.
- Added `WhimsyTidyDownloads.sys.mjs`, hooked from `WhimsyDownloads.init()`: a public Downloads API view processes successful completions once, skipping historical completed downloads and human-readable names. The existing AI provider/router receives bounded local PDF title/first-page text, plain text, or cheap TIFF/JPEG EXIF title/description fields, plus the originating page title and site. Whimsy's existing card/key redactor applies. No file upload, network document fetch, OCR, image rendering, location metadata, or new provider is used. PDF reads are capped at 8 MiB, image metadata reads at 256 KiB, text at 6,000 characters, and names at 60 code points plus a UTF-8 byte cap; unsupported files without a useful page title stay untouched.
- Renames preserve the extension, sanitize macOS filenames, use no-overwrite moves with ` 2`, ` 3`, and subsequent suffixes, update the Download target, notify the panel, and explicitly save the existing store (its serialization hash excludes the path). The old-name record survives serialization. Undo restores the original path, refusing to overwrite a later file there. Completion releases source-tab/window references. AI-off, feature-off, switch-off, private/hidden/locked source-tab context, missing source attribution, removal, and in-flight policy changes gate the work.
- New packaged files: `src/zen/whimsy/WhimsyTidyDownloads.sys.mjs`, `content/whimsy-download-text.html`, and `content/whimsy-download-text.mjs`; registration in `moz.build` and `jar.inc.mn`. Existing Whimsy Settings, browser CSS, prefs, strings, and `whimsy/overlay.py` changed. The Library's second-line hook was applied through overlay HOTFIXES, generating `src/zen/library/sections/ZenLibraryDownloadsSection.mjs`; it was not hand-edited. The overlay also generated the new feature default in `prefs/whimsy/features.yaml`.
- Added and registered `browser_whimsy_tidy_downloads.js`, using the existing fake provider and fake Download objects/files inside `useTempDownloadDir()`. Coverage includes detection, human names, actual PDF extraction, shared text redaction, rename/persistence/panel line/exact toast and switch copy/Undo, disabled gates, private-window downloads, locked and hidden source tabs, browsing-context/referrer-browser identity, URL fallback, unknown/closed/ambiguous sources, in-flight policy changes, repeated collision suffixes, occupied Undo paths, and cheap metadata. Includes default-width panel, toast, and Settings screenshots in light and dark, clipping checks, and a filled Undo-button contrast assertion. Manifest defaults disable automatic naming in other tests to protect their provider stubs; this file explicitly enables it and checks the product default.
- Static validation only: five JS/module files pass `node --check`; `browser.toml` parses with `tomllib` and registers the new file; `overlay.py` parses with Python's AST parser; `git diff --check` passes. `python3 whimsy/overlay.py apply` reported 0 problems and 0 not applied. No mach, build, import, browser/consumer test, verify, app launch, or commit was run, per the owner. PDF.js extraction in the hidden privileged frame, native panel refresh, Settings interaction, and screenshots remain unverified until the owner's run. No wait loops or background jobs remain. A read-only `ps` query was sandbox-denied; no workaround was attempted.
- Privacy correction: “Off limits to AI” is the existing `WhimsyAIContext.isOffLimits(tab)` policy for private tabs, locked spaces, and hidden spaces. Automatic naming uses that policy and no site-list preference. Unknown source tabs fail closed. Undo leaves the current name intact when the original path has been reused; no additional UI was added for that case.
- Direct consumer files found by searching the touched module, Settings script, stylesheet, Library module, and string resource names: `browser_whimsy_settings_strings.js`, `browser_whimsy_ai_settings.js`, `browser_whimsy_ai_providers.js`, `browser_whimsy_media_notes_idle.js`, `browser_whimsy_vpn_controls.js`, `browser_whimsy_lazy_sheets.js`, `browser_whimsy_command_registry.js`, `browser_whimsy_command_context.js`, `browser_whimsy_downloads.js`, `browser_whimsy_element_inspector.js`, `browser_whimsy_keyboard_conflicts.js`, `browser_whimsy_chat_motion.js`, `browser_whimsy_designfix_copy.js`, `browser_whimsy_menus_review.js`, `browser_whimsy_screens_3.js`, `browser_whimsy_private_space_name.js`, `browser_whimsy_screens_2.js`, `browser_whimsy_cmdbar_updates.js`, `browser_whimsy_split_row_menu.js`, `browser_whimsy_legacy.js`, `browser_whimsy_split_pane_menu.js`, `browser_whimsy_field_editor.js`, `browser_whimsy_menu_prefs_nesting.js`, `browser_whimsy_font_inspector.js`, `browser_whimsy_ai_page_edits.js`, `browser_whimsy_settings_search.js`, and `browser_whimsy_restore_tab_label.js`. Also run `browser_whimsy_zen_toasts.js` for the shared toast component. None was run by the worker. Changes remain in `lane/w33-tidydl` for the owner to commit.

## 2026-12-04 — W33 tidydl: source-tab privacy correction (uncommitted)

- Removed the invented domain-exclusion preference and its observer, parser, and pref-based tests. `WhimsyTidyDownloads` refuses `download.source.isPrivate` and private loading principals, resolves the source browsing context or referrer browser first, and otherwise requires a unique source/referrer URL match across browser windows. Missing, closed, discarded, or ambiguous source tabs are off limits; an unrelated same-URL tab cannot replace an identified source or establish permission from foreground-window status alone.
- Uses the shared `WhimsyAIContext.isOffLimits(tab)` policy at attribution, completion, after local extraction, after the provider answer, and immediately before the disk move. Locked and hidden sources send no AI requests and keep their filenames. Closing or locking the source during an AI request prevents renaming.
- Updated the existing regression file for private windows, private-source flags, locked spaces, hidden spaces, source identity precedence, URL fallback, unknown/closed/ambiguous sources, locking before completion or during extraction, and policy changes while awaiting AI. Existing naming tests now provide an identifiable source tab.
- Only syntax and whitespace checks were run for this correction; no mach, builds, imports, tests, app launches, or commits. All prior tidy-downloads work remains uncommitted on `lane/w33-tidydl`. No Zen originals or engine files were edited for this correction.

## 2026-12-05 — W33 tidydl: lane failure corrections

- Read `20261205-032117/test-p1.log`, including context before every failure. The first PDF completion consumes the full 15-second local-read timeout, then the provider receives empty file text through the catch/fallback. Reworked the product startup path: the offscreen extraction frame no longer uses `display:none`; its module exposes the entry point before importing PDF.js; PDF.js uses its bundled loopback parser instead of waiting for a privileged frame's worker startup/transfer handshake. Added packaged CMap and standard-font URLs for PDFs that need them. The parent races both frame loading and extraction against cancellation and always removes the frame. Browser confirmation of the original stalled stage and the replacement frame path remains pending.
- The existing `tidy-download-library-status` overlay hotfix already supplies the old-name/size text to Zen's real `#statusText` renderer. Tests now open Zen's Library on Downloads, select the real `.whimsyDownload` row, assert the new title and exact `was … · size` text, check Undo there, and capture the Library at its normal width in both schemes. No Zen source or overlay hotfix was changed.
- Settings uses group id `downloads` inside `paneDownloads`; the failing test navigated to obsolete `#general-downloads`. It now opens `about:preferences#downloads` and waits for the mounted group before using it.
- Renamed the test helper `finish(download)` to `completeDownload(download)`: the old global declaration shadowed the harness's own `finish()` and produced the final undefined-download exception/whole-file timeout. Every task now closes Library/toasts in `finally`; Library helpers restore the prior section, and manual tab/provider cleanup also covers setup failures. Added a real extractor regression with a five-second bound and cancellation-during-frame-load cleanup assertions. The existing private/locked/hidden/unknown/closed/ambiguous-source policy and all product off-limits checks remain unchanged.
- Validation: JS syntax and `git diff --check` pass; `overlay.py check` reports 0 problems and 0 not applied. A direct Node smoke check runs the actual product extractor with the shared engine's bundled PDF.js (only local URL resolution/DOM globals supplied), returning both the real fixture's PDF title and first-page text; pre-aborted and malformed PDFs reject promptly. This does not verify Gecko frame loading or rendered UI. Precheck reports only missing engine strings in this engine-less worktree (`npm run import:strings` required by the owning lane runner), and requests `BUILD: faster`. A read-only xpcshell probe exited 139 with a sandbox/Launch Services notification failure; no mach/import/build/browser harness or verify was run. No files outside this worktree were changed except temporary smoke-check files under `/tmp`.
- Corrections remain uncommitted on `lane/w33-tidydl`: path-specific `git add` was denied because the shared repository's `.git/worktrees/w33-tidydl/index.lock` is outside this workspace's writable roots. No branch switch or permissions workaround was attempted.
## 2026-12-04 — W33 tabhint: Tab enters a site's bang search

- Added the approved first-site-row hint: the existing `kbd.whimsy-cmdbar-key`
  (`content/whimsy-cmdbar-ai.css:118`) reads `Tab`, followed by `to search
  YouTube` (catalog site name). The hint aligns at the row's trailing edge;
  its text stays intact while the existing title/URL region can shrink. No
  new control, setting, or other command-bar copy. Uses the existing
  `whimsy.feature.offline-bangs` switch.
- Plain Tab on that selected first visible navigation/tab row enters the
  native `#urlbar-search-mode-indicator`, whose existing accent/on-accent
  styling is in `content/whimsy-browser.css:8673`. The chip reads `YouTube`,
  the field clears (including a native autofilled prefix), and its placeholder
  reads `Search YouTube`. The existing bang provider encodes subsequent
  queries into the saved site's URL directly. Other rows, unselected rows,
  Shift+Tab, other modified Tabs, non-bang sites, and existing search modes
  retain their native behavior. The shared view serves the command bar and
  address bar; native per-tab mode storage also isolates windows.
- Matching walks the actual saved bang catalog, with exact hosts, optional
  www, and exact ports. Catalog order chooses among aliases/search services
  sharing a host. Added display-name metadata for bundled destinations;
  custom destinations use their host. Empty, invalid, and disabled catalogs
  offer no hint. Query changes clear stale hints before results arrive.
- Gecko changes are exclusively the existing Whimsy-owned UrlbarInputBase
  and UrlbarView patches. No Zen originals or engine files were edited.
- Added and registered `browser_whimsy_bang_tab_hint.js`: exact keycap/hint/
  chip/placeholder copy, top-row-only rendering, native Tab fallbacks,
  autofill clearing, live row reuse, catalog overrides/removal/corruption,
  encoded site queries, real local-server navigation, private windows,
  per-tab state, and light/dark contrast, clipping, and screenshot cases.
- Static validation: JS/module syntax checks and tomllib manifest parsing
  passed. Both combined overlay patches apply to temporary copies of the
  post-Zen source and reproduce the reviewed modules. `git diff --check`
  passed. No mach, builds, browser tests, imports, app runs, commits,
  background jobs, or wait loops. Changes remain on lane/w33-tabhint.
- Owner validation remains: run the new file, existing `browser_whimsy_bangs.js`,
  `browser_whimsy_command_bar_dedup.js`, `browser_whimsy_command_bar_extras.js`,
  `browser_whimsy_command_ranking.js`, `browser_whimsy_private_command_bar.js`,
  `browser_whimsy_tab_search_spaces.js`, `browser_whimsy_cmdbar_motion.js`,
  and `browser_whimsy_screens.js`. Other direct stylesheet/source consumers
  found by name: chat_motion, lazy_sheets, media_notes_idle, and font_inspector.
  Inspect the new file's `w33-bang-tab-hint-{light,dark}.png` and
  `w33-bang-tab-mode-{light,dark}.png` exports with WHIMSY_SHOTS. Runtime
  behavior and default-width light/dark appearance are not yet verified.

## 2026-12-05 — W33 tabhint: preserve site-mode bang results

- Compared `d92f7283^1..d92f7283`: no urlbar/provider, pref, or shared
  test-head changes. The merged pinned-sublabel and engine-paint changes do
  not introduce the missing-row filter; the earlier green result cannot be
  attributed to a source difference in those paths.
- Read the lines before both failures in the owner's `20261205-154544`
  `test-p1.log`: navigation rows, Tab handling, native chip and placeholder
  all pass. Only queries inside the new bang search mode lose their rows.
  `Query.add()` treats any mode without `engineName` as local and drops its
  non-autofill heuristic (also on empty input). WhimsyBangs is the highest
  priority provider, so nothing remains. Ordinary `!bang` queries have no
  search mode and bypass that filter, explaining the existing bangs pass.
- Fixed the product through `overlay.py` HOTFIXES applied to Zen's provider
  patch: only WhimsyBangs results in a bang mode bypass this filter. Other
  local modes and providers keep their existing behavior. No engine or Zen
  original was hand-edited. The exception also keeps the initial home-page
  row after Tab, avoiding an empty view and a deferred close/revert.
- Strengthened the existing browser regression to require that initial
  heuristic row in normal/private windows and the typed-query heuristic.
  No builds, mach, imports, or tests run, per owner instruction. Validation
  is limited to syntax, patch applicability, and whitespace review.
- Commit blocked by workspace permissions: explicit-path `git add` cannot
  create the linked worktree's index lock under the main repository's
  `.git/worktrees/w33-tabhint/`. The four changed files remain unstaged.
## 2026-12-04 — W33 Meet: prefer the site's automatic Document PiP

- Investigated Gecko 159's MediaSession, Document PiP, and video PiP: Document PiP exists, but enterpictureinpicture is absent and requestWindow requires activation. Added five engine overlay patches accepting the action and providing a ChromeOnly, asynchronous MediaSession dispatch with a one-use, callback-scoped Document PiP exemption. No general transient activation or OS media-key mapping is added.
- WhimsyCallPip asks the site's handler once per departure before video fallback. Automatic site windows close on returning, ending capture, or teardown; manually opened site windows remain owned by the user. Attempt identity, visibility-event waiting, and cancellation cover pending dispatches and rapid returns. No UA spoofing, site lists, original Zen/engine edits, or browser controls.
- Video fallback prefers speaking labels and tile outlines/colored borders/shadows before size, retains the current tile on exact ties, and keeps the 1500 ms hold. The heuristic cannot reliably identify every site's participant; decorative rings can be false positives, and unlabeled canvas indicators or mixed-audio SFUs remain limitations.
- Added and registered browser_whimsy_call_pip_document.js and whimsy_call_auto_pip.html, covering actual handler/Document PiP dispatch, return closure, one-use permission, no leaked activation, failed/missing-handler fallback, equal-size speaking cues, hold/same-window behavior, cancellation, feature-off behavior, manual-window preservation, and ended capture.
- Static syntax, tomllib/fixture registration, whitespace, and combined git apply --check in ~/Repos/whimsy/engine pass. No builds, tests, imports, commits, or app runs were performed, per the owner. Changes remain uncommitted on lane/w33-meetpip. C++ compilation and browser behavior remain unverified.
- Findings, design, files, source links, consumer suites, and risks: docs/whimsy/W33-MEETPIP.md. Google documents Meet PiP as Chrome-only; current Firefox registration is unknown without a live Meet session. Native Document PiP focus/placement is inherited from Gecko and needs runtime review.

## 2026-12-05 — W33 Meet Document PiP teardown hang

- Traced the owner's `20261205-154817/test-p1.log`: all 36 assertions pass and the final task leaves at 0:21.92 after `returnToCall()` selects the call tab. The file's cleanup then awaits `BrowserTestUtils.switchTab(gBrowser, call)` again. BrowserTestUtils installs a one-shot TabSwitched/TabSwitchDone listener even for the selected tab; selecting it again emits no switch event, so this exact await never resolves. The harness awaits cleanup functions without a per-cleanup timeout. The merge changed neither this test nor its shared head; no product window/state leak is established by this hang.
- Removed the redundant cleanup switch; stopping capture and closing Document PiP works in the background too. Registered resource ownership before tab loading/capture, tracked every window opened during the fixture (including manual Document PiP and opening video players), and remove both tabs before closing remaining windows so the opener cannot recreate a player. Each cleanup action logs its phase, has a 10-second bound, reports failures, and continues releasing remaining resources. Window observer and timeout handles are removed on completion/failure.
- `node --check` for the changed test and `git diff --check` pass. No builds, mach, imports, browser/app runs, or tests were run, per the owner. Only the Whimsy-owned regression and this log changed; runtime confirmation remains for the owner's harness.

## 2026-12-06 — Puzzle button opens only Whimsy's extensions panel

- Confirmed Firefox's delegated navigator-toolbox mousedown/keypress handlers
  call gUnifiedExtensions.togglePanel before Whimsy's click/command handlers;
  Whimsy's existing mousedown branch had no registered listener.
- WhimsyWebKit now captures left mousedown and Space/Enter keypress, stops
  Firefox's handlers, and toggles once. Follow-up click/command events are
  consumed without toggling. Mouse exclusions match Firefox (non-left buttons
  and Ctrl on macOS); unavailable engine UI passes through unchanged. Both
  added listeners are removed on unload. No Zen or engine files were edited.
- Added a browser regression with a real synthesized mouse click sequence,
  repeated clicks, Space and Enter. It awaits popupshown/popuphidden, checks
  Whimsy's open/closed state and Firefox's closed state, and restores the
  button's visibility and popup state on cleanup.
- Both changed JavaScript files pass node --check; git diff --check passes.
  python3 whimsy/precheck.py checked the two code files and reported only
  the expected worktree failure, "Zen strings are not in the engine (menus
  will be blank): run npm run import:strings"; BUILD: faster.
  No mach, builds, imports, browser tests, or commits, per owner instruction.
- 2026-12-06 W33 perf: reconstructed stdlib fresh-profile benchmark kit in whimsy/tools/perf/ (baseline table, public-host pages, isolated cleanup, footprint/RSS and idle fallback labels, optional Speedometer); made mn.py importable, replaced the launch reference with documented quiet prefs; py_compile and --help checked, no mach/browser launch/commit; runtime validation remains with owner.

## 2026-12-07 — W33 benchmark measurement corrections

- Read the perf README, handoff baseline and every saved scratchpad bench JSON/Markdown result. Speedometer's errored runs already contain scores; the saved files have no traceback. Added future exception tracebacks and preserved completed measurements through cleanup failures.
- Footprint parses current `phys_footprint` with bare bytes/B/KB/MB (and binary units), excludes peak/TOTAL, batches repeated `-p` and retries individual queries if necessary. Missing/denied ledgers produce explicit per-run errors and null footprint, with RSS in separate rows at every tab count. Commands, raw output and per-PID bytes remain in JSON.
- Idle explicitly sums second-sample CPU and IDLEW/60 once; the old implementation already used this arithmetic, and the saved output really contains only a few IDLEW events. Enumerate full process groups and recursive descendants with `ps -A`, capture top without a stale PID filter, and retain per-PID counters and before/after identities. Process churn/unavailable counters retain the labeled CPU fallback and null wakeups.
- Replaced killpg with individual owned-PID signals after start-identity checks; retain helper identities across parent exit, ignore gone PIDs, record live permission failures and profile/socket cleanup diagnostics, and preserve original exceptions/scores. Speedometer context restoration and completed page-observer cleanup cannot discard a result.
- FCP uses content navigation-relative startTime plus open-to-navigation delay aligned through three frame-message monotonic clock exchanges; reject poor alignment and label browser-specific content MozAfterPaint receipt fallback. Retry a loaded/no-FCP sample once, closing the prior tab; retain every attempt, method and clock uncertainty.
- Added `--label` and `compare.py A.json B.json [baseline.md]`: one four-column Markdown table with medians/ranges/n and B/A, optional historical reference rows matched by app metadata, and no old RSS-fallback-as-footprint comparison. Updated README for schema 2 and all methods.
- Validation: py_compile and both --help commands; offline unittest regressions; replay of all 17 saved idle samples; comparison CLI against saved Whimsy/Firefox JSON with the handoff baseline; syntax parsing of six embedded JS snippets; git diff --check. No mach/build/verify, browser launch, import, commit or publish. Browser runtime validation remains with the owner.

## 2026-12-07 — W33 cookie-banner lazy content loading

- Replaced the always-injected fallback/Autoconsent pair with a roughly 4.3 KB document_start bootstrap, still in all real HTTP(S) frames and with neither match_origin_as_fallback nor match_about_blank. No changes to Zen, engine files, the vendored library, or the existing module's new-tab fix.
- Background filters compact rules per frame and uses Autoconsent's decoder to retain detection/prehide signals only. CSS checks are grouped after individual syntax validation; XPath, selector-chain hosts, nested branches, dynamic CMP selectors/URLs, and Cookiebot/__cmp/GDPR_LC APIs are covered. Unknown future selectorless detectors conservatively load eagerly. Empty filtered rules return without further work.
- Bootstrap applies the same prehide style id/declarations and 2-second fail-open before requesting full scripts. Mutation checks last for the document lifetime (Autoconsent has 20 retries, a 500 ms minimum gap, and 60-second mutation waits). API existence alone is polled every 500 ms; full load or pagehide stops detection, with BFCache restoration supported. executeScript uses the requesting documentId and injectImmediately so a navigation cannot redirect the load into a new about:blank document.
- Fallback implementation is unchanged: it activates after Autoconsent's first unsuccessful pass (started/findCmpAttempts=2 or nothingDetected) and yields to known CMPs. Cookie/consent/privacy-choice text anywhere in the document is a conservative loading signal, preserving its unknown-notice trigger; Admiral text covers that dynamic CMP's non-selector detector. This may load on false positives such as inline source mentioning cookies.
- Extended browser_whimsy_cookie_banners.js with an instrumented test-extension copy of the actual packaged code: full-script execution marker, ordinary initial/mutated page remains lazy, known CMP prehide before full execution and through rejection, late selector-only CMP, and frame-only CMP rejection in a cross-origin iframe. Updated browser.toml and cookie_banner.html; added cookie_banner_none.html and cookie_banner_frame.html. browser_whimsy_cookie_banner_fallback.js remains an unchanged consumer to rerun.
- Validation: 6,145 offline assertions against all 1,530 vendored rules and a VM/API harness passed (signal preservation, null/eager plans, chains/XPath/branches, >20-minute late mutation, API-only and unknown-notice signals, coalescing, prehide/failure cleanup, BFCache, and document targeting). JavaScript syntax, JSON/TOML parsing, and git diff --check pass. Precheck checked 10 files and failed only on the existing worktree issue: Zen strings are not in the engine; BUILD: faster. No mach/build/import/browser-test/commit was run. The documented /tmp/w13/w24run.sh runner is absent; browser tests, compositor first-paint behavior, and the 20-tab memory improvement still need owner validation. Expected savings: remove the heavy runner and decoded opt-out rules from ordinary processes; retain one sandbox, CSS, and a ~74 KB detection plan per top frame, so exact MB savings are not yet measured.

## 2026-12-07 — W33 bounded cookie-bootstrap detection (review follow-up)

- Removed the document-lifetime API interval, visibility listener, attribute observation, and character-data observation from bootstrap.js. Watch starts at document_start; the childList/subtree observer remains only until load + 60 seconds. Expiry/pagehide cancels every timeout, disconnects observation, removes prehide CSS and lifecycle listeners, and clears pending node references. Only pageshow remains to restart a bounded window on persisted BFCache restoration. A successful full-script handoff removes that listener too.
- Checks use one 500 ms trailing timeout per burst, including initial/DOMContentLoaded/load signals. Three single load-relative checkpoints at +1/+3/+10 seconds enqueue checks (normally executed at +1.5/+3.5/+10.5 seconds on an idle page). A single +60-second deadline cancels pending work. Prehide remains immediate with its separate 2-second fail-open. No polling; API existence is read only within these checks.
- Mutation callbacks queue at most 256 added roots without reading page text. The throttled check scans at most 20,480 UTF-16 characters and 512 visited nodes from additions, never whole-document text. DOMContentLoaded and load request the only full-text passes, coalesced within a throttle period. Ignore script/style/noscript content, including the prehide stylesheet's own cookie-related selectors, to prevent self-triggered eager loading.
- browser_whimsy_cookie_banners.js instruments only its test-extension copy to track real pending timeout callbacks and native observer state. A test-only message shortens checkpoints to 100/200/300 ms and expiry to 800 ms; the production bootstrap exposes no override/listener. Added cookie_banner_none.html assertions for zero timers, disconnected observer, no full script, and no work after expiry.
- Saved the previously temporary offline audit as whimsy/tests/test_cookie_bootstrap.mjs. It passes 6,180 assertions covering all 1,530 vendored rules, exact checkpoint/expiry timing, 500 ms mutation throttling, bounded added-text traversal, no mutation full-text reads, API checkpoint-only detection, late-window CMPs, pagehide/BFCache cleanup, and the actual browser-test instrumentation/override. JS syntax, JSON/TOML parsing, and git diff --check pass.
- Residual cost: one ~6.6 KB bootstrap, sandbox, filtered detection plan (~74 KB serialized for an ordinary top frame), and pageshow closure remain. During the bounded watch, selector/API scans occur at most twice per second when triggered; idle pages get only initial/lifecycle/checkpoint checks, prehide cleanup, and expiry. After expiry there are zero pending timers, zero active observers, and zero callbacks on DOM updates. Exact memory/idle wakeup benchmarks and browser tests remain unmeasured. Browser consumers to run externally: browser_whimsy_cookie_banners.js and browser_whimsy_cookie_banner_fallback.js. No mach/build/import/verify/browser launch/commit or Zen/engine edit.

## 2026-12-07 — W33 newwin static audit (uncommitted; runtime checks unavailable)

- Traced first-paint window lifecycle, Zen before-show restore, preloads,
  DOMContentLoaded/load handlers, and all 177 Whimsy dispatcher steps.
  Full audit, ranked candidates, proposed Zen-only HOTFIXes, feature gates,
  consumer tests, and limitations: docs/whimsy/NEW-WINDOW-AUDIT.md.
- Found the unconditional 426 KB Whimsy Fluent resource on the initial
  synchronous layout-blocking localization path. Kept the existing Feedback
  label in whimsy-startup.ftl and add the full bundle at Whimsy's existing
  post-paint hook before any feature UI. Changed overlay hook/HOTFIX and
  applied overlay.py; no Zen original hand edits or Zen performance changes.
- Deferred Library section modules to the existing idle tier. All relevant
  features off leaves only temporary pref observers; live enable loads once,
  unload removes watchers, and section add/remove stays live.
- Extended only browser_whimsy_lazy_init.js: bootstrap/full localization
  timing, idle Library UI, disabled no-load, live enable once, and disable.
- JS syntax, TOML, whitespace, 10-assertion Library VM harness, overlay
  migration/idempotence fixtures, and resource no-duplicate check pass.
  Overlay apply: 0 problems / 0 not applied. Precheck's remaining issue is
  absent imported Zen strings (this worktree has no engine).
- No mach, import, build, browser tests, benchmark, commit, or wait loop.
  /tmp/w13/w24run.sh and /tmp/w13/mt.sh are absent; all consumer tests remain
  unrun. Shared engine was read only for lifecycle/native API evidence.
  No measured speedup or green lane claimed.
## 2026-12-07 — W33 local C/C++ PGO and ThinLTO

- Added an idempotent, replaceable mozconfig block through `whimsy/overlay.py`: generation takes priority; otherwise a saved `~/.whimsy-pgo/merged.profdata` enables C/C++ thin LTO and PGO with an optional jarlog; no profile or `WHIMSY_NO_OPT=1` retains ordinary lane mode. Both optimized modes tune the aarch64 Mac for Apple M1, cap make/Cargo at two jobs, force ld64.lld with two threads and one ThinLTO backend, and override Gecko's separate release Rust `-Clto` with trailing `CARGO_RUSTCFLAGS=-Clto=off`. Added make exports as well as shell exports because Gecko only carries mk_add_options exports into `.mozconfig.mk`. No cross-language optimization. Guarded Zen's later x86_64 release LTO override through the overlay too. The two configs files changed only by `overlay.py apply`.
- Added executable `whimsy/tools/pgo.sh`: self-queues through lock.sh; requires native arm64, the main clean checkout, the one canonical objdir, bootstrap llvm-profdata, and 12 GiB free before each full build. Prechecks/imports current sources, generates the normal Surfer config, validates objdir selection before configuring, builds instrumentation, stages packed omnijars without a DMG, runs Gecko training in an isolated directory inside that objdir, explicitly merges with two threads, publishes the profile/jarlog, removes raw/staged/temp output, and explicitly configures/builds normally. Invalidates build provenance before touching binaries and records it only after a successful final build with unchanged source. Generation exists only in individual command environments. Failure/handled-signal cleanup does not attempt another build; a failed run can leave instrumented binaries and requires a retry or full normal rebuild before shipping.
- Documented regeneration after Zen changes or monthly, compatible stale profiles, memory/disk limits, failure recovery, and WHIMSY_NO_OPT fallback in `whimsy/tools/README.md` and `docs/whimsy/HANDOFF.md`. Stable-mode frontend lanes keep `mach build faster`; no per-lane training or second objdir.
- Added `whimsy/tests/test_overlay_mozconfig.py`: six passing engine-free tests evaluate the real common + macOS shell configs for all three states, opt-out, generation precedence, optional jarlog, paths with spaces, effective release overrides on both Mac architectures, make/Cargo/linker limits, and idempotence/stale-block repair. Python compilation, both embedded Python command parses, zsh syntax, and whitespace checks pass. Overlay apply/check report 0 problems and 0 not applied. Precheck reports only missing Zen engine strings because this worktree has no engine directory, and requests BUILD: full. The existing tooling suite plus the new tests ran 61 tests: 58 passed, two localhost proxy setup errors were sandbox socket-binding denials, and one queue descendant cleanup assertion failed with process enumeration unavailable. Those unrelated tests were not changed; no permission workaround attempted.
- Read the shared engine under `~/Repos/whimsy/engine` only. Confirmed that MOZ_LTO_JOBS is not read here, the bundled ld64.lld supports --threads/--thinlto-jobs, explicit profile flags avoid mach's automatic second objdir, and profileserver controls raw output by cwd, takes JARLOG_FILE, and merges automatically only if LLVM_PROFDATA is set (the script omits it just for training and merges explicitly afterward). Actual PGO runtime, new peak memory/disk, and performance remain unmeasured. Read-only sizing: current objdir about 15.0 GiB, including about 7.4 GiB target Rust output and 1.1 GiB dist; free space about 14.3 GiB at inspection. No mach, build, import, verification harness, browser/app launch, commit, publish, or installation was run. Changes remain on lane/w33-optbuild.

## 2026-12-07 — W33 late CMP root-cause fix

- Root cause is selector grouping, not late Autoconsent initialization. The vendored `google-consent-standalone` rule contains `a[href^="https://policies.google.com/technologies/cookies"` without a closing bracket (`autoconsent/compact-rules.json:1`). Gecko's querySelector accepts it alone via EOF recovery. `bootstrap-rules.mjs:50` therefore classified it as valid, but the former comma join produced a SyntaxError for the entire CSS query. `bootstrap.js:56` catches that exception and returns false; the childList/500 ms check (`:125`, `:132`) cannot reach `load()` (`:118`) on selector-only additions. The ordinary URL's filtered main-frame plan does retain `#cookie-notice` and the dfactory detector; URL/frame filtering is not at fault. The passing known-CMP fixture contains “We use cookies”, which independently triggers `bootstrap.js:120`, masking the broken selector group. Expected old late-page stage is checks > 0, loads = 0, full = false, choice = null; the original timeout did not capture those values, so this is a source/parser deduction rather than a recorded browser snapshot.
- Product fix (`bootstrap-rules.mjs:60`): validate the combined query, recursively split groups that fail parsing, and retain independently usable EOF-recovered vendor selectors. No vendor edits or site exceptions. The actual top-frame plan has 15 total queries (CSS plus XPath), not 1,281 individual selector calls; subframe has one. Real Gecko parsing confirms every emitted CSS query parses and the late markup matches.
- Traced the downstream path in offline harnesses: `background.js:64` receives the load, targets the requesting documentId, and successfully checks executeScript results; `autoconsent/content.js:3966` calls start immediately for readyState complete. The actual bundled content script, using the actual filtered rules/config with transport/DOM geometry stubs, reaches first findCmp, detects dfactory-cookie-notice, enters runningOptOut, and clicks Reject for both loading and complete documents. No missed load/DOMContentLoaded event. These are offline transport/runner checks, not a new live Firefox browser-test pass.
- Browser test now includes checks, loads, full, choice, injection readyState, and runner state in timeout errors (`browser_whimsy_cookie_banners.js:233`); late injection explicitly asserts complete. Kept the 5-second condition deadline: 500 ms bootstrap throttle + up to 500 ms idle scheduling + 1-second first-pass eval response deadlines leave headroom. The fixture's button already exists, so the rule's 10-second waitForElement limit is not consumed. A longer deadline would not fix the old selector failure.
- Validation: `node whimsy/tests/test_cookie_bootstrap.mjs` passes 6,197 assertions, including the grouping regression, real filtered late-document handoff, actual content-bundle early/late execution, and document-targeted background injection. New `whimsy/tests/test_cookie_selectors.js` runs the actual planner and vendored decoder with the built Gecko DOM parser: original HEAD grouping fails “every actual grouped CSS query must parse”; fixed grouping prints PASS 16 assertions. Command: existing `engine/obj-aarch64-apple-darwin/dist/bin/xpcshell -g engine/obj-aarch64-apple-darwin/dist/Whimsy.app/Contents/Resources whimsy/tests/test_cookie_selectors.js` from this lane, with both engine paths rooted in ~/Repos/whimsy. The standalone process nevertheless exits 139 alongside a macOS LaunchServices `_LSModifyNotification` failure, including for trivial probes; parser assertion output is evidence, not a green process exit.
- Changed JS syntax checks, browser.toml parsing, and diff whitespace checks pass. Precheck exits 1 only for the existing absent engine strings in this worktree (BUILD: faster); no import/build was run. Browser consumers still need the owner's queued rerun: browser_whimsy_cookie_banners.js and browser_whimsy_cookie_banner_fallback.js. The documented /tmp/w13/w24run.sh runner is absent. No mach/build/import, Zen/engine edits, commit, install, or publish. Process listing and vfail.py's attempt to write failed.txt beside the external land log were sandbox-denied; no workaround attempted.
## 2026-12-07 — W33 Glance promotion selection and MRU

- Traced 1924bfb9 and b9c469c8: the former's removed wrapper was deliberately replaced by the current overlay insertion-before-periphery fix. Existing tests opened synthetic new Glances, repaired MRU by selecting another tab before Ctrl+Tab, and never clicked the parent. Real links also use BrowserDOMWindow's existing-tab Glance route.
- Added two overlay HOTFIXES, applied with overlay.py (no hand-edited Zen originals): remove Glance creation's unconditional parent logical selection, and invoke WhimsyGlance.selectExpandedTab during promotion before animation awaits. The helper reconciles parent/child logical flags and browser selection, invalidates caches, and immediately attaches the newly eligible expanded tab to initialized MRU. Applies to pins, Essentials, and normal parents without new UI or prefs.
- Expanded browser_whimsy_glance_expand_switch.js with real link and expand-button clicks, pinned/Essential/normal parents in a space with two normal tabs, immediate selectedTab/unique-selection assertions, first quick Ctrl+Tab without prior programmatic selection, held-key visible-switcher coverage, real parent and title clicks with no-rename assertions, and history-refresh coverage. Kept the previous five cases.
- `node --test whimsy/tests/test_glance_expand.mjs`: 10 passed, 0 failed. Executes actual old/fixed Zen creation/promotion code with modeled browser guards and DOM/MRU storage. Demonstrates the dual-selection and absent-MRU defects, and repairs stale selected-attribute disagreement. Syntax, Python AST, browser.toml, and diff-whitespace checks pass. Overlay apply and check: 0 problems, 0 not applied. Precheck exits 1 only for missing engine strings in this engine-less worktree (BUILD: faster).
- Full evidence, file:line references, pending consumer list, and built-browser confirmation steps are in docs/whimsy/W33-GLANCEPIN.md. Browser verification remains pending per explicit no-mach/no-build instructions. The normal-tabs move ordinarily repairs duplicate flags, so the creation defect alone does not prove the full owner's post-expansion failure; the report distinguishes demonstrated source defects from the still-unrun owner reproduction. No import, build, browser harness, commit, install, or publish.

## 2026-12-07 — W33 Glance Essential click follow-up

- Read all supplied lane log summaries and the complete Essential subtest region. The land's expand/switch file is 135/137; only the first Essential parent mouse click and its page assertion fail. All prior keyboard switches pass. Across seven files the land is 214 pass / 2 fail. The log has no live DOM/hit-test snapshot; no claim that the test clicks the wrong element.
- Found the actual interception in WhimsySidePanel's window-capture mousedown/click handlers: a default-on, unselected Essential opens as a popover without changing selectedTab. The prior selectExpandedTab clears logical flags but does not tell this route that clicking back from a promoted Glance should select its full-page parent. Zen's pinned handler only handles middle-click; the overlay moves the child into the active normal strip, not the Essential into another space.
- Product fix: hand the promoted Essential child/parent pair from WhimsyGlance to the existing side-panel manager. Weak references let that pair return through native mouse selection. Preserve saved routing, unrelated-page popover clicks, other tiles, and floating-Essential Glance restoration. Pinned and normal parents do not enter this handoff. Only Whimsy-owned modules changed; no Zen/engine edits or new overlay change needed.
- Kept the browser regression's existing expectations. Added explicit side-panels-on coverage, actual center hit-test/selection/route/DOM diagnostics, section/workspace assertions, and a real unrelated-page Essential click to prove popover defaults survive. Expanded the offline harness to execute actual side-panel capture handlers: the exact landed helper reproduces interception even with parent.selected false; all 16 tests pass after the fix, including pinned/normal and floating-parent coverage. Syntax, TOML, source equality, whitespace, and overlay check pass. Full evidence and file:line references: docs/whimsy/W33-GLANCEPIN.md.
- Precheck exits 1 only for missing imported Zen strings in this engine-less lane (BUILD: faster). No mach/build/import, browser harness, commit, install, or publish. Consumer browser reruns remain for the owner queue, including all six side-panel suites. Computer access was denied because approval is unavailable; no workaround attempted.

## 2026-12-07 — W33 WebKit copy routing and rounded animated overlays (uncommitted)

- Source-proven copy routing defect: `src/browser/base/content/zen-keysets.inc.xhtml:44` binds Cmd+Shift+C, but the former `WhimsyEngineTabs.collectReservedShortcuts` admitted only Control bindings. `WhimsyEngineWindow.mm`'s fallback classifies C/V/X/A/Z as editing keys without testing Shift. Thus a focused WKWebView kept Cmd+Shift+C instead of forwarding it to Gecko's keyset. Markdown's Option chord already fell through the broad Cmd fallback; Quote's Control chord was already discoverable. The URI path already hooks `browser.currentURI` to the engine state (`WhimsyEngineTabs._hookURI`) and `UrlbarInputBase-mjs.patch:249` reads that URI for `zenStrippedURI`; no speculative Copy consumer rewrite was made. This is source evidence, not a newly observed native browser trace.
- General routing fix in `WhimsyEngineTabs.sys.mjs:2365`: discover actual Cmd/Control/Option/function-key bindings, preserving native editor commands and internal display-only keys. Window wiring near `:2862` updates the native snapshot on key edits and late/rebound keysets. `WhimsyEngineWindow.mm:481` also compares the active-layout letter without modifiers so Option-composed characters can match bindings, retaining the original character comparison for symbolic bindings. No shortcut-specific hard-coded copy branch.
- Toast square evidence: `zen-popup.css:342` gives the actual toast 14px corners and an outer shadow, while the old collector emitted four-number rectangles and `WhimsyEngineWindow.mm` created opaque rectangular mask layers. That necessarily exposed Gecko's backdrop in transparent corners. `WhimsyZenToasts.sys.mjs:206` inserts a scale-zero toast and awaits Motion's spring; removal follows its exit animation (`:623`). The old observer did not watch style/class changes, and CSS animationend alone would not cover Web Animations. A stale/mid-motion hole was possible, but its exact owner-machine timing has not been recorded here.
- Product changes: `WhimsyEngineTabs.sys.mjs:2135` rejects ancestor-hidden/transparent, zero-size/transformed, offscreen, and fully overflow-clipped candidates; `:2195` sends uniform CSS corner radii scaled to the current border box for every painted overlay. Native `engine/WhimsyEngineWindow.h:39` and `.mm:170/:391` accept optional numeric radii and round paint-mask layers, keeping hit-only regions unchanged. WebKit `nsWhimsyWebKit.mm:202` and Chromium `nsWhimsyChromium.mm:699` use the shared record type. This requires a binaries build. The paint clip intentionally excludes the toast's external shadow; it does not unmask a rectangular backdrop to preserve that shadow. Existing per-corner/elliptical CSS shapes continue to use the rectangular fallback.
- Motion sync near `WhimsyEngineTabs.sys.mjs:2798`: coalesce mutations into one animation frame, watch relevant subtree style/class/text/visibility changes, sample finite active overlay Web Animations until their final frame, and handle CSS start/end/cancel events. No idle frame loop; infinite decorative animations do not sustain one. Observers, events, and pending frames are removed on unload.
- Middle square: the owner reports it gone. Kept the earlier panel-state fix and its capture-phase popuphidden regression. Native `SetFrame` reparses exclusions from scratch; `ParseExclusions` clears both vectors, and `SetWindowHoles` replaces an owner's records. No default middle exclusion was found in source. Added full selector/ancestor diagnostics, idle native centre-colour verification, and hidden-ancestor fixtures; actual window enumeration still awaits the headed run. No claim that an ancestor defect was the historical owner's middle square.
- Extended `browser_whimsy_webkit_overlays.js` (native task near `:136`, ancestor task near the end) and marked it macOS/whimsy-headed in browser.toml. It opens an actual loopback WebKit page, checks idle exclusions/native centre paint, starts from native firstResponder, checks plain/Markdown/Quote clipboard text and toasts, preserves page Cmd+A/C, verifies a late arbitrary Cmd+Shift+X binding and Cmd+L, checks final automatically-sent rounded rects and animated exit/removal in light/dark, samples the real native window's rounded corner while the toast remains open, and checks Zen Copy with Whimsy Copy disabled under reduced motion. The existing screenshot helper exports light/dark toast snapshots when WHIMSY_SHOTS is set; snapshots alone are not native compositor evidence.
- Validation: `node whimsy/tests/test_engine_overlays.mjs` passes 30 assertions using the real module and observer/scheduler source with explicit DOM/API fixtures (ancestor opacity/clipping/offscreen, rounded/scaled records, panel close, browser-vs-editor bindings, coalescing, final/cancelled motion, idle/infinite-animation termination, late keysets). All three changed/new JavaScript files pass node --check; browser.toml parses with tomllib; git diff --check passes. Precheck's sole problem is missing imported Zen strings in this worktree; it reports BUILD: binaries. No import, mach, build, browser test, app launch, commit, install, or publish was run. The documented /tmp/w13/w24run.sh and /tmp/w13/mt.sh are absent. Native compilation, the headed test, real-window selector inventory, and light/dark screenshot inspection remain unvalidated; this lane is not claimed green.
- Consumers discovered for the owner's queued run: browser_whimsy_webkit_overlays.js, browser_whimsy_webkit.js, browser_whimsy_webkit_gaps.js, browser_whimsy_webkit_cookies.js, browser_whimsy_webkit_drm.js, browser_whimsy_site_settings.js, and browser_whimsy_chromium_{engine,entry,netlog,offer,parity,spike,ui}.js. All edits are in Whimsy-owned code/tests and this log; no Zen original or Gecko engine tree was edited.

## 2026-12-07 — W33 review: page-first native engine shortcuts (uncommitted)

- Supersedes the preceding broad shortcut reservation fix; the toast/overlay collection, rounded paint mask, and animation scheduling are preserved. Removed both the broad JS collector rule and the native catch-all for Command chords. `WhimsyEngineTabs.sys.mjs:2368` reads the live keyset's `reserved` attribute, retaining Ctrl+Tab/Shift+Tab and Whimsy's existing Control bindings. Explicit reserved internal keys (notably macOS Quit) are included; editing commands are excluded. The source of truth in this Gecko checkout is `~/Repos/whimsy/engine/dom/events/GlobalKeyListener.cpp:73` and `:476`: true/false/unset reservation, with unset consulting `nsContentUtils::ShouldBlockReservedKeys` (`engine/dom/base/nsContentUtils.cpp:12919`). That uses DENY on the site's `shortcuts` permission, not a Command-letter list or a browser.reserveShortcuts pref. The collector uses that same permission manager rule against each engine tab's real URI/origin attributes, not parked about:blank; snapshots update on navigation, keyset/reserved edits, and permission changes. `MatchesReservedShortcut` retains the Option layout-character comparison because explicit reserved and Control+Option bindings still need it.
- WebKit unhandled path, source evidence (not a new runtime trace): upstream `Source/WebKit/UIProcess/mac/WebViewImpl.mm:6240` sends key equivalents to WebCore asynchronously and returns YES; `:5410`/`:5426` re-sends the original NSEvent through NSApp only when WebCore reports unhandled; `:6254` declines re-processing on that resend, and `:6295` invokes the superclass keyDown for a resent event. Primary source: https://github.com/WebKit/WebKit/blob/main/Source/WebKit/UIProcess/mac/WebViewImpl.mm . Whimsy previously had no host keyboard fallback. Added `nsWhimsyWebKit.mm:188` (subtree-first performKeyEquivalent; forward only on NO) and `:199` (keyDown bubbling up from WebKit). Do not use doCommandBySelector as an unhandled notification: WebKit also collects those commands before sending keydown to the page (`WebViewImpl.mm:5455`, `:5612`). The host's weak ChildView reference is set at `nsWhimsyWebKit.mm:2287` and cleared at `:2080`.
- Chromium has the same gap. The installed CEF header documents its pre-render callback at `~/Repos/whimsy-handoff/chromium/cef-dist/current/include/capi/cef_keyboard_handler_capi.h:67` and post-render/JS callback at `:82`/`:89`. CEF's Mac default unhandled handler only offers the event to the main menu (`libcef/browser/native/browser_platform_delegate_native_mac.mm:430`), not Gecko's XUL keysets. Primary source: https://github.com/chromiumembedded/cef/blob/master/libcef/browser/native/browser_platform_delegate_native_mac.mm . Whimsy registered neither keyboard callback previously. Added `nsWhimsyChromium.mm:3576` OnKeyEvent and registration at `:3698`/`:3710`; no pre-render interception of non-reserved shortcuts. It retains the native keydown and queues Gecko dispatch outside CefDoMessageLoopWork (as existing NotifyListener does), re-finding the tab and checking current focus before delivery. Returning handled suppresses CEF's additional native-menu fallback.
- Shared `WhimsyEngineWindow.mm:511` forwards a declined event directly to ChildView.keyDown, guards native window/focus ownership, keeps native Copy/Cut/Paste/Undo/Select All and their editor Shift variants in the engine, and allows declined Cmd+Shift+C to reach the browser. An event-local marker prevents multiple callbacks/responder paths from dispatching the same event twice; key repeats are distinct NSEvents. Browser-first reserved events still use the existing local monitor at `:577` and never reach the engine page. No copy-command special case or page script interception was added to product code.
- Regression tests: extended `browser_whimsy_webkit_overlays.js:136` to assert that normal/Markdown Copy URL and Cmd+L are not reserved, Control Quote and New Tab remain reserved, a dynamically removed reserved attribute reaches the native snapshot, an arbitrary unhandled binding runs once, and a page preventDefault handler receives Cmd+B, Cmd+K, and Cmd+Shift+C without invoking the browser command, changing the clipboard, or showing a toast. Cmd+T opens exactly one tab and is absent from the page's key log even with that handler. Plain field Cmd+A/C copies the selection. The existing real-URL/clipboard/toast/light-dark rounded-mask checks also assert that the page first saw the unhandled Cmd+Shift+C and that Copy URL ran once. Added equivalent CEF native routing/clipboard/toast/field-copy/New Tab coverage in `browser_whimsy_chromium_parity.js:449`. No sleeps or increased deadlines were added.
- Validation completed: `node whimsy/tests/test_engine_overlays.mjs` passes 33 assertions (the actual JS collector and scheduling source with DOM/API fixtures, including reservation policy and permission changes). `node --check` passes for the module, both changed browser tests, and the node test. browser.toml parses with tomllib; git diff --check passes. Precheck exits 1 solely for absent imported Zen strings in this worktree and reports BUILD: binaries. No import, mach, build, browser/app launch, browser test, screenshot capture, commit, install, or publish. Native compilation and both headed regression files are still unvalidated; this lane is not claimed green. A process-inventory ps command was sandbox-denied; no workaround attempted. Earlier consumer list still applies, with chromium_parity now directly extended. All previous uncommitted overlay work remains in place.
- w33/aliasfocus (code only, uncommitted): fixed the email-alias button remaining after an empty-page click. Root cause: WhimsyFieldButton treated every null relatedTarget as focus leaving for chrome, although a body click also has null relatedTarget while document.hasFocus() stays true. The shared helper now reconciles document.hasFocus() and the active element (including shadow roots) on the next turn after blur/focusout/focus, keeps the button during window/tab blur, and removes a stale button when page focus returns. Alias clicks explicitly mark the menu open; WhimsyEmailAliasesParent notifies the child on popuphidden or failed/refused opening to release that exception. Preserved the existing closed shadow root, trusted-click guard, mousedown preventDefault, filled-button styling (WhimsyFieldButton.sys.mjs:144), and positioning.
- w33/aliasfocus regressions: extended browser_whimsy_email_aliases.js with focus/body-click/null-relatedTarget/Shift+Tab/refocus coverage, real window blur/refocus with both retained and changed active elements, and menu dismissal clearing the focus exception. Menu tests now use synthesizeMouseAtCenter on the visible button host; fill coverage checks mousedown preserves the active field, the button survives the menu, and filling focuses the field and removes the button.
- w33/aliasfocus validation: node --check passes for all four changed JS/MJS files; git diff --check passes. precheck checked the four code/test files and failed only because Zen strings are not imported into this lane's engine (run npm run import:strings in integration). No import, engine/Zen edits, mach, build, browser run, visual screenshots, or commit performed per lane brief. Integration must run browser_whimsy_email_aliases.js plus consumers browser_whimsy_email_alias_command.js, browser_whimsy_totp_fill.js, browser_whimsy_totp_math.js, browser_whimsy_page_hub.js, browser_whimsy_screens_2.js, and browser_whimsy_screens_3.js; shared-helper TOTP behavior and light/dark visuals remain runtime-unverified.

## 2026-12-07 — W33 reserved Chromium Cmd+T land-red follow-up (uncommitted)

- Source rules out the proposed spike-path bypass: `WhimsyChromiumSpike.sys.mjs:348` calls `_openTab`; `WhimsyEngineTabs.sys.mjs:316`, `:906`, and `:1278` synchronize reservations on creation, location changes, and resume. Chromium's native setter (`chromium/nsWhimsyChromium.mm:5313`) parses that snapshot into the tab entry. Focus still requires a visible tab and a first responder descended from its host (`:4632`/`:4641`). The shared monitor already dispatches matching keys to ChildView and consumes them (`engine/WhimsyEngineWindow.mm:565`). The old harness timeout alone does not establish an empty list, a missed monitor, or page delivery: BrowserTestUtils.waitForNewTab without a target also waits for a non-blank location change (main checkout `engine/testing/mochitest/BrowserTestUtils/BrowserTestUtils.sys.mjs:818`). This is source evidence; the failed run had no reserved-list/focus/monitor trace.
- Closed the source-confirmed CEF routing gap: only the post-page callback had been registered. Added `OnPreKeyEvent` (`chromium/nsWhimsyChromium.mm:3601`, registration `:3732`) that consumes only a focused tab's matching reserved binding before Blink/JS. CEF's installed callback contract is `~/Repos/whimsy-handoff/chromium/cef-dist/current/include/capi/cef_keyboard_handler_capi.h:67`; its pre-render return-true path is also confirmed in upstream `libcef/browser/browser_contents_delegate.cc:274-285` (https://github.com/chromiumembedded/cef/blob/master/libcef/browser/browser_contents_delegate.cc). Both pre-render and unhandled callbacks retain the native event, queue Gecko outside the CEF pump, re-find the tab, and recheck focus. Non-reserved keys remain page-first. No broad Command fallback or shortcut-specific product binding was added.
- Shared dispatch (`engine/WhimsyEngineWindow.mm:524`) now uses one event-local deduplication marker for the monitor, reserved callback, and existing WebKit/CEF unhandled paths. Reservation policy is unchanged. Added monitor/focused-monitor and CEF pre/reserved callback counters to Chromium's existing stats, so the next headed run can establish which path ran. Exact monitor behavior in the failed build remains unconfirmed; this lane is not claimed green.
- Tests: both native shortcut regressions race new-tab creation against a named 10 s failure and use waitForNewTab's about:blank/TabOpen mode, so an unloaded/blank tab cannot masquerade as failed routing. Native key callbacks, engine startup/load, evaluation, preferences, WebKit toast promises, screenshots, popup events, and server shutdown are bounded as well; existing condition polling remains bounded. Before Cmd+T both tests log the last successfully sent native-tab snapshot and native focus. Chromium asserts the snapshot contains accel+t and logs monitor/CEF callback counts plus tab count/commands on success or timeout. `WhimsyEngineTabs.reservedShortcutsOf` (`:2458`) exposes successful sends without forcing a fresh synchronization, returns copies, and rejects an old native ID after recreation.
- Validation: `node whimsy/tests/test_engine_overlays.mjs` passes 59 assertions, including successful/failed/recreated-tab synchronization and execution of both actual timeout helpers with fake clocks. Node syntax and git diff whitespace checks pass. Precheck fails solely for missing imported Zen strings in this engine-less lane and reports BUILD: binaries. No mach, build, import, browser harness, commit, install, or publish. Changelog files are unchanged. Owner queue still needs browser_whimsy_chromium_parity.js and browser_whimsy_webkit_overlays.js, plus consumers browser_whimsy_{webkit,webkit_gaps,webkit_cookies,webkit_drm,site_settings,chromium_ui,chromium_spike,chromium_entry,chromium_offer,chromium_netlog}.js. No native compile/runtime pass is claimed.

## 2026-12-07 — W33 darklines: surface-aware non-text dark mapping (uncommitted)

- Confirmed e52e8bbe's regression in source: its StyleColor patch actually changes StyleAbsoluteColor::ToColor(frame), shared by resolved borders/SVG paints and nsStyleText::mColor. Foreground's higher-luminance choice retains white SVG pages and light-grey card lines. Kept direct StyleAbsoluteColor text reads Foreground; StyleColor::CalcColor(style, frame) now resolves authored colour first and defaults to Line. Both null-frame paths return authored values without calling the mapper, so surface discovery cannot re-enter it.
- Added DarkColorRole::Line: return the ordinary mapped colour on authored-light surfaces; choose the lighter authored/mapped candidate on authored-dark surfaces. WhimsyDarkContrast.cpp reads each background via CalcColor(*frame->Style(), nullptr), includes the frame itself, and stops at the first alpha >= 128 background in at most 32 frames. SVG starts at the outer SVG (also bounded to 32 frames); absent/beyond-bound backgrounds fall back to root then body, dark only below named relative-luminance threshold 0.2, otherwise light. Reuses Luminance, allocates nothing, and keeps no staleable cache. IsInSvgEmoji's existing block and IsSvgArtwork/224b450e's backend guard are unchanged and still run independently before role selection.
- Engine call sites (line numbers in the resulting patched files): layout/style/StyleColor.cpp:121 (CalcColor, Line; SVG text Foreground), :129 (frame overload delegates), :185 (StyleAbsoluteColor::ToColor, Foreground); layout/style/ComputedStyle.cpp:325 (default structs Line), :333 (nsStyleText Foreground, including absolute mColor), :341 (text decoration Foreground), :349 (caret Foreground), :356 (SVG text Foreground, shapes Line), :367 (background Background), :383 (visited dispatch). Text paint enters through layout/generic/nsTextPaintStyle.cpp:105 -> layout/base/nsLayoutUtils.h:1827; layout/generic/nsIFrame.cpp:2703 does the same for caret. Direct text stroke now uses visited text dispatch at layout/generic/nsTextPaintStyle.cpp:681; direct selection-decoration uses it at layout/generic/nsTextFrame.cpp:6450. The wireframe text-colour consumer in dom/base/Document.cpp:16639 likewise uses text dispatch. Alpha-only text reads are unchanged because all roles preserve alpha.
- Inherited SVG call sites: layout/svg/SVGUtils.cpp:1197, :1203, :1207, and :1222 now receive Line through CalcColor, with SVG text explicitly Foreground. Existing Background calls remain unchanged at layout/base/PresShell.cpp:5782, layout/style/nsStyleStruct.cpp:2209, gfx/layers/AnimationInfo.cpp:381, and widget/Theme.cpp:684.
- Gradient call sites: layout/painting/nsImageRenderer.cpp:587 (software border image Line, background Background), layout/painting/nsCSSRenderingBorders.cpp:3634 (WebRender border image Line), layout/painting/nsCSSRenderingGradients.h:47 (interpolator default Line). Existing explicit roles flow through interpolated stops at :103 and unchanged software/WebRender stop conversion at layout/painting/nsCSSRenderingGradients.cpp:1020 and :1301. All engine changes are eight src/**/whimsy-*.patch files; no engine or Zen original was edited.
- Extended the already-registered keepdark fixture/test and updated its browser.toml comment. Added a 300x200 white SVG page beneath transparent black HTML text, actual #e5e5e5 dashed-border pixels on the white page, a #dddddd SVG stroke inside the #303030 menu, and already-light text fill/stroke/decoration/emphasis/SVG-text checks. Retained every prior assertion, including black body border, light menu border, border-image gradient, background/text contrast, and exact restoration of all captured pixels when adaptation turns off. The dash test selects actual authored dash positions, never dark gaps; added viewport assertions. browser_whimsy_dark_pages_badges.js, _contrast.js, and every canvas test are untouched.
- Validation: eight patches pass strict git apply --check against shared-engine HEAD plus each Zen preimage, staged only in temporary directories. JavaScript syntax, browser.toml parsing/fixture registration, and git diff --check pass. No mach, build, import, browser harness, commit, install, publish, background job, or wait loop. Native compilation, the new drawn-pixel assertions, owner Docs/TechniCal reproduction, and all consumers remain unverified. Owner queue should run the full browser_whimsy_dark_pages*.js consumer set, especially keepdark, badges, contrast, canvas, emoji, mixed, logo, blend, landing, and dynamic, plus Zen Boosts coverage; native colour resolution is shared across them.

## 2026-12-07 — W33 native edit-command land-red follow-up (uncommitted)

- Source confirms the missing fallback for native edits: pre-change HEAD `src/zen/whimsy/engine/WhimsyEngineWindow.mm:551-558` explicitly rejected plain Cmd+C/X/V/A/Z and editor Shift variants after the page declined them; `WhimsyEngineContextMenu.sys.mjs:756-763` only bridged commands originating in the content context menu. Chromium `chromium/nsWhimsyChromium.mm:3576-3597` queues the unhandled event, and `:3626-3636` returns handled on successful queuing, suppressing CEF's menu fallback even when the queued shared helper discarded the edit. WebKit's resend/host fallback is documented and implemented at `webkit/nsWhimsyWebKit.mm:188-205`. Exact reserved modifiers remain required at `engine/WhimsyEngineWindow.mm:493-495`; plain Cmd+C is not the reserved Control+Shift+Command quote binding.
- The precise final AppKit/menu hop in the owner's failing build was not traced here. The shared engine checkout's `widget/cocoa/nsMenuItemX.mm:120-132` actually uses native responder selectors for standard Edit rows, with Gecko menuItemHit as the fallback, so source does not establish that every menu activation directly targets Gecko. The confirmed Gecko command gap is independent: shared-engine `toolkit/content/editMenuOverlay.js:81-83` invokes goDoCommand, `toolkit/content/globalOverlay.js:116-122` resolves through commandDispatcher, and `dom/base/nsWindowRoot.cpp:244-287` prioritizes the focused remote browser's Controllers actor before window controllers (`:292-320`). Parked Gecko focus therefore makes a window controller alone insufficient.
- Added one shared edit controller in `WhimsyEngineTabs.sys.mjs:787`, installed once per browser window and removed on unload. Copy, Cut, Paste, Paste No Formatting, Select All, Undo, Redo, and Delete call the existing service's editCommand(id, command, "") only while the selected live engine view owns native focus, using isTabFocused. The same controller gates goDoCommand/goUpdateCommand ahead of the parked remote actor; other commands and chrome focus use the original functions. Removed the shared unhandled edit-key exclusion so declined native keys reach that path, fixing Chromium's handled-then-dropped behavior; OnKeyEvent also requires current visible native focus before queuing. Reserved matching, pre-render reservation, Cmd+Shift+C, and Cmd+T bindings are unchanged.
- Kept both original native-copy assertions. Both headed regressions now also check Edit-menu Copy enablement and goDoCommand("cmd_copy"), native Cmd+X/Cmd+V clipboard/editor round trips, URL-bar-focused cmd_copy, and preventDefault of plain Cmd+C alongside Cmd+Shift+C. New editor conditions have a total 10 s deadline even if native evaluation stalls; polling cancels on success/failure/timeout and cannot restart after a late result. Clipboard cleanup is explicit. Engine-independent tests exercise all eight command mappings for both adapters, stale native focus, chrome/Firefox focus, crashed/discarded tabs, fallback, cleanup, and deadline cancellation.
- Validation: `node whimsy/tests/test_engine_overlays.mjs` passes 219 assertions; all five changed JS/MJS files pass node --check, browser.toml parses, and git diff --check passes. Precheck fails only for absent imported Zen strings in this engine-less lane and reports BUILD: binaries. No mach, build, import, native/browser test, commit, install, or publish; changelog files untouched. Owner queue must run browser_whimsy_chromium_parity.js and browser_whimsy_webkit_overlays.js plus consumers browser_whimsy_{webkit,webkit_gaps,webkit_cookies,webkit_drm,site_settings,chromium_ui,chromium_spike,chromium_entry,chromium_offer,chromium_netlog}.js. No native runtime pass is claimed.
- 2026-12-07 — W33 wksquare real-build RED follow-up (uncommitted): Read the 20261207-165225 failure summary through vfail (copied log to /tmp so the summary writer never modified the owner checkout). Specific diagnostics at test-ph.log:265–266 confirm Chromium Cmd+A left editor selection 0..0 and Cmd+C preserved the page-handled sentinel despite native focus, enabled cmd_copy, and one monitor/pre-key callback. The old log cannot establish whether OnKeyEvent ran or which selector emitted the toast's extra square; those facts remain for the next real run. Source evidence: Chromium 158 RenderWidgetHostViewCocoa implements copy:/cut:/paste:/selectAll: as responder actions; CEF's post-render handler calls OnKeyEvent only for unhandled events. Forwarding a raw declined edit key to Gecko was the wrong dependency for this native editing path. nsWhimsyChromium.mm now marks native edit chords as page-first CEF shortcuts (pre-handler still returns false), then queues exactly one focused-frame copy/select_all/cut/paste/undo/redo/paste-and-match-style call only from OnKeyEvent. It shares RunFrameEdit with the existing Edit-menu bridge, rechecks native focus after leaving the CEF pump, and claims each NSEvent before queuing. Other declined browser chords still use QueueGeckoKey; WebKit's native key path is unchanged. Added OnKeyEvent, OnKeyEventQueuedToGecko, QueueGeckoKey, delivery/rejection, QueueNativeEdit, per-command native-edit, and EditCommand counters, plus a bounded 32-record keyboardEvents trace with type, key code, modifiers, is_system_key, editable/focus, handled result, and route (no typed text). The installed CEF header says is_system_key is always false off Windows; the trace records the actual value rather than assuming it.
- W33 toast follow-up: Found a source-proven transparent-wrapper defect in the shared collector: it emitted .urlbarView as an independent zero-radius painted exclusion even though Zen paints its expanded surface on .urlbar-background (zen-omnibox.css:266–294; shared urlbar.css:305). It also trusted open/breakout flags instead of the actual popover state, and focusTab changed AppKit focus without reconciling Gecko's URL-bar input. The new engine-free regression rejects HEAD with an extra four-number results-view rectangle and passes the fix. Native page focus now focuses the parked browser in Gecko first, allowing the URL-bar blur/close path to run; collection uses the actual open popover/view and the rounded .urlbar-background only. The transparent toast container remains excluded; individual toast and folded-more surfaces count. Popover mutations join the existing finite-animation/removal observer. The previous real log has no shown/exit selector snapshot, so attribution of its exact extra rectangle to .urlbarView is an inference, not newly observed native evidence.
- W33 regression changes: Kept WebKit's working plain Cmd+C, Edit-menu copy, X/V round trip, and typed URL-bar copy assertions. WebKit now records each sent frame's selector/element/rect sources and logs frames.at(-1), sent/current sources, container state, and URL-bar focus/popover state before the square assertion and around exit (including failure). Chromium now checks Cmd+A selection before copy, prevented A/C/X/V/Z/Shift+Z with a real field selection, one native edit per declined chord, no parallel Gecko edit dispatch, undo/redo, and receipt/route diagnostics. Added a real Chromium light/dark toast entrance/exit case with the same strict no-square/empty-final-frame expectations and optional screenshots. Offline coverage executes the real collector and scheduler for wrapper rejection, stale attributes, both engines' DOM/native focus handoff, visible empty containers, and final removal after an animation leaves getAnimations.
- W33 validation: `node whimsy/tests/test_engine_overlays.mjs` passes 232 assertions; the same new wrapper regression rejects the exact HEAD module. All four changed JS files pass node --check, browser.toml parses, and git diff --check passes. Precheck exits 1 solely because this lane lacks imported Zen engine strings; BUILD: binaries (plus frontend). No mach/build/import, browser harness, app launch, commit, install, publish, or changelog edits. Native compilation, actual OnKeyEvent/handled trace, actual shown/exit rectangle attribution, screenshots, and consumer browser tests remain pending; this lane is not claimed green. Owner queue consumers: browser_whimsy_{webkit_overlays,webkit,webkit_gaps,webkit_cookies,webkit_drm,site_settings,chromium_entry,chromium_netlog,chromium_offer,chromium_parity,chromium_spike,chromium_ui}.js. Process inspection (`ps`) was denied by the sandbox; no workaround attempted and no build was started.


## 2026-12-07 — W33 wksquare focus reconciliation after round 5 (uncommitted)

- Root cause established in source: `src/zen/whimsy/content/whimsy-browser.css:9319-9323` deliberately gives the parked WebKit browser `visibility: hidden !important`, opacity zero, and no pointer events. Shared engine source `~/Repos/whimsy/engine/dom/base/nsFocusManager.cpp:1744-1748` leaves the previous element focused when the candidate is not focusable; `:2366-2386` and `:6000` lead to `layout/generic/nsIFrame.cpp:11905-11907`, which rejects hidden frames. Chromium's placeholder has no corresponding hidden-browser rule, explaining the engine difference. This is a focusability failure, not evidence of an inactive-window failure or a handler bouncing focus back. `browser/components/urlbar/content/UrlbarInputBase.mjs:3204` derives focused from activeElement; its blur cleanup at `:5612-5678` clears the wrapper and closes results/popover only after focus leaves. Zen's popover close at `:3409` retries selectedBrowser.focus(), which cannot focus WebKit's hidden placeholder either. No hidden styling, Zen original, or engine checkout was edited.
- `WhimsyEngineTabs.sys.mjs:755` now clears Gecko focus with Services.focus.clearFocus(window), closes/cancels the URL-bar view, restores native focus if chrome cleanup displaced it, and synchronizes layout. It preserves an already-focused native editor/iframe. A per-state guard prevents Zen's close-popover browser.focus/focusin re-entry, and background/discarded/Gecko-error tabs cannot clear chrome focus. WebKit attach (`WhimsyWebKit.sys.mjs:735`), Chromium attach (`WhimsyChromiumSpike.sys.mjs:356`), and Chromium prompt-return (`WhimsyChromiumPrompts.sys.mjs:239`) all use this shared entry instead of direct service.focus calls.
- Source also establishes a separate real-click gap: `engine/WhimsyEngineWindow.mm:32-50` returns nil from ChildView hit-testing inside native holes, and `webkit/nsWhimsyWebKit.mm:2409` places the engine host below ChildView. Those clicks go directly to AppKit's engine subtree, not DOM focusin; there was no existing page-click call to focusTab. Added one shared mouse-down monitor (`engine/WhimsyEngineWindow.mm:610`, registered by each service) using the real native hit test from the content view's parent so sibling engine hosts are included. It retains the hit view for one main-queue turn, lets AppKit deliver the original click unchanged, then re-finds a visible, focused entry and emits page-focus. WebKit `:2041` and Chromium `:4775` provide the handlers. The shared JS event case rejects old native IDs, inactive windows, switched tabs, Gecko pages, and events overtaken by chrome focus before calling focusTab. Chrome overlays and popup windows do not match an engine host. The monitor is removed at shutdown; no polling or wait loop was added.
- Browser regressions in browser_whimsy_webkit_overlays.js and browser_whimsy_chromium_parity.js now start from typed, focused, actually open URL-bar results/popover in light and dark. They exercise both explicit focusTab and a real native page click, verify that the page receives the mouse down once, log named activeElement/id/class and URL-bar/window/placeholder state before/after, and assert native focus, activeElement != URL-bar input, unfocused wrapper, closed results view, and closed popover. The old activeElement == linkedBrowser assertions were invalid for a deliberately hidden placeholder, so both engines use the shared semantic invariant. Existing edit/shortcut/clipboard assertions and the strict final empty native exclusions/toast exit/corner assertions remain. No sleeps or deadline increases were added.
- Validation: node whimsy/tests/test_engine_overlays.mjs passes 266 assertions, executing the actual module with hidden/focusable placeholder fixtures, Zen close re-entry, shared native-click event handling for both engines, native editor preservation, stale native ID, tab/window/chrome focus changes, discarded/error tabs, and missing URL bar. JavaScript syntax, browser.toml parsing, and git diff --check pass. Precheck reports only missing imported Zen strings in this engine-less lane (run import:strings during integration), BUILD: binaries plus frontend. No mach, build, import, browser harness, native compile, app launch, screenshots, commit, install, publish, changelog edits, or background jobs. The lane is not claimed runtime-green. Owner queue must run browser_whimsy_{webkit_overlays,webkit,webkit_gaps,webkit_cookies,webkit_drm,site_settings,chromium_entry,chromium_netlog,chromium_offer,chromium_parity,chromium_spike,chromium_ui}.js; native hit-test/monitor delivery and light/dark headed results remain unverified.


## 2026-12-08 — W33 hoverclick (uncommitted)

- Confirmed missing mousedown cancellation and missing parent navigation/destruction cleanup. Refuted the pending/show-state hypothesis: child shown is set when Show is sent, not when the parent opens. Exact pre-change evidence and working-tree file:line references are in HANDOFF-w33-hoverclick.md.
- Both hover actors now dismiss on any-button/modifier mousedown, including descendants and People-only cards, through capture/system-group listeners. Consumed links remain suppressed until actual departure/re-entry. The shared hover host cancels pending/shown cards on top-level navigation start/location change and contributing-parent destruction, rejects stale document/timer work, and removes its shared progress subscription on teardown. Existing dwell/swap, People bridge, key/TabSelect/blur, and card-follow behavior remain.
- Extended registered browser_whimsy_link_hover.js with early-click, cross-origin navigation, prevented/all-button mousedown, background-tab click, navigation-without-child-Leave, and People-only cases. Offline test_link_hover.mjs passes 29 tests (0 failures/skips/todo); changed JS syntax, browser.toml/fixture registration, and git diff --check pass. Precheck reports only missing imported Zen strings (BUILD: faster). No mach/build/import/browser harness/commit/changelog changes or running jobs. Browser regressions and consumers listed in the handoff remain for the owner queue; runtime green is not claimed.

## 2026-12-08 — W33 video hover exit (uncommitted)

- Source traced the owner's dev.1825 reproduction to a premature UA-widget mouseout over Whimsy's document-level anonymous plate: videocontrols.js:1469 clears its hide timer, the inside-video hit test prevents fading, and the later widget exit targets the plate rather than the video/player. HTML/document can see the final retargeted out, but the player/body path cannot. Quiet actor listeners do not cancel these events. Full source/retargeting evidence and before/after paths: HANDOFF-w33-vidhover.md.
- Added one opt-in EventStateManager patch which keeps underlying player/UA-widget targets in the existing mouse/pointer boundary wrapper; actual overlay movement, clicks, keys, full-plate input isolation, existing hover highlight, and hide timings remain. No page-visible synthetic event or site list. The child marks its anonymous host and invalidates stale queued pointer coordinates on widget exit. Registered native-widget regression covers native/custom players, direct/speed/PiP/status-surface exits, trusted out/leave and relatedTarget/ancestor delivery, native fade via closed UA shadow root, and click/key isolation.
- JS/fixture syntax, tomllib/support-file registration, strict temporary patch application, patchtools (0 problems), and diff checks pass. Precheck reports only absent imported Zen strings, BUILD: binaries plus frontend. No mach/build/import/commit/changelog edits, browser test, native compile, screenshot, agent, or background test job. Native integration and all consumers listed in the handoff remain pending; runtime green is not claimed.
