/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// wave5/profiles: a process script (Services.ppmm.loadProcessScript, from
// WhimsySpaceExtensions) that keeps an extension's content scripts out of
// the pages of profiles it isn't allowed in. Gecko's C++
// (ExtensionPolicyService::ProcessScript) calls
// ExtensionProcessScript.loadContentScript on this process's shared module
// object through XPConnect, which looks the method up on every call, so
// replacing it here covers manifest content scripts, registered ones and
// scripting.executeScript alike. The list is the same
// extensions.userContextIsolation.<id>.restricted pref Firefox's tabs,
// webRequest and proxy APIs already honour.

"use strict";

// W32 perf (P4, D1): importing ExtensionProcessScript costs every new
// content process 15-20 ms, so it waits until the parent publishes a
// restriction (WhimsySpaceExtensions.applyContainerIsolation). With none,
// restricted() below is false for every script, so leaving loadContentScript
// alone until then changes nothing. A process started after a restriction
// exists sees it in sharedData at once; one already running gets the change
// event (which comes before any later page load the parent asks of it) and
// wraps the method then, before another content script loads.
(function () {
  const KEY = "whimsy:profile-restricted";

  function published() {
    let map = null;
    try {
      map = Services.cpmm.sharedData.get(KEY);
    } catch {}
    return !!map && Object.values(map).some(ids => Array.isArray(ids) && ids.length);
  }

  function install() {
    let module;
    try {
      module = ChromeUtils.importESModule("resource://gre/modules/ExtensionProcessScript.sys.mjs");
    } catch {
      return;
    }
    const { ExtensionProcessScript } = module;
    if (!ExtensionProcessScript || ExtensionProcessScript._whimsyProfiles) {
      return;
    }
    ExtensionProcessScript._whimsyProfiles = true;
    const original = ExtensionProcessScript.loadContentScript;

    // The parent publishes { extensionId: [restricted userContextIds] } in
    // sharedData (WhimsySpaceExtensions.applyContainerIsolation; empty with
    // the feature off): web content processes don't see the extension prefs.
    function restricted(contentScript, window) {
      const id = contentScript?.extension?.id;
      if (!id) {
        return false;
      }
      let ids = null;
      try {
        ids = Services.cpmm.sharedData.get(KEY)?.[id];
      } catch {}
      if (!Array.isArray(ids) || !ids.length) {
        return false;
      }
      const userContextId = window?.document?.nodePrincipal?.originAttributes?.userContextId ?? 0;
      return ids.includes(userContextId);
    }

    ExtensionProcessScript.loadContentScript = function (contentScript, window) {
      if (restricted(contentScript, window)) {
        return Promise.resolve();
      }
      return original.call(this, contentScript, window);
    };
  }

  if (published()) {
    install();
    return;
  }
  let sharedData;
  try {
    sharedData = Services.cpmm.sharedData;
  } catch {
    // No shared data to wait on: guard now, as before.
    install();
    return;
  }
  const onChange = event => {
    if (event.changedKeys.includes(KEY) && published()) {
      sharedData.removeEventListener("change", onChange);
      install();
    }
  };
  sharedData.addEventListener("change", onChange);
})();
