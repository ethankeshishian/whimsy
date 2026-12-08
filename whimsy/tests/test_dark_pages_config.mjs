// Run without Gecko: node whimsy/tests/test_dark_pages_config.mjs
// Exercise the real controller's lifecycle, including a retained authored
// Boost, stale actor records, discarded contexts, and independent subframes.
import assert from "node:assert/strict";
import {
  beginDarkPage, setAdaptiveDarkPage, darkPagesInversion, endDarkPage,
} from "../../src/zen/whimsy/WhimsyDarkPagesConfig.sys.mjs";

let checks = 0;
function equal(actual, expected, message) {
  assert.deepEqual(actual, expected, message);
  checks++;
}
function context(id, inverted = false) {
  return { id, isZenBoostsInverted: inverted, isWhimsyAdaptiveDark: false,
    prefersColorSchemeOverride: "none", isDiscarded: false };
}
function flags(bc) {
  return [bc.isWhimsyAdaptiveDark, bc.isZenBoostsInverted];
}

const bc = context(1);
const record = beginDarkPage(bc);
equal(flags(bc), [false, false], "Starting an original page enables neither gate");
setAdaptiveDarkPage(record, true);
equal(flags(bc), [true, true], "Generation enables both native gates");
bc.isZenBoostsInverted = darkPagesInversion(bc, false);
equal(flags(bc), [true, true], "Late no-Boost result cannot remove either gate");
bc.isZenBoostsInverted = darkPagesInversion(bc, true);
setAdaptiveDarkPage(record, false);
equal(flags(bc), [false, true], "An authored Boost survives while image adaptation stops");
setAdaptiveDarkPage(record, true);
equal(flags(bc), [true, true], "Adaptation can restart with inversion already enabled");
bc.isZenBoostsInverted = darkPagesInversion(bc, false);
setAdaptiveDarkPage(record, false);
equal(flags(bc), [false, false], "Removing both sources clears both flags");
setAdaptiveDarkPage(record, true);
bc.prefersColorSchemeOverride = "dark";
endDarkPage(record);
equal(flags(bc), [false, false], "Actor teardown restores original image paint");
equal(bc.prefersColorSchemeOverride, "none", "Actor teardown restores the original preference");
equal(darkPagesInversion(bc, true), true, "After teardown, normal Boost handling resumes");

const boosted = context(2, true);
const first = beginDarkPage(boosted);
setAdaptiveDarkPage(first, true);
const replacement = beginDarkPage(boosted);
equal(flags(boosted), [false, true], "Replacement actor preserves authored inversion, clearing old adaptation");
setAdaptiveDarkPage(replacement, true);
endDarkPage(first);
equal(flags(boosted), [true, true], "Stale teardown cannot clear a newer actor's native gate");
setAdaptiveDarkPage(first, false);
equal(flags(boosted), [true, true], "A stale configuration cannot clear a newer actor");
endDarkPage(replacement);
equal(flags(boosted), [false, true], "Final teardown still preserves the authored Boost");

const parent = context(3);
const child = context(4);
const parentRecord = beginDarkPage(parent);
const childRecord = beginDarkPage(child);
setAdaptiveDarkPage(parentRecord, true);
equal(flags(child), [false, false], "A native-dark child doesn't inherit the parent's artwork decision");
setAdaptiveDarkPage(childRecord, true);
setAdaptiveDarkPage(parentRecord, false);
equal(flags(child), [true, true], "Child actor owns its generated-dark decision independently");
endDarkPage(childRecord);
endDarkPage(parentRecord);

const gone = context(5);
const goneRecord = beginDarkPage(gone);
gone.isDiscarded = true;
Object.defineProperty(gone, "isWhimsyAdaptiveDark", {
  get: () => false, set: () => { throw new Error("Cannot mutate a discarded context"); },
});
Object.defineProperty(gone, "isZenBoostsInverted", {
  get: () => false, set: () => { throw new Error("Cannot mutate a discarded context"); },
});
setAdaptiveDarkPage(goneRecord, true);
endDarkPage(goneRecord);
equal(flags(gone), [false, false], "Discarded contexts are never written");
console.log(`Dark pages configuration: ${checks} assertions passed`);
