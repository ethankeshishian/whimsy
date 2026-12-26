/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import AutoConsent, { decodeRules } from "./autoconsent/autoconsent.mjs";

// Keep decoding and opt-out rules out of content processes. Use the vendored
// decoder: compact v1 stores prehide/detectCmp/detectPopup in slots 5/6/7;
// e/v/w/wv are string-table indices, but selector chains stay uncompressed.
// The first member of a chain is a deliberately broad signal: loading when
// its host appears also covers shadow trees and same-origin iframe contents.
const SELECTOR_STEPS = ["exists", "visible", "waitFor", "waitForVisible",
  "waitForThenClick", "click", "hide", "selector"];
// 18.23.0 removed gdpr-legal-cookie and its GDPR_LC eval detector. Unknown
// future eval-only detectors still take the eager path below until audited.
const API_SIGNALS = {};

// Dynamic CMPs are not in compact-rules.json. These are their detectCmp DOM
// signals in Autoconsent 18.23.0, supplemented by their own prehide selectors.
// API-only Cookiebot/ConsentManager signals are checked by the bootstrap.
// Sourcepoint-frame has URL-only detection; Admiral also has text detection.
// The browser test checks the names against addDynamicRules on vendor updates.
export const DYNAMIC_SIGNALS = {
  "TrustArc-top": "#truste-show-consent,#truste-consent-track",
  Cybotcookiebot: "",
  "Sourcepoint-frame": "",
  "consentmanager.net": "#cmpbox",
  Evidon: "#_evidon_banner,#_evidon-barrier-wrapper",
  Onetrust: "#onetrust-banner-sdk,#onetrust-pc-sdk",
  Klaro: ".klaro > .cookie-modal,.klaro > .cookie-notice",
  Uniconsent: ".unic .unic-box,.unic .unic-bar,.unic .unic-modal",
  "tiktok.com": "tiktok-cookie-banner",
  Admiral: "div > div[class*=Card] > div[class*=Frame] > div[class*=Pills] > button[class*=Pills__StyledPill]",
};

const dynamic = { rules: [] };
AutoConsent.prototype.addDynamicRules.call(dynamic);

const validCSS = new Map();
export function groupSelectors(selectors) {
  const css = [];
  const xpath = [];
  const probe = document.createDocumentFragment();
  for (const selector of selectors) {
    if (selector.startsWith("xpath/")) {
      xpath.push(selector);
      continue;
    }
    if (!validCSS.has(selector)) {
      try {
        probe.querySelector(selector);
        validCSS.set(selector, true);
      } catch (e) {
        validCSS.set(selector, false);
      }
    }
    if (validCSS.get(selector)) {
      css.push(selector);
    }
  }
  // Validate the combined query too. Gecko accepts some incomplete selectors
  // at EOF (e.g. an unclosed attribute bracket), but joining one to another
  // selector can throw and disable every CSS signal. Split failing groups;
  // singleton queries preserve the vendor's EOF-recovery behavior. Ordinary
  // selectors still share a query rather than >1,000 calls per page scan.
  function groups(selectors) {
    if (!selectors.length) {
      return [];
    }
    const joined = selectors.join(",");
    try {
      probe.querySelector(joined);
      return [joined];
    } catch (e) {
      if (selectors.length === 1) {
        return [];
      }
      const middle = Math.floor(selectors.length / 2);
      return [...groups(selectors.slice(0, middle)), ...groups(selectors.slice(middle))];
    }
  }
  return [...groups(css), ...xpath];
}

// The parts of a CSS selector list, each with one id or class name an element
// on the page must carry for that part to match ("" when none is certain).
// Only names outside brackets, strings, and :pseudo(...) arguments count, and
// a selector this can't read for certain comes back whole, without a name.
function selectorParts(selector) {
  const whole = [{ css: selector, name: "" }];
  if (/\\|\/\*/.test(selector)) {
    return whole;
  }
  const parts = [];
  const closers = [];
  let start = 0;
  let name = "";
  const end = at => {
    parts.push({ css: selector.slice(start, at).trim(), name });
    start = at + 1;
    name = "";
  };
  for (let i = 0; i < selector.length; i++) {
    const c = selector[i];
    if (c === '"' || c === "'") {
      i = selector.indexOf(c, i + 1);
      if (i < 0) {
        return whole;
      }
    } else if (c === "(" || c === "[") {
      closers.push(c === "(" ? ")" : "]");
    } else if (c === ")" || c === "]") {
      if (closers.pop() !== c) {
        return whole;
      }
    } else if (!closers.length && c === ",") {
      end(i);
    } else if (!closers.length && (c === "#" || c === ".")) {
      const found = /^[\w-]+/.exec(selector.slice(i + 1))?.[0] ?? "";
      if (!found || selector.charCodeAt(i + 1 + found.length) > 127) {
        return whole;
      }
      // The longest name is the least likely to be on an ordinary page.
      if (found.length > name.length) {
        name = found;
      }
      i += found.length;
    }
  }
  end(selector.length);
  return closers.length || parts.some(part => !part.css) ? whole : parts;
}

// A page is scanned several times, and nearly always has no consent popup, so
// every signal is tried in full each time. Trying one means comparing it with
// every element; looking a name up doesn't. `named` holds the selectors that
// need an id or class, under that name in lowercase (a quirks-mode page ignores
// its case); `always` holds the queries to run regardless. Together they match
// exactly when `selectors` do.
export function planSignals(selectors) {
  const always = [];
  const named = new Map();
  for (const selector of selectors) {
    // The same check, and the same dropped selectors, as groupSelectors.
    if (selector.startsWith("xpath/") || !groupSelectors([selector]).length) {
      always.push(selector);
      continue;
    }
    for (const { css, name } of selectorParts(selector)) {
      if (!name) {
        always.push(css);
        continue;
      }
      const key = name.toLowerCase();
      if (!named.has(key)) {
        named.set(key, new Set());
      }
      named.get(key).add(css);
    }
  }
  return {
    always: groupSelectors([...new Set(always)]),
    named: [...named].map(([name, css]) => ({ name, selector: [...css].join(",") })),
  };
}

function needsSignal(step) {
  if (step.negated || step.optional) {
    return false;
  }
  return SELECTOR_STEPS.some(key => step[key]) || step.eval in API_SIGNALS ||
    (step.any?.length > 0 && step.any.every(needsSignal));
}

export function bootstrapPlan(compact, url, mainFrame) {
  // Dynamic CMPs (notably Sourcepoint in frames) are independent of the
  // declarative ruleset. Since 18.23.0, ordinary subframes have no matching
  // declarative rules; that must not disable their dynamic detectors.
  const selectors = new Set();
  const chains = new Set();
  const apis = new Set();
  const prehide = new Set([
    // AutoConsent.prehideElements' globalHidden, including in subframes.
    "#didomi-popup,.didomi-popup-container,.didomi-popup-notice,.didomi-consent-popup-preferences,#didomi-notice,.didomi-popup-backdrop,.didomi-screen-medium",
  ]);
  let eager = false;
  let textFallback = false;
  let admiralText = false;
  const add = selector => {
    const first = Array.isArray(selector) ? selector[0] : selector;
    if (first) {
      (Array.isArray(selector) ? chains : selectors).add(first);
    }
  };
  const visit = step => {
    SELECTOR_STEPS.forEach(key => add(step[key]));
    if (step.eval in API_SIGNALS) {
      apis.add(API_SIGNALS[step.eval]);
    }
    if (step.if) {
      visit(step.if);
    }
    for (const key of ["any", "then", "else"]) {
      step[key]?.forEach(visit);
    }
  };
  for (const rule of decodeRules(compact)) {
    const ctx = { main: true, frame: false, ...rule.runContext };
    if (!(mainFrame ? ctx.main : ctx.frame) ||
        (ctx.urlPattern && !url.match(ctx.urlPattern))) {
      continue;
    }
    textFallback = true;
    rule.prehideSelectors.forEach(selector => { prehide.add(selector); add(selector); });
    rule.detectCmp.forEach(visit);
    rule.detectPopup.forEach(visit);
    // Future cookie/eval/negation-only detectors cannot safely be gated on
    // a positive DOM match. Prefer an eager load to losing their coverage.
    eager ||= !rule.detectCmp.some(needsSignal);
  }
  for (const cmp of dynamic.rules) {
    if (!cmp.checkFrameContext(mainFrame)) {
      continue;
    }
    if (!(cmp.name in DYNAMIC_SIGNALS)) {
      eager = true; // A new vendored dynamic CMP needs a signal audit.
    }
    admiralText ||= cmp.name === "Admiral";
    add(DYNAMIC_SIGNALS[cmp.name]);
    cmp.prehideSelectors?.forEach(selector => { prehide.add(selector); add(selector); });
    if (cmp.name === "Cybotcookiebot") {
      apis.add("Cookiebot");
    } else if (cmp.name === "consentmanager.net") {
      apis.add("__cmp");
    } else if (cmp.name === "Sourcepoint-frame") {
      const parsed = new URL(url);
      eager ||= (parsed.hostname === "ccpa-notice.sp-prod.net" && parsed.searchParams.has("message_id")) ||
        parsed.hostname === "ccpa-pm.sp-prod.net" ||
        (["/index.html", "/privacy-manager/index.html", "/ccpa_pm/index.html", "/us_pm/index.html"].includes(parsed.pathname) &&
          ["message_id", "requestUUID", "consentUUID"].some(key => parsed.searchParams.has(key)));
    }
  }
  // Empty declarative rulesets retain dynamic watches, but generic cookie
  // text is not evidence of a dynamic CMP. Admiral has its own text signal.
  return { selectors: [...selectors], chains: [...chains], named: [],
    prehide: [...prehide].join(","), eager, apis: [...apis], textFallback, admiralText };
}
