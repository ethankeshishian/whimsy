/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

#ifndef mozilla_whimsy_WhimsyDarkContrast_h_
#define mozilla_whimsy_WhimsyDarkContrast_h_

#include "nsColor.h"

namespace mozilla::whimsy {

// W33 dark contrast. Zen Boosts' inversion (zenInvertColorChannel, which
// adaptive dark pages use) flips HSL lightness and keeps hue and saturation.
// HSL lightness is not how bright a colour looks: a bright yellow (#FFD814)
// comes out #EBC400, still bright, while its black text flips to near-white,
// so the text is unreadable. A dark saturated blue link stays dark on the
// now-dark page the same way.
//
// Called with the original colour and the HSL-inverted channels (0..255),
// this keeps the inverted colour's luminance within kTolerance grey levels
// of the inverted grey of the same luminance: a grey of level v inverts to
// 255 - v, and every other colour now inverts about as far. Too bright, it
// is darkened by scaling its linear channels (hue and saturation kept); too
// dark, it is lightened toward white. Greys and colours that already invert
// about as far are left exactly as they were.
void KeepLightnessFlipped(nscolor aOriginal, int& aR, int& aG, int& aB);

}  // namespace mozilla::whimsy

#endif  // mozilla_whimsy_WhimsyDarkContrast_h_
