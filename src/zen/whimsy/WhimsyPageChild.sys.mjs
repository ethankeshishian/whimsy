/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// The content side of Whimsy's page tools (one actor per frame, created on
// first use). WhimsyPageParent sends the requests.

import { AppConstants } from "resource://gre/modules/AppConstants.sys.mjs";

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  PictureInPictureChild: "moz-src:///toolkit/actors/PictureInPictureChild.sys.mjs",
  getActorFor: "moz-src:///toolkit/actors/PictureInPictureChild.sys.mjs",
  BrowserUtils: "resource://gre/modules/BrowserUtils.sys.mjs",
  setTimeout: "resource://gre/modules/Timer.sys.mjs",
  // W10-61: press again.
  eventSignatures: "resource:///modules/whimsy/WhimsyShortcuts.sys.mjs",
  PRESS_AGAIN_SHARED_KEY: "resource:///modules/whimsy/WhimsyShortcuts.sys.mjs",
  // W13-R3: call controls.
  WhimsyCallControls: "resource:///modules/whimsy/WhimsyCallControls.sys.mjs",
  callVideos: "resource:///modules/whimsy/WhimsyCallVideos.sys.mjs",
});

// W13-R3: how long a toggle waits for the page to show the change (a camera
// turning on waits for its device).
const TOGGLE_TIMEOUT_MS = 4000;

// Per-tab volume: each media element keeps the volume the page set
// ("own"); the element plays at own × the tab's level. Web Audio graphs
// and media elements never attached to the page aren't reached.
const MEDIA = new WeakMap();

// W29 tab equalizer: the gains (8 numbers, in dB) each media element was
// last given, as a string, so an element is told only when they change.
// Gecko filters the element's own audio output (whimsySetEqualizer); a
// flat equalizer is never sent to an element that hasn't had one.
const EQ = new WeakMap();
const EQ_FLAT = "0,0,0,0,0,0,0,0";

// Allow copy and paste: the page events Whimsy keeps from the page, and the
// sheet that undoes user-select: none.
const COPY_EVENTS = ["copy", "cut", "paste", "contextmenu", "selectstart", "dragstart"];
// W10-41: copy-protection plugins (WP Content Copy Protection on
// ratzillacosme.com) also cancel the copy keys themselves: a keydown
// handler on the document returns false for Cmd+C/X/V/A, which kept
// Cmd+C from copying even with Allow Copy on, and Cmd+Shift+C (Copy URL)
// too. Only these keys are kept from the page; its other shortcuts work.
const COPY_KEY_EVENTS = ["keydown", "keypress", "keyup"];
const COPY_KEY_CODES = new Set(["KeyA", "KeyC", "KeyV", "KeyX"]);
export function isCopyKey(event) {
  const accel = AppConstants.platform == "macosx" ? event.metaKey : event.ctrlKey;
  if (accel && COPY_KEY_CODES.has(event.code)) {
    return true;
  }
  // Ctrl+Insert / Shift+Insert (copy / paste outside macOS).
  return event.code == "Insert" && (event.ctrlKey || event.shiftKey);
}
const COPY_SHEET =
  "data:text/css," +
  encodeURIComponent(
    "*, *::before, *::after { user-select: text !important; -webkit-user-select: text !important; }" +
    // F25: sites that block copying also hide the selection (a transparent
    // ::selection), so text was selected and copied but never shown as such.
    "*::selection { background-color: Highlight !important; color: HighlightText !important; }"
  );

export class WhimsyPageChild extends JSWindowActorChild {
  // The tab's volume level (1 = as the page sets it), or null when it
  // hasn't been asked for yet.
  volumeLevel = null;
  // W29: the site's equalizer gains, or null when not asked for yet.
  eqGains = null;

  // wave9/lens (review design-full-4 L9): Zap's restore rows show what was
  // zapped, not a CSS selector. For each selector: null when the element
  // isn't on the page, else { kind, name } where name is its accessible
  // label, alt, title or opening text, cut to 40 characters.
  describeSelectors(selectors) {
    const doc = this.document;
    if (!Array.isArray(selectors) || !doc) {
      return [];
    }
    return selectors.slice(0, 200).map(selector => {
      let el = null;
      try {
        el = typeof selector == "string" ? doc.querySelector(selector) : null;
      } catch (e) {
        return null;
      }
      if (!el) {
        return null;
      }
      const tag = el.localName;
      let kind = "other";
      if (tag == "img" || tag == "picture" || tag == "svg" || tag == "canvas") {
        kind = "image";
      } else if (tag == "video" || tag == "audio") {
        kind = "video";
      } else if (tag == "iframe" || tag == "embed" || tag == "object") {
        kind = "frame";
      }
      const raw =
        el.getAttribute("aria-label") ||
        el.getAttribute("alt") ||
        el.getAttribute("title") ||
        (kind == "other" ? (el.textContent ?? "").slice(0, 400) : "");
      let name = raw.replace(/\s+/g, " ").trim();
      if (name.length > 40) {
        name = name.slice(0, 39).trimEnd() + "…";
      }
      return { kind, name };
    });
  }

  async handleEvent(event) {
    switch (event.type) {
      case "play":
      case "volumechange":
      case "loadedmetadata":
        await this.onMediaEvent(event);
        break;
      case "click":
        this.onClick(event);
        break;
      case "contextmenu":
        this.onContextMenu(event);
        break;
      case "keydown":
        this.onKeyDown(event);
        break;
    }
  }

  // W10-61 (Arc's "press again"): the page cancelled a key that is one of
  // the browser's (WhimsyShortcuts.RESERVED_KEYS, as bound now): tell the
  // parent, which offers the second press. Runs in the system group after
  // all of the page's listeners, so defaultPrevented is the page's answer.
  onKeyDown(event) {
    if (!event.defaultPrevented || !event.isTrusted || event.repeat) {
      return;
    }
    if (!(event.metaKey || event.ctrlKey || event.altKey)) {
      return;
    }
    let wanted = null;
    try {
      wanted = Services.cpmm.sharedData.get(lazy.PRESS_AGAIN_SHARED_KEY);
    } catch (e) {
      return;
    }
    if (!wanted?.length) {
      return;
    }
    const signatures = lazy.eventSignatures(event).filter(s => wanted.includes(s));
    if (signatures.length) {
      this.sendAsyncMessage("Whimsy:PageTookKey", { signatures });
    }
  }

  // wave9/menus (W9-09): tells the parent, before Firefox's context menu
  // opens, whether this page looks like it blocks copying: it listens for
  // copy, cut or selectstart on the window, document or body (the usual
  // blockers), sets an on* handler for them, or turns off text selection
  // on the page or under the pointer. Already allowed: nothing to offer.
  onContextMenu(event) {
    let blocked = false;
    try {
      blocked = !this.copyGuard && this.pageBlocksCopy(event.composedTarget ?? event.target);
    } catch (e) {
      // A page torn down mid-event.
    }
    this.sendAsyncMessage("Whimsy:CopyBlocked", { blocked });
    // W10-41: the same pages usually cancel this right-click too (the
    // "Right click on text is disabled" kind), so Firefox's menu, and its
    // Allow Copy and Paste row, never opens. Once the event is done, if
    // the page cancelled it, the parent offers Allow Copy and Paste in a
    // toast instead (once per page).
    if (blocked && event.isTrusted && !this.menuBlockOffered) {
      lazy.setTimeout(() => {
        try {
          if (
            event.defaultPrevented &&
            !this.copyGuard &&
            !this.menuBlockOffered &&
            Services.prefs.getBoolPref("dom.event.contextmenu.enabled", true)
          ) {
            this.menuBlockOffered = true;
            this.sendAsyncMessage("Whimsy:ContextMenuBlocked");
          }
        } catch (e) {
          // The page went away.
        }
      }, 0);
    }
  }

  pageBlocksCopy(target) {
    const win = this.contentWindow;
    const doc = this.document;
    if (!win || !doc) {
      return false;
    }
    const types = new Set(["copy", "cut", "selectstart"]);
    const nodes = [win, doc, doc.documentElement, doc.body].filter(Boolean);
    for (const node of nodes) {
      for (const type of types) {
        if (node[`on${type}`]) {
          return true;
        }
      }
      for (const info of Services.els.getListenerInfoFor(node)) {
        if (types.has(info.type) && !info.inSystemEventGroup && info.enabled) {
          return true;
        }
      }
    }
    const noSelect = el => !!el && win.getComputedStyle(el)?.userSelect == "none";
    if (noSelect(doc.body) || noSelect(doc.documentElement)) {
      return true;
    }
    // Text under the pointer that can't be selected (not a control).
    const el = target?.nodeType == 1 ? target : target?.parentElement;
    const control = el?.closest?.("button, a, input, select, textarea, label, [role=button], [contenteditable]");
    return !control && noSelect(el) && !!el?.textContent?.trim();
  }

  // Shift+click a link (W8-16): Arc's Peek, so Zen's Glance, as Option+click
  // already does. Firefox's own Shift+click (a new window) is what the user
  // got instead. batch6 #7's opt-in (whimsy.splitlink.shift-click, Settings
  // -> Tab Management -> Tabs) still wins: with it on, Shift+click opens the
  // link in a split beside the current tab. Top frame only, like Zen's own
  // Glance trigger.
  onClick(event) {
    if (
      event.button !== 0 ||
      !event.shiftKey ||
      event.ctrlKey ||
      event.altKey ||
      event.metaKey ||
      event.defaultPrevented
    ) {
      return;
    }
    const split = Services.prefs.getBoolPref("whimsy.splitlink.shift-click", false);
    const glance =
      !split &&
      !this.browsingContext.parent &&
      Services.prefs.getBoolPref("zen.glance.enabled", true) &&
      Services.prefs.getStringPref("zen.glance.activation-method", "alt") != "shift";
    if (!split && !glance) {
      return;
    }
    const [href, node, principal] = lazy.BrowserUtils.hrefAndLinkNodeForClickEvent(event);
    if (!href || !node || Services.io.extractScheme(href) == "javascript") {
      return;
    }
    try {
      Services.scriptSecurityManager.checkLoadURIStrWithPrincipal(principal, href);
    } catch (e) {
      return;
    }
    if (split) {
      event.preventDefault();
      event.stopPropagation();
      this.sendAsyncMessage("Whimsy:SplitLink", { href, triggeringPrincipal: principal });
      return;
    }
    let actor = null;
    try {
      actor = this.manager.getActor("ZenGlance");
    } catch (e) {
      return; // No Glance on this page (a non-web process, or Glance off).
    }
    event.preventDefault();
    event.stopPropagation();
    actor.sendAsyncMessage("ZenGlance:OpenGlance", { url: href, triggeringPrincipal: principal });
  }

  receiveMessage(message) {
    switch (message.name) {
      case "Whimsy:SetVolume":
        this.volumeLevel = message.data.level;
        for (const el of this.document?.querySelectorAll("audio, video") ?? []) {
          this.scaleVolume(el);
        }
        for (const el of this.trackedMedia ?? []) {
          const media = el.deref();
          if (media && !media.isConnected) {
            this.scaleVolume(media);
          }
        }
        return null;
      // W29 tab equalizer: the site's gains changed (or the feature went off).
      case "Whimsy:SetEq":
        this.eqGains = message.data?.gains ?? [];
        for (const el of this.document?.querySelectorAll("audio, video") ?? []) {
          this.applyEq(el);
        }
        for (const el of this.trackedMedia ?? []) {
          const media = el.deref();
          if (media && !media.isConnected) {
            this.applyEq(media);
          }
        }
        return null;
      // W29: whether the frame's playing media can be filtered at all.
      case "Whimsy:EqInfo":
        return this.eqInfo();
      case "Whimsy:GetVolume":
        return this.mediaVolumes();
      // wave9/lens: readable names for Zap's restore rows.
      case "Whimsy:DescribeSelectors":
        return this.describeSelectors(message.data?.selectors);
      case "Whimsy:MediaInfo": {
        const el = this.mainMedia();
        return el ? { playing: !el.paused, area: this.area(el), rate: el.playbackRate } : null;
      }
      case "Whimsy:SetRate":
        return this.setRate(message.data);
      case "Whimsy:PageBounds":
        return this.pageBounds();
      // wave7/small: Cast to AirPlay (WhimsyCast).
      case "Whimsy:CastSource":
        return this.castSource();
      case "Whimsy:CastControl":
        return this.castControl(message.data);
      // wave7/small: Capture in Portrait Mode (WhimsyPage).
      case "Whimsy:PortraitBounds":
        return this.portraitBounds(message.data.width);
      case "Whimsy:SetEditable":
        return this.setEditable(message.data.on, message.data.save);
      case "Whimsy:ZapActive": {
        const { WhimsyZapChild } = ChromeUtils.importESModule(
          "resource:///modules/whimsy/WhimsyZapChild.sys.mjs"
        );
        if (message.data?.active) {
          WhimsyZapChild.onStart(
            this.contentWindow,
            () => {
              this.sendAsyncMessage("Whimsy:ZapExit");
            },
            () => {
              this.sendAsyncMessage("Whimsy:ZapAccept");
            }
          );
        } else {
          WhimsyZapChild.onStop(this.contentWindow);
        }
        return null;
      }
      case "Whimsy:AllowCopy":
        return this.allowCopy(message.data.on);
      case "Whimsy:Selection":
        return this.selection();
      case "Whimsy:ReadingLength":
        return this.readingLength();
      case "Whimsy:SetFollowerSource":
        this.setFollowerSource(message.data.on);
        return null;
      // wave3: floating calls (WhimsyCallPip).
      case "Whimsy:CallAutoPip":
        return this.callAutoPip();
      case "Whimsy:CallAutoPipClose":
        this.closeCallAutoPip();
        return undefined;
      case "Whimsy:CallPip":
        return this.callPip(message.data ?? {});
      // W26: follow the call's main video in the open PiP window.
      case "Whimsy:CallFollow":
        return this.callFollow(message.data ?? {});
      case "Whimsy:CallLiveVideo": {
        const live = this.liveCallVideos();
        // Muting your camera can show the placeholder while the floated
        // tile still plays. Another tile (including your self-view) is only
        // a replacement when the current clone has stopped playing.
        return !live.some(video => video.isCloningElementVisually) &&
          live.some(video => !video.isCloningElementVisually);
      }
      // W13-R3: the call page's own microphone and camera toggles (Meet),
      // the one source of truth for the small player and PiP.
      case "Whimsy:CallControlsWatch":
        return this.watchCallControls(!!message.data?.on);
      case "Whimsy:CallControlsToggle":
        return this.toggleCallControl(message.data?.kind);
      // W26: the PiP window's Leave call button presses the page's own
      // hang-up control (WhimsyCallControls.findLeave).
      case "Whimsy:CallLeave":
        return this.leaveCall();
      // W29: Call Options › Share this tab presses the page's own share
      // control (WhimsyCallControls.findShare).
      case "Whimsy:CallShare":
        return this.shareCall();
      // fix7: automatic picture-in-picture fallback (WhimsyMedia).
      case "Whimsy:AutoPip":
        return this.autoPip();
      // media: playlist media discovery.
      case "Whimsy:GetPageMedia":
        return this.pageMedia();
      // wave5/quick: Copy page as Markdown (WhimsyMarkdownCopy).
      case "Whimsy:PageMarkdown":
        return ChromeUtils.importESModule("resource:///modules/whimsy/WhimsyPageMarkdown.sys.mjs").pageToMarkdown(
          this.document,
          message.data
        );
      // wave5/verbs: the selection as Markdown (Copy as Markdown verb).
      case "Whimsy:SelectionMarkdown": {
        const { selectionToMarkdown } = ChromeUtils.importESModule(
          "resource:///modules/whimsy/WhimsySelectionMarkdown.sys.mjs"
        );
        return this.contentWindow ? selectionToMarkdown(this.contentWindow) : "";
      }
    }
    return null;
  }

  // W13-R3: watches the page's toggles and reports each change to
  // WhimsyCallPip ("Whimsy:CallControlsState"). Returns the state now.
  watchCallControls(on) {
    if (!on) {
      this.stopCallControls();
      return null;
    }
    const doc = this.document;
    const win = this.contentWindow;
    if (!doc || !win) {
      return null;
    }
    if (!this._callObserver) {
      this._callObserver = new win.MutationObserver(records => {
        if (lazy.WhimsyCallControls.isRelevant(records)) {
          this.reportCallControls();
        }
      });
      this._callObserver.observe(doc, {
        subtree: true,
        childList: true,
        attributes: true,
        attributeFilter: ["data-is-muted", "aria-label", "data-tooltip"],
      });
    }
    this._callState = null;
    return this.reportCallControls();
  }

  stopCallControls() {
    this._callObserver?.disconnect();
    this._callObserver = null;
    this._callState = null;
  }

  // Sends the state when it differs from the last one sent.
  reportCallControls() {
    const state = {
      ...lazy.WhimsyCallControls.readState(this.document),
      app: lazy.WhimsyCallControls.appName(this.document),
      share: !!lazy.WhimsyCallControls.findShare(this.document),
    };
    const last = this._callState;
    if (
      !last || last.mic != state.mic || last.camera != state.camera || last.app != state.app ||
      last.share != state.share
    ) {
      this._callState = state;
      this.callLog("state", state);
      try {
        this.sendAsyncMessage("Whimsy:CallControlsState", state);
      } catch (e) {
        // The actor is going away with its page.
      }
    }
    return state;
  }

  // Presses the page's own toggle for `kind` and waits for the page to show
  // the change (a camera turning on waits for its device). Resolves to
  // { ok, state, reason? }; never reads the state in the click's own tick.
  async toggleCallControl(kind) {
    const { WhimsyCallControls } = lazy;
    const win = this.contentWindow;
    if (!WhimsyCallControls.KINDS.includes(kind) || !win) {
      return { ok: false, reason: "unknown", state: null };
    }
    const before = WhimsyCallControls.readState(this.document);
    const el = WhimsyCallControls.findControls(this.document)[kind];
    if (!el || !before[kind]) {
      this.callLog("toggle: no control", kind, before);
      return { ok: false, reason: "unknown", state: before };
    }
    const changed = () => WhimsyCallControls.readState(this.document)[kind] != before[kind];
    let observer = null;
    const done = new Promise(resolve => {
      observer = new win.MutationObserver(() => {
        if (changed()) {
          resolve(true);
        }
      });
      observer.observe(this.document, { subtree: true, childList: true, attributes: true,
        attributeFilter: ["data-is-muted"] });
      lazy.setTimeout(() => resolve(false), TOGGLE_TIMEOUT_MS);
    });
    const how = WhimsyCallControls.press(win, el);
    let ok = changed() || (await done);
    observer.disconnect();
    if (!this.contentWindow) {
      return { ok: false, reason: "gone", state: before };
    }
    const state = WhimsyCallControls.readState(this.document);
    ok = ok && state[kind] != before[kind];
    this.callLog("toggle", kind, how, ok ? "changed" : "no change", state);
    if (this._callObserver) {
      this.reportCallControls();
    }
    return { ok, state, reason: ok ? undefined : "no-change" };
  }

  // W26: presses the page's hang-up control. Resolves to whether there
  // was one to press.
  leaveCall() {
    const win = this.contentWindow;
    const el = lazy.WhimsyCallControls.findLeave(this.document);
    if (!el || !win) {
      this.callLog("leave: no control");
      return false;
    }
    lazy.WhimsyCallControls.press(win, el);
    this.callLog("leave: pressed");
    return true;
  }

  // W29: presses the page's share control. The page asks for the screen
  // in that click (getDisplayMedia needs the click to count as the user's,
  // which a click from this actor alone doesn't), so it gets a user
  // gesture first, as a real click would give it. Firefox's prompt still
  // follows. Resolves to whether there was a control to press.
  shareCall() {
    const win = this.contentWindow;
    const el = lazy.WhimsyCallControls.findShare(this.document);
    if (!el || !win) {
      this.callLog("share: no control");
      return false;
    }
    el.ownerDocument.notifyUserGestureActivation();
    lazy.WhimsyCallControls.press(win, el);
    this.callLog("share: pressed");
    return true;
  }

  callLog(...args) {
    if (Services.prefs.getBoolPref("whimsy.callControls.log", false)) {
      console.log("Whimsy call controls:", this.document?.location?.host, ...args);
    }
  }

  didDestroy() {
    this.closeCallAutoPip();
    this.stopCallControls();
    this.editObserver?.disconnect();
    this.editObserver = this.editMutations = null;
  }

  liveCallVideos() {
    return [...(this.document?.querySelectorAll("video") ?? [])].filter(
      video => !video.paused && video.readyState >= 2 && video.videoWidth > 0 && this.area(video) > 0
    );
  }

  // The browser sends this only for a background tab capturing camera or
  // microphone. Dispatch through MediaSession, never through page overrides
  // of setActionHandler or requestWindow. No site or UA special cases.
  async callAutoPip() {
    const win = this.contentWindow;
    const epoch = this._callAutoEpoch ??= 0;
    if (!win?.documentPictureInPicture ||
        typeof win.navigator.mediaSession.requestAutoPictureInPicture != "function") {
      return false;
    }
    // An existing, manually opened site window belongs to the user.
    if (win.documentPictureInPicture.window) {
      return true;
    }
    // TabSelect and the content visibility update can cross in flight.
    // Wait for visibility, with cancellation when the tab is revisited or
    // the actor dies, rather than treating that ordering as no handler.
    if (!win.document.hidden && !(await new Promise(resolve => {
      const doc = win.document;
      const finish = hidden => {
        doc.removeEventListener("visibilitychange", changed);
        if (this._callAutoVisibilityCancel == cancel) {
          this._callAutoVisibilityCancel = null;
        }
        resolve(hidden);
      };
      const changed = () => { if (doc.hidden) { finish(true); } };
      const cancel = () => finish(false);
      this._callAutoVisibilityCancel = cancel;
      doc.addEventListener("visibilitychange", changed);
      changed();
    }))) {
      return false;
    }
    if (this._callAutoEpoch != epoch) {
      return false;
    }
    try {
      const opened = await win.navigator.mediaSession.requestAutoPictureInPicture();
      const pip = win.documentPictureInPicture.window;
      if (opened && pip) {
        if (this._callAutoEpoch != epoch || !this.contentWindow ||
            !Services.prefs.getBoolPref("whimsy.feature.call-pip", true) ||
            !Services.prefs.getBoolPref("media.videocontrols.picture-in-picture.enabled", true)) {
          pip.close();
          return false;
        }
        this._callAutoWindow = Cu.getWeakReference(pip);
        return true;
      }
    } catch (e) {} // No handler, a throwing handler, or requestWindow failure.
    return false;
  }

  closeCallAutoPip() {
    this._callAutoEpoch = (this._callAutoEpoch ?? 0) + 1;
    this._callAutoVisibilityCancel?.();
    try {
      const pip = this._callAutoWindow?.get();
      if (pip && !pip.closed) {
        pip.close();
      }
    } catch (e) {}
    this._callAutoWindow = null;
  }

  // wave3: floating calls. Puts the call's main video (W26: another
  // participant's before your own preview, then speaking cues and size;
  // see rankCallVideos) in
  // picture-in-picture, the way Firefox's own tab-switch PiP
  // does for a playing video. Call videos don't qualify for that one: their
  // sound plays from separate audio elements, so the videos are muted or
  // have no audio track. Returns whether it opened.
  async callPip({ backgroundOnly = false } = {}) {
    const doc = this.document;
    if (!doc) {
      return false;
    }
    const videos = [...doc.querySelectorAll("video")];
    // A player that was just closed (you came back, then left again right
    // away) lets go of its video a moment later; wait for that briefly.
    for (let i = 0; i < 20 && videos.some(v => v.isCloningElementVisually); i++) {
      await new Promise(resolve => this.contentWindow?.setTimeout(resolve, 50));
      if (!this.contentWindow) {
        return false;
      }
    }
    // W26: one open at a time. Leaving the call again right after coming
    // back asks twice (the tab switch, and the closed window's retry)
    // before either window exists, which opened two windows.
    if (videos.some(v => v.isCloningElementVisually) || this._callPipOpening) {
      return false; // Already in picture-in-picture.
    }
    if (backgroundOnly && !doc.hidden) {
      return false;
    }
    const [best] = this.rankCallVideos(this.liveCallVideos());
    if (!best) {
      return false;
    }
    const launcher = this.manager.getActor("PictureInPictureLauncher");
    lazy.callVideos.add(best);
    this._callLeader = null;
    this._callPipOpening = true;
    launcher
      .togglePictureInPicture({ video: best, reason: "AutoPip" }, false)
      .catch(console.error)
      .finally(() => {
        this._callPipOpening = false;
      });
    return true;
  }

  // W26: who a call video shows, on any site (no class names):
  //  - "remote": another participant. Every track received over WebRTC is
  //    labelled "remote video" by Gecko (RTCRtpReceiver.cpp).
  //  - "local": your own preview: a capture track (it has a deviceId), or a
  //    video mirrored on itself or on any ancestor (a selfie view).
  //  - "unknown": anything else (canvas, captureStream, MSE).
  // A tile that lost its stream (camera off) keeps what it last showed.
  callVideoKind(video) {
    this._callVideoKinds ??= new WeakMap();
    let kind = null;
    let tracks = null;
    try {
      tracks = video.srcObject?.getVideoTracks?.() ?? null;
    } catch (e) {}
    if (tracks?.some(track => track.label == "remote video")) {
      kind = "remote";
    } else if (tracks?.some(track => {
      try {
        return !!track.getSettings().deviceId;
      } catch (e) {
        return false;
      }
    })) {
      kind = "local";
    } else if (this.isMirrored(video)) {
      kind = "local";
    }
    if (kind) {
      this._callVideoKinds.set(video, kind);
      return kind;
    }
    return (!tracks?.length && this._callVideoKinds.get(video)) || "unknown";
  }

  // Mirrored on the video or any ancestor (two flips cancel out).
  isMirrored(video) {
    try {
      return video.getTransformToViewport().a < 0;
    } catch (e) {}
    const win = this.contentWindow;
    let flips = 0;
    for (let el = video; el && el.nodeType == 1; el = el.parentElement) {
      try {
        if (new win.DOMMatrixReadOnly(win.getComputedStyle(el).transform).a < 0) {
          flips++;
        }
      } catch (e) {}
    }
    return flips % 2 == 1;
  }

  // W33: no public WebRTC API enumerates a page's peer connections, and an
  // SFU's mixed audio cannot generally be mapped to a participant's video.
  // Read the app's own speaking cues instead, scoped to ONE video's tile.
  // A speaking label or a painted highlight wins before size. Ignore keyboard
  // focus rings, whole-grid wrappers, and unrelated animated avatars.
  // Limits: English accessible labels, selection outlines that look like
  // speech, apps drawing cues on canvas, and indicators without semantics
  // or a visible ring. Saturated borders/shadows also cover apps that paint
  // their ring without outline; ordinary neutral tile borders do not count.
  callSpeaking(video) {
    const win = this.contentWindow;
    const accent = value => [...value.matchAll(/rgba?\(([^)]+)\)/g)].some(([, components]) => {
      const numbers = components.match(/[\d.]+/g)?.map(Number) ?? [];
      return numbers.length >= 3 && (numbers.length < 4 || numbers[3] > 0) &&
        Math.max(...numbers.slice(0, 3)) - Math.min(...numbers.slice(0, 3)) >= 40;
    });
    for (let el = video; el && el != this.document?.body; el = el.parentElement) {
      if (el != video && el.querySelectorAll("video").length != 1) {
        break;
      }
      const indicators = [el, ...el.querySelectorAll("[aria-label], [role='status']")];
      if (indicators.some(node => {
        if (node.closest('[aria-hidden="true"]') ||
            !node.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) {
          return false;
        }
        const label = node.getAttribute("aria-label") || (node.getAttribute("role") == "status" ? node.textContent : "");
        return /\b(speaking|talking)\b/i.test(label) && !/\b(not|isn't|stopped)\b/i.test(label);
      })) {
        return 2;
      }
      const style = win.getComputedStyle(el);
      const outline = parseFloat(style.outlineWidth) > 0 &&
          !["none", "hidden"].includes(style.outlineStyle) &&
          style.outlineColor != "transparent" &&
          !/^rgba\([^)]*,\s*0(?:\.0+)?\)$|\/\s*0(?:\.0+)?\)$/.test(style.outlineColor);
      const border = ["Top", "Right", "Bottom", "Left"].some(side =>
        parseFloat(style[`border${side}Width`]) >= 2 &&
        !["none", "hidden"].includes(style[`border${side}Style`]) && accent(style[`border${side}Color`]));
      if (!el.matches(":focus-within") && (outline || border || accent(style.boxShadow))) {
        return 1;
      }
    }
    return 0;
  }

  // Other people first, then unknown videos, then your own preview; within
  // each, a playing tile, the app's speaking cue, and the larger tile.
  rankCallVideos(videos, stalled = null) {
    const TIER = { remote: 0, unknown: 1, local: 2 };
    return videos
      .map(video => ({
        video,
        tier: TIER[this.callVideoKind(video)],
        stopped: Number(video == stalled),
        speaking: this.callSpeaking(video),
        area: this.area(video),
        current: Number(video.isCloningElementVisually),
      }))
      .sort((a, b) => a.tier - b.tier || a.stopped - b.stopped || b.speaking - a.speaking ||
        b.area - a.area || b.current - a.current)
      .map(entry => entry.video);
  }

  // W26: while the call floats, keeps the PiP on the call's main video. A
  // different video takes over once it has led for `holdMs` (no flicker as
  // speakers trade the big tile), at once when it's someone else and the
  // window shows your own preview, or when the floated tile has stopped.
  // The window stays open: the player re-clones the new video
  // (whimsy-PictureInPictureChild-sys-mjs.patch). With `follow` false (the
  // call's tab is showing) it only reports. Returns what floats ({ self }:
  // your own preview), or null with no call PiP here.
  callFollow({ holdMs = 0, follow = true }) {
    const doc = this.document;
    const current = [...(doc?.querySelectorAll("video") ?? [])].find(video => video.isCloningElementVisually);
    if (!current) {
      this._callLeader = null;
      return null;
    }
    const live = this.liveCallVideos();
    const playing = live.includes(current);
    const [best] = this.rankCallVideos(playing ? live : [...live, current], playing ? null : current);
    let floating = current;
    if (follow && best && best != current) {
      const leader = this._callLeader?.video?.get?.();
      if (leader != best) {
        this._callLeader = { video: Cu.getWeakReference(best), since: ChromeUtils.now() };
      }
      const kind = this.callVideoKind(current);
      const urgent = !playing || (kind == "local" && this.callVideoKind(best) != "local");
      if ((urgent || ChromeUtils.now() - this._callLeader.since >= holdMs) && this.swapCallVideo(current, best)) {
        floating = best;
        this._callLeader = null;
      }
    } else {
      this._callLeader = null;
    }
    // W26: whether the page has a hang-up control the PiP's Leave call
    // button can press (it hides when there's none).
    return { self: this.callVideoKind(floating) == "local", leave: !!lazy.WhimsyCallControls.findLeave(doc) };
  }

  swapCallVideo(from, to) {
    const actor = lazy.getActorFor(from);
    if (typeof actor?.whimsySwapVideo != "function") {
      return false;
    }
    lazy.callVideos.add(to);
    try {
      return actor.whimsySwapVideo(to);
    } catch (e) {
      console.error("Whimsy: call PiP swap", e);
      return false;
    }
  }

  // fix7: the tab was switched away from while its video played. Firefox
  // pops the video out itself when the page goes hidden, but listens for
  // that only while a video is on screen (PictureInPictureToggleChild's
  // tracking). If it's listening, wait for the page to hide and leave it to
  // Firefox (which also honours a muted tab and a window closed by hand);
  // otherwise (scrolled away, tracking not started yet, or Zen kept the tab
  // rendered) pop it out here.
  // W8-31: Firefox's own fallback (autoToggle) took the first playing video
  // and needed it to be 45s+ (min-video-secs, now 0 in prefs), so a short or
  // second video stayed in the sidebar. Take the biggest playing video with
  // sound, under Firefox's own eligibility rules.
  async autoPip() {
    const doc = this.document;
    if (!doc) {
      return false;
    }
    const firefoxListens = () => {
      try {
        return !!this.manager.getActor("PictureInPictureToggle")?.docState?.isTrackingVideos;
      } catch (e) {
        return false;
      }
    };
    if (firefoxListens() && doc.visibilityState != "hidden") {
      await new Promise(resolve => {
        const timer = this.contentWindow.setTimeout(resolve, 600);
        doc.addEventListener(
          "visibilitychange",
          () => {
            this.contentWindow?.clearTimeout(timer);
            resolve();
          },
          { once: true }
        );
      });
      if (!this.contentWindow) {
        return false;
      }
    }
    if (doc.visibilityState == "hidden" && firefoxListens()) {
      return false; // Firefox's own auto-PiP has it.
    }
    const videos = [...doc.querySelectorAll("video")];
    if (videos.some(v => v.isCloningElementVisually)) {
      return false; // Already in picture-in-picture.
    }
    const launcher = this.manager.getActor("PictureInPictureLauncher");
    const live = videos.filter(
      v => !v.paused && !v.muted && v.readyState >= 2 && (this.area(v) > 0 || v.videoWidth > 0) &&
        lazy.PictureInPictureChild.videoIsPiPEligible(v)
    );
    if (live.length) {
      live.sort((a, b) => this.area(b) - this.area(a) || (b.duration || 0) - (a.duration || 0));
      launcher.togglePictureInPicture({ video: live[0], reason: "AutoPip" }, false).catch(console.error);
      return true;
    }
    launcher.autoToggle();
    return true;
  }

  // Finds direct media elements (<video>, <audio>) and links on the page.
  pageMedia() {
    const doc = this.document;
    if (!doc) {
      return [];
    }
    const results = [];
    const elements = [...doc.querySelectorAll("video, audio")];
    for (const el of elements) {
      const src = el.currentSrc || el.src;
      // fix7: streamed media (YouTube and most video sites feed the player
      // through MediaSource, a blob: URL; calls use a live MediaStream) has
      // no file to save. Reported so the Playlist can say so.
      if (el.srcObject || src.startsWith("blob:") || src.startsWith("mediasource:")) {
        results.push({ url: null, streamed: true, type: el.tagName.toLowerCase() == "audio" ? "audio" : "video" });
        continue;
      }
      if (src) {
        results.push({
          url: src,
          title: doc.title || src.split("/").pop(),
          type: el.tagName.toLowerCase() == "audio" ? "audio" : "video",
          duration: el.duration && !isNaN(el.duration) ? el.duration : null,
        });
      }
    }
    const links = [...doc.querySelectorAll('a[href$=".mp4"], a[href$=".webm"], a[href$=".mp3"], a[href$=".ogg"], a[href$=".m4a"], a[href$=".wav"]')];
    for (const a of links) {
      if (a.href && !results.some(r => r.url === a.href)) {
        results.push({
          url: a.href,
          title: a.textContent.trim() || a.href.split("/").pop(),
          type: a.href.match(/\.(mp3|ogg|m4a|wav)($|\?)/i) ? "audio" : "video",
          duration: null,
        });
      }
    }
    return results;
  }

  async onMediaEvent(event) {
    const el = event.target;
    if (!HTMLMediaElement.isInstance(el)) {
      return;
    }
    if (this.volumeLevel === null) {
      try {
        this.volumeLevel = await this.sendQuery("Whimsy:VolumeLevel");
      } catch (e) {
        return;
      }
    }
    this.scaleVolume(el);
    if (this.eqGains === null) {
      try {
        const gains = await this.sendQuery("Whimsy:EqGains");
        // A Whimsy:SetEq that came in meanwhile is newer.
        this.eqGains ??= gains ?? [];
      } catch (e) {
        return;
      }
    }
    this.applyEq(el);
  }

  // W29: gives one element the site's equalizer. Chrome-only API, so a
  // build without it (or a page's own element subclass) is left alone.
  applyEq(el) {
    if (typeof el.whimsySetEqualizer != "function") {
      return;
    }
    const gains = Array.from({ length: 8 }, (_, i) => {
      const db = Number(this.eqGains?.[i]);
      return Number.isFinite(db) ? Math.max(-12, Math.min(12, Math.round(db))) : 0;
    });
    const key = gains.join(",");
    const previous = EQ.get(el);
    if (previous === key || (previous === undefined && key == EQ_FLAT)) {
      return;
    }
    if (previous === undefined && !MEDIA.has(el)) {
      (this.trackedMedia ??= []).push(new WeakRef(el));
    }
    EQ.set(el, key);
    el.whimsySetEqualizer(gains);
  }

  // W29: how many of the frame's media elements have something to play, and
  // how many of those Gecko can't filter (a MediaStream, or protected media
  // that plays outside Gecko).
  eqInfo() {
    let total = 0;
    let unsupported = 0;
    for (const el of this.document?.querySelectorAll("audio, video") ?? []) {
      if (!(el.srcObject || el.currentSrc) || typeof el.whimsySetEqualizer != "function") {
        continue;
      }
      total++;
      if (!el.whimsyEqualizerApplies) {
        unsupported++;
      }
    }
    return { total, unsupported };
  }

  // Applies the level to one element. A volume the page set since the last
  // time (anything other than what Whimsy applied) becomes its own volume.
  scaleVolume(el) {
    const level = this.volumeLevel ?? 1;
    let state = MEDIA.get(el);
    if (!state) {
      if (level == 1) {
        return;
      }
      state = { own: el.volume, applied: null };
      MEDIA.set(el, state);
      (this.trackedMedia ??= []).push(new WeakRef(el));
    } else if (state.applied === null || Math.abs(el.volume - state.applied) > 1e-6) {
      state.own = el.volume;
    }
    const target = Math.min(1, Math.max(0, state.own * level));
    state.applied = target;
    if (Math.abs(el.volume - target) > 1e-6) {
      el.volume = target;
    }
  }

  // For tests and the panel: what each element is playing at.
  mediaVolumes() {
    return [...(this.document?.querySelectorAll("audio, video") ?? [])].map(el => ({
      volume: el.volume,
      own: MEDIA.get(el)?.own ?? el.volume,
    }));
  }

  // Playback speed: the media the page is about — the one playing, else
  // the largest video, else the first audio (excluding calls and live streams).
  mainMedia() {
    const media = [...(this.document?.querySelectorAll("video, audio") ?? [])].filter(
      el => (el.readyState > 0 || el.src || el.currentSrc) && !el.srcObject && el.duration !== Infinity
    );
    media.sort((a, b) => Number(a.paused) - Number(b.paused) || this.area(b) - this.area(a));
    return media[0] ?? null;
  }

  // wave7/small: Cast to AirPlay. The main video's address, where it is,
  // and whether a receiver could load it on its own (an http(s) file or
  // HLS, not Media Source or a stream).
  castVideo() {
    const videos = [...(this.document?.querySelectorAll("video") ?? [])].filter(
      el => el.readyState > 0 || el.src || el.currentSrc || el.srcObject
    );
    videos.sort((a, b) => Number(a.paused) - Number(b.paused) || this.area(b) - this.area(a));
    return videos[0] ?? null;
  }

  // W10-44: what Cast to AirPlay can send. A plain file goes as it is. A
  // Media Source video (blob:, what most streaming players use) can't, but
  // when the player is streaming HLS (hls.js, video.js, JW Player, Twitch,
  // most video sites outside YouTube) the stream's own .m3u8 playlist plays
  // natively in AVPlayer, which hands it to the Apple TV. The playlist is
  // the video's HLS <source>, else the first one this page fetched (the
  // main playlist comes before its variants). DASH (YouTube) has no such
  // address; that stays Screen Mirroring.
  castSource() {
    const el = this.castVideo();
    if (!el) {
      return null;
    }
    const src = el.currentSrc || el.src || "";
    const time = el.currentTime || 0;
    const base = { paused: el.paused, area: this.area(el) };
    if (!el.srcObject && /^https?:/i.test(src)) {
      return { ...base, src, direct: true, kind: "file", time };
    }
    const hls = el.srcObject ? null : this.hlsPlaylist(el);
    if (hls) {
      // A live stream's position means nothing to AVPlayer: start live.
      const live = !Number.isFinite(el.duration);
      return { ...base, src: hls, direct: true, kind: "hls", live, time: live ? 0 : time };
    }
    return { ...base, src: "", direct: false, kind: "stream", time };
  }

  hlsPlaylist(el) {
    const isPlaylist = url => {
      try {
        const u = new URL(url);
        return (u.protocol == "https:" || u.protocol == "http:") && /\.m3u8$/i.test(u.pathname);
      } catch (e) {
        return false;
      }
    };
    for (const source of el.querySelectorAll("source")) {
      if (source.src && (/mpegurl/i.test(source.type) || isPlaylist(source.src)) && /^https?:/i.test(source.src)) {
        return source.src;
      }
    }
    let entries = [];
    try {
      entries = this.contentWindow.performance.getEntriesByType("resource");
    } catch (e) {
      return null;
    }
    const playlists = entries.filter(entry => isPlaylist(entry.name));
    playlists.sort((a, b) => a.startTime - b.startTime);
    return playlists[0]?.name ?? null;
  }

  castControl({ action, time }) {
    const el = this.castVideo();
    if (!el) {
      return false;
    }
    if (action == "pause") {
      el.pause();
    } else if (action == "seek" && Number.isFinite(time)) {
      el.currentTime = Math.max(0, Number.isFinite(el.duration) ? Math.min(time, el.duration) : time);
    }
    return true;
  }

  area(el) {
    const rect = el.getBoundingClientRect();
    return rect.width * rect.height;
  }

  // W23 video: Reset goes to your default (`to`); steps stay in 0.25–4× but
  // never pull a typed speed outside it back in.
  setRate({ delta = 0, reset = false, to = 1 }) {
    const el = this.mainMedia();
    if (!el) {
      return null;
    }
    const low = Math.min(0.25, el.playbackRate);
    const high = Math.max(4, el.playbackRate);
    const rate = reset ? Number(to) || 1 : Math.round(Math.min(high, Math.max(low, el.playbackRate + delta)) * 100) / 100;
    // wave3/speed: the user's speed; the speed control never puts it back.
    this.manager.getExistingActor("WhimsyVideoSpeed")?.userChanged(el, rate);
    el.playbackRate = rate;
    return rate;
  }

  // Capture: the whole scrollable page, in CSS pixels (what Screenshots'
  // full-page bounds are, without its overlay).
  pageBounds() {
    const win = this.contentWindow;
    const left = win.scrollMinX;
    const top = win.scrollMinY;
    const width = win.innerWidth + win.scrollMaxX - left;
    const height = win.innerHeight + win.scrollMaxY - top;
    return { left, top, right: left + width, bottom: top + height, width, height, devicePixelRatio: win.devicePixelRatio };
  }

  // wave7/small: waits for the page to reflow at the narrowed width (or a
  // second), then returns the visible area, the layout width included.
  async portraitBounds(width) {
    const win = this.contentWindow;
    if (win.innerWidth > width + 1) {
      await new Promise(resolve => {
        const done = () => {
          win.removeEventListener("resize", onResize);
          win.clearTimeout(timer);
          resolve();
        };
        const onResize = () => win.innerWidth <= width + 1 && done();
        const timer = win.setTimeout(done, 1000);
        win.addEventListener("resize", onResize);
      });
    }
    await new Promise(resolve => win.requestAnimationFrame(() => win.requestAnimationFrame(resolve)));
    const root = this.document.documentElement;
    const clientWidth = root?.clientWidth || win.innerWidth;
    const clientHeight = root?.clientHeight && root.clientHeight <= win.innerHeight ? root.clientHeight : win.innerHeight;
    const left = win.scrollX;
    const top = win.scrollY;
    return {
      left,
      top,
      right: left + clientWidth,
      bottom: top + clientHeight,
      width: clientWidth,
      height: clientHeight,
      layoutWidth: win.innerWidth,
      devicePixelRatio: win.devicePixelRatio,
    };
  }

  // Keep original nodes (and their listeners), rather than serializing HTML.
  setEditable(on, save = false) {
    const doc = this.document;
    const win = this.contentWindow;
    if (!doc || !win) {
      return false;
    }
    if (on && !this.editObserver) {
      this.editMutations = [];
      this.editOriginalMode = doc.designMode;
      this.editObserver = new win.MutationObserver(records => this.editMutations.push(...records));
      this.editObserver.observe(doc, {
        subtree: true, childList: true, attributes: true,
        attributeOldValue: true, characterData: true, characterDataOldValue: true,
      });
      this.editKeyListener = event => {
        const saveKey = event.key == "Enter" && event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey;
        if (!event.isComposing && (event.key == "Escape" || saveKey)) {
          event.preventDefault();
          event.stopImmediatePropagation();
          this.setEditable(false, saveKey);
          this.sendAsyncMessage("Whimsy:EditingEnded");
        }
      };
      this.editPageHide = () => {
        this.setEditable(false);
        this.sendAsyncMessage("Whimsy:EditingEnded");
      };
      win.addEventListener("keydown", this.editKeyListener, true);
      win.addEventListener("pagehide", this.editPageHide, true);
      doc.designMode = "on";
    } else if (!on && this.editObserver) {
      this.editMutations.push(...this.editObserver.takeRecords());
      this.editObserver.disconnect();
      this.editObserver = null;
      win.removeEventListener("keydown", this.editKeyListener, true);
      win.removeEventListener("pagehide", this.editPageHide, true);
      this.editKeyListener = this.editPageHide = null;
      if (!save) {
        for (const record of this.editMutations.reverse()) {
          if (record.type == "characterData") {
            record.target.data = record.oldValue;
          } else if (record.type == "attributes") {
            if (record.oldValue === null) {
              record.target.removeAttributeNS(record.attributeNamespace, record.attributeName);
            } else {
              record.target.setAttributeNS(record.attributeNamespace, record.attributeName, record.oldValue);
            }
          } else {
            for (const node of record.addedNodes) {
              node.remove();
            }
            for (const node of record.removedNodes) {
              record.target.insertBefore(node, record.nextSibling);
            }
          }
        }
      }
      this.editMutations = null;
      doc.designMode = this.editOriginalMode;
    }
    return !!this.editObserver;
  }

  // Window capture listeners run before any of the page's own (on the
  // document or elements), so stopping propagation there keeps the page's
  // blockers from running; the browser's default actions still happen.
  allowCopy(on) {
    const win = this.contentWindow;
    if (!win) {
      return false;
    }
    if (on && !this.copyGuard) {
      this.copyGuard = event => event.stopImmediatePropagation();
      this.copyKeyGuard = event => {
        if (isCopyKey(event)) {
          event.stopImmediatePropagation();
        }
      };
      for (const type of COPY_EVENTS) {
        win.addEventListener(type, this.copyGuard, true);
      }
      for (const type of COPY_KEY_EVENTS) {
        win.addEventListener(type, this.copyKeyGuard, true);
      }
      win.windowUtils.loadSheetUsingURIString(COPY_SHEET, win.windowUtils.USER_SHEET);
    } else if (!on && this.copyGuard) {
      for (const type of COPY_EVENTS) {
        win.removeEventListener(type, this.copyGuard, true);
      }
      for (const type of COPY_KEY_EVENTS) {
        win.removeEventListener(type, this.copyKeyGuard, true);
      }
      this.copyGuard = null;
      this.copyKeyGuard = null;
      win.windowUtils.removeSheetUsingURIString(COPY_SHEET, win.windowUtils.USER_SHEET);
    }
    return !!this.copyGuard;
  }

  // Translate selection: the selected text (also inside a text field) and
  // the screen point just below it, in CSS pixels.
  selection() {
    const win = this.contentWindow;
    if (!win) {
      return null;
    }
    const field = this.document.activeElement;
    let text = "";
    let rect = null;
    if (field && (HTMLTextAreaElement.isInstance(field) || HTMLInputElement.isInstance(field))) {
      try {
        text = field.value.substring(field.selectionStart, field.selectionEnd);
      } catch (e) {
        // An input type without a text selection.
      }
      rect = field.getBoundingClientRect();
    }
    // W10-63: whether it's the page's own text (a text fragment can link
    // to it) rather than a field's.
    const inField = !!text;
    if (!text) {
      const selection = win.getSelection();
      text = selection?.toString() ?? "";
      rect = text && selection.rangeCount ? selection.getRangeAt(0).getBoundingClientRect() : null;
    }
    text = text.trim();
    if (!text || !rect) {
      return null;
    }
    return { text, x: win.mozInnerScreenX + rect.left, y: win.mozInnerScreenY + rect.bottom, inField };
  }

  // Reading time: how much text the article has (its <article> or <main>
  // when it marks one, else the body) and its language.
  readingLength() {
    const doc = this.document;
    const root = doc?.querySelector("article") ?? doc?.querySelector("main, [role=main]") ?? doc?.body;
    const text = root?.innerText ?? root?.textContent ?? "";
    return { length: text.replace(/\s+/g, " ").trim().length, lang: doc?.documentElement.lang || "" };
  }

  // Follower tabs: while this page is a follower split's source, a plain
  // left-click on a link is redirected to the follower pane instead of
  // navigating here. A modified click (new tab/window) or one the page
  // already handled is left alone.
  setFollowerSource(on) {
    const win = this.contentWindow;
    if (!win) {
      return;
    }
    if (on && !this.followerLinkGuard) {
      this.followerLinkGuard = event => this.onFollowerClick(event);
      win.addEventListener("click", this.followerLinkGuard, true);
    } else if (!on && this.followerLinkGuard) {
      win.removeEventListener("click", this.followerLinkGuard, true);
      this.followerLinkGuard = null;
    }
  }

  onFollowerClick(event) {
    // wave9/secfix (security-full-1 L2): only the person's own clicks; a
    // page's synthetic click must not drive the follower pane.
    if (!event.isTrusted || event.defaultPrevented || event.button != 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) {
      return;
    }
    const link = event.target?.closest?.("a[href]");
    if (!link || link.target == "_blank" || link.protocol == "javascript:") {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    this.sendAsyncMessage("Whimsy:FollowLink", { url: link.href });
  }
}
