/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

#include "nsWhimsyWebKit.h"
#include "mozilla/whimsy/WhimsyEngineWindow.h"

#import <Cocoa/Cocoa.h>
#import <QuartzCore/QuartzCore.h>
#import <Security/Security.h>
#include <dlfcn.h>
#include <libproc.h>
#include <signal.h>
#import <objc/message.h>
#import <objc/runtime.h>
#include <algorithm>
#include <cmath>
#include <vector>

#include "gfxPlatform.h"
#include "js/Conversions.h"
#include "js/RootingAPI.h"
#include "mozilla/ClearOnShutdown.h"
#include "mozilla/Preferences.h"
#include "mozilla/RefPtr.h"
#include "mozilla/StaticPtr.h"
#include "mozilla/dom/Promise.h"
#include "nsCOMPtr.h"
#include "nsCocoaUtils.h"
#include "nsIBaseWindow.h"
#include "nsIDocShell.h"
#include "nsIGlobalObject.h"
#include "nsIWidget.h"
#include "nsObjCExceptions.h"
#include "nsPIDOMWindow.h"
#include "nsPIDOMWindowInlines.h"
#include "nsString.h"
#include "nsTArray.h"
#include "nsXULAppAPI.h"

using namespace mozilla;
using namespace mozilla::dom;
// W32: the window helpers every engine shares (engine/WhimsyEngineWindow.mm).
using whimsy::ChildViewForWindow;
using whimsy::EngineHole;
using whimsy::EnsureChildViewHitTestInstalled;
using whimsy::EnsureKeyMonitor;
using whimsy::EnsurePageClickMonitor;
using whimsy::ParseExclusions;
using whimsy::ParseReservedShortcuts;
using whimsy::ReservedShortcut;
using whimsy::SetWindowHoles;

// W32 gaps: the page's own spelling document, which WebKit checks it in
// (0 when this WebKit doesn't say).
static NSInteger SpellDocumentTagOf(NSView* aWebView) {
  SEL sel = NSSelectorFromString(@"_spellCheckerDocumentTag");
  if (!aWebView || ![aWebView respondsToSelector:sel]) {
    return 0;
  }
  return ((NSInteger (*)(id, SEL))objc_msgSend)(aWebView, sel);
}

// Dynamically load WebKit.framework so we don't need moz.build OS_LIBS changes
// across Gecko's static link config. All WK* interactions go through the Obj-C
// runtime and KVC.
static bool EnsureWebKitLoaded() {
  static bool sTried = false;
  static bool sLoaded = false;
  if (!sTried) {
    sTried = true;
    void* handle = dlopen("/System/Library/Frameworks/WebKit.framework/WebKit",
                          RTLD_LAZY | RTLD_LOCAL);
    sLoaded = handle != nullptr &&
              NSClassFromString(@"WKWebView") != nil &&
              NSClassFromString(@"WKWebViewConfiguration") != nil &&
              NSClassFromString(@"WKWebsiteDataStore") != nil;
  }
  return sLoaded;
}

// Persistent per-profile data stores require +[WKWebsiteDataStore
// dataStoreForIdentifier:], available on macOS 14+.
static bool HasPersistentDataStoreAPI() {
  if (!EnsureWebKitLoaded()) {
    return false;
  }
  Class storeClass = NSClassFromString(@"WKWebsiteDataStore");
  return storeClass != nil &&
         [storeClass respondsToSelector:@selector(dataStoreForIdentifier:)];
}

// WKWebView omits Safari's Version token. Use the installed system Safari,
// including its cryptex location, rather than freezing every tab at Safari 17.
// Keep WebKit's own platform/AppleWebKit prefix; only supply its application
// suffix. Safari's compatibility token remains 605.1.15, not CFBundleVersion
// (which is a framework build number such as 22625).
static NSString* SystemSafariVersion() {
  NSURL* url = [[NSWorkspace sharedWorkspace]
      URLForApplicationWithBundleIdentifier:@"com.apple.Safari"];
  NSBundle* safari = url ? [NSBundle bundleWithURL:url] : nil;
  NSString* version = [safari objectForInfoDictionaryKey:@"CFBundleShortVersionString"];
  NSRegularExpression* format = [NSRegularExpression
      regularExpressionWithPattern:@"^[0-9]+\\.[0-9]+(\\.[0-9]+)*$"
                           options:0 error:nil];
  if (![version isKindOfClass:[NSString class]] ||
      ![format firstMatchInString:version options:0
                           range:NSMakeRange(0, version.length)]) {
    // Safari may have been removed. A valid Safari 27 UA is the fallback,
    // never a macOS or framework build number masquerading as its version.
    version = @"27.0";
  }
  return version;
}

static NSString* SafariApplicationName() {
  NSArray* parts = [SystemSafariVersion() componentsSeparatedByString:@"."];
  return [NSString stringWithFormat:@"Version/%@.%@ Safari/605.1.15",
                                    parts[0], parts[1]];
}

static BOOL WhimsyAcceptsFirstMouseIMP(id self, SEL _cmd, NSEvent* aEvent) {
  return YES;
}

static void EnsureViewClassAcceptsFirstMouse(Class aCls) {
  if (!aCls) {
    return;
  }
  NSString* name = NSStringFromClass(aCls);
  if (![name hasPrefix:@"WK"] && ![name hasPrefix:@"Whimsy"]) {
    return;
  }
  Method m = class_getInstanceMethod(aCls, @selector(acceptsFirstMouse:));
  if (!m || method_getImplementation(m) != (IMP)WhimsyAcceptsFirstMouseIMP) {
    if (!class_addMethod(aCls, @selector(acceptsFirstMouse:),
                         (IMP)WhimsyAcceptsFirstMouseIMP, "c@:@")) {
      method_setImplementation(m, (IMP)WhimsyAcceptsFirstMouseIMP);
    }
  }
}

static void EnsureViewHierarchyAcceptsFirstMouse(NSView* aView) {
  if (!aView) {
    return;
  }
  EnsureViewClassAcceptsFirstMouse([aView class]);
  for (NSView* sub in [aView subviews]) {
    EnsureViewHierarchyAcceptsFirstMouse(sub);
  }
}

// Container view that clips the WKWebView to a rounded rect matching Zen's
// browser card and accepts first-mouse clicks in an inactive window.
@interface WhimsyWebKitHost : NSView
@property(nonatomic, assign) CGFloat cornerRadius;
@property(nonatomic, assign) NSView* childView;  // weak; owned by widget
@end

@implementation WhimsyWebKitHost

- (instancetype)initWithFrame:(NSRect)aFrame {
  if ((self = [super initWithFrame:aFrame])) {
    self.wantsLayer = YES;
    self.layer.masksToBounds = YES;
    self.layer.cornerCurve = kCACornerCurveContinuous;
    self.focusRingType = NSFocusRingTypeNone;
  }
  return self;
}

- (BOOL)isFlipped {
  return YES;
}

- (void)viewDidMoveToWindow {
  [super viewDidMoveToWindow];
  whimsy::UpdateEngineHostScale(self);
}

- (void)viewDidChangeBackingProperties {
  [super viewDidChangeBackingProperties];
  whimsy::UpdateEngineHostScale(self);
}

- (BOOL)acceptsFirstMouse:(NSEvent*)aEvent {
  return YES;
}

- (BOOL)performKeyEquivalent:(NSEvent*)aEvent {
  // WKWebView returns YES while WebCore/JS decides. For an unhandled key,
  // WebViewImpl::doneWithKeyEvent re-sends the same NSEvent through NSApp;
  // performKeyEquivalent then declines it instead of sending it to JS again.
  // Let the subtree try first on BOTH passes; NO is the fallback signal.
  if ([super performKeyEquivalent:aEvent]) {
    return YES;
  }
  return whimsy::ForwardUnhandledKey(self.childView, self, aEvent);
}

- (void)keyDown:(NSEvent*)aEvent {
  // WebKit's resent keyDown calls its superclass and bubbles to this host.
  // Never use doCommandBySelector: here: WebKit also collects those commands
  // BEFORE dispatching keydown to the page (IME/native editing bindings).
  if (!whimsy::ForwardUnhandledKey(self.childView, self, aEvent)) {
    [super keyDown:aEvent];
  }
}

- (void)setCornerRadius:(CGFloat)aRadius {
  _cornerRadius = aRadius;
  self.layer.cornerRadius = aRadius;
}

@end

namespace {

struct TabEntry {
  uint32_t mId = 0;
  bool mBelow = false;
  bool mVisible = true;
  NSRect mHoleInChild = NSZeroRect;
  CGFloat mHoleRadius = 0;
  std::vector<whimsy::OverlayRect> mExclusionsInChild;
  std::vector<NSRect> mHitOnlyInChild;
  std::vector<ReservedShortcut> mReservedShortcuts;
  NSView* mChildView = nil;      // weak; owned by widget
  WhimsyWebKitHost* mHost = nil; // retained
  NSView* mWebView = nil;        // retained (WKWebView*)
  id mObserver = nil;            // retained (WhimsyWebKitObserver*)
  id mScriptHandler = nil;       // retained (WhimsyWebKitScriptHandler*)
  id mUserContent = nil;         // retained (WKUserContentController*)
  NSString* mEpoch = nil;        // retained; the main-frame document's epoch
  // W32 gaps: the frame (WKFrameInfo) the last right-click hit, until a
  // context menu takes it, and the frame of the menu that's open, which
  // evaluateInFrame("context") runs in. Both retained; nil: the main frame.
  id mContextFrame = nil;
  id mMenuFrame = nil;
  double mScrollX = 0;
  double mScrollY = 0;
  nsCOMPtr<nsIWhimsyEngineTabListener> mListener;
};

static StaticAutoPtr<nsTArray<TabEntry>> gTabs;
static uint32_t gNextId = 1;

static TabEntry* FindEntry(uint32_t aId) {
  if (!gTabs) {
    return nullptr;
  }
  for (auto& entry : *gTabs) {
    if (entry.mId == aId) {
      return &entry;
    }
  }
  return nullptr;
}

static void NotifyListener(uint32_t aId, const char* aType,
                           NSString* aData = @"") {
  TabEntry* entry = FindEntry(aId);
  if (!entry || !entry->mListener) {
    return;
  }
  nsCOMPtr<nsIWhimsyEngineTabListener> listener = entry->mListener;
  nsAutoString typeStr;
  typeStr.AssignASCII(aType);
  nsAutoString dataStr;
  if (aData) {
    nsCocoaUtils::GetStringForNSString(aData, dataStr);
  }
  listener->OnEvent(aId, typeStr, dataStr);
}

static void EmitHistoryState(uint32_t aId, NSView* aWebView) {
  if (!aWebView) {
    return;
  }
  BOOL back = [[aWebView valueForKey:@"canGoBack"] boolValue];
  BOOL forward = [[aWebView valueForKey:@"canGoForward"] boolValue];
  NSString* json = [NSString
      stringWithFormat:@"{\"canGoBack\":%@,\"canGoForward\":%@}",
                       back ? @"true" : @"false", forward ? @"true" : @"false"];
  NotifyListener(aId, "history", json);
}

static NSString* ToJSON(id aObject) {
  if (!aObject || ![NSJSONSerialization isValidJSONObject:aObject]) {
    return @"{}";
  }
  NSData* data = [NSJSONSerialization dataWithJSONObject:aObject
                                                 options:0
                                                   error:nil];
  if (!data) {
    return @"{}";
  }
  return [[[NSString alloc] initWithData:data encoding:NSUTF8StringEncoding]
      autorelease];
}

static NSDictionary* DictFromJSON(const nsAString& aJson) {
  NSData* data = [nsCocoaUtils::ToNSString(aJson)
      dataUsingEncoding:NSUTF8StringEncoding];
  id parsed = data ? [NSJSONSerialization JSONObjectWithData:data
                                                     options:0
                                                       error:nil]
                   : nil;
  return [parsed isKindOfClass:[NSDictionary class]] ? (NSDictionary*)parsed
                                                      : nil;
}

static NSString* OriginString(id aSecurityOrigin) {
  if (!aSecurityOrigin) {
    return @"";
  }
  @try {
    NSString* protocol = [aSecurityOrigin valueForKey:@"protocol"];
    NSString* host = [aSecurityOrigin valueForKey:@"host"];
    NSInteger port = [[aSecurityOrigin valueForKey:@"port"] integerValue];
    if (!protocol.length || !host.length) {
      return @"";
    }
    if ([host containsString:@":"]) {
      host = [NSString stringWithFormat:@"[%@]", host];
    }
    if (port > 0) {
      return [NSString stringWithFormat:@"%@://%@:%ld", protocol, host,
                                        (long)port];
    }
    return [NSString stringWithFormat:@"%@://%@", protocol, host];
  } @catch (NSException* ex) {
    return @"";
  }
}

static NSString* FrameOrigin(id aFrameInfo) {
  @try {
    return OriginString([aFrameInfo valueForKey:@"securityOrigin"]);
  } @catch (NSException* ex) {
    return @"";
  }
}

static bool IsMainFrame(id aFrameInfo) {
  @try {
    return aFrameInfo && [[aFrameInfo valueForKey:@"mainFrame"] boolValue];
  } @catch (NSException* ex) {
    return false;
  }
}

// W32: WebKit delegate requests wait here for Gecko's answer (a prompt, the
// file picker, the password manager, a permission doorhanger). Each one is
// answered exactly once: by respond(), or with nil (WebKit's safe default)
// when its tab goes away.
typedef void (^WhimsyResponder)(NSDictionary* aResponse);
static NSMutableDictionary* gPending = nil;  // @(req) -> @[@(tabId), block]
static uint32_t gNextRequestId = 1;

static void AnswerPending(uint32_t aRequestId, uint32_t aTabId,
                          NSDictionary* aResponse) {
  NSArray* record = gPending[@(aRequestId)];
  if (!record || [record[0] unsignedIntValue] != aTabId) {
    return;
  }
  [[record retain] autorelease];
  [gPending removeObjectForKey:@(aRequestId)];
  WhimsyResponder responder = record[1];
  responder(aResponse);
}

static void AskListener(uint32_t aTabId, const char* aType,
                        NSDictionary* aPayload, WhimsyResponder aResponder) {
  TabEntry* entry = FindEntry(aTabId);
  if (!entry || !entry->mListener) {
    aResponder(nil);
    return;
  }
  if (!gPending) {
    gPending = [[NSMutableDictionary alloc] init];
  }
  uint32_t req = gNextRequestId++;
  WhimsyResponder copied = [[aResponder copy] autorelease];
  gPending[@(req)] = @[ @(aTabId), copied ];
  NSMutableDictionary* payload = [[aPayload mutableCopy] autorelease];
  payload[@"req"] = @(req);
  NotifyListener(aTabId, aType, ToJSON(payload));
}

static void CancelPendingForTab(uint32_t aTabId) {
  if (!gPending) {
    return;
  }
  NSMutableArray* keys = [NSMutableArray array];
  for (NSNumber* key in gPending) {
    if ([gPending[key][0] unsignedIntValue] == aTabId) {
      [keys addObject:key];
    }
  }
  for (NSNumber* key in keys) {
    AnswerPending([key unsignedIntValue], aTabId, nil);
  }
}

static NSString* EntryEpoch(uint32_t aId) {
  TabEntry* entry = FindEntry(aId);
  return entry ? entry->mEpoch : nil;
}

// W32 epoch guard: runs in Whimsy's isolated world at document start of the
// main frame. Each document gets a random epoch; a bfcache restore posts the
// restored document's epoch again. The page's own scripts can't see this
// world or its message handler.
static NSString* const kEpochScript =
    @"(() => {"
     "  const a = new Uint32Array(4);"
     "  crypto.getRandomValues(a);"
     "  const e = Array.from(a, n => n.toString(16).padStart(8, '0')).join('');"
     "  Object.defineProperty(globalThis, '__whimsyEpoch', { value: e });"
     "  const post = t => {"
     "    try {"
     "      webkit.messageHandlers.whimsy.postMessage({"
     "        e, t, x: window.scrollX, y: window.scrollY,"
     "      });"
     "    } catch (_) {}"
     "  };"
     "  post('epoch');"
     "  addEventListener('pageshow', ev => { if (ev.persisted) post('epoch'); });"
     "  let timer = 0;"
     "  addEventListener('scroll', () => {"
     "    clearTimeout(timer);"
     "    timer = setTimeout(() => post('scroll'), 120);"
     "  }, { passive: true, capture: true });"
     "  addEventListener('pagehide', () => post('scroll'));"
     "})();";

// W32 gaps: runs in Whimsy's isolated world of every frame. It keeps the
// element the last right-click hit (the context menu's rows act on it) and
// tells the native side which frame that was, before WebKit asks for the
// menu.
static NSString* const kContextScript =
    @"(() => {"
     "  if (globalThis.__whimsyFrame) { return; }"
     "  let target = null;"
     "  addEventListener('contextmenu', e => {"
     "    target = (e.composedPath && e.composedPath()[0]) || e.target;"
     "    try { webkit.messageHandlers.whimsy.postMessage({ t: 'ctx' }); }"
     "    catch (_) {}"
     "  }, true);"
     "  Object.defineProperty(globalThis, '__whimsyFrame', {"
     "    value: Object.freeze({ target: () => target }),"
     "  });"
     "})();";

// W32: logins. Runs in Whimsy's isolated world of the main frame only (a
// login field in any subframe never reaches the password manager). It
// reports a trusted focus on a login field (never the password's value), the
// keys the open login popup needs, and a submitted username and password;
// loginAction() fills the field the user chose an entry for. The page's
// scripts can't see this world, its handler, or its fill function.
static NSString* const kLoginScript =
    @"(() => {\n"
     "  if (globalThis.__whimsyLogin) {\n"
     "    return;\n"
     "  }\n"
     "  const L = { field: null, open: false, selected: false, lastSubmit: \"\" };\n"
     "  Object.defineProperty(globalThis, \"__whimsyLogin\", { value: L });\n"
     "  const post = (k, m) => {\n"
     "    try {\n"
     "      webkit.messageHandlers.whimsy.postMessage(\n"
     "        Object.assign({ e: globalThis.__whimsyEpoch, t: \"login\", k }, m)\n"
     "      );\n"
     "    } catch (_) {}\n"
     "  };\n"
     "  const TEXT = [\"text\", \"email\", \"tel\"];\n"
     "  const seenPassword = new WeakSet();\n"
     "  const isInput = el => el instanceof HTMLInputElement;\n"
     "  const isPassword = el =>\n"
     "    isInput(el) && (el.type == \"password\" || seenPassword.has(el));\n"
     "  const usable = el =>\n"
     "    isInput(el) &&\n"
     "    el.type != \"hidden\" &&\n"
     "    !el.disabled &&\n"
     "    !el.readOnly &&\n"
     "    el.getClientRects().length > 0;\n"
     "  const inputsNear = el =>\n"
     "    Array.from((el.form || el.ownerDocument).querySelectorAll(\"input\"));\n"
     "  const passwordsNear = el =>\n"
     "    inputsNear(el).filter(i => isPassword(i) && usable(i));\n"
     "  const usernameFor = pw => {\n"
     "    const all = inputsNear(pw);\n"
     "    for (let j = all.indexOf(pw) - 1; j >= 0; j--) {\n"
     "      if (TEXT.includes(all[j].type) && usable(all[j])) {\n"
     "        return all[j];\n"
     "      }\n"
     "    }\n"
     "    return null;\n"
     "  };\n"
     "  const roleOf = el => {\n"
     "    if (!usable(el)) {\n"
     "      return null;\n"
     "    }\n"
     "    if (el.type == \"password\") {\n"
     "      seenPassword.add(el);\n"
     "    }\n"
     "    if (isPassword(el)) {\n"
     "      return \"password\";\n"
     "    }\n"
     "    if (!TEXT.includes(el.type)) {\n"
     "      return null;\n"
     "    }\n"
     "    const pws = passwordsNear(el);\n"
     "    return pws.length && usernameFor(pws[0]) == el ? \"username\" : null;\n"
     "  };\n"
     "  const actionOf = el => {\n"
     "    try {\n"
     "      return el.form ? el.form.action || location.href : location.href;\n"
     "    } catch (_) {\n"
     "      return location.href;\n"
     "    }\n"
     "  };\n"
     "  const darkBehind = el => {\n"
     "    for (let n = el; n && n.nodeType == 1; n = n.parentElement) {\n"
     "      const m = getComputedStyle(n).backgroundColor.match(/[0-9.]+/g);\n"
     "      if (m && m.length >= 3 && (m.length < 4 || Number(m[3]) > 0)) {\n"
     "        const [r, g, b] = m.map(Number);\n"
     "        return 0.2126 * r + 0.7152 * g + 0.0722 * b < 128;\n"
     "      }\n"
     "    }\n"
     "    return matchMedia(\"(prefers-color-scheme: dark)\").matches;\n"
     "  };\n"
     "  const show = el => {\n"
     "    const role = roleOf(el);\n"
     "    if (!role) {\n"
     "      return;\n"
     "    }\n"
     "    L.field = el;\n"
     "    const r = el.getBoundingClientRect();\n"
     "    post(\"show\", {\n"
     "      role,\n"
     "      value: role == \"username\" ? String(el.value).slice(0, 256) : \"\",\n"
     "      empty: !el.value,\n"
     "      rect: { x: r.left, y: r.top, w: r.width, h: r.height },\n"
     "      dpr: window.devicePixelRatio || 1,\n"
     "      dir: getComputedStyle(el).direction,\n"
     "      dark: darkBehind(el),\n"
     "      action: actionOf(el),\n"
     "    });\n"
     "  };\n"
     "  const submitFrom = el => {\n"
     "    const pws = passwordsNear(el).filter(i => i.value);\n"
     "    if (!pws.length) {\n"
     "      return;\n"
     "    }\n"
     "    const user = usernameFor(pws[0]);\n"
     "    const m = {\n"
     "      username: user ? String(user.value) : \"\",\n"
     "      usernameName: user ? user.name || user.id : \"\",\n"
     "      passwords: pws.slice(0, 3).map(i => ({\n"
     "        value: String(i.value),\n"
     "        name: i.name || i.id,\n"
     "      })),\n"
     "      action: actionOf(pws[0]),\n"
     "    };\n"
     "    const key = JSON.stringify(m);\n"
     "    if (key == L.lastSubmit) {\n"
     "      return;\n"
     "    }\n"
     "    L.lastSubmit = key;\n"
     "    setTimeout(() => {\n"
     "      if (L.lastSubmit == key) {\n"
     "        L.lastSubmit = \"\";\n"
     "      }\n"
     "    }, 2000);\n"
     "    post(\"submit\", m);\n"
     "  };\n"
     "  L.fill = (username, password) => {\n"
     "    const f = L.field;\n"
     "    if (!f || !f.isConnected || !usable(f)) {\n"
     "      return false;\n"
     "    }\n"
     "    let user = null;\n"
     "    let pw = null;\n"
     "    if (isPassword(f)) {\n"
     "      pw = f;\n"
     "      user = usernameFor(f);\n"
     "    } else {\n"
     "      user = f;\n"
     "      pw = passwordsNear(f)[0] || null;\n"
     "    }\n"
     "    const set = (el, v) => {\n"
     "      if (!el || !usable(el)) {\n"
     "        return;\n"
     "      }\n"
     "      el.value = v;\n"
     "      el.dispatchEvent(new Event(\"input\", { bubbles: true }));\n"
     "      el.dispatchEvent(new Event(\"change\", { bubbles: true }));\n"
     "    };\n"
     "    if (username) {\n"
     "      set(user, username);\n"
     "    }\n"
     "    set(pw, password);\n"
     "    return true;\n"
     "  };\n"
     "  addEventListener(\n"
     "    \"focusin\",\n"
     "    ev => {\n"
     "      if (ev.isTrusted) {\n"
     "        show(ev.target);\n"
     "      }\n"
     "    },\n"
     "    true\n"
     "  );\n"
     "  addEventListener(\n"
     "    \"mousedown\",\n"
     "    ev => {\n"
     "      if (ev.isTrusted && ev.target == document.activeElement && !L.open) {\n"
     "        show(ev.target);\n"
     "      }\n"
     "    },\n"
     "    true\n"
     "  );\n"
     "  addEventListener(\n"
     "    \"focusout\",\n"
     "    ev => {\n"
     "      if (ev.target == L.field) {\n"
     "        post(\"blur\", {});\n"
     "      }\n"
     "    },\n"
     "    true\n"
     "  );\n"
     "  addEventListener(\n"
     "    \"input\",\n"
     "    ev => {\n"
     "      if (ev.isTrusted && ev.target == L.field && !isPassword(L.field)) {\n"
     "        post(\"input\", { value: String(L.field.value).slice(0, 256) });\n"
     "      }\n"
     "    },\n"
     "    true\n"
     "  );\n"
     "  addEventListener(\n"
     "    \"keydown\",\n"
     "    ev => {\n"
     "      if (!ev.isTrusted || ev.target != L.field) {\n"
     "        return;\n"
     "      }\n"
     "      const key = ev.key;\n"
     "      if (!L.open) {\n"
     "        if (key == \"ArrowDown\" && !ev.altKey) {\n"
     "          show(L.field);\n"
     "        } else if (key == \"Enter\" && isPassword(L.field)) {\n"
     "          submitFrom(L.field);\n"
     "        }\n"
     "        return;\n"
     "      }\n"
     "      if (\n"
     "        key == \"ArrowDown\" ||\n"
     "        key == \"ArrowUp\" ||\n"
     "        key == \"Escape\" ||\n"
     "        (key == \"Enter\" && L.selected)\n"
     "      ) {\n"
     "        ev.preventDefault();\n"
     "        ev.stopImmediatePropagation();\n"
     "        post(\"key\", { key });\n"
     "      } else if (key == \"Tab\" || key == \"Enter\") {\n"
     "        post(\"key\", { key });\n"
     "      }\n"
     "    },\n"
     "    true\n"
     "  );\n"
     "  addEventListener(\n"
     "    \"submit\",\n"
     "    ev => {\n"
     "      if (ev.target instanceof HTMLFormElement) {\n"
     "        const pw = Array.from(ev.target.querySelectorAll(\"input\")).find(\n"
     "          i => isPassword(i) || i.type == \"password\"\n"
     "        );\n"
     "        if (pw) {\n"
     "          submitFrom(pw);\n"
     "        }\n"
     "      }\n"
     "    },\n"
     "    true\n"
     "  );\n"
     "  addEventListener(\n"
     "    \"click\",\n"
     "    ev => {\n"
     "      if (!ev.isTrusted) {\n"
     "        return;\n"
     "      }\n"
     "      const b =\n"
     "        ev.target instanceof Element &&\n"
     "        ev.target.closest(\"button, input[type=submit], input[type=button]\");\n"
     "      if (!b || b.form) {\n"
     "        return;\n"
     "      }\n"
     "      const f = L.field;\n"
     "      const pw =\n"
     "        f && f.isConnected ? (isPassword(f) ? f : passwordsNear(f)[0]) : null;\n"
     "      if (pw) {\n"
     "        submitFrom(pw);\n"
     "      }\n"
     "    },\n"
     "    true\n"
     "  );\n"
     "})();\n";

static id WhimsyContentWorld() {
  Class worldClass = NSClassFromString(@"WKContentWorld");
  if (![worldClass respondsToSelector:@selector(worldWithName:)]) {
    return nil;
  }
  return [worldClass performSelector:@selector(worldWithName:)
                          withObject:@"whimsy"];
}

static NSString* ResultToString(id aResult) {
  if (!aResult || aResult == [NSNull null]) {
    return @"";
  }
  if ([aResult isKindOfClass:[NSString class]]) {
    return (NSString*)aResult;
  }
  if ([aResult isKindOfClass:[NSArray class]] ||
      [aResult isKindOfClass:[NSDictionary class]]) {
    return ToJSON(aResult);
  }
  return [aResult description] ?: @"";
}

// Runs aBody (a function body) in Whimsy's isolated world only while the
// main frame still shows the document with aEpoch (nil: the current one).
// aDone gets the result, or a failure ("stale" when the document changed).
typedef void (^WhimsyGuardedDone)(id aResult, NSString* aFailure);
static void RunGuardedWithArguments(uint32_t aTabId, NSString* aEpoch,
                                    NSString* aBody, NSDictionary* aArguments,
                                    WhimsyGuardedDone aDone) {
  TabEntry* entry = FindEntry(aTabId);
  if (!entry || !entry->mWebView) {
    aDone(nil, @"gone");
    return;
  }
  NSString* current = entry->mEpoch;
  NSString* epoch = aEpoch.length ? aEpoch : current;
  if (!epoch.length || (current && ![epoch isEqualToString:current])) {
    aDone(nil, @"stale");
    return;
  }
  id world = WhimsyContentWorld();
  SEL sel = NSSelectorFromString(
      @"callAsyncJavaScript:arguments:inFrame:inContentWorld:"
       "completionHandler:");
  if (!world || ![entry->mWebView respondsToSelector:sel]) {
    aDone(nil, @"unsupported");
    return;
  }
  NSString* script = [NSString
      stringWithFormat:@"if (globalThis.__whimsyEpoch !== __e) {"
                        "  return { __whimsyStale: true };"
                        "}\n%@",
                       aBody];
  NSString* held = [[epoch copy] autorelease];
  WhimsyGuardedDone done = [[aDone copy] autorelease];
  void (^handler)(id, NSError*) = ^(id aResult, NSError* aError) {
    if (aError) {
      done(nil, [aError localizedDescription] ?: @"error");
      return;
    }
    TabEntry* now = FindEntry(aTabId);
    if (!now || !now->mEpoch || ![now->mEpoch isEqualToString:held] ||
        ([aResult isKindOfClass:[NSDictionary class]] &&
         [((NSDictionary*)aResult)[@"__whimsyStale"] boolValue])) {
      done(nil, @"stale");
      return;
    }
    done(aResult, nil);
  };
  NSMutableDictionary* arguments = [NSMutableDictionary dictionary];
  if (aArguments) {
    [arguments addEntriesFromDictionary:aArguments];
  }
  arguments[@"__e"] = held;
  ((void (*)(id, SEL, NSString*, NSDictionary*, id, id,
             void (^)(id, NSError*)))objc_msgSend)(
      entry->mWebView, sel, script, arguments, nil, world, handler);
}

static void RunGuarded(uint32_t aTabId, NSString* aEpoch, NSString* aBody,
                       WhimsyGuardedDone aDone) {
  RunGuardedWithArguments(aTabId, aEpoch, aBody, nil, aDone);
}

// W32 gaps: RunGuardedWithArguments in a subframe (aFrame, a WKFrameInfo;
// nil is the main frame). The guard is the main frame's document: a
// subframe has no epoch of its own.
static void RunGuardedInFrame(uint32_t aTabId, id aFrame, NSString* aBody,
                              NSDictionary* aArguments,
                              WhimsyGuardedDone aDone) {
  if (!aFrame || IsMainFrame(aFrame)) {
    RunGuardedWithArguments(aTabId, nil, aBody, aArguments, aDone);
    return;
  }
  TabEntry* entry = FindEntry(aTabId);
  if (!entry || !entry->mWebView || !entry->mEpoch.length) {
    aDone(nil, entry ? @"stale" : @"gone");
    return;
  }
  id world = WhimsyContentWorld();
  SEL sel = NSSelectorFromString(
      @"callAsyncJavaScript:arguments:inFrame:inContentWorld:"
       "completionHandler:");
  if (!world || ![entry->mWebView respondsToSelector:sel]) {
    aDone(nil, @"unsupported");
    return;
  }
  NSString* held = [[entry->mEpoch copy] autorelease];
  WhimsyGuardedDone done = [[aDone copy] autorelease];
  void (^handler)(id, NSError*) = ^(id aResult, NSError* aError) {
    TabEntry* now = FindEntry(aTabId);
    if (!now || !now->mEpoch || ![now->mEpoch isEqualToString:held]) {
      done(nil, @"stale");
      return;
    }
    if (aError) {
      done(nil, [aError localizedDescription] ?: @"error");
      return;
    }
    done(aResult, nil);
  };
  ((void (*)(id, SEL, NSString*, NSDictionary*, id, id,
             void (^)(id, NSError*)))objc_msgSend)(
      entry->mWebView, sel, aBody, aArguments ?: @{}, aFrame, world, handler);
}

// W32: the origin of the page a WKWebView shows, in OriginString's form
// ("" unless it is http or https).
static NSString* URLOrigin(NSURL* aURL) {
  NSString* scheme = [[aURL scheme] lowercaseString];
  NSString* host = [[aURL host] lowercaseString];
  if (!host.length ||
      !([scheme isEqualToString:@"https"] || [scheme isEqualToString:@"http"])) {
    return @"";
  }
  if ([host containsString:@":"]) {
    host = [NSString stringWithFormat:@"[%@]", host];
  }
  NSNumber* port = [aURL port];
  if (port && !(([scheme isEqualToString:@"https"] && port.intValue == 443) ||
                ([scheme isEqualToString:@"http"] && port.intValue == 80))) {
    return [NSString stringWithFormat:@"%@://%@:%d", scheme, host,
                                      port.intValue];
  }
  return [NSString stringWithFormat:@"%@://%@", scheme, host];
}

// W32: the origin a login message or fill may act for: the main frame's
// security origin, and only while it is the origin of the page's URL.
static NSString* VerifiedMainFrameOrigin(NSView* aWebView, id aFrameInfo) {
  NSString* frame = [FrameOrigin(aFrameInfo) lowercaseString];
  NSString* page = URLOrigin([aWebView valueForKey:@"URL"]);
  if (!frame.length || ![frame isEqualToString:page]) {
    return nil;
  }
  return page;
}

static void StartWebKitDownload(uint32_t aTabId, id aDownload,
                                NSString* aTag = nil);

}  // namespace

@interface WhimsyWebKitObserver : NSObject {
  uint32_t _tabId;
  NSView* _webView;  // unretained
  bool _observing;
}
- (instancetype)initWithTabId:(uint32_t)aTabId webView:(NSView*)aWebView;
- (void)detach;
@end

@implementation WhimsyWebKitObserver

- (instancetype)initWithTabId:(uint32_t)aTabId webView:(NSView*)aWebView {
  if ((self = [super init])) {
    _tabId = aTabId;
    _webView = aWebView;
    _observing = true;
    NSKeyValueObservingOptions opts = NSKeyValueObservingOptionNew;
    [_webView addObserver:self forKeyPath:@"title" options:opts context:nil];
    [_webView addObserver:self forKeyPath:@"URL" options:opts context:nil];
    [_webView addObserver:self forKeyPath:@"loading" options:opts context:nil];
    [_webView addObserver:self
               forKeyPath:@"canGoBack"
                  options:opts
                  context:nil];
    [_webView addObserver:self
               forKeyPath:@"canGoForward"
                  options:opts
                  context:nil];
  }
  return self;
}

- (void)detach {
  if (!_observing || !_webView) {
    return;
  }
  _observing = false;
  @try {
    [_webView removeObserver:self forKeyPath:@"title"];
    [_webView removeObserver:self forKeyPath:@"URL"];
    [_webView removeObserver:self forKeyPath:@"loading"];
    [_webView removeObserver:self forKeyPath:@"canGoBack"];
    [_webView removeObserver:self forKeyPath:@"canGoForward"];
    [_webView setValue:nil forKey:@"navigationDelegate"];
    [_webView setValue:nil forKey:@"UIDelegate"];
  } @catch (NSException* ex) {
  }
  _webView = nil;
}

- (void)dealloc {
  [self detach];
  [super dealloc];
}

- (void)observeValueForKeyPath:(NSString*)aKeyPath
                      ofObject:(id)aObject
                        change:(NSDictionary*)aChange
                       context:(void*)aContext {
  if (!_observing || !_webView) {
    return;
  }
  if ([aKeyPath isEqualToString:@"title"]) {
    NSString* title = [_webView valueForKey:@"title"];
    NotifyListener(_tabId, "title",
                   [title isKindOfClass:[NSString class]] ? title : @"");
  } else if ([aKeyPath isEqualToString:@"URL"]) {
    NSURL* url = [_webView valueForKey:@"URL"];
    NSString* spec = [url isKindOfClass:[NSURL class]] ? [url absoluteString]
                                                       : @"";
    NotifyListener(_tabId, "location", spec ?: @"");
    EmitHistoryState(_tabId, _webView);
  } else if ([aKeyPath isEqualToString:@"loading"]) {
    BOOL loading = [[_webView valueForKey:@"loading"] boolValue];
    NotifyListener(_tabId, "loading", loading ? @"true" : @"false");
    EmitHistoryState(_tabId, _webView);
  } else if ([aKeyPath isEqualToString:@"canGoBack"] ||
             [aKeyPath isEqualToString:@"canGoForward"]) {
    EmitHistoryState(_tabId, _webView);
  }
}

// WKNavigationDelegate

- (void)webView:(id)aWebView
    decidePolicyForNavigationAction:(id)aNavigationAction
                    decisionHandler:(void (^)(NSInteger))aDecisionHandler {
  if (!_observing) {
    if (aDecisionHandler) {
      aDecisionHandler(0);
    }
    return;
  }
  id targetFrame = [aNavigationAction valueForKey:@"targetFrame"];
  if (!targetFrame) {
    NSURLRequest* req = [aNavigationAction valueForKey:@"request"];
    NSURL* url = [req isKindOfClass:[NSURLRequest class]] ? [req URL] : nil;
    NSString* spec = [url absoluteString];
    if (spec.length > 0) {
      NotifyListener(_tabId, "newwindow", spec);
    }
    if (aDecisionHandler) {
      aDecisionHandler(0);  // WKNavigationActionPolicyCancel
    }
    return;
  }
  if (aDecisionHandler) {
    BOOL download = NO;
    @try {
      download = NSClassFromString(@"WKDownload") &&
                 [aNavigationAction
                     respondsToSelector:@selector(shouldPerformDownload)] &&
                 [[aNavigationAction valueForKey:@"shouldPerformDownload"]
                     boolValue];
    } @catch (NSException* ex) {
    }
    // WKNavigationActionPolicyDownload (<a download>) or Allow.
    aDecisionHandler(download ? 2 : 1);
  }
}

- (void)webView:(id)aWebView
    didStartProvisionalNavigation:(id)aNavigation {
  if (!_observing) {
    return;
  }
  EnsureViewHierarchyAcceptsFirstMouse(_webView);
  NotifyListener(_tabId, "loading", @"true");
}

- (void)webView:(id)aWebView didCommitNavigation:(id)aNavigation {
  if (!_observing || !_webView) {
    return;
  }
  EnsureViewHierarchyAcceptsFirstMouse(_webView);
  NSURL* url = [_webView valueForKey:@"URL"];
  if ([url isKindOfClass:[NSURL class]] && [url absoluteString].length > 0) {
    NotifyListener(_tabId, "location", [url absoluteString]);
  }
  EmitHistoryState(_tabId, _webView);
}

- (void)webView:(id)aWebView didFinishNavigation:(id)aNavigation {
  if (!_observing || !_webView) {
    return;
  }
  EnsureViewHierarchyAcceptsFirstMouse(_webView);
  NSURL* url = [_webView valueForKey:@"URL"];
  if ([url isKindOfClass:[NSURL class]] && [url absoluteString].length > 0) {
    NotifyListener(_tabId, "location", [url absoluteString]);
  }
  NSString* title = [_webView valueForKey:@"title"];
  if ([title isKindOfClass:[NSString class]]) {
    NotifyListener(_tabId, "title", title);
  }
  EmitHistoryState(_tabId, _webView);
  NotifyListener(_tabId, "loading", @"false");

  // Discover the page's favicon link if present. W32: guarded by the
  // document's epoch, so a late answer never labels the next page.
  uint32_t tabId = _tabId;
  NSString* iconScript =
      @"const el = document.querySelector("
       "  'link[rel~=\"icon\"][href], link[rel=\"shortcut icon\"][href], "
       "link[rel=\"apple-touch-icon\"][href]'"
       ");"
       "return el && el.href ? String(el.href) : '';";
  RunGuarded(_tabId, nil, iconScript, ^(id aResult, NSString* aFailure) {
    if (!aFailure && [aResult isKindOfClass:[NSString class]]) {
      NotifyListener(tabId, "favicon", (NSString*)aResult);
    }
  });
}

- (void)webView:(id)aWebView
    didFailNavigation:(id)aNavigation
            withError:(NSError*)aError {
  if (!_observing || !_webView) {
    return;
  }
  EmitHistoryState(_tabId, _webView);
  NotifyListener(_tabId, "loading", @"false");
}

- (void)webView:(id)aWebView
    didFailProvisionalNavigation:(id)aNavigation
                       withError:(NSError*)aError {
  if (!_observing || !_webView) {
    return;
  }
  EmitHistoryState(_tabId, _webView);
  NotifyListener(_tabId, "loading", @"false");
  // W32: Whimsy shows Gecko's error page for certificate failures.
  NSString* failing = [aError userInfo][NSURLErrorFailingURLStringErrorKey];
  if (![failing isKindOfClass:[NSString class]]) {
    NSURL* failingURL = [aError userInfo][NSURLErrorFailingURLErrorKey];
    failing = [failingURL isKindOfClass:[NSURL class]]
                  ? [failingURL absoluteString]
                  : @"";
  }
  NotifyListener(_tabId, "neterror",
                 ToJSON(@{
                   @"domain" : [aError domain] ?: @"",
                   @"code" : @([aError code]),
                   @"url" : failing ?: @"",
                 }));
}

// WKUIDelegate: handle window.open() and target="_blank" requests.
- (id)webView:(id)aWebView
    createWebViewWithConfiguration:(id)aConfiguration
               forNavigationAction:(id)aNavigationAction
                    windowFeatures:(id)aWindowFeatures {
  if (_observing) {
    NSURLRequest* req = [aNavigationAction valueForKey:@"request"];
    NSURL* url = [req isKindOfClass:[NSURLRequest class]] ? [req URL] : nil;
    NSString* spec = [url absoluteString];
    if (spec.length > 0) {
      NotifyListener(_tabId, "newwindow", spec);
    }
  }
  return nil;
}

// W32: the WebContent process died (a crash, a jetsam kill, or the test
// hook). The WKWebView stays; Whimsy shows Gecko's tab-crashed page and
// reloads it on Restore.
- (void)webViewWebContentProcessDidTerminate:(id)aWebView {
  if (!_observing) {
    return;
  }
  TabEntry* entry = FindEntry(_tabId);
  if (entry && entry->mEpoch) {
    [entry->mEpoch release];
    entry->mEpoch = nil;
  }
  CancelPendingForTab(_tabId);
  NotifyListener(_tabId, "loading", @"false");
  NotifyListener(_tabId, "crashed");
}

// W32: downloads go to Firefox's downloads list. A response WebKit can't show
// (or one marked as an attachment) becomes a WKDownload.
- (void)webView:(id)aWebView
    decidePolicyForNavigationResponse:(id)aNavigationResponse
                      decisionHandler:(void (^)(NSInteger))aDecisionHandler {
  if (!aDecisionHandler) {
    return;
  }
  NSInteger policy = 1;  // WKNavigationResponsePolicyAllow
  @try {
    if (_observing && NSClassFromString(@"WKDownload")) {
      BOOL canShow =
          [[aNavigationResponse valueForKey:@"canShowMIMEType"] boolValue];
      BOOL forMainFrame =
          [[aNavigationResponse valueForKey:@"forMainFrame"] boolValue];
      NSURLResponse* response = [aNavigationResponse valueForKey:@"response"];
      BOOL attachment = NO;
      if ([response isKindOfClass:[NSHTTPURLResponse class]]) {
        NSString* disposition = [(NSHTTPURLResponse*)response
            valueForHTTPHeaderField:@"Content-Disposition"];
        attachment = [[[disposition lowercaseString]
            stringByTrimmingCharactersInSet:[NSCharacterSet
                                                whitespaceCharacterSet]]
            hasPrefix:@"attachment"];
      }
      if (!canShow || (attachment && forMainFrame)) {
        policy = 2;  // WKNavigationResponsePolicyDownload
      }
    }
  } @catch (NSException* ex) {
  }
  aDecisionHandler(policy);
}

- (void)webView:(id)aWebView
    navigationResponse:(id)aNavigationResponse
     didBecomeDownload:(id)aDownload {
  StartWebKitDownload(_tabId, aDownload);
}

- (void)webView:(id)aWebView
    navigationAction:(id)aNavigationAction
    didBecomeDownload:(id)aDownload {
  StartWebKitDownload(_tabId, aDownload);
}

// W32: HTTP auth goes through Firefox's auth prompt and password manager;
// server-trust failures through Gecko's certificate overrides.
- (void)webView:(id)aWebView
    didReceiveAuthenticationChallenge:(NSURLAuthenticationChallenge*)aChallenge
                    completionHandler:
                        (void (^)(NSURLSessionAuthChallengeDisposition,
                                  NSURLCredential*))aCompletion {
  if (!aCompletion) {
    return;
  }
  NSURLProtectionSpace* space = [aChallenge protectionSpace];
  NSString* method = [space authenticationMethod];
  if (!_observing || !space) {
    aCompletion(NSURLSessionAuthChallengePerformDefaultHandling, nil);
    return;
  }
  void (^completion)(NSURLSessionAuthChallengeDisposition, NSURLCredential*) =
      [[aCompletion copy] autorelease];

  if ([method isEqualToString:NSURLAuthenticationMethodServerTrust]) {
    SecTrustRef trust = [space serverTrust];
    if (!trust || SecTrustEvaluateWithError(trust, nullptr)) {
      completion(NSURLSessionAuthChallengePerformDefaultHandling, nil);
      return;
    }
    NSString* certBase64 = @"";
    SecCertificateRef leaf = nullptr;
    if (@available(macOS 12.0, *)) {
      CFArrayRef chain = SecTrustCopyCertificateChain(trust);
      if (chain) {
        if (CFArrayGetCount(chain) > 0) {
          leaf = (SecCertificateRef)CFRetain(CFArrayGetValueAtIndex(chain, 0));
        }
        CFRelease(chain);
      }
    } else {
#pragma clang diagnostic push
#pragma clang diagnostic ignored "-Wdeprecated-declarations"
      if (SecTrustGetCertificateCount(trust) > 0) {
        leaf = (SecCertificateRef)CFRetain(
            SecTrustGetCertificateAtIndex(trust, 0));
      }
#pragma clang diagnostic pop
    }
    if (leaf) {
      CFDataRef der = SecCertificateCopyData(leaf);
      if (der) {
        certBase64 = [(NSData*)der base64EncodedStringWithOptions:0] ?: @"";
        CFRelease(der);
      }
      CFRelease(leaf);
    }
    if (!certBase64.length) {
      completion(NSURLSessionAuthChallengePerformDefaultHandling, nil);
      return;
    }
    CFRetain(trust);
    AskListener(
        _tabId, "servertrust",
        @{
          @"host" : [space host] ?: @"",
          @"port" : @([space port]),
          @"cert" : certBase64,
        },
        ^(NSDictionary* aResponse) {
          if ([aResponse[@"trust"] boolValue]) {
            completion(NSURLSessionAuthChallengeUseCredential,
                       [NSURLCredential credentialForTrust:trust]);
          } else {
            completion(NSURLSessionAuthChallengePerformDefaultHandling, nil);
          }
          CFRelease(trust);
        });
    return;
  }

  bool httpAuth =
      [method isEqualToString:NSURLAuthenticationMethodDefault] ||
      [method isEqualToString:NSURLAuthenticationMethodHTTPBasic] ||
      [method isEqualToString:NSURLAuthenticationMethodHTTPDigest] ||
      [method isEqualToString:NSURLAuthenticationMethodNTLM] ||
      [method isEqualToString:NSURLAuthenticationMethodNegotiate];
  if (!httpAuth) {
    // Client certificates and anything else: WebKit's default (no client
    // certificate is offered).
    completion(NSURLSessionAuthChallengePerformDefaultHandling, nil);
    return;
  }
  NSString* scheme = @"basic";
  if ([method isEqualToString:NSURLAuthenticationMethodHTTPDigest]) {
    scheme = @"digest";
  } else if ([method isEqualToString:NSURLAuthenticationMethodNTLM]) {
    scheme = @"ntlm";
  } else if ([method isEqualToString:NSURLAuthenticationMethodNegotiate]) {
    scheme = @"negotiate";
  }
  NSString* protocol = [space protocol] ?: @"https";
  NSString* host = [space host] ?: @"";
  NSString* url = [space port] > 0
                      ? [NSString stringWithFormat:@"%@://%@:%ld/", protocol,
                                                   host, (long)[space port]]
                      : [NSString stringWithFormat:@"%@://%@/", protocol, host];
  NSString* user = [[aChallenge proposedCredential] user] ?: @"";
  AskListener(_tabId, "auth",
              @{
                @"url" : url,
                @"realm" : [space realm] ?: @"",
                @"scheme" : scheme,
                @"proxy" : @([space isProxy]),
                @"failed" : @([aChallenge previousFailureCount] > 0),
                @"username" : user,
              },
              ^(NSDictionary* aResponse) {
                NSString* name = aResponse[@"username"];
                NSString* pass = aResponse[@"password"];
                if (![name isKindOfClass:[NSString class]] ||
                    ![pass isKindOfClass:[NSString class]]) {
                  completion(NSURLSessionAuthChallengeCancelAuthenticationChallenge,
                             nil);
                  return;
                }
                // Session-only, like Gecko's in-memory HTTP auth cache;
                // saving is the password manager's job.
                completion(NSURLSessionAuthChallengeUseCredential,
                           [NSURLCredential
                               credentialWithUser:name
                                         password:pass
                                      persistence:
                                          NSURLCredentialPersistenceForSession]);
              });
}

// WKUIDelegate: JS dialogs, the file picker, and camera/microphone go
// through Gecko's own tab-modal prompts, file picker, and permission
// doorhanger. Unanswered (tab gone): WebKit's defaults.
- (void)webView:(id)aWebView
    runJavaScriptAlertPanelWithMessage:(NSString*)aMessage
                      initiatedByFrame:(id)aFrame
                     completionHandler:(void (^)(void))aCompletion {
  if (!aCompletion) {
    return;
  }
  void (^completion)(void) = [[aCompletion copy] autorelease];
  if (!_observing) {
    completion();
    return;
  }
  AskListener(_tabId, "dialog",
              @{
                @"kind" : @"alert",
                @"message" : aMessage ?: @"",
                @"origin" : FrameOrigin(aFrame),
              },
              ^(NSDictionary* aResponse) {
                completion();
              });
}

- (void)webView:(id)aWebView
    runJavaScriptConfirmPanelWithMessage:(NSString*)aMessage
                        initiatedByFrame:(id)aFrame
                       completionHandler:(void (^)(BOOL))aCompletion {
  if (!aCompletion) {
    return;
  }
  void (^completion)(BOOL) = [[aCompletion copy] autorelease];
  if (!_observing) {
    completion(NO);
    return;
  }
  AskListener(_tabId, "dialog",
              @{
                @"kind" : @"confirm",
                @"message" : aMessage ?: @"",
                @"origin" : FrameOrigin(aFrame),
              },
              ^(NSDictionary* aResponse) {
                completion([aResponse[@"ok"] boolValue]);
              });
}

- (void)webView:(id)aWebView
    runJavaScriptTextInputPanelWithPrompt:(NSString*)aPrompt
                              defaultText:(NSString*)aDefaultText
                         initiatedByFrame:(id)aFrame
                        completionHandler:(void (^)(NSString*))aCompletion {
  if (!aCompletion) {
    return;
  }
  void (^completion)(NSString*) = [[aCompletion copy] autorelease];
  if (!_observing) {
    completion(nil);
    return;
  }
  AskListener(_tabId, "dialog",
              @{
                @"kind" : @"prompt",
                @"message" : aPrompt ?: @"",
                @"value" : aDefaultText ?: @"",
                @"origin" : FrameOrigin(aFrame),
              },
              ^(NSDictionary* aResponse) {
                id value = aResponse[@"value"];
                completion([aResponse[@"ok"] boolValue] &&
                                   [value isKindOfClass:[NSString class]]
                               ? (NSString*)value
                               : nil);
              });
}

- (void)webView:(id)aWebView
    runOpenPanelWithParameters:(id)aParameters
              initiatedByFrame:(id)aFrame
             completionHandler:(void (^)(NSArray*))aCompletion {
  if (!aCompletion) {
    return;
  }
  void (^completion)(NSArray*) = [[aCompletion copy] autorelease];
  if (!_observing) {
    completion(nil);
    return;
  }
  BOOL multiple = NO;
  BOOL directories = NO;
  @try {
    multiple = [[aParameters valueForKey:@"allowsMultipleSelection"] boolValue];
    directories = [[aParameters valueForKey:@"allowsDirectories"] boolValue];
  } @catch (NSException* ex) {
  }
  AskListener(_tabId, "openpanel",
              @{
                @"multiple" : @(multiple),
                @"directories" : @(directories),
              },
              ^(NSDictionary* aResponse) {
                NSArray* paths = aResponse[@"paths"];
                if (![paths isKindOfClass:[NSArray class]] || !paths.count) {
                  completion(nil);
                  return;
                }
                NSMutableArray* urls = [NSMutableArray array];
                for (id path in paths) {
                  if ([path isKindOfClass:[NSString class]]) {
                    [urls addObject:[NSURL fileURLWithPath:path]];
                  }
                }
                completion(urls.count ? urls : nil);
              });
}

- (void)webView:(id)aWebView
    requestMediaCapturePermissionForOrigin:(id)aOrigin
                          initiatedByFrame:(id)aFrame
                                      type:(NSInteger)aType
                           decisionHandler:(void (^)(NSInteger))aDecision {
  if (!aDecision) {
    return;
  }
  void (^decision)(NSInteger) = [[aDecision copy] autorelease];
  if (!_observing) {
    decision(2);  // WKPermissionDecisionDeny
    return;
  }
  // WKMediaCaptureType: 0 camera, 1 microphone, 2 both.
  AskListener(_tabId, "media",
              @{
                @"origin" : OriginString(aOrigin),
                @"frameOrigin" : FrameOrigin(aFrame),
                @"camera" : @(aType == 0 || aType == 2),
                @"microphone" : @(aType == 1 || aType == 2),
              },
              ^(NSDictionary* aResponse) {
                decision([aResponse[@"allow"] boolValue] ? 1 : 2);
              });
}

// W32 parity: Gecko's own context menu (nsContextMenu) replaces WebKit's, as
// it does Chromium's. WebKit gets an empty menu (nothing shows); what was
// right-clicked goes to WhimsyEngineContextMenu as a "contextmenu" event, in
// the view's points, after Whimsy's world reads the selection.
- (void)_webView:(id)aWebView
    getContextMenuFromProposedMenu:(NSMenu*)aMenu
                        forElement:(id)aElement
                          userInfo:(id)aUserInfo
                 completionHandler:(void (^)(NSMenu*))aCompletion {
  if (aCompletion) {
    // No menu at all, rather than an empty one: WebKit then runs no menu
    // tracking of its own, which a right-click right after Gecko's menu
    // closed could leave running with nothing to end it (no more right-clicks
    // reached the page).
    aCompletion(nil);
  }
  if (!_observing || !aWebView) {
    return;
  }
  NSView* view = (NSView*)aWebView;
  NSPoint point = [view convertPoint:[[view window]
                                         mouseLocationOutsideOfEventStream]
                            fromView:nil];
  if (![view isFlipped]) {
    point.y = NSHeight([view bounds]) - point.y;
  }
  NSMutableDictionary* info = [NSMutableDictionary dictionary];
  info[@"x"] = @(point.x);
  info[@"y"] = @(point.y);
  // Which of WebKit's menu asks this is, for a test's failure message.
  static uint32_t sMenuAsks = 0;
  info[@"seq"] = @(++sMenuAsks);
  // What WebKit offered says what the page allows (a selection to copy, an
  // editable field to cut from and paste into).
  NSMutableSet* offered = [NSMutableSet set];
  for (NSMenuItem* item in [aMenu itemArray]) {
    if ([item respondsToSelector:@selector(identifier)] && item.identifier) {
      [offered addObject:item.identifier];
    }
  }
  id hit = nil;
  @try {
    if ([aElement respondsToSelector:NSSelectorFromString(@"hitTestResult")]) {
      hit = [aElement valueForKey:@"hitTestResult"];
    }
  } @catch (NSException*) {
    hit = nil;
  }
  auto hitString = ^NSString*(NSString* aKey) {
    @try {
      if (hit && [hit respondsToSelector:NSSelectorFromString(aKey)]) {
        id value = [hit valueForKey:aKey];
        if ([value isKindOfClass:[NSURL class]]) {
          return [(NSURL*)value absoluteString] ?: @"";
        }
        if ([value isKindOfClass:[NSString class]]) {
          return (NSString*)value;
        }
      }
    } @catch (NSException*) {
    }
    return @"";
  };
  auto hitBool = ^bool(NSString* aKey) {
    @try {
      if (hit && [hit respondsToSelector:NSSelectorFromString(aKey)]) {
        return [[hit valueForKey:aKey] boolValue];
      }
    } @catch (NSException*) {
    }
    return false;
  };
  NSString* image = hitString(@"absoluteImageURL");
  NSString* mediaURL = hitString(@"absoluteMediaURL");
  NSInteger elementType = 0;  // _WKHitTestResultElementType: 1 audio, 2 video
  @try {
    if (hit && [hit respondsToSelector:NSSelectorFromString(@"elementType")]) {
      elementType = [[hit valueForKey:@"elementType"] integerValue];
    }
  } @catch (NSException*) {
  }
  NSString* mediaType = @"";
  NSString* src = @"";
  if (mediaURL.length && elementType == 1) {
    mediaType = @"audio";
    src = mediaURL;
  } else if (mediaURL.length) {
    mediaType = @"video";
    src = mediaURL;
  } else if (image.length) {
    mediaType = @"image";
    src = image;
  }
  info[@"linkURL"] = hitString(@"absoluteLinkURL");
  info[@"linkText"] = hitString(@"linkLabel");
  info[@"titleText"] = hitString(@"linkTitle");
  info[@"srcURL"] = src;
  info[@"mediaType"] = mediaType;
  info[@"hasImageContents"] = @(image.length > 0);
  bool editable = hitBool(@"isContentEditable") ||
                  [offered containsObject:@"WKMenuItemIdentifierPaste"];
  info[@"isEditable"] = @(editable);
  NSUndoManager* undo = [view undoManager];
  info[@"edit"] = @{
    @"undo" : @(editable && [undo canUndo]),
    @"redo" : @(editable && [undo canRedo]),
    @"cut" : @([offered containsObject:@"WKMenuItemIdentifierCut"]),
    @"copy" : @([offered containsObject:@"WKMenuItemIdentifierCopy"]),
    @"paste" : @([offered containsObject:@"WKMenuItemIdentifierPaste"]),
    @"delete" : @(editable),
    @"selectAll" : @YES,
  };
  NSString* page = [[view valueForKey:@"URL"] absoluteString] ?: @"";
  info[@"pageURL"] = page;
  info[@"frameURL"] = page;
  // W32 gaps: the frame the right-click hit (kContextScript said which),
  // which the menu's rows act on until the next menu.
  id frame = nil;
  if (TabEntry* entry = FindEntry(_tabId)) {
    frame = [[entry->mContextFrame retain] autorelease];
    [entry->mContextFrame release];
    entry->mContextFrame = nil;
    [entry->mMenuFrame release];
    entry->mMenuFrame = [frame retain];
  }
  info[@"inFrame"] = @(frame != nil);
  info[@"frameKey"] = frame ? @"context" : @"";
  if (frame) {
    @try {
      NSString* frameURL =
          [[[frame valueForKey:@"request"] URL] absoluteString];
      if (frameURL.length) {
        info[@"frameURL"] = frameURL;
      }
    } @catch (NSException*) {
    }
  }
  // A misspelled word under the pointer in a field: NSSpellChecker's guesses
  // in the page's spelling document (WebKit checks with it too).
  NSString* word = hitString(@"lookupText");
  TabEntry* spellEntry = FindEntry(_tabId);
  NSInteger spellTag =
      SpellDocumentTagOf(spellEntry ? spellEntry->mWebView : nil);
  info[@"spellCheck"] = @(editable);
  // What the spelling check saw, for a test's failure message.
  info[@"spellLookup"] = @{@"word" : word ?: @"", @"tag" : @(spellTag)};
  info[@"misspelledWord"] = @"";
  info[@"suggestions"] = @[];
  void (^checkSpelling)(NSMutableDictionary*, NSString*) =
      ^(NSMutableDictionary* aInfo, NSString* aWord) {
        if (!editable || !aWord.length || aWord.length >= 64 ||
            [aWord rangeOfCharacterFromSet:[NSCharacterSet
                                               whitespaceAndNewlineCharacterSet]]
                    .location != NSNotFound) {
          return;
        }
        NSSpellChecker* checker = [NSSpellChecker sharedSpellChecker];
        // The system's spelling language, not the shared checker's current
        // one, which a Chromium tab's Languages choice changes for the
        // whole process.
        NSString* language = [[checker userPreferredLanguages] firstObject];
        aInfo[@"spellLanguage"] = @{
          @"used" : language ?: @"",
          @"current" : [checker language] ?: @"",
          @"auto" : @([checker automaticallyIdentifiesLanguages]),
          @"ignored" : @([[checker ignoredWordsInSpellDocumentWithTag:spellTag]
              containsObject:aWord]),
          @"learned" : @([checker hasLearnedWord:aWord])
        };
        NSRange bad = [checker checkSpellingOfString:aWord
                                          startingAt:0
                                            language:language
                                                wrap:NO
                              inSpellDocumentWithTag:spellTag
                                           wordCount:nullptr];
        if (bad.location != NSNotFound) {
          aInfo[@"misspelledWord"] = aWord;
          aInfo[@"suggestions"] =
              [checker guessesForWordRange:NSMakeRange(0, aWord.length)
                                  inString:aWord
                                  language:language
                    inSpellDocumentWithTag:spellTag]
                  ?: @[];
        }
      };
  checkSpelling(info, word);
  uint32_t tabId = _tabId;
  NSMutableDictionary* held = [[info retain] autorelease];
  NSString* probe = [NSString
      stringWithFormat:
          @"const px = %f, py = %f;"
           "const a = document.activeElement;"
           "const at = (globalThis.__whimsyFrame &&"
           "  globalThis.__whimsyFrame.target()) ||"
           "  document.elementFromPoint(%f, %f);"
           "const m = at && at.closest ? at.closest('video, audio') : null;"
           "const media = m ? { paused: m.paused || m.ended, muted: m.muted,"
           "  loop: m.loop, controls: m.controls, error: !!m.error,"
           "  hasAudio: true } : null;"
           "let text = String(getSelection() || '');",
          point.x, point.y, point.x, point.y];
  RunGuardedInFrame(tabId, frame,
             [probe stringByAppendingString:
                        @"const field = a && (a.localName == 'input' ||"
              "  a.localName == 'textarea');"
              "if (!text && field) {"
              "  try {"
              "    text = a.value.substring(a.selectionStart, a.selectionEnd);"
              "  } catch {}"
              "}"
              // The word under the pointer, when WebKit's hit test
              // gave none (it doesn't in a contenteditable element).
              "let word = '';"
              "try {"
              "  const c = document.caretRangeFromPoint(px, py);"
              "  const n = c && c.startContainer;"
              "  if (n && n.nodeType == 3) {"
              "    const t = n.data, w = /[\\p{L}\\p{M}'\u2019]/u;"
              "    let s = c.startOffset, e = s;"
              "    while (s > 0 && w.test(t[s - 1])) s--;"
              "    while (e < t.length && w.test(t[e])) e++;"
              "    word = t.slice(s, e);"
              "  }"
              "} catch {}"
              "return { text, media, word, charset: document.characterSet,"
              "  password: !!field && a.type == 'password' };"],
             nil, ^(id aResult, NSString* aFailure) {
               if ([aResult isKindOfClass:[NSDictionary class]]) {
                 NSDictionary* r = (NSDictionary*)aResult;
                 if ([r[@"text"] isKindOfClass:[NSString class]]) {
                   held[@"selectionText"] = r[@"text"];
                 }
                 if ([r[@"charset"] isKindOfClass:[NSString class]]) {
                   held[@"charset"] = r[@"charset"];
                 }
                 held[@"isPassword"] = @([r[@"password"] boolValue]);
                 if ([r[@"media"] isKindOfClass:[NSDictionary class]]) {
                   held[@"media"] = r[@"media"];
                 }
                 if (![held[@"misspelledWord"] length] &&
                     [r[@"word"] isKindOfClass:[NSString class]]) {
                   held[@"spellLookup"] =
                       @{@"word" : r[@"word"], @"tag" : @(spellTag),
                         @"from" : @"page"};
                   checkSpelling(held, r[@"word"]);
                 }
               }
               NotifyListener(tabId, "contextmenu", ToJSON(held));
             });
}

@end

// W32 epoch guard: messages from Whimsy's isolated-world script. Only the
// entry's own web view and its main frame count; a scroll report from any
// document but the current one is dropped.
@interface WhimsyWebKitScriptHandler : NSObject {
  uint32_t _tabId;
}
- (instancetype)initWithTabId:(uint32_t)aTabId;
@end

@implementation WhimsyWebKitScriptHandler

- (instancetype)initWithTabId:(uint32_t)aTabId {
  if ((self = [super init])) {
    _tabId = aTabId;
  }
  return self;
}

- (void)userContentController:(id)aController
      didReceiveScriptMessage:(id)aMessage {
  TabEntry* entry = FindEntry(_tabId);
  if (!entry || !entry->mWebView) {
    return;
  }
  @try {
    if ([aMessage valueForKey:@"webView"] != entry->mWebView) {
      return;
    }
    id frameInfo = [aMessage valueForKey:@"frameInfo"];
    NSDictionary* body = [aMessage valueForKey:@"body"];
    if (![body isKindOfClass:[NSDictionary class]]) {
      return;
    }
    if ([body[@"t"] isEqual:@"ctx"]) {
      // W32 gaps: any frame; it only says where the right-click was.
      [entry->mContextFrame release];
      entry->mContextFrame = IsMainFrame(frameInfo) ? nil : [frameInfo retain];
      return;
    }
    if (!IsMainFrame(frameInfo)) {
      return;
    }
    NSString* epoch = body[@"e"];
    NSString* type = body[@"t"];
    if (![epoch isKindOfClass:[NSString class]] || !epoch.length ||
        ![type isKindOfClass:[NSString class]]) {
      return;
    }
    if ([type isEqualToString:@"login"]) {
      // W32: only the current document of the main frame, and only while its
      // security origin is the origin of the page's URL. The origin Gecko
      // gets is the one checked here, never one the message names.
      NSString* origin = VerifiedMainFrameOrigin(
          entry->mWebView, [aMessage valueForKey:@"frameInfo"]);
      if (!origin || ![epoch isEqualToString:entry->mEpoch] ||
          ![body[@"k"] isKindOfClass:[NSString class]]) {
        return;
      }
      NSMutableDictionary* payload = [[body mutableCopy] autorelease];
      [payload removeObjectForKey:@"t"];
      payload[@"origin"] = origin;
      NotifyListener(_tabId, "login", ToJSON(payload));
      return;
    }
    if ([type isEqualToString:@"epoch"]) {
      if (![epoch isEqualToString:entry->mEpoch]) {
        [entry->mEpoch release];
        entry->mEpoch = [epoch copy];
      }
    } else if (![type isEqualToString:@"scroll"] ||
               ![epoch isEqualToString:entry->mEpoch]) {
      return;
    }
    id x = body[@"x"];
    id y = body[@"y"];
    if ([x isKindOfClass:[NSNumber class]] &&
        [y isKindOfClass:[NSNumber class]]) {
      entry->mScrollX = [x doubleValue];
      entry->mScrollY = [y doubleValue];
    }
  } @catch (NSException* ex) {
  }
}

@end

// W32: one WebKit download, reported to Firefox's downloads list. It keeps
// the listener of the tab it started in, so it outlives that tab.
@interface WhimsyWebKitDownload : NSObject {
 @public
  uint32_t _dlId;
  uint32_t _tabId;
  id _download;  // retained (WKDownload*)
  NSString* _tag;  // retained; startDownload()'s, for the destination request
  nsIWhimsyEngineTabListener* _listener;  // strong (manual AddRef)
  bool _observing;
  bool _done;
  CFAbsoluteTime _lastProgress;
}
- (instancetype)initWithId:(uint32_t)aId
                     tabId:(uint32_t)aTabId
                  download:(id)aDownload
                  listener:(nsIWhimsyEngineTabListener*)aListener;
- (void)send:(NSDictionary*)aPayload type:(const char*)aType;
- (void)finishWithState:(NSString*)aState;
@end

namespace {
static NSMutableDictionary* gDownloads = nil;  // @(dlId) -> download
static uint32_t gNextDownloadId = 1;
}  // namespace

@implementation WhimsyWebKitDownload

- (instancetype)initWithId:(uint32_t)aId
                     tabId:(uint32_t)aTabId
                  download:(id)aDownload
                  listener:(nsIWhimsyEngineTabListener*)aListener {
  if ((self = [super init])) {
    _dlId = aId;
    _tabId = aTabId;
    _download = [aDownload retain];
    _listener = aListener;
    NS_IF_ADDREF(_listener);
    @try {
      [_download addObserver:self
                  forKeyPath:@"progress.completedUnitCount"
                     options:0
                     context:nil];
      _observing = true;
    } @catch (NSException* ex) {
    }
  }
  return self;
}

- (void)dealloc {
  [self stopObserving];
  [_download release];
  [_tag release];
  NS_IF_RELEASE(_listener);
  [super dealloc];
}

- (void)stopObserving {
  if (_observing) {
    _observing = false;
    @try {
      [_download removeObserver:self
                     forKeyPath:@"progress.completedUnitCount"];
    } @catch (NSException* ex) {
    }
  }
}

- (void)send:(NSDictionary*)aPayload type:(const char*)aType {
  if (!_listener) {
    return;
  }
  nsCOMPtr<nsIWhimsyEngineTabListener> listener = _listener;
  NSMutableDictionary* payload = [[aPayload mutableCopy] autorelease];
  payload[@"dl"] = @(_dlId);
  nsAutoString type;
  type.AssignASCII(aType);
  nsAutoString data;
  nsCocoaUtils::GetStringForNSString(ToJSON(payload), data);
  listener->OnEvent(_tabId, type, data);
}

- (void)finishWithState:(NSString*)aState {
  if (_done) {
    return;
  }
  _done = true;
  [self stopObserving];
  [[self retain] autorelease];
  [gDownloads removeObjectForKey:@(_dlId)];
  [self send:@{@"state" : aState} type:"download"];
  NS_IF_RELEASE(_listener);
}

- (void)observeValueForKeyPath:(NSString*)aKeyPath
                      ofObject:(id)aObject
                        change:(NSDictionary*)aChange
                       context:(void*)aContext {
  if (_done) {
    return;
  }
  if (![NSThread isMainThread]) {
    [self retain];
    dispatch_async(dispatch_get_main_queue(), ^{
      [self observeValueForKeyPath:aKeyPath
                          ofObject:aObject
                            change:nil
                           context:nullptr];
      [self release];
    });
    return;
  }
  CFAbsoluteTime now = CFAbsoluteTimeGetCurrent();
  if (now - _lastProgress < 0.25) {
    return;
  }
  _lastProgress = now;
  NSProgress* progress = [_download valueForKey:@"progress"];
  [self send:@{
    @"state" : @"progress",
    @"current" : @(progress.completedUnitCount),
    @"total" : @(progress.totalUnitCount),
  }
        type:"download"];
}

// WKDownloadDelegate

- (void)download:(id)aDownload
    decideDestinationUsingResponse:(NSURLResponse*)aResponse
                 suggestedFilename:(NSString*)aFilename
                 completionHandler:(void (^)(NSURL*))aCompletion {
  if (!aCompletion) {
    return;
  }
  void (^completion)(NSURL*) = [[aCompletion copy] autorelease];
  if (_done || !_listener) {
    completion(nil);
    return;
  }
  if (!gPending) {
    gPending = [[NSMutableDictionary alloc] init];
  }
  uint32_t req = gNextRequestId++;
  // Download requests aren't tied to a tab entry (id 0), so closing the tab
  // doesn't cancel them.
  WhimsyResponder responder = [[^(NSDictionary* aAnswer) {
    NSString* path = aAnswer[@"path"];
    completion([path isKindOfClass:[NSString class]] && path.length
                   ? [NSURL fileURLWithPath:path]
                   : nil);
  } copy] autorelease];
  gPending[@(req)] = @[ @(0), responder ];
  NSURLRequest* original = [aDownload valueForKey:@"originalRequest"];
  NSString* url = [[aResponse URL] absoluteString] ?:
                  [[original URL] absoluteString] ?: @"";
  [self send:@{
    @"req" : @(req),
    @"url" : url,
    @"filename" : aFilename ?: @"",
    @"mime" : [aResponse MIMEType] ?: @"",
    @"total" : @([aResponse expectedContentLength]),
    @"tag" : _tag ?: @"",
  }
        type:"download-destination"];
}

- (void)download:(id)aDownload
    didFailWithError:(NSError*)aError
          resumeData:(NSData*)aResumeData {
  [self finishWithState:@"failed"];
}

- (void)downloadDidFinish:(id)aDownload {
  [self finishWithState:@"done"];
}

@end

namespace {
static void StartWebKitDownload(uint32_t aTabId, id aDownload,
                                NSString* aTag) {
  TabEntry* entry = FindEntry(aTabId);
  if (!aDownload || !entry || !entry->mListener) {
    if (aDownload) {
      ((void (*)(id, SEL, void (^)(NSData*)))objc_msgSend)(
          aDownload, @selector(cancel:), nil);
    }
    return;
  }
  if (!gDownloads) {
    gDownloads = [[NSMutableDictionary alloc] init];
  }
  uint32_t dlId = gNextDownloadId++;
  WhimsyWebKitDownload* record =
      [[[WhimsyWebKitDownload alloc] initWithId:dlId
                                          tabId:aTabId
                                       download:aDownload
                                       listener:entry->mListener] autorelease];
  record->_tag = [aTag copy];
  gDownloads[@(dlId)] = record;
  @try {
    [aDownload setValue:record forKey:@"delegate"];
  } @catch (NSException* ex) {
  }
}
}  // namespace

namespace {

static bool IsEntryFocused(const TabEntry& aEntry) {
  if (!aEntry.mHost) {
    return false;
  }
  NSWindow* win = [aEntry.mHost window];
  if (!win) {
    return false;
  }
  NSResponder* first = [win firstResponder];
  if (![first isKindOfClass:[NSView class]]) {
    return false;
  }
  return [(NSView*)first isDescendantOf:aEntry.mHost];
}

// The address that names WebKit's holes among every engine's.
static const int kWebKitHoleOwner = 0;

// Hands every visible "below"-mode tab attached to a ChildView to the shared
// hole registry, which rebuilds the ChildView's hit-test holes and mask.
static void UpdateHoles(NSView* aChildView) {
  if (!aChildView) {
    return;
  }
  std::vector<EngineHole> holes;
  if (gTabs) {
    for (const auto& entry : *gTabs) {
      if (entry.mChildView == aChildView && entry.mBelow && entry.mVisible &&
          !NSIsEmptyRect(entry.mHoleInChild)) {
        holes.push_back(EngineHole{entry.mHoleInChild, entry.mHoleRadius,
                                   entry.mExclusionsInChild,
                                   entry.mHitOnlyInChild});
      }
    }
  }
  SetWindowHoles(aChildView, &kWebKitHoleOwner, std::move(holes));
}

// The key monitor's finder: the first visible WebKit tab in aWindow holding
// focus.
static bool FindFocusedTab(NSWindow* aWindow, NSView** aChildView,
                           const std::vector<ReservedShortcut>** aShortcuts) {
  if (!gTabs) {
    return false;
  }
  for (const auto& entry : *gTabs) {
    if (entry.mVisible && entry.mChildView &&
        [entry.mChildView window] == aWindow && IsEntryFocused(entry)) {
      *aChildView = entry.mChildView;
      *aShortcuts = &entry.mReservedShortcuts;
      return true;
    }
  }
  return false;
}

static bool OnPageClick(NSView* aHit) {
  if (gTabs) {
    for (const auto& entry : *gTabs) {
      if (entry.mVisible && entry.mHost &&
          [aHit isDescendantOf:entry.mHost] && IsEntryFocused(entry)) {
        NotifyListener(entry.mId, "page-focus");
        return true;
      }
    }
  }
  return false;
}

static void DestroyEntry(TabEntry& aEntry) {
  NSView* child = aEntry.mChildView;
  if (IsEntryFocused(aEntry) && child) {
    [[child window] makeFirstResponder:child];
  }
  CancelPendingForTab(aEntry.mId);
  if (aEntry.mUserContent) {
    @try {
      SEL removeSel = NSSelectorFromString(
          @"removeScriptMessageHandlerForName:contentWorld:");
      id world = WhimsyContentWorld();
      if (world && [aEntry.mUserContent respondsToSelector:removeSel]) {
        ((void (*)(id, SEL, NSString*, id))objc_msgSend)(
            aEntry.mUserContent, removeSel, @"whimsy", world);
      }
      [aEntry.mUserContent performSelector:@selector(removeAllUserScripts)];
    } @catch (NSException* ex) {
    }
    [aEntry.mUserContent release];
    aEntry.mUserContent = nil;
  }
  [aEntry.mScriptHandler release];
  aEntry.mScriptHandler = nil;
  [aEntry.mEpoch release];
  aEntry.mEpoch = nil;
  [aEntry.mContextFrame release];
  aEntry.mContextFrame = nil;
  [aEntry.mMenuFrame release];
  aEntry.mMenuFrame = nil;
  if (aEntry.mObserver) {
    [(WhimsyWebKitObserver*)aEntry.mObserver detach];
    [aEntry.mObserver release];
    aEntry.mObserver = nil;
  }
  if (aEntry.mWebView) {
    [aEntry.mWebView removeFromSuperview];
    [aEntry.mWebView release];
    aEntry.mWebView = nil;
  }
  if (aEntry.mHost) {
    aEntry.mHost.childView = nil;
    [aEntry.mHost removeFromSuperview];
    [aEntry.mHost release];
    aEntry.mHost = nil;
  }
  aEntry.mListener = nullptr;
  aEntry.mChildView = nil;
  aEntry.mHoleInChild = NSZeroRect;
  aEntry.mExclusionsInChild.clear();
  aEntry.mHitOnlyInChild.clear();
  aEntry.mReservedShortcuts.clear();
  if (child) {
    UpdateHoles(child);
  }
}

// W30 cookie copy: the WKHTTPCookieStore of one persistent per-profile data
// store. Only a UUID names one; the ephemeral store (and so anything private)
// is never read or written.
static id CookieStoreForDataStoreId(const nsAString& aDataStoreId) {
  if (!EnsureWebKitLoaded() || !HasPersistentDataStoreAPI()) {
    return nil;
  }
  NSString* uuidStr = nsCocoaUtils::ToNSString(aDataStoreId);
  NSUUID* uuid = [[[NSUUID alloc] initWithUUIDString:uuidStr] autorelease];
  if (!uuid) {
    return nil;
  }
  Class storeClass = NSClassFromString(@"WKWebsiteDataStore");
  id store = ((id (*)(id, SEL, NSUUID*))objc_msgSend)(
      storeClass, @selector(dataStoreForIdentifier:), uuid);
  if (!store || ![store respondsToSelector:@selector(httpCookieStore)]) {
    return nil;
  }
  return [store performSelector:@selector(httpCookieStore)];
}

// A cookie belongs to the site when its domain (leading dot dropped) is the
// site's registrable domain or a subdomain of it.
static bool CookieDomainInSite(NSString* aDomain, NSString* aBaseDomain) {
  if (!aDomain.length || !aBaseDomain.length) {
    return false;
  }
  NSString* domain = [aDomain lowercaseString];
  if ([domain hasPrefix:@"."]) {
    domain = [domain substringFromIndex:1];
  }
  NSString* base = [aBaseDomain lowercaseString];
  return [domain isEqualToString:base] ||
         [domain hasSuffix:[@"." stringByAppendingString:base]];
}

// CHIPS cookies carry a storage partition; they belong to an embedding site,
// so they never travel.
static bool IsPartitionedCookie(NSHTTPCookie* aCookie) {
  SEL sel = NSSelectorFromString(@"_storagePartition");
  if (![aCookie respondsToSelector:sel]) {
    return false;
  }
  id partition = [aCookie performSelector:sel];
  return [partition isKindOfClass:[NSString class]] &&
         [(NSString*)partition length] > 0;
}

static NSDictionary* CookieToDict(NSHTTPCookie* aCookie) {
  NSDate* expires = aCookie.sessionOnly ? nil : aCookie.expiresDate;
  NSString* sameSite = @"";
  if (@available(macOS 10.15, *)) {
    NSString* policy = aCookie.sameSitePolicy;
    if ([policy isEqualToString:NSHTTPCookieSameSiteLax]) {
      sameSite = @"lax";
    } else if ([policy isEqualToString:NSHTTPCookieSameSiteStrict]) {
      sameSite = @"strict";
    }
  }
  return @{
    @"name" : aCookie.name ?: @"",
    @"value" : aCookie.value ?: @"",
    @"domain" : aCookie.domain ?: @"",
    @"path" : aCookie.path.length ? aCookie.path : @"/",
    @"expires" : @(expires ? llround([expires timeIntervalSince1970] * 1000.0)
                           : 0),
    @"secure" : @(aCookie.secure),
    @"httpOnly" : @(aCookie.HTTPOnly),
    @"sameSite" : sameSite,
  };
}

static NSHTTPCookie* CookieFromDict(NSDictionary* aDict) {
  NSString* name = aDict[@"name"];
  NSString* value = aDict[@"value"];
  NSString* domain = aDict[@"domain"];
  NSString* path = aDict[@"path"];
  if (![name isKindOfClass:[NSString class]] || !name.length ||
      ![value isKindOfClass:[NSString class]] ||
      ![domain isKindOfClass:[NSString class]] || !domain.length) {
    return nil;
  }
  NSMutableDictionary* props = [NSMutableDictionary dictionary];
  props[NSHTTPCookieName] = name;
  props[NSHTTPCookieValue] = value;
  // A leading dot makes a domain cookie; without one NSHTTPCookie is
  // host-only, matching Gecko's host/isDomain split.
  props[NSHTTPCookieDomain] = domain;
  props[NSHTTPCookiePath] =
      [path isKindOfClass:[NSString class]] && path.length ? path : @"/";
  NSNumber* expires = aDict[@"expires"];
  if ([expires isKindOfClass:[NSNumber class]] && expires.doubleValue > 0) {
    props[NSHTTPCookieExpires] =
        [NSDate dateWithTimeIntervalSince1970:expires.doubleValue / 1000.0];
  } else {
    props[NSHTTPCookieDiscard] = @"TRUE";
  }
  if ([aDict[@"secure"] boolValue]) {
    props[NSHTTPCookieSecure] = @"TRUE";
  }
  if ([aDict[@"httpOnly"] boolValue]) {
    // Foundation has no public constant for this key; "HttpOnly" is the one
    // NSHTTPCookie reads.
    props[@"HttpOnly"] = @"TRUE";
  }
  if (@available(macOS 10.15, *)) {
    NSString* sameSite = aDict[@"sameSite"];
    if ([sameSite isEqual:@"lax"]) {
      props[NSHTTPCookieSameSitePolicy] = NSHTTPCookieSameSiteLax;
    } else if ([sameSite isEqual:@"strict"]) {
      props[NSHTTPCookieSameSitePolicy] = NSHTTPCookieSameSiteStrict;
    }
  }
  return [NSHTTPCookie cookieWithProperties:props];
}

}  // namespace

namespace whimsy {

NS_IMPL_ISUPPORTS(nsWhimsyWebKit, nsIWhimsyEngineTab)

nsWhimsyWebKit::~nsWhimsyWebKit() {
  if (gTabs) {
    for (auto& entry : *gTabs) {
      DestroyEntry(entry);
    }
  }
}

NS_IMETHODIMP
nsWhimsyWebKit::GetEngine(nsACString& aEngine) {
  aEngine.AssignLiteral("webkit");
  return NS_OK;
}

NS_IMETHODIMP
nsWhimsyWebKit::Available(mozIDOMWindowProxy* aWindow, bool* aOut) {
  NS_OBJC_BEGIN_TRY_BLOCK_RETURN;
  NS_ENSURE_ARG_POINTER(aOut);
  *aOut = false;
  if (!XRE_IsParentProcess() || gfxPlatform::IsHeadless()) {
    return NS_OK;
  }
  if (!EnsureWebKitLoaded() || !HasPersistentDataStoreAPI()) {
    return NS_OK;
  }
  if (aWindow && ChildViewForWindow(aWindow) == nil) {
    return NS_OK;
  }
  *aOut = true;
  return NS_OK;
  NS_OBJC_END_TRY_BLOCK_RETURN(NS_ERROR_FAILURE);
}

NS_IMETHODIMP
nsWhimsyWebKit::CreateTab(mozIDOMWindowProxy* aWindow,
                          const nsAString& aDataStoreId,
                          const nsAString& aLayerMode,
                          nsIWhimsyEngineTabListener* aListener,
                          uint32_t* aOutId) {
  NS_OBJC_BEGIN_TRY_BLOCK_RETURN;
  NS_ENSURE_ARG_POINTER(aOutId);
  *aOutId = 0;

  if (!XRE_IsParentProcess() || gfxPlatform::IsHeadless() ||
      !EnsureWebKitLoaded() || !HasPersistentDataStoreAPI()) {
    return NS_ERROR_NOT_AVAILABLE;
  }
  NSView* childView = ChildViewForWindow(aWindow);
  if (!childView) {
    return NS_ERROR_NOT_AVAILABLE;
  }

  if (!gTabs) {
    gTabs = new nsTArray<TabEntry>();
    RunOnShutdown([] {
      if (gTabs) {
        for (auto& entry : *gTabs) {
          DestroyEntry(entry);
        }
        gTabs = nullptr;
      }
    });
  }
  EnsureKeyMonitor(FindFocusedTab);
  EnsurePageClickMonitor(OnPageClick);

  bool below = aLayerMode.EqualsLiteral("below");
  NSRect initial = NSMakeRect(0, 0, 10, 10);
  WhimsyWebKitHost* host =
      [[WhimsyWebKitHost alloc] initWithFrame:initial];
  host.childView = childView;
  host.autoresizingMask = NSViewNotSizable;

  Class configClass = NSClassFromString(@"WKWebViewConfiguration");
  Class storeClass = NSClassFromString(@"WKWebsiteDataStore");
  Class webViewClass = NSClassFromString(@"WKWebView");
  if (!configClass || !storeClass || !webViewClass) {
    [host release];
    return NS_ERROR_NOT_AVAILABLE;
  }

  EnsureViewClassAcceptsFirstMouse(webViewClass);

  id config = [[configClass alloc] init];
  if (!aDataStoreId.IsEmpty()) {
    NSString* uuidStr = nsCocoaUtils::ToNSString(aDataStoreId);
    NSUUID* uuid = [[[NSUUID alloc] initWithUUIDString:uuidStr] autorelease];
    if (uuid &&
        [storeClass respondsToSelector:@selector(dataStoreForIdentifier:)]) {
      id store = ((id (*)(id, SEL, NSUUID*))objc_msgSend)(
          storeClass, @selector(dataStoreForIdentifier:), uuid);
      if (store) {
        [config setValue:store forKey:@"websiteDataStore"];
      }
    } else if (aDataStoreId.EqualsLiteral("ephemeral")) {
      id store = [storeClass performSelector:@selector(nonPersistentDataStore)];
      if (store) {
        [config setValue:store forKey:@"websiteDataStore"];
      }
    }
  }

  // Safari-style Version/x Safari/y user-agent suffix so sites recognize
  // WebKit as Safari rather than an embedded web view.
  @try {
    [config setValue:SafariApplicationName()
              forKey:@"applicationNameForUserAgent"];
    id prefs = [config valueForKey:@"preferences"];
    if (prefs) {
      [prefs setValue:@YES forKey:@"javaScriptCanOpenWindowsAutomatically"];
    }
  } @catch (NSException* ex) {
  }

  // No shipped default: only disposable smoke profiles enable this.
  // WebKit's real capture pipeline and permission delegate remain active.
  if (Preferences::GetBool("whimsy.webkit.testing.mockCaptureDevices", false)) {
    // Keep WebKit's website state within this run as well. No persistent
    // UUID store is ever used by the disposable smoke profile.
    Class store = NSClassFromString(@"WKWebsiteDataStore");
    [config setValue:[store performSelector:@selector(nonPersistentDataStore)]
             forKey:@"websiteDataStore"];
    id prefs = [config valueForKey:@"preferences"];
    SEL mock = NSSelectorFromString(@"_setMockCaptureDevicesEnabled:");
    SEL secure = NSSelectorFromString(@"_setMediaCaptureRequiresSecureConnection:");
    SEL prompt = NSSelectorFromString(@"_setMockCaptureDevicesPromptEnabled:");
    SEL devices = NSSelectorFromString(@"_setMediaDevicesEnabled:");
    if (![prefs respondsToSelector:mock] || ![prefs respondsToSelector:secure] ||
        ![prefs respondsToSelector:prompt] || ![prefs respondsToSelector:devices]) {
      [config release];
      [host release];
      return NS_ERROR_NOT_AVAILABLE;  // Fail closed; never try real devices.
    }
    ((void (*)(id, SEL, BOOL))objc_msgSend)(prefs, mock, YES);
    // Mock sources otherwise auto-grant and skip our real permission delegate.
    ((void (*)(id, SEL, BOOL))objc_msgSend)(prefs, prompt, YES);
    ((void (*)(id, SEL, BOOL))objc_msgSend)(prefs, devices, YES);
    ((void (*)(id, SEL, BOOL))objc_msgSend)(prefs, secure, NO);
  }

  // W32 epoch guard: Whimsy's isolated-world script and its message
  // handler.
  uint32_t newId = gNextId++;
  WhimsyWebKitScriptHandler* scriptHandler = nil;
  id userContent = nil;
  @try {
    id world = WhimsyContentWorld();
    Class userScriptClass = NSClassFromString(@"WKUserScript");
    userContent = [config valueForKey:@"userContentController"];
    SEL initScriptSel = NSSelectorFromString(
        @"initWithSource:injectionTime:forMainFrameOnly:inContentWorld:");
    SEL addHandlerSel =
        NSSelectorFromString(@"addScriptMessageHandler:contentWorld:name:");
    if (world && userContent &&
        [userScriptClass instancesRespondToSelector:initScriptSel] &&
        [userContent respondsToSelector:addHandlerSel]) {
      id userScript =
          ((id (*)(id, SEL, NSString*, NSInteger, BOOL, id))objc_msgSend)(
              [userScriptClass alloc], initScriptSel, kEpochScript,
              0 /* WKUserScriptInjectionTimeAtDocumentStart */, YES, world);
      [userContent performSelector:@selector(addUserScript:)
                        withObject:userScript];
      [userScript release];
      id loginScript =
          ((id (*)(id, SEL, NSString*, NSInteger, BOOL, id))objc_msgSend)(
              [userScriptClass alloc], initScriptSel, kLoginScript,
              0 /* WKUserScriptInjectionTimeAtDocumentStart */, YES, world);
      [userContent performSelector:@selector(addUserScript:)
                        withObject:loginScript];
      [loginScript release];
      id contextScript =
          ((id (*)(id, SEL, NSString*, NSInteger, BOOL, id))objc_msgSend)(
              [userScriptClass alloc], initScriptSel, kContextScript,
              0 /* WKUserScriptInjectionTimeAtDocumentStart */, NO, world);
      [userContent performSelector:@selector(addUserScript:)
                        withObject:contextScript];
      [contextScript release];
      scriptHandler = [[WhimsyWebKitScriptHandler alloc] initWithTabId:newId];
      ((void (*)(id, SEL, id, id, NSString*))objc_msgSend)(
          userContent, addHandlerSel, scriptHandler, world, @"whimsy");
      [userContent retain];
    } else {
      userContent = nil;
    }
  } @catch (NSException* ex) {
    userContent = nil;
  }

  SEL initSel = @selector(initWithFrame:configuration:);
  id rawWebView = [webViewClass alloc];
  NSView* webView = ((NSView * (*)(id, SEL, NSRect, id)) objc_msgSend)(
      rawWebView, initSel, host.bounds, config);
  [config release];
  if (!webView) {
    [scriptHandler release];
    [userContent release];
    [host release];
    return NS_ERROR_FAILURE;
  }
  webView.autoresizingMask = NSViewWidthSizable | NSViewHeightSizable;
  EnsureViewHierarchyAcceptsFirstMouse(webView);
  [host addSubview:webView];

  if (below) {
    EnsureChildViewHitTestInstalled(childView);
    NSView* parent = [childView superview] ?: childView;
    if (parent != childView) {
      [parent addSubview:host
              positioned:NSWindowBelow
              relativeTo:childView];
    } else {
      [childView addSubview:host];
    }
  } else {
    [childView addSubview:host];
  }

  WhimsyWebKitObserver* observer =
      [[WhimsyWebKitObserver alloc] initWithTabId:newId webView:webView];
  @try {
    [webView setValue:observer forKey:@"navigationDelegate"];
    [webView setValue:observer forKey:@"UIDelegate"];
  } @catch (NSException* ex) {
  }

  TabEntry entry;
  entry.mId = newId;
  entry.mBelow = below;
  entry.mVisible = true;
  entry.mChildView = childView;
  entry.mHost = host;
  entry.mWebView = webView;
  entry.mObserver = observer;
  entry.mScriptHandler = scriptHandler;
  entry.mUserContent = userContent;
  entry.mListener = aListener;
  gTabs->AppendElement(std::move(entry));

  *aOutId = newId;
  return NS_OK;
  NS_OBJC_END_TRY_BLOCK_RETURN(NS_ERROR_FAILURE);
}

NS_IMETHODIMP
nsWhimsyWebKit::SetFrame(uint32_t aId, double aX, double aY, double aWidth,
                         double aHeight, double aRadius,
                         const nsAString& aExclusionsJson) {
  NS_OBJC_BEGIN_TRY_BLOCK_RETURN;
  TabEntry* entry = FindEntry(aId);
  if (!entry || !entry->mHost || !entry->mChildView) {
    return NS_ERROR_INVALID_ARG;
  }
  CGFloat w = std::max(0.0, aWidth);
  CGFloat h = std::max(0.0, aHeight);
  NSRect rectInChild = NSMakeRect(aX, aY, w, h);
  entry->mHoleInChild = rectInChild;

  ParseExclusions(aExclusionsJson, entry->mExclusionsInChild,
                  entry->mHitOnlyInChild);

  NSView* hostParent = [entry->mHost superview];
  NSRect frameInParent = rectInChild;
  if (hostParent && hostParent != entry->mChildView) {
    frameInParent = [entry->mChildView convertRect:rectInChild
                                            toView:hostParent];
  }
  [entry->mHost setFrame:frameInParent];
  // Keep a live, point-sized WKWebView. WebKit handles its own Retina tiles;
  // never resize a snapshot or multiply the frame by the backing scale.
  [entry->mWebView setFrame:entry->mHost.bounds];
  whimsy::UpdateEngineHostScale(entry->mHost);
  [entry->mHost setCornerRadius:std::max(0.0, aRadius)];
  entry->mHoleRadius = std::max(0.0, aRadius);
  if (entry->mBelow) {
    UpdateHoles(entry->mChildView);
  }
  return NS_OK;
  NS_OBJC_END_TRY_BLOCK_RETURN(NS_ERROR_FAILURE);
}

NS_IMETHODIMP
nsWhimsyWebKit::SetVisible(uint32_t aId, bool aVisible) {
  NS_OBJC_BEGIN_TRY_BLOCK_RETURN;
  TabEntry* entry = FindEntry(aId);
  if (!entry || !entry->mHost) {
    return NS_ERROR_INVALID_ARG;
  }
  if (!aVisible && IsEntryFocused(*entry) && entry->mChildView) {
    [[entry->mChildView window] makeFirstResponder:entry->mChildView];
  }
  entry->mVisible = aVisible;
  [entry->mHost setHidden:!aVisible];
  if (entry->mBelow) {
    UpdateHoles(entry->mChildView);
  }
  return NS_OK;
  NS_OBJC_END_TRY_BLOCK_RETURN(NS_ERROR_FAILURE);
}

NS_IMETHODIMP
nsWhimsyWebKit::LoadURL(uint32_t aId, const nsAString& aURL) {
  NS_OBJC_BEGIN_TRY_BLOCK_RETURN;
  TabEntry* entry = FindEntry(aId);
  if (!entry || !entry->mWebView) {
    return NS_ERROR_INVALID_ARG;
  }
  NSString* spec = nsCocoaUtils::ToNSString(aURL);
  NSURL* url = [NSURL URLWithString:spec];
  if (!url) {
    return NS_ERROR_MALFORMED_URI;
  }
  NSURLRequest* req = [NSURLRequest requestWithURL:url];
  SEL sel = @selector(loadRequest:);
  if ([entry->mWebView respondsToSelector:sel]) {
    ((id (*)(id, SEL, id))objc_msgSend)(entry->mWebView, sel, req);
  }
  return NS_OK;
  NS_OBJC_END_TRY_BLOCK_RETURN(NS_ERROR_FAILURE);
}

NS_IMETHODIMP
nsWhimsyWebKit::LoadHTML(uint32_t aId, const nsAString& aHTML,
                         const nsAString& aBaseURL) {
  NS_OBJC_BEGIN_TRY_BLOCK_RETURN;
  TabEntry* entry = FindEntry(aId);
  if (!entry || !entry->mWebView) {
    return NS_ERROR_INVALID_ARG;
  }
  NSString* html = nsCocoaUtils::ToNSString(aHTML);
  NSURL* base =
      aBaseURL.IsEmpty()
          ? nil
          : [NSURL URLWithString:nsCocoaUtils::ToNSString(aBaseURL)];
  SEL sel = @selector(loadHTMLString:baseURL:);
  if ([entry->mWebView respondsToSelector:sel]) {
    ((id (*)(id, SEL, id, id))objc_msgSend)(entry->mWebView, sel, html, base);
  }
  return NS_OK;
  NS_OBJC_END_TRY_BLOCK_RETURN(NS_ERROR_FAILURE);
}

NS_IMETHODIMP
nsWhimsyWebKit::GoBack(uint32_t aId) {
  NS_OBJC_BEGIN_TRY_BLOCK_RETURN;
  TabEntry* entry = FindEntry(aId);
  if (!entry || !entry->mWebView) {
    return NS_ERROR_INVALID_ARG;
  }
  SEL sel = @selector(goBack);
  if ([entry->mWebView respondsToSelector:sel]) {
    ((id (*)(id, SEL))objc_msgSend)(entry->mWebView, sel);
  }
  return NS_OK;
  NS_OBJC_END_TRY_BLOCK_RETURN(NS_ERROR_FAILURE);
}

NS_IMETHODIMP
nsWhimsyWebKit::GoForward(uint32_t aId) {
  NS_OBJC_BEGIN_TRY_BLOCK_RETURN;
  TabEntry* entry = FindEntry(aId);
  if (!entry || !entry->mWebView) {
    return NS_ERROR_INVALID_ARG;
  }
  SEL sel = @selector(goForward);
  if ([entry->mWebView respondsToSelector:sel]) {
    ((id (*)(id, SEL))objc_msgSend)(entry->mWebView, sel);
  }
  return NS_OK;
  NS_OBJC_END_TRY_BLOCK_RETURN(NS_ERROR_FAILURE);
}

NS_IMETHODIMP
nsWhimsyWebKit::Reload(uint32_t aId) {
  NS_OBJC_BEGIN_TRY_BLOCK_RETURN;
  TabEntry* entry = FindEntry(aId);
  if (!entry || !entry->mWebView) {
    return NS_ERROR_INVALID_ARG;
  }
  SEL sel = @selector(reload);
  if ([entry->mWebView respondsToSelector:sel]) {
    ((id (*)(id, SEL))objc_msgSend)(entry->mWebView, sel);
  }
  return NS_OK;
  NS_OBJC_END_TRY_BLOCK_RETURN(NS_ERROR_FAILURE);
}

NS_IMETHODIMP
nsWhimsyWebKit::Stop(uint32_t aId) {
  NS_OBJC_BEGIN_TRY_BLOCK_RETURN;
  TabEntry* entry = FindEntry(aId);
  if (!entry || !entry->mWebView) {
    return NS_ERROR_INVALID_ARG;
  }
  SEL sel = @selector(stopLoading);
  if ([entry->mWebView respondsToSelector:sel]) {
    ((void (*)(id, SEL))objc_msgSend)(entry->mWebView, sel);
  }
  return NS_OK;
  NS_OBJC_END_TRY_BLOCK_RETURN(NS_ERROR_FAILURE);
}

NS_IMETHODIMP
nsWhimsyWebKit::CanGoBack(uint32_t aId, bool* aOut) {
  NS_OBJC_BEGIN_TRY_BLOCK_RETURN;
  NS_ENSURE_ARG_POINTER(aOut);
  *aOut = false;
  TabEntry* entry = FindEntry(aId);
  if (!entry || !entry->mWebView) {
    return NS_ERROR_INVALID_ARG;
  }
  *aOut = [[entry->mWebView valueForKey:@"canGoBack"] boolValue];
  return NS_OK;
  NS_OBJC_END_TRY_BLOCK_RETURN(NS_ERROR_FAILURE);
}

NS_IMETHODIMP
nsWhimsyWebKit::CanGoForward(uint32_t aId, bool* aOut) {
  NS_OBJC_BEGIN_TRY_BLOCK_RETURN;
  NS_ENSURE_ARG_POINTER(aOut);
  *aOut = false;
  TabEntry* entry = FindEntry(aId);
  if (!entry || !entry->mWebView) {
    return NS_ERROR_INVALID_ARG;
  }
  *aOut = [[entry->mWebView valueForKey:@"canGoForward"] boolValue];
  return NS_OK;
  NS_OBJC_END_TRY_BLOCK_RETURN(NS_ERROR_FAILURE);
}

NS_IMETHODIMP
nsWhimsyWebKit::IsLoading(uint32_t aId, bool* aOut) {
  NS_OBJC_BEGIN_TRY_BLOCK_RETURN;
  NS_ENSURE_ARG_POINTER(aOut);
  *aOut = false;
  TabEntry* entry = FindEntry(aId);
  if (!entry || !entry->mWebView) {
    return NS_ERROR_INVALID_ARG;
  }
  *aOut = [[entry->mWebView valueForKey:@"loading"] boolValue];
  return NS_OK;
  NS_OBJC_END_TRY_BLOCK_RETURN(NS_ERROR_FAILURE);
}

NS_IMETHODIMP
nsWhimsyWebKit::Focus(uint32_t aId) {
  NS_OBJC_BEGIN_TRY_BLOCK_RETURN;
  TabEntry* entry = FindEntry(aId);
  if (!entry || !entry->mWebView) {
    return NS_ERROR_INVALID_ARG;
  }
  EnsureViewHierarchyAcceptsFirstMouse(entry->mWebView);
  NSWindow* win = [entry->mWebView window];
  if (win) {
    [win makeFirstResponder:entry->mWebView];
  }
  return NS_OK;
  NS_OBJC_END_TRY_BLOCK_RETURN(NS_ERROR_FAILURE);
}

NS_IMETHODIMP
nsWhimsyWebKit::Blur(uint32_t aId) {
  NS_OBJC_BEGIN_TRY_BLOCK_RETURN;
  TabEntry* entry = FindEntry(aId);
  if (!entry || !entry->mChildView) {
    return NS_ERROR_INVALID_ARG;
  }
  NSWindow* win = [entry->mChildView window];
  if (win && IsEntryFocused(*entry)) {
    [win makeFirstResponder:entry->mChildView];
  }
  return NS_OK;
  NS_OBJC_END_TRY_BLOCK_RETURN(NS_ERROR_FAILURE);
}

NS_IMETHODIMP
nsWhimsyWebKit::IsFocused(uint32_t aId, bool* aOut) {
  NS_OBJC_BEGIN_TRY_BLOCK_RETURN;
  NS_ENSURE_ARG_POINTER(aOut);
  *aOut = false;
  TabEntry* entry = FindEntry(aId);
  if (!entry) {
    return NS_ERROR_INVALID_ARG;
  }
  *aOut = IsEntryFocused(*entry);
  return NS_OK;
  NS_OBJC_END_TRY_BLOCK_RETURN(NS_ERROR_FAILURE);
}

NS_IMETHODIMP
nsWhimsyWebKit::SetReservedShortcuts(uint32_t aId,
                                     const nsAString& aShortcutsJson) {
  NS_OBJC_BEGIN_TRY_BLOCK_RETURN;
  TabEntry* entry = FindEntry(aId);
  if (!entry) {
    return NS_ERROR_INVALID_ARG;
  }
  entry->mReservedShortcuts = ParseReservedShortcuts(aShortcutsJson);
  return NS_OK;
  NS_OBJC_END_TRY_BLOCK_RETURN(NS_ERROR_FAILURE);
}

NS_IMETHODIMP
nsWhimsyWebKit::Evaluate(uint32_t aId, const nsAString& aScript, JSContext* aCx,
                         Promise** aOutPromise) {
  NS_OBJC_BEGIN_TRY_BLOCK_RETURN;
  NS_ENSURE_ARG_POINTER(aOutPromise);
  *aOutPromise = nullptr;

  TabEntry* entry = FindEntry(aId);
  if (!entry || !entry->mWebView) {
    return NS_ERROR_INVALID_ARG;
  }

  nsIGlobalObject* global = xpc::CurrentNativeGlobal(aCx);
  if (!global) {
    return NS_ERROR_UNEXPECTED;
  }
  ErrorResult rv;
  RefPtr<Promise> promise = Promise::Create(global, rv);
  if (rv.Failed()) {
    return rv.StealNSResult();
  }

  NSString* script = nsCocoaUtils::ToNSString(aScript);
  RefPtr<Promise> held = promise;
  void (^handler)(id, NSError*) = ^(id aResult, NSError* aError) {
    if (aError) {
      nsAutoString msg;
      nsCocoaUtils::GetStringForNSString([aError localizedDescription], msg);
      held->MaybeRejectWithOperationError(NS_ConvertUTF16toUTF8(msg));
      return;
    }
    nsAutoString out;
    if (aResult && aResult != [NSNull null]) {
      NSString* desc = [aResult isKindOfClass:[NSString class]]
                           ? (NSString*)aResult
                           : [aResult description];
      nsCocoaUtils::GetStringForNSString(desc, out);
    }
    held->MaybeResolve(out);
  };

  SEL sel = @selector(evaluateJavaScript:completionHandler:);
  if ([entry->mWebView respondsToSelector:sel]) {
    ((void (*)(id, SEL, NSString*, void (^)(id, NSError*)))objc_msgSend)(
        entry->mWebView, sel, script, handler);
  } else {
    promise->MaybeRejectWithNotSupportedError("evaluateJavaScript unavailable");
  }

  promise.forget(aOutPromise);
  return NS_OK;
  NS_OBJC_END_TRY_BLOCK_RETURN(NS_ERROR_FAILURE);
}

// W32 gaps: the context menu's rows act on the frame it opened in
// ("context"; anything else is the main frame), in Whimsy's world, where
// whimsyContextTarget() is the element the right-click hit.
NS_IMETHODIMP
nsWhimsyWebKit::EvaluateInFrame(uint32_t aId, const nsAString& aFrame,
                                const nsAString& aScript, JSContext* aCx,
                                Promise** aOutPromise) {
  NS_OBJC_BEGIN_TRY_BLOCK_RETURN;
  NS_ENSURE_ARG_POINTER(aOutPromise);
  *aOutPromise = nullptr;
  TabEntry* entry = FindEntry(aId);
  if (!entry || !entry->mWebView) {
    return NS_ERROR_INVALID_ARG;
  }
  nsIGlobalObject* global = xpc::CurrentNativeGlobal(aCx);
  if (!global) {
    return NS_ERROR_UNEXPECTED;
  }
  ErrorResult rv;
  RefPtr<Promise> promise = Promise::Create(global, rv);
  if (rv.Failed()) {
    return rv.StealNSResult();
  }
  id frame = aFrame.EqualsLiteral("context") ? entry->mMenuFrame : nil;
  NSString* body = [NSString
      stringWithFormat:@"const whimsyContextTarget = () =>"
                        "  globalThis.__whimsyFrame ?"
                        "  globalThis.__whimsyFrame.target() : null;\n"
                        "return await (\n%@\n);",
                       nsCocoaUtils::ToNSString(aScript)];
  RefPtr<Promise> held = promise;
  RunGuardedInFrame(aId, frame, body, nil, ^(id aResult, NSString* aFailure) {
    if (aFailure) {
      nsAutoString msg;
      nsCocoaUtils::GetStringForNSString(aFailure, msg);
      held->MaybeRejectWithOperationError(NS_ConvertUTF16toUTF8(msg));
      return;
    }
    nsAutoString out;
    nsCocoaUtils::GetStringForNSString(ResultToString(aResult), out);
    held->MaybeResolve(out);
  });
  promise.forget(aOutPromise);
  return NS_OK;
  NS_OBJC_END_TRY_BLOCK_RETURN(NS_ERROR_FAILURE);
}

// W32 gaps: the context menu's Save rows download through WebKit, with the
// page's cookies; the destination request carries aTag.
NS_IMETHODIMP
nsWhimsyWebKit::StartDownload(uint32_t aId, const nsAString& aURL,
                              const nsAString& aTag) {
  NS_OBJC_BEGIN_TRY_BLOCK_RETURN;
  TabEntry* entry = FindEntry(aId);
  if (!entry || !entry->mWebView) {
    return NS_ERROR_INVALID_ARG;
  }
  NSURL* url = [NSURL URLWithString:nsCocoaUtils::ToNSString(aURL)];
  SEL sel = NSSelectorFromString(@"startDownloadUsingRequest:completionHandler:");
  if (!url) {
    return NS_ERROR_INVALID_ARG;
  }
  if (![entry->mWebView respondsToSelector:sel]) {
    return NS_ERROR_NOT_AVAILABLE;
  }
  NSString* tag = [[nsCocoaUtils::ToNSString(aTag) copy] autorelease];
  uint32_t tabId = aId;
  void (^started)(id) = ^(id aDownload) {
    StartWebKitDownload(tabId, aDownload, tag);
  };
  ((void (*)(id, SEL, NSURLRequest*, void (^)(id)))objc_msgSend)(
      entry->mWebView, sel, [NSURLRequest requestWithURL:url], started);
  return NS_OK;
  NS_OBJC_END_TRY_BLOCK_RETURN(NS_ERROR_FAILURE);
}

// W32 gaps: WebKit checks spelling with macOS's spell checker.
NS_IMETHODIMP
nsWhimsyWebKit::SpellLanguages(uint32_t, nsAString& aOut) {
  SpellLanguagesJson(aOut);
  return NS_OK;
}

NS_IMETHODIMP
nsWhimsyWebKit::SetSpellLanguages(uint32_t, const nsAString& aLanguages) {
  whimsy::SetSpellLanguages(aLanguages);
  return NS_OK;
}

NS_IMETHODIMP
nsWhimsyWebKit::GetCookies(const nsAString& aDataStoreId,
                           const nsAString& aBaseDomain, JSContext* aCx,
                           Promise** aOutPromise) {
  NS_OBJC_BEGIN_TRY_BLOCK_RETURN;
  NS_ENSURE_ARG_POINTER(aOutPromise);
  *aOutPromise = nullptr;
  if (!XRE_IsParentProcess() || aBaseDomain.IsEmpty()) {
    return NS_ERROR_INVALID_ARG;
  }
  id cookieStore = CookieStoreForDataStoreId(aDataStoreId);
  SEL sel = @selector(getAllCookies:);
  if (!cookieStore || ![cookieStore respondsToSelector:sel]) {
    return NS_ERROR_NOT_AVAILABLE;
  }

  nsIGlobalObject* global = xpc::CurrentNativeGlobal(aCx);
  if (!global) {
    return NS_ERROR_UNEXPECTED;
  }
  ErrorResult rv;
  RefPtr<Promise> promise = Promise::Create(global, rv);
  if (rv.Failed()) {
    return rv.StealNSResult();
  }

  RefPtr<Promise> held = promise;
  NSString* base = [nsCocoaUtils::ToNSString(aBaseDomain) retain];
  void (^handler)(NSArray*) = ^(NSArray* aCookies) {
    NSMutableArray* out = [NSMutableArray array];
    for (id cookie in aCookies) {
      if (![cookie isKindOfClass:[NSHTTPCookie class]]) {
        continue;
      }
      NSHTTPCookie* httpCookie = (NSHTTPCookie*)cookie;
      if (!CookieDomainInSite(httpCookie.domain, base) ||
          IsPartitionedCookie(httpCookie)) {
        continue;
      }
      [out addObject:CookieToDict(httpCookie)];
    }
    [base release];
    NSData* data = [NSJSONSerialization dataWithJSONObject:out
                                                   options:0
                                                     error:nil];
    nsAutoString json;
    if (data) {
      NSString* str = [[[NSString alloc] initWithData:data
                                             encoding:NSUTF8StringEncoding]
          autorelease];
      nsCocoaUtils::GetStringForNSString(str, json);
    }
    if (json.IsEmpty()) {
      json.AssignLiteral("[]");
    }
    held->MaybeResolve(json);
  };
  ((void (*)(id, SEL, void (^)(NSArray*)))objc_msgSend)(cookieStore, sel,
                                                        handler);

  promise.forget(aOutPromise);
  return NS_OK;
  NS_OBJC_END_TRY_BLOCK_RETURN(NS_ERROR_FAILURE);
}

NS_IMETHODIMP
nsWhimsyWebKit::SetCookies(const nsAString& aDataStoreId,
                           const nsAString& aBaseDomain,
                           const nsAString& aCookiesJson, JSContext* aCx,
                           Promise** aOutPromise) {
  NS_OBJC_BEGIN_TRY_BLOCK_RETURN;
  NS_ENSURE_ARG_POINTER(aOutPromise);
  *aOutPromise = nullptr;
  if (!XRE_IsParentProcess() || aBaseDomain.IsEmpty()) {
    return NS_ERROR_INVALID_ARG;
  }
  id cookieStore = CookieStoreForDataStoreId(aDataStoreId);
  SEL sel = @selector(setCookie:completionHandler:);
  if (!cookieStore || ![cookieStore respondsToSelector:sel]) {
    return NS_ERROR_NOT_AVAILABLE;
  }

  NSData* data = [nsCocoaUtils::ToNSString(aCookiesJson)
      dataUsingEncoding:NSUTF8StringEncoding];
  id parsed = data ? [NSJSONSerialization JSONObjectWithData:data
                                                     options:0
                                                       error:nil]
                   : nil;
  if (![parsed isKindOfClass:[NSArray class]]) {
    return NS_ERROR_INVALID_ARG;
  }
  // The store only ever receives this site's cookies, whatever JS passes.
  NSString* base = nsCocoaUtils::ToNSString(aBaseDomain);
  NSMutableArray* cookies = [NSMutableArray array];
  for (id item in (NSArray*)parsed) {
    if (![item isKindOfClass:[NSDictionary class]]) {
      continue;
    }
    NSHTTPCookie* cookie = CookieFromDict(item);
    if (cookie && CookieDomainInSite(cookie.domain, base)) {
      [cookies addObject:cookie];
    }
  }

  nsIGlobalObject* global = xpc::CurrentNativeGlobal(aCx);
  if (!global) {
    return NS_ERROR_UNEXPECTED;
  }
  ErrorResult rv;
  RefPtr<Promise> promise = Promise::Create(global, rv);
  if (rv.Failed()) {
    return rv.StealNSResult();
  }
  if (!cookies.count) {
    promise->MaybeResolve(0);
    promise.forget(aOutPromise);
    return NS_OK;
  }

  // WKHTTPCookieStore calls each completion handler on the main thread, so
  // the shared counter needs no lock; the promise settles after the last.
  RefPtr<Promise> held = promise;
  uint32_t total = static_cast<uint32_t>(cookies.count);
  __block uint32_t remaining = total;
  for (NSHTTPCookie* cookie in cookies) {
    void (^done)(void) = ^{
      if (--remaining == 0) {
        held->MaybeResolve(total);
      }
    };
    ((void (*)(id, SEL, NSHTTPCookie*, void (^)(void)))objc_msgSend)(
        cookieStore, sel, cookie, done);
  }

  promise.forget(aOutPromise);
  return NS_OK;
  NS_OBJC_END_TRY_BLOCK_RETURN(NS_ERROR_FAILURE);
}

NS_IMETHODIMP
nsWhimsyWebKit::HitTestAt(uint32_t aId, double aX, double aY,
                          nsAString& aOut) {
  NS_OBJC_BEGIN_TRY_BLOCK_RETURN;
  aOut.Truncate();
  TabEntry* entry = FindEntry(aId);
  if (!entry || !entry->mChildView || !entry->mHost) {
    return NS_ERROR_INVALID_ARG;
  }
  EnsureViewHierarchyAcceptsFirstMouse(entry->mWebView);
  NSWindow* win = [entry->mChildView window];
  NSView* contentView = [win contentView];
  NSView* root = [contentView superview];
  if (!win || !contentView || !root) {
    return NS_ERROR_FAILURE;
  }
  NSPoint inChild = NSMakePoint(aX, aY);
  NSPoint inRoot = [entry->mChildView convertPoint:inChild toView:root];
  NSView* hit = [root hitTest:inRoot];
  if (!hit) {
    aOut.AssignLiteral("none");
  } else if (hit == entry->mWebView || [hit isDescendantOf:entry->mHost]) {
    aOut.AssignLiteral("webkit");
  } else if (hit == entry->mChildView ||
             [hit isDescendantOf:entry->mChildView]) {
    aOut.AssignLiteral("gecko");
  } else {
    aOut.AssignLiteral("other");
  }
  return NS_OK;
  NS_OBJC_END_TRY_BLOCK_RETURN(NS_ERROR_FAILURE);
}

NS_IMETHODIMP
nsWhimsyWebKit::AcceptsFirstMouseAt(uint32_t aId, double aX, double aY,
                                    bool* aOut) {
  NS_OBJC_BEGIN_TRY_BLOCK_RETURN;
  NS_ENSURE_ARG_POINTER(aOut);
  *aOut = false;
  TabEntry* entry = FindEntry(aId);
  if (!entry || !entry->mChildView || !entry->mHost) {
    return NS_ERROR_INVALID_ARG;
  }
  EnsureViewHierarchyAcceptsFirstMouse(entry->mWebView);
  NSWindow* win = [entry->mChildView window];
  NSView* contentView = [win contentView];
  NSView* root = [contentView superview];
  if (!win || !contentView || !root) {
    return NS_ERROR_FAILURE;
  }
  NSPoint inChild = NSMakePoint(aX, aY);
  NSPoint inRoot = [entry->mChildView convertPoint:inChild toView:root];
  NSView* hit = [root hitTest:inRoot];
  if (hit && (hit == entry->mWebView || [hit isDescendantOf:entry->mHost])) {
    *aOut = [hit acceptsFirstMouse:nil];
  }
  return NS_OK;
  NS_OBJC_END_TRY_BLOCK_RETURN(NS_ERROR_FAILURE);
}

NS_IMETHODIMP
nsWhimsyWebKit::SampleWindowColor(mozIDOMWindowProxy* aWindow, double aX,
                                  double aY, double aWidth, double aHeight,
                                  nsAString& aOut) {
  NS_OBJC_BEGIN_TRY_BLOCK_RETURN;
  return ::whimsy::SampleWindowColor(aWindow, aX, aY, aWidth, aHeight, aOut);
  NS_OBJC_END_TRY_BLOCK_RETURN(NS_ERROR_FAILURE);
}

NS_IMETHODIMP
nsWhimsyWebKit::ViewInfo(uint32_t aId, nsAString& aOut) {
  NS_OBJC_BEGIN_TRY_BLOCK_RETURN;
  TabEntry* entry = FindEntry(aId);
  if (!entry || !entry->mHost || !entry->mWebView) {
    return NS_ERROR_INVALID_ARG;
  }
  whimsy::EngineViewInfo(entry->mHost, entry->mWebView, entry->mChildView, aOut);
  NSData* data = [nsCocoaUtils::ToNSString(aOut)
      dataUsingEncoding:NSUTF8StringEncoding];
  NSMutableDictionary* info = [[NSJSONSerialization JSONObjectWithData:data
      options:NSJSONReadingMutableContainers error:nil] mutableCopy];
  // Read the configuration actually passed to WebKit, and independently
  // report the installed Safari version for UA regression assertions.
  info[@"applicationName"] = [[entry->mWebView valueForKey:@"configuration"]
      valueForKey:@"applicationNameForUserAgent"] ?: @"";
  info[@"systemSafariVersion"] = SystemSafariVersion();
  data = [NSJSONSerialization dataWithJSONObject:info options:0 error:nil];
  [info release];
  NSString* json = [[[NSString alloc] initWithData:data
      encoding:NSUTF8StringEncoding] autorelease];
  nsCocoaUtils::GetStringForNSString(json, aOut);
  return NS_OK;
  NS_OBJC_END_TRY_BLOCK_RETURN(NS_ERROR_FAILURE);
}

NS_IMETHODIMP
nsWhimsyWebKit::DestroyTab(uint32_t aId) {
  NS_OBJC_BEGIN_TRY_BLOCK_RETURN;
  if (!gTabs) {
    return NS_OK;
  }
  for (size_t i = 0; i < gTabs->Length(); ++i) {
    if ((*gTabs)[i].mId == aId) {
      DestroyEntry((*gTabs)[i]);
      gTabs->RemoveElementAt(i);
      break;
    }
  }
  return NS_OK;
  NS_OBJC_END_TRY_BLOCK_RETURN(NS_ERROR_FAILURE);
}

NS_IMETHODIMP
nsWhimsyWebKit::SaveSessionState(uint32_t aId, nsAString& aOut) {
  NS_OBJC_BEGIN_TRY_BLOCK_RETURN;
  aOut.Truncate();
  TabEntry* entry = FindEntry(aId);
  if (!entry || !entry->mWebView) {
    return NS_ERROR_INVALID_ARG;
  }
  NSString* state = @"";
  @try {
    if ([entry->mWebView respondsToSelector:@selector(interactionState)]) {
      id data = [entry->mWebView valueForKey:@"interactionState"];
      if ([data isKindOfClass:[NSData class]]) {
        state = [(NSData*)data base64EncodedStringWithOptions:0] ?: @"";
      }
    }
  } @catch (NSException* ex) {
  }
  NSURL* url = [entry->mWebView valueForKey:@"URL"];
  NSString* title = [entry->mWebView valueForKey:@"title"];
  NSDictionary* dict = @{
    @"state" : state,
    @"url" : [url isKindOfClass:[NSURL class]] ? ([url absoluteString] ?: @"")
                                               : @"",
    @"title" : [title isKindOfClass:[NSString class]] ? title : @"",
    @"scrollX" : @(entry->mScrollX),
    @"scrollY" : @(entry->mScrollY),
  };
  nsCocoaUtils::GetStringForNSString(ToJSON(dict), aOut);
  return NS_OK;
  NS_OBJC_END_TRY_BLOCK_RETURN(NS_ERROR_FAILURE);
}

NS_IMETHODIMP
nsWhimsyWebKit::RestoreSessionState(uint32_t aId, const nsAString& aStateJson,
                                    bool* aOut) {
  NS_OBJC_BEGIN_TRY_BLOCK_RETURN;
  NS_ENSURE_ARG_POINTER(aOut);
  *aOut = false;
  TabEntry* entry = FindEntry(aId);
  if (!entry || !entry->mWebView) {
    return NS_ERROR_INVALID_ARG;
  }
  NSDictionary* dict = DictFromJSON(aStateJson);
  NSString* state = dict[@"state"];
  if (![state isKindOfClass:[NSString class]] || !state.length) {
    return NS_OK;
  }
  NSData* data = [[[NSData alloc] initWithBase64EncodedString:state
                                                      options:0] autorelease];
  if (!data) {
    return NS_OK;
  }
  @try {
    if ([entry->mWebView respondsToSelector:@selector(setInteractionState:)]) {
      [entry->mWebView setValue:data forKey:@"interactionState"];
      *aOut = true;
    }
  } @catch (NSException* ex) {
    *aOut = false;
  }
  return NS_OK;
  NS_OBJC_END_TRY_BLOCK_RETURN(NS_ERROR_FAILURE);
}

NS_IMETHODIMP
nsWhimsyWebKit::Respond(uint32_t aId, uint32_t aRequestId,
                        const nsAString& aResponseJson) {
  NS_OBJC_BEGIN_TRY_BLOCK_RETURN;
  AnswerPending(aRequestId, aId, DictFromJSON(aResponseJson));
  return NS_OK;
  NS_OBJC_END_TRY_BLOCK_RETURN(NS_ERROR_FAILURE);
}

NS_IMETHODIMP
nsWhimsyWebKit::CancelDownload(uint32_t aDownloadId) {
  NS_OBJC_BEGIN_TRY_BLOCK_RETURN;
  WhimsyWebKitDownload* record = gDownloads[@(aDownloadId)];
  if (!record) {
    return NS_OK;
  }
  [[record retain] autorelease];
  id download = record->_download;
  [record finishWithState:@"cancelled"];
  @try {
    ((void (*)(id, SEL, void (^)(NSData*)))objc_msgSend)(
        download, @selector(cancel:), nil);
  } @catch (NSException* ex) {
  }
  return NS_OK;
  NS_OBJC_END_TRY_BLOCK_RETURN(NS_ERROR_FAILURE);
}

NS_IMETHODIMP
nsWhimsyWebKit::CurrentEpoch(uint32_t aId, nsAString& aOut) {
  aOut.Truncate();
  NSString* epoch = EntryEpoch(aId);
  if (epoch) {
    nsCocoaUtils::GetStringForNSString(epoch, aOut);
  }
  return NS_OK;
}

NS_IMETHODIMP
nsWhimsyWebKit::EvaluateGuarded(uint32_t aId, const nsAString& aEpoch,
                                const nsAString& aScript, JSContext* aCx,
                                Promise** aOutPromise) {
  NS_OBJC_BEGIN_TRY_BLOCK_RETURN;
  NS_ENSURE_ARG_POINTER(aOutPromise);
  *aOutPromise = nullptr;
  TabEntry* entry = FindEntry(aId);
  if (!entry || !entry->mWebView) {
    return NS_ERROR_INVALID_ARG;
  }
  nsIGlobalObject* global = xpc::CurrentNativeGlobal(aCx);
  if (!global) {
    return NS_ERROR_UNEXPECTED;
  }
  ErrorResult rv;
  RefPtr<Promise> promise = Promise::Create(global, rv);
  if (rv.Failed()) {
    return rv.StealNSResult();
  }
  RefPtr<Promise> held = promise;
  RunGuarded(aId, nsCocoaUtils::ToNSString(aEpoch),
             nsCocoaUtils::ToNSString(aScript),
             ^(id aResult, NSString* aFailure) {
               if (aFailure) {
                 if ([aFailure isEqualToString:@"stale"] ||
                     [aFailure isEqualToString:@"gone"]) {
                   held->MaybeRejectWithAbortError(
                       "The document changed before the script ran");
                 } else {
                   nsAutoString msg;
                   nsCocoaUtils::GetStringForNSString(aFailure, msg);
                   held->MaybeRejectWithOperationError(
                       NS_ConvertUTF16toUTF8(msg));
                 }
                 return;
               }
               nsAutoString out;
               nsCocoaUtils::GetStringForNSString(ResultToString(aResult),
                                                  out);
               held->MaybeResolve(out);
             });
  promise.forget(aOutPromise);
  return NS_OK;
  NS_OBJC_END_TRY_BLOCK_RETURN(NS_ERROR_FAILURE);
}

NS_IMETHODIMP
nsWhimsyWebKit::DefaultCaptureDevices(nsAString& aOut) {
  NS_OBJC_BEGIN_TRY_BLOCK_RETURN;
  if (Preferences::GetBool("whimsy.webkit.testing.mockCaptureDevices", false)) {
    aOut.AssignLiteral(
        "{\"camera\":{\"name\":\"Smoke mock camera\",\"id\":\"smoke-camera\"},"
        "\"microphone\":{\"name\":\"Smoke mock microphone\",\"id\":\"smoke-microphone\"}}");
    return NS_OK;
  }
  aOut.AssignLiteral("{}");
  Class deviceClass = NSClassFromString(@"AVCaptureDevice");
  if (!deviceClass) {
    [[NSBundle bundleWithPath:@"/System/Library/Frameworks/AVFoundation.framework"]
        load];
    deviceClass = NSClassFromString(@"AVCaptureDevice");
  }
  SEL defaultSel = NSSelectorFromString(@"defaultDeviceWithMediaType:");
  if (!deviceClass || ![deviceClass respondsToSelector:defaultSel]) {
    return NS_OK;
  }
  NSMutableDictionary* result = [NSMutableDictionary dictionary];
  // AVMediaTypeVideo and AVMediaTypeAudio.
  NSDictionary* kinds = @{@"camera" : @"vide", @"microphone" : @"soun"};
  for (NSString* kind in kinds) {
    id device = ((id (*)(id, SEL, id))objc_msgSend)(deviceClass, defaultSel,
                                                    kinds[kind]);
    if (!device) {
      continue;
    }
    id name = [device valueForKey:@"localizedName"];
    id uid = [device valueForKey:@"uniqueID"];
    if (![name isKindOfClass:[NSString class]] || ![name length]) {
      continue;
    }
    result[kind] = @{
      @"name" : name,
      @"id" : [uid isKindOfClass:[NSString class]] ? uid : name,
    };
  }
  NSData* json = [NSJSONSerialization dataWithJSONObject:result
                                                 options:0
                                                   error:nil];
  if (json) {
    NSString* str = [[[NSString alloc] initWithData:json
                                           encoding:NSUTF8StringEncoding]
        autorelease];
    nsCocoaUtils::GetStringForNSString(str, aOut);
  }
  return NS_OK;
  NS_OBJC_END_TRY_BLOCK_RETURN(NS_ERROR_FAILURE);
}

NS_IMETHODIMP
nsWhimsyWebKit::LoginAction(uint32_t aId, const nsAString& aEpoch,
                            const nsAString& aOrigin,
                            const nsAString& aActionJson) {
  NS_OBJC_BEGIN_TRY_BLOCK_RETURN;
  TabEntry* entry = FindEntry(aId);
  if (!entry || !entry->mWebView) {
    return NS_ERROR_INVALID_ARG;
  }
  NSString* epoch = nsCocoaUtils::ToNSString(aEpoch);
  NSString* origin = nsCocoaUtils::ToNSString(aOrigin);
  NSDictionary* action = DictFromJSON(aActionJson);
  NSString* kind = action[@"k"];
  // The page must still be the document and origin the login message came
  // from: checked here, again in the page before it is touched, and the
  // guarded call drops a document that changed in between.
  if (!epoch.length || !entry->mEpoch ||
      ![epoch isEqualToString:entry->mEpoch] || !origin.length ||
      ![origin isEqualToString:URLOrigin(
                                   [entry->mWebView valueForKey:@"URL"])] ||
      ![kind isKindOfClass:[NSString class]]) {
    return NS_ERROR_INVALID_ARG;
  }
  NSString* body;
  NSMutableDictionary* args = [NSMutableDictionary dictionary];
  args[@"__o"] = origin;
  if ([kind isEqualToString:@"fill"]) {
    NSString* username = action[@"username"];
    NSString* password = action[@"password"];
    if (![username isKindOfClass:[NSString class]] ||
        ![password isKindOfClass:[NSString class]]) {
      return NS_ERROR_INVALID_ARG;
    }
    args[@"__u"] = username;
    args[@"__p"] = password;
    body = @"const L = globalThis.__whimsyLogin;"
            "if (!L || location.origin !== __o) { return false; }"
            "return L.fill(__u, __p);";
  } else if ([kind isEqualToString:@"popup"]) {
    args[@"__open"] = @([action[@"open"] boolValue]);
    args[@"__sel"] = @([action[@"selected"] boolValue]);
    body = @"const L = globalThis.__whimsyLogin;"
            "if (!L || location.origin !== __o) { return false; }"
            "L.open = __open; L.selected = __open && __sel; return true;";
  } else {
    return NS_ERROR_INVALID_ARG;
  }
  RunGuardedWithArguments(aId, epoch, body, args,
                          ^(id aResult, NSString* aFailure) {
                          });
  return NS_OK;
  NS_OBJC_END_TRY_BLOCK_RETURN(NS_ERROR_FAILURE);
}

NS_IMETHODIMP
nsWhimsyWebKit::TabActivity(uint32_t aId, nsAString& aOut) {
  NS_OBJC_BEGIN_TRY_BLOCK_RETURN;
  aOut.AssignLiteral("{}");
  TabEntry* entry = FindEntry(aId);
  if (!entry || !entry->mWebView) {
    return NS_OK;
  }
  NSView* webView = entry->mWebView;
  pid_t pid = 0;
  SEL pidSel = NSSelectorFromString(@"_webProcessIdentifier");
  if ([webView respondsToSelector:pidSel]) {
    pid = ((pid_t (*)(id, SEL))objc_msgSend)(webView, pidSel);
  }
  uint64_t footprint = 0;
  if (pid > 0 && pid != getpid()) {
    rusage_info_current info;
    if (proc_pid_rusage(pid, RUSAGE_INFO_CURRENT, (rusage_info_t*)&info) ==
        0) {
      footprint = info.ri_phys_footprint;
    }
  } else {
    pid = 0;
  }
  bool audio = false;
  SEL audioSel = NSSelectorFromString(@"_isPlayingAudio");
  if ([webView respondsToSelector:audioSel]) {
    audio = ((BOOL (*)(id, SEL))objc_msgSend)(webView, audioSel);
  }
  bool capture = false;
  // WKMediaCaptureState: 0 none, 1 active, 2 muted (still holding the
  // device, as Gecko's webrtcUI counts a muted stream).
  for (NSString* name in @[ @"cameraCaptureState", @"microphoneCaptureState" ]) {
    SEL sel = NSSelectorFromString(name);
    if ([webView respondsToSelector:sel] &&
        ((NSInteger (*)(id, SEL))objc_msgSend)(webView, sel) != 0) {
      capture = true;
    }
  }
  nsAutoString json;
  json.AppendPrintf("{\"pid\":%d,\"footprint\":%llu,\"audio\":%s,"
                    "\"capture\":%s}",
                    int(pid), (unsigned long long)footprint,
                    audio ? "true" : "false", capture ? "true" : "false");
  aOut.Assign(json);
  return NS_OK;
  NS_OBJC_END_TRY_BLOCK_RETURN(NS_ERROR_FAILURE);
}

// W32 parity: Gecko's context menu edits the WebKit page through these
// (WKWebView's own responder actions, as its Edit menu uses them).
NS_IMETHODIMP
nsWhimsyWebKit::EditCommand(uint32_t aId, const nsAString& aCommand,
                            const nsAString& aArgument) {
  NS_OBJC_BEGIN_TRY_BLOCK_RETURN;
  TabEntry* entry = FindEntry(aId);
  if (!entry || !entry->mWebView) {
    return NS_ERROR_INVALID_ARG;
  }
  NSView* webView = entry->mWebView;
  NSString* word = nsCocoaUtils::ToNSString(aArgument);
  if (aCommand.EqualsLiteral("replaceMisspelling")) {
    // WebKit selects the misspelled word under a right-click in a field.
    SEL insert = @selector(insertText:replacementRange:);
    if (![webView respondsToSelector:insert]) {
      return NS_ERROR_NOT_AVAILABLE;
    }
    ((void (*)(id, SEL, id, NSRange))objc_msgSend)(
        webView, insert, word, NSMakeRange(NSNotFound, 0));
    return NS_OK;
  }
  if (aCommand.EqualsLiteral("addToDictionary")) {
    LearnSpellingWord(aArgument, true);
    return NS_OK;
  }
  if (aCommand.EqualsLiteral("ignoreWords")) {
    // aArgument is a JSON list; the words count as spelled right in this
    // page's spelling document only.
    NSInteger tag = SpellDocumentTagOf(webView);
    NSData* json = [word dataUsingEncoding:NSUTF8StringEncoding];
    id list = json ? [NSJSONSerialization JSONObjectWithData:json
                                                     options:0
                                                       error:nil]
                   : nil;
    if (!tag || ![list isKindOfClass:[NSArray class]]) {
      return NS_ERROR_NOT_AVAILABLE;
    }
    NSSpellChecker* checker = [NSSpellChecker sharedSpellChecker];
    NSMutableOrderedSet* words = [NSMutableOrderedSet
        orderedSetWithArray:[checker ignoredWordsInSpellDocumentWithTag:tag]
                                ?: @[]];
    for (id w in (NSArray*)list) {
      if ([w isKindOfClass:[NSString class]] && [(NSString*)w length]) {
        [words addObject:w];
      }
    }
    [checker setIgnoredWords:words.array inSpellDocumentWithTag:tag];
    return NS_OK;
  }
  if (aCommand.EqualsLiteral("removeFromDictionary")) {
    UnlearnSpellingWord(aArgument);
    return NS_OK;
  }
  if (aCommand.EqualsLiteral("undo") || aCommand.EqualsLiteral("redo")) {
    NSUndoManager* undo = [webView undoManager];
    if (aCommand.EqualsLiteral("undo")) {
      [undo undo];
    } else {
      [undo redo];
    }
    return NS_OK;
  }
  NSString* action = aCommand.EqualsLiteral("cut")    ? @"cut:"
                     : aCommand.EqualsLiteral("copy") ? @"copy:"
                     : aCommand.EqualsLiteral("paste") ? @"paste:"
                     : aCommand.EqualsLiteral("pasteNoFormatting")
                         ? @"pasteAsPlainText:"
                     : aCommand.EqualsLiteral("delete")    ? @"delete:"
                     : aCommand.EqualsLiteral("selectAll") ? @"selectAll:"
                                                           : nil;
  if (!action) {
    return NS_ERROR_INVALID_ARG;
  }
  SEL sel = NSSelectorFromString(action);
  if (![webView respondsToSelector:sel]) {
    return NS_ERROR_NOT_AVAILABLE;
  }
  ((void (*)(id, SEL, id))objc_msgSend)(webView, sel, nil);
  return NS_OK;
  NS_OBJC_END_TRY_BLOCK_RETURN(NS_ERROR_FAILURE);
}

NS_IMETHODIMP
nsWhimsyWebKit::KillContentProcessForTesting(uint32_t aId) {
  NS_OBJC_BEGIN_TRY_BLOCK_RETURN;
  TabEntry* entry = FindEntry(aId);
  if (!entry || !entry->mWebView) {
    return NS_ERROR_INVALID_ARG;
  }
  SEL pidSel = NSSelectorFromString(@"_webProcessIdentifier");
  if ([entry->mWebView respondsToSelector:pidSel]) {
    pid_t pid = ((pid_t (*)(id, SEL))objc_msgSend)(entry->mWebView, pidSel);
    if (pid > 0 && pid != getpid()) {
      kill(pid, SIGKILL);
      return NS_OK;
    }
  }
  SEL killSel = NSSelectorFromString(@"_killWebContentProcess");
  if ([entry->mWebView respondsToSelector:killSel]) {
    ((void (*)(id, SEL))objc_msgSend)(entry->mWebView, killSel);
    return NS_OK;
  }
  return NS_ERROR_NOT_AVAILABLE;
  NS_OBJC_END_TRY_BLOCK_RETURN(NS_ERROR_FAILURE);
}

}  // namespace whimsy
