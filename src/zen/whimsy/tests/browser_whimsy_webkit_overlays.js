/* Any copyright is dedicated to the Public Domain.
   https://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

// W33 webkit-overlay: what a WebKit page's layout sync sees when an overlay
// closes. The sync runs from a capture listener on the document, so on
// popuphidden it runs before the panel's own handler takes its "panelopen"
// attribute off. A closed panel must not count as an overlay then: its
// rectangle would stay cut into the page (the window's backdrop showing as
// a tinted box in the middle of the page) until something else resyncs.
// Pure chrome logic, so it runs headless.

const { WhimsyEngineTabs } = ChromeUtils.importESModule(
  "resource:///modules/whimsy/WhimsyEngineTabs.sys.mjs"
);

async function exclusionsAtClose(type) {
  const panel = document.createXULElement("panel");
  if (type) {
    panel.setAttribute("type", type);
  }
  panel.setAttribute("noautohide", "true");
  const body = document.createElement("div");
  body.style.cssText = "width: 420px; height: 220px; background: #fff;";
  panel.appendChild(body);
  document.getElementById("mainPopupSet").appendChild(panel);
  try {
    const shown = BrowserTestUtils.waitForEvent(panel, "popupshown");
    panel.openPopupAtScreen(
      Math.round(window.mozInnerScreenX + window.innerWidth / 2 - 210),
      Math.round(window.mozInnerScreenY + window.innerHeight / 2 - 110),
      false
    );
    await shown;
    const open = WhimsyEngineTabs.collectOverlayExclusions(window);

    let atClose = null;
    let stillMarkedOpen = false;
    const onHidden = event => {
      if (event.target == panel) {
        stillMarkedOpen = panel.hasAttribute("panelopen");
        atClose = WhimsyEngineTabs.collectOverlayExclusions(window);
      }
    };
    document.addEventListener("popuphidden", onHidden, true);
    const hidden = BrowserTestUtils.waitForEvent(panel, "popuphidden");
    panel.hidePopup();
    await hidden;
    document.removeEventListener("popuphidden", onHidden, true);
    const after = WhimsyEngineTabs.collectOverlayExclusions(window);
    return { open, atClose, after, stillMarkedOpen };
  } finally {
    if (panel.state != "closed") {
      panel.hidePopup();
    }
    panel.remove();
  }
}

add_task(async function test_a_closed_panel_is_not_an_overlay() {
  // A startup toast would come and go mid-test.
  closeToasts(window);
  await TestUtils.waitForCondition(
    () => !window.gZenUIManager.toasts.getToasts({ includeClosing: true }).length,
    "No toasts are up"
  );
  const baseline = WhimsyEngineTabs.collectOverlayExclusions(window);
  Assert.deepEqual(baseline, [], "Nothing is over the page to begin with");
  for (const type of ["arrow", null]) {
    const what = `${type || "plain"} panel`;
    const { open, atClose, after, stillMarkedOpen } = await exclusionsAtClose(type);
    info(`${what}: open ${JSON.stringify(open)}, at close ${JSON.stringify(atClose)} (panelopen still set: ${stillMarkedOpen}), after ${JSON.stringify(after)}`);
    Assert.equal(open.length, baseline.length + 1, `The open ${what} is an overlay`);
    Assert.equal(open.at(-1)[4], "hit",
      `The native ${what} takes hits without exposing Gecko's backdrop`);
    Assert.deepEqual(atClose, baseline, `When the ${what} closes the page sync no longer counts it`);
    Assert.deepEqual(after, baseline, `After the ${what} closed it isn't counted`);
  }
});
