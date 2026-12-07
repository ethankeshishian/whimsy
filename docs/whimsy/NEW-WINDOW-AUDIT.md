# W33 new-window audit — 2026-12-07

Branch: `lane/w33-newwin`. Static audit with a safe Whimsy-only fix; no commit, mach, engine import, build, browser run, or benchmark run.

## Finding and measurement boundary

`whimsy/tools/perf/bench.py:789` measures `OpenBrowserWindow()` to the newly opened window's first `MozAfterPaint`, with its listener attached at `domwindowopened`. It closes the window in that callback. Most Whimsy per-window work is later: `ZenStartup.mjs:95` waits for Firefox's delayed startup, workspaces, and session restoration before calling `Whimsy.initWindow`. The benchmark's early listener can close the window before those later tasks. Moving those tasks cannot by itself explain or recover the supplied 300/301 vs. 147 ms difference. Other windows' main-thread tasks can still contend with startup.

One unconditional Whimsy hook *does* precede first paint: the full `browser/whimsy.ftl` resource was in `zen-locales.inc.xhtml`. Before this change it was 426,162 bytes / 9,448 lines, even with every feature off. The chrome document has `data-l10n-sync="true"`. Gecko's `Document::LocalizationLinkAdded` (`dom/base/Document.cpp:4920–4939` in the shared engine) makes initial translation block layout and onload. Resource/bundle caches affect the actual cost; static inspection cannot assign a measured duration or establish that this accounts for the whole gap.

The full feature resource now joins `document.l10n` at the existing post-paint Whimsy hook, before any feature can synchronously format a label. A tiny startup resource keeps the Library's existing Feedback label available during initial translation. Its definition was moved, not copied, so the two resources introduce no duplicate Fluent id. The Library feature module graph also waits for idle and stays unloaded while all its section/history features are off.

## Ranked candidates

Estimates below are relative static priorities and scaling, **not measured milliseconds**. They overlap and must not be added together. `T` = tabs, `S` = spaces, `F` = folders, `W` = existing windows. Each Zen row is a proposal only: its implementation was left untouched.

| Rank | File:line | Synchronous work / stage | Estimated cost | Owner | Changed or proposed |
|---|---|---|---|---|---|
| 1 | `whimsy/overlay.py:42`, `locales/en-US/browser/browser/whimsy.ftl:1`, generated `src/browser/base/content/zen-locales.inc.xhtml:17` | Full Whimsy Fluent resource in initial layout-blocking document translation, regardless of switches | High candidate; 426 KB resource before the split; cache-sensitive | Whimsy | **Changed:** tiny `whimsy-startup.ftl` initially; full resource added by `Whimsy.sys.mjs` step `strings` after paint, before feature initialization |
| 2 | `src/zen/sessionstore/ZenSessionManager.sys.mjs:909`, `:914`, `:934`; `src/browser/components/sessionstore/SessionStore-sys-mjs.patch:135` | `browser-window-before-show` -> `restoreNewWindow`: `getCurrentState(true)`, collect all eligible windows/tabs, `Cu.cloneInto`, filter unpinned state, recursive window initialization | High; O(W*T + cloned state), including state later discarded | Zen | Proposed HOTFIX `new-window-filter-before-clone`: assemble only needed tabs/state before cloning; replace whole-session collection with an equivalent targeted cached snapshot only after proving freshness. Keep selected-tab, folder, split, private, and unsynced semantics |
| 3 | `src/zen/common/ZenPreloadedScripts.js:13`, `:15`, `:34`, `:65` | Synchronous bookmark-storage and drag script loads plus 15 imports into `global: "current"`, creating per-window managers and their dependency graphs | High; 557,295 bytes in the 15 direct source files, excluding dependencies and drag script; parsing/evaluation caching varies | Zen | Proposed HOTFIX `window-preload-lazy-menu-helpers`: retain session-required managers, move menu-only/helper imports behind idempotent first-use accessors; do not lazily remove managers session restore immediately needs |
| 4 | `src/browser/base/content/zen-assets.inc.xhtml:11`, `src/browser/base/content/browser-xhtml.patch:8`, `src/browser/base/content/zen-locales.inc.xhtml:6` | 21 Zen stylesheets, Zen window markup/panels, 11 Zen Fluent resources, initial style matching/layout/translation | High aggregate candidate; scales with document/rules/resources | Zen | Proposed HOTFIX `startup-panel-assets-lazy`: defer only verified unopened panel markup/styles, marking popup labels lazy; preserve first-frame sidebar, compact, toolbar, and theme styles |
| 5 | `src/zen/spaces/ZenSpaceManager.mjs:854`, `:927`, `:330`, `src/zen/spaces/ZenSpace.mjs:141`, `src/zen/folders/ZenFolders.mjs:1326`, `src/zen/split-view/ZenViewSplitter.mjs:2447` | Before-show session restore creates every workspace's strip, upgrades custom elements, restores folders and split data, relocates tabs; theme-picker construction runs as part of workspace creation | High on populated profiles; O(S+T+F), with workspace/tab filtering on organization paths | Zen | Proposed HOTFIX `restore-active-workspace-first`: lazily materialize inactive strips while retaining canonical tab/session data. More invasive; needs restore/move/keyboard tests. Lower-risk first step: lazy menu/picker UI only |
| 6 | `src/zen/common/modules/ZenStartup.mjs:72`, `src/zen/common/modules/ZenUIManager.mjs:59`, `src/zen/common/modules/ZenVerticalTabsManager.mjs:12`, `:409`, `src/zen/common/sys/ZenCustomizableUI.sys.mjs:54` | `gZenWorkspaces.init().then(gZenUIManager.init)` can run before paint: menu DOM, sidebar widgets, toolbar reparenting, orientation changes, CustomizableUI area work; URL-bar controller builds site-data panel | Medium/high; DOM mutations plus downstream style/layout work | Zen | Proposed HOTFIX `startup-menus-first-popup`: defer `nsZenMenuBar` hidden menus and `#initCreateNewPopup` / context-menu setup; keep visible sidebar state and URL-bar functionality ready |
| 7 | `src/zen/glance/ZenGlanceManager.mjs:46`, `src/zen/folders/ZenFolders.mjs:56`, `src/zen/split-view/ZenViewSplitter.mjs:89`, `src/zen/tabs/ZenPinnedTabManager.mjs:67` | DOMContentLoaded inserts context menus, folder-tab popup, listeners, and shortcut hooks | Medium aggregate; several XUL parses, automatic localization, and object/listener creation | Zen | Proposed HOTFIX `lazy-window-context-menus`: keep restore/event hooks eager, move only hidden menu and popup DOM builders to first popup opening with once-only guards |
| 8 | `src/browser/base/content/browser-init-js.patch:9`, `src/zen/common/zenThemeModifier.js:53`, `src/zen/compact-mode/ZenCompactMode.mjs:80` | `onLoad` sync `loadSubScript` for theme, apply accent/radius/separation; compact `preInit` builds menu on MozBeforeInitialXULLayout | Low/medium; small script/pref work and style invalidation | Zen | Proposed HOTFIX `compact-context-first-popup`: defer compact's menu builder. Keep theme basics and initial compact state eager to avoid a visual flash |
| 9 | `src/zen/spaces/ZenSpaceManager.mjs:946`, `:833`, `src/zen/mods/ZenMods.mjs:485` | Workspace-restored/bookmark/Mods continuations: bookmarks DB queries, mod JSON/CSS reads, DOM/default writes | Variable; asynchronous I/O, with main-thread continuations; not synchronous disk calls | Zen | Proposed HOTFIX `window-mods-cache`: share immutable loaded mod data across windows, invalidate on changes; defer nonvisible bookkeeping. Do not label these `await`s as synchronous paint blocking |
| 10 | `src/zen/whimsy/WhimsyLibrarySection.sys.mjs:131`, `src/zen/whimsy/content/whimsy-library-sections.mjs:1` | Per-window window-module graph for seven Library sections; previously loaded even when all section features were off | Medium later-startup candidate; **0 direct pre-first-paint cost through this hook** | Whimsy | **Changed:** idle tier; feature-off bailout leaves pref observers only; live enable loads once; observer cleanup on unload; private-only exclusions respected |
| 11 | `src/zen/whimsy/WhimsyCommands.sys.mjs:339`, `:418`, `src/zen/whimsy/Whimsy.sys.mjs:875` | Many commands/keys, keyset rebinds, sheet loads, tab/workspace walks, pref JSON parsing, and module imports even with individual features disabled | Medium/high in aggregate **after first paint**; many commands install deliberately for live settings/custom shortcuts | Whimsy | Audited; retained runtime checks/security/session hooks. Existing idle batching and first-use triggers remain. No blanket all-feature guard: private/container correctness, restoring engine tabs, and live re-enabling must keep working |
| 12 | `src/zen/common/modules/ZenStartup.mjs:95`, `src/zen/compact-mode/ZenCompactMode.mjs:93`, `src/zen/common/modules/ZenUIManager.mjs:210` | Delayed compact init, tabs-toolbar update, watermark close, resize requestAnimationFrame and later container work | Variable **after paint**, not the benchmark's initial paint | Zen | Proposed HOTFIX `coalesce-startup-toolbar-updates`: coalesce duplicate scheduling; leave compact/watermark visible state intact |

## Lifecycle trace

The trace covers the checked-in Zen/Whimsy overlay and the lifecycle entry points, with Firefox category registrations copied below. Shared engine files under `/Users/ethankeshishian/Repos/whimsy/engine` were read only to resolve the Firefox lifecycle; this worktree has no engine. Shared engine line numbers can drift independently. This is a conditional static call inventory, not a sampled execution trace of every internal Gecko/native callee.

1. **Parse / initial localization:** `browser.xhtml` includes `zen-preloaded.inc.xhtml`: `zen-sets.js` attaches command interception and a pre-layout handler; `ZenHasPolyfill.mjs` constructs its small observer manager. `browser-main.js` binds Firefox `onBeforeInitialXULLayout`, `onDOMContentLoaded`, and `onLoad`. `zen-assets.inc.xhtml` adds the 21 sheets, localization links, and `ZenPreloadedScripts.js`. That script loads bookmark storage, imports the 15 managers, registers five custom-element creation callbacks for DOMContentLoaded, and loads drag-and-drop code. Module field initializers construct the toast manager and URL-bar controller; Whimsy's replacement toast manager constructor only saves its window and allocates its state, without building a toast or formatting strings.
2. **MozBeforeInitialXULLayout:** Firefox prepares native menubar/titlebar/theme/icon colors. Zen's `gZenStartup.init()` calls `openWatermark()` and `#zenInitBrowserLayout()`: reparents the navbar/bookmarks/notifications, starts `gZenWorkspaces.init()`, then initializes `gZenUIManager`. Normal workspace init returns without waiting for `promiseInitialized`, so that continuation can precede paint. `gZenUIManager.init()` constructs `nsZenMenuBar`, attaches popup/click/TabClose listeners, starts vertical-tabs layout and the URL-bar controller, marks acrylic support, builds new/context-menu UI, and sets bookmark behavior. Other pre-layout listeners: `gZenSessionStore.init()` attaches to `SessionStore.promiseInitialized`; `gZenMods.init()` starts its async initialization; compact `preInit()` reads startup prefs and builds its context menu; `zen-sets` binds the commandset.
3. **DOMContentLoaded:** Firefox initializes BrowserDOMWindow, Tabbrowser, URL-bar browser listeners, window tracking, CustomizableUI, extensions, Firefox View, initial icons, toolbar/menu/print state, and initial focus (explicit style-flush point). CustomizableUI invokes Zen's sidebar/widget builders. Zen DOM-operated features invoke: Glance `#setupEventListeners/#setupPreferences/#setupObservers/#insertIntoContextMenu`; pinned tabs' observer/close shortcut/menu insertion and pinned-ready resolution; tab renamer's mouse listeners; split manager's pref/listener/context-menu setup plus restore callback; folders' `#initContextMenu/#initTabsPopup/#initEventListeners` unless disabled/private; emoji picker's panel/search listeners (emoji dataset itself remains lazy); download animation's async Downloads-list subscription; sharing's eligibility check and delayed progress listener. `ZenPreloadedScripts` registers element creation callbacks; real workspace/folder creation invokes their connected callbacks. Navigator-toolbox's DOMContentLoaded handler installs delegated menu/mouse handlers.
4. **load / browser-window-before-show:** Firefox `onLoad` begins with Zen's synchronous `zenThemeModifier.js` load (`init -> listenForEvents -> updateAllThemeBasics -> updateAccentColor/updateBorderRadius/updateElementSeparation`). Firefox wires browser progress/popup/translation/command handlers and calls load-before-sessionstore consumers. It synchronously notifies `browser-window-before-show`. ZenWindowSync checks the window's sync flags, attaches its events, and arranges initial-tab sync **after** `gZenStartup.promiseInitialized`. Firefox SessionStore's observer registers the new window and immediately calls `initializeWindow` if the session is already initialized (the new-window case). Zen's patch calls `restoreNewWindow`, whose recursive initialize restores workspaces, folders, split state, and per-tab attributes. `onWindowRestored` begins there but yields on pinned/bookmark/start-page promises. Firefox then calls load-category consumers (including CustomKeys), applies remote-control/UI state, optionally arranges adoption, and installs its MozAfterPaint delayed-startup listener.
5. **First paint:** benchmark listener, registered at domwindowopened, records elapsed time and closes its test window. Firefox's `_setupFirstContentWindowPaintPromise` separately waits for `MozLayerTreeReady` and a newer transaction's MozAfterPaint. This is a different, content-ready promise; the benchmark does not wait for it. Existing remote-tab adoption can run on MozAfterPaint; ordinary new windows do not use the adoption branch.
6. **Delayed startup (post-paint):** Firefox `_delayedStartup` removes its paint listener, handles the initial URI, installs remaining observers/UI services, runs delayed-startup category consumers, resolves `delayedStartupPromise`, and emits `browser-delayed-startup-finished` (`browser-init.js:748–750`). Zen's observer waits for workspaces, that promise, and all windows restored, then runs compact init and the Whimsy hook, finishes toolbar/watermark/orientation state, resolves `gZenStartup.promiseInitialized`, and schedules bookmark-container invalidation. Zen delayed-category consumers: progress bar, live-folder manager/UI, media controller, routing manager/navigation; PGO-only training is conditional. Workspace restoral additionally waits for bookmark reads and `changeWorkspace`; `selectStartPage` explicitly waits for delayed startup, so it is not a synchronous first-paint gate.
7. **Whimsy hook:** adds the full feature Fluent resource **before** any feature UI, then performs the steps in the appendix. Workspace `.then` callbacks register more features as microtasks; promises here do not synchronously hold up first paint, which has already happened. Idle steps use `requestIdleCallback` with the existing 2 s maximum delay; registry use, popupshowing, and per-step triggers can bring work forward. Feature methods do not wait synchronously for that idle pass. First-use tab-hover initialization remains separate. The Library module script itself is async: `whimsyDeferredInit` means its load was started, not that its section imports have finished; the regression waits for actual registration.
8. **ensure-before-first-paint / observers:** no Zen or Whimsy registration for an `ensure-before-first-paint` topic or `before-first-paint` was found in the audited source/patches. Gecko's real `before-first-paint` dispatcher is `layout/base/PresShell.cpp:485`; the checked viewport/zoom consumers are Gecko's MobileViewportManager/ZoomConstraintsClient, not Whimsy. The relevant desktop gates are initial synchronous localization, MozBeforeInitialXULLayout, the three before-initial-layout categories, and browser-window-before-show above. ZenThemeModifier's MozAfterPaint handler only clears its padding hack for DOM fullscreen. Welcome's paint handler is first-run conditional; it does not explain each normal new window.

## Cost exclusions and retained behavior

- No explicit synchronous IPC round trip was found in the traced Zen/Whimsy JS entry bodies. Session data collection is synchronous parent-process CPU/cache/DOM work. Native calls can hide additional work; no profiler was run.
- Mods JSON/CSS, workspace bookmarks, and tab-state refresh (`TabStateFlusher.flush`) are async I/O/IPC. Their scheduling/continuations cost main-thread time, but an `await` alone does not suppress paint. `restoreNewWindow`'s full state collection and clone are the important synchronous exception.
- The obvious `getBoundingClientRect` and computed-style hits in Glance animations, folder animations, drag/drop, site-panel opening, and sidebar drag persistence are event-driven, not automatically executed just because their modules load. `ZenCustomizableUI.sys.mjs:179` measures width in a persistence timeout initiated by dragging. They are not ranked as measured startup flushes.
- `ZenUIManager.updateTabsToolbar` uses `getBoundsWithoutFlushing`; vertical-tabs URL-bar sizing uses double requestAnimationFrame and non-flushing bounds. Workspace container walks are already coalesced onto requestAnimationFrame on their ordinary path. These are not evidence of repeated startup forced reflows. Firefox's initial focus still causes a flush after earlier Zen DOM/style mutations.
- No unconditional large `translateFragment(document/root)` was found in ordinary Zen window init. Welcome's explicit translation calls run on first-run welcome paths; initial whole-document Fluent translation is the relevant always-present path. Plain pref reads are cached service calls, not inherently synchronous disk reads. JSON parses in optional features occur through the post-paint hook; no arbitrary timing was assigned to them.
- Private tabs, container isolation, form-data stripping, existing engine-tab session behavior, live settings observers, shortcut capture, and initial appearance remain active as before. A blanket feature-off return would break these contracts. Whimsy hooks in session state, CustomKeys, library/footer branding, and toast replacement do not all have a `whimsy.feature.*` switch.

## Diff and validation

- `whimsy/overlay.py`: browser-string hook adds `whimsy-startup.ftl`; `defer-whimsy-browser-strings` migrates the previous Whimsy-inserted full-resource link to a comment. `python3 whimsy/overlay.py apply` generated the corresponding `src/browser/base/content/zen-locales.inc.xhtml` change. No Zen original was hand-edited, and no Zen performance proposal was applied.
- `locales/en-US/browser/browser/whimsy-startup.ftl`: existing Feedback label only; moved out of `whimsy.ftl`. `scripts/copy_language_pack.py` copies all browser FTLs, and Firefox's locales jar uses `%browser/**/*.ftl`, so the new resource is covered by normal import/packaging.
- `Whimsy.sys.mjs`: full resource registered at the post-paint hook before feature initialization; Library sections join the existing idle tier. It stays available with lazy-init off and with registry-triggered early idle flushing.
- `WhimsyLibrarySection.sys.mjs`: no window module script if all applicable features are off; observe nine feature prefs until enabled, load once, stop temporary observers on load/unload, and retain the existing section add/remove observers after registration.
- **Only browser test touched:** `src/zen/whimsy/tests/browser_whimsy_lazy_init.js`. Added initial-vs-feature localization assertions, idle Library registration, feature-off no-load, live enable once, and live disable removal. Extended the existing tier assertion. No new controls, visual styling, copy changes, or test sleeps.
- Passed: JS syntax checks, TOML parse, diff whitespace; Library init VM harness with 10 assertions (disabled, live enable, once-only, unload, private routines exclusion, history); overlay migration fixture for clean upstream and existing hooks, each applied twice; startup/full resource no-duplicate check. Overlay apply reported 0 problems / 0 not applied.
- Precheck limitation: the worktree has no imported engine strings; precheck reports `Zen strings are not in the engine (menus will be blank): run npm run import:strings`. Build classification is `faster`. No import/build was attempted. The prescribed `/tmp/w13/w24run.sh` and `/tmp/w13/mt.sh` do not exist; browser tests and benchmark remain **unrun**, and no performance gain or green lane is claimed. The shared engine was only read.

## Browser tests requiring the queued runner

Primary regression: `browser_whimsy_lazy_init.js`.

Also run the textual consumers below and the Library section UI consumers (`browser_whimsy_library_notes.js`, `browser_whimsy_library_notes_cards.js`, `browser_whimsy_library_finder_folders.js`, `browser_whimsy_library_files.js`, `browser_whimsy_library_capture_undo.js`, `browser_whimsy_library_icons.js`, `browser_whimsy_library_routines.js`, `browser_whimsy_playlist.js`, and `browser_whimsy_history_filters.js`). The localization timing change merits the full Whimsy browser suite after import; those tests implicitly consume the browser document's localization. Re-run the existing `new_window` benchmark with default and all-feature-off prefs, retaining the Firefox reference, and inspect first paint plus command/menu behavior before landing.

Direct textual consumers (all unrun):

- `browser_whimsy_ai_page_edits.js`
- `browser_whimsy_ai_providers.js`
- `browser_whimsy_cmdbar_updates.js`
- `browser_whimsy_command_context.js`
- `browser_whimsy_command_registry.js`
- `browser_whimsy_designfix_copy.js`
- `browser_whimsy_element_inspector.js`
- `browser_whimsy_features.js`
- `browser_whimsy_field_editor.js`
- `browser_whimsy_history_filters.js`
- `browser_whimsy_keyboard_conflicts.js`
- `browser_whimsy_lazy_init.js`
- `browser_whimsy_legacy.js`
- `browser_whimsy_menu_prefs_nesting.js`
- `browser_whimsy_menus_review.js`
- `browser_whimsy_private_indicator.js`
- `browser_whimsy_private_space_name.js`
- `browser_whimsy_restore_tab_label.js`
- `browser_whimsy_screens_2.js`
- `browser_whimsy_screens_3.js`
- `browser_whimsy_screens_5.js`
- `browser_whimsy_settings_strings.js`
- `browser_whimsy_split_pane_menu.js`
- `browser_whimsy_split_row_menu.js`
- `browser_whimsy_vpn_controls.js`

## Whimsy per-window step inventory

Every `run(name, fn)` in `Whimsy.initWindow` is listed below (177 steps after this change). `window` means synchronous **in the post-paint hook**, not before the benchmark's first paint. `promise` means the step installs a workspace-ready continuation. `idle` can be advanced by command/registry/menu use; lazy-init off runs it at the end of the hook. Module paths below are relative to `src/zen/whimsy/`. An entry guard still follows the lazy module's first import. `No top feature bailout` means the method installs some wiring even when its feature is off; it does not mean the eventual action ignores its feature switch. Session/global helpers are listed separately in the final column rather than misclassified as per-window method gates.

| Step / dispatcher file:line | Tier | initWindow target(s) / feature-off gate |
|---|---|---|
| `strings` / `Whimsy.sys.mjs:937` | window | inline helper/registration; no per-window module method |
| `stylesheet` / `Whimsy.sys.mjs:938` | window | inline helper/registration; no per-window module method |
| `quick-window` / `Whimsy.sys.mjs:948` | window | `WhimsyQuickWindow.sys.mjs:143` — no top feature bailout (wiring/guards on use) |
| `ui-zoom` / `Whimsy.sys.mjs:950` | window | outer feature guard; inline helper/registration; no per-window module method |
| `app-icon` / `Whimsy.sys.mjs:957` | idle | outer feature guard; helper/session path: `WhimsyAppIcon.init` |
| `copy` / `Whimsy.sys.mjs:961` | window | helper/session path: `WhimsyCopy.init` |
| `shortcuts` / `Whimsy.sys.mjs:962` | window | `WhimsyShortcuts.sys.mjs:221` — Press Again setup before shortcut feature guard |
| `glance-split-action` / `Whimsy.sys.mjs:965` | window | inline helper/registration; no per-window module method |
| `external-links` / `Whimsy.sys.mjs:979` | window | helper/session path: `WhimsyExternalLinks.init` |
| `home` / `Whimsy.sys.mjs:982` | window | helper/session path: `WhimsyHome.init` |
| `cmd-tab-numbers` / `Whimsy.sys.mjs:984` | window | `WhimsyCmdTabNumbers.sys.mjs:57` — no top feature bailout (wiring/guards on use) |
| `tabs` / `Whimsy.sys.mjs:985` | window | `WhimsyTabs.sys.mjs:130` — no top feature bailout (wiring/guards on use) |
| `folder-colors` / `Whimsy.sys.mjs:986` | window | `WhimsyFolderColors.sys.mjs:104` — no top feature bailout (wiring/guards on use) |
| `follower-tabs` / `Whimsy.sys.mjs:990` | window | `WhimsyFollowerTabs.sys.mjs:39` — no top feature bailout (wiring/guards on use) |
| `spaces` / `Whimsy.sys.mjs:992` | window + promise | `WhimsySpaces.sys.mjs:67` — no top feature bailout (wiring/guards on use) |
| `page-tint` / `Whimsy.sys.mjs:998` | window + promise | `WhimsyPageTint.sys.mjs:439` — no top feature bailout (wiring/guards on use) |
| `look` / `Whimsy.sys.mjs:1003` | window | `WhimsyLook.sys.mjs:78` — no top feature bailout (wiring/guards on use) |
| `actors` / `Whimsy.sys.mjs:1004` | window | inline helper/registration; no per-window module method |
| `space-history` / `Whimsy.sys.mjs:1008` | window | `WhimsySpaceHistory.sys.mjs:430` — no top feature bailout (wiring/guards on use) |
| `library-sections` / `Whimsy.sys.mjs:1009` | idle | `WhimsyLibrarySection.sys.mjs:131` — NEW: only pref observers while all applicable sections/history are off |
| `media` / `Whimsy.sys.mjs:1011` | window | `WhimsyMedia.sys.mjs:179` — no top feature bailout (wiring/guards on use) |
| `ambient-audio` / `Whimsy.sys.mjs:1012` | window | `WhimsyAmbient.sys.mjs:140` — no top feature bailout (wiring/guards on use) |
| `page` / `Whimsy.sys.mjs:1013` | window | `WhimsyPage.sys.mjs:153` — no top feature bailout (wiring/guards on use) |
| `dark-pages` / `Whimsy.sys.mjs:1014` | window | `WhimsyDarkPages.sys.mjs:179` — no top feature bailout (wiring/guards on use) |
| `passkeys` / `Whimsy.sys.mjs:1017` | window | helper/session path: `WhimsyPasskeys.init` |
| `totp` / `Whimsy.sys.mjs:1018` | window | helper/session path: `WhimsyTOTP.init` |
| `split` / `Whimsy.sys.mjs:1020` | window | `WhimsySplit.sys.mjs:389` — no top feature bailout (wiring/guards on use) |
| `command-bar` / `Whimsy.sys.mjs:1022` | window | `WhimsyCommandBar.sys.mjs:780` — no top feature bailout (wiring/guards on use) |
| `command-bar-emoji` / `Whimsy.sys.mjs:1024` | window | `WhimsyEmoji.sys.mjs:224` — no top feature bailout (wiring/guards on use) |
| `ai-chat` / `Whimsy.sys.mjs:1027` | window | `WhimsyChatPanel.sys.mjs:2350` — Motion shim before chat feature guard |
| `ai-agent-chat` / `Whimsy.sys.mjs:1029` | window | `WhimsyChatAgent.sys.mjs:378` — entry feature guard |
| `ai-draft-reply` / `Whimsy.sys.mjs:1033` | idle | `WhimsyAIFill.sys.mjs:144` — no top feature bailout (wiring/guards on use) |
| `ai-page-edits` / `Whimsy.sys.mjs:1034` | window | `WhimsyAIPageEdits.sys.mjs:482` — no top feature bailout (wiring/guards on use) |
| `ai-translate` / `Whimsy.sys.mjs:1035` | window | `WhimsyAITranslate.sys.mjs:93` — no top feature bailout (wiring/guards on use) |
| `ai-scam-warning` / `Whimsy.sys.mjs:1036` | window | `WhimsyScamCheck.sys.mjs:239` — no top feature bailout (wiring/guards on use) |
| `ai-compare` / `Whimsy.sys.mjs:1037` | window | `WhimsyAICompare.sys.mjs:126` — no top feature bailout (wiring/guards on use) |
| `ai-tab-requests` / `Whimsy.sys.mjs:1038` | window | `WhimsyAITabRequests.sys.mjs:90` — no top feature bailout (wiring/guards on use) |
| `ai-task-folder` / `Whimsy.sys.mjs:1040` | window | `WhimsyTaskFolder.sys.mjs:88` — entry feature guard |
| `ai-ask` / `Whimsy.sys.mjs:1043` | window | `WhimsyCommandBarAI.sys.mjs:436` — no top feature bailout (wiring/guards on use) |
| `google-search` / `Whimsy.sys.mjs:1044` | window | `WhimsyGoogleSearch.sys.mjs:96` — no top feature bailout (wiring/guards on use) |
| `ai-updates` / `Whimsy.sys.mjs:1045` | window | `WhimsyCommandBarUpdates.sys.mjs:384` — no top feature bailout (wiring/guards on use) |
| `ai-commands` / `Whimsy.sys.mjs:1047` | window | `WhimsyAICommands.sys.mjs:438` — no top feature bailout (wiring/guards on use) |
| `ai-selection-commands` / `Whimsy.sys.mjs:1049` | window | `WhimsyAISelectionCard.sys.mjs:140` — no top feature bailout (wiring/guards on use) |
| `ai-video-summary` / `Whimsy.sys.mjs:1051` | window | `WhimsyVideoSummary.sys.mjs:173` — no top feature bailout (wiring/guards on use) |
| `dictation` / `Whimsy.sys.mjs:1053` | window | `WhimsyDictation.sys.mjs:152` — entry feature guard |
| `image-text` / `Whimsy.sys.mjs:1055` | window | `WhimsyImageText.sys.mjs:165` — no top feature bailout (wiring/guards on use) |
| `read-aloud` / `Whimsy.sys.mjs:1057` | window | `WhimsyReadAloud.sys.mjs:122` — entry feature guard |
| `ai-related` / `Whimsy.sys.mjs:1059` | window | `WhimsyAIIndex.sys.mjs:813` — no top feature bailout (wiring/guards on use) |
| `adult-history` / `Whimsy.sys.mjs:1061` | window | helper/session path: `WhimsyAdultHistory.init` |
| `cookie-banners` / `Whimsy.sys.mjs:1064` | window | helper/session path: `WhimsyCookieBanners.init` |
| `ai-kill-switch` / `Whimsy.sys.mjs:1065` | window | helper/session path: `WhimsyAI.init` |
| `github-reviews` / `Whimsy.sys.mjs:1067` | idle | outer feature guard; helper/session path: `WhimsyGithubReviews.init` |
| `live-folders` / `Whimsy.sys.mjs:1071` | window | `WhimsyLiveFolders.sys.mjs:677` — no top feature bailout (wiring/guards on use) |
| `update-channel` / `Whimsy.sys.mjs:1076` | idle | helper/session path: `WhimsyUpdates.initChannel` |
| `updates` / `Whimsy.sys.mjs:1077` | idle | helper/session path: `WhimsyUpdates.showUpdatedNotice` |
| `undo` / `Whimsy.sys.mjs:1080` | window | `WhimsyUndo.sys.mjs:546` — no top feature bailout (wiring/guards on use) |
| `archive` / `Whimsy.sys.mjs:1081` | window | `WhimsyArchive.sys.mjs:94` — no top feature bailout (wiring/guards on use) |
| `snooze` / `Whimsy.sys.mjs:1082` | window | `WhimsySnooze.sys.mjs:69` — entry feature guard |
| `fire-button` / `Whimsy.sys.mjs:1083` | window | `WhimsyFireButton.sys.mjs:204` — no top feature bailout (wiring/guards on use) |
| `favicon-home` / `Whimsy.sys.mjs:1084` | window + promise | `WhimsyFaviconHome.sys.mjs:163` — no top feature bailout (wiring/guards on use) |
| `heavy-tabs` / `Whimsy.sys.mjs:1089` | window | `WhimsyHeavyTabs.sys.mjs:46` — no top feature bailout (wiring/guards on use) |
| `sleep-reasons` / `Whimsy.sys.mjs:1091` | window | `WhimsyTabSleep.sys.mjs:213` — no top feature bailout (wiring/guards on use) |
| `tree-tabs` / `Whimsy.sys.mjs:1092` | window + promise | `WhimsyTreeTabs.sys.mjs:70` — no top feature bailout (wiring/guards on use) |
| `archive-space` / `Whimsy.sys.mjs:1098` | window + promise | `WhimsySpaceArchive.sys.mjs:55` — no top feature bailout (wiring/guards on use) |
| `space-lock` / `Whimsy.sys.mjs:1103` | window + promise | `WhimsySpaceLock.sys.mjs:88` — no top feature bailout (wiring/guards on use) |
| `private` / `Whimsy.sys.mjs:1111` | window | `WhimsyPrivate.sys.mjs:208` — no top feature bailout (wiring/guards on use) |
| `private-move` / `Whimsy.sys.mjs:1113` | window | `WhimsyPrivateMove.sys.mjs:89` — no top feature bailout (wiring/guards on use) |
| `private-lock` / `Whimsy.sys.mjs:1115` | window | `WhimsyPrivateLock.sys.mjs:874` — no top feature bailout (wiring/guards on use) |
| `ctrl-tab-look` / `Whimsy.sys.mjs:1119` | window | `WhimsyCtrlTab.sys.mjs:83` — no top feature bailout (wiring/guards on use) |
| `window-title-space` / `Whimsy.sys.mjs:1124` | window + promise | `WhimsyWindowTitle.sys.mjs:96` — no top feature bailout (wiring/guards on use) |
| `menu-bar-extra` / `Whimsy.sys.mjs:1131` | idle | helper/session path: `WhimsyMenuBarExtra.init` |
| `global-hotkey` / `Whimsy.sys.mjs:1133` | idle | helper/session path: `WhimsyGlobalHotKey.init` |
| `bionic-reading` / `Whimsy.sys.mjs:1134` | window | helper/session path: `WhimsyBionicReading.init` |
| `print-clean` / `Whimsy.sys.mjs:1135` | idle | `WhimsyPrintClean.sys.mjs:35` — entry feature guard |
| `split-favorites` / `Whimsy.sys.mjs:1136` | window | `WhimsySplitFavorites.sys.mjs:54` — entry feature guard |
| `seasons` / `Whimsy.sys.mjs:1139` | window | `WhimsySeasons.sys.mjs:95` — no top feature bailout (wiring/guards on use) |
| `window-close` / `Whimsy.sys.mjs:1141` | window | `WhimsyWindowClose.sys.mjs:35` — no top feature bailout (wiring/guards on use) |
| `window-on-top` / `Whimsy.sys.mjs:1144` | window | `WhimsyWindowOnTop.sys.mjs:109` — no top feature bailout (wiring/guards on use) |
| `full-url-click` / `Whimsy.sys.mjs:1146` | window | `WhimsyUrlbar.sys.mjs:46` — no top feature bailout (wiring/guards on use) |
| `downloads` / `Whimsy.sys.mjs:1149` | window | `WhimsyDownloads.sys.mjs:161` — no top feature bailout (wiring/guards on use) |
| `sidebar-nav` / `Whimsy.sys.mjs:1154` | window | `WhimsySidebarNav.sys.mjs:80` — no top feature bailout (wiring/guards on use) |
| `tab-move` / `Whimsy.sys.mjs:1156` | window | `WhimsyTabMove.sys.mjs:51` — no top feature bailout (wiring/guards on use) |
| `paste-tabs` / `Whimsy.sys.mjs:1158` | window | `WhimsyPasteTabs.sys.mjs:62` — no top feature bailout (wiring/guards on use) |
| `cheatsheet` / `Whimsy.sys.mjs:1160` | window | `WhimsyCheatSheet.sys.mjs:270` — no top feature bailout (wiring/guards on use) |
| `inbox-zero` / `Whimsy.sys.mjs:1162` | window | `WhimsyDelight.sys.mjs:72` — no top feature bailout (wiring/guards on use) |
| `site-user-agent` / `Whimsy.sys.mjs:1164` | window | `WhimsyUserAgent.sys.mjs:187` — no top feature bailout (wiring/guards on use) |
| `cookie-editor` / `Whimsy.sys.mjs:1185` | idle | helper/session path: `WhimsyCookieEditor.open` |
| `url-schemes` / `Whimsy.sys.mjs:1196` | window | `WhimsyProtocol.sys.mjs:168` — no top feature bailout (wiring/guards on use) |
| `history-preview` / `Whimsy.sys.mjs:1198` | idle | `WhimsyHoverCard.sys.mjs:139` — no top feature bailout (wiring/guards on use) |
| `hover-cards` / `Whimsy.sys.mjs:1202` | first-use | `WhimsyHoverCards.sys.mjs:211` — no top feature bailout (wiring/guards on use) |
| `dev-mode` / `Whimsy.sys.mjs:1209` | window | `WhimsyDevMode.sys.mjs:97` — no top feature bailout (wiring/guards on use) |
| `space-extensions` / `Whimsy.sys.mjs:1235` | window + promise | `WhimsySpaceExtensions.sys.mjs:798` — no top feature bailout (wiring/guards on use) |
| `game-action` / `Whimsy.sys.mjs:1242` | idle | inline helper/registration; no per-window module method |
| `year-in-tabs` / `Whimsy.sys.mjs:1253` | window | `WhimsyStats.sys.mjs:146` — no top feature bailout (wiring/guards on use) |
| `ai-outside-agents` / `Whimsy.sys.mjs:1266` | window | `WhimsyClaude.sys.mjs:489` — no top feature bailout (wiring/guards on use) |
| `next-meeting` / `Whimsy.sys.mjs:1270` | idle | `WhimsyNextMeeting.sys.mjs:688` — no top feature bailout (wiring/guards on use) |
| `ai-connectors` / `Whimsy.sys.mjs:1272` | idle | `WhimsyConnectors.sys.mjs:1145` — command before feature guard |
| `meeting-notes` / `Whimsy.sys.mjs:1275` | idle | `WhimsyMeetingNotes.sys.mjs:295` — entry feature guard |
| `vpn` / `Whimsy.sys.mjs:1281` | window | `WhimsyVPN.sys.mjs:915` — button/UI watcher before feature guard |
| `live-folder-reading` / `Whimsy.sys.mjs:1284` | window | `WhimsyLiveFolderReading.sys.mjs:286` — no top feature bailout (wiring/guards on use) |
| `call-pip` / `Whimsy.sys.mjs:1287` | window | `WhimsyCallPip.sys.mjs:229` — no top feature bailout (wiring/guards on use) |
| `glance-size` / `Whimsy.sys.mjs:1290` | window | `WhimsyGlance.sys.mjs:51` — no top feature bailout (wiring/guards on use) |
| `side-panels` / `Whimsy.sys.mjs:1293` | window | `WhimsySidePanel.sys.mjs:1364` — no top feature bailout (wiring/guards on use) |
| `split-new-tab` / `Whimsy.sys.mjs:1296` | window | `WhimsySplitFlow.sys.mjs:22` — no top feature bailout (wiring/guards on use) |
| `split-layouts` / `Whimsy.sys.mjs:1299` | window | `WhimsySplitLayouts.sys.mjs:162` — no top feature bailout (wiring/guards on use) |
| `command-bar-recent-tabs` / `Whimsy.sys.mjs:1302` | window | helper/session path: `WhimsyRecentTabs.init` |
| `offline-bangs` / `Whimsy.sys.mjs:1305` | window | helper/session path: `WhimsyBangs.init` |
| `space-icon-picker` / `Whimsy.sys.mjs:1309` | window + promise | `WhimsySpaceIcons.sys.mjs:124` — no top feature bailout (wiring/guards on use) |
| `video-speed` / `Whimsy.sys.mjs:1316` | window | helper/session path: `WhimsyVideoSpeed.init` |
| `handoff` / `Whimsy.sys.mjs:1320` | window | `WhimsyHandoff.sys.mjs:48` — no top feature bailout (wiring/guards on use) |
| `playlist` / `Whimsy.sys.mjs:1324` | window | `WhimsyPlaylist.sys.mjs:268` — no top feature bailout (wiring/guards on use) |
| `ai-sheet` / `Whimsy.sys.mjs:1329` | window | inline helper/registration; no per-window module method |
| `ai-provider-commands` / `Whimsy.sys.mjs:1335` | window | `WhimsyAIProviders.sys.mjs:849` — no top feature bailout (wiring/guards on use) |
| `tidy-tabs` / `Whimsy.sys.mjs:1336` | window | `WhimsyAITabs.sys.mjs:72` — no top feature bailout (wiring/guards on use) |
| `ai-page-cards` / `Whimsy.sys.mjs:1337` | window | helper/session path: `WhimsyAIPage.registerCards` |
| `ask-on-page` / `Whimsy.sys.mjs:1338` | idle | `WhimsyAIPage.sys.mjs:113` — no top feature bailout (wiring/guards on use) |
| `page-watch` / `Whimsy.sys.mjs:1341` | idle | `WhimsyPageWatch.sys.mjs:595` — no top feature bailout (wiring/guards on use) |
| `routines` / `Whimsy.sys.mjs:1343` | idle | `WhimsyRoutines.sys.mjs:459` — no top feature bailout (wiring/guards on use) |
| `routines-ui` / `Whimsy.sys.mjs:1345` | idle | `WhimsyRoutinesUI.sys.mjs:354` — entry feature guard |
| `qr-code` / `Whimsy.sys.mjs:1349` | window | `WhimsyQRCode.sys.mjs:86` — no top feature bailout (wiring/guards on use) |
| `svg-save` / `Whimsy.sys.mjs:1353` | window | `WhimsySvgSave.sys.mjs:100` — no top feature bailout (wiring/guards on use) |
| `copy-page-markdown` / `Whimsy.sys.mjs:1357` | idle | `WhimsyMarkdownCopy.sys.mjs:74` — no top feature bailout (wiring/guards on use) |
| `season-toast` / `Whimsy.sys.mjs:1361` | idle | `WhimsySeasonToast.sys.mjs:55` — entry feature guard |
| `selection-verbs` / `Whimsy.sys.mjs:1365` | window | `WhimsyVerbs.sys.mjs:1381` — provider/sheet/commands before feature/custom-key guard |
| `redact` / `Whimsy.sys.mjs:1371` | window | `WhimsyRedactParent.sys.mjs:248` — no top feature bailout (wiring/guards on use) |
| `capture-card` / `Whimsy.sys.mjs:1375` | window | `WhimsyCaptureCard.sys.mjs:114` — no top feature bailout (wiring/guards on use) |
| `space-look` / `Whimsy.sys.mjs:1379` | window + promise | `WhimsySpaceLook.sys.mjs:279` — no top feature bailout (wiring/guards on use) |
| `space-profiles` / `Whimsy.sys.mjs:1387` | window + promise | `WhimsyProfiles.sys.mjs:447` — no top feature bailout (wiring/guards on use) |
| `zap` / `Whimsy.sys.mjs:1394` | window | `WhimsyZap.sys.mjs:455` — no top feature bailout (wiring/guards on use) |
| `link-hints` / `Whimsy.sys.mjs:1396` | window | `WhimsyLinkHints.sys.mjs:139` — no top feature bailout (wiring/guards on use) |
| `search-deck` / `Whimsy.sys.mjs:1400` | window | `WhimsySearchDeck.sys.mjs:101` — no top feature bailout (wiring/guards on use) |
| `already-open` / `Whimsy.sys.mjs:1404` | window | `WhimsyAlreadyOpen.sys.mjs:433` — no top feature bailout (wiring/guards on use) |
| `trails` / `Whimsy.sys.mjs:1407` | window | `WhimsyTrails.sys.mjs:74` — no top feature bailout (wiring/guards on use) |
| `page-actions` / `Whimsy.sys.mjs:1410` | window | `WhimsyPageActions.sys.mjs:127` — no top feature bailout (wiring/guards on use) |
| `page-minimap` / `Whimsy.sys.mjs:1412` | window | `WhimsyMinimap.sys.mjs:522` — no top feature bailout (wiring/guards on use) |
| `split-arc-keys` / `Whimsy.sys.mjs:1415` | window | `WhimsySplitKeys.sys.mjs:140` — no top feature bailout (wiring/guards on use) |
| `upload-clipboard` / `Whimsy.sys.mjs:1418` | window | `WhimsyUploadParent.sys.mjs:?` — no top feature bailout (wiring/guards on use) |
| `upload-badges` / `Whimsy.sys.mjs:1421` | window | `WhimsyUploadBadges.sys.mjs:107` — no top feature bailout (wiring/guards on use) |
| `split-pane-menu` / `Whimsy.sys.mjs:1423` | window | `WhimsySplitPane.sys.mjs:99` — no top feature bailout (wiring/guards on use) |
| `split-row-menu` / `Whimsy.sys.mjs:1425` | window | `WhimsySplitRow.sys.mjs:103` — no top feature bailout (wiring/guards on use) |
| `arc-menus` / `Whimsy.sys.mjs:1427` | window | `WhimsyArcMenus.sys.mjs:182` — no top feature bailout (wiring/guards on use) |
| `space-menu-order` / `Whimsy.sys.mjs:1430` | window | `WhimsySpaceMenu.sys.mjs:90` — no top feature bailout (wiring/guards on use) |
| `archive-tab-menu` / `Whimsy.sys.mjs:1434` | window | `WhimsyArchiveMenu.sys.mjs:105` — no top feature bailout (wiring/guards on use) |
| `menu-icons` / `Whimsy.sys.mjs:1435` | window | `WhimsyMenuIcons.sys.mjs:265` — no top feature bailout (wiring/guards on use) |
| `menu-parity` / `Whimsy.sys.mjs:1439` | window | `WhimsyMenuParity.sys.mjs:677` — no top feature bailout (wiring/guards on use) |
| `search-with` / `Whimsy.sys.mjs:1442` | window | `WhimsySearchWith.sys.mjs:31` — no top feature bailout (wiring/guards on use) |
| `menu-prefs` / `Whimsy.sys.mjs:1446` | window | `WhimsyMenuPrefs.sys.mjs:809` — no top feature bailout (wiring/guards on use) |
| `access-commands` / `Whimsy.sys.mjs:1450` | window | `WhimsyAccessCommands.sys.mjs:364` — no top feature bailout (wiring/guards on use) |
| `settings-commands` / `Whimsy.sys.mjs:1454` | idle | `WhimsySettingsCommands.sys.mjs:681` — no top feature bailout (wiring/guards on use) |
| `do-not-disturb` / `Whimsy.sys.mjs:1458` | window | `WhimsyDoNotDisturb.sys.mjs:187` — no top feature bailout (wiring/guards on use) |
| `paste-guard` / `Whimsy.sys.mjs:1459` | idle | `WhimsyPasteGuard.sys.mjs:166` — no top feature bailout (wiring/guards on use) |
| `focus-sessions` / `Whimsy.sys.mjs:1463` | window | `WhimsyFocusSession.sys.mjs:617` — no top feature bailout (wiring/guards on use) |
| `teach-once` / `Whimsy.sys.mjs:1467` | window | outer feature guard before import; `WhimsyTeach.sys.mjs:536` — no top feature bailout (wiring/guards on use) |
| `space-switch-queue` / `Whimsy.sys.mjs:1473` | window + promise | `WhimsySpaceSwitchQueue.sys.mjs:89` — no top feature bailout (wiring/guards on use) |
| `haptics` / `Whimsy.sys.mjs:1482` | idle | `WhimsyHaptics.sys.mjs:129` — no top feature bailout (wiring/guards on use) |
| `cast` / `Whimsy.sys.mjs:1486` | idle | `WhimsyCast.sys.mjs:67` — no top feature bailout (wiring/guards on use) |
| `email-alias-command` / `Whimsy.sys.mjs:1489` | idle | `WhimsyEmailAliases.sys.mjs:195` — no top feature bailout (wiring/guards on use) |
| `totp-command` / `Whimsy.sys.mjs:1490` | idle | `WhimsyTOTP.sys.mjs:587` — no top feature bailout (wiring/guards on use) |
| `field-editor-command` / `Whimsy.sys.mjs:1492` | idle | `WhimsyFieldEditor.sys.mjs:55` — no top feature bailout (wiring/guards on use) |
| `open-in-browser-commands` / `Whimsy.sys.mjs:1495` | idle | `WhimsyOpenInBrowser.sys.mjs:100` — no top feature bailout (wiring/guards on use) |
| `move-to-new-space` / `Whimsy.sys.mjs:1498` | window + promise | `WhimsyNewSpaceMove.sys.mjs:35` — no top feature bailout (wiring/guards on use) |
| `teach-hints` / `Whimsy.sys.mjs:1505` | idle | helper/session path: `WhimsyTeachHints.init` |
| `isolation` / `Whimsy.sys.mjs:1509` | window + promise | `WhimsyIsolation.sys.mjs:98` — no top feature bailout (wiring/guards on use) |
| `notes` / `Whimsy.sys.mjs:1515` | window | `WhimsyNotesSection.sys.mjs:157` — no top feature bailout (wiring/guards on use) |
| `battery-saver` / `Whimsy.sys.mjs:1517` | window | `WhimsyBatterySaver.sys.mjs:296` — no top feature bailout (wiring/guards on use) |
| `double-escape` / `Whimsy.sys.mjs:1519` | window | `WhimsyFullscreenEscape.sys.mjs:20` — no top feature bailout (wiring/guards on use) |
| `pass-keys-to-page` / `Whimsy.sys.mjs:1521` | window | `WhimsyKeysToPage.sys.mjs:72` — no top feature bailout (wiring/guards on use) |
| `webkit-tabs` / `Whimsy.sys.mjs:1524` | window | `WhimsyWebKit.sys.mjs:1450` — no top feature bailout (wiring/guards on use) |
| `form-protection` / `Whimsy.sys.mjs:1527` | window | `WhimsyFormProtection.sys.mjs:1128` — no top feature bailout (wiring/guards on use) |
| `smart-buttons` / `Whimsy.sys.mjs:1530` | window | `WhimsySmartButtons.sys.mjs:28` — no top feature bailout (wiring/guards on use) |
| `link-lasso` / `Whimsy.sys.mjs:1533` | window | `WhimsyLinkLasso.sys.mjs:193` — no top feature bailout (wiring/guards on use) |
| `font-inspector` / `Whimsy.sys.mjs:1536` | window | `WhimsyInspector.sys.mjs:187` — no top feature bailout (wiring/guards on use) |
| `page-dev` / `Whimsy.sys.mjs:1540` | window | `WhimsyPageDev.sys.mjs:199` — no top feature bailout (wiring/guards on use) |
| `site-popup-chrome` / `Whimsy.sys.mjs:1545` | window | outer feature guard before import; `WhimsySitePopups.sys.mjs:39` — entry feature guard |
| `site-settings` / `Whimsy.sys.mjs:1550` | window | `WhimsySiteSettings.sys.mjs:309` — no top feature bailout (wiring/guards on use) |
| `easel` / `Whimsy.sys.mjs:1564` | window | `WhimsyEasel.sys.mjs:399` — no top feature bailout (wiring/guards on use) |
| `annotations` / `Whimsy.sys.mjs:1567` | window | `WhimsyAnnotations.sys.mjs:431` — no top feature bailout (wiring/guards on use) |

Indirect per-window calls reached from those modules (all post-paint):

| Caller | Target | Feature-off bailout |
|---|---|---|
| `WhimsyLook.sys.mjs:86` | `WhimsyHexPicker.sys.mjs:577` | No top feature gate; picker existence is checked, feature checked when shown |
| `WhimsyCommandBarAI.sys.mjs:441` | `WhimsyCommandBarAgent.sys.mjs:317` | No top feature gate; provider/sheet/listeners installed |
| `WhimsyAIPage.sys.mjs:119` | `WhimsyFindCard.sys.mjs:35` | No top feature gate; once-per-window wiring, action checks availability |
| `WhimsyMenuParity.sys.mjs:693` | `WhimsyShareMenu.sys.mjs:46` | No top feature gate; popup handler checks on use |
| `WhimsyProfiles.sys.mjs:457` | `WhimsyProfileSettings.sys.mjs:218` | No top feature gate; required settings observer wiring |
| `WhimsyProfiles.sys.mjs:458` | `WhimsyProfileMoves.sys.mjs:582` | No top feature gate; move/container hooks |
| `WhimsyRoutines.sys.mjs:461` | `WhimsyRoutineTriggers.sys.mjs:300` | No top feature gate; runtime routine checks |
| `WhimsyWebKit.sys.mjs:1513` | `WhimsyEngineTabs.sys.mjs:2420` | No top feature gate; existing engine tabs and navigation must work |
| `WhimsyEngineTabs.sys.mjs:2662` | `WhimsyEngineContextMenu.sys.mjs:910` | No top feature gate; menu listeners only until use |
| `WhimsyWebKit.sys.mjs:1516` | `WhimsyChromiumSpike.sys.mjs:137` | Once-per-session guard; removal/installed checks, no universal feature gate |

The other overlay hooks are not ordinary new-window feature work: welcome-pages is first-run welcome only; session-strip is file read/privacy preservation; CustomKeys `addKeys` is the keyboard-settings actor's key-list request; history/download Library item metadata, Zap tint, and sharing/theme actions occur when those features are used. `WhimsyStartup.observe(profile-after-change)` runs once per process (autofill defaults, update channel, Library-pref migration, retired prefs, extension snapshot, live-folder hooks, and the guarded space-extension process script), not once per new window. SessionStore's Whimsy patch adds a WeakSet/cheap discard markers, form-data filtering and engine-state rewriting on session updates; those correctness hooks remain unconditional. Dark-pages inversion's early native hook reads the existing context map, not a file or whole-tab loop.

## Firefox lifecycle category entry points (read-only shared engine)

These are the registered callees from `browser/components/BrowserComponents.manifest`, supplementing the Zen trace. Conditional compilation entries can be absent on this macOS build. Native internals and each Firefox feature's transitive implementation are outside the Zen/Whimsy static audit.

- `browser-window-before-initial-xul-layout-document-preparation` → `AutoHideMenubar.init` (`BrowserComponents.manifest:37`).
- `browser-window-before-initial-xul-layout` → `LightweightThemeConsumer.init` (`BrowserComponents.manifest:39`).
- `browser-window-before-initial-xul-layout` → `ToolbarIconColor.init` (`BrowserComponents.manifest:40`).
- `browser-window-before-initial-xul-layout` → `CustomTitlebar.init` (`BrowserComponents.manifest:41`).
- `browser-window-domcontentloaded-before-tabbrowser` → `BrowserDOMWindow.setupInWindow` (`BrowserComponents.manifest:45`).
- `browser-window-domcontentloaded-tabbrowser` → `Tabbrowser.create` (`BrowserComponents.manifest:46`).
- `browser-window-domcontentloaded` → `BrowserWindowTracker.track` (`BrowserComponents.manifest:48`).
- `browser-window-domcontentloaded` → `CustomizableUI.handleNewBrowserWindow` (`BrowserComponents.manifest:49`).
- `browser-window-domcontentloaded` → `gUnifiedExtensions.init` (`BrowserComponents.manifest:50`).
- `browser-window-domcontentloaded` → `FirefoxViewHandler.init` (`BrowserComponents.manifest:51`).
- `browser-window-load-before-sessionstore-init` → `CaptivePortalWatcher.init` (`BrowserComponents.manifest:53`).
- `browser-window-load-before-sessionstore-init` → `ZoomUI.init` (`BrowserComponents.manifest:54`).
- `browser-window-load-before-sessionstore-init` → `SidebarController.init` (`BrowserComponents.manifest:55`).
- `browser-window-load-before-sessionstore-init` → `DownloadsButton.init` (`BrowserComponents.manifest:56`).
- `browser-window-load` → `gUIDensity.init` (`BrowserComponents.manifest:62`).
- `browser-window-load` → `Win10TabletModeUpdater.init` (`BrowserComponents.manifest:63`).
- `browser-window-load` → `CombinedStopReload.ensureInitialized` (`BrowserComponents.manifest:64`).
- `browser-window-load` → `PrivateBrowsingUI.init` (`BrowserComponents.manifest:65`).
- `browser-window-load` → `TaskbarTabsChrome.init` (`BrowserComponents.manifest:66`).
- `browser-window-load` → `BrowserPageActions.init` (`BrowserComponents.manifest:67`).
- `browser-window-load` → `ToolbarKeyboardNavigator.init` (`BrowserComponents.manifest:68`).
- `browser-window-load` → `CustomKeys.initWindow` (`BrowserComponents.manifest:69`).
- `browser-window-delayed-startup` → `ContentAnalysis.initialize` (`BrowserComponents.manifest:71`).
- `browser-window-delayed-startup` → `HomePage.delayedStartup` (`BrowserComponents.manifest:72`).
- `browser-window-delayed-startup` → `LinkPreview.init` (`BrowserComponents.manifest:73`).
- `browser-window-delayed-startup` → `ReportBrokenSite.init` (`BrowserComponents.manifest:74`).
- `browser-window-delayed-startup` → `SearchUIUtils.init` (`BrowserComponents.manifest:75`).
- `browser-window-delayed-startup` → `SharePageAction.init` (`BrowserComponents.manifest:76`).
- `browser-window-delayed-startup` → `TaskbarTabsPageAction.init` (`BrowserComponents.manifest:77`).
- `browser-window-delayed-startup` → `RosettaUtils.maybeWarnAboutRosetta` (`BrowserComponents.manifest:79`).
- `browser-window-delayed-startup` → `ReducedProtectionNotification.observePref` (`BrowserComponents.manifest:81`).
- `browser-window-delayed-startup` → `BrowserOffline.init` (`BrowserComponents.manifest:82`).
- `browser-window-delayed-startup` → `FullZoom.init` (`BrowserComponents.manifest:83`).
- `browser-window-delayed-startup` → `PanelUI.init` (`BrowserComponents.manifest:84`).
- `browser-window-delayed-startup` → `BookmarkingUI.init` (`BrowserComponents.manifest:85`).
- `browser-window-delayed-startup` → `gProtectionsHandler.init` (`BrowserComponents.manifest:86`).
- `browser-window-delayed-startup` → `gTrustPanelHandler.init` (`BrowserComponents.manifest:87`).
- `browser-window-delayed-startup` → `PlacesToolbarHelper.init` (`BrowserComponents.manifest:88`).
- `browser-window-delayed-startup` → `ctrlTab.observePref` (`BrowserComponents.manifest:89`).
- `browser-window-delayed-startup` → `DownloadsButton.initializeIndicator` (`BrowserComponents.manifest:92`).
- `browser-window-delayed-startup` → `FullScreen.init` (`BrowserComponents.manifest:93`).
- `browser-window-delayed-startup` → `gDataNotificationInfoBar.init` (`BrowserComponents.manifest:95`).
- `browser-window-delayed-startup` → `DevelopmentHelpers.init` (`BrowserComponents.manifest:98`).
- `browser-window-delayed-startup` → `gExtensionsNotifications.init` (`BrowserComponents.manifest:100`).
- `browser-window-delayed-startup` → `CaptivePortalWatcher.delayedStartup` (`BrowserComponents.manifest:101`).
- `browser-window-unload-delayed-startup` → `ctrlTab.stopObservingPref` (`BrowserComponents.manifest:160`).
- `browser-window-unload-delayed-startup` → `gProtectionsHandler.uninit` (`BrowserComponents.manifest:161`).
- `browser-window-unload-delayed-startup` → `gTrustPanelHandler.uninit` (`BrowserComponents.manifest:162`).
- `browser-window-unload-delayed-startup` → `FullZoom.destroy` (`BrowserComponents.manifest:163`).
- `browser-window-unload-delayed-startup` → `BrowserOffline.uninit` (`BrowserComponents.manifest:164`).
- `browser-window-unload-delayed-startup` → `PanelUI.uninit` (`BrowserComponents.manifest:165`).
- `browser-window-unload-delayed-startup` → `Win7Features.onCloseWindow` (`BrowserComponents.manifest:166`).
- `browser-window-unload-delayed-startup` → `gBrowserThumbnails.uninit` (`BrowserComponents.manifest:167`).
- `browser-window-delayed-startup` → `SandboxUtils.maybeWarnAboutDisabledContentSandbox` (`BrowserComponents.manifest:194`).
