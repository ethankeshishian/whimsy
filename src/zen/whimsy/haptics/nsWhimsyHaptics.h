/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

#ifndef mozilla_nsWhimsyHaptics_h_
#define mozilla_nsWhimsyHaptics_h_

#include "nsIWhimsyHaptics.h"

#define WHIMSY_HAPTICS_CONTRACTID "@whimsy/haptics;1"

namespace whimsy {

/**
 * @brief Implementation of nsIWhimsyHaptics over AppKit's
 * NSHapticFeedbackManager. Plain C++ here; the Objective-C lives in
 * nsWhimsyHaptics.mm. Main thread only (MAIN_PROCESS_ONLY service).
 */
class nsWhimsyHaptics final : public nsIWhimsyHaptics {
  NS_DECL_ISUPPORTS
  NS_DECL_NSIWHIMSYHAPTICS

 public:
  nsWhimsyHaptics() = default;

 private:
  ~nsWhimsyHaptics() = default;

  uint32_t mPerformedCount = 0;
};

}  // namespace whimsy

#endif
