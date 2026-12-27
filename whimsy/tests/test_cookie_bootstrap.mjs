/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Run from the repository root: node whimsy/tests/test_cookie_bootstrap.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {pathToFileURL} from 'node:url';
const base = process.cwd() + '/src/zen/whimsy/cookie-banners/';
const {bootstrapPlan, DYNAMIC_SIGNALS, groupSelectors, planSignals} = await import(pathToFileURL(base + 'bootstrap-rules.mjs'));
const {default: AutoConsent, decodeRules, encodeRules, filterCompactRules} = await import(pathToFileURL(base + 'autoconsent/autoconsent.mjs'));
const all = JSON.parse(fs.readFileSync(base + 'autoconsent/compact-rules.json'));
let checks = 0;
const ok = (value, message) => { assert.ok(value, message); checks++; };
const eq = (value, expected, message) => { assert.deepEqual(value, expected, message); checks++; };
// Gecko recovers the missing ] at EOF in this vendored selector, but rejects
// a comma-joined query containing it. The built-Gecko companion checks the
// real parser; model that behavior here too, rather than accepting all groups.
const incomplete = 'a[href^="https://policies.google.com/technologies/cookies"';
ok(all.s.includes(incomplete), 'regression selector exists in the vendor table');
globalThis.document={createDocumentFragment:()=>({querySelector(s){
  if(s==='bad[' || (s.includes(incomplete) && !s.endsWith(incomplete))) throw Error('invalid');
}})};
// Autoconsent matches a rule only when every detectCmp step passes. So a rule
// keeps all its signals, or at least a step that needs an id or class it names.
const KEYS = ['exists','visible','waitFor','waitForVisible','waitForThenClick','click','hide','selector'];
const own = step => KEYS.filter(key => step[key]).map(key => [Array.isArray(step[key]), [step[key]].flat()[0]]);
const under = step => [step, ...[step.if, ...step.any ?? [], ...step.then ?? [], ...step.else ?? []].filter(Boolean).flatMap(under)];
const named = selector => selector.replace(/:[\w-]+\((?:[^()]|\([^()]*\))*\)/g, '').split(',').every(part => /[#.][\w-]{2}|@id=|@class/.test(part.replace(/\[.*?\]/g, selector.startsWith('xpath/') ? '$&' : '')));
const needsOne = step => !step.negated && !step.optional && step.check !== 'none' &&
  (own(step).length ? own(step).some(([, s]) => named(s)) : step.any?.every(needsOne));
let narrowed = 0;
function retained(plan, rule, message) {
  const has = step => under(step).flatMap(own).every(([chain, s]) => (chain ? plan.chains : plan.selectors).includes(s));
  const steps = [...rule.detectCmp, ...rule.detectPopup];
  if (!steps.every(has)) {
    narrowed++;
    ok(rule.detectCmp.some(step => needsOne(step) && has(step)), message + ': ' + rule.name);
  } else ok(true, message);
}
const holder = {rules: []};
AutoConsent.prototype.addDynamicRules.call(holder);
eq(holder.rules.map(r => r.name).sort(), Object.keys(DYNAMIC_SIGNALS).sort(), 'dynamic CMP signal audit');
for (const mainFrame of [true, false]) {
  const url = 'https://example.com/';
  const compact = filterCompactRules(all, {url, mainFrame});
  const plan = bootstrapPlan(compact, url, mainFrame);
  eq(plan.eager, false, 'plain main/subframe does not load eagerly');
  for (const rule of decodeRules(compact)) {
    const ctx = {main: true, frame: false, ...rule.runContext};
    if (!(mainFrame ? ctx.main : ctx.frame)) continue;
    retained(plan, rule, 'detection selector retained');
    for (const selector of rule.prehideSelectors) ok(plan.prehide.includes(selector), 'prehide retained');
  }
}
// Audit all site-specific detectors too, independently of URL selection,
// which is delegated unchanged to the vendored filter. Preserve frame flags.
const everyContext = {...all, r:all.r.map(rule=>{const copy=rule.slice();copy[3]='';return copy})};
for (const mainFrame of [true,false]) {
 const plan=bootstrapPlan(everyContext,'https://example.com/',mainFrame);
 for(const rule of decodeRules(everyContext)) {
  const ctx={main:true,frame:false,...rule.runContext};
  if(!(mainFrame?ctx.main:ctx.frame))continue;
  retained(plan,rule,'all-rules detector retained');
  for(const selector of rule.prehideSelectors)ok(plan.prehide.includes(selector),'all-rules prehide retained');
 }
}
ok(narrowed > 0, 'some rules have a step too broad to load for');
for (const [detectCmp, wanted] of [
  [[{exists:'app-root'},{exists:'.cc-box'}], ['.cc-box']],
  [[{exists:'app-root'},{exists:'.cc-box',optional:true}], ['app-root','.cc-box']],
  [[{exists:'app-root'},{exists:'.cc-box',negated:true}], ['app-root','.cc-box']],
  [[{exists:'app-root'},{visible:'.cc-box',check:'none'}], ['app-root','.cc-box']],
  [[{exists:'app-root'},{any:[{exists:'.cc-box'},{exists:'dialog'}]}], ['app-root','.cc-box','dialog']],
  [[{exists:'app-root'},{exists:'.cc-box,dialog'}], ['app-root','.cc-box,dialog']],
]) {
  const with_ = bootstrapPlan(encodeRules([{name:'t',detectCmp,detectPopup:[],optOut:[]}]),'https://example.com/',true).selectors;
  const without = bootstrapPlan(encodeRules([]),'https://example.com/',true).selectors;
  eq(with_.filter(s=>!without.includes(s)), wanted, 'only steps that can decide alone are signals');
}
const emptyPlan = bootstrapPlan({v:1,s:[],r:[]}, 'https://example.com/', false);
eq(emptyPlan.eager, false, 'empty declarative rules still wait for dynamic signals');
ok(emptyPlan.selectors.includes('#sp_privacy_manager_container'), 'empty declarative rules retain Sourcepoint signals');
const sourcepointURL = 'https://example.org/index.html?message_id=test';
const sourcepointCompact = filterCompactRules(all, {url: sourcepointURL, mainFrame: false});
eq(sourcepointCompact.r.length, 0, 'Sourcepoint needs no matching declarative rule');
eq(bootstrapPlan(sourcepointCompact, sourcepointURL, false).eager, true, 'Sourcepoint URL signal survives empty declarative rules');
const custom = encodeRules([{name:'test',detectCmp:[{any:[{exists:['#host','.inner']},{exists:'xpath//div[@role="dialog"]'}]}],detectPopup:[{if:{exists:'#gate'},then:[{visible:'#then'}],else:[{exists:'#else'}]}],optOut:[],prehideSelectors:['#hidden']}]);
const customPlan=bootstrapPlan(custom,'https://example.com/',true);
for(const s of ['#host','xpath//div[@role="dialog"]','#gate','#then','#else','#hidden']) ok([...customPlan.selectors,...customPlan.chains].includes(s),'chain/XPath/conditional signal retained');
eq(customPlan.eager,false,'nested branches have positive signals');
const noDOM = encodeRules([{name:'test',detectCmp:[{eval:'UNKNOWN_FUTURE_API'}],detectPopup:[],optOut:[]}]);
eq(bootstrapPlan(noDOM,'https://example.com/',true).eager,true,'unknown non-DOM detector fails toward coverage');
eq(groupSelectors(['#a','bad[','xpath//div','#b']),['#a,#b','xpath//div'],'one invalid CSS signal cannot invalidate others');
eq(groupSelectors([incomplete, '#cookie-notice']), [incomplete, '#cookie-notice'],
  'EOF-recovered vendor selector cannot poison the late CMP query');
const lateURL = 'https://example.com/browser/zen/whimsy/tests/cookie_banner_none.html?probe=late';
const lateCompact = filterCompactRules(all, {url: lateURL, mainFrame: true});
const latePlan = bootstrapPlan(lateCompact, lateURL, true);
latePlan.selectors = groupSelectors(latePlan.selectors);
latePlan.chains = groupSelectors(latePlan.chains);
ok(latePlan.selectors.every(s => !s.includes(incomplete) || s.endsWith(incomplete)),
  'real filtered plan isolates the EOF-recovered selector');

// Each selector is filed under a name it can't match without, or always run.
const filed = selector => planSignals([selector]);
for (const [selector, named] of [
  ['#Banner', [['banner', '#Banner']]],
  ['div.a > #longest .bb', [['longest', 'div.a > #longest .bb']]],
  ['.one, #two', [['one', '.one'], ['two', '#two']]],
  ['.box:not(.hidden, .gone):has(> a[href="#x,y"])', [['box', '.box:not(.hidden, .gone):has(> a[href="#x,y"])']]],
  ['.same,div.same', [['same', '.same,div.same']]],
  ["xpath///div[@id='Bar'][.//a]//button", [['bar', "xpath///div[@id='Bar'][.//a]//button"]]],
  ["xpath///*[contains(concat(' ', normalize-space(@class), ' '), ' notice ')]", [['notice', "xpath///*[contains(concat(' ', normalize-space(@class), ' '), ' notice ')]"]]],
]) {
  eq(filed(selector), {always: [], named: new Map(named.map(([name, signal]) => [name, [signal]])), gated: new Map()}, selector + ' needs a name');
}
// Without one, it's filed under a tag or attribute it needs.
for (const [selector, gate] of [
  ['cookie-banner', 'cookie-banner'], ['div cookie-banner > button', 'cookie-banner'], [':is(.a, #b) button', 'button'],
  ['[class*=".x"]', '[class]'], ['div[ data-cc = "a,b" ][role=dialog]', '[data-cc]'], ['a[href$="]"]:not([data-long-name])', '[href]'],
  ['p::before', 'p'],
]) {
  eq(filed(selector), {always: [], named: new Map(), gated: new Map([[gate, [selector]]])}, selector + ' needs ' + gate);
}
for (const selector of [':not(.shown)', ':has(> dialog)', '*', 'svg|a', '[svg|href]', '#a\\:b', '.a /* , .c */ .b', '.caf\u00e9', '#a\u0000', '\u00a0#a', incomplete,
  'xpath//div[@id="a" or @id="b"]', 'xpath//div[@id="a"] | //p', 'xpath//div[not(@id="a")]', 'xpath//div[.//p[@id="a"]]', 'xpath//div[contains(@class, "a")]']) {
  eq(filed(selector), {always: [selector], named: new Map(), gated: new Map()}, selector + ' always runs');
}
for (const mainFrame of [true, false]) {
  const plan = bootstrapPlan(filterCompactRules(all, {url: lateURL, mainFrame}), lateURL, mainFrame);
  const {always, named, gated} = planSignals(plan.selectors);
  const pieces = signal => signal.split(',').map(piece => piece.trim());
  const kept = new Set([...always, ...[...named.values(), ...gated.values()].flat()].flatMap(pieces));
  // The stand-in parser above rejects a valid selector holding `incomplete`.
  eq(plan.selectors.filter(s => !s.includes(incomplete) && !pieces(s).every(piece => kept.has(piece))), [],
    'every signal is filed somewhere');
}

const source = fs.readFileSync(base + 'bootstrap.js', 'utf8');
function surface(plan, {deferLoad = false, rejectLoad = false, code = source} = {}) {
  let now = 0, next = 1, full = false, style = null, observer, finishLoad;
  let slow = 0, spent = 0, queries = 0, fullScans = 0, visits = 0;
  const tasks = new Map(), requests = [], matches = new Set(), elements = new Map();
  const docEvents = new Map(), winEvents = new Map(), messages = [], parts = [];
  const add = (map, n, f, options) => {
    if (!map.has(n)) map.set(n, new Map());
    map.get(n).set(f, options);
  };
  const remove = (map, n, f) => map.get(n)?.delete(f);
  const emit = (map, n, event = {}) => {
    for (const [f, options] of [...(map.get(n) || [])]) {
      if (options?.once) remove(map, n, f);
      f(event);
    }
  };
  const node = (data = '', children = [], nodeName = '#text') => ({
    nodeType: nodeName === '#text' ? 3 : 1, nodeName, data, children,
    // Any accidental whole-node textContent read must fail this suite.
    get textContent() { throw Error('unbounded textContent read'); },
  });
  const body = node('', [], 'BODY'), html = node('', [body], 'HTML');
  const everything = n => n.data + n.children.map(everything).join('');
  Object.defineProperty(html, 'textContent', {get: () => { fullScans++; return everything(html); }});
  const doc = {body, documentElement: html, head: null, readyState: 'loading',
    location: {origin: 'https://example.com'},
    createElement(name) {
      const element = node('', [], name.toUpperCase());
      Object.defineProperty(element, 'textContent', {set(data) {this.children = [node(data)];}});
      element.remove = () => { html.children = html.children.filter(n => n !== element); if (style === element) style = null; };
      return element;
    },
    createTreeWalker(root, what, filter) {
      if (root === doc) {
        // Only text nodes, each with the nearest element's closest().
        const texts = [];
        const collect = (parent, skipped) => {
          for (const child of parent.children) {
            const parentElement = {closest: () => (skipped ? {} : null)};
            if (child.nodeType === 3) texts.push({data: child.data, parentElement});
            else collect(child, skipped || /^(SCRIPT|STYLE|NOSCRIPT)$/.test(child.nodeName));
          }
        };
        eq(what, 4, 'a full read visits only text');
        collect(html, false);
        return {currentNode: null, nextNode() {return (this.currentNode = texts.shift() ?? null);}};
      }
      const stack = [...root.children].reverse();
      return {nextNode() {
        while (stack.length) {
          const current = stack.pop(); visits++;
          if (filter?.acceptNode(current) === 2) continue;
          stack.push(...current.children.toReversed());
          return current;
        }
        return null;
      }};
    },
    querySelector(s) { queries++; spent += slow; return elements.get(s)?.[0] || (matches.has(s) ? {} : null); },
    // Reading names isn't a signal query: only those are counted.
    querySelectorAll(s) { if (s === '[id]' || s === '[class]') return elements.get(s) || []; queries++; return elements.get(s) || (matches.has(s) ? [{}] : []); },
    evaluate(s) { queries++; return {singleNodeValue: matches.has('xpath/' + s) ? {} : null}; },
    addEventListener: (n, f, o) => add(docEvents, n, f, o),
    removeEventListener: (n, f) => remove(docEvents, n, f),
  };
  html.appendChild = element => {style = element; html.children.unshift(element);};
  const win = {wrappedJSObject: {},
    addEventListener: (n, f, o) => add(winEvents, n, f, o),
    removeEventListener: (n, f) => remove(winEvents, n, f),
  };
  const context = {document: doc, window: win, performance: {now: () => now + spent}, Node: {TEXT_NODE: 3},
    NodeFilter: {SHOW_ALL: -1, SHOW_TEXT: 4, FILTER_ACCEPT: 1, FILTER_REJECT: 2},
    XPathResult: {FIRST_ORDERED_NODE_TYPE: 9},
    setTimeout(f, ms) { const id = next++; tasks.set(id, {f, at: now + ms}); return id; },
    clearTimeout: id => tasks.delete(id),
    setInterval() { throw Error('polling forbidden'); },
    MutationObserver: class {
      constructor(f) {this.callback = f; observer = this;}
      observe(target, options) {this.active = true; this.options = options;}
      disconnect() {this.active = false;}
    },
    browser: {runtime: {
      onMessage: {addListener: f => messages.push(f)},
      async sendMessage(m) {
        requests.push(m.type); if (m.part) parts.push(m.part);
        if (m.type === 'whimsyCookieBootstrap') return plan;
        if (rejectLoad) throw Error('denied');
        if (deferLoad) await new Promise(resolve => finishLoad = resolve);
        if (m.part !== 'fallback') full = true;
        return true;
      },
    }},
  };
  vm.runInNewContext(code, context);
  const flush = async () => {for (let i = 0; i < 12; i++) await Promise.resolve();};
  return {doc, win, node, matches, elements, requests, tasks, flush, context,
    style: () => style, full: () => full, parts, observer: () => observer,
    queries: () => queries, scans: () => fullScans, slow(ms) { slow = ms; }, visits: () => visits,
    listeners: () => [...docEvents, ...winEvents].filter(([, f]) => f.size).map(([n]) => n).sort(),
    mutate(nodes = []) {if (observer?.active) observer.callback([{addedNodes: nodes}]);},
    emitDoc(n) {if (n === 'DOMContentLoaded') doc.readyState = 'interactive'; emit(docEvents, n);},
    emitWin(n, event) {if (n === 'load') doc.readyState = 'complete'; emit(winEvents, n, event);},
    message: async m => {for (const f of messages) await f(m);},
    finish: () => finishLoad?.(),
    async advance(ms) {
      const end = now + ms;
      while (true) {
        const due = [...tasks].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
        if (!due) break;
        const [id, t] = due; now = t.at; tasks.delete(id); t.f(); await flush();
      }
      now = end; await flush();
    },
  };
}
const p = {prehide: '#cookie-cmp', selectors: ['#cmp'], chains: [], named: new Map(), namedChains: new Map(), gated: new Map(), gatedChains: new Map(), apis: ['Cookiebot', '__cmp'], eager: false, textFallback: true, admiralText: true};
// Execute real empty-rules plans: keep a lightweight dynamic watch rather than
// returning null (late CMPs still need to work), but never plan/request a load
// merely because ordinary text mentions cookies.
for (const mainFrame of [true, false]) {
  const plan = bootstrapPlan({v:1,s:[],r:[]}, 'https://example.com/', mainFrame);
  eq(plan.eager, false, 'empty rules + no signal = no eager load plan');
  eq(plan.textFallback, false, 'empty rules do not enable generic text fallback');
  const s = surface(plan); await s.flush();
  s.doc.body.children.push(s.node('This article explains cookies and consent preferences'));
  s.emitWin('load'); await s.advance(11000);
  eq(s.full(), false, 'empty rules + no dynamic signal = no load');
  eq(s.requests.filter(r => r === 'whimsyCookieLoad').length, 0, 'empty rules without a signal never request injection');
  s.mutate([s.node('Privacy choices: learn about cookies')]); await s.advance(500);
  eq(s.full(), false, 'empty rules + generic text mutation = no load');
  s.matches.add(plan.selectors[0]); s.mutate(); await s.advance(500);
  eq(s.full(), true, 'empty rules + dynamic DOM signal = load');
  for (const name of plan.apis) {
    const api = surface(plan); await api.flush();
    api.win.wrappedJSObject[name] = {}; api.emitWin('load'); await api.advance(500);
    eq(api.full(), true, 'empty rules + dynamic API signal = load');
  }
}
{
  const plan = bootstrapPlan(sourcepointCompact, sourcepointURL, false);
  const s = surface(plan); await s.flush(); await s.advance(500);
  eq(s.full(), true, 'empty rules + Sourcepoint URL signal = load');
}
{
  const s = surface(latePlan); await s.flush(); s.emitWin('load'); await s.advance(500);
  const frameSignal = latePlan.chains.find(selector => selector.includes('iframe[src*=cookie]'));
  ok(frameSignal, 'real cookieform-iframe chain is included');
  // Model the browser fixture: only its cross-origin iframe matches the
  // grouped query. No child document is accessible to the parent runner.
  const crossOrigin = {localName: 'iframe', contentDocument: null};
  s.elements.set(frameSignal, [crossOrigin]); s.mutate(); await s.advance(500);
  eq(s.full(), false, 'cross-origin CMP frame does not load the ordinary parent');
  eq(s.requests.filter(r => r === 'whimsyCookieLoad').length, 0, 'cross-origin chain host requests no parent injection');
  crossOrigin.contentDocument = {location: {origin: 'https://example.org'}};
  s.mutate(); await s.advance(500);
  eq(s.full(), false, 'a visible cross-origin document is still not a parent chain signal');
  const sameOrigin = {localName: 'iframe', contentDocument: {location: s.doc.location}};
  s.elements.set(frameSignal, [crossOrigin, sameOrigin]); s.mutate(); await s.advance(500);
  eq(s.full(), true, 'accessible chain match survives a cross-origin first result');
}

{
  const s = surface(latePlan); await s.flush(); s.emitWin('load'); await s.advance(500);
  eq(s.full(), false, 'real filtered late document starts lazy');
  // The Gecko parser companion verifies that this group matches the markup.
  s.matches.add(latePlan.selectors.find(s => s.includes('#cookie-notice,')));
  s.mutate([s.node('Accept Reject')]); await s.advance(499);
  eq(s.full(), false, 'late selector-only mutation observes the real throttle');
  await s.advance(1);
  eq(s.full(), true, 'real grouped late selector plan hands off after load');
  eq(s.requests.filter(r => r === 'whimsyCookieLoad').length, 1, 'late handoff requested once');
}
{
  const s = surface(p); await s.flush();
  ok(s.style().children[0].data.includes('opacity: 0 !important; z-index: -1 !important; pointer-events: none !important;'), 'prehide declarations');
  eq(JSON.stringify(s.observer().options), JSON.stringify({subtree: true, childList: true, attributes: false}), 'only childList observed');
  s.emitDoc('DOMContentLoaded'); await s.advance(500); eq(s.scans(), 1, 'one full scan at DOM ready');
  s.emitWin('load'); await s.advance(500); eq(s.scans(), 2, 'one full scan at load');
  await s.advance(60000);
  eq(s.full(), false, 'own prehide CSS never triggers the runner');
  eq(s.tasks.size, 0, 'CMP-free page has zero pending timers after load + 60s');
  eq(s.observer().active, false, 'observer disconnected at window end');
  eq(s.listeners(), ['pageshow'], 'only pageshow remains after expiry');
  const before = s.queries(); s.matches.add('#cmp'); s.mutate([s.node('cookies')]);
  s.emitDoc('DOMContentLoaded'); s.emitWin('load'); await s.advance(5000);
  eq(s.queries(), before, 'expired page does no checks'); eq(s.tasks.size, 0, 'expired events schedule nothing');
  s.emitWin('pageshow', {persisted: false}); eq(s.observer().active, false, 'ordinary pageshow does not restart');
  s.emitWin('pageshow', {persisted: true}); await s.advance(500);
  eq(s.full(), true, 'BFCache restore restarts bounded detection'); eq(s.tasks.size, 0, 'successful handoff cancels timers');
  eq(s.listeners(), [], 'successful handoff removes all listeners');
}
{
  const s = surface(p); await s.flush(); s.emitWin('load');
  await s.advance(500); eq(s.queries(), 1, 'initial load check');
  await s.advance(999); eq(s.queries(), 1, 'first checkpoint waits for trailing edge');
  await s.advance(1); eq(s.queries(), 2, '+1s checkpoint checked at +1.5s');
  await s.advance(2000); eq(s.queries(), 3, '+3s checkpoint checked at +3.5s');
  await s.advance(7000); eq(s.queries(), 4, '+10s checkpoint checked at +10.5s');
  await s.advance(49499); eq(s.queries(), 4, 'no idle polling or other checks');
  eq(s.observer().active, true, 'late mutation chance remains until +60s');
  await s.advance(1); eq(s.tasks.size, 0, 'exact +60s expiry');
}
{
  const s = surface(p); await s.flush(); s.emitWin('load'); await s.advance(11000);
  s.matches.add('#cmp'); s.mutate(); await s.advance(500);
  eq(s.full(), true, 'late mutation still loads during 60s window');
}
{
  const s = surface(null); await s.flush(); eq(s.tasks.size, 0, 'empty plan no timers');
  eq(s.listeners(), [], 'empty plan no listeners'); eq(s.observer(), undefined, 'empty plan no observer');
}
{
  const s = surface(p, {deferLoad: true}); await s.flush(); s.matches.add('#cmp');
  s.emitDoc('DOMContentLoaded'); s.mutate(); await s.advance(500); s.mutate(); await s.advance(500);
  eq(s.requests.filter(r => r === 'whimsyCookieLoad').length, 1, 'pending load coalesced');
  s.finish(); await s.flush(); eq(s.full(), true, 'pending injection completes'); eq(s.tasks.size, 0, 'handoff cancels timers');
}
for (const api of p.apis) {
  const s = surface(p); await s.flush(); s.emitWin('load'); await s.advance(500);
  s.win.wrappedJSObject[api] = {}; await s.advance(999); eq(s.full(), false, api + ' has no polling');
  await s.advance(1); eq(s.full(), true, api + ' found at load checkpoint');
}
{
  const s = surface(p); await s.flush(); await s.advance(500);
  s.doc.body.children.push(s.node('cookies')); s.mutate([s.node('ordinary update')]); await s.advance(500);
  eq(s.full(), false, 'mutations never reread existing page text'); eq(s.scans(), 0, 'no full text scans on mutations');
  s.mutate([s.node('This site uses cookies')]); await s.advance(499); eq(s.full(), false, '500ms trailing delay');
  await s.advance(500); eq(s.parts, [], 'a known notice gets a second pass');
  await s.advance(30000); eq(s.parts, [], 'the fallback waits for the whole page');
  s.emitDoc('DOMContentLoaded'); await s.advance(500);
  eq(s.parts, ['fallback'], 'added cookie text brings in the fallback');
  eq(s.observer().options.attributes, true, 'a mentioning page is watched for attributes too');
  eq(s.full(), false, 'cookie text alone never loads the rule runner');
}
{
  const s = surface(p); await s.flush(); await s.advance(500);
  s.mutate([s.node('x'.repeat(20480) + ' cookies')]); await s.advance(500);
  eq(s.full(), false, 'added text capped at 20 KiB');
  const large = s.node('', Array.from({length: 2000}, () => s.node('', [], 'DIV')), 'DIV');
  const before = s.visits(); s.mutate([large]); await s.advance(500);
  ok(s.visits() - before <= 512, 'added subtree traversal bounded');
}
{
  const s = surface(p); await s.flush(); await s.advance(500);
  const before = s.queries();
  for (let i = 0; i < 50; i++) {s.mutate([s.node('update')]); await s.advance(10);}
  eq(s.queries() - before, 1, 'busy mutations check once per 500ms');
}
{
  const s = surface({...p, selectors: ['xpath//div']}); await s.flush(); s.matches.add('xpath//div');
  s.mutate(); await s.advance(500); eq(s.full(), true, 'XPath signal');
}
{
  // Each check of this page takes 200 ms, so they run at most every 2 s.
  const s = surface(p); await s.flush(); s.emitWin('load'); s.slow(200); await s.advance(500);
  const before = s.queries();
  for (let i = 0; i < 200; i++) {s.mutate([s.node('update')]); await s.advance(100);}
  eq(s.queries() - before, 10, 'checks take at most a tenth of the time');
  s.slow(0); s.matches.add('#cmp'); s.mutate(); await s.advance(2000);
  eq(s.full(), true, 'a slow page still finds its notice');
}
// Signals that need a name are tried only when an element carries it, whatever
// its case, among any others, and whether it was there at first or added later.
for (const [attribute, value] of [['class', 'one\tCMP two'], ['id', 'cmp']]) {
  const named = {...p, selectors: [], named: new Map([['cmp', ['#cmp']], ['gone', ['#gone']]])};
  const s = surface(named); await s.flush(); s.emitWin('load'); await s.advance(500);
  s.matches.add('#cmp');
  s.elements.set(`[${attribute}]`, [{getAttribute: () => 'cmps other'}]); s.mutate(); await s.advance(500);
  eq(s.queries(), 0, 'no name on the page = no signal query'); eq(s.full(), false, 'no name = no load');
  s.elements.set(`[${attribute}]`, [{getAttribute: () => 'other'}, {getAttribute: () => value}]);
  s.mutate(); await s.advance(500);
  eq(s.queries(), 1, 'only the named signal is tried'); eq(s.full(), true, 'the named signal loads');
}
{
  const s = surface({...p, selectors: [], namedChains: new Map([['host', ['#host']]])}); await s.flush();
  s.elements.set('[id]', [{getAttribute: () => 'host'}]);
  s.elements.set('#host', [{localName: 'iframe', contentDocument: null}]); s.mutate(); await s.advance(500);
  eq(s.full(), false, 'a named chain keeps its frame check');
  s.elements.set('#host', [{localName: 'div'}]); s.mutate(); await s.advance(500);
  eq(s.full(), true, 'a named chain the parent can read loads');
}
{
  const s = surface(p, {rejectLoad: true}); await s.flush(); s.matches.add('#cmp'); s.mutate(); await s.advance(500);
  eq(s.full(), false, 'denied load does not claim success'); eq(s.style(), null, 'denied load fails open');
  s.emitWin('pagehide'); eq(s.tasks.size, 0, 'pagehide cancels all timers');
  eq(s.listeners(), ['pageshow'], 'pagehide retains only resume listener'); eq(s.observer().active, false, 'pagehide disconnects observer');
}
{
  const s = surface(p); await s.flush(); s.emitWin('load'); s.emitWin('pagehide');
  eq(s.tasks.size, 0, 'pagehide cancels prehide, throttle, checkpoints, and expiry');
  eq(s.style(), null, 'pagehide removes unowned prehide CSS');
  eq(s.observer().active, false, 'pagehide disconnects ordinary page observer');
  eq(s.listeners(), ['pageshow'], 'ordinary pagehide keeps only BFCache resume');
}
for (const event of ['DOMContentLoaded', 'load']) {
  const s = surface(p); await s.flush(); s.doc.body.children.push(s.node('This site uses cookies'));
  if (event === 'load') s.emitWin(event); else s.emitDoc(event);
  await s.advance(1000); eq(s.parts, ['fallback'], event + ' full text check finds existing fallback notice');
}
// A page that mentions cookies stays watched: a signal brings in the rest once.
{
  const s = surface(p); await s.flush(); s.doc.body.children.push(s.node('cookies')); s.emitWin('load');
  await s.advance(1000); eq(s.parts, ['fallback'], 'mention loads the fallback only');
  const scans = s.scans();
  s.mutate([s.node('more about cookies')]); await s.advance(20000);
  eq(s.parts, ['fallback'], 'the fallback loads once');
  s.emitWin('pagehide'); s.emitWin('pageshow', {persisted: true}); await s.advance(1500);
  eq(s.parts, ['fallback'], 'BFCache restore keeps the fallback it has');
  ok(s.scans() - scans <= 1, 'mentioning cookies adds no full text reads');
  s.matches.add('#cmp'); s.mutate(); await s.advance(500);
  eq(s.parts, ['fallback', 'rest'], 'a late signal adds only the rule runner');
  eq(s.full(), true, 'late signal hands off'); eq(s.tasks.size, 0, 'late handoff cancels timers');
}
{
  const s = surface(p); await s.flush(); s.doc.body.children.push(s.node('cookies')); s.emitWin('load');
  await s.advance(500); s.matches.add('#cmp'); await s.advance(500);
  eq(s.parts, ['all'], 'a signal at the second pass loads everything at once');
}
{
  const s = surface(p, {rejectLoad: true}); await s.flush(); s.doc.body.children.push(s.node('cookies')); s.emitWin('load');
  await s.advance(10000);
  ok(s.parts.length > 0 && s.parts.length <= 5, 'a denied fallback is retried only at the next checks');
  await s.advance(120000); eq(s.tasks.size, 0, 'a denied fallback still expires');
}
{
  const s = surface({...p, admiralText: false}); await s.flush(); s.doc.body.children.push(s.node('cookies')); s.emitWin('load');
  await s.advance(1000);
  for (let i = 0; i < 40; i++) {await s.advance(50000); if (s.observer().active) s.mutate([s.node('x')]);}
  eq(s.observer().active, false, 'changes keep a mentioning page watched only so many times');
  eq(s.tasks.size, 0, 'then it expires');
}
// Text is read without scripts, styles, and noscript, once a page is ready.
for (const [nodeName, wanted] of [['SCRIPT', []], ['STYLE', []], ['NOSCRIPT', []], ['P', ['fallback']]]) {
  const s = surface(p); await s.flush();
  s.doc.body.children.push(s.node('', [s.node('', [s.node('cookies')], 'B')], nodeName)); s.emitWin('load');
  await s.advance(1000); eq(s.parts, wanted, nodeName + ' text');
}
// A signal without a name is tried only when its tag or attribute is there.
for (const [key, chain] of [['gated', false], ['gatedChains', true]]) {
  const s = surface({...p, selectors: [], [key]: new Map([['[data-cc]', ['[data-cc] button']], ['cc-box', ['cc-box']]])});
  await s.flush(); s.matches.add('[data-cc] button'); s.mutate(); await s.advance(500);
  eq(s.queries(), 2, 'only the gates are tried'); eq(s.full(), false, 'no gate = no load');
  s.matches.add('[data-cc]'); s.mutate(); await s.advance(500);
  eq(s.full(), true, key + ' loads behind its gate');
}
// Execute the actual browser-test instrumentation, including its test-only timing message.
{
  const test = fs.readFileSync('src/zen/whimsy/tests/browser_whimsy_cookie_banners.js', 'utf8');
  const files = {'bootstrap.js': source};
  vm.runInNewContext(test.slice(test.indexOf('  files["bootstrap.js"] ='), test.indexOf('  files["autoconsent/content.js"] =')), {files});
  const s = surface(p, {code: files['bootstrap.js']}); await s.flush(); s.emitWin('load');
  await s.message({type: 'testWatchTiming', checks: [100, 200, 300], end: 800}); await s.advance(800);
  eq(s.tasks.size, 0, 'test timing override cancels real timers');
  const snapshot = s.context.whimsyCookieWatchSnapshot();
  eq(snapshot.pendingTimers, 0, 'browser probe reports no pending timers');
  eq(snapshot.observing, false, 'browser probe reports native observer disconnected');
  eq(snapshot.active, false, 'browser probe reports expired window');
}
// Run the actual addon bundle, including init/start/findCmp/detectPopup/optOut,
// with DOM geometry and extension transport stubs. No load event is dispatched
// to the complete document. Compare its result with a document_start injection.
async function runContent(readyState, frameFixture = false) {
  let now = 0, next = 1, answered = false;
  const timers = new Map(), listeners = new Map(), reports = [], messages = [];
  const events = new Map();
  class Style { constructor() {this.innerText = '';} remove() {styles.delete(this.id);} }
  const styles = new Map();
  const html = {appendChild(s) {styles.set(s.id, s);}, innerText: 'Accept Reject'};
  const button = {offsetParent: html, click() {answered = true;}};
  const popup = {offsetParent: html};
  const doc = {readyState, documentElement: html, head: html, activeElement: null,
    createElement() {return new Style();},
    querySelector(s) {return styles.get(s.replace(/^style#|^#/, '')) || null;},
    querySelectorAll(s) {
      if (s === 'html') return [html];
      if (frameFixture && !answered && ['#consent #btn-accept-necessary',
        '#consent-dialog #btn-accept-necessary'].includes(s)) return [button];
      if (frameFixture) return [];
      if (!answered && ['#cookie-notice :is(#cn-refuse-cookie, #cn-close-notice)',
        '#cookie-notice #cn-refuse-cookie'].includes(s)) return [button];
      if (!answered && s === '#cookie-notice.cookie-notice-visible #cn-notice-buttons') return [popup];
      return [];
    },
  };
  const background = fs.readFileSync(base + 'background.js', 'utf8');
  const config = vm.runInNewContext(background.slice(background.indexOf('const CONFIG'),
    background.indexOf('let rulesPromise')) + '; CONFIG;');
  const url = frameFixture ? 'https://example.org/browser/zen/whimsy/tests/cookie_banner_frame.html?probe=test' : lateURL;
  let compact = lateCompact;
  if (frameFixture) {
    // Execute the browser test's exact test-only URL mapping, then use the
    // real filter and runner to verify the replacement fixture's rule steps.
    const test = fs.readFileSync('src/zen/whimsy/tests/browser_whimsy_cookie_banners.js', 'utf8');
    const files = {'autoconsent/compact-rules.json': JSON.stringify(all)};
    vm.runInNewContext(test.slice(test.indexOf('  const fixtureRules ='),
      test.indexOf('  const manifest =')), {files, ok});
    compact = filterCompactRules(JSON.parse(files['autoconsent/compact-rules.json']), {url, mainFrame: false});
    eq(compact.r.map(r => r[1]), ['truecaller'], 'local frame fixture retains only the current frame rule');
  }
  const context = {document: doc, location: {href: url}, crypto: {randomUUID: () => 'test-' + next++},
    HTMLStyleElement: Style, HTMLElement: class {}, URL, console,
    setTimeout(f, ms) {const id = next++; timers.set(id, {f, at: now + ms}); return id;},
    clearTimeout(id) {timers.delete(id);},
    MutationObserver: class {observe() {} disconnect() {}},
    addEventListener(n, f) {events.set(n, f);}, removeEventListener(n) {events.delete(n);},
    getComputedStyle() {return {position: 'static', display: 'block'};},
  };
  context.window = context; context.top = frameFixture ? {} : context;
  const deliver = m => context.setTimeout(() => {for (const f of listeners.values()) f(m);}, 0);
  context.chrome = {runtime: {
    onMessage: {addListener(f) {listeners.set(f, f);}}, connect() {},
    async sendMessage(m) {
      messages.push(m.type);
      if (m.type === 'report') reports.push(JSON.parse(JSON.stringify(m.state)));
      if (m.type === 'init') deliver({type: 'initResp', config, rules: {compact}});
      if (m.type === 'eval') deliver({type: 'evalResp', id: m.id, result: false});
    },
  }};
  vm.runInNewContext(fs.readFileSync(base + 'autoconsent/content.js', 'utf8'), context);
  const flush = async () => {for (let i = 0; i < 100; i++) await Promise.resolve();};
  await flush();
  for (let i = 0; i < 100 && !answered; i++) {
    const due = [...timers].sort((a,b) => a[1].at - b[1].at)[0];
    if (!due || due[1].at > 5000) break;
    const [id,t] = due; timers.delete(id); now = t.at; t.f(); await flush();
    if (readyState === 'loading' && events.has('DOMContentLoaded')) {
      doc.readyState = 'interactive'; events.get('DOMContentLoaded')(); await flush();
    }
  }
  ok(answered, readyState + ': actual vendored bundle clicks Reject with the real filtered rules');
  ok(reports.some(s => s.findCmpAttempts === 1), readyState + ': first findCmp pass started');
  ok(reports.some(s => s.detectedCmps.includes(frameFixture ? 'truecaller' : 'dfactory-cookie-notice')),
    readyState + ': expected CMP detected');
  ok(reports.some(s => s.lifecycle === 'runningOptOut'), readyState + ': rule optOut started');
  eq(events.has('load'), false, readyState + ': runner never waits for a load event');
}
await runContent('loading');
await runContent('complete');
await runContent('complete', true);

// Run the real background module with an API stub to check document targeting.
const sent=[],injected=[];let listener;
globalThis.browser={runtime:{getURL:s=>'test:'+s,onMessage:{addListener:f=>listener=f},onConnect:{addListener(){}}},tabs:{async sendMessage(...args){sent.push(args)}},scripting:{async executeScript(args){injected.push(args);return[{result:true}]}}};
globalThis.fetch=async()=>({json:async()=>all});
let background=fs.readFileSync(base+'background.js','utf8').replace(/from "(\.\/[^\"]+)"/g,(_,path)=>'from '+JSON.stringify(pathToFileURL(base+path).href));
await import('data:text/javascript;base64,'+Buffer.from(background).toString('base64'));
const sender={tab:{id:12},frameId:3,documentId:'frame-document',url:'https://example.com/'};
eq(filterCompactRules(all, {url: sender.url, mainFrame: false}).r.length, 0, 'injection regression uses an empty declarative ruleset');
const framePlan = await listener({type:'whimsyCookieBootstrap'}, sender);
eq(framePlan.eager, false, 'background returns a lazy dynamic-only frame plan');
eq(framePlan.textFallback, false, 'background keeps empty-rule generic text fallback disabled');
const parentPlan = await listener({type:'whimsyCookieBootstrap'}, {...sender, frameId:0, url:lateURL});
ok(parentPlan.named.has('cookie-notice') && parentPlan.namedChains.size,
  'background files signals under the names they need');
ok(parentPlan.gated.size && [...parentPlan.gatedChains.values()].flat().some(selector => selector.includes('iframe[src*=cookie]')), 'background preserves grouped chain signals separately');
await listener({type:'whimsyCookieLoad',part:'all'},sender);
eq(injected[0].target,{tabId:12,documentIds:['frame-document']},'full scripts pinned to document, not reused frameId');
eq(injected[0].files,['fallback.js','autoconsent/content.js'],'fallback precedes Autoconsent');eq(injected[0].injectImmediately,true,'early injection requested');
const switches=()=>sent.splice(0).map(args=>args[1]);switches();
await listener({type:'whimsyCookieLoad',part:'fallback'},sender);
eq(injected.at(-1).files,['fallback.js'],'fallback alone');eq(switches(),[{type:'whimsyCookieFallback',enabled:true}],'fallback starts watching');
await listener({type:'whimsyCookieLoad',part:'rest'},sender);
eq(injected.at(-1).files,['autoconsent/content.js'],'fallback is never injected twice');eq(switches(),[],'Autoconsent itself reports whether a known CMP takes over');
ok(background.includes('heuristicMode: "off"'), 'Autoconsent looks only for known CMPs, so it needs a signal');
for(const bad of [{...sender,documentId:undefined},{...sender,url:'about:blank'}]){await assert.rejects(listener({type:'whimsyCookieLoad',part:'rest'},bad));checks++;}
eq(switches(),[],'an ineligible document is never messaged');
console.log(`PASS ${checks} assertions: vendored signal coverage, lazy bootstrap, timers, fallback/API/XPath signals, and document-targeted injection`);
