// Run with: node --test whimsy/tests/test_link_hover.mjs
// Execute the real actors, hover host, and tab-progress dispatcher with a
// deterministic clock. Browser tests exercise native input and navigation.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import vm from "node:vm";

const source = name => readFileSync(new URL(`../../src/zen/whimsy/${name}.sys.mjs`, import.meta.url), "utf8");
const flags = { STATE_START: 1, STATE_STOP: 2, STATE_IS_DOCUMENT: 4,
  LOCATION_CHANGE_SAME_DOCUMENT: 8, LOCATION_CHANGE_ERROR_PAGE: 16 };

function fixture() {
  let now = 10000;
  let serial = 0;
  let progress;
  let opens = 0;
  const timers = new Map();
  const events = new Map();
  const attrs = new Set();
  const panel = {
    state: "closed",
    hasAttribute: name => attrs.has(name),
    removeAttribute: name => attrs.delete(name),
    querySelector: () => ({ replaceChildren() {} }),
    openPopupAtScreenRect() { this.state = "open"; opens++; },
    hidePopup() { this.state = "closed"; },
    remove() {},
  };
  const win = {
    document: {
      getElementById: () => panel,
      createElementNS: () => ({ append() {}, addEventListener() {}, replaceChildren() {}, setAttribute() {}, dataset: {} }),
    },
    setTimeout(fn, ms) { const id = ++serial; timers.set(id, { fn, at: now + ms }); return id; },
    clearTimeout(id) { timers.delete(id); },
    addEventListener(type, fn) { events.set(type, [...(events.get(type) ?? []), fn]); },
    removeEventListener(type, fn) { events.set(type, (events.get(type) ?? []).filter(f => f != fn)); },
    gBrowser: {
      tabContainer: { addEventListener() {}, removeEventListener() {} },
      addTabsProgressListener(listener) { assert.equal(progress, undefined); progress = listener; },
      removeTabsProgressListener(listener) { assert.equal(progress, listener); progress = undefined; },
    },
  };
  const browser = { documentGlobal: win, browsingContext: { currentWindowGlobal: {} } };
  win.gBrowser.selectedBrowser = browser;
  let describe = async () => false;
  const dependencies = {
    PrivateBrowsingUtils: { isBrowserPrivate: () => false },
    WhimsyPeople: { enabled: false, profile: url => url?.startsWith("https://github.com/") ? url : null,
      pageContext: () => null, card: () => ({ name: "Octocat" }), lookup: async () => null, merge: () => null },
    buildPersonCard: () => ({}),
    WhimsyHoverConnect: class { over() {} out() {} },
    WhimsyHoverCards: { enabled: true, linkDescribes: (...args) => describe(...args), linkCard: () => ({}) },
  };
  const clockDate = class extends Date { static now() { return now; } };
  const context = vm.createContext({
    console, URL, AbortController, Date: clockDate, Ci: { nsIWebProgressListener: flags },
    JSWindowActorChild: class {}, JSWindowActorParent: class {},
    Services: { prefs: { getBoolPref: () => true } },
    ChromeUtils: {
      defineESModuleGetters(target, names) { for (const name of Object.keys(names)) target[name] = dependencies[name]; },
      generateQI: () => () => {},
    },
  });
  function load(name, exports) {
    const code = source(name).replace(/^import .*;\n/gm, "").replace(/^export /gm, "");
    return vm.runInContext(`(() => { ${code}\nreturn { ${exports} }; })()`, context);
  }
  Object.assign(dependencies, load("WhimsyTabEvents", "WhimsyTabEvents"));
  Object.assign(dependencies, load("WhimsyLinkHover", "WhimsyLinkHover"));
  const host = dependencies.WhimsyLinkHover.forWindow(win);
  const enter = (extra = {}) => host.enter({ browser, url: "https://example.org/article", x: 10, y: 10, width: 60, height: 20, ...extra });
  const flush = async () => { await Promise.resolve(); await Promise.resolve(); };
  async function advance(ms) {
    const end = now + ms;
    for (;;) {
      const next = [...timers].filter(([, timer]) => timer.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
      if (!next) break;
      const [id, timer] = next;
      timers.delete(id);
      now = timer.at;
      timer.fn();
      await flush();
    }
    now = end;
    await flush();
  }
  const state = (which = browser, stateFlags = flags.STATE_START | flags.STATE_IS_DOCUMENT, top = true) =>
    progress.onStateChange(which, { isTopLevel: top }, null, stateFlags, 0);
  const location = (which = browser, top = true) => progress.onLocationChange(which, { isTopLevel: top }, null, {}, 0);
  function parent(name = "WhimsyAIPreview") {
    const Class = load(`${name}Parent`, `${name}Parent`)[`${name}Parent`];
    const actor = new Class();
    actor.manager = browser.browsingContext.currentWindowGlobal;
    actor.manager.documentPrincipal = { originAttributes: {} };
    actor.browsingContext = { top: { embedderElement: browser }, currentWindowGlobal: actor.manager };
    return actor;
  }
  return { host, browser, win, panel, events, dependencies, timers, load, parent, enter, advance, flush, state, location,
    setDescribe(fn) { describe = fn; }, opens: () => opens, progress: () => progress };
}

test("the 500ms dwell and zero-delay link swap remain intact", async () => {
  const f = fixture();
  f.enter();
  await f.advance(499);
  assert.equal(f.opens(), 0);
  await f.advance(1);
  assert.equal(f.opens(), 1);
  f.enter({ url: "https://example.org/next" });
  await f.advance(0);
  assert.equal(f.opens(), 2);
});

for (const opened of [false, true]) {
  test(`Dismiss cancels ${opened ? "a shown" : "a pending"} card and its enter timer`, async () => {
    const f = fixture();
    const parent = f.parent();
    parent.receiveMessage({ name: "WhimsyAIPreview:Show", data: { url: "https://example.org/article" } });
    if (opened) await f.advance(500);
    const target = f.host.target;
    parent.receiveMessage({ name: "WhimsyAIPreview:Dismiss" });
    assert.equal(target.controller.signal.aborted, true);
    assert.equal(f.timers.has(target.enterTimer), false);
    await f.advance(1000);
    assert.equal(f.host.target, null);
    assert.equal(f.panel.state, "closed");
    assert.equal(f.opens(), opened ? 1 : 0);
  });
}

test("dismissal wins after the timer fired but the AI capability answer is still pending", async () => {
  const f = fixture();
  let answer;
  f.setDescribe(() => new Promise(resolve => { answer = resolve; }));
  f.enter();
  await f.advance(500);
  f.host.dismiss(f.browser);
  answer(true);
  await f.flush();
  assert.equal(f.opens(), 0);
  assert.equal(f.host.target, null);
});

test("dismissal cancels a zero-delay swap before it can open", async () => {
  const f = fixture();
  f.enter();
  await f.advance(500);
  f.enter({ url: "https://example.org/next" });
  f.host.dismiss(f.browser);
  await f.advance(1000);
  assert.equal(f.opens(), 1);
  assert.equal(f.panel.state, "closed");
});

test("a click closes a People bridge and cancels the bridged link's timer", async () => {
  const f = fixture();
  f.enter();
  await f.advance(500);
  f.host.target.kind = "people";
  f.host.overPanel = true;
  f.enter({ url: "https://example.org/bridged" });
  assert.ok(f.host.pending);
  f.host.leave(f.browser);
  assert.ok(f.host.target, "ordinary Leave preserves the People bridge");
  f.enter({ url: "https://example.org/bridged" });
  const target = f.host.target;
  const pending = f.host.pending;
  f.host.dismiss(f.browser);
  assert.equal(target.controller.signal.aborted, true);
  assert.equal(pending.controller.signal.aborted, true);
  await f.advance(1000);
  assert.equal(f.host.target, null);
  assert.equal(f.host.pending, null);
  assert.equal(f.opens(), 1);
});

for (const signal of ["state", "location"]) {
  for (const opened of [false, true]) {
    test(`${signal} dismisses ${opened ? "shown" : "pending"} cards without a child Leave`, async () => {
      const f = fixture();
      f.enter();
      if (opened) await f.advance(500);
      if (signal == "state") f.state({});
      else f.location({});
      assert.ok(f.host.target, "another browser cannot dismiss this card");
      if (signal == "state") f.state(f.browser, flags.STATE_START | flags.STATE_IS_DOCUMENT, false);
      else f.location(f.browser, false);
      assert.ok(f.host.target, "a subframe navigation cannot dismiss this card");
      f[signal]();
      await f.advance(1000);
      assert.equal(f.host.target, null);
      assert.equal(f.panel.state, "closed");
      assert.equal(f.opens(), opened ? 1 : 0);
    });
  }
}

test("late Show is rejected during unload, but the new document can hover while it loads", async () => {
  const f = fixture();
  f.state();
  f.enter();
  assert.equal(f.host.target, null);
  f.browser.browsingContext.currentWindowGlobal = {};
  f.enter();
  await f.advance(500);
  assert.equal(f.opens(), 1);
  f.state(f.browser, flags.STATE_STOP | flags.STATE_IS_DOCUMENT);
  assert.equal(f.host.isNavigating(f.browser), false);
});

test("a changed document cannot open a timer left from the old document", async () => {
  const f = fixture();
  f.enter();
  f.browser.browsingContext.currentWindowGlobal = {};
  await f.advance(500);
  assert.equal(f.opens(), 0);
  assert.equal(f.host.target, null);
});

for (const name of ["WhimsyAIPreview", "WhimsyPeople"]) {
  for (const opened of [false, true]) {
    test(`${name} destruction dismisses its ${opened ? "shown" : "pending"} target even after losing the embedder`, async () => {
      const f = fixture();
      f.dependencies.WhimsyPeople.enabled = true;
      f.dependencies.WhimsyPeople.pageContext = () => null;
      const parent = f.parent(name);
      parent.receiveMessage({ name: name == "WhimsyPeople" ? "Whimsy:PersonHover" : "WhimsyAIPreview:Show",
        data: { url: name == "WhimsyPeople" ? "https://github.com/octocat" : "https://example.org/article" } });
      assert.ok(f.host.target);
      if (opened) await f.advance(500);
      parent.browsingContext = null;
      parent.didDestroy();
      await f.advance(1000);
      assert.equal(f.host.target, null);
      assert.equal(f.opens(), opened ? 1 : 0);
      // A delayed old actor teardown must not close a new document's card.
      const old = f.parent(name);
      const newer = {};
      old.receiveMessage({ name: name == "WhimsyPeople" ? "Whimsy:PersonHover" : "WhimsyAIPreview:Show",
        data: { url: name == "WhimsyPeople" ? "https://github.com/octocat" : "https://example.org/article" } });
      f.host.hide({ animate: false });
      f.enter({ actor: newer });
      old.didDestroy();
      assert.ok(f.host.target);
    });
  }
}

test("duplicate hover actors both own teardown, and stale actors cannot report new hover state", () => {
  const f = fixture();
  const first = f.parent();
  const second = f.parent();
  const show = { name: "WhimsyAIPreview:Show", data: { url: "https://example.org/article" } };
  first.receiveMessage(show);
  second.receiveMessage(show);
  assert.equal(f.host.target.actors.size, 2);
  second.didDestroy();
  assert.equal(f.host.target, null);
  first.browsingContext.currentWindowGlobal = {};
  first.receiveMessage(show);
  assert.equal(f.host.target, null);
});

for (const name of ["WhimsyAIPreview", "WhimsyPeople"]) {
  for (const button of [0, 1, 2]) {
    test(`${name}: button ${button} on a descendant consumes hover until the pointer leaves`, () => {
      const f = fixture();
      const Class = f.load(`${name}Child`, `${name}Child`)[`${name}Child`];
      const child = new Class();
      const messages = [];
      const descendant = { closest: () => link };
      const link = { href: "https://github.com/octocat", contains: node => node == descendant || node == link,
        closest: () => link, getBoundingClientRect: () => ({}), querySelector: () => null, getAttribute: () => null };
      child.contentWindow = {};
      child.link = link;
      child.shown = true;
      child.sendAsyncMessage = (name, data) => messages.push({ name, data });
      child.watchScroll = () => {};
      child.watchRearm = () => { child.rearm = null; };
      child.isInPage = () => false;
      child.show = () => messages.push({ name: "show" });
      child.handleEvent({ type: "mousedown", target: descendant, button, metaKey: true });
      assert.match(messages[0].name, /Dismiss$/);
      assert.equal(child.clickedLink, link);
      child.handleEvent({ type: "mouseover", target: descendant, relatedTarget: null });
      assert.equal(messages.length, 1, "descendant mouseover cannot rearm the consumed hover");
      child.handleEvent({ type: "mouseout", target: descendant, relatedTarget: link });
      assert.equal(child.clickedLink, link, "a move within the link is not a departure");
      child.handleEvent({ type: "mouseout", target: descendant, relatedTarget: null });
      assert.equal(child.clickedLink, null);
      child.handleEvent({ type: "mouseover", target: descendant, relatedTarget: null });
      assert.equal(child.link, link);
      assert.ok(messages.some(message => message.name == "show" || message.name == "Whimsy:PersonHover"));
    });
  }
}

test("the child's reported Show is followed by Leave even before the parent's delay", () => {
  const f = fixture();
  const { WhimsyAIPreviewChild } = f.load("WhimsyAIPreviewChild", "WhimsyAIPreviewChild");
  const child = new WhimsyAIPreviewChild();
  const messages = [];
  child.link = { href: "https://example.org/article", isConnected: true,
    getBoundingClientRect: () => ({}), getAttribute: name => name == "aria-label" ? "An article" : null };
  child.document = { querySelector: () => null };
  child.contentWindow = {};
  child.watchScroll = () => {};
  child.sendAsyncMessage = (name, data) => messages.push({ name, data });
  child.show();
  assert.equal(child.shown, true);
  child.leave();
  assert.deepEqual(messages.map(message => message.name), ["WhimsyAIPreview:Show", "WhimsyAIPreview:Leave"]);
});

test("host destruction unsubscribes from parent-side progress", () => {
  const f = fixture();
  assert.ok(f.progress());
  f.host.destroy();
  assert.equal(f.progress(), undefined);
  assert.equal(f.timers.size, 0);
});

for (const type of ["keydown", "TabSelect", "blur"]) {
  test(`${type} still dismisses a pending hover`, async () => {
    const f = fixture();
    f.enter();
    for (const fn of f.events.get(type)) fn({ key: "Escape" });
    await f.advance(1000);
    assert.equal(f.opens(), 0);
    assert.equal(f.host.target, null);
  });
}

test("both hover actors register mousedown in capture without creating idle actors", () => {
  const registrations = new Map();
  const context = vm.createContext({ ChromeUtils: {
    registerWindowActor: (name, options) => registrations.set(name, options),
  } });
  for (const name of ["WhimsyAIPreview", "WhimsyPeople"]) {
    const registration = source("Whimsy").match(new RegExp(`ChromeUtils\\.registerWindowActor\\("${name}", \\{[\\s\\S]*?\\n    \\}\\);`));
    assert.ok(registration);
    vm.runInContext(registration[0], context);
    const options = registrations.get(name).child.events.mousedown;
    assert.equal(options.capture, true);
    assert.equal(options.mozSystemGroup, true);
    assert.equal(options.createActor, false);
  }
});
