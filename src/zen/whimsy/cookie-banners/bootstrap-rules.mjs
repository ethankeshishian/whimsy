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

// An XPath predicate that only elements with this exact id or class pass.
const XPATH_NAME = /^(?:@id=(["'])([\w-]+)\1|contains\(concat\(' ', ?(?:@class|normalize-space\(@class\)), ?' '\), ?' ([\w-]+) '\))$/;

// The parts of a signal (a CSS selector list, or an XPath), each with one id or
// class name an element on the page must carry for that part to match, or ""
// when none is certain. A CSS part without a name comes with a tag or attribute
// it needs instead, as a selector. Only what's outside strings and :pseudo(...)
// arguments counts. A signal this can't read for certain comes back whole.
function signalParts(signal) {
  const whole = [{ signal, name: "", gate: "" }];
  const xpath = signal.startsWith("xpath/");
  if (!xpath && /[^\t\n\f\r -~]|\\|\/\*/.test(signal)) {
    return whole;
  }
  const parts = [];
  const open = [];
  let start = 0;
  let name = "";
  let gate = "";
  // The longest name is the least likely to be on an ordinary page. A custom
  // tag or attribute (with a hyphen) is less likely than a standard one.
  const needs = found => {
    if (found.length > name.length) {
      name = found;
    }
  };
  const rarity = found => found.length + (found.includes("-") ? 100 : 0);
  const needsGate = found => {
    if (rarity(found) > rarity(gate)) {
      gate = found;
    }
  };
  const end = at => {
    parts.push({ signal: signal.slice(start, at).trim(), name, gate: name ? "" : gate });
    start = at + 1;
    name = gate = "";
  };
  for (let i = 0; i < signal.length; i++) {
    const c = signal[i];
    if (c === '"' || c === "'") {
      i = signal.indexOf(c, i + 1);
      if (i < 0) {
        return whole;
      }
    } else if (c === "(" || c === "[") {
      open.push({ closer: c === "(" ? ")" : "]", from: i + 1 });
    } else if (c === ")" || c === "]") {
      const last = open.pop();
      if (last?.closer !== c) {
        return whole;
      }
      if (xpath && !open.length && c === "]") {
        const found = XPATH_NAME.exec(signal.slice(last.from, i));
        needs(found?.[2] ?? found?.[3] ?? "");
      } else if (!open.length && c === "]") {
        const attribute = /^\s*([\w-]+)\s*(?:[~|^$*]?=|$)/.exec(signal.slice(last.from, i))?.[1];
        needsGate(attribute ? `[${attribute}]` : "");
      }
    } else if (open.length) {
      continue;
    } else if (xpath) {
      if (c === "|") {
        return whole;
      }
    } else if (c === ",") {
      end(i);
    } else if (c === "#" || c === "." || c === ":") {
      const found = /^:?[\w-]+/.exec(signal.slice(i + 1))?.[0];
      if (!found) {
        return whole;
      }
      if (c !== ":") {
        needs(found);
      }
      i += found.length;
    } else if (c === "|") {
      return whole;
    } else if (/[\w-]/.test(c)) {
      const tag = /^[\w-]+/.exec(signal.slice(i))[0];
      needsGate(tag);
      i += tag.length - 1;
    }
  }
  if (xpath) {
    return open.length ? whole : [{ signal, name, gate: "" }];
  }
  end(signal.length);
  return open.length || parts.some(part => !part.signal) ? whole : parts;
}

// Every frame asks for a plan, and most ask for the same signals.
const partsOf = new Map();
function partsFor(signal) {
  if (!partsOf.has(signal)) {
    // Drop what groupSelectors drops, before it's split into parts.
    partsOf.set(signal, groupSelectors([signal]).length ? signalParts(signal) : []);
  }
  return partsOf.get(signal);
}

// A page is scanned several times, and nearly always has no consent popup, so
// every signal is tried in full each time. Trying one means comparing it with
// every element; looking a name up doesn't. `named` holds the signals that need
// an id or class, under that name in lowercase (a quirks-mode page ignores its
// case); `gated` holds the ones that need a tag or attribute, under a selector
// for it; `always` holds the rest. Together they match exactly when `signals`
// do.
export function planSignals(signals) {
  const always = new Set();
  const named = new Map();
  const gated = new Map();
  const file = (map, key, part) => map.set(key, (map.get(key) ?? new Set()).add(part));
  for (const { signal, name, gate } of [...signals].flatMap(partsFor)) {
    if (name) {
      file(named, name.toLowerCase(), signal);
    } else if (gate) {
      file(gated, gate, signal);
    } else {
      always.add(signal);
    }
  }
  // A part with a name or gate was read to its end, so joining it can't break
  // the others.
  const joined = map => new Map([...map].map(([key, parts]) => {
    const { css = [], xpath = [] } = Object.groupBy(parts, part => (part.startsWith("xpath/") ? "xpath" : "css"));
    return [key, css.length ? [css.join(","), ...xpath] : xpath];
  }));
  return { always: groupSelectors(always), named: joined(named), gated: joined(gated) };
}

function needsSignal(step) {
  if (step.negated || step.optional || step.check === "none") {
    return false;
  }
  return SELECTOR_STEPS.some(key => step[key]) || step.eval in API_SIGNALS ||
    (step.any?.length > 0 && step.any.every(needsSignal));
}

// Whether this step passes only when the page has some id or class it names.
function needsName(step) {
  if (!needsSignal(step)) {
    return false;
  }
  const own = SELECTOR_STEPS.map(key => step[key]).filter(Boolean);
  return own.length
    ? own.some(selector => partsFor([selector].flat()[0]).every(part => part.name))
    : !!step.any && step.any.every(needsName);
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
    // Every detectCmp step must pass before a rule matches, and detectPopup
    // runs only after that. So a rule with a step that names an id or class
    // can't match without it, and its broader steps say nothing alone (one
    // site's rule also looks for a tag every Next.js site has).
    const named = rule.detectCmp.some(needsName);
    for (const step of [...rule.detectCmp, ...rule.detectPopup]) {
      if (!named || !needsSignal(step) || needsName(step)) {
        visit(step);
      }
    }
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
  return { selectors: [...selectors], chains: [...chains], named: new Map(), namedChains: new Map(),
    gated: new Map(), gatedChains: new Map(),
    prehide: [...prehide].join(","), eager, apis: [...apis], textFallback, admiralText };
}
