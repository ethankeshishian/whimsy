/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// wave6: Already open (Arc parity). In Arc, typing an address that is already
// open in any space and pressing Return takes you to that tab, switching
// space, instead of opening a second copy.
//
// What Zen already has, and is kept as is: Firefox's "Switch to Tab" results
// list open tabs from every space, and Zen's switchToTabHavingURI moves to
// the tab's space. What it lacks: Return on the address you typed (the
// heuristic "Visit" result) always opens a duplicate. This wraps the address
// bar's pickResult for that one case:
//   - only for an address you go to from a new tab (the command bar after
//     Cmd+T, or an empty tab), never when you edit the current page's address;
//   - only for tabs with the same container and the same privacy (a private
//     tab never matches a normal one, either way), in any space or window;
//   - any modifier (Option-Return = new tab, Shift, Cmd) keeps Firefox's
//     behavior, so a deliberate second copy is one key away.
// When the tab is in another space or window, a quiet toast says where you
// went (Zen's own space switch animation shows the move).
//
// W11-08: Cmd+T, then the address of the tab you're on, opens a second copy
// (Arc); Open Again in New Tab (cmd_whimsyOpenAgainInNewTab) does the same
// from any tab.
//
// C1 (wave 13): back to wave 10's command bar. Wave 11's open-tab ranking,
// current-tab row and result holding (engine patches to the urlbar's muxer
// and providers) are gone; Firefox decides the order of results.

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  WhimsyCommandBar: "resource:///modules/whimsy/WhimsyCommandBar.sys.mjs",
  WhimsySheets: "resource:///modules/whimsy/WhimsySheets.sys.mjs",
  PrivateBrowsingUtils: "resource://gre/modules/PrivateBrowsingUtils.sys.mjs",
  SessionStore: "moz-src:///browser/components/sessionstore/SessionStore.sys.mjs",
  WhimsyCommands: "resource:///modules/whimsy/WhimsyCommands.sys.mjs",
  WhimsyPrivate: "resource:///modules/whimsy/WhimsyPrivate.sys.mjs",
  getSpaceBadge: "resource:///modules/ZenUBSidebarProvider.sys.mjs",
});

const FEATURE_PREF = "whimsy.feature.already-open";
// W24/tabsearch: reveals the other-space label decorateSpaceRows writes into
// a switch-to-tab row's url slot — Firefox hides that slot for every
// [type="switchtab"] row by default.
const TABSEARCH_SHEET = "chrome://browser/content/whimsy/whimsy-tabsearch.css";
const TAB_SWITCH_RESULT = 1; // UrlbarShared.RESULT_TYPE.TAB_SWITCH
const URL_RESULT = 3; // UrlbarShared.RESULT_TYPE.URL
const TABS_SOURCE = 4; // UrlbarShared.RESULT_SOURCE.TABS
const EMPTY_PAGES = new Set(["about:blank", "about:newtab", "about:home", "about:privatebrowsing"]);
const OPEN_AGAIN_COMMAND = "cmd_whimsyOpenAgainInNewTab";

export const WhimsyAlreadyOpen = {
  get enabled() {
    return Services.prefs.getBoolPref(FEATURE_PREF, true);
  },

  isTabSwitch(result) {
    if (!result) {
      return false;
    }
    return (
      result.type === TAB_SWITCH_RESULT ||
      result.source === TABS_SOURCE ||
      result.payload?.action?.type === "switchtab" ||
      result.payload?.action?.type === "tabswitch"
    );
  },

  // C1 (F34's ask, no reordering): in the command bar for a new tab, the
  // typed address of a page that's already open is one row, not two. Return
  // on that address already goes to the open tab (maybeSwitch), or opens a
  // second copy of the tab you're on, so a "Switch to Tab" row for the same
  // page (ignoring #fragment, http and https alike) only repeats it. The
  // order of the other results is Firefox's.
  dropDuplicateTabRows(win, queryContext) {
    const results = queryContext?.results;
    const heuristic = results?.[0];
    if (!this.enabled || !heuristic?.heuristic || heuristic.type != URL_RESULT || !this.inNewTabBar(win)) {
      return;
    }
    const key = this.key(heuristic.payload?.url);
    if (!key) {
      return;
    }
    const found = this.findTab(win, heuristic.payload.url, {
      userContextId: this.targetUserContextId(win),
      isPrivate: !!win.gURLBar.isPrivate,
    });
    if (!found) {
      return;
    }
    for (let i = results.length - 1; i > 0; i--) {
      if (this.isTabSwitch(results[i]) && this.key(results[i].payload?.url) == key) {
        results.splice(i, 1);
      }
    }
  },

  // W24/tabsearch: ZenUrlbarProviderSidebar now matches a tab's title or
  // custom label in every space and every Whimsy profile, the same ground
  // Firefox's own "Switch to Tab" (UrlbarProviderOpenTabs) already covers.
  // When both match the same open tab, keep only the sidebar provider's row
  // (it carries the other-space label; see decorateSpaceRows) and drop
  // Firefox's, so the tab never shows twice.
  dropDuplicateSidebarRows(win, queryContext) {
    const results = queryContext?.results;
    if (!results?.length) {
      return;
    }
    const tabKey = result =>
      this.key(result.payload?.url) + "\u0000" + (result.payload?.userContext?.id ?? 0);
    const ours = new Set();
    for (const result of results) {
      if (result.providerName == "ZenUrlbarProviderSidebar" && result.type == TAB_SWITCH_RESULT) {
        ours.add(tabKey(result));
      }
    }
    if (!ours.size) {
      return;
    }
    for (let i = results.length - 1; i >= 0; i--) {
      const result = results[i];
      if (
        result.providerName != "ZenUrlbarProviderSidebar" &&
        result.type == TAB_SWITCH_RESULT &&
        ours.has(tabKey(result))
      ) {
        results.splice(i, 1);
      }
    }
  },

  // W24/tabsearch: after the view renders a query's rows, a "Switch to Tab"
  // row for a tab in another space (or profile) shows that space's icon and
  // name where the url would otherwise go: same slot, same muted size as
  // Firefox's own url line, no new colour. ZenUrlbarProviderSidebar keeps
  // the badge out of band (a WeakMap keyed by the result, read here via
  // getSpaceBadge — TAB_SWITCH's payload schema rejects unknown
  // properties) only for those rows (never for the current space, never
  // for an essential); this only changes what's displayed, never
  // result.payload.url itself, so picking the row is unaffected. Firefox
  // hides the url slot for every [type="switchtab"] row by default
  // (whimsy-tabsearch.css reveals it, but only for a row carrying the
  // data-whimsy-space-badge attribute set here); rows are reused across
  // queries, so a row that no longer has a badge must have the attribute
  // cleared, not just left stale from an earlier query.
  //
  // UrlbarView (a private class; its per-row render method can't be
  // monkey-patched) clears a TAB_SWITCH row's url text and `has-url`
  // whenever it re-renders that row — not only from the query that first
  // built it, but again afterwards (confirmed: the badge is correct right
  // after onQueryResults, gone again by the time the popup's opening
  // animation has settled and the next paint happens). Calling this only
  // from onQueryResults loses that race. observeSpaceRows below watches
  // the rendered rows and calls this again the moment anything changes
  // them; writing only when something is actually wrong keeps the two from
  // looping.
  decorateSpaceRows(win) {
    const rows = win.gURLBar?.view?.panel?.querySelector(".urlbarView-results");
    if (!rows) {
      return;
    }
    this.observeSpaceRows(win, rows);
    for (const row of rows.children) {
      const badge = row.result?.type == TAB_SWITCH_RESULT ? lazy.getSpaceBadge(row.result) : null;
      const url = row.querySelector(".urlbarView-url");
      if (!url) {
        continue;
      }
      if (badge) {
        if (url.textContent != badge || !url.hasAttribute("data-whimsy-space-badge")) {
          // W32 P2: every rule keys off this attribute, so the sheet loads
          // just before the first badge, not with every window.
          lazy.WhimsySheets.load(win, TABSEARCH_SHEET);
          url.textContent = badge;
          url.setAttribute("data-whimsy-space-badge", "true");
        }
      } else if (url.hasAttribute("data-whimsy-space-badge")) {
        url.removeAttribute("data-whimsy-space-badge");
      }
    }
  },

  // Firefox renders rows outside onQueryResults too (at least once more,
  // after the popup's opening transition finishes); this re-applies the
  // badge whenever that happens. One observer per results list, kept for
  // the window's life; decorateSpaceRows's own writes are idempotent
  // no-ops once correct, so this never triggers itself in a loop.
  observeSpaceRows(win, rows) {
    if (rows._whimsySpaceObserver) {
      return;
    }
    const observer = new win.MutationObserver(() => this.decorateSpaceRows(win));
    observer.observe(rows, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ["data-whimsy-space-badge", "has-url"],
    });
    rows._whimsySpaceObserver = observer;
  },

  // Whether this address bar is the command bar for a new tab: Zen's Cmd+T
  // bar or an empty tab (where Return on an open address switches to it).
  inNewTabBar(win) {
    if (win.gURLBar.hasAttribute("zen-newtab")) {
      return true;
    }
    const tab = win.gBrowser.selectedTab;
    return !!tab?.isEmpty || EMPTY_PAGES.has(tab?.linkedBrowser?.currentURI?.spec);
  },


  // The key two addresses share when they are the same page: no fragment,
  // and http and https count as one (HTTPS-First upgrades typed addresses).
  key(spec) {
    if (!spec) {
      return null;
    }
    let uri;
    try {
      uri = Services.io.newURI(spec);
    } catch {
      return null;
    }
    if (!["http", "https"].includes(uri.scheme)) {
      return null;
    }
    return uri.specIgnoringRef.replace(/^http:/, "https:");
  },

  // The address a tab shows, including tabs that haven't loaded yet
  // (restored or unloaded tabs keep theirs in session store).
  tabUrl(tab) {
    const spec = tab.linkedBrowser?.currentURI?.spec;
    if (spec && spec != "about:blank") {
      return spec;
    }
    try {
      return lazy.SessionStore.getLazyTabValue(tab, "url") || spec;
    } catch {
      return spec;
    }
  },

  userContextOf(tab) {
    return Number(tab?.getAttribute("usercontextid") || 0);
  },

  // Whether Return in this address bar opens a new tab: the command bar Zen
  // opens for Cmd+T, an empty tab, or a pick Firefox sends to a new tab.
  opensNewTab(win, event) {
    const urlbar = win.gURLBar;
    if (urlbar.hasAttribute("zen-newtab")) {
      return true;
    }
    const tab = win.gBrowser.selectedTab;
    if (tab?.isEmpty || EMPTY_PAGES.has(tab?.linkedBrowser?.currentURI?.spec)) {
      return true;
    }
    let where = "current";
    try {
      where = urlbar.controller.whereToOpen(event);
    } catch {}
    return where == "tab" || where == "tabshifted";
  },

  // The container the new tab would get: the space's in Zen's new-tab
  // command bar, else the current (empty) tab's.
  targetUserContextId(win) {
    if (win.gURLBar.hasAttribute("zen-newtab")) {
      const space = win.gZenWorkspaces?.getActiveWorkspaceFromCache?.();
      if (space?.containerTabId) {
        return Number(space.containerTabId);
      }
    }
    return this.userContextOf(win.gBrowser.selectedTab);
  },

  // The open tab showing `url` for this window's address bar, or null. The
  // current window first (its selected tab last), then the others. Same
  // container first (today's common case); a second pass without that
  // restriction finds the tab in another Whimsy profile, so typing an
  // address already open elsewhere jumps there too. Privacy still never
  // crosses (a private tab never matches a normal search, either way): this
  // only picks an existing tab, it shares no cookies or history between
  // profiles.
  findTab(win, url, { userContextId, isPrivate }) {
    const wanted = this.key(url);
    if (!wanted) {
      return null;
    }
    const windows = [win];
    for (const other of Services.wm.getEnumerator("navigator:browser")) {
      if (other != win && !other.closed && other.gBrowser) {
        windows.push(other);
      }
    }
    for (const crossProfile of [false, true]) {
      for (const w of windows) {
        if (w.document.documentElement.hasAttribute("whimsy-quick-window")) {
          continue;
        }
        const tabs = w.gZenWorkspaces?.allStoredTabs ?? w.gBrowser.tabs;
        const candidates = [...tabs].sort((a, b) => (a.selected ? 1 : 0) - (b.selected ? 1 : 0));
        for (const tab of candidates) {
          if (
            !tab?.linkedBrowser ||
            tab.closing ||
            tab.hasAttribute("zen-glance-tab") ||
            !w.gBrowser.isTab?.(tab) ||
            (!crossProfile && this.userContextOf(tab) != userContextId) ||
            lazy.PrivateBrowsingUtils.isBrowserPrivate(tab.linkedBrowser) != isPrivate
          ) {
            continue;
          }
          if (this.key(this.tabUrl(tab)) == wanted) {
            return { win: w, tab };
          }
        }
      }
    }
    return null;
  },

  spaceName(win, tab) {
    const id = tab.getAttribute("zen-workspace-id");
    return (id && win.gZenWorkspaces?.getWorkspaceFromId?.(id)?.name) || "";
  },

  // W11-08: the page "Open Again in New Tab" opens for the tab you're on,
  // or null (an empty tab has nothing to open again).
  openAgainUrl(win) {
    const tab = win.gBrowser?.selectedTab;
    if (!tab || tab.isEmpty || tab.hasAttribute("zen-empty-tab") || tab.hasAttribute("zen-glance-tab")) {
      return null;
    }
    const url = this.tabUrl(tab);
    return url && !EMPTY_PAGES.has(url) ? url : null;
  },

  // W11-08: Open Again in New Tab. A second copy of the tab you're on, as a
  // fresh load in a new tab of the same container (and private when the tab
  // is), as picking the tab's own row in Cmd+T does. Duplicate Tab (Zen's,
  // like Arc's Duplicate Current Tab) copies the tab's history; this doesn't.
  openAgain(win, url = this.openAgainUrl(win)) {
    if (!url) {
      return false;
    }
    lazy.WhimsyPrivate.openTabFor(win, url, {
      userContextId: this.userContextOf(win.gBrowser.selectedTab),
      inBackground: false,
    });
    return true;
  },

  // Called with pickResult's arguments; true when it switched instead.
  maybeSwitch(win, { result, event, element }) {
    if (!this.enabled || !result || result.type != URL_RESULT || !(result.heuristic || result.autofill)) {
      return false;
    }
    if (event?.shiftKey || event?.altKey || event?.metaKey || event?.ctrlKey) {
      return false;
    }
    const data = element?.dataset;
    if (data && (data.openIn || data.usercontextid || data.command || data.url || data.action)) {
      return false;
    }
    const url = result.payload?.url;
    if (!url || !this.opensNewTab(win, event)) {
      return false;
    }
    const urlbar = win.gURLBar;
    const found = this.findTab(win, url, {
      userContextId: this.targetUserContextId(win),
      isPrivate: !!urlbar.isPrivate,
    });
    if (!found) {
      return false;
    }
    this.switchTo(win, found);
    return true;
  },

  switchTo(win, { win: targetWin, tab }) {
    const urlbar = win.gURLBar;
    const prevTab = win.gBrowser.selectedTab;
    const prevSpace = win.gZenWorkspaces?.activeWorkspace;
    const newTabBar = urlbar.hasAttribute("zen-newtab");
    urlbar.handleRevert();
    urlbar.view?.close();
    if (tab == prevTab) {
      // W11-08: Cmd+T, then the address of the tab you're on: a second copy,
      // as in Arc. (An empty tab's bar never matches itself.)
      urlbar.blur();
      if (newTabBar) {
        this.openAgain(win, this.tabUrl(tab));
      } else {
        win.gBrowser.selectedBrowser.focus();
      }
      return;
    }
    const select = () => {
      if (targetWin.gZenWorkspaces?.switchTabIfNeeded) {
        return targetWin.gZenWorkspaces.switchTabIfNeeded(tab);
      }
      targetWin.gBrowser.selectedTab = tab;
      return null;
    };
    if (targetWin != win) {
      targetWin.focus();
    }
    Promise.resolve(select())
      .then(() => {
        // An empty tab you typed into has done its job (Firefox does the same
        // for Switch to Tab).
        if (prevTab.isEmpty && !prevTab.closing && prevTab != tab && !prevTab.splitview && !prevTab.hasAttribute("split-view") && !prevTab.pinned) {
          win.gBrowser.removeTab(prevTab);
        }
        const movedSpace = tab.getAttribute("zen-workspace-id") != prevSpace && !tab.hasAttribute("zen-essential");
        if (targetWin != win || movedSpace) {
          const space = this.spaceName(targetWin, tab);
          targetWin.gZenUIManager?.showToast?.(space ? "whimsy-already-open-toast" : "whimsy-already-open-toast-window", {
            l10nArgs: { space },
            timeout: 3000,
          });
        }
      })
      .catch(e => console.error("Whimsy: already open", e));
  },

  initWindow(win) {
    const urlbar = win.gURLBar;
    if (!urlbar || urlbar._whimsyAlreadyOpen) {
      return;
    }
    urlbar._whimsyAlreadyOpen = true;
    const original = urlbar.pickResult;
    urlbar.pickResult = function (params = {}) {
      try {
        if (WhimsyAlreadyOpen.maybeSwitch(win, params)) {
          return undefined;
        }
      } catch (e) {
        console.error("Whimsy: already open", e);
      }
      return original.call(this, params);
    };

    lazy.WhimsyCommands.register(win, {
      id: OPEN_AGAIN_COMMAND,
      l10nId: "whimsy-action-open-again-in-new-tab",
      icon: "chrome://browser/skin/zen-icons/duplicate-tab.svg",
      menu: "whimsy-tabs-menubar",
      run: w => WhimsyAlreadyOpen.openAgain(w),
      isAvailable: w => !!WhimsyAlreadyOpen.openAgainUrl(w),
    });

    // W10-36: Zen's Cmd+T command bar opens over the tab you're on (no new
    // tab exists until you pick something), so Firefox took that tab as the
    // "current page" and hid it from Switch to Tab. A pinned tab you were on
    // then had no Switch to Tab row, while the same tab had one from any
    // other space. In the new-tab bar nothing is current yet, so every open
    // tab is offered. Editing the current page's address (Cmd+L) keeps
    // Firefox's rule.
    const controller = urlbar.controller;
    if (controller && !controller._whimsyNewTabCurrentPage) {
      controller._whimsyNewTabCurrentPage = true;
      const startQuery = controller.startQuery;
      controller.startQuery = function (queryContext) {
        try {
          if (urlbar.hasAttribute("zen-newtab") && queryContext && "currentPage" in queryContext) {
            delete queryContext.currentPage;
          }
        } catch (e) {
          console.error("Whimsy: new-tab bar current page", e);
        }
        return startQuery.apply(this, arguments);
      };
    }

    if (urlbar.view && !urlbar.view._whimsyDedupHooked) {
      urlbar.view._whimsyDedupHooked = true;
      const origOnQueryResults = urlbar.view.onQueryResults;
      urlbar.view.onQueryResults = function (queryContext) {
        try {
          WhimsyAlreadyOpen.dropDuplicateTabRows(win, queryContext);
          WhimsyAlreadyOpen.dropDuplicateSidebarRows(win, queryContext);
        } catch (e) {
          console.error("Whimsy: open tab rows", e);
        }
        // Firefox 159's child controller notifies this view on every query.
        // Cmd+L, floating and Cmd+T bars all use this same window's gURLBar.
        try {
          lazy.WhimsyCommandBar.prepareResults(win, queryContext);
        } catch (e) {
          console.error("Whimsy: command bar results", e);
        }
        const result = origOnQueryResults.apply(this, arguments);
        try {
          WhimsyAlreadyOpen.decorateSpaceRows(win);
        } catch (e) {
          console.error("Whimsy: space rows", e);
        }
        return result;
      };
    }
  },
};
