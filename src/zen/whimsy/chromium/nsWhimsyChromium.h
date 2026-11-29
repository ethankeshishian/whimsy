/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

#ifndef mozilla_whimsy_nsWhimsyChromium_h
#define mozilla_whimsy_nsWhimsyChromium_h

#include "nsIWhimsyChromiumSpike.h"
#include "nsIWhimsyEngineTab.h"

namespace whimsy {

// W32 spike: Chromium's engine tab service (nsIWhimsyEngineTab, engine
// "chromium"), CEF in Alloy style under ChildView, plus the spike's
// measurements (nsIWhimsyChromiumSpike).
class nsWhimsyChromium final : public nsIWhimsyEngineTab,
                               public nsIWhimsyChromiumSpike {
 public:
  NS_DECL_ISUPPORTS
  NS_DECL_NSIWHIMSYENGINETAB
  NS_DECL_NSIWHIMSYCHROMIUMSPIKE

  nsWhimsyChromium() = default;

 private:
  ~nsWhimsyChromium() = default;
};

}  // namespace whimsy

#endif  // mozilla_whimsy_nsWhimsyChromium_h
