/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// W32 Chromium UI: what a Chromium tab asks or says before and while it
// loads (owner-approved designs, 2026-11-27).
//
//   V1 (option A): the VPN covers this tab's space, and Chromium can't use
//   it. The tab holds the load and asks in place, once: the answer
//   (whimsy.chromium.vpn) holds for every Chromium tab after that, and
//   Settings, under VPN, changes it. "firefox" opens the page in Firefox
//   and says so in a toast, each time.
//
//   The same question and saved answer cover the page's own navigations
//   (CEF holds them while the answer isn't "continue"), a discarded tab
//   coming back, and tabs already open when the VPN turns on or starts
//   covering their space.
//
//   chromium-download-copy: the engine isn't downloaded yet. Firefox's own
//   tab-modal prompt asks; the tab shows the progress (U20 A); a failure
//   asks again in the same prompt with Try Again.
//
//   C2 (W32 codec switch, owner-approved 2026-11-27): a video or audio the
//   page plays fails with "format not supported" (no H.264, AAC, or MP4 in
//   Chromium). The tab switches to Firefox by itself, through the same
//   switch as Open in Firefox, and a toast says so, as the WebKit DRM
//   switch does. The trigger is the media error itself, never a list of
//   sites. A tab switches a site once: brought back to Chromium, that site
//   stays there for the tab (kept with the tab's session).

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  IPPProxyManager: "moz-src:///toolkit/components/ipprotection/IPPProxyManager.sys.mjs",
  IPProtectionService: "moz-src:///toolkit/components/ipprotection/IPProtectionService.sys.mjs",
  WhimsyChromiumEngine: "resource:///modules/whimsy/WhimsyChromiumEngine.sys.mjs",
  WhimsyChromiumNotifications: "resource:///modules/whimsy/WhimsyChromiumNotifications.sys.mjs",
  WhimsyChromiumSpike: "resource:///modules/whimsy/WhimsyChromiumSpike.sys.mjs",
  WhimsyEngineTabs: "resource:///modules/whimsy/WhimsyEngineTabs.sys.mjs",
  WhimsyVPN: "resource:///modules/whimsy/WhimsyVPN.sys.mjs",
  WhimsyVPNScope: "resource:///modules/whimsy/WhimsyVPNScope.sys.mjs",
  clearTimeout: "resource://gre/modules/Timer.sys.mjs",
  setTimeout: "resource://gre/modules/Timer.sys.mjs",
});

const HTML_NS = "http://www.w3.org/1999/xhtml";
const VPN_PREF = "whimsy.chromium.vpn";
const VPN_CHOICES = ["ask", "firefox", "continue"];
const VPN_FEATURE = "whimsy.feature.chromium-vpn-ask";
const MEDIA_FEATURE = "whimsy.feature.chromium-media-firefox";
const MEDIA_TOAST = "whimsy-chromium-media-firefox-toast";
// The most sites one tab remembers (kept with its session).
const MEDIA_HOSTS_MAX = 64;

function featureOn(pref) {
  return Services.prefs.getBoolPref(pref, true);
}

function isNetworkURI(uri) {
  return !!uri && ["http", "https", "ws", "wss"].some(s => uri.schemeIs(s));
}

function hostOf(uri) {
  try {
    return uri.displayHost || uri.asciiHost || uri.spec;
  } catch {
    return uri?.spec ?? "";
  }
}

export const WhimsyChromiumPrompts = {
  VPN_PREF,

  get vpnChoice() {
    const value = Services.prefs.getStringPref(VPN_PREF, "ask");
    return VPN_CHOICES.includes(value) ? value : "ask";
  },

  // Whether the VPN covers this tab's network right now: it's on (or
  // connecting), the tab has no call exception, and its space is one the
  // VPN covers (no list means every space).
  vpnCoversTab(tab) {
    const { WhimsyVPN, WhimsyVPNScope } = lazy;
    try {
      if (!WhimsyVPN.canTurnOff()) {
        return false;
      }
      if (WhimsyVPN._paused?.has(tab.linkedBrowser)) {
        return false;
      }
      const ids = WhimsyVPNScope.ids;
      if (!ids) {
        return true;
      }
      return WhimsyVPNScope.selectedIds().includes(tab.userContextId || 0);
    } catch (e) {
      console.error("WhimsyChromiumPrompts: VPN state", e);
      return false;
    }
  },

  // ---- V1: the VPN ------------------------------------------------------------

  // Resolves "continue" (load in Chromium), "firefox" (open in Firefox
  // instead; the toast is already up), or "cancel" (the tab went away).
  // A held Chromium tab (state) hides its page while it asks.
  async vpnGate(tab, uri, { state = null } = {}) {
    if (!featureOn(VPN_FEATURE) || !isNetworkURI(uri) || !this.vpnCoversTab(tab)) {
      return "continue";
    }
    let choice = this.vpnChoice;
    if (choice == "ask") {
      choice = await this._askVPN(tab, uri, state);
      if (choice == "cancel") {
        return choice;
      }
      Services.prefs.setStringPref(VPN_PREF, choice);
    }
    if (choice == "firefox") {
      this.showVPNToast(tab.documentGlobal);
    }
    return choice;
  },

  showVPNToast(win) {
    try {
      win?.gZenUIManager?.toasts?.open("whimsy-chromium-vpn-toast", {
        key: "whimsy-chromium-vpn",
        closable: false,
      });
    } catch (e) {
      console.error("WhimsyChromiumPrompts: VPN toast", e);
    }
  },

  // The in-tab question (V1 A): where the page would be, so the reason is
  // right there.
  _askVPN(tab, uri, state) {
    const win = tab.documentGlobal;
    const stack = tab.linkedBrowser?.closest(".browserStack");
    if (!win || !stack) {
      return Promise.resolve("cancel");
    }
    const doc = win.document;
    const host = hostOf(uri);
    // A second load while this asks replaces it (the last one wins).
    tab._whimsyChromiumAsk?.("cancel");
    const release = this._hold(tab, state);
    return new Promise(resolve => {
      const make = (tag, className, l10nId, args) => {
        const node = doc.createElementNS(HTML_NS, tag);
        node.className = className;
        if (l10nId) {
          doc.l10n.setAttributes(node, l10nId, args);
        }
        return node;
      };
      const card = make("div", "whimsy-chromium-card whimsy-chromium-vpn");
      card.setAttribute("role", "dialog");
      card.setAttribute("aria-labelledby", "whimsy-chromium-vpn-title");
      card.setAttribute("aria-describedby", "whimsy-chromium-vpn-body");
      const box = make("div", "whimsy-chromium-card-box");
      const title = make("h4", "whimsy-chromium-card-title", "whimsy-chromium-vpn-title", { host });
      title.id = "whimsy-chromium-vpn-title";
      const body = make("p", "whimsy-chromium-card-body", "whimsy-chromium-vpn-body", { host });
      body.id = "whimsy-chromium-vpn-body";
      const buttons = make("div", "whimsy-chromium-card-buttons");
      const button = (id, l10nId, value, primary) => {
        const b = doc.createElementNS(HTML_NS, "moz-button");
        b.id = id;
        if (primary) {
          b.setAttribute("type", "primary");
        }
        doc.l10n.setAttributes(b, l10nId);
        b.addEventListener("click", () => finish(value));
        return b;
      };
      const proceed = button("whimsy-chromium-vpn-continue", "whimsy-chromium-vpn-continue", "continue", false);
      const firefox = button("whimsy-chromium-vpn-firefox", "whimsy-chromium-vpn-firefox", "firefox", true);
      buttons.append(proceed, firefox);
      const note = make("p", "whimsy-chromium-card-note", "whimsy-chromium-vpn-once");
      box.append(title, body, buttons, note);
      card.append(box);
      stack.append(card);
      if (tab.selected) {
        win.requestAnimationFrame(() => firefox.focus());
      }
      const onClose = () => finish("cancel");
      tab.addEventListener("TabClose", onClose, { once: true });
      // Esc counts as no answer, as closing the tab does: the next
      // Chromium load asks again.
      card.addEventListener("keydown", event => {
        if (event.key == "Escape") {
          event.preventDefault();
          event.stopPropagation();
          finish("cancel");
        }
      });
      let done = false;
      const finish = value => {
        if (done) {
          return;
        }
        done = true;
        tab.removeEventListener("TabClose", onClose);
        card.remove();
        if (tab._whimsyChromiumAsk == finish) {
          delete tab._whimsyChromiumAsk;
        }
        release(value);
        resolve(value);
      };
      tab._whimsyChromiumAsk = finish;
    });
  },

  // A Chromium tab that already shows a page keeps it hidden while it
  // asks: nothing of it shows over or through the question.
  _hold(tab, state) {
    const { WhimsyEngineTabs } = lazy;
    if (!state || state.geckoPage || !state.id) {
      return () => {};
    }
    const svc = WhimsyEngineTabs._svc(state);
    state.geckoPage = "held";
    try {
      svc.blur(state.id);
      svc.setVisible(state.id, false);
    } catch {}
    return value => {
      if (tab._whimsyEngineState != state || state.geckoPage != "held") {
        return;
      }
      state.geckoPage = null;
      // "firefox" ends the Chromium page; anything else shows it again.
      if (value != "firefox" && state.id) {
        try {
          svc.setVisible(state.id, tab.selected);
          if (tab.selected) {
            WhimsyEngineTabs.focusTab(tab);
          }
        } catch {}
      }
    };
  },

  // ---- V1: Chromium tabs that are already open ------------------------------

  // Whether CEF holds this tab's own navigations (a link, a form, or a
  // script) so they ask first.
  _gateOn(tab) {
    return featureOn(VPN_FEATURE) && this.vpnChoice != "continue" && this.vpnCoversTab(tab);
  },

  syncGate(tab, state) {
    if (!state?.id) {
      return;
    }
    try {
      lazy.WhimsyChromiumSpike.spike?.setNavigationGate(state.id, this._gateOn(tab));
    } catch (e) {
      console.error("WhimsyChromiumPrompts: navigation gate", e);
    }
  },

  *_chromiumTabs() {
    for (const win of Services.wm.getEnumerator("navigator:browser")) {
      for (const tab of win.gBrowser?.tabs ?? []) {
        const state = lazy.WhimsyEngineTabs.stateOf(tab);
        if (state?.engine == "chromium") {
          yield [tab, state];
        }
      }
    }
  },

  // WhimsyEngineTabs made (or brought back) the tab's CEF browser.
  onTabCreated(tab, state) {
    this.watch();
    state.vpnCovered = featureOn(VPN_FEATURE) && this.vpnCoversTab(tab);
    this.syncGate(tab, state);
  },

  _watching: false,

  // The VPN, its spaces, and the saved answer: each change reaches every
  // open Chromium tab.
  watch() {
    if (this._watching) {
      return;
    }
    this._watching = true;
    const update = () => {
      try {
        this._onCoverageChanged();
      } catch (e) {
        console.error("WhimsyChromiumPrompts: VPN coverage", e);
      }
    };
    const prefs = [
      VPN_PREF,
      VPN_FEATURE,
      "whimsy.feature.vpn",
      "browser.ipProtection.enabled",
      lazy.WhimsyVPNScope.PREF,
      lazy.WhimsyVPNScope.FEATURE,
    ];
    for (const pref of prefs) {
      Services.prefs.addObserver(pref, update);
    }
    for (const [target, name] of [
      [lazy.IPPProxyManager, "IPPProxyManager:StateChanged"],
      [lazy.IPProtectionService, "IPProtectionService:StateChanged"],
    ]) {
      try {
        target.addEventListener(name, update);
      } catch (e) {
        console.error("WhimsyChromiumPrompts: VPN events", e);
      }
    }
  },

  // Runs synchronously from the pref observer, so an answer of "continue"
  // turns the gates off before the load it allowed reaches CEF.
  _onCoverageChanged() {
    const choice = this.vpnChoice;
    if (choice != "ask") {
      // The same saved answer: every open question takes it.
      for (const win of Services.wm.getEnumerator("navigator:browser")) {
        for (const tab of win.gBrowser?.tabs ?? []) {
          tab._whimsyChromiumAsk?.(choice);
        }
      }
    }
    for (const [tab, state] of this._chromiumTabs()) {
      this.syncGate(tab, state);
      if (!state.id) {
        // Discarded: it asks when it comes back.
        continue;
      }
      const covered = featureOn(VPN_FEATURE) && this.vpnCoversTab(tab);
      const was = state.vpnCovered;
      state.vpnCovered = covered;
      if (covered && !was && choice != "continue") {
        this._recheck(tab, state);
      }
    }
  },

  // The VPN started covering a tab that already shows a page: it asks (or
  // follows the saved answer) as a new load would. No answer brings the
  // page back.
  async _recheck(tab, state) {
    if (tab._whimsyChromiumAsk) {
      return;
    }
    let uri = null;
    try {
      uri = Services.io.newURI(state.url);
    } catch {
      return;
    }
    const vpn = await this.vpnGate(tab, uri, { state });
    if (vpn == "firefox" && tab.isConnected && lazy.WhimsyEngineTabs.stateOf(tab) == state) {
      await lazy.WhimsyChromiumSpike.switchTab(tab, "firefox", { url: state.url });
    }
  },

  // CEF held a navigation the page made itself ("vpnnavigate").
  async onGatedNavigation(tab, state, info) {
    let uri = null;
    try {
      uri = Services.io.newURI(String(info?.url ?? ""));
    } catch {
      return;
    }
    if (!isNetworkURI(uri)) {
      return;
    }
    const vpn = await this.vpnGate(tab, uri, { state });
    const kind = String(info?.kind || "load");
    const token = Number(info?.token) || 0;
    const spike = lazy.WhimsyChromiumSpike.spike;
    // A held navigation only Chromium can let go on; any answer but
    // "continue" cancels it (a form submission held there is never sent).
    const drop = () => {
      if (token && state.id) {
        try {
          spike?.dropNavigation(state.id, token);
        } catch (e) {
          console.error("WhimsyChromiumPrompts: drop", e);
        }
      }
    };
    if (!tab.isConnected || lazy.WhimsyEngineTabs.stateOf(tab) != state) {
      drop();
      return;
    }
    if (vpn == "continue") {
      if (kind == "load") {
        // The gate is off by now (the answer is saved, or the VPN stopped
        // covering the tab), so this load goes straight to CEF.
        await lazy.WhimsyEngineTabs.loadURLInTab(tab, uri.spec, { waitForLoad: false });
        return;
      }
      if (kind == "stay") {
        // Not one Chromium can take again. The saved answer opens the gate;
        // the page stays where it is for the person to try again.
        return;
      }
      // A form submission goes on as the page sent it; a step back or
      // forward goes back or forward in the tab's history.
      lazy.WhimsyChromiumNotifications.seed(tab, uri);
      try {
        spike?.replayNavigation(state.id, token);
      } catch (e) {
        console.error("WhimsyChromiumPrompts: replay", e);
      }
      return;
    }
    drop();
    if (vpn == "firefox") {
      // Firefox sends a held form's body itself; one whose body couldn't be
      // copied (files), and a "stay" step, open the page the tab is on.
      const post = kind == "post" && typeof info?.body == "string";
      const here = kind == "stay" || (kind == "post" && !post);
      await lazy.WhimsyChromiumSpike.switchTab(tab, "firefox", {
        url: here ? state.url || uri.spec : uri.spec,
        postData: post ? this._postStream(info) : null,
      });
    }
  },

  // A held form submission's body for Firefox's load, with its type.
  _postStream(info) {
    try {
      const bytes = atob(String(info.body || ""));
      const data = Cc["@mozilla.org/io/string-input-stream;1"].createInstance(Ci.nsIStringInputStream);
      data.setByteStringData(bytes);
      const mime = Cc["@mozilla.org/network/mime-input-stream;1"].createInstance(Ci.nsIMIMEInputStream);
      if (info.contentType) {
        mime.addHeader("Content-Type", String(info.contentType));
      }
      mime.setData(data);
      return mime;
    } catch (e) {
      console.error("WhimsyChromiumPrompts: form body", e);
      return null;
    }
  },

  // WhimsyEngineTabs._resumeTab: true resumes the discarded tab now; false
  // means the tab asks first and resumes itself (or goes to Firefox).
  beforeResume(tab, state) {
    if (state.vpnResumeAllowed) {
      state.vpnResumeAllowed = false;
      return true;
    }
    let uri = null;
    try {
      uri = Services.io.newURI(state.url);
    } catch {
      return true;
    }
    if (!featureOn(VPN_FEATURE) || !isNetworkURI(uri) || !this.vpnCoversTab(tab)) {
      return true;
    }
    const choice = this.vpnChoice;
    if (choice == "continue") {
      return true;
    }
    if (choice == "ask" && tab._whimsyChromiumAsk) {
      // Already asking for this tab.
      return false;
    }
    this.vpnGate(tab, uri, { state }).then(
      async vpn => {
        if (!tab.isConnected || lazy.WhimsyEngineTabs.stateOf(tab) != state || state.id) {
          return;
        }
        if (vpn == "continue") {
          state.vpnResumeAllowed = true;
          lazy.WhimsyChromiumNotifications.seed(tab, uri);
          lazy.WhimsyEngineTabs._resumeTab(tab);
          state.vpnResumeAllowed = false;
        } else if (vpn == "firefox") {
          // SessionStore first restores the discarded tab's parked page;
          // the Firefox load goes after it.
          await this._restored(tab);
          if (tab.isConnected && lazy.WhimsyEngineTabs.stateOf(tab) == state && !state.id) {
            await lazy.WhimsyChromiumSpike.switchTab(tab, "firefox", { url: state.url });
          }
        }
      },
      e => console.error("WhimsyChromiumPrompts: resume", e)
    );
    return false;
  },

  _restored(tab) {
    return new Promise(resolve => {
      let timer = null;
      const done = () => {
        tab.removeEventListener("SSTabRestored", done);
        lazy.clearTimeout(timer);
        // After the rest of this tab's selection.
        lazy.setTimeout(resolve, 0);
      };
      if (!tab.hasAttribute("pending")) {
        done();
        return;
      }
      tab.addEventListener("SSTabRestored", done);
      timer = lazy.setTimeout(done, 3000);
    });
  },

  // ---- the engine download ----------------------------------------------------

  // True once Chromium can start: it's downloaded and checked, and the
  // keychain item is shared (so CEF never makes a second one). W33: a
  // damaged engine is replaced by the same download (install() replaces an
  // engine whose files fail their check).
  async ensureEngine(tab, { notifyStartFailure = true } = {}) {
    const engine = lazy.WhimsyChromiumEngine;
    let result = await engine.ensureReady();
    if (!this._canStart(notifyStartFailure ? tab : null)) {
      return false;
    }
    if (result.ok) {
      return true;
    }
    if (result.reason != "not-installed" && result.reason != "damaged") {
      console.error(`WhimsyChromiumPrompts: Chromium can't start (${result.reason})`, result.error ?? "");
      return false;
    }
    if (result.reason == "damaged") {
      console.error("WhimsyChromiumPrompts: the installed Chromium engine is damaged", result.error ?? "");
    }
    if (!(await this._confirm(tab, "whimsy-chromium-download-body", "whimsy-chromium-download-confirm", "whimsy-chromium-download-cancel"))) {
      return false;
    }
    for (;;) {
      let installed = false;
      try {
        installed = (await this._download(tab))?.installed;
      } catch (e) {
        console.error("WhimsyChromiumPrompts: the download failed", e);
      }
      if (!tab.isConnected) {
        return false;
      }
      if (installed) {
        result = await engine.ensureReady();
        if (!this._canStart(notifyStartFailure ? tab : null)) {
          return false;
        }
        if (result.ok) {
          return true;
        }
      }
      if (!(await this._confirm(tab, "whimsy-chromium-download-failed", "whimsy-chromium-download-retry", null))) {
        return false;
      }
    }
  },

  // W33: CEF can't load again in a process where its start failed (macOS
  // once refused the quarantined framework). ensureReady has verified the
  // engine and cleared its quarantine by now, so it starts on the next
  // launch; until then nothing switches and no site rule is added.
  // Pass the requesting tab only for a user's pick. Automatic site rules
  // and session restoration check silently, so startup never shows it.
  _canStart(tab = null) {
    let state = "";
    try {
      state = lazy.WhimsyChromiumSpike.spike?.state ?? "";
    } catch {}
    if (state == "failed") {
      console.error("WhimsyChromiumPrompts: Chromium failed to start in this session; it starts after a restart");
      tab?.documentGlobal?.gZenUIManager?.toasts?.open(
        "whimsy-chromium-start-failed-toast",
        { closable: false }
      );
      return false;
    }
    return true;
  },

  // Firefox's own tab-modal prompt, on the tab that's waiting.
  async _confirm(tab, bodyId, acceptId, cancelId) {
    const win = tab.documentGlobal;
    const browsingContext = tab.linkedBrowser?.browsingContext;
    if (!win || !browsingContext) {
      return false;
    }
    const ids = ["whimsy-chromium-download-title", bodyId, acceptId, cancelId].filter(Boolean);
    const [title, body, accept, cancel] = await win.document.l10n.formatValues(ids.map(id => ({ id })));
    const ps = Services.prompt;
    let flags = ps.BUTTON_POS_0 * ps.BUTTON_TITLE_IS_STRING + ps.BUTTON_POS_0_DEFAULT;
    if (cancelId) {
      flags += ps.BUTTON_POS_1 * ps.BUTTON_TITLE_IS_STRING;
    }
    try {
      const result = await ps.asyncConfirmEx(
        browsingContext,
        Ci.nsIPrompt.MODAL_TYPE_TAB,
        title,
        body,
        flags,
        accept,
        cancelId ? cancel : null,
        null,
        null,
        false
      );
      return result.get("buttonNumClicked") == 0;
    } catch (e) {
      console.error("WhimsyChromiumPrompts: prompt", e);
      return false;
    }
  },

  // The progress, in the tab itself (U20 A).
  async _download(tab) {
    const win = tab.documentGlobal;
    const doc = win.document;
    const stack = tab.linkedBrowser?.closest(".browserStack");
    const card = doc.createElementNS(HTML_NS, "div");
    card.className = "whimsy-chromium-card whimsy-chromium-progress";
    const box = doc.createElementNS(HTML_NS, "div");
    box.className = "whimsy-chromium-card-box";
    const label = doc.createElementNS(HTML_NS, "p");
    label.className = "whimsy-chromium-card-title";
    label.id = "whimsy-chromium-downloading";
    label.setAttribute("role", "status");
    doc.l10n.setAttributes(label, "whimsy-chromium-downloading", { percent: 0 });
    const bar = doc.createElementNS(HTML_NS, "progress");
    bar.className = "whimsy-chromium-progress-bar";
    bar.max = 100;
    bar.value = 0;
    bar.setAttribute("aria-labelledby", label.id);
    box.append(label, bar);
    card.append(box);
    stack?.append(card);
    let shown = 0;
    const onClose = () => lazy.WhimsyChromiumEngine.cancelInstall();
    tab.addEventListener("TabClose", onClose, { once: true });
    try {
      return await lazy.WhimsyChromiumEngine.install({
        onProgress: (received, total) => {
          const percent = total > 0 ? Math.min(100, Math.floor((received / total) * 100)) : 0;
          if (percent != shown) {
            shown = percent;
            bar.value = percent;
            doc.l10n.setAttributes(label, "whimsy-chromium-downloading", { percent });
          }
        },
      });
    } finally {
      tab.removeEventListener("TabClose", onClose);
      card.remove();
    }
  },

  // ---- C2: media that can't play ------------------------------------------------

  // A video or audio on this page failed for its format: the tab switches
  // to Firefox, once per page, and once per site for the tab. Resolves
  // whether it switched.
  async onMediaError(tab, state, info) {
    if (!featureOn(MEDIA_FEATURE) || !tab || !state?.id) {
      return false;
    }
    if (tab._whimsyChromiumMediaSwitching || lazy.WhimsyEngineTabs.stateOf(tab) != state) {
      return false;
    }
    const epoch = typeof info?.e == "string" ? info.e : "";
    if (epoch) {
      // A report from a page that's already gone.
      let current = "";
      try {
        current = lazy.WhimsyChromiumSpike.service?.currentEpoch(state.id) ?? "";
      } catch {}
      if (current && current != epoch) {
        return false;
      }
    }
    if (state.mediaSwitchEpoch && state.mediaSwitchEpoch == (epoch || "-")) {
      return false;
    }
    const host = this._mediaHostOf(state.url);
    if (!host) {
      return false;
    }
    // You brought this site back to Chromium: it stays there.
    if (tab._whimsyChromiumMediaHosts?.has(host)) {
      return false;
    }
    state.mediaSwitchEpoch = epoch || "-";
    tab._whimsyChromiumMediaSwitching = true;
    let switched = false;
    try {
      const spike = lazy.WhimsyEngineTabs._adapterOf(state) ?? lazy.WhimsyChromiumSpike;
      switched = await spike.switchTab(tab, "firefox", { url: state.url });
    } catch (e) {
      console.error("WhimsyChromiumPrompts: media switch failed", e);
    } finally {
      tab._whimsyChromiumMediaSwitching = false;
    }
    if (!switched || lazy.WhimsyEngineTabs.stateOf(tab)) {
      return false;
    }
    this._rememberMediaHost(tab, host);
    const win = tab.documentGlobal;
    if (win && !win.closed) {
      win.gZenUIManager?.showToast(MEDIA_TOAST);
    }
    return true;
  },

  _mediaHostOf(spec) {
    try {
      const uri = Services.io.newURI(spec);
      if (uri.schemeIs("http") || uri.schemeIs("https")) {
        return (uri.asciiHost || "").toLowerCase();
      }
    } catch {}
    return "";
  },

  _rememberMediaHost(tab, host) {
    const hosts = tab._whimsyChromiumMediaHosts ?? new Set();
    hosts.delete(host);
    hosts.add(host);
    while (hosts.size > MEDIA_HOSTS_MAX) {
      hosts.delete(hosts.values().next().value);
    }
    tab._whimsyChromiumMediaHosts = hosts;
    try {
      lazy.WhimsyEngineTabs.saveEngineChoice(tab);
    } catch {}
  },

  // What SessionStore keeps of the sites the tab switched for.
  mediaSessionChoice(tab) {
    const hosts = tab?._whimsyChromiumMediaHosts;
    return hosts?.size ? { mediaFirefox: [...hosts] } : null;
  },

  restoreMediaSessionChoice(tab, choice) {
    const hosts = Array.isArray(choice?.mediaFirefox)
      ? choice.mediaFirefox.filter(h => typeof h == "string" && h && h.length <= 253).slice(-MEDIA_HOSTS_MAX)
      : [];
    tab._whimsyChromiumMediaHosts = hosts.length ? new Set(hosts) : null;
  },
};
