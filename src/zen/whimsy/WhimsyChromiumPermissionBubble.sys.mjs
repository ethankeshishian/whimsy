/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// W32 Chromium UI (N3 A, owner-approved 2026-11-27): a Chromium tab asks
// for a site permission the way Chrome does, with the answer still in
// Firefox's one permission list (the caller stores it).
//
//   The bubble: "{host} wants to", a close button, a row naming what the
//   site asks for, and Allow then Block. It hangs under the address bar's
//   left icon. Esc, the close button, a click outside it, another tab, or
//   the page going away dismiss it, and a dismissal decides nothing.
//
//   The chip: when a request is blocked, "Notifications blocked" with a
//   crossed-out bell shows at the start of the address bar, then shrinks to
//   the bell alone. A click opens Firefox's own site-permission panel (the
//   one Firefox's blocked icon opens) for the page's site; a request that
//   was only held for want of a click asks again in the bubble, as
//   Firefox's crossed-out bell reopens its prompt.
//
// Each kind names its row, chip, and icons, so camera, microphone, and
// location can use the same bubble and chip. Only notifications ask
// through it (WhimsyChromiumNotifications).

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  SitePermissions: "resource:///modules/SitePermissions.sys.mjs",
  WhimsyEngineTabs: "resource:///modules/whimsy/WhimsyEngineTabs.sys.mjs",
  WhimsySurface: "resource:///modules/whimsy/WhimsySurface.sys.mjs",
  clearTimeout: "resource://gre/modules/Timer.sys.mjs",
  setTimeout: "resource://gre/modules/Timer.sys.mjs",
});

const HTML_NS = "http://www.w3.org/1999/xhtml";
const BUBBLE_ID = "whimsy-permission-bubble";
const CHIP_ID = "whimsy-permission-chip";

const KINDS = {
  notifications: {
    permission: "desktop-notification",
    rowL10nId: "whimsy-chromium-permission-notifications",
    chipL10nId: "whimsy-chromium-permission-notifications-blocked",
    icon: "chrome://browser/skin/notification-icons/desktop-notification.svg",
    blockedIcon: "chrome://browser/skin/notification-icons/desktop-notification-blocked.svg",
  },
};

export const WhimsyChromiumPermissionBubble = {
  KINDS,
  BUBBLE_ID,
  CHIP_ID,

  // How long the chip shows its words before it shrinks to the icon.
  SHRINK_MS: 4000,

  // The open bubble: {win, tab, panel}.
  _open: null,

  /**
   * Asks in the bubble, over the tab (which must be selected).
   *
   * @param {Element} tab
   * @param {object} options
   * @param {string} options.kind - a key of KINDS
   * @param {string} options.host - the site, as the address bar shows it
   * @returns {Promise<"allow"|"block"|"dismiss">}
   */
  ask(tab, { kind = "notifications", host = "" } = {}) {
    const spec = KINDS[kind];
    const win = tab?.documentGlobal;
    if (!spec || !win || win.closed || win.gBrowser?.selectedTab != tab) {
      return Promise.resolve("dismiss");
    }
    this.dismiss(win);
    const Surface = lazy.WhimsySurface;
    const doc = win.document;
    return new Promise(resolve => {
      let answer = "dismiss";
      const parts = Surface.create(win, {
        id: BUBBLE_ID,
        width: 320,
        titleL10nId: "whimsy-chromium-permission-asks",
        titleArgs: { host },
        close: true,
        footer: true,
        className: "whimsy-permission-bubble",
        // The page keeps the keyboard; Esc still dismisses it.
        initialFocus: false,
        onHidden: () => {
          if (this._open?.panel == parts.panel) {
            this._open = null;
          }
          resolve(answer);
        },
      });
      parts.panel.setAttribute("data-kind", kind);

      const row = doc.createXULElement("hbox");
      row.className = "whimsy-permission-bubble-row";
      row.setAttribute("align", "center");
      const icon = doc.createXULElement("image");
      icon.className = "whimsy-permission-bubble-icon";
      icon.setAttribute("src", spec.icon);
      const label = doc.createElementNS(HTML_NS, "span");
      label.className = "whimsy-permission-bubble-label";
      doc.l10n.setAttributes(label, spec.rowL10nId);
      row.append(icon, label);
      parts.view.append(row);

      for (const [choice, l10nId] of [
        ["allow", "whimsy-chromium-permission-allow"],
        ["block", "whimsy-chromium-permission-block"],
      ]) {
        const button = Surface.textButton(doc, {
          l10nId,
          id: `${BUBBLE_ID}-${choice}`,
          onCommand: () => {
            answer = choice;
            Surface.close(parts.panel);
          },
        });
        button.classList.add("whimsy-permission-bubble-button");
        parts.footer.append(button);
      }
      Surface.finish(parts);

      this._open = { win, tab, panel: parts.panel };
      const anchor = Surface.visibleAnchor(win, ["zen-site-data-icon-button", "identity-icon-box", "urlbar"]);
      if (anchor) {
        Surface.open(win, parts.panel, { anchor, position: "after_start", y: 4 });
      } else {
        Surface.open(win, parts.panel, { at: "page-top-center" });
      }
    });
  },

  /** Closes the window's bubble, deciding nothing. */
  dismiss(win, tab = null) {
    const open = this._open;
    if (open && open.win == win && (!tab || open.tab == tab)) {
      lazy.WhimsySurface.close(open.panel);
    }
  },

  /**
   * The page's request for `kind` was blocked: the chip shows its words,
   * then shrinks. `onAsk`, when given, is what a click runs while the
   * permission list holds no answer (a request held for want of a click).
   */
  showBlocked(tab, state, kind = "notifications", { onAsk = null } = {}) {
    if (!state || !KINDS[kind]) {
      return;
    }
    lazy.clearTimeout(state.permissionChipTimer);
    state.permissionChip = { kind, onAsk, shrunk: false };
    state.permissionChipTimer = lazy.setTimeout(() => {
      state.permissionChipTimer = null;
      this.shrinkChip(state);
    }, this.SHRINK_MS);
    this.render(tab.documentGlobal);
  },

  /** The chip shrinks to its icon. */
  shrinkChip(state) {
    if (!state?.permissionChip) {
      return;
    }
    lazy.clearTimeout(state.permissionChipTimer);
    state.permissionChipTimer = null;
    state.permissionChip.shrunk = true;
    this.render(state.win);
  },

  /** The chip goes (the site was allowed). */
  clearBlocked(tab, state) {
    if (!state?.permissionChip) {
      return;
    }
    lazy.clearTimeout(state.permissionChipTimer);
    state.permissionChipTimer = null;
    state.permissionChip = null;
    this.render(tab?.documentGlobal ?? state.win);
  },

  // The page went: its bubble, chip, and permission panel go with it.
  onPageGone(tab, state) {
    const win = tab?.documentGlobal ?? state?.win;
    this.dismiss(win, tab);
    this._unhookPrincipal(state?.browser ?? tab?.linkedBrowser);
    if (state) {
      lazy.clearTimeout(state.permissionChipTimer);
      state.permissionChipTimer = null;
      state.permissionChip = null;
    }
    this.render(win);
  },

  // The selected tab's chip, and the bubble only over its own tab. Runs
  // on every engine UI refresh (tab switches and page changes included).
  render(win) {
    if (!win || win.closed) {
      return;
    }
    const doc = win.document;
    const tab = win.gBrowser?.selectedTab;
    if (this._open?.win == win && this._open.tab != tab) {
      this.dismiss(win);
    }
    const state = lazy.WhimsyEngineTabs.stateOf(tab);
    const chipState = state?.engine == "chromium" && !state.geckoPage ? state.permissionChip : null;
    const box = doc.getElementById("identity-box");
    let chip = doc.getElementById(CHIP_ID);
    if (!chipState || !box) {
      chip?.remove();
      box?.removeAttribute("whimsy-permission-chip");
      return;
    }
    const spec = KINDS[chipState.kind];
    if (!chip) {
      chip = this._makeChip(win);
      const before = doc.getElementById("identity-icon-box");
      if (before?.parentNode == box) {
        before.before(chip);
      } else {
        box.prepend(chip);
      }
    }
    if (chip.getAttribute("data-kind") != chipState.kind) {
      chip.setAttribute("data-kind", chipState.kind);
      chip.querySelector(".whimsy-permission-chip-icon").setAttribute("src", spec.blockedIcon);
      doc.l10n.setAttributes(chip.querySelector(".whimsy-permission-chip-label"), spec.chipL10nId);
    }
    chip.toggleAttribute("shrunk", !!chipState.shrunk);
    box.setAttribute("whimsy-permission-chip", chipState.kind);
  },

  // Reuses WhimsySurface's pill (whimsy-surface.css .whimsy-surface-pill).
  _makeChip(win) {
    const doc = win.document;
    const chip = doc.createXULElement("hbox");
    chip.id = CHIP_ID;
    chip.className = "whimsy-surface-tokens whimsy-surface-pill whimsy-permission-chip";
    chip.setAttribute("align", "center");
    chip.setAttribute("role", "button");
    chip.setAttribute("tabindex", "0");
    const icon = doc.createXULElement("image");
    icon.className = "whimsy-permission-chip-icon";
    const label = doc.createElementNS(HTML_NS, "span");
    label.className = "whimsy-permission-chip-label";
    chip.append(icon, label);
    chip.addEventListener("click", event => {
      if (event.button == 0) {
        this._onChip(win, event);
      }
    });
    chip.addEventListener("keypress", event => {
      if (event.key == "Enter" || event.key == " ") {
        event.preventDefault();
        this._onChip(win, event);
      }
    });
    return chip;
  },

  _onChip(win, event) {
    event.stopPropagation();
    const tab = win.gBrowser.selectedTab;
    const state = lazy.WhimsyEngineTabs.stateOf(tab);
    const chipState = state?.permissionChip;
    if (!chipState) {
      return;
    }
    if (chipState.onAsk && !this._storedFor(tab, state, chipState.kind)) {
      chipState.onAsk();
      return;
    }
    this.openPermissionPanel(win, tab, state, event);
  },

  // Whether the permission list holds an answer for the page's site.
  _storedFor(tab, state, kind) {
    const principal = this._principalOf(tab, state);
    if (!principal) {
      return false;
    }
    try {
      const { SitePermissions } = lazy;
      const { state: value } = SitePermissions.getForPrincipal(principal, KINDS[kind].permission, tab.linkedBrowser);
      return value != SitePermissions.UNKNOWN && value != SitePermissions.PROMPT;
    } catch {
      return false;
    }
  },

  _principalOf(tab, state) {
    try {
      const uri = state?.uri;
      if (!uri || !(uri.schemeIs("http") || uri.schemeIs("https"))) {
        return null;
      }
      return Services.scriptSecurityManager.createContentPrincipal(
        Services.io.newURI(uri.prePath),
        { userContextId: tab?.userContextId || 0 }
      );
    } catch {
      return null;
    }
  },

  /**
   * Opens Firefox's site-permission panel, under the chip, for the page's
   * site. The Chromium tab's Gecko <browser> is parked on about:blank, so
   * while the panel is open its contentPrincipal is the page's (what the
   * panel lists and changes).
   */
  openPermissionPanel(win, tab, state, event) {
    const panel = win.gPermissionPanel;
    const principal = this._principalOf(tab, state);
    if (!panel || !principal) {
      return;
    }
    const browser = tab.linkedBrowser;
    this._hookPrincipal(browser, principal);
    const chip = win.document.getElementById(CHIP_ID);
    const anchor = chip && chip.getBoundingClientRect().width ? chip : null;
    if (anchor) {
      panel.setAnchor(anchor, "bottomleft topleft");
    }
    try {
      panel.openPopup(event);
    } finally {
      if (anchor) {
        panel.setAnchor(null, "bottomleft topleft");
      }
    }
    const popup = win.document.getElementById("permission-popup");
    if (popup) {
      // Only the panel's own hiding: its menulists' popups hide inside it,
      // before their command changes the permission.
      const onHidden = e => {
        if (e.target == popup) {
          popup.removeEventListener("popuphidden", onHidden);
          this._unhookPrincipal(browser);
        }
      };
      popup.addEventListener("popuphidden", onHidden);
    } else {
      this._unhookPrincipal(browser);
    }
  },

  _hookPrincipal(browser, principal) {
    if (!browser) {
      return;
    }
    if (!browser._whimsyPermissionPrincipal) {
      browser._whimsyPermissionPrincipalOwn = Object.getOwnPropertyDescriptor(browser, "contentPrincipal") ?? null;
    }
    Object.defineProperty(browser, "contentPrincipal", {
      configurable: true,
      get: () => principal,
    });
    browser._whimsyPermissionPrincipal = true;
  },

  _unhookPrincipal(browser) {
    if (!browser?._whimsyPermissionPrincipal) {
      return;
    }
    const own = browser._whimsyPermissionPrincipalOwn;
    if (own) {
      Object.defineProperty(browser, "contentPrincipal", own);
    } else {
      delete browser.contentPrincipal;
    }
    browser._whimsyPermissionPrincipalOwn = null;
    browser._whimsyPermissionPrincipal = false;
  },
};
