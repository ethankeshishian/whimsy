/* Any copyright is dedicated to the Public Domain.
   https://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

// These moves must go through the real widget. DOM-dispatched mouseout and
// BrowserTestUtils.synthesizeMouse cannot reproduce the remote widget exit.
const PAGE = getRootDirectory(gTestPath).replace("chrome://mochitests/content", "https://example.com") + "whimsy_video_hover_leave.html";

add_setup(async function () {
  await SpecialPowers.pushPrefEnv({
    set: [
      ["whimsy.feature.video-speed", true],
      ["whimsy.feature.ai-hints", false],
      ["whimsy.ai.enabled", false],
      ["media.autoplay.default", 0],
      ["media.autoplay.blocking_policy", 0],
      ["media.videocontrols.picture-in-picture.video-toggle.enabled", false],
    ],
  });
});

async function openHoverPage() {
  const tab = BrowserTestUtils.addTab(gBrowser, "about:blank");
  registerCleanupFunction(async () => {
    if (tab.isConnected) {
      BrowserTestUtils.removeTab(tab);
    }
    await whimsyParkPointer();
  });
  await BrowserTestUtils.switchTab(gBrowser, tab);
  const browser = tab.linkedBrowser;
  const loaded = BrowserTestUtils.browserLoaded(browser, false, PAGE);
  BrowserTestUtils.startLoadingURIString(browser, PAGE);
  await loaded;
  browser.focus();
  await SpecialPowers.spawn(browser, [], async () => {
    for (const video of content.document.querySelectorAll("video")) {
      await ContentTaskUtils.waitForCondition(() => {
        if (video.error) {
          throw new Error(`Video failed: ${video.error.code} ${video.error.message}`);
        }
        return video.readyState >= 2;
      }, "Video decoded");
      const frame = new Promise(resolve => video.requestVideoFrameCallback(resolve));
      await video.play();
      await frame;
    }
    await ContentTaskUtils.waitForCondition(() => {
      const actor = content.windowGlobalChild.getExistingActor("WhimsyVideoSpeed");
      return actor?.videos.size >= 2 && actor.siteRate !== null;
    }, "Actor knows both playing videos");
    const actor = content.windowGlobalChild.getExistingActor("WhimsyVideoSpeed");
    actor.testBoundaryTrace = [];
    const video = content.document.getElementById("native");
    await ContentTaskUtils.waitForCondition(() => video.openOrClosedShadowRoot?.getElementById("controlBar"), "Native controls ready");
    const shadow = video.openOrClosedShadowRoot;
    const label = node => node ? node.id || node.nodeName : null;
    for (const type of ["mouseover", "mouseout", "mouseleave"]) {
      shadow.firstChild.addEventListener(type, event => actor.testBoundaryTrace.push({
        type, target: label(event.target), original: label(event.originalTarget),
        related: label(event.relatedTarget), trusted: event.isTrusted,
        x: event.clientX, y: event.clientY,
      }), true);
    }
  });
  return { tab, browser };
}

const state = browser => SpecialPowers.spawn(browser, [], () => {
  const actor = content.windowGlobalChild.getExistingActor("WhimsyVideoSpeed");
  const video = content.document.getElementById("native");
  const bar = video.openOrClosedShadowRoot.getElementById("controlBar");
  return {
    control: actor.testState(),
    nativeHidden: bar.hidden,
    nativeOpacity: content.getComputedStyle(bar).opacity,
    customHidden: content.document.getElementById("customControls").hidden,
    page: JSON.parse(JSON.stringify(content.wrappedJSObject.boundaryEvents)),
    ua: actor.testBoundaryTrace,
    overlay: actor.testOverlayTrace ?? [],
    overlayClicks: actor.testOverlayClicks ?? 0,
    inputs: [...content.wrappedJSObject.playerInputs],
  };
});

function toolbarPoint() {
  // A real chrome point outside the browser's remote content widget.
  const r = gURLBar.inputField.getBoundingClientRect();
  return { x: window.mozInnerScreenX + r.left + r.width / 2, y: window.mozInnerScreenY + r.top + r.height / 2 };
}

async function prepareRoute(browser, id, route) {
  const outside = toolbarPoint();
  await whimsyNativeMove(outside.x, outside.y);
  await whimsyNativeMoveTo(browser, `#${id}`);
  await TestUtils.waitForCondition(async () => {
    const s = await state(browser);
    return s.control.shown && s.control.opacity.bar == 1 &&
      (id == "native" ? !s.nativeHidden && s.nativeOpacity == 1 : !s.customHidden);
  }, "Whimsy and player controls are fully shown");
  const point = await SpecialPowers.spawn(browser, [route], which => {
    const actor = content.windowGlobalChild.getExistingActor("WhimsyVideoSpeed");
    actor.testBoundaryTrace.length = 0;
    content.wrappedJSObject.boundaryEvents.length = 0;
    content.wrappedJSObject.playerInputs.length = 0;
    if (!actor.testOverlayTrace) {
      actor.testOverlayTrace = [];
      actor.anon.root.addEventListener("click", () => actor.testOverlayClicks++, { capture: true, mozSystemGroup: true });
      // Real movement still targets the overlay even though boundary events
      // and :hover stay on the player. Record the original NAC target.
      for (const type of ["mousemove", "mouseover", "mouseout", "mouseleave"]) {
        actor.anon.root.addEventListener(type, event => {
          const target = event.originalTarget.nodeType == 1 ? event.originalTarget : event.originalTarget.parentElement;
          actor.testOverlayTrace.push({
            type, target: target.closest?.("button")?.id || target.id,
            related: event.relatedTarget ? event.relatedTarget.id || event.relatedTarget.nodeName : null,
            playerHovered: (actor.current.controls ? actor.current : actor.current.parentElement).matches(":hover"),
            trusted: event.isTrusted,
          });
        }, true);
      }
    }
    actor.testOverlayTrace.length = 0;
    actor.testOverlayClicks = 0;
    Assert.equal(content.getComputedStyle(actor.anon.root.host).pointerEvents, "none", "Anonymous host passes through");
    Assert.equal(content.getComputedStyle(actor.els.bar).pointerEvents, "auto", "Plate backgrounds still isolate clicks");
    Assert.equal(content.getComputedStyle(actor.els.value).pointerEvents, "auto", "Actual buttons remain interactive");
    // A non-button status surface also consumed the player's hover before
    // this fix. It must keep swallowing clicks while passing boundaries.
    if (which == "note") {
      actor.showNote("1×");
    }
    const r = actor.els[which == "note" ? "speednote" : which == "pip" ? "pip" : "value"].getBoundingClientRect();
    return { x: content.mozInnerScreenX + r.left + r.width / 2, y: content.mozInnerScreenY + r.top + r.height / 2 };
  });
  return { outside, point };
}

async function runExit(browser, id, route) {
  const { outside, point } = await prepareRoute(browser, id, route);
  if (route != "direct") {
    await whimsyNativeMove(point.x, point.y);
  }
  // No content round trip or animation wait between plate and widget exit:
  // this is the fast exit which used to leave native controls stuck on.
  await whimsyNativeMove(outside.x, outside.y);
  // Normal native fade = 200ms; Whimsy leave = 300ms + 120ms. A 1s budget
  // deliberately excludes the native 2s idle fallback (and the 4s bug).
  // Wait for the actual remote exit as well: native synthesis completion is
  // an acknowledgement, not a promise that content has handled the event.
  try {
    await SpecialPowers.spawn(browser, [id], async videoId => {
      const playerId = videoId == "native" ? "native" : "customPlayer";
      await ContentTaskUtils.waitForCondition(() => {
        const actor = content.windowGlobalChild.getExistingActor("WhimsyVideoSpeed");
        const bar = content.document.getElementById("native").openOrClosedShadowRoot.getElementById("controlBar");
        const left = content.wrappedJSObject.boundaryEvents.some(e => e.at == playerId && e.type == "mouseleave" && e.related === null);
        return left && !actor.showing && content.getComputedStyle(actor.els.bar).opacity == "0" &&
          (videoId != "native" || (bar.hidden && content.getComputedStyle(bar).opacity == "0"));
      }, "Real exit and both controls hidden within the normal leave/fade time", 20, 50);
    });
  } finally {
    info(`${id}/${route} boundary trace: ${JSON.stringify(await state(browser))}`);
  }
  const result = await state(browser);
  if (route != "direct") {
    const overlayTarget = route == "note" ? "speednote" : route;
    ok(result.overlay.some(e => e.type == "mousemove" && e.target == overlayTarget && e.trusted), "The real pointer crossed the actual overlay surface");
    ok(result.overlay.every(e => e.playerHovered), "The underlying player kept :hover over the overlay");
  }
  const target = id == "native" ? "native" : "customPlayer";
  const leaves = result.page.filter(e => e.at == target && e.type == "mouseleave");
  is(leaves.length, 1, `${id}/${route}: exactly one player leave, at the content exit`);
  ok(leaves[0]?.trusted && leaves[0]?.related === null, "Player leave is trusted, with null relatedTarget");
  ok(result.page.some(e => e.at == target && e.type == "mouseout" && e.trusted && e.related === null), "Player received its real mouseout");
  ok(result.page.some(e => e.at == "BODY" && e.type == "mouseout" && e.trusted && e.related === null), "Page ancestors received the exit too");
  ok(!result.page.some(e => e.type == "mouseout" && e.related !== null), "Crossing the plate did not send a premature player out");
  if (id == "native") {
    ok(result.ua.some(e => e.type == "mouseout" && e.trusted && e.related === null), "UA-widget tree received the final trusted mouseout");
  } else {
    ok(result.customHidden, "Site mouseleave handler hid its custom controls");
  }
}

add_task(async function native_and_site_players_receive_widget_exit() {
  const { tab, browser } = await openHoverPage();
  try {
    for (const id of ["native", "custom"]) {
      for (const route of ["direct", "value", "pip", "note"]) {
        await runExit(browser, id, route);
      }
    }
  } finally {
    BrowserTestUtils.removeTab(tab);
  }
});

async function nativeClick(point) {
  for (const type of ["mousedown", "mouseup"]) {
    await new Promise(resolve => EventUtils.synthesizeNativeMouseEvent({
      type, screenX: point.x, screenY: point.y, win: window,
      elementOnWidget: document.documentElement,
    }, resolve));
  }
}

add_task(async function button_and_key_isolation_survive_hover_routing() {
  const { tab, browser } = await openHoverPage();
  try {
    const { point } = await prepareRoute(browser, "custom", "value");
    await whimsyNativeMove(point.x, point.y);
    await nativeClick(point);
    await TestUtils.waitForCondition(async () => (await state(browser)).control.editing, "Overlay click opens the real input");
    EventUtils.synthesizeKey("1", {});
    Assert.deepEqual((await state(browser)).inputs, [], "No overlay click or typed digit reached the page/player");
    // End editing without changing the site's persisted rate. Enter/escape
    // application and focus release have coverage in video_speed.js.
    await SpecialPowers.spawn(browser, [], () => {
      const actor = content.windowGlobalChild.getExistingActor("WhimsyVideoSpeed");
      actor.cancelEdit();
      actor.release();
    });
    const note = await prepareRoute(browser, "custom", "note");
    await whimsyNativeMove(note.point.x, note.point.y);
    await nativeClick(note.point);
    await TestUtils.waitForCondition(async () => (await state(browser)).overlayClicks == 1, "The real note click finished dispatching");
    Assert.deepEqual((await state(browser)).inputs, [], "A non-button plate surface still swallows clicks");
  } finally {
    BrowserTestUtils.removeTab(tab);
  }
});
