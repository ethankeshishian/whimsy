/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// W32 parity: an engine page's right-click opens Gecko's own context menu
// (nsContextMenu on #contentAreaContextMenu), with the rows a Firefox tab
// shows for the same spot, the way ContextMenuParent opens it for a Gecko
// page. The engine (WebKit or Chromium) cancels its own menu and reports what
// was right-clicked as a "contextmenu" event:
//
//   {x, y,                 the point, in the engine view's points
//    linkURL, linkText, titleText,
//    srcURL, mediaType,    "image", "video", "audio", "canvas", or ""
//    hasImageContents,
//    pageURL, frameURL, charset, inFrame,
//    selectionText, isEditable, isPassword,
//    spellCheck, misspelledWord, suggestions,
//    edit: {undo, redo, cut, copy, paste, delete, selectAll},
//    media: {paused, muted, loop, controls, error, hasAudio}}
//
// Rows that act on the page go back to the engine: edit commands through
// editCommand(), media commands through a script at the point, spelling
// through the engine's own checker. Rows that read the page itself (Save Page
// As…, View Page Source) load its address in Gecko. Rows that need Gecko's
// DOM (Inspect, Take Screenshot, Print Selection, text recognition) aren't
// shown on an engine page.

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  NetUtil: "resource://gre/modules/NetUtil.sys.mjs",
  PrivateBrowsingUtils: "resource://gre/modules/PrivateBrowsingUtils.sys.mjs",
});

// Gecko's edit commands and the engine command each one sends.
const EDIT_COMMANDS = {
  cmd_undo: "undo",
  cmd_redo: "redo",
  cmd_cut: "cut",
  cmd_copy: "copy",
  cmd_paste: "paste",
  cmd_pasteNoFormatting: "pasteNoFormatting",
  cmd_delete: "delete",
  cmd_selectAll: "selectAll",
};

// Which "edit" flag enables each command.
const EDIT_FLAGS = {
  cmd_undo: "undo",
  cmd_redo: "redo",
  cmd_cut: "cut",
  cmd_copy: "copy",
  cmd_paste: "paste",
  cmd_pasteNoFormatting: "paste",
  cmd_delete: "delete",
  cmd_selectAll: "selectAll",
};

// Rows that need Gecko's own DOM of the page.
const GECKO_DOM_ROWS = [
  "context-take-screenshot",
  "context-inspect",
  "context-inspect-a11y",
  "context-imagetext",
  "context-print-selection",
  "context-viewpartialsource-selection",
  "context-video-saveimage",
  "context-setDesktopBackground",
];

function safeNewURI(spec) {
  if (!spec || typeof spec != "string") {
    return null;
  }
  try {
    return Services.io.newURI(spec);
  } catch {
    return null;
  }
}

function str(value) {
  return typeof value == "string" ? value : "";
}

// The script a media command runs in the page: the <video> or <audio> at
// the right-clicked point.
function mediaScript(x, y, command, data) {
  const args = JSON.stringify({ x, y, command, data });
  return `(() => {
    const { x, y, command, data } = ${args};
    const at = document.elementFromPoint(x, y);
    let m = at && at.closest ? at.closest("video, audio") : null;
    if (!m) {
      m = [...document.querySelectorAll("video, audio")].find(el => {
        const r = el.getBoundingClientRect();
        return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
      });
    }
    if (!m) {
      return false;
    }
    switch (command) {
      case "play": m.play(); break;
      case "pause": m.pause(); break;
      case "mute": m.muted = true; break;
      case "unmute": m.muted = false; break;
      case "loop": m.loop = !m.loop; break;
      case "playbackRate": m.playbackRate = data; break;
      case "showcontrols": m.controls = true; break;
      case "hidecontrols": m.controls = false; break;
      case "fullscreen": m.requestFullscreen?.(); break;
      case "pictureinpicture": m.requestPictureInPicture?.(); break;
    }
    return true;
  })()`;
}

export const WhimsyEngineContextMenu = {
  // The menu shown for an engine page in each window: {tab, state, svc, data}.
  _open: new WeakMap(),

  // Opens Gecko's context menu for an engine page's right-click.
  open(tab, state, svc, data) {
    const win = state?.win;
    if (!win || win.closed || !tab.selected || state.geckoPage || !svc) {
      return false;
    }
    const browser = state.browser;
    const wgp = browser?.browsingContext?.currentWindowGlobal;
    const popup = win.document.getElementById("contentAreaContextMenu");
    if (!wgp || !popup || !win.nsContextMenu) {
      return false;
    }
    const pageURI =
      safeNewURI(str(data.pageURL)) || state.uri || safeNewURI(state.url);
    if (!pageURI) {
      return false;
    }
    const attrs = browser.browsingContext.originAttributes;
    const principal =
      Services.scriptSecurityManager.createContentPrincipal(pageURI, attrs);
    const ReferrerInfo = Components.Constructor(
      "@mozilla.org/referrer-info;1",
      "nsIReferrerInfo",
      "init"
    );
    const referrerInfo = new ReferrerInfo(
      Ci.nsIReferrerInfo.STRICT_ORIGIN_WHEN_CROSS_ORIGIN,
      true,
      pageURI
    );

    const linkURL = str(data.linkURL);
    const linkURI = safeNewURI(linkURL);
    const linkProtocol = linkURI?.scheme || "";
    const mediaType = str(data.mediaType);
    const srcURL = str(data.srcURL);
    const onImage = mediaType == "image" && !!srcURL;
    const onVideo = mediaType == "video" && !!srcURL;
    const onAudio = mediaType == "audio" && !!srcURL;
    const editable = !!data.isEditable;
    const selectionText = str(data.selectionText);
    const misspelling = str(data.misspelledWord);
    const suggestions = Array.isArray(data.suggestions)
      ? data.suggestions.filter(s => typeof s == "string")
      : [];
    const spellCheck = editable && !!data.spellCheck;
    const media = data.media || {};
    const scale = win.devicePixelRatio || 1;
    const screenX = browser.screenX + (Number(data.x) || 0);
    const screenY = browser.screenY + (Number(data.y) || 0);

    // ContextMenuChild sends a stand-in for the clicked element; the media
    // rows read these.
    const target = {
      ownerDocument: { fullscreen: false, contentType: "text/html" },
      paused: media.paused !== false,
      ended: false,
      muted: !!media.muted,
      loop: !!media.loop,
      controls: !!media.controls,
      duration: 1,
      readyState: 4,
      playbackRate: 1,
      error: media.error ? {} : null,
      networkState: 1,
      NETWORK_NO_SOURCE: 3,
    };

    const context = {
      shouldDisplay: true,
      timeStamp: ChromeUtils.now(),
      screenXDevPx: screenX * scale,
      screenYDevPx: screenY * scale,
      inputSource: win.MouseEvent.MOZ_SOURCE_MOUSE,
      target,
      targetIdentifier: 0,
      link: null,
      linkURL: linkURI ? linkURL : "",
      linkTextStr: str(data.linkText) || (linkURI ? selectionText : ""),
      linkProtocol,
      linkDownload: "",
      onLink: !!linkURI,
      onMailtoLink: linkProtocol == "mailto",
      onTelLink: linkProtocol == "tel" || linkProtocol == "callto",
      onMozExtLink: linkProtocol == "moz-extension",
      onSaveableLink:
        !!linkURI &&
        !["mailto", "javascript", "news", "snews", "tel", "callto"].includes(
          linkProtocol
        ),
      onImage,
      onLoadedImage: onImage,
      onCompletedImage: onImage,
      onVideo,
      onAudio,
      onCanvas: false,
      onDRMMedia: false,
      onPiPVideo: false,
      mediaURL: onImage || onVideo || onAudio ? srcURL : "",
      originalMediaURL: onImage || onVideo || onAudio ? srcURL : "",
      onEditable: editable,
      onTextInput: editable,
      onNumeric: false,
      onSearchField: false,
      onPassword: false,
      passwordRevealed: false,
      onSpellcheckable: spellCheck,
      canSpellCheck: spellCheck,
      shouldInitInlineSpellCheckerUINoChildren: spellCheck,
      hasBGImage: false,
      hasMultipleBGImages: false,
      isDesignMode: false,
      inFrame: false,
      inPDFViewer: false,
      inSrcdocFrame: false,
      inSyntheticDoc: false,
      hasTextFragments: false,
      principal,
      storagePrincipal: principal,
      frameID: 0,
      frameOuterWindowID: wgp.outerWindowId,
      frameBrowsingContextID: wgp.browsingContext.id,
    };

    const spellInfo = spellCheck
      ? {
          canSpellCheck: true,
          initialSpellCheckPending: false,
          enableRealTimeSpell: true,
          overMisspelling: !!misspelling,
          misspelling,
          spellSuggestions: misspelling ? suggestions : [],
          currentDictionaries: [],
          dictionaryList: [],
        }
      : null;

    const entry = { tab, state, svc, data, id: state.id };
    const actor = this._actorFor(entry, wgp, misspelling);

    win.nsContextMenu.contentData = {
      context,
      browser,
      actor,
      editFlags: 0,
      spellInfo,
      principal,
      storagePrincipal: principal,
      documentURIObject: pageURI,
      docLocation: pageURI.spec,
      charSet: str(data.charset) || "UTF-8",
      referrerInfo,
      frameReferrerInfo: referrerInfo,
      linkReferrerInfo: referrerInfo,
      contentType: "text/html",
      contentDisposition: null,
      frameID: 0,
      frameOuterWindowID: wgp.outerWindowId,
      frameBrowsingContext: wgp.browsingContext,
      selectionInfo: {
        text: selectionText.trim().slice(0, 150),
        fullText: selectionText,
        docSelectionIsCollapsed: !selectionText,
        isDocumentLevelSelection: !editable,
        linkURL: null,
        linkText: "",
      },
      disableSetDesktopBackground: true,
      showRelay: false,
      loginFillInfo: null,
      userContextId: attrs.userContextId,
      webExtContextData: null,
      cookieJarSettings: wgp.cookieJarSettings,
    };
    this._open.set(win, entry);

    const event = new win.PointerEvent("contextmenu", {
      bubbles: true,
      cancelable: true,
      screenX,
      screenY,
      button: 2,
      pointerType: "mouse",
    });
    popup.openPopupAtScreen(screenX, screenY, true, event);
    return true;
  },

  // The actor nsContextMenu talks to: the parked browser's window global
  // for what Gecko keeps (its process and browsing context), the engine for
  // what acts on the page.
  _actorFor(entry, wgp, misspelling) {
    const edit = (command, arg = "") => {
      if (entry.state.id != entry.id) {
        return;
      }
      try {
        entry.svc.editCommand(entry.id, command, arg);
      } catch (e) {
        console.error("WhimsyEngineContextMenu: edit command failed", e);
      }
    };
    const spellActor = {
      registerDestructionObserver() {},
      unregisterDestructionObserver() {},
      uninit() {},
      selectDictionaries() {},
      toggleEnabled() {},
      replaceMisspelling({ suggestion }) {
        edit("replaceMisspelling", suggestion);
      },
      // Gecko's Add to Dictionary puts the word in Firefox's personal
      // dictionary, then asks for a recheck: the engine learns it too.
      recheckSpelling() {
        if (!misspelling) {
          return;
        }
        try {
          const dict = Cc[
            "@mozilla.org/spellchecker/personaldictionary;1"
          ].getService(Ci.mozIPersonalDictionary);
          if (dict.check(misspelling, "")) {
            edit("addToDictionary", misspelling);
          }
        } catch {}
      },
    };
    const manager = {
      get domProcess() {
        return wgp.domProcess;
      },
      get browsingContext() {
        return wgp.browsingContext;
      },
      get documentPrincipal() {
        return wgp.documentPrincipal;
      },
      getActor(name) {
        return name == "InlineSpellChecker" ? spellActor : wgp.getActor(name);
      },
    };
    const none = () => Promise.resolve(null);
    return {
      whimsyEngine: true,
      manager,
      get browsingContext() {
        return wgp.browsingContext;
      },
      hiding() {},
      mediaCommand: (_target, command, data) => {
        if (entry.state.id != entry.id) {
          return;
        }
        entry.svc
          .evaluate(
            entry.id,
            mediaScript(
              Number(entry.data.x) || 0,
              Number(entry.data.y) || 0,
              command,
              data
            )
          )
          .catch(() => {});
      },
      reloadImage() {},
      reloadFrame() {},
      toggleRevealPassword() {},
      useRelayMask() {},
      getFrameTitle: none,
      getImageText: none,
      canvasToBlobURL: none,
      saveVideoFrameAsImage: none,
      setAsDesktopBackground: none,
      getSearchFieldEngineData: none,
      getTextDirective: none,
      removeAllTextFragments: none,
    };
  },

  // The engine menu this window shows now, or null.
  _current(win) {
    const entry = this._open.get(win);
    const actor = win.gContextMenu?.actor;
    if (!entry || !actor?.whimsyEngine) {
      return null;
    }
    if (entry.state.id != entry.id || entry.state.geckoPage) {
      return null;
    }
    return entry;
  },

  // Copies the image at aURL (loaded by Gecko, as Firefox's Copy Image
  // would read it) to the clipboard.
  async _copyImage(url, principal) {
    const uri = safeNewURI(url);
    if (!uri) {
      return;
    }
    const channel = lazy.NetUtil.newChannel({
      uri,
      loadingPrincipal: principal,
      securityFlags: Ci.nsILoadInfo.SEC_ALLOW_CROSS_ORIGIN_SEC_CONTEXT_IS_NULL,
      contentPolicyType: Ci.nsIContentPolicy.TYPE_INTERNAL_IMAGE,
    });
    const imgTools = Cc["@mozilla.org/image/tools;1"].getService(Ci.imgITools);
    const image = await new Promise((resolve, reject) => {
      imgTools.decodeImageFromChannelAsync(
        uri,
        channel,
        (img, status) =>
          Components.isSuccessCode(status) && img
            ? resolve(img)
            : reject(new Error(`image load failed: ${status}`)),
        null
      );
    });
    const trans = Cc["@mozilla.org/widget/transferable;1"].createInstance(
      Ci.nsITransferable
    );
    trans.init(null);
    trans.addDataFlavor("application/x-moz-nativeimage");
    trans.setTransferData("application/x-moz-nativeimage", image);
    Services.clipboard.setData(trans, null, Ci.nsIClipboard.kGlobalClipboard);
  },

  // Rows that act on the page, sent to the engine instead of the parked
  // browser. True when the command was handled here.
  _onCommand(win, event) {
    const entry = this._current(win);
    if (!entry) {
      return false;
    }
    const id = event.target?.id;
    const menu = win.gContextMenu;
    if (EDIT_COMMANDS[id]) {
      // Only the rows of this menu: the Edit menu and shortcuts edit what
      // has focus, as before.
      const source = event.sourceEvent?.target;
      if (!source?.closest?.("#contentAreaContextMenu")) {
        return false;
      }
      entry.svc.editCommand(entry.id, EDIT_COMMANDS[id], "");
      return true;
    }
    switch (id) {
      case "context-copyimage-contents":
        this._copyImage(menu.mediaURL, menu.principal).catch(e =>
          console.error("WhimsyEngineContextMenu: copy image failed", e)
        );
        return true;
      case "context-savepage":
        win.saveURL(
          entry.state.url,
          null,
          entry.state.title || null,
          null,
          false,
          false,
          menu.contentData?.referrerInfo ?? null,
          menu.contentData?.cookieJarSettings ?? null,
          null,
          lazy.PrivateBrowsingUtils.isBrowserPrivate(entry.state.browser),
          menu.principal
        );
        return true;
      case "context-viewsource":
        win.openTrustedLinkIn(`view-source:${entry.state.url}`, "tab", {
          relatedToCurrent: true,
        });
        return true;
    }
    return false;
  },

  // After nsContextMenu built the rows: edit rows follow what the engine
  // allows (Gecko's own check reads the parked, empty page), and rows that
  // need Gecko's DOM of the page are hidden.
  _onPopupShowing(win, event) {
    if (event.target.id != "contentAreaContextMenu") {
      return;
    }
    const entry = this._current(win);
    if (!entry) {
      return;
    }
    const doc = win.document;
    const flags = entry.data.edit || {};
    for (const [command, flag] of Object.entries(EDIT_FLAGS)) {
      const el = doc.getElementById(command);
      if (el) {
        el.toggleAttribute("disabled", !flags[flag]);
      }
    }
    for (const id of GECKO_DOM_ROWS) {
      const row = doc.getElementById(id);
      if (row) {
        row.hidden = true;
      }
    }
  },

  _onPopupHidden(win, event) {
    if (event.target.id != "contentAreaContextMenu" || !this._open.has(win)) {
      return;
    }
    this._open.delete(win);
    // Gecko's edit commands go back to what has focus.
    try {
      win.goUpdateGlobalEditMenuItems(true);
    } catch {}
  },

  initWindow(win) {
    const doc = win.document;
    const popup = doc.getElementById("contentAreaContextMenu");
    if (!popup) {
      return;
    }
    const onCommand = event => {
      let handled = false;
      try {
        handled = this._onCommand(win, event);
      } catch (e) {
        console.error("WhimsyEngineContextMenu: command failed", e);
      }
      if (handled) {
        event.stopPropagation();
        event.preventDefault();
      }
    };
    const onShowing = event => this._onPopupShowing(win, event);
    const onHidden = event => this._onPopupHidden(win, event);
    doc.addEventListener("command", onCommand, true);
    popup.addEventListener("popupshowing", onShowing);
    popup.addEventListener("popuphidden", onHidden);
    win.addEventListener(
      "unload",
      () => {
        doc.removeEventListener("command", onCommand, true);
        popup.removeEventListener("popupshowing", onShowing);
        popup.removeEventListener("popuphidden", onHidden);
        this._open.delete(win);
      },
      { once: true }
    );
  },
};
