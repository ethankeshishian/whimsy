/* Any copyright is dedicated to the Public Domain.
   https://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

// W32 flaky (external_links): a Glance opened from a link first draws a
// snapshot of the link, and its tab can close during that wait. Zen then
// read the gone Glance's entry and the opening threw ("this.#glances.get(...)
// is undefined"). The overlay's glance-closed-while-opening hotfix ends the
// opening quietly, and the next Glance opens as usual.

const { openGlanceOnTab } = ChromeUtils.importESModule("resource://testing-common/GlanceTestUtils.sys.mjs");

const SYSTEM_PRINCIPAL = Services.scriptSecurityManager.getSystemPrincipal();

add_task(async function test_glance_closed_while_its_preview_is_drawn() {
  const parent = await BrowserTestUtils.openNewForegroundTab(gBrowser, "https://example.org/");
  // A link's rect, as a click sends it: the opening awaits its snapshot.
  const opening = gZenGlanceManager.openGlance({
    url: "https://example.com/",
    clientX: 10,
    clientY: 10,
    width: 40,
    height: 20,
    triggeringPrincipal: SYSTEM_PRINCIPAL,
  });
  const glanceTab = gBrowser.selectedTab;
  ok(glanceTab.hasAttribute("zen-glance-tab"), "The Glance's tab is selected before the snapshot");
  // Closing with its tab is allowed mid-opening (Escape isn't).
  await gZenGlanceManager.closeGlance({ onTabClose: true, skipPermitUnload: true });
  is(await opening, null, "The opening ends without a Glance and doesn't throw");
  await TestUtils.waitForCondition(() => !glanceTab.isConnected, "The Glance's tab is gone");
  ok(!parent.hasAttribute("glance-id"), "The parent has no Glance");

  // Nothing is left stuck: the next Glance opens all the way.
  await openGlanceOnTab(window, async tab => {
    const wrapper = tab.linkedBrowser.closest(".browserContainer");
    await TestUtils.waitForCondition(
      () => wrapper.getAttribute("has-finished-animation") == "true",
      "The next Glance finishes opening"
    );
  });
  BrowserTestUtils.removeTab(parent);
});

// W33 flaky (security_actor_principals, side_panel_pip_resize): a Glance
// opened without a rect grows out of the last element pressed, and a press
// on a tall page records a rect taller than any surface. Its preview can't
// be drawn (drawSnapshot rejects), and the opening threw from its async
// executor: it never settled and left the page hidden. The overlay's
// glance-preview-failure hotfix opens it without a preview instead.
add_task(async function test_glance_opens_when_its_preview_cant_be_drawn() {
  const parent = await BrowserTestUtils.openNewForegroundTab(gBrowser, "https://example.org/");
  const saved = gZenGlanceManager.lastLinkClickData;
  gZenGlanceManager.lastLinkClickData = { clientX: 0, clientY: 0, width: 1130, height: 70000 };
  const glance = await gZenGlanceManager.openGlance({
    url: "https://example.com/?preview-too-tall",
    triggeringPrincipal: SYSTEM_PRINCIPAL,
  });
  gZenGlanceManager.lastLinkClickData = saved;
  ok(glance?.hasAttribute("zen-glance-tab"), "The opening settles with the Glance's tab");
  const wrapper = glance.linkedBrowser.closest(".browserContainer");
  await TestUtils.waitForCondition(
    () => wrapper.getAttribute("has-finished-animation") == "true",
    "The Glance finishes opening"
  );
  ok(!gZenGlanceManager.animatingOpen, "Nothing is left animating");
  is(gZenGlanceManager.contentWrapper.style.opacity, "", "The Glance's page is shown");
  await gZenGlanceManager.closeGlance({ onTabClose: true, skipPermitUnload: true });
  await TestUtils.waitForCondition(() => !glance.isConnected, "The Glance's tab is gone");
  BrowserTestUtils.removeTab(parent);
});
