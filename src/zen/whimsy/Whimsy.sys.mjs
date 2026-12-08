/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Whimsy's entry point. Zen's startup calls Whimsy.initWindow(window) once per
// browser window (a hook re-applied by whimsy/overlay.py after each upstream
// sync). Each feature can be switched off with whimsy.feature.<id>, which
// overlay.py does when Zen ships the same feature itself.

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  PrivateBrowsingUtils: "resource://gre/modules/PrivateBrowsingUtils.sys.mjs",
  WhimsyAI: "resource:///modules/whimsy/WhimsyAI.sys.mjs",
  WhimsyChatPanel: "resource:///modules/whimsy/WhimsyChatPanel.sys.mjs",
  WhimsyChatAgent: "resource:///modules/whimsy/WhimsyChatAgent.sys.mjs",
  WhimsyAICompare: "resource:///modules/whimsy/WhimsyAICompare.sys.mjs",
  WhimsyAIFill: "resource:///modules/whimsy/WhimsyAIFill.sys.mjs",
  WhimsyAIPageEdits: "resource:///modules/whimsy/WhimsyAIPageEdits.sys.mjs",
  WhimsyAITabRequests: "resource:///modules/whimsy/WhimsyAITabRequests.sys.mjs",
  WhimsyAITranslate: "resource:///modules/whimsy/WhimsyAITranslate.sys.mjs",
  WhimsyScamCheck: "resource:///modules/whimsy/WhimsyScamCheck.sys.mjs",
  WhimsyTaskFolder: "resource:///modules/whimsy/WhimsyTaskFolder.sys.mjs",
  WhimsyConnectors: "resource:///modules/whimsy/WhimsyConnectors.sys.mjs",
  WhimsyMeetingNotes: "resource:///modules/whimsy/WhimsyMeetingNotes.sys.mjs",
  WhimsyCommandBarAI: "resource:///modules/whimsy/WhimsyCommandBarAI.sys.mjs",
  WhimsyDictation: "resource:///modules/whimsy/WhimsyDictation.sys.mjs",
  WhimsyAICommands: "resource:///modules/whimsy/WhimsyAICommands.sys.mjs",
  WhimsyAIIndex: "resource:///modules/whimsy/WhimsyAIIndex.sys.mjs",
  WhimsyAdultHistory: "resource:///modules/whimsy/WhimsyAdultHistory.sys.mjs",
  WhimsyAISelectionCard: "resource:///modules/whimsy/WhimsyAISelectionCard.sys.mjs",
  WhimsyGoogleSearch: "resource:///modules/whimsy/WhimsyGoogleSearch.sys.mjs",
  WhimsyCommandBarUpdates: "resource:///modules/whimsy/WhimsyCommandBarUpdates.sys.mjs",
  WhimsyAppIcon: "resource:///modules/whimsy/WhimsyAppIcon.sys.mjs",
  WhimsyCommandBar: "resource:///modules/whimsy/WhimsyCommandBar.sys.mjs",
  WhimsyCommands: "resource:///modules/whimsy/WhimsyCommands.sys.mjs",
  WhimsyCookieBanners: "resource:///modules/whimsy/WhimsyCookieBanners.sys.mjs",
  WhimsyCopy: "resource:///modules/whimsy/WhimsyCopy.sys.mjs",
  WhimsyExternalLinks: "resource:///modules/whimsy/WhimsyExternalLinks.sys.mjs",
  WhimsyFolderColors: "resource:///modules/whimsy/WhimsyFolderColors.sys.mjs",
  WhimsyFollowerTabs: "resource:///modules/whimsy/WhimsyFollowerTabs.sys.mjs",
  WhimsyGithubReviews: "resource:///modules/whimsy/WhimsyGithubReviews.sys.mjs",
  WhimsyLibrarySection: "resource:///modules/whimsy/WhimsyLibrarySection.sys.mjs",
  WhimsyRoutinesUI: "resource:///modules/whimsy/WhimsyRoutinesUI.sys.mjs",
  WhimsyLiveFolders: "resource:///modules/whimsy/WhimsyLiveFolders.sys.mjs",
  WhimsyLook: "resource:///modules/whimsy/WhimsyLook.sys.mjs",
  WhimsyAmbient: "resource:///modules/whimsy/WhimsyAmbient.sys.mjs",
  WhimsyMedia: "resource:///modules/whimsy/WhimsyMedia.sys.mjs",
  WhimsyPage: "resource:///modules/whimsy/WhimsyPage.sys.mjs",
  WhimsyQuickWindow: "resource:///modules/whimsy/WhimsyQuickWindow.sys.mjs",
  WhimsyShortcuts: "resource:///modules/whimsy/WhimsyShortcuts.sys.mjs",
  WhimsySpaces: "resource:///modules/whimsy/WhimsySpaces.sys.mjs",
  // batch6: split view extras.
  WhimsySplit: "resource:///modules/whimsy/WhimsySplit.sys.mjs",
  WhimsyCmdTabNumbers: "resource:///modules/whimsy/WhimsyCmdTabNumbers.sys.mjs",
  WhimsyTabs: "resource:///modules/whimsy/WhimsyTabs.sys.mjs",
  WhimsyUpdates: "resource:///modules/whimsy/WhimsyUpdates.sys.mjs",
  // batch8: tab lifecycle
  WhimsyArchive: "resource:///modules/whimsy/WhimsyArchive.sys.mjs",
  WhimsyUndo: "resource:///modules/whimsy/WhimsyUndo.sys.mjs",
  WhimsySnooze: "resource:///modules/whimsy/WhimsySnooze.sys.mjs",
  WhimsyFaviconHome: "resource:///modules/whimsy/WhimsyFaviconHome.sys.mjs",
  WhimsyTreeTabs: "resource:///modules/whimsy/WhimsyTreeTabs.sys.mjs",
  // w27-tabkeys: Move Tab Up/Down and Paste Tabs (keyboard sidebar focus).
  WhimsyTabMove: "resource:///modules/whimsy/WhimsyTabMove.sys.mjs",
  WhimsyPasteTabs: "resource:///modules/whimsy/WhimsyPasteTabs.sys.mjs",
  WhimsyFireButton: "resource:///modules/whimsy/WhimsyFireButton.sys.mjs",
  WhimsyHeavyTabs: "resource:///modules/whimsy/WhimsyHeavyTabs.sys.mjs",
  WhimsyTabSleep: "resource:///modules/whimsy/WhimsyTabSleep.sys.mjs",
  // W11-07: Whimsy Home or Firefox Home for new windows and new tabs.
  WhimsyHome: "resource:///modules/whimsy/WhimsyHome.sys.mjs",
  WhimsySpaceArchive: "resource:///modules/whimsy/WhimsySpaceArchive.sys.mjs", // batch9: spaces
  WhimsySpaceLock: "resource:///modules/whimsy/WhimsySpaceLock.sys.mjs", // batch9: spaces
  WhimsySpaceExtensions: "resource:///modules/whimsy/WhimsySpaceExtensions.sys.mjs", // ext: per-space extensions
});

// batch9p: Scratch and private tabs
ChromeUtils.defineESModuleGetters(lazy, {
  WhimsyPrivate: "resource:///modules/whimsy/WhimsyPrivate.sys.mjs",
  WhimsyPrivateLock: "resource:///modules/whimsy/WhimsyPrivateLock.sys.mjs",
  // W13 ctrltab: the rounder Ctrl+Tab card.
  WhimsyCaptureCard: "resource:///modules/whimsy/WhimsyCaptureCard.sys.mjs",
  WhimsyCtrlTab: "resource:///modules/whimsy/WhimsyCtrlTab.sys.mjs",
  WhimsyPrivateMove: "resource:///modules/whimsy/WhimsyPrivateMove.sys.mjs",
  // batch13: page & reading
  WhimsyBionicReading: "resource:///modules/whimsy/WhimsyBionicReading.sys.mjs",
  WhimsyMenuBarExtra: "resource:///modules/whimsy/WhimsyMenuBarExtra.sys.mjs",
  WhimsyGlobalHotKey: "resource:///modules/whimsy/WhimsyGlobalHotKey.sys.mjs",
  WhimsyPrintClean: "resource:///modules/whimsy/WhimsyPrintClean.sys.mjs",
  WhimsySplitFavorites: "resource:///modules/whimsy/WhimsySplitFavorites.sys.mjs",
  // batch7: new feature modules
  WhimsySeasons: "resource:///modules/whimsy/WhimsySeasons.sys.mjs",
  WhimsyWindowClose: "resource:///modules/whimsy/WhimsyWindowClose.sys.mjs",
  WhimsyWindowOnTop: "resource:///modules/whimsy/WhimsyWindowOnTop.sys.mjs",
  WhimsyUrlbar: "resource:///modules/whimsy/WhimsyUrlbar.sys.mjs",
  WhimsyDownloads: "resource:///modules/whimsy/WhimsyDownloads.sys.mjs",
  WhimsySidebarNav: "resource:///modules/whimsy/WhimsySidebarNav.sys.mjs",
  WhimsyCheatSheet: "resource:///modules/whimsy/WhimsyCheatSheet.sys.mjs",
  WhimsyDelight: "resource:///modules/whimsy/WhimsyDelight.sys.mjs",
  WhimsyUserAgent: "resource:///modules/whimsy/WhimsyUserAgent.sys.mjs",
  WhimsyWebKit: "resource:///modules/whimsy/WhimsyWebKit.sys.mjs",
  WhimsyCookieEditor: "resource:///modules/whimsy/WhimsyCookieEditor.sys.mjs",
  // batch hover: shared hover card (History rows, People cards).
  WhimsyHoverCard: "resource:///modules/whimsy/WhimsyHoverCard.sys.mjs",
  WhimsyHoverCards: "resource:///modules/whimsy/WhimsyHoverCards.sys.mjs",
  WhimsyProtocol: "resource:///modules/whimsy/WhimsyProtocol.sys.mjs",
  // batch hist: visit-space recorder.
  WhimsySpaceHistory: "resource:///modules/whimsy/WhimsySpaceHistory.sys.mjs",
  WhimsyDevMode: "resource:///modules/whimsy/WhimsyDevMode.sys.mjs",
  WhimsyStats: "resource:///modules/whimsy/WhimsyStats.sys.mjs",
  WhimsyReadAloud: "resource:///modules/whimsy/WhimsyReadAloud.sys.mjs",
  // W32 perf: dev-only init timing.
  WhimsyPerfMarks: "resource:///modules/whimsy/WhimsyPerfMarks.sys.mjs",
});

// Outside agents (local MCP server for Claude Code and other apps).
ChromeUtils.defineESModuleGetters(lazy, {
  WhimsyClaude: "resource:///modules/whimsy/WhimsyClaude.sys.mjs",
  // meeting: Next meeting in the sidebar
  WhimsyNextMeeting: "resource:///modules/whimsy/WhimsyNextMeeting.sys.mjs",
});

// tierC-vpn: VPN (Firefox's built-in IP Protection).
ChromeUtils.defineESModuleGetters(lazy, {
  WhimsyVPN: "resource:///modules/whimsy/WhimsyVPN.sys.mjs",
});

// wave7/spaceanim: space switches play one at a time (Arc).
ChromeUtils.defineESModuleGetters(lazy, {
  WhimsySpaceSwitchQueue: "resource:///modules/whimsy/WhimsySpaceSwitchQueue.sys.mjs",
});

// W32 haptics (Elaris item 5): trackpad taps at stops and landings.
ChromeUtils.defineESModuleGetters(lazy, {
  WhimsyHaptics: "resource:///modules/whimsy/WhimsyHaptics.sys.mjs",
});

// wave3/private: RSS reading (unread counts, Reader View items).
ChromeUtils.defineESModuleGetters(lazy, {
  WhimsyLiveFolderReading: "resource:///modules/whimsy/WhimsyLiveFolderReading.sys.mjs",
  // wave3/private: floating calls (Arc).
  WhimsyCallPip: "resource:///modules/whimsy/WhimsyCallPip.sys.mjs",
});

// batch3glance: Glance size and split view (Arc parity).
ChromeUtils.defineESModuleGetters(lazy, {
  WhimsyGlance: "resource:///modules/whimsy/WhimsyGlance.sys.mjs",
  WhimsySidePanel: "resource:///modules/whimsy/WhimsySidePanel.sys.mjs",
  WhimsySplitFlow: "resource:///modules/whimsy/WhimsySplitFlow.sys.mjs",
  WhimsySplitLayouts: "resource:///modules/whimsy/WhimsySplitLayouts.sys.mjs",
});

// wave3/cmdbar: recent tabs in the empty command bar.
ChromeUtils.defineESModuleGetters(lazy, {
  WhimsyRecentTabs: "resource:///modules/whimsy/WhimsyRecentTabs.sys.mjs",
});

// wave3/cmdbar: offline bangs.
ChromeUtils.defineESModuleGetters(lazy, {
  WhimsyBangs: "resource:///modules/whimsy/WhimsyBangs.sys.mjs",
});

// wave3/icons: Arc's space icon picker.
ChromeUtils.defineESModuleGetters(lazy, {
  WhimsySpaceIcons: "resource:///modules/whimsy/WhimsySpaceIcons.sys.mjs",
});

// wave3/speed: speed control on videos.
ChromeUtils.defineESModuleGetters(lazy, {
  WhimsyVideoSpeed: "resource:///modules/whimsy/WhimsyVideoSpeed.sys.mjs",
  WhimsyVideoSummary: "resource:///modules/whimsy/WhimsyVideoSummary.sys.mjs",
});

// W23 voice-image: image text.
ChromeUtils.defineESModuleGetters(lazy, {
  WhimsyImageText: "resource:///modules/whimsy/WhimsyImageText.sys.mjs",
});


// wave3: handoff. Firefox's Handoff without private tabs or Scratch.
ChromeUtils.defineESModuleGetters(lazy, {
  WhimsyHandoff: "resource:///modules/whimsy/WhimsyHandoff.sys.mjs",
});


// wave3: playlist.
ChromeUtils.defineESModuleGetters(lazy, {
  WhimsyPlaylist: "resource:///modules/whimsy/WhimsyPlaylist.sys.mjs",
});


// wave3/ai: AI v1.
ChromeUtils.defineESModuleGetters(lazy, {
  WhimsyAIProviders: "resource:///modules/whimsy/WhimsyAIProviders.sys.mjs",
  WhimsyAITabs: "resource:///modules/whimsy/WhimsyAITabs.sys.mjs",
  WhimsyAIPage: "resource:///modules/whimsy/WhimsyAIPage.sys.mjs",
  WhimsyPageWatch: "resource:///modules/whimsy/WhimsyPageWatch.sys.mjs",
  WhimsyRoutines: "resource:///modules/whimsy/WhimsyRoutines.sys.mjs",
});

// wave5/quick: QR code for any page (Firefox's QR dialog, exposed).
ChromeUtils.defineESModuleGetters(lazy, {
  WhimsyQRCode: "resource:///modules/whimsy/WhimsyQRCode.sys.mjs",
  WhimsySvgSave: "resource:///modules/whimsy/WhimsySvgSave.sys.mjs",
});

// wave5/quick: Copy page as Markdown.
ChromeUtils.defineESModuleGetters(lazy, {
  WhimsyMarkdownCopy: "resource:///modules/whimsy/WhimsyMarkdownCopy.sys.mjs",
});

// wave9/mini: a site's popup window shows its read-only address (W8-23).
ChromeUtils.defineESModuleGetters(lazy, {
  WhimsySitePopups: "resource:///modules/whimsy/WhimsySitePopups.sys.mjs",
});

// wave5/quick: new season toast.
ChromeUtils.defineESModuleGetters(lazy, {
  WhimsySeasonToast: "resource:///modules/whimsy/WhimsySeasonToast.sys.mjs",
});

// wave5/verbs: do-with-selection verbs.
ChromeUtils.defineESModuleGetters(lazy, {
  WhimsyVerbs: "resource:///modules/whimsy/WhimsyVerbs.sys.mjs",
});

// wave5: redact in screenshots.
ChromeUtils.defineESModuleGetters(lazy, {
  WhimsyRedact: "resource:///modules/whimsy/WhimsyRedactParent.sys.mjs",
});

// wave5/look: a look per space (font, density, title lines, a Zen Mod).
ChromeUtils.defineESModuleGetters(lazy, {
  WhimsySpaceLook: "resource:///modules/whimsy/WhimsySpaceLook.sys.mjs",
});

// wave5/profiles: Arc's profiles on containers.
ChromeUtils.defineESModuleGetters(lazy, {
  WhimsyProfiles: "resource:///modules/whimsy/WhimsyProfiles.sys.mjs",
});

// wave6/zap: Zap (erase page elements).
ChromeUtils.defineESModuleGetters(lazy, {
  WhimsyZap: "resource:///modules/whimsy/WhimsyZap.sys.mjs",
});

// wave6/zap: Link hints (keyboard-only clicking).
ChromeUtils.defineESModuleGetters(lazy, {
  WhimsyLinkHints: "resource:///modules/whimsy/WhimsyLinkHints.sys.mjs",
});

// wave7/menus: the space menu's order (Delete last).
ChromeUtils.defineESModuleGetters(lazy, {
  WhimsySpaceMenu: "resource:///modules/whimsy/WhimsySpaceMenu.sys.mjs",
});

// wave6/search: Instant result and the Search Deck.
ChromeUtils.defineESModuleGetters(lazy, {
  WhimsySearchDeck: "resource:///modules/whimsy/WhimsySearchDeck.sys.mjs",
});

// W28: Search With ▸ in the selection menu.
ChromeUtils.defineESModuleGetters(lazy, {
  WhimsySearchWith: "resource:///modules/whimsy/WhimsySearchWith.sys.mjs",
});

// wave6: Already open (Arc parity).
ChromeUtils.defineESModuleGetters(lazy, {
  WhimsyAlreadyOpen: "resource:///modules/whimsy/WhimsyAlreadyOpen.sys.mjs",
});

// wave6: Trails (branching back/forward menu).
ChromeUtils.defineESModuleGetters(lazy, {
  WhimsyTrails: "resource:///modules/whimsy/WhimsyTrails.sys.mjs",
});

// wave6: Page actions (schema.org data -> a pill in the address bar).
ChromeUtils.defineESModuleGetters(lazy, {
  WhimsyMinimap: "resource:///modules/whimsy/WhimsyMinimap.sys.mjs",
  WhimsyPageActions: "resource:///modules/whimsy/WhimsyPageActions.sys.mjs",
});

// wave6/parity: Arc's Split View keys.
ChromeUtils.defineESModuleGetters(lazy, {
  WhimsySplitKeys: "resource:///modules/whimsy/WhimsySplitKeys.sys.mjs",
  WhimsyArcMenus: "resource:///modules/whimsy/WhimsyArcMenus.sys.mjs",
});

// wave7/menus2: Arc's archive words in the tab menu; menu icons option.
ChromeUtils.defineESModuleGetters(lazy, {
  WhimsyArchiveMenu: "resource:///modules/whimsy/WhimsyArchiveMenu.sys.mjs",
  WhimsyMenuIcons: "resource:///modules/whimsy/WhimsyMenuIcons.sys.mjs",
});

// wave7/keys: commands for features reachable only from Settings or menus.
ChromeUtils.defineESModuleGetters(lazy, {
  WhimsyAccessCommands: "resource:///modules/whimsy/WhimsyAccessCommands.sys.mjs",
});

// wave7/focus: Do Not Disturb and paste guard.
ChromeUtils.defineESModuleGetters(lazy, {
  WhimsyDoNotDisturb: "resource:///modules/whimsy/WhimsyDoNotDisturb.sys.mjs",
  WhimsyFocusSession: "resource:///modules/whimsy/WhimsyFocusSession.sys.mjs",
  WhimsyPasskeys: "resource:///modules/whimsy/WhimsyPasskeys.sys.mjs",
  WhimsyPasteGuard: "resource:///modules/whimsy/WhimsyPasteGuard.sys.mjs",
});

// wave7/teach: Teach once.
ChromeUtils.defineESModuleGetters(lazy, {
  WhimsyTeach: "resource:///modules/whimsy/WhimsyTeach.sys.mjs",
});

// wave7/security: upload from the clipboard checks Cmd+V in the parent.
ChromeUtils.defineESModuleGetters(lazy, {
  WhimsyUploadParent: "resource:///modules/whimsy/WhimsyUploadParent.sys.mjs",
  WhimsyUploadBadges: "resource:///modules/whimsy/WhimsyUploadBadges.sys.mjs",
});

// wave7/split: a split pane's ⋯ menu on its hover header.
ChromeUtils.defineESModuleGetters(lazy, {
  WhimsySplitPane: "resource:///modules/whimsy/WhimsySplitPane.sys.mjs",
});
// wave7/split2: Arc's right-click menu on a split's sidebar row.
ChromeUtils.defineESModuleGetters(lazy, {
  WhimsySplitRow: "resource:///modules/whimsy/WhimsySplitRow.sys.mjs",
});

// wave7/menuprefs: Settings → Menus (which right-click menu rows show).
ChromeUtils.defineESModuleGetters(lazy, {
  WhimsyMenuParity: "resource:///modules/whimsy/WhimsyMenuParity.sys.mjs",
  WhimsyMenuPrefs: "resource:///modules/whimsy/WhimsyMenuPrefs.sys.mjs",
});

// wave7/small: Cast to AirPlay.
ChromeUtils.defineESModuleGetters(lazy, {
  WhimsyCast: "resource:///modules/whimsy/WhimsyCast.sys.mjs",
});

// wave7/small: Create Email Alias in the command bar.
ChromeUtils.defineESModuleGetters(lazy, {
  WhimsyEmailAliases: "resource:///modules/whimsy/WhimsyEmailAliases.sys.mjs",
});

// W28 verification codes (TOTP).
ChromeUtils.defineESModuleGetters(lazy, {
  WhimsyTOTP: "resource:///modules/whimsy/WhimsyTOTP.sys.mjs",
});

// W24 emoji: emoji from the command bar (":" or the Emoji command).
ChromeUtils.defineESModuleGetters(lazy, {
  WhimsyEmoji: "resource:///modules/whimsy/WhimsyEmoji.sys.mjs",
});

// wave7/small: Move to ▸ New Space… (tab menu, split row menu, command bar).
ChromeUtils.defineESModuleGetters(lazy, {
  WhimsyNewSpaceMove: "resource:///modules/whimsy/WhimsyNewSpaceMove.sys.mjs",
});

// wave7/small: Teach once hints for Link hints and Instant result.
ChromeUtils.defineESModuleGetters(lazy, {
  WhimsyTeachHints: "resource:///modules/whimsy/WhimsyTeachHints.sys.mjs",
});

// wave8/isolation: a tab never lives in a space of another profile.
ChromeUtils.defineESModuleGetters(lazy, {
  WhimsyIsolation: "resource:///modules/whimsy/WhimsyIsolation.sys.mjs",
});

// wave8/cmds: W8-42 New Note command and menu item.
ChromeUtils.defineESModuleGetters(lazy, {
  WhimsyNotes: "resource:///modules/whimsy/WhimsyNotesSection.sys.mjs",
});

// wave10 (W10-12): a command per setting.
ChromeUtils.defineESModuleGetters(lazy, {
  WhimsySettingsCommands: "resource:///modules/whimsy/WhimsySettingsCommands.sys.mjs",
});

// wave9: Battery saver (threshold, auto-off, throttles).
ChromeUtils.defineESModuleGetters(lazy, {
  WhimsyBatterySaver: "resource:///modules/whimsy/WhimsyBatterySaver.sys.mjs",
});

// W27: Press Esc twice to leave full screen.
ChromeUtils.defineESModuleGetters(lazy, {
  WhimsyFullscreenEscape: "resource:///modules/whimsy/WhimsyFullscreenEscape.sys.mjs",
  WhimsyKeysToPage: "resource:///modules/whimsy/WhimsyKeysToPage.sys.mjs",
});

// wave9: form protection (W9-03)
ChromeUtils.defineESModuleGetters(lazy, {
  WhimsyFormProtection: "resource:///modules/whimsy/WhimsyFormProtection.sys.mjs",
});

// W27: Edit Field in Text Editor.
ChromeUtils.defineESModuleGetters(lazy, {
  WhimsyFieldEditor: "resource:///modules/whimsy/WhimsyFieldEditor.sys.mjs",
});

// W28: "Open in Safari" / "Open in Chrome" (research/multi-engine.md).
ChromeUtils.defineESModuleGetters(lazy, {
  WhimsyOpenInBrowser: "resource:///modules/whimsy/WhimsyOpenInBrowser.sys.mjs",
});

// batch9: W9-06 smart address bar buttons.
ChromeUtils.defineESModuleGetters(lazy, {
  WhimsySmartButtons: "resource:///modules/whimsy/WhimsySmartButtons.sys.mjs",
});

// wave9: W8-29 link lasso commands.
ChromeUtils.defineESModuleGetters(lazy, {
  WhimsyLinkLasso: "resource:///modules/whimsy/WhimsyLinkLasso.sys.mjs",
});

// W27: the window title names its space.
ChromeUtils.defineESModuleGetters(lazy, {
  WhimsyWindowTitle: "resource:///modules/whimsy/WhimsyWindowTitle.sys.mjs",
});

// W29: Match the page, the space colour editor's per-space page tint.
ChromeUtils.defineESModuleGetters(lazy, {
  WhimsyPageTint: "resource:///modules/whimsy/WhimsyPageTint.sys.mjs",
});

// wave9: Inspector (Font Inspector & Element Inspector lite).
ChromeUtils.defineESModuleGetters(lazy, {
  WhimsyInspector: "resource:///modules/whimsy/WhimsyInspector.sys.mjs",
});

// wave9/pagedev: Fonts on This Page, Page Colors, Built With.
ChromeUtils.defineESModuleGetters(lazy, {
  WhimsyPageDev: "resource:///modules/whimsy/WhimsyPageDev.sys.mjs",
});

// wave9: W9-04 site settings ("This Site" in Zen's site panel).
ChromeUtils.defineESModuleGetters(lazy, {
  WhimsyDarkPages: "resource:///modules/whimsy/WhimsyDarkPages.sys.mjs",
  WhimsySiteSettings: "resource:///modules/whimsy/WhimsySiteSettings.sys.mjs",
});

// wave5: Easel.
ChromeUtils.defineESModuleGetters(lazy, {
  WhimsyEasel: "resource:///modules/whimsy/WhimsyEasel.sys.mjs",
  WhimsyAnnotations: "resource:///modules/whimsy/WhimsyAnnotations.sys.mjs",
});

const BROWSER_SHEET = "chrome://browser/content/whimsy/whimsy-browser.css";
const SURFACE_SHEET = "chrome://browser/content/whimsy/whimsy-surface.css";
const UI_ZOOM_PREF = "whimsy.ui-zoom";
// wave7/small: lazy init (see initWindow).
const LAZY_INIT_PREF = "whimsy.startup.lazy-init";
const DEFER_TIMEOUT_MS = 2000;

// W32 perf: the init tier of each window step that doesn't run at once.
// A step not listed here is "window": it runs in initWindow, in order,
// because first paint, a shortcut, a menu, a page actor or a session
// piece needs it. "idle" steps run in order once the window is first idle
// (at most DEFER_TIMEOUT_MS later); "first-use" steps only when one of
// their triggers fires. A trigger ("event:<type>", heard on the window,
// capturing) runs its step early, once, with that event, so a feature
// works the same however soon it is used. With whimsy.startup.lazy-init
// off every step runs within initWindow. whimsy/precheck.py checks this table
// against initWindow.
// Command-bar-only rows: a key or a click can open the command bar, so
// the first one starts them.
const COMMAND_BAR = ["event:keydown", "event:mousedown"];
const INIT_TIERS = {
  "app-icon": "idle",
  "ai-draft-reply": { when: "idle", triggers: COMMAND_BAR },
  "github-reviews": "idle",
  // The Library's section classes are not part of the initial browser UI.
  // Registry use (including an early Library command) flushes idle steps.
  "library-sections": "idle",
  "update-channel": "idle",
  updates: "idle",
  "menu-bar-extra": "idle",
  "global-hotkey": "idle",
  "print-clean": "idle",
  "cookie-editor": "idle",
  "history-preview": "idle",
  // The tab card starts on the first tab hover.
  "hover-cards": { when: "first-use", triggers: ["event:TabHoverStart"] },
  "game-action": "idle",
  "next-meeting": "idle",
  "ai-connectors": "idle",
  "meeting-notes": "idle",
  // Ask on page lives in the find bar; the first find bar starts it.
  "ask-on-page": { when: "idle", triggers: ["event:TabFindInitialized", ...COMMAND_BAR] },
  "page-watch": "idle",
  routines: "idle",
  "routines-ui": "idle",
  "copy-page-markdown": "idle",
  "season-toast": "idle",
  "settings-commands": { when: "idle", triggers: COMMAND_BAR },
  "paste-guard": { when: "idle", triggers: COMMAND_BAR },
  cast: "idle",
  "email-alias-command": "idle",
  "totp-command": "idle",
  "field-editor-command": "idle",
  "open-in-browser-commands": "idle",
  "teach-hints": "idle",
  // W32 haptics: only listens for drags, drops and space switches; nothing
  // to feel in a window's first moments.
  haptics: "idle",
};

function initTier(name) {
  const entry = INIT_TIERS[name] ?? "window";
  return typeof entry == "string" ? { when: entry, triggers: [] } : { when: entry.when, triggers: entry.triggers ?? [] };
}

export const Whimsy = {
  featureEnabled(id) {
    return Services.prefs.getBoolPref(`whimsy.feature.${id}`, true);
  },

  // Whimsy's page tools actor (per-tab volume and the page tools). Its
  // child only starts in a page when a message or a media event needs it.
  registerActors() {
    if (this._actorsRegistered) {
      return;
    }
    this._actorsRegistered = true;
    lazy.WhimsyDarkPages.registerActor();
    // W32 perf (P4): one page hub hears the load, pointer, focus, and
    // right-click events of the actors in WhimsyPageHub's ROUTES and creates
    // each only when it could act; those actors list here only the events
    // they need once they exist (createActor: false).
    ChromeUtils.importESModule("resource:///modules/whimsy/WhimsyPageHub.sys.mjs").WhimsyPageHub.register();
    ChromeUtils.registerWindowActor("WhimsyPage", {
      parent: { esModuleURI: "resource:///modules/whimsy/WhimsyPageParent.sys.mjs" },
      child: {
        esModuleURI: "resource:///modules/whimsy/WhimsyPageChild.sys.mjs",
        events: {
          play: { capture: true, mozSystemGroup: true },
          volumechange: { capture: true, mozSystemGroup: true },
          // Shift+click a link -> Peek (W8-16), or a split with
          // whimsy.splitlink.shift-click on (batch6).
          click: { capture: true },
          // wave9/menus: whether the right-clicked page blocks copying, for
          // the page menu's Allow Copy and Paste row (W9-09).
          contextmenu: { capture: true },
          // W10-61: whether the page cancelled a browser key (press again).
          // System group, bubbling: after every listener the page has.
          keydown: { mozSystemGroup: true },
        },
      },
      allFrames: true,
      // The child only works on its own page, and the parent only answers
      // with the tab's own settings, so web processes may run it.
      safeForUntrustedWebProcess: true,
    });
    // batch7: upload from the clipboard.
    ChromeUtils.registerWindowActor("WhimsyUpload", {
      parent: { esModuleURI: "resource:///modules/whimsy/WhimsyUploadParent.sys.mjs" },
      child: {
        esModuleURI: "resource:///modules/whimsy/WhimsyUploadChild.sys.mjs",
        events: {
          click: { capture: true, mozSystemGroup: true },
          // fixA: Cmd+V on a focused upload button.
          keydown: { capture: true, mozSystemGroup: true },
          // W13-R2: the page's own paste goes first; Whimsy decides in the
          // system group, after every page listener.
          paste: { mozSystemGroup: true },
          // A cancelled file picker restarts the click memory.
          cancel: { mozSystemGroup: true },
          // The paste badges: the page asks for the indicator's state.
          pageshow: { mozSystemGroup: true },
          pagehide: { mozSystemGroup: true },
          // W27: photos lose their location and camera details before the
          // page sees them, so these come first: capture, in the default
          // group (the system group runs after the page's listeners).
          input: { capture: true },
          change: { capture: true },
          drop: { capture: true },
        },
      },
      allFrames: true,
      safeForUntrustedWebProcess: true,
    });
    // batch7b + wave1/fun: Whimsy network/certificate error branding and
    // the offline game invitation (whimsy://game).
    ChromeUtils.registerWindowActor("WhimsyNetError", {
      parent: { esModuleURI: "resource:///modules/whimsy/WhimsyNetErrorParent.sys.mjs" },
      child: {
        esModuleURI: "resource:///modules/whimsy/WhimsyNetErrorChild.sys.mjs",
        events: { DOMContentLoaded: {}, AboutNetErrorLoad: { wantUntrusted: true } },
      },
      matches: ["about:neterror?*", "about:certerror?*"],
      allFrames: true,
      safeForUntrustedWebProcess: true,
    });
    // batch hover: People cards. The child only messages for links to the
    // profile sites; the parent rate-limits and fetches.
    ChromeUtils.registerWindowActor("WhimsyPeople", {
      parent: { esModuleURI: "resource:///modules/whimsy/WhimsyPeopleParent.sys.mjs" },
      child: {
        esModuleURI: "resource:///modules/whimsy/WhimsyPeopleChild.sys.mjs",
        // mouseover comes through WhimsyPageHub.
        events: {
          mouseout: { createActor: false },
          mousedown: { capture: true, mozSystemGroup: true, createActor: false },
        },
      },
      matches: ["https://*/*", "http://*/*", "file:///*"],
      allFrames: true,
      safeForUntrustedWebProcess: true,
    });
    // wave3: email-aliases. The child only shows a button in email fields;
    // the menu, iCloud and Relay calls live in the parent.
    ChromeUtils.registerWindowActor("WhimsyEmailAliases", {
      parent: { esModuleURI: "resource:///modules/whimsy/WhimsyEmailAliasesParent.sys.mjs" },
      child: {
        esModuleURI: "resource:///modules/whimsy/WhimsyEmailAliasesChild.sys.mjs",
        // focusin comes through WhimsyPageHub.
        events: { pagehide: { createActor: false } },
      },
      matches: ["https://*/*", "http://*/*"],
      allFrames: true,
      safeForUntrustedWebProcess: true,
    });
    // W28 verification codes: the field button in code fields and reading
    // a setup QR code on right-click; keys stay in the parent.
    ChromeUtils.registerWindowActor("WhimsyTOTP", {
      parent: { esModuleURI: "resource:///modules/whimsy/WhimsyTOTPParent.sys.mjs" },
      child: {
        esModuleURI: "resource:///modules/whimsy/WhimsyTOTPChild.sys.mjs",
        // focusin and contextmenu come through WhimsyPageHub.
        events: { pagehide: { createActor: false } },
      },
      matches: ["https://*/*", "http://*/*"],
      allFrames: true,
      safeForUntrustedWebProcess: true,
    });
    // W24 emoji: inserting a picked emoji into the page's focused field
    // (WhimsyEmojiChild.sys.mjs). Top frame only: good enough for the
    // common case (a same-document editor), not a cross-origin iframe's.
    ChromeUtils.registerWindowActor("WhimsyEmoji", {
      parent: { esModuleURI: "resource:///modules/whimsy/WhimsyEmoji.sys.mjs" },
      child: { esModuleURI: "resource:///modules/whimsy/WhimsyEmojiChild.sys.mjs" },
      matches: ["https://*/*", "http://*/*", "file:///*"],
      safeForUntrustedWebProcess: true,
    });

    // W24 annotations: page highlights and notes.
    ChromeUtils.registerWindowActor("WhimsyAnnotations", {
      parent: { esModuleURI: "resource:///modules/whimsy/WhimsyAnnotations.sys.mjs" },
      child: {
        esModuleURI: "resource:///modules/whimsy/WhimsyAnnotationsChild.sys.mjs",
        events: { DOMContentLoaded: {}, pageshow: {} },
      },
      matches: ["https://*/*", "http://*/*", "file:///*", "data:*"],
      messageManagerGroups: ["browsers"],
      safeForUntrustedWebProcess: true,
    });

    // W25 hover cards: the child reports the link the pointer enters and
    // leaves; the parent (WhimsyLinkHover) waits, then draws the card.
    ChromeUtils.registerWindowActor("WhimsyAIPreview", {
      parent: { esModuleURI: "resource:///modules/whimsy/WhimsyAIPreviewParent.sys.mjs" },
      child: {
        esModuleURI: "resource:///modules/whimsy/WhimsyAIPreviewChild.sys.mjs",
        // mouseover comes through WhimsyPageHub.
        events: {
          mouseout: { createActor: false },
          mousedown: { capture: true, mozSystemGroup: true, createActor: false },
          pagehide: { createActor: false },
        },
      },
      matches: ["https://*/*", "http://*/*"],
      allFrames: true,
      messageManagerGroups: ["browsers"],
      safeForUntrustedWebProcess: true,
    });

    // W23: what a frame gives an AI surface (redacted), and the solid masks
    // over secret fields before any capture. Messages only, no events.
    ChromeUtils.registerWindowActor("WhimsyAIContext", {
      parent: { esModuleURI: "resource:///modules/whimsy/WhimsyAIContextParent.sys.mjs" },
      child: { esModuleURI: "resource:///modules/whimsy/WhimsyAIContextChild.sys.mjs" },
      matches: ["https://*/*", "http://*/*", "file:///*"],
      allFrames: true,
      messageManagerGroups: ["browsers"],
      safeForUntrustedWebProcess: true,
    });

    // W23 page-act: Draft reply and Form fill (every frame, so a payment
    // frame's fields can be marked as left to the password manager), page
    // edits and AI translation (top frame), and the scam check (top frame,
    // on pageshow; it reads only pages with a password or card field).
    ChromeUtils.registerWindowActor("WhimsyAIFill", {
      parent: { esModuleURI: "resource:///modules/whimsy/WhimsyAIFill.sys.mjs" },
      child: { esModuleURI: "resource:///modules/whimsy/WhimsyAIFillChild.sys.mjs" },
      matches: ["https://*/*", "http://*/*", "file:///*"],
      allFrames: true,
      messageManagerGroups: ["browsers"],
      safeForUntrustedWebProcess: true,
    });
    ChromeUtils.registerWindowActor("WhimsyAIPageEdits", {
      parent: { esModuleURI: "resource:///modules/whimsy/WhimsyAIPageEdits.sys.mjs" },
      child: { esModuleURI: "resource:///modules/whimsy/WhimsyAIPageEditsChild.sys.mjs" },
      matches: ["https://*/*", "http://*/*", "file:///*"],
      messageManagerGroups: ["browsers"],
      safeForUntrustedWebProcess: true,
    });
    ChromeUtils.registerWindowActor("WhimsyScamCheck", {
      parent: { esModuleURI: "resource:///modules/whimsy/WhimsyScamCheck.sys.mjs" },
      child: {
        esModuleURI: "resource:///modules/whimsy/WhimsyScamCheckChild.sys.mjs",
        // pageshow comes through WhimsyPageHub.
        events: { pagehide: { createActor: false } },
      },
      // W23 secfix M7: a login form in a frame (same site or not) is checked too.
      allFrames: true,
      matches: ["https://*/*", "http://*/*"],
      messageManagerGroups: ["browsers"],
      safeForUntrustedWebProcess: true,
    });

    // W24: a top-level page labelled adult (meta rating or RTA) is taken
    // back out of history (WhimsyAdultHistory). Only the fact crosses over.
    ChromeUtils.registerWindowActor("WhimsyAdultHistory", {
      parent: { esModuleURI: "resource:///modules/whimsy/WhimsyAdultHistory.sys.mjs" },
      // DOMContentLoaded and pageshow come through WhimsyPageHub.
      child: { esModuleURI: "resource:///modules/whimsy/WhimsyAdultHistoryChild.sys.mjs" },
      matches: ["https://*/*", "http://*/*"],
      messageManagerGroups: ["browsers"],
      safeForUntrustedWebProcess: true,
    });

    // W23 ⌘K: the view's make-up when ⌘K opens, and what the selection sits in.
    ChromeUtils.registerWindowActor("WhimsyAIViewShare", {
      parent: { esModuleURI: "resource:///modules/whimsy/WhimsyAIViewShare.sys.mjs" },
      child: {
        esModuleURI: "resource:///modules/whimsy/WhimsyAIViewShareChild.sys.mjs",
        events: { contextmenu: { capture: true } },
      },
      matches: ["https://*/*", "http://*/*", "file:///*"],
      allFrames: true,
      messageManagerGroups: ["browsers"],
      safeForUntrustedWebProcess: true,
    });

    // W23 voice-image: image text. Text in images in view, recognized on this Mac.
    ChromeUtils.registerWindowActor("WhimsyImageText", {
      parent: { esModuleURI: "resource:///modules/whimsy/WhimsyImageText.sys.mjs" },
      child: {
        esModuleURI: "resource:///modules/whimsy/WhimsyImageTextChild.sys.mjs",
        // DOMContentLoaded and pageshow come through WhimsyPageHub.
        events: { pagehide: { createActor: false } },
      },
      matches: ["https://*/*", "http://*/*", "file:///*"],
      allFrames: true,
      messageManagerGroups: ["browsers"],
      safeForUntrustedWebProcess: true,
    });

    // W30 drm-webkit: a page asking for Widevine (Gecko's "mediakeys-request",
    // the notice Firefox's EncryptedMedia actor also hears) switches its tab
    // to WebKit. The child only passes on Widevine; the parent decides.
    ChromeUtils.registerWindowActor("WhimsyWebKitDRM", {
      parent: { esModuleURI: "resource:///modules/whimsy/WhimsyWebKitDRM.sys.mjs" },
      child: {
        esModuleURI: "resource:///modules/whimsy/WhimsyWebKitDRMChild.sys.mjs",
        observers: ["mediakeys-request"],
      },
      matches: ["https://*/*", "http://*/*"],
      allFrames: true,
      messageManagerGroups: ["browsers"],
      // The child sends only the key system's name; the parent checks it.
      safeForUntrustedWebProcess: true,
    });

    // W30 svg-save: Save Image As for SVGs. The child tells the parent,
    // before Firefox's menu opens, whether the right-click is on an SVG
    // (an <img>, an inline <svg>, or an SVG document in <object>/<embed>),
    // and draws it on Save.
    ChromeUtils.registerWindowActor("WhimsySvgSave", {
      parent: { esModuleURI: "resource:///modules/whimsy/WhimsySvgSave.sys.mjs" },
      // contextmenu comes through WhimsyPageHub.
      child: { esModuleURI: "resource:///modules/whimsy/WhimsySvgSaveChild.sys.mjs" },
      matches: ["https://*/*", "http://*/*", "file:///*"],
      allFrames: true,
      messageManagerGroups: ["browsers"],
      // The child only reads its own page, and the parent checks what it
      // sends back.
      safeForUntrustedWebProcess: true,
    });

    // wave5/quick: link lasso. The child only acts on an Option-drag the
    // page didn't handle; the parent makes the folder.
    ChromeUtils.registerWindowActor("WhimsyLasso", {
      parent: { esModuleURI: "resource:///modules/whimsy/WhimsyLassoParent.sys.mjs" },
      child: {
        esModuleURI: "resource:///modules/whimsy/WhimsyLassoChild.sys.mjs",
        events: { mousedown: { mozSystemGroup: true } },
      },
      matches: ["https://*/*", "http://*/*", "file:///*"],
      messageManagerGroups: ["browsers"],
      safeForUntrustedWebProcess: true,
    });
    // wave6/zap: Link hints. Message-only (no events), so the child only
    // starts in a page when Cmd+J asks for hints; top frames only.
    ChromeUtils.registerWindowActor("WhimsyLinkHints", {
      parent: { esModuleURI: "resource:///modules/whimsy/WhimsyLinkHintsParent.sys.mjs" },
      child: { esModuleURI: "resource:///modules/whimsy/WhimsyLinkHintsChild.sys.mjs" },
      matches: ["https://*/*", "http://*/*", "file:///*"],
      messageManagerGroups: ["browsers"],
      safeForUntrustedWebProcess: true,
    });
    // wave6/search: reads result links from a results page, only in the
    // Search Deck's own hidden, sandboxed browsers (WhimsySearchDeck).
    ChromeUtils.registerWindowActor("WhimsySearchDeck", {
      parent: { esModuleURI: "resource:///modules/whimsy/WhimsySearchDeck.sys.mjs" },
      child: { esModuleURI: "resource:///modules/whimsy/WhimsySearchDeckChild.sys.mjs" },
      matches: ["https://*/*", "http://*/*"],
      messageManagerGroups: ["whimsy-search-deck"],
      safeForUntrustedWebProcess: true,
    });
    // fix7/private: the private page without Firefox's search box.
    ChromeUtils.registerWindowActor("WhimsyPrivatePage", {
      child: {
        esModuleURI: "resource:///modules/whimsy/WhimsyPrivatePageChild.sys.mjs",
        events: { DOMContentLoaded: {} },
      },
      matches: ["about:privatebrowsing*"],
      remoteTypes: ["privilegedabout"],
    });

    // wave7/focus: paste guard. The child looks at a trusted paste before
    // the page or the editor sees it, and asks the parent (a sheet) only
    // when the text looks like a secret; only its kind crosses over, never
    // the text. Default group, capturing, on the chrome event target (the
    // outermost item of the event path): the system group runs only after
    // every page listener, capture and bubble, so it would come too late.
    ChromeUtils.registerWindowActor("WhimsyPasteGuard", {
      parent: { esModuleURI: "resource:///modules/whimsy/WhimsyPasteGuardParent.sys.mjs" },
      child: {
        esModuleURI: "resource:///modules/whimsy/WhimsyPasteGuardChild.sys.mjs",
        events: { paste: { capture: true } },
      },
      // wave9/secfix (security-full-2 M1): no URL matches, so about:blank,
      // srcdoc, blob: and data: frames are guarded too; the child skips
      // anything that isn't a web (content or null principal) document.
      allFrames: true,
      messageManagerGroups: ["browsers"],
      safeForUntrustedWebProcess: true,
    });

    // W27: Edit Field in Text Editor. The child reads and writes the
    // page's own focused field, on request; the temp file and the editor
    // live in the parent (WhimsyFieldEditor.sys.mjs). W29: the child also
    // shows a button in a qualifying field's own corner on focusin, and
    // watches focusout to notice focus leaving it.
    ChromeUtils.registerWindowActor("WhimsyFieldEditor", {
      parent: { esModuleURI: "resource:///modules/whimsy/WhimsyFieldEditor.sys.mjs" },
      child: {
        esModuleURI: "resource:///modules/whimsy/WhimsyFieldEditorChild.sys.mjs",
        // focusin and focusout come through WhimsyPageHub.
        events: { pagehide: { createActor: false } },
      },
      matches: ["https://*/*", "http://*/*"],
      allFrames: true,
      safeForUntrustedWebProcess: true,
    });

    // W29: Match the page. Reads each tab's theme-color (the favicon
    // fallback runs in the parent, from the tab's own icon, no actor
    // needed); WhimsyPageTint blends it into the space's gradient colour.
    ChromeUtils.registerWindowActor("WhimsyPageTint", {
      parent: { esModuleURI: "resource:///modules/whimsy/WhimsyPageTintParent.sys.mjs" },
      child: {
        esModuleURI: "resource:///modules/whimsy/WhimsyPageTintChild.sys.mjs",
        events: { DOMMetaChanged: {}, pageshow: {} },
      },
      matches: ["http://*/*", "https://*/*"],
      allFrames: false,
      messageManagerGroups: ["browsers"],
      safeForUntrustedWebProcess: true,
    });
  },

  initWindow(win) {
    // Expose the shared connectivity probe for Browser Console diagnostics.
    ChromeUtils.defineESModuleGetters(win, {
      WhimsyNetProbe: "resource:///modules/whimsy/WhimsyNetErrorParent.sys.mjs",
    });
    const initStart = ChromeUtils.now();
    // W32 perf: each step is timed when whimsy.perf.marks is on.
    const exec = (name, tier, fn) => {
      try {
        lazy.WhimsyPerfMarks.step(win, name, tier, fn);
      } catch (e) {
        console.error(`Whimsy: ${name} failed`, e);
      }
    };
    // W32 perf: run(name, fn) is every step; INIT_TIERS says when it runs.
    const lazyInit = Services.prefs.getBoolPref(LAZY_INIT_PREF, true) && typeof win.requestIdleCallback == "function";
    const planned = { window: 0, idle: 0, "first-use": 0 };
    const pending = new Map();
    const idle = [];
    const triggers = new Map();
    const fire = (name, event) => {
      const step = pending.get(name);
      if (step) {
        pending.delete(name);
        exec(name, step.when, () => step.fn(event));
      }
    };
    const run = (name, fn) => {
      // With lazy init off, idle steps still run at the end of initWindow
      // (as deferred steps always did) and first-use ones in place.
      const tier = initTier(name);
      const when = lazyInit || tier.when != "first-use" ? tier.when : "window";
      const on = lazyInit ? tier.triggers : [];
      planned[when]++;
      if (when == "window") {
        exec(name, when, fn);
        return;
      }
      pending.set(name, { when, fn });
      if (when == "idle") {
        idle.push(name);
      }
      for (const trigger of on) {
        const type = trigger.slice("event:".length);
        if (!triggers.has(type)) {
          triggers.set(type, []);
        }
        triggers.get(type).push(name);
      }
    };
    // wave7/small: lazy init. Parts nobody can see or reach in the first
    // moments of a window (command-bar-only actions, network refreshers,
    // once-a-season toasts) start once the window is idle, so the window
    // is interactive sooner. Everything visible from first paint (sheets,
    // zoom, look, spaces, tabs), every shortcut, page actor and session
    // piece (undo, archive, private tabs, live folders, split restore)
    // stays above. Deferred parts run in their original order. W32 perf:
    // which parts wait is INIT_TIERS above.
    // Zen calls us after browser-delayed-startup-finished, which follows
    // the first MozAfterPaint. Keep the large feature bundle out of the
    // initial layout-blocking translation, but add it before any feature
    // can format a message (including synchronous command labels).
    run("strings", () => win.document.l10n.addResourceIds(["browser/whimsy.ftl"]));
    run("stylesheet", () => {
      win.windowUtils.loadSheetUsingURIString(SURFACE_SHEET, win.windowUtils.AUTHOR_SHEET);
      win.windowUtils.loadSheetUsingURIString(BROWSER_SHEET, win.windowUtils.AUTHOR_SHEET);
    });
    // batch12: Mini Whimsy, Arc's Little Arc (quick window). Set before
    // anything else reads the document, so whimsy-browser.css's rules
    // apply from first paint.
    if (win._whimsyQuickWindow) {
      win.document.documentElement.setAttribute("whimsy-quick-window", "");
    }
    run("quick-window", () => lazy.WhimsyQuickWindow.initWindow(win));
    if (this.featureEnabled("ui-zoom")) {
      run("ui-zoom", () => this.initUiZoom(win));
    }
    if (this.featureEnabled("private-indicator") && lazy.PrivateBrowsingUtils.isWindowPrivate(win)) {
      // Styled by whimsy-browser.css: a violet tint and a badge.
      win.document.documentElement.setAttribute("whimsy-private", "");
    }
    if (this.featureEnabled("app-icon")) {
      run("app-icon", () => lazy.WhimsyAppIcon.init());
    }
    // Always installed: it checks its switch on each use, so turning it off
    // hands the shortcuts straight back to Zen.
    run("copy", () => lazy.WhimsyCopy.init(win));
    run("shortcuts", () => lazy.WhimsyShortcuts.initWindow(win));
    // Always installed: isAvailable checks the switch on each use, so
    // turning it off hides it from the command bar straight away.
    run("glance-split-action", () =>
      lazy.WhimsyCommands.register(win, {
        id: "cmd_zenGlanceSplit",
        keyId: "key_whimsySplitGlance",
        l10nId: "whimsy-action-split-glance",
        icon: "chrome://browser/skin/zen-icons/split.svg",
        isAvailable: w =>
          this.featureEnabled("glance-split-action") &&
          !!w.gBrowser.selectedTab?.hasAttribute("glance-id") &&
          w.document.getElementById("cmd_zenGlanceSplit")?.getAttribute("disabled") != "true",
      })
    );
    // Always installed: it checks its switch and the pref on each external
    // open, so turning it off hands the link straight back to Firefox.
    run("external-links", () => lazy.WhimsyExternalLinks.init());
    // W11-07: once per session; new tabs open Whimsy Home or Firefox Home
    // as Settings → Home and startup says.
    run("home", () => lazy.WhimsyHome.init());
    // Watches its prefs and switches, so options apply without a restart.
    run("cmd-tab-numbers", () => lazy.WhimsyCmdTabNumbers.initWindow(win));
    run("tabs", () => lazy.WhimsyTabs.initWindow(win));
    run("folder-colors", () => lazy.WhimsyFolderColors.initWindow(win));
    // batch12: follower tabs. Checks its own switch on each use (the tab
    // menu item and onLinkFollowed), so turning it off just stops offering
    // it; an already-marked source simply won't redirect any more.
    run("follower-tabs", () => lazy.WhimsyFollowerTabs.initWindow(win));
    // After Zen's spaces are ready; each part checks its switch on use.
    run("spaces", () =>
      win.gZenWorkspaces?.promiseInitialized
        ?.then(() => lazy.WhimsySpaces.initWindow(win))
        .catch(e => console.error("Whimsy: spaces", e))
    );
    // W29: after Zen's spaces (the space colour editor) are ready.
    run("page-tint", () =>
      win.gZenWorkspaces?.promiseInitialized
        ?.then(() => lazy.WhimsyPageTint.initWindow(win))
        .catch(e => console.error("Whimsy: page-tint", e))
    );
    run("look", () => lazy.WhimsyLook.initWindow(win));
    run("actors", () => this.registerActors());
    // Library sidebar panels (Notes, Finder folders, Screenshot to
    // sidebar): each one checks its own whimsy.feature.<id> switch.
    // batch hist: lightweight navigation observer; sidecar opened lazily.
    run("space-history", () => lazy.WhimsySpaceHistory.initWindow(win));
    run("library-sections", () => lazy.WhimsyLibrarySection.initWindow(win));
    // Media: each part checks its switch and prefs on use.
    run("media", () => lazy.WhimsyMedia.initWindow(win));
    run("ambient-audio", () => lazy.WhimsyAmbient.initWindow(win));
    run("page", () => lazy.WhimsyPage.initWindow(win));
    run("dark-pages", () => lazy.WhimsyDarkPages.initWindow(win));
    // W26 passkeys: once per session (the profile-delete hook and the
    // Secure Enclave probe); the prompt opens per request.
    run("passkeys", () => lazy.WhimsyPasskeys.init());
    run("totp", () => lazy.WhimsyTOTP.init());
    // batch6: split view extras; each action checks its own switch.
    run("split", () => lazy.WhimsySplit.initWindow(win));
    // batch6: command bar extras ("/" filter, "New ..." actions).
    run("command-bar", () => lazy.WhimsyCommandBar.initWindow(win));
    // W24 emoji: emoji from the command bar (":" or the Emoji command).
    run("command-bar-emoji", () => lazy.WhimsyEmoji.initWindow(win));
    // W23 chat-shell: the chat panel (⌘E). Installed only with its switch
    // on; the panel itself is built the first time it opens.
    run("ai-chat", () => lazy.WhimsyChatPanel.initWindow(win));
    // W23 agent-chat: the agent in chat (mode switch, plan, run card, pauses).
    run("ai-agent-chat", () => lazy.WhimsyChatAgent.initWindow(win));
    // W23 page-act: on-the-page AI (not agent tasks). Each checks its own
    // switch and AI on use; these only add commands, chat handlers, and the
    // Compare pill.
    run("ai-draft-reply", () => lazy.WhimsyAIFill.initWindow(win));
    run("ai-page-edits", () => lazy.WhimsyAIPageEdits.initWindow(win));
    run("ai-translate", () => lazy.WhimsyAITranslate.initWindow(win));
    run("ai-scam-warning", () => lazy.WhimsyScamCheck.initWindow(win));
    run("ai-compare", () => lazy.WhimsyAICompare.initWindow(win));
    run("ai-tab-requests", () => lazy.WhimsyAITabRequests.initWindow(win));
    // W23 agent-tabs: Background tabs' task folder, and "you win" collisions.
    run("ai-task-folder", () => lazy.WhimsyTaskFolder.initWindow(win));
    // W23 cmdbar-ai: Ask AI, the answer card, ⌘1–⌘9, and Updates on top.
    // Providers check their switches and AI on every query.
    run("ai-ask", () => lazy.WhimsyCommandBarAI.initWindow(win));
    run("google-search", () => lazy.WhimsyGoogleSearch.initWindow(win));
    run("ai-updates", () => lazy.WhimsyCommandBarUpdates.initWindow(win));
    // W23 commands: the store loads (and old skills move over) on the first window.
    run("ai-commands", () => lazy.WhimsyAICommands.initWindow(win));
    // W23 commands: AI rows on selected text and their result card; each checks its switch and AI on use.
    run("ai-selection-commands", () => lazy.WhimsyAISelectionCard.initWindow(win));
    // W23 video: Summarize on videos, its ⌘K row, and the subtitle sniffer; checks AI and its switch on use.
    run("ai-video-summary", () => lazy.WhimsyVideoSummary.initWindow(win));
    // W23 voice-image: hold Fn to dictate, the command bar's mic, hold ⌘K; on this Mac, AI or not.
    run("dictation", () => lazy.WhimsyDictation.initWindow(win));
    // W23 voice-image: image text; works with AI off, checks its switch on use.
    run("image-text", () => lazy.WhimsyImageText.initWindow(win));
    // W23 voice-image: read aloud, plain commands that work with AI off; checks its switch.
    run("read-aloud", () => lazy.WhimsyReadAloud.initWindow(win));
    // W23 memory-fire: "Related" rows by meaning, from the on-device index.
    run("ai-related", () => lazy.WhimsyAIIndex.initWindow(win));
    // W24: keep adult sites out of history; checks its switches on each load.
    run("adult-history", () => lazy.WhimsyAdultHistory.init());
    // Once per session; it watches its pref and switch to turn the built-in
    // add-on on or off.
    run("cookie-banners", () => lazy.WhimsyCookieBanners.init());
    run("ai-kill-switch", () => lazy.WhimsyAI.init());
    if (this.featureEnabled("github-reviews")) {
      run("github-reviews", () => lazy.WhimsyGithubReviews.init());
    }
    // batch11: live folders (Jira + Push refresh + RSS autodiscovery).
    // Always installed: each part checks its own switch on use.
    run("live-folders", () => {
      lazy.WhimsyLiveFolders.init();
      lazy.WhimsyLiveFolders.initWindow(win);
    });
    // Normally already done by WhimsyStartup at profile-after-change.
    run("update-channel", () => lazy.WhimsyUpdates.initChannel());
    run("updates", () => lazy.WhimsyUpdates.showUpdatedNotice(win));
    // batch8: tab lifecycle. Undo first (the others push to its stack);
    // tree tabs after Zen's spaces/folders are ready.
    run("undo", () => lazy.WhimsyUndo.initWindow(win));
    run("archive", () => lazy.WhimsyArchive.initWindow(win));
    run("snooze", () => lazy.WhimsySnooze.initWindow(win));
    run("fire-button", () => lazy.WhimsyFireButton.initWindow(win));
    run("favicon-home", () =>
      Promise.resolve(win.gZenWorkspaces?.promiseInitialized)
        .then(() => lazy.WhimsyFaviconHome.initWindow(win))
        .catch(e => console.error("Whimsy: favicon-home", e))
    );
    run("heavy-tabs", () => lazy.WhimsyHeavyTabs.initWindow(win));
    // W32 Elaris E2: why tabs sleep (Heavy Tabs reads it).
    run("sleep-reasons", () => lazy.WhimsyTabSleep.initWindow(win));
    run("tree-tabs", () =>
      win.gZenWorkspaces?.promiseInitialized
        ?.then(() => lazy.WhimsyTreeTabs.initWindow(win))
        .catch(e => console.error("Whimsy: tree-tabs", e))
    );
    // batch9: spaces — after Zen's spaces are ready, like "spaces" above.
    run("archive-space", () =>
      win.gZenWorkspaces?.promiseInitialized
        ?.then(() => lazy.WhimsySpaceArchive.initWindow(win))
        .catch(e => console.error("Whimsy: archive-space", e))
    );
    run("space-lock", () =>
      win.gZenWorkspaces?.promiseInitialized
        ?.then(() => lazy.WhimsySpaceLock.initWindow(win))
        .catch(e => console.error("Whimsy: space-lock", e))
    );
    // batch9p: Scratch and private tabs. Always installed: tabs opened from
    // a private tab must stay private even with the switch off; the
    // shortcuts check the switch and setting on each use.
    run("private", () => lazy.WhimsyPrivate.initWindow(win));
    // W11-13: Move To / Move Out of Private… (reopens pages in a space).
    run("private-move", () => lazy.WhimsyPrivateMove.initWindow(win));
    // W11-14: lock private browsing (Touch ID or the Mac password).
    run("private-lock", () => lazy.WhimsyPrivateLock.initWindow(win));
    // W13 ctrltab (option B): the rounder Ctrl+Tab card, rows of four, the
    // space badge. Wraps updatePreview after the private lock does; the two
    // compose either way. Checks whimsy.feature.ctrl-tab on each open.
    run("ctrl-tab-look", () => lazy.WhimsyCtrlTab.initWindow(win));
    // W27: Show space name in window title (Settings → Tab Management, off
    // by default): "<space> — " as the window's titlepreface, for Mission
    // Control, the Window menu, and screen-share pickers. After Zen's spaces
    // are ready.
    run("window-title-space", () =>
      win.gZenWorkspaces?.promiseInitialized
        ?.then(() => lazy.WhimsyWindowTitle.initWindow(win))
        .catch(e => console.error("Whimsy: window-title-space", e))
    );
    // batch13: page & reading. Once per session (each checks its own
    // switch and macOS gate on use).
    run("menu-bar-extra", () => lazy.WhimsyMenuBarExtra.init());
    // W29: the shortcut that opens Mini Whimsy from any app (macOS).
    run("global-hotkey", () => lazy.WhimsyGlobalHotKey.init());
    run("bionic-reading", () => lazy.WhimsyBionicReading.init());
    run("print-clean", () => lazy.WhimsyPrintClean.initWindow(win));
    run("split-favorites", () => lazy.WhimsySplitFavorites.initWindow(win));
    // batch7: seasonal themes. Watches its own prefs, so it applies without
    // a restart.
    run("seasons", () => lazy.WhimsySeasons.initWindow(win));
    // batch7: Cmd+W on a lone empty tab closes the window (Arc).
    run("window-close", () => lazy.WhimsyWindowClose.initWindow(win));
    // W28: Keep Window on Top (Settings → Look and Feel, macOS only). A
    // global pref, applied to every window including Mini Whimsy.
    run("window-on-top", () => lazy.WhimsyWindowOnTop.initWindow(win));
    // batch7: full URL on click.
    run("full-url-click", () => lazy.WhimsyUrlbar.initWindow(win));
    // batch7: Dock badge/bounce (once per session), Quick Look and keeping
    // a panel open across a download drag (per window).
    run("downloads", () => {
      lazy.WhimsyDownloads.init().catch(e => console.error("Whimsy: downloads", e));
      lazy.WhimsyDownloads.initWindow(win);
    });
    // batch7: keyboard sidebar navigation (Arc).
    run("sidebar-nav", () => lazy.WhimsySidebarNav.initWindow(win));
    // w27-tabkeys: Move Tab Up/Down (also used by sidebar nav's Option+Up/Down).
    run("tab-move", () => lazy.WhimsyTabMove.initWindow(win));
    // w27-tabkeys: Paste Tabs — Cmd+V/Cmd+X with the sidebar focused.
    run("paste-tabs", () => lazy.WhimsyPasteTabs.initWindow(win));
    // batch7: shortcut cheat sheet.
    run("cheatsheet", () => lazy.WhimsyCheatSheet.initWindow(win));
    // batch7: inbox-zero balloons.
    run("inbox-zero", () => lazy.WhimsyDelight.initWindow(win));
    // batch7: per-site user agent.
    run("site-user-agent", () => {
      lazy.WhimsyUserAgent.initWindow(win);
      lazy.WhimsyCommands.register(win, {
        id: "whimsy-useragent-picker",
        l10nId: "whimsy-action-useragent",
        // W10-16: Pretend to Be is picked in This Site (the site panel),
        // not a separate sheet.
        // With Site Settings off, a small surface with just Pretend to Be.
        run: w => {
          if (!lazy.WhimsyUserAgent.enabled) {
            return null;
          }
          return lazy.WhimsySiteSettings.enabled ?
            lazy.WhimsySiteSettings.open(w, { focus: "useragent" }) :
            lazy.WhimsySiteSettings.openPretend(w);
        },
        icon: "chrome://browser/skin/zen-icons/selectable/globe.svg",
        isAvailable: w => lazy.WhimsyUserAgent.enabled && !!lazy.WhimsySiteSettings.siteOf(w.gBrowser.selectedBrowser),
      });
    });
    // batch7: cookie editor.
    run("cookie-editor", () => {
      lazy.WhimsyCommands.register(win, {
        id: "whimsy-cookie-editor",
        l10nId: "whimsy-action-cookie-editor",
        run: w => lazy.WhimsyCookieEditor.enabled && lazy.WhimsyCookieEditor.open(w),
        icon: "chrome://browser/skin/zen-icons/cookies-fill.svg",
        isAvailable: () => lazy.WhimsyCookieEditor.enabled,
      });
    });
    // batch7: whimsy:// URL schemes (the address-bar half; see
    // WhimsyProtocol.sys.mjs for why the external-link half is deferred).
    run("url-schemes", () => lazy.WhimsyProtocol.initWindow(win));
    // batch hover: History hover cards in Zen's Library.
    run("history-preview", () => lazy.WhimsyHoverCard.initWindow(win));
    // W25: hover cards on tabs (links report through WhimsyAIPreview). It
    // checks its switch on each hover, so turning it on needs no restart.
    // W32 perf: first use. The hover that starts it opens its card too.
    run("hover-cards", event => {
      lazy.WhimsyHoverCards.initWindow(win);
      if (event) {
        lazy.WhimsyHoverCards.forWindow(win)?.onStart(event);
      }
    });
    // batch7: developer mode tabs (Arc parity).
    run("dev-mode", () => {
      lazy.WhimsyDevMode.initWindow(win);
      // wave5: one command, named for what it does now in the command
      // bar ("Turn On/Off Developer Mode"), neutral in about:keyboard.
      const siteIsDev = w => {
        const uri = w.gBrowser.selectedBrowser?.currentURI;
        return !!uri && lazy.WhimsyDevMode.isDevMode(uri, lazy.WhimsyDevMode.isPrivate(w.gBrowser.selectedBrowser));
      };
      lazy.WhimsyCommands.register(win, {
        id: "whimsy-devmode-toggle-site",
        l10nId: "whimsy-action-devmode-toggle",
        run: w => {
          const uri = w.gBrowser.selectedBrowser?.currentURI;
          if (lazy.WhimsyDevMode.enabled && uri) {
            lazy.WhimsyDevMode.toggleSite(uri, lazy.WhimsyDevMode.isPrivate(w.gBrowser.selectedBrowser));
          }
        },
        icon: "chrome://browser/skin/zen-icons/selectable/code.svg",
        variants: [
          { l10nId: "whimsy-action-devmode-on", isAvailable: w => lazy.WhimsyDevMode.enabled && lazy.WhimsyCommands.hasAddress(w) && !siteIsDev(w) },
          { l10nId: "whimsy-action-devmode-off", isAvailable: w => lazy.WhimsyDevMode.enabled && lazy.WhimsyCommands.hasAddress(w) && siteIsDev(w) },
        ],
      });
    });
    // ext: per-space extensions. After Zen's spaces are ready, like
    // "spaces" above; the module checks its own switch on each use.
    run("space-extensions", () =>
      win.gZenWorkspaces?.promiseInitialized
        ?.then(() => lazy.WhimsySpaceExtensions.initWindow(win))
        .catch(e => console.error("Whimsy: space-extensions", e))
    );
    // batch7b: offline game (whimsy://game). Always installed: the command
    // bar action and the net-error button both check the switch on use.
    run("game-action", () => {
      lazy.WhimsyCommands.register(win, {
        id: "whimsy-game-open",
        l10nId: "whimsy-action-game",
        run: w => w.openTrustedLinkIn("about:whimsy?game", "current"),
        icon: "chrome://browser/skin/zen-icons/selectable/game-controller.svg",
        isAvailable: () => Services.prefs.getBoolPref("whimsy.feature.game", true),
      });
    });
    // batch7b: Year in tabs (whimsy://year). Always installed: initWindow
    // checks the switch itself before counting anything (WhimsyStats.sys.mjs).
    run("year-in-tabs", () => {
      lazy.WhimsyStats.initWindow(win);
      lazy.WhimsyCommands.register(win, {
        id: "whimsy-year-open",
        l10nId: "whimsy-action-year",
        run: w => w.openTrustedLinkIn("about:whimsy?year", "current"),
        icon: "chrome://browser/skin/zen-icons/selectable/stats-chart.svg",
        isAvailable: () => lazy.WhimsyStats.enabled,
      });
      this.maybeShowYearToast(win);
    });
    // Outside agents: watches its switches; the server and page actor exist
    // only while outside agents are on in Settings.
    run("ai-outside-agents", () => lazy.WhimsyClaude.initWindow(win));
    // meeting: Next meeting in the sidebar. Always installed: the service
    // checks its switch on each refresh, and never asks for calendar
    // access here (only when the person turns Apple Calendar on).
    run("next-meeting", () => lazy.WhimsyNextMeeting.initWindow(win));
    // W23 connectors: the Granola chip and connected calendars, polled once a minute.
    run("ai-connectors", () => lazy.WhimsyConnectors.initWindow(win));
    // W25: Granola meeting notes, followed with each calendar meeting that
    // has a call tab. Checks its switch on each tick.
    run("meeting-notes", () => lazy.WhimsyMeetingNotes.initWindow(win));
    // tierC-vpn: VPN (Firefox's built-in IP Protection). The toolbar button
    // and panel are Firefox's own (placed automatically once
    // browser.ipProtection.enabled is true); this only adds the command bar
    // actions. Checks its own switch on use, so turning it off just stops
    // offering them.
    run("vpn", () => lazy.WhimsyVPN.initWindow(win));
    // wave3/private: RSS live folders' unread counts and Reader View items.
    // Always installed: each part checks its own switch on use.
    run("live-folder-reading", () => lazy.WhimsyLiveFolderReading.initWindow(win));
    // wave3/private: a call's video floats in picture-in-picture when you
    // leave its tab (Arc). Checks its switch on each tab switch.
    run("call-pip", () => lazy.WhimsyCallPip.initWindow(win));
    // batch3glance: Glance size. Always installed (checks its switch on
    // each Glance), so turning it on or off applies without a restart.
    run("glance-size", () => lazy.WhimsyGlance.initWindow(win));
    // W29 side panels: Essentials open in a popover next to the sidebar.
    // Always installed; each click checks the switch.
    run("side-panels", () => lazy.WhimsySidePanel.initWindow(win));
    // batch3glance: Cmd+T in a split opens into the focused pane (Arc).
    // Always installed; checks its switch on each Cmd+T.
    run("split-new-tab", () => lazy.WhimsySplitFlow.initWindow(win));
    // batch3glance: Add Left/Right/Top/Bottom Split and Change Orientation
    // (Arc). Each action checks the switch.
    run("split-layouts", () => lazy.WhimsySplitLayouts.initWindow(win));
    // wave3/cmdbar: recent tabs in the empty command bar. Registered once
    // even when off; the provider checks its switch on every query.
    run("command-bar-recent-tabs", () => lazy.WhimsyRecentTabs.init());
    // wave3/cmdbar: offline bangs. Registered once even when off; the
    // provider checks its switch on every query.
    run("offline-bangs", () => lazy.WhimsyBangs.init());
    // wave3/icons: Arc's space icon picker. After Zen's spaces are ready,
    // like "spaces" above (so its picker listeners run after Zen's and
    // emoji search's); it checks its switch each time the picker opens.
    run("space-icon-picker", () =>
      win.gZenWorkspaces?.promiseInitialized
        ?.then(() => lazy.WhimsySpaceIcons.initWindow(win))
        .catch(e => console.error("Whimsy: space-icon-picker", e))
    );
    // wave3/speed: speed control on videos. Registered once even when off;
    // the page side checks its switch on every event.
    run("video-speed", () => lazy.WhimsyVideoSpeed.init());

    // wave3: handoff. Wraps Firefox's Handoff update (macOS only); checks
    // its switch on every update.
    run("handoff", () => lazy.WhimsyHandoff.initWindow(win));

    // wave3: playlist. "Save to Playlist" in the page menu and command bar;
    // each checks the switch when used.
    run("playlist", () => lazy.WhimsyPlaylist.initWindow(win));

    // wave3/ai: AI v1. Always installed; each part checks its switch, the AI
    // kill switch and whether a provider is set up on use, so Settings
    // changes apply without a restart.
    run("ai-sheet", () =>
      win.windowUtils.loadSheetUsingURIString(
        "chrome://browser/content/whimsy/whimsy-ai.css",
        win.windowUtils.AUTHOR_SHEET
      )
    );
    run("ai-provider-commands", () => lazy.WhimsyAIProviders.initWindow(win));
    run("tidy-tabs", () => lazy.WhimsyAITabs.initWindow(win));
    run("ai-page-cards", () => lazy.WhimsyAIPage.registerCards());
    run("ask-on-page", () => lazy.WhimsyAIPage.initWindow(win));
    // Watches are checked only while Whimsy runs (one timer, only while
    // there are watches and AI is on).
    run("page-watch", () => lazy.WhimsyPageWatch.initWindow(win));
    // W23 routines: run only while Whimsy is open; missed ones catch up once.
    run("routines", () => lazy.WhimsyRoutines.initWindow(win));
    // W23 routines-ui: the form opener, chat's "make a routine", the badge.
    run("routines-ui", () => lazy.WhimsyRoutinesUI.initWindow(win));

    // wave5/quick: QR code for any page (page menu and command bar); checks
    // its switch on use.
    run("qr-code", () => lazy.WhimsyQRCode.initWindow(win));

    // W30 svg-save: Save Image As for SVGs (after QR Code, so its page row
    // sits right below Save Page As); checks its switch on use.
    run("svg-save", () => lazy.WhimsySvgSave.initWindow(win));

    // wave5/quick: Copy page as Markdown (page menu and command bar); checks
    // its switch on use.
    run("copy-page-markdown", () => lazy.WhimsyMarkdownCopy.initWindow(win));

    // wave5/quick: the first window in a new season says so once (after
    // the window settles; never under test automation).
    run("season-toast", () => lazy.WhimsySeasonToast.initWindow(win));

    // wave5/verbs: Cmd+K verbs for the selection or page. Always installed;
    // checks its switch on each use (off: Cmd+K is Firefox's again).
    run("selection-verbs", () => lazy.WhimsyVerbs.initWindow(win));

    // wave5: redact. Adds the toggle to the Screenshots panel; it checks
    // whimsy.feature.redact each time the panel shows. W10-57/59: also the
    // Portrait tile, and the guard that keeps clicks from the page while
    // Screenshots is open.
    run("redact", () => lazy.WhimsyRedact.initWindow(win));
    // W13 F04 / W15: one screenshot viewer (Firefox's preview, with Add to
    // Easel, Edit and Save and Close) for every capture, and its editor.
    // Checks its switch on every capture.
    run("capture-card", () => lazy.WhimsyCaptureCard.initWindow(win));
    // wave5/look: a look per space. After Zen's spaces are ready (Mini
    // has none of its own and follows its destination's); it checks its
    // switch on every change, so turning it off applies at once.
    run("space-look", () =>
      (win._whimsyQuickWindow ? Promise.resolve() : (win.gZenWorkspaces?.promiseInitialized ?? Promise.resolve()))
        .then(() => lazy.WhimsySpaceLook.initWindow(win))
        .catch(e => console.error("Whimsy: space-look", e))
    );

    // wave5/profiles: profiles. After Zen's spaces are ready; each part
    // checks the switch on use, so Settings applies without a restart.
    run("space-profiles", () =>
      win.gZenWorkspaces?.promiseInitialized
        ?.then(() => lazy.WhimsyProfiles.initWindow(win))
        .catch(e => console.error("Whimsy: space-profiles", e))
    );
    // wave6/zap: Zap (Cmd+Shift+X, command bar, site panel menu). Always
    // installed; the command checks its switch and Zen's boosts on each use.
    run("zap", () => lazy.WhimsyZap.initWindow(win));
    // wave6/zap: Link hints (Cmd+J, command bar). Checks its switch on use.
    run("link-hints", () => lazy.WhimsyLinkHints.initWindow(win));

    // wave6/search: Instant result (Shift+Enter) and the Search Deck. Always
    // installed; each checks its switch on use.
    run("search-deck", () => lazy.WhimsySearchDeck.initWindow(win));

    // wave6: Already open. Return on an address that's open in any space
    // goes to that tab (Arc). Always installed; checks its switch on use.
    run("already-open", () => lazy.WhimsyAlreadyOpen.initWindow(win));
    // wave6: Trails. Pages cut from Forward stay as branches in the
    // Back/Forward menu. Always installed; checks its switch on use.
    run("trails", () => lazy.WhimsyTrails.initWindow(win));
    // wave6: Page actions. Its page actor is registered once even when off;
    // the child checks the switch on every page.
    run("page-actions", () => lazy.WhimsyPageActions.initWindow(win));
    // W28: Page Minimap. Off by default; Show Page Minimap turns it on.
    run("page-minimap", () => lazy.WhimsyMinimap.initWindow(win));
    // wave6/parity: Arc's Split View commands and Ctrl+Shift keys. Checks
    // its switch on each use.
    run("split-arc-keys", () => lazy.WhimsySplitKeys.initWindow(win));
    // wave7/security: the clipboard's file goes to a page only right after
    // Cmd+V (Ctrl+V) that the parent itself saw.
    run("upload-clipboard", () => lazy.WhimsyUploadParent.initWindow(win));
    // W13-R2: the "⌘V Paste" badges and Paste Image to Upload. Checks its
    // switches on use.
    run("upload-badges", () => lazy.WhimsyUploadBadges.initWindow(win));
    // wave7/split: the pane header's ⋯ menu. Checks its switch on use.
    run("split-pane-menu", () => lazy.WhimsySplitPane.initWindow(win));
    // wave7/split2: Arc's split row menu. Checks its switch on use.
    run("split-row-menu", () => lazy.WhimsySplitRow.initWindow(win));
    // wave6/parity: Arc's menu bar. Last, so every command it lists exists.
    run("arc-menus", () => lazy.WhimsyArcMenus.initWindow(win));
    // wave7/menus: the space menu's order. Its listener runs after every
    // module's own (they listen on the popup, it on the window).
    run("space-menu-order", () => lazy.WhimsySpaceMenu.initWindow(win));
    // wave7/menus2: Archive Tab / Archive Tabs Below / Restore Last Closed
    // Tab (checks its switch on every show), then the menu icons option,
    // last, so it sees every row the other listeners showed or added.
    run("archive-tab-menu", () => lazy.WhimsyArchiveMenu.initWindow(win));
    run("menu-icons", () => lazy.WhimsyMenuIcons.initWindow(win));
    // wave9/menus: W9-09 right-click ↔ command parity: a command for each
    // menu action, menu rows for commands, Share ▸ lists the share services.
    // Its rows listen on their popups, so Settings → Menus still sees them.
    run("menu-parity", () => lazy.WhimsyMenuParity.initWindow(win));
    // W28: Search With ▸, right after the selection menu's search row.
    // Always installed; checks its switch on every show.
    run("search-with", () => lazy.WhimsySearchWith.initWindow(win));
    // wave7/menuprefs: rows turned off in Settings → Menus. Keep this the
    // last menu listener: it hides rows after every other module has shown
    // or moved them. Always installed; checks its switch on every show.
    run("menu-prefs", () => lazy.WhimsyMenuPrefs.initWindow(win));
    // wave7/keys: a command (command bar, about:keyboard) for each feature
    // that only had Settings, a sidebar control or a context menu. Each
    // checks its feature's switch on use.
    run("access-commands", () => lazy.WhimsyAccessCommands.initWindow(win));
    // wave10 (W10-12): a command for every setting in Settings ("Turn
    // Tidy Tab Titles On", "Glance Size: Wide"), each assignable a
    // shortcut. Each checks its switch and its row's features on use.
    run("settings-commands", () => lazy.WhimsySettingsCommands.initWindow(win));

    // wave7/focus: Do Not Disturb (pause site notifications) and paste
    // guard. Each command checks its switch on use.
    run("do-not-disturb", () => lazy.WhimsyDoNotDisturb.initWindow(win));
    run("paste-guard", () => lazy.WhimsyPasteGuard.initWindow(win));
    // W29: focus sessions (the sheet, the countdown notch, paused sites).
    // The command checks its switch on use; a running session shows its
    // countdown in every new window.
    run("focus-sessions", () => lazy.WhimsyFocusSession.initWindow(win));

    // wave7/teach: Teach once.
    if (this.featureEnabled("teach-once")) {
      run("teach-once", () => lazy.WhimsyTeach.initWindow(win));
    }

    // wave7/spaceanim: a space switch asked for mid-slide waits for the
    // slide to finish (Arc). After Zen's spaces are ready; checks its switch
    // on each use.
    run("space-switch-queue", () =>
      win.gZenWorkspaces?.promiseInitialized
        ?.then(() => lazy.WhimsySpaceSwitchQueue.initWindow(win))
        .catch(e => console.error("Whimsy: space-switch-queue", e))
    );

    // W32 haptics (Elaris item 5): a Force Touch tap when a split divider or
    // the sidebar's edge reaches its stop, a dropped tab lands in a folder,
    // or a space switch lands. Checks whimsy.haptics.enabled on each tap.
    run("haptics", () => lazy.WhimsyHaptics.initWindow(win));

    // wave7/small: Cast to AirPlay (View > Cast..., command bar). Each part
    // checks its switch and the native player on use.
    run("cast", () => lazy.WhimsyCast.initWindow(win));
    // wave7/small: Create Email Alias (command bar), at the focused email
    // field. Checks its switch on use.
    run("email-alias-command", () => lazy.WhimsyEmailAliases.initWindow(win));
    run("totp-command", () => lazy.WhimsyTOTP.initWindow(win));
    // W27: Edit Field in Text Editor (command bar), at the focused field.
    run("field-editor-command", () => lazy.WhimsyFieldEditor.initWindow(win));
    // W28: "Open in Safari" / "Open in Chrome" (command bar), one row per
    // installed browser.
    run("open-in-browser-commands", () => lazy.WhimsyOpenInBrowser.initWindow(win));
    // wave7/small: Move to ▸ New Space… takes the tab (or its whole split)
    // into the space it makes. After Zen's spaces are ready.
    run("move-to-new-space", () =>
      win.gZenWorkspaces?.promiseInitialized
        ?.then(() => lazy.WhimsyNewSpaceMove.initWindow(win))
        .catch(e => console.error("Whimsy: move-to-new-space", e))
    );
    // wave7/small: Link hints and Instant result Teach once hints; they
    // register only in a build that has WhimsyTeach (once per session).
    run("teach-hints", () => lazy.WhimsyTeachHints.init());
    // wave8/isolation: a tab never lives in a space of another profile
    // (container). Always on, no switch: after Zen's spaces are ready it
    // guards every move and repairs what an older session left crossed.
    run("isolation", () =>
      win.gZenWorkspaces?.promiseInitialized
        ?.then(() => lazy.WhimsyIsolation.initWindow(win))
        .catch(e => console.error("Whimsy: isolation", e))
    );
    // wave8/cmds: W8-42 New Note command and menu item.
    run("notes", () => lazy.WhimsyNotes.initWindow(win));
    // wave9: Battery saver (threshold, auto-off, throttles).
    run("battery-saver", () => lazy.WhimsyBatterySaver.initWindow(win));
    // W27: the full-screen notice's "Press Esc again" (whimsy-PresShell-cpp.patch).
    run("double-escape", () => lazy.WhimsyFullscreenEscape.initWindow(win));
    // W29: Pass Keys to Page (whimsy-GlobalKeyListener-cpp.patch).
    run("pass-keys-to-page", () => lazy.WhimsyKeysToPage.initWindow(win));

    // W29: WebKit tabs (lane 1: engine-tab model, switching, indicator).
    run("webkit-tabs", () => lazy.WhimsyWebKit.initWindow(win));

    // wave9: form protection (W9-03)
    run("form-protection", () => lazy.WhimsyFormProtection.initWindow(win));

    // batch9: W9-06 smart address bar buttons.
    run("smart-buttons", () => lazy.WhimsySmartButtons.initWindow(win));

    // wave9: W8-29 link lasso commands.
    run("link-lasso", () => lazy.WhimsyLinkLasso.initWindow(win));

    // wave9: Font Inspector and Element Inspector Lite.
    run("font-inspector", () => lazy.WhimsyInspector.initWindow(win));

    // wave9/pagedev: page developer tools, grouped with the inspectors in
    // Tools > Browser Tools (after them, so their commands exist).
    run("page-dev", () => lazy.WhimsyPageDev.initWindow(win));

    // wave9/mini: W8-23 a site's popup (a sign-in window) shows Firefox's
    // read-only address bar and identity, which Zen's sidebar layout hides.
    if (this.featureEnabled("site-popup-chrome")) {
      run("site-popup-chrome", () => lazy.WhimsySitePopups.initWindow(win));
    }
    // wave9: W9-04 site settings. Always wired (each part checks the
    // switch on use) so turning the switch on needs no restart; the
    // "Site Settings…" command opens Zen's site panel on the section.
    run("site-settings", () => {
      lazy.WhimsySiteSettings.initWindow(win);
      lazy.WhimsyCommands.register(win, {
        id: "cmd_whimsySiteSettings",
        l10nId: "whimsy-action-site-settings",
        run: w => lazy.WhimsySiteSettings.open(w),
        icon: "chrome://browser/skin/zen-icons/settings.svg",
        isAvailable: w => lazy.WhimsySiteSettings.enabled && !!lazy.WhimsySiteSettings.siteOf(w.gBrowser.selectedBrowser),
        menu: "tools-menu",
      });
    });

    // wave5: Easel (Arc's Easels). Always installed: the command, the
    // capture button and the page each check whimsy.feature.easel on use.
    run("easel", () => lazy.WhimsyEasel.initWindow(win));

    // W24 annotations: page highlights and notes.
    run("annotations", () => {
      lazy.WhimsyAnnotations.init();
      lazy.WhimsyAnnotations.initWindow(win);
    });

    // Triggers listen after every step, so the window's own capturing
    // listeners (private lock's, for one) hear an event first.
    for (const [type, names] of triggers) {
      const listener = event => {
        for (const name of names) {
          fire(name, event);
        }
        win.removeEventListener(type, listener, true);
      };
      win.addEventListener(type, listener, true);
    }
    lazy.WhimsyPerfMarks.planned(win, planned, initStart);
    this.runDeferred(win, idle, fire, lazyInit);
  },

  // wave7/small: runs a window's idle steps (names, through fire, which
  // skips any a trigger already ran) when it's first idle (at most
  // DEFER_TIMEOUT_MS later). win.whimsyDeferredInit resolves after. w32:
  // sooner when the registry is used first (WhimsyCommands.ready()): a
  // lookup or run of a command, the command bar, a whimsy:// command, or a
  // menu opening (VoiceOver opens them with no key or click).
  runDeferred(win, names, fire, lazyInit = true) {
    let resolve;
    win.whimsyDeferredInit = new Promise(r => (resolve = r));
    let done = false;
    const flush = () => {
      if (done) {
        return;
      }
      done = true;
      if (!win.closed) {
        lazy.WhimsyCommands.batchKeys(win, () => {
          for (const name of names) {
            fire(name);
          }
        });
      }
      resolve();
    };
    if (!lazyInit || !names.length) {
      flush();
      return;
    }
    // A window closed before it was idle never runs its callback.
    win.addEventListener("unload", () => resolve(), { once: true });
    lazy.WhimsyCommands.whenReady(win, flush);
    win.addEventListener("popupshowing", () => lazy.WhimsyCommands.ready(win), { capture: true, once: true });
    win.requestIdleCallback(() => lazy.WhimsyCommands.ready(win), { timeout: DEFER_TIMEOUT_MS });
  },

  // batch7b: from December 1, once a year, a toast points at Year in tabs.
  maybeShowYearToast(win) {
    // wave7/focus: not while Do Not Disturb is on (it asks again next window).
    if (!lazy.WhimsyStats.enabled || lazy.WhimsyDoNotDisturb.quiet) {
      return;
    }
    const now = new Date();
    if (now.getMonth() != 11) {
      return;
    }
    const year = now.getFullYear();
    if (Services.prefs.getIntPref("whimsy.year.last-toast-year", 0) >= year) {
      return;
    }
    Services.prefs.setIntPref("whimsy.year.last-toast-year", year);
    win.gZenUIManager?.showToast?.("whimsy-year-ready-toast", {});
  },

  // Interface zoom: scales the toolbars, sidebar, menus and panels, never web
  // pages (whimsy-browser.css applies --whimsy-ui-zoom).
  initUiZoom(win) {
    const root = win.document.documentElement;
    root.setAttribute("whimsy-ui-zoom", "");
    const update = () => {
      const zoom = Math.min(200, Math.max(50, Services.prefs.getIntPref(UI_ZOOM_PREF, 100)));
      root.style.setProperty("--whimsy-ui-zoom", zoom / 100);
    };
    Services.prefs.addObserver(UI_ZOOM_PREF, update);
    win.addEventListener("unload", () => Services.prefs.removeObserver(UI_ZOOM_PREF, update), {
      once: true,
    });
    update();
  },
};
