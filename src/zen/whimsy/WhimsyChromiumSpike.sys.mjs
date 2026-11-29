/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// W32 Chromium SPIKE (never merged to dev): the smallest adapter that puts a
// Chromium (CEF, Alloy style) page in a tab through WhimsyEngineTabs, so
// browser_whimsy_chromium_spike.js can measure the design's gates on the
// real seam. No UI: nothing outside the test calls it.

import { WhimsyEngineTabs } from "resource:///modules/whimsy/WhimsyEngineTabs.sys.mjs";

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  clearTimeout: "resource://gre/modules/Timer.sys.mjs",
  setTimeout: "resource://gre/modules/Timer.sys.mjs",
  WhimsyChromiumEngine: "resource:///modules/whimsy/WhimsyChromiumEngine.sys.mjs",
  WhimsyChromiumNotifications: "resource:///modules/whimsy/WhimsyChromiumNotifications.sys.mjs",
  WhimsyChromiumPermissionBubble: "resource:///modules/whimsy/WhimsyChromiumPermissionBubble.sys.mjs",
  WhimsyChromiumPrompts: "resource:///modules/whimsy/WhimsyChromiumPrompts.sys.mjs",
  WhimsyProfiles: "resource:///modules/whimsy/WhimsyProfiles.sys.mjs",
  WhimsyWebKit: "resource:///modules/whimsy/WhimsyWebKit.sys.mjs",
});

// nsWhimsyChromium sends this once a context's OnRequestContextInitialized
// has run (after its privacy prefs are set).
const CONTEXT_READY_TOPIC = "whimsy-chromium-context-ready";

// How long a profile's request context may take to initialize.
const CONTEXT_READY_MS = 15000;

const CONTRACT = "@mozilla.org/whimsy/engine-tab;1?engine=chromium";

function newURI(spec) {
  try {
    return Services.io.newURI(spec);
  } catch {
    return null;
  }
}

export const WhimsyChromiumSpike = {
  tabAttribute: "whimsy-chromium",
  _service: undefined,

  get service() {
    if (this._service === undefined) {
      try {
        this._service = Cc[CONTRACT]?.getService(Ci.nsIWhimsyEngineTab) ?? null;
      } catch {
        this._service = null;
      }
    }
    return this._service;
  },

  get spike() {
    return this.service?.QueryInterface(Ci.nsIWhimsyChromiumSpike) ?? null;
  },

  availableForTab(tab) {
    const win = tab?.ownerDocument?.defaultView;
    try {
      return !!win && !!this.service?.available(win);
    } catch {
      return false;
    }
  },

  // The same data store id per Whimsy profile as WebKit's, so a profile
  // maps to one CefRequestContext.
  dataStoreIdForTab(tab) {
    return lazy.WhimsyWebKit.dataStoreIdForTab(tab);
  },

  // Is the profile's request context ready? Asking creates it (and loads
  // CEF) if needed. Null when the engine can't start.
  _contextReady(dataStoreId) {
    try {
      return !!this.spike?.contextReady(dataStoreId);
    } catch (e) {
      console.error("WhimsyChromium: contextReady failed", e);
      return null;
    }
  },

  // W1: the first time the engine starts, every Whimsy profile's request
  // context is created at once, so a profile's first Chromium tab doesn't
  // wait for its Chrome profile to initialize. A profile made later gets its
  // context as soon as it exists.
  _contextsPrepared: false,

  prepareContexts() {
    if (this._contextsPrepared) {
      return;
    }
    this._contextsPrepared = true;
    let profiles = [];
    try {
      profiles = lazy.WhimsyProfiles.list();
    } catch {
      profiles = [{ id: 0 }];
    }
    for (const { id } of profiles) {
      this._contextReady(lazy.WhimsyWebKit.dataStoreIdForProfile(id));
    }
    const onCreated = subject => {
      const id = subject?.wrappedJSObject?.userContextId;
      if (id) {
        this._contextReady(lazy.WhimsyWebKit.dataStoreIdForProfile(id));
      }
    };
    Services.obs.addObserver(onCreated, "contextual-identity-created");
    Services.obs.addObserver(function onQuit() {
      Services.obs.removeObserver(onQuit, "quit-application-granted");
      Services.obs.removeObserver(onCreated, "contextual-identity-created");
    }, "quit-application-granted");
  },

  // CEF creates a profile's request context (a Chrome profile) on its own
  // schedule, and CreateBrowserSync returns null until it's initialized, so
  // createTab refuses it. Resolves true once the context is ready (the
  // service says so when OnRequestContextInitialized has run).
  whenContextReady(dataStoreId, ms = CONTEXT_READY_MS) {
    const ready = this._contextReady(dataStoreId);
    if (ready !== false) {
      return Promise.resolve(!!ready);
    }
    return new Promise(resolve => {
      let timer = null;
      const done = result => {
        Services.obs.removeObserver(observer, CONTEXT_READY_TOPIC);
        lazy.clearTimeout(timer);
        resolve(result);
      };
      const observer = () => {
        const now = this._contextReady(dataStoreId);
        if (now !== false) {
          done(!!now);
        }
      };
      Services.obs.addObserver(observer, CONTEXT_READY_TOPIC);
      timer = lazy.setTimeout(() => {
        console.error(
          `WhimsyChromium: the request context for ${dataStoreId} wasn't ready after ${ms} ms`
        );
        done(false);
      }, ms);
      // It may have become ready between the first check and the observer.
      observer();
    });
  },

  async switchTab(tab, engine, { url = null, waitForLoad = true, postData = null } = {}) {
    const win = tab?.ownerDocument?.defaultView;
    if (!win || win.closed) {
      return false;
    }
    if (engine == "chromium") {
      const spec = url || tab.linkedBrowser?.currentURI?.spec;
      const uri = spec ? newURI(spec) : null;
      if (!uri || !this.service) {
        return false;
      }
      let state = WhimsyEngineTabs.stateOf(tab);
      if (state && (state.engine != "chromium" || !this.availableForTab(tab))) {
        return false;
      }
      // W32 Chromium UI (V1): ask before the page skips the VPN.
      const vpn = await lazy.WhimsyChromiumPrompts.vpnGate(tab, uri, { state });
      if (vpn != "continue") {
        if (vpn == "firefox") {
          await this._openInFirefox(tab, url);
        }
        return false;
      }
      if (win.closed || !tab.isConnected || WhimsyEngineTabs.stateOf(tab) != state) {
        return false;
      }
      if (!state) {
        // W32 Chromium UI: the engine downloads on first use (Firefox's
        // prompt asks first), and ensureReady shares the keychain item
        // before anything starts CEF, so CEF never makes its own.
        if (!(await lazy.WhimsyChromiumPrompts.ensureEngine(tab))) {
          return false;
        }
        if (win.closed || !tab.isConnected || !this.availableForTab(tab)) {
          return false;
        }
      }
      lazy.WhimsyChromiumNotifications.seed(tab, uri);
      if (!state) {
        const dataStoreId = this.dataStoreIdForTab(tab);
        this.prepareContexts();
        if (!(await this.whenContextReady(dataStoreId))) {
          return false;
        }
        // The tab may have closed or switched while the context started.
        if (win.closed || !tab.isConnected) {
          return false;
        }
        state = WhimsyEngineTabs.stateOf(tab);
        if (state && state.engine != "chromium") {
          return false;
        }
        state ||= WhimsyEngineTabs._openTab(tab, "chromium", uri, dataStoreId);
        if (!state) {
          return false;
        }
      }
      const loaded = WhimsyEngineTabs._waitForNextLoad(state);
      this.service.loadURL(state.id, uri.spec);
      if (win.gBrowser.selectedTab == tab) {
        try {
          this.service.focus(state.id);
        } catch {}
      }
      WhimsyEngineTabs.refreshUI(win);
      if (waitForLoad) {
        await loaded;
      }
      return true;
    }
    if (engine == "firefox") {
      const state = WhimsyEngineTabs.stateOf(tab);
      if (!state || state.engine != "chromium") {
        return true;
      }
      const spec = url || state.url || "about:blank";
      const browser = state.browser;
      WhimsyEngineTabs._destroyTabState(tab);
      if (browser?.isConnected) {
        // W32 Chromium UI (V1): a held form submission keeps its body.
        browser.fixupAndLoadURIString(spec, {
          triggeringPrincipal:
            Services.scriptSecurityManager.getSystemPrincipal(),
          ...(postData ? { postData } : {}),
        });
      }
      WhimsyEngineTabs.refreshUI(win);
      return true;
    }
    return false;
  },

  // Chromium's certificate errors are net error codes -200 to -299.
  isCertError(info) {
    return (
      info?.domain == "net" &&
      typeof info.code == "number" &&
      info.code <= -200 &&
      info.code >= -299
    );
  },

  // V1 "firefox" for a tab that isn't (or is no longer) a Chromium tab:
  // it loads the page as a Firefox tab.
  async _openInFirefox(tab, url) {
    if (WhimsyEngineTabs.stateOf(tab)) {
      return this.switchTab(tab, "firefox", { url });
    }
    const browser = tab.linkedBrowser;
    if (url && browser?.isConnected && browser.currentURI?.spec != url) {
      browser.fixupAndLoadURIString(url, {
        triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal(),
      });
    }
    return true;
  },

  // W32 Chromium UI: WhimsyEngineTabs.loadURLInTab asks before every load
  // in a Chromium tab (the address bar, a bookmark, a command). False
  // drops it: the tab went to Firefox, or the question was replaced.
  async beforeLoadURL(tab, state, uri) {
    const vpn = await lazy.WhimsyChromiumPrompts.vpnGate(tab, uri, { state });
    if (vpn == "firefox") {
      await this._openInFirefox(tab, uri.spec);
      return false;
    }
    if (vpn == "continue") {
      lazy.WhimsyChromiumNotifications.seed(tab, uri);
      return true;
    }
    return false;
  },

  // Engine events only Chromium tabs send.
  onEngineEvent(tab, state, type, data) {
    if (type == "mediaerror") {
      lazy.WhimsyChromiumPrompts.onMediaError(tab, state, data).catch(e =>
        console.error("WhimsyChromium: media switch", e)
      );
    } else if (type == "notification") {
      lazy.WhimsyChromiumNotifications.onMessage(tab, state, data);
    } else if (type == "vpnnavigate") {
      lazy.WhimsyChromiumPrompts.onGatedNavigation(tab, state, data).catch(e =>
        console.error("WhimsyChromium: held navigation", e)
      );
    }
  },

  // W32 Chromium UI (V1): the VPN question also covers a discarded tab
  // coming back and the page's own navigations.
  beforeResume(tab, state) {
    return lazy.WhimsyChromiumPrompts.beforeResume(tab, state);
  },

  onTabCreated(tab, state) {
    lazy.WhimsyChromiumPrompts.onTabCreated(tab, state);
  },

  onPageGone(tab, state) {
    lazy.WhimsyChromiumNotifications.onPageGone(tab, state);
  },

  // W32 codec switch: the sites this tab switched to Firefox for.
  sessionChoice(tab) {
    return lazy.WhimsyChromiumPrompts.mediaSessionChoice(tab);
  },

  restoreSessionChoice(tab, choice) {
    lazy.WhimsyChromiumPrompts.restoreMediaSessionChoice(tab, choice);
  },

  // N3 A: the selected tab's "blocked" chip, and the permission bubble
  // only over its own tab.
  refreshWindowUI(win) {
    const doc = win?.document;
    if (
      doc &&
      (doc.getElementById("whimsy-permission-chip") ||
        doc.getElementById("whimsy-permission-bubble") ||
        WhimsyEngineTabs.stateOf(win.gBrowser?.selectedTab)?.permissionChip)
    ) {
      lazy.WhimsyChromiumPermissionBubble.render(win);
    }
  },
  onGeckoLocationChange() {},
};

WhimsyEngineTabs.registerEngine("chromium", WhimsyChromiumSpike);
