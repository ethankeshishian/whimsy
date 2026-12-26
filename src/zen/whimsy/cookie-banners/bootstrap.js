/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// A frame keeps only detection signals and prehide CSS, never the rule runner.
(async () => {
  const plan = await browser.runtime.sendMessage({ type: "whimsyCookieBootstrap" });
  if (!plan) {
    return;
  }
  let loading = false;
  let loaded = false;
  let timer = 0;
  let active = false;
  let loadTimers = [];
  let fullText = false;
  const added = new Set();
  const timing = { checks: [1000, 3000, 10000], end: 60000 };
  let prehideTimer = 0;
  let style;
  const observer = new MutationObserver(mutations);

  function prehide() {
    if (style || !document.documentElement) {
      return;
    }
    // Same id, declarations, and 2 s fail-open as DomActions.prehide and
    // AutoConsent.prehideElements. Full Autoconsent takes ownership on load.
    style = document.createElement("style");
    style.id = "autoconsent-prehide";
    style.textContent = `${plan.prehide} { opacity: 0 !important; z-index: -1 !important; pointer-events: none !important; } `;
    (document.head || document.documentElement).appendChild(style);
    prehideTimer = setTimeout(() => {
      prehideTimer = 0;
      style.remove();
    }, 2000);
  }

  function apiPresent() {
    // This built-in is Firefox-only. Read existence, never call page code.
    // These broad signals cover API-only declarative/dynamic detectCmp paths,
    // at event/mutation-triggered checks and the three load checkpoints.
    // Full eval stays in MAIN; there is no API polling.
    return plan.apis.some(name => {
      try { return !!window.wrappedJSObject?.[name]; } catch (e) { return false; }
    });
  }

  function matches(selector, chain = false) {
    try {
      if (selector.startsWith("xpath/")) {
        return !!document.evaluate(selector.slice(6), document, null,
          XPathResult.FIRST_ORDERED_NODE_TYPE, null).singleNodeValue;
      }
      // aria/, text/, and pierce/ selectors are unsupported by Autoconsent too.
      const first = document.querySelector(selector);
      if (!chain || !first) {
        return !!first;
      }
      // A chain can enter shadow hosts and same-origin frames. A cross-origin
      // frame cannot be inspected by the parent runner; its own bootstrap
      // handles consent. Do not load the parent merely for a broad frame URL.
      const accessible = node => {
        if (node.localName !== "iframe" && node.localName !== "frame") {
          return true;
        }
        try {
          return node.contentDocument?.location.origin === document.location.origin;
        } catch (e) {
          return false;
        }
      };
      return accessible(first) || [...document.querySelectorAll(selector)].some(accessible);
    } catch (e) {
      return false;
    }
  }

  // Whether any signal is on the page. planSignals explains why looking up the
  // page's ids and classes first misses nothing.
  function signalPresent() {
    const tried = new Set();
    for (const attribute of ["id", "class"]) {
      const seen = new Set();
      for (const element of document.querySelectorAll(`[${attribute}]`)) {
        const value = element.getAttribute(attribute);
        if (seen.has(value)) {
          continue;
        }
        seen.add(value);
        for (const name of value.toLowerCase().split(/[\t\n\f\r ]+/)) {
          const signals = plan.named.get(name);
          const chains = plan.namedChains.get(name);
          if ((!signals && !chains) || tried.has(name)) {
            continue;
          }
          tried.add(name);
          if (signals?.some(signal => matches(signal)) || chains?.some(signal => matches(signal, true))) {
            return true;
          }
        }
      }
    }
    return plan.selectors.some(signal => matches(signal)) ||
      plan.chains.some(signal => matches(signal, true));
  }

  async function load() {
    if (!active || loading || loaded) {
      return;
    }
    loading = true;
    clearTimeout(prehideTimer);
    prehideTimer = 0;
    try {
      await browser.runtime.sendMessage({ type: "whimsyCookieLoad" });
      loaded = true;
      stop();
    } catch (e) {
      style?.remove(); // Injection denied or document gone: fail open.
    } finally {
      loading = false;
    }
  }

  function textOf(roots, maxText = 20480, maxVisits = 512) {
    // Skip source/CSS (including our own prehide selectors). Walk only queued
    // additions on mutations, bounding even a single large added subtree.
    let text = "";
    let visits = 0;
    for (const root of roots) {
      if (!root || root.parentElement?.closest("script, style, noscript") ||
          /^(SCRIPT|STYLE|NOSCRIPT)$/.test(root.nodeName)) {
        continue;
      }
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_ALL, {
        acceptNode: node => /^(SCRIPT|STYLE|NOSCRIPT)$/.test(node.nodeName)
          ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT,
      });
      let node = root;
      do {
        if (node.nodeType === Node.TEXT_NODE) {
          text += node.data.slice(0, maxText - text.length);
        }
        if (++visits >= maxVisits || text.length >= maxText) {
          return text;
        }
      } while ((node = walker.nextNode()));
    }
    return text;
  }

  function check() {
    timer = 0;
    if (!active || loaded || loading) {
      added.clear();
      fullText = false;
      return;
    }
    const text = fullText
      ? textOf([document.documentElement], Infinity, Infinity) : textOf(added);
    added.clear();
    fullText = false;
    // Broad text signals only load the real detectors, never choose consent.
    if (plan.eager || apiPresent() || signalPresent() ||
        (plan.textFallback && /\bcookies?\b|\b(consent preferences|privacy choices)\b/i.test(text)) ||
        (plan.admiralText && /Admiral/i.test(text))) {
      load();
    }
  }

  function schedule() {
    // One trailing check per 500 ms burst; busy pages cannot postpone it.
    if (active && !timer && !loaded && !loading) {
      timer = setTimeout(check, 500);
    }
  }

  function mutations(records) {
    if (!active || loaded || loading) {
      return;
    }
    prehide(); // Parser additions get CSS immediately, before DOM ready.
    for (const record of records) {
      for (const node of record.addedNodes) {
        if (added.size >= 256) {
          break;
        }
        added.add(node);
      }
      if (added.size >= 256) {
        break;
      }
    }
    schedule();
  }

  function ready() {
    // The only full-document text reads, coalesced if both events arrive
    // within one throttle period. Mutations never request a full read.
    fullText = true;
    schedule();
  }

  function onLoad() {
    ready();
    loadTimers.forEach(clearTimeout);
    loadTimers = timing.checks.map(delay => setTimeout(schedule, delay));
    loadTimers.push(setTimeout(stop, timing.end));
  }

  function stop() {
    active = false;
    observer.disconnect();
    clearTimeout(timer);
    clearTimeout(prehideTimer);
    loadTimers.forEach(clearTimeout);
    loadTimers = [];
    timer = prehideTimer = 0;
    added.clear();
    fullText = false;
    document.removeEventListener("DOMContentLoaded", ready);
    window.removeEventListener("load", onLoad);
    window.removeEventListener("pagehide", stop);
    if (loaded) {
      window.removeEventListener("pageshow", resume);
    } else {
      style?.remove();
      style = undefined;
    }
  }

  function watch() {
    if (loaded) {
      return;
    }
    active = true;
    observer.observe(document, { subtree: true, childList: true });
    document.addEventListener("DOMContentLoaded", ready, { once: true });
    window.addEventListener("load", onLoad, { once: true });
    window.addEventListener("pagehide", stop);
    prehide();
    if (document.readyState === "complete") {
      onLoad(); // Includes BFCache: restart the post-load window.
    } else if (document.readyState === "interactive") {
      ready();
    } else {
      schedule();
    }
  }
  function resume(event) {
    if (event.persisted) {
      stop();
      watch();
    }
  }
  window.addEventListener("pageshow", resume);
  watch();
})().catch(() => {}); // Navigation/add-on shutdown can drop the init reply.
