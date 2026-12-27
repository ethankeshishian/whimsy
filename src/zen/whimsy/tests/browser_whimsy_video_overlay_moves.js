/* Any copyright is dedicated to the Public Domain.
   https://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

// The pointer moving over a video shows the control that's already there.
// Writing the same labels again repainted it on every frame, and each frame
// also asked the parent whether the video's summary is showing.

Services.scriptloader.loadSubScript(getRootDirectory(gTestPath) + "head_video_w23.js", this);

add_setup(async function () {
  await SpecialPowers.pushPrefEnv({
    set: [
      ["whimsy.feature.video-speed", true],
      ["whimsy.feature.ai-hints", false],
      ["whimsy.ai.order", "claude,openai"],
      ["whimsy.ai.off", ""],
      ["media.autoplay.default", 0],
      ["media.autoplay.blocking_policy", 0],
    ],
  });
  stubProvider();
  registerCleanupFunction(() => WhimsyAIProviders.setTestProvider(null));
});

// Shows the control `frames` more times, a frame apart, as a moving pointer does.
function movesOver(browser, frames) {
  return SpecialPowers.spawn(browser, [frames], async count => {
    const actor = content.windowGlobalChild.getExistingActor("WhimsyVideoSpeed");
    const { value, summlabel, bar } = actor.els;
    const before = [value.firstChild, summlabel.firstChild];
    let changes = 0;
    const watcher = new content.MutationObserver(records => (changes += records.length));
    for (const el of [value, summlabel]) {
      watcher.observe(el, { childList: true, characterData: true, subtree: true });
    }
    let asked = 0;
    const started = ChromeUtils.now();
    actor.sendQuery = function (name, ...rest) {
      asked += name == "WhimsyVideoSpeed:SummaryState" ? 1 : 0;
      return Object.getPrototypeOf(this).sendQuery.call(this, name, ...rest);
    };
    try {
      for (let i = 0; i < count; i++) {
        actor.show(actor.current);
        await new Promise(r => content.requestAnimationFrame(r));
      }
      changes += watcher.takeRecords().length;
      watcher.disconnect();
      return {
        same: value.firstChild == before[0] && summlabel.firstChild == before[1],
        changes, asked, took: ChromeUtils.now() - started, shown: bar.hasAttribute("data-shown"),
        text: value.textContent, label: summlabel.textContent,
      };
    } finally {
      delete actor.sendQuery;
    }
  });
}

add_task(async function moving_over_a_video_redraws_nothing() {
  const { tab, browser } = await openVideo();
  await hoverVideo(browser);
  await shownControl(browser);
  const moved = await movesOver(browser, 80);
  info(JSON.stringify(moved));
  ok(moved.shown, "The control stays up");
  is(moved.text, "1×", "It says the speed");
  ok(moved.label, "Summarize has its label");
  ok(moved.same, "The labels are the same text nodes as before");
  is(moved.changes, 0, "Nothing in them was written again");
  Assert.greater(moved.asked, 0, "The parent is still asked");
  Assert.lessOrEqual(moved.asked, 2 + Math.floor(moved.took / 500), "The parent is asked at most twice a second");

  await SpecialPowers.spawn(browser, [], () => (content.document.getElementById("video").playbackRate = 2));
  await TestUtils.waitForCondition(async () => (await videoControl(browser)).text == "2×", "A new speed still shows");
  await closeVideoTab(tab);
});

// A change that lands between two questions still shows after the last move.
add_task(async function the_last_move_gets_an_answer() {
  const real = WhimsyVideoSummary.stateFor;
  let state = "none";
  WhimsyVideoSummary.stateFor = () => state;
  try {
    const { tab, browser } = await openVideo();
    await hoverVideo(browser);
    await shownControl(browser);
    await TestUtils.waitForCondition(async () => !(await videoControl(browser)).summ.pressed, "Not pressed yet");
    await SpecialPowers.spawn(browser, [], () => {
      const actor = content.windowGlobalChild.getExistingActor("WhimsyVideoSpeed");
      actor.show(actor.current);
    });
    state = "shown";
    await SpecialPowers.spawn(browser, [], () => {
      const actor = content.windowGlobalChild.getExistingActor("WhimsyVideoSpeed");
      actor.show(actor.current);
    });
    await TestUtils.waitForCondition(async () => (await videoControl(browser)).summ.pressed,
      "Pressed soon after, with no further move");
    await closeVideoTab(tab);
  } finally {
    WhimsyVideoSummary.stateFor = real;
  }
});
