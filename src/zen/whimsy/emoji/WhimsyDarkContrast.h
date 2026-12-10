/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

#ifndef mozilla_whimsy_WhimsyDarkContrast_h_
#define mozilla_whimsy_WhimsyDarkContrast_h_

#include "nsColor.h"

class nsIFrame;

namespace mozilla::whimsy {

// A colour's paint role, independent of its value. Image retains the existing
// inversion for SVG image documents and other image consumers.
enum class DarkColorRole { Background, Foreground, Line, Image };

// Use the existing hue/luminance transform, then select the darker candidate
// for backgrounds or the lighter candidate for foregrounds on inverted pages.
// A kept opaque background that loses contrast against an adapted light ancestor
// instead becomes a muted lighter tone; authored-dark ancestors are unchanged.
// Non-text paints (Line) only keep the lighter candidate on an authored-dark
// surface; on light surfaces they retain the bidirectional mapping.
// Text is always Foreground. Alpha is unchanged.
// Null frames, non-inverted pages, and image documents keep their old mapping.
nscolor MapDarkStyleColor(nscolor aColor, const nsIFrame* aFrame,
                         DarkColorRole aRole);

// The document's adaptive generation flag, independent of authored Zen Boosts.
bool IsAdaptiveDark(const nsIFrame* aFrame);

// Same authored-surface walk as CSS contrast, including root/body canvas
// propagation. True only when the light surface actually maps to dark.
bool IsOnAdaptedLightSurface(const nsIFrame* aFrame);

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
