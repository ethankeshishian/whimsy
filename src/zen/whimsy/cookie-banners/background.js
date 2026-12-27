/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Reject cookie banners: Whimsy's background for DuckDuckGo's Autoconsent
// content script (autoconsent/, MPL-2.0, vendored by
// whimsy/autoconsent.py). Each frame asks for a compact detection plan;
// a matching frame loads the full script, whose "init" receives the same
// filtered rules and opt-out config as before. This also runs rule steps
// that need the page's own world
// ("eval", always one of Autoconsent's named snippets). Settings → Privacy &
// Security → "Reject cookie banners" turns the whole add-on off.

import { evalSnippets, filterCompactRules } from "./autoconsent/autoconsent.mjs";
import { bootstrapPlan, planSignals } from "./bootstrap-rules.mjs";

const CONFIG = {
  enabled: true,
  autoAction: "optOut",
  enablePrehide: true,
  enableCosmeticRules: true,
  enableHeuristicDetection: false,
  // bootstrap.js loads Autoconsent only for a page one of its rules may match.
  // Its own search for unknown popups would need the page's text as a signal.
  heuristicMode: "off",
  // Every key, not just errors: Autoconsent replaces the whole logs object,
  // and a missing detectionsteps makes its rule runner default to logging
  // each step, about a thousand console.log lines per page. Those fill
  // Gecko's 1,000-event console store for the page's window and push out
  // the page's own errors (Local projects' Copy errors reads that store).
  logs: {
    lifecycle: false,
    rulesteps: false,
    detectionsteps: false,
    evals: false,
    errors: false,
    messages: false,
    waits: false,
  },
};

let rulesPromise;
function compactRules() {
  rulesPromise ??= fetch(browser.runtime.getURL("autoconsent/compact-rules.json")).then(r => r.json());
  return rulesPromise;
}

async function onMessage(msg, sender) {
  const tabId = sender.tab?.id;
  if (tabId === undefined) {
    return;
  }
  const { frameId } = sender;
  const reply = message => browser.tabs.sendMessage(tabId, message,
    sender.documentId ? { documentId: sender.documentId } : { frameId }).catch(() => {});
  const frameRules = async () => filterCompactRules(await compactRules(), {
    url: sender.url || `${sender.origin}/`, mainFrame: frameId === 0,
  });
  switch (msg.type) {
    case "whimsyCookieBootstrap": {
      const plan = bootstrapPlan(await frameRules(), sender.url, frameId === 0);
      if (plan) {
        ({ always: plan.selectors, named: plan.named, gated: plan.gated } = planSignals(plan.selectors));
        ({ always: plan.chains, named: plan.namedChains, gated: plan.gatedChains } = planSignals(plan.chains));
      }
      return plan;
    }
    case "whimsyCookieLoad": {
      // Target the requesting document, not a frameId that a navigation may
      // already have reused (especially a new tab's initial about:blank).
      // An empty compact ruleset can still run dynamic CMPs such as Sourcepoint.
      if (!sender.documentId || !/^https?:\/\//.test(sender.url)) {
        throw new Error("Cookie banner document is no longer eligible");
      }
      if (msg.part === "rest") {
        // A known CMP takes over from a fallback that's already watching.
        await reply({ type: "whimsyCookieFallback", enabled: false });
      }
      const results = await browser.scripting.executeScript({
        target: { tabId, documentIds: [sender.documentId] },
        injectImmediately: true,
        files: {
          all: ["fallback.js", "autoconsent/content.js"],
          fallback: ["fallback.js"],
          rest: ["autoconsent/content.js"],
        }[msg.part],
      });
      if (!results.length || results.some(result => result.error)) {
        throw new Error("Cookie banner script injection failed");
      }
      if (msg.part === "fallback") {
        await reply({ type: "whimsyCookieFallback", enabled: true });
      }
      return true;
    }
    case "init": {
      const compact = await frameRules();
      reply({ type: "initResp", config: CONFIG, rules: { autoconsent: [], compact } });
      break;
    }
    case "report": {
      // fallback.js answers reports inside the frame, so these normally
      // never arrive; the same rule stays here for any that do.
      // A second detection attempt means the first full rule pass found no
      // CMP. Don't wait for nothingDetected: retries can wait a minute for a
      // DOM mutation. Known CMPs retain control as soon as they are detected.
      // The same config and content-script site access gates apply here.
      const state = msg.state;
      const unknown = state?.lifecycle === "nothingDetected" ||
        (state?.lifecycle === "started" && state.findCmpAttempts === 2);
      if (unknown || state?.lifecycle === "cmpDetected") {
        reply({ type: "whimsyCookieFallback",
          enabled: CONFIG.enabled && CONFIG.autoAction === "optOut" && unknown });
      }
      break;
    }
    case "cmpDetected":
      reply({ type: "whimsyCookieFallback", enabled: false });
      break;
    case "eval": {
      const func = evalSnippets[msg.snippetId];
      let result = false;
      if (func) {
        try {
          const [injection] = await browser.scripting.executeScript({
            target: { tabId, frameIds: [frameId] },
            world: "MAIN",
            func,
          });
          result = injection?.result;
        } catch (e) {}
      }
      reply({ type: "evalResp", id: msg.id, result });
      break;
    }
  }
}

browser.runtime.onMessage.addListener((msg, sender) => {
  if (msg.type === "whimsyCookieBootstrap" || msg.type === "whimsyCookieLoad") {
    return onMessage(msg, sender);
  }
  onMessage(msg, sender).catch(e => console.error("Whimsy cookie banners:", e));
  return undefined;
});

// Autoconsent's content script opens an "instance-<id>" port on load (its
// own background uses it to notice the frame going away). fallback.js keeps
// it in the frame; accept any that get through, since with no listener the
// page load rejects with "Receiving end does not exist".
browser.runtime.onConnect.addListener(port => {
  if (!port.name.startsWith("instance-")) {
    port.disconnect();
  }
});
