/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// W32 Chromium SPIKE (never merged to dev). CEF in Alloy style, embedded in
// Gecko's process under ChildView like WebKit tabs, driven by Gecko's main
// thread through CEF's external message pump. The framework is loaded with
// dlopen from a distribution kept outside the repo and used only through
// CEF's C API, so nothing links against it. Measurements for the design's
// gates are collected here and read through nsIWhimsyChromiumSpike.

#include "nsWhimsyChromium.h"
#include "nsWhimsyChromiumRuntime.h"
#include "mozilla/whimsy/WhimsyEngineWindow.h"

#import <Cocoa/Cocoa.h>
#import <QuartzCore/QuartzCore.h>
#import <Security/Security.h>
#include <dlfcn.h>
#include <libproc.h>
#include <limits.h>
#include <mach/mach.h>
#include <malloc/malloc.h>
#import <objc/message.h>
#import <objc/runtime.h>
#include <signal.h>
#include <stdlib.h>
#include <sys/proc_info.h>
#include <sys/sysctl.h>
#include <unistd.h>
#include <algorithm>
#include <atomic>
#include <cmath>
#include <map>
#include <mutex>
#include <set>
#include <string>
#include <vector>

#include "include/cef_api_hash.h"
#include "include/capi/cef_app_capi.h"
#include "include/capi/cef_auth_callback_capi.h"
#include "include/capi/cef_browser_capi.h"
#include "include/capi/cef_callback_capi.h"
#include "include/capi/cef_client_capi.h"
#include "include/capi/cef_command_line_capi.h"
#include "include/capi/cef_context_menu_handler_capi.h"
#include "include/capi/cef_display_handler_capi.h"
#include "include/capi/cef_download_handler_capi.h"
#include "include/capi/cef_download_item_capi.h"
#include "include/capi/cef_frame_capi.h"
#include "include/capi/cef_jsdialog_handler_capi.h"
#include "include/capi/cef_keyboard_handler_capi.h"
#include "include/capi/cef_life_span_handler_capi.h"
#include "include/capi/cef_load_handler_capi.h"
#include "include/capi/cef_navigation_entry_capi.h"
#include "include/capi/cef_permission_handler_capi.h"
#include "include/capi/cef_request_context_capi.h"
#include "include/capi/cef_request_context_handler_capi.h"
#include "include/capi/cef_request_capi.h"
#include "include/capi/cef_request_handler_capi.h"
#include "include/capi/cef_resource_request_handler_capi.h"
#include "include/capi/cef_task_manager_capi.h"
#include "include/capi/cef_values_capi.h"
#include "include/internal/cef_string_list.h"
#include "include/internal/cef_string_multimap.h"

#include "gfxPlatform.h"
#include "mozilla/ClearOnShutdown.h"
#include "mozilla/Preferences.h"
#include "mozilla/RefPtr.h"
#include "mozilla/Services.h"
#include "mozilla/SpinEventLoopUntil.h"
#include "mozilla/StaticPtr.h"
#include "mozilla/TimeStamp.h"
#include "mozilla/dom/Promise.h"
#include "nsAppDirectoryServiceDefs.h"
#include "nsCOMPtr.h"
#include "nsCocoaUtils.h"
#include "nsDirectoryServiceUtils.h"
#include "nsIFile.h"
#include "nsIGlobalObject.h"
#include "nsIObserverService.h"
#include "nsITimer.h"
#include "nsObjCExceptions.h"
#include "nsString.h"
#include "nsThreadUtils.h"
#include "nsXULAppAPI.h"
#include "xpcpublic.h"

using namespace mozilla;
using namespace mozilla::dom;
using whimsy::ChildViewForWindow;
using whimsy::EngineHole;
using whimsy::EnsureChildViewHitTestInstalled;
using whimsy::EnsureKeyMonitor;
using whimsy::EnsurePageClickMonitor;
using whimsy::ParseExclusions;
using whimsy::ParseReservedShortcuts;
using whimsy::ReservedShortcut;
using whimsy::SetWindowHoles;

// Closes every browser and runs CefShutdown (gate 4), or leaves CefShutdown
// for FinishDeferredShutdown when aDeferCef; defined below.
NSDictionary* DoShutdown(NSString* aReason, bool aDeferCef = false);
NSDictionary* FinishShutdown(NSMutableDictionary* r, NSString* aReason,
                             double t0);
NSMutableDictionary* gDeferredShutdown = nil;
NSString* gDeferredReason = nil;
double gDeferredStart = 0;
// CefShutdown is running or done: no more pump timers.
bool gFinishingShutdown = false;

// ---------------------------------------------------------------------------
// Gate 2: Chromium's NSApplication protocols. CEF checks that NSApp conforms
// to CrAppControlProtocol and calls isHandlingSendEvent/setHandlingSendEvent:.
// GeckoNSApplication has neither, so the spike adds them at runtime (lane 4
// would add them to nsAppShell.mm with a patch). Declared here under the same
// names as Chromium's; the runtime matches protocols by name.

@protocol CrAppProtocol
- (BOOL)isHandlingSendEvent;
@end

@protocol CrAppControlProtocol <CrAppProtocol>
- (void)setHandlingSendEvent:(BOOL)handlingSendEvent;
@end

@protocol CefAppProtocol <CrAppControlProtocol>
@end

namespace {

// ---------------------------------------------------------------------------
// The CEF C API, resolved with dlsym.

struct CefFns {
  void* lib = nullptr;
  decltype(&cef_api_hash) api_hash = nullptr;
  decltype(&cef_api_version) api_version = nullptr;
  decltype(&cef_initialize) initialize = nullptr;
  decltype(&cef_shutdown) shutdown = nullptr;
  decltype(&cef_do_message_loop_work) do_message_loop_work = nullptr;
  decltype(&cef_browser_host_create_browser_sync) create_browser_sync =
      nullptr;
  decltype(&cef_request_context_create_context) create_context = nullptr;
  decltype(&cef_request_context_get_global_context) get_global_context =
      nullptr;
  decltype(&cef_string_utf16_set) utf16_set = nullptr;
  decltype(&cef_string_utf16_clear) utf16_clear = nullptr;
  decltype(&cef_string_userfree_utf16_free) userfree_free = nullptr;
  decltype(&cef_string_list_size) list_size = nullptr;
  decltype(&cef_string_list_value) list_value = nullptr;
  decltype(&cef_value_create) value_create = nullptr;
  // Optional: a missing one turns off only what uses it.
  decltype(&cef_string_list_alloc) list_alloc = nullptr;
  decltype(&cef_string_list_free) list_free = nullptr;
  decltype(&cef_task_manager_get) task_manager_get = nullptr;
};

CefFns gCef;

enum class CefState { Unloaded, Ready, Failed, ShutDown };
CefState gState = CefState::Unloaded;
NSMutableDictionary* gStats = nil;    // init timings, error, settings
NSMutableArray* gSwitches = nil;      // switches added to the command line
NSMutableArray* gRecentEvents = nil;  // [{id, type, data}]
NSMutableArray* gAlertLog = nil;      // native alerts the auto-dismiss saw
nsCString gRequestedStyle("alloy"_ns);
NSString* gRootCachePath = nil;
NSString* gNetLogPath = nil;
bool gContextInitialized = false;
int gOpenBrowsers = 0;
int gClosedBrowsers = 0;
// Every browser CEF created and hasn't closed, by id, one reference each,
// whether or not a tab entry owns it, so shutdown can close them all.
std::map<int, cef_browser_t*> gLiveBrowsers;
// Set when DoShutdown starts: no new tab or context from then on.
bool gShuttingDown = false;

NSString* RuntimeDir() {
  // The engine WhimsyChromiumEngine.sys.mjs downloaded and verified.
  if (NSString* verified = whimsy::chromium_runtime::VerifiedRuntimeDir()) {
    return verified;
  }
  const char* env = getenv("WHIMSY_CHROMIUM_RUNTIME");
  if (env && *env) {
    return [NSString stringWithUTF8String:env];
  }
  // <cef-dist>/current/.. /runtime/Frameworks (helper/build_helper.sh).
  NSString* dist = [@WHIMSY_CEF_DIST stringByResolvingSymlinksInPath];
  return [[[dist stringByDeletingLastPathComponent]
      stringByAppendingPathComponent:@"runtime"]
      stringByAppendingPathComponent:@"Frameworks"];
}

NSString* FrameworkDir() {
  return [RuntimeDir()
      stringByAppendingPathComponent:@"Chromium Embedded Framework.framework"];
}

NSString* HelperPath() {
  return [RuntimeDir() stringByAppendingPathComponent:
                           @"Whimsy Chromium Helper.app/Contents/MacOS/"
                           @"Whimsy Chromium Helper"];
}

double NowMs() {
  return [[NSProcessInfo processInfo] systemUptime] * 1000.0;
}

// cef_string_t (UTF-16) helpers.
struct CefStr {
  cef_string_t s = {};
  explicit CefStr(NSString* aStr) {
    NSString* str = aStr ?: @"";
    NSUInteger len = [str length];
    std::vector<unichar> buf(len + 1);
    [str getCharacters:buf.data() range:NSMakeRange(0, len)];
    if (gCef.utf16_set) {
      gCef.utf16_set(reinterpret_cast<const char16_t*>(buf.data()), len, &s,
                     1);
    }
  }
  ~CefStr() {
    if (gCef.utf16_clear) {
      gCef.utf16_clear(&s);
    }
  }
  const cef_string_t* get() const { return &s; }
};

void SetCefString(cef_string_t* aOut, NSString* aStr) {
  NSString* str = aStr ?: @"";
  NSUInteger len = [str length];
  std::vector<unichar> buf(len + 1);
  [str getCharacters:buf.data() range:NSMakeRange(0, len)];
  gCef.utf16_set(reinterpret_cast<const char16_t*>(buf.data()), len, aOut, 1);
}

NSString* FromCef(const cef_string_t* aStr) {
  if (!aStr || !aStr->str || !aStr->length) {
    return @"";
  }
  return [NSString stringWithCharacters:reinterpret_cast<const unichar*>(
                                            aStr->str)
                                 length:aStr->length];
}

NSString* FromUserFree(cef_string_userfree_t aStr) {
  if (!aStr) {
    return @"";
  }
  NSString* out = FromCef(aStr);
  gCef.userfree_free(aStr);
  return out;
}

template <class T>
void Rel(T* aObj) {
  if (aObj) {
    aObj->base.release(&aObj->base);
  }
}

template <class T>
void AddRef(T* aObj) {
  if (aObj) {
    aObj->base.add_ref(&aObj->base);
  }
}

void RelContext(cef_request_context_t* aCtx) {
  if (aCtx) {
    aCtx->base.base.release(&aCtx->base.base);
  }
}

NSString* ToJSON(id aObject) {
  if (!aObject || ![NSJSONSerialization isValidJSONObject:aObject]) {
    return @"{}";
  }
  NSData* data = [NSJSONSerialization dataWithJSONObject:aObject
                                                 options:0
                                                   error:nil];
  return data ? [[[NSString alloc] initWithData:data
                                       encoding:NSUTF8StringEncoding]
                    autorelease]
              : @"{}";
}

NSDictionary* DictFromJSON(const nsAString& aJson) {
  NSData* data =
      [nsCocoaUtils::ToNSString(aJson) dataUsingEncoding:NSUTF8StringEncoding];
  id parsed = data ? [NSJSONSerialization JSONObjectWithData:data
                                                     options:0
                                                       error:nil]
                   : nil;
  return [parsed isKindOfClass:[NSDictionary class]] ? parsed : @{};
}

void AssignNS(nsAString& aOut, NSString* aStr) {
  nsCocoaUtils::GetStringForNSString(aStr ?: @"", aOut);
}

// Statically allocated CEF objects (app, handlers, client) live for the
// process, so their reference counts are no-ops.
void CEF_CALLBACK NoopAddRef(cef_base_ref_counted_t*) {}
int CEF_CALLBACK NoopRelease(cef_base_ref_counted_t*) { return 0; }
int CEF_CALLBACK NoopHasOne(cef_base_ref_counted_t*) { return 1; }
int CEF_CALLBACK NoopHasAtLeastOne(cef_base_ref_counted_t*) { return 1; }

template <class T>
void InitStatic(T& aObj) {
  memset(&aObj, 0, sizeof(T));
  aObj.base.size = sizeof(T);
  aObj.base.add_ref = NoopAddRef;
  aObj.base.release = NoopRelease;
  aObj.base.has_one_ref = NoopHasOne;
  aObj.base.has_at_least_one_ref = NoopHasAtLeastOne;
}

// ---------------------------------------------------------------------------
// Gate 1: the malloc zones (mozjemalloc registers itself as the default
// zone; Chromium's allocator shim / PartitionAlloc may replace it).

NSString* ImageOf(const void* aPtr) {
  Dl_info info;
  if (aPtr && dladdr(aPtr, &info) && info.dli_fname) {
    return [[NSString stringWithUTF8String:info.dli_fname] lastPathComponent];
  }
  return @"?";
}

// The zone that really owns aPtr. malloc_zone_from_ptr reports memory of the
// first registered zone as the virtual "DefaultMallocZone", which hides which
// allocator answers, so ask each zone directly.
malloc_zone_t* OwnerZone(const void* aPtr) {
  vm_address_t* zones = nullptr;
  unsigned count = 0;
  if (malloc_get_all_zones(mach_task_self(), nullptr, &zones, &count) !=
      KERN_SUCCESS) {
    return nullptr;
  }
  for (unsigned i = 0; i < count; i++) {
    malloc_zone_t* z = reinterpret_cast<malloc_zone_t*>(zones[i]);
    if (z && z->size && z->size(z, aPtr) > 0) {
      return z;
    }
  }
  return nullptr;
}

NSString* OwnerZoneName(const void* aPtr) {
  malloc_zone_t* z = OwnerZone(aPtr);
  if (!z) {
    return @"(none)";
  }
  const char* name = malloc_get_zone_name(z);
  return name ? [NSString stringWithUTF8String:name] : @"(null)";
}

NSDictionary* ZoneSnapshot() {
  NSMutableDictionary* out = [NSMutableDictionary dictionary];
  malloc_zone_t* def = malloc_default_zone();
  vm_address_t* zones = nullptr;
  unsigned count = 0;
  NSMutableArray* names = [NSMutableArray array];
  if (malloc_get_all_zones(mach_task_self(), nullptr, &zones, &count) ==
      KERN_SUCCESS) {
    for (unsigned i = 0; i < count; i++) {
      malloc_zone_t* z = reinterpret_cast<malloc_zone_t*>(zones[i]);
      const char* name = malloc_get_zone_name(z);
      [names addObject:@{
        @"name" : name ? [NSString stringWithUTF8String:name] : @"(null)",
        @"malloc" : ImageOf(reinterpret_cast<const void*>(z->malloc)),
        @"free" : ImageOf(reinterpret_cast<const void*>(z->free)),
      }];
    }
  }
  out[@"zones"] = names;
  // zones[0] answers every malloc made through libsystem_malloc (Cocoa,
  // CoreFoundation, and Objective-C objects); Gecko's own malloc is bound to
  // mozglue and doesn't go through it.
  if ([names count]) {
    out[@"firstZone"] = names[0][@"name"];
    out[@"firstZoneMalloc"] = names[0][@"malloc"];
  }
  if (def) {
    const char* name = malloc_get_zone_name(def);
    out[@"defaultZone"] = name ? [NSString stringWithUTF8String:name] : @"";
    out[@"defaultMalloc"] = ImageOf(reinterpret_cast<const void*>(def->malloc));
    out[@"defaultFree"] = ImageOf(reinterpret_cast<const void*>(def->free));
    out[@"defaultRealloc"] =
        ImageOf(reinterpret_cast<const void*>(def->realloc));
  }
  void* probe = malloc(48);
  malloc_zone_t* owner = malloc_zone_from_ptr(probe);
  const char* ownerName = owner ? malloc_get_zone_name(owner) : nullptr;
  out[@"freshMallocZone"] =
      ownerName ? [NSString stringWithUTF8String:ownerName] : @"(none)";
  out[@"freshMallocOwner"] = OwnerZoneName(probe);
  free(probe);
  // A malloc made the way system libraries make one.
  if (def) {
    void* sys = malloc_zone_malloc(def, 48);
    if (sys) {
      // Free it through the zone that owns it: a plain free() here is
      // mozglue's and must never see another allocator's pointer.
      malloc_zone_t* sysOwner = OwnerZone(sys);
      out[@"systemMallocOwner"] = OwnerZoneName(sys);
      malloc_zone_free(sysOwner ? sysOwner : def, sys);
    }
  }
  out[@"mallocSymbol"] =
      ImageOf(reinterpret_cast<const void*>(dlsym(RTLD_DEFAULT, "malloc")));
  return out;
}

double FootprintMB() {
  task_vm_info_data_t info;
  mach_msg_type_number_t count = TASK_VM_INFO_COUNT;
  if (task_info(mach_task_self(), TASK_VM_INFO,
                reinterpret_cast<task_info_t>(&info), &count) != KERN_SUCCESS) {
    return -1;
  }
  return info.phys_footprint / (1024.0 * 1024.0);
}

// ---------------------------------------------------------------------------
// Helper processes (gates 1, 4, 7).

std::set<pid_t> gHelpersSeen;

NSArray* ProcArgs(pid_t aPid) {
  int mib[3] = {CTL_KERN, KERN_PROCARGS2, aPid};
  size_t size = 0;
  if (sysctl(mib, 3, nullptr, &size, nullptr, 0) != 0 || size == 0) {
    return @[];
  }
  std::vector<char> buf(size);
  if (sysctl(mib, 3, buf.data(), &size, nullptr, 0) != 0 || size < 4) {
    return @[];
  }
  int argc = 0;
  memcpy(&argc, buf.data(), sizeof(argc));
  size_t pos = sizeof(argc);
  while (pos < size && buf[pos]) pos++;  // exec path
  while (pos < size && !buf[pos]) pos++;
  NSMutableArray* args = [NSMutableArray array];
  for (int i = 0; i < argc && pos < size; i++) {
    const char* s = buf.data() + pos;
    size_t len = strnlen(s, size - pos);
    [args addObject:[[[NSString alloc] initWithBytes:s
                                              length:len
                                            encoding:NSUTF8StringEncoding]
                        autorelease]
                        ?: @""];
    pos += len + 1;
  }
  return args;
}

NSArray* HelperProcesses() {
  std::vector<pid_t> pids(4096);
  int count = proc_listchildpids(getpid(), pids.data(),
                                 int(pids.size() * sizeof(pid_t)));
  NSMutableArray* out = [NSMutableArray array];
  for (int i = 0; i < count; i++) {
    char path[PROC_PIDPATHINFO_MAXSIZE];
    if (proc_pidpath(pids[i], path, sizeof(path)) <= 0) {
      continue;
    }
    NSString* p = [NSString stringWithUTF8String:path];
    if ([p rangeOfString:@"Whimsy Chromium Helper"].location == NSNotFound) {
      continue;
    }
    gHelpersSeen.insert(pids[i]);
    NSString* type = @"";
    NSString* sub = @"";
    for (NSString* arg in ProcArgs(pids[i])) {
      if ([arg hasPrefix:@"--type="]) {
        type = [arg substringFromIndex:7];
      } else if ([arg hasPrefix:@"--utility-sub-type="]) {
        sub = [arg substringFromIndex:19];
      }
    }
    rusage_info_v2 ru = {};
    double mb = -1;
    if (proc_pid_rusage(pids[i], RUSAGE_INFO_V2,
                        reinterpret_cast<rusage_info_t*>(&ru)) == 0) {
      mb = ru.ri_phys_footprint / (1024.0 * 1024.0);
    }
    [out addObject:@{
      @"pid" : @(pids[i]),
      @"bundle" : [[[p stringByDeletingLastPathComponent]
          stringByDeletingLastPathComponent] stringByDeletingLastPathComponent]
                      .lastPathComponent,
      @"type" : type,
      @"subType" : sub,
      @"footprintMB" : @(mb),
    }];
  }
  return out;
}

NSDictionary* HelpersSeenStatus() {
  int alive = 0;
  int zombie = 0;
  NSMutableArray* aliveList = [NSMutableArray array];
  for (pid_t pid : gHelpersSeen) {
    struct proc_bsdinfo info = {};
    int r = proc_pidinfo(pid, PROC_PIDTBSDINFO, 0, &info, sizeof(info));
    if (r == sizeof(info)) {
      if (info.pbi_status == SZOMB) {
        zombie++;
      } else {
        alive++;
        [aliveList addObject:@(pid)];
      }
    }
  }
  return @{
    @"seen" : @(gHelpersSeen.size()),
    @"alive" : @(alive),
    @"zombie" : @(zombie),
    @"alivePids" : aliveList,
  };
}

// ---------------------------------------------------------------------------
// Gate 3: the external message pump. CEF asks for work from any thread
// (OnScheduleMessagePumpWork); every CefDoMessageLoopWork runs on Gecko's
// main thread, never re-entrantly.
//
// CEF doesn't say when all of its delayed work is due (cefclient's
// MainMessageLoopExternalPump keeps a 30 per second tick for that), so the
// tick stays while there is a browser, a download, or a profile being set up
// for it to serve. With none it would only wake the main thread 30 times a
// second until Whimsy quits, so it slows down once CEF hasn't asked for work
// for a moment. The moment is short because even a resting CEF asks now and
// then. CEF's own requests, now or later, still run on time.
constexpr int64_t kBusyTickMs = 1000 / 30;
constexpr int64_t kIdleTickMs = 1000;
constexpr double kBusyForMs = 300;
double gLastAskedMs = 0;  // when CEF last asked for work right away
double gAskedForMs = 0;   // when the work CEF asked for later is due, or 0
// Whether anything needs Chromium right now; defined below.
bool PumpHasClients();
bool gInWork = false;
bool gReentryPending = false;
bool gTimerArmed = false;
std::atomic<bool> gImmediatePending{false};
std::atomic<uint64_t> gScheduleCalls{0};
std::atomic<uint64_t> gScheduleOffMain{0};
std::atomic<uint64_t> gScheduleImmediate{0};
uint64_t gWorkCalls = 0;
uint64_t gReentrySkips = 0;
uint64_t gNestedRuns = 0;
uint64_t gReentrySkipsDuringNest = 0;
double gWorkTotalMs = 0;
double gWorkMaxMs = 0;
uint32_t gNestMs = 0;
bool gInNest = false;
StaticRefPtr<nsITimer> gPumpTimer;

void PerformWork();

void PumpTimerFired(nsITimer*, void*) {
  gTimerArmed = false;
  PerformWork();
}

int64_t PumpDelayMs() {
  const double now = NowMs();
  const bool busy = gShuttingDown || PumpHasClients() ||
                    now - gLastAskedMs < kBusyForMs;
  int64_t delay = busy ? kBusyTickMs : kIdleTickMs;
  if (gAskedForMs) {
    delay = std::min(delay, int64_t(std::ceil(gAskedForMs - now)));
  }
  return delay;
}

void ArmPumpTimer() {
  if (gState != CefState::Ready || gFinishingShutdown) {
    return;
  }
  if (!gPumpTimer) {
    gPumpTimer = NS_NewTimer();
    if (!gPumpTimer) {
      return;
    }
  }
  gTimerArmed = true;
  gPumpTimer->InitWithNamedFuncCallback(
      PumpTimerFired, nullptr,
      uint32_t(std::clamp<int64_t>(PumpDelayMs(), 1, kIdleTickMs)),
      nsITimer::TYPE_ONE_SHOT, "WhimsyChromium::Pump"_ns);
}

void ScheduleWork(int64_t aDelayMs) {
  if (aDelayMs <= 0) {
    if (!gImmediatePending.exchange(true)) {
      NS_DispatchToMainThread(
          NS_NewRunnableFunction("WhimsyChromium::Work", [] {
            gImmediatePending = false;
            gLastAskedMs = NowMs();
            PerformWork();
          }));
    }
    return;
  }
  NS_DispatchToMainThread(NS_NewRunnableFunction(
      "WhimsyChromium::ArmPump", [due = NowMs() + double(aDelayMs)] {
        // A new request replaces the last one.
        gAskedForMs = due;
        ArmPumpTimer();
      }));
}

void PerformWork() {
  MOZ_ASSERT(NS_IsMainThread());
  if (gState != CefState::Ready || !gCef.do_message_loop_work) {
    return;
  }
  if (gInWork) {
    // CEF called into us (a handler), and Gecko ran a nested event loop that
    // reached this runnable: do it once the outer call returns.
    gReentrySkips++;
    if (gInNest) {
      gReentrySkipsDuringNest++;
    }
    gReentryPending = true;
    return;
  }
  gInWork = true;
  gWorkCalls++;
  double t0 = NowMs();
  if (gAskedForMs <= t0) {
    gAskedForMs = 0;
  }
  gCef.do_message_loop_work();
  double ms = NowMs() - t0;
  gWorkTotalMs += ms;
  gWorkMaxMs = std::max(gWorkMaxMs, ms);
  gInWork = false;
  if (gReentryPending) {
    gReentryPending = false;
    ScheduleWork(0);
  } else {
    ArmPumpTimer();
  }
}

}  // namespace

// ---------------------------------------------------------------------------
// The host view CEF's browser view sits in: below ChildView, clipped to the
// page card's radius, like WebKit's.

@interface WhimsyChromiumHost : NSView
@property(nonatomic, assign) CGFloat cornerRadius;
@property(nonatomic, assign) NSView* browserView;  // owned by the view tree
@end

@implementation WhimsyChromiumHost

- (instancetype)initWithFrame:(NSRect)aFrame {
  if ((self = [super initWithFrame:aFrame])) {
    self.wantsLayer = YES;
    self.layer.masksToBounds = YES;
    self.layer.cornerCurve = kCACornerCurveContinuous;
    self.focusRingType = NSFocusRingTypeNone;
    // A real opaque surface under CEF, even before its first compositor frame.
    self.layer.backgroundColor = CGColorGetConstantColor(kCGColorWhite);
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

- (void)setCornerRadius:(CGFloat)aRadius {
  _cornerRadius = aRadius;
  self.layer.cornerRadius = aRadius;
}

- (void)resizeSubviewsWithOldSize:(NSSize)aOldSize {
  // CEF owns popup-widget geometry. Only its main browser view fills the card.
  [self.browserView setFrame:self.bounds];
}

- (void)willRemoveSubview:(NSView*)aSubview {
  if (self.browserView == aSubview) {
    self.browserView = nil;
  }
  [super willRemoveSubview:aSubview];
}

@end

namespace {

struct TabEntry {
  uint32_t mId = 0;
  int mBrowserId = 0;
  bool mBelow = true;
  bool mVisible = true;
  bool mLoading = false;
  uint32_t mCanvasChecks = 0;
  bool mCanGoBack = false;
  bool mCanGoForward = false;
  nsCString mRequestedStyle;
  NSString* mStore = nil;  // retained
  NSRect mHoleInChild = NSZeroRect;
  CGFloat mHoleRadius = 0;
  std::vector<whimsy::OverlayRect> mExclusionsInChild;
  std::vector<NSRect> mHitOnlyInChild;
  std::vector<ReservedShortcut> mReservedShortcuts;
  NSView* mChildView = nil;          // weak; owned by the widget
  WhimsyChromiumHost* mHost = nil;   // retained
  cef_browser_t* mBrowser = nullptr;  // one reference
  cef_color_t mBackgroundColor = 0;
  bool mWindowless = false;
  nsCOMPtr<nsIWhimsyEngineTabListener> mListener;
  // W32 parity: what Gecko's tab unloader weighs. mAudio comes from the
  // page's frames (kFrameScript); mCapture from Chromium's media
  // access notifications.
  bool mAudio = false;
  bool mCapture = false;
  // W32 gaps: the documents (one per frame, by the probe's key) that say
  // they play sound; mAudio is whether any does.
  std::set<std::string> mAudioFrames;
  // W32 gaps: the renderer that hosts the main frame (Chromium's child id,
  // from the frame's identifier) and its process, once found.
  int mRendererChildId = 0;
  pid_t mRendererPid = 0;
  // W32 logins: the main frame's document (a new epoch at each main-frame
  // load) and the secrets its login script was given (kLoginScript).
  std::string mEpoch;
  std::string mLoginPost;
  std::string mLoginAct;
  // W32 Chromium UI (N3): the same per-document secrets for the main
  // frame's Notification shim (kNotifyScript).
  std::string mNotifyPost;
  std::string mNotifyAct;
  // W32 Chromium UI (V1): the VPN covers this tab and Whimsy hasn't been
  // told to continue without it (setNavigationGate). A navigation the page
  // starts itself is cancelled here and goes to Gecko as "vpnnavigate",
  // which asks (or opens it in Firefox) before it loads.
  bool mNavGate = false;
  // The next main-frame navigation is a held one Gecko let through
  // (replayNavigation), so the gate passes it.
  bool mNavBypass = false;
};

// W32 Chromium UI (V1): a step back or forward the gate held, per tab id,
// which Chromium takes again with GoBack or GoForward. "load" ones are
// plain GETs that Gecko loads again by URL.
struct HeldNav {
  uint32_t mToken = 0;
  std::string mKind;  // "back" or "forward"
  std::string mURL;
};

std::map<uint32_t, HeldNav>& HeldNavs() {
  static std::map<uint32_t, HeldNav> sHeld;
  return sHeld;
}
// Taken on CEF's UI thread (Gecko's main thread) and its IO thread.
std::atomic<uint32_t> gNextHeldToken{1};

// W32 Chromium UI (V1): a form submission in a gated tab isn't cancelled.
// OnBeforeBrowse notes it (by browser), and it goes on to Chromium's
// network stack, where OnBeforePostLoad holds the request the page made,
// with its body, until Gecko answers: the callback continues it as it was
// (replayNavigation) or cancels it (dropNavigation, or the tab going).
struct PendingPost {
  uint32_t mTabId = 0;
  std::string mURL;
  bool mGesture = false;
};
struct HeldPost {
  uint32_t mTabId = 0;
  cef_callback_t* mCallback = nullptr;  // holds a reference
};
std::mutex gPostLock;
// By browser identifier, from OnBeforeBrowse to the IO thread.
std::map<int, PendingPost> gPendingPosts;
// By token.
std::map<uint32_t, HeldPost> gHeldPosts;

// The held post aToken of tab aId (any of the tab's with aToken 0), taken
// out of the map, so it's continued or cancelled once.
std::vector<cef_callback_t*> TakeHeldPosts(uint32_t aId, uint32_t aToken) {
  std::vector<cef_callback_t*> taken;
  std::lock_guard<std::mutex> lock(gPostLock);
  for (auto it = gHeldPosts.begin(); it != gHeldPosts.end();) {
    if (it->second.mTabId == aId && (!aToken || it->first == aToken)) {
      taken.push_back(it->second.mCallback);
      it = gHeldPosts.erase(it);
    } else {
      ++it;
    }
  }
  return taken;
}

void CancelHeldPosts(uint32_t aId, uint32_t aToken = 0) {
  for (cef_callback_t* cb : TakeHeldPosts(aId, aToken)) {
    cb->cancel(cb);
    Rel(cb);
  }
}

// W32 Chromium UI (N3): what Gecko's permission list says of
// notifications, per "<data store>|<origin>" ("granted", "denied", or
// "default"), so a new document's Notification.permission is right before
// its first script runs. Gecko keeps it current (setNotificationPermission
// and notifyAction's n-state and n-result).
std::map<std::string, std::string>& NotifyPermissions() {
  static std::map<std::string, std::string> sPermissions;
  return sPermissions;
}

StaticAutoPtr<nsTArray<TabEntry>> gTabs;
// The address that names Chromium's holes among every engine's.
const int kChromiumHoleOwner = 0;
uint32_t gNextId = 1;
uint32_t gCreatingId = 0;

TabEntry* FindEntry(uint32_t aId) {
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

TabEntry* EntryForBrowser(cef_browser_t* aBrowser) {
  if (!gTabs || !aBrowser) {
    return nullptr;
  }
  int bid = aBrowser->get_identifier(aBrowser);
  for (auto& entry : *gTabs) {
    if (entry.mBrowserId == bid) {
      return &entry;
    }
  }
  if (gCreatingId) {
    TabEntry* creating = FindEntry(gCreatingId);
    if (creating && !creating->mBrowserId) {
      creating->mBrowserId = bid;
      return creating;
    }
  }
  return nullptr;
}

// Events reach JS from a fresh main-thread runnable, never from inside
// CefDoMessageLoopWork, so a listener can't re-enter CEF's pump.
void NotifyListener(uint32_t aId, NSString* aType, NSString* aData) {
  if (!gRecentEvents) {
    gRecentEvents = [[NSMutableArray alloc] init];
  }
  [gRecentEvents addObject:@{
    @"id" : @(aId),
    @"type" : aType ?: @"",
    @"data" : aData ?: @"",
    @"t" : @(NowMs()),
  }];
  if ([gRecentEvents count] > 400) {
    [gRecentEvents removeObjectsInRange:NSMakeRange(0, 100)];
  }
  nsAutoString type;
  nsAutoString data;
  AssignNS(type, aType);
  AssignNS(data, aData);
  NS_DispatchToMainThread(NS_NewRunnableFunction(
      "WhimsyChromium::Notify", [aId, type = nsString(type),
                                 data = nsString(data)] {
        TabEntry* entry = FindEntry(aId);
        if (entry && entry->mListener) {
          nsCOMPtr<nsIWhimsyEngineTabListener> listener = entry->mListener;
          listener->OnEvent(aId, type, data);
        }
      }));
}

// W32 gaps: Chromium downloads, reported to Firefox's downloads list as
// WebKit's are. Each keeps the listener of the tab it started in, so it
// outlives that tab. Keyed by Chromium's download id.
struct ChromiumDownload {
  nsCOMPtr<nsIWhimsyEngineTabListener> mListener;
  cef_download_item_callback_t* mCallback = nullptr;  // one reference
  bool mStarted = false;  // the destination is chosen
  bool mCancelled = false;
  // Cancelled or interrupted before Firefox chose where it goes: told to
  // Firefox once it answers, so its download doesn't wait forever.
  NSString* mEndedEarly = nil;  // "cancelled" or "failed"
};
std::map<uint32_t, ChromiumDownload> gChromiumDownloads;

// What Chromium said about each download, in order, for stats() and the
// shutdown report: a stalled Save … As shows where it stopped.
NSMutableArray* gDownloadLog = nil;

void LogDownload(NSDictionary* aEntry) {
  if (!gDownloadLog) {
    gDownloadLog = [[NSMutableArray alloc] init];
  }
  NSMutableDictionary* e = [[aEntry mutableCopy] autorelease];
  e[@"t"] = @(NowMs());
  [gDownloadLog addObject:e];
  if ([gDownloadLog count] > 120) {
    [gDownloadLog removeObjectsInRange:NSMakeRange(0, 40)];
  }
}

// Downloads startDownload() asked for, until Chromium names them: the
// browser, the address, and the tag the destination request carries.
struct RequestedDownload {
  int mBrowserId;
  nsString mURL;
  nsString mTag;
};
std::vector<RequestedDownload> gRequestedDownloads;

void NotifyDownload(const nsCOMPtr<nsIWhimsyEngineTabListener>& aListener,
                    const char* aType, NSDictionary* aData) {
  if (!aListener) {
    return;
  }
  nsAutoString data;
  AssignNS(data, ToJSON(aData));
  NS_DispatchToMainThread(NS_NewRunnableFunction(
      "WhimsyChromium::NotifyDownload",
      [listener = aListener, type = nsString(NS_ConvertASCIItoUTF16(aType)),
       data = nsString(data)] { listener->OnEvent(0, type, data); }));
}

void ReleaseDownload(uint32_t aDl) {
  auto it = gChromiumDownloads.find(aDl);
  if (it == gChromiumDownloads.end()) {
    return;
  }
  Rel(it->second.mCallback);
  gChromiumDownloads.erase(it);
}

// Requests (dialogs, auth, certificates, permissions) wait for respond().
enum class PendingKind { JSDialog, Auth, Cert, Permission, Media, Download };
struct Pending {
  PendingKind mKind;
  uint32_t mTabId;
  void* mCallback;  // one reference to the CEF callback
  uint32_t mRequested = 0;
};
std::map<uint32_t, Pending> gPending;
uint32_t gNextRequestId = 1;

uint32_t AddPending(PendingKind aKind, uint32_t aTabId, void* aCallback,
                    uint32_t aRequested = 0) {
  uint32_t req = gNextRequestId++;
  gPending[req] = Pending{aKind, aTabId, aCallback, aRequested};
  return req;
}

void AnswerPending(uint32_t aReq, NSDictionary* aAnswer) {
  auto it = gPending.find(aReq);
  if (it == gPending.end()) {
    return;
  }
  Pending p = it->second;
  gPending.erase(it);
  switch (p.mKind) {
    case PendingKind::JSDialog: {
      auto* cb = static_cast<cef_jsdialog_callback_t*>(p.mCallback);
      id ok = aAnswer[@"ok"];
      bool success = ok ? [ok boolValue] : true;
      CefStr value([aAnswer[@"value"] isKindOfClass:[NSString class]]
                       ? aAnswer[@"value"]
                       : @"");
      cb->cont(cb, success, value.get());
      Rel(cb);
      break;
    }
    case PendingKind::Auth: {
      auto* cb = static_cast<cef_auth_callback_t*>(p.mCallback);
      NSString* user = aAnswer[@"username"];
      if ([user isKindOfClass:[NSString class]] && [user length]) {
        NSString* pass = aAnswer[@"password"];
        CefStr u(user);
        CefStr pw([pass isKindOfClass:[NSString class]] ? pass : @"");
        cb->cont(cb, u.get(), pw.get());
      } else {
        cb->cancel(cb);
      }
      Rel(cb);
      break;
    }
    case PendingKind::Cert: {
      auto* cb = static_cast<cef_callback_t*>(p.mCallback);
      if ([aAnswer[@"allow"] boolValue]) {
        cb->cont(cb);
      } else {
        cb->cancel(cb);
      }
      Rel(cb);
      break;
    }
    case PendingKind::Permission: {
      auto* cb = static_cast<cef_permission_prompt_callback_t*>(p.mCallback);
      // The common media prompt answers {allow}; retain the explicit result
      // form for native callers and the spike.
      NSString* result = aAnswer[@"result"];
      cef_permission_request_result_t r = CEF_PERMISSION_RESULT_DISMISS;
      if ([aAnswer[@"allow"] boolValue] || [result isEqual:@"accept"]) {
        r = CEF_PERMISSION_RESULT_ACCEPT;
      } else if (aAnswer[@"allow"] || [result isEqual:@"deny"]) {
        r = CEF_PERMISSION_RESULT_DENY;
      } else if ([result isEqual:@"ignore"]) {
        r = CEF_PERMISSION_RESULT_IGNORE;
      }
      cb->cont(cb, r);
      Rel(cb);
      break;
    }
    case PendingKind::Media: {
      auto* cb = static_cast<cef_media_access_callback_t*>(p.mCallback);
      if ([aAnswer[@"allow"] boolValue]) {
        cb->cont(cb, p.mRequested);
      } else {
        cb->cancel(cb);
      }
      Rel(cb);
      break;
    }
    case PendingKind::Download: {
      // {path}: Chromium writes there. No path (the Save dialog was
      // cancelled): the callback goes unanswered, which cancels it.
      auto* cb = static_cast<cef_before_download_callback_t*>(p.mCallback);
      NSString* path = aAnswer[@"path"];
      auto it = gChromiumDownloads.find(p.mRequested);
      bool hasPath = [path isKindOfClass:[NSString class]] && path.length;
      bool hasRecord = it != gChromiumDownloads.end();
      LogDownload(@{
        @"dl" : @(p.mRequested),
        @"event" : @"answer",
        @"path" : hasPath ? path : @"",
        @"record" : @(hasRecord),
        @"endedEarly" : hasRecord && it->second.mEndedEarly
            ? it->second.mEndedEarly
            : @"",
      });
      if (hasPath && hasRecord && it->second.mEndedEarly) {
        // Chromium dropped it while Firefox chose: Firefox's download ends
        // the same way rather than waiting on a callback that won't come.
        NotifyDownload(it->second.mListener, "download", @{
          @"dl" : @(p.mRequested),
          @"state" : it->second.mEndedEarly,
          @"current" : @0,
          @"total" : @(-1),
        });
        ReleaseDownload(p.mRequested);
      } else if (hasPath && hasRecord) {
        it->second.mStarted = true;
        CefStr target(path);
        cb->cont(cb, target.get(), 0);
      } else {
        ReleaseDownload(p.mRequested);
      }
      Rel(cb);
      break;
    }
  }
}

void CancelPendingForTab(uint32_t aTabId) {
  std::vector<uint32_t> reqs;
  for (auto& [req, p] : gPending) {
    if (p.mTabId == aTabId) {
      reqs.push_back(req);
    }
  }
  for (uint32_t req : reqs) {
    AnswerPending(req, @{@"ok" : @NO});
  }
}

// evaluate(): the result comes back as a console message, or (for the
// main frame) as the answer to a DevTools Runtime.evaluate.
std::map<uint32_t, RefPtr<Promise>> gEvalPromises;
uint32_t gNextEvalId = 1;
NSString* const kEvalPrefix = @"\u0001whimsy-eval:";

// Settled from a fresh runnable, outside CefDoMessageLoopWork.
static void SettleEval(uint32_t aKey, bool aFailed, NSString* aText) {
  auto it = gEvalPromises.find(aKey);
  if (it == gEvalPromises.end()) {
    return;
  }
  RefPtr<Promise> promise = it->second;
  gEvalPromises.erase(it);
  nsAutoString text;
  if (aText) {
    AssignNS(text, aText);
  }
  NS_DispatchToMainThread(NS_NewRunnableFunction(
      "WhimsyChromium::EvalDone",
      [promise, aFailed, text = nsString(text)] {
        if (aFailed) {
          promise->MaybeRejectWithOperationError(NS_ConvertUTF16toUTF8(text));
        } else {
          promise->MaybeResolve(text);
        }
      }));
}
// W32 gaps: Whimsy's script in every frame of a Chromium page.
//
// Sound: CEF says nothing about whether a page is audible (its
// CefAudioHandler captures the stream and mutes the tab while it does), so
// each document reports whether it plays sound: an audible <video> or
// <audio> (in the page or not), or a running Web Audio context the page
// used. Each report names the document's own key, so a frame stopping
// doesn't hide another that still plays. Only this tab's own flag depends
// on it.
//
// Context menu: the element the last right-click hit, which the context
// menu's rows act on (evaluateInFrame's whimsyContextTarget()).
NSString* const kAudioPrefix = @"\u0001whimsy-audio:";
// W32 Chromium UI (C2): a frame's media failed for want of a codec this
// build lacks (H.264, AAC, MP4); "video" or "audio".
NSString* const kMediaPrefix = @"\u0001whimsy-media:";
NSString* const kFrameScript =
    @"(() => {"
     "  const own = window.__whimsyFrame;"
     "  if (own) { own.scan(); own.report(true); return; }"
     "  const log = console.debug.bind(console);"
     "  const key = Math.random().toString(36).slice(2) +"
     "    Date.now().toString(36);"
     "  let target = null;"
     "  addEventListener('contextmenu', e => {"
     "    target = (e.composedPath && e.composedPath()[0]) || e.target;"
     "  }, true);"
     "  const media = new Set();"
     "  const contexts = new Set();"
     "  let last = null;"
     "  const playing = () => {"
     "    for (const m of [...media, ...document.querySelectorAll('video, audio')]) {"
     "      if (!m.paused && !m.ended && !m.muted && m.volume > 0) {"
     "        return true;"
     "      }"
     "    }"
     "    for (const c of contexts) {"
     "      if (c.state === 'running') { return true; }"
     "    }"
     "    return false;"
     "  };"
     "  const report = force => {"
     "    const now = playing();"
     "    if (force === true || now !== last) {"
     "      last = now;"
     "      log('\\u0001whimsy-audio:' + key + ':' + (now ? '1' : '0'));"
     "    }"
     "  };"
     "  const events = ['play', 'playing', 'pause', 'ended', 'volumechange',"
     "                  'emptied'];"
     "  const watch = m => {"
     "    if (m && !media.has(m)) {"
     "      media.add(m);"
     "      for (const t of events) { m.addEventListener(t, () => report()); }"
     "      m.addEventListener('error', () => failed(m));"
     "    }"
     "  };"
     "  for (const t of events) {"
     "    document.addEventListener(t, e => {"
     "      if (e.target instanceof HTMLMediaElement) { watch(e.target); }"
     "      report();"
     "    }, true);"
     "  }"
     "  const wrap = (proto, name, before) => {"
     "    const orig = proto && proto[name];"
     "    if (typeof orig !== 'function') { return; }"
     "    proto[name] = function(...args) {"
     "      try { before(this); } catch {}"
     "      return orig.apply(this, args);"
     "    };"
     "  };"
     "  wrap(window.HTMLMediaElement && HTMLMediaElement.prototype, 'play',"
     "       m => { watch(m); queueMicrotask(() => report()); });"
     "  const track = c => {"
     "    if (c && !contexts.has(c)) {"
     "      contexts.add(c);"
     "      c.addEventListener('statechange', () => report());"
     "    }"
     "    queueMicrotask(() => report());"
     "  };"
     "  wrap(window.AudioScheduledSourceNode &&"
     "       AudioScheduledSourceNode.prototype, 'start', n => track(n.context));"
     "  wrap(window.AudioNode && AudioNode.prototype, 'connect',"
     "       n => track(n.context));"
     "  for (const name of ['AudioContext', 'webkitAudioContext']) {"
     "    const C = window[name];"
     "    if (typeof C !== 'function') { continue; }"
     "    window[name] = new Proxy(C, { construct(t, args, nt) {"
     "      const c = Reflect.construct(t, args, nt);"
     "      try { track(c); } catch {}"
     "      return c;"
     "    } });"
     "  }"
     "  let mediaSent = false;"
     "  const MP4 = /\\.(mp4|m4v|m4a|mov|aac|3gp)(\\?|#|$)|mp4|aac|avc|h264|hevc|quicktime/i;"
     "  const FORMAT = /NO_SUPPORTED_STREAMS|COULD_NOT_OPEN|DECODER_ERROR_NOT_SUPPORTED|PIPELINE_ERROR_DECODE|no supported/i;"
     "  const failed = m => {"
     "    if (mediaSent || !(m instanceof HTMLMediaElement)) { return; }"
     "    const err = m.error;"
     "    let hit = false;"
     "    if (err && err.code === 4) {"
     "      hit = FORMAT.test(err.message || '') ||"
     "        MP4.test(m.currentSrc || m.src || '');"
     "    } else if (!err && m.networkState === 3) {"
     "      hit = [...m.querySelectorAll('source')].some(s =>"
     "        MP4.test(s.type || '') || MP4.test(s.src || ''));"
     "    }"
     "    if (!hit) { return; }"
     "    mediaSent = true;"
     "    log('\\u0001whimsy-media:' +"
     "      (m instanceof HTMLVideoElement ? 'video' : 'audio'));"
     "  };"
     "  document.addEventListener('error', e => {"
     "    const t = e.target;"
     "    if (t instanceof HTMLMediaElement) { failed(t); }"
     "    else if (t instanceof HTMLSourceElement &&"
     "             t.parentElement instanceof HTMLMediaElement) {"
     "      const m = t.parentElement;"
     "      setTimeout(() => failed(m), 0);"
     "    }"
     "  }, true);"
     // The script lands after the page's first parse, so media that had
     // already failed by then (a cached file fails at once) never fires
     // an error it hears: look at each element as it is.
     "  const scan = () => {"
     "    for (const m of document.querySelectorAll('video, audio')) {"
     "      watch(m);"
     "      if (m.error || m.networkState === 3) { failed(m); }"
     "    }"
     "  };"
     "  addEventListener('pagehide', () => {"
     "    last = false;"
     "    log('\\u0001whimsy-audio:' + key + ':0');"
     "  });"
     "  addEventListener('pageshow', e => { if (e.persisted) report(true); });"
     "  Object.defineProperty(window, '__whimsyFrame', {"
     "    value: Object.freeze({ target: () => target, report, scan }),"
     "  });"
     "  scan();"
     "  report(true);"
     "})();";

// W32: logins, as in WebKit tabs. Runs in the main frame only (a login
// field in any subframe never reaches the password manager) and talks to
// the native side with secrets made for each document: messages name
// mLoginPost, which only this script has, and loginAction() reaches it
// through an event named mLoginAct. CEF can't run it in an isolated
// world, so the page's own (same-origin) scripts share its world; the
// origin every message and fill is checked against is the main frame's,
// read natively.
NSString* const kLoginPrefix = @"\u0001whimsy-login:";
NSString* const kLoginScript =
    @"(() => {\n"
     "  const P = __WHIMSY_POST__;\n"
     "  const A = __WHIMSY_ACT__;\n"
     "  const probe = { here: false };\n"
     "  try {\n"
     "    window.dispatchEvent(new CustomEvent(A, { detail: { k: \"ping\", probe } }));\n"
     "  } catch (_) {}\n"
     "  if (probe.here) {\n"
     "    return;\n"
     "  }\n"
     "  const log = console.debug.bind(console);\n"
     "  const L = { field: null, open: false, selected: false, lastSubmit: \"\" };\n"
     "  const post = (k, m) => {\n"
     "    try {\n"
     "      log(__WHIMSY_PREFIX__ + P + \":\" + JSON.stringify(Object.assign({ k }, m)));\n"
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
     "  addEventListener(\n"
     "    A,\n"
     "    ev => {\n"
     "      const d = ev.detail;\n"
     "      if (!d || typeof d != \"object\") {\n"
     "        return;\n"
     "      }\n"
     "      if (d.k == \"ping\" && d.probe) {\n"
     "        d.probe.here = true;\n"
     "      } else if (d.k == \"fill\") {\n"
     "        L.fill(String(d.u), String(d.p));\n"
     "      } else if (d.k == \"popup\") {\n"
     "        L.open = !!d.open;\n"
     "        L.selected = !!d.open && !!d.sel;\n"
     "      }\n"
     "    },\n"
     "    true\n"
     "  );\n"
     "})();\n";

// W32 Chromium UI (N3): Notification for Chromium pages, answered by
// Gecko. Blink's own Notifications stay off (design.md 1); this shim
// defines window.Notification in the main frame's world, posts requests
// and notifications on the console with the per-document token P, and
// takes Gecko's answers (permission, show, click, and close) on the
// CustomEvent named by the secret A. __WHIMSY_PERMISSION__ is what
// Gecko's permission list says of this origin when the document starts.
NSString* const kNotifyPrefix = @"\u0001whimsy-notify:";
NSString* const kNotifyScript =
    @"(() => {\n"
     "  const P = __WHIMSY_POST__;\n"
     "  const A = __WHIMSY_ACT__;\n"
     "  const probe = { here: false };\n"
     "  try {\n"
     "    window.dispatchEvent(new CustomEvent(A, { detail: { k: \"ping\", probe } }));\n"
     "  } catch (_) {}\n"
     "  if (probe.here) {\n"
     "    return;\n"
     "  }\n"
     "  const log = console.debug.bind(console);\n"
     "  const post = (k, m) => {\n"
     "    try {\n"
     "      log(__WHIMSY_PREFIX__ + P + \":\" + JSON.stringify(Object.assign({ k }, m)));\n"
     "    } catch (_) {}\n"
     "  };\n"
     "  const STATES = [\"granted\", \"denied\", \"default\"];\n"
     "  let permission = __WHIMSY_PERMISSION__;\n"
     "  let next = 1;\n"
     "  const requests = new Map();\n"
     "  const live = new Map();\n"
     "  const ids = new WeakMap();\n"
     "  const statuses = new Set();\n"
     "  const setPermission = p => {\n"
     "    if (!STATES.includes(p) || p == permission) {\n"
     "      return;\n"
     "    }\n"
     "    permission = p;\n"
     "    for (const s of statuses) {\n"
     "      s.fire();\n"
     "    }\n"
     "  };\n"
     "  const fire = (n, type) => {\n"
     "    const ev = new Event(type, { cancelable: type == \"click\" });\n"
     "    const handler = n[\"on\" + type];\n"
     "    if (typeof handler == \"function\") {\n"
     "      try {\n"
     "        handler.call(n, ev);\n"
     "      } catch (e) {\n"
     "        setTimeout(() => {\n"
     "          throw e;\n"
     "        });\n"
     "      }\n"
     "    }\n"
     "    n.dispatchEvent(ev);\n"
     "  };\n"
     "  const text = v => (v === undefined || v === null ? \"\" : String(v));\n"
     "  const names = new WeakMap();\n"
     "  const shows = new Map();\n"
     "  const lists = new Map();\n"
     "  let building = null;\n"
     "  const absolute = v => {\n"
     "    try {\n"
     "      return v ? new URL(String(v), document.baseURI).href : \"\";\n"
     "    } catch (_) {\n"
     "      return \"\";\n"
     "    }\n"
     "  };\n"
     "  const fieldsOf = (title, options) => {\n"
     "    const o = options && typeof options == \"object\" ? options : {};\n"
     "    return {\n"
     "      title: text(title),\n"
     "      body: text(o.body),\n"
     "      icon: absolute(o.icon),\n"
     "      tag: text(o.tag),\n"
     "      dir: [\"ltr\", \"rtl\"].includes(o.dir) ? o.dir : \"auto\",\n"
     "      lang: text(o.lang),\n"
     "      data: o.data === undefined ? null : o.data,\n"
     "      requireInteraction: !!o.requireInteraction,\n"
     "      silent: o.silent === undefined ? null : !!o.silent,\n"
     "      timestamp: typeof o.timestamp == \"number\" ? o.timestamp : Date.now(),\n"
     "      badge: absolute(o.badge),\n"
     "      image: absolute(o.image),\n"
     "      renotify: !!o.renotify,\n"
     "      actions: [],\n"
     "      vibrate: [],\n"
     "    };\n"
     "  };\n"
     "  const define = (n, fields) => {\n"
     "    for (const [name, value] of Object.entries(fields)) {\n"
     "      Object.defineProperty(n, name, { value, enumerable: true });\n"
     "    }\n"
     "  };\n"
     "  const payload = fields => ({\n"
     "    title: fields.title,\n"
     "    body: fields.body,\n"
     "    icon: fields.icon,\n"
     "    tag: fields.tag,\n"
     "    dir: fields.dir,\n"
     "    lang: fields.lang,\n"
     "    requireInteraction: fields.requireInteraction,\n"
     "    silent: !!fields.silent,\n"
     "  });\n"
     "  // A notification's data, as Gecko keeps it for getNotifications(): what\n"
     "  // JSON can carry, up to 64 KB.\n"
     "  const dataOf = value => {\n"
     "    try {\n"
     "      const json = JSON.stringify(value === undefined ? null : value);\n"
     "      return json && json.length <= 65536 ? json : \"null\";\n"
     "    } catch (_) {\n"
     "      return \"null\";\n"
     "    }\n"
     "  };\n"
     "  class Notification extends EventTarget {\n"
     "    constructor(title, options) {\n"
     "      super();\n"
     "      if (arguments.length < 1) {\n"
     "        throw new TypeError(\"Notification constructor: At least 1 argument required, but only 0 passed\");\n"
     "      }\n"
     "      const fields = building ? building.fields : fieldsOf(title, options);\n"
     "      define(this, fields);\n"
     "      this.onclick = null;\n"
     "      this.onshow = null;\n"
     "      this.onclose = null;\n"
     "      this.onerror = null;\n"
     "      if (building) {\n"
     "        // getNotifications(): one Gecko already shows.\n"
     "        names.set(this, building.name);\n"
     "        return;\n"
     "      }\n"
     "      const id = next++;\n"
     "      ids.set(this, id);\n"
     "      if (permission != \"granted\") {\n"
     "        setTimeout(() => fire(this, \"error\"));\n"
     "        return;\n"
     "      }\n"
     "      live.set(id, this);\n"
     "      post(\"n-show\", Object.assign(payload(fields), { id }));\n"
     "    }\n"
     "    close() {\n"
     "      const name = names.get(this);\n"
     "      if (name) {\n"
     "        post(\"n-close-name\", { name });\n"
     "        return;\n"
     "      }\n"
     "      const id = ids.get(this);\n"
     "      if (live.has(id)) {\n"
     "        post(\"n-close\", { id });\n"
     "      }\n"
     "    }\n"
     "    static get permission() {\n"
     "      return permission;\n"
     "    }\n"
     "    static get maxActions() {\n"
     "      return 0;\n"
     "    }\n"
     "    static requestPermission(callback) {\n"
     "      const id = next++;\n"
     "      const gesture = !!(navigator.userActivation && navigator.userActivation.isActive);\n"
     "      return new Promise(resolve => {\n"
     "        requests.set(id, p => {\n"
     "          if (typeof callback == \"function\") {\n"
     "            try {\n"
     "              callback(p);\n"
     "            } catch (_) {}\n"
     "          }\n"
     "          resolve(p);\n"
     "        });\n"
     "        post(\"n-request\", { id, gesture });\n"
     "      });\n"
     "    }\n"
     "  }\n"
     "  Object.defineProperty(window, \"Notification\", {\n"
     "    value: Notification,\n"
     "    writable: true,\n"
     "    configurable: true,\n"
     "    enumerable: false,\n"
     "  });\n"
     "  // A service worker registration's notifications (showNotification and\n"
     "  // getNotifications), shown by Gecko like the page's own. They outlive\n"
     "  // the page; the worker itself hears no events (it runs where no script\n"
     "  // of Whimsy's can reach).\n"
     "  const SWR = window.ServiceWorkerRegistration;\n"
     "  if (SWR && SWR.prototype) {\n"
     "    const method = (name, fn) =>\n"
     "      Object.defineProperty(SWR.prototype, name, {\n"
     "        value: fn,\n"
     "        writable: true,\n"
     "        configurable: true,\n"
     "        enumerable: true,\n"
     "      });\n"
     "    method(\"showNotification\", function showNotification(title, options) {\n"
     "      const reg = this;\n"
     "      const argc = arguments.length;\n"
     "      return new Promise((resolve, reject) => {\n"
     "        const fail = m => reject(new TypeError(\"ServiceWorkerRegistration.showNotification: \" + m));\n"
     "        if (!(reg instanceof SWR)) {\n"
     "          fail(\"'showNotification' called on an object that does not implement interface ServiceWorkerRegistration.\");\n"
     "          return;\n"
     "        }\n"
     "        if (argc < 1) {\n"
     "          fail(\"At least 1 argument required, but only 0 passed\");\n"
     "          return;\n"
     "        }\n"
     "        if (!reg.active) {\n"
     "          fail(\"No active worker.\");\n"
     "          return;\n"
     "        }\n"
     "        if (permission != \"granted\") {\n"
     "          fail(\"Permission to show Notification denied.\");\n"
     "          return;\n"
     "        }\n"
     "        const fields = fieldsOf(title, options);\n"
     "        const id = next++;\n"
     "        shows.set(id, { resolve, fail });\n"
     "        post(\n"
     "          \"n-show\",\n"
     "          Object.assign(payload(fields), {\n"
     "            id,\n"
     "            persistent: true,\n"
     "            scope: text(reg.scope),\n"
     "            data: dataOf(fields.data),\n"
     "            timestamp: fields.timestamp,\n"
     "          })\n"
     "        );\n"
     "      });\n"
     "    });\n"
     "    method(\"getNotifications\", function getNotifications(filter) {\n"
     "      const reg = this;\n"
     "      return new Promise((resolve, reject) => {\n"
     "        if (!(reg instanceof SWR)) {\n"
     "          reject(new TypeError(\"'getNotifications' called on an object that does not implement interface ServiceWorkerRegistration.\"));\n"
     "          return;\n"
     "        }\n"
     "        const id = next++;\n"
     "        lists.set(id, resolve);\n"
     "        post(\"n-list\", {\n"
     "          id,\n"
     "          scope: text(reg.scope),\n"
     "          tag: filter && typeof filter == \"object\" ? text(filter.tag) : \"\",\n"
     "        });\n"
     "      });\n"
     "    });\n"
     "  }\n"
     "  const fromItem = item => {\n"
     "    let data = null;\n"
     "    try {\n"
     "      data = JSON.parse(typeof item.data == \"string\" ? item.data : \"null\");\n"
     "    } catch (_) {}\n"
     "    const fields = fieldsOf(item.title, {\n"
     "      body: item.body,\n"
     "      icon: item.icon,\n"
     "      tag: item.tag,\n"
     "      dir: item.dir,\n"
     "      lang: item.lang,\n"
     "      data,\n"
     "      requireInteraction: item.requireInteraction,\n"
     "      silent: item.silent,\n"
     "      timestamp: item.timestamp,\n"
     "    });\n"
     "    building = { fields, name: text(item.name) };\n"
     "    try {\n"
     "      return new Notification(fields.title);\n"
     "    } finally {\n"
     "      building = null;\n"
     "    }\n"
     "  };\n"
     "  // navigator.permissions answers for notifications from the same state.\n"
     "  const perms = navigator.permissions;\n"
     "  const query = perms && perms.query;\n"
     "  if (typeof query == \"function\") {\n"
     "    const stateOf = () => (permission == \"default\" ? \"prompt\" : permission);\n"
     "    perms.query = function (descriptor) {\n"
     "      if (descriptor && descriptor.name == \"notifications\") {\n"
     "        const status = new EventTarget();\n"
     "        let last = stateOf();\n"
     "        Object.defineProperty(status, \"name\", { value: \"notifications\" });\n"
     "        Object.defineProperty(status, \"state\", { get: () => stateOf() });\n"
     "        status.onchange = null;\n"
     "        Object.defineProperty(status, \"fire\", {\n"
     "          value: () => {\n"
     "            if (stateOf() == last) {\n"
     "              return;\n"
     "            }\n"
     "            last = stateOf();\n"
     "            const ev = new Event(\"change\");\n"
     "            if (typeof status.onchange == \"function\") {\n"
     "              try {\n"
     "                status.onchange.call(status, ev);\n"
     "              } catch (_) {}\n"
     "            }\n"
     "            status.dispatchEvent(ev);\n"
     "          },\n"
     "        });\n"
     "        statuses.add(status);\n"
     "        return Promise.resolve(status);\n"
     "      }\n"
     "      return query.apply(this, arguments);\n"
     "    };\n"
     "  }\n"
     "  addEventListener(\n"
     "    A,\n"
     "    ev => {\n"
     "      const d = ev.detail;\n"
     "      if (!d || typeof d != \"object\") {\n"
     "        return;\n"
     "      }\n"
     "      if (d.k == \"ping\" && d.probe) {\n"
     "        d.probe.here = true;\n"
     "      } else if (d.k == \"n-state\") {\n"
     "        setPermission(d.permission);\n"
     "      } else if (d.k == \"n-result\") {\n"
     "        setPermission(d.permission);\n"
     "        const done = requests.get(d.id);\n"
     "        requests.delete(d.id);\n"
     "        if (done) {\n"
     "          done(permission);\n"
     "        }\n"
     "      } else if (d.k == \"n-list\") {\n"
     "        const done = lists.get(d.id);\n"
     "        lists.delete(d.id);\n"
     "        if (done) {\n"
     "          done(Array.isArray(d.items) ? d.items.map(fromItem) : []);\n"
     "        }\n"
     "      } else if (d.k == \"n-event\" && shows.has(d.id)) {\n"
     "        const pending = shows.get(d.id);\n"
     "        shows.delete(d.id);\n"
     "        if (d.type == \"show\") {\n"
     "          pending.resolve(undefined);\n"
     "        } else {\n"
     "          pending.fail(\"Permission to show Notification denied.\");\n"
     "        }\n"
     "      } else if (d.k == \"n-event\") {\n"
     "        const n = live.get(d.id);\n"
     "        if (!n) {\n"
     "          return;\n"
     "        }\n"
     "        if (d.type == \"close\" || d.type == \"error\") {\n"
     "          live.delete(d.id);\n"
     "        }\n"
     "        fire(n, d.type);\n"
     "      }\n"
     "    },\n"
     "    true\n"
     "  );\n"
     "  post(\"n-ready\", {});\n"
     "})();\n";

// Handler switches (setHandlerEnabled); all on by default.
bool gCertHandler = true;
bool gLoadErrorHandler = true;
bool gJSDialogHandler = true;
bool gPermissionHandler = true;
bool gMediaHandler = true;
bool gAuthHandler = true;

// Counters and records for gates 9 and 10.
NSMutableDictionary* gHandlerCalls = nil;  // name -> count
void CountCall(NSString* aName) {
  if (!gHandlerCalls) {
    gHandlerCalls = [[NSMutableDictionary alloc] init];
  }
  gHandlerCalls[aName] = @([gHandlerCalls[aName] integerValue] + 1);
}

// ---------------------------------------------------------------------------
// CEF handlers.

cef_app_t gApp;
cef_browser_process_handler_t gBrowserProcessHandler;
cef_client_t gClient;
cef_life_span_handler_t gLifeSpan;
cef_load_handler_t gLoad;
cef_display_handler_t gDisplay;
cef_request_handler_t gRequest;
cef_jsdialog_handler_t gJSDialog;
cef_permission_handler_t gPermission;
cef_keyboard_handler_t gKeyboard;
cef_context_menu_handler_t gContextMenu;

void AppendSwitch(cef_command_line_t* aCmd, NSString* aName,
                  NSString* aValue = nil) {
  CefStr name(aName);
  if (aValue) {
    CefStr value(aValue);
    aCmd->append_switch_with_value(aCmd, name.get(), value.get());
    [gSwitches addObject:[NSString stringWithFormat:@"--%@=%@", aName, aValue]];
  } else {
    aCmd->append_switch(aCmd, name.get());
    [gSwitches addObject:[NSString stringWithFormat:@"--%@", aName]];
  }
}

void CEF_CALLBACK OnBeforeCommandLineProcessing(cef_app_t*,
                                                const cef_string_t* aType,
                                                cef_command_line_t* aCmd) {
  if (aType && aType->length) {
    Rel(aCmd);
    return;
  }
  if (!gSwitches) {
    gSwitches = [[NSMutableArray alloc] init];
  }
  // Device substitution only: the real CEF media permission callbacks run.
  // Deliberately never set use-fake-ui-for-media-stream.
  if (Preferences::GetBool("whimsy.chromium.testing.mockCaptureDevices", false)) {
    AppendSwitch(aCmd, @"use-fake-device-for-media-stream", @"device-count=2");
  }
  // W8: the mock keychain stores cookies under a fixed key, so only test
  // automation uses it; the real path shares Gecko's keychain item.
  if (whimsy::chromium_runtime::UseMockKeychain()) {
    AppendSwitch(aCmd, @"use-mock-keychain");
  }
  // Test windows often sit behind others or on a hidden space; Chromium
  // would mark such pages hidden and never produce a frame, so the harness
  // would read the host's fallback fill instead of the page. Real use keeps
  // Chromium's occlusion throttling.
  if (xpc::IsInAutomation()) {
    AppendSwitch(aCmd, @"disable-backgrounding-occluded-windows");
  }
  // Gate 11: every request the browser process makes.
  if (gNetLogPath) {
    AppendSwitch(aCmd, @"log-net-log", gNetLogPath);
    AppendSwitch(aCmd, @"net-log-capture-mode", @"Default");
  }
  // Gate 11 (W2): no Google or other background calls. These stay on even
  // with WHIMSY_CHROMIUM_NO_HARDENING; the prefs half is in
  // ApplyPrivacyPrefs. The browser features behind each host:
  //   www.google.com: SearchEnginePreconnect2, PreconnectToSearch
  //   clients2.google.com/time: NetworkTimeServiceQuerying
  //   www.gstatic.com (translate ranker): TranslateRankerQuery
  //   content-autofill.googleapis.com: AutofillServerCommunication
  // and --disable-background-networking catches the rest (captive portal
  // checks, variations, component and extension updates).
  //   www.gstatic.com (translate ranker, again): TranslateRankerEnforcement
  //     loads the same model as TranslateRankerQuery, so both must be off
  //   www.google.com (search warm-ups): Prewarm (/search/warmup.html in a
  //     hidden page), HttpDiskCachePrewarming (Google's page and its
  //     www.gstatic.com subresources into the cache),
  //     PrewarmServiceWorkerRegistrationForDSE, DeviceBoundSessionsDsePrewarmer
  //   www.google.com/async/folae (AI Mode eligibility, at every profile's
  //     start): AimEnabled, AimServerEligibilityEnabled,
  //     AimServerRequestOnStartupEnabled, AimServerRequestOnIdentityChangeEnabled
  // Chromium's default search engine is always Google for a user profile
  // (default_search_provider.enabled only counts as a policy), so each
  // feature that talks to the default search engine is turned off here, and
  // the prefs those features also read are seeded before each profile loads
  // (SeedPrivacyPrefs) as well as set once it has (ApplyPrivacyPrefs).
  NSString* googleOff =
      @"SearchEnginePreconnect2,PreconnectToSearch,NetworkTimeServiceQuerying,"
      @"TranslateRankerQuery,TranslateRankerEnforcement,"
      @"AutofillServerCommunication,Prewarm,HttpDiskCachePrewarming,"
      @"PrewarmServiceWorkerRegistrationForDSE,DeviceBoundSessionsDsePrewarmer,"
      @"AimEnabled,AimServerEligibilityEnabled,AimServerRequestOnStartupEnabled,"
      @"AimServerRequestOnIdentityChangeEnabled,"
      // A page brought back from the back/forward cache skips
      // OnBeforeBrowse, so a VPN space couldn't hold the step.
      @"BackForwardCache";
  AppendSwitch(aCmd, @"disable-background-networking");
  AppendSwitch(aCmd, @"disable-domain-reliability");
  AppendSwitch(aCmd, @"disable-component-update");
  if (getenv("WHIMSY_CHROMIUM_NO_HARDENING")) {
    AppendSwitch(aCmd, @"disable-features", googleOff);
  } else {
    // design.md §1, carried over from Orion.
    NSString* features =
        @"UserMediaElement,UserMediaElementLegacy,FedCm,WebUSB,Serial,WebHID,"
        @"WebBluetooth,Notifications,PushMessaging,Topics,"
        @"AttributionReporting,Fledge,AdInterestGroupAPI,SharedStorage,"
        @"PrivateStateTokens,FencedFrames,WebPayments,PaymentRequest";
    // One --disable-features: Chromium reads only the last one given.
    AppendSwitch(aCmd, @"disable-features",
                 [NSString stringWithFormat:@"%@,%@", features, googleOff]);
    AppendSwitch(aCmd, @"disable-blink-features", features);
    AppendSwitch(aCmd, @"origin-trial-public-key",
                 @"AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=");
    AppendSwitch(aCmd, @"disable-chrome-login-prompt");
  }
  Rel(aCmd);
}

cef_browser_process_handler_t* CEF_CALLBACK
GetBrowserProcessHandler(cef_app_t*) {
  return &gBrowserProcessHandler;
}

void CEF_CALLBACK OnScheduleMessagePumpWork(cef_browser_process_handler_t*,
                                            int64_t aDelayMs) {
  gScheduleCalls++;
  if (!NS_IsMainThread()) {
    gScheduleOffMain++;
  }
  if (aDelayMs <= 0) {
    gScheduleImmediate++;
  }
  ScheduleWork(aDelayMs);
}

// Gate 11 (W2): the per-profile prefs that keep Chromium from calling
// Google (the switches are in OnBeforeCommandLineProcessing). Set on the UI
// thread once the context is initialized, before any tab can use it. Each
// result lands in statsJson's privacyPrefs[<context>].
//   google.com (DNS probes) and gstatic.com (captive portal checks after a
//     certificate error): alternate_error_pages
//   translate: translate.enabled
//   content-autofill.googleapis.com: autofill.*
//   passwordsleakcheck-pa.googleapis.com: leak detection, credentials service
//   safebrowsing.googleapis.com: safebrowsing.*
//   www.google.com (search engine preconnects and search prefetch):
//     search.suggest_enabled, as the SearchSuggestEnabled policy sets it
//   www.google.com/async/folae (AI Mode eligibility):
//     omnibox.ai_mode_settings = 1, as the AIModeSettings policy sets it
// default_search_provider.enabled stays for a future Chromium that reads it
// outside policy; today the features in --disable-features do that job.
// The ints are the values the matching Chrome policies set. An optional
// pref that this Chromium doesn't register isn't reported (its features are
// also in --disable-features).
struct PrivacyPref {
  const char* name;
  bool isInt;
  int intValue;
  bool optional;
};
const PrivacyPref kPrivacyPrefs[] = {
    {"default_search_provider.enabled", false, 0, false},
    {"alternate_error_pages.enabled", false, 0, false},
    {"translate.enabled", false, 0, false},
    {"autofill.profile_enabled", false, 0, false},
    {"autofill.credit_card_enabled", false, 0, false},
    {"profile.password_manager_leak_detection", false, 0, false},
    {"credentials_enable_service", false, 0, false},
    {"safebrowsing.enabled", false, 0, false},
    {"safebrowsing.enhanced", false, 0, false},
    {"search.suggest_enabled", false, 0, false},
    {"omnibox.ai_mode_settings", true, 1, true},
};

// Writes kPrivacyPrefs into the profile's Preferences file before CEF loads
// the profile, so services that start with the profile (AI Mode eligibility,
// translate, captive portal checks) already see them; ApplyPrivacyPrefs
// can only set them once the profile is up. Keeps every other pref in the
// file.
void SeedPrivacyPrefs(NSString* aProfileDir) {
  if (![aProfileDir length]) {
    return;
  }
  NSFileManager* fm = [NSFileManager defaultManager];
  [fm createDirectoryAtPath:aProfileDir
      withIntermediateDirectories:YES
                       attributes:nil
                            error:nil];
  NSString* path = [aProfileDir stringByAppendingPathComponent:@"Preferences"];
  NSMutableDictionary* root = nil;
  if (NSData* data = [NSData dataWithContentsOfFile:path]) {
    id parsed = [NSJSONSerialization
        JSONObjectWithData:data
                   options:NSJSONReadingMutableContainers
                     error:nil];
    if (![parsed isKindOfClass:[NSMutableDictionary class]]) {
      // Not ours to rewrite: Chromium resets a broken file itself.
      return;
    }
    root = parsed;
  } else {
    root = [NSMutableDictionary dictionary];
  }
  for (const PrivacyPref& pref : kPrivacyPrefs) {
    NSArray* parts =
        [[NSString stringWithUTF8String:pref.name] componentsSeparatedByString:@"."];
    NSMutableDictionary* dict = root;
    for (NSUInteger i = 0; i + 1 < parts.count; i++) {
      id next = dict[parts[i]];
      if (![next isKindOfClass:[NSMutableDictionary class]]) {
        next = [NSMutableDictionary dictionary];
        dict[parts[i]] = next;
      }
      dict = next;
    }
    dict[parts.lastObject] =
        pref.isInt ? (id)@(pref.intValue) : (id)@(pref.intValue != 0);
  }
  NSData* out = [NSJSONSerialization dataWithJSONObject:root
                                                options:0
                                                  error:nil];
  if (out) {
    [out writeToFile:path atomically:YES];
  }
}

void ApplyPrivacyPrefs(cef_request_context_t* aCtx, NSString* aKey) {
  if (!aCtx || !gCef.value_create) {
    return;
  }
  cef_preference_manager_t* prefs = &aCtx->base;
  NSMutableDictionary* results = [NSMutableDictionary dictionary];
  for (const PrivacyPref& pref : kPrivacyPrefs) {
    const char* name = pref.name;
    NSString* nsName = [NSString stringWithUTF8String:name];
    CefStr cefName(nsName);
    if (!prefs->has_preference(prefs, cefName.get())) {
      if (!pref.optional) {
        results[nsName] = @"missing";
      }
      continue;
    }
    cef_value_t* value = gCef.value_create();
    if (!value) {
      results[nsName] = @"no value";
      continue;
    }
    if (pref.isInt) {
      value->set_int(value, pref.intValue);
    } else {
      value->set_bool(value, pref.intValue != 0);
    }
    cef_string_t error = {};
    // set_preference takes the value's reference.
    int ok = prefs->set_preference(prefs, cefName.get(), value, &error);
    results[nsName] =
        ok ? @"off"
           : [NSString stringWithFormat:@"failed: %@", FromCef(&error)];
    gCef.utf16_clear(&error);
    if (!ok) {
      NSLog(@"WhimsyChromium: couldn't turn off %@ for %@: %@", nsName, aKey,
            results[nsName]);
    }
  }
  if (gStats) {
    NSMutableDictionary* all = gStats[@"privacyPrefs"];
    if (![all isKindOfClass:[NSMutableDictionary class]]) {
      all = [NSMutableDictionary dictionary];
      gStats[@"privacyPrefs"] = all;
    }
    all[aKey ?: @""] = results;
  }
}

void CEF_CALLBACK OnContextInitialized(cef_browser_process_handler_t*) {
  gContextInitialized = true;
  if (gStats) {
    gStats[@"contextInitializedAtMs"] = @(NowMs());
  }
  // The global context (settings.cache_path) is a profile too.
  if (cef_request_context_t* global =
          gCef.get_global_context ? gCef.get_global_context() : nullptr) {
    ApplyPrivacyPrefs(global, @"global");
    RelContext(global);
  }
}

// Life span.
int CEF_CALLBACK OnBeforePopup(cef_life_span_handler_t*,
                               cef_browser_t* aBrowser, cef_frame_t* aFrame,
                               int, const cef_string_t* aUrl,
                               const cef_string_t*,
                               cef_window_open_disposition_t, int,
                               const cef_popup_features_t*, cef_window_info_t*,
                               cef_client_t**, cef_browser_settings_t*,
                               cef_dictionary_value_t**, int*) {
  TabEntry* entry = EntryForBrowser(aBrowser);
  if (entry) {
    NotifyListener(entry->mId, @"newwindow", FromCef(aUrl));
  }
  Rel(aFrame);
  Rel(aBrowser);
  return 1;  // Whimsy opens it as a tab.
}

void CEF_CALLBACK OnAfterCreated(cef_life_span_handler_t*,
                                 cef_browser_t* aBrowser) {
  gOpenBrowsers++;
  EntryForBrowser(aBrowser);
  int bid = aBrowser->get_identifier(aBrowser);
  if (!gLiveBrowsers.count(bid)) {
    gLiveBrowsers[bid] = aBrowser;  // keeps this call's reference
    return;
  }
  Rel(aBrowser);
}

// Returning 0 would make CEF send performClose: to Gecko's NSWindow (the
// browser's top-level parent). Whimsy tears the view down itself.
int CEF_CALLBACK DoClose(cef_life_span_handler_t*, cef_browser_t* aBrowser) {
  CountCall(@"DoClose");
  Rel(aBrowser);
  return 1;
}

// The canvas colour reads' DevTools observer, registered once per browser.
std::map<int, cef_registration_t*> gDevToolsObservers;  // one reference each

void ReleaseDevToolsObserver(int aBrowserId) {
  auto it = gDevToolsObservers.find(aBrowserId);
  if (it != gDevToolsObservers.end()) {
    Rel(it->second);
    gDevToolsObservers.erase(it);
  }
}

void CEF_CALLBACK OnBeforeClose(cef_life_span_handler_t*,
                                cef_browser_t* aBrowser) {
  gOpenBrowsers--;
  gClosedBrowsers++;
  ReleaseDevToolsObserver(aBrowser->get_identifier(aBrowser));
  auto it = gLiveBrowsers.find(aBrowser->get_identifier(aBrowser));
  if (it != gLiveBrowsers.end()) {
    Rel(it->second);
    gLiveBrowsers.erase(it);
  }
  Rel(aBrowser);
}

// W32 gaps: runs aCode in one frame (Whimsy's own scripts).
void RunScriptInFrame(cef_frame_t* aFrame, NSString* aCode) {
  if (!aFrame) {
    return;
  }
  CefStr code(aCode);
  CefStr url(@"about:whimsy-spike");
  aFrame->execute_java_script(aFrame, code.get(), url.get(), 1);
}

// W32 gaps: Whimsy's frame script in every frame the page has now (frames
// a script made without a load of their own get it here).
void RunFrameScriptInAllFrames(cef_browser_t* aBrowser) {
  if (!aBrowser || !gCef.list_alloc || !gCef.list_free) {
    return;
  }
  cef_string_list_t ids = gCef.list_alloc();
  if (!ids) {
    return;
  }
  aBrowser->get_frame_identifiers(aBrowser, ids);
  size_t count = gCef.list_size(ids);
  for (size_t i = 0; i < count; i++) {
    cef_string_t id = {};
    if (gCef.list_value(ids, i, &id)) {
      cef_frame_t* frame = aBrowser->get_frame_by_identifier(aBrowser, &id);
      RunScriptInFrame(frame, kFrameScript);
      Rel(frame);
      gCef.utf16_clear(&id);
    }
  }
  gCef.list_free(ids);
}

// W32 gaps: what the last right-click said about its frame, for stats().
NSDictionary* gLastContextFrame = nil;

// W32 gaps: the frameKey of the frame a right-click hit. The frame CEF
// passes to OnBeforeContextMenu isn't always that frame: right after a
// frame reloads it can be the main frame. The menu's params name the
// clicked document (frame_url, from the renderer that showed the menu), so
// a frame whose document doesn't match it is replaced by the one frame
// that does. When none or several match, CEF's frame stands.
NSString* ClickedFrameKey(cef_browser_t* aBrowser, cef_frame_t* aFrame,
                          NSString* aFrameURL) {
  NSString* given = (aFrame && aFrame->is_valid(aFrame))
                        ? FromUserFree(aFrame->get_identifier(aFrame))
                        : @"";
  NSString* givenURL = (aFrame && aFrame->is_valid(aFrame))
                           ? FromUserFree(aFrame->get_url(aFrame))
                           : @"";
  NSString* chosen = given;
  NSUInteger matches = 0;
  // Chromium names frame_url only for a subframe: none means the main
  // frame, which an empty key names (EvaluateIn).
  if (![aFrameURL length] && aFrame && aFrame->is_valid(aFrame) &&
      !aFrame->is_main(aFrame)) {
    chosen = @"";
  }
  if ([aFrameURL length] && ![givenURL isEqualToString:aFrameURL] &&
      aBrowser && gCef.list_alloc && gCef.list_free) {
    cef_string_list_t ids = gCef.list_alloc();
    if (ids) {
      aBrowser->get_frame_identifiers(aBrowser, ids);
      NSString* match = nil;
      size_t count = gCef.list_size(ids);
      for (size_t i = 0; i < count; i++) {
        cef_string_t id = {};
        if (!gCef.list_value(ids, i, &id)) {
          continue;
        }
        cef_frame_t* frame = aBrowser->get_frame_by_identifier(aBrowser, &id);
        if (frame && frame->is_valid(frame) &&
            [FromUserFree(frame->get_url(frame)) isEqualToString:aFrameURL]) {
          matches++;
          match = FromCef(&id);
        }
        Rel(frame);
        gCef.utf16_clear(&id);
      }
      gCef.list_free(ids);
      if (matches == 1) {
        chosen = match;
      }
    }
  }
  [gLastContextFrame release];
  gLastContextFrame = [@{
    @"given" : given,
    @"givenURL" : givenURL,
    @"frameURL" : aFrameURL ?: @"",
    @"matches" : @(matches),
    @"chosen" : chosen,
    @"t" : @(NowMs()),
  } retain];
  return chosen;
}

// W32 logins: a fresh random token.
std::string RandomToken() {
  uint8_t bytes[16];
  arc4random_buf(bytes, sizeof(bytes));
  char out[sizeof(bytes) * 2 + 1];
  for (size_t i = 0; i < sizeof(bytes); i++) {
    snprintf(out + i * 2, 3, "%02x", bytes[i]);
  }
  return std::string(out, sizeof(bytes) * 2);
}

NSString* JSStringLiteral(NSString* aStr);

// W32 logins: the origin of an http(s) address, as Firefox's logins name
// it ("" for anything else).
NSString* WebOriginOf(NSString* aUrl) {
  NSURL* url = aUrl.length ? [NSURL URLWithString:aUrl] : nil;
  NSString* scheme = [url.scheme lowercaseString];
  NSString* host = [url.host lowercaseString];
  if (!host.length ||
      !([scheme isEqualToString:@"http"] || [scheme isEqualToString:@"https"])) {
    return @"";
  }
  if ([host containsString:@":"]) {
    host = [NSString stringWithFormat:@"[%@]", host];
  }
  NSNumber* port = url.port;
  bool standard = !port || ([scheme isEqualToString:@"http"] &&
                            port.intValue == 80) ||
                  ([scheme isEqualToString:@"https"] && port.intValue == 443);
  return standard ? [NSString stringWithFormat:@"%@://%@", scheme, host]
                  : [NSString stringWithFormat:@"%@://%@:%@", scheme, host,
                                               port];
}

NSString* MainFrameOriginOf(cef_browser_t* aBrowser) {
  cef_frame_t* frame =
      aBrowser ? aBrowser->get_main_frame(aBrowser) : nullptr;
  if (!frame) {
    return @"";
  }
  NSString* origin = WebOriginOf(FromUserFree(frame->get_url(frame)));
  Rel(frame);
  return origin;
}

void RunLoginScript(TabEntry* aEntry, cef_frame_t* aFrame) {
  if (aEntry->mLoginPost.empty() || aEntry->mLoginAct.empty()) {
    return;
  }
  NSString* script = [[kLoginScript
      stringByReplacingOccurrencesOfString:@"__WHIMSY_POST__"
                                withString:JSStringLiteral(@(
                                               aEntry->mLoginPost.c_str()))]
      stringByReplacingOccurrencesOfString:@"__WHIMSY_ACT__"
                                withString:JSStringLiteral(@(
                                               aEntry->mLoginAct.c_str()))];
  script = [script stringByReplacingOccurrencesOfString:@"__WHIMSY_PREFIX__"
                                             withString:JSStringLiteral(
                                                            kLoginPrefix)];
  RunScriptInFrame(aFrame, script);
}

// W32 Chromium UI (N3): what Gecko last said of notifications for this
// tab's store and origin ("default" when it hasn't said).
NSString* NotifyPermissionFor(TabEntry* aEntry, NSString* aOrigin) {
  if (!aEntry || !aOrigin.length) {
    return @"default";
  }
  std::string key = std::string(aEntry->mStore ? aEntry->mStore.UTF8String : "") +
                    "|" + aOrigin.UTF8String;
  auto it = NotifyPermissions().find(key);
  return it == NotifyPermissions().end() ? @"default" : @(it->second.c_str());
}

void RunNotifyScript(TabEntry* aEntry, cef_frame_t* aFrame, NSString* aOrigin) {
  if (aEntry->mNotifyPost.empty() || aEntry->mNotifyAct.empty() ||
      !aOrigin.length) {
    return;
  }
  NSString* script = [[kNotifyScript
      stringByReplacingOccurrencesOfString:@"__WHIMSY_POST__"
                                withString:JSStringLiteral(@(
                                               aEntry->mNotifyPost.c_str()))]
      stringByReplacingOccurrencesOfString:@"__WHIMSY_ACT__"
                                withString:JSStringLiteral(@(
                                               aEntry->mNotifyAct.c_str()))];
  script = [[script stringByReplacingOccurrencesOfString:@"__WHIMSY_PREFIX__"
                                              withString:JSStringLiteral(
                                                             kNotifyPrefix)]
      stringByReplacingOccurrencesOfString:@"__WHIMSY_PERMISSION__"
                                withString:JSStringLiteral(NotifyPermissionFor(
                                               aEntry, aOrigin))];
  RunScriptInFrame(aFrame, script);
}

// Load.
// W32 gaps: each frame gets Whimsy's frame script as soon as its document
// commits (before most of the page's own scripts), and again when it has
// loaded. A new main-frame document plays nothing until its frames say so.
void CEF_CALLBACK OnLoadStart(cef_load_handler_t*, cef_browser_t* aBrowser,
                              cef_frame_t* aFrame, cef_transition_type_t) {
  TabEntry* entry = EntryForBrowser(aBrowser);
  if (entry && aFrame) {
    RunScriptInFrame(aFrame, kFrameScript);
    if (aFrame->is_main(aFrame)) {
      entry->mAudioFrames.clear();
      entry->mAudio = false;
      entry->mEpoch = RandomToken();
      entry->mLoginPost = RandomToken();
      entry->mLoginAct = RandomToken();
      RunLoginScript(entry, aFrame);
      entry->mNotifyPost = RandomToken();
      entry->mNotifyAct = RandomToken();
      RunNotifyScript(entry, aFrame, MainFrameOriginOf(aBrowser));
    }
  }
  Rel(aFrame);
  Rel(aBrowser);
}

cef_browser_host_t* HostOf(TabEntry* aEntry);

// Chromium's page canvas: the background layer of each shown
// RenderWidgetHostViewCocoa under the host. Chromium colours it with the
// page's root background, and it is what shows wherever the GPU process's
// remote layer has no content (before a frame, while resizing).
static void CollectPageCanvases(NSView* aView, NSMutableArray* aOut) {
  static Class cls = NSClassFromString(@"RenderWidgetHostViewCocoa");
  for (NSView* sub in aView.subviews) {
    if (sub.hidden) {
      continue;
    }
    if (cls && [sub isKindOfClass:cls]) {
      if (sub.layer) {
        [aOut addObject:sub.layer];
      }
      continue;
    }
    CollectPageCanvases(sub, aOut);
  }
}

// Chromium sets that layer's colour only when a GPU frame swaps, from the
// last frame metadata the renderer reported
// (RenderWidgetHostViewMac::AcceleratedWidgetCALayerParamsUpdated). The
// swap and the metadata reach the browser over separate channels, and the
// colour starts transparent. When a still page's last swap lands before its
// metadata, no later swap applies the page's colour: the canvas stays
// transparent and our white host shows through it, on dark pages too.
// Every tab asks for an opaque background, so a transparent canvas is
// always that lost race.
static bool PageCanvasIsStale(TabEntry* aEntry) {
  if (!aEntry || !aEntry->mHost || aEntry->mWindowless ||
      !aEntry->mVisible || aEntry->mHost.isHiddenOrHasHiddenAncestor) {
    return false;
  }
  NSMutableArray* canvases = [NSMutableArray array];
  CollectPageCanvases(aEntry->mHost, canvases);
  for (CALayer* layer in canvases) {
    CGColorRef color = layer.backgroundColor;
    if (!color || CGColorGetAlpha(color) < 0.999) {
      return true;
    }
  }
  return false;
}

// The page's root background as Chromium paints it: the root element's
// background colour, else the body's (CSS background propagation), laid
// over the tab's opaque base, which a dark colour scheme makes Chromium's
// dark canvas. Read-only; it answers [r, g, b].
static NSString* CanvasColourScript(cef_color_t aBase) {
  return [NSString
      stringWithFormat:
          @"(()=>{const d=document,r=d.documentElement;if(!r)return null;"
          @"const p=c=>{const m=/^rgba?\\(([^)]*)\\)$/.exec(c||'');if(!m)"
          @"return null;const v=m[1].split(/[\\s,\\/]+/).filter(Boolean)"
          @".map(parseFloat);return v.length<3?null:[v[0],v[1],v[2],"
          @"v.length>3?v[3]:1]};const rs=getComputedStyle(r);"
          @"let c=p(rs.backgroundColor);if((!c||!c[3])&&d.body&&"
          @"rs.backgroundImage==='none')c=p(getComputedStyle(d.body)"
          @".backgroundColor);const m=d.querySelector('meta[name=\"color-"
          @"scheme\"]');const s=(rs.colorScheme==='normal'&&m?m.content:"
          @"rs.colorScheme).toLowerCase();const dark=/\\bdark\\b/.test(s)&&"
          @"(!/\\blight\\b/.test(s)||matchMedia('(prefers-color-scheme: "
          @"dark)').matches);const b=dark?[18,18,18]:[%u,%u,%u];c=c||"
          @"[0,0,0,0];return b.map((x,i)=>Math.round(c[i]*c[3]+x*(1-c[3])))"
          @"})()",
          unsigned((aBase >> 16) & 0xff), unsigned((aBase >> 8) & 0xff),
          unsigned(aBase & 0xff)];
}

// Answers to the canvas colour reads, by browser and DevTools message id.
std::map<std::pair<int, int>, uint32_t> gCanvasReads;
int gNextCanvasRead = 1 << 30;

// evaluate()'s Runtime.evaluate calls, by browser and DevTools message id,
// to their gEvalPromises key. Runtime.evaluate runs the script as eval()
// would (statements, a completion value), as WebKit's evaluateJavaScript
// does, but a page's CSP or Trusted Types can't refuse it as they refuse
// the page's own eval().
std::map<std::pair<int, int>, uint32_t> gEvalReads;
int gNextEvalRead = 1 << 29;

static bool OnEvalRead(cef_browser_t* aBrowser, int aMessageId, int aSuccess,
                       const void* aResult, size_t aSize) {
  auto it = gEvalReads.find({aBrowser->get_identifier(aBrowser), aMessageId});
  if (it == gEvalReads.end()) {
    return false;
  }
  uint32_t key = it->second;
  gEvalReads.erase(it);
  NSData* data = aResult ? [NSData dataWithBytes:aResult length:aSize] : nil;
  id obj = data ? [NSJSONSerialization JSONObjectWithData:data
                                                  options:0
                                                    error:nil]
                : nil;
  NSDictionary* answer = [obj isKindOfClass:[NSDictionary class]] ? obj : @{};
  if (!aSuccess) {
    id message = answer[@"message"];
    SettleEval(key, true,
               [message isKindOfClass:[NSString class]] ? message
                                                        : @"Evaluation failed");
    return true;
  }
  NSDictionary* details = answer[@"exceptionDetails"];
  if ([details isKindOfClass:[NSDictionary class]]) {
    // String(x) of what was thrown: an Error's first description line.
    NSDictionary* thrown = details[@"exception"];
    id text = [thrown isKindOfClass:[NSDictionary class]]
                  ? (thrown[@"description"] ?: thrown[@"value"])
                  : nil;
    if ([text isKindOfClass:[NSString class]]) {
      text = [[(NSString*)text componentsSeparatedByString:@"\n"] firstObject];
    } else if (text) {
      text = [NSString stringWithFormat:@"%@", text];
    } else {
      text = details[@"text"];
    }
    SettleEval(key, true, [text isKindOfClass:[NSString class]] ? text : @"");
    return true;
  }
  // As the console path: a string as is, undefined or null as "", anything
  // else as JSON.
  NSDictionary* result = answer[@"result"];
  id value = [result isKindOfClass:[NSDictionary class]] ? result[@"value"] : nil;
  NSString* text = @"";
  if ([value isKindOfClass:[NSString class]]) {
    text = value;
  } else if (value && value != [NSNull null]) {
    NSData* json = [NSJSONSerialization
        dataWithJSONObject:value
                   options:NSJSONWritingFragmentsAllowed
                     error:nil];
    text = json ? [[NSString alloc] initWithData:json
                                        encoding:NSUTF8StringEncoding]
                : @"null";
  } else if ([result isKindOfClass:[NSDictionary class]] &&
             result[@"unserializableValue"]) {
    text = @"null";  // JSON.stringify(NaN)
  }
  SettleEval(key, false, text);
  return true;
}

static void CEF_CALLBACK OnCanvasRead(cef_dev_tools_message_observer_t*,
                                      cef_browser_t* aBrowser, int aMessageId,
                                      int aSuccess, const void* aResult,
                                      size_t aSize) {
  if (OnEvalRead(aBrowser, aMessageId, aSuccess, aResult, aSize)) {
    return;
  }
  auto it =
      gCanvasReads.find({aBrowser->get_identifier(aBrowser), aMessageId});
  if (it == gCanvasReads.end()) {
    return;
  }
  uint32_t tabId = it->second;
  gCanvasReads.erase(it);
  TabEntry* entry = FindEntry(tabId);
  if (!aSuccess || !aResult || !PageCanvasIsStale(entry)) {
    return;
  }
  NSData* data = [NSData dataWithBytes:aResult length:aSize];
  id obj = [NSJSONSerialization JSONObjectWithData:data options:0 error:nil];
  id value = [obj isKindOfClass:[NSDictionary class]]
                 ? ((NSDictionary*)obj)[@"result"]
                 : nil;
  value = [value isKindOfClass:[NSDictionary class]]
              ? ((NSDictionary*)value)[@"value"]
              : nil;
  if (![value isKindOfClass:[NSArray class]] || [value count] != 3) {
    return;
  }
  CGFloat rgb[3];
  for (NSUInteger i = 0; i < 3; i++) {
    id n = ((NSArray*)value)[i];
    if (![n isKindOfClass:[NSNumber class]]) {
      return;
    }
    rgb[i] = std::clamp([n doubleValue], 0.0, 255.0) / 255.0;
  }
  CGColorRef colour = CGColorCreateSRGB(rgb[0], rgb[1], rgb[2], 1.0);
  NSMutableArray* canvases = [NSMutableArray array];
  CollectPageCanvases(entry->mHost, canvases);
  [CATransaction begin];
  [CATransaction setDisableActions:YES];
  for (CALayer* layer in canvases) {
    CGColorRef current = layer.backgroundColor;
    if (!current || CGColorGetAlpha(current) < 0.999) {
      layer.backgroundColor = colour;
    }
  }
  [CATransaction commit];
  CGColorRelease(colour);
}

static cef_dev_tools_message_observer_t* CanvasReadObserver() {
  static cef_dev_tools_message_observer_t observer;
  if (!observer.base.size) {
    observer.base.size = sizeof(observer);
    observer.base.add_ref = NoopAddRef;
    observer.base.release = NoopRelease;
    observer.base.has_one_ref = NoopHasOne;
    observer.base.has_at_least_one_ref = NoopHasAtLeastOne;
    observer.on_dev_tools_method_result = OnCanvasRead;
  }
  return &observer;
}

// The DevTools observer (canvas reads and evaluate()), once per browser.
static void WatchDevTools(cef_browser_host_t* aHost, int aBrowserId) {
  if (!gDevToolsObservers.count(aBrowserId)) {
    gDevToolsObservers[aBrowserId] =
        aHost->add_dev_tools_message_observer(aHost, CanvasReadObserver());
  }
}

// evaluate() in the main frame through Runtime.evaluate (see gEvalReads).
static bool EvaluateThroughDevTools(TabEntry* aEntry, uint32_t aKey,
                                    const nsAString& aScript) {
  cef_browser_host_t* host = HostOf(aEntry);
  if (!host) {
    return false;
  }
  WatchDevTools(host, aEntry->mBrowserId);
  int messageId = gNextEvalRead++;
  NSDictionary* message = @{
    @"id" : @(messageId),
    @"method" : @"Runtime.evaluate",
    @"params" : @{
      @"expression" : nsCocoaUtils::ToNSString(aScript),
      @"returnByValue" : @YES,
      @"awaitPromise" : @YES,
    },
  };
  NSData* json = [NSJSONSerialization dataWithJSONObject:message
                                                 options:0
                                                   error:nil];
  // Recorded first: the answer can arrive before send returns.
  gEvalReads[{aEntry->mBrowserId, messageId}] = aKey;
  bool sent = json && host->send_dev_tools_message(host, json.bytes, json.length);
  if (!sent) {
    gEvalReads.erase({aEntry->mBrowserId, messageId});
  }
  Rel(host);
  return sent;
}

// The canvas is still transparent after the page's frames have landed.
// Chromium applies the right colour at its next swap, which a still page
// never makes, so: ask it for one more frame (the forced redraw behind a
// surface screenshot, which the page can't see), and meanwhile colour the
// canvas from the page's root background, which that swap then confirms.
static void RecolourStaleCanvas(TabEntry* aEntry) {
  cef_browser_host_t* host = HostOf(aEntry);
  if (!host) {
    return;
  }
  int browserId = aEntry->mBrowserId;
  WatchDevTools(host, browserId);
  CefStr screenshot(@"Page.captureScreenshot");
  host->execute_dev_tools_method(host, 0, screenshot.get(), nullptr);
  int messageId = gNextCanvasRead++;
  NSDictionary* message = @{
    @"id" : @(messageId),
    @"method" : @"Runtime.evaluate",
    @"params" : @{
      @"expression" : CanvasColourScript(aEntry->mBackgroundColor),
      @"returnByValue" : @YES,
      @"silent" : @YES,
    },
  };
  NSData* json = [NSJSONSerialization dataWithJSONObject:message
                                                 options:0
                                                   error:nil];
  if (json && host->send_dev_tools_message(host, json.bytes, json.length)) {
    gCanvasReads[{browserId, messageId}] = aEntry->mId;
  }
  Rel(host);
}

// After a load, check the canvas again once its last frames have landed.
static void ScheduleCanvasCheck(uint32_t aId) {
  TabEntry* entry = FindEntry(aId);
  if (!entry) {
    return;
  }
  // Only the latest load's checks run; a load reports its end more than once.
  uint32_t generation = ++entry->mCanvasChecks;
  for (uint32_t delayMs : {150u, 600u, 1500u, 4000u}) {
    NS_DelayedDispatchToCurrentThread(
        NS_NewRunnableFunction(
            "WhimsyChromium::CanvasCheck",
            [aId, generation] {
              TabEntry* entry = FindEntry(aId);
              if (!entry || entry->mCanvasChecks != generation ||
                  entry->mLoading || !PageCanvasIsStale(entry)) {
                return;
              }
              RecolourStaleCanvas(entry);
            }),
        delayMs);
  }
}

void CEF_CALLBACK OnLoadEnd(cef_load_handler_t*, cef_browser_t* aBrowser,
                            cef_frame_t* aFrame, int) {
  TabEntry* entry = EntryForBrowser(aBrowser);
  if (entry && aFrame) {
    RunScriptInFrame(aFrame, kFrameScript);
    if (aFrame->is_main(aFrame)) {
      ScheduleCanvasCheck(entry->mId);
      RunLoginScript(entry, aFrame);
      RunNotifyScript(entry, aFrame, MainFrameOriginOf(aBrowser));
    }
  }
  Rel(aFrame);
  Rel(aBrowser);
}

void CEF_CALLBACK OnLoadingStateChange(cef_load_handler_t*,
                                       cef_browser_t* aBrowser, int aLoading,
                                       int aBack, int aForward) {
  TabEntry* entry = EntryForBrowser(aBrowser);
  if (entry) {
    entry->mLoading = aLoading;
    if (!aLoading) {
      RunFrameScriptInAllFrames(aBrowser);
      ScheduleCanvasCheck(entry->mId);
    }
    entry->mCanGoBack = aBack;
    entry->mCanGoForward = aForward;
    NotifyListener(entry->mId, @"history",
                   ToJSON(@{@"canGoBack" : @(aBack != 0),
                            @"canGoForward" : @(aForward != 0)}));
    NotifyListener(entry->mId, @"loading", aLoading ? @"true" : @"false");
  }
  Rel(aBrowser);
}

void CEF_CALLBACK OnLoadError(cef_load_handler_t*, cef_browser_t* aBrowser,
                              cef_frame_t* aFrame, cef_errorcode_t aCode,
                              const cef_string_t* aText,
                              const cef_string_t* aUrl) {
  CountCall(@"OnLoadError");
  TabEntry* entry = EntryForBrowser(aBrowser);
  bool main = aFrame && aFrame->is_main(aFrame);
  if (entry && main && aCode != ERR_ABORTED) {
    NotifyListener(entry->mId, @"neterror", ToJSON(@{
                     @"domain" : @"net",
                     @"code" : @(int(aCode)),
                     @"text" : FromCef(aText),
                     @"url" : FromCef(aUrl),
                   }));
  }
  Rel(aFrame);
  Rel(aBrowser);
}

// Display.
void CEF_CALLBACK OnAddressChange(cef_display_handler_t*,
                                  cef_browser_t* aBrowser, cef_frame_t* aFrame,
                                  const cef_string_t* aUrl) {
  TabEntry* entry = EntryForBrowser(aBrowser);
  if (entry && aFrame && aFrame->is_main(aFrame)) {
    NotifyListener(entry->mId, @"location", FromCef(aUrl));
  }
  Rel(aFrame);
  Rel(aBrowser);
}

void CEF_CALLBACK OnTitleChange(cef_display_handler_t*,
                                cef_browser_t* aBrowser,
                                const cef_string_t* aTitle) {
  TabEntry* entry = EntryForBrowser(aBrowser);
  if (entry) {
    NotifyListener(entry->mId, @"title", FromCef(aTitle));
  }
  Rel(aBrowser);
}

void CEF_CALLBACK OnFaviconChange(cef_display_handler_t*,
                                  cef_browser_t* aBrowser,
                                  cef_string_list_t aUrls) {
  TabEntry* entry = EntryForBrowser(aBrowser);
  if (entry && aUrls && gCef.list_size(aUrls) > 0) {
    cef_string_t first = {};
    if (gCef.list_value(aUrls, 0, &first)) {
      NotifyListener(entry->mId, @"favicon", FromCef(&first));
      gCef.utf16_clear(&first);
    }
  }
  Rel(aBrowser);
}

void SpinNested(uint32_t aMs);

int CEF_CALLBACK OnConsoleMessage(cef_display_handler_t*,
                                  cef_browser_t* aBrowser, cef_log_severity_t,
                                  const cef_string_t* aMessage,
                                  const cef_string_t*, int) {
  NSString* msg = FromCef(aMessage);
  if ([msg hasPrefix:kAudioPrefix]) {
    // "<document key>:1" or ":0".
    NSString* rest = [msg substringFromIndex:[kAudioPrefix length]];
    NSRange colon = [rest rangeOfString:@":" options:NSBackwardsSearch];
    TabEntry* entry = EntryForBrowser(aBrowser);
    if (entry && colon.location != NSNotFound && colon.location > 0) {
      std::string key(
          [[rest substringToIndex:colon.location] UTF8String] ?: "");
      if ([[rest substringFromIndex:colon.location + 1] isEqualToString:@"1"]) {
        entry->mAudioFrames.insert(key);
      } else {
        entry->mAudioFrames.erase(key);
      }
      entry->mAudio = !entry->mAudioFrames.empty();
    }
    Rel(aBrowser);
    return 1;
  }
  if ([msg hasPrefix:kMediaPrefix]) {
    // Once per frame document; Gecko shows its toast once per page.
    NSString* kind = [msg substringFromIndex:[kMediaPrefix length]];
    TabEntry* entry = EntryForBrowser(aBrowser);
    if (entry && ([kind isEqualToString:@"video"] ||
                  [kind isEqualToString:@"audio"])) {
      NotifyListener(entry->mId, @"mediaerror",
                     ToJSON(@{@"kind" : kind,
                              @"e" : @(entry->mEpoch.c_str())}));
    }
    Rel(aBrowser);
    return 1;
  }
  if ([msg hasPrefix:kNotifyPrefix]) {
    // "<mNotifyPost>:<json>", from the main frame's Notification shim.
    NSString* rest = [msg substringFromIndex:[kNotifyPrefix length]];
    NSRange colon = [rest rangeOfString:@":"];
    TabEntry* entry = EntryForBrowser(aBrowser);
    NSString* origin = entry ? MainFrameOriginOf(aBrowser) : @"";
    if (entry && colon.location != NSNotFound && !entry->mNotifyPost.empty() &&
        [[rest substringToIndex:colon.location]
            isEqualToString:@(entry->mNotifyPost.c_str())] &&
        origin.length) {
      NSData* data = [[rest substringFromIndex:colon.location + 1]
          dataUsingEncoding:NSUTF8StringEncoding];
      id obj = data ? [NSJSONSerialization JSONObjectWithData:data
                                                      options:0
                                                        error:nil]
                    : nil;
      if ([obj isKindOfClass:[NSDictionary class]] &&
          [((NSDictionary*)obj)[@"k"] isKindOfClass:[NSString class]]) {
        NSMutableDictionary* payload = [[obj mutableCopy] autorelease];
        payload[@"e"] = @(entry->mEpoch.c_str());
        payload[@"origin"] = origin;
        NotifyListener(entry->mId, @"notification", ToJSON(payload));
      }
    }
    Rel(aBrowser);
    return 1;
  }
  if ([msg hasPrefix:kLoginPrefix]) {
    // "<mLoginPost>:<json>", from the main frame's login script only.
    NSString* rest = [msg substringFromIndex:[kLoginPrefix length]];
    NSRange colon = [rest rangeOfString:@":"];
    TabEntry* entry = EntryForBrowser(aBrowser);
    NSString* origin = entry ? MainFrameOriginOf(aBrowser) : @"";
    if (entry && colon.location != NSNotFound && !entry->mLoginPost.empty() &&
        [[rest substringToIndex:colon.location]
            isEqualToString:@(entry->mLoginPost.c_str())] &&
        origin.length) {
      NSData* data = [[rest substringFromIndex:colon.location + 1]
          dataUsingEncoding:NSUTF8StringEncoding];
      id obj = data ? [NSJSONSerialization JSONObjectWithData:data
                                                      options:0
                                                        error:nil]
                    : nil;
      if ([obj isKindOfClass:[NSDictionary class]] &&
          [((NSDictionary*)obj)[@"k"] isKindOfClass:[NSString class]]) {
        NSMutableDictionary* payload = [[obj mutableCopy] autorelease];
        [payload removeObjectForKey:@"t"];
        payload[@"e"] = @(entry->mEpoch.c_str());
        payload[@"origin"] = origin;
        NotifyListener(entry->mId, @"login", ToJSON(payload));
      }
    }
    Rel(aBrowser);
    return 1;
  }
  Rel(aBrowser);
  if ([msg hasPrefix:kEvalPrefix]) {
    NSString* rest = [msg substringFromIndex:[kEvalPrefix length]];
    NSRange colon = [rest rangeOfString:@":"];
    if (colon.location != NSNotFound) {
      uint32_t key = uint32_t([[rest substringToIndex:colon.location]
          longLongValue]);
      NSString* json = [rest substringFromIndex:colon.location + 1];
      if (gEvalPromises.count(key)) {
        NSDictionary* parsed = nil;
        NSData* data = [json dataUsingEncoding:NSUTF8StringEncoding];
        id obj = data ? [NSJSONSerialization JSONObjectWithData:data
                                                        options:0
                                                          error:nil]
                      : nil;
        if ([obj isKindOfClass:[NSDictionary class]]) {
          parsed = obj;
        }
        bool failed = [parsed[@"e"] isKindOfClass:[NSString class]];
        id r = failed ? parsed[@"e"] : parsed[@"r"];
        SettleEval(key, failed, [r isKindOfClass:[NSString class]] ? r : nil);
      }
    }
    return 1;
  }
  if ([msg isEqualToString:@"whimsy-spike-nest"] && gNestMs) {
    uint32_t ms = gNestMs;
    gNestMs = 0;
    SpinNested(ms);
    return 1;
  }
  return 0;
}

// Request handler.

// W32 Chromium UI (V1): a main-frame navigation in a tab the VPN covers
// (mNavGate) waits for Gecko's answer. A form submission waits in the
// network stack (PendingPost, OnBeforePostLoad), since only there does
// CEF hand over its body. Any other is cancelled here and taken again
// once the answer is to continue: a GET by URL (from Gecko), and a step
// back or forward with GoBack or GoForward. Redirects belong to a
// navigation that already went through.

std::string UTF8Of(NSString* aStr) {
  return std::string((aStr ?: @"").UTF8String ?: "");
}

NSString* OriginKey(NSString* aURL) {
  NSURL* url = [NSURL URLWithString:aURL ?: @""];
  if (!url.scheme || !url.host) {
    return nil;
  }
  return [NSString stringWithFormat:@"%@://%@:%@", url.scheme.lowercaseString,
                                    url.host.lowercaseString,
                                    url.port ?: @-1];
}

struct NavEntries {
  std::vector<std::string> mURLs;
  int mCurrent = -1;
};
// The entries HistoryStep is collecting (the visitor runs before
// get_navigation_entries returns).
NavEntries* gVisiting = nullptr;

int CEF_CALLBACK VisitNavEntry(cef_navigation_entry_visitor_t*,
                               cef_navigation_entry_t* aEntry, int aCurrent,
                               int aIndex, int aTotal) {
  NavEntries* self = gVisiting;
  if (!self) {
    Rel(aEntry);
    return 0;
  }
  if (aIndex >= 0 && aTotal > 0 && self->mURLs.size() < size_t(aTotal)) {
    self->mURLs.resize(aTotal);
  }
  if (aEntry && aIndex >= 0 && size_t(aIndex) < self->mURLs.size()) {
    self->mURLs[aIndex] = UTF8Of(FromUserFree(aEntry->get_url(aEntry)));
  }
  if (aCurrent) {
    self->mCurrent = aIndex;
  }
  Rel(aEntry);
  return 1;
}

// A step back or forward: which one, from the entries next to the one the
// page is on. Empty when it can't be told (a jump of more than one, or the
// same URL on both sides).
std::string HistoryStep(cef_browser_t* aBrowser, NSString* aURL) {
  cef_browser_host_t* host = aBrowser->get_host(aBrowser);
  if (!host) {
    return "";
  }
  static cef_navigation_entry_visitor_t sVisitor;
  static bool sReady = false;
  if (!sReady) {
    InitStatic(sVisitor);
    sVisitor.visit = VisitNavEntry;
    sReady = true;
  }
  NavEntries entries;
  gVisiting = &entries;
  // Runs the visitor before it returns: this is CEF's UI thread.
  host->get_navigation_entries(host, &sVisitor, 0);
  gVisiting = nullptr;
  Rel(host);
  const int cur = entries.mCurrent;
  const int count = int(entries.mURLs.size());
  if (cur < 0 || cur >= count) {
    return "";
  }
  const std::string url = UTF8Of(aURL);
  bool back = false;
  bool forward = false;
  if (entries.mURLs[cur] == url) {
    // Chromium counts a step's pending entry as the current one, so this
    // is where the step goes: the page's own entry sits next to it.
    cef_frame_t* frame = aBrowser->get_main_frame(aBrowser);
    const std::string committed =
        frame ? UTF8Of(FromUserFree(frame->get_url(frame))) : "";
    Rel(frame);
    back = cur + 1 < count && entries.mURLs[cur + 1] == committed;
    forward = cur > 0 && entries.mURLs[cur - 1] == committed;
  } else {
    back = cur > 0 && entries.mURLs[cur - 1] == url;
    forward = cur + 1 < count && entries.mURLs[cur + 1] == url;
  }
  if (back == forward) {
    return "";
  }
  return back ? "back" : "forward";
}

// The request's body when it's all bytes and at most 4 MB (a file upload
// isn't copied: Firefox couldn't send the same files).
bool CopyPostBody(cef_request_t* aRequest, std::vector<uint8_t>& aOut) {
  const size_t kMaxBody = 4 * 1024 * 1024;
  cef_post_data_t* post = aRequest->get_post_data(aRequest);
  if (!post) {
    return true;
  }
  bool ok = !post->has_excluded_elements(post);
  size_t count = ok ? post->get_element_count(post) : 0;
  std::vector<cef_post_data_element_t*> elements(count, nullptr);
  if (count) {
    post->get_elements(post, &count, elements.data());
  }
  for (size_t i = 0; i < count; i++) {
    cef_post_data_element_t* el = elements[i];
    if (ok && el) {
      cef_postdataelement_type_t type = el->get_type(el);
      if (type == PDE_TYPE_BYTES) {
        size_t n = el->get_bytes_count(el);
        if (aOut.size() + n > kMaxBody) {
          ok = false;
        } else if (n) {
          size_t at = aOut.size();
          aOut.resize(at + n);
          el->get_bytes(el, n, aOut.data() + at);
        }
      } else if (type != PDE_TYPE_EMPTY) {
        ok = false;
      }
    }
    Rel(el);
  }
  Rel(post);
  return ok;
}

int CEF_CALLBACK OnBeforeBrowse(cef_request_handler_t*,
                                cef_browser_t* aBrowser, cef_frame_t* aFrame,
                                cef_request_t* aRequest, int aUserGesture,
                                int aIsRedirect) {
  int cancel = 0;
  TabEntry* entry = EntryForBrowser(aBrowser);
  if (entry && aFrame && aRequest && !aIsRedirect && aFrame->is_main(aFrame)) {
    if (entry->mNavBypass) {
      entry->mNavBypass = false;
    } else if (entry->mNavGate) {
      NSString* url = FromUserFree(aRequest->get_url(aRequest));
      NSString* scheme = [[NSURL URLWithString:url] scheme].lowercaseString;
      if ([@[ @"http", @"https" ] containsObject:scheme ?: @""]) {
        NSString* method =
            FromUserFree(aRequest->get_method(aRequest)).uppercaseString;
        const int transition = int(aRequest->get_transition_type(aRequest));
        HeldNav held;
        bool post = false;
        if (transition & TT_FORWARD_BACK_FLAG) {
          held.mKind = HistoryStep(aBrowser, url);
          held.mURL = UTF8Of(url);
        } else if (method.length && ![method isEqualToString:@"GET"]) {
          // Held in the network stack, with its body (OnBeforePostLoad).
          post = true;
          std::lock_guard<std::mutex> lock(gPostLock);
          gPendingPosts[aBrowser->get_identifier(aBrowser)] = {
              entry->mId, UTF8Of(url), aUserGesture != 0};
        } else {
          held.mKind = "load";
        }
        // A step whose direction can't be told is still stopped and asked
        // about: "stay" leaves the page where it is.
        if (!post && held.mKind.empty()) {
          held.mKind = "stay";
        }
        if (!post) {
          cancel = 1;
          NSMutableDictionary* detail = [NSMutableDictionary
              dictionaryWithDictionary:@{
                @"url" : url,
                @"kind" : @(held.mKind.c_str()),
                @"gesture" : @(aUserGesture != 0)
              }];
          if (held.mKind == "load" || held.mKind == "stay") {
            HeldNavs().erase(entry->mId);
          } else {
            held.mToken = gNextHeldToken++;
            detail[@"token"] = @(held.mToken);
            HeldNavs()[entry->mId] = std::move(held);
          }
          NotifyListener(entry->mId, @"vpnnavigate", ToJSON(detail));
        }
      }
    }
  }
  Rel(aRequest);
  Rel(aFrame);
  Rel(aBrowser);
  return cancel;
}

// W32 Chromium UI (V1): the form submission OnBeforeBrowse let through,
// on CEF's IO thread. It waits here (RV_CONTINUE_ASYNC) while Gecko asks;
// its body goes to Gecko in case the answer is Firefox.
cef_return_value_t CEF_CALLBACK OnBeforePostLoad(
    cef_resource_request_handler_t*, cef_browser_t* aBrowser,
    cef_frame_t* aFrame, cef_request_t* aRequest, cef_callback_t* aCallback) {
  cef_return_value_t result = RV_CONTINUE;
  @autoreleasepool {
    std::string url = aRequest ? UTF8Of(FromUserFree(aRequest->get_url(aRequest)))
                               : std::string();
    PendingPost pending;
    if (aBrowser && aCallback) {
      std::lock_guard<std::mutex> lock(gPostLock);
      auto it = gPendingPosts.find(aBrowser->get_identifier(aBrowser));
      if (it != gPendingPosts.end() && it->second.mURL == url) {
        pending = it->second;
        gPendingPosts.erase(it);
      }
    }
    if (pending.mTabId) {
      std::vector<uint8_t> body;
      const bool copied = CopyPostBody(aRequest, body);
      CefStr name(@"Content-Type");
      std::string contentType = UTF8Of(
          FromUserFree(aRequest->get_header_by_name(aRequest, name.get())));
      std::string method =
          UTF8Of(FromUserFree(aRequest->get_method(aRequest)));
      const uint32_t token = gNextHeldToken++;
      {
        // The callback's reference is the held post's.
        std::lock_guard<std::mutex> lock(gPostLock);
        gHeldPosts[token] = {pending.mTabId, aCallback};
      }
      aCallback = nullptr;
      result = RV_CONTINUE_ASYNC;
      NS_DispatchToMainThread(NS_NewRunnableFunction(
          "WhimsyChromium::HeldPost",
          [id = pending.mTabId, gesture = pending.mGesture, token, url, method,
           contentType, copied, body = std::move(body)] {
            if (!FindEntry(id)) {
              CancelHeldPosts(id, token);
              return;
            }
            NSMutableDictionary* detail =
                [NSMutableDictionary dictionaryWithDictionary:@{
                  @"url" : @(url.c_str()),
                  @"kind" : @"post",
                  @"token" : @(token),
                  @"method" : @(method.c_str()),
                  @"gesture" : @(gesture),
                }];
            // Firefox sends the same body if the answer is Firefox; one it
            // can't (files, or too big) opens the form's page instead.
            if (copied) {
              NSData* data = [NSData dataWithBytes:body.data()
                                            length:body.size()];
              detail[@"body"] = [data base64EncodedStringWithOptions:0];
              if (!contentType.empty()) {
                detail[@"contentType"] = @(contentType.c_str());
              }
            }
            NotifyListener(id, @"vpnnavigate", ToJSON(detail));
          }));
    }
  }
  Rel(aCallback);
  Rel(aRequest);
  Rel(aFrame);
  Rel(aBrowser);
  return result;
}

cef_resource_request_handler_t gPostHandler;

// On CEF's IO thread: only the main-frame request of a form submission
// OnBeforeBrowse let through gets a handler; everything else loads as it
// would without one.
cef_resource_request_handler_t* CEF_CALLBACK GetResourceRequestHandler(
    cef_request_handler_t*, cef_browser_t* aBrowser, cef_frame_t* aFrame,
    cef_request_t* aRequest, int aIsNavigation, int, const cef_string_t*,
    int*) {
  bool held = false;
  if (aIsNavigation && aBrowser && aRequest &&
      aRequest->get_resource_type(aRequest) == RT_MAIN_FRAME) {
    @autoreleasepool {
      std::string url = UTF8Of(FromUserFree(aRequest->get_url(aRequest)));
      std::lock_guard<std::mutex> lock(gPostLock);
      auto it = gPendingPosts.find(aBrowser->get_identifier(aBrowser));
      held = it != gPendingPosts.end() && it->second.mURL == url;
    }
  }
  Rel(aRequest);
  Rel(aFrame);
  Rel(aBrowser);
  return held ? &gPostHandler : nullptr;
}

int CEF_CALLBACK GetAuthCredentials(cef_request_handler_t*,
                                    cef_browser_t* aBrowser,
                                    const cef_string_t* aOrigin, int aProxy,
                                    const cef_string_t* aHost, int aPort,
                                    const cef_string_t* aRealm,
                                    const cef_string_t* aScheme,
                                    cef_auth_callback_t* aCallback) {
  CountCall(@"GetAuthCredentials");
  TabEntry* entry = EntryForBrowser(aBrowser);
  Rel(aBrowser);
  if (!entry) {
    Rel(aCallback);
    return 0;
  }
  NSString* origin = FromCef(aOrigin);
  if (![origin hasSuffix:@"/"]) {
    origin = [origin stringByAppendingString:@"/"];
  }
  uint32_t req = AddPending(PendingKind::Auth, entry->mId, aCallback);
  NotifyListener(entry->mId, @"auth", ToJSON(@{
                   @"req" : @(req),
                   @"url" : origin,
                   @"host" : FromCef(aHost),
                   @"port" : @(aPort),
                   @"realm" : FromCef(aRealm),
                   @"scheme" : FromCef(aScheme),
                   @"proxy" : @(aProxy != 0),
                   @"failed" : @NO,
                   @"username" : @"",
                 }));
  return 1;
}

int CEF_CALLBACK OnCertificateError(cef_request_handler_t*,
                                    cef_browser_t* aBrowser,
                                    cef_errorcode_t aError,
                                    const cef_string_t* aUrl,
                                    cef_sslinfo_t* aInfo,
                                    cef_callback_t* aCallback) {
  CountCall(@"OnCertificateError");
  TabEntry* entry = EntryForBrowser(aBrowser);
  Rel(aBrowser);
  Rel(aInfo);
  if (!entry) {
    Rel(aCallback);
    return 0;
  }
  uint32_t req = AddPending(PendingKind::Cert, entry->mId, aCallback);
  NotifyListener(entry->mId, @"spike-cert",
                 ToJSON(@{@"req" : @(req),
                          @"code" : @(int(aError)),
                          @"url" : FromCef(aUrl)}));
  return 1;
}

void CEF_CALLBACK OnRenderProcessTerminated(cef_request_handler_t*,
                                            cef_browser_t* aBrowser,
                                            cef_termination_status_t,
                                            int, const cef_string_t*) {
  TabEntry* entry = EntryForBrowser(aBrowser);
  if (entry) {
    entry->mAudio = false;
    entry->mAudioFrames.clear();
    entry->mRendererPid = 0;
    entry->mRendererChildId = 0;
    entry->mCapture = false;
    NotifyListener(entry->mId, @"loading", @"false");
    NotifyListener(entry->mId, @"crashed", @"");
  }
  Rel(aBrowser);
}

// W32 parity: the camera or microphone in use (Gecko's tab unloader keeps a
// tab that captures).
void CEF_CALLBACK OnMediaAccessChange(cef_display_handler_t*,
                                      cef_browser_t* aBrowser, int aVideo,
                                      int aAudio) {
  if (TabEntry* entry = EntryForBrowser(aBrowser)) {
    entry->mCapture = aVideo || aAudio;
  }
  Rel(aBrowser);
}

// W32 parity: Gecko's own context menu (nsContextMenu) replaces Chromium's.
// The cleared model cancels Chromium's menu; what was right-clicked goes to
// WhimsyEngineContextMenu as a "contextmenu" event, in the view's points.
void CEF_CALLBACK OnBeforeContextMenu(cef_context_menu_handler_t*,
                                      cef_browser_t* aBrowser,
                                      cef_frame_t* aFrame,
                                      cef_context_menu_params_t* aParams,
                                      cef_menu_model_t* aModel) {
  CountCall(@"OnBeforeContextMenu");
  if (aModel) {
    aModel->clear(aModel);
  }
  TabEntry* entry = EntryForBrowser(aBrowser);
  if (entry && aParams) {
    cef_context_menu_params_t* p = aParams;
    int types = int(p->get_type_flags(p));
    int media = int(p->get_media_state_flags(p));
    int edit = int(p->get_edit_state_flags(p));
    NSString* mediaType = @"";
    switch (p->get_media_type(p)) {
      case CM_MEDIATYPE_IMAGE:
        mediaType = @"image";
        break;
      case CM_MEDIATYPE_VIDEO:
        mediaType = @"video";
        break;
      case CM_MEDIATYPE_AUDIO:
        mediaType = @"audio";
        break;
      case CM_MEDIATYPE_CANVAS:
        mediaType = @"canvas";
        break;
      default:
        break;
    }
    NSMutableArray* suggestions = [NSMutableArray array];
    if (gCef.list_alloc && gCef.list_free) {
      cef_string_list_t list = gCef.list_alloc();
      if (list && p->get_dictionary_suggestions(p, list)) {
        size_t count = gCef.list_size(list);
        for (size_t i = 0; i < count; i++) {
          cef_string_t word = {};
          if (gCef.list_value(list, i, &word)) {
            [suggestions addObject:FromCef(&word)];
            gCef.utf16_clear(&word);
          }
        }
      }
      if (list) {
        gCef.list_free(list);
      }
    }
    NSString* frameURL = FromUserFree(p->get_frame_url(p));
    NSString* frameKey = ClickedFrameKey(aBrowser, aFrame, frameURL);
    NotifyListener(entry->mId, @"contextmenu", ToJSON(@{
      @"x" : @(p->get_xcoord(p)),
      @"y" : @(p->get_ycoord(p)),
      @"linkURL" : FromUserFree(p->get_link_url(p)),
      @"srcURL" : FromUserFree(p->get_source_url(p)),
      @"mediaType" : mediaType,
      @"hasImageContents" : @(p->has_image_contents(p) != 0),
      @"titleText" : FromUserFree(p->get_title_text(p)),
      @"pageURL" : FromUserFree(p->get_page_url(p)),
      @"frameURL" : frameURL,
      @"charset" : FromUserFree(p->get_frame_charset(p)),
      @"inFrame" : @((types & CM_TYPEFLAG_FRAME) != 0 ||
                     (aFrame && !aFrame->is_main(aFrame))),
      // W32 gaps: the right-clicked frame, for evaluateInFrame().
      @"frameKey" : frameKey,
      @"selectionText" : FromUserFree(p->get_selection_text(p)),
      @"isEditable" : @(p->is_editable(p) != 0),
      @"spellCheck" : @(p->is_spell_check_enabled(p) != 0),
      @"misspelledWord" : FromUserFree(p->get_misspelled_word(p)),
      @"suggestions" : suggestions,
      @"edit" : @{
        @"undo" : @((edit & CM_EDITFLAG_CAN_UNDO) != 0),
        @"redo" : @((edit & CM_EDITFLAG_CAN_REDO) != 0),
        @"cut" : @((edit & CM_EDITFLAG_CAN_CUT) != 0),
        @"copy" : @((edit & CM_EDITFLAG_CAN_COPY) != 0),
        @"paste" : @((edit & CM_EDITFLAG_CAN_PASTE) != 0),
        @"delete" : @((edit & CM_EDITFLAG_CAN_DELETE) != 0),
        @"selectAll" : @((edit & CM_EDITFLAG_CAN_SELECT_ALL) != 0),
      },
      @"media" : @{
        @"error" : @((media & CM_MEDIAFLAG_IN_ERROR) != 0),
        @"paused" : @((media & CM_MEDIAFLAG_PAUSED) != 0),
        @"muted" : @((media & CM_MEDIAFLAG_MUTED) != 0),
        @"loop" : @((media & CM_MEDIAFLAG_LOOP) != 0),
        @"canSave" : @((media & CM_MEDIAFLAG_CAN_SAVE) != 0),
        @"hasAudio" : @((media & CM_MEDIAFLAG_HAS_AUDIO) != 0),
        @"controls" : @((media & CM_MEDIAFLAG_CONTROLS) != 0),
        @"pictureInPicture" :
            @((media & CM_MEDIAFLAG_PICTURE_IN_PICTURE) != 0),
      },
    }));
  }
  Rel(aModel);
  Rel(aParams);
  Rel(aFrame);
  Rel(aBrowser);
}

// JS dialogs.
int CEF_CALLBACK OnJSDialog(cef_jsdialog_handler_t*, cef_browser_t* aBrowser,
                            const cef_string_t* aOrigin,
                            cef_jsdialog_type_t aType,
                            const cef_string_t* aMessage,
                            const cef_string_t* aDefault,
                            cef_jsdialog_callback_t* aCallback, int*) {
  CountCall(@"OnJSDialog");
  TabEntry* entry = EntryForBrowser(aBrowser);
  Rel(aBrowser);
  if (!entry) {
    Rel(aCallback);
    return 0;
  }
  NSString* kind = aType == JSDIALOGTYPE_CONFIRM  ? @"confirm"
                   : aType == JSDIALOGTYPE_PROMPT ? @"prompt"
                                                  : @"alert";
  uint32_t req = AddPending(PendingKind::JSDialog, entry->mId, aCallback);
  NotifyListener(entry->mId, @"dialog", ToJSON(@{
                   @"req" : @(req),
                   @"kind" : kind,
                   @"message" : FromCef(aMessage),
                   @"value" : FromCef(aDefault),
                   @"origin" : FromCef(aOrigin),
                 }));
  return 1;
}

int CEF_CALLBACK OnBeforeUnloadDialog(cef_jsdialog_handler_t*,
                                      cef_browser_t* aBrowser,
                                      const cef_string_t*, int,
                                      cef_jsdialog_callback_t* aCallback) {
  // Spike: allow leaving the page.
  aCallback->cont(aCallback, 1, nullptr);
  Rel(aCallback);
  Rel(aBrowser);
  return 1;
}

void CEF_CALLBACK OnResetDialogState(cef_jsdialog_handler_t*,
                                     cef_browser_t* aBrowser) {
  Rel(aBrowser);
}

void CEF_CALLBACK OnDialogClosed(cef_jsdialog_handler_t*,
                                 cef_browser_t* aBrowser) {
  Rel(aBrowser);
}

// Permissions.
int CEF_CALLBACK OnRequestMediaAccess(cef_permission_handler_t*,
                                      cef_browser_t* aBrowser,
                                      cef_frame_t* aFrame,
                                      const cef_string_t* aOrigin,
                                      uint32_t aRequested,
                                      cef_media_access_callback_t* aCallback) {
  CountCall(@"OnRequestMediaAccessPermission");
  TabEntry* entry = EntryForBrowser(aBrowser);
  Rel(aFrame);
  Rel(aBrowser);
  if (!entry || !gMediaHandler) {
    Rel(aCallback);
    return 0;
  }
  constexpr uint32_t devices = CEF_MEDIA_PERMISSION_DEVICE_VIDEO_CAPTURE |
                               CEF_MEDIA_PERMISSION_DEVICE_AUDIO_CAPTURE;
  // The common prompt covers devices, not desktop capture. Never retain an
  // unsupported request: Alloy has no screen picker to answer it later.
  if (!aRequested || (aRequested & ~devices)) {
    aCallback->cancel(aCallback);
    Rel(aCallback);
    return 1;
  }
  const bool camera =
      (aRequested & CEF_MEDIA_PERMISSION_DEVICE_VIDEO_CAPTURE) != 0;
  const bool microphone =
      (aRequested & CEF_MEDIA_PERMISSION_DEVICE_AUDIO_CAPTURE) != 0;
  uint32_t req =
      AddPending(PendingKind::Media, entry->mId, aCallback, aRequested);
  NotifyListener(entry->mId, @"media",
                 ToJSON(@{@"req" : @(req),
                          @"origin" : FromCef(aOrigin),
                          @"camera" : @(camera),
                          @"microphone" : @(microphone)}));
  return 1;
}

int CEF_CALLBACK OnShowPermissionPrompt(
    cef_permission_handler_t*, cef_browser_t* aBrowser, uint64_t aPromptId,
    const cef_string_t* aOrigin, uint32_t aRequested,
    cef_permission_prompt_callback_t* aCallback) {
  CountCall(@"OnShowPermissionPrompt");
  TabEntry* entry = EntryForBrowser(aBrowser);
  Rel(aBrowser);
  if (!entry || !gPermissionHandler) {
    Rel(aCallback);
    return 0;
  }
  constexpr uint32_t devices =
      CEF_PERMISSION_TYPE_CAMERA_STREAM | CEF_PERMISSION_TYPE_MIC_STREAM;
  if (!aRequested || (aRequested & ~devices)) {
    // CEF's Alloy default is IGNORE, which can leave page promises pending.
    // Explicitly dismiss unsupported prompts. Notifications use the page shim.
    // Diagnostic only: there is no pending callback for the spike to answer.
    NotifyListener(entry->mId, @"spike-permission",
                   ToJSON(@{@"promptId" : @(aPromptId),
                            @"origin" : FromCef(aOrigin),
                            @"requested" : @(aRequested),
                            @"result" : @"dismiss"}));
    aCallback->cont(aCallback, CEF_PERMISSION_RESULT_DISMISS);
    Rel(aCallback);
    return 1;
  }
  const bool camera = (aRequested & CEF_PERMISSION_TYPE_CAMERA_STREAM) != 0;
  const bool microphone = (aRequested & CEF_PERMISSION_TYPE_MIC_STREAM) != 0;
  uint32_t req =
      AddPending(PendingKind::Permission, entry->mId, aCallback, aRequested);
  NotifyListener(entry->mId, @"media",
                 ToJSON(@{@"req" : @(req),
                          @"promptId" : @(aPromptId),
                          @"origin" : FromCef(aOrigin),
                          @"camera" : @(camera),
                          @"microphone" : @(microphone)}));
  return 1;
}

void CEF_CALLBACK OnDismissPermissionPrompt(cef_permission_handler_t*,
                                            cef_browser_t* aBrowser, uint64_t,
                                            cef_permission_request_result_t) {
  CountCall(@"OnDismissPermissionPrompt");
  Rel(aBrowser);
}

// W32 gaps: downloads. Chromium asks where each goes; Firefox's own download
// code chooses (the "download-destination" request), then shows it in the
// downloads list.
cef_download_handler_t gDownload;

int CEF_CALLBACK OnBeforeDownload(cef_download_handler_t*,
                                  cef_browser_t* aBrowser,
                                  cef_download_item_t* aItem,
                                  const cef_string_t* aSuggestedName,
                                  cef_before_download_callback_t* aCallback) {
  CountCall(@"OnBeforeDownload");
  TabEntry* entry = EntryForBrowser(aBrowser);
  if (!entry || !entry->mListener || !aItem || !aCallback) {
    // Unanswered, the callback cancels the download.
    Rel(aCallback);
    Rel(aItem);
    Rel(aBrowser);
    return 1;
  }
  uint32_t dl = aItem->get_id(aItem);
  NSString* url = FromUserFree(aItem->get_url(aItem));
  NSString* original = FromUserFree(aItem->get_original_url(aItem));
  NSString* tag = @"";
  int bid = aBrowser->get_identifier(aBrowser);
  for (auto it = gRequestedDownloads.begin(); it != gRequestedDownloads.end();
       ++it) {
    NSString* asked = nsCocoaUtils::ToNSString(it->mURL);
    if (it->mBrowserId == bid &&
        ([asked isEqualToString:original] || [asked isEqualToString:url])) {
      tag = nsCocoaUtils::ToNSString(it->mTag);
      gRequestedDownloads.erase(it);
      break;
    }
  }
  ReleaseDownload(dl);
  ChromiumDownload& record = gChromiumDownloads[dl];
  record.mListener = entry->mListener;
  int64_t total = aItem->get_total_bytes(aItem);
  uint32_t req = AddPending(PendingKind::Download, 0, aCallback, dl);
  LogDownload(@{
    @"dl" : @(dl),
    @"event" : @"destination",
    @"req" : @(req),
    @"tag" : tag,
    @"total" : @(total),
  });
  NotifyDownload(record.mListener, "download-destination", @{
    @"req" : @(req),
    @"dl" : @(dl),
    @"url" : url.length ? url : original,
    @"filename" : aSuggestedName ? FromCef(aSuggestedName) : @"",
    @"mime" : FromUserFree(aItem->get_mime_type(aItem)),
    @"total" : @(total > 0 ? total : -1),
    @"tag" : tag,
  });
  Rel(aItem);
  Rel(aBrowser);
  return 1;
}

void CEF_CALLBACK OnDownloadUpdated(cef_download_handler_t*,
                                    cef_browser_t* aBrowser,
                                    cef_download_item_t* aItem,
                                    cef_download_item_callback_t* aCallback) {
  uint32_t dl = aItem ? aItem->get_id(aItem) : 0;
  auto it = gChromiumDownloads.find(dl);
  if (aItem) {
    LogDownload(@{
      @"dl" : @(dl),
      @"event" : @"updated",
      @"record" : @(it != gChromiumDownloads.end()),
      @"started" : @(it != gChromiumDownloads.end() && it->second.mStarted),
      @"inProgress" : @(aItem->is_in_progress(aItem) != 0),
      @"complete" : @(aItem->is_complete(aItem) != 0),
      @"canceled" : @(aItem->is_canceled(aItem) != 0),
      @"interrupted" : @(aItem->is_interrupted(aItem) != 0),
      @"interruptReason" :
          @(static_cast<int>(aItem->get_interrupt_reason(aItem))),
      @"received" : @(aItem->get_received_bytes(aItem)),
      @"total" : @(aItem->get_total_bytes(aItem)),
      @"fullPath" : FromUserFree(aItem->get_full_path(aItem)),
    });
  }
  if (!aItem || it == gChromiumDownloads.end()) {
    Rel(aCallback);
    Rel(aItem);
    Rel(aBrowser);
    return;
  }
  Rel(it->second.mCallback);
  it->second.mCallback = aCallback;
  if (it->second.mCancelled && aCallback && !aItem->is_canceled(aItem)) {
    aCallback->cancel(aCallback);
    // cancel() can report the cancel through this handler at once, which
    // releases the record.
    it = gChromiumDownloads.find(dl);
    if (it == gChromiumDownloads.end()) {
      Rel(aItem);
      Rel(aBrowser);
      return;
    }
  }
  ChromiumDownload& record = it->second;
  if (record.mStarted) {
    NSString* state = nil;
    if (aItem->is_complete(aItem)) {
      state = @"done";
    } else if (aItem->is_canceled(aItem)) {
      state = @"cancelled";
    } else if (aItem->is_interrupted(aItem)) {
      state = @"failed";
    }
    int64_t total = aItem->get_total_bytes(aItem);
    NotifyDownload(record.mListener, "download", @{
      @"dl" : @(dl),
      @"state" : state ?: @"progress",
      @"current" : @(aItem->get_received_bytes(aItem)),
      @"total" : @(total > 0 ? total : -1),
    });
    if (state) {
      ReleaseDownload(dl);
    }
  } else if (aItem->is_canceled(aItem) || aItem->is_interrupted(aItem)) {
    // Not answered yet: AnswerPending tells Firefox once it has a download
    // to end. The callback can't cancel anything any more.
    record.mEndedEarly = aItem->is_canceled(aItem) ? @"cancelled" : @"failed";
    Rel(record.mCallback);
    record.mCallback = nullptr;
  }
  Rel(aItem);
  Rel(aBrowser);
}

bool IsEntryFocused(const TabEntry& aEntry);  // defined below
nsresult RunFrameEdit(TabEntry& aEntry, NSString* aCommand);

// AppKit normally invokes these through the Edit menu's responder selectors.
// A raw Mac keydown alone does not carry those commands to Blink. Only use
// this mapping AFTER the renderer declines the key, never in the key monitor.
NSString* NativeEditForKey(NSEvent* aEvent) {
  if ([aEvent type] != NSEventTypeKeyDown) {
    return nil;
  }
  NSEventModifierFlags mods = [aEvent modifierFlags] &
      (NSEventModifierFlagCommand | NSEventModifierFlagControl |
       NSEventModifierFlagOption | NSEventModifierFlagShift);
  NSString* key = [[aEvent charactersByApplyingModifiers:0] lowercaseString];
  if (mods == NSEventModifierFlagCommand) {
    if ([key isEqualToString:@"a"]) return @"selectAll";
    if ([key isEqualToString:@"c"]) return @"copy";
    if ([key isEqualToString:@"x"]) return @"cut";
    if ([key isEqualToString:@"v"]) return @"paste";
    if ([key isEqualToString:@"z"]) return @"undo";
  } else if (mods == (NSEventModifierFlagCommand | NSEventModifierFlagShift)) {
    if ([key isEqualToString:@"z"]) return @"redo";
    if ([key isEqualToString:@"v"]) return @"pasteNoFormatting";
  } else if (mods == (NSEventModifierFlagCommand | NSEventModifierFlagShift |
                      NSEventModifierFlagOption) && [key isEqualToString:@"v"]) {
    return @"pasteNoFormatting";
  }
  return nil;
}

// Bounded diagnostics contain key codes/modifiers, never typed page text.
NSMutableArray* gKeyboardEvents = nil;
void NoteKeyboardEvent(NSString* aStage, const cef_key_event_t* aEvent,
                       bool aFocused, bool aHandled, NSString* aRoute) {
  if (!gKeyboardEvents) {
    gKeyboardEvents = [[NSMutableArray alloc] init];
  }
  [gKeyboardEvents addObject:@{
    @"stage" : aStage, @"type" : @(aEvent ? aEvent->type : -1),
    @"keyCode" : @(aEvent ? aEvent->windows_key_code : 0),
    @"modifiers" : @(aEvent ? aEvent->modifiers : 0),
    @"is_system_key" : @(aEvent && aEvent->is_system_key),
    @"editable" : @(aEvent && aEvent->focus_on_editable_field),
    @"focused" : @(aFocused), @"handled" : @(aHandled), @"route" : aRoute,
  }];
  if (gKeyboardEvents.count > 32) {
    [gKeyboardEvents removeObjectAtIndex:0];
  }
}

// Like NotifyListener, run Gecko outside CefDoMessageLoopWork: a browser
// command can call back into CEF. Re-find the tab and recheck focus there.
bool QueueGeckoKey(TabEntry& aEntry, NSEvent* aEvent, bool aReserved) {
  // Never hand a modifier-only flagsChanged event to Gecko's keyDown:.
  if (!aEvent || [aEvent type] != NSEventTypeKeyDown) {
    return false;
  }
  uint32_t id = aEntry.mId;
  NSEvent* event = [aEvent retain];
  nsresult rv = NS_DispatchToMainThread(NS_NewRunnableFunction(
      "WhimsyChromium::GeckoKey", [id, event, aReserved] {
        if (TabEntry* current = FindEntry(id)) {
          bool delivered;
          if (aReserved) {
            delivered = whimsy::ForwardReservedKey(
                current->mChildView, current->mHost,
                current->mReservedShortcuts, event);
          } else {
            delivered = whimsy::ForwardUnhandledKey(
                current->mChildView, current->mHost, event);
          }
          CountCall(delivered ? @"GeckoKeyDelivered" : @"GeckoKeyRejected");
        }
        [event release];
      }));
  if (NS_FAILED(rv)) {
    [event release];
  } else {
    CountCall(@"QueueGeckoKey");
  }
  return NS_SUCCEEDED(rv);
}

bool QueueNativeEdit(TabEntry& aEntry, NSEvent* aEvent) {
  // RAWKEYDOWN/KEYDOWN callbacks can refer to the same native event. Claim it
  // before queuing, and do not also forward it to Gecko or CEF's menu fallback.
  static const char kQueuedEdit = 0;
  if (objc_getAssociatedObject(aEvent, &kQueuedEdit)) {
    CountCall(@"NativeEditDuplicate");
    return true;
  }
  objc_setAssociatedObject(aEvent, &kQueuedEdit, @YES,
                           OBJC_ASSOCIATION_RETAIN_NONATOMIC);
  uint32_t id = aEntry.mId;
  NSEvent* event = [aEvent retain];
  nsresult rv = NS_DispatchToMainThread(NS_NewRunnableFunction(
      "WhimsyChromium::NativeEdit", [id, event] {
        TabEntry* current = FindEntry(id);
        if (current && current->mVisible && IsEntryFocused(*current)) {
          NSString* command = NativeEditForKey(event);
          if (NS_SUCCEEDED(RunFrameEdit(*current, command))) {
            CountCall([@"NativeEdit." stringByAppendingString:command]);
          } else {
            CountCall(@"NativeEditUnavailable");
          }
        } else {
          CountCall(@"NativeEditRejected");
        }
        [event release];
      }));
  if (NS_FAILED(rv)) {
    objc_setAssociatedObject(aEvent, &kQueuedEdit, nil,
                             OBJC_ASSOCIATION_RETAIN_NONATOMIC);
    [event release];
  } else {
    CountCall(@"QueueNativeEdit");
  }
  return NS_SUCCEEDED(rv);
}

// Enforce reservation at CEF's pre-render boundary even if AppKit's local
// monitor did not intercept this event. Returning true, rather than marking
// is_keyboard_shortcut, keeps it out of Blink/JS entirely.
int CEF_CALLBACK OnPreKeyEvent(cef_keyboard_handler_t*, cef_browser_t* aBrowser,
                               const cef_key_event_t* aEvent,
                               cef_event_handle_t aOsEvent,
                               int* aIsKeyboardShortcut) {
  CountCall(@"OnPreKeyEvent");
  TabEntry* entry = EntryForBrowser(aBrowser);
  if (aIsKeyboardShortcut) {
    *aIsKeyboardShortcut = 0;
  }
  bool handled = false;
  bool focused = entry && entry->mVisible && IsEntryFocused(*entry);
  NSString* route = @"page";
  // RAWKEYDOWN also includes native flagsChanged events. Leave those with
  // CEF so modifier presses/releases reach the page normally.
  if (focused && aEvent && aOsEvent &&
      [(NSEvent*)aOsEvent type] == NSEventTypeKeyDown &&
      (aEvent->type == KEYEVENT_RAWKEYDOWN || aEvent->type == KEYEVENT_KEYDOWN)) {
    if (whimsy::MatchesReservedShortcut(entry->mReservedShortcuts,
                                        (NSEvent*)aOsEvent)) {
      handled = QueueGeckoKey(*entry, (NSEvent*)aOsEvent, true);
      route = @"reserved";
      if (handled) {
        CountCall(@"ReservedKey");
      }
    } else if (aIsKeyboardShortcut && NativeEditForKey((NSEvent*)aOsEvent)) {
      // NOT_HANDLED_IS_SHORTCUT still sends keydown to JS. It requests the
      // post-render callback if declined and suppresses a synthetic keypress.
      *aIsKeyboardShortcut = 1;
      route = @"page-first-edit";
    }
  }
  NoteKeyboardEvent(@"pre", aEvent, focused, handled, route);
  Rel(aBrowser);
  return handled;
}

// Only called after the renderer/JS declines the event. CEF's default Mac
// fallback only tries NSApp.mainMenu, which misses XUL keysets.
int CEF_CALLBACK OnKeyEvent(cef_keyboard_handler_t*, cef_browser_t* aBrowser,
                            const cef_key_event_t* aEvent,
                            cef_event_handle_t aOsEvent) {
  CountCall(@"OnKeyEvent");
  TabEntry* entry = EntryForBrowser(aBrowser);
  bool focused = entry && entry->mVisible && IsEntryFocused(*entry);
  bool handled = false;
  NSString* route = @"ignored";
  if (focused && aEvent && aOsEvent &&
      [(NSEvent*)aOsEvent type] == NSEventTypeKeyDown &&
      (aEvent->type == KEYEVENT_RAWKEYDOWN || aEvent->type == KEYEVENT_KEYDOWN)) {
    if (NativeEditForKey((NSEvent*)aOsEvent)) {
      route = @"native-edit";
      handled = QueueNativeEdit(*entry, (NSEvent*)aOsEvent);
    } else {
      route = @"gecko";
      handled = QueueGeckoKey(*entry, (NSEvent*)aOsEvent, false);
      if (handled) {
        CountCall(@"OnKeyEventQueuedToGecko");
      }
    }
  }
  NoteKeyboardEvent(@"unhandled", aEvent, focused, handled, route);
  Rel(aBrowser);
  // Returning true also suppresses CEF's native-menu fallback: exactly one
  // command route, including when Gecko's keyset has no matching binding.
  return handled;
}

// Client.
cef_keyboard_handler_t* CEF_CALLBACK GetKeyboardHandler(cef_client_t*) {
  return &gKeyboard;
}
cef_download_handler_t* CEF_CALLBACK GetDownloadHandler(cef_client_t*) {
  return &gDownload;
}
cef_context_menu_handler_t* CEF_CALLBACK GetContextMenuHandler(cef_client_t*) {
  return &gContextMenu;
}
cef_life_span_handler_t* CEF_CALLBACK GetLifeSpanHandler(cef_client_t*) {
  return &gLifeSpan;
}
cef_load_handler_t* CEF_CALLBACK GetLoadHandler(cef_client_t*) {
  gLoad.on_load_error = gLoadErrorHandler ? OnLoadError : nullptr;
  return &gLoad;
}
cef_display_handler_t* CEF_CALLBACK GetDisplayHandler(cef_client_t*) {
  return &gDisplay;
}
cef_request_handler_t* CEF_CALLBACK GetRequestHandler(cef_client_t*) {
  gRequest.on_certificate_error = gCertHandler ? OnCertificateError : nullptr;
  gRequest.get_auth_credentials = gAuthHandler ? GetAuthCredentials : nullptr;
  return &gRequest;
}
cef_jsdialog_handler_t* CEF_CALLBACK GetJSDialogHandler(cef_client_t*) {
  return gJSDialogHandler ? &gJSDialog : nullptr;
}
cef_permission_handler_t* CEF_CALLBACK GetPermissionHandler(cef_client_t*) {
  gPermission.on_show_permission_prompt =
      gPermissionHandler ? OnShowPermissionPrompt : nullptr;
  gPermission.on_request_media_access_permission =
      gMediaHandler ? OnRequestMediaAccess : nullptr;
  return (gPermissionHandler || gMediaHandler) ? &gPermission : nullptr;
}

void InitHandlers() {
  InitStatic(gApp);
  gApp.on_before_command_line_processing = OnBeforeCommandLineProcessing;
  gApp.get_browser_process_handler = GetBrowserProcessHandler;

  InitStatic(gBrowserProcessHandler);
  gBrowserProcessHandler.on_schedule_message_pump_work =
      OnScheduleMessagePumpWork;
  gBrowserProcessHandler.on_context_initialized = OnContextInitialized;

  InitStatic(gLifeSpan);
  gLifeSpan.on_before_popup = OnBeforePopup;
  gLifeSpan.on_after_created = OnAfterCreated;
  gLifeSpan.do_close = DoClose;
  gLifeSpan.on_before_close = OnBeforeClose;

  InitStatic(gLoad);
  gLoad.on_loading_state_change = OnLoadingStateChange;
  gLoad.on_load_error = OnLoadError;
  gLoad.on_load_start = OnLoadStart;
  gLoad.on_load_end = OnLoadEnd;

  InitStatic(gDisplay);
  gDisplay.on_address_change = OnAddressChange;
  gDisplay.on_title_change = OnTitleChange;
  gDisplay.on_favicon_urlchange = OnFaviconChange;
  gDisplay.on_console_message = OnConsoleMessage;
  gDisplay.on_media_access_change = OnMediaAccessChange;

  InitStatic(gRequest);
  gRequest.get_auth_credentials = GetAuthCredentials;
  gRequest.on_certificate_error = OnCertificateError;
  gRequest.on_render_process_terminated = OnRenderProcessTerminated;
  gRequest.on_before_browse = OnBeforeBrowse;
  gRequest.get_resource_request_handler = GetResourceRequestHandler;
  InitStatic(gPostHandler);
  gPostHandler.on_before_resource_load = OnBeforePostLoad;

  InitStatic(gJSDialog);
  gJSDialog.on_jsdialog = OnJSDialog;
  gJSDialog.on_before_unload_dialog = OnBeforeUnloadDialog;
  gJSDialog.on_reset_dialog_state = OnResetDialogState;
  gJSDialog.on_dialog_closed = OnDialogClosed;

  InitStatic(gPermission);
  gPermission.on_request_media_access_permission = OnRequestMediaAccess;
  gPermission.on_show_permission_prompt = OnShowPermissionPrompt;
  gPermission.on_dismiss_permission_prompt = OnDismissPermissionPrompt;

  InitStatic(gContextMenu);
  gContextMenu.on_before_context_menu = OnBeforeContextMenu;

  InitStatic(gDownload);
  gDownload.on_before_download = OnBeforeDownload;
  gDownload.on_download_updated = OnDownloadUpdated;

  InitStatic(gKeyboard);
  gKeyboard.on_pre_key_event = OnPreKeyEvent;
  gKeyboard.on_key_event = OnKeyEvent;

  InitStatic(gClient);
  gClient.get_download_handler = GetDownloadHandler;
  gClient.get_context_menu_handler = GetContextMenuHandler;
  gClient.get_life_span_handler = GetLifeSpanHandler;
  gClient.get_load_handler = GetLoadHandler;
  gClient.get_display_handler = GetDisplayHandler;
  gClient.get_request_handler = GetRequestHandler;
  gClient.get_jsdialog_handler = GetJSDialogHandler;
  gClient.get_permission_handler = GetPermissionHandler;
  gClient.get_keyboard_handler = GetKeyboardHandler;
}

// Gate 3: a nested Gecko event loop from inside a CEF callback. Any pump
// runnable that runs in it must not re-enter CefDoMessageLoopWork.
void SpinNested(uint32_t aMs) {
  gNestedRuns++;
  gInNest = true;
  nsCOMPtr<nsITimer> waker;
  NS_NewTimerWithFuncCallback(
      getter_AddRefs(waker), [](nsITimer*, void*) {}, nullptr, 10,
      nsITimer::TYPE_REPEATING_SLACK, "WhimsyChromium::NestWaker"_ns);
  double end = NowMs() + aMs;
  SpinEventLoopUntil("WhimsyChromium::Nested"_ns,
                     [end] { return NowMs() >= end; });
  if (waker) {
    waker->Cancel();
  }
  gInNest = false;
}

// ---------------------------------------------------------------------------
// Gate 2: adopt Chromium's NSApplication protocols on Gecko's NSApp class.

BOOL gHandlingSendEvent = NO;
uint64_t gSendEventCalls = 0;
uint64_t gIsHandlingQueries = 0;
IMP gOrigSendEvent = nullptr;
NSMutableDictionary* gCrApp = nil;

BOOL CrIsHandlingSendEvent(id, SEL) {
  gIsHandlingQueries++;
  return gHandlingSendEvent;
}

void CrSetHandlingSendEvent(id, SEL, BOOL aValue) {
  gHandlingSendEvent = aValue;
}

void CrSendEvent(id aSelf, SEL aSel, NSEvent* aEvent) {
  // As Chromium's base::mac::ScopedSendingEvent.
  gSendEventCalls++;
  BOOL was = gHandlingSendEvent;
  gHandlingSendEvent = YES;
  ((void (*)(id, SEL, NSEvent*))gOrigSendEvent)(aSelf, aSel, aEvent);
  gHandlingSendEvent = was;
}

void AddProtocolByName(Class aCls, const char* aName, NSMutableArray* aLog) {
  Protocol* proto = objc_getProtocol(aName);
  if (proto && !class_conformsToProtocol(aCls, proto)) {
    class_addProtocol(aCls, proto);
    [aLog addObject:[NSString stringWithUTF8String:aName]];
  }
}

// Chromium's WebContentsViewCocoa answers allowsVibrancy YES so it can join
// a vibrant hierarchy. Our host lives inside Zen's NSVisualEffectView, so
// AppKit gives that view's layer a plus-lighter compositing filter: the
// page then adds onto whatever is below it (white host fill = blank white,
// clear fill = see-through page). Web content must composite normally.
static BOOL WhimsyNoVibrancy(id, SEL) { return NO; }

static void DisableWebContentsVibrancy() {
  static bool done = false;
  if (done) {
    return;
  }
  Class cls = NSClassFromString(@"WebContentsViewCocoa");
  if (!cls) {
    return;  // Framework not loaded yet; try again at the next creation.
  }
  done = true;
  class_replaceMethod(cls, @selector(allowsVibrancy),
                      reinterpret_cast<IMP>(WhimsyNoVibrancy), "c@:");
}

// Layers under the host with a compositing filter (vibrancy blending).
static NSUInteger BlendedLayers(CALayer* aLayer) {
  NSUInteger n = aLayer.compositingFilter ? 1 : 0;
  for (CALayer* sub in aLayer.sublayers) {
    n += BlendedLayers(sub);
  }
  return n;
}

// The remote layers that show the GPU process's frames, and each layer's
// fill, for tests: the window readback cannot see remote content.
static void DescribeLayers(CALayer* aLayer, CALayer* aHost, NSUInteger aDepth,
                           NSMutableArray* aOut, NSUInteger* aLive) {
  bool remote = [aLayer isKindOfClass:NSClassFromString(@"CALayerHost")];
  uint32_t context = 0;
  if (remote) {
    @try {
      context = [[aLayer valueForKey:@"contextId"] unsignedIntValue];
    } @catch (NSException*) {
    }
  }
  CGRect inHost = [aLayer convertRect:aLayer.bounds toLayer:aHost];
  NSString* fill = @"-";
  if (aLayer.backgroundColor) {
    CGColorSpaceRef space = CGColorSpaceCreateWithName(kCGColorSpaceSRGB);
    CGColorRef srgb = CGColorCreateCopyByMatchingToColorSpace(
        space, kCGRenderingIntentDefault, aLayer.backgroundColor, nullptr);
    CGColorSpaceRelease(space);
    const CGFloat* c = srgb ? CGColorGetComponents(srgb) : nullptr;
    if (c && CGColorGetNumberOfComponents(srgb) >= 4) {
      fill = [NSString stringWithFormat:@"%d,%d,%d,%.2f", (int)lround(c[0] * 255),
                                        (int)lround(c[1] * 255),
                                        (int)lround(c[2] * 255), c[3]];
    }
    if (srgb) {
      CGColorRelease(srgb);
    }
  }
  [aOut addObject:[NSString stringWithFormat:@"%*s%@ fill=%@ hidden=%d opacity=%.2f frame=%@%@",
                                              (int)(aDepth * 2), "",
                                              NSStringFromClass([aLayer class]), fill,
                                              aLayer.hidden, aLayer.opacity,
                                              NSStringFromRect(NSRectFromCGRect(inHost)),
                                              remote ? [NSString stringWithFormat:@" context=%u", context] : @""]];
  // A CALayerHost has no size of its own; its content is sized remotely.
  if (remote && context && !aLayer.hidden && aLayer.opacity > 0.99) {
    (*aLive)++;
  }
  if (aLayer.hidden || aLayer.opacity < 0.01) {
    return;  // Nothing below a hidden layer reaches the screen.
  }
  for (CALayer* sub in aLayer.sublayers) {
    DescribeLayers(sub, aHost, aDepth + 1, aOut, aLive);
  }
}

void AdoptCrAppProtocols(const char* aWhen) {
  Class cls = [NSApp class];
  if (!cls) {
    return;
  }
  if (!gCrApp) {
    gCrApp = [[NSMutableDictionary alloc] init];
    gCrApp[@"appClass"] = NSStringFromClass(cls);
    gCrApp[@"conformedBefore"] =
        @([NSApp conformsToProtocol:@protocol(CrAppControlProtocol)]);
    gCrApp[@"respondedBefore"] =
        @([NSApp respondsToSelector:@selector(isHandlingSendEvent)]);
    class_addMethod(cls, @selector(isHandlingSendEvent),
                    reinterpret_cast<IMP>(CrIsHandlingSendEvent), "c@:");
    class_addMethod(cls, @selector(setHandlingSendEvent:),
                    reinterpret_cast<IMP>(CrSetHandlingSendEvent), "v@:c");
    Method m = class_getInstanceMethod(cls, @selector(sendEvent:));
    gOrigSendEvent = class_replaceMethod(
        cls, @selector(sendEvent:), reinterpret_cast<IMP>(CrSendEvent),
        method_getTypeEncoding(m));
    if (!gOrigSendEvent) {
      // sendEvent: was inherited; class_replaceMethod added it.
      gOrigSendEvent = method_getImplementation(m);
    }
    gCrApp[@"sendEventOwner"] = ImageOf(reinterpret_cast<void*>(gOrigSendEvent));
    gCrApp[@"added"] = [NSMutableArray array];
  }
  // Ours first, then whichever copies the framework registered.
  class_addProtocol(cls, @protocol(CrAppProtocol));
  class_addProtocol(cls, @protocol(CrAppControlProtocol));
  class_addProtocol(cls, @protocol(CefAppProtocol));
  NSMutableArray* log = gCrApp[@"added"];
  AddProtocolByName(cls, "CrAppProtocol", log);
  AddProtocolByName(cls, "CrAppControlProtocol", log);
  AddProtocolByName(cls, "CefAppProtocol", log);
  gCrApp[[NSString stringWithFormat:@"conforms_%s", aWhen]] =
      @([NSApp conformsToProtocol:objc_getProtocol("CrAppControlProtocol")]);
}

// ---------------------------------------------------------------------------
// Loading and initializing CEF.

std::map<std::string, cef_request_context_t*> gContexts;

NSString* RootCachePath() {
  if (gRootCachePath) {
    return gRootCachePath;
  }
  nsCOMPtr<nsIFile> dir;
  nsAutoString path;
  if (NS_SUCCEEDED(NS_GetSpecialDirectory(NS_APP_USER_PROFILE_50_DIR,
                                          getter_AddRefs(dir))) &&
      dir) {
    dir->GetPath(path);
  }
  NSString* base = path.IsEmpty()
                       ? NSTemporaryDirectory()
                       : nsCocoaUtils::ToNSString(path);
  NSString* spikeDir = [base stringByAppendingPathComponent:@"chromium-spike"];
  [[NSFileManager defaultManager] createDirectoryAtPath:spikeDir
                            withIntermediateDirectories:YES
                                             attributes:nil
                                                  error:nil];
  // CEF canonicalizes root_cache_path (/var -> /private/var) but compares
  // each cache_path against it as given, so a cache_path under the
  // uncanonical spelling is "not a child" and silently becomes in-memory.
  // Resolve with realpath(3): -stringByResolvingSymlinksInPath strips
  // /private again.
  char real[PATH_MAX];
  if (realpath([spikeDir fileSystemRepresentation], real)) {
    spikeDir = [NSString stringWithUTF8String:real];
  }
  gRootCachePath = [spikeDir retain];
  return gRootCachePath;
}

template <class F>
bool Sym(F& aOut, const char* aName) {
  aOut = reinterpret_cast<F>(dlsym(gCef.lib, aName));
  if (!aOut) {
    gStats[@"error"] = [NSString stringWithFormat:@"missing %s", aName];
  }
  return aOut != nullptr;
}

bool EnsureCef() {
  if (gState == CefState::Ready) {
    return !gShuttingDown;
  }
  if (gState != CefState::Unloaded) {
    return false;
  }
  // W8/W9: a verified engine and a prepared keychain item come first. Stays
  // Unloaded on refusal, so a later tab can start CEF once they're ready.
  NSString* notReady = nil;
  if (!whimsy::chromium_runtime::BeforeStart(&notReady)) {
    [gStats release];
    gStats = [@{@"error" : notReady ?: @"not ready"} mutableCopy];
    return false;
  }
  gState = CefState::Failed;
  [gStats release];
  gStats = [[NSMutableDictionary alloc] init];
  gStats[@"runtimeDir"] = RuntimeDir();
  gStats[@"zonesBeforeDlopen"] = ZoneSnapshot();
  gStats[@"footprintBeforeMB"] = @(FootprintMB());
  AdoptCrAppProtocols("beforeDlopen");

  NSString* binary = [FrameworkDir()
      stringByAppendingPathComponent:@"Chromium Embedded Framework"];
  double t0 = NowMs();
  gCef.lib = dlopen([binary fileSystemRepresentation],
                    RTLD_LAZY | RTLD_LOCAL | RTLD_FIRST);
  gStats[@"dlopenMs"] = @(NowMs() - t0);
  if (!gCef.lib) {
    const char* err = dlerror();
    gStats[@"error"] = [NSString
        stringWithFormat:@"dlopen failed: %s", err ? err : "unknown"];
    return false;
  }
  if (!Sym(gCef.api_hash, "cef_api_hash") ||
      !Sym(gCef.api_version, "cef_api_version") ||
      !Sym(gCef.initialize, "cef_initialize") ||
      !Sym(gCef.shutdown, "cef_shutdown") ||
      !Sym(gCef.do_message_loop_work, "cef_do_message_loop_work") ||
      !Sym(gCef.create_browser_sync, "cef_browser_host_create_browser_sync") ||
      !Sym(gCef.create_context, "cef_request_context_create_context") ||
      !Sym(gCef.get_global_context,
           "cef_request_context_get_global_context") ||
      !Sym(gCef.utf16_set, "cef_string_utf16_set") ||
      !Sym(gCef.utf16_clear, "cef_string_utf16_clear") ||
      !Sym(gCef.userfree_free, "cef_string_userfree_utf16_free") ||
      !Sym(gCef.list_size, "cef_string_list_size") ||
      !Sym(gCef.list_value, "cef_string_list_value") ||
      !Sym(gCef.value_create, "cef_value_create")) {
    return false;
  }
  gCef.list_alloc = reinterpret_cast<decltype(gCef.list_alloc)>(
      dlsym(gCef.lib, "cef_string_list_alloc"));
  gCef.list_free = reinterpret_cast<decltype(gCef.list_free)>(
      dlsym(gCef.lib, "cef_string_list_free"));
  gCef.task_manager_get = reinterpret_cast<decltype(gCef.task_manager_get)>(
      dlsym(gCef.lib, "cef_task_manager_get"));
  // Must come first: it fixes the API version the framework speaks.
  const char* hash = gCef.api_hash(CEF_API_VERSION, 0);
  gStats[@"apiHash"] = hash ? [NSString stringWithUTF8String:hash] : @"";
  gStats[@"apiVersion"] = @(gCef.api_version());
  gStats[@"zonesAfterDlopen"] = ZoneSnapshot();
  AdoptCrAppProtocols("afterDlopen");

  NSString* root = RootCachePath();
  gNetLogPath = [[root stringByAppendingPathComponent:@"netlog.json"] retain];
  [[NSFileManager defaultManager] removeItemAtPath:gNetLogPath error:nil];
  InitHandlers();

  cef_settings_t settings = {};
  settings.size = sizeof(settings);
  settings.no_sandbox = 1;
  settings.external_message_pump = 1;
  settings.multi_threaded_message_loop = 0;
  settings.command_line_args_disabled = 1;
  settings.persist_session_cookies = 0;
  settings.disable_signal_handlers = 1;
  settings.background_color = CefColorSetARGB(255, 255, 255, 255);
  settings.log_severity = LOGSEVERITY_INFO;
  SetCefString(&settings.browser_subprocess_path, HelperPath());
  SetCefString(&settings.framework_dir_path, FrameworkDir());
  SetCefString(&settings.root_cache_path, root);
  // The helpers live outside Whimsy.app, so without this each helper takes
  // its own bundle ID as the base bundle ID and looks up
  // "org.whimsy.chromium.helper.MachPortRendezvousServer.<pid>" while the
  // browser process registered the server under Whimsy's ID: every child
  // dies at startup ("No rendezvous client"), the network service restarts
  // forever, and no renderer ever runs. CEF passes this to the children as
  // --main-bundle-path so both sides use Whimsy's bundle ID.
  NSString* mainBundle = [[NSBundle mainBundle] bundlePath] ?: @"";
  SetCefString(&settings.main_bundle_path, mainBundle);
  SeedPrivacyPrefs([root stringByAppendingPathComponent:@"global"]);
  SetCefString(&settings.cache_path,
               [root stringByAppendingPathComponent:@"global"]);
  SetCefString(&settings.log_file,
               [root stringByAppendingPathComponent:@"cef_debug.log"]);
  SetCefString(&settings.locale, @"en-US");
  NSString* keychainService = nil;
  NSString* keychainAccount = nil;
  whimsy::chromium_runtime::KeychainNames(&keychainService, &keychainAccount);
  SetCefString(&settings.keychain_service_name, keychainService);
  SetCefString(&settings.keychain_account_name, keychainAccount);
  gStats[@"settings"] = @{
    @"no_sandbox" : @1,
    @"external_message_pump" : @1,
    @"multi_threaded_message_loop" : @0,
    @"command_line_args_disabled" : @1,
    @"background_color" : @(settings.background_color),
    @"browser_subprocess_path" : HelperPath(),
    @"framework_dir_path" : FrameworkDir(),
    @"root_cache_path" : root,
    @"main_bundle_path" : mainBundle,
    @"keychain_service_name" : keychainService,
    @"keychain_account_name" : keychainAccount,
    @"mock_keychain" : @(whimsy::chromium_runtime::UseMockKeychain()),
  };

  static char argv0[] = "Whimsy";
  static char* argv[] = {argv0, nullptr};
  cef_main_args_t args = {1, argv};

  t0 = NowMs();
  int ok = gCef.initialize(&args, &settings, &gApp, nullptr);
  gStats[@"initializeMs"] = @(NowMs() - t0);
  gStats[@"initializeStartMs"] = @(t0);
  gCef.utf16_clear(&settings.browser_subprocess_path);
  gCef.utf16_clear(&settings.framework_dir_path);
  gCef.utf16_clear(&settings.root_cache_path);
  gCef.utf16_clear(&settings.main_bundle_path);
  gCef.utf16_clear(&settings.cache_path);
  gCef.utf16_clear(&settings.log_file);
  gCef.utf16_clear(&settings.locale);
  gCef.utf16_clear(&settings.keychain_service_name);
  gCef.utf16_clear(&settings.keychain_account_name);
  gStats[@"switches"] = gSwitches ?: @[];
  gStats[@"zonesAfterInitialize"] = ZoneSnapshot();
  if (!ok) {
    gStats[@"error"] = @"cef_initialize returned 0";
    return false;
  }
  gState = CefState::Ready;
  AdoptCrAppProtocols("afterInitialize");
  ScheduleWork(0);
  double end = NowMs() + 5000;
  SpinEventLoopUntil("WhimsyChromium::Init"_ns, [end] {
    return gContextInitialized || NowMs() >= end;
  });
  gStats[@"contextInitialized"] = @(gContextInitialized);
  gStats[@"readyMs"] = @(NowMs() - t0);
  gStats[@"footprintAfterInitMB"] = @(FootprintMB());

  RunOnShutdown(
      [] {
        if (gState != CefState::Ready) {
          return;
        }
        DoShutdown(@"quit", /* aDeferCef */ true);
      },
      ShutdownPhase::AppShutdownConfirmed);
  RunOnShutdown(
      [] {
        if (!gDeferredShutdown) {
          return;
        }
        NSMutableDictionary* r = [gDeferredShutdown autorelease];
        NSString* reason = [gDeferredReason autorelease];
        gDeferredShutdown = nil;
        gDeferredReason = nil;
        @autoreleasepool {
          FinishShutdown(r, reason, gDeferredStart);
        }
      },
      ShutdownPhase::XPCOMShutdownThreads);
  return true;
}

std::string SanitizeStore(NSString* aStore) {
  std::string out;
  for (NSUInteger i = 0; i < [aStore length] && out.size() < 64; i++) {
    unichar c = [aStore characterAtIndex:i];
    if ((c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') ||
        (c >= '0' && c <= '9') || c == '-' || c == '_') {
      out.push_back(char(c));
    }
  }
  return out;
}

// The gContexts key for a data store: its id with only [A-Za-z0-9_-].
std::string ContextKey(NSString* aStore) {
  std::string key = SanitizeStore(aStore ?: @"");
  if (key.empty() && [aStore length]) {
    key = "store";
  }
  return key;
}

// A request context is a Chrome profile, and CEF (Chrome bootstrap, the only
// one since CEF 128) creates it asynchronously: until the context's
// OnRequestContextInitialized has run, CreateBrowserSync with it returns
// null ("Uninitialized context"). gReadyContexts holds the keys whose
// callback has run; createTab refuses the others and the caller waits
// (contextReady) instead of spinning a nested event loop here.
std::set<std::string> gReadyContexts;

// A download outlives its tab, and a profile is set up before its first tab,
// so an open browser isn't the only client.
bool PumpHasClients() {
  return gOpenBrowsers > 0 || !gChromiumDownloads.empty() ||
         !gContextInitialized || gReadyContexts.size() < gContexts.size();
}

// One handler per context, so the callback knows its key without comparing
// contexts. CEF keeps a handler until everything using its context is gone,
// so these live for the process (a few bytes per profile) and their
// reference counts are no-ops.
struct ContextHandler {
  cef_request_context_handler_t handler;  // first: CEF only sees this part
  std::string key;
  double createdMs = 0;
};

void CEF_CALLBACK OnRequestContextInitialized(
    cef_request_context_handler_t* aSelf, cef_request_context_t* aCtx) {
  auto* h = reinterpret_cast<ContextHandler*>(aSelf);
  // Before the context counts as ready, so no page loads without them.
  ApplyPrivacyPrefs(aCtx, [NSString stringWithUTF8String:h->key.c_str()]);
  gReadyContexts.insert(h->key);
  if (gStats) {
    NSMutableDictionary* ready = gStats[@"contextReadyMs"];
    if (![ready isKindOfClass:[NSMutableDictionary class]]) {
      ready = [NSMutableDictionary dictionary];
      gStats[@"contextReadyMs"] = ready;
    }
    ready[[NSString stringWithUTF8String:h->key.c_str()]] =
        @(NowMs() - h->createdMs);
  }
  RelContext(aCtx);
  // W1: tell WhimsyChromium.whenContextReady, outside CEF's callback.
  NS_DispatchToMainThread(NS_NewRunnableFunction(
      "WhimsyChromium::ContextReady", [key = h->key] {
        nsCOMPtr<nsIObserverService> obs =
            mozilla::services::GetObserverService();
        if (obs) {
          obs->NotifyObservers(nullptr, "whimsy-chromium-context-ready",
                               NS_ConvertUTF8toUTF16(key.c_str()).get());
        }
      }));
}

// One request context per Whimsy profile (data store), each with its own
// cache_path under root_cache_path. An empty store is in memory.
cef_request_context_t* ContextFor(NSString* aStore) {
  std::string key = ContextKey(aStore);
  auto it = gContexts.find(key);
  if (it != gContexts.end()) {
    return it->second;
  }
  if (gState != CefState::Ready || gShuttingDown) {
    // A context made now would outlive CefShutdown.
    return nullptr;
  }
  cef_request_context_settings_t settings = {};
  settings.size = sizeof(settings);
  settings.persist_session_cookies = 0;
  if (!key.empty() && key != "ephemeral") {
    NSString* dir = [RootCachePath()
        stringByAppendingPathComponent:[NSString
                                           stringWithUTF8String:key.c_str()]];
    SeedPrivacyPrefs(dir);
    SetCefString(&settings.cache_path, dir);
  }
  auto* handler = new ContextHandler();
  InitStatic(handler->handler);
  handler->handler.on_request_context_initialized =
      OnRequestContextInitialized;
  handler->key = key;
  handler->createdMs = NowMs();
  cef_request_context_t* ctx =
      gCef.create_context(&settings, &handler->handler);
  gCef.utf16_clear(&settings.cache_path);
  if (ctx) {
    gContexts[key] = ctx;
  }
  return ctx;
}

// Creates the store's context if needed; true once CEF finished
// initializing it.
bool IsContextReady(NSString* aStore) {
  if (!ContextFor(aStore)) {
    return false;
  }
  return gReadyContexts.count(ContextKey(aStore)) > 0;
}

NSArray* CefContextsJson() {
  NSMutableArray* out = [NSMutableArray array];
  for (auto& [key, ctx] : gContexts) {
    [out addObject:@{
      @"key" : [NSString stringWithUTF8String:key.c_str()],
      @"cachePath" : FromUserFree(ctx->get_cache_path(ctx)),
    }];
  }
  return out;
}

// ---------------------------------------------------------------------------
// Alerts (gate 10).

NSArray* TextsIn(NSView* aView) {
  NSMutableArray* out = [NSMutableArray array];
  for (NSView* sub in [aView subviews]) {
    if ([sub isKindOfClass:[NSButton class]]) {
      continue;
    }
    if ([sub isKindOfClass:[NSTextField class]]) {
      NSString* s = [(NSTextField*)sub stringValue];
      if ([s length]) {
        [out addObject:s];
      }
    }
    [out addObjectsFromArray:TextsIn(sub)];
  }
  return out;
}

void ButtonsIn(NSView* aView, NSMutableArray* aOut) {
  for (NSView* sub in [aView subviews]) {
    if ([sub isKindOfClass:[NSButton class]] &&
        [[(NSButton*)sub title] length]) {
      [aOut addObject:sub];
    }
    ButtonsIn(sub, aOut);
  }
}

bool IsAlertWindow(NSWindow* aWin) {
  NSString* cls = NSStringFromClass([aWin class]);
  return [cls rangeOfString:@"Alert"].location != NSNotFound ||
         ([aWin isSheet] && [aWin isVisible]);
}

NSDictionary* DescribeWindow(NSWindow* aWin) {
  NSMutableArray* buttons = [NSMutableArray array];
  ButtonsIn([aWin contentView], buttons);
  NSMutableArray* titles = [NSMutableArray array];
  for (NSButton* b in buttons) {
    [titles addObject:[b title]];
  }
  return @{
    @"class" : NSStringFromClass([aWin class]),
    @"title" : [aWin title] ?: @"",
    @"visible" : @([aWin isVisible]),
    @"level" : @([aWin level]),
    @"sheet" : @([aWin isSheet]),
    @"sheetParent" : [aWin sheetParent]
        ? NSStringFromClass([[aWin sheetParent] class])
        : @"",
    @"isModalWindow" : @([NSApp modalWindow] == aWin),
    @"texts" : TextsIn([aWin contentView]),
    @"buttons" : titles,
  };
}

uint32_t DismissAlerts(bool aLog) {
  uint32_t closed = 0;
  for (NSWindow* win in [NSApp windows]) {
    if (![win isVisible] || !IsAlertWindow(win)) {
      continue;
    }
    if (aLog) {
      if (!gAlertLog) {
        gAlertLog = [[NSMutableArray alloc] init];
      }
      NSMutableDictionary* d = [[DescribeWindow(win) mutableCopy] autorelease];
      d[@"t"] = @(NowMs());
      d[@"modalSession"] = @([NSApp modalWindow] != nil);
      [gAlertLog addObject:d];
    }
    NSMutableArray* buttons = [NSMutableArray array];
    ButtonsIn([win contentView], buttons);
    if ([buttons count]) {
      [(NSButton*)buttons[0] performClick:nil];
      closed++;
    }
  }
  return closed;
}

NSTimer* gAlertTimer = nil;

// ---------------------------------------------------------------------------
// Shutdown (gate 4).

NSDictionary* gShutdownReport = nil;

}  // namespace

NSDictionary* DoShutdown(NSString* aReason, bool aDeferCef) {
  if (gState != CefState::Ready || gDeferredShutdown) {
    return gShutdownReport ?: @{@"error" : @"not running"};
  }
  NSMutableDictionary* r = [NSMutableDictionary dictionary];
  r[@"reason"] = aReason;
  r[@"helpersBefore"] = HelperProcesses();
  r[@"openBrowsersBefore"] = @(gOpenBrowsers);
  r[@"tabsBefore"] = @(gTabs ? gTabs->Length() : 0);
  // Why a close might not finish: CEF is only pumped below when DoShutdown
  // isn't running inside a CEF callback.
  r[@"inWorkAtStart"] = @(gInWork);
  r[@"inNestAtStart"] = @(gInNest);
  gShuttingDown = true;
  double t0 = NowMs();
  NSInteger doCloseBefore = [gHandlerCalls[@"DoClose"] integerValue];
  // Downloads still running stop first, so none holds its browser open:
  // started ones are cancelled, and an unanswered destination request
  // (Chromium waiting on Firefox's Save dialog; those carry no tab, so
  // tab 0) is answered with no path, which drops the download.
  CancelPendingForTab(0);
  // cancel() can call OnDownloadUpdated at once, which erases the record,
  // so the callbacks are gathered (with a reference each) before any runs.
  std::vector<cef_download_item_callback_t*> cancels;
  for (auto& [dl, download] : gChromiumDownloads) {
    download.mCancelled = true;
    if (download.mCallback) {
      download.mCallback->base.add_ref(&download.mCallback->base);
      cancels.push_back(download.mCallback);
    }
  }
  for (cef_download_item_callback_t* cb : cancels) {
    cb->cancel(cb);
    Rel(cb);
  }
  r[@"downloadsCancelled"] = @(cancels.size());
  // Each tab closes as DestroyTab closes it: ask Chromium to close the
  // browser, then take its host view out of the window at once. Chromium
  // finishes the close (OnBeforeClose) only once CEF's own view deallocates,
  // so waiting with the views still in place never ends, and CefShutdown
  // with live browsers trips a Chromium CHECK (SIGTRAP) as the app exits.
  //
  // The teardown runs in its own autorelease pool. Taking a view that holds
  // the window's first responder out of the window makes AppKit retain and
  // autorelease it, and the pool around this shutdown observer drains only
  // after DoShutdown returns, so the view (and with it OnBeforeClose) would
  // outlive the wait below. DestroyTab doesn't see this because the run
  // loop drains its pool right after it returns. Focus moves off the page
  // first, as DestroyTab does, so the view isn't first responder at all.
  // Weak references to the views each close waits on: whether they really
  // deallocate says whether the wait below can end at all.
  NSHashTable* hostViews = [NSHashTable weakObjectsHashTable];
  NSHashTable* cefViews = [NSHashTable weakObjectsHashTable];
  // allObjects retains what it returns, so it is read in its own pool, or
  // counting would keep the views alive.
  auto alive = [](NSHashTable* aTable) {
    NSUInteger n = 0;
    @autoreleasepool {
      n = [[aTable allObjects] count];
    }
    return @(n);
  };
  NSMutableArray* tabViews = [NSMutableArray array];
  @autoreleasepool {
    if (gTabs) {
      for (auto& entry : *gTabs) {
        CancelPendingForTab(entry.mId);
        NSView* child = entry.mChildView;
        if (entry.mHost) {
          [hostViews addObject:entry.mHost];
          NSWindow* window = [entry.mHost window];
          NSMutableArray* subs = [NSMutableArray array];
          for (NSView* sub in [entry.mHost subviews]) {
            [cefViews addObject:sub];
            [subs addObject:@{
              @"class" : NSStringFromClass([sub class]),
              @"retainCount" : @([sub retainCount]),
            }];
          }
          [tabViews addObject:@{
            @"id" : @(entry.mId),
            @"hasSuperview" : @([entry.mHost superview] != nil),
            @"hasWindow" : @(window != nil),
            @"windowVisible" : @([window isVisible]),
            @"focused" : @(IsEntryFocused(entry)),
            @"hostRetainCount" : @([entry.mHost retainCount]),
            @"subviews" : subs,
          }];
        }
        if (child && IsEntryFocused(entry)) {
          [[child window] makeFirstResponder:child];
        }
        CancelHeldPosts(entry.mId);
        if (entry.mBrowser) {
          if (cef_browser_host_t* host =
                  entry.mBrowser->get_host(entry.mBrowser)) {
            host->close_browser(host, 1);
            Rel(host);
          }
        }
        Rel(entry.mBrowser);
        entry.mBrowser = nullptr;
        [entry.mHost removeFromSuperview];
        [entry.mHost release];
        entry.mHost = nil;
        [entry.mStore release];
        entry.mStore = nil;
        if (child) {
          SetWindowHoles(child, &kChromiumHoleOwner, {});
        }
      }
      gTabs = nullptr;
    }
  }
  // Browsers no tab owns (one whose tab was destroyed mid-close, or one
  // Chromium opened itself) close too.
  int untracked = 0;
  for (auto& [bid, browser] : gLiveBrowsers) {
    if (cef_browser_host_t* host = browser->get_host(browser)) {
      host->close_browser(host, 1);
      Rel(host);
      untracked++;
    }
  }
  r[@"liveBrowsersClosed"] = @(untracked);
  // Pump CEF at every turn of the spin, not only when its own timer fires,
  // so the closes finish as soon as Chromium can finish them. Not while
  // DoShutdown runs inside a CEF callback: CEF's pump isn't reentrant.
  r[@"tabViews"] = tabViews;
  r[@"hostViewsAliveAfterTeardown"] = alive(hostViews);
  r[@"cefViewsAliveAfterTeardown"] = alive(cefViews);
  double end = NowMs() + 2000;
  int spinPumps = 0;
  int spinTurns = 0;
  SpinEventLoopUntil("WhimsyChromium::CloseAll"_ns,
                     [end, &spinPumps, &spinTurns] {
    spinTurns++;
    if (gOpenBrowsers > 0 && !gInWork && gCef.do_message_loop_work) {
      spinPumps++;
      gInWork = true;
      gCef.do_message_loop_work();
      gInWork = false;
    }
    return gOpenBrowsers <= 0 || NowMs() >= end;
  });
  r[@"closeBrowsersMs"] = @(NowMs() - t0);
  r[@"openBrowsersAfterClose"] = @(gOpenBrowsers);
  r[@"spinTurns"] = @(spinTurns);
  r[@"spinPumps"] = @(spinPumps);
  r[@"hostViewsAliveAfterSpin"] = alive(hostViews);
  r[@"cefViewsAliveAfterSpin"] = alive(cefViews);
  if (gDownloadLog.count) {
    NSUInteger n = std::min<NSUInteger>(gDownloadLog.count, 20);
    r[@"downloadLog"] = [gDownloadLog
        subarrayWithRange:NSMakeRange(gDownloadLog.count - n, n)];
  }
  r[@"doCloseCalls"] =
      @([gHandlerCalls[@"DoClose"] integerValue] - doCloseBefore);
  for (auto& [bid, browser] : gLiveBrowsers) {
    Rel(browser);
  }
  gLiveBrowsers.clear();
  for (auto& [dl, download] : gChromiumDownloads) {
    Rel(download.mCallback);
  }
  gChromiumDownloads.clear();
  gRequestedDownloads.clear();
  gEvalPromises.clear();
  gEvalReads.clear();
  for (auto& [key, ctx] : gContexts) {
    RelContext(ctx);
  }
  gContexts.clear();
  gReadyContexts.clear();
  for (int i = 0; i < 10; i++) {
    gInWork = true;
    gCef.do_message_loop_work();
    gInWork = false;
  }
  if (gPumpTimer) {
    gPumpTimer->Cancel();
    gPumpTimer = nullptr;
  }
  if (aDeferCef) {
    // At quit, CefShutdown waits for XPCOM shutdown, after the app shell
    // stops: from then on no native event or timer runs, so nothing Chromium
    // queued with AppKit (a delayed perform on one of its views) can fire
    // after CefShutdown freed what it points to (a crash on the way out).
    gDeferredShutdown = [r retain];
    gDeferredReason = [aReason retain];
    gDeferredStart = t0;
    return r;
  }
  return FinishShutdown(r, aReason, t0);
}

// The end of DoShutdown: CefShutdown, then the report.
NSDictionary* FinishShutdown(NSMutableDictionary* r, NSString* aReason,
                             double t0) {
  // A browser that still hasn't closed can't go through CefShutdown:
  // Chromium CHECKs that every browser is gone, which crashes the app
  // (SIGTRAP) on its way out. The process is exiting anyway, so CEF is left
  // running and its helpers exit when the browser process does. This is a
  // deliberate leak, and the report says so.
  gFinishingShutdown = true;
  if (gPumpTimer) {
    gPumpTimer->Cancel();
    gPumpTimer = nullptr;
  }
  bool skipShutdown = gOpenBrowsers > 0;
  r[@"cefShutdownSkipped"] = @(skipShutdown);
  double s0 = NowMs();
  if (!skipShutdown) {
    gCef.shutdown();
  }
  double shutdownMs = NowMs() - s0;
  gState = CefState::ShutDown;
  r[@"cefShutdownMs"] = @(shutdownMs);
  // Helpers exit on their own once the browser process lets go (with
  // CefShutdown skipped, only when this process exits).
  double h0 = NowMs();
  NSDictionary* status = HelpersSeenStatus();
  while (!skipShutdown && [status[@"alive"] intValue] > 0 &&
         NowMs() - h0 < 3000) {
    usleep(50 * 1000);
    status = HelpersSeenStatus();
  }
  r[@"helpersExitWaitMs"] = @(NowMs() - h0);
  r[@"helpersAfter"] = status;
  r[@"totalMs"] = @(NowMs() - t0);
  // Gate 11: CefShutdown finalizes the net log; keep a copy where the
  // profile's deletion can't take it.
  if (gNetLogPath) {
    NSString* copy = [NSTemporaryDirectory()
        stringByAppendingPathComponent:@"whimsy-cef-netlog.json"];
    NSFileManager* fm = [NSFileManager defaultManager];
    [fm removeItemAtPath:copy error:nil];
    if ([fm copyItemAtPath:gNetLogPath toPath:copy error:nil]) {
      r[@"netLogCopy"] = copy;
    }
  }
  gShutdownReport = [r retain];
  NSString* json = ToJSON(r);
  fprintf(stderr,
          "WHIMSY-CEF: CefShutdown took %.0f ms (%s); helpers alive after "
          "%.0f ms: %d of %d seen; %s\n",
          shutdownMs, [aReason UTF8String], NowMs() - h0,
          [status[@"alive"] intValue], [status[@"seen"] intValue],
          [json UTF8String]);
  [json writeToFile:[NSTemporaryDirectory()
                        stringByAppendingPathComponent:
                            @"whimsy-cef-shutdown.json"]
         atomically:YES
           encoding:NSUTF8StringEncoding
              error:nil];
  return r;
}

namespace {

void UpdateHoles(NSView* aChildView) {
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
  SetWindowHoles(aChildView, &kChromiumHoleOwner, std::move(holes));
}

bool IsEntryFocused(const TabEntry& aEntry) {
  if (!aEntry.mHost) {
    return false;
  }
  NSResponder* first = [[aEntry.mHost window] firstResponder];
  return [first isKindOfClass:[NSView class]] &&
         [(NSView*)first isDescendantOf:aEntry.mHost];
}

bool FindFocusedTab(NSWindow* aWindow, NSView** aChildView,
                    const std::vector<ReservedShortcut>** aShortcuts) {
  CountCall(@"KeyMonitor");
  if (!gTabs) {
    return false;
  }
  for (const auto& entry : *gTabs) {
    if (entry.mVisible && entry.mChildView &&
        [entry.mChildView window] == aWindow && IsEntryFocused(entry)) {
      CountCall(@"KeyMonitorFocused");
      *aChildView = entry.mChildView;
      *aShortcuts = &entry.mReservedShortcuts;
      return true;
    }
  }
  return false;
}

bool OnPageClick(NSView* aHit) {
  if (gTabs) {
    for (const auto& entry : *gTabs) {
      if (entry.mVisible && entry.mHost &&
          [aHit isDescendantOf:entry.mHost] && IsEntryFocused(entry)) {
        NotifyListener(entry.mId, @"page-focus", @"");
        return true;
      }
    }
  }
  return false;
}

cef_browser_host_t* HostOf(TabEntry* aEntry) {
  return aEntry && aEntry->mBrowser
             ? aEntry->mBrowser->get_host(aEntry->mBrowser)
             : nullptr;
}

cef_frame_t* MainFrameOf(TabEntry* aEntry) {
  return aEntry && aEntry->mBrowser
             ? aEntry->mBrowser->get_main_frame(aEntry->mBrowser)
             : nullptr;
}

// One implementation for Edit-menu commands and declined native shortcuts.
// Resolve the focused frame at delivery time (including a focused iframe).
nsresult RunFrameEdit(TabEntry& aEntry, NSString* aCommand) {
  cef_frame_t* frame = aEntry.mBrowser
      ? aEntry.mBrowser->get_focused_frame(aEntry.mBrowser) : nullptr;
  if (!frame) {
    frame = MainFrameOf(&aEntry);
  }
  if (!frame) {
    return NS_ERROR_NOT_AVAILABLE;
  }
  nsresult rv = NS_OK;
  if ([aCommand isEqualToString:@"undo"]) {
    frame->undo(frame);
  } else if ([aCommand isEqualToString:@"redo"]) {
    frame->redo(frame);
  } else if ([aCommand isEqualToString:@"cut"]) {
    frame->cut(frame);
  } else if ([aCommand isEqualToString:@"copy"]) {
    frame->copy(frame);
  } else if ([aCommand isEqualToString:@"paste"]) {
    frame->paste(frame);
  } else if ([aCommand isEqualToString:@"pasteNoFormatting"]) {
    frame->paste_and_match_style(frame);
  } else if ([aCommand isEqualToString:@"delete"]) {
    frame->del(frame);
  } else if ([aCommand isEqualToString:@"selectAll"]) {
    frame->select_all(frame);
  } else {
    rv = NS_ERROR_INVALID_ARG;
  }
  Rel(frame);
  return rv;
}

// W32 gaps: the renderer process that hosts a tab's main frame, for the
// tab unloader. CEF names no process for a browser, and its frame
// identifiers are only documented as unique, so a match is accepted only
// when two independent sources agree:
//  - the main frame's identifier reads "<child id>-<token>", the child id
//    in uppercase hex (CEF's frame_util prints it with %X), and exactly one
//    renderer helper was launched with that --renderer-client-id, or
//  - Chromium's task manager reports the tab's memory, and exactly one
//    renderer helper's footprint is that close to it.
// When both are available they must name the same process. Anything else
// reports no process (pid 0), as before.
int ChildIdFromFrameIdentifier(NSString* aIdentifier) {
  NSRange dash = [aIdentifier rangeOfString:@"-"];
  if (dash.location == NSNotFound || dash.location == 0) {
    return 0;
  }
  NSString* head = [aIdentifier substringToIndex:dash.location];
  NSCharacterSet* nonHex =
      [[NSCharacterSet characterSetWithCharactersInString:@"0123456789ABCDEFabcdef"]
          invertedSet];
  if (head.length > 7 ||
      [head rangeOfCharacterFromSet:nonHex].location != NSNotFound) {
    return 0;
  }
  unsigned int childId = 0;
  if (![[NSScanner scannerWithString:head] scanHexInt:&childId]) {
    return 0;
  }
  return int(childId);
}

struct RendererHelper {
  pid_t mPid;
  int mClientId;
  uint64_t mFootprint;
};

std::vector<RendererHelper> RendererHelpers() {
  std::vector<RendererHelper> out;
  for (NSDictionary* helper in HelperProcesses()) {
    if (![helper[@"type"] isEqual:@"renderer"]) {
      continue;
    }
    pid_t pid = [helper[@"pid"] intValue];
    int client = 0;
    for (NSString* arg in ProcArgs(pid)) {
      if ([arg hasPrefix:@"--renderer-client-id="]) {
        client = [[arg substringFromIndex:21] intValue];
      }
    }
    rusage_info_v2 ru = {};
    uint64_t footprint = 0;
    if (proc_pid_rusage(pid, RUSAGE_INFO_V2,
                        reinterpret_cast<rusage_info_t*>(&ru)) == 0) {
      footprint = ru.ri_phys_footprint;
    }
    out.push_back(RendererHelper{pid, client, footprint});
  }
  return out;
}

// The task manager's memory for the browser's task, or -1.
int64_t TaskMemoryForBrowser(int aBrowserId) {
  if (!aBrowserId || !gCef.task_manager_get) {
    return -1;
  }
  cef_task_manager_t* tm = gCef.task_manager_get();
  if (!tm) {
    return -1;
  }
  int64_t memory = -1;
  int64_t task = tm->get_task_id_for_browser_id(tm, aBrowserId);
  if (task >= 0) {
    cef_task_info_t info = {};
    info.size = sizeof(info);
    if (tm->get_task_info(tm, task, &info)) {
      memory = info.memory;
    }
    gCef.utf16_clear(&info.title);
  }
  Rel(tm);
  return memory;
}

bool FootprintsAgree(uint64_t aA, uint64_t aB) {
  uint64_t diff = aA > aB ? aA - aB : aB - aA;
  uint64_t larger = std::max(aA, aB);
  return diff <= std::max<uint64_t>(32ull << 20, larger * 3 / 10);
}

bool IsRendererHelper(pid_t aPid, int aClientId) {
  bool renderer = false;
  int client = 0;
  for (NSString* arg in ProcArgs(aPid)) {
    if ([arg isEqualToString:@"--type=renderer"]) {
      renderer = true;
    } else if ([arg hasPrefix:@"--renderer-client-id="]) {
      client = [[arg substringFromIndex:21] intValue];
    }
  }
  return renderer && (!aClientId || client == aClientId);
}

// How the last RendererPidFor() decided, for tabActivity()'s "why" (a test
// that finds no process says which source failed).
NSDictionary* gRendererPidWhy = nil;

void NoteRendererPidWhy(NSDictionary* aWhy) {
  [gRendererPidWhy release];
  gRendererPidWhy = [aWhy retain];
}

pid_t RendererPidFor(TabEntry* aEntry) {
  cef_frame_t* frame = MainFrameOf(aEntry);
  NSString* identifier =
      frame ? FromUserFree(frame->get_identifier(frame)) : @"";
  Rel(frame);
  int childId = ChildIdFromFrameIdentifier(identifier);
  if (aEntry->mRendererPid && childId == aEntry->mRendererChildId &&
      IsRendererHelper(aEntry->mRendererPid, childId)) {
    NoteRendererPidWhy(@{@"cached" : @YES, @"childId" : @(childId)});
    return aEntry->mRendererPid;
  }
  aEntry->mRendererPid = 0;
  aEntry->mRendererChildId = 0;
  std::vector<RendererHelper> helpers = RendererHelpers();
  pid_t byId = 0;
  int idMatches = 0;
  if (childId) {
    int& matches = idMatches;
    for (const auto& helper : helpers) {
      if (helper.mClientId == childId) {
        byId = helper.mPid;
        matches++;
      }
    }
    if (matches != 1) {
      byId = 0;
    }
  }
  int64_t memory = TaskMemoryForBrowser(aEntry->mBrowserId);
  pid_t byMemory = 0;
  bool memoryAgrees = false;
  int memoryMatches = 0;
  if (memory > 0) {
    int& matches = memoryMatches;
    for (const auto& helper : helpers) {
      if (FootprintsAgree(helper.mFootprint, uint64_t(memory))) {
        matches++;
        byMemory = helper.mPid;
        if (helper.mPid == byId) {
          memoryAgrees = true;
        }
      }
    }
    if (matches != 1) {
      byMemory = 0;
    }
  }
  pid_t pid = 0;
  if (byId && (memory <= 0 || memoryAgrees)) {
    pid = byId;
  } else if (!byId && byMemory) {
    pid = byMemory;
  }
  if (pid) {
    aEntry->mRendererPid = pid;
    aEntry->mRendererChildId = byId ? childId : 0;
  }
  uint64_t idFootprint = 0;
  for (const auto& helper : helpers) {
    if (byId && helper.mPid == byId) {
      idFootprint = helper.mFootprint;
    }
  }
  NoteRendererPidWhy(@{
    @"frameId" : identifier ?: @"",
    @"childId" : @(childId),
    @"renderers" : @(helpers.size()),
    @"idMatches" : @(idMatches),
    @"byId" : @(byId),
    @"idFootprint" : @(idFootprint),
    @"taskMemory" : @(memory),
    @"memoryMatches" : @(memoryMatches),
    @"memoryAgrees" : @(memoryAgrees),
    @"pid" : @(pid),
  });
  return pid;
}

NSArray* ViewTree(NSView* aView, int aDepth) {
  NSMutableArray* out = [NSMutableArray array];
  if (aDepth > 4) {
    return out;
  }
  for (NSView* sub in [aView subviews]) {
    [out addObject:@{
      @"class" : NSStringFromClass([sub class]),
      @"frame" : NSStringFromRect([sub frame]),
      @"hidden" : @([sub isHidden]),
      @"layer" : @([sub wantsLayer]),
      @"children" : ViewTree(sub, aDepth + 1),
    }];
  }
  return out;
}

// ---------------------------------------------------------------------------
// Gate 6: keychain matching, in a throwaway keychain file.

#pragma clang diagnostic push
#pragma clang diagnostic ignored "-Wdeprecated-declarations"

NSString* FindGeneric(SecKeychainRef aKc, NSString* aService,
                      NSString* aAccount) {
  NSMutableDictionary* q = [NSMutableDictionary dictionary];
  q[(id)kSecClass] = (id)kSecClassGenericPassword;
  q[(id)kSecMatchSearchList] = @[ (id)aKc ];
  q[(id)kSecReturnData] = @YES;
  q[(id)kSecReturnAttributes] = @YES;
  q[(id)kSecMatchLimit] = (id)kSecMatchLimitOne;
  if (aService) {
    q[(id)kSecAttrService] = aService;
  }
  if (aAccount) {
    q[(id)kSecAttrAccount] = aAccount;
  }
  CFTypeRef result = nullptr;
  OSStatus st = SecItemCopyMatching((CFDictionaryRef)q, &result);
  if (st != errSecSuccess || !result) {
    return [NSString stringWithFormat:@"status %d", int(st)];
  }
  NSDictionary* attrs = (NSDictionary*)result;
  NSData* data = attrs[(id)kSecValueData];
  NSString* out = [NSString
      stringWithFormat:@"found svc=%@ acct=%@ data=%@",
                       attrs[(id)kSecAttrService] ?: @"(none)",
                       attrs[(id)kSecAttrAccount] ?: @"(none)",
                       data ? [[[NSString alloc]
                                  initWithData:data
                                      encoding:NSUTF8StringEncoding]
                                  autorelease]
                            : @""];
  CFRelease(result);
  return out;
}

OSStatus AddGeneric(SecKeychainRef aKc, NSString* aService, NSString* aAccount,
                    NSString* aSecret) {
  NSMutableDictionary* q = [NSMutableDictionary dictionary];
  q[(id)kSecClass] = (id)kSecClassGenericPassword;
  q[(id)kSecUseKeychain] = (id)aKc;
  if (aService) {
    q[(id)kSecAttrService] = aService;
  }
  q[(id)kSecAttrAccount] = aAccount;
  q[(id)kSecValueData] = [aSecret dataUsingEncoding:NSUTF8StringEncoding];
  return SecItemAdd((CFDictionaryRef)q, nullptr);
}

NSDictionary* RunKeychainProbe(NSString* aDir) {
  NSMutableDictionary* out = [NSMutableDictionary dictionary];
  CFArrayRef before = nullptr;
  SecKeychainCopySearchList(&before);
  out[@"searchListBefore"] = @(before ? CFArrayGetCount(before) : -1);
  NSString* path = [aDir stringByAppendingPathComponent:
                             [NSString stringWithFormat:@"spike-%d.keychain",
                                                        int(getpid())]];
  [[NSFileManager defaultManager] removeItemAtPath:path error:nil];
  SecKeychainRef kc = nullptr;
  const char* pw = "whimsy-spike";
  OSStatus st = SecKeychainCreate([path fileSystemRepresentation],
                                  UInt32(strlen(pw)), pw, false, nullptr, &kc);
  out[@"create"] = @(int(st));
  if (st != errSecSuccess || !kc) {
    if (before) CFRelease(before);
    return out;
  }
  CFArrayRef after = nullptr;
  SecKeychainCopySearchList(&after);
  out[@"searchListAfter"] = @(after ? CFArrayGetCount(after) : -1);
  out[@"searchListUnchanged"] =
      @(before && after && CFEqual(before, after));

  // Gecko's item (KeychainSecret.cpp: kSecClass + kSecAttrAccount only).
  NSString* geckoLabel = @"Whimsy Encrypted Storage";
  out[@"addGeckoStyle"] = @(int(AddGeneric(kc, nil, geckoLabel, @"gecko")));
  // What Chromium's os_crypt looks up (service + account), against it.
  NSString* svc = @"Whimsy Chromium Safe Storage";
  out[@"chromiumLookupOfGeckoItem"] = FindGeneric(kc, svc, geckoLabel);
  out[@"chromiumLookupEmptyService"] = FindGeneric(kc, @"", geckoLabel);
  out[@"accountOnlyLookup"] = FindGeneric(kc, nil, geckoLabel);
  // Chromium's own item, and whether Gecko's account-only query collides.
  out[@"addChromiumStyle"] =
      @(int(AddGeneric(kc, svc, @"Whimsy Chromium", @"chromium")));
  out[@"chromiumLookupOwnItem"] = FindGeneric(kc, svc, @"Whimsy Chromium");
  out[@"geckoLookupStillGecko"] = FindGeneric(kc, nil, geckoLabel);
  // The one shared item: service = Chromium's service, account = Gecko's
  // label. Both lookups would then need to agree on it.
  NSString* sharedSvc = @"Whimsy Safe Storage";
  out[@"addShared"] =
      @(int(AddGeneric(kc, sharedSvc, @"Whimsy Shared", @"shared")));
  out[@"sharedChromiumLookup"] =
      FindGeneric(kc, sharedSvc, @"Whimsy Shared");
  out[@"sharedGeckoAccountOnly"] = FindGeneric(kc, nil, @"Whimsy Shared");
  // Who would own the item's ACL: CEF's os_crypt runs in the browser
  // process, which is Whimsy itself.
  out[@"processPath"] = [[NSBundle mainBundle] executablePath] ?: @"";
  SecKeychainDelete(kc);
  CFRelease(kc);
  [[NSFileManager defaultManager] removeItemAtPath:path error:nil];
  if (before) CFRelease(before);
  if (after) CFRelease(after);
  return out;
}

#pragma clang diagnostic pop

NSString* JSStringLiteral(NSString* aStr) {
  NSData* data = [NSJSONSerialization dataWithJSONObject:@[ aStr ?: @"" ]
                                                 options:0
                                                   error:nil];
  NSString* arr = [[[NSString alloc] initWithData:data
                                         encoding:NSUTF8StringEncoding]
      autorelease];
  return [arr substringWithRange:NSMakeRange(1, [arr length] - 2)];
}

}  // namespace

// ---------------------------------------------------------------------------
// XPCOM.

namespace whimsy {

NS_IMPL_ISUPPORTS(nsWhimsyChromium, nsIWhimsyEngineTab, nsIWhimsyChromiumSpike)

NS_IMETHODIMP
nsWhimsyChromium::GetEngine(nsACString& aOut) {
  aOut.AssignLiteral("chromium");
  return NS_OK;
}

NS_IMETHODIMP
nsWhimsyChromium::Available(mozIDOMWindowProxy* aWindow, bool* aOut) {
  NS_ENSURE_ARG_POINTER(aOut);
  *aOut = false;
  if (!XRE_IsParentProcess() || gfxPlatform::IsHeadless() ||
      gState == CefState::Failed || gState == CefState::ShutDown) {
    return NS_OK;
  }
  NSString* binary = [FrameworkDir()
      stringByAppendingPathComponent:@"Chromium Embedded Framework"];
  if (![[NSFileManager defaultManager] fileExistsAtPath:binary] ||
      ![[NSFileManager defaultManager] fileExistsAtPath:HelperPath()]) {
    return NS_OK;
  }
  if (aWindow && ChildViewForWindow(aWindow) == nil) {
    return NS_OK;
  }
  *aOut = true;
  return NS_OK;
}

NS_IMETHODIMP
nsWhimsyChromium::CreateTab(mozIDOMWindowProxy* aWindow,
                            const nsAString& aDataStoreId,
                            const nsAString& aLayerMode,
                            nsIWhimsyEngineTabListener* aListener,
                            uint32_t* aOutId) {
  NS_OBJC_BEGIN_TRY_BLOCK_RETURN;
  NS_ENSURE_ARG_POINTER(aOutId);
  *aOutId = 0;
  if (!XRE_IsParentProcess() || gfxPlatform::IsHeadless() || !EnsureCef()) {
    return NS_ERROR_NOT_AVAILABLE;
  }
  NSView* childView = ChildViewForWindow(aWindow);
  if (!childView) {
    return NS_ERROR_NOT_AVAILABLE;
  }
  if (!gTabs) {
    gTabs = new nsTArray<TabEntry>();
  }
  EnsureKeyMonitor(FindFocusedTab);
  EnsurePageClickMonitor(OnPageClick);

  NSString* store = nsCocoaUtils::ToNSString(aDataStoreId);
  cef_request_context_t* ctx = ContextFor(store);
  if (ctx && !gReadyContexts.count(ContextKey(store))) {
    // CreateBrowserSync would return null: the caller waits for
    // contextReady(store) first.
    gStats[@"lastCreateTabError"] = @"request context not initialized yet";
    return NS_ERROR_NOT_AVAILABLE;
  }
  bool below = aLayerMode.EqualsLiteral("below");
  WhimsyChromiumHost* host =
      [[WhimsyChromiumHost alloc] initWithFrame:NSMakeRect(0, 0, 10, 10)];
  host.autoresizingMask = NSViewNotSizable;
  if (below) {
    EnsureChildViewHitTestInstalled(childView);
    NSView* parent = [childView superview] ?: childView;
    if (parent != childView) {
      [parent addSubview:host positioned:NSWindowBelow relativeTo:childView];
    } else {
      [childView addSubview:host];
    }
  } else {
    [childView addSubview:host];
  }

  uint32_t newId = gNextId++;
  TabEntry entry;
  entry.mId = newId;
  entry.mBelow = below;
  entry.mChildView = childView;
  entry.mHost = host;
  entry.mStore = [store retain];
  entry.mListener = aListener;
  entry.mRequestedStyle = gRequestedStyle;
  gTabs->AppendElement(std::move(entry));

  cef_window_info_t info = {};
  info.size = sizeof(info);
  info.parent_view = host;
  info.bounds = {0, 0, 10, 10};
  info.runtime_style = gRequestedStyle.EqualsLiteral("chrome")
                           ? CEF_RUNTIME_STYLE_CHROME
                       : gRequestedStyle.EqualsLiteral("default")
                           ? CEF_RUNTIME_STYLE_DEFAULT
                           : CEF_RUNTIME_STYLE_ALLOY;
  cef_browser_settings_t bs = {};
  bs.size = sizeof(bs);
  // Windowed CEF already defaults to white, but make opacity explicit in
  // both settings objects. Blink still supplies the document canvas colour
  // (including CSS color-scheme); no page CSS or forced-dark override.
  bs.background_color = CefColorSetARGB(255, 255, 255, 255);
  CefStr url(@"about:blank");
  if (ctx) {
    ctx->base.base.add_ref(&ctx->base.base);  // the call takes one
  }
  DisableWebContentsVibrancy();
  gCreatingId = newId;
  double t0 = NowMs();
  cef_browser_t* browser =
      gCef.create_browser_sync(&info, &gClient, url.get(), &bs, nullptr, ctx);
  double ms = NowMs() - t0;
  gCreatingId = 0;
  TabEntry* stored = FindEntry(newId);
  if (!browser || !stored) {
    if (stored) {
      [stored->mHost removeFromSuperview];
      [stored->mHost release];
      [stored->mStore release];
      gTabs->RemoveElementsBy(
          [newId](const TabEntry& e) { return e.mId == newId; });
    }
    Rel(browser);
    return NS_ERROR_FAILURE;
  }
  stored->mBrowser = browser;
  stored->mBrowserId = browser->get_identifier(browser);
  stored->mBackgroundColor = bs.background_color;
  stored->mWindowless = info.windowless_rendering_enabled != 0;
  cef_browser_host_t* browserHost = HostOf(stored);
  NSView* browserView = browserHost
      ? (NSView*)browserHost->get_window_handle(browserHost) : nil;
  if (browserView && browserView != host && [browserView isDescendantOf:host]) {
    // CEF may return an inner view. Resize its owning direct child, in the
    // host's coordinates, and let CEF lay out that child's descendants.
    while (browserView.superview != host) {
      browserView = browserView.superview;
    }
    host.browserView = browserView;
    browserView.frame = host.bounds;
    browserView.autoresizingMask = NSViewWidthSizable | NSViewHeightSizable;
  }
  Rel(browserHost);
  gStats[@"lastCreateBrowserMs"] = @(ms);
  *aOutId = newId;
  return NS_OK;
  NS_OBJC_END_TRY_BLOCK_RETURN(NS_ERROR_FAILURE);
}

NS_IMETHODIMP
nsWhimsyChromium::SetFrame(uint32_t aId, double aX, double aY, double aWidth,
                           double aHeight, double aRadius,
                           const nsAString& aExclusionsJson) {
  NS_OBJC_BEGIN_TRY_BLOCK_RETURN;
  TabEntry* entry = FindEntry(aId);
  if (!entry || !entry->mHost || !entry->mChildView) {
    return NS_ERROR_INVALID_ARG;
  }
  NSRect rectInChild =
      NSMakeRect(aX, aY, std::max(0.0, aWidth), std::max(0.0, aHeight));
  entry->mHoleInChild = rectInChild;
  ParseExclusions(aExclusionsJson, entry->mExclusionsInChild,
                  entry->mHitOnlyInChild);
  NSView* parent = [entry->mHost superview];
  NSRect frame = rectInChild;
  if (parent && parent != entry->mChildView) {
    frame = [entry->mChildView convertRect:rectInChild toView:parent];
  }
  [entry->mHost setFrame:frame];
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
nsWhimsyChromium::SetVisible(uint32_t aId, bool aVisible) {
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
nsWhimsyChromium::LoadURL(uint32_t aId, const nsAString& aURL) {
  TabEntry* entry = FindEntry(aId);
  cef_frame_t* frame = MainFrameOf(entry);
  if (!frame) {
    return NS_ERROR_INVALID_ARG;
  }
  CefStr url(nsCocoaUtils::ToNSString(aURL));
  frame->load_url(frame, url.get());
  Rel(frame);
  return NS_OK;
}

NS_IMETHODIMP
nsWhimsyChromium::LoadHTML(uint32_t aId, const nsAString& aHTML,
                           const nsAString& aBaseURL) {
  NSData* data =
      [nsCocoaUtils::ToNSString(aHTML) dataUsingEncoding:NSUTF8StringEncoding];
  NSString* url = [@"data:text/html;charset=utf-8;base64,"
      stringByAppendingString:[data base64EncodedStringWithOptions:0]];
  nsAutoString spec;
  AssignNS(spec, url);
  return LoadURL(aId, spec);
}

#define BROWSER_CALL(aId, aCall)          \
  TabEntry* entry = FindEntry(aId);        \
  if (!entry || !entry->mBrowser) {        \
    return NS_ERROR_INVALID_ARG;           \
  }                                        \
  cef_browser_t* b = entry->mBrowser;      \
  aCall;                                   \
  return NS_OK;

NS_IMETHODIMP
nsWhimsyChromium::GoBack(uint32_t aId) { BROWSER_CALL(aId, b->go_back(b)); }

NS_IMETHODIMP
nsWhimsyChromium::GoForward(uint32_t aId) {
  BROWSER_CALL(aId, b->go_forward(b));
}

NS_IMETHODIMP
nsWhimsyChromium::Reload(uint32_t aId) { BROWSER_CALL(aId, b->reload(b)); }

NS_IMETHODIMP
nsWhimsyChromium::Stop(uint32_t aId) { BROWSER_CALL(aId, b->stop_load(b)); }

NS_IMETHODIMP
nsWhimsyChromium::CanGoBack(uint32_t aId, bool* aOut) {
  BROWSER_CALL(aId, *aOut = b->can_go_back(b));
}

NS_IMETHODIMP
nsWhimsyChromium::CanGoForward(uint32_t aId, bool* aOut) {
  BROWSER_CALL(aId, *aOut = b->can_go_forward(b));
}

NS_IMETHODIMP
nsWhimsyChromium::IsLoading(uint32_t aId, bool* aOut) {
  BROWSER_CALL(aId, *aOut = b->is_loading(b));
}

#undef BROWSER_CALL

NS_IMETHODIMP
nsWhimsyChromium::Focus(uint32_t aId) {
  NS_OBJC_BEGIN_TRY_BLOCK_RETURN;
  TabEntry* entry = FindEntry(aId);
  cef_browser_host_t* host = HostOf(entry);
  if (!host) {
    return NS_ERROR_INVALID_ARG;
  }
  NSView* view = [[entry->mHost subviews] firstObject];
  if (view) {
    [[entry->mHost window] makeFirstResponder:view];
  }
  host->set_focus(host, 1);
  Rel(host);
  return NS_OK;
  NS_OBJC_END_TRY_BLOCK_RETURN(NS_ERROR_FAILURE);
}

NS_IMETHODIMP
nsWhimsyChromium::Blur(uint32_t aId) {
  NS_OBJC_BEGIN_TRY_BLOCK_RETURN;
  TabEntry* entry = FindEntry(aId);
  cef_browser_host_t* host = HostOf(entry);
  if (!host) {
    return NS_ERROR_INVALID_ARG;
  }
  host->set_focus(host, 0);
  Rel(host);
  if (IsEntryFocused(*entry) && entry->mChildView) {
    [[entry->mChildView window] makeFirstResponder:entry->mChildView];
  }
  return NS_OK;
  NS_OBJC_END_TRY_BLOCK_RETURN(NS_ERROR_FAILURE);
}

NS_IMETHODIMP
nsWhimsyChromium::IsFocused(uint32_t aId, bool* aOut) {
  TabEntry* entry = FindEntry(aId);
  if (!entry) {
    return NS_ERROR_INVALID_ARG;
  }
  *aOut = IsEntryFocused(*entry);
  return NS_OK;
}

NS_IMETHODIMP
nsWhimsyChromium::SetReservedShortcuts(uint32_t aId,
                                       const nsAString& aShortcutsJson) {
  TabEntry* entry = FindEntry(aId);
  if (!entry) {
    return NS_ERROR_INVALID_ARG;
  }
  entry->mReservedShortcuts = ParseReservedShortcuts(aShortcutsJson);
  return NS_OK;
}

// Runs aScript in aFrameKey's frame (the main frame when the key is empty)
// and resolves with its result. A key naming a frame this browser no longer
// has fails: the right-clicked document is gone, and the menu's rows must
// not act on another one instead. aTargeted gives the
// script whimsyContextTarget(): the element the last right-click there hit.
static nsresult EvaluateIn(uint32_t aId, const nsAString& aFrameKey,
                           const nsAString& aScript, bool aTargeted,
                           JSContext* aCx, Promise** aOutPromise) {
  NS_ENSURE_ARG_POINTER(aOutPromise);
  *aOutPromise = nullptr;
  TabEntry* entry = FindEntry(aId);
  if (!entry || !entry->mBrowser) {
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
  cef_frame_t* frame = nullptr;
  if (!aFrameKey.IsEmpty()) {
    CefStr key(nsCocoaUtils::ToNSString(aFrameKey));
    frame = entry->mBrowser->get_frame_by_identifier(entry->mBrowser,
                                                     key.get());
    if (frame && !frame->is_valid(frame)) {
      Rel(frame);
      frame = nullptr;
    }
    if (!frame) {
      return NS_ERROR_NOT_AVAILABLE;
    }
  } else if (!aTargeted) {
    uint32_t key = gNextEvalId++;
    gEvalPromises[key] = promise;
    if (EvaluateThroughDevTools(entry, key, aScript)) {
      promise.forget(aOutPromise);
      return NS_OK;
    }
    gEvalPromises.erase(key);
    frame = MainFrameOf(entry);
  } else {
    frame = MainFrameOf(entry);
  }
  if (!frame) {
    return NS_ERROR_NOT_AVAILABLE;
  }
  uint32_t key = gNextEvalId++;
  gEvalPromises[key] = promise;
  // Whimsy's own expression (the context menu's) runs as written, which
  // a page's CSP can't refuse as it can eval().
  NSString* run =
      aTargeted
          ? [NSString
                stringWithFormat:
                    @"const whimsyContextTarget=()=>window.__whimsyFrame?"
                    @"window.__whimsyFrame.target():null;"
                    @"try{r=await (\n%@\n)}catch(x){e=String(x)}",
                    nsCocoaUtils::ToNSString(aScript)]
          : [NSString
                stringWithFormat:
                    @"try{r=await (0,eval)(%@)}catch(x){e=String(x)}",
                    JSStringLiteral(nsCocoaUtils::ToNSString(aScript))];
  NSString* code = [NSString
      stringWithFormat:
          @"(async()=>{let r,e;%@"
          @"let s=typeof r==='string'?r:(r===undefined||r===null)?'':"
          @"JSON.stringify(r);console.log(%@+%u+':'+JSON.stringify({r:s,e}))"
          @"})()",
          run, JSStringLiteral(kEvalPrefix), key];
  RunScriptInFrame(frame, code);
  Rel(frame);
  promise.forget(aOutPromise);
  return NS_OK;
}

NS_IMETHODIMP
nsWhimsyChromium::Evaluate(uint32_t aId, const nsAString& aScript,
                           JSContext* aCx, Promise** aOutPromise) {
  NS_OBJC_BEGIN_TRY_BLOCK_RETURN;
  return EvaluateIn(aId, u""_ns, aScript, false, aCx, aOutPromise);
  NS_OBJC_END_TRY_BLOCK_RETURN(NS_ERROR_FAILURE);
}

// W32 gaps: the context menu's rows act on the frame it opened in.
NS_IMETHODIMP
nsWhimsyChromium::EvaluateInFrame(uint32_t aId, const nsAString& aFrame,
                                  const nsAString& aScript, JSContext* aCx,
                                  Promise** aOutPromise) {
  NS_OBJC_BEGIN_TRY_BLOCK_RETURN;
  return EvaluateIn(aId, aFrame, aScript, true, aCx, aOutPromise);
  NS_OBJC_END_TRY_BLOCK_RETURN(NS_ERROR_FAILURE);
}

// W32 gaps: the context menu's Save rows download through Chromium, with
// the page's cookies and referrer; the destination request carries aTag.
NS_IMETHODIMP
nsWhimsyChromium::StartDownload(uint32_t aId, const nsAString& aURL,
                                const nsAString& aTag) {
  NS_OBJC_BEGIN_TRY_BLOCK_RETURN;
  TabEntry* entry = FindEntry(aId);
  cef_browser_host_t* host = HostOf(entry);
  if (!host) {
    return NS_ERROR_INVALID_ARG;
  }
  if (gRequestedDownloads.size() > 64) {
    gRequestedDownloads.erase(gRequestedDownloads.begin());
  }
  gRequestedDownloads.push_back(
      RequestedDownload{entry->mBrowserId, nsString(aURL), nsString(aTag)});
  CefStr url(nsCocoaUtils::ToNSString(aURL));
  host->start_download(host, url.get());
  Rel(host);
  return NS_OK;
  NS_OBJC_END_TRY_BLOCK_RETURN(NS_ERROR_FAILURE);
}

// W32 gaps: Chromium checks spelling with macOS's spell checker.
NS_IMETHODIMP
nsWhimsyChromium::SpellLanguages(uint32_t, nsAString& aOut) {
  SpellLanguagesJson(aOut);
  return NS_OK;
}

NS_IMETHODIMP
nsWhimsyChromium::SetSpellLanguages(uint32_t, const nsAString& aLanguages) {
  whimsy::SetSpellLanguages(aLanguages);
  return NS_OK;
}

NS_IMETHODIMP
nsWhimsyChromium::HitTestAt(uint32_t aId, double aX, double aY,
                            nsAString& aOut) {
  NS_OBJC_BEGIN_TRY_BLOCK_RETURN;
  aOut.Truncate();
  TabEntry* entry = FindEntry(aId);
  if (!entry || !entry->mChildView || !entry->mHost) {
    return NS_ERROR_INVALID_ARG;
  }
  NSView* root = [[[entry->mChildView window] contentView] superview];
  if (!root) {
    return NS_ERROR_FAILURE;
  }
  NSPoint inRoot = [entry->mChildView convertPoint:NSMakePoint(aX, aY)
                                            toView:root];
  NSView* hit = [root hitTest:inRoot];
  if (!hit) {
    aOut.AssignLiteral("none");
  } else if (hit == entry->mHost || [hit isDescendantOf:entry->mHost]) {
    aOut.AssignLiteral("chromium");
  } else if (hit == entry->mChildView ||
             [hit isDescendantOf:entry->mChildView]) {
    aOut.AssignLiteral("gecko");
  } else {
    // Name the view that won, and what Gecko's view and the page's host
    // said about the point, so a test log shows what covered it.
    NSView* childParent = [entry->mChildView superview];
    NSView* childHit =
        childParent ? [entry->mChildView
                          hitTest:[root convertPoint:inRoot toView:childParent]]
                    : nil;
    NSPoint inHost = [root convertPoint:inRoot toView:entry->mHost];
    NSString* detail = [NSString
        stringWithFormat:@"other:%@ at %.0f,%.0f (ChildView says %@, in host "
                         @"%d, host hidden %d)",
                         NSStringFromClass([hit class]), aX, aY,
                         childHit ? NSStringFromClass([childHit class]) : @"nil",
                         NSPointInRect(inHost, [entry->mHost bounds]) ? 1 : 0,
                         [entry->mHost isHiddenOrHasHiddenAncestor] ? 1 : 0];
    nsCocoaUtils::GetStringForNSString(detail, aOut);
  }
  return NS_OK;
  NS_OBJC_END_TRY_BLOCK_RETURN(NS_ERROR_FAILURE);
}

NS_IMETHODIMP
nsWhimsyChromium::AcceptsFirstMouseAt(uint32_t aId, double aX, double aY,
                                      bool* aOut) {
  NS_OBJC_BEGIN_TRY_BLOCK_RETURN;
  *aOut = false;
  TabEntry* entry = FindEntry(aId);
  if (!entry || !entry->mChildView || !entry->mHost) {
    return NS_ERROR_INVALID_ARG;
  }
  NSView* root = [[[entry->mChildView window] contentView] superview];
  NSPoint inRoot = [entry->mChildView convertPoint:NSMakePoint(aX, aY)
                                            toView:root];
  NSView* hit = [root hitTest:inRoot];
  if (hit && (hit == entry->mHost || [hit isDescendantOf:entry->mHost])) {
    *aOut = [hit acceptsFirstMouse:nil];
  }
  return NS_OK;
  NS_OBJC_END_TRY_BLOCK_RETURN(NS_ERROR_FAILURE);
}

NS_IMETHODIMP
nsWhimsyChromium::DestroyTab(uint32_t aId) {
  NS_OBJC_BEGIN_TRY_BLOCK_RETURN;
  TabEntry* entry = FindEntry(aId);
  if (!entry) {
    return NS_OK;
  }
  CancelPendingForTab(aId);
  NSView* child = entry->mChildView;
  if (IsEntryFocused(*entry) && child) {
    [[child window] makeFirstResponder:child];
  }
  if (cef_browser_host_t* host = HostOf(entry)) {
    host->close_browser(host, 1);
    Rel(host);
  }
  Rel(entry->mBrowser);
  entry->mBrowser = nullptr;
  // CEF removes its own view when the close completes; the host can go now.
  [entry->mHost removeFromSuperview];
  [entry->mHost release];
  [entry->mStore release];
  gTabs->RemoveElementsBy([aId](const TabEntry& e) { return e.mId == aId; });
  HeldNavs().erase(aId);
  CancelHeldPosts(aId);
  {
    std::lock_guard<std::mutex> lock(gPostLock);
    for (auto it = gPendingPosts.begin(); it != gPendingPosts.end();) {
      it = it->second.mTabId == aId ? gPendingPosts.erase(it) : std::next(it);
    }
  }
  UpdateHoles(child);
  return NS_OK;
  NS_OBJC_END_TRY_BLOCK_RETURN(NS_ERROR_FAILURE);
}

NS_IMETHODIMP
nsWhimsyChromium::SampleWindowColor(mozIDOMWindowProxy* aWindow, double aX,
                                    double aY, double aWidth, double aHeight,
                                    nsAString& aOut) {
  return ::whimsy::SampleWindowColor(aWindow, aX, aY, aWidth, aHeight, aOut);
}

NS_IMETHODIMP
nsWhimsyChromium::GetCookies(const nsAString&, const nsAString&, JSContext*,
                             Promise**) {
  return NS_ERROR_NOT_IMPLEMENTED;
}

NS_IMETHODIMP
nsWhimsyChromium::SetCookies(const nsAString&, const nsAString&,
                             const nsAString&, JSContext*, Promise**) {
  return NS_ERROR_NOT_IMPLEMENTED;
}

// W32 parity: a discarded Chromium tab comes back by its address (Chromium
// has no state to restore from), with the title and icon Whimsy kept.
NS_IMETHODIMP
nsWhimsyChromium::SaveSessionState(uint32_t aId, nsAString& aOut) {
  NS_OBJC_BEGIN_TRY_BLOCK_RETURN;
  aOut.AssignLiteral("{}");
  cef_frame_t* frame = MainFrameOf(FindEntry(aId));
  if (!frame) {
    return NS_OK;
  }
  NSString* url = FromUserFree(frame->get_url(frame));
  Rel(frame);
  if ([url length]) {
    AssignNS(aOut, ToJSON(@{@"url" : url}));
  }
  return NS_OK;
  NS_OBJC_END_TRY_BLOCK_RETURN(NS_ERROR_FAILURE);
}

NS_IMETHODIMP
nsWhimsyChromium::RestoreSessionState(uint32_t, const nsAString&, bool* aOut) {
  *aOut = false;
  return NS_OK;
}

NS_IMETHODIMP
nsWhimsyChromium::Respond(uint32_t, uint32_t aRequestId,
                          const nsAString& aResponseJson) {
  NS_OBJC_BEGIN_TRY_BLOCK_RETURN;
  AnswerPending(aRequestId, DictFromJSON(aResponseJson));
  return NS_OK;
  NS_OBJC_END_TRY_BLOCK_RETURN(NS_ERROR_FAILURE);
}

// W32 gaps: cancelled from Firefox's downloads list.
NS_IMETHODIMP
nsWhimsyChromium::CancelDownload(uint32_t aDownloadId) {
  auto it = gChromiumDownloads.find(aDownloadId);
  if (it == gChromiumDownloads.end()) {
    return NS_OK;
  }
  it->second.mCancelled = true;
  if (cef_download_item_callback_t* cb = it->second.mCallback) {
    cb->cancel(cb);
  }
  return NS_OK;
}

NS_IMETHODIMP
nsWhimsyChromium::CurrentEpoch(uint32_t aId, nsAString& aOut) {
  aOut.Truncate();
  TabEntry* entry = FindEntry(aId);
  if (entry && entry->mBrowser) {
    AppendUTF8toUTF16(entry->mEpoch, aOut);
  }
  return NS_OK;
}

NS_IMETHODIMP
nsWhimsyChromium::EvaluateGuarded(uint32_t aId, const nsAString& aEpoch,
                                  const nsAString& aScript, JSContext* aCx,
                                  Promise** aOutPromise) {
  TabEntry* entry = FindEntry(aId);
  if (entry && !aEpoch.IsEmpty() &&
      !aEpoch.Equals(NS_ConvertUTF8toUTF16(entry->mEpoch))) {
    return NS_ERROR_INVALID_ARG;
  }
  return Evaluate(aId, aScript, aCx, aOutPromise);
}

NS_IMETHODIMP
nsWhimsyChromium::LoginAction(uint32_t aId, const nsAString& aEpoch,
                              const nsAString& aOrigin,
                              const nsAString& aActionJson) {
  NS_OBJC_BEGIN_TRY_BLOCK_RETURN;
  TabEntry* entry = FindEntry(aId);
  if (!entry || !entry->mBrowser) {
    return NS_ERROR_INVALID_ARG;
  }
  NSString* origin = nsCocoaUtils::ToNSString(aOrigin);
  NSDictionary* action = DictFromJSON(aActionJson);
  NSString* kind = action[@"k"];
  // The page must still be the document and origin the login message came
  // from: checked here, and again in the page before it is touched (a new
  // document has a new mLoginAct, so nothing there answers this one).
  if (aEpoch.IsEmpty() || entry->mLoginAct.empty() ||
      !aEpoch.Equals(NS_ConvertUTF8toUTF16(entry->mEpoch)) ||
      !origin.length ||
      ![origin isEqualToString:MainFrameOriginOf(entry->mBrowser)] ||
      ![kind isKindOfClass:[NSString class]]) {
    return NS_ERROR_INVALID_ARG;
  }
  NSDictionary* detail;
  if ([kind isEqualToString:@"fill"]) {
    NSString* username = action[@"username"];
    NSString* password = action[@"password"];
    if (![username isKindOfClass:[NSString class]] ||
        ![password isKindOfClass:[NSString class]]) {
      return NS_ERROR_INVALID_ARG;
    }
    detail = @{@"k" : @"fill", @"u" : username, @"p" : password};
  } else if ([kind isEqualToString:@"popup"]) {
    detail = @{
      @"k" : @"popup",
      @"open" : @([action[@"open"] boolValue]),
      @"sel" : @([action[@"selected"] boolValue]),
    };
  } else {
    return NS_ERROR_INVALID_ARG;
  }
  cef_frame_t* frame = MainFrameOf(entry);
  if (!frame) {
    return NS_ERROR_NOT_AVAILABLE;
  }
  RunScriptInFrame(
      frame,
      [NSString
          stringWithFormat:@"(() => { if (location.origin !== %@) { return; }"
                            " window.dispatchEvent(new CustomEvent(%@,"
                            " { detail: %@ })); })();",
                           JSStringLiteral(origin),
                           JSStringLiteral(@(entry->mLoginAct.c_str())),
                           ToJSON(detail)]);
  Rel(frame);
  return NS_OK;
  NS_OBJC_END_TRY_BLOCK_RETURN(NS_ERROR_FAILURE);
}

namespace {
bool IsNotifyPermission(NSString* aPermission) {
  return [aPermission isKindOfClass:[NSString class]] &&
         ([aPermission isEqualToString:@"granted"] ||
          [aPermission isEqualToString:@"denied"] ||
          [aPermission isEqualToString:@"default"]);
}
}  // namespace

NS_IMETHODIMP
nsWhimsyChromium::SetNavigationGate(uint32_t aId, bool aGate) {
  TabEntry* entry = FindEntry(aId);
  if (!entry) {
    return NS_ERROR_INVALID_ARG;
  }
  entry->mNavGate = aGate;
  if (!aGate) {
    // One OnBeforeBrowse noted that never reached the network stack (a
    // cached page, say) mustn't hold a later one.
    std::lock_guard<std::mutex> lock(gPostLock);
    for (auto it = gPendingPosts.begin(); it != gPendingPosts.end();) {
      it = it->second.mTabId == aId ? gPendingPosts.erase(it) : std::next(it);
    }
  }
  return NS_OK;
}

NS_IMETHODIMP
nsWhimsyChromium::ReplayNavigation(uint32_t aId, uint32_t aToken,
                                   bool* aOut) {
  NS_OBJC_BEGIN_TRY_BLOCK_RETURN;
  *aOut = false;
  TabEntry* entry = FindEntry(aId);
  if (!entry || !entry->mBrowser) {
    return NS_OK;
  }
  // A held form submission goes on as the page sent it.
  std::vector<cef_callback_t*> posts = TakeHeldPosts(aId, aToken);
  if (!posts.empty()) {
    for (cef_callback_t* cb : posts) {
      cb->cont(cb);
      Rel(cb);
    }
    *aOut = true;
    return NS_OK;
  }
  auto it = HeldNavs().find(aId);
  if (it == HeldNavs().end() || it->second.mToken != aToken) {
    return NS_OK;
  }
  HeldNav held = std::move(it->second);
  HeldNavs().erase(it);
  cef_browser_t* b = entry->mBrowser;
  const bool back = held.mKind == "back";
  if (!(back ? b->can_go_back(b) : b->can_go_forward(b))) {
    return NS_OK;
  }
  // Only needed while the gate is on; a leftover one would let the
  // next navigation through.
  entry->mNavBypass = entry->mNavGate;
  if (back) {
    b->go_back(b);
  } else {
    b->go_forward(b);
  }
  *aOut = true;
  return NS_OK;
  NS_OBJC_END_TRY_BLOCK_RETURN(NS_ERROR_FAILURE);
}

NS_IMETHODIMP
nsWhimsyChromium::DropNavigation(uint32_t aId, uint32_t aToken) {
  CancelHeldPosts(aId, aToken);
  auto it = HeldNavs().find(aId);
  if (it != HeldNavs().end() && it->second.mToken == aToken) {
    HeldNavs().erase(it);
  }
  return NS_OK;
}

NS_IMETHODIMP
nsWhimsyChromium::SetNotificationPermission(const nsAString& aDataStoreId,
                                            const nsAString& aOrigin,
                                            const nsAString& aPermission) {
  NS_OBJC_BEGIN_TRY_BLOCK_RETURN;
  NSString* origin = nsCocoaUtils::ToNSString(aOrigin);
  NSString* permission = nsCocoaUtils::ToNSString(aPermission);
  if (!origin.length || ![WebOriginOf(origin) isEqualToString:origin] ||
      !IsNotifyPermission(permission)) {
    return NS_ERROR_INVALID_ARG;
  }
  std::string key = std::string(nsCocoaUtils::ToNSString(aDataStoreId)
                                    .UTF8String ?: "") +
                    "|" + origin.UTF8String;
  if ([permission isEqualToString:@"default"]) {
    NotifyPermissions().erase(key);
  } else {
    NotifyPermissions()[key] = permission.UTF8String;
  }
  return NS_OK;
  NS_OBJC_END_TRY_BLOCK_RETURN(NS_ERROR_FAILURE);
}

NS_IMETHODIMP
nsWhimsyChromium::NotifyAction(uint32_t aId, const nsAString& aEpoch,
                               const nsAString& aOrigin,
                               const nsAString& aActionJson) {
  NS_OBJC_BEGIN_TRY_BLOCK_RETURN;
  TabEntry* entry = FindEntry(aId);
  if (!entry || !entry->mBrowser) {
    return NS_ERROR_INVALID_ARG;
  }
  NSString* origin = nsCocoaUtils::ToNSString(aOrigin);
  NSDictionary* action = DictFromJSON(aActionJson);
  NSString* kind = action[@"k"];
  // As loginAction: the same document and origin, checked here and again
  // in the page (a new document has a new mNotifyAct).
  if (aEpoch.IsEmpty() || entry->mNotifyAct.empty() ||
      !aEpoch.Equals(NS_ConvertUTF8toUTF16(entry->mEpoch)) ||
      !origin.length ||
      ![origin isEqualToString:MainFrameOriginOf(entry->mBrowser)] ||
      ![kind isKindOfClass:[NSString class]]) {
    return NS_ERROR_INVALID_ARG;
  }
  id rawId = action[@"id"];
  NSNumber* nid = [rawId isKindOfClass:[NSNumber class]] ? rawId : nil;
  NSDictionary* detail;
  if ([kind isEqualToString:@"n-state"]) {
    if (!IsNotifyPermission(action[@"permission"])) {
      return NS_ERROR_INVALID_ARG;
    }
    detail = @{@"k" : kind, @"permission" : action[@"permission"]};
  } else if ([kind isEqualToString:@"n-result"]) {
    if (!nid || !IsNotifyPermission(action[@"permission"])) {
      return NS_ERROR_INVALID_ARG;
    }
    detail = @{@"k" : kind, @"id" : nid, @"permission" : action[@"permission"]};
  } else if ([kind isEqualToString:@"n-event"]) {
    NSString* type = action[@"type"];
    if (!nid || ![type isKindOfClass:[NSString class]] ||
        ![@[ @"show", @"click", @"close", @"error" ] containsObject:type]) {
      return NS_ERROR_INVALID_ARG;
    }
    detail = @{@"k" : kind, @"id" : nid, @"type" : type};
  } else if ([kind isEqualToString:@"n-list"]) {
    // getNotifications(): the open notifications this origin's service
    // worker registration showed, as Gecko keeps them.
    NSArray* items = action[@"items"];
    if (!nid || ![items isKindOfClass:[NSArray class]]) {
      return NS_ERROR_INVALID_ARG;
    }
    for (id item in items) {
      if (![item isKindOfClass:[NSDictionary class]]) {
        return NS_ERROR_INVALID_ARG;
      }
    }
    detail = @{@"k" : kind, @"id" : nid, @"items" : items};
  } else {
    return NS_ERROR_INVALID_ARG;
  }
  if (detail[@"permission"]) {
    std::string key =
        std::string(entry->mStore ? entry->mStore.UTF8String : "") + "|" +
        origin.UTF8String;
    if ([detail[@"permission"] isEqualToString:@"default"]) {
      NotifyPermissions().erase(key);
    } else {
      NotifyPermissions()[key] = [detail[@"permission"] UTF8String];
    }
  }
  cef_frame_t* frame = MainFrameOf(entry);
  if (!frame) {
    return NS_ERROR_NOT_AVAILABLE;
  }
  RunScriptInFrame(
      frame,
      [NSString
          stringWithFormat:@"(() => { if (location.origin !== %@) { return; }"
                            " window.dispatchEvent(new CustomEvent(%@,"
                            " { detail: %@ })); })();",
                           JSStringLiteral(origin),
                           JSStringLiteral(@(entry->mNotifyAct.c_str())),
                           ToJSON(detail)]);
  Rel(frame);
  return NS_OK;
  NS_OBJC_END_TRY_BLOCK_RETURN(NS_ERROR_FAILURE);
}

NS_IMETHODIMP
nsWhimsyChromium::DefaultCaptureDevices(nsAString& aOut) {
  NS_OBJC_BEGIN_TRY_BLOCK_RETURN;
  if (Preferences::GetBool("whimsy.chromium.testing.mockCaptureDevices", false)) {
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

// W32 gaps: the renderer that hosts the tab's main frame (RendererPidFor),
// or pid 0 when it can't be told for certain.
NS_IMETHODIMP
nsWhimsyChromium::TabActivity(uint32_t aId, nsAString& aOut) {
  NS_OBJC_BEGIN_TRY_BLOCK_RETURN;
  aOut.AssignLiteral("{}");
  TabEntry* entry = FindEntry(aId);
  if (!entry || !entry->mBrowser) {
    return NS_OK;
  }
  pid_t pid = RendererPidFor(entry);
  uint64_t footprint = 0;
  if (pid > 0) {
    rusage_info_v2 ru = {};
    if (proc_pid_rusage(pid, RUSAGE_INFO_V2,
                        reinterpret_cast<rusage_info_t*>(&ru)) == 0) {
      footprint = ru.ri_phys_footprint;
    } else {
      int64_t memory = TaskMemoryForBrowser(entry->mBrowserId);
      footprint = memory > 0 ? uint64_t(memory) : 0;
    }
  }
  nsAutoString json;
  json.AppendPrintf("{\"pid\":%d,\"footprint\":%llu,\"audio\":%s,"
                    "\"capture\":%s,\"why\":",
                    int(pid), (unsigned long long)footprint,
                    entry->mAudio ? "true" : "false",
                    entry->mCapture ? "true" : "false");
  nsAutoString why;
  nsCocoaUtils::GetStringForNSString(ToJSON(gRendererPidWhy ?: @{}), why);
  json.Append(why);
  json.Append(u'}');
  aOut.Assign(json);
  return NS_OK;
  NS_OBJC_END_TRY_BLOCK_RETURN(NS_ERROR_FAILURE);
}

// W32 parity: Gecko's context menu edits the Chromium page through these
// (the frame the right-click focused).
NS_IMETHODIMP
nsWhimsyChromium::EditCommand(uint32_t aId, const nsAString& aCommand,
                              const nsAString& aArgument) {
  NS_OBJC_BEGIN_TRY_BLOCK_RETURN;
  TabEntry* entry = FindEntry(aId);
  if (!entry || !entry->mBrowser) {
    return NS_ERROR_INVALID_ARG;
  }
  if (aCommand.EqualsLiteral("replaceMisspelling") ||
      aCommand.EqualsLiteral("addToDictionary")) {
    cef_browser_host_t* host = HostOf(entry);
    if (!host) {
      return NS_ERROR_NOT_AVAILABLE;
    }
    CefStr word(nsCocoaUtils::ToNSString(aArgument));
    if (aCommand.EqualsLiteral("replaceMisspelling")) {
      host->replace_misspelling(host, word.get());
    } else {
      // Chromium's own dictionary, and macOS's (learnWord) on a Mac.
      LearnSpellingWord(aArgument, false);
      host->add_word_to_dictionary(host, word.get());
    }
    Rel(host);
    return NS_OK;
  }
  if (aCommand.EqualsLiteral("removeFromDictionary")) {
    // CEF has no call for it: macOS forgets the word, Chromium's own
    // dictionary keeps it.
    UnlearnSpellingWord(aArgument);
    return NS_OK;
  }
  if (aCommand.EqualsLiteral("ignoreWords")) {
    // Chromium's spelling documents aren't reachable through CEF.
    return NS_ERROR_NOT_AVAILABLE;
  }
  NSString* command = nsCocoaUtils::ToNSString(aCommand);
  nsresult rv = RunFrameEdit(*entry, command);
  if (NS_FAILED(rv)) {
    return rv;
  }
  CountCall([@"EditCommand." stringByAppendingString:command]);
  return NS_OK;
  NS_OBJC_END_TRY_BLOCK_RETURN(NS_ERROR_FAILURE);
}

// Tests only: ends the tab's renderer through Chromium's task manager, which
// reports it as a crash (OnRenderProcessTerminated).
NS_IMETHODIMP
nsWhimsyChromium::KillContentProcessForTesting(uint32_t aId) {
  NS_OBJC_BEGIN_TRY_BLOCK_RETURN;
  TabEntry* entry = FindEntry(aId);
  if (!entry || !entry->mBrowser || !entry->mBrowserId) {
    return NS_ERROR_INVALID_ARG;
  }
  if (gCef.task_manager_get) {
    if (cef_task_manager_t* tm = gCef.task_manager_get()) {
      int64_t task = tm->get_task_id_for_browser_id(tm, entry->mBrowserId);
      bool killed = task >= 0 && tm->kill_task(tm, task);
      Rel(tm);
      if (killed) {
        return NS_OK;
      }
    }
  }
  // Chromium's own crash URL, for a build without the task manager.
  cef_frame_t* frame = MainFrameOf(entry);
  if (!frame) {
    return NS_ERROR_NOT_AVAILABLE;
  }
  CefStr url(@"chrome://kill");
  frame->load_url(frame, url.get());
  Rel(frame);
  return NS_OK;
  NS_OBJC_END_TRY_BLOCK_RETURN(NS_ERROR_FAILURE);
}

// nsIWhimsyChromiumSpike.

NS_IMETHODIMP
nsWhimsyChromium::GetState(nsACString& aOut) {
  switch (gState) {
    case CefState::Unloaded:
      aOut.AssignLiteral("unloaded");
      break;
    case CefState::Ready:
      aOut.AssignLiteral("ready");
      break;
    case CefState::Failed:
      aOut.AssignLiteral("failed");
      break;
    case CefState::ShutDown:
      aOut.AssignLiteral("shutdown");
      break;
  }
  return NS_OK;
}

NS_IMETHODIMP
nsWhimsyChromium::InitializeForTesting(nsAString& aOut) {
  NS_OBJC_BEGIN_TRY_BLOCK_RETURN;
  if (XRE_IsParentProcess() && !gfxPlatform::IsHeadless()) {
    EnsureCef();
  }
  return StatsJson(aOut);
  NS_OBJC_END_TRY_BLOCK_RETURN(NS_ERROR_FAILURE);
}

NS_IMETHODIMP
nsWhimsyChromium::ReservedShortcutProbeForTesting(uint32_t aId,
                                                 nsAString& aOut) {
  // A character-access exception here is a regression, just as in CEF's
  // native callback. Keep this probe fatal rather than swallowing it.
  NS_OBJC_BEGIN_TRY_ABORT_BLOCK;
  TabEntry* entry = FindEntry(aId);
  if (!entry) {
    return NS_ERROR_NOT_AVAILABLE;
  }
  auto matches = [&](NSEvent* aEvent) {
    return whimsy::MatchesReservedShortcut(entry->mReservedShortcuts, aEvent);
  };
  auto key = [&](NSEventType aType) {
    bool modifier = aType == NSEventTypeFlagsChanged;
    NSEventModifierFlags flags = modifier ? NSEventModifierFlagShift
                                         : NSEventModifierFlagCommand;
    NSString* chars = modifier ? @"" : @"t";
    return [NSEvent keyEventWithType:aType location:NSZeroPoint
        modifierFlags:flags timestamp:0
        windowNumber:[[entry->mHost window] windowNumber] context:nil
        characters:chars charactersIgnoringModifiers:chars
        isARepeat:NO keyCode:(modifier ? 56 : 17)];  // kVK_Shift / kVK_ANSI_T
  };
  NSEvent* mouse = [NSEvent mouseEventWithType:NSEventTypeLeftMouseDown
      location:NSZeroPoint modifierFlags:0 timestamp:0
      windowNumber:[[entry->mHost window] windowNumber] context:nil
      eventNumber:0 clickCount:1 pressure:1];
  AssignNS(aOut, ToJSON(@{
    @"nil" : @(matches(nil)),
    @"flagsChanged" : @(matches(key(NSEventTypeFlagsChanged))),
    @"mouse" : @(matches(mouse)),
    @"keyUp" : @(matches(key(NSEventTypeKeyUp))),
    @"keyDown" : @(matches(key(NSEventTypeKeyDown))),
  }));
  NS_OBJC_END_TRY_ABORT_BLOCK;
  return NS_OK;
}

NS_IMETHODIMP
nsWhimsyChromium::StatsJson(nsAString& aOut) {
  NS_OBJC_BEGIN_TRY_BLOCK_RETURN;
  NSMutableDictionary* d =
      gStats ? [[gStats mutableCopy] autorelease] : [NSMutableDictionary dictionary];
  nsAutoCString state;
  GetState(state);
  d[@"state"] = [NSString stringWithUTF8String:state.get()];
  d[@"pump"] = @{
    @"scheduleCalls" : @(gScheduleCalls.load()),
    @"scheduleOffMain" : @(gScheduleOffMain.load()),
    @"scheduleImmediate" : @(gScheduleImmediate.load()),
    @"workCalls" : @(gWorkCalls),
    @"workTotalMs" : @(gWorkTotalMs),
    @"workMaxMs" : @(gWorkMaxMs),
    @"reentrySkips" : @(gReentrySkips),
    @"reentrySkipsDuringNest" : @(gReentrySkipsDuringNest),
    @"nestedRuns" : @(gNestedRuns),
    @"inWork" : @(gInWork),
  };
  NSMutableDictionary* crapp =
      gCrApp ? [[gCrApp mutableCopy] autorelease] : [NSMutableDictionary dictionary];
  crapp[@"sendEventCalls"] = @(gSendEventCalls);
  crapp[@"isHandlingQueries"] = @(gIsHandlingQueries);
  crapp[@"conformsNow"] =
      @([NSApp conformsToProtocol:@protocol(CrAppControlProtocol)]);
  d[@"crApp"] = crapp;
  d[@"handlerCalls"] = gHandlerCalls ?: @{};
  d[@"keyboardEvents"] = gKeyboardEvents ?: @[];
  d[@"handlers"] = @{
    @"cert" : @(gCertHandler),
    @"loaderror" : @(gLoadErrorHandler),
    @"jsdialog" : @(gJSDialogHandler),
    @"permission" : @(gPermissionHandler),
    @"media" : @(gMediaHandler),
    @"auth" : @(gAuthHandler),
  };
  d[@"alertLog"] = gAlertLog ?: @[];
  d[@"zonesNow"] = ZoneSnapshot();
  d[@"footprintMB"] = @(FootprintMB());
  d[@"helpers"] = HelperProcesses();
  d[@"helpersSeen"] = HelpersSeenStatus();
  d[@"openBrowsers"] = @(gOpenBrowsers);
  d[@"closedBrowsers"] = @(gClosedBrowsers);
  d[@"downloadLog"] = gDownloadLog ?: @[];
  d[@"lastContextFrame"] = gLastContextFrame ?: @{};
  d[@"tabs"] = @(gTabs ? gTabs->Length() : 0);
  d[@"pending"] = @(gPending.size());
  d[@"rootCachePath"] = gRootCachePath ?: @"";
  d[@"netLogPath"] = gNetLogPath ?: @"";
  if (gState == CefState::Ready) {
    d[@"contexts"] = CefContextsJson();
  }
  if (gShutdownReport) {
    d[@"shutdown"] = gShutdownReport;
  }
  AssignNS(aOut, ToJSON(d));
  return NS_OK;
  NS_OBJC_END_TRY_BLOCK_RETURN(NS_ERROR_FAILURE);
}

NS_IMETHODIMP
nsWhimsyChromium::GetRequestedRuntimeStyle(nsACString& aOut) {
  aOut = gRequestedStyle;
  return NS_OK;
}

NS_IMETHODIMP
nsWhimsyChromium::SetRequestedRuntimeStyle(const nsACString& aStyle) {
  gRequestedStyle = aStyle;
  return NS_OK;
}

NS_IMETHODIMP
nsWhimsyChromium::RuntimeStyleInfo(uint32_t aId, nsAString& aOut) {
  TabEntry* entry = FindEntry(aId);
  cef_browser_host_t* host = HostOf(entry);
  if (!host) {
    return NS_ERROR_INVALID_ARG;
  }
  cef_runtime_style_t style = host->get_runtime_style(host);
  Rel(host);
  NSString* actual = style == CEF_RUNTIME_STYLE_ALLOY    ? @"alloy"
                     : style == CEF_RUNTIME_STYLE_CHROME ? @"chrome"
                                                         : @"default";
  AssignNS(aOut, ToJSON(@{
             @"requested" : [NSString
                 stringWithUTF8String:entry->mRequestedStyle.get()],
             @"actual" : actual,
           }));
  return NS_OK;
}

NS_IMETHODIMP
nsWhimsyChromium::SetHandlerEnabled(const nsACString& aGroup, bool aEnabled) {
  if (aGroup.EqualsLiteral("cert")) {
    gCertHandler = aEnabled;
  } else if (aGroup.EqualsLiteral("loaderror")) {
    gLoadErrorHandler = aEnabled;
  } else if (aGroup.EqualsLiteral("jsdialog")) {
    gJSDialogHandler = aEnabled;
  } else if (aGroup.EqualsLiteral("permission")) {
    gPermissionHandler = aEnabled;
  } else if (aGroup.EqualsLiteral("media")) {
    gMediaHandler = aEnabled;
  } else if (aGroup.EqualsLiteral("auth")) {
    gAuthHandler = aEnabled;
  } else {
    return NS_ERROR_INVALID_ARG;
  }
  return NS_OK;
}

NS_IMETHODIMP
nsWhimsyChromium::RecentEventsJson(nsAString& aOut) {
  AssignNS(aOut, ToJSON(gRecentEvents ?: @[]));
  return NS_OK;
}

NS_IMETHODIMP
nsWhimsyChromium::ClearRecentEvents() {
  [gRecentEvents removeAllObjects];
  return NS_OK;
}

NS_IMETHODIMP
nsWhimsyChromium::ContextInfo(const nsAString& aDataStoreId, nsAString& aOut) {
  NS_OBJC_BEGIN_TRY_BLOCK_RETURN;
  if (gState != CefState::Ready) {
    return NS_ERROR_NOT_AVAILABLE;
  }
  cef_request_context_t* ctx =
      ContextFor(nsCocoaUtils::ToNSString(aDataStoreId));
  if (!ctx) {
    return NS_ERROR_FAILURE;
  }
  cef_request_context_t* global = gCef.get_global_context();
  bool sameAsGlobal = global && ctx->is_same(ctx, global);  // takes global's ref
  NSString* cachePath = FromUserFree(ctx->get_cache_path(ctx));
  bool onDisk = [cachePath length] &&
                [[NSFileManager defaultManager] fileExistsAtPath:cachePath];
  AssignNS(aOut, ToJSON(@{
             @"cachePath" : cachePath,
             @"onDisk" : @(onDisk),
             @"underRoot" : @([cachePath hasPrefix:RootCachePath()]),
             @"sameAsGlobal" : @(sameAsGlobal),
             @"rootCachePath" : RootCachePath(),
             @"contexts" : @(gContexts.size()),
           }));
  return NS_OK;
  NS_OBJC_END_TRY_BLOCK_RETURN(NS_ERROR_FAILURE);
}

NS_IMETHODIMP
nsWhimsyChromium::ContextReady(const nsAString& aDataStoreId, bool* aOut) {
  NS_OBJC_BEGIN_TRY_BLOCK_RETURN;
  NS_ENSURE_ARG_POINTER(aOut);
  *aOut = false;
  // As createTab: loads CEF on demand.
  if (!XRE_IsParentProcess() || gfxPlatform::IsHeadless() || !EnsureCef()) {
    return NS_ERROR_NOT_AVAILABLE;
  }
  *aOut = IsContextReady(nsCocoaUtils::ToNSString(aDataStoreId));
  return NS_OK;
  NS_OBJC_END_TRY_BLOCK_RETURN(NS_ERROR_FAILURE);
}

NS_IMETHODIMP
nsWhimsyChromium::WindowsJson(nsAString& aOut) {
  NS_OBJC_BEGIN_TRY_BLOCK_RETURN;
  NSMutableArray* out = [NSMutableArray array];
  for (NSWindow* win in [NSApp windows]) {
    [out addObject:DescribeWindow(win)];
  }
  AssignNS(aOut, ToJSON(@{
             @"windows" : out,
             @"modalWindow" : [NSApp modalWindow]
                 ? NSStringFromClass([[NSApp modalWindow] class])
                 : @"",
           }));
  return NS_OK;
  NS_OBJC_END_TRY_BLOCK_RETURN(NS_ERROR_FAILURE);
}

NS_IMETHODIMP
nsWhimsyChromium::DismissNativeAlerts(uint32_t* aOut) {
  NS_OBJC_BEGIN_TRY_BLOCK_RETURN;
  *aOut = DismissAlerts(true);
  return NS_OK;
  NS_OBJC_END_TRY_BLOCK_RETURN(NS_ERROR_FAILURE);
}

NS_IMETHODIMP
nsWhimsyChromium::ArmAlertAutoDismiss(uint32_t aMs) {
  NS_OBJC_BEGIN_TRY_BLOCK_RETURN;
  [gAlertTimer invalidate];
  [gAlertTimer release];
  double end = NowMs() + aMs;
  gAlertTimer = [[NSTimer timerWithTimeInterval:0.2
                                        repeats:YES
                                          block:^(NSTimer* aTimer) {
                                            DismissAlerts(true);
                                            if (NowMs() >= end) {
                                              [aTimer invalidate];
                                            }
                                          }] retain];
  [[NSRunLoop currentRunLoop] addTimer:gAlertTimer
                               forMode:NSRunLoopCommonModes];
  [[NSRunLoop currentRunLoop] addTimer:gAlertTimer
                               forMode:NSModalPanelRunLoopMode];
  return NS_OK;
  NS_OBJC_END_TRY_BLOCK_RETURN(NS_ERROR_FAILURE);
}

NS_IMETHODIMP
nsWhimsyChromium::HostViewInfo(uint32_t aId, nsAString& aOut) {
  NS_OBJC_BEGIN_TRY_BLOCK_RETURN;
  TabEntry* entry = FindEntry(aId);
  if (!entry || !entry->mHost) {
    return NS_ERROR_INVALID_ARG;
  }
  NSView* parent = [entry->mHost superview];
  NSArray* siblings = [parent subviews];
  NSUInteger hostIndex = [siblings indexOfObject:entry->mHost];
  NSUInteger childIndex = [siblings indexOfObject:entry->mChildView];
  cef_browser_host_t* host = HostOf(entry);
  NSView* handle = host ? (NSView*)host->get_window_handle(host) : nil;
  Rel(host);
  NSMutableArray* layers = [NSMutableArray array];
  NSUInteger liveRemote = 0;
  DescribeLayers(entry->mHost.layer, entry->mHost.layer, 0, layers, &liveRemote);
  AssignNS(aOut, ToJSON(@{
             @"frame" : NSStringFromRect([entry->mHost frame]),
             @"backgroundColor" : @(entry->mBackgroundColor),
             @"windowless" : @(entry->mWindowless),
             @"cornerRadius" : @(entry->mHost.layer.cornerRadius),
             @"masksToBounds" : @(entry->mHost.layer.masksToBounds),
             @"cornerCurve" : entry->mHost.layer.cornerCurve ?: @"",
             @"belowChildView" : @(hostIndex != NSNotFound &&
                                   childIndex != NSNotFound &&
                                   hostIndex < childIndex),
             @"hidden" : @([entry->mHost isHidden]),
             @"windowHandleClass" : handle ? NSStringFromClass([handle class])
                                           : @"",
             @"windowHandleInHost" : @(handle &&
                                       [handle isDescendantOf:entry->mHost]),
             @"windowHandleFrame" : handle ? NSStringFromRect([handle frame])
                                           : @"",
             @"tree" : ViewTree(entry->mHost, 0),
             @"holes" : @(entry->mExclusionsInChild.size()),
             @"hitOnly" : @(entry->mHitOnlyInChild.size()),
             @"blendedLayers" : @(BlendedLayers(entry->mHost.layer)),
             @"layers" : layers,
             @"liveRemoteLayers" : @(liveRemote),
             @"webContentsVibrancy" :
                 @([[[handle subviews] firstObject] allowsVibrancy]),
           }));
  return NS_OK;
  NS_OBJC_END_TRY_BLOCK_RETURN(NS_ERROR_FAILURE);
}

NS_IMETHODIMP
nsWhimsyChromium::ViewInfo(uint32_t aId, nsAString& aOut) {
  NS_OBJC_BEGIN_TRY_BLOCK_RETURN;
  TabEntry* entry = FindEntry(aId);
  if (!entry || !entry->mHost) {
    return NS_ERROR_INVALID_ARG;
  }
  cef_browser_host_t* browserHost = HostOf(entry);
  NSView* page = browserHost
                     ? (NSView*)browserHost->get_window_handle(browserHost)
                     : nil;
  if (!page) {
    Rel(browserHost);
    return NS_ERROR_NOT_AVAILABLE;
  }
  whimsy::EngineViewInfo(entry->mHost, page, entry->mChildView, aOut);
  Rel(browserHost);
  return NS_OK;
  NS_OBJC_END_TRY_BLOCK_RETURN(NS_ERROR_FAILURE);
}

NS_IMETHODIMP
nsWhimsyChromium::ArmNestedLoop(uint32_t aMs) {
  gNestMs = aMs;
  return NS_OK;
}

NS_IMETHODIMP
nsWhimsyChromium::KeychainProbe(const nsAString& aDir, nsAString& aOut) {
  NS_OBJC_BEGIN_TRY_BLOCK_RETURN;
  AssignNS(aOut, ToJSON(RunKeychainProbe(nsCocoaUtils::ToNSString(aDir))));
  return NS_OK;
  NS_OBJC_END_TRY_BLOCK_RETURN(NS_ERROR_FAILURE);
}

NS_IMETHODIMP
nsWhimsyChromium::ShutdownForTesting(nsAString& aOut) {
  NS_OBJC_BEGIN_TRY_BLOCK_RETURN;
  AssignNS(aOut, ToJSON(DoShutdown(@"test")));
  return NS_OK;
  NS_OBJC_END_TRY_BLOCK_RETURN(NS_ERROR_FAILURE);
}

}  // namespace whimsy
