/* Any copyright is dedicated to the Public Domain.
   https://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

// W32 Elaris E4: in Settings → Keyboard Shortcuts (about:keyboard), a key
// another action has moves to the action you give it, at once, with no
// dialog. The row that took it says where from, the row that lost it says
// where it went, and Whimsy's Undo toast puts both back. A key that can't
// change (Paste here; Hide Whimsy in the mockup) keeps the row recording and
// says why. Restore on a row whose default is taken is the same move.

const { WhimsyCommands } = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsyCommands.sys.mjs");
const { WhimsyUndo } = ChromeUtils.importESModule("resource:///modules/whimsy/WhimsyUndo.sys.mjs");
const { CustomKeys } = ChromeUtils.importESModule("moz-src:///browser/components/customkeys/CustomKeys.sys.mjs");
const { PromptTestUtils } = ChromeUtils.importESModule("resource://testing-common/PromptTestUtils.sys.mjs");

const MODIFIERS = "accel,alt,shift";
const EVENT = { accelKey: true, altKey: true, shiftKey: true };
const A_ID = "whimsy-test-move-a";
const B_ID = "whimsy-test-move-b";

let LETTERS;

// Letters no key in any open window holds with ⌘⌥⇧.
function freeLetters(count) {
  const windows = [...Services.wm.getEnumerator("navigator:browser")];
  const free = [];
  for (const letter of "QWERTYUIOPASDFGHJKLZXCVBNM") {
    const binding = { key: letter, modifiers: MODIFIERS };
    if (windows.every(w => !WhimsyCommands.findConflict(w.document, binding))) {
      free.push(letter);
    }
    if (free.length == count) {
      break;
    }
  }
  Assert.equal(free.length, count, `Found ${count} free ⌘⌥⇧ letters: ${free.join(", ")}`);
  return free;
}

function addTestKey(id, key) {
  const command = document.createXULElement("command");
  command.id = `${id}-command`;
  document.getElementById("mainCommandSet").append(command);
  const keyset = document.createXULElement("keyset");
  keyset.id = `${id}-keyset`;
  const keyEl = document.createXULElement("key");
  keyEl.id = id;
  keyEl.setAttribute("key", key);
  keyEl.setAttribute("modifiers", MODIFIERS);
  keyEl.setAttribute("command", command.id);
  keyset.append(keyEl);
  document.getElementById("mainKeyset").parentElement.append(keyset);
  registerCleanupFunction(() => {
    keyset.remove();
    command.remove();
  });
}

async function waitForTable(browser) {
  await SpecialPowers.spawn(browser, [], async () => {
    if (!content.document.getElementById("table").firstElementChild) {
      await ContentTaskUtils.waitForEvent(content, "CustomKeysUpdate", false, null, true);
    }
  });
}

// Opens the row's card and starts recording a key for it.
async function startRecording(browser, id) {
  await SpecialPowers.spawn(browser, [id], async keyId => {
    const row = content.document.querySelector(`.key[data-id="${keyId}"]`);
    const card = row.closest(".category").wrappedJSObject;
    card.expanded = true;
    await card.updateComplete;
    const input = row.querySelector(".newKey").wrappedJSObject;
    const focused = ContentTaskUtils.waitForEvent(input, "focus");
    row.querySelector(".change").click();
    await focused;
    content.changeFocused = ContentTaskUtils.waitForEvent(row.querySelector(".change"), "focus");
  });
}

// What the page shows for a row.
function rowState(browser, id) {
  return SpecialPowers.spawn(browser, [id], keyId => {
    const row = content.document.querySelector(`.key[data-id="${keyId}"]`);
    const note = row.querySelector(".whimsy-key-note");
    return {
      label: row.dataset.label,
      shortcut: row.querySelector(".currentShortcut").wrappedJSObject.value,
      customized: row.classList.contains("customized"),
      assigned: row.classList.contains("assigned"),
      editing: row.classList.contains("editing"),
      invalid: row.querySelector(".newKey").hasAttribute("invalid"),
      note: note && {
        id: note.getAttribute("data-l10n-id"),
        args: JSON.parse(note.getAttribute("data-l10n-args") || "null"),
        error: note.classList.contains("error"),
      },
    };
  });
}

function undoButton() {
  return document.querySelector(".zen-toast #whimsy-undo-toast-button");
}

function countPrompts() {
  const seen = { count: 0 };
  const observe = () => seen.count++;
  Services.obs.addObserver(observe, "common-dialog-loaded");
  seen.stop = () => Services.obs.removeObserver(observe, "common-dialog-loaded");
  return seen;
}

add_setup(async function () {
  LETTERS = freeLetters(3);
  addTestKey(A_ID, LETTERS[0]);
  addTestKey(B_ID, LETTERS[1]);
  registerCleanupFunction(() => {
    CustomKeys.resetAll();
    closeToasts();
  });
});

add_task(async function test_a_taken_key_moves_at_once_and_undo_puts_both_back() {
  closeToasts();
  const a = document.getElementById(A_ID);
  const b = document.getElementById(B_ID);
  await BrowserTestUtils.withNewTab("about:keyboard", async browser => {
    await waitForTable(browser);
    const before = { a: await rowState(browser, A_ID), b: await rowState(browser, B_ID) };
    await startRecording(browser, A_ID);

    const prompts = countPrompts();
    EventUtils.synthesizeKey(LETTERS[1], EVENT, window);
    await SpecialPowers.spawn(browser, [], async () => {
      await content.changeFocused;
    });
    prompts.stop();
    is(prompts.count, 0, "No dialog asks first");

    const took = await rowState(browser, A_ID);
    const lost = await rowState(browser, B_ID);
    is(took.shortcut, before.b.shortcut, "The row takes the key at once");
    ok(took.customized, "...as a change you made");
    Assert.deepEqual(
      took.note,
      { id: "whimsy-customkeys-moved-from", args: { action: before.b.label }, error: false },
      "It says which action the key came from"
    );
    ok(!lost.assigned, "The other action has no shortcut");
    is(lost.shortcut, "", "...its field is empty (Add shortcut)");
    Assert.deepEqual(
      lost.note,
      {
        id: "whimsy-customkeys-moved-to",
        args: { shortcut: before.b.shortcut, action: before.a.label },
        error: false,
      },
      "...and it says where the key went"
    );
    const moved = await SpecialPowers.spawn(browser, [], async () => {
      const note = content.document.querySelector(".whimsy-key-note");
      await content.document.l10n.translateFragment(note);
      return note.textContent;
    });
    ok(moved.startsWith("Moved from “"), `The note reads as drawn (${moved})`);

    is(a.getAttribute("key"), LETTERS[1], "The window's key has it");
    ok(!b.hasAttribute("key"), "The other key gave it up");
    is(b.getAttribute(WhimsyCommands.CONFLICT_ATTR), A_ID, "...and names the key that took it");

    // Undo is offered as Whimsy's toast.
    const button = await TestUtils.waitForCondition(undoButton, "The Undo toast shows");
    const label = button.closest(".zen-toast").querySelector("label");
    const l10n = document.l10n.getAttributes(label);
    is(l10n.id, "whimsy-customkeys-moved-to", "The toast says where the key went");
    Assert.deepEqual(l10n.args, { shortcut: before.b.shortcut, action: before.a.label }, "...naming both");
    is(WhimsyUndo.peek(window)?.type, "key-move", "Cmd+Z would undo it too");
    button.click();

    await SpecialPowers.spawn(browser, [], async () => {
      await ContentTaskUtils.waitForCondition(
        () => !content.document.querySelector(".whimsy-key-note"),
        "The notes go when Undo puts the keys back"
      );
    });
    is(a.getAttribute("key"), LETTERS[0], "Undo gives the first key its own shortcut back");
    is(b.getAttribute("key"), LETTERS[1], "...and the second its own");
    ok(!b.hasAttribute(WhimsyCommands.CONFLICT_ATTR), "...with no mark left");
    const undoneA = await rowState(browser, A_ID);
    const undoneB = await rowState(browser, B_ID);
    is(undoneA.shortcut, before.a.shortcut, "The page shows the first key as it was");
    ok(!undoneA.customized, "...not customized");
    is(undoneB.shortcut, before.b.shortcut, "...and the second as it was");
  });
});

add_task(async function test_notes_and_undo_last_until_another_change_or_leaving() {
  closeToasts();
  await BrowserTestUtils.withNewTab("about:keyboard", async browser => {
    await waitForTable(browser);
    await startRecording(browser, A_ID);
    EventUtils.synthesizeKey(LETTERS[1], EVENT, window);
    await SpecialPowers.spawn(browser, [], async () => {
      await content.changeFocused;
    });
    await TestUtils.waitForCondition(undoButton, "The Undo toast shows");

    // Another change: the notes and the Undo offer go.
    await startRecording(browser, B_ID);
    EventUtils.synthesizeKey(LETTERS[2], EVENT, window);
    await SpecialPowers.spawn(browser, [], async () => {
      await content.changeFocused;
    });
    ok(!(await rowState(browser, A_ID)).note, "Changing another shortcut clears the notes");
    await TestUtils.waitForCondition(() => !undoButton(), "...and the Undo toast");
    isnot(WhimsyUndo.peek(window)?.type, "key-move", "...and Cmd+Z no longer undoes the move");
    CustomKeys.resetAll();

    // A new move, then leaving the page.
    await SpecialPowers.spawn(browser, [], () => content.location.reload());
    await BrowserTestUtils.browserLoaded(browser);
    await waitForTable(browser);
    await startRecording(browser, A_ID);
    EventUtils.synthesizeKey(LETTERS[1], EVENT, window);
    await SpecialPowers.spawn(browser, [], async () => {
      await content.changeFocused;
    });
    await TestUtils.waitForCondition(undoButton, "A new move offers Undo");
  });
  await TestUtils.waitForCondition(() => !undoButton(), "Leaving the page ends the Undo offer");
  isnot(WhimsyUndo.peek(window)?.type, "key-move", "...for Cmd+Z too");
  is(document.getElementById(A_ID).getAttribute("key"), LETTERS[1], "The move itself stays");
  CustomKeys.resetAll();
  document.getElementById(B_ID).removeAttribute(WhimsyCommands.CONFLICT_ATTR);
});

add_task(async function test_a_key_that_cant_move_keeps_recording() {
  closeToasts();
  const paste = document.getElementById("key_paste");
  await BrowserTestUtils.withNewTab("about:keyboard", async browser => {
    await waitForTable(browser);
    const pasteLabel = (await rowState(browser, "key_paste")).label;
    await startRecording(browser, A_ID);
    const prompts = countPrompts();
    EventUtils.synthesizeKey("V", { accelKey: true }, window);
    const state = await TestUtils.waitForCondition(async () => {
      const s = await rowState(browser, A_ID);
      return s.note ? s : null;
    }, "The row says why the key can't be used");
    prompts.stop();
    is(prompts.count, 0, "No “Key cannot be used” dialog");
    ok(state.editing, "The row keeps recording");
    ok(state.invalid, "...with its field marked");
    is(state.note.id, "whimsy-customkeys-locked", "It says the key can't be changed");
    is(state.note.args.action, pasteLabel, "...naming the action that keeps it");
    ok(state.note.args.shortcut, `...and the key (${state.note.args.shortcut})`);
    ok(state.note.error, "...as an error");
    is(paste.getAttribute("key"), "V", "Paste keeps its key");
    is(document.getElementById(A_ID).getAttribute("key"), LETTERS[0], "Nothing else changed");
    ok(!undoButton(), "There's nothing to undo");

    // Pressing another key carries on as usual.
    EventUtils.synthesizeKey(LETTERS[2], EVENT, window);
    await SpecialPowers.spawn(browser, [], async () => {
      await content.changeFocused;
    });
    const after = await rowState(browser, A_ID);
    ok(!after.editing, "Another key finishes recording");
    ok(!after.note && !after.invalid, "...and the message goes");
    is(document.getElementById(A_ID).getAttribute("key"), LETTERS[2], "...with that key");
  });
  CustomKeys.resetAll();
});

add_task(async function test_restore_on_a_taken_default_is_the_same_move() {
  closeToasts();
  const a = document.getElementById(A_ID);
  const b = document.getElementById(B_ID);
  // A is moved off its default, and B is given that default.
  CustomKeys.changeKey(A_ID, { modifiers: MODIFIERS, key: LETTERS[2] });
  CustomKeys.changeKey(B_ID, { modifiers: MODIFIERS, key: LETTERS[0] });
  await BrowserTestUtils.withNewTab("about:keyboard", async browser => {
    await waitForTable(browser);
    const prompts = countPrompts();
    await SpecialPowers.spawn(browser, [A_ID], async id => {
      const row = content.document.querySelector(`.key[data-id="${id}"]`);
      const card = row.closest(".category").wrappedJSObject;
      card.expanded = true;
      await card.updateComplete;
      const updated = ContentTaskUtils.waitForEvent(content, "CustomKeysUpdate", false, null, true);
      row.querySelector(".reset").click();
      await updated;
    });
    prompts.stop();
    is(prompts.count, 0, "Restore doesn't ask either");
    is(a.getAttribute("key"), LETTERS[0], "Restore gives the key its default");
    ok(!b.hasAttribute("key"), "...taken from the other action");
    const took = await rowState(browser, A_ID);
    ok(!took.customized, "The restored row is back to its default");
    is(took.note?.id, "whimsy-customkeys-moved-from", "...and says where the key came from");
    is((await rowState(browser, B_ID)).note?.id, "whimsy-customkeys-moved-to", "The other row says where it went");
    const button = await TestUtils.waitForCondition(undoButton, "Undo is offered");
    button.click();
    await TestUtils.waitForCondition(() => b.getAttribute("key") == LETTERS[0], "Undo gives it back");
    is(a.getAttribute("key"), LETTERS[2], "...and the restored key is customized again");
  });
  CustomKeys.resetAll();
  b.removeAttribute(WhimsyCommands.CONFLICT_ATTR);
});

add_task(async function test_switch_off_asks_as_firefox_does() {
  closeToasts();
  await SpecialPowers.pushPrefEnv({ set: [["whimsy.feature.key-moves", false]] });
  await BrowserTestUtils.withNewTab("about:keyboard", async browser => {
    await waitForTable(browser);
    await startRecording(browser, A_ID);
    // Firefox's “Remove another shortcut?” dialog: Cancel.
    const asked = PromptTestUtils.handleNextPrompt(
      window,
      { modalType: Services.prompt.MODAL_TYPE_CONTENT },
      { buttonNumClick: 1 }
    );
    EventUtils.synthesizeKey(LETTERS[1], EVENT, window);
    await asked;
    ok(true, "With key moves off, Firefox's dialog asks first");
    await SpecialPowers.spawn(browser, [], async () => {
      await content.changeFocused;
    });
    is(document.getElementById(A_ID).getAttribute("key"), LETTERS[0], "Cancel changes nothing");
    is(document.getElementById(B_ID).getAttribute("key"), LETTERS[1], "...on either key");
    ok(!(await rowState(browser, A_ID)).note, "...and there's no note");
    ok(!undoButton(), "...or Undo toast");
  });
  await SpecialPowers.popPrefEnv();
});
