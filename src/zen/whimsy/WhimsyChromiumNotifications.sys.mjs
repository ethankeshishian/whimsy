/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// W32 Chromium UI (N3): web notifications in Chromium tabs go through
// Firefox. A page's Notification.requestPermission() asks with Chromium's
// own bubble (N3 A, WhimsyChromiumPermissionBubble: Allow and Block, and
// the "Notifications blocked" chip when a request is blocked), with
// Firefox's prompt rules (an answer in the list stands, and without a
// click the page isn't asked), the answer lives in Firefox's permission
// list (one store for every engine, so the site panel and Settings change
// it), and a notification shows through Firefox's alerts service. Blink's own Notifications stay off; the page's
// Notification comes from nsWhimsyChromium's kNotifyScript.

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  PrivateBrowsingUtils: "resource://gre/modules/PrivateBrowsingUtils.sys.mjs",
  SitePermissions: "resource:///modules/SitePermissions.sys.mjs",
  WhimsyChromiumPermissionBubble: "resource:///modules/whimsy/WhimsyChromiumPermissionBubble.sys.mjs",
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
      case "n-list":
        this._list(tab, state, msg, origin);
        break;
      case "n-close-name":
        this._closeNamed(tab, origin, text(msg.name, 4096));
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
    const Bubble = lazy.WhimsyChromiumPermissionBubble;
    const { SitePermissions } = lazy;
    let stored = SitePermissions.UNKNOWN;
    try {
      stored = SitePermissions.getForPrincipal(
        this.principalFor(tab, origin),
        PERMISSION,
        tab.linkedBrowser
      ).state;
    } catch {}
    // An answer in the list stands, as Firefox's prompt does.
    if (stored == SitePermissions.BLOCK) {
      answer("denied");
      Bubble.showBlocked(tab, state, "notifications");
      return;
    }
    if (stored == SitePermissions.ALLOW) {
      answer("granted");
      return;
    }
    // Without a click (or over a tab in the background) the page isn't
    // asked: the chip shows, and a click on it asks.
    const requiresClick = Services.prefs.getBoolPref("dom.webnotifications.requireuserinteraction", true);
    if ((requiresClick && !msg.gesture) || tab.documentGlobal?.gBrowser?.selectedTab != tab) {
      answer("default");
      if (Services.prefs.getBoolPref("permissions.desktop-notification.postPrompt.enabled", true)) {
        Bubble.showBlocked(tab, state, "notifications", {
          onAsk: () => this._ask(tab, state, origin, null),
        });
      }
      return;
    }
    this._ask(tab, state, origin, answer);
  },

  // Asks in the bubble and stores the answer as Firefox's prompt does:
  // Allow and Block for good (Block for the session in a private window),
  // a dismissal nothing. The page hears it through `answer`, or, asked
  // again from the chip, through the list's change (observe).
  async _ask(tab, state, origin, answer) {
    const Bubble = lazy.WhimsyChromiumPermissionBubble;
    const { SitePermissions } = lazy;
    let host = origin;
    try {
      host = Services.io.newURI(origin).displayHostPort;
    } catch {}
    let choice = "dismiss";
    try {
      choice = await Bubble.ask(tab, { kind: "notifications", host });
    } catch (e) {
      console.error("WhimsyChromiumNotifications bubble:", e);
    }
    if (choice == "dismiss" || lazy.WhimsyEngineTabs.stateOf(tab) != state) {
      answer?.("default");
      return;
    }
    const principal = this.principalFor(tab, origin);
    if (choice == "allow") {
      SitePermissions.setForPrincipal(
        principal,
        PERMISSION,
        SitePermissions.ALLOW,
        SitePermissions.SCOPE_PERSISTENT
      );
      Bubble.clearBlocked(tab, state);
      answer?.("granted");
      return;
    }
    const isPrivate = lazy.PrivateBrowsingUtils.isBrowserPrivate(tab.linkedBrowser);
    SitePermissions.setForPrincipal(
      principal,
      PERMISSION,
      SitePermissions.BLOCK,
      isPrivate ? SitePermissions.SCOPE_SESSION : SitePermissions.SCOPE_PERSISTENT,
      tab.linkedBrowser
    );
    answer?.("denied");
    Bubble.showBlocked(tab, state, "notifications");
  },

  // A service worker registration's scope, which must be this origin's.
  _scopeOf(msg, origin) {
    try {
      const uri = Services.io.newURI(text(msg.scope, 4096));
      return originOf(uri) == origin ? uri.spec : "";
    } catch {
      return "";
    }
  },

  _show(tab, state, msg, origin) {
    const id = Number(msg.id) || 0;
    if (!id) {
      return;
    }
    const persistent = !!msg.persistent;
    const scope = persistent ? this._scopeOf(msg, origin) : "";
    if (persistent && !scope) {
      this._act(state, msg, { k: "n-event", id, type: "error" });
      return;
    }
    const fail = () => this._act(state, msg, { k: "n-event", id, type: "error" });
    const service = this._alertsService;
    if (this.permissionFor(tab, origin) != "granted" || !service) {
      fail();
      return;
    }
    const tag = text(msg.tag, 256);
    const userContextId = tab.userContextId || 0;
    // As Firefox names a page's notifications: a tag replaces the earlier
    // one with that tag from the same origin and profile (a service
    // worker's, within its scope).
    const prefix = persistent
      ? `whimsy-chromium:${userContextId}:${origin}#sw:${scope}#`
      : `whimsy-chromium:${userContextId}:${origin}#`;
    const name = prefix + (tag || `${this._next++}`);
    const replaced = this._alerts.get(name);
    if (replaced) {
      this._alerts.delete(name);
      if (!replaced.persistent) {
        this._act(replaced.state, replaced.msg, {
          k: "n-event",
          id: replaced.id,
          type: "close",
        });
      }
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
    const entry = {
      tab,
      state,
      id,
      msg,
      name,
      origin,
      userContextId,
      persistent,
      scope,
      // What getNotifications() gives back.
      item: persistent
        ? {
            name,
            title: text(msg.title),
            body: text(msg.body, 4096),
            icon,
            tag,
            dir: ["ltr", "rtl"].includes(msg.dir) ? msg.dir : "auto",
            lang: text(msg.lang, 64),
            data: text(msg.data, 65536) || "null",
            requireInteraction: !!msg.requireInteraction,
            silent: !!msg.silent,
            timestamp: Number.isFinite(msg.timestamp) ? msg.timestamp : Date.now(),
          }
        : null,
    };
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
    // The alerts service knows a web notification by a hash of the name and
    // the origin, not by the name itself, so that's what closeAlert() takes.
    entry.alertName = alert.name;
    const observer = (subject, topic) => {
      if (this._alerts.get(name) != entry) {
        return;
      }
      if (topic == "alertshow") {
        if (!entry.persistent) {
          this._event(entry, "show");
        }
      } else if (topic == "alertclickcallback") {
        const target = entry.persistent ? this._tabFor(entry) : tab;
        const win = target?.documentGlobal;
        if (win && !win.closed && target.isConnected) {
          win.gBrowser.selectedTab = target;
          win.focus();
        }
        if (!entry.persistent) {
          this._event(entry, "click");
        }
      } else if (topic == "alertfinished") {
        this._alerts.delete(name);
        if (!entry.persistent) {
          this._event(entry, "close");
        }
      }
    };
    this._alerts.set(name, entry);
    try {
      service.showAlert(alert, observer);
    } catch (e) {
      console.error("WhimsyChromiumNotifications showAlert:", e);
      this._alerts.delete(name);
      fail();
      return;
    }
    if (persistent) {
      // showNotification() resolves once the notification is up.
      this._act(state, msg, { k: "n-event", id, type: "show" });
    }
  },

  // A service worker's notification was clicked: the tab that showed it,
  // or another Chromium tab of that site in the same profile.
  _tabFor(entry) {
    const fits = tab => {
      const state = lazy.WhimsyEngineTabs.stateOf(tab);
      if (!tab.isConnected || state?.engine != "chromium" || (tab.userContextId || 0) != entry.userContextId) {
        return false;
      }
      try {
        return originOf(Services.io.newURI(state.url)) == entry.origin;
      } catch {
        return false;
      }
    };
    if (fits(entry.tab)) {
      return entry.tab;
    }
    for (const win of Services.wm.getEnumerator("navigator:browser")) {
      const tab = win.gBrowser?.tabs.find(fits);
      if (tab) {
        return tab;
      }
    }
    return null;
  },

  // getNotifications(): this registration's open notifications.
  _list(tab, state, msg, origin) {
    const id = Number(msg.id) || 0;
    if (!id) {
      return;
    }
    const scope = this._scopeOf(msg, origin);
    const tag = text(msg.tag, 256);
    const userContextId = tab.userContextId || 0;
    const items = [];
    if (scope) {
      for (const entry of this._alerts.values()) {
        if (
          entry.persistent &&
          entry.scope == scope &&
          entry.origin == origin &&
          entry.userContextId == userContextId &&
          (!tag || entry.item.tag == tag)
        ) {
          items.push(entry.item);
        }
      }
    }
    items.sort((a, b) => a.timestamp - b.timestamp);
    this._act(state, msg, { k: "n-list", id, items });
  },

  // close() on a notification getNotifications() gave: only this origin's,
  // in this profile.
  _closeNamed(tab, origin, name) {
    const entry = this._alerts.get(name);
    if (!entry?.persistent || entry.origin != origin || entry.userContextId != (tab.userContextId || 0)) {
      return;
    }
    this._alerts.delete(name);
    try {
      this._alertsService?.closeAlert(entry.alertName, false);
    } catch {}
  },

  _event(entry, type) {
    if (this._isCurrent(entry.tab, entry.state, entry.msg.e)) {
      this._act(entry.state, entry.msg, { k: "n-event", id: entry.id, type });
    }
  },

  _closeFor(state, id, epoch) {
    for (const [name, entry] of this._alerts) {
      if (
        !entry.persistent &&
        entry.state == state &&
        (!id || entry.id == id) &&
        (epoch === undefined || entry.msg.e == epoch)
      ) {
        this._alerts.delete(name);
        try {
          this._alertsService?.closeAlert(entry.alertName, !id);
        } catch {}
        if (id) {
          this._event(entry, "close");
        }
      }
    }
  },

  // The page went away (a new document, a discard, a close, or a crash):
  // its notifications go with it, as Firefox closes a closed page's. A
  // service worker's stay.
  onPageGone(tab, state) {
    this._closeFor(state, 0);
    lazy.WhimsyChromiumPermissionBubble.onPageGone(tab, state);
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
        if (value == "granted") {
          // Allowed from the site panel or Settings: the chip goes.
          lazy.WhimsyChromiumPermissionBubble.clearBlocked(tab, state);
        }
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
