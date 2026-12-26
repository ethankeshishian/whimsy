/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// W25 hover cards, the page side: every http(s) link the pointer enters is
// reported at once (the parent's WhimsyLinkHover waits the one 500ms delay
// and draws the card), and leaving it is reported too. Private tabs
// included: there the card shows only the link's text and address. Also the
// AI summary's page helpers (passages, PDF pages) and wheel forwarding.

import { setTimeout, clearTimeout } from "resource://gre/modules/Timer.sys.mjs";

const PREF = "whimsy.feature.hover-cards";
// page-1.3: a passage's tint eases from 32% to 18% over 600ms.
const LEVELS = [32, 30, 28, 26, 24, 22, 20, 18];
const TINT_MS = 600;

export class WhimsyAIPreviewChild extends JSWindowActorChild {
  link = null;
  scrollWatch = null;
  // A link a scroll took the card from, while the pointer is still on it.
  rearm = null;
  // A click consumes this hover, even when the page prevents navigation.
  clickedLink = null;

  get enabled() {
    return Services.prefs.getBoolPref(PREF, true);
  }

  handleEvent(event) {
    switch (event.type) {
      case "mouseover":
        this.onOver(event);
        break;
      case "mouseout":
        if (this.clickedLink && !this.clickedLink.contains(event.relatedTarget)) {
          this.clickedLink = null;
        }
        if (this.link && !this.link.contains(event.relatedTarget)) {
          this.leave();
        }
        if (this.rearm && !this.rearm.link.contains(event.relatedTarget)) {
          this.watchRearm(null);
        }
        break;
      case "mousedown": {
        const link = this.link ?? this.rearm?.link;
        if (link?.contains(event.target)) {
          this.clickedLink = link;
          this.link = null;
          this.shown = false;
          this.watchScroll(false);
          this.watchRearm(null);
          // Any button/modifier, even if the page handles the event.
          // Unlike Leave this bypasses the People hover bridge.
          this.sendAsyncMessage("WhimsyAIPreview:Dismiss");
        }
        break;
      }
      case "pagehide":
        this.leave();
        this.watchRearm(null);
        this.clickedLink = null;
        break;
    }
  }

  receiveMessage({ name, data }) {
    switch (name) {
      case "WhimsyAIPreview:Scroll":
        this.scrollBy(data);
        break;
      case "WhimsyAIPreview:Passage":
        return this.tintPassage(data);
      case "WhimsyAIPreview:PdfPages":
        return this.pdfPages(data);
      case "WhimsyAIPreview:PdfTurn":
        return this.pdfTurn(data);
    }
    return null;
  }

  didDestroy() {
    this.clearPassage();
    this.watchScroll(false);
    this.watchRearm(null);
  }

  // ---- A summary's passage chip (page-1.3) ----

  findPassage(win, quote) {
    const sel = win.getSelection();
    const body = win.document.body;
    if (!body) {
      return null;
    }
    const tries = [quote, quote.split(/\s+/).slice(0, 8).join(" ")];
    for (const text of tries) {
      sel.removeAllRanges();
      sel.collapse(body, 0);
      if (text.length >= 8 && win.find(text, false, false, false, false, false, false) && sel.rangeCount) {
        const range = sel.getRangeAt(0).cloneRange();
        sel.removeAllRanges();
        return range;
      }
    }
    sel.removeAllRanges();
    return null;
  }

  // Scrolls the passage a third of the way down and tints it with the
  // accent, 32% easing to 18%, until the next scroll.
  async tintPassage({ quote, color, reduced }) {
    const win = this.contentWindow;
    this.clearPassage();
    if (!win || !quote) {
      return false;
    }
    const range = this.findPassage(win, String(quote));
    if (!range) {
      return false;
    }
    const token = (this.passageToken = (this.passageToken ?? 0) + 1);
    // Hidden documents need no motion, and may never receive animation frames.
    const animate = !reduced && !win.document.hidden;
    const behavior = animate ? "smooth" : "instant";
    const rect = range.getBoundingClientRect();
    const target = Math.max(0, Math.min(win.scrollMaxY, win.scrollY + rect.top - win.innerHeight / 3));
    let moved = false;
    if (win.scrollMaxY > 0) {
      moved = Math.abs(target - win.scrollY) > 1;
      win.scrollTo({ top: target, behavior });
    } else {
      const el = range.startContainer.nodeType == 1 ? range.startContainer : range.startContainer.parentElement;
      el?.scrollIntoView({ block: "center", behavior });
      moved = animate;
    }
    if (moved && animate) {
      await new Promise(resolve => {
        const done = () => {
          win.clearTimeout(timer);
          win.removeEventListener("scrollend", done, true);
          resolve();
        };
        const timer = win.setTimeout(done, 1000);
        win.addEventListener("scrollend", done, true);
      });
    }
    if (token != this.passageToken || !this.contentWindow) {
      return false;
    }
    // The layout can shift while the scroll runs (a side panel opening, images loading): land exactly.
    if (win.scrollMaxY > 0) {
      const landed = range.getBoundingClientRect().top - win.innerHeight / 3;
      const fixed = Math.max(0, Math.min(win.scrollMaxY, win.scrollY + landed));
      if (Math.abs(fixed - win.scrollY) > 8) {
        win.scrollTo({ top: fixed, behavior: "instant" });
      }
    }
    this.paintPassage(win, range, String(color || "AccentColor"), !animate);
    return true;
  }

  paintPassage(win, range, color, reduced) {
    const utils = win.windowUtils;
    if (this.passageSheet?.color != color) {
      if (this.passageSheet) {
        try {
          utils.removeSheetUsingURIString(this.passageSheet.uri, utils.AUTHOR_SHEET);
        } catch {}
      }
      const rules = LEVELS.map(p => `::highlight(whimsy-passage-${p}){background-color:color-mix(in srgb,${color} ${p}%,transparent)}`).join("");
      const uri = "data:text/css," + encodeURIComponent(rules);
      utils.loadSheetUsingURIString(uri, utils.AUTHOR_SHEET);
      this.passageSheet = { uri, color };
    }
    const highlights = win.CSS.highlights;
    const highlight = new win.Highlight(range);
    let name = null;
    const show = level => {
      const next = `whimsy-passage-${level}`;
      if (next != name) {
        if (name) {
          highlights.delete(name);
        }
        highlights.set(next, highlight);
        name = next;
      }
    };
    const token = this.passageToken;
    let frame = 0;
    let finishTimer = 0;
    const clear = () => {
      win.cancelAnimationFrame(frame);
      clearTimeout(finishTimer);
      if (name) {
        highlights.delete(name);
        name = null;
      }
      win.removeEventListener("scroll", onScroll, true);
    };
    // Scroll events are queued. Snapshot the landing position and install
    // the listener synchronously, so the arrival's delayed events are harmless
    // and the reader's next scroll cannot fall into a frame-sized gap.
    const positions = new Map([[win.document, [win.scrollX, win.scrollY]]]);
    for (let el = range.startContainer.nodeType == 1 ? range.startContainer : range.startContainer.parentElement;
         el; el = el.parentElement) {
      positions.set(el, [el.scrollLeft, el.scrollTop]);
    }
    const onScroll = event => {
      const target = event.target == win ? win.document : event.target;
      const before = positions.get(target);
      const after = target == win.document ? [win.scrollX, win.scrollY] : [target.scrollLeft, target.scrollTop];
      if (this.passageToken == token && (!before || before[0] != after[0] || before[1] != after[1])) {
        this.clearPassage();
      }
    };
    this.passageClear = clear;
    if (reduced) {
      show(LEVELS.at(-1));
    } else {
      const start = win.performance.now();
      const step = now => {
        if (this.passageToken != token || !name && now != start) {
          return;
        }
        const t = Math.min(1, (now - start) / TINT_MS);
        const eased = 1 - Math.pow(1 - t, 3);
        const want = 32 - 14 * eased;
        show(LEVELS.reduce((a, b) => (Math.abs(b - want) < Math.abs(a - want) ? b : a)));
        if (t < 1) {
          frame = win.requestAnimationFrame(step);
        }
      };
      step(start);
      // Motion is cosmetic: a window hidden mid-ease must still reach the
      // final tint on its original deadline, without needing another frame.
      finishTimer = setTimeout(() => {
        if (this.passageToken == token) {
          win.cancelAnimationFrame(frame);
          show(LEVELS.at(-1));
        }
      }, TINT_MS);
    }
    win.addEventListener("scroll", onScroll, { capture: true, passive: true });
  }

  clearPassage() {
    this.passageToken = (this.passageToken ?? 0) + 1;
    try {
      this.passageClear?.();
    } catch {}
    this.passageClear = null;
  }

  // ---- PDFs in Firefox's viewer ----

  get pdfApp() {
    const app = this.contentWindow?.wrappedJSObject?.PDFViewerApplication;
    return app?.pdfDocument ? app : null;
  }

  // Each page's text; a page with no text layer is read by on-device text
  // recognition first (page-11.3). Every question and every further part of
  // a long summary asks again, so a page is only ever read once.
  async pdfPages({ ocr = true, maxPages = 400 } = {}) {
    const app = this.pdfApp;
    if (!app) {
      return null;
    }
    const pdf = app.pdfDocument;
    const count = Math.min(Number(pdf.numPages) || 0, maxPages);
    const pages = [];
    let recognized = 0;
    for (let n = 1; n <= count; n++) {
      // Values a content promise resolves to come back Xray-wrapped; pdf.js's objects are plain JS.
      const page = Cu.waiveXrays(await pdf.getPage(n));
      let text = await this.onceForPage(this.layerTexts, page, () => this.layerText(page));
      if (!text && ocr) {
        text = (await this.onceForPage(this.recognizedTexts, page, () => this.recognizePage(page, n))) ?? "";
        if (text) {
          recognized++;
        }
      }
      pages.push({ n, text });
    }
    return { pages, total: Number(pdf.numPages) || count, recognized };
  }

  // pdf.js keeps one object per page while the document is open: the text
  // read from it is kept as long as the page is, and no longer.
  layerTexts = new WeakMap();
  recognizedTexts = new WeakMap();

  // `read`'s answer for a page, shared with a read already running. One that
  // failed (it threw, or answered null) isn't kept: the next ask tries again.
  onceForPage(texts, page, read) {
    let reading = texts.get(page);
    if (!reading) {
      reading = read();
      texts.set(page, reading);
      const forget = () => texts.get(page) == reading && texts.delete(page);
      reading.then(text => text === null && forget(), forget);
    }
    return reading;
  }

  async layerText(page) {
    const content = await page.getTextContent();
    return [...Cu.waiveXrays(content).items].map(item => String(item?.str ?? "")).join(" ").replace(/\s+/g, " ").trim();
  }

  // Tests: a stand-in answers instead of the real (slow, platform) call.
  async testRecognizedText(n) {
    try {
      const { text } = await this.sendQuery("WhimsyAIPreview:RecognizeText", { page: n });
      return text;
    } catch {
      return null;
    }
  }

  // The page's recognized text, or null when recognition failed or stalled.
  async recognizePage(page, n) {
    const stood = await this.testRecognizedText(n);
    if (stood != null) {
      return stood;
    }
    const win = this.contentWindow;
    const doc = win.document;
    try {
      const content = win.wrappedJSObject;
      const scale = new content.Object();
      scale.scale = 2;
      const viewport = page.getViewport(scale);
      const canvas = doc.createElement("canvas");
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      const params = new content.Object();
      params.canvasContext = Cu.waiveXrays(canvas.getContext("2d"));
      params.viewport = viewport;
      await Cu.waiveXrays(page.render(params)).promise;
      const img = doc.createElement("img");
      img.src = canvas.toDataURL("image/png");
      await img.decode();
      // The OS text-recognition service can stall; a page that never
      // answers reads as text-free rather than hanging the summary (and
      // the test suite) forever.
      const lines = await Promise.race([
        img.recognizeCurrentImageText(),
        new Promise(resolve => win.setTimeout(() => resolve(null), 10000)),
      ]);
      if (!lines) {
        return null;
      }
      return [...lines].map(line => String(line.string ?? "")).join(" ").replace(/\s+/g, " ").trim();
    } catch (e) {
      console.error("Whimsy: PDF text recognition", e);
      return null;
    }
  }

  pdfTurn({ page }) {
    const app = this.pdfApp;
    if (!app || !(page >= 1)) {
      return false;
    }
    app.page = page;
    return true;
  }

  // A wheel event over a hover card that the card didn't take (it was at
  // its end): replayed on the page underneath, as the card closes.
  scrollBy({ screenX, screenY, deltaX, deltaY, deltaZ, deltaMode, modifiers = 0 }) {
    const win = this.contentWindow;
    const utils = win?.windowUtils;
    if (!utils) {
      return;
    }
    const x = screenX - win.mozInnerScreenX;
    const y = screenY - win.mozInnerScreenY;
    // Whole lines or pages only; pixel deltas (a trackpad) have none.
    const whole = delta => (deltaMode == 0 ? 0 : Math.trunc(delta));
    const lineOrPageDeltaX = whole(deltaX);
    const lineOrPageDeltaY = whole(deltaY);
    utils.sendWheelEvent(x, y, deltaX, deltaY, deltaZ, deltaMode, modifiers & 0x0f, lineOrPageDeltaX, lineOrPageDeltaY, 0);
  }

  onOver(event) {
    const link = event.target?.closest?.("a[href]");
    if (link == this.link || (link && link == this.clickedLink)) {
      return;
    }
    if (this.link) {
      this.leave();
    }
    if (!link || !/^https?:/i.test(link.href) || !this.enabled || this.isInPage(link)) {
      return;
    }
    this.link = link;
    this.watchScroll(true);
    this.show();
  }

  // While a link is hovered, a scroll that moves it (the page's own, or a
  // box it sits in) counts as leaving it: its card closes, and a link that
  // slides under a still pointer mid-scroll gets no card until the page
  // stops (the card's popup must not drop in under a gesture in progress).
  watchScroll(on) {
    if (on && !this.scrollWatch) {
      const win = this.contentWindow;
      if (!win) {
        return;
      }
      const onScroll = event => {
        const link = this.link;
        const target = event.target;
        if (link && (target == link.ownerDocument || (target?.nodeType == 1 && target.contains(link)))) {
          this.leave();
          this.watchRearm(link);
        }
      };
      win.addEventListener("scroll", onScroll, { capture: true, passive: true });
      this.scrollWatch = { win, onScroll };
    } else if (!on && this.scrollWatch) {
      const { win, onScroll } = this.scrollWatch;
      this.scrollWatch = null;
      try {
        win.removeEventListener("scroll", onScroll, { capture: true });
      } catch {
        // The page is already gone.
      }
    }
  }

  // The page scrolled under a pointer that stayed on a link: no mouseover
  // comes again while it stays there, so the pointer's next real move on
  // that link counts as arriving on it (once the page has stopped).
  watchRearm(link) {
    if (this.rearm) {
      const { win, onMove } = this.rearm;
      this.rearm = null;
      try {
        win.removeEventListener("mousemove", onMove, { capture: true });
      } catch {
        // The page is already gone.
      }
    }
    const win = link && this.contentWindow;
    if (!win) {
      return;
    }
    const onMove = event => {
      if (event.target?.closest?.("a[href]") == link && this.link != link) {
        this.watchRearm(null);
        this.onOver(event);
      }
    };
    win.addEventListener("mousemove", onMove, { capture: true, passive: true });
    this.rearm = { win, link, onMove };
  }

  // W30: links that stay on the page you're on get no card; a card about
  // them says nothing new. Owner's screenshot: a pull request's own
  // "Checks 86" tab (a link to /pull/N/checks, in the page's tab bar with
  // the current tab marked aria-current) showed a card about the same pull
  // request. In-page means:
  //   - the same document (href="#", a table of contents);
  //   - a tab (role="tab", or inside role="tablist");
  //   - a control for part of this page (aria-controls);
  //   - the current item (aria-current, aria-selected), which is here;
  //   - in a tab bar of this page: a nav whose current item is this very
  //     page, going to a view of it (the same origin, a path that's this
  //     page's own, one of its sub-paths, or a sibling of it).
  // A site's own navigation to other pages (its current item isn't this
  // page, or the address is elsewhere on the site) still gets a card.
  isInPage(link) {
    const here = this.document?.documentURI ?? "";
    const strip = url => url.split("#")[0];
    if (strip(link.href) == strip(here)) {
      return true;
    }
    if (link.closest('[role="tab"], [role="tablist"]') || link.hasAttribute("aria-controls") || isCurrent(link)) {
      return true;
    }
    const bar = link.closest('nav, [role="navigation"], [role="menubar"]');
    if (!bar) {
      return false;
    }
    const current = [...bar.querySelectorAll("a[href]")].find(a => a != link && isCurrent(a));
    return !!current && samePath(current.href, here) && viewOf(link.href, here);
  }

  show() {
    const link = this.link;
    const win = this.contentWindow;
    if (!link?.isConnected || !win) {
      return;
    }
    const rect = link.getBoundingClientRect();
    this.shown = true;
    this.sendAsyncMessage("WhimsyAIPreview:Show", {
      url: link.href,
      // The link's own words, as a screen reader says them (its label, else
      // its text with a space between its parts), else its title.
      title: (linkText(link, win) || link.title || "").replace(/\s+/g, " ").trim().slice(0, 200),
      // The page you're on's own preview image: a link whose image is the
      // same one shows the site's default, not a picture of that page.
      pageImage: pageImage(this.document),
      x: win.mozInnerScreenX + rect.left,
      y: win.mozInnerScreenY + rect.top,
      width: rect.width,
      height: rect.height,
    });
  }

  leave() {
    const link = this.link;
    this.link = null;
    this.watchScroll(false);
    if (link && this.shown) {
      this.shown = false;
      this.sendAsyncMessage("WhimsyAIPreview:Leave", { url: link.href });
    }
  }
}

function isCurrent(link) {
  const current = link.getAttribute("aria-current");
  return (!!current && current != "false") || link.getAttribute("aria-selected") == "true";
}

function parts(href) {
  try {
    const url = new URL(href);
    return { origin: url.origin, path: url.pathname.split("/").filter(Boolean) };
  } catch {
    return null;
  }
}

function samePath(a, b) {
  const [x, y] = [parts(a), parts(b)];
  return !!x && !!y && x.origin == y.origin && x.path.join("/") == y.path.join("/");
}

// `href` is a view of the page at `here`: the same origin, and its path is
// this one's, a sub-path of it, or a sibling of it (/pull/1, /pull/1/checks,
// and /pull/1/files are all views of one pull request).
function viewOf(href, here) {
  const [x, y] = [parts(href), parts(here)];
  if (!x || !y || x.origin != y.origin) {
    return false;
  }
  let common = 0;
  while (common < x.path.length && common < y.path.length && x.path[common] == y.path[common]) {
    common++;
  }
  return common >= 1 && common >= Math.min(x.path.length, y.path.length) - 1;
}

// Formatting inside a word ("<b>Sum</b>mary") joins with no space; any other
// element (a span for a label, another for its counter) is its own part.
const INLINE = new Set(["a", "abbr", "b", "bdi", "bdo", "cite", "code", "data", "del", "dfn", "em", "i", "ins", "kbd", "mark", "q", "s", "samp", "small", "strong", "sub", "sup", "time", "u", "var", "wbr"]);
const SKIP = new Set(["script", "style", "template", "noscript", "svg", "math", "button", "select", "textarea"]);

/**
 * The link's words as assistive technology names it: aria-labelledby,
 * aria-label, else its text with a space between its parts (GitHub's
 * "Checks" and its counter "86" read "Checks 86", not "Checks86"), images
 * by their alt text, hidden parts left out, and a count said twice (a
 * visible counter and its screen-reader copy, "86 (86)") said once.
 */
export function linkText(link, win) {
  const doc = link.ownerDocument;
  const labelledBy = (link.getAttribute("aria-labelledby") || "")
    .split(/\s+/)
    .filter(Boolean)
    .map(id => doc.getElementById(id)?.textContent ?? "")
    .join(" ")
    .trim();
  const label = labelledBy || link.getAttribute("aria-label")?.trim();
  if (label) {
    return tidy(label);
  }
  const out = [];
  const walk = node => {
    for (const child of node.childNodes) {
      if (child.nodeType == 3) {
        out.push(child.data);
        continue;
      }
      if (child.nodeType != 1) {
        continue;
      }
      const tag = child.localName;
      if (SKIP.has(tag) || child.hidden || child.getAttribute("aria-hidden") == "true") {
        continue;
      }
      const style = win?.getComputedStyle(child);
      if (style && (style.display == "none" || style.visibility == "hidden")) {
        continue;
      }
      if (tag == "img") {
        out.push(" ", child.getAttribute("alt") || "", " ");
        continue;
      }
      const spaced = !INLINE.has(tag);
      if (spaced) {
        out.push(" ");
      }
      walk(child);
      if (spaced) {
        out.push(" ");
      }
    }
  };
  walk(link);
  return tidy(out.join(""));
}

// Spaces collapsed, and a count said twice in a row ("86 (86)": a visible
// counter, then its screen-reader copy) said once.
function tidy(text) {
  const count = word => /^\(?(\d[\d,.]*[kKmM+]?)\)?$/.exec(word)?.[1] ?? null;
  const words = String(text).replace(/\s+/g, " ").trim().split(" ");
  return words.filter((word, i) => !i || !count(word) || count(word) != count(words[i - 1])).join(" ");
}

function pageImage(doc) {
  const value = doc
    ?.querySelector('meta[property="og:image"], meta[name="og:image"], meta[name="twitter:image"], meta[property="twitter:image"]')
    ?.getAttribute("content")
    ?.trim();
  if (!value) {
    return null;
  }
  try {
    return new URL(value, doc.baseURI).href;
  } catch {
    return null;
  }
}
