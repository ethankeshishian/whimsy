# W33 Glance expansion and parent selection

Lane: `lane/w33-glancepin`, based on `9e74f981`. Uncommitted. No import,
mach, build, browser harness, install, or publish was run.
Process-command inspection with `ps` was sandbox-denied; no workaround was attempted.

## Findings and evidence

The state-transition hypothesis is supported by two source-confirmed defects.
It is not correct to infer that a space containing normal tabs necessarily has
only one MRU entry, or that `gBrowser.selectedTab` must always be the parent.
Logical tab attributes, the browser's selected-tab reference, and MRU membership
are distinct state, with independent early-return guards.

1. The real external-link route can reuse a tab. The BrowserDOMWindow overlay
   invokes `gZenGlanceManager.onTabOpen(res, aURI)` after creating the content
   window (`src/browser/modules/BrowserDOMWindow-sys-mjs.patch:19`). Zen passes
   that existing tab and its owner into `openGlance`
   (`src/zen/glance/ZenGlanceManager.mjs:1782`). Before this change,
   `#createBrowserElement` unconditionally executed `currentTab._selected = true`
   at line 345, then selected the child at line 353. If the reused child was
   already selected, the browser setter returned immediately, leaving both
   tabs' `selected` attributes set. The parent already receives its intended
   visual highlight in `#setGlanceStates` (line 1485); logical selection was
   unnecessary. The offline test executes the actual creation method and
   demonstrates this dual-selection state before the fix.
2. Selection has two relevant guards. In the shared, read-only engine,
   `browser/components/tabbrowser/Tabbrowser.sys.mjs:748` returns if the
   requested tab is already `gBrowser.selectedTab`.
   `toolkit/content/widgets/tabbox.js:1009` also refuses to select a tab if its
   `selected` attribute is already set, even when the browser reference differs.
   The latter setter is also visible in
   `src/toolkit/content/widgets/tabbox-js.patch:50`. Before this change,
   `#prepareTabForFullOpen` removed Glance attributes and assigned selectedTab
   without reconciling those flags (`ZenGlanceManager.mjs:1893`).
3. The rename symptom follows the parent's logical flag, independently of the
   browser reference: `src/zen/tabs/ZenTabRenamer.mjs:35` captures `tab.selected`
   on mousedown; lines 49–55 start renaming a title clicked with that flag set.
   A visually highlighted Glance parent must not be logically selected too.
4. Whimsy MRU intentionally excludes Glances
   (`src/zen/whimsy/WhimsyCtrlTab.sys.mjs:316`). History initialization uses that
   eligibility filter (line 137), and opening the switcher filters again
   (line 164). Expanding an already-selected Glance need not emit `TabSelect`,
   so it can remain absent after becoming a normal tab. The existing repair
   only attaches the previous tab on a *later* TabSelect (line 156). Whimsy's
   key handler uses the MRU list's length (line 194); Firefox's switcher starts
   at index 1 (shared engine `browser-ctrlTab.js:525`). A list missing the
   currently shown tab therefore violates the switcher's assumption and can
   skip the parent; a one-entry list does nothing. The prefs enabling this path
   are `browser.ctrlTab.sortByRecentlyUsed=true`,
   `zen.ctrlTab.show-pending-tabs=true`, and `whimsy.feature.ctrl-tab=true`
   (`whimsy/overlay.py:2401`, `whimsy/overlay.py:3688` for generated defaults;
   search the pref names if subsequent overlay entries move these lines).

The pinned-URL reset is a separate action, not the title-click selection path:
`src/zen/tabs/ZenPinnedTabManager.mjs:131` handles the reset button and line 510
restores SessionStore state. Its ordinary click handler (line 183) handles
middle-click closing. Expansion already removes both `glance-id` attributes
(ZenGlanceManager lines 1896–1897), and moving an Essential to the active space
already precedes promotion (line 1821). No URL-reset or site-specific change is
needed.

## Why the November fix and tests missed this

`1924bfb9` repaired a different invariant: in an empty normal-tab section, an
expanded tab appended after the periphery disappeared from `allTabs`, whose
implementation pops the last strip child (`src/browser/components/tabbrowser/content/tabs-mjs.patch:79`).
The `WhimsyGlance.keepExpandedTabsSelectable` wrapper was deliberately removed
by `b9c469c8`, which corrected the overlay's insertion to go before the last
child (`ZenGlanceManager.mjs:1843`). Its absence from today's
`WhimsyGlance.sys.mjs` is not a lost fix. With normal tabs present, the separate
move-before branch executes (line 1841).

The old switching test did have a pinned-plus-normal case and EventUtils quick
Ctrl+Tab. However, it opened a synthetic new Glance through `GlanceTestUtils`,
not a real link/reused-tab route. It selected `other`, then selected the
expanded tab, *before* the first Ctrl+Tab. Those selections repair MRU through
the existing TabSelect listener. Its purported sidebar check assigned
`gBrowser.selectedTab`; it never exercised mouse-down selection or rename.
It already asserted that expansion selected the child, but only in that
synthetic route.

## Changes

- `whimsy/overlay.py:1380`: `glance-parent-logical-selection` removes the
  unconditional logical selection of the parent at Glance creation.
- `whimsy/overlay.py:1390`: `glance-expand-selection-and-mru` calls
  `WhimsyGlance.selectExpandedTab` after removing Glance attributes, before
  expansion's first await. Applied through `python3 whimsy/overlay.py apply`;
  the Zen-file diff is generated, not hand-edited.
- `src/zen/whimsy/WhimsyGlance.sys.mjs:54`: clears the parent's logical flag,
  repairs the child's flag when it disagrees with the browser reference,
  invalidates tab caches, selects through gBrowser's normal machinery, and
  immediately attaches the eligible expanded tab to initialized MRU. It does
  not fabricate a TabSelect, initialize a dormant switcher, or depend on the
  Glance-size feature. The same transition covers pins, Essentials, normal
  parents, reduced motion, and the existing split promotion entry point.
- `src/zen/whimsy/tests/browser_whimsy_glance_expand_switch.js:65`: real
  different-site `_blank` link clicks for pinned and Essential parents;
  Alt-click through the content actor for a normal parent; mouse-click the
  actual expand button. Two normal tabs remain in the same space. Assert
  unique logical selection synchronously after expand, strip membership,
  cleared parent redirection, and immediate `[expanded, parent]` MRU. The
  first action is a real quick Ctrl+Tab with no intervening selection; also
  hold Ctrl until the actual switcher opens, release it, return to the
  expanded tab, and synthesize a click at the parent's center. A second fresh
  Glance checks a direct title click after expansion with no keyboard action.
  Both clicks must select the parent, show its page, and leave neither
  `tab-label-input` nor `zen-renaming-tab`. Added a separate history-refresh
  case while Glance is open. Kept all five earlier parent/empty-space cases.
- `whimsy/tests/test_glance_expand.mjs:1`: ten engine-free tests execute the
  actual old and overlaid Zen creation/promotion methods and real Whimsy
  helper. Cover dual selection, missing MRU, stale flags blocking a genuine
  switch, all three parent kinds, and an uninitialized MRU. DOM, browser
  guards, and MRU storage are modeled; these tests do not establish native
  key routing or page visibility.

## Validation and remaining verification

Passed: all 10 offline tests, Node syntax checks of changed JS/modules,
Python AST parsing of overlay.py, browser.toml parsing, and `git diff --check`.
Overlay apply and check both report `0 problems, 0 not applied`. Precheck exits 1 only for
missing engine strings in this engine-less worktree and requests BUILD: faster.
No build or import was attempted to resolve that expected worktree limitation.

These results establish the two source defects and the transition repair. They
do **not** establish the complete owner's normal-tabs reproduction in a running
build. In particular, the normal-tabs move uses `#handleTabMove`, whose
`#updateTabsAfterInsert` ordinarily clears duplicate selection flags (shared
engine `Tabbrowser.sys.mjs:8396`). Therefore the opening dual-selection defect
alone is insufficient proof that the parent remains logically selected after
every expansion with normal tabs. The added end-to-end regressions must still
run in the owner's built browser; do not call this lane browser-green yet.

Pending browser consumers found by searching the changed module/manager names:
`browser_whimsy_glance_expand_switch.js`, `browser_whimsy_glance_expand_from_pinned.js`,
`browser_whimsy_ctrl_tab_mru.js`, `browser_whimsy_glance_size.js`,
`browser_whimsy_glance_close_while_opening.js`, `browser_whimsy_glance_split_action.js`,
`browser_whimsy_glance_and_split_persistence.js`, `browser_whimsy_glance_button_contrast.js`,
`browser_whimsy_peek_essential_links.js`, `browser_whimsy_external_links.js`,
`browser_whimsy_link_accel_click.js`, `browser_whimsy_split_alt_click.js`,
`browser_whimsy_security_actor_principals.js`, `browser_whimsy_side_panel_pip.js`,
`browser_whimsy_side_panel_pip_resize.js`, `browser_whimsy_search_deck.js`,
`browser_whimsy_focus_session.js`, `browser_whimsy_screens.js`,
`browser_whimsy_menu_order.js`, `browser_whimsy_favicon_home.js`,
`browser_whimsy_passkey_extension.js`, and `browser_whimsy_space_history.js`.
Also run Zen's `src/zen/tests/glance/` suite and split-with-Glance test because
the creation hotfix changes the manager itself. Run through the owner's queue;
this lane intentionally ran no mach or browser-test command.

## Exact built-Whimsy confirmation steps

1. Use a build containing this diff. Expand the sidebar. Keep Arc MRU Ctrl+Tab,
   Glance, external links in Glance, and tab renaming enabled.
2. In one space, keep at least two normal tabs. Pin a third tab on one site.
   From that pinned tab, click a different-site link that opens a new tab;
   it should open in Glance. Also repeat with Alt-click on a regular link.
3. Click Glance's expand button. Immediately press and release Ctrl+Tab,
   without selecting any other tab first. The original pinned tab and its
   page must become active. Press Ctrl+Tab again: the expanded page returns.
4. Hold Ctrl, press Tab, verify the visible switcher highlights the parent,
   and release Ctrl. The parent must become active. Ctrl+Tab back again.
5. Click the pinned tab in the sidebar, specifically its title. Its page must
   appear; no rename text field may open. Open and expand another Glance and
   click the pinned title directly, without Ctrl+Tab; expect the same result.
6. Repeat with an Essential and a normal parent (Alt-click for the latter).
   Repeat the pin/Essential flow in a space containing only pinned tabs.
   With reduced motion enabled, repeat once more. Expansion must always make
   a selectable normal tab in the current space, and returning must show the
   parent's actual page, not just change its sidebar highlight.
7. Optional Browser Console inspection immediately after expansion:
   `gBrowser.selectedTab` must identify the expanded normal tab;
   `gBrowser.tabs.filter(t => t.selected)` must contain only it;
   `ctrlTab.tabList.slice(0, 2)` must be `[expanded, parent]`.
