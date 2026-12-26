/* Any copyright is dedicated to the Public Domain.
   https://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

// Opening, closing, or moving a tab must not lay out or restyle every other
// tab in the space, however many there are.

const opened = [];

registerCleanupFunction(() => {
  gBrowser.removeTabs(opened.filter(tab => tab.isConnected), { animate: false });
});

function openTabs(count) {
  for (let i = 0; i < count; i++) {
    opened.push(
      gBrowser.addTab("about:blank", {
        triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal(),
        inBackground: true,
        createLazyBrowser: true,
        lazyTabTitle: `Tab ${i}`,
        skipAnimation: true,
      })
    );
  }
}

function layOut() {
  document.documentElement.getBoundingClientRect();
  gBrowser.selectedTab.getBoundingClientRect();
}

function framesFor(change) {
  layOut();
  const before = window.windowUtils.framesReflowed;
  change();
  layOut();
  return window.windowUtils.framesReflowed - before;
}

async function measure() {
  const list = gBrowser.selectedTab.parentElement;
  const box = list.closest("arrowscrollbox");
  await TestUtils.waitForCondition(() => box.hasAttribute("overflowing"), "The tabs overflow the sidebar");
  await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  const row = document.createXULElement("box");
  return {
    box,
    added: framesFor(() => list.append(row)),
    removed: framesFor(() => row.remove()),
    first: framesFor(() => list.prepend(row)),
    firstRemoved: framesFor(() => row.remove()),
  };
}

async function checkLayout(overlay) {
  await SpecialPowers.pushPrefEnv({ set: [["ui.useOverlayScrollbars", overlay]] });
  openTabs(60);
  const few = await measure();
  openTabs(60);
  const many = await measure();
  is(getComputedStyle(many.box.shadowRoot.querySelector("scrollbox")).overflowY, "scroll",
    "An overflowing tab list always has its scrollbar");
  for (const change of ["added", "removed", "first", "firstRemoved"]) {
    info(`${change}: ${few[change]} frames with 60 more tabs, ${many[change]} with 120 more`);
    Assert.less(many[change], few[change] + 60, `Cost of "${change}" doesn't grow with every tab`);
  }
  gBrowser.removeTabs(opened.splice(0), { animate: false });
  await SpecialPowers.popPrefEnv();
}

add_task(async function test_layout_with_classic_scrollbars() {
  await checkLayout(0);
});

add_task(async function test_layout_with_overlay_scrollbars() {
  await checkLayout(1);
});

// These selectors mark the whole list as "restyle on any change" as soon as
// one of them is tested against a tab, even when it never matches.
add_task(function test_no_selector_restyles_the_whole_list() {
  const slow = /\.tabbrowser-tab[^\s>+~,]*:(last-of-type|nth-last-child|nth-last-of-type|only-of-type)|:nth-child\(1 of :not\(\[hidden\], \[pinned\]\)\)/;
  const found = [];
  const walk = (rules, name) => {
    for (const rule of rules) {
      if (rule.styleSheet) {
        walk(rule.styleSheet.cssRules, rule.styleSheet.href);
        continue;
      }
      if (slow.test(rule.selectorText ?? "")) {
        found.push(`${name}: ${rule.selectorText}`);
      }
      walk(rule.cssRules ?? [], name);
    }
  };
  for (const sheet of document.styleSheets) {
    walk(sheet.cssRules, sheet.href);
  }
  Assert.deepEqual(found, [], "No style rule makes the whole tab list restyle");
});
