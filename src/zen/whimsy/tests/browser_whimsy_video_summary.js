/* Any copyright is dedicated to the Public Domain.
   https://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

// W23 video: what Summarize reads. Text tracks (every cue, in hidden mode),
// subtitle files the tab loaded (matched by timing), then the page.
// Protected video: no frames. No captions: speech captions start silently.
// A text-only model says it can't see frames. Times seek the right tab.

Services.scriptloader.loadSubScript(getRootDirectory(gTestPath) + "head_video_w23.js", this);

const { WhimsySubtitleSniffer } = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsySubtitleSniffer.sys.mjs");
const { WhimsyLiveSpeech } = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsyLiveSpeech.sys.mjs");

const hasImage = call => (call?.request?.messages ?? []).some(m => Array.isArray(m.content) && m.content.some(p => p?.type == "image"));

add_setup(async function () {
  await SpecialPowers.pushPrefEnv({
    set: [
      ["whimsy.feature.video-speed", true],
      ["whimsy.feature.ai-hints", false],
      ["whimsy.ai.order", "claude,openai"],
      ["whimsy.ai.off", ""],
      ["media.autoplay.default", 0],
      ["media.autoplay.blocking_policy", 0],
      // A private window keeps media in memory only, and the test profile caps
      // that at 256 KB per process: the page's three copies of the 243 KB
      // video don't fit, and the last one to load fails to init its decoder.
      ["media.memory_caches_combined_limit_kb", 4096],
    ],
  });
  registerCleanupFunction(async () => {
    await closeChat();
    WhimsyAIProviders.setTestProvider(null);
  });
  const usesPlan = WhimsyAIProviders._usesPlan;
  const speech = WhimsyLiveSpeech.testSpeech;
  registerCleanupFunction(() => {
    WhimsyAIProviders._usesPlan = usesPlan;
    WhimsyLiveSpeech.testSpeech = speech;
  });
});

add_task(async function text_tracks_hidden_mode_all_cues() {
  await freshChatStore();
  stubProvider();
  const { tab, browser } = await openVideo();
  await pressSummarize(browser);
  await summaryAnswered();
  const sent = sentText(providerCalls[0]);
  for (const line of ["Night trains nearly vanished", "Then Austria bought", "We ride Vienna to Paris"]) {
    ok(sent.includes(line), `Every cue is read: ${line}`);
  }
  is(await SpecialPowers.spawn(browser, [], () => content.document.getElementById("video").textTracks[0].mode), "disabled", "The track's mode is put back");
  ok(hasImage(providerCalls[0]), "A model that sees gets the frame");
  ok(chatPanel().chips.querySelector("[data-kind='video']"), "Chat has a This video chip");
  ok(chatPanel().body.querySelector(".whimsy-chat-note[data-kind='video-source']"), "and says where the summary came from");
  await closeChat();
  await closeVideoTab(tab);
});

add_task(async function sniffed_ttml_matched_by_timing() {
  await freshChatStore();
  stubProvider();
  const { tab, browser } = await openVideo("?sniff");
  await TestUtils.waitForCondition(() => WhimsySubtitleSniffer.forBrowser(browser).length, "The TTML file was noticed");
  await pressSummarize(browser);
  await summaryAnswered();
  const sent = sentText(providerCalls[0]);
  ok(sent.includes("hiding a death"), "The sniffed TTML's text is read");
  ok(sent.includes("subtitles"), "and said to be from the subtitles");
  await closeChat();
  await closeVideoTab(tab);
});

add_task(async function drm_no_frames() {
  await freshChatStore();
  stubProvider();
  const { tab, browser } = await openVideo("?drm");
  await SpecialPowers.spawn(browser, [], () => ContentTaskUtils.waitForCondition(() => content.wrappedJSObject.drmReady, "Media keys are set"));
  await pressSummarize(browser);
  await summaryAnswered();
  ok(!hasImage(providerCalls[0]), "No frames from protected video");
  ok(sentText(providerCalls[0]).includes("copy-protected"), "The model hears it's protected");
  await closeChat();
  await closeVideoTab(tab);
});

add_task(async function no_captions_starts_speech_silently() {
  await freshChatStore();
  stubProvider("He likes the new hinge.");
  const sessions = [];
  WhimsyLiveSpeech.testSpeech = {
    authorizationStatus: "authorized",
    onDeviceLocales: ["en-US"],
    requestAccess: cb => cb(true, "authorized"),
    start(locale, listener) {
      const session = { listener, appendAudio() {}, stop() {} };
      sessions.push(session);
      return session;
    },
  };
  const { tab, browser } = await openVideo("?bare");
  await SpecialPowers.spawn(browser, [], () => {
    const { SpeechTesting } = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsyCaptionsChild.sys.mjs");
    SpeechTesting.capture = async () => ({ track: { fake: true }, stop() {} });
    SpeechTesting.tap = () => ({ sampleRate: 16000, start() {}, stop() {}, take: () => [] });
  });
  await pressSummarize(browser);
  await summaryAnswered();
  await TestUtils.waitForCondition(() => sessions.length, "Speech captions started");
  const state = await videoControl(browser);
  ok(!state.cc.pressed, "CC stays off");
  ok(!state.captions?.shown, "Nothing is drawn on the video");
  // Summarize adds the card after the answer and its source note.
  await TestUtils.waitForCondition(() => chatPanel().body.querySelector(".whimsy-video-heard"), "What's said so far waits in chat");
  sessions[0].listener.onText("He likes the new hinge, and says the battery swap took under two minutes. ".repeat(10), true);
  await TestUtils.waitForCondition(() => chatPanel().body.querySelector(".whimsy-video-heard-text")?.textContent.includes("hinge"), "and grows as it plays");
  await SpecialPowers.spawn(browser, [], () => {
    const { SpeechTesting } = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsyCaptionsChild.sys.mjs");
    SpeechTesting.capture = null;
    SpeechTesting.tap = null;
  });
  await closeChat();
  await closeVideoTab(tab);
  WhimsyLiveSpeech.testSpeech = null;
});

/**
 * Summarizes a video with no captions, then runs `fn` with `say(text)` (one
 * stretch of speech) and `asked` (what each "said so far" request sent).
 * `answer(n)` gives the nth request's text, or throws.
 */
async function whileListening(answer, fn) {
  await freshChatStore();
  stubProvider();
  const { WhimsyAIRouter } = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsyAIRouter.sys.mjs");
  const run = WhimsyAIRouter.run;
  const asked = [];
  WhimsyAIRouter.run = async function (req) {
    if (req?.task != "video-heard") {
      return run.apply(this, arguments);
    }
    asked.push(req.messages[0].content);
    return { text: answer(asked.length) };
  };
  const sessions = [];
  WhimsyLiveSpeech.testSpeech = {
    authorizationStatus: "authorized",
    onDeviceLocales: ["en-US"],
    requestAccess: cb => cb(true, "authorized"),
    start(locale, listener) {
      const session = { listener, appendAudio() {}, stop() {} };
      sessions.push(session);
      return session;
    },
  };
  const { tab, browser } = await openVideo("?bare");
  await SpecialPowers.spawn(browser, [], () => {
    const { SpeechTesting } = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsyCaptionsChild.sys.mjs");
    SpeechTesting.capture = async () => ({ track: { fake: true }, stop() {} });
    SpeechTesting.tap = () => ({ sampleRate: 16000, start() {}, stop() {}, take: () => [] });
  });
  // Speech crosses two processes before it's counted, so wait for the call.
  const heard = WhimsyVideoSummary.heard;
  let done = 0;
  WhimsyVideoSummary.heard = async function (...args) {
    await heard.apply(this, args);
    done++;
  };
  const say = async text => {
    const before = done;
    sessions[0].listener.onText(text, true);
    await TestUtils.waitForCondition(() => done > before, "The speech was heard", 20);
  };
  try {
    await pressSummarize(browser);
    await summaryAnswered();
    await TestUtils.waitForCondition(() => sessions.length, "Speech captions started");
    await TestUtils.waitForCondition(() => chatPanel().body.querySelector(".whimsy-video-heard"), "What's said so far waits in chat");
    await fn({ say, asked });
  } finally {
    WhimsyVideoSummary.heard = heard;
    WhimsyAIRouter.run = run;
    await SpecialPowers.spawn(browser, [], () => {
      const { SpeechTesting } = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsyCaptionsChild.sys.mjs");
      SpeechTesting.capture = null;
      SpeechTesting.tap = null;
    });
    await closeChat();
    await closeVideoTab(tab);
    WhimsyLiveSpeech.testSpeech = null;
  }
}

const STRETCH = "the host explains the next topic in detail while the audience listens ".repeat(10).slice(0, 650);
const heardText = () => chatPanel().body.querySelector(".whimsy-video-heard-text")?.textContent;

// The card froze once a video's speech passed 20,000 characters.
add_task(async function heard_keeps_going_in_a_long_video() {
  await whileListening(n => `summary ${n}`, async ({ say, asked }) => {
    const steps = 36; // 23,400 characters
    for (let i = 0; i < steps; i++) {
      await say(STRETCH);
    }
    is(asked.length, steps, "Every stretch is told, past the cap too");
    is(heardText(), `summary ${steps}`, "The card shows the latest");
    ok(asked[steps - 1].includes(`Earlier summary: summary ${steps - 1}`), "The last summary goes along");
    ok(asked.every(text => text.length < 1000), "Each request sends only the new speech");
  });
});

add_task(async function heard_keeps_speech_from_a_failed_step() {
  const answer = n => {
    if (n == 2) {
      throw new Error("No connection");
    }
    return n == 3 ? "" : `summary ${n}`;
  };
  await whileListening(answer, async ({ say, asked }) => {
    await say(STRETCH);
    await say(`the budget ${STRETCH}`);
    is(asked.length, 2, "The second request failed");
    await say("a short remark");
    is(asked.length, 2, "A failure waits for the next stretch, not the next caption");
    await say(`the schedule ${STRETCH}`);
    is(asked.length, 3, "The next stretch asks again");
    ok(asked[2].includes("the budget"), "with the failed step's speech");
    is(heardText(), "summary 1", "An empty answer leaves the card alone");
    await say(`the closing ${STRETCH}`);
    for (const part of ["the budget", "a short remark", "the schedule", "the closing"]) {
      ok(asked[3].includes(part), `Speech no summary covers is still sent: ${part}`);
    }
    is(heardText(), "summary 4", "The card catches up");
  });
});

add_task(async function plan_text_only_video_note() {
  await freshChatStore();
  stubProvider();
  await SpecialPowers.pushPrefEnv({ set: [["whimsy.ai.order", "claude"]] });
  const usesPlan = WhimsyAIProviders._usesPlan;
  WhimsyAIProviders._usesPlan = id => id == "claude";
  const { tab, browser } = await openVideo();
  await pressSummarize(browser);
  await summaryAnswered();
  ok(!hasImage(providerCalls[0]), "No frames for a text-only model");
  await TestUtils.waitForCondition(
    () => chatPanel().body.querySelector(".whimsy-chat-note[data-kind='video-source'] span")?.textContent.includes("can’t look at frames"),
    "The note says it can't see frames"
  );
  WhimsyAIProviders._usesPlan = usesPlan;
  await closeChat();
  await closeVideoTab(tab);
  await SpecialPowers.popPrefEnv();
});

add_task(async function timestamp_seeks_right_tab() {
  await freshChatStore();
  stubProvider("Night trains came back.\n\nChapters\n- 0:00 Why they vanished\n- 0:02 Nightjet");
  const { tab, browser } = await openVideo();
  await pressSummarize(browser);
  await summaryAnswered();
  const threadId = chatPanel().thread.id;
  await SpecialPowers.spawn(browser, [], () => {
    const video = content.document.getElementById("video");
    content.document.body.dataset.seeks = "0";
    video.addEventListener("seeked", () => (content.document.body.dataset.seeks = String(Number(content.document.body.dataset.seeks) + 1)));
  });
  const other = ownVideoTab(await BrowserTestUtils.openNewForegroundTab(gBrowser, "https://example.com/"));
  // From another tab, the conversation list shows the summary again.
  await WhimsyChatPanel.forWindow(window).open({ threadId });
  const pill = await TestUtils.waitForCondition(() => chatPanel().body.querySelector(".whimsy-chat-time[data-seconds='0']"), "Times are pills");
  EventUtils.synthesizeMouseAtCenter(pill, {});
  await TestUtils.waitForCondition(() => gBrowser.selectedTab == tab, "The summary's tab comes back first");
  await TestUtils.waitForCondition(async () => Number(await SpecialPowers.spawn(browser, [], () => content.document.body.dataset.seeks)) > 0, "and its video seeks");
  await closeVideoTab(other);
  await closeChat();
  await closeVideoTab(tab);
});

add_task(async function live_relative_times() {
  const { WhimsyVideoSummary: S } = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsyVideoSummary.sys.mjs");
  const text = S.describe({ title: "Spain v England", live: true, currentTime: 1200, cues: [{ start: 120, text: "Spain score" }, { start: 1080, text: "Russo hits the post" }] }, "captions");
  ok(text.includes("18 min ago Spain score"), "Live times count back from now");
  ok(text.includes("2 min ago Russo hits the post"), "for every moment");
});

add_task(async function transcript_and_key_quotes_chips() {
  await freshChatStore();
  stubProvider();
  const { tab, browser } = await openVideo();
  await pressSummarize(browser);
  await summaryAnswered();
  const body = chatPanel().body;
  const transcript = await TestUtils.waitForCondition(() => body.querySelector(".whimsy-video-chip[data-chip='transcript']"), "Transcript is a chip under the summary");
  const quotes = body.querySelector(".whimsy-video-chip[data-chip='quotes']");
  ok(quotes, "and so is Key quotes");
  await TestUtils.waitForCondition(() => transcript.textContent == "Transcript" && quotes.textContent == "Key quotes", "The chips are labelled");
  ok(!body.querySelector(".whimsy-video-chip[data-chip='update']"), "No Update for a video that isn't live");
  ok(!body.querySelector(".whimsy-chat-actions [data-action='video-transcript']"), "No second Transcript among the answer's icons");
  // The chips sit between the summary and the note that says where it came from.
  const card = transcript.closest(".whimsy-chat-msg");
  is(card.previousElementSibling?.dataset.role, "ai", "The chips follow the summary");
  is(card.nextElementSibling?.dataset.kind, "video-source", "and come before the source note");

  EventUtils.synthesizeMouseAtCenter(transcript, {});
  await TestUtils.waitForCondition(() => body.querySelectorAll(".whimsy-video-transcript > li").length >= 3, "The transcript lists the captions");
  EventUtils.synthesizeMouseAtCenter(transcript, {});
  // eslint-disable-next-line mozilla/no-arbitrary-setTimeout
  await new Promise(r => setTimeout(r, 200));
  is(body.querySelectorAll(".whimsy-video-transcript").length, 1, "A second press goes back to the same transcript");

  EventUtils.synthesizeMouseAtCenter(quotes, {});
  await TestUtils.waitForCondition(() => providerCalls.length == 2, "Key quotes asks the model");
  ok(sentText(providerCalls[1]).includes("most telling quotes"), "for quotes from the transcript");
  ok(JSON.stringify(providerCalls[1].request).includes("Night trains nearly vanished"), "with the transcript in its context");
  await TestUtils.waitForCondition(() => [...body.querySelectorAll(".whimsy-chat-msg[data-role='user']")].some(m => m.textContent.includes("Key quotes from this video")), "The question shows as yours");
  await TestUtils.waitForCondition(() => body.querySelectorAll(".whimsy-chat-msg[data-role='ai']:not([busy])").length == 2, "and the quotes stream in");
  await closeChat();
  await closeVideoTab(tab);
});

add_task(async function live_stream_update_chip() {
  await freshChatStore();
  stubProvider("Spain lead.\n\nChapters\n- 0:00 Spain score");
  const { tab, browser } = await openVideo("?drawn");
  // Like a live stream: no end (the actor's own test, as Xrays hide a page's duration).
  await SpecialPowers.spawn(browser, [], () => {
    const actor = content.windowGlobalChild.getExistingActor("WhimsyVideoSpeed");
    actor.isLive = el => el.id == "video";
  });
  await hoverVideo(browser);
  const state = await shownLiveControl(browser);
  ok(!state.shown, "but no speed plate: a live stream can't run ahead");
  ok(state.summ.shown, "Summarize shows on a live stream");
  await clickPoint(browser, state.summ);
  await summaryAnswered();
  ok(sentText(providerCalls[0]).includes("live stream"), "The model hears it's live");
  const body = chatPanel().body;
  const update = await TestUtils.waitForCondition(() => body.querySelector(".whimsy-video-chip[data-chip='update']"), "Live: an Update chip");
  ok(!body.querySelector(".whimsy-video-chip[data-chip='transcript']"), "and no Transcript for a stream");
  const live = body.querySelector(".whimsy-video-live");
  ok(live && live.compareDocumentPosition(body.querySelector(".whimsy-chat-msg[data-role='ai']")) & Node.DOCUMENT_POSITION_FOLLOWING, "A LIVE line sits above the summary");
  await TestUtils.waitForCondition(() => live.textContent.includes("you’ve watched"), "and says it covers what you watched");
  await TestUtils.waitForCondition(() => update.textContent == "Update", "Update is labelled");

  await SpecialPowers.spawn(browser, [], () => {
    content.document.getElementById("drawn").textContent = "Russo hits the post.";
  });
  // Update waits out a stream still open on the thread, which can outlast the
  // answer's busy mark on a loaded machine.
  await TestUtils.waitForCondition(() => !update.disabled && !chatPanel().streams?.has(chatPanel().thread.id), "The summary's stream has closed");
  EventUtils.synthesizeMouseAtCenter(update, {});
  await TestUtils.waitForCondition(() => providerCalls.length == 2, "Update asks again");
  const sent = sentText(providerCalls[1]);
  ok(sent.includes("since your last summary"), "for what's happened since");
  ok(sent.includes("Russo hits the post"), "with what was captioned since");
  await TestUtils.waitForCondition(() => [...body.querySelectorAll(".whimsy-chat-msg[data-role='user']")].some(m => m.textContent.includes("happened since")), "The question shows as yours");
  await TestUtils.waitForCondition(() => body.querySelectorAll(".whimsy-chat-msg[data-role='ai']:not([busy])").length == 2, "and the update streams in");
  await closeChat();
  await closeVideoTab(tab);
});

// A thread Summarize doesn't own (or doesn't exist) can never rewind.
add_task(async function live_ago_pill_needs_a_video_thread() {
  const { WhimsyVideoSummary: S } = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsyVideoSummary.sys.mjs");
  ok(!S.canRewind({ id: "not-a-video-thread" }), "No record, no rewind");
  ok(!S.canRewind(null), "Not even for a null thread");
  is(await S.seekAgo(window, { id: "not-a-video-thread" }, 1), false, "and seekAgo refuses");
});

// fu-media: a live chapter pill reads "N min ago" (not a fixed clock), and
// only seeks while the stream can actually rewind there. The test fixture
// is under a second long, so it's never seekable (whimsy.video-speed's own
// > 1s guard) — exactly the case where the pill must stay inert.
add_task(async function live_chapter_pill_reads_ago_and_cant_seek_when_not_seekable() {
  await freshChatStore();
  stubProvider("Spain lead.\n\nChapters\n- 18 min ago Spain score");
  const { tab, browser } = await openVideo("?drawn");
  await SpecialPowers.spawn(browser, [], () => {
    const actor = content.windowGlobalChild.getExistingActor("WhimsyVideoSpeed");
    actor.isLive = el => el.id == "video";
    const video = content.document.getElementById("video");
    content.document.body.dataset.seeks = "0";
    video.addEventListener("seeked", () => (content.document.body.dataset.seeks = String(Number(content.document.body.dataset.seeks) + 1)));
  });
  await hoverVideo(browser);
  const state = await shownLiveControl(browser);
  await clickPoint(browser, state.summ);
  await summaryAnswered();
  const threadId = chatPanel().thread.id;
  const { WhimsyVideoSummary: S } = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsyVideoSummary.sys.mjs");
  ok(!S.canRewind({ id: threadId }), "This fixture is under a second: nowhere to rewind to");
  const pill = await TestUtils.waitForCondition(() => chatPanel().body.querySelector(".whimsy-chat-time[data-minutes-ago='18']"), "A relative-time pill, not m:ss");
  is(pill.textContent, "18 min ago", "It reads how long ago, not a clock time");
  ok(pill.disabled, "and it's inert: nothing to seek through");
  EventUtils.synthesizeMouseAtCenter(pill, {});
  // eslint-disable-next-line mozilla/no-arbitrary-setTimeout
  await new Promise(r => setTimeout(r, 200));
  is(await SpecialPowers.spawn(browser, [], () => content.document.body.dataset.seeks), "0", "A disabled pill never seeks");
  await closeChat();
  await closeVideoTab(tab);
});

// Chat keeps an earlier summary drawn until a new thread renders over it:
// that answer never counts as the new summary being in.
add_task(async function an_earlier_summary_never_counts_as_the_new_one() {
  await freshChatStore();
  stubProvider();
  const { tab, browser } = await openVideo();
  await pressSummarize(browser);
  await summaryAnswered();
  const oldId = chatPanel().thread.id;
  await closeChat();
  // Forget it as a summary, then show it again: answered, with its note.
  WhimsyVideoSummary._resetForTesting();
  await chatPanel().open({ threadId: oldId });
  ok(chatPanel().body.querySelector(".whimsy-chat-msg[data-role='ai']:not([busy])"), "The earlier summary is drawn");
  let answered = false;
  const waiting = summaryAnswered().then(() => (answered = true));
  await TestUtils.waitForCondition(() => chatPanel().ready, "Chat shows the earlier summary");
  ok(!answered, "The earlier summary isn't the new one");

  stubProvider();
  const actor = browser.browsingContext.currentWindowGlobal.getActor("WhimsyVideoSpeed");
  const videoId = await actor.sendQuery("WhimsyVideoSpeed:MainVideo");
  await WhimsyVideoSummary.summarize(window, tab, { actor, videoId });
  await waiting;
  is(providerCalls.length, 1, "The new summary was asked for");
  isnot(chatPanel().thread.id, oldId, "and chat shows it");
  await closeChat();
  await closeVideoTab(tab);
});

add_task(async function drawn_subtitles_collected_while_playing() {
  const { tab, browser } = await openVideo("?drawn");
  const lines = await SpecialPowers.spawn(browser, [], async () => {
    const doc = content.document;
    const video = doc.getElementById("video");
    const actor = content.windowGlobalChild.getExistingActor("WhimsyVideoSpeed");
    actor.drawnLimits = { every: 50, cues: 3, chars: 60000 };
    await video.play();
    const said = ["Vienna on time.", "This is the couchette.", "Breakfast card.", "Lights out at eleven."];
    for (const text of said) {
      doc.getElementById("drawn").textContent = text;
      await ContentTaskUtils.waitForCondition(() => actor.drawnCues?.get(video)?.at(-1)?.text == text, `Collected: ${text}`);
    }
    video.pause();
    return actor.drawnSoFar(video).map(c => c.text);
  });
  ok(lines.includes("This is the couchette.") && lines.includes("Lights out at eleven."), "Lines drawn while it played are kept");
  ok(!lines.includes("Vienna on time."), "only the latest, within the bound");
  is(lines.length, 3, "The bound holds");
  await closeVideoTab(tab);

  // A private window never collects.
  const privateWin = await BrowserTestUtils.openNewBrowserWindow({ private: true });
  registerCleanupFunction(async () => {
    if (!privateWin.closed) {
      await BrowserTestUtils.closeWindow(privateWin);
    }
  });
  const { tab: ptab } = await openVideo("?drawn", "#video", privateWin);
  const collected = await SpecialPowers.spawn(ptab.linkedBrowser, [], async () => {
    const video = content.document.getElementById("video");
    const actor = content.windowGlobalChild.getExistingActor("WhimsyVideoSpeed");
    if (actor) {
      actor.drawnLimits = { every: 50, cues: 3, chars: 60000 };
    }
    await video.play();
    // eslint-disable-next-line mozilla/no-arbitrary-setTimeout
    await new Promise(r => content.setTimeout(r, 500));
    video.pause();
    return !!actor?.drawnCues?.has(video);
  });
  ok(!collected, "Nothing is collected in a private window");
  await closeVideoTab(ptab);
  await BrowserTestUtils.closeWindow(privateWin);
});
