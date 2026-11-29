/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Whimsy's trackpad haptics (Elaris item 5). Zen has one fixed tap
// (Services.zen.playHapticFeedback, alignment only); this lets the front end
// (WhimsyHaptics.sys.mjs) pick the pattern that fits the moment: alignment
// for a divider or sidebar reaching its stop, level change for a tab landing
// in a folder or a space switch landing. Main thread only.

#import <AppKit/AppKit.h>

#include "nsWhimsyHaptics.h"

#include "nsObjCExceptions.h"

namespace whimsy {

NS_IMPL_ISUPPORTS(nsWhimsyHaptics, nsIWhimsyHaptics)

NS_IMETHODIMP
nsWhimsyHaptics::Perform(uint32_t aPattern) {
  NS_OBJC_BEGIN_TRY_BLOCK_RETURN;

  NSHapticFeedbackPattern pattern;
  switch (aPattern) {
    case nsIWhimsyHaptics::PATTERN_GENERIC:
      pattern = NSHapticFeedbackPatternGeneric;
      break;
    case nsIWhimsyHaptics::PATTERN_ALIGNMENT:
      pattern = NSHapticFeedbackPatternAlignment;
      break;
    case nsIWhimsyHaptics::PATTERN_LEVEL_CHANGE:
      pattern = NSHapticFeedbackPatternLevelChange;
      break;
    default:
      return NS_ERROR_INVALID_ARG;
  }
  // Default time is "when the next frame is drawn", so the tap lands with
  // the stop or the landing the person sees, not a frame ahead of it.
  [[NSHapticFeedbackManager defaultPerformer]
      performFeedbackPattern:pattern
             performanceTime:NSHapticFeedbackPerformanceTimeDefault];
  mPerformedCount++;
  return NS_OK;

  NS_OBJC_END_TRY_BLOCK_RETURN(NS_ERROR_FAILURE);
}

NS_IMETHODIMP
nsWhimsyHaptics::GetPerformedCount(uint32_t* aCount) {
  *aCount = mPerformedCount;
  return NS_OK;
}

}  // namespace whimsy
