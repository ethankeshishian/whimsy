/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

#ifndef mozilla_whimsy_nsWhimsyChromiumRuntime_h
#define mozilla_whimsy_nsWhimsyChromiumRuntime_h

#include "nsIWhimsyChromiumRuntime.h"

#ifdef __OBJC__
@class NSString;
#endif

namespace whimsy {

// W32 lane 3: the verified engine folder and the shared keychain item, for
// nsWhimsyChromium.mm's EnsureCef.
class nsWhimsyChromiumRuntime final : public nsIWhimsyChromiumRuntime {
 public:
  NS_DECL_ISUPPORTS
  NS_DECL_NSIWHIMSYCHROMIUMRUNTIME

  nsWhimsyChromiumRuntime() = default;

 private:
  ~nsWhimsyChromiumRuntime() = default;
};

#ifdef __OBJC__
namespace chromium_runtime {

// The Frameworks folder WhimsyChromiumEngine.sys.mjs verified this session,
// or nil.
NSString* VerifiedRuntimeDir();

// --use-mock-keychain: only under test automation, never on the real path.
bool UseMockKeychain();

// Whether CEF may start now. On the real path it needs a verified engine
// (or the WHIMSY_CHROMIUM_RUNTIME developer override) and a prepared
// keychain item; on success it records that CEF started, so the runtime
// can't change afterwards. Sets *aError (autoreleased) when it can't.
bool BeforeStart(NSString** aError);

// The keychain service and account CEF's os_crypt must use (autoreleased).
// Only valid after BeforeStart succeeded.
void KeychainNames(NSString** aService, NSString** aAccount);

}  // namespace chromium_runtime
#endif  // __OBJC__

}  // namespace whimsy

#endif  // mozilla_whimsy_nsWhimsyChromiumRuntime_h
