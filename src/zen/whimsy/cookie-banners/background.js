/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Reject cookie banners: Whimsy's background for DuckDuckGo's Autoconsent
// content script (autoconsent/, MPL-2.0, vendored by
// whimsy/update-autoconsent.sh). Each frame asks for its rules ("init"); this
// answers with the compact rules that apply to that frame and the opt-out
// config, and runs the few rule steps that need the page's own world
// ("eval", always one of Autoconsent's named snippets). Settings → Privacy &
// Security → "Reject cookie banners" turns the whole add-on off.

import { evalSnippets, filterCompactRules } from "./autoconsent/autoconsent.mjs";

const CONFIG = {
  enabled: true,
  autoAction: "optOut",
  enablePrehide: true,
  enableCosmeticRules: true,
  enableHeuristicDetection: false,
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
  const reply = message => browser.tabs.sendMessage(tabId, message, { frameId }).catch(() => {});
  switch (msg.type) {
    case "init": {
      const url = sender.url || `${sender.origin}/`;
      const compact = filterCompactRules(await compactRules(), { url, mainFrame: frameId === 0 });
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
  onMessage(msg, sender).catch(e => console.error("Whimsy cookie banners:", e));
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
