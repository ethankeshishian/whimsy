/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Standalone offline parser regression, run from the repository root with an
// existing built xpcshell: xpcshell -g <app>/Contents/Resources <this file>.
// No build, profile, browser window, network, or engine writes are needed.
function readUTF8(path) {
  const file = Cc["@mozilla.org/file/local;1"].createInstance(Ci.nsIFile);
  file.initWithPath(path);
  const input = Cc["@mozilla.org/network/file-input-stream;1"].createInstance(Ci.nsIFileInputStream);
  input.init(file, -1, 0, 0);
  const reader = Cc["@mozilla.org/intl/converter-input-stream;1"].createInstance(Ci.nsIConverterInputStream);
  reader.init(input, "UTF-8", 0, 0);
  let text = "";
  const chunk = {};
  while (reader.readString(0xffffffff, chunk)) text += chunk.value;
  reader.close();
  return text;
}
(() => {
  const root = Services.dirsvc.get("CurWorkD", Ci.nsIFile).path +
    "/src/zen/whimsy/cookie-banners/";
  const scope = Cu.Sandbox(Services.scriptSecurityManager.getSystemPrincipal(),
    { wantGlobalProperties: ["DOMParser", "URL"] });
  scope.document = new scope.DOMParser().parseFromString("<html><body></body></html>", "text/html");
  // Evaluate the actual library and planning code in one scope. xpcshell has
  // no page/module document global; remove only their import/export wrappers.
  const library = readUTF8(root + "autoconsent/autoconsent.mjs");
  Cu.evalInSandbox(library.slice(0, library.lastIndexOf("export {")), scope);
  const planner = readUTF8(root + "bootstrap-rules.mjs");
  Cu.evalInSandbox(planner.replace(/^import .*;\n/gm, "").replace(/^export /gm, ""), scope);
  scope.allRules = JSON.parse(readUTF8(root + "autoconsent/compact-rules.json"));
  scope.url = "https://example.com/browser/zen/whimsy/tests/cookie_banner_none.html?probe=late";
  let checks = 0;
  function check(value, message) {
    if (!value) throw new Error(message);
    checks++;
  }
  const doc = scope.document;
  const incomplete = 'a[href^="https://policies.google.com/technologies/cookies"';
  const div = doc.createElement("div");
  div.id = "cookie-notice";
  div.className = "cookie-notice-visible";
  div.innerHTML = '<span id="cn-notice-buttons"><button id="cn-refuse-cookie">Reject</button></span>';
  doc.body.appendChild(div);
  doc.createDocumentFragment().querySelector(incomplete);
  checks++; // Gecko accepts this selector at EOF.
  let rejected = false;
  try { doc.querySelector(incomplete + ",#cookie-notice"); } catch { rejected = true; }
  check(rejected, "Gecko must reproduce the poisoned combined query");
  for (const mainFrame of [true, false]) {
    scope.mainFrame = mainFrame;
    const plan = Cu.evalInSandbox(`bootstrapPlan(filterCompactRules(allRules,
      {url, mainFrame}), url, mainFrame)`, scope);
    scope.signals = plan.selectors;
    const groups = Cu.evalInSandbox("groupSelectors(signals)", scope);
    for (const selector of groups) {
      if (!selector.startsWith("xpath/")) {
        let parses = true;
        try { doc.querySelector(selector); } catch { parses = false; }
        check(parses, "every actual grouped CSS query must parse in Gecko");
      }
    }
    if (mainFrame) {
      check(plan.selectors.includes("#cookie-notice"), "top-frame plan retains the CMP signal");
      check(groups.some(s => s.endsWith(incomplete)), "the vendor's EOF-recovered signal remains usable");
      check(groups.some(s => !s.startsWith("xpath/") && doc.querySelector(s)),
        "actual grouped plan finds the late, text-free CMP in Gecko");
    }
    print(`Gecko ${mainFrame ? "main" : "sub"}frame: ${groups.length} queries`);
  }
  print(`PASS ${checks} assertions: real Gecko parser and actual filtered/grouped vendor plans`);
})();
