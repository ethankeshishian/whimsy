/* Any copyright is dedicated to the Public Domain.
   https://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

const { WhimsyEngineTabs } = ChromeUtils.importESModule(
  "resource:///modules/whimsy/WhimsyEngineTabs.sys.mjs"
);
const { SitePermissions } = ChromeUtils.importESModule(
  "resource:///modules/SitePermissions.sys.mjs"
);

add_setup(async function () {
  await SpecialPowers.pushPrefEnv({
    set: [["media.navigator.streams.fake", true]],
  });
});

// CEF has no fake-device switch in Whimsy's spike harness. Exercise its
// normalized native events with a stand-in service, but use the real Gecko
// sharing doorhanger. This also runs without the external CEF distribution.
add_task(async function test_chromium_media_uses_gecko_prompt() {
  const tab = await BrowserTestUtils.openNewForegroundTab(gBrowser, "about:blank");
  const origin = "http://127.0.0.1";
  const principal = Services.scriptSecurityManager.createContentPrincipalFromOrigin(origin);
  const state = {
    id: 731,
    engine: "chromium",
    browser: tab.linkedBrowser,
    win: window,
    uri: Services.io.newURI(origin),
    parkingGecko: true,
  };
  const responses = [];
  const service = {
    defaultCaptureDevices() {
      return JSON.stringify({
        camera: { name: "Whimsy Test Camera", id: "test-camera" },
        microphone: { name: "Whimsy Test Microphone", id: "test-microphone" },
      });
    },
    respond(id, req, json) {
      responses.push({ id, req, ...JSON.parse(json) });
    },
  };
  // Isolate the listener owner without attaching a fake engine to the UI.
  const listener = Object.create(WhimsyEngineTabs);
  listener.stateOf = candidate => candidate == tab ? state : null;
  listener._svc = engine => {
    Assert.equal(engine, "chromium", "Devices and answers use Chromium's service");
    return service;
  };
  const clearPermissions = () => {
    for (const kind of ["camera", "microphone"]) {
      SitePermissions.removeFromPrincipal(principal, kind, state.browser);
    }
    SitePermissions.clearTemporaryBlockPermissions(state.browser);
    Services.perms.removeFromPrincipal(principal, "MediaManagerVideo");
  };
  try {
    // The first two payloads come from OnRequestMediaAccess. The third is
    // OnShowPermissionPrompt's camera/mic payload (including its promptId).
    // PendingKind::Permission translates the same {allow} answer to CEF's
    // ACCEPT/DENY; PendingKind::Media continues/cancels the media callback.
    const requests = [
      { req: 91, camera: true, microphone: false },
      { req: 92, camera: false, microphone: true },
      { req: 93, promptId: 7, camera: true, microphone: true },
    ];
    for (const [index, request] of requests.entries()) {
      clearPermissions();
      const shown = BrowserTestUtils.waitForEvent(PopupNotifications.panel, "popupshown");
      listener._onNativeEvent(tab, state.id, "media", JSON.stringify({ origin, ...request }));
      if (!index) {
        await TestUtils.waitForTick();
        Assert.ok(
          !PopupNotifications.getNotification("webRTC-shareDevices", state.browser),
          "Chromium's prompt waits for the parked Gecko browser"
        );
        listener._parked(state);
      }
      await shown;
      Assert.ok(
        PopupNotifications.getNotification("webRTC-shareDevices", state.browser),
        `Chromium request ${request.req} reaches Gecko's sharing prompt`
      );
      Assert.equal(responses.length, index, "The callback waits for the user");
      const panel = PopupNotifications.panel.firstElementChild;
      if (panel.checkbox) {
        panel.checkbox.checked = false;
      }
      const allow = index != 1;
      if (allow) {
        panel.button.click();
      } else {
        panel.secondaryButton.click();
      }
      await TestUtils.waitForCondition(
        () => responses.length == index + 1,
        "Gecko answers Chromium's pending callback"
      );
      Assert.deepEqual(
        responses[index],
        { id: state.id, req: request.req, allow },
        "The native callback receives the user's choice and request ID"
      );
      await TestUtils.waitForCondition(
        () => PopupNotifications.panel.state == "closed",
        "The sharing prompt closed"
      );
    }
    clearPermissions();
    SitePermissions.setForPrincipal(principal, "camera", SitePermissions.BLOCK);
    listener._onNativeEvent(tab, state.id, "media", JSON.stringify({
      req: 94, promptId: 8, origin, camera: true, microphone: false,
    }));
    await TestUtils.waitForCondition(() => responses.length == 4, "Blocked requests are answered");
    Assert.deepEqual(responses[3], { id: state.id, req: 94, allow: false }, "A blocked permission prompt is denied");
  } finally {
    listener._cancelMediaPrompts(state);
    PopupNotifications.getNotification("webRTC-shareDevices", state.browser)?.remove();
    clearPermissions();
    BrowserTestUtils.removeTab(tab);
  }
});
