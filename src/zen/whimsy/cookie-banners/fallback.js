/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Runs only after Autoconsent completes a rule pass without a CMP. Keep this
// outside the vendored directory so CMP updates cannot overwrite the fallback.
(() => {
  const CONTROL = 'button, input[type="button"], input[type="submit"], a, [role="button"]';
  const CLOSE = /^(dismiss|close|no thanks|got it|[x✕×✖])$/i;
  const ACCEPT = /^(accept( all( cookies)?)?|allow( all( cookies)?)?|agree|i agree|ok(ay)?)$/i;
  const COOKIE = /\bcookies?\b|\b(cookie consent|consent preferences|privacy choices)\b/i;
  const SENSITIVE = /\b(log[ -]?in|sign[ -]?in|password|payment|checkout|credit card|subscribe|subscription)\b/i;
  // A close/acknowledgement label alone is not evidence of non-consent.
  const IMPLIED_COOKIE_USE = /\b(by|if|when|click(?:ing)?|tapp?ing|press(?:ing)?|select(?:ing)?)\b.{0,180}\b(use|store|set|enable|share|track|collect)\b.{0,80}\b(cookies?|data)\b/i;
  const IMPLIED_CONSENT = /\b(by|if|when)\b.{0,180}\b(agree|consent|accept|allow)\b|\b(closing|dismiss(?:ing)?|continu(?:e|ing)|got it)\b.{0,100}\b(consent|agree|accept|allow)\b|\b(consent|agree|accept|allow)\b.{0,100}\b(closing|dismiss(?:ing)?|continu(?:e|ing)|got it)\b/i;
  // How long the fallback watches the page after it switches on. Notices
  // from unknown platforms are injected by a script the page loads early, so
  // they show up within a few seconds of Autoconsent finishing its rule pass
  // (itself a few seconds after load); 12 s leaves room for a slow network or
  // a notice shown after a short delay. Past that, a page that keeps
  // changing (a web app, a feed, a clock) would otherwise pay for a scan
  // for as long as it stays open. One scan still follows the first scroll.
  const WINDOW_MS = 12000;
  // At most two scans a second while watching: fast enough that a notice is
  // gone before anyone reads it, and a page that changes every frame costs
  // about 24 scans in total instead of one per frame.
  const SCAN_INTERVAL_MS = 500;
  // Notices sit within 32 px of a viewport edge (checked again in scan()).
  // Hit-test points along each edge, at two depths, find them without
  // computing the style of every container on the page.
  const EDGE_DEPTHS = [12, 48];
  const EDGE_STEPS = 8;
  // Elements whose role or name makes them notice-like even when no sample
  // point lands on them. Attribute selectors need no style flush.
  const NAMED = '[role="dialog"], [role="alertdialog"], [role="banner"], [role="region"], ' +
    '[id*="cookie" i], [class*="cookie" i], [id*="consent" i], [class*="consent" i]';
  const MAX_CANDIDATES = 300;
  const attempted = new WeakSet();
  let observer;
  let active = false;
  // When the watch window ends; null until the page is first visible while
  // active, so a tab opened in the background keeps its window for later.
  let windowEnd = null;
  let windowTimer = 0;
  let scanTimer = 0;
  let lastScan = -Infinity;
  let watching = false;

  function visible(element) {
    const style = getComputedStyle(element);
    const rect = element.getBoundingClientRect();
    return style.display !== "none" && style.visibility === "visible" &&
      Number(style.opacity) > 0 && rect.width > 0 && rect.height > 0 &&
      rect.bottom > 0 && rect.right > 0 && rect.top < innerHeight && rect.left < innerWidth;
  }

  function label(element) {
    return (element.getAttribute("aria-label") || element.textContent || element.value || "")
      .replace(/\s+/g, " ").trim();
  }

  function nonBlocking(element) {
    if (document.querySelector('[aria-modal="true"], dialog[open], [inert]')) {
      return false;
    }
    if ([document.documentElement, document.body].some(node =>
      /hidden|clip/.test(getComputedStyle(node).overflowY))) {
      return false;
    }
    // A separate backdrop can block the page even when the notice is small.
    const points = [[innerWidth / 2, innerHeight / 2], [1, 1], [innerWidth - 2, innerHeight - 2]];
    return points.every(([x, y]) => {
      const top = document.elementFromPoint(x, y);
      if (!top || element.contains(top)) {
        return true;
      }
      const rect = top.getBoundingClientRect();
      return getComputedStyle(top).position !== "fixed" ||
        rect.width * rect.height < innerWidth * innerHeight * 0.65;
    });
  }

  function scan() {
    if (!active || !document.body) {
      return;
    }
    lastScan = performance.now();
    for (const element of candidates()) {
      // Only fixed or sticky elements can qualify (checked again below), and
      // computed style is far cheaper than reading the text of every
      // container on a page that keeps changing. Every test here is a pure
      // read, so testing this first changes no result.
      const style = getComputedStyle(element);
      if (!["fixed", "sticky"].includes(style.position)) {
        continue;
      }
      // Limit both the scope of text matching and the geometry. Never hide a
      // page-sized container, a form, a modal, or an ordinary site dialog.
      const text = (element.textContent || "").replace(/\s+/g, " ").trim();
      if (text.length > 1500 || !COOKIE.test(text) || SENSITIVE.test(text) ||
          element.closest('form, dialog, [aria-modal="true"]') ||
          element.querySelector('form, input:not([type="button"]):not([type="submit"]), select, textarea, [contenteditable="true"]') ||
          !visible(element)) {
        continue;
      }
      const rect = element.getBoundingClientRect();
      if (!["fixed", "sticky"].includes(style.position) ||
          rect.height > innerHeight * 0.35 ||
          Math.min(Math.abs(rect.top), Math.abs(rect.left),
            Math.abs(innerHeight - rect.bottom), Math.abs(innerWidth - rect.right)) > 32) {
        continue;
      }
      const controls = [...element.querySelectorAll(CONTROL)].filter(visible);
      const buttons = controls.filter(control => control.matches('button, input, [role="button"]'));
      // Unknown preference workflows belong to CMP rules. This fallback only
      // recognises notices offering Accept plus optional non-consent closes.
      if (!controls.some(control => ACCEPT.test(label(control))) ||
          buttons.some(control => !ACCEPT.test(label(control)) && !CLOSE.test(label(control)))) {
        continue;
      }
      const close = controls.find(control => CLOSE.test(label(control)) &&
        !control.disabled && control.getAttribute("aria-disabled") !== "true" &&
        !control.matches('input[type="submit"], button[type="submit"]') &&
        // An accessible label must not disguise visible Accept text (or vice
        // versa), and a close link must not navigate to a consent endpoint.
        !/\b(accept|agree|consent|allow|enable)\b/i.test(
          `${control.textContent} ${control.value || ""} ${control.title} ${label(control)}`) &&
        (!control.matches("a[href]") || control.getAttribute("href").startsWith("#")));
      if (close && !IMPLIED_CONSENT.test(text) && !IMPLIED_COOKIE_USE.test(text) &&
          !IMPLIED_CONSENT.test(close.getAttribute("title") || "")) {
        if (!attempted.has(close)) {
          attempted.add(close);
          close.click();
        }
      } else if (nonBlocking(element)) {
        // Cosmetic removal is deliberately not consent, nor a persisted choice.
        element.style.setProperty("display", "none", "important");
      }
    }
  }

  // The elements a notice could be: whatever sits under the edge sample
  // points (and their ancestors, which include a fixed container whose own
  // box lets clicks through), plus notice-like roles and names. Returned in
  // document order, like the full-page scan this replaces.
  function candidates() {
    const found = new Set();
    const add = element => {
      for (let node = element; node && node !== document.body && node !== document.documentElement &&
          found.size < MAX_CANDIDATES; node = node.parentElement) {
        if (found.has(node)) {
          break;
        }
        found.add(node);
      }
    };
    const points = [];
    for (const depth of EDGE_DEPTHS) {
      for (let step = 0; step <= EDGE_STEPS; step++) {
        const x = Math.min(Math.max(innerWidth * step / EDGE_STEPS, depth), innerWidth - depth);
        const y = Math.min(Math.max(innerHeight * step / EDGE_STEPS, depth), innerHeight - depth);
        points.push([x, depth], [x, innerHeight - depth], [depth, y], [innerWidth - depth, y]);
      }
    }
    for (const [x, y] of points) {
      for (const element of document.elementsFromPoint(x, y)) {
        add(element);
      }
    }
    for (const element of document.querySelectorAll(NAMED)) {
      if (found.size >= MAX_CANDIDATES) {
        break;
      }
      found.add(element);
    }
    return [...found].sort((a, b) =>
      a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1);
  }

  function runScan() {
    scanTimer = 0;
    if (document.hidden) {
      // visibilitychange scans when the page is shown again.
      return;
    }
    scan();
  }

  function schedule() {
    if (!active || scanTimer) {
      return;
    }
    const wait = Math.max(0, lastScan + SCAN_INTERVAL_MS - performance.now());
    scanTimer = setTimeout(runScan, wait);
  }

  function watch(enabled) {
    if (enabled === watching) {
      return;
    }
    watching = enabled;
    if (enabled) {
      observer ??= new MutationObserver(schedule);
      observer.observe(document, { subtree: true, childList: true, characterData: true,
        attributes: true, attributeFilter: ["class", "style", "hidden", "aria-hidden"] });
      window.addEventListener("scroll", schedule, { capture: true, passive: true });
      window.addEventListener("resize", schedule, { passive: true });
    } else {
      observer?.disconnect();
      window.removeEventListener("scroll", schedule, { capture: true });
      window.removeEventListener("resize", schedule);
    }
  }

  function lateScroll() {
    window.removeEventListener("scroll", lateScroll, { capture: true });
    schedule();
  }

  function endWindow() {
    windowTimer = 0;
    watch(false);
    clearTimeout(scanTimer);
    scanTimer = 0;
    if (active) {
      // A notice shown later still gets one cheap look, on the first scroll.
      window.addEventListener("scroll", lateScroll, { capture: true, passive: true });
    }
  }

  function onVisibility() {
    if (!active || document.hidden) {
      return;
    }
    if (windowEnd === null) {
      startWindow();
    } else if (watching) {
      schedule();
    }
  }

  function startWindow() {
    windowEnd = performance.now() + WINDOW_MS;
    windowTimer = setTimeout(endWindow, WINDOW_MS);
    watch(true);
    scan();
  }

  function setActive(enabled) {
    enabled = enabled === true;
    if (enabled === active) {
      // Autoconsent reports many times per frame; the window never restarts.
      return;
    }
    active = enabled;
    clearTimeout(scanTimer);
    scanTimer = 0;
    if (!active) {
      clearTimeout(windowTimer);
      windowTimer = 0;
      watch(false);
      window.removeEventListener("scroll", lateScroll, { capture: true });
      document.removeEventListener("visibilitychange", onVisibility);
      return;
    }
    document.addEventListener("visibilitychange", onVisibility);
    if (windowEnd === null) {
      if (!document.hidden) {
        startWindow();
      }
    } else if (performance.now() < windowEnd) {
      // Switched off and on again inside the window: finish the same window.
      windowTimer = setTimeout(endWindow, windowEnd - performance.now());
      watch(true);
      scan();
    } else {
      endWindow();
      scan();
    }
  }

  browser.runtime.onMessage.addListener(message => {
    if (message.type !== "whimsyCookieFallback") {
      return undefined;
    }
    setActive(message.enabled);
    return Promise.resolve();
  });

  // Autoconsent (loaded next, in this same sandbox) reports every state
  // change to the background and opens a port per frame. The background only
  // turns each report into the fallback switch below and never uses the
  // port, yet each message woke the background event page in the extension
  // process, about 25 times per frame, and every open port was tracked in
  // three processes. Answer both here instead. background.js keeps the same
  // rule for any message that still gets through.
  const runtime = globalThis.chrome?.runtime;
  if (runtime) {
    const sendMessage = runtime.sendMessage;
    const connect = runtime.connect;
    try {
      runtime.sendMessage = function (message, ...rest) {
        if (message?.type === "report") {
          // A second detection attempt means the first full rule pass found
          // no CMP. Don't wait for nothingDetected: retries can wait a
          // minute for a DOM mutation. Known CMPs keep control as soon as
          // they are detected.
          const state = message.state;
          const unknown = state?.lifecycle === "nothingDetected" ||
            (state?.lifecycle === "started" && state.findCmpAttempts === 2);
          if (unknown || state?.lifecycle === "cmpDetected") {
            setActive(unknown);
          }
          return Promise.resolve();
        }
        if (message?.type === "cmpDetected") {
          setActive(false);
          return Promise.resolve();
        }
        return sendMessage.call(this, message, ...rest);
      };
      runtime.connect = function (info, ...rest) {
        if (typeof info?.name === "string" && info.name.startsWith("instance-")) {
          return undefined;
        }
        return connect.call(this, info, ...rest);
      };
    } catch (e) {
      // Read-only namespace: every message goes to the background as before.
    }
  }
})();
