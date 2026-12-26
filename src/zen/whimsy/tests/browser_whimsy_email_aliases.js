/* Any copyright is dedicated to the Public Domain.
   https://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

// Email aliases (whimsy.feature.email-aliases): a button in email fields
// opens a chrome menu with iCloud Hide My Email and Firefox Relay. iCloud's
// network calls are stubbed; no request leaves the test.

const { WhimsyEmailAliases } = ChromeUtils.importESModule(
  "resource:///modules/whimsy/WhimsyEmailAliases.sys.mjs"
);

const ROOT = getRootDirectory(gTestPath).replace("chrome://mochitests/content", "https://example.com");
const PAGE = ROOT + "whimsy_email_form.html";
const HOST_ID = "whimsy-email-aliases-host";

const requests = [];
const toasts = [];
let signIns = 0;
let signedIn = true;
let failGenerate = false;

const real = {
  request: WhimsyEmailAliases._request,
  cookie: WhimsyEmailAliases.hasICloudCookie,
  signIn: WhimsyEmailAliases.openICloudSignIn,
  toast: gZenUIManager.showToast,
};

add_setup(async function () {
  WhimsyEmailAliases.hasICloudCookie = () => signedIn;
  WhimsyEmailAliases.openICloudSignIn = () => signIns++;
  WhimsyEmailAliases._request = async (url, body) => {
    requests.push({ url, body: body ? JSON.parse(body) : null });
    if (url.includes("/validate")) {
      return {
        status: 200,
        json: {
          dsInfo: { dsid: "42" },
          webservices: { premiummailsettings: { url: "https://p99-maildomainws.icloud.com:443" } },
        },
      };
    }
    if (url.includes("/hme/generate")) {
      return failGenerate
        ? { status: 500, json: null }
        : { status: 200, json: { success: true, result: { hme: "quiet.fox@icloud.com" } } };
    }
    if (url.includes("/hme/reserve")) {
      return { status: 200, json: { success: true, result: {} } };
    }
    return { status: 404, json: null };
  };
  gZenUIManager.showToast = id => toasts.push(id);
  registerCleanupFunction(() => {
    WhimsyEmailAliases._request = real.request;
    WhimsyEmailAliases.hasICloudCookie = real.cookie;
    WhimsyEmailAliases.openICloudSignIn = real.signIn;
    gZenUIManager.showToast = real.toast;
    WhimsyEmailAliases.clearStatus();
  });
});

function reset() {
  requests.length = 0;
  toasts.length = 0;
  signIns = 0;
  failGenerate = false;
  WhimsyEmailAliases.clearStatus();
}

async function focusField(browser, id) {
  await SpecialPowers.spawn(browser, [id], fieldId => content.document.getElementById(fieldId).focus());
}

function hasButton(browser) {
  return SpecialPowers.spawn(browser, [HOST_ID], hostId => !!content.document.getElementById(hostId));
}

// Clicks the button (a trusted click from privileged code) and waits for
// the chrome menu with its iCloud row settled.
async function openMenu(browser) {
  await TestUtils.waitForCondition(() => hasButton(browser), "The alias button appeared");
  const popupShown = BrowserTestUtils.waitForEvent(document, "popupshown", false,
    e => e.target.id == "whimsy-email-aliases-popup");
  await BrowserTestUtils.synthesizeMouseAtCenter(`#${HOST_ID}`, {}, browser);
  const { target: popup } = await popupShown;
  const icloud = popup.querySelector("#whimsy-email-aliases-icloud");
  await TestUtils.waitForCondition(() => !icloud.disabled || icloud.dataset.action === "" &&
    icloud.getAttribute("data-l10n-id") != "whimsy-email-aliases-icloud-checking", "iCloud status settled");
  return { popup, icloud };
}

async function choose(popup, item) {
  const hidden = BrowserTestUtils.waitForPopupEvent(popup, "hidden");
  popup.activateItem(item);
  await hidden;
}

function fieldValue(browser, id) {
  return SpecialPowers.spawn(browser, [id], fieldId => content.document.getElementById(fieldId).value);
}

// Read after the focus handlers' next-turn reconciliation, without a delay
// that could hide an ordering bug.
function settledFocusState(browser) {
  return SpecialPowers.spawn(browser, [HOST_ID], async hostId => {
    await new Promise(resolve => content.setTimeout(resolve, 0));
    const doc = content.document;
    return {
      hasFocus: doc.hasFocus(),
      activeId: doc.activeElement?.id,
      bodyActive: doc.activeElement == doc.body,
      hasButton: !!doc.getElementById(hostId),
    };
  });
}

add_task(async function test_button_only_in_email_fields() {
  await BrowserTestUtils.withNewTab(PAGE, async browser => {
    await focusField(browser, "name");
    ok(!(await hasButton(browser)), "No button in a name field");
    await focusField(browser, "email");
    await TestUtils.waitForCondition(() => hasButton(browser), "Button in a type=email field");
    await focusField(browser, "password");
    await TestUtils.waitForCondition(async () => !(await hasButton(browser)), "Leaving the field hides it");
    await focusField(browser, "contact");
    await TestUtils.waitForCondition(() => hasButton(browser), "Button in a field named like email");
  });
});

add_task(async function test_button_follows_page_focus() {
  await BrowserTestUtils.withNewTab(PAGE, async browser => {
    await SimpleTest.promiseFocus(window);
    // Give the body a visible empty area below the form to click.
    await SpecialPowers.spawn(browser, [], () => {
      content.document.body.style.minHeight = "200px";
    });
    await focusField(browser, "email");
    await TestUtils.waitForCondition(() => hasButton(browser), "Focus shows the alias button");
    await SpecialPowers.spawn(browser, [], () => {
      content.document.getElementById("email").addEventListener("focusout", event => {
        content.document.body.dataset.aliasRelatedTarget = event.relatedTarget ? "element" : "null";
      }, { once: true });
    });
    await BrowserTestUtils.synthesizeMouseAtCenter("body", {}, browser);
    const body = await settledFocusState(browser);
    ok(body.hasFocus, "Clicking empty body space keeps the document focused");
    ok(body.bodyActive, "The field lost focus to the body (null relatedTarget)");
    is(await SpecialPowers.spawn(browser, [], () => content.document.body.dataset.aliasRelatedTarget),
      "null", "The regression click has a null relatedTarget");
    ok(!body.hasButton, "Clicking empty space hides the alias button");

    await focusField(browser, "email");
    await TestUtils.waitForCondition(() => hasButton(browser), "Refocusing shows it again");
    EventUtils.synthesizeKey("KEY_Tab", { shiftKey: true });
    await TestUtils.waitForCondition(async () =>
      (await settledFocusState(browser)).activeId == "name", "Tab moved to another input");
    ok(!(await hasButton(browser)), "Tabbing away hides the alias button");
    await focusField(browser, "email");
    await TestUtils.waitForCondition(() => hasButton(browser), "Refocusing after Tab shows it again");
  });
});

add_task(async function test_window_blur_and_refocus() {
  await BrowserTestUtils.withNewTab(PAGE, async browser => {
    await focusField(browser, "email");
    await TestUtils.waitForCondition(() => hasButton(browser), "The email field has its button");
    // Zen's window sync mirrors the new window's tab into this one.
    const tabsBefore = new Set(gBrowser.tabs);
    const otherWindow = await BrowserTestUtils.openNewBrowserWindow();
    try {
      await SimpleTest.promiseFocus(otherWindow);
      const blurred = await settledFocusState(browser);
      ok(!blurred.hasFocus, "The original document lost window focus");
      is(blurred.activeId, "email", "The field remains the document's active element");
      ok(blurred.hasButton, "Window blur keeps the button");
      await SimpleTest.promiseFocus(window);
      browser.focus();
      const restored = await settledFocusState(browser);
      ok(restored.hasFocus, "The page regained focus");
      is(restored.activeId, "email", "The email field is still active");
      ok(restored.hasButton, "Refocusing the window keeps the focused field's button");

      await SimpleTest.promiseFocus(otherWindow);
      await SpecialPowers.spawn(browser, [], () => content.document.activeElement.blur());
      const changed = await settledFocusState(browser);
      ok(!changed.hasFocus, "The page is still in the background");
      ok(changed.bodyActive, "Its field was blurred while the window was inactive");
      ok(changed.hasButton, "The button may remain while the document is unfocused");
      await SimpleTest.promiseFocus(window);
      browser.focus();
      await TestUtils.waitForCondition(async () => {
        const state = await settledFocusState(browser);
        return state.hasFocus && state.bodyActive && !state.hasButton;
      }, "Returning to a page with no focused field removes its stale button");
    } finally {
      await BrowserTestUtils.closeWindow(otherWindow);
      await SimpleTest.promiseFocus(window);
      for (const tab of gBrowser.tabs.filter(t => !tabsBefore.has(t))) {
        BrowserTestUtils.removeTab(tab);
      }
    }
  });
});

add_task(async function test_menu_dismissal_clears_focus_exception() {
  reset();
  await BrowserTestUtils.withNewTab(PAGE, async browser => {
    await focusField(browser, "email");
    const { popup } = await openMenu(browser);
    try {
      // Even an explicit field blur cannot remove a button whose own
      // menu is open. This distinguishes the menu state from hasFocus.
      await SpecialPowers.spawn(browser, [], () => content.document.getElementById("email").blur());
      ok((await settledFocusState(browser)).hasButton, "The open alias menu keeps its button");
    } finally {
      const hidden = BrowserTestUtils.waitForPopupEvent(popup, "hidden");
      popup.hidePopup();
      await hidden;
    }
    await SimpleTest.promiseFocus(window);
    browser.focus();
    await TestUtils.waitForCondition(async () => !(await hasButton(browser)),
      "Closing the menu releases its exception for the unfocused field");
    await focusField(browser, "email");
    await TestUtils.waitForCondition(() => hasButton(browser), "The field can show its button again");
    await focusField(browser, "name");
    await TestUtils.waitForCondition(async () => !(await hasButton(browser)),
      "The closed menu does not suppress subsequent page focus changes");
  });
});

add_task(async function test_icloud_signed_in_fills() {
  reset();
  signedIn = true;
  await BrowserTestUtils.withNewTab(PAGE, async browser => {
    await focusField(browser, "email");
    const { popup, icloud } = await openMenu(browser);
    is(icloud.getAttribute("data-l10n-id"), "whimsy-email-aliases-icloud", "Signed in: one-click Hide My Email");
    is((await settledFocusState(browser)).activeId, "email", "The button's mousedown did not blur the field");
    ok(await hasButton(browser), "The button survives while its alias menu is open");
    await choose(popup, icloud);
    await TestUtils.waitForCondition(async () => (await fieldValue(browser, "email")) == "quiet.fox@icloud.com",
      "The new address was filled in");
    is((await settledFocusState(browser)).activeId, "email", "Filling returns focus to the email field");
    ok(!(await hasButton(browser)), "The button is removed after filling");
    const reserve = requests.find(r => r.url.includes("/hme/reserve"));
    ok(reserve.url.startsWith("https://p99-maildomainws.icloud.com/v1/hme/reserve?"), "Uses the account's own service URL");
    ok(reserve.url.includes("dsid=42"), "Sends the account's dsid");
    is(reserve.body.hme, "quiet.fox@icloud.com", "Reserves the generated address");
    is(reserve.body.label, "example.com", "Labelled with the site (from the principal)");
    ok(toasts.includes("whimsy-email-aliases-toast-filled"), "A toast confirms it");
  });
});

add_task(async function test_icloud_signed_out_opens_sign_in() {
  reset();
  signedIn = false;
  await BrowserTestUtils.withNewTab(PAGE, async browser => {
    await focusField(browser, "email");
    const { popup, icloud } = await openMenu(browser);
    is(icloud.getAttribute("data-l10n-id"), "whimsy-email-aliases-icloud-sign-in", "Signed out: the row says so");
    is(requests.length, 0, "No request without an iCloud session");
    await choose(popup, icloud);
    is(signIns, 1, "Choosing it opens iCloud sign-in");
    is(await fieldValue(browser, "email"), "", "Nothing was filled");
  });
  signedIn = true;
});

add_task(async function test_icloud_failure_is_not_silent() {
  reset();
  failGenerate = true;
  await BrowserTestUtils.withNewTab(PAGE, async browser => {
    await focusField(browser, "email");
    const { popup, icloud } = await openMenu(browser);
    await choose(popup, icloud);
    await TestUtils.waitForCondition(() => toasts.includes("whimsy-email-aliases-toast-icloud-failed"),
      "A failure toast appears");
    is(await fieldValue(browser, "email"), "", "Nothing was filled");
  });
});

add_task(async function test_relay_row_follows_firefox_pref() {
  reset();
  await SpecialPowers.pushPrefEnv({ set: [["signon.firefoxRelay.feature", "disabled"]] });
  await BrowserTestUtils.withNewTab(PAGE, async browser => {
    await focusField(browser, "email");
    const { popup } = await openMenu(browser);
    ok(popup.querySelector("#whimsy-email-aliases-relay").hidden, "Relay is hidden when Firefox's Relay is off");
    const hidden = BrowserTestUtils.waitForPopupEvent(popup, "hidden");
    popup.hidePopup();
    await hidden;
  });
  await SpecialPowers.popPrefEnv();
});

add_task(async function test_switches_off() {
  for (const pref of ["whimsy.feature.email-aliases", "whimsy.email-aliases.button"]) {
    await SpecialPowers.pushPrefEnv({ set: [[pref, false]] });
    await BrowserTestUtils.withNewTab(PAGE, async browser => {
      await focusField(browser, "email");
      await TestUtils.waitForTick();
      ok(!(await hasButton(browser)), `No button with ${pref} off`);
    });
    await SpecialPowers.popPrefEnv();
  }
});

// fix7/tabs: the button is filled (white glyph on a solid blue, readable on
// any field) and steps left of another password manager's inline button
// instead of sitting under it, including one that arrives after focus.
add_task(async function test_filled_and_clear_of_password_managers() {
  await BrowserTestUtils.withNewTab(PAGE, async browser => {
    await focusField(browser, "email");
    await TestUtils.waitForCondition(() => hasButton(browser), "The alias button appeared");
    const plain = await SpecialPowers.spawn(browser, [HOST_ID], hostId => {
      const host = content.document.getElementById(hostId);
      const button = host.openOrClosedShadowRoot.querySelector("button");
      const style = content.getComputedStyle(button);
      const field = content.document.getElementById("email").getBoundingClientRect();
      return {
        background: style.backgroundColor,
        color: style.color,
        opacity: style.opacity,
        width: host.getBoundingClientRect().width,
        right: host.getBoundingClientRect().right,
        fieldRight: field.right,
      };
    });
    is(plain.background, "rgb(0, 100, 210)", "A solid fill, not an outline");
    is(plain.color, "rgb(255, 255, 255)", "with a white glyph");
    is(plain.opacity, "1", "at full strength");
    Assert.greaterOrEqual(plain.width, 24, "A 24px target");
    Assert.lessOrEqual(plain.fieldRight - plain.right, 8, "At the field's end when nothing else is there");

    // 1Password's inline button: a <com-1password-button> laid over the
    // field's end, added a moment after focus.
    const placed = await SpecialPowers.spawn(browser, [HOST_ID], async hostId => {
      const doc = content.document;
      const field = doc.getElementById("email").getBoundingClientRect();
      const other = doc.createElement("com-1password-button");
      Object.assign(other.style, {
        position: "absolute",
        display: "block",
        width: "24px",
        height: "24px",
        left: `${field.right + content.scrollX - 30}px`,
        top: `${field.top + content.scrollY + (field.height - 24) / 2}px`,
      });
      doc.body.append(other);
      const host = doc.getElementById(hostId);
      await ContentTaskUtils.waitForCondition(
        () => host.getBoundingClientRect().right <= other.getBoundingClientRect().left,
        "The alias button moved left of 1Password's"
      );
      const result = {
        gap: other.getBoundingClientRect().left - host.getBoundingClientRect().right,
        insideField: host.getBoundingClientRect().left >= field.left,
      };
      other.remove();
      return result;
    });
    Assert.greaterOrEqual(placed.gap, 0, "No overlap with the other manager's button");
    Assert.lessOrEqual(placed.gap, 10, "...but right beside it");
    ok(placed.insideField, "...and still inside the field");
  });
});

add_task(async function test_sits_beside_multiple_inline_buttons() {
  await BrowserTestUtils.withNewTab(PAGE, async browser => {
    await focusField(browser, "email");
    await TestUtils.waitForCondition(() => hasButton(browser), "The alias button appeared");

    // Add both an eye icon and a 1Password button to simulate a field with both
    const placed = await SpecialPowers.spawn(browser, [HOST_ID], async hostId => {
      const doc = content.document;
      const field = doc.getElementById("email").getBoundingClientRect();

      // Rightmost: 1Password button
      const op = doc.createElement("div");
      op.className = "com-1password-button";
      Object.assign(op.style, {
        position: "absolute",
        display: "block",
        width: "24px",
        height: "24px",
        left: `${field.right + content.scrollX - 30}px`,
        top: `${field.top + content.scrollY + (field.height - 24) / 2}px`,
      });
      doc.body.append(op);

      // To the left of 1Password: site's eye button
      const eye = doc.createElement("button");
      eye.type = "button";
      eye.className = "password-eye";
      eye.setAttribute("aria-label", "Show password");
      Object.assign(eye.style, {
        position: "absolute",
        display: "block",
        width: "24px",
        height: "24px",
        left: `${field.right + content.scrollX - 60}px`,
        top: `${field.top + content.scrollY + (field.height - 24) / 2}px`,
      });
      doc.body.append(eye);

      const host = doc.getElementById(hostId);
      await ContentTaskUtils.waitForCondition(
        () => host.getBoundingClientRect().right <= eye.getBoundingClientRect().left,
        "The alias button moved left of the eye button"
      );

      const hostRect = host.getBoundingClientRect();
      const eyeRect = eye.getBoundingClientRect();
      const opRect = op.getBoundingClientRect();

      const result = {
        gapToEye: eyeRect.left - hostRect.right,
        noOverlapEye: hostRect.right <= eyeRect.left,
        noOverlapOp: hostRect.right <= opRect.left,
        insideField: hostRect.left >= field.left,
      };

      op.remove();
      eye.remove();
      return result;
    });

    ok(placed.noOverlapEye, "Alias button does not overlap the eye button");
    ok(placed.noOverlapOp, "Alias button does not overlap 1Password");
    Assert.greaterOrEqual(placed.gapToEye, 0, "No overlap with eye icon");
    Assert.lessOrEqual(placed.gapToEye, 10, "Sits beside eye icon");
    ok(placed.insideField, "Still inside field");
  });
});

// W10-49: 1Password's real inline button is a custom element with no box of
// its own whose icon sits in a closed shadow root, and it (or a site's eye)
// can turn up or move well after focus. The alias button steps left of what
// is actually drawn, whenever it appears.
add_task(async function test_dynamic_placement_around_shadow_icons() {
  await BrowserTestUtils.withNewTab(PAGE, async browser => {
    await focusField(browser, "email");
    await TestUtils.waitForCondition(() => hasButton(browser), "The alias button appeared");
    const placed = await SpecialPowers.spawn(browser, [HOST_ID], async hostId => {
      const doc = content.document;
      const host = doc.getElementById(hostId);
      // Later than the old 3-second watch.
      await new Promise(r => content.setTimeout(r, 3500));
      const field = doc.getElementById("email").getBoundingClientRect();
      const op = doc.createElement("com-1password-button");
      op.style.display = "contents";
      const root = op.attachShadow({ mode: "closed" });
      const icon = doc.createElement("div");
      Object.assign(icon.style, {
        position: "absolute",
        width: "24px",
        height: "24px",
        left: `${field.right + content.scrollX - 30}px`,
        top: `${field.top + content.scrollY + (field.height - 24) / 2}px`,
        background: "rgb(0, 0, 0)",
      });
      root.append(icon);
      doc.body.append(op);
      Assert.equal(op.getBoundingClientRect().width, 0, "The manager's own element has no box");
      await ContentTaskUtils.waitForCondition(
        () => host.getBoundingClientRect().right <= icon.getBoundingClientRect().left,
        "The alias button moved left of the icon in the shadow root"
      );
      const first = icon.getBoundingClientRect().left - host.getBoundingClientRect().right;

      // The icon moves away from the end (a site re-renders its row): the
      // button goes back to the field's end, clear of it.
      icon.style.left = `${field.right + content.scrollX - 70}px`;
      await ContentTaskUtils.waitForCondition(
        () => field.right - host.getBoundingClientRect().right <= 8,
        "…and back to the field's end once the icon moved away"
      );
      const h = host.getBoundingClientRect();
      const i = icon.getBoundingClientRect();
      const result = {
        first,
        clear: h.left >= i.right || h.right <= i.left,
        insideField: h.left >= field.left,
      };
      op.remove();
      return result;
    });
    Assert.greaterOrEqual(placed.first, 0, "No overlap with the late icon");
    Assert.lessOrEqual(placed.first, 10, "…right beside it");
    ok(placed.clear, "No overlap after it moved");
    ok(placed.insideField, "Still inside the field");
  });
});

// Looking for other buttons searches the whole page, so scrolling only keeps
// the button with its field, and the search waits for the scrolling to pause.
add_task(async function test_scrolling_does_not_search_the_page() {
  await BrowserTestUtils.withNewTab(PAGE, async browser => {
    await focusField(browser, "email");
    await TestUtils.waitForCondition(() => hasButton(browser), "The button appeared");
    const found = await SpecialPowers.spawn(browser, [HOST_ID], async hostId => {
      const doc = content.document;
      const input = doc.getElementById("email");
      const host = doc.getElementById(hostId);
      const place = () => {
        const field = input.getBoundingClientRect();
        const button = host.getBoundingClientRect();
        return [field.right - button.right, field.bottom - button.bottom].map(Math.round).join();
      };
      const before = place();

      doc.body.style.minHeight = "4000px";
      content.scrollBy(0, 5);
      content.dispatchEvent(new content.Event("scroll"));
      const afterScroll = place();

      // A field that stays put while the page scrolls under it.
      Object.assign(input.style, { position: "fixed", left: "20px", top: "40px" });
      content.dispatchEvent(new content.Event("scroll"));
      content.scrollBy(0, 50);
      content.dispatchEvent(new content.Event("scroll"));
      const afterFixed = place();

      const taken = host.getBoundingClientRect();
      const other = doc.createElement("com-1password-button");
      Object.assign(other.style, {
        position: "fixed",
        display: "block",
        width: "24px",
        height: "24px",
        left: `${taken.left}px`,
        top: `${taken.top}px`,
      });
      doc.body.append(other);
      content.dispatchEvent(new content.Event("scroll"));
      const whileScrolling = place();
      await ContentTaskUtils.waitForCondition(
        () => host.getBoundingClientRect().right <= other.getBoundingClientRect().left,
        "The button makes room once the scrolling pauses"
      );

      // A field that changes size has a new place for the button at once.
      other.remove();
      await ContentTaskUtils.waitForCondition(() => place() == before, "The button moved back");
      input.style.width = `${input.getBoundingClientRect().width + 60}px`;
      content.dispatchEvent(new content.Event("scroll"));
      return { before, afterScroll, afterFixed, whileScrolling, afterResize: place() };
    });
    is(found.afterScroll, found.before, "The button moves with the page");
    is(found.afterFixed, found.before, "The button stays with a field that doesn't move");
    is(found.whileScrolling, found.before, "A scroll event doesn't search the page for other buttons");
    is(found.afterResize, found.before, "A field that changed size is measured again at once");
  });
});
