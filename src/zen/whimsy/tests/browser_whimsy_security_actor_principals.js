/* Any copyright is dedicated to the Public Domain.
   https://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

// wave9/secfix (security-full-1 M5): Whimsy:SplitLink and Zen's
// ZenGlance:OpenGlance used the principal the content process sent, and
// checked the load with it. A compromised renderer could send the system
// principal and open file:, about:config or chrome: URLs. The parents now
// use their own principal for the page. This test plays the compromised
// renderer: the child actors send a system principal with a file: URL.

const PAGE = "https://example.com/?secfix-m5";
const PRIVILEGED = "file:///";
const ALLOWED = "https://example.org/?secfix-m5-allowed";

function anyTabAt(url) {
  return (gZenWorkspaces?.allStoredTabs ?? gBrowser.tabs).some(tab =>
    tab.linkedBrowser?.currentURI?.spec == url || tab.linkedBrowser?.getAttribute?.("src") == url);
}

async function send(browser, actorName, messageName, data) {
  await SpecialPowers.spawn(browser, [actorName, messageName, data], (actor, name, d) => {
    const system = Services.scriptSecurityManager.getSystemPrincipal();
    content.windowGlobalChild.getActor(actor).sendAsyncMessage(name, { ...d, triggeringPrincipal: system });
  });
}

add_task(async function split_link_ignores_a_content_supplied_principal() {
  await SpecialPowers.pushPrefEnv({
    set: [["whimsy.feature.split-link-click", true], ["whimsy.splitlink.shift-click", true]],
  });
  const tab = await BrowserTestUtils.openNewForegroundTab(gBrowser, PAGE);
  await send(tab.linkedBrowser, "WhimsyPage", "Whimsy:SplitLink", { href: PRIVILEGED });
  // A link the page may open still splits, so the message path works.
  const opened = BrowserTestUtils.waitForNewTab(gBrowser, ALLOWED, true);
  await send(tab.linkedBrowser, "WhimsyPage", "Whimsy:SplitLink", { href: ALLOWED });
  const split = await opened;
  ok(!anyTabAt(PRIVILEGED), "The file: URL never opened with a system principal");
  ok(split.linkedBrowser.contentPrincipal.isContentPrincipal, "The allowed link opened as a web page");
  // Closing the pane ends the split (Zen's removeTabFromSplit wants the
  // pane's DOM container, not a tab).
  BrowserTestUtils.removeTab(split);
  BrowserTestUtils.removeTab(tab);
  await SpecialPowers.popPrefEnv();
});

add_task(async function glance_ignores_a_content_supplied_principal() {
  const tab = await BrowserTestUtils.openNewForegroundTab(gBrowser, PAGE);
  await send(tab.linkedBrowser, "ZenGlance", "ZenGlance:OpenGlance", { url: PRIVILEGED });
  const opened = BrowserTestUtils.waitForNewTab(gBrowser, ALLOWED, true);
  await send(tab.linkedBrowser, "ZenGlance", "ZenGlance:OpenGlance", { url: ALLOWED });
  const glance = await opened;
  ok(glance.hasAttribute("zen-glance-tab"), "The allowed link opened as a Glance");
  ok(!anyTabAt(PRIVILEGED), "The file: URL never opened with a system principal");
  await gZenGlanceManager.closeGlance({ onTabClose: true });
  BrowserTestUtils.removeTab(tab);
});

// W32 perf (P4): the page hub creates feature actors with getActor(), so
// each feature's own registration still decides where it may exist. The
// adult history reader is top-document only: a labelled page framed by
// another site gets the hub (which runs in every frame) but never the
// reader, and asking for one there still throws.
add_task(async function page_hub_keeps_top_only_actors_out_of_frames() {
  await SpecialPowers.pushPrefEnv({
    set: [["whimsy.feature.adult-history", true], ["whimsy.adult-history.enabled", true]],
  });
  const dir = getRootDirectory(gTestPath).replace("chrome://mochitests/content", "");
  const host = `https://example.com${dir}whimsy_page_hub_frame.html`;
  const framed = `https://example.org${dir}whimsy_adult_labelled.html`;
  const tab = await BrowserTestUtils.openNewForegroundTab(gBrowser, host);
  const browser = tab.linkedBrowser;
  await SpecialPowers.spawn(browser, [framed], async src => {
    const frame = content.document.getElementById("frame");
    const loaded = ContentTaskUtils.waitForEvent(frame, "load");
    frame.src = src;
    await loaded;
  });
  const frameContext = browser.browsingContext.children[0];
  ok(frameContext, "The labelled page loaded in a frame");
  const result = await SpecialPowers.spawn(frameContext, [], () => {
    const child = content.windowGlobalChild;
    let threw = false;
    try {
      child.getActor("WhimsyAdultHistory");
    } catch {
      threw = true;
    }
    return {
      labelled: !!content.document.querySelector('meta[name="rating"]'),
      hub: !!child.getExistingActor("WhimsyPageHub"),
      reader: !!child.getExistingActor("WhimsyAdultHistory"),
      threw,
    };
  });
  ok(result.labelled, "The framed page carries the rating label");
  ok(result.hub, "The page hub runs in the frame");
  ok(!result.reader, "The hub created no adult history reader in the frame");
  ok(result.threw, "and the frame still can't get one");
  BrowserTestUtils.removeTab(tab);
  await SpecialPowers.popPrefEnv();
});
