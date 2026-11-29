/* Any copyright is dedicated to the Public Domain.
   https://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

// W23 chat-shell: shots of the chat panel for side-by-side checks against
// 03-chat (chat-1.x, 8.x, 9.3, 11.1), fu-chat (1.1, 9.2, 9.4, 11.2), and
// fu-agent chat-dec-13. WHIMSY_SHOTS=<dir> writes w23-chat-shell-*.png.

Services.scriptloader.loadSubScript(getRootDirectory(gTestPath) + "head_chat_shell.js", this);

add_task(async function shots_open_close() {
  await whimsyBothSchemes(NAME("chat-1.1"), async () => closeChat());
  await whimsyBothSchemes(NAME("chat-1.3"), async () => {
    await openChat();
    const box = part(".whimsy-chat-composer");
    info(`Composer ${box.getBoundingClientRect().height}px; ` + [...box.querySelectorAll("*")].map(e => `${e.className}:${Math.round(e.getBoundingClientRect().height)}`).join(", "));
    return closeChat;
  });
  for (const dark of [false, true]) {
    await whimsySetScheme(dark);
    EventUtils.synthesizeKey("e", { accelKey: true });
    await whimsyShotMid(`${NAME("chat-1.2")}-${dark ? "dark" : "light"}`, allOf(el()), 120);
    await settle();
    await closeChat();
    await SpecialPowers.popPrefEnv();
  }
});

add_task(async function shots_answer_and_hide_button() {
  const thread = await answeredThread();
  await whimsyBothSchemes(NAME("fu-chat-1.1"), async () => {
    await openChat({ threadId: thread.id });
    const hide = part("#whimsy-chat-hide-button");
    InspectorUtils.addPseudoClassLock(hide, ":hover");
    return async () => {
      InspectorUtils.removePseudoClassLock(hide, ":hover");
      await closeChat();
    };
  });
  await whimsyBothSchemes(NAME("fu-chat-9.2"), async () => {
    Services.prefs.setStringPref("whimsy.chat.side", "left");
    await openChat({ threadId: thread.id });
    return async () => {
      await closeChat();
      Services.prefs.clearUserPref("whimsy.chat.side");
    };
  });
  await whimsyBothSchemes(NAME("fu-chat-9.4"), async () => {
    await openChat({ threadId: thread.id });
    const splitter = part(".whimsy-chat-splitter");
    splitter.setAttribute("resizing", "true");
    return async () => {
      splitter.removeAttribute("resizing");
      await closeChat();
    };
  });
  for (const dark of [false, true]) {
    await whimsySetScheme(dark);
    await openChat({ threadId: thread.id });
    const splitter = part(".whimsy-chat-splitter");
    InspectorUtils.addPseudoClassLock(splitter, ":hover");
    await whimsyShotMid(`${NAME("fu-chat-9.4")}-${dark ? "dark" : "light"}`, () => splitter.getAnimations({ subtree: true })[0], 300);
    InspectorUtils.removePseudoClassLock(splitter, ":hover");
    await closeChat();
    await SpecialPowers.popPrefEnv();
  }
  await WhimsyAIStore.deleteThread(thread.id);
});

add_task(async function shots_ai_off_toast() {
  await whimsyBothSchemes(NAME("fu-chat-11.2"), async () => {
    Services.prefs.setBoolPref("whimsy.ai.enabled", false);
    Services.prefs.clearUserPref("whimsy.chat.ai-off-toast-seen");
    EventUtils.synthesizeKey("e", { accelKey: true });
    await TestUtils.waitForCondition(
      () => gZenUIManager.toasts.getToasts().find(t => t.element.getAttribute("whimsy-chat-ai-off")),
      "The AI-off toast shows"
    );
    const toast = gZenUIManager.toasts.getToasts().find(t => t.element.getAttribute("whimsy-chat-ai-off"));
    await toast.shown;
    await document.l10n.translateFragment(toast.element);
    return async () => {
      toast.close();
      Services.prefs.setBoolPref("whimsy.ai.enabled", true);
    };
  });
});

add_task(async function shots_narrow_overlay() {
  const thread = await answeredThread();
  const { outerWidth, outerHeight } = window;
  window.resizeTo(720, 560);
  await TestUtils.waitForCondition(() => window.innerWidth <= 720, "Tiny window");
  await whimsyBothSchemes(NAME("chat-9.3"), async () => {
    await openChat({ threadId: thread.id });
    ok(el().hasAttribute("overlay"), "Chat floats over the page");
    return closeChat;
  });
  window.resizeTo(outerWidth, outerHeight);
  await TestUtils.waitForCondition(() => window.innerWidth >= 1200, "Back to size");
  await WhimsyAIStore.deleteThread(thread.id);
});
