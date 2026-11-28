/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// W32 Chromium UI (N3): web notifications in Chromium tabs go through
// Firefox. A page's Notification.requestPermission() asks with Firefox's
// own notification prompt (PermissionUI's DesktopNotificationPermissionPrompt,
// so the post-prompt icon, "Never Allow", and the site panel all work as
// they do in a Firefox tab), the answer lives in Firefox's permission list
// (one store for every engine), and a notification shows through Firefox's
// alerts service. Blink's own Notifications stay off; the page's
// Notification comes from nsWhimsyChromium's kNotifyScript.

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  PermissionUI: "resource:///modules/PermissionUI.sys.mjs",
  PrivateBrowsingUtils: "resource://gre/modules/PrivateBrowsingUtils.sys.mjs",
  SitePermissions: "resource:///modules/SitePermissions.sys.mjs",
  WhimsyChromiumSpike: "resource:///modules/whimsy/WhimsyChromiumSpike.sys.mjs",
  WhimsyEngineTabs: "resource:///modules/whimsy/WhimsyEngineTabs.sys.mjs",
});

const PERMISSION = "desktop-notification";
const FEATURE = "whimsy.feature.chromium-notifications";

function featureOn() {
  return Services.prefs.getBoolPref(FEATURE, true);
}

function originOf(uri) {
  try {
    if (uri?.schemeIs("http") || uri?.schemeIs("https")) {
      return uri.prePath;
    }
  } catch {}
  return "";
}

function text(value, max = 1024) {
  return typeof value == "string" ? value.slice(0, max) : "";
}

export const WhimsyChromiumNotifications = {
  // Tests replace this with a fake nsIAlertsService.
  alertsService: null,

  // Open alerts, by name: {tab, state, id, epoch, origin, name}.
  _alerts: new Map(),
  _observing: false,
  _next: 1,

  get _alertsService() {
    if (this.alertsService) {
      return this.alertsService;
    }
    try {
      return Cc["@mozilla.org/alerts-service;1"].getService(Ci.nsIAlertsService);
    } catch {
      return null;
    }
  },

  principalFor(tab, origin) {
    return Services.scriptSecurityManager.createContentPrincipal(
      Services.io.newURI(origin),
      { userContextId: tab?.userContextId || 0 }
    );
  },

  // "granted", "denied", or "default", as Firefox's permission list (and
  // the tab's temporary blocks) say for this origin.
  permissionFor(tab, origin) {
    if (!featureOn()) {
      return "denied";
    }
    try {
      const { state } = lazy.SitePermissions.getForPrincipal(
        this.principalFor(tab, origin),
        PERMISSION,
        tab?.linkedBrowser
      );
      if (state == lazy.SitePermissions.ALLOW) {
        return "granted";
      }
      if (state == lazy.SitePermissions.BLOCK) {
        return "denied";
      }
    } catch {}
    return "default";
  },

  _spike() {
    try {
      return lazy.WhimsyChromiumSpike.spike;
    } catch {
      return null;
    }
  },

  _observe() {
    if (this._observing) {
      return;
    }
    this._observing = true;
    Services.obs.addObserver(this, "perm-changed");
  },

  // Before a Chromium load: what the next document's Notification.permission
  // starts as.
  seed(tab, uri) {
    const origin = originOf(uri);
    if (!origin) {
      return;
    }
    this._observe();
    try {
      this._spike()?.setNotificationPermission(
        lazy.WhimsyChromiumSpike.dataStoreIdForTab(tab),
        origin,
        this.permissionFor(tab, origin)
      );
    } catch (e) {
      console.error("WhimsyChromiumNotifications seed:", e);
    }
  },

  _act(state, msg, action) {
    try {
      this._spike()?.notifyAction(
        state.id,
        msg.e,
        msg.origin,
        JSON.stringify(action)
      );
      return true;
    } catch {
      return false;
    }
  },

  _isCurrent(tab, state, epoch) {
    if (!state?.id || lazy.WhimsyEngineTabs.stateOf(tab) != state) {
      return false;
    }
    try {
      return lazy.WhimsyChromiumSpike.service?.currentEpoch(state.id) == epoch;
    } catch {
      return false;
    }
  },

  onMessage(tab, state, msg) {
    if (!msg || typeof msg != "object" || typeof msg.k != "string") {
      return;
    }
    const origin = text(msg.origin, 2048);
    let valid = false;
    try {
      valid = !!origin && originOf(Services.io.newURI(origin)) == origin;
    } catch {}
    if (!valid) {
      return;
    }
    this._observe();
    switch (msg.k) {
      case "n-ready": {
        // The permission may have changed while the document loaded.
        this._act(state, msg, {
          k: "n-state",
          permission: this.permissionFor(tab, origin),
        });
        break;
      }
      case "n-request":
        this._request(tab, state, msg, origin);
        break;
      case "n-show":
        this._show(tab, state, msg, origin);
        break;
      case "n-close":
        this._closeFor(state, Number(msg.id) || 0, msg.e);
        break;
    }
  },

  _request(tab, state, msg, origin) {
    const id = Number(msg.id) || 0;
    if (!id) {
      return;
    }
    let settled = false;
    const answer = permission => {
      if (settled) {
        return;
      }
      settled = true;
      if (this._isCurrent(tab, state, msg.e)) {
        this._act(state, msg, { k: "n-result", id, permission });
      }
    };
    if (!featureOn()) {
      answer("denied");
      return;
    }
    const principal = this.principalFor(tab, origin);
    const request = {
      QueryInterface: ChromeUtils.generateQI(["nsIContentPermissionRequest"]),
      element: tab.linkedBrowser,
      principal,
      topLevelPrincipal: principal,
      hasValidTransientUserGestureActivation: !!msg.gesture,
      isRequestDelegatedToUnsafeThirdParty: false,
      ignoreAllowSitePermission: false,
      getDelegatePrincipal() {
        return principal;
      },
      allow() {
        answer("granted");
      },
      cancel: () => {
        // Dismissed, blocked, or no gesture (Firefox then shows its
        // post-prompt icon, whose Allow reaches the page as n-state).
        answer(this.permissionFor(tab, origin) == "denied" ? "denied" : "default");
      },
      notifyShown() {},
    };
    try {
      const prompt = new lazy.PermissionUI.DesktopNotificationPermissionPrompt(
        request
      );
      Promise.resolve(prompt.prompt()).catch(e => {
        console.error("WhimsyChromiumNotifications prompt:", e);
        request.cancel();
      });
    } catch (e) {
      console.error("WhimsyChromiumNotifications prompt:", e);
      request.cancel();
    }
  },

  _show(tab, state, msg, origin) {
    const id = Number(msg.id) || 0;
    if (!id) {
      return;
    }
    const fail = () => this._act(state, msg, { k: "n-event", id, type: "error" });
    const service = this._alertsService;
    if (this.permissionFor(tab, origin) != "granted" || !service) {
      fail();
      return;
    }
    const tag = text(msg.tag, 256);
    // As Firefox names a page's notifications: a tag replaces the earlier
    // one with that tag from the same origin and profile.
    const name = tag
      ? `whimsy-chromium:${tab.userContextId || 0}:${origin}#${tag}`
      : `whimsy-chromium:${tab.userContextId || 0}:${origin}#${this._next++}`;
    const replaced = this._alerts.get(name);
    if (replaced) {
      this._alerts.delete(name);
      this._act(replaced.state, replaced.msg, {
        k: "n-event",
        id: replaced.id,
        type: "close",
      });
    }
    let icon = text(msg.icon, 4096);
    try {
      const iconURI = icon ? Services.io.newURI(icon) : null;
      if (!iconURI || !(iconURI.schemeIs("https") || iconURI.schemeIs("http"))) {
        icon = "";
      }
    } catch {
      icon = "";
    }
    const entry = { tab, state, id, msg, name };
    let alert;
    try {
      alert = Cc["@mozilla.org/alert-notification;1"].createInstance(
        Ci.nsIAlertNotification
      );
      alert.init(
        name,
        icon,
        text(msg.title),
        text(msg.body, 4096),
        true,
        "",
        ["ltr", "rtl"].includes(msg.dir) ? msg.dir : "auto",
        text(msg.lang, 64),
        "",
        this.principalFor(tab, origin),
        lazy.PrivateBrowsingUtils.isBrowserPrivate(tab.linkedBrowser),
        !!msg.requireInteraction,
        !!msg.silent
      );
    } catch (e) {
      console.error("WhimsyChromiumNotifications alert:", e);
      fail();
      return;
    }
    const observer = (subject, topic) => {
      if (this._alerts.get(name) != entry) {
        return;
      }
      if (topic == "alertshow") {
        this._event(entry, "show");
      } else if (topic == "alertclickcallback") {
        const win = tab.documentGlobal;
        if (win && !win.closed && tab.isConnected) {
          win.gBrowser.selectedTab = tab;
          win.focus();
        }
        this._event(entry, "click");
      } else if (topic == "alertfinished") {
        this._alerts.delete(name);
        this._event(entry, "close");
      }
    };
    this._alerts.set(name, entry);
    try {
      service.showAlert(alert, observer);
    } catch (e) {
      console.error("WhimsyChromiumNotifications showAlert:", e);
      this._alerts.delete(name);
      fail();
    }
  },

  _event(entry, type) {
    if (this._isCurrent(entry.tab, entry.state, entry.msg.e)) {
      this._act(entry.state, entry.msg, { k: "n-event", id: entry.id, type });
    }
  },

  _closeFor(state, id, epoch) {
    for (const [name, entry] of this._alerts) {
      if (
        entry.state == state &&
        (!id || entry.id == id) &&
        (epoch === undefined || entry.msg.e == epoch)
      ) {
        this._alerts.delete(name);
        try {
          this._alertsService?.closeAlert(name, !id);
        } catch {}
        if (id) {
          this._event(entry, "close");
        }
      }
    }
  },

  // The page went away (a new document, a discard, a close, or a crash):
  // its notifications go with it, as Firefox closes a closed page's.
  onPageGone(tab, state) {
    this._closeFor(state, 0);
  },

  // Firefox's permission list changed (the prompt, the site panel, or
  // Settings): open Chromium pages of that origin and profile hear it.
  observe(subject, topic) {
    if (topic != "perm-changed") {
      return;
    }
    let permission;
    try {
      permission = subject?.QueryInterface(Ci.nsIPermission);
    } catch {}
    if (permission && permission.type != PERMISSION) {
      return;
    }
    for (const win of Services.wm.getEnumerator("navigator:browser")) {
      for (const tab of win.gBrowser?.tabs ?? []) {
        const state = lazy.WhimsyEngineTabs.stateOf(tab);
        if (state?.engine != "chromium" || !state.id) {
          continue;
        }
        let origin = "";
        try {
          origin = originOf(Services.io.newURI(state.url));
        } catch {}
        if (!origin) {
          continue;
        }
        if (permission) {
          const principal = this.principalFor(tab, origin);
          if (!permission.matches(principal, true)) {
            continue;
          }
        }
        const value = this.permissionFor(tab, origin);
        try {
          this._spike()?.setNotificationPermission(
            lazy.WhimsyChromiumSpike.dataStoreIdForTab(tab),
            origin,
            value
          );
        } catch {}
        let epoch = "";
        try {
          epoch = lazy.WhimsyChromiumSpike.service?.currentEpoch(state.id) ?? "";
        } catch {}
        if (epoch) {
          this._act(state, { e: epoch, origin }, { k: "n-state", permission: value });
        }
      }
    }
  },
};
