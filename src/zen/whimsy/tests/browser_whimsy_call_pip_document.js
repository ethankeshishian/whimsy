/* Any copyright is dedicated to the Public Domain.
   https://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

const { WhimsyCallPip } = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsyCallPip.sys.mjs");
const PAGE = getRootDirectory(gTestPath).replace("chrome://mochitests/content", "https://example.com") + "whimsy_call_auto_pip.html";
let call;
let other;

function videoWindows() {
  return [...Services.wm.getEnumerator("Toolkit:PictureInPicture")].filter(win => !win.closed);
}

async function inPage(name, ...args) {
  return SpecialPowers.spawn(call.linkedBrowser, [name, args], (fn, list) =>
    content.wrappedJSObject[fn](...Cu.cloneInto(list, content)));
}

async function state() {
  return SpecialPowers.spawn(call.linkedBrowser, [], () => {
    const page = content.wrappedJSObject;
    const pip = content.documentPictureInPicture.window;
    return {
      open: !!pip && !pip.closed,
      buttons: pip ? [...pip.document.querySelectorAll("button")].map(el => el.textContent) : [],
      calls: page.calls,
      action: page.lastAction,
      activation: page.hadActivation,
      secondBlocked: page.secondBlocked,
      floated: [...content.document.querySelectorAll("video")]
        .filter(video => video.isCloningElementVisually).map(video => video.id),
    };
  });
}

async function returnToCall() {
  await BrowserTestUtils.switchTab(gBrowser, call);
  await TestUtils.waitForCondition(async () => !(await state()).open && !videoWindows().length,
    "Returning to the call closes its automatic window");
}

async function cleanupStep(description, action) {
  info(`Call PiP cleanup: ${description}`);
  let timer;
  try {
    await Promise.race([
      Promise.resolve().then(action),
      new Promise((resolve, reject) => {
        timer = setTimeout(() => reject(new Error(`${description} timed out`)), 10000);
      }),
    ]);
  } catch (error) {
    ok(false, `Call PiP cleanup: ${description}: ${error}`);
  } finally {
    clearTimeout(timer);
  }
}

add_setup(async function () {
  await SpecialPowers.pushPrefEnv({ set: [
    ["dom.documentpip.enabled", true],
    ["whimsy.feature.call-pip", true],
    ["media.videocontrols.picture-in-picture.enabled", true],
    ["media.navigator.streams.fake", true],
    ["media.navigator.permission.fake", true],
    ["media.audio_loopback_dev", ""],
    ["media.video_loopback_dev", ""],
    ["media.getusermedia.window.focus_source.enabled", false],
    ["media.autoplay.default", 0],
    ["media.autoplay.blocking_policy", 0],
  ] });
  const { SitePermissions } = ChromeUtils.importESModule("resource:///modules/SitePermissions.sys.mjs");
  const principal = Services.scriptSecurityManager.createContentPrincipalFromOrigin("https://example.com");
  SitePermissions.setForPrincipal(principal, "camera", SitePermissions.ALLOW);
  registerCleanupFunction(() => SitePermissions.removeFromPrincipal(principal, "camera"));
  // Own windows and tabs before loading/capture, including a manual Document
  // PiP window left by a failed assertion and a player still opening.
  const openedWindows = new Set();
  const onWindowOpened = win => openedWindows.add(win);
  Services.obs.addObserver(onWindowOpened, "domwindowopened");
  registerCleanupFunction(async () => {
    try {
      if (call?.isConnected) {
        // The last task already selected call. switchTab would wait forever
        // for TabSwitched/TabSwitchDone; a same-tab assignment emits neither.
        // Content cleanup also works when a failing task left it backgrounded.
        await cleanupStep("stop capture and close the site's window", () => inPage("endCall"));
      }
      // Remove the opener even if content cleanup failed. TabClose cancels
      // automatic requests and actor destruction releases its owned window.
      for (const tab of [call, other]) {
        if (tab?.isConnected) {
          await cleanupStep("remove a fixture tab", () => {
            BrowserTestUtils.removeTab(tab, { skipPermitUnload: true, animate: false });
            return TestUtils.waitForCondition(() => !tab.isConnected, "The fixture tab closed");
          });
        }
      }
      for (const win of openedWindows) {
        await cleanupStep("close a fixture window", () => {
          if (!win.closed) {
            return BrowserTestUtils.closeWindow(win);
          }
        });
      }
    } finally {
      Services.obs.removeObserver(onWindowOpened, "domwindowopened");
    }
    info("Call PiP cleanup finished");
  });
  call = BrowserTestUtils.addTab(gBrowser, PAGE);
  const loaded = BrowserTestUtils.browserLoaded(call.linkedBrowser, false, PAGE);
  await BrowserTestUtils.switchTab(gBrowser, call);
  await loaded;
  other = BrowserTestUtils.addTab(gBrowser, "about:blank");
  await inPage("startCall");
  await TestUtils.waitForCondition(() => WhimsyCallPip.isInCall(call), "Fake capture makes this a call");
});

add_task(async function test_site_window_and_scoped_permission() {
  await inPage("installHandler", "open");
  await BrowserTestUtils.switchTab(gBrowser, other);
  await TestUtils.waitForCondition(async () => (await state()).secondBlocked, "The site opened its own PiP and checked a second request");
  const result = await state();
  ok(result.open, "Switching away opens Document PiP");
  is(result.calls, 1, "The registered MediaSession handler runs exactly once");
  is(result.action, "enterpictureinpicture", "The standard action reaches the handler");
  ok(!result.activation, "The dispatch grants no general transient activation");
  Assert.deepEqual(result.buttons, ["Microphone", "Camera", "Leave call"], "The site's controls populate its window");
  is(videoWindows().length, 0, "The browser's video PiP never opens");
  is(result.floated.length, 0, "No video is cloned");
  await returnToCall();
  const denied = await SpecialPowers.spawn(call.linkedBrowser, [], async () => {
    try {
      await content.documentPictureInPicture.requestWindow();
      return false;
    } catch (error) {
      return error.name == "NotAllowedError";
    }
  });
  ok(denied, "The exemption does not survive the handler");
});

add_task(async function test_no_handler_and_failed_handlers_fall_back() {
  for (const mode of [null, "invalid", "throw", "noop"]) {
    await inPage("installHandler", mode);
    await BrowserTestUtils.switchTab(gBrowser, other);
    await TestUtils.waitForCondition(() => videoWindows().length == 1, `Video PiP handles ${mode ?? "no handler"}`);
    await TestUtils.waitForCondition(async () => (await state()).floated.length == 1, "A video is actually cloned");
    const result = await state();
    ok(!result.open, "There is no Document PiP");
    is(result.calls, mode ? 1 : 0, "The handler is attempted once per departure");
    await returnToCall();
  }
});

add_task(async function test_equal_tiles_follow_speaking_cues_with_hold() {
  await inPage("installHandler", null);
  await inPage("speak", "ada");
  await BrowserTestUtils.switchTab(gBrowser, other);
  await TestUtils.waitForCondition(async () => (await state()).floated.includes("video-ada"), "Ada initially floats");
  const pip = videoWindows()[0];
  for (const cue of ["outline", "shadow", "label"]) {
    await inPage("speak", "ben", cue);
    // Drive an actual follow query before the timer can hold the new leader.
    const first = await SpecialPowers.spawn(call.linkedBrowser, [], () => {
      const actor = content.windowGlobalChild.getActor("WhimsyPage");
      actor.callFollow({ holdMs: 1500, follow: true });
      const [a, b] = content.document.querySelectorAll("video");
      return { equal: a.getBoundingClientRect().width == b.getBoundingClientRect().width,
        current: a.isCloningElementVisually };
    });
    ok(first.equal, "Participant tiles have equal size");
    ok(first.current, "A new speaking cue cannot bypass FOLLOW_HOLD_MS");
    await TestUtils.waitForCondition(async () => (await state()).floated.includes("video-ben"), `The ${cue} speaking cue selects Ben`);
    is(videoWindows()[0], pip, "Following keeps the same player window");
    await inPage("speak", "ada", cue);
    await TestUtils.waitForCondition(async () => (await state()).floated.includes("video-ada"), "Following returns to Ada");
  }
  await returnToCall();
});

add_task(async function test_quick_return_cancels_pending_dispatch() {
  await inPage("installHandler", "open");
  // Same-turn tab changes exercise the actor query/MediaSession task race.
  gBrowser.selectedTab = other;
  const attempt = WhimsyCallPip._autoPip.get(call.linkedBrowser);
  gBrowser.selectedTab = call;
  await attempt?.result;
  await TestUtils.waitForCondition(async () => !WhimsyCallPip._autoPip.has(call.linkedBrowser) && !(await state()).open,
    "Returning cancels the pending automatic request");
  // An actor query is a barrier after the dispatch/close messages.
  await call.linkedBrowser.browsingContext.currentWindowGlobal.getActor("WhimsyPage").sendQuery("Whimsy:CallFollow", { follow: false });
  ok(!(await state()).open, "No late site window survives cancellation");
  is(videoWindows().length, 0, "Cancellation does not start fallback video PiP");
});

add_task(async function test_feature_off_does_not_dispatch() {
  await inPage("installHandler", "open");
  await SpecialPowers.pushPrefEnv({ set: [["whimsy.feature.call-pip", false]] });
  try {
    await BrowserTestUtils.switchTab(gBrowser, other);
    await call.linkedBrowser.browsingContext.currentWindowGlobal.getActor("WhimsyPage")
      .sendQuery("Whimsy:CallFollow", { follow: false });
    const result = await state();
    is(result.calls, 0, "The feature switch prevents site dispatch");
    ok(!result.open, "No site window opens with the feature off");
    is(videoWindows().length, 0, "No fallback opens with the feature off");
    await returnToCall();
  } finally {
    await SpecialPowers.popPrefEnv();
  }
});

add_task(async function test_manual_site_window_is_preserved() {
  await inPage("installHandler", "open");
  await SpecialPowers.spawn(call.linkedBrowser, [], async () => {
    content.document.notifyUserGestureActivation();
    await content.documentPictureInPicture.requestWindow({ width: 320, height: 240 });
  });
  await BrowserTestUtils.switchTab(gBrowser, other);
  // Await the actual attempt, including its IPC reply, before checking.
  await WhimsyCallPip._autoPip.get(call.linkedBrowser)?.result;
  await BrowserTestUtils.switchTab(gBrowser, call);
  const result = await state();
  ok(result.open, "Revisiting the opener preserves a manually opened site window");
  is(result.calls, 0, "An existing window does not invoke the handler again");
  is(videoWindows().length, 0, "An existing site window suppresses fallback");
  await SpecialPowers.spawn(call.linkedBrowser, [], () => content.documentPictureInPicture.window.close());
  await TestUtils.waitForCondition(async () => !(await state()).open, "The manual window closes");
});

add_task(async function test_handler_without_capture_does_not_float() {
  await inPage("endCall");
  await TestUtils.waitForCondition(() => !WhimsyCallPip.isInCall(call), "Capture has ended");
  await inPage("installHandler", "open");
  await BrowserTestUtils.switchTab(gBrowser, other);
  await call.linkedBrowser.browsingContext.currentWindowGlobal.getActor("WhimsyPage")
    .sendQuery("Whimsy:CallFollow", { follow: false });
  const result = await state();
  is(result.calls, 0, "A registered handler alone does not make the page a call");
  ok(!result.open, "No site window opens after capture ends");
  is(videoWindows().length, 0, "No fallback opens after capture ends");
  await returnToCall();
});
