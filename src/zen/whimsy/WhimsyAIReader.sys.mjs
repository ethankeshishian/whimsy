/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// AI v1: page text for the AI features, through Firefox's own PageExtractor
// actor (the one Firefox's AI features use; it isn't behind any AI pref).
//   - readTab: the text of a page that's open (Ask on Page).
//   - readUrl: loads a page in a hidden browser and reads it once its
//     scripts have run (5-second previews, Watch a page). Unlike
//     PageExtractor's own headless reader, it runs in the space's container
//     with the person's cookies (the user asked for "the logged-in
//     session"), and keeps the visit out of history and the media session.
//     Previews nobody asked for (resting on a search result) are read
//     `anonymous`: in Firefox's internal thumbnail container, without the
//     person's cookies, and never on local or private-network hosts
//     (security M5). The address each of their requests actually connects
//     to must be public too, so a public name that resolves to a private
//     address (DNS rebinding) is refused as well.

import { clearTimeout, setTimeout } from "resource://gre/modules/Timer.sys.mjs";

// NS_ERROR_DOM_COOP_FAILED (not in Cr).
const COOP_FAILED = 0x80530411;
// The hidden page's sandbox: auxiliary and top-level navigation, forms,
// pointer lock, automatic features, modals, orientation lock, presentation,
// storage access, downloads, custom protocols.
const SANDBOX_FLAGS =
  0x2 | 0x4 | 0x20 | 0x40 | 0x100 | 0x800 | 0x2000 | 0x4000 | 0x8000 | 0x10000 | 0x40000;
const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  ContextualIdentityService: "moz-src:///toolkit/components/contextualidentity/ContextualIdentityService.sys.mjs",
  HiddenFrame: "resource://gre/modules/HiddenFrame.sys.mjs",
});

const LOAD_TIMEOUT_MS = 25 * 1000;
// How long readTab waits for an open tab's page to settle before reading it
// anyway: PageExtractorChild's own idle wait is at most 2s, plus two frames.
const TAB_READY_MS = 2500;
const BROWSER_SIZE = { width: 1280, height: 900 };

export const WhimsyAIReader = {
  // Tests only: (url, options) => text, in place of loading the page.
  _testReader: null,

  setTestReader(fn) {
    if (fn && !Cu.isInAutomation) {
      throw new Error("The test reader is for automated tests only");
    }
    this._testReader = fn || null;
  },

  isReadableUrl(url) {
    return /^https?:\/\//i.test(String(url ?? ""));
  },

  // An http(s) page on the public internet: not this machine, the local
  // network (RFC 1918, link-local, CGNAT, IPv6 ULA) or a .local/one-word
  // intranet name. A page can't get these read just by being hovered.
  isPublicUrl(url) {
    if (!this.isReadableUrl(url)) {
      return false;
    }
    let host;
    try {
      host = new URL(url).hostname.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
    } catch {
      return false;
    }
    if (!host || host == "localhost" || /\.(localhost|local|internal|home\.arpa)$/.test(host)) {
      return false;
    }
    const v4 = host.replace(/^::ffff:/, "").match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
    if (v4) {
      const [a, b] = [Number(v4[1]), Number(v4[2])];
      return !(
        a == 0 || a == 10 || a == 127 || a >= 224 ||
        (a == 100 && b >= 64 && b < 128) ||
        (a == 169 && b == 254) ||
        (a == 172 && b >= 16 && b < 32) ||
        (a == 192 && b == 168)
      );
    }
    if (host.includes(":")) {
      return !(host == "::" || host == "::1" || /^f[cd]/.test(host) || /^fe[89ab]/.test(host) || host.startsWith("::ffff:"));
    }
    // One-word names resolve on the local network.
    return host.includes(".");
  },

  /** Whether `ip` (an address a request connected to) is a public one. */
  isPublicAddress(ip) {
    if (!ip) {
      return false;
    }
    return this.isPublicUrl(`http://${ip.includes(":") ? `[${ip}]` : ip}/`);
  },

  /**
   * Whether `request` connected to a public address. Through a proxy the
   * proxy resolves the name, so only a direct connection can be checked.
   * A response with no address (from the cache) fails closed.
   */
  connectedPublicly(request) {
    try {
      if (request.QueryInterface(Ci.nsIProxiedChannel).proxyInfo) {
        return true;
      }
    } catch {}
    try {
      return this.isPublicAddress(request.QueryInterface(Ci.nsIHttpChannelInternal).remoteAddress);
    } catch {
      return false;
    }
  },

  /**
   * Cancels every HTTP response loaded for the browser with `browserId` (the
   * page, its redirects, frames, and subresources) that came from a
   * private or local address. Returns a function that stops watching.
   */
  _guardConnections(browserId) {
    const topics = ["http-on-examine-response", "http-on-examine-merged-response", "http-on-examine-cached-response"];
    const observer = {
      observe: subject => {
        let channel;
        try {
          channel = subject.QueryInterface(Ci.nsIHttpChannel);
        } catch {
          return;
        }
        const loadInfo = channel.loadInfo;
        let context = loadInfo?.browsingContext;
        if (!context && loadInfo?.workerAssociatedBrowsingContextID) {
          context = BrowsingContext.get(loadInfo.workerAssociatedBrowsingContextID);
        }
        if (context?.browserId != browserId) {
          return;
        }
        if (!this.connectedPublicly(channel)) {
          channel.cancel(Cr.NS_ERROR_CONNECTION_REFUSED);
        }
      },
    };
    for (const topic of topics) {
      Services.obs.addObserver(observer, topic);
    }
    return () => {
      for (const topic of topics) {
        Services.obs.removeObserver(observer, topic);
      }
    };
  },

  // Firefox's own internal container for background loads (page
  // thumbnails): none of the person's cookies, cleared after each read.
  anonymousContextId() {
    const id = lazy.ContextualIdentityService.getPrivateIdentity("userContextIdInternal.thumbnail")?.userContextId;
    if (!id) {
      throw new Error("No container for anonymous reads");
    }
    return id;
  },

  /**
   * The text of the page open in `browser`.
   *
   * @returns {Promise<string>}
   */
  async readTab(browser, { sufficientLength = 60000, removeBoilerplate = false } = {}) {
    const actor = browser?.browsingContext?.currentWindowGlobal?.getActor("PageExtractor");
    if (!actor) {
      return "";
    }
    // PageExtractorChild.waitForPageReady (which getText runs first) ends on
    // two animation frames when the page was showing at its idle callback.
    // A page that stops showing in between (the tab switched away from, or
    // a warmed tab cooling off) paints no frames until it's shown again, so
    // getText waited that long: a hovered background tab's card loaded until
    // the tab was selected or closed. Wait for the page here, bounded; past
    // the bound, getText's own wait starts over and finds the page hidden.
    //
    // Only a page that is showing needs that: one that isn't (a background
    // tab: its browsing context is inactive, which the child sees before
    // this query) is hidden at getText's own idle callback, so that wait
    // ends there, with no frames to wait for. Waiting here as well doubled
    // the idle wait, and a background window's idle callbacks are throttled
    // (a background timer, then the idle queue, up to the child's 2s
    // timeout each): a hovered background tab's card loaded for 2-5s, past
    // what a person waits for, and longer on a busy machine.
    if (browser.docShellIsActive) {
      let timer;
      await Promise.race([
        actor.waitForPageReady().catch(() => {}),
        new Promise(resolve => (timer = setTimeout(resolve, TAB_READY_MS))),
      ]);
      clearTimeout(timer);
    }
    const result = await actor.getText({ sufficientLength, removeBoilerplate, useSimpleText: true });
    return result?.text ?? "";
  },

  /**
   * Loads `url` out of sight with the person's session and reads it.
   *
   * @param {string} url
   * @param {object} [options]
   * @param {number} [options.userContextId] The container (space) to load it in.
   * @param {boolean} [options.anonymous] Without the person's cookies, and
   *   public hosts only (previews nobody asked for).
   * @param {AbortSignal} [options.signal]
   * @param {number} [options.sufficientLength]
   * @param {boolean} [options.removeBoilerplate] Reader-mode text (previews);
   *   off keeps everything on the page (watches look for prices, stock...).
   * @returns {Promise<{ text: string, title: string, url: string }>}
   */
  async readUrl(url, { userContextId = 0, anonymous = false, signal, sufficientLength = 30000, removeBoilerplate = false } = {}) {
    if (!(anonymous ? this.isPublicUrl(url) : this.isReadableUrl(url))) {
      throw new Error("Only http(s) pages can be read");
    }
    if (anonymous) {
      userContextId = this.anonymousContextId();
    }
    if (this._testReader) {
      const text = await this._testReader(url, { userContextId, anonymous, removeBoilerplate });
      return { text: String(text ?? ""), title: "", url };
    }
    try {
      return await this._readHidden(url, { userContextId, signal, sufficientLength, removeBoilerplate, publicOnly: anonymous });
    } finally {
      if (anonymous) {
        Services.clearData.deleteDataFromOriginAttributesPattern({ userContextId });
      }
    }
  },

  _readHidden(url, { userContextId, signal, sufficientLength, removeBoilerplate, publicOnly }) {
    return this.withHiddenPage(url, { userContextId, signal, publicOnly }, async browser => {
      const actor = browser.browsingContext.currentWindowGlobal.getActor("PageExtractor");
      // Lets client-rendered pages (most logged-in apps) fill in.
      await actor.waitForPageReady(undefined, 1500);
      const result = await actor.getText({ sufficientLength, removeBoilerplate, useSimpleText: true });
      return {
        text: result?.text ?? "",
        title: browser.contentTitle || "",
        url: browser.currentURI?.spec || url,
      };
    });
  },

  /**
   * Loads `url` in a hidden, sandboxed browser (no forms, popups, downloads,
   * top-level navigation or history; muted) and calls `fn(browser)` once it
   * has loaded. The browser is destroyed when `fn` settles. Shared by the AI
   * reader and the Search Deck (wave6/search), so both keep one sandbox.
   *
   * @param {string} url
   * @param {object} options
   * @param {number} [options.userContextId]
   * @param {AbortSignal} [options.signal]
   * @param {string} [options.messageManagerGroup] Which actors the page gets.
   * @param {boolean} [options.sandbox] F28: false loads it without the
   *   sandbox flags (done by itself after a COOP failure), for pages that send Cross-Origin-Opener-Policy (Google's
   *   results do): a sandboxed top-level page with COOP is a network error
   *   (HTML's "popup sandboxing flag set" rule, NS_ERROR_DOM_COOP_FAILED).
   *   The sandbox goes back on once that load has started, so everything
   *   after it (downloads, app-protocol launches, forms, other pages) is
   *   still blocked; a page nobody sees never gets the user activation
   *   popups need.
   * @param {boolean} [options.publicOnly] Cancel every request the page
   *   makes (the page, redirects, frames, subresources) that connects to a
   *   private or local address, whatever its name resolved from.
   * @param {(browser: Element) => Promise<any>} fn
   */
  async withHiddenPage(url, options = {}, fn) {
    try {
      return await this._withHiddenPageOnce(url, { ...options, sandbox: options.sandbox ?? true }, fn);
    } catch (e) {
      // F28: a page that sends COOP can't load sandboxed (Google's results,
      // many sign-in and app sites): load it again without the sandbox.
      if (!e?.whimsyCoopFailed || options.sandbox === false) {
        throw e;
      }
      return this._withHiddenPageOnce(url, { ...options, sandbox: false }, fn);
    }
  },

  async _withHiddenPageOnce(url, { userContextId = 0, signal, messageManagerGroup = "headless-browsers", sandbox = true, publicOnly = false } = {}, fn) {
    if (!this.isReadableUrl(url)) {
      throw new Error("Only http(s) pages can be read");
    }
    const uri = Services.io.newURI(url);
    const frame = new lazy.HiddenFrame();
    let timer;
    let listener;
    let browser;
    let unguard;
    const onAbort = () => frame.destroy();
    try {
      const win = await frame.get();
      const doc = win.document;
      browser = doc.createXULElement("browser");
      browser.setAttribute("remote", "true");
      browser.setAttribute("type", "content");
      browser.setAttribute("maychangeremoteness", "true");
      browser.setAttribute("nodefaultsrc", "true");
      browser.setAttribute("disableglobalhistory", "true");
      // PageExtractor's actor is registered for this group as well.
      browser.setAttribute("messagemanagergroup", messageManagerGroup);
      if (userContextId) {
        browser.setAttribute("usercontextid", String(userContextId));
      }
      browser.style.width = browser.style.minWidth = `${BROWSER_SIZE.width}px`;
      browser.style.height = browser.style.minHeight = `${BROWSER_SIZE.height}px`;
      doc.documentElement.appendChild(browser);
      if (publicOnly) {
        unguard = this._guardConnections(browser.browserId);
      }
      // Match PageExtractor's capability restrictions, while retaining the
      // container's authenticated session and scripts needed for rendering.
      // wave7/security L7: and no zoommtg:/slack:/vscode: launches from a
      // page nobody sees (SANDBOXED_TOPLEVEL_NAVIGATION_CUSTOM_PROTOCOLS).
      if (sandbox) {
        browser.browsingContext.sandboxFlags |= SANDBOX_FLAGS;
      }
      browser.browsingContext?.mediaController?.mute();
      browser.addEventListener("DidChangeBrowserRemoteness", () =>
        browser.browsingContext?.mediaController?.mute()
      );
      signal?.addEventListener("abort", onAbort, { once: true });

      const loaded = new Promise((resolve, reject) => {
        listener = {
          QueryInterface: ChromeUtils.generateQI(["nsIWebProgressListener", "nsISupportsWeakReference"]),
          onStateChange(webProgress, request, flags, status) {
            const { STATE_START, STATE_STOP, STATE_IS_WINDOW } = Ci.nsIWebProgressListener;
            if (!sandbox && webProgress.isTopLevel && flags & STATE_START && !browser.browsingContext.sandboxFlags) {
              // Unsandboxed (a COOP page): the page's own load has its
              // flags already (none), so the sandbox goes back on for
              // everything after it: downloads, app-protocol launches,
              // forms and new top-level loads stay blocked.
              browser.browsingContext.sandboxFlags |= SANDBOX_FLAGS;
            }
            if (webProgress.isTopLevel && flags & STATE_STOP && flags & STATE_IS_WINDOW) {
              if (Components.isSuccessCode(status)) {
                resolve();
              } else if (status == Cr.NS_BINDING_ABORTED && !sandbox) {
                // The page started another load as it loaded (a sign-in or
                // script check): that one is sandboxed and settles it.
              } else {
                const error = new Error(`The page didn't load (${status})`);
                error.whimsyCoopFailed = status == COOP_FAILED;
                reject(error);
              }
            }
          },
        };
        browser.addProgressListener(listener, Ci.nsIWebProgress.NOTIFY_STATE_WINDOW);
        timer = setTimeout(() => reject(new Error("The page took too long to load")), LOAD_TIMEOUT_MS);
        signal?.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
      });

      browser.loadURI(uri, {
        triggeringPrincipal: Services.scriptSecurityManager.createNullPrincipal({ userContextId }),
        loadFlags: Ci.nsIWebNavigation.LOAD_FLAGS_BYPASS_HISTORY,
      });
      await loaded;
      if (signal?.aborted) {
        throw new Error("aborted");
      }
      return await fn(browser);
    } finally {
      clearTimeout(timer);
      unguard?.();
      signal?.removeEventListener("abort", onAbort);
      if (listener && browser) {
        try {
          browser.removeProgressListener(listener);
        } catch {}
      }
      frame.destroy();
    }
  },
};
