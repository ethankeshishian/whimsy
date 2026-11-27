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
  WhimsyWebKit: "resource:///modules/whimsy/WhimsyWebKit.sys.mjs",
});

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

  async switchTab(tab, engine, { url = null, waitForLoad = true } = {}) {
    const win = tab?.ownerDocument?.defaultView;
    if (!win || win.closed) {
      return false;
    }
    if (engine == "chromium") {
      const spec = url || tab.linkedBrowser?.currentURI?.spec;
      const uri = spec ? newURI(spec) : null;
      if (!uri || !this.availableForTab(tab)) {
        return false;
      }
      let state = WhimsyEngineTabs.stateOf(tab);
      if (state && state.engine != "chromium") {
        return false;
      }
      if (!state) {
        state = WhimsyEngineTabs._openTab(
          tab,
          "chromium",
          uri,
          this.dataStoreIdForTab(tab)
        );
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
        browser.fixupAndLoadURIString(spec, {
          triggeringPrincipal:
            Services.scriptSecurityManager.getSystemPrincipal(),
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

  refreshWindowUI() {},
  onGeckoLocationChange() {},
};

WhimsyEngineTabs.registerEngine("chromium", WhimsyChromiumSpike);
