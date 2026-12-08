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
// editCommand(), media, frame, canvas, and password rows through a script in
// the right-clicked frame (evaluateInFrame), spelling through the engine's
// own checker, and the Save rows through the engine's downloads (its cookies).
// Save Page As… and View Page Source load the address in Gecko. Rows that
// need Gecko's DOM (Inspect, Take Screenshot, Print Selection, Print Frame,
// Page Info, text recognition) aren't shown on an engine page.

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  clearTimeout: "resource://gre/modules/Timer.sys.mjs",
  NetUtil: "resource://gre/modules/NetUtil.sys.mjs",
  PrivateBrowsingUtils: "resource://gre/modules/PrivateBrowsingUtils.sys.mjs",
  setTimeout: "resource://gre/modules/Timer.sys.mjs",
  WhimsyEngineTabs: "resource:///modules/whimsy/WhimsyEngineTabs.sys.mjs",
});

// How long the menu waits for the page to say what was right-clicked.
const PROBE_TIMEOUT_MS = 300;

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
  "context-printframe",
  "print-frame-sep",
  "context-viewframeinfo",
  "context-frameOsPid",
];

// The right-clicked element, in the frame's script: evaluateInFrame's
// whimsyContextTarget(), else what is at the point.
function targetScript(x, y) {
  return `(() => {
    let t = whimsyContextTarget();
    if (t && t.nodeType != 1) {
      t = t.parentElement;
    }
    return t || document.elementFromPoint(${Number(x) || 0}, ${Number(y) || 0});
  })()`;
}

// What the engine's menu event can't say: a password field (and whether
// Whimsy revealed it), a canvas, and the frame's title and type.
function probeScript(x, y) {
  return `(() => {
    const el = ${targetScript(x, y)};
    const field = el && el.closest ? el.closest("input") : null;
    const revealed = !!field && !!field.__whimsyRevealed && field.type == "text";
    return JSON.stringify({
      password: !!field && (field.type == "password" || revealed),
      revealed,
      canvas: !!(el && el.closest && el.closest("canvas")),
      title: document.title,
      contentType: document.contentType,
    });
  })()`;
}

function revealScript(x, y) {
  return `(() => {
    const el = ${targetScript(x, y)};
    const f = el && el.closest ? el.closest("input") : null;
    if (!f) {
      return false;
    }
    if (f.type == "password") {
      f.__whimsyRevealed = true;
      f.type = "text";
    } else if (f.__whimsyRevealed) {
      f.__whimsyRevealed = false;
      f.type = "password";
    }
    return true;
  })()`;
}

// The right-clicked canvas as a PNG data: URL ("" when the page tainted it).
function canvasScript(x, y) {
  return `(() => {
    const el = ${targetScript(x, y)};
    const c = el && el.closest ? el.closest("canvas") : null;
    try {
      return c ? c.toDataURL("image/png") : "";
    } catch {
      return "";
    }
  })()`;
}

function dataURLBytes(url) {
  const comma = url.indexOf(",");
  if (!url.startsWith("data:") || comma < 0) {
    throw new Error("not a data: URL");
  }
  const binary = atob(url.slice(comma + 1));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

function isWebURL(uri) {
  return !!uri && (uri.schemeIs("http") || uri.schemeIs("https"));
}

// Words the menu's Add to Dictionary taught the engines, for its Undo.
const gLearnedWords = new Set();

function personalDictionary() {
  return Cc["@mozilla.org/spellchecker/personaldictionary;1"].getService(
    Ci.mozIPersonalDictionary
  );
}

// The engine's misspelled word, unless Firefox's personal dictionary has it
// (the engine's checker, macOS's, may not know it).
function misspellingOf(data) {
  const word = str(data.misspelledWord);
  try {
    return word && personalDictionary().check(word, "") ? "" : word;
  } catch {
    return word;
  }
}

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

// The script a media command runs in the frame: the right-clicked <video>
// or <audio>.
function mediaScript(x, y, command, data) {
  const args = JSON.stringify({ x, y, command, data });
  return `(() => {
    const { x, y, command, data } = ${args};
    const at = ${targetScript(x, y)};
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

  // The last right-click's steps, for a menu that didn't show: where it
  // stopped (a test's failure message reads it).
  lastSteps: [],

  _trace(step, detail = {}) {
    this.lastSteps.push({ step, at: Date.now(), ...detail });
    if (this.lastSteps.length > 24) {
      this.lastSteps.splice(0, this.lastSteps.length - 24);
    }
  },

  // Opens Gecko's context menu for an engine page's right-click, once the
  // right-clicked frame said what is there (or didn't in time).
  open(tab, state, svc, data) {
    const win = state?.win;
    this._trace("asked", {
      selected: tab.selected,
      geckoPage: state?.geckoPage || "",
      link: !!data?.linkURL,
      editable: !!data?.isEditable,
      misspelled: str(data?.misspelledWord),
      spellLookup: data?.spellLookup,
      spellLanguage: data?.spellLanguage,
      x: data?.x,
      y: data?.y,
      seq: data?.seq,
    });
    if (!win || win.closed || !tab.selected || state.geckoPage || !svc) {
      return false;
    }
    const id = state.id;
    this._probe(svc, id, data).then(probe => {
      this._trace("probed", { same: state.id == id });
      if (state.id == id) {
        this._trace(this._show(tab, state, svc, data, probe) === false ? "refused" : "shown", {
          selected: tab.selected,
          geckoPage: state.geckoPage || "",
        });
      }
    });
    return true;
  },

  async _probe(svc, id, data) {
    let timer;
    try {
      const reply = await Promise.race([
        svc.evaluateInFrame(id, str(data.frameKey), probeScript(data.x, data.y)),
        new Promise(resolve => {
          timer = lazy.setTimeout(() => resolve(""), PROBE_TIMEOUT_MS);
        }),
      ]);
      return reply ? JSON.parse(reply) : {};
    } catch {
      return {};
    } finally {
      lazy.clearTimeout(timer);
    }
  },

  _show(tab, state, svc, data, probe) {
    const win = state?.win;
    if (!win || win.closed || !tab.selected || state.geckoPage) {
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
    const { inFrame, frameURI, onCanvas, onPassword, revealed, contentType } =
      this._probed(data, probe, pageURI);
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
    const misspelling = misspellingOf(data);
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
      ownerDocument: {
        fullscreen: false,
        contentType,
      },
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
      onCanvas,
      onDRMMedia: false,
      onPiPVideo: false,
      mediaURL: onImage || onVideo || onAudio ? srcURL : "",
      originalMediaURL: onImage || onVideo || onAudio ? srcURL : "",
      // nsContextMenu reads `mediaURL || bgImageURL` and then calls string
      // methods on it, so both must be strings, as ContextMenuChild sends.
      bgImageURL: "",
      imageDescURL: "",
      imageInfo: null,
      onEditable: editable,
      onTextInput: editable,
      onNumeric: false,
      onSearchField: false,
      onPassword,
      passwordRevealed: revealed,
      onSpellcheckable: spellCheck,
      canSpellCheck: spellCheck,
      shouldInitInlineSpellCheckerUINoChildren: spellCheck,
      hasBGImage: false,
      hasMultipleBGImages: false,
      isDesignMode: false,
      inFrame,
      inTabBrowser: true,
      inWebExtBrowser: false,
      inAboutDevtoolsToolbox: false,
      isSponsoredLink: false,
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
      ? this._spellInfo(svc, state.id, misspelling, suggestions)
      : null;

    const entry = {
      tab,
      state,
      svc,
      data,
      probe,
      id: state.id,
      frameKey: str(data.frameKey),
      frameURI,
    };
    const actor = this._actorFor(entry, wgp, misspelling);

    win.nsContextMenu.contentData = {
      context,
      browser,
      actor,
      editFlags: 0,
      spellInfo,
      principal,
      storagePrincipal: principal,
      documentURIObject: frameURI,
      docLocation: frameURI.spec,
      charSet: str(data.charset) || "UTF-8",
      referrerInfo,
      frameReferrerInfo: referrerInfo,
      linkReferrerInfo: referrerInfo,
      contentType,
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
    this._trace("opening", { popup: popup.state });
    popup.openPopupAtScreen(screenX, screenY, true, event);
    return true;
  },

  // What the engine's event and the frame's probe say about the target.
  _probed(data, probe, pageURI) {
    const inFrame = !!data.inFrame;
    const mediaType = str(data.mediaType);
    const onPassword = !!probe.password || !!data.isPassword;
    return {
      inFrame,
      frameURI: (inFrame && safeNewURI(str(data.frameURL))) || pageURI,
      onCanvas: mediaType == "canvas" || (!mediaType && !!probe.canvas),
      onPassword,
      revealed: onPassword && !!probe.revealed,
      contentType: str(probe.contentType) || "text/html",
    };
  },

  // What Gecko's spelling rows show: the misspelling and its suggestions,
  // and the engine checker's languages.
  _spellInfo(svc, id, misspelling, suggestions) {
    let languages = {};
    try {
      languages = JSON.parse(svc.spellLanguages(id)) || {};
    } catch {}
    return {
      canSpellCheck: true,
      initialSpellCheckPending: false,
      enableRealTimeSpell: true,
      overMisspelling: !!misspelling,
      misspelling,
      spellSuggestions: misspelling ? suggestions : [],
      currentDictionaries: Array.isArray(languages.current)
        ? languages.current
        : [],
      dictionaryList: Array.isArray(languages.list) ? languages.list : [],
    };
  },

  // Runs aScript in the right-clicked frame; resolves to its string result.
  _inFrame(entry, script) {
    if (entry.state.id != entry.id) {
      return Promise.reject(new Error("the engine tab changed"));
    }
    return entry.svc.evaluateInFrame(entry.id, entry.frameKey, script);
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
      selectDictionaries({ localeCodes }) {
        if (entry.state.id != entry.id) {
          return;
        }
        try {
          entry.svc.setSpellLanguages(
            entry.id,
            JSON.stringify(Array.isArray(localeCodes) ? localeCodes : [])
          );
        } catch (e) {
          console.error("WhimsyEngineContextMenu: languages failed", e);
        }
      },
      toggleEnabled() {},
      replaceMisspelling({ suggestion }) {
        edit("replaceMisspelling", suggestion);
      },
      // Gecko's Add to Dictionary (and its Undo) changes Firefox's personal
      // dictionary, then asks for a recheck: the engine follows it.
      recheckSpelling() {
        try {
          const dict = personalDictionary();
          for (const word of [...gLearnedWords]) {
            if (!dict.check(word, "")) {
              gLearnedWords.delete(word);
              edit("removeFromDictionary", word);
            }
          }
          if (misspelling && dict.check(misspelling, "")) {
            gLearnedWords.add(misspelling);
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
        this._inFrame(
          entry,
          mediaScript(
            Number(entry.data.x) || 0,
            Number(entry.data.y) || 0,
            command,
            data
          )
        ).catch(() => {});
      },
      reloadImage() {},
      reloadFrame: () => {
        this._inFrame(entry, "(location.reload(), true)").catch(() => {});
      },
      toggleRevealPassword: () => {
        this._inFrame(entry, revealScript(entry.data.x, entry.data.y)).catch(
          () => {}
        );
      },
      useRelayMask() {},
      getFrameTitle: () => Promise.resolve(str(entry.probe.title)),
      getImageText: none,
      canvasToBlobURL: none,
      canvasToBlob: async () => {
        const url = await this._canvasURL(entry);
        return { arrayBuffer: async () => dataURLBytes(url) };
      },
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

  async _canvasURL(entry) {
    const url = await this._inFrame(
      entry,
      canvasScript(entry.data.x, entry.data.y)
    );
    if (!url) {
      throw new Error("the canvas can't be read");
    }
    return url;
  },

  _setClipboardImage(image) {
    const trans = Cc["@mozilla.org/widget/transferable;1"].createInstance(
      Ci.nsITransferable
    );
    trans.init(null);
    trans.addDataFlavor("application/x-moz-nativeimage");
    trans.setTransferData("application/x-moz-nativeimage", image);
    Services.clipboard.setData(trans, null, Ci.nsIClipboard.kGlobalClipboard);
  },

  // Copy Image: the engine downloads the image with the page's cookies, and
  // the copy decodes it. Gecko loads it itself if the engine can't.
  async _copyEngineImage(entry, url, principal) {
    let fetched = null;
    try {
      fetched = await lazy.WhimsyEngineTabs.startEngineDownload(
        entry.state,
        "fetch",
        url
      );
    } catch {}
    if (!fetched) {
      await this._copyImage(url, principal);
      return;
    }
    try {
      const bytes = await IOUtils.read(fetched.path);
      const imgTools = Cc["@mozilla.org/image/tools;1"].getService(
        Ci.imgITools
      );
      const image = imgTools.decodeImageFromArrayBuffer(
        bytes.buffer,
        fetched.mime || "image/png"
      );
      this._setClipboardImage(image);
    } finally {
      IOUtils.remove(fetched.path, { ignoreAbsent: true }).catch(() => {});
    }
  },

  // Save Link As…, Save Image As…, and the rest: the engine downloads with
  // the page's cookies, and Firefox's Save dialog asks where.
  _saveThroughEngine(entry, url) {
    lazy.WhimsyEngineTabs.startEngineDownload(entry.state, "saveas", url).catch(
      e => console.error("WhimsyEngineContextMenu: save failed", e)
    );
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
    this._setClipboardImage(image);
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
      // Only the rows of this menu. WhimsyEngineTabs routes the Edit menu and
      // shortcuts separately, gated on the native engine holding focus.
      const source = event.sourceEvent?.target;
      if (!source?.closest?.("#contentAreaContextMenu")) {
        return false;
      }
      entry.svc.editCommand(entry.id, EDIT_COMMANDS[id], "");
      return true;
    }
    const failed = what => e =>
      console.error(`WhimsyEngineContextMenu: ${what} failed`, e);
    const isPrivate = lazy.PrivateBrowsingUtils.isBrowserPrivate(
      entry.state.browser
    );
    switch (id) {
      case "context-copyimage-contents":
        if (menu.onCanvas) {
          return false;
        }
        this._copyEngineImage(entry, menu.mediaURL, menu.principal).catch(
          failed("copy image")
        );
        return true;
      case "context-saveimage":
        if (menu.onCanvas) {
          this._canvasURL(entry)
            .then(url =>
              win.internalSave(
                url,
                null,
                null,
                "canvas.png",
                null,
                "image/png",
                true,
                "SaveImageTitle",
                null,
                menu.contentData?.referrerInfo ?? null,
                menu.contentData?.cookieJarSettings ?? null,
                null,
                false,
                null,
                isPrivate,
                Services.scriptSecurityManager.getSystemPrincipal()
              )
            )
            .catch(failed("save canvas"));
          return true;
        }
        if (menu.mediaURL) {
          this._saveThroughEngine(entry, menu.mediaURL);
        }
        return true;
      case "context-savevideo":
      case "context-saveaudio":
        if (menu.mediaURL) {
          this._saveThroughEngine(entry, menu.mediaURL);
        }
        return true;
      case "context-savelink":
        if (menu.linkURL) {
          this._saveThroughEngine(entry, menu.linkURL);
        }
        return true;
      case "context-saveframe":
        if (isWebURL(entry.frameURI)) {
          this._saveThroughEngine(entry, entry.frameURI.spec);
        }
        return true;
      case "context-viewimage":
        if (!menu.onCanvas) {
          return false;
        }
        this._canvasURL(entry)
          .then(url =>
            win.openTrustedLinkIn(url, "tab", { relatedToCurrent: true })
          )
          .catch(failed("view canvas"));
        return true;
      case "context-showonlythisframe":
        if (isWebURL(entry.frameURI)) {
          lazy.WhimsyEngineTabs.loadURLInTab(entry.tab, entry.frameURI.spec, {
            waitForLoad: false,
          }).catch(failed("show only this frame"));
        }
        return true;
      case "context-viewframesource":
        win.openTrustedLinkIn(`view-source:${entry.frameURI.spec}`, "tab", {
          relatedToCurrent: true,
        });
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
          isPrivate,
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
    const onShowing = event => {
      if (event.target == popup) {
        this._trace("popupshowing", {
          prevented: event.defaultPrevented,
          display: win.gContextMenu?.shouldDisplay,
          ours: !!this._current(win),
        });
      }
      this._onPopupShowing(win, event);
    };
    const onHidden = event => {
      if (event.target == popup) {
        this._trace("popuphidden");
      }
      this._onPopupHidden(win, event);
    };
    const onHiding = event => {
      if (event.target == popup) {
        this._trace("popuphiding", { stack: new Error().stack?.split("\n").slice(1, 6).join(" < ") });
      }
    };
    popup.addEventListener("popuphiding", onHiding);
    doc.addEventListener("command", onCommand, true);
    popup.addEventListener("popupshowing", onShowing);
    popup.addEventListener("popuphidden", onHidden);
    win.addEventListener(
      "unload",
      () => {
        doc.removeEventListener("command", onCommand, true);
        popup.removeEventListener("popupshowing", onShowing);
        popup.removeEventListener("popuphidden", onHidden);
        popup.removeEventListener("popuphiding", onHiding);
        this._open.delete(win);
      },
      { once: true }
    );
  },
};
