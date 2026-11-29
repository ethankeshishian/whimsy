/* Any copyright is dedicated to the Public Domain.
   https://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

// W23 chat-shell, part 2: the conversation list, the private wall, and the
// Tasks strip (part 1 is browser_whimsy_screens_w23_chat-shell.js).
// WHIMSY_SHOTS=<dir> writes w23-chat-shell-*.png.

Services.scriptloader.loadSubScript(getRootDirectory(gTestPath) + "head_chat_shell.js", this);

add_task(async function shots_list_and_threads() {
  const now = Date.now();
  const mine = await answeredThread();
  await WhimsyAIStore.createThread({ kind: "routine", title: "Daily brief", detail: "Weekdays 8:00 · 3 new today", updated: now - 3600000 });
  await WhimsyAIStore.createThread({ kind: "watch", title: "Fjell desk price watch", detail: "Dropped to $649", updated: now - 86400000 });
  await WhimsyAIStore.createThread({ kind: "tab", tabKey: "t-tokyo", title: "How Tokyo trains run on time", firstAsk: "Summarize this video", url: "https://www.youtube.com/watch", updated: now - 86400000 - 1000 });
  const q4 = await WhimsyAIStore.createThread({ kind: "tab", tabKey: "t-q4", title: "Q4 plan cost check", firstAsk: "Does this back up the plan?", url: "https://docs.google.com/", updated: now - 4 * 86400000 });
  await WhimsyAIStore.append(q4.id, { role: "ai", text: "Structured parking adds about $30k per unit in this plan." });
  await WhimsyAIStore.updateThread(q4.id, { updated: now - 4 * 86400000 });
  const closed = await WhimsyAIStore.createThread({
    kind: "tab", tabKey: "t-desk", title: "Desk app v3 review", url: "https://example.org/", firstAsk: "Is the spacing on the pricing cards consistent?",
    closedTab: { url: "https://example.org/", title: "Desk app v3", at: now - 3600000 }, updated: now - 8 * 86400000,
  });
  await WhimsyAIStore.append(closed.id, { role: "user", text: "Is the spacing on the pricing cards consistent?" });
  await WhimsyAIStore.append(closed.id, { role: "ai", text: "Not quite: the middle card has 24px padding, the others 20px." });
  await WhimsyAIStore.updateThread(closed.id, { updated: now - 8 * 86400000 });

  await whimsyBothSchemes(NAME("chat-8.1"), async () => {
    await openChat({ threadId: mine.id });
    EventUtils.synthesizeMouseAtCenter(part("#whimsy-chat-list-button"), {});
    await settle();
    return closeChat;
  });
  for (const dark of [false, true]) {
    await whimsySetScheme(dark);
    await openChat({ threadId: mine.id });
    EventUtils.synthesizeMouseAtCenter(part("#whimsy-chat-list-button"), {});
    await whimsyShotMid(`${NAME("chat-8.2")}-${dark ? "dark" : "light"}`, () => part(".whimsy-chat-list").getAnimations()[0], 100);
    await settle();
    await closeChat();
    await SpecialPowers.popPrefEnv();
  }
  await whimsyBothSchemes(NAME("chat-8.2"), async () => {
    await openChat({ threadId: mine.id });
    EventUtils.synthesizeMouseAtCenter(part("#whimsy-chat-list-button"), {});
    await settle();
    EventUtils.sendString("parking");
    await TestUtils.waitForCondition(() => el().querySelectorAll(".whimsy-chat-conv mark").length, "Matches show");
    await document.l10n.translateFragment(el());
    return closeChat;
  });
  await whimsyBothSchemes(NAME("chat-8.4"), async () => {
    await openChat({ threadId: closed.id });
    return closeChat;
  });
});

add_task(async function shots_private_wall() {
  const priv = WhimsyPrivate.openPrivateTab(window, { url: ARTICLE, force: true });
  await BrowserTestUtils.browserLoaded(priv.linkedBrowser, false, ARTICLE);
  await whimsyBothSchemes(NAME("chat-11.1"), async () => {
    await openChat();
    await TestUtils.waitForCondition(() => el().hasAttribute("private"), "The wall shows");
    await document.l10n.translateFragment(el());
    return closeChat;
  });
  BrowserTestUtils.removeTab(priv);
});

add_task(async function shots_tasks_strip() {
  let tasks = [
    { id: "a", title: "Lisbon hotels", detail: "Reading reviews · step 3 of 4 · Travel" },
    { id: "b", title: "Expense report", detail: "Needs you: confirm the total", waiting: true },
  ];
  const off = WhimsyChat.registerTaskSource({ id: "shots", list: () => tasks, show() {}, stop() {} });
  await whimsyBothSchemes(NAME("fu-agent-chat-dec-13"), async () => {
    await openChat();
    chat().newChat();
    await TestUtils.waitForCondition(() => chat().ready, "A new chat");
    await TestUtils.waitForCondition(() => part(".whimsy-chat-tasks[collapsed]"), "Two tasks fold to one line");
    await document.l10n.translateFragment(el());
    return closeChat;
  });
  await whimsyBothSchemes(NAME("fu-agent-chat-dec-13-expanded"), async () => {
    await openChat();
    EventUtils.synthesizeMouseAtCenter(part("[data-action='expand']"), {});
    await TestUtils.waitForCondition(() => !part(".whimsy-chat-tasks[collapsed]"), "Expanded");
    await document.l10n.translateFragment(el());
    return closeChat;
  });
  tasks = [tasks[0]];
  WhimsyChat.tasksChanged();
  await whimsyBothSchemes(NAME("fu-agent-chat-dec-13-one"), async () => {
    await openChat();
    await document.l10n.translateFragment(el());
    return closeChat;
  });
  off();
});
