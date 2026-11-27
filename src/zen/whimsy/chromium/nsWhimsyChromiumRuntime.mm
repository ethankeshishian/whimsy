/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// W32 lane 3 (W8 and W9 in ~/Repos/whimsy-handoff/chromium/spike.md):
// what CEF needs before it may start in Whimsy's process.
//
// The engine (W9). WhimsyChromiumEngine.sys.mjs downloads the engine on
// demand, checks its manifest's signature (Whimsy's MAR key) and every
// file's SHA-256, and hands the verified Frameworks folder over with
// useVerifiedRuntime. Outside test automation CEF refuses to start without
// it (WHIMSY_CHROMIUM_RUNTIME stays as a developer override: setting an
// environment variable already needs code running as the user).
//
// The keychain (W8, gate 6). CEF's os_crypt runs in Whimsy's own process
// and looks its password up by service and account. Gecko's OSKeyStore
// item (KeychainSecret.cpp) has an account (STORE_LABEL, "Whimsy Encrypted
// Storage") and no service, and is found by account alone. Giving that one
// item a service lets both engines find it, so a self-signed update asks
// for the login password once, as it does today, instead of twice:
//   - OSKeyStore creates the secret first (Chromium accepts any string as
//     its password, but Gecko needs its own 256-bit key);
//   - prepareKeychain then adds the service, and CEF gets that service and
//     Gecko's account;
//   - CEF never starts on the real path until that succeeded, so Chromium
//     can't add a second item under Gecko's account (Gecko's account-only
//     lookup could then return Chromium's password).
// --use-mock-keychain (cookies under a fixed key) is for test automation
// only.

#include "nsWhimsyChromiumRuntime.h"

#import <Foundation/Foundation.h>
#import <Security/Security.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

#include "nsString.h"
#include "xpcpublic.h"

namespace whimsy {

namespace {

// The service Gecko's item gets so Chromium finds it. macOS shows the
// item's label in its prompt, and adding a service doesn't change the
// label, so the prompt reads as it does today.
NSString* const kKeychainService = @"Whimsy Safe Storage";

NSString* gVerifiedRuntimeDir = nil;
bool gStarted = false;
// Set by a successful prepareKeychain on the real path.
NSString* gKeychainAccount = nil;

// When aKeychain is set, queries and updates go only to that file keychain
// (the probe's throwaway one); otherwise to the user's search list.
NSMutableDictionary* AccountQuery(NSString* aAccount, SecKeychainRef aKeychain) {
  NSMutableDictionary* q = [NSMutableDictionary dictionary];
  q[(id)kSecClass] = (id)kSecClassGenericPassword;
  q[(id)kSecAttrAccount] = aAccount;
  if (aKeychain) {
    q[(id)kSecMatchSearchList] = @[ (id)aKeychain ];
  }
  return q;
}

NSDictionary* Result(bool aOk, NSString* aAction, NSString* aAccount,
                     NSString* aError) {
  return @{
    @"ok" : @(aOk),
    @"action" : aAction ?: @"",
    @"service" : kKeychainService,
    @"account" : aAccount ?: @"",
    @"error" : aError ?: @"",
  };
}

// Finds the one item under aAccount and gives it kKeychainService. Reads
// attributes only, never the secret.
NSDictionary* PrepareSharedItem(NSString* aAccount, SecKeychainRef aKeychain) {
  if (![aAccount length]) {
    return Result(false, @"", aAccount, @"no keychain account was given");
  }
  NSMutableDictionary* q = AccountQuery(aAccount, aKeychain);
  q[(id)kSecReturnAttributes] = @YES;
  q[(id)kSecMatchLimit] = (id)kSecMatchLimitAll;
  CFTypeRef found = nullptr;
  OSStatus st = SecItemCopyMatching((CFDictionaryRef)q, &found);
  if (st == errSecItemNotFound) {
    return Result(false, @"", aAccount,
                  @"Gecko's keychain secret doesn't exist yet");
  }
  if (st != errSecSuccess || !found) {
    return Result(false, @"", aAccount,
                  [NSString stringWithFormat:@"keychain lookup failed (%d)",
                                             int(st)]);
  }
  NSArray* items = [(NSArray*)found autorelease];
  if ([items count] != 1) {
    // Something else added an item under Gecko's account. Updating would
    // touch every one of them, and Gecko's lookup could return either.
    return Result(false, @"", aAccount,
                  [NSString stringWithFormat:@"%lu keychain items share the "
                                             @"account, expected 1",
                                             (unsigned long)[items count]]);
  }
  NSDictionary* attrs = items[0];
  id service = attrs[(id)kSecAttrService];
  NSString* current =
      [service isKindOfClass:[NSString class]] ? (NSString*)service : @"";
  if ([current isEqualToString:kKeychainService]) {
    return Result(true, @"shared", aAccount, nil);
  }
  if ([current length]) {
    return Result(false, @"", aAccount,
                  [NSString stringWithFormat:@"the item already has the "
                                             @"service \"%@\"",
                                             current]);
  }
  NSMutableDictionary* match = AccountQuery(aAccount, aKeychain);
  NSDictionary* change = @{(id)kSecAttrService : kKeychainService};
  st = SecItemUpdate((CFDictionaryRef)match, (CFDictionaryRef)change);
  if (st != errSecSuccess) {
    return Result(false, @"", aAccount,
                  [NSString stringWithFormat:@"couldn't add the service (%d)",
                                             int(st)]);
  }
  return Result(true, @"tagged", aAccount, nil);
}

NSString* ToJSON(id aObj) {
  NSData* data = [NSJSONSerialization dataWithJSONObject:aObj
                                                 options:NSJSONWritingSortedKeys
                                                   error:nil];
  if (!data) {
    return @"{}";
  }
  return [[[NSString alloc] initWithData:data encoding:NSUTF8StringEncoding]
      autorelease];
}

NSString* ToNS(const nsAString& aStr) {
  return [NSString stringWithCharacters:reinterpret_cast<const unichar*>(
                                            aStr.BeginReading())
                                 length:aStr.Length()];
}

void FromNS(NSString* aStr, nsAString& aOut) {
  aOut.Truncate();
  if (!aStr) {
    return;
  }
  NSUInteger len = [aStr length];
  aOut.SetLength(len);
  [aStr getCharacters:reinterpret_cast<unichar*>(aOut.BeginWriting())
                range:NSMakeRange(0, len)];
}

#pragma clang diagnostic push
#pragma clang diagnostic ignored "-Wdeprecated-declarations"

// The probe's lookups, as each engine does them.
NSString* Lookup(SecKeychainRef aKc, NSString* aService, NSString* aAccount) {
  NSMutableDictionary* q = AccountQuery(aAccount, aKc);
  if (aService) {
    q[(id)kSecAttrService] = aService;
  }
  q[(id)kSecReturnData] = @YES;
  q[(id)kSecMatchLimit] = (id)kSecMatchLimitOne;
  CFTypeRef result = nullptr;
  OSStatus st = SecItemCopyMatching((CFDictionaryRef)q, &result);
  if (st != errSecSuccess || !result) {
    return [NSString stringWithFormat:@"status %d", int(st)];
  }
  NSString* out =
      [[[NSString alloc] initWithData:(NSData*)result
                             encoding:NSUTF8StringEncoding] autorelease];
  CFRelease(result);
  return out ?: @"";
}

OSStatus Add(SecKeychainRef aKc, NSString* aService, NSString* aAccount,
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

NSDictionary* RunShareProbe(NSString* aDir) {
  NSMutableDictionary* out = [NSMutableDictionary dictionary];
  CFArrayRef before = nullptr;
  SecKeychainCopySearchList(&before);
  NSString* path = [aDir
      stringByAppendingPathComponent:[NSString
                                         stringWithFormat:@"share-%d.keychain",
                                                          int(getpid())]];
  [[NSFileManager defaultManager] removeItemAtPath:path error:nil];
  SecKeychainRef kc = nullptr;
  const char* pw = "whimsy-probe";
  OSStatus st = SecKeychainCreate([path fileSystemRepresentation],
                                  UInt32(strlen(pw)), pw, false, nullptr, &kc);
  out[@"create"] = @(int(st));
  if (st != errSecSuccess || !kc) {
    if (before) CFRelease(before);
    return out;
  }
  CFArrayRef after = nullptr;
  SecKeychainCopySearchList(&after);
  out[@"searchListUnchanged"] = @(before && after && CFEqual(before, after));

  NSString* account = @"Whimsy Encrypted Storage (probe)";
  out[@"missing"] = PrepareSharedItem(account, kc);
  // Gecko's item, as KeychainSecret.cpp stores it: account, no service.
  out[@"addGecko"] = @(int(Add(kc, nil, account, @"gecko-secret")));
  out[@"first"] = PrepareSharedItem(account, kc);
  out[@"second"] = PrepareSharedItem(account, kc);
  // Chromium's os_crypt lookup (service + account) and Gecko's
  // (account only) must both return Gecko's secret.
  out[@"chromiumLookup"] = Lookup(kc, kKeychainService, account);
  out[@"geckoLookup"] = Lookup(kc, nil, account);
  // A second item under the same account: never share, never update.
  out[@"addSecond"] =
      @(int(Add(kc, @"Something Else", account, @"other-secret")));
  out[@"ambiguous"] = PrepareSharedItem(account, kc);
  // An item that already has another service is left alone.
  NSString* other = @"Whimsy Other (probe)";
  out[@"addOther"] = @(int(Add(kc, @"Other Service", other, @"x")));
  out[@"otherService"] = PrepareSharedItem(other, kc);
  out[@"empty"] = PrepareSharedItem(@"", kc);

  SecKeychainDelete(kc);
  CFRelease(kc);
  [[NSFileManager defaultManager] removeItemAtPath:path error:nil];
  if (before) CFRelease(before);
  if (after) CFRelease(after);
  return out;
}

#pragma clang diagnostic pop

}  // namespace

namespace chromium_runtime {

NSString* VerifiedRuntimeDir() { return gVerifiedRuntimeDir; }

bool UseMockKeychain() {
  return xpc::IsInAutomation() && !getenv("WHIMSY_CHROMIUM_REAL_KEYCHAIN");
}

bool BeforeStart(NSString** aError) {
  if (aError) {
    *aError = nil;
  }
  if (!xpc::IsInAutomation()) {
    const char* override = getenv("WHIMSY_CHROMIUM_RUNTIME");
    if (!gVerifiedRuntimeDir && !(override && *override)) {
      if (aError) {
        *aError = @"the Chromium engine isn't installed or wasn't verified";
      }
      return false;
    }
  }
  if (!UseMockKeychain() && !gKeychainAccount) {
    if (aError) {
      *aError = @"the keychain item isn't prepared (prepareKeychain)";
    }
    return false;
  }
  gStarted = true;
  return true;
}

void KeychainNames(NSString** aService, NSString** aAccount) {
  *aService = kKeychainService;
  // Mock keychain: os_crypt never reads it, but keep a distinct account so
  // nothing could ever match Gecko's item.
  *aAccount = gKeychainAccount ?: @"Whimsy Chromium";
}

}  // namespace chromium_runtime

NS_IMPL_ISUPPORTS(nsWhimsyChromiumRuntime, nsIWhimsyChromiumRuntime)

NS_IMETHODIMP
nsWhimsyChromiumRuntime::GetApiVersion(uint32_t* aOut) {
  NS_ENSURE_ARG_POINTER(aOut);
  *aOut = CEF_API_VERSION;
  return NS_OK;
}

NS_IMETHODIMP
nsWhimsyChromiumRuntime::UseVerifiedRuntime(const nsAString& aDir) {
  if (gStarted) {
    return NS_ERROR_ALREADY_INITIALIZED;
  }
  NSString* dir = ToNS(aDir);
  if (![dir isAbsolutePath]) {
    return NS_ERROR_INVALID_ARG;
  }
  [gVerifiedRuntimeDir release];
  gVerifiedRuntimeDir = [dir copy];
  return NS_OK;
}

NS_IMETHODIMP
nsWhimsyChromiumRuntime::GetVerifiedRuntimeDir(nsAString& aOut) {
  FromNS(gVerifiedRuntimeDir, aOut);
  return NS_OK;
}

NS_IMETHODIMP
nsWhimsyChromiumRuntime::GetStarted(bool* aOut) {
  NS_ENSURE_ARG_POINTER(aOut);
  *aOut = gStarted;
  return NS_OK;
}

NS_IMETHODIMP
nsWhimsyChromiumRuntime::GetMockKeychain(bool* aOut) {
  NS_ENSURE_ARG_POINTER(aOut);
  *aOut = chromium_runtime::UseMockKeychain();
  return NS_OK;
}

NS_IMETHODIMP
nsWhimsyChromiumRuntime::GetKeychainService(nsAString& aOut) {
  FromNS(kKeychainService, aOut);
  return NS_OK;
}

NS_IMETHODIMP
nsWhimsyChromiumRuntime::PrepareKeychain(const nsAString& aAccount,
                                         nsAString& aOut) {
  NSString* account = ToNS(aAccount);
  NSDictionary* result;
  if (chromium_runtime::UseMockKeychain()) {
    result = Result(true, @"mock", account, nil);
  } else if (gStarted && gKeychainAccount &&
             ![gKeychainAccount isEqualToString:account]) {
    // CEF already runs with the other account; os_crypt can't switch.
    result = Result(false, @"", account, @"CEF already started");
  } else {
    result = PrepareSharedItem(account, nullptr);
    if ([result[@"ok"] boolValue] && !gStarted) {
      [gKeychainAccount release];
      gKeychainAccount = [account copy];
    }
  }
  FromNS(ToJSON(result), aOut);
  return NS_OK;
}

NS_IMETHODIMP
nsWhimsyChromiumRuntime::KeychainShareProbe(const nsAString& aDir,
                                            nsAString& aOut) {
  FromNS(ToJSON(RunShareProbe(ToNS(aDir))), aOut);
  return NS_OK;
}

}  // namespace whimsy
