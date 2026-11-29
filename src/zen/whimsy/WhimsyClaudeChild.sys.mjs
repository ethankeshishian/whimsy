/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// The page half of the agent tools (WhimsyClaude.sys.mjs): reads a page as
// an accessibility-style outline with element refs, finds elements, and
// clicks, types and fills forms in it. It's only registered while the user
// has turned Claude on, only runs in http(s) top-level pages, and only
// answers the parent; it never sends anything on its own.
//
// It never reveals or fills password, card, or one-time-code fields (W23:
// WhimsyAISensitive.classifyField, the one redactor); their values are left
// out of everything it reads, and text it returns has card runs, keys, and
// any secret field's value taken out. Claude:Describe tells the parent's
// guardrails what a control would do before it's pressed.
//
// With the prompt-injection shield on (data.shield, see
// WhimsyClaudeShield.sys.mjs), reading skips text the person can't see:
// aria-hidden, zero opacity, zero size, off-screen, clipped, tiny or
// background-colored text. What it skipped comes back as `concealed`, so
// the parent can check it for hidden instructions; it never reaches Claude.

import {
  classifyField,
  fieldValue,
  redactText,
  withoutValues,
} from "resource:///modules/whimsy/WhimsyAISensitive.sys.mjs";

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  ContentDOMReference: "resource://gre/modules/ContentDOMReference.sys.mjs",
  LoginHelper: "resource://gre/modules/LoginHelper.sys.mjs",
});

const MAX_LINES = 1500;
const MAX_TEXT = 60000;
const MAX_NAME = 100;
const MAX_FIND = 20;
const MAX_CONCEALED = 8000;
// P2-H1: page-supplied addresses kept per read.
const MAX_LINKS = 3000;
const MAX_LINK = 4096;
// Elements whose insides are never page text.
const NOT_TEXT = ["script", "style", "noscript", "template", "head"];

const INTERACTIVE = new Set([
  "link",
  "button",
  "textbox",
  "searchbox",
  "checkbox",
  "radio",
  "combobox",
  "listbox",
  "option",
  "menuitem",
  "menuitemcheckbox",
  "menuitemradio",
  "tab",
  "switch",
  "slider",
  "spinbutton",
  "clickable",
]);

const LANDMARKS = {
  nav: "navigation",
  main: "main",
  header: "banner",
  footer: "contentinfo",
  aside: "complementary",
  form: "form",
  dialog: "dialog",
};

// Roles whose name comes from their own text; their text isn't repeated.
const NAME_FROM_CONTENT = new Set([
  "link",
  "button",
  "heading",
  "option",
  "tab",
  "menuitem",
  "menuitemcheckbox",
  "menuitemradio",
  "clickable",
  "switch",
]);

// Keys for the key tool: name -> [key, code].
const NAMED_KEYS = {
  enter: ["Enter", "Enter"],
  return: ["Enter", "Enter"],
  tab: ["Tab", "Tab"],
  escape: ["Escape", "Escape"],
  esc: ["Escape", "Escape"],
  backspace: ["Backspace", "Backspace"],
  delete: ["Delete", "Delete"],
  space: [" ", "Space"],
  arrowup: ["ArrowUp", "ArrowUp"],
  arrowdown: ["ArrowDown", "ArrowDown"],
  arrowleft: ["ArrowLeft", "ArrowLeft"],
  arrowright: ["ArrowRight", "ArrowRight"],
  up: ["ArrowUp", "ArrowUp"],
  down: ["ArrowDown", "ArrowDown"],
  left: ["ArrowLeft", "ArrowLeft"],
  right: ["ArrowRight", "ArrowRight"],
  home: ["Home", "Home"],
  end: ["End", "End"],
  pageup: ["PageUp", "PageUp"],
  pagedown: ["PageDown", "PageDown"],
};

const MODIFIERS = {
  cmd: ["Meta", "MetaLeft"],
  meta: ["Meta", "MetaLeft"],
  command: ["Meta", "MetaLeft"],
  ctrl: ["Control", "ControlLeft"],
  control: ["Control", "ControlLeft"],
  alt: ["Alt", "AltLeft"],
  option: ["Alt", "AltLeft"],
  opt: ["Alt", "AltLeft"],
  shift: ["Shift", "ShiftLeft"],
};

function clip(text, max = MAX_NAME) {
  text = (text || "").replace(/\s+/g, " ").trim();
  return text.length > max ? text.slice(0, max - 1) + "…" : text;
}

function isPassword(el) {
  return el?.localName == "input" && (el.type == "password" || /password/i.test(el.autocomplete || ""));
}

// "password", "card", "otp", or null: fields the agent never reads or fills.
function sensitiveKind(el) {
  if (!el || el.nodeType != 1) {
    return null;
  }
  try {
    return isPassword(el) ? "password" : classifyField(el);
  } catch (e) {
    return null;
  }
}

const REFUSED = {
  password: "Whimsy doesn't let the agent type into password fields. The person signs in; saved logins are filled by the browser.",
  card: "Whimsy doesn't let the agent see or fill card fields. The person fills them (saved cards are filled by the browser).",
  otp: "Whimsy doesn't let the agent type one-time codes. The person types the code themselves.",
};

const CAPTCHA = /\b(re)?captcha\b|hcaptcha|turnstile|cf-challenge|challenge-platform|arkose|funcaptcha/i;
const CAPTCHA_TEXT = /\b(i'?m not a robot|verify (that )?you(?:'| a)re (a )?human|are you (a )?(human|robot)|prove you'?re human|security check)\b/i;

export class WhimsyClaudeChild extends JSWindowActorChild {
  #refs = new Map();
  #refOf = new WeakMap();
  #nextRef = 1;
  // Per read: whether the shield is on, what it skipped, background colors.
  #shield = false;
  #concealed = [];
  #concealedLength = 0;
  #backgrounds = new Map();

  receiveMessage({ name, data }) {
    try {
      switch (name) {
        case "Claude:ReadPage":
          return this.reading(data, () => this.readPage(data));
        case "Claude:PageText":
          return this.reading(data, () => this.pageText());
        case "Claude:Find":
          return this.reading(data, () => this.find(data));
        case "Claude:Click":
          return this.click(data);
        case "Claude:Type":
          return this.type(data);
        case "Claude:Key":
          return this.key(data);
        case "Claude:FormInput":
          return this.formInput(data);
        case "Claude:Scroll":
          return this.scroll(data);
        case "Claude:Describe":
          return this.describeTarget(data);
        case "Claude:SetFields":
          return this.setFields(data);
        case "Claude:Captcha":
          return { captcha: this.pageCaptcha() };
        case "Claude:LoginField":
          return this.loginField(data);
        case "Claude:LoginFilled":
          return this.loginFilled(data);
      }
    } catch (e) {
      return { error: String(e?.message || e) };
    }
    return { error: `Unknown message ${name}` };
  }

  get doc() {
    return this.document;
  }

  // --- Refs ---

  refFor(el) {
    let ref = this.#refOf.get(el);
    if (!ref) {
      ref = `ref_${this.#nextRef++}`;
      this.#refOf.set(el, ref);
      this.#refs.set(ref, new WeakRef(el));
    }
    return ref;
  }

  element(ref) {
    const el = this.#refs.get(String(ref))?.deref();
    if (!el || !el.isConnected) {
      throw new Error(`Unknown or stale ref "${ref}". Call read_page or find again.`);
    }
    return el;
  }

  // --- Roles and names ---

  role(el) {
    const explicit = el.getAttribute("role")?.trim().split(/\s+/)[0];
    if (explicit && explicit != "presentation" && explicit != "none" && explicit != "generic") {
      return explicit;
    }
    const tag = el.localName;
    switch (tag) {
      case "a":
        return el.hasAttribute("href") ? "link" : null;
      case "button":
      case "summary":
        return "button";
      case "select":
        return el.multiple || el.size > 1 ? "listbox" : "combobox";
      case "option":
        return "option";
      case "textarea":
        return "textbox";
      case "input": {
        const type = el.type;
        if (type == "hidden") {
          return null;
        }
        if (["button", "submit", "reset", "image", "file"].includes(type)) {
          return "button";
        }
        if (type == "checkbox" || type == "radio") {
          return type;
        }
        if (type == "range") {
          return "slider";
        }
        if (type == "number") {
          return "spinbutton";
        }
        if (type == "search") {
          return "searchbox";
        }
        return "textbox";
      }
      case "img":
        return "img";
      case "h1":
      case "h2":
      case "h3":
      case "h4":
      case "h5":
      case "h6":
        return "heading";
      case "iframe":
        return "iframe";
      case "table":
        return "table";
    }
    if (LANDMARKS[tag]) {
      return LANDMARKS[tag];
    }
    if (el.isContentEditable && !el.parentElement?.isContentEditable) {
      return "textbox";
    }
    if (el.hasAttribute("onclick") || (el.hasAttribute("tabindex") && el.tabIndex >= 0)) {
      return "clickable";
    }
    return null;
  }

  name(el, role) {
    const labelledBy = el.getAttribute("aria-labelledby");
    if (labelledBy) {
      const text = labelledBy
        .split(/\s+/)
        .map(id => this.doc.getElementById(id)?.textContent || "")
        .join(" ");
      if (text.trim()) {
        return clip(text);
      }
    }
    const direct = el.getAttribute("aria-label") || el.getAttribute("alt");
    if (direct?.trim()) {
      return clip(direct);
    }
    if (el.labels?.length) {
      const text = [...el.labels].map(l => this.labelText(l)).join(" ");
      if (text.trim()) {
        return clip(text);
      }
    }
    if (el.localName == "input" && ["button", "submit", "reset"].includes(el.type)) {
      return clip(el.value || el.type);
    }
    if (NAME_FROM_CONTENT.has(role)) {
      const text = clip(el.textContent);
      if (text) {
        return text;
      }
    }
    return clip(el.getAttribute("title") || el.getAttribute("placeholder") || "");
  }

  // A label's own words, never the text of a field inside it (a
  // textarea's draft, a select's options).
  labelText(label) {
    const walker = this.doc.createTreeWalker(label, this.contentWindow.NodeFilter.SHOW_TEXT);
    let text = "";
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!node.parentElement?.closest("textarea, select, [contenteditable]")) {
        text += node.data;
      }
    }
    return text;
  }

  details(el, role) {
    const parts = [];
    if (role == "heading") {
      parts.push(`level=${el.localName.match(/^h(\d)$/)?.[1] || el.getAttribute("aria-level") || 2}`);
    }
    if (role == "link") {
      parts.push(`href="${clip(el.href, 150)}"`);
    }
    if (el.localName == "input" || el.localName == "textarea") {
      if (el.type == "checkbox" || el.type == "radio") {
        parts.push(el.checked ? "checked" : "unchecked");
      } else if (sensitiveKind(el)) {
        parts.push(`${sensitiveKind(el)} (hidden)`);
      } else if (el.value) {
        parts.push(`value="${clip(el.value, 200)}"`);
      }
      if (el.placeholder && el.labels?.length) {
        parts.push(`placeholder="${clip(el.placeholder)}"`);
      }
    }
    if (el.localName == "select" && sensitiveKind(el)) {
      parts.push(`${sensitiveKind(el)} (hidden)`);
    } else if (el.localName == "select") {
      const selected = [...el.selectedOptions].map(o => clip(o.label)).join(", ");
      parts.push(`value="${selected}"`);
      parts.push(`options=[${[...el.options].slice(0, 30).map(o => `"${clip(o.label, 40)}"`).join(", ")}]`);
    }
    for (const state of ["expanded", "selected", "pressed", "checked"]) {
      const value = el.getAttribute(`aria-${state}`);
      if (value == "true" || value == "false") {
        parts.push(`${state}=${value}`);
      }
    }
    if (el.disabled || el.getAttribute("aria-disabled") == "true") {
      parts.push("disabled");
    }
    return parts.join(" ");
  }

  visible(el) {
    if (el.getAttribute("aria-hidden") == "true" || el.hidden) {
      return false;
    }
    if (el.checkVisibility({ checkVisibilityCSS: true, visibilityProperty: true })) {
      return true;
    }
    // display: contents has no box but its children do.
    return this.contentWindow.getComputedStyle(el).display == "contents";
  }

  // --- The shield: text the person can't see ---

  reading(data, fn) {
    this.#shield = !!data?.shield;
    this.#concealed = [];
    this.#concealedLength = 0;
    this.#backgrounds = new Map();
    try {
      const result = fn();
      result.concealed = this.#concealed.join("\n");
      if (!result.error) {
        result.links = this.pageLinks();
      }
      return result;
    } finally {
      this.#concealed = [];
      this.#backgrounds = new Map();
    }
  }

  // P2-H1: the addresses this page supplies (links and form actions,
  // without fragments). An agent address that carries query or fragment
  // data goes ahead without a pause only when the page offered it.
  pageLinks() {
    const links = new Set();
    for (const el of this.doc.querySelectorAll("a[href], area[href], form[action]")) {
      const url = el.localName == "form" ? el.action : el.href;
      if (typeof url == "string" && /^https?:/i.test(url) && url.length <= MAX_LINK) {
        links.add(url.split("#")[0]);
        if (links.size >= MAX_LINKS) {
          break;
        }
      }
    }
    return [...links];
  }

  // Visible to the person: what reading uses. Skipped elements' text is
  // kept aside for the parent's check.
  shown(el) {
    const visible = this.visible(el);
    if (visible && !(this.#shield && this.concealment(el))) {
      return true;
    }
    if (this.#shield && this.#concealedLength < MAX_CONCEALED) {
      const text = clip(el.textContent, 1000);
      if (text) {
        this.#concealed.push(text);
        this.#concealedLength += text.length;
      }
    }
    return false;
  }

  hasOwnText(el) {
    return [...el.childNodes].some(n => n.nodeType == n.TEXT_NODE && n.data.trim());
  }

  // Why a rendered element is still hidden from the person, or "".
  concealment(el) {
    const win = this.contentWindow;
    const style = win.getComputedStyle(el);
    if (!style || style.display == "contents") {
      return "";
    }
    if (!el.checkVisibility({ checkOpacity: true }) || parseFloat(style.opacity) < 0.1) {
      return "opacity";
    }
    // The page itself is never "too small" or "off the page".
    if (el == this.doc.body || el == this.doc.documentElement) {
      return "";
    }
    const ownText = this.hasOwnText(el);
    const rect = el.getBoundingClientRect();
    const clips = /hidden|clip/.test(style.overflow) || /hidden|clip/.test(style.overflowX + style.overflowY);
    if ((rect.width <= 1 || rect.height <= 1) && (clips || (ownText && (!rect.width || !rect.height)))) {
      return "zero-size";
    }
    // Off the page: above or left of the document, or past its far edge.
    const fixed = style.position == "fixed";
    const left = rect.left + (fixed ? 0 : win.scrollX);
    const top = rect.top + (fixed ? 0 : win.scrollY);
    const root = this.doc.documentElement;
    const width = Math.max(root?.scrollWidth || 0, win.innerWidth);
    if (left + rect.width <= 0 || top + rect.height <= 0 || left >= width + 50 || parseFloat(style.textIndent) < -999) {
      return "off-screen";
    }
    if (this.clipped(style)) {
      return "clipped";
    }
    if (ownText) {
      if (parseFloat(style.fontSize) < 3) {
        return "tiny";
      }
      const color = this.rgba(style.color);
      if (color && color[3] < 0.1) {
        return "transparent";
      }
      const background = this.background(el);
      if (color && background && color.slice(0, 3).every((c, i) => Math.abs(c - background[i]) <= 12)) {
        return "same-color";
      }
    }
    return "";
  }

  clipped(style) {
    const clip = /^rect\(([^)]*)\)/.exec(style.clip || "");
    if (clip && /absolute|fixed/.test(style.position)) {
      const [top, right, bottom, left] = clip[1].split(/[\s,]+/).map(v => parseFloat(v));
      if ([top, right, bottom, left].every(Number.isFinite) && (right - left <= 1 || bottom - top <= 1)) {
        return true;
      }
    }
    const path = style.clipPath || "";
    return /inset\(\s*(?:5\d|[6-9]\d|100)%/.test(path) || /circle\(\s*0(?:px)?\b/.test(path);
  }

  rgba(value) {
    const m = /rgba?\(([^)]+)\)/.exec(value || "");
    if (!m) {
      return null;
    }
    const parts = m[1].split(/[\s,/]+/).filter(Boolean).map(Number);
    return [parts[0], parts[1], parts[2], parts.length > 3 ? parts[3] : 1];
  }

  // The solid color behind an element, or null when an image or gradient
  // makes it unknowable.
  background(el) {
    const path = [];
    let color = null;
    for (let node = el; node && node.nodeType == node.ELEMENT_NODE; node = node.parentElement) {
      if (this.#backgrounds.has(node)) {
        color = this.#backgrounds.get(node);
        break;
      }
      path.push(node);
      const style = this.contentWindow.getComputedStyle(node);
      if (style.backgroundImage && style.backgroundImage != "none") {
        break;
      }
      const bg = this.rgba(style.backgroundColor);
      if (bg && bg[3] > 0.9) {
        color = bg;
        break;
      }
      if (!node.parentElement) {
        // The canvas: white unless the page says it's dark.
        color = style.colorScheme?.includes("dark") ? null : [255, 255, 255, 1];
      }
    }
    for (const node of path) {
      this.#backgrounds.set(node, color);
    }
    return color;
  }

  line(el, role, depth) {
    const name = this.name(el, role);
    const details = this.details(el, role);
    return (
      `${"  ".repeat(depth)}- ${role}` +
      (name ? ` "${name.replace(/"/g, "'")}"` : "") +
      (details ? ` ${details}` : "") +
      ` [${this.refFor(el)}]`
    );
  }

  // --- Reading ---

  readPage({ filter = "all", ref } = {}) {
    const root = ref ? this.element(ref) : this.doc.body || this.doc.documentElement;
    const interactiveOnly = filter == "interactive";
    const lines = [];
    let truncated = false;
    const walk = (node, depth, named) => {
      if (lines.length >= MAX_LINES) {
        truncated = true;
        return;
      }
      if (node.nodeType == node.TEXT_NODE) {
        if (!interactiveOnly && !named) {
          const text = clip(node.data, 300);
          if (text) {
            lines.push(`${"  ".repeat(depth)}- text "${text.replace(/"/g, "'")}"`);
          }
        }
        return;
      }
      if (node.nodeType != node.ELEMENT_NODE) {
        return;
      }
      const el = node;
      if (NOT_TEXT.includes(el.localName) || !this.shown(el)) {
        return;
      }
      const role = this.role(el);
      let childDepth = depth;
      if (role && (!interactiveOnly || INTERACTIVE.has(role))) {
        lines.push(this.line(el, role, interactiveOnly ? 0 : depth));
        childDepth = depth + 1;
        named ||= NAME_FROM_CONTENT.has(role);
      }
      // Form controls describe themselves; their insides (a password's real
      // text lives in the input's UA shadow tree) are never read.
      if (["select", "iframe", "textarea", "input"].includes(el.localName)) {
        return;
      }
      if (el.isContentEditable && sensitiveKind(el)) {
        lines.push(`${"  ".repeat(childDepth)}- ${sensitiveKind(el)} (hidden)`);
        return;
      }
      for (const child of el.childNodes) {
        walk(child, childDepth, named);
      }
      if (el.openOrClosedShadowRoot && !el.openOrClosedShadowRoot.isUAWidget()) {
        for (const child of el.openOrClosedShadowRoot.childNodes) {
          walk(child, childDepth, named);
        }
      }
    };
    walk(root, 0, false);
    return {
      title: this.doc.title,
      url: this.doc.URL,
      tree: this.scrub(lines.join("\n")),
      truncated,
    };
  }

  pageText() {
    const text = this.scrub(this.#shield ? this.shownText() : this.plainText());
    return {
      title: this.doc.title,
      url: this.doc.URL,
      text: text.length > MAX_TEXT ? text.slice(0, MAX_TEXT) : text,
      truncated: text.length > MAX_TEXT,
    };
  }

  // Like innerText, but only text the person can see.
  shownText() {
    const parts = [];
    let length = 0;
    const walk = node => {
      if (length > MAX_TEXT) {
        return;
      }
      if (node.nodeType == node.TEXT_NODE) {
        const text = node.data.replace(/\s+/g, " ");
        if (text.trim()) {
          parts.push(text);
          length += text.length;
        }
        return;
      }
      if (node.nodeType != node.ELEMENT_NODE) {
        return;
      }
      const el = node;
      if (NOT_TEXT.includes(el.localName) || ["select", "textarea", "input", "iframe"].includes(el.localName)) {
        return;
      }
      if (el.localName == "br") {
        parts.push("\n");
        return;
      }
      if (!this.shown(el)) {
        return;
      }
      if (el.isContentEditable && sensitiveKind(el)) {
        return;
      }
      const block = !this.contentWindow.getComputedStyle(el).display.startsWith("inline");
      if (block) {
        parts.push("\n");
      }
      for (const child of el.childNodes) {
        walk(child);
      }
      if (el.openOrClosedShadowRoot && !el.openOrClosedShadowRoot.isUAWidget()) {
        for (const child of el.openOrClosedShadowRoot.childNodes) {
          walk(child);
        }
      }
      if (block) {
        parts.push("\n");
      }
    };
    walk(this.doc.body || this.doc.documentElement);
    return parts
      .join("")
      .replace(/[ \t]*\n[ \t]*/g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  }

  // Elements whose role, name, value or placeholder contain every word of
  // the query (best matches first), plus elements whose own text does.
  find({ query }) {
    const words = String(query || "")
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean);
    if (!words.length) {
      throw new Error("Empty query");
    }
    const matches = [];
    const seen = new Set();
    const consider = (el, role, haystack) => {
      if (seen.has(el)) {
        return;
      }
      haystack = haystack.toLowerCase();
      const score = words.filter(w => haystack.includes(w)).length;
      if (score == words.length) {
        seen.add(el);
        matches.push({ el, role, score: INTERACTIVE.has(role) ? 2 : 1 });
      }
    };
    // With the shield on, a hidden element's whole subtree is skipped.
    const filter = this.#shield
      ? { acceptNode: el => (NOT_TEXT.includes(el.localName) || !this.shown(el) ? 2 /* REJECT */ : 1 /* ACCEPT */) }
      : null;
    const walker = this.doc.createTreeWalker(this.doc.body || this.doc.documentElement, 1 /* SHOW_ELEMENT */, filter);
    for (let el = walker.currentNode; el; el = walker.nextNode()) {
      if (["script", "style", "noscript", "template"].includes(el.localName)) {
        continue;
      }
      const role = this.role(el);
      if (role) {
        if (!this.visible(el)) {
          continue;
        }
        const name = this.name(el, role);
        const extra = sensitiveKind(el) ? "" : el.value || "";
        consider(el, role, `${role} ${name} ${el.getAttribute("placeholder") || ""} ${extra}`);
      } else if (
        [...el.childNodes].some(n => n.nodeType == n.TEXT_NODE && n.data.trim()) &&
        this.visible(el)
      ) {
        const own = [...el.childNodes]
          .filter(n => n.nodeType == n.TEXT_NODE)
          .map(n => n.data)
          .join(" ");
        consider(el, "text", own);
      }
      if (matches.length >= MAX_FIND * 3) {
        break;
      }
    }
    matches.sort((a, b) => b.score - a.score);
    return {
      matches: matches.slice(0, MAX_FIND).filter(({ el }) => !this.insideSensitive(el)).map(({ el, role }) =>
        this.scrub(role == "text"
          ? `- text "${clip(el.textContent).replace(/"/g, "'")}" [${this.refFor(el)}]`
          : this.line(el, role, 0))
      ),
    };
  }

  describe(el) {
    const role = this.role(el) || el.localName;
    const name = this.name(el, role) || clip(el.textContent, 60);
    return name ? `${role} "${name}"` : role;
  }

  // --- Secrets and guardrails ---

  // Values of every secret field on the page (a password a page mirrors
  // into its own text is taken out too).
  secretValues() {
    const values = [];
    for (const el of this.doc.querySelectorAll("input, textarea, select, [contenteditable]")) {
      if (sensitiveKind(el)) {
        values.push(fieldValue(el));
      }
    }
    return values;
  }

  scrub(text) {
    return redactText(withoutValues(text, this.secretValues())).text;
  }

  plainText() {
    return this.doc.body?.innerText || "";
  }

  insideSensitive(el) {
    for (let node = el; node; node = node.parentElement) {
      if (sensitiveKind(node)) {
        return true;
      }
    }
    return false;
  }

  captchaish(el) {
    for (let node = el, i = 0; node && i < 8; node = node.parentElement, i++) {
      const id = `${node.id || ""} ${node.getAttribute?.("class") || ""} ${node.getAttribute?.("data-sitekey") ? "captcha" : ""}`;
      if (CAPTCHA.test(id) || (node.localName == "iframe" && CAPTCHA.test(node.src || node.title || ""))) {
        return true;
      }
    }
    return CAPTCHA_TEXT.test(clip(el?.textContent, 200)) || CAPTCHA_TEXT.test(this.name(el, this.role(el) || "") || "");
  }

  // A challenge covering the page ("are you human"), so acting waits.
  pageCaptcha() {
    for (const frame of this.doc.querySelectorAll("iframe")) {
      if (CAPTCHA.test(`${frame.src} ${frame.title}`) && this.visible(frame)) {
        return true;
      }
    }
    if (this.doc.querySelector(".g-recaptcha, .h-captcha, .cf-turnstile, #challenge-form, [data-sitekey]")) {
      return true;
    }
    return CAPTCHA_TEXT.test((this.doc.body?.innerText || "").slice(0, 5000));
  }

  headingFor(el) {
    for (let node = el?.parentElement, i = 0; node && i < 6; node = node.parentElement, i++) {
      for (const h of node.querySelectorAll("h1, h2, h3, h4, legend, [role=heading]")) {
        if (h.compareDocumentPosition(el) & h.DOCUMENT_POSITION_FOLLOWING) {
          const text = clip(h.textContent, 80);
          if (text) {
            return text;
          }
        }
      }
    }
    return "";
  }

  containerFor(el) {
    return el?.closest?.("form, dialog, [role=dialog], section, article, aside, main") ||
      el?.parentElement?.parentElement?.parentElement || this.doc.body;
  }

  fieldsOf(form) {
    const out = [];
    for (const [index, f] of [...(form?.elements ?? [])].slice(0, 40).entries()) {
      const role = this.role(f) || f.localName;
      const kind = sensitiveKind(f);
      // W32 ask-1: where it is in the form, and whether a pause card may
      // offer it as a field you can change (plain text, whole, up to 2,000
      // characters, newlines kept).
      const editable = !kind && this.textField(f) && f.value.length <= 2000;
      out.push({
        index,
        editable,
        text: editable ? f.value : undefined,
        label: clip(this.name(f, role), 60),
        name: clip(f.name || f.id || "", 40),
        type: f.type || f.localName,
        role,
        kind,
        value: kind || f.type == "hidden" ? "" : clip(f.localName == "select" ? [...f.selectedOptions].map(o => o.label).join(", ") : f.type == "checkbox" || f.type == "radio" ? (f.checked ? "on" : "") : f.value, 200),
      });
    }
    return out;
  }

  // A plain text box: a textarea or a typed input you could edit yourself.
  textField(f) {
    if (f.localName == "textarea") {
      return !f.readOnly && !f.disabled;
    }
    return f.localName == "input" && !f.readOnly && !f.disabled &&
      ["text", "email", "search", "tel", "url", "number", ""].includes(f.type);
  }

  // W32 ask-1: the person's edits from a pause card, back into the form the
  // control belongs to (resolved the same way describeTarget does). Only
  // plain text fields, never a password or card field, as typed input.
  setFields({ ref, coordinate, edits } = {}) {
    let el = null;
    if (ref) {
      el = this.element(ref);
    } else if (Array.isArray(coordinate) && coordinate.length == 2) {
      el = this.doc.elementFromPoint(Number(coordinate[0]), Number(coordinate[1]));
    } else {
      el = this.doc.activeElement;
    }
    const control = el?.closest?.("button, a[href], input, select, textarea, [role=button], [contenteditable]") ?? el;
    const form = control?.form ?? control?.closest?.("form") ?? null;
    if (!form) {
      return { error: "The form is gone." };
    }
    const elements = [...form.elements].slice(0, 40);
    let set = 0;
    for (const { index, value } of Array.isArray(edits) ? edits : []) {
      const f = elements[index];
      if (!f || sensitiveKind(f) || !this.textField(f)) {
        return { error: "That field can’t be changed." };
      }
      f.focus();
      f.setUserInput(String(value ?? ""));
      set++;
    }
    return { set };
  }

  // --- Saved logins (W30 agentplus) ---

  // The sign-in form's username field (else its password field) around the
  // control, as a ContentDOMReference for the login manager's fillForm, with
  // the form's origin. No value of any field leaves here.
  loginField({ ref, coordinate } = {}) {
    let el = null;
    if (ref) {
      el = this.element(ref);
    } else if (Array.isArray(coordinate) && coordinate.length == 2) {
      el = this.doc.elementFromPoint(Number(coordinate[0]), Number(coordinate[1]));
    } else {
      el = this.doc.activeElement;
    }
    const control = el?.closest?.("button, a[href], input, select, textarea, [role=button], [contenteditable]") ?? el;
    const form = control?.form ?? control?.closest?.("form") ?? null;
    const inputs = form ? [...form.elements].filter(f => f.localName == "input") : control?.localName == "input" ? [control] : [];
    const password = inputs.find(isPassword) ?? null;
    const typed = f => !isPassword(f) && ["text", "email", "tel"].includes(f.type) && !f.hidden && !f.disabled;
    const username = inputs.find(f => typed(f) && /^(username|email)$/.test((f.getAttribute("autocomplete") || "").toLowerCase()))
      ?? inputs.find(f => typed(f) && /\b(e-?mail|user|login|account)\b/i.test(`${f.name} ${f.id} ${f.placeholder}`))
      ?? inputs.find(typed)
      ?? null;
    const field = username ?? password;
    if (!field) {
      return { none: true };
    }
    return { id: lazy.ContentDOMReference.get(field), origin: lazy.LoginHelper.getLoginOrigin(this.doc.documentURI), hasPassword: !!password };
  }

  // Resolves {filled} once the form's password field has a value (the login
  // manager's setUserInput fires "input"), or false if nothing arrives.
  loginFilled({ id } = {}) {
    try {
      const field = lazy.ContentDOMReference.resolve(id);
      const form = field?.form ?? field?.closest?.("form") ?? null;
      const target = (form ? [...form.elements] : [field]).find(isPassword) ?? field;
      if (!target) {
        return { filled: false };
      }
      if (target.value) {
        return { filled: true };
      }
      const win = this.contentWindow;
      return new Promise(resolve => {
        let timer = 0;
        const done = ok => {
          win.clearTimeout(timer);
          target.removeEventListener("input", on);
          resolve({ filled: ok });
        };
        const on = () => target.value && done(true);
        target.addEventListener("input", on);
        timer = win.setTimeout(() => done(!!target.value), 3000);
      });
    } catch (e) {
      return { filled: false };
    }
  }

  // What the agent is about to press, type into, or send keys to.
  describeTarget({ ref, coordinate, keys, value } = {}) {
    let el = null;
    if (ref) {
      el = this.element(ref);
    } else if (Array.isArray(coordinate) && coordinate.length == 2) {
      el = this.doc.elementFromPoint(Number(coordinate[0]), Number(coordinate[1]));
    } else {
      el = this.doc.activeElement;
    }
    if (!el) {
      return { role: "none", text: "" };
    }
    const control = el.closest?.(
      "button, a[href], input, select, textarea, summary, [role=button], [role=link], [role=switch], [role=checkbox], [role=menuitem], [role=tab], [contenteditable]"
    ) ?? el;
    const role = this.role(control) || control.localName;
    const form = control.form ?? control.closest?.("form") ?? null;
    let text = clip(this.name(control, role) || control.textContent, 120);
    let submits = false;
    const press = String(keys || "").split(/\s+/).filter(Boolean);
    const enter = press.find(p => /(^|\+)enter$/i.test(p));
    if (keys) {
      const accel = enter && /(cmd|meta|ctrl|control)\+/i.test(enter);
      if (enter && form && control.localName == "input" && this.editable(control)) {
        submits = true;
        const button = form.querySelector("button:not([type=button]):not([type=reset]), input[type=submit], input[type=image]");
        text = button ? clip(this.name(button, "button"), 120) : "";
      } else if (enter && (role == "button" || role == "link")) {
        submits = !!form && (control.localName == "button" ? (control.type || "submit") == "submit" : ["submit", "image"].includes(control.type));
      } else if (accel && (control.localName == "textarea" || control.isContentEditable)) {
        submits = true;
        const box = this.containerFor(control);
        const button = [...box.querySelectorAll("button, [role=button], input[type=submit]")]
          .find(b => /\b(send|post|reply|submit|publish|comment)\b/i.test(this.name(b, "button") || b.textContent));
        text = button ? clip(this.name(button, "button") || button.textContent, 120) : "";
      } else {
        return { role, text: "", none: true };
      }
    } else if (form && (control.localName == "button" ? (control.type || "submit") == "submit" : ["submit", "image"].includes(control.type))) {
      submits = true;
    }
    const container = this.containerFor(control);
    const checked = control.type == "checkbox" || control.type == "radio" ? control.checked :
      control.getAttribute("aria-checked") == "true" ? true : control.getAttribute("aria-checked") == "false" ? false : null;
    const title = `${this.doc.title} ${clip(this.doc.querySelector("h1")?.textContent, 80)}`;
    const payFrame = [...this.doc.querySelectorAll("iframe")].some(f => /stripe|braintree|adyen|checkout|payment|paypal|card/i.test(`${f.src} ${f.name} ${f.title}`));
    // Where it is (viewport CSS pixels), for the Drive look's pointer.
    const box = control.getBoundingClientRect?.();
    // W23 secfix M3: a click that lands on an embedded frame reaches whatever
    // is inside it, which this page can't describe when it's another site's.
    let frame = null;
    if (["iframe", "frame", "embed", "object"].includes(control.localName)) {
      let crossOrigin = true;
      try {
        crossOrigin = !control.contentDocument || !control.contentDocument.nodePrincipal.equals(this.doc.nodePrincipal);
      } catch {}
      let host = "";
      try {
        host = new URL(control.src || control.data || "", this.doc.baseURI).host;
      } catch {}
      frame = { crossOrigin, host };
    }
    return {
      frame,
      rect: box && this.doc.defaultView.top == this.doc.defaultView ? { x: box.x, y: box.y, width: box.width, height: box.height } : null,
      role,
      tag: control.localName,
      text,
      label: clip(this.name(control, role), 80),
      name: clip(control.getAttribute("name") || "", 40),
      type: control.type || "",
      autocomplete: (control.getAttribute("autocomplete") || "").toLowerCase(),
      href: control.href || control.closest?.("a[href]")?.href || "",
      download: control.closest?.("a[download]")?.getAttribute("download") ?? null,
      submits,
      sensitive: sensitiveKind(control),
      captcha: this.captchaish(el),
      checked,
      value: value == null ? "" : clip(String(value), 200),
      heading: this.headingFor(control),
      context: this.scrub((container?.innerText || "").slice(0, 2000)).slice(0, 800),
      settingsPage: /\b(settings|privacy|security|account|preferences)\b/i.test(title),
      cardOnPage: payFrame || [...this.doc.querySelectorAll("input")].some(f => sensitiveKind(f) == "card"),
      form: form ? {
        role: form.getAttribute("role") || (form.closest("[role=search]") ? "search" : ""),
        action: form.action || "",
        method: form.method || "",
        submitText: clip(this.name(form.querySelector("button:not([type=button]), input[type=submit]") || form, "button"), 80),
        fields: this.fieldsOf(form),
      } : null,
    };
  }

  // --- Acting ---

  get hidden() {
    return this.doc.visibilityState != "visible";
  }

  click({ ref, coordinate, double = false }) {
    const win = this.contentWindow;
    let x, y, el;
    if (ref) {
      el = this.element(ref);
      el.scrollIntoView({ block: "center", inline: "center", behavior: "instant" });
      const rect = el.getBoundingClientRect();
      x = rect.left + rect.width / 2;
      y = rect.top + rect.height / 2;
    } else if (Array.isArray(coordinate) && coordinate.length == 2) {
      [x, y] = coordinate.map(Number);
    } else {
      throw new Error("Pass a ref or a coordinate [x, y]");
    }
    const target = this.doc.elementFromPoint(x, y) || el;
    if (!target) {
      throw new Error(`Nothing at (${Math.round(x)}, ${Math.round(y)})`);
    }
    // A visible page gets real (trusted) mouse events at the point, like a
    // person's click. A background tab (an agent working while you're in
    // another tab) can't take pointer input, so the element is clicked
    // directly: links, buttons, checkboxes and submits all still work.
    let synthesized = false;
    if (!this.hidden && typeof win.synthesizeMouseEvent == "function") {
      try {
        win.synthesizeMouseEvent("mousemove", x, y, {});
        for (let i = 1; i <= (double ? 2 : 1); i++) {
          win.synthesizeMouseEvent("mousedown", x, y, { button: 0, clickCount: i });
          win.synthesizeMouseEvent("mouseup", x, y, { button: 0, clickCount: i });
        }
        synthesized = true;
      } catch (e) {
        synthesized = false;
      }
    }
    if (!synthesized) {
      const clickable = el && (el == target || el.contains(target)) ? el : target;
      clickable.focus?.();
      clickable.click();
      if (double) {
        clickable.dispatchEvent(new win.MouseEvent("dblclick", { bubbles: true, cancelable: true, detail: 2 }));
      }
    }
    return { clicked: this.describe(target) };
  }

  editable(el) {
    if (!el) {
      return false;
    }
    if (el.localName == "textarea") {
      return !el.readOnly && !el.disabled;
    }
    if (el.localName == "input") {
      return !el.readOnly && !el.disabled && !["checkbox", "radio", "button", "submit", "reset", "file", "image", "range", "color", "hidden"].includes(el.type);
    }
    return el.isContentEditable;
  }

  // Inserts text at the caret of the focused (or given) field, the way an
  // input method does, so the page sees ordinary input events. Works in
  // background tabs too.
  type({ text, ref }) {
    text = String(text ?? "");
    if (ref) {
      this.element(ref).focus();
    }
    const el = this.doc.activeElement;
    if (sensitiveKind(el)) {
      throw new Error(REFUSED[sensitiveKind(el)]);
    }
    if (!this.editable(el)) {
      throw new Error("No text field is focused. Click one first, or pass its ref.");
    }
    if (el.localName == "input" || el.localName == "textarea") {
      let start = el.value.length;
      let end = start;
      try {
        start = el.selectionStart ?? start;
        end = el.selectionEnd ?? end;
      } catch (e) {
        // Inputs like email have no selection API.
      }
      el.setUserInput(el.value.slice(0, start) + text + el.value.slice(end));
      try {
        el.setSelectionRange(start + text.length, start + text.length);
      } catch (e) {}
    } else {
      this.doc.execCommand("insertText", false, text);
    }
    return { typed: text.length, into: this.describe(el) };
  }

  // One or more key presses, space-separated: "Enter", "Tab", "cmd+a",
  // "shift+Tab". A visible page gets real keystrokes; a background tab
  // gets the result of the common ones (submit, focus moves, deletes).
  key({ keys }) {
    const presses = String(keys || "")
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 50);
    if (!presses.length) {
      throw new Error("Pass keys, e.g. \"Enter\" or \"cmd+a\"");
    }
    const focused = sensitiveKind(this.doc.activeElement);
    if (focused && presses.some(p => !/^(shift\+)?tab$/i.test(p))) {
      throw new Error(REFUSED[focused]);
    }
    const win = this.contentWindow;
    let tip = null;
    if (!this.hidden) {
      tip = Cc["@mozilla.org/text-input-processor;1"].createInstance(Ci.nsITextInputProcessor);
      if (!tip.beginInputTransactionForTests(win)) {
        tip = null;
      }
    }
    for (const press of presses) {
      const parts = press.split("+");
      const main = parts.pop();
      const mods = parts.map(m => MODIFIERS[m.toLowerCase()]).filter(Boolean);
      const [key, code] = NAMED_KEYS[main.toLowerCase()] || [main, ""];
      if (tip) {
        const event = dict => new win.KeyboardEvent("", dict);
        for (const [mkey, mcode] of mods) {
          tip.keydown(event({ key: mkey, code: mcode }));
        }
        const dict = { key, code: code || tip.guessCodeValueOfPrintableKeyInUSEnglishKeyboardLayout(key) };
        if (key.length == 1) {
          dict.keyCode = tip.guessKeyCodeValueOfPrintableKeyInUSEnglishKeyboardLayout(key);
        }
        tip.keydown(event(dict));
        tip.keyup(event(dict));
        for (const [mkey, mcode] of mods.reverse()) {
          tip.keyup(event({ key: mkey, code: mcode }));
        }
      } else {
        this.emulateKey(key, mods.map(([m]) => m));
      }
    }
    return { pressed: presses };
  }

  emulateKey(key, mods) {
    const win = this.contentWindow;
    const el = this.doc.activeElement || this.doc.body;
    const init = {
      key,
      bubbles: true,
      cancelable: true,
      metaKey: mods.includes("Meta"),
      ctrlKey: mods.includes("Control"),
      altKey: mods.includes("Alt"),
      shiftKey: mods.includes("Shift"),
    };
    const proceed = el.dispatchEvent(new win.KeyboardEvent("keydown", init));
    if (proceed) {
      if (key == "Enter") {
        if (el.form && el.localName == "input") {
          el.form.requestSubmit();
        } else if (el.localName == "a" || el.localName == "button" || this.role(el) == "button") {
          el.click();
        } else if (el.localName == "textarea" || el.isContentEditable) {
          this.type({ text: "\n" });
        }
      } else if (key == "Tab") {
        this.moveFocus(el, init.shiftKey ? -1 : 1);
      } else if (key == "Backspace" && this.editable(el) && (el.localName == "input" || el.localName == "textarea")) {
        const end = el.selectionEnd ?? el.value.length;
        const start = el.selectionStart == end ? Math.max(0, end - 1) : el.selectionStart;
        el.setUserInput(el.value.slice(0, start) + el.value.slice(end));
      } else if (key.length == 1 && !init.metaKey && !init.ctrlKey && this.editable(el)) {
        this.type({ text: key });
      }
    }
    el.dispatchEvent(new win.KeyboardEvent("keyup", init));
  }

  moveFocus(from, direction) {
    const focusable = [
      ...this.doc.querySelectorAll("a[href], button, input, select, textarea, [tabindex], [contenteditable]"),
    ].filter(el => el.tabIndex >= 0 && !el.disabled && this.visible(el));
    const index = focusable.indexOf(from);
    const next = focusable[(index + direction + focusable.length) % focusable.length];
    next?.focus();
  }

  formInput({ ref, value }) {
    const el = this.element(ref);
    const win = this.contentWindow;
    if (sensitiveKind(el)) {
      throw new Error(REFUSED[sensitiveKind(el)]);
    }
    if (el.disabled) {
      throw new Error("That field is disabled.");
    }
    if (el.localName == "select") {
      const wanted = Array.isArray(value) ? value.map(String) : [String(value)];
      let found = 0;
      for (const option of el.options) {
        const match = wanted.includes(option.value) || wanted.includes(option.label.trim());
        if (match) {
          found++;
        }
        if (el.multiple || match) {
          option.selected = match;
        }
      }
      if (!found) {
        throw new Error(`No option matches ${JSON.stringify(value)}.`);
      }
      el.dispatchEvent(new win.Event("input", { bubbles: true }));
      el.dispatchEvent(new win.Event("change", { bubbles: true }));
      return { set: this.describe(el), value: [...el.selectedOptions].map(o => o.label) };
    }
    if (el.localName == "input" && (el.type == "checkbox" || el.type == "radio")) {
      const want = value === true || value === "true" || value === "on" || value === 1;
      if (el.checked != want && !(el.type == "radio" && !want)) {
        el.click();
      }
      return { set: this.describe(el), checked: el.checked };
    }
    if (el.localName == "input" || el.localName == "textarea") {
      el.focus();
      el.setUserInput(String(value ?? ""));
      return { set: this.describe(el), value: el.value };
    }
    if (el.isContentEditable) {
      el.focus();
      this.doc.execCommand("selectAll");
      this.doc.execCommand("insertText", false, String(value ?? ""));
      return { set: this.describe(el) };
    }
    throw new Error("That element isn't a form field.");
  }

  scroll({ direction = "down", amount = 1, ref }) {
    const win = this.contentWindow;
    if (ref) {
      this.element(ref).scrollIntoView({ block: "center", behavior: "instant" });
    } else {
      const pages = Math.max(0.1, Math.min(20, Number(amount) || 1));
      const dy = { down: 1, up: -1 }[direction] || 0;
      const dx = { right: 1, left: -1 }[direction] || 0;
      win.scrollBy({
        top: dy * win.innerHeight * 0.8 * pages,
        left: dx * win.innerWidth * 0.8 * pages,
        behavior: "instant",
      });
    }
    return { scrollX: Math.round(win.scrollX), scrollY: Math.round(win.scrollY) };
  }
}
