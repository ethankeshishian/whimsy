/* Any copyright is dedicated to the Public Domain.
   https://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

// Shared by the W23 chat-shell shot files (browser_whimsy_screens_w23_chat-shell*.js):
// the article tab, a test provider, a mockup-sized window, and the panel helpers.
// W33: split in two, since together the shots ran past the 45 s test limit
// on a loaded machine.

const { WhimsyChatPanel } = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsyChatPanel.sys.mjs");
const { WhimsyChat } = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsyChat.sys.mjs");
const { WhimsyAIProviders } = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsyAIProviders.sys.mjs");
const { WhimsyAIStore } = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsyAIStore.sys.mjs");
const { WhimsyAIContext } = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsyAIContext.sys.mjs");
const { WhimsyPrivate } = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsyPrivate.sys.mjs");

const ROOT = getRootDirectory(gTestPath).replace("chrome://mochitests/content", "https://example.com");
const ARTICLE = ROOT + "whimsy_chat_article.html";
const ANSWER =
  "Cities are dropping the rule that new buildings must include parking, and it mostly lowers housing costs.\n\n" +
  "• More than 60 cities have done it, starting with Buffalo in 2017.\n" +
  "• Builders there added 21% fewer spaces and used the land for homes and shops.\n" +
  "• A garage space can add $50,000 to a new apartment.\n\n" +
  "Street parking in Minneapolis stayed under 85% full afterwards, so the feared crowding didn’t show up.";

const chat = () => WhimsyChatPanel.forWindow(window);
const el = () => document.getElementById("whimsy-chat");
const part = sel => el().querySelector(sel);
const NAME = state => `w23-chat-shell-${state}`;

let article;

async function settle() {
  await TestUtils.waitForCondition(
    () => !el() || el().getAnimations({ subtree: true }).every(a => a.playState != "running" || a.effect?.getComputedTiming().iterations == Infinity),
    "The panel's motion has finished"
  );
}

async function openChat(opts) {
  await WhimsyChat.open(window, opts);
  await TestUtils.waitForCondition(() => chat().ready, "Chat is ready");
  await settle();
}

async function closeChat() {
  if (chat().isOpen) {
    chat().close({ reason: "key" });
    await settle();
  }
}

// Every running animation of the panel, held as one.
function allOf(root) {
  const list = () => root.getAnimations({ subtree: true }).filter(a => a.effect?.getComputedTiming().iterations != Infinity);
  return () => {
    const anims = list();
    if (!anims.length) {
      return null;
    }
    return {
      pause: () => anims.forEach(a => a.pause()),
      play: () => anims.forEach(a => a.play()),
      set currentTime(ms) {
        anims.forEach(a => (a.currentTime = ms));
      },
      get currentTime() {
        return anims[0].currentTime;
      },
    };
  };
}

async function answeredThread() {
  const tabKey = WhimsyAIContext.tabKey(article);
  const thread = await WhimsyAIStore.createThread({ kind: "tab", tabKey, title: article.label, url: ARTICLE, firstAsk: "Sum up this article" });
  await WhimsyAIStore.append(thread.id, { role: "user", text: "Sum up this article" });
  await WhimsyAIStore.append(thread.id, { role: "ai", text: ANSWER, provider: "claude" });
  return thread;
}

add_setup(async function () {
  await SpecialPowers.pushPrefEnv({ set: [["whimsy.ai.enabled", true], ["whimsy.feature.ai-hints", false]] });
  await WhimsyAIStore._resetForTesting(PathUtils.join(PathUtils.tempDir, "whimsy-chat-shots-" + Date.now()));
  WhimsyAIProviders.setTestProvider(async function* () {
    yield { type: "text", delta: ANSWER };
  });
  WhimsyAIProviders.setOrder(["claude"]);
  const { outerWidth, outerHeight } = window;
  window.resizeTo(1280, 800);
  await TestUtils.waitForCondition(() => window.innerWidth >= 1200, "Mockup-sized window");
  article = await BrowserTestUtils.openNewForegroundTab(gBrowser, ARTICLE);
  registerCleanupFunction(async () => {
    await closeChat();
    BrowserTestUtils.removeTab(article);
    WhimsyAIProviders.setTestProvider(null);
    for (const pref of ["whimsy.ai.order", "whimsy.chat.side", "whimsy.chat.width", "whimsy.chat.ai-off-toast-seen"]) {
      Services.prefs.clearUserPref(pref);
    }
    window.resizeTo(outerWidth, outerHeight);
    await WhimsyAIStore._resetForTesting(null);
  });
});
