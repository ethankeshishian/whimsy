/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// W28: the small filled button Whimsy puts at the end of a focused field,
// shared by email aliases (WhimsyEmailAliasesChild) and verification codes
// (WhimsyTOTPChild). Moved here unchanged from the email-alias child: it
// lives in a closed shadow root, is styled through CSSOM only (so page CSPs
// can't block it), accepts trusted clicks only, keeps focus on the field,
// and steps left of a password manager's own inline button (1Password's,
// Bitwarden's, LastPass's...) instead of hiding under it. Content-process
// only; the owner decides what a click does.

const BUTTON_SIZE = 24;
const EDGE_GAP = 6; // from the field's end, and between neighbours
// Inline buttons other password managers put at a field's end. Anything
// else small sitting there is found by hit-testing (#overlayAt).
const OVERLAY_SELECTOR = [
  "com-1password-button",
  "com-onepassword-button",
  "[data-1p-ignore]",
  "[data-onepassword-root]",
  "[data-com-onepassword-filled]",
  "div[id^='onepassword']",
  "[class*='onepassword' i]",
  "[class*='1password' i]",
  "[data-lastpass-icon-root]",
  "[data-lastpass-root]",
  "div[id^='__lpform_']",
  "[data-bitwarden-autofill-button]",
  "bitwarden-inline-menu",
  "[class*='bitwarden' i]",
  "[id*='bitwarden' i]",
  "[data-dashlanecreated]",
  "dashlane-inline",
  "[data-dashlane-frame]",
  "[class*='dashlane' i]",
  "[id*='dashlane' i]",
  "keeper-lock",
  "protonpass-root",
  "[data-protonpass-role='icon']",
  "nordpass-icon",
  "[data-np-icon]",
  "button[class*='eye' i]",
  "button[class*='reveal' i]",
  "button[class*='password' i]",
  "button[class*='toggle' i]",
  "button[aria-label*='password' i]",
  "button[aria-label*='show' i]",
  "button[aria-label*='hide' i]",
  "button[aria-label*='reveal' i]",
  "button[aria-label*='eye' i]",
  "[role='button'][class*='eye' i]",
  "[role='button'][aria-label*='password' i]",
  "[role='button'][aria-label*='show' i]",
  "[role='button'][aria-label*='hide' i]",
  "[data-toggle='password']",
  "[class*='password-toggle' i]",
  "[class*='show-password' i]",
  "[class*='toggle-password' i]",
  "[class*='password-eye' i]",
].join(",");
// W10-49: the page is watched for as long as the button shows (managers
// and sites add, move and swap their icons whenever they like: on hover,
// after typing, when the eye toggles), at most once per this many ms.
const REPOSITION_MS = 200;
// What the page watch reacts to: nodes added or removed, a style or class
// changed, something shown or hidden.
const WATCH_OPTIONS = { childList: true, subtree: true, attributes: true, attributeFilter: ["style", "class", "hidden"] };
const SVG_NS = "http://www.w3.org/2000/svg";

export class WhimsyFieldButton {
  #input = null; // WeakRef to the field the button belongs to
  #host = null;
  // Where the button sits in the field, and the field's size at the time.
  #slot = null;
  #cleanup = [];
  // W10-49: watches the page, and the shadow roots of icons the button
  // steps around, while the button shows.
  #observer = null;
  #watchedRoots = new WeakSet();
  #hostId;
  #label;
  #glyph;
  #onClick;
  #menuOpen = false;
  #recheckFocus = null;

  /**
   * @param {object} o
   * @param {string} o.hostId - the id of the page element that hosts it
   * @param {string|Function} o.label - its accessible name (or a function
   *   that gives it, called when the button is made)
   * @param {Array<{tag: string, attrs: object}>} o.glyph - SVG nodes on a 16px grid
   * @param {Function} o.onClick - a trusted click on it
   */
  constructor({ hostId, label, glyph, onClick }) {
    this.#hostId = hostId;
    this.#label = label;
    this.#glyph = glyph;
    this.#onClick = onClick;
  }

  /** The field the button belongs to (or was last remembered for). */
  get input() {
    return this.#input?.deref() ?? null;
  }

  /** Whether the button is showing for `input`. */
  isShownFor(input) {
    return this.#input?.deref() == input && !!this.#host?.isConnected;
  }

  /** Keep the button while its chrome menu owns focus. */
  setMenuOpen(open) {
    this.#menuOpen = open;
    if (!open) {
      this.#recheckFocus?.();
    }
  }

  /** Remembers `input` as the field to fill, without a button. */
  remember(input) {
    if (this.#input?.deref() != input) {
      this.remove();
      this.#input = new WeakRef(input);
    }
  }

  attach(input) {
    this.remove();
    const doc = input.ownerDocument;
    const win = doc.defaultView;
    if (!doc.documentElement || !win) {
      return;
    }
    this.#input = new WeakRef(input);

    const host = doc.createElement("div");
    host.id = this.#hostId;
    Object.assign(host.style, {
      position: "absolute",
      zIndex: "2147483647",
      width: `${BUTTON_SIZE}px`,
      height: `${BUTTON_SIZE}px`,
      margin: "0",
      padding: "0",
      border: "0",
    });
    const shadow = host.attachShadow({ mode: "closed" });
    const button = doc.createElement("button");
    button.type = "button";
    button.tabIndex = -1;
    button.setAttribute("aria-label", typeof this.#label == "function" ? this.#label() : this.#label); // wave9/designfix (L6)
    Object.assign(button.style, {
      all: "initial",
      boxSizing: "border-box",
      width: `${BUTTON_SIZE}px`,
      height: `${BUTTON_SIZE}px`,
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
      borderRadius: "7px",
      cursor: "pointer",
      // Filled like Safari's Hide My Email key: white on #0064d2 is 5.4:1,
      // and the white ring keeps it apart from any field colour.
      color: "#ffffff",
      backgroundColor: "#0064d2",
      boxShadow: "0 0 0 1px rgba(255, 255, 255, 0.9), 0 1px 3px rgba(0, 0, 0, 0.3)",
      transition: "background-color 120ms ease-out",
    });
    button.addEventListener("mouseenter", () => (button.style.backgroundColor = "#0050a8"));
    button.addEventListener("mouseleave", () => (button.style.backgroundColor = "#0064d2"));
    button.append(this.#icon(doc));
    shadow.append(button);

    // Keep focus (and the page's own field state) on the input.
    button.addEventListener("mousedown", e => e.isTrusted && e.preventDefault());
    button.addEventListener("click", e => {
      if (!e.isTrusted) {
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      this.#onClick();
    });

    doc.documentElement.append(host);
    this.#host = host;
    this.position();

    const reposition = () => this.position();
    // Password managers add their button after focus, often a beat later,
    // and sites move theirs: look again whenever the page changes (nodes
    // added or removed, a style or class changed), a beat later at most.
    // W10-49: this used to stop after 3 seconds and only noticed nodes
    // being added, so an icon that showed up later or moved was covered.
    let pending = null;
    const soon = () => {
      if (pending == null) {
        pending = win.setTimeout(() => {
          pending = null;
          reposition();
        }, REPOSITION_MS);
      }
    };
    // Looking for other buttons searches the whole page, which is too much
    // for every scroll event on a long one: stay with the field, and look
    // again when the scrolling pauses.
    let scrolled = null;
    const follow = () => {
      if (!this.#follow()) {
        reposition();
        return;
      }
      win.clearTimeout(scrolled);
      scrolled = win.setTimeout(reposition, REPOSITION_MS);
    };
    const observer = new win.MutationObserver(records => {
      if (records.some(r => r.target != host && !host.contains(r.target))) {
        soon();
      }
    });
    observer.observe(doc.documentElement, WATCH_OPTIONS);
    this.#observer = observer;
    const resize = new win.ResizeObserver(soon);
    resize.observe(input);
    const settle = [150, 600, 1500].map(ms => win.setTimeout(reposition, ms));
    let pendingFocus = null;
    const recheckFocus = () => {
      if (pendingFocus != null) {
        return;
      }
      // Blur/focusout can run before activeElement and hasFocus reflect
      // the destination. A null relatedTarget also means a click on the
      // body, so it cannot tell us whether focus left the page.
      pendingFocus = win.setTimeout(() => {
        pendingFocus = null;
        if (this.#menuOpen || !doc.hasFocus()) {
          return;
        }
        let active = doc.activeElement;
        while (active?.openOrClosedShadowRoot?.activeElement) {
          active = active.openOrClosedShadowRoot.activeElement;
        }
        if (active != input) {
          this.remove();
        }
      }, 0);
    };
    this.#recheckFocus = recheckFocus;
    win.addEventListener("scroll", follow, { capture: true, passive: true });
    win.addEventListener("resize", reposition, { passive: true });
    doc.addEventListener("focusout", recheckFocus, true);
    // A window/tab returning to the page need not focus a new element.
    win.addEventListener("focus", recheckFocus, true);
    win.addEventListener("blur", recheckFocus, true);
    this.#cleanup.push(() => {
      win.removeEventListener("scroll", follow, { capture: true });
      win.removeEventListener("resize", reposition);
      doc.removeEventListener("focusout", recheckFocus, true);
      win.removeEventListener("focus", recheckFocus, true);
      win.removeEventListener("blur", recheckFocus, true);
      win.clearTimeout(pendingFocus);
      observer.disconnect();
      this.#observer = null;
      this.#watchedRoots = new WeakSet();
      resize.disconnect();
      win.clearTimeout(pending);
      win.clearTimeout(scrolled);
      settle.forEach(id => win.clearTimeout(id));
    });
  }

  // The glyph, drawn as SVG nodes (no inline style or image for a CSP to
  // block).
  #icon(doc) {
    const svg = doc.createElementNS(SVG_NS, "svg");
    for (const [k, v] of Object.entries({
      width: "16",
      height: "16",
      viewBox: "0 0 16 16",
      fill: "none",
      stroke: "currentColor",
      "stroke-width": "1.6",
      "stroke-linecap": "round",
      "stroke-linejoin": "round",
    })) {
      svg.setAttribute(k, v);
    }
    for (const { tag, attrs } of this.#glyph) {
      const node = doc.createElementNS(SVG_NS, tag);
      for (const [k, v] of Object.entries(attrs)) {
        node.setAttribute(k, v);
      }
      svg.append(node);
    }
    return svg;
  }

  // Keeps the button at the place position() last found in the field.
  // False if there isn't one, or the field has changed size since.
  #follow() {
    const input = this.#input?.deref();
    const host = this.#host;
    const slot = this.#slot;
    const rect = input?.getBoundingClientRect();
    if (!host || !slot || !input?.isConnected || rect.width != slot.width || rect.height != slot.height) {
      return false;
    }
    const win = input.ownerDocument.defaultView;
    host.style.top = `${rect.top + slot.top + win.scrollY}px`;
    host.style.left = `${rect.left + slot.left + win.scrollX}px`;
    return true;
  }

  position() {
    const input = this.#input?.deref();
    const host = this.#host;
    this.#slot = null;
    if (!input || !host) {
      return;
    }
    const rect = input.getBoundingClientRect();
    if (!input.isConnected || !rect.width || !rect.height) {
      host.style.display = "none";
      return;
    }
    const win = input.ownerDocument.defaultView;
    host.style.display = "block";
    const top = rect.top + (rect.height - BUTTON_SIZE) / 2;
    host.style.top = `${top + win.scrollY}px`;
    const left = this.#slotLeft(input, rect);
    host.style.left = `${left + win.scrollX}px`;
    this.#slot = { top: top - rect.top, left: left - rect.left, width: rect.width, height: rect.height };
  }

  // Where the button goes, in viewport x: at the field's end, then left of
  // anything another extension (or the page) draws there.
  #slotLeft(input, rect) {
    let right = rect.right - EDGE_GAP;
    // A field that reserves its end for an icon of its own (padding with a
    // background image, the way LastPass and many sites draw theirs).
    const style = input.ownerDocument.defaultView.getComputedStyle(input);
    const padEnd = parseFloat(style.paddingRight) || 0;
    if (style.backgroundImage != "none" && padEnd >= BUTTON_SIZE) {
      right = rect.right - padEnd;
    }
    for (let i = 0; i < 4; i++) {
      const overlay = this.#overlayAt(input, rect, right - BUTTON_SIZE, right);
      if (!overlay) {
        break;
      }
      right = overlay.left - EDGE_GAP;
    }
    return Math.max(rect.left + EDGE_GAP, right - BUTTON_SIZE);
  }

  // W10-49: what an element actually draws. 1Password's and other
  // managers' inline buttons are custom elements with no box of their own
  // (display: contents, or a zero-size host) whose icon lives in a closed
  // shadow root, so their own box was empty and they were never stepped
  // around. This actor may open closed roots (openOrClosedShadowRoot).
  #visualBox(el) {
    const box = el.getBoundingClientRect();
    if (box.width > 0 && box.height > 0) {
      return box;
    }
    const root = el.openOrClosedShadowRoot;
    if (!root) {
      return box;
    }
    // An icon drawn in a shadow root moves without the page changing (the
    // document's observer can't see into the root): watch the root too.
    if (this.#observer && !this.#watchedRoots.has(root)) {
      this.#watchedRoots.add(root);
      this.#observer.observe(root, WATCH_OPTIONS);
    }
    let left = Infinity;
    let top = Infinity;
    let right = -Infinity;
    let bottom = -Infinity;
    for (const child of root.querySelectorAll("*")) {
      const r = child.getBoundingClientRect();
      if (!r.width || !r.height || r.width > 80) {
        continue;
      }
      left = Math.min(left, r.left);
      top = Math.min(top, r.top);
      right = Math.max(right, r.right);
      bottom = Math.max(bottom, r.bottom);
    }
    if (left == Infinity) {
      return box;
    }
    return { left, top, right, bottom, width: right - left, height: bottom - top };
  }

  // Ours: the host, or anything in its shadow root.
  #isOwn(node) {
    return node == this.#host || node.getRootNode?.()?.host == this.#host;
  }

  // The box of another inline button overlapping [left, right] on the
  // field's row, if any: a known password manager's, or any small element
  // stacked over the field there.
  #overlayAt(input, rect, left, right) {
    const doc = input.ownerDocument;
    const overlaps = box =>
      box.width > 0 && box.height > 0 && box.width <= 80 &&
      box.left < right && box.right > left &&
      box.top < rect.bottom && box.bottom > rect.top;
    for (const el of doc.querySelectorAll(OVERLAY_SELECTOR)) {
      if (el == this.#host || el == input || el.contains(input)) {
        continue;
      }
      const candidate = el.closest("button, [role='button'], a") || el;
      const box = this.#visualBox(candidate);
      if (overlaps(box)) {
        return box;
      }
    }

    const container =
      input.closest("form, .field, [class*='field' i], [class*='input' i], [class*='group' i]") ||
      input.parentElement;
    if (container) {
      const controls = container.querySelectorAll(
        "button, [role='button'], svg, img, input[type='button'], input[type='image'], [class*='eye' i], [class*='toggle' i], [class*='reveal' i], [class*='icon' i]"
      );
      for (const el of controls) {
        if (el == this.#host || el == input || el.contains(input)) {
          continue;
        }
        const candidate = el.closest("button, [role='button'], a") || el;
        const box = candidate.getBoundingClientRect();
        if (overlaps(box) && box.left >= rect.left + rect.width / 3) {
          return box;
        }
      }
    }

    // Whatever is drawn there. W10-49: elementsFromPoint stops at a shadow
    // host, so an icon inside a shadow root was seen as its (often
    // box-less) host; nodesFromRect sees the drawn nodes themselves.
    const utils = doc.defaultView?.windowUtils;
    for (const frac of [0.5, 0.3, 0.7]) {
      const y = rect.top + rect.height * frac;
      for (const x of [right - 2, (left + right) / 2, left + 2]) {
        let nodes = [];
        try {
          nodes = [...(utils?.nodesFromRect(x, y, 0, 0, 0, 0, true, false, false) ?? [])];
        } catch (e) {
          // Fall back to the page's view below.
        }
        for (const node of [...nodes, ...doc.elementsFromPoint(x, y)]) {
          const el = node.nodeType == 1 ? node : node.parentElement;
          if (!el || el.isNativeAnonymous || input.contains(el) || el == input || this.#isOwn(el) || el.contains(input) || el.getRootNode()?.host?.contains?.(input)) {
            continue;
          }
          const candidate = el.closest("button, [role='button'], a, [class*='button' i]") || el;
          const box = this.#visualBox(candidate);
          if (overlaps(box) && box.height <= rect.height + 16) {
            return box;
          }
        }
      }
    }
    return null;
  }

  remove() {
    this.#menuOpen = false;
    this.#recheckFocus = null;
    for (const fn of this.#cleanup.splice(0)) {
      try {
        fn();
      } catch {}
    }
    this.#host?.remove();
    this.#host = null;
    this.#input = null;
  }
}
