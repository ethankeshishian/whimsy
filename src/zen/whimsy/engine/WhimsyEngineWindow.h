/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// W32 engine seam: the window-level pieces an engine tab service needs, the
// same for every engine (they came out of nsWhimsyWebKit.mm). Objective-C++
// only.

#ifndef mozilla_whimsy_WhimsyEngineWindow_h
#define mozilla_whimsy_WhimsyEngineWindow_h

#import <Cocoa/Cocoa.h>

#include <cstdint>
#include <vector>

#include "nsString.h"

class mozIDOMWindowProxy;

namespace whimsy {

// The Gecko ChildView of a chrome window, or nil.
NSView* ChildViewForWindow(mozIDOMWindowProxy* aWindow);

// Only our clipping host is managed here. WKWebView and CEF own their
// descendant layers and receive AppKit's backing-property notifications.
void UpdateEngineHostScale(NSView* aHost);
void EngineViewInfo(NSView* aHost, NSView* aPage, NSView* aChild,
                    nsAString& aOut);

// Reads back what the window server shows for a rect of aWindow (CSS pixels,
// relative to the window's content) as JSON {r, g, b, a, min, max}.
nsresult SampleWindowColor(mozIDOMWindowProxy* aWindow, double aX, double aY,
                           double aWidth, double aHeight, nsAString& aOut);

// One engine page shown below Gecko's view: its rounded rect in the
// ChildView, and the in-window overlays Whimsy keeps above it.
struct OverlayRect {
  NSRect mRect = NSZeroRect;
  CGFloat mRadius = 0;
};

struct EngineHole {
  NSRect mRect = NSZeroRect;
  CGFloat mRadius = 0;
  // Overlays Gecko draws and takes clicks for.
  std::vector<OverlayRect> mExclusions;
  // Areas Gecko takes clicks for but doesn't draw over the page: native
  // popup windows, or a tab-modal prompt's overlay, which makes the whole
  // page modal while the prompt's box (in mExclusions) is the only part drawn.
  std::vector<NSRect> mHitOnly;
};

// Parses the exclusion list WhimsyEngineTabs sends with a page's frame:
// [[x, y, width, height], ...] in ChildView coordinates, where an entry with
// a fifth element "hit" is hit-test only, or a number is the corner radius.
void ParseExclusions(const nsAString& aJson, std::vector<OverlayRect>& aDrawn,
                     std::vector<NSRect>& aHitOnly);

// Sets the holes aOwner (one per engine service) has in aChildView, then
// rebuilds the ChildView's hit-test holes and paint mask from every owner's.
// An empty list drops the owner's holes.
void SetWindowHoles(NSView* aChildView, const void* aOwner,
                    std::vector<EngineHole>&& aHoles);

// Installs the ChildView hit-test override the holes need.
void EnsureChildViewHitTestInstalled(NSView* aChildView);

struct ReservedShortcut {
  nsString mKey;
  uint16_t mKeyCode = 0;
  bool mCtrl = false;
  bool mShift = false;
  bool mAlt = false;
  bool mMeta = false;
};

// The JSON list WhimsyEngineTabs sends ([{key, keyCode, ctrl, shift, alt,
// meta}]).
std::vector<ReservedShortcut> ParseReservedShortcuts(const nsAString& aJson);

// Whether a key down belongs to Whimsy rather than the focused engine page.
bool MatchesReservedShortcut(const std::vector<ReservedShortcut>& aShortcuts,
                             NSEvent* aEvent);

// Finds the engine page holding focus in aWindow: its ChildView and reserved
// shortcuts. Returns false when that engine has none focused there.
using FocusedEngineTabFinder =
    bool (*)(NSWindow* aWindow, NSView** aChildView,
             const std::vector<ReservedShortcut>** aShortcuts);

// Starts the one key monitor (once) and adds aFinder to it. A reserved
// shortcut pressed in a focused engine page goes to Gecko's ChildView
// instead. The monitor is removed at shutdown.
void EnsureKeyMonitor(FocusedEngineTabFinder aFinder);

// Actual mouse downs delivered to an engine's native subtree bypass Gecko's
// DOM focus handlers. Called after AppKit delivers the click, with its hit
// view retained for that turn. The engine checks visibility/current native
// focus and notifies its tab listener to reconcile chrome focus. Chrome
// overlays/popups are excluded by the window's real native hit test.
using EnginePageClickHandler = bool (*)(NSView* aHit);
void EnsurePageClickMonitor(EnginePageClickHandler aHandler);

// Engine callbacks can receive keys without the AppKit local monitor. Use
// the same reservation policy, focus guard, and event-local dispatch marker.
bool ForwardReservedKey(NSView* aChildView, NSView* aHost,
                        const std::vector<ReservedShortcut>& aShortcuts,
                        NSEvent* aEvent);

// Only call after the engine declines a key. Dispatch directly to ChildView
// once, without re-entering AppKit/the engine. Reject stale native focus.
// Declined edit keys use the window's focus-gated engine command controller.
bool ForwardUnhandledKey(NSView* aChildView, NSView* aHost, NSEvent* aEvent);

// W32 gaps: macOS's spell checker, which both engines check spelling with.
// The languages it has and the one it checks in, as JSON {list, current}
// of BCP 47 codes.
void SpellLanguagesJson(nsAString& aOut);
// Checks in the first of a JSON list of codes; an empty list lets macOS
// pick the language as one types.
void SetSpellLanguages(const nsAString& aJson);
// Add to Dictionary, as Safari does: macOS learns the word. Records it as
// Whimsy's when macOS didn't know it yet; aLearn false only records, for an
// engine that has macOS learn it itself (Chromium).
void LearnSpellingWord(const nsAString& aWord, bool aLearn);
// Undo Add to Dictionary: takes a word back out only if Whimsy added it.
void UnlearnSpellingWord(const nsAString& aWord);

}  // namespace whimsy

#endif  // mozilla_whimsy_WhimsyEngineWindow_h
