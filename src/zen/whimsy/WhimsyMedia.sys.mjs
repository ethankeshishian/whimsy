/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Media: how tabs play sound.
//
// Mute background tabs (Vivaldi's Settings → Tabs → Tab Muting): a stray
// autoplay video in a background tab never talks over the tab you're
// looking at. whimsy.media.background-mute picks the mode:
// - "prioritize" (default): background tabs are muted only while the
//   current tab plays sound, and come back when it stops or you leave it.
// - "background": only the current tab ever plays sound.
// - "off": every tab plays, as in Firefox.
// Whimsy mutes with its own mute reason, so a mute (or unmute) you set by
// hand is never undone. Tabs in the current split view and tabs showing
// their video in picture-in-picture keep playing.

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  PrivateBrowsingUtils: "resource://gre/modules/PrivateBrowsingUtils.sys.mjs",
  WhimsyCommands: "resource:///modules/whimsy/WhimsyCommands.sys.mjs",
  PictureInPicture: "moz-src:///toolkit/components/pictureinpicture/PictureInPicture.sys.mjs",
  SessionStore: "moz-src:///browser/components/sessionstore/SessionStore.sys.mjs",
  // wave3/speed: the speed each site plays at.
  WhimsyVideoSpeed: "resource:///modules/whimsy/WhimsyVideoSpeed.sys.mjs",
  WhimsySurface: "resource:///modules/whimsy/WhimsySurface.sys.mjs",
  WhimsyPanels: "resource:///modules/whimsy/WhimsyPanels.sys.mjs",
  WhimsyTabEvents: "resource:///modules/whimsy/WhimsyTabEvents.sys.mjs",
});

const MUTE_FEATURE_PREF = "whimsy.feature.background-mute";
const MUTE_PREF = "whimsy.media.background-mute";
const MUTE_REASON = "whimsy-background";
// A tab you unmuted by hand while Whimsy had it muted stays audible until
// you next select it.
const USER_UNMUTED = Symbol("whimsyUserUnmuted");

// Remember muted sites (Chrome's tab menu "Mute site"): the tab context
// menu's "Mute Site" mutes the site's open tabs, and every tab that goes
// to that site later opens muted, until "Unmute Site". People use it for
// news and shopping sites with autoplay video ads. The choice is a
// permission on the site (its base domain, all spaces and containers;
// private windows keep their own, forgotten when they close).
const SITE_FEATURE_PREF = "whimsy.feature.mute-site";
const AUDIO_ICON_PREF = "whimsy.feature.arc-audio-icon";
const SITE_PERMISSION = "whimsy-muted";
const SITE_REASON = "whimsy-site";
const SITE_MENU_ID = "context_whimsyMuteSite";

// Per-tab volume (the Volume Master extension, Opera GX's per-tab limiter):
// right-click a tab's speaker, or run "Tab Volume…" from the command bar,
// and drag the slider. Gecko has no per-tab volume, so WhimsyPageChild scales every
// audio and video element in the tab (each keeps the volume the page set).
// The level survives reloads and restarts (session store). Web Audio
// isn't reached, and there's no boost above 100%.
const VOLUME_FEATURE_PREF = "whimsy.feature.tab-volume";
const VOLUME_KEY = "whimsy-volume";
const VOLUME_PANEL_ID = "whimsy-volume-panel";

// W29 tab equalizer: under the volume slider, a preset menu and 8 bands
// (+-12 dB). Gecko filters each media element's own output (WhimsyEqualizer,
// in AudioSink and the captured-stream path), so cross-origin video stays
// audible and a flat equalizer costs nothing. The owner picked "per site":
// the setting is a content pref on the site (its base domain, like Mute
// Site); private windows keep theirs in memory. Whether the bands are open
// is one global pref. Protected media that plays outside Gecko, and media
// streams, can't be filtered: the panel says so.
const EQ_FEATURE_PREF = "whimsy.feature.tab-eq";
const EQ_CONTENT_PREF = "whimsy.equalizer";
const EQ_OPEN_PREF = "whimsy.media.eq-bands-open";
const EQ_BANDS = ["60", "150", "400", "1k", "2.4k", "6k", "10k", "15k"];
const EQ_FLAT = [0, 0, 0, 0, 0, 0, 0, 0];
const EQ_PRESETS = {
  flat: EQ_FLAT,
  voice: [-6, -3, 0, 3, 5, 4, 1, -2],
  "bass-boost": [7, 5, 2, 0, 0, 0, 0, 0],
  "treble-boost": [0, 0, 0, 0, 2, 4, 6, 7],
  loudness: [6, 3, 0, -1, 0, 1, 4, 5],
};
const eqGainsValid = gains => Array.isArray(gains) && gains.length == 8 && gains.every(db => Number.isFinite(db));
const eqClamp = gains => gains.map(db => Math.max(-12, Math.min(12, Math.round(db))));
const cps2 = () => Cc["@mozilla.org/content-pref/service;1"].getService(Ci.nsIContentPrefService2);

// PiP snaps back (Arc): going back to a tab whose video is in a
// picture-in-picture window puts the video back in the page, whether the
// player opened by itself (automatic PiP, which Firefox already closes) or
// by hand. whimsy.media.pip-snap-back (Settings → Tab Management).
// Automatic PiP itself is Firefox's, now on by default; its checkbox is in
// Firefox's Media settings.
const PIP_FEATURE_PREF = "whimsy.feature.pip-snap-back";
const PIP_PREF = "whimsy.media.pip-snap-back";

// Playback speed (the Video Speed Controller extension): Cmd+Opt+. speeds
// up the video the page is about by 0.25×, Cmd+Opt+, slows it, Cmd+Opt+0
// goes back to your default speed, with a toast saying the speed. Also in the command bar.
// Firefox's own speed control in the picture-in-picture player is turned
// on (media.videocontrols.picture-in-picture.playback-speed.enabled).
const SPEED_FEATURE_PREF = "whimsy.feature.playback-speed";
const SPEED_STEP = 0.25;
// [command, key id, key, change, string] for each playback speed command.
const SPEED_COMMANDS = [
  ["cmd_whimsySpeedUp", "key_whimsySpeedUp", ".", { delta: SPEED_STEP }, "whimsy-action-speed-up"],
  ["cmd_whimsySlowDown", "key_whimsySlowDown", ",", { delta: -SPEED_STEP }, "whimsy-action-slow-down"],
  ["cmd_whimsySpeedReset", "key_whimsySpeedReset", "0", { reset: true }, "whimsy-action-speed-reset"],
];

// fixD: two tabs playing, and switching tabs left one of them audible.
// Firefox drops a tab's soundplaying flag 3 s after it goes quiet, and a
// muted tab counts as quiet; unmuted again within those 3 s, only
// soundplaying-scheduledremoval changes. So the tab you selected, which
// Whimsy had muted, didn't count as playing (no one was muted for it) and
// nothing checked again once it was audible: the other tab stayed on.
// Whimsy now remembers that a tab it muted was playing, re-checks on
// either attribute, and once more a moment after every switch.
const WAS_PLAYING = Symbol("whimsyMutedWhilePlaying");
const RECHECK_MS = 1000;

// fixD: automatic picture-in-picture (Arc pops a playing video out when you
// switch tabs or spaces). Firefox's own auto-PiP does this (on by default
// in Whimsy), deciding once the page reports it went hidden, after the
// switch, and never for a muted tab. Background muting muted the tab on
// the switch itself, so the video never popped out. A playing tab with a
// PiP-able video now gets a moment to pop out before Whimsy mutes it (a
// tab in PiP keeps its sound). Zen spaces switch by selecting a tab in the
// other space, so the same path covers them.
const AUTO_PIP_FEATURE_PREF = "whimsy.feature.pip-auto-before-mute";
const AUTO_PIP_PREF = "media.videocontrols.picture-in-picture.enable-when-switching-tabs.enabled";
const PIP_ENABLED_PREF = "media.videocontrols.picture-in-picture.enabled";
const PIP_GRACE = Symbol("whimsyPipGrace");
const PIP_GRACE_MS = 1000;

// fix7: automatic PiP still didn't happen on dev.413 (tabs and spaces).
// Firefox only pops a video out when the page reports it went hidden, and
// its page script listens for that only while a video is on screen (its
// hover-toggle tracking): scroll down to a video's comments, or switch
// before tracking starts (it waits for an idle moment), and nothing ever
// fires. Zen can also keep a tab you left rendered (space switches, split
// view), so the page never goes hidden. A moment after the switch, Whimsy
// now asks the page itself: when Firefox's path isn't going to fire, the
// page pops the video out (WhimsyPageChild.autoPip).
const AUTO_PIP_FALLBACK_MS = 400;

export const WhimsyMedia = {
  _autoPipSkipped: new WeakSet(),
  _autoPipTimers: new WeakMap(),

  // Firefox may consume its one-use close mark before TabSelect reaches us.
  // Its VideoTabHidden handler records that decision here for our fallback.
  recordAutoPipSkip(browser) {
    this._autoPipSkipped.add(browser);
    this.cancelAutoPip(browser);
  },

  cancelAutoPip(browser) {
    const pending = this._autoPipTimers.get(browser);
    if (pending) {
      pending.win.clearTimeout(pending.timer);
      this._autoPipTimers.delete(browser);
    }
  },

  // Firefox's mark is one-use; our suppression lasts until TabSelect returns
  // to this browser, including late hidden-page messages and queued opens.
  shouldSkipAutoPip(browser) {
    if (lazy.PictureInPicture.weakAutoPipBrowserClosedDeliberately?.has(browser)) {
      this.recordAutoPipSkip(browser);
    }
    return this._autoPipSkipped.has(browser);
  },

  get backgroundMuteMode() {
    if (!Services.prefs.getBoolPref(MUTE_FEATURE_PREF, true)) {
      return "off";
    }
    const mode = Services.prefs.getStringPref(MUTE_PREF, "prioritize");
    return ["prioritize", "background"].includes(mode) ? mode : "off";
  },

  initWindow(win) {
    this.initBackgroundMute(win);
    this.initMuteSite(win);
    this.initTabVolume(win);
    this.initPlaybackSpeed(win);
    this.initSpeakerNames(win);
    lazy.WhimsyTabEvents.on(win, {
      events: ["TabSelect"],
      handler: event => {
        try {
          this.snapBackPip(event.target);
        } catch (e) {
          console.error("Whimsy: PiP snap back", e);
        }
      },
    });
  },

  // --- Mute background tabs ---

  // wave5/audioicon: Arc's speaker is always on screen, so it needs a name
  // all the time ("Mute tab" / "Unmute tab"), not only in the hover
  // tooltip Firefox fills in.
  initSpeakerNames(win) {
    // W32 perf (F3): the two names are formatted once per window (again
    // after a language change), not on every sound change.
    const labels = new Map();
    const label = id => {
      let promise = labels.get(id);
      if (!promise) {
        promise = win.document.l10n.formatValue(id);
        labels.set(id, promise);
        promise.catch(() => labels.delete(id));
      }
      return promise;
    };
    const localesChanged = () => labels.clear();
    Services.obs.addObserver(localesChanged, "intl:app-locales-changed");
    win.addEventListener("unload", () => Services.obs.removeObserver(localesChanged, "intl:app-locales-changed"), {
      once: true,
    });
    const name = tab => {
      const button = tab.audioButton;
      if (!button || !Services.prefs.getBoolPref(AUDIO_ICON_PREF, true)) {
        return;
      }
      // On moz-button's inner <button>: setting the host's mapped aria-label
      // re-renders moz-button mid-update, which trips over moz-label's own
      // DOM changes (a lit "insertBefore of null" error). moz-button leaves
      // the inner attribute alone while its own ariaLabel stays unset.
      const inner = button.buttonEl;
      if (!inner) {
        return;
      }
      if (!tab.hasAttribute("soundplaying") && !tab.hasAttribute("muted")) {
        inner.removeAttribute("aria-label");
        return;
      }
      const id = tab.hasAttribute("muted") ? "whimsy-tab-audio-unmute" : "whimsy-tab-audio-mute";
      label(id)
        .then(text => text && inner.setAttribute("aria-label", text))
        .catch(e => console.error("Whimsy: speaker name", e));
    };
    lazy.WhimsyTabEvents.on(win, {
      events: ["TabAttrModified"],
      pref: AUDIO_ICON_PREF,
      handler: event => {
        if (event.detail?.changed?.some(attr => attr == "soundplaying" || attr == "muted")) {
          // After moz-button's own update for this change has rendered.
          const tab = event.target;
          Promise.resolve(tab.audioButton?.updateComplete)
            .then(() => name(tab))
            .catch(e => console.error("Whimsy: speaker name", e));
        }
      },
    });
  },

  initBackgroundMute(win) {
    const update = () => {
      try {
        this.applyBackgroundMute(win);
      } catch (e) {
        console.error("Whimsy: background mute", e);
      }
    };
    let recheck = null;
    lazy.WhimsyTabEvents.on(win, { events: ["TabSelect"], handler: event => {
      const browser = event.target.linkedBrowser;
      this.cancelAutoPip(browser);
      if (this._autoPipSkipped.has(browser)) {
        lazy.PictureInPicture.weakAutoPipBrowserClosedDeliberately?.delete(browser);
      }
      this._autoPipSkipped.delete(browser);
      try {
        this.giveAutoPipAMoment(win, event.detail?.previousTab, update);
        this.ensureAutoPip(win, event.detail?.previousTab);
      } catch (e) {
        console.error("Whimsy: auto PiP before mute", e);
      }
      update();
      win.clearTimeout(recheck);
      recheck = win.setTimeout(update, RECHECK_MS);
    } });
    lazy.WhimsyTabEvents.on(win, { events: ["TabAttrModified"], handler: event => {
      const changed = event.detail?.changed ?? [];
      if (changed.includes("muted") && !this._muting) {
        const tab = event.target;
        if (!tab.hasAttribute("muted") && tab[USER_UNMUTED] === false) {
          tab[USER_UNMUTED] = true;
        }
      }
      if (
        changed.includes("soundplaying") ||
        changed.includes("soundplaying-scheduledremoval") ||
        changed.includes("pictureinpicture")
      ) {
        update();
      }
    } });
    const observer = () => update();
    Services.prefs.addObserver(MUTE_PREF, observer);
    Services.prefs.addObserver(MUTE_FEATURE_PREF, observer);
    win.addEventListener(
      "unload",
      () => {
        Services.prefs.removeObserver(MUTE_PREF, observer);
        Services.prefs.removeObserver(MUTE_FEATURE_PREF, observer);
      },
      { once: true }
    );
  },

  isAutoMuted(tab) {
    return tab.hasAttribute("muted") && tab.muteReason == MUTE_REASON;
  },

  // A tab that keeps its sound whatever the mode: on screen in the current
  // split view, or playing in a picture-in-picture window.
  isExempt(tab, selected) {
    if (tab == selected || tab.pictureinpicture) {
      return true;
    }
    const group = selected.group;
    return !!group?.hasAttribute?.("split-view-group") && tab.group == group;
  },

  applyBackgroundMute(win) {
    const { gBrowser } = win;
    const selected = gBrowser.selectedTab;
    const mode = this.backgroundMuteMode;
    // The tab you're on is never one Whimsy keeps quiet.
    selected[USER_UNMUTED] = undefined;
    const quiet = new Set();
    if (mode == "background" || (mode == "prioritize" && this.playsSound(gBrowser, selected))) {
      for (const tab of gBrowser.tabs) {
        if (this.isExempt(tab, selected) || tab[USER_UNMUTED] || tab[PIP_GRACE]) {
          continue;
        }
        if (this.isAutoMuted(tab) || (tab.soundPlaying && !tab.hasAttribute("muted"))) {
          quiet.add(tab);
        }
      }
    }
    for (const tab of gBrowser.tabs) {
      const auto = this.isAutoMuted(tab);
      if (quiet.has(tab) && !auto) {
        this.setMuted(tab, true);
      } else if (!quiet.has(tab) && auto) {
        this.setMuted(tab, false);
      }
    }
  },

  // The current tab, or a tab beside it in split view, is making sound, or
  // was when Whimsy muted it (it's about to be unmuted).
  playsSound(gBrowser, selected) {
    return gBrowser.tabs.some(
      tab =>
        this.isExempt(tab, selected) &&
        !tab.pictureinpicture &&
        ((tab.soundPlaying && !tab.hasAttribute("muted")) ||
          (this.isAutoMuted(tab) && (tab.soundPlaying || tab[WAS_PLAYING])))
    );
  },

  // A tab you just left that Firefox may pop into picture-in-picture: auto
  // PiP is on, the tab plays sound unmuted, and its page has a PiP-able
  // video. It isn't muted for PIP_GRACE_MS, then it's checked again.
  giveAutoPipAMoment(win, tab, update) {
    if (!this.autoPipCandidate(tab)) {
      return;
    }
    tab[PIP_GRACE] = true;
    win.setTimeout(() => {
      delete tab[PIP_GRACE];
      update();
    }, PIP_GRACE_MS);
  },

  // A switch is complete once its grace period has ended and muting has
  // been reevaluated. Callers must keep the originating browser alive until then.
  isAutoPipPending(tab) {
    return !!tab?.[PIP_GRACE];
  },

  autoPipCandidate(tab) {
    if (
      !tab ||
      tab.closing ||
      tab.selected ||
      !Services.prefs.getBoolPref(AUTO_PIP_FEATURE_PREF, true) ||
      !Services.prefs.getBoolPref(PIP_ENABLED_PREF, false) ||
      !Services.prefs.getBoolPref(AUTO_PIP_PREF, false) ||
      !tab.soundPlaying ||
      tab.hasAttribute("muted") ||
      tab.pictureinpicture
    ) {
      return false;
    }
    const browser = tab.linkedBrowser;
    if (!browser?.browsingContext) {
      return false;
    }
    return lazy.PictureInPicture.getEligiblePipVideoCount(browser).totalPipCount > 0;
  },

  // fix7: makes sure a playing video in the tab you left pops out, when
  // Firefox's own auto-PiP can't see the switch (see AUTO_PIP_FALLBACK_MS).
  // Closing the player by hand still skips the next automatic one.
  ensureAutoPip(win, tab) {
    if (!this.autoPipCandidate(tab)) {
      return false;
    }
    const PiP = lazy.PictureInPicture;
    const browser = tab.linkedBrowser;
    this.cancelAutoPip(browser);
    // Cover both event orders: our TabSelect before Firefox's hidden-page
    // message, or Firefox consuming the mark before our TabSelect.
    const skip = !!PiP.weakAutoPipBrowserClosedDeliberately?.has(browser);
    if (skip) {
      this.recordAutoPipSkip(browser);
    }
    const timer = win.setTimeout(() => {
      this._autoPipTimers.delete(browser);
      try {
        if (this.shouldSkipAutoPip(browser)) {
          PiP.weakAutoPipBrowserClosedDeliberately?.delete(browser);
          return;
        }
        this.requestAutoPip(tab);
      } catch (e) {
        console.error("Whimsy: auto PiP fallback", e);
      }
    }, AUTO_PIP_FALLBACK_MS);
    this._autoPipTimers.set(browser, { win, timer });
    return true;
  },

  // Asks each frame with a PiP-able video to pop it out; the page skips it
  // when Firefox's own auto-PiP has it (or the video is already out).
  requestAutoPip(tab) {
    if (!this.autoPipCandidate(tab) || this.shouldSkipAutoPip(tab.linkedBrowser) || this.hasPlayer(tab.linkedBrowser)) {
      return 0;
    }
    let asked = 0;
    for (const { windowGlobal, pipCount } of lazy.PictureInPicture.windowGlobalPipCountGenerator(tab.linkedBrowser)) {
      if (pipCount > 0) {
        windowGlobal.getActor("WhimsyPage").sendAsyncMessage("Whimsy:AutoPip");
        asked++;
      }
    }
    return asked;
  },

  hasPlayer(browser) {
    const PiP = lazy.PictureInPicture;
    return [...Services.wm.getEnumerator("Toolkit:PictureInPicture")].some(
      w => !w.closed && PiP.weakWinToBrowser?.get(w) === browser
    );
  },

  setMuted(tab, muted) {
    if (tab.hasAttribute("muted") == muted) {
      return;
    }
    this._muting = true;
    try {
      const playing = tab.soundPlaying;
      tab.toggleMuteAudio(muted ? MUTE_REASON : null);
      tab[USER_UNMUTED] = muted ? false : undefined;
      tab[WAS_PLAYING] = muted ? playing : undefined;
    } finally {
      this._muting = false;
    }
  },

  // --- Remember muted sites ---

  get muteSiteEnabled() {
    return Services.prefs.getBoolPref(SITE_FEATURE_PREF, true);
  },

  // The site's key: its base domain over https (so http, https and every
  // subdomain share one choice), or its host when it has no base domain.
  sitePrincipal(uri, privateBrowsing) {
    if (!uri || !["http", "https"].includes(uri.scheme) || !uri.host) {
      return null;
    }
    let site = uri.host;
    try {
      site = Services.eTLD.getBaseDomain(uri);
    } catch (e) {
      // IP addresses, localhost: the host is the site.
    }
    const origin = Services.io.newURI(`https://${site}`);
    return Services.scriptSecurityManager.createContentPrincipal(origin, {
      privateBrowsingId: privateBrowsing ? 1 : 0,
    });
  },

  siteFor(browser) {
    const uri = browser?.currentURI;
    const win = browser?.ownerDocument?.defaultView;
    const principal = this.sitePrincipal(uri, win && lazy.PrivateBrowsingUtils.isWindowPrivate(win));
    return principal ? { principal, host: principal.host } : null;
  },

  isSiteMuted(principal) {
    return (
      !!principal &&
      Services.perms.testExactPermissionFromPrincipal(principal, SITE_PERMISSION) == Services.perms.ALLOW_ACTION
    );
  },

  initMuteSite(win) {
    // wave5: the tab menu's "Mute Site" as a command for the current tab.
    const siteMuted = w => {
      const site = this.siteFor(w.gBrowser.selectedBrowser);
      return site ? this.isSiteMuted(site.principal) : null;
    };
    lazy.WhimsyCommands.register(win, {
      id: "cmd_whimsyMuteSite",
      l10nId: "whimsy-action-mute-site-toggle",
      run: w => this.muteSiteEnabled && this.toggleSiteMute(w, w.gBrowser.selectedTab),
      icon: "chrome://browser/skin/zen-icons/media-mute.svg",
      variants: [
        { l10nId: "whimsy-action-mute-site", isAvailable: w => this.muteSiteEnabled && siteMuted(w) === false },
        { l10nId: "whimsy-action-unmute-site", isAvailable: w => this.muteSiteEnabled && siteMuted(w) === true },
      ],
    });
    const { document } = win;
    lazy.WhimsyTabEvents.on(win, {
      events: ["LocationChange"],
      topLevel: true,
      newDocument: true,
      pref: SITE_FEATURE_PREF,
      handler: info => {
        const tab = info.tab;
        if (tab) {
          this.applySiteMute(tab);
        }
      },
    });
    const menu = document.getElementById("tabContextMenu");
    menu?.addEventListener("popupshowing", event => {
      if (event.target == menu) {
        this.updateMuteSiteMenu(win);
      }
    });
  },

  // Mute a tab on a muted site; unmute one Whimsy muted for a site it left.
  applySiteMute(tab) {
    if (!this.muteSiteEnabled) {
      return;
    }
    const site = this.siteFor(tab.linkedBrowser);
    const muted = this.isSiteMuted(site?.principal);
    if (muted && !tab.hasAttribute("muted")) {
      tab.toggleMuteAudio(SITE_REASON);
    } else if (!muted && tab.hasAttribute("muted") && tab.muteReason == SITE_REASON) {
      tab.toggleMuteAudio();
    }
  },

  updateMuteSiteMenu(win) {
    const { document } = win;
    let item = document.getElementById(SITE_MENU_ID);
    const tab = win.TabContextMenu?.contextTab;
    const site = this.muteSiteEnabled && tab && !tab.multiselected ? this.siteFor(tab.linkedBrowser) : null;
    if (!site) {
      if (item) {
        item.hidden = true;
      }
      return;
    }
    if (!item) {
      item = document.createXULElement("menuitem");
      item.id = SITE_MENU_ID;
      item.addEventListener("command", () => {
        const contextTab = win.TabContextMenu?.contextTab;
        if (contextTab) {
          this.toggleSiteMute(win, contextTab);
        }
      });
      const anchor =
        document.getElementById("context_toggleMuteSelectedTabs") || document.getElementById("context_toggleMuteTab");
      anchor ? anchor.after(item) : document.getElementById("tabContextMenu").appendChild(item);
    }
    item.hidden = false;
    document.l10n.setAttributes(
      item,
      this.isSiteMuted(site.principal) ? "tab-context-whimsy-unmute-site" : "tab-context-whimsy-mute-site",
      { site: site.host }
    );
  },

  // Returns whether the site is now muted.
  toggleSiteMute(win, tab) {
    const site = this.siteFor(tab.linkedBrowser);
    if (!site) {
      return false;
    }
    const mute = !this.isSiteMuted(site.principal);
    if (mute) {
      const expire = site.principal.privateBrowsingId
        ? Services.perms.EXPIRE_SESSION
        : Services.perms.EXPIRE_NEVER;
      Services.perms.addFromPrincipal(site.principal, SITE_PERMISSION, Services.perms.ALLOW_ACTION, expire);
    } else {
      Services.perms.removeFromPrincipal(site.principal, SITE_PERMISSION);
    }
    // Every open tab on the site, in every window of the same kind.
    for (const other of Services.wm.getEnumerator("navigator:browser")) {
      for (const t of other.gBrowser?.tabs ?? []) {
        if (this.siteFor(t.linkedBrowser)?.principal.equals(site.principal)) {
          if (!mute && t == tab && t.hasAttribute("muted")) {
            t.toggleMuteAudio();
          } else {
            this.applySiteMute(t);
          }
        }
      }
    }
    win.gZenUIManager?.showToast?.(mute ? "whimsy-mute-site-toast" : "whimsy-unmute-site-toast", {
      l10nArgs: { site: site.host },
    });
    return mute;
  },

  // --- Per-tab volume ---

  get tabVolumeEnabled() {
    return Services.prefs.getBoolPref(VOLUME_FEATURE_PREF, true);
  },

  // The tab's level, 0 to 1 (1 = as the page sets it).
  volumeFor(tab) {
    if (!tab || !this.tabVolumeEnabled) {
      return 1;
    }
    if (tab.whimsyVolume === undefined) {
      const saved = parseFloat(lazy.SessionStore.getCustomTabValue(tab, VOLUME_KEY));
      tab.whimsyVolume = Number.isFinite(saved) ? Math.min(1, Math.max(0, saved)) : 1;
    }
    return tab.whimsyVolume;
  },

  setTabVolume(tab, level) {
    if (!tab || !Number.isFinite(level)) {
      return;
    }
    level = Math.round(Math.min(1, Math.max(0, level)) * 100) / 100;
    tab.whimsyVolume = level;
    try {
      if (level == 1) {
        lazy.SessionStore.deleteCustomTabValue(tab, VOLUME_KEY);
      } else {
        lazy.SessionStore.setCustomTabValue(tab, VOLUME_KEY, String(level));
      }
    } catch (e) {
      // A tab the session store doesn't know yet (closing, or brand new).
    }
    this.sendToFrames(tab.linkedBrowser, "Whimsy:SetVolume", { level: this.volumeFor(tab) });
  },

  sendToFrames(browser, name, data) {
    const contexts = browser?.browsingContext?.getAllBrowsingContextsInSubtree() ?? [];
    for (const context of contexts) {
      try {
        context.currentWindowGlobal?.getActor("WhimsyPage").sendAsyncMessage(name, data);
      } catch (e) {
        // A frame that is going away, or one actors can't run in.
      }
    }
  },

  canAdjustVolume(tab) {
    return (
      this.tabVolumeEnabled &&
      !!tab?.linkedPanel &&
      (tab.soundPlaying || tab.hasAttribute("muted") || this.volumeFor(tab) < 1)
    );
  },

  initTabVolume(win) {
    const { document, gBrowser } = win;
    // wave5: "Tab Volume…" as a command for the current tab.
    lazy.WhimsyCommands.register(win, {
      id: "cmd_whimsyTabVolume",
      l10nId: "whimsy-action-tab-volume",
      run: w => this.canAdjustVolume(w.gBrowser.selectedTab) && this.openVolumePanel(w, w.gBrowser.selectedTab),
      icon: "chrome://browser/skin/zen-icons/media-unmute.svg",
      isAvailable: w => this.canAdjustVolume(w.gBrowser.selectedTab),
    });
    const update = () => {
      for (const tab of gBrowser.tabs) {
        this.sendToFrames(tab.linkedBrowser, "Whimsy:SetVolume", { level: this.volumeFor(tab) });
      }
      if (!this.tabVolumeEnabled) {
        document.getElementById(VOLUME_PANEL_ID)?.hidePopup();
      }
    };
    Services.prefs.addObserver(VOLUME_FEATURE_PREF, update);
    win.addEventListener("unload", () => Services.prefs.removeObserver(VOLUME_FEATURE_PREF, update), { once: true });
    // W29: the equalizer switch takes effect in open tabs at once.
    const updateEq = () => {
      for (const tab of gBrowser.tabs) {
        const browser = tab.linkedBrowser;
        this.eqGainsFor(browser).then(gains => this.sendToFrames(browser, "Whimsy:SetEq", { gains }));
      }
      document.getElementById(VOLUME_PANEL_ID)?.whimsyUpdateEq?.();
    };
    Services.prefs.addObserver(EQ_FEATURE_PREF, updateEq);
    win.addEventListener("unload", () => Services.prefs.removeObserver(EQ_FEATURE_PREF, updateEq), { once: true });
    this.initEqTooltip(win);
    // wave7/menus: the tab menu has no "Volume…" row (no duplicate
    // controls): right-clicking a tab's speaker opens the slider instead
    // of the menu, and the command bar's "Tab Volume" (assignable in
    // about:keyboard) opens it from the keyboard.
    gBrowser.tabContainer.addEventListener(
      "contextmenu",
      event => {
        const speaker = event.target.closest?.(".tab-audio-button, .tab-icon-overlay");
        const tab = speaker?.closest("tab");
        if (!tab || !this.canAdjustVolume(tab)) {
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        this.openVolumePanel(win, tab, speaker);
      },
      true
    );
  },

  // --- W29 tab equalizer ---

  get tabEqEnabled() {
    return Services.prefs.getBoolPref(EQ_FEATURE_PREF, true);
  },

  // The browser's site for the equalizer: { key, spec, loadContext }, or
  // null where there's no site (about: pages, files).
  eqSite(browser) {
    const site = this.siteFor(browser);
    if (!site) {
      return null;
    }
    const isPrivate = site.principal.privateBrowsingId > 0;
    return {
      key: `${isPrivate ? "p" : "n"}:${site.host}`,
      spec: `https://${site.host}/`,
      loadContext: isPrivate ? Cu.createPrivateLoadContext() : Cu.createLoadContext(),
    };
  },

  get eqCache() {
    if (!this._eqCache) {
      this._eqCache = new Map();
      this._eqLoads = new Map();
      // Private sites' settings go with the last private window.
      const forgetPrivate = () => {
        for (const key of [...this._eqCache.keys()]) {
          if (key.startsWith("p:")) {
            this._eqCache.delete(key);
          }
        }
      };
      Services.obs.addObserver(forgetPrivate, "last-pb-context-exited");
    }
    return this._eqCache;
  },

  // The site's setting right now: { preset, gains }. Flat until it has
  // loaded (eqLoad).
  eqFor(browser) {
    const site = this.eqSite(browser);
    return (site && this.eqCache.get(site.key)) ?? { preset: "flat", gains: EQ_FLAT };
  },

  eqLoad(browser) {
    const site = this.eqSite(browser);
    if (!site) {
      return Promise.resolve({ preset: "flat", gains: EQ_FLAT });
    }
    const cached = this.eqCache.get(site.key);
    if (cached) {
      return Promise.resolve(cached);
    }
    let load = this._eqLoads.get(site.key);
    if (!load) {
      load = new Promise(resolve => {
        let saved = null;
        cps2().getByDomainAndName(site.spec, EQ_CONTENT_PREF, site.loadContext, {
          handleResult(pref) {
            try {
              saved = JSON.parse(pref.value);
            } catch (e) {
              // Not ours, or damaged: flat.
            }
          },
          handleCompletion: () => resolve(saved),
          handleError: () => resolve(null),
        });
      }).then(saved => {
        this._eqLoads.delete(site.key);
        let setting = { preset: "flat", gains: EQ_FLAT };
        if (saved?.preset == "custom" && eqGainsValid(saved.gains)) {
          setting = { preset: "custom", gains: eqClamp(saved.gains) };
        } else if (Object.hasOwn(EQ_PRESETS, saved?.preset ?? "")) {
          setting = { preset: saved.preset, gains: EQ_PRESETS[saved.preset] };
        }
        // A change made while it loaded is newer.
        if (!this.eqCache.has(site.key)) {
          this.eqCache.set(site.key, setting);
        }
        return this.eqCache.get(site.key);
      });
      this._eqLoads.set(site.key, load);
    }
    return load;
  },

  // For the page: the gains its media should play with ([] = flat).
  async eqGainsFor(browser) {
    if (!browser || !this.tabEqEnabled) {
      return [];
    }
    return (await this.eqLoad(browser)).gains;
  },

  // Sets the site's equalizer: a preset, or "custom" with its gains. Saves
  // it, and every tab on the site hears it at once.
  setSiteEq(browser, preset, gains = null) {
    const site = this.eqSite(browser);
    if (!site) {
      return Promise.resolve();
    }
    if (preset == "custom") {
      gains = eqGainsValid(gains) ? eqClamp(gains) : EQ_FLAT;
    } else {
      preset = Object.hasOwn(EQ_PRESETS, preset) ? preset : "flat";
      gains = EQ_PRESETS[preset];
    }
    const flat = gains.every(db => db == 0);
    if (flat) {
      preset = "flat";
    }
    this.eqCache.set(site.key, { preset, gains });
    for (const win of Services.wm.getEnumerator("navigator:browser")) {
      for (const tab of win.gBrowser?.tabs ?? []) {
        if (this.eqSite(tab.linkedBrowser)?.key == site.key) {
          this.sendToFrames(tab.linkedBrowser, "Whimsy:SetEq", { gains: this.tabEqEnabled ? gains : [] });
        }
      }
    }
    return new Promise(resolve => {
      const callback = { handleCompletion: () => resolve(), handleError: () => resolve() };
      if (flat) {
        cps2().removeByDomainAndName(site.spec, EQ_CONTENT_PREF, site.loadContext, callback);
      } else {
        const value = JSON.stringify(preset == "custom" ? { preset, gains } : { preset });
        cps2().set(site.spec, EQ_CONTENT_PREF, value, site.loadContext, callback);
      }
    });
  },

  // Whether every frame of the tab that has media can't be filtered.
  async eqUnsupported(tab) {
    const contexts = tab?.linkedBrowser?.browsingContext?.getAllBrowsingContextsInSubtree() ?? [];
    const infos = await Promise.all(
      contexts.map(context => {
        try {
          return context.currentWindowGlobal?.getActor("WhimsyPage").sendQuery("Whimsy:EqInfo").catch(() => null);
        } catch (e) {
          return null;
        }
      })
    );
    let total = 0;
    let unsupported = 0;
    for (const info of infos) {
      total += info?.total ?? 0;
      unsupported += info?.unsupported ?? 0;
    }
    return total > 0 && unsupported == total;
  },

  // The speaker's tooltip adds the preset while the site's equalizer is on
  // ("Mute tab (⌘M) · Equalizer: Voice"). Firefox fills the tooltip in
  // gBrowser.createTooltip; this swaps its message for one that quotes it.
  initEqTooltip(win) {
    const gBrowser = win.gBrowser;
    if (!gBrowser?.createTooltip || gBrowser._whimsyEqTooltip) {
      return;
    }
    gBrowser._whimsyEqTooltip = true;
    const original = gBrowser.createTooltip;
    const actions = {
      "tabbrowser-mute-tab-audio-tooltip": "mute",
      "tabbrowser-unmute-tab-audio-tooltip": "unmute",
      "tabbrowser-mute-tab-audio-background-tooltip": "mute-background",
      "tabbrowser-unmute-tab-audio-background-tooltip": "unmute-background",
    };
    const media = this;
    gBrowser.createTooltip = function (event) {
      const result = original.call(this, event);
      try {
        const tooltip = event.target;
        const tab = tooltip.triggerNode?.closest?.("tab") ?? tooltip.triggerNode?.getRootNode?.()?.host?.closest?.("tab");
        const { id, args } = win.document.l10n.getAttributes(tooltip);
        if (tab && actions[id] && media.tabEqEnabled) {
          const { preset } = media.eqFor(tab.linkedBrowser);
          if (preset != "flat") {
            win.document.l10n.setAttributes(tooltip, "whimsy-eq-speaker-tooltip", { ...args, action: actions[id], preset });
          }
        }
      } catch (e) {
        console.error("Whimsy: equalizer tooltip", e);
      }
      return result;
    };
  },

  // The Equalizer rows of the volume panel.
  eqRows(win, panel) {
    const { document } = win;
    const XHTML = "http://www.w3.org/1999/xhtml";
    const box = document.createXULElement("vbox");
    box.className = "whimsy-eq";
    const head = document.createXULElement("hbox");
    head.className = "whimsy-eq-head";
    head.setAttribute("align", "center");
    const label = document.createElementNS(XHTML, "span");
    label.className = "whimsy-eq-label";
    label.id = "whimsy-eq-label";
    document.l10n.setAttributes(label, "whimsy-eq-label");
    const options = Object.keys(EQ_PRESETS).map(value => ({ value, l10nId: `whimsy-eq-preset-${value}` }));
    const custom = { value: "custom", l10nId: "whimsy-eq-preset-custom" };
    const setCustom = on => {
      const at = options.indexOf(custom);
      if (on && at < 0) {
        options.push(custom);
      } else if (!on && at >= 0) {
        options.splice(at, 1);
      }
    };
    // Counts your changes, so a load that finishes after one doesn't undo it.
    let changes = 0;
    const tab = () => (panel.whimsyTab && !panel.whimsyTab.closing ? panel.whimsyTab : null);
    const menu = lazy.WhimsySurface.dropdown(document, {
      id: "whimsy-eq-preset",
      options,
      value: "flat",
      width: 150,
      onPick: value => {
        changes++;
        setCustom(false);
        const t = tab();
        if (t) {
          this.setSiteEq(t.linkedBrowser, value);
          fill(this.eqFor(t.linkedBrowser));
        }
      },
    });
    document.l10n.setAttributes(menu.button, "whimsy-eq-preset-menu");
    menu.button.setAttribute("aria-describedby", "whimsy-eq-preset-value");
    const chevron = document.createXULElement("toolbarbutton");
    chevron.className = "whimsy-eq-chevron toolbarbutton-1";
    head.append(label, menu.button, chevron);

    const note = document.createElementNS(XHTML, "div");
    note.className = "whimsy-eq-unsupported";
    note.hidden = true;
    document.l10n.setAttributes(note, "whimsy-eq-unsupported");

    const bands = document.createElementNS(XHTML, "div");
    bands.className = "whimsy-eq-bands";
    const scale = document.createElementNS(XHTML, "div");
    scale.className = "whimsy-eq-scale";
    scale.setAttribute("aria-hidden", "true");
    for (const text of ["+12", "0", "−12"]) {
      const span = document.createElementNS(XHTML, "span");
      span.textContent = text;
      scale.append(span);
    }
    bands.append(scale);
    const sliders = EQ_BANDS.map(freq => {
      const band = document.createElementNS(XHTML, "div");
      band.className = "whimsy-eq-band";
      const input = document.createElementNS(XHTML, "input");
      input.type = "range";
      input.min = "-12";
      input.max = "12";
      input.step = "1";
      input.value = "0";
      input.className = "whimsy-eq-slider";
      input.dataset.freq = freq;
      const text = document.createElementNS(XHTML, "span");
      text.className = "whimsy-eq-freq";
      text.setAttribute("aria-hidden", "true");
      text.textContent = freq;
      band.append(input, text);
      bands.append(band);
      return input;
    });
    // Fluent may not set aria-valuetext on an HTML input, so the value
    // text is formatted here; the newest value wins a race.
    const setBandL10n = input => {
      const db = parseInt(input.value, 10);
      document.l10n.setAttributes(input, "whimsy-eq-band", { freq: input.dataset.freq });
      const seq = (input._whimsyValueSeq = (input._whimsyValueSeq || 0) + 1);
      document.l10n.formatValue("whimsy-eq-band-value", { db }).then(text => {
        if (input._whimsyValueSeq == seq) {
          input.setAttribute("aria-valuetext", text);
        }
      });
    };
    for (const input of sliders) {
      input.addEventListener("input", () => {
        setBandL10n(input);
        const t = tab();
        if (!t) {
          return;
        }
        changes++;
        setCustom(true);
        menu.setValue("custom");
        this.setSiteEq(
          t.linkedBrowser,
          "custom",
          sliders.map(s => parseInt(s.value, 10))
        );
      });
    }
    box.append(lazy.WhimsySurface.rule(document), head, note, bands);

    const showBands = () => {
      const open = Services.prefs.getBoolPref(EQ_OPEN_PREF, false);
      bands.hidden = !open;
      chevron.toggleAttribute("open", open);
      chevron.setAttribute("aria-expanded", String(open));
      document.l10n.setAttributes(chevron, open ? "whimsy-eq-hide-bands" : "whimsy-eq-show-bands");
    };
    chevron.addEventListener("command", () => {
      Services.prefs.setBoolPref(EQ_OPEN_PREF, !Services.prefs.getBoolPref(EQ_OPEN_PREF, false));
      showBands();
    });
    const setDisabled = disabled => {
      note.hidden = !disabled;
      menu.button.disabled = disabled;
      for (const input of sliders) {
        input.disabled = disabled;
      }
    };
    const fill = setting => {
      setCustom(setting.preset == "custom");
      menu.setValue(setting.preset);
      sliders.forEach((input, i) => {
        input.value = String(setting.gains[i] ?? 0);
        setBandL10n(input);
      });
    };
    // Called with the panel's other rows each time it opens.
    box.whimsyUpdate = () => {
      box.hidden = !this.tabEqEnabled;
      const t = tab();
      if (box.hidden || !t) {
        return;
      }
      showBands();
      fill(this.eqFor(t.linkedBrowser));
      setDisabled(false);
      const seen = changes;
      this.eqLoad(t.linkedBrowser).then(setting => {
        if (tab() == t && changes == seen) {
          fill(setting);
        }
      });
      this.eqUnsupported(t).then(unsupported => {
        if (tab() == t) {
          setDisabled(unsupported);
        }
      });
    };
    return box;
  },

  volumePanel(win) {
    const { document } = win;
    let panel = document.getElementById(VOLUME_PANEL_ID);
    if (panel) {
      return panel;
    }
    panel = document.createXULElement("panel");
    panel.id = VOLUME_PANEL_ID;
    panel.setAttribute("type", "arrow");
    panel.setAttribute("orient", "vertical");
    panel.setAttribute("noautofocus", "true");
    panel.setAttribute("role", "dialog");
    document.l10n.setAttributes(panel, "whimsy-volume-panel");
    const row = document.createXULElement("hbox");
    row.className = "whimsy-volume-row";
    row.setAttribute("align", "center");
    const mute = document.createXULElement("toolbarbutton");
    mute.className = "whimsy-volume-mute toolbarbutton-1";
    document.l10n.setAttributes(mute, "whimsy-volume-mute");
    const slider = document.createElementNS("http://www.w3.org/1999/xhtml", "input");
    slider.type = "range";
    slider.min = "0";
    slider.max = "100";
    slider.step = "5";
    slider.className = "whimsy-volume-slider";
    document.l10n.setAttributes(slider, "whimsy-volume-slider");
    const value = document.createElementNS("http://www.w3.org/1999/xhtml", "output");
    value.className = "whimsy-volume-value";
    row.append(mute, slider, value);
    panel.append(row);
    // W29: the equalizer under the slider (WhimsySurface's tokens, rule and
    // dropdown, as in This Site's section).
    panel.classList.add("whimsy-surface-tokens");
    const eq = this.eqRows(win, panel);
    panel.append(eq);
    const show = () => {
      const tab = panel.whimsyTab;
      const level = this.volumeFor(tab);
      slider.value = String(Math.round(level * 100));
      value.textContent = new Intl.NumberFormat(undefined, { style: "percent" }).format(level);
      mute.toggleAttribute("muted", !!tab?.hasAttribute("muted"));
    };
    panel.whimsyUpdate = show;
    panel.whimsyUpdateEq = eq.whimsyUpdate;
    slider.addEventListener("input", () => {
      const tab = panel.whimsyTab;
      if (tab && !tab.closing) {
        this.setTabVolume(tab, parseInt(slider.value, 10) / 100);
        show();
      }
    });
    mute.addEventListener("command", () => {
      const tab = panel.whimsyTab;
      if (tab && !tab.closing) {
        tab.toggleMuteAudio();
        show();
      }
    });
    document.getElementById("mainPopupSet").appendChild(panel);
    return panel;
  },

  // wave9/designfix (M6): opened from the keyboard (the command bar or a
  // shortcut: no anchor), the slider takes focus, so the arrow keys change
  // the volume and Tab reaches Mute; closing hands focus back to where it
  // was (the page, usually). From the speaker (a pointer) focus stays put.
  openVolumePanel(win, tab, anchor = null) {
    const panel = this.volumePanel(win);
    panel.whimsyTab = tab;
    panel.whimsyUpdate();
    panel.whimsyUpdateEq();
    // A tab with no box (Zen's empty tab, a collapsed folder, a hidden
    // sidebar) would close the panel as soon as it opened.
    const target = anchor?.getBoundingClientRect().width ? anchor : lazy.WhimsyPanels.tabAnchor(win, tab);
    if (!anchor && panel.state == "closed") {
      const doc = win.document;
      const previous = doc.activeElement;
      panel.addEventListener(
        "popupshown",
        () => panel.querySelector(".whimsy-volume-slider")?.focus(),
        { once: true }
      );
      panel.addEventListener(
        "popuphidden",
        () => {
          const active = doc.activeElement;
          if (active && active != doc.documentElement && !panel.contains(active)) {
            return; // focus already went somewhere on purpose
          }
          const back = previous?.isConnected && previous != doc.documentElement ? previous : win.gBrowser?.selectedBrowser;
          back?.focus();
        },
        { once: true }
      );
    }
    panel.openPopup(target, { position: "after_start", triggerEvent: null });
    return panel;
  },

  // --- PiP snaps back ---

  get pipSnapBack() {
    return Services.prefs.getBoolPref(PIP_FEATURE_PREF, true) && Services.prefs.getBoolPref(PIP_PREF, true);
  },

  // Closes the tab's picture-in-picture players, putting the video back in
  // the page. Returns how many it closed.
  snapBackPip(tab) {
    const browser = tab?.linkedBrowser;
    const PiP = lazy.PictureInPicture;
    if (!this.pipSnapBack || !browser || !PiP.browserWeakMap.has(browser)) {
      return 0;
    }
    let closed = 0;
    for (const playerWin of Services.wm.getEnumerator("Toolkit:PictureInPicture")) {
      // The player's own close for a tab that came to the front (Firefox's
      // "Foregrounded", as its automatic PiP does). Not its Back to Tab
      // button: that also switches to the tab, through Zen's space switch a
      // moment later, so leaving the tab again in that moment pulled you
      // back to it. You're already on the tab.
      if (PiP.weakWinToBrowser.get(playerWin) === browser && typeof playerWin.closeFromForeground == "function") {
        playerWin.closeFromForeground();
        closed++;
      }
    }
    return closed;
  },

  // --- Playback speed ---

  get playbackSpeedEnabled() {
    return Services.prefs.getBoolPref(SPEED_FEATURE_PREF, true);
  },

  initPlaybackSpeed(win) {
    for (const [id, keyId, key, change, l10nId] of SPEED_COMMANDS) {
      lazy.WhimsyCommands.register(win, {
        id,
        l10nId,
        run: w => this.changePlaybackRate(w, change),
        keyId,
        key: this.playbackSpeedEnabled ? { key, modifiers: "accel,alt" } : null,
        icon: "chrome://browser/skin/zen-icons/media-play.svg",
        isAvailable: w => this.playbackSpeedEnabled && lazy.WhimsyCommands.hasPage(w),
      });
    }
  },

  // A speed command for a tab other than the selected one (the side panel's
  // page, W33).
  changePlaybackRateFor(win, id, tab) {
    const command = SPEED_COMMANDS.find(([commandId]) => commandId == id);
    return command ? this.changePlaybackRate(win, command[3], tab) : null;
  },

  // Finds the frame whose media the tab is about and changes its speed.
  // Returns the new rate, or null when the tab has no media.
  async changePlaybackRate(win, change, tab = win.gBrowser.selectedTab) {
    if (!this.playbackSpeedEnabled) {
      return null;
    }
    const contexts = tab.linkedBrowser?.browsingContext?.getAllBrowsingContextsInSubtree() ?? [];
    let best = null;
    for (const context of contexts) {
      try {
        const actor = context.currentWindowGlobal?.getActor("WhimsyPage");
        const info = actor && (await actor.sendQuery("Whimsy:MediaInfo"));
        if (info && (!best || info.playing > best.info.playing || (info.playing == best.info.playing && info.area > best.info.area))) {
          best = { actor, info };
        }
      } catch (e) {
        // A frame that went away.
      }
    }
    // W23 video: Reset Video Speed goes to your default, not 1×.
    const ask = change.reset ? { ...change, to: lazy.WhimsyVideoSpeed.defaultRate } : change;
    const rate = best ? await best.actor.sendQuery("Whimsy:SetRate", ask) : null;
    if (rate === null) {
      win.gZenUIManager?.showToast?.("whimsy-speed-none-toast");
    } else {
      win.gZenUIManager?.showToast?.("whimsy-speed-toast", { l10nArgs: { rate } });
      // wave3/speed: the site's next videos play at it too.
      lazy.WhimsyVideoSpeed.remember(best.actor.browsingContext, rate).catch(console.error);
    }
    return rate;
  },
};
