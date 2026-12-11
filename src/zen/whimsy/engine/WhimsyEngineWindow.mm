/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// W32 engine seam: the window helpers every engine tab service shares (moved
// whole from nsWhimsyWebKit.mm).

#include "WhimsyEngineWindow.h"

#import <QuartzCore/QuartzCore.h>
#include <dlfcn.h>
#import <objc/message.h>
#import <objc/runtime.h>
#include <algorithm>
#include <cmath>

#include "mozilla/ClearOnShutdown.h"
#include "nsCOMPtr.h"
#include "nsCocoaUtils.h"
#include "nsIBaseWindow.h"
#include "nsIDocShell.h"
#include "nsIWidget.h"
#include "nsObjCExceptions.h"
#include "nsPIDOMWindow.h"
#include "nsPIDOMWindowInlines.h"

using namespace mozilla;

namespace whimsy {

namespace {

static NSView* WhimsyChildViewHitTestIMP(NSView* self, SEL _cmd,
                                         NSPoint aPoint) {
  struct objc_super sup = {self, [self superclass]};
  NSView* hit =
      ((NSView * (*)(struct objc_super*, SEL, NSPoint)) objc_msgSendSuper)(
          &sup, _cmd, aPoint);
  if (hit == self) {
    NSArray<NSValue*>* holes =
        objc_getAssociatedObject(self, @selector(whimsyNativeHoles));
    if (holes.count) {
      NSPoint local = [self convertPoint:aPoint fromView:[self superview]];
      for (NSValue* val in holes) {
        if (NSPointInRect(local, [val rectValue])) {
          return nil;
        }
      }
    }
  }
  return hit;
}

}  // namespace

void EnsureChildViewHitTestInstalled(NSView* aChildView) {
  if (!aChildView) {
    return;
  }
  Class cls = [aChildView class];
  IMP childImp = [cls instanceMethodForSelector:@selector(hitTest:)];
  IMP viewImp = [NSView instanceMethodForSelector:@selector(hitTest:)];
  if (childImp == viewImp) {
    class_addMethod(cls, @selector(hitTest:), (IMP)WhimsyChildViewHitTestIMP,
                    "@@:{CGPoint=dd}");
  }
}

namespace {

// Subtract an exclusion rectangle from a list of disjoint rectangles.
static std::vector<NSRect> SubtractRect(const std::vector<NSRect>& aRects,
                                        NSRect aExcl) {
  if (aExcl.size.width <= 0.5 || aExcl.size.height <= 0.5) {
    return aRects;
  }
  std::vector<NSRect> out;
  out.reserve(aRects.size() + 4);
  for (const NSRect& r : aRects) {
    if (!NSIntersectsRect(r, aExcl)) {
      out.push_back(r);
      continue;
    }
    NSRect inter = NSIntersectionRect(r, aExcl);
    // Top band
    if (inter.origin.y - r.origin.y > 0.5) {
      out.push_back(NSMakeRect(r.origin.x, r.origin.y, r.size.width,
                               inter.origin.y - r.origin.y));
    }
    // Bottom band
    if (NSMaxY(r) - NSMaxY(inter) > 0.5) {
      out.push_back(NSMakeRect(r.origin.x, NSMaxY(inter), r.size.width,
                               NSMaxY(r) - NSMaxY(inter)));
    }
    // Left middle band
    if (inter.origin.x - r.origin.x > 0.5 && inter.size.height > 0.5) {
      out.push_back(NSMakeRect(r.origin.x, inter.origin.y,
                               inter.origin.x - r.origin.x, inter.size.height));
    }
    // Right middle band
    if (NSMaxX(r) - NSMaxX(inter) > 0.5 && inter.size.height > 0.5) {
      out.push_back(NSMakeRect(NSMaxX(inter), inter.origin.y,
                               NSMaxX(r) - NSMaxX(inter), inter.size.height));
    }
  }
  return out;
}

// Every engine's holes, by ChildView (weak; owned by widget) and owner.
struct HoleOwner {
  NSView* mChildView = nil;
  const void* mOwner = nullptr;
  std::vector<EngineHole> mHoles;
};

static std::vector<HoleOwner>& HoleOwners() {
  // Never freed: the last engine page can drop its holes during shutdown.
  static auto* sOwners = new std::vector<HoleOwner>();
  return *sOwners;
}

// One finder per engine service.
static constexpr size_t kMaxKeyFinders = 4;
static FocusedEngineTabFinder gKeyFinders[kMaxKeyFinders] = {};
static size_t gKeyFinderCount = 0;
static id gKeyMonitor = nil;
static EnginePageClickHandler gPageClickHandlers[kMaxKeyFinders] = {};
static size_t gPageClickHandlerCount = 0;
static id gPageClickMonitor = nil;

// The engine's view (a WKWebView) sits below Gecko's view, and Gecko paints
// the window's backdrop (the space's theme gradient, the translucent dark
// default, grain, the inactive-window grey) across the whole window, page
// rect included. With nothing else done that paint lands on top of the page
// and dims or tints it. So while an engine page is showing, Gecko's view is
// masked: inside the page's rounded rect only the overlays Whimsy keeps above
// the page (the same exclusions the hit-test honours) are drawn, and
// everywhere else, or with no engine page showing, Gecko draws exactly as
// before.
static void UpdateHoleMask(NSView* aChildView,
                           const std::vector<const EngineHole*>& aShown) {
  CALayer* layer = aChildView.layer;
  if (!layer) {
    return;
  }
  [CATransaction begin];
  [CATransaction setDisableActions:YES];
  if (aShown.empty()) {
    layer.mask = nil;
  } else {
    CAShapeLayer* mask = [CAShapeLayer layer];
    mask.frame = layer.bounds;
    mask.contentsScale = aChildView.window.backingScaleFactor ?: 1.0;
    mask.fillRule = kCAFillRuleEvenOdd;
    CGMutablePathRef path = CGPathCreateMutable();
    // Reach well past the view's edges so a window that grows before the
    // next layout pass never has its new edge masked away.
    CGPathAddRect(
        path, nullptr,
        CGRectInset(NSRectToCGRect(
                        [aChildView convertRectToLayer:aChildView.bounds]),
                    -16384, -16384));
    for (const EngineHole* entry : aShown) {
      CGRect hole =
          NSRectToCGRect([aChildView convertRectToLayer:entry->mRect]);
      CGFloat radius = std::min({entry->mRadius, hole.size.width / 2,
                                 hole.size.height / 2});
      if (radius > 0) {
        CGPathAddRoundedRect(path, nullptr, hole, radius, radius);
      } else {
        CGPathAddRect(path, nullptr, hole);
      }
      for (const OverlayRect& excl : entry->mExclusions) {
        CALayer* keep = [CALayer layer];
        keep.frame = [aChildView convertRectToLayer:excl.mRect];
        keep.cornerRadius = std::min({excl.mRadius,
                                      keep.bounds.size.width / 2,
                                      keep.bounds.size.height / 2});
        keep.contentsScale = mask.contentsScale;
        keep.backgroundColor = CGColorGetConstantColor(kCGColorBlack);
        [mask addSublayer:keep];
      }
    }
    mask.path = path;
    CGPathRelease(path);
    layer.mask = mask;
  }
  [CATransaction commit];
}

}  // namespace

void UpdateEngineHostScale(NSView* aHost) {
  CGFloat scale = aHost.window.backingScaleFactor ?: 1.0;
  [CATransaction begin];
  [CATransaction setDisableActions:YES];
  aHost.layer.contentsScale = scale;
  aHost.layer.rasterizationScale = scale;
  // Clipping must not flatten WebKit's or Chromium's live layer tree at 1x.
  aHost.layer.shouldRasterize = NO;
  // Standalone mask layers do not inherit AppKit's scale updates. A window
  // can move between 1x and Retina without changing its point-sized frame.
  for (const HoleOwner& owner : HoleOwners()) {
    if (owner.mChildView.window != aHost.window) {
      continue;
    }
    CALayer* mask = owner.mChildView.layer.mask;
    mask.contentsScale = scale;
    for (CALayer* keep in mask.sublayers) {
      keep.contentsScale = scale;
    }
  }
  [CATransaction commit];
}

void EngineViewInfo(NSView* aHost, NSView* aPage, NSView* aChild,
                    nsAString& aOut) {
  NSRect backing = [aPage convertRectToBacking:aPage.bounds];
  CALayer* mask = aChild.layer.mask;
  NSDictionary* info = @{
    @"windowScale" : @(aHost.window.backingScaleFactor),
    @"hostScale" : @(aHost.layer.contentsScale),
    @"pageScale" : @(aPage.layer.contentsScale),
    @"hostRasterized" : @(aHost.layer.shouldRasterize),
    @"windowOcclusion" : @(aHost.window.occlusionState),
    @"hostFocusRing" : @(aHost.focusRingType),
    @"pageWidth" : @(aPage.bounds.size.width),
    @"pageHeight" : @(aPage.bounds.size.height),
    @"hostWidth" : @(aHost.bounds.size.width),
    @"hostHeight" : @(aHost.bounds.size.height),
    @"backingWidth" : @(backing.size.width),
    @"backingHeight" : @(backing.size.height),
    @"hasMask" : @(mask != nil),
    @"maskScale" : @(mask.contentsScale),
  };
  NSData* data = [NSJSONSerialization dataWithJSONObject:info options:0 error:nil];
  NSString* json = [[[NSString alloc] initWithData:data
                                         encoding:NSUTF8StringEncoding] autorelease];
  nsCocoaUtils::GetStringForNSString(json, aOut);
}

NSView* ChildViewForWindow(mozIDOMWindowProxy* aWindow) {
  if (!aWindow) {
    return nil;
  }
  nsCOMPtr<nsPIDOMWindowOuter> outer = nsPIDOMWindowOuter::From(aWindow);
  if (!outer) {
    return nil;
  }
  nsCOMPtr<nsIDocShell> docShell = outer->GetDocShell();
  nsCOMPtr<nsIBaseWindow> baseWin = do_QueryInterface(docShell);
  if (!baseWin) {
    return nil;
  }
  nsCOMPtr<nsIWidget> widget;
  baseWin->GetMainWidget(getter_AddRefs(widget));
  if (!widget) {
    return nil;
  }
  return (NSView*)widget->GetNativeData(NS_NATIVE_WIDGET);
}

nsresult SampleWindowColor(mozIDOMWindowProxy* aWindow, double aX, double aY,
                           double aWidth, double aHeight, nsAString& aOut) {
  NS_OBJC_BEGIN_TRY_BLOCK_RETURN;
  aOut.Truncate();
  NSView* childView = ChildViewForWindow(aWindow);
  NSWindow* window = [childView window];
  if (!childView || !window || aWidth < 1 || aHeight < 1 ||
      ![NSScreen screens].count) {
    return NS_ERROR_NOT_AVAILABLE;
  }
  // CGWindowListCreateImage is marked unavailable in newer SDKs but still
  // reads back the app's own windows without a Screen Recording grant.
  using CreateImageFn = CGImageRef (*)(CGRect, uint32_t, uint32_t, uint32_t);
  static CreateImageFn sCreateImage =
      (CreateImageFn)dlsym(RTLD_DEFAULT, "CGWindowListCreateImage");
  if (!sCreateImage) {
    return NS_ERROR_NOT_AVAILABLE;
  }
  NSRect inWindow =
      [childView convertRect:NSMakeRect(aX, aY, aWidth, aHeight) toView:nil];
  NSRect onScreen = [window convertRectToScreen:inWindow];
  CGFloat primaryTop = NSMaxY([[NSScreen screens][0] frame]);
  CGRect cgRect = CGRectMake(onScreen.origin.x, primaryTop - NSMaxY(onScreen),
                             onScreen.size.width, onScreen.size.height);
  const uint32_t kIncludingWindow = 1 << 3;    // kCGWindowListOptionIncludingWindow
  const uint32_t kIgnoreFraming = 1 << 0;      // kCGWindowImageBoundsIgnoreFraming
  const uint32_t kNominalResolution = 1 << 4;  // kCGWindowImageNominalResolution
  CGImageRef image =
      sCreateImage(cgRect, kIncludingWindow, (uint32_t)[window windowNumber],
                   kIgnoreFraming | kNominalResolution);
  if (!image) {
    return NS_ERROR_FAILURE;
  }
  size_t w = CGImageGetWidth(image);
  size_t h = CGImageGetHeight(image);
  if (!w || !h) {
    CGImageRelease(image);
    return NS_ERROR_FAILURE;
  }
  std::vector<uint8_t> pixels(w * h * 4, 0);
  CGColorSpaceRef srgb = CGColorSpaceCreateWithName(kCGColorSpaceSRGB);
  CGContextRef ctx = CGBitmapContextCreate(
      pixels.data(), w, h, 8, w * 4, srgb,
      kCGImageAlphaPremultipliedLast | kCGBitmapByteOrder32Big);
  CGColorSpaceRelease(srgb);
  if (!ctx) {
    CGImageRelease(image);
    return NS_ERROR_FAILURE;
  }
  CGContextDrawImage(ctx, CGRectMake(0, 0, w, h), image);
  CGContextRelease(ctx);
  CGImageRelease(image);

  double sum[4] = {0, 0, 0, 0};
  int lo = 255;
  int hi = 0;
  for (size_t i = 0; i < w * h; i++) {
    const uint8_t* px = &pixels[i * 4];
    double a = px[3];
    sum[3] += a;
    for (int c = 0; c < 3; c++) {
      int v = a > 0 ? (int)std::lround(std::min(255.0, px[c] * 255.0 / a)) : 0;
      sum[c] += v;
      lo = std::min(lo, v);
      hi = std::max(hi, v);
    }
  }
  double n = (double)(w * h);
  NSString* json = [NSString
      stringWithFormat:@"{\"r\":%.2f,\"g\":%.2f,\"b\":%.2f,\"a\":%.2f,"
                       @"\"min\":%d,\"max\":%d}",
                       sum[0] / n, sum[1] / n, sum[2] / n, sum[3] / n, lo, hi];
  nsCocoaUtils::GetStringForNSString(json, aOut);
  return NS_OK;
  NS_OBJC_END_TRY_BLOCK_RETURN(NS_ERROR_FAILURE);
}

// Rebuild the associated array of hit-test hole rects on a ChildView from
// every engine's visible "below"-mode pages attached to it, subtracting each
// page's open in-window overlay exclusion rects.
void SetWindowHoles(NSView* aChildView, const void* aOwner,
                    std::vector<EngineHole>&& aHoles) {
  if (!aChildView) {
    return;
  }
  auto& owners = HoleOwners();
  auto it = std::find_if(owners.begin(), owners.end(), [&](const HoleOwner& o) {
    return o.mChildView == aChildView && o.mOwner == aOwner;
  });
  if (aHoles.empty()) {
    if (it != owners.end()) {
      owners.erase(it);
    }
  } else if (it != owners.end()) {
    it->mHoles = std::move(aHoles);
  } else {
    owners.push_back(HoleOwner{aChildView, aOwner, std::move(aHoles)});
  }

  EnsureChildViewHitTestInstalled(aChildView);
  NSMutableArray<NSValue*>* holes = [NSMutableArray array];
  std::vector<const EngineHole*> shown;
  for (const HoleOwner& owner : owners) {
    if (owner.mChildView != aChildView) {
      continue;
    }
    for (const EngineHole& hole : owner.mHoles) {
      if (NSIsEmptyRect(hole.mRect)) {
        continue;
      }
      shown.push_back(&hole);
      std::vector<NSRect> pieces = {hole.mRect};
      for (const OverlayRect& excl : hole.mExclusions) {
        pieces = SubtractRect(pieces, excl.mRect);
      }
      for (const NSRect& excl : hole.mHitOnly) {
        pieces = SubtractRect(pieces, excl);
      }
      for (const NSRect& piece : pieces) {
        if (piece.size.width > 0.5 && piece.size.height > 0.5) {
          [holes addObject:[NSValue valueWithRect:piece]];
        }
      }
    }
  }
  objc_setAssociatedObject(aChildView, @selector(whimsyNativeHoles),
                           holes.count ? holes : nil,
                           OBJC_ASSOCIATION_RETAIN_NONATOMIC);
  UpdateHoleMask(aChildView, shown);
}

void ParseExclusions(const nsAString& aJson, std::vector<OverlayRect>& aDrawn,
                     std::vector<NSRect>& aHitOnly) {
  aDrawn.clear();
  aHitOnly.clear();
  if (aJson.IsEmpty()) {
    return;
  }
  NSData* data = [nsCocoaUtils::ToNSString(aJson)
      dataUsingEncoding:NSUTF8StringEncoding];
  id parsed = data ? [NSJSONSerialization JSONObjectWithData:data
                                                     options:0
                                                       error:nil]
                   : nil;
  if (![parsed isKindOfClass:[NSArray class]]) {
    return;
  }
  for (id item in (NSArray*)parsed) {
    if (![item isKindOfClass:[NSArray class]] || [(NSArray*)item count] < 4) {
      continue;
    }
    NSArray* arr = (NSArray*)item;
    NSRect r = NSMakeRect([arr[0] doubleValue], [arr[1] doubleValue],
                          [arr[2] doubleValue], [arr[3] doubleValue]);
    if (r.size.width <= 0.5 || r.size.height <= 0.5) {
      continue;
    }
    bool hitOnly = arr.count >= 5 && [arr[4] isKindOfClass:[NSString class]] &&
                   [(NSString*)arr[4] isEqualToString:@"hit"];
    if (hitOnly) {
      aHitOnly.push_back(r);
    } else {
      CGFloat radius = arr.count >= 5 && [arr[4] isKindOfClass:[NSNumber class]]
                           ? std::max(0.0, [arr[4] doubleValue]) : 0;
      aDrawn.push_back(OverlayRect{r, radius});
    }
  }
}

std::vector<ReservedShortcut> ParseReservedShortcuts(const nsAString& aJson) {
  std::vector<ReservedShortcut> out;
  if (aJson.IsEmpty()) {
    return out;
  }
  NSString* jsonStr = nsCocoaUtils::ToNSString(aJson);
  NSData* data = [jsonStr dataUsingEncoding:NSUTF8StringEncoding];
  if (!data) {
    return out;
  }
  id parsed = [NSJSONSerialization JSONObjectWithData:data
                                              options:0
                                                error:nil];
  if (![parsed isKindOfClass:[NSArray class]]) {
    return out;
  }
  for (id item in (NSArray*)parsed) {
    if (![item isKindOfClass:[NSDictionary class]]) {
      continue;
    }
    NSDictionary* dict = (NSDictionary*)item;
    ReservedShortcut shortcut;
    id keyObj = dict[@"key"];
    if ([keyObj isKindOfClass:[NSString class]]) {
      nsCocoaUtils::GetStringForNSString([(NSString*)keyObj lowercaseString],
                                         shortcut.mKey);
    }
    id codeObj = dict[@"keyCode"];
    if ([codeObj respondsToSelector:@selector(unsignedShortValue)]) {
      shortcut.mKeyCode = [codeObj unsignedShortValue];
    }
    shortcut.mCtrl = [dict[@"ctrl"] boolValue];
    shortcut.mShift = [dict[@"shift"] boolValue];
    shortcut.mAlt = [dict[@"alt"] boolValue];
    shortcut.mMeta = [dict[@"meta"] boolValue];
    out.push_back(std::move(shortcut));
  }
  return out;
}

bool MatchesReservedShortcut(const std::vector<ReservedShortcut>& aShortcuts,
                             NSEvent* aEvent) {
  // CEF can label a native flagsChanged event as RAWKEYDOWN. AppKit's
  // character accessors raise for those events; only reserve real key downs.
  if (!aEvent || [aEvent type] != NSEventTypeKeyDown) {
    return false;
  }
  NSEventModifierFlags flags = [aEvent modifierFlags];
  bool cmd = (flags & NSEventModifierFlagCommand) != 0;
  bool ctrl = (flags & NSEventModifierFlagControl) != 0;
  bool opt = (flags & NSEventModifierFlagOption) != 0;
  bool shift = (flags & NSEventModifierFlagShift) != 0;
  unsigned short keyCode = [aEvent keyCode];
  NSString* chars =
      [[aEvent charactersIgnoringModifiers] lowercaseString] ?: @"";
  // Option can turn a bound letter into a composed character (e.g. ⌥C).
  // Compare the keyset's letter in the active layout without modifiers.
  NSString* bindingChars =
      [[aEvent charactersByApplyingModifiers:0] lowercaseString] ?: chars;
  nsAutoString keyStr;
  nsCocoaUtils::GetStringForNSString(chars, keyStr);
  nsAutoString bindingKeyStr;
  nsCocoaUtils::GetStringForNSString(bindingChars, bindingKeyStr);

  // Ctrl+Tab and Ctrl+Shift+Tab are always reserved for Whimsy tab switching.
  if (ctrl && !cmd && !opt && keyCode == 48) {
    return true;
  }

  // Only the browser-first bindings collected from Gecko's live keysets.
  for (const auto& s : aShortcuts) {
    if (s.mCtrl != ctrl || s.mShift != shift || s.mAlt != opt ||
        s.mMeta != cmd) {
      continue;
    }
    if (s.mKeyCode > 0 && s.mKeyCode == keyCode) {
      return true;
    }
    if (!s.mKey.IsEmpty() &&
        (s.mKey.Equals(keyStr) || s.mKey.Equals(bindingKeyStr))) {
      return true;
    }
  }

  return false;
}

static bool CanForwardEngineKey(NSView* aChildView, NSView* aHost,
                                NSEvent* aEvent) {
  NSWindow* window = [aHost window];
  NSResponder* first = [window firstResponder];
  if (!aChildView || !window || [aChildView window] != window ||
      [aEvent window] != window || [aEvent type] != NSEventTypeKeyDown ||
      ![first isKindOfClass:[NSView class]] ||
      ![(NSView*)first isDescendantOf:aHost]) {
    return false;
  }
  return true;
}

static void DispatchEngineKey(NSView* aChildView, NSEvent* aEvent) {
  // The AppKit monitor and engine callbacks can offer the same event.
  // Mark before entering Gecko, whose command can re-enter native dispatch.
  static const char kForwardedKey = 0;
  if (objc_getAssociatedObject(aEvent, &kForwardedKey)) {
    return;
  }
  objc_setAssociatedObject(aEvent, &kForwardedKey, @YES,
                           OBJC_ASSOCIATION_RETAIN_NONATOMIC);
  [aChildView keyDown:aEvent];
}

bool ForwardReservedKey(NSView* aChildView, NSView* aHost,
                        const std::vector<ReservedShortcut>& aShortcuts,
                        NSEvent* aEvent) {
  if (!CanForwardEngineKey(aChildView, aHost, aEvent) ||
      !MatchesReservedShortcut(aShortcuts, aEvent)) {
    return false;
  }
  DispatchEngineKey(aChildView, aEvent);
  return true;
}

bool ForwardUnhandledKey(NSView* aChildView, NSView* aHost, NSEvent* aEvent) {
  if (!CanForwardEngineKey(aChildView, aHost, aEvent)) {
    return false;
  }
  // The page already declined this key. Standard edit keysets must reach the
  // window's focus-gated engine controller too; Gecko's parked browser cannot
  // edit the native firstResponder. Do not intercept before page dispatch.
  DispatchEngineKey(aChildView, aEvent);
  return true;
}

void EnsureKeyMonitor(FocusedEngineTabFinder aFinder) {
  if (aFinder &&
      std::find(gKeyFinders, gKeyFinders + gKeyFinderCount, aFinder) ==
          gKeyFinders + gKeyFinderCount &&
      gKeyFinderCount < kMaxKeyFinders) {
    gKeyFinders[gKeyFinderCount++] = aFinder;
  }
  if (gKeyMonitor) {
    return;
  }
  gKeyMonitor = [[NSEvent
      addLocalMonitorForEventsMatchingMask:NSEventMaskKeyDown
                                   handler:^NSEvent*(NSEvent* aEvent) {
                                     NSWindow* evWin = [aEvent window];
                                     if (!evWin) {
                                       return aEvent;
                                     }
                                     NSView* childView = nil;
                                     const std::vector<ReservedShortcut>*
                                         shortcuts = nullptr;
                                     bool found = false;
                                     for (size_t i = 0; i < gKeyFinderCount;
                                          i++) {
                                       if (gKeyFinders[i](evWin, &childView,
                                                          &shortcuts)) {
                                         found = true;
                                         break;
                                       }
                                     }
                                     if (!found || !childView || !shortcuts) {
                                       return aEvent;
                                     }
                                     if (MatchesReservedShortcut(*shortcuts,
                                                                 aEvent)) {
                                       DispatchEngineKey(childView, aEvent);
                                       return nil;
                                     }
                                     return aEvent;
                                   }] retain];
  RunOnShutdown([] {
    if (gKeyMonitor) {
      [NSEvent removeMonitor:gKeyMonitor];
      [gKeyMonitor release];
      gKeyMonitor = nil;
    }
    gKeyFinderCount = 0;
  });
}

void EnsurePageClickMonitor(EnginePageClickHandler aHandler) {
  if (aHandler &&
      std::find(gPageClickHandlers,
                gPageClickHandlers + gPageClickHandlerCount, aHandler) ==
          gPageClickHandlers + gPageClickHandlerCount &&
      gPageClickHandlerCount < kMaxKeyFinders) {
    gPageClickHandlers[gPageClickHandlerCount++] = aHandler;
  }
  if (gPageClickMonitor) {
    return;
  }
  gPageClickMonitor = [[NSEvent
      addLocalMonitorForEventsMatchingMask:(NSEventMaskLeftMouseDown |
                                            NSEventMaskRightMouseDown |
                                            NSEventMaskOtherMouseDown)
      handler:^NSEvent*(NSEvent* aEvent) {
        // Engine hosts can be siblings of the content ChildView. Start at
        // its parent, as HitTestAt does, so a hole can reach that sibling.
        NSView* content = aEvent.window.contentView;
        NSView* root = content.superview ?: content;
        NSPoint point = root.superview
            ? [root.superview convertPoint:aEvent.locationInWindow fromView:nil]
            : aEvent.locationInWindow;
        NSView* hit = [root hitTest:point];
        if (hit) {
          // A copied ObjC block retains hit, not a TabEntry pointer. Do not
          // move firstResponder during AppKit's mouse dispatch or from CEF's
          // pump. Each handler re-finds the live entry and checks focus.
          dispatch_async(dispatch_get_main_queue(), ^{
            for (size_t i = 0; i < gPageClickHandlerCount; ++i) {
              if (gPageClickHandlers[i](hit)) {
                break;
              }
            }
          });
        }
        return aEvent;
      }] retain];
  RunOnShutdown([] {
    if (gPageClickMonitor) {
      [NSEvent removeMonitor:gPageClickMonitor];
      [gPageClickMonitor release];
      gPageClickMonitor = nil;
    }
    gPageClickHandlerCount = 0;
  });
}

static NSString* SpellCodeToBCP47(NSString* aCode) {
  return [aCode stringByReplacingOccurrencesOfString:@"_" withString:@"-"];
}

void SpellLanguagesJson(nsAString& aOut) {
  NS_OBJC_BEGIN_TRY_IGNORE_BLOCK;
  aOut.AssignLiteral("{\"list\":[],\"current\":[]}");
  NSSpellChecker* checker = [NSSpellChecker sharedSpellChecker];
  NSMutableArray* list = [NSMutableArray array];
  for (NSString* code in [checker availableLanguages]) {
    [list addObject:SpellCodeToBCP47(code)];
  }
  NSArray* current = @[];
  if (NSString* language = [checker language]) {
    current = @[ SpellCodeToBCP47(language) ];
  }
  NSData* data = [NSJSONSerialization
      dataWithJSONObject:@{@"list" : list, @"current" : current}
                 options:0
                   error:nil];
  if (data) {
    NSString* json =
        [[[NSString alloc] initWithData:data encoding:NSUTF8StringEncoding]
            autorelease];
    nsCocoaUtils::GetStringForNSString(json, aOut);
  }
  NS_OBJC_END_TRY_IGNORE_BLOCK;
}

void SetSpellLanguages(const nsAString& aJson) {
  NS_OBJC_BEGIN_TRY_IGNORE_BLOCK;
  NSData* data = [nsCocoaUtils::ToNSString(aJson)
      dataUsingEncoding:NSUTF8StringEncoding];
  id parsed = data ? [NSJSONSerialization JSONObjectWithData:data
                                                     options:0
                                                       error:nil]
                   : nil;
  if (![parsed isKindOfClass:[NSArray class]]) {
    return;
  }
  NSSpellChecker* checker = [NSSpellChecker sharedSpellChecker];
  NSString* wanted = nil;
  for (id code in (NSArray*)parsed) {
    if (![code isKindOfClass:[NSString class]]) {
      continue;
    }
    for (NSString* available in [checker availableLanguages]) {
      if ([SpellCodeToBCP47(available) caseInsensitiveCompare:code] ==
          NSOrderedSame) {
        wanted = available;
        break;
      }
    }
    if (wanted) {
      break;
    }
  }
  if (!wanted) {
    if (![(NSArray*)parsed count]) {
      [checker setAutomaticallyIdentifiesLanguages:YES];
    }
    return;
  }
  [checker setAutomaticallyIdentifiesLanguages:NO];
  [checker setLanguage:wanted];
  NS_OBJC_END_TRY_IGNORE_BLOCK;
}

static NSMutableSet<NSString*>* LearnedByWhimsy() {
  static NSMutableSet<NSString*>* sWords = [[NSMutableSet alloc] init];
  return sWords;
}

void LearnSpellingWord(const nsAString& aWord, bool aLearn) {
  NS_OBJC_BEGIN_TRY_IGNORE_BLOCK;
  NSString* word = nsCocoaUtils::ToNSString(aWord);
  NSSpellChecker* checker = [NSSpellChecker sharedSpellChecker];
  if (!word.length || [checker hasLearnedWord:word]) {
    return;
  }
  [LearnedByWhimsy() addObject:word];
  if (aLearn) {
    [checker learnWord:word];
  }
  NS_OBJC_END_TRY_IGNORE_BLOCK;
}

void UnlearnSpellingWord(const nsAString& aWord) {
  NS_OBJC_BEGIN_TRY_IGNORE_BLOCK;
  NSString* word = nsCocoaUtils::ToNSString(aWord);
  if (![LearnedByWhimsy() containsObject:word]) {
    return;
  }
  [LearnedByWhimsy() removeObject:word];
  NSSpellChecker* checker = [NSSpellChecker sharedSpellChecker];
  if ([checker hasLearnedWord:word]) {
    [checker unlearnWord:word];
  }
  NS_OBJC_END_TRY_IGNORE_BLOCK;
}

}  // namespace whimsy
