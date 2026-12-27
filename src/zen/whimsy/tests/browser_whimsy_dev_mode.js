/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

"use strict";

// http://localhost:PORT -> the tab has whimsy-devmode and the top bar is
// visible. example.org -> no. Turning it on for that site sets and saves
// the permission.

add_task(async function test_localhost_is_dev_mode_example_org_is_not() {
  await BrowserTestUtils.withNewTab("http://mochi.test:8888/", async browser => {
    const tab = gBrowser.getTabForBrowser(browser);
    // mochi.test:8888 has an explicit port, so it counts as a dev host.
    await TestUtils.waitForCondition(() => tab.hasAttribute("whimsy-devmode"));
    ok(tab.hasAttribute("whimsy-devmode"), "A host with an explicit port is Developer Mode");
    const bar = window.document.getElementById("whimsy-devmode-bar");
    ok(bar && !bar.hidden, "The top bar is visible for the selected dev-mode tab");
    // The bar sits above the page, never over it: the page's top rows
    // stay visible and take clicks.
    await TestUtils.waitForCondition(
      () => browser.getBoundingClientRect().top >= Math.floor(bar.getBoundingClientRect().bottom),
      "The page starts below the bar"
    );
    const box = browser.getBoundingClientRect();
    const hit = document.elementFromPoint(box.left + box.width / 2, Math.ceil(box.top) + 2);
    ok(hit && !bar.contains(hit), `The page's top edge isn't covered by the bar (${hit?.id || hit?.localName})`);
  });

  await BrowserTestUtils.withNewTab("https://example.org/", async browser => {
    const tab = gBrowser.getTabForBrowser(browser);
    ok(!tab.hasAttribute("whimsy-devmode"), "A plain https host is not Developer Mode");
  });
});

add_task(async function test_manual_toggle_persists() {
  const { WhimsyDevMode } = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsyDevMode.sys.mjs");
  const uri = Services.io.newURI("https://example.com/");
  registerCleanupFunction(() => {
    if (WhimsyDevMode.isDevMode(uri)) {
      WhimsyDevMode.toggleSite(uri);
    }
  });

  ok(!WhimsyDevMode.isDevMode(uri), "example.com starts out of Developer Mode");
  WhimsyDevMode.toggleSite(uri);
  ok(WhimsyDevMode.isDevMode(uri), "Toggling on sets and saves the permission");
  WhimsyDevMode.toggleSite(uri);
  ok(!WhimsyDevMode.isDevMode(uri), "Toggling again clears it");
});

// A toast over a Developer Mode tab's bar: its top edge and its close button
// take the pointer (the bar's toolbar stacked above the toast container, so
// clicks there landed on the bar).
add_task(async function test_toast_above_the_dev_bar() {
  await BrowserTestUtils.withNewTab("http://mochi.test:8888/", async browser => {
    const tab = gBrowser.getTabForBrowser(browser);
    await TestUtils.waitForCondition(() => tab.hasAttribute("whimsy-devmode"), "Developer Mode");
    const bar = document.getElementById("whimsy-devmode-bar");
    ok(bar && !bar.hidden, "The bar shows");
    const toast = gZenUIManager.toasts.open("whimsy-archive-toast", { timeout: 0 });
    try {
      const close = toast.element.querySelector(".whimsy-toast-close");
      await TestUtils.waitForCondition(() => {
        const r = toast.element.getBoundingClientRect();
        return r.width > 100 && toast.element.getAnimations({ subtree: true }).every(x => x.playState != "running");
      }, "The toast is in place");
      EventUtils.synthesizeMouseAtCenter(toast.element, { type: "mousemove" });
      await TestUtils.waitForCondition(() => close.checkVisibility({ opacityProperty: true }), "The close button shows on hover");
      const box = toast.element.getBoundingClientRect();
      const x = Math.round(box.left + box.width / 2);
      const hit = y => document.elementFromPoint(x, y);
      ok(toast.element.contains(hit(Math.ceil(box.top + 2))), `The toast's top edge takes the pointer (${hit(Math.ceil(box.top + 2))?.id || hit(Math.ceil(box.top + 2))?.localName})`);
      const c = close.getBoundingClientRect();
      is(document.elementFromPoint(c.left + c.width / 2, c.top + c.height / 2), close, "and so does its close button");
      EventUtils.synthesizeMouseAtCenter(close, {});
      await TestUtils.waitForCondition(() => toast.closing || toast.closed, "Clicking ✕ closes it");
    } finally {
      toast.close({ instant: true });
    }
  });
});

// Where toasts start: below the bar while it shows, at Zen's own place
// otherwise. The bar's rule wins over the find card's and the focus session's.
add_task(async function test_toasts_start_below_the_bar() {
  const root = document.documentElement;
  const container = document.getElementById("zen-toast-container");
  const top = () => parseFloat(getComputedStyle(container).top);
  const toast = gZenUIManager.toasts.open("whimsy-archive-toast", { timeout: 0 });
  try {
    await TestUtils.waitForCondition(() => container.childElementCount, "A toast is open");
    const plain = top();
    await BrowserTestUtils.withNewTab("http://mochi.test:8888/", async () => {
      const bar = document.getElementById("whimsy-devmode-bar");
      await TestUtils.waitForCondition(() => bar && !bar.hidden, "The bar shows");
      const below = () => Math.abs(top() - plain - Math.ceil(bar.getBoundingClientRect().bottom)) < 1;
      await TestUtils.waitForCondition(below, "Toasts start below the bar");
      for (const name of ["whimsy-find-card-open", "whimsy-focus"]) {
        const had = root.hasAttribute(name);
        root.toggleAttribute(name, true);
        ok(below(), `They still do with ${name}`);
        root.toggleAttribute(name, had);
      }
    });
    await TestUtils.waitForCondition(() => document.getElementById("whimsy-devmode-bar").hidden, "The bar hides");
    is(top(), plain, "Toasts go back to their usual place");
  } finally {
    toast.close({ instant: true });
  }
});

// A :has() on the whole window makes Firefox walk every element in it each
// time anything is shown or hidden (50 to 190 microseconds each, and more
// with more tabs).
add_task(async function test_no_has_on_the_whole_window() {
  const response = await fetch("chrome://browser/content/whimsy/whimsy-browser.css");
  const sheet = new CSSStyleSheet();
  sheet.replaceSync((await response.text()).replace(/^@import.*$/gm, ""));
  const found = [];
  let rules = 0;
  const walk = list => {
    for (const rule of list) {
      if (rule.selectorText) {
        rules++;
        if (/(?:^|[\s,])(?::root|#main-window|body)[^\s,>+~]*:has\(/.test(rule.selectorText)) {
          found.push(rule.selectorText);
        }
      }
      walk(rule.cssRules ?? []);
    }
  };
  walk(sheet.cssRules);
  Assert.greater(rules, 500, "The sheet's rules were read");
  Assert.deepEqual(found, [], "No rule looks inside the whole window");
});
