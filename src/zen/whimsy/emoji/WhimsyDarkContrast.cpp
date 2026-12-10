/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

#include "mozilla/whimsy/WhimsyDarkContrast.h"

#include <algorithm>
#include <array>
#include <cmath>

#include "mozilla/StyleColorInlines.h"
#include "mozilla/dom/BrowsingContext.h"
#include "mozilla/dom/Document.h"
#include "mozilla/dom/Element.h"
#include "mozilla/nsZenBoostsBackend.h"
#include "mozilla/whimsy/WhimsyEmoji.h"
#include "nsGenericHTMLElement.h"
#include "nsIFrame.h"
#include "nsIFrameInlines.h"
#include "nsPresContext.h"
#include "nsStyleStruct.h"

namespace mozilla::whimsy {

namespace {

// How far, in grey levels, an inverted colour may sit from the inverted grey
// of the same luminance. Small enough that black text reads at better than
// 5:1 on any inverted bright button; large enough that colours Zen already
// inverts well keep their exact values.
constexpr int kTolerance = 24;

constexpr float kAuthoredDarkLuminance = 0.2f;
constexpr uint8_t kSurfaceAlpha = 128;
constexpr uint32_t kMaxSurfaceAncestors = 32;

// Preserve already-dark surfaces unless keeping one erases an authored edge
// against a light surface that became dark (for example, crossword squares).
constexpr float kCollapsedBackgroundContrast = 1.3f;
constexpr float kMutedBackgroundContrast = 2.25f;
constexpr float kMaxMutedBackgroundLuminance = 0.3f;

// sRGB level (0..255) -> linear light, increasing.
const std::array<float, 256>& LinearTable() {
  static const std::array<float, 256> kTable = [] {
    std::array<float, 256> table{};
    for (int i = 0; i < 256; ++i) {
      const float c = i / 255.0f;
      table[i] = c <= 0.04045f ? c / 12.92f
                               : std::pow((c + 0.055f) / 1.055f, 2.4f);
    }
    return table;
  }();
  return kTable;
}

// The nearest sRGB level for a linear value.
int Level(float aLinear) {
  const auto& table = LinearTable();
  const auto it = std::lower_bound(table.begin(), table.end(), aLinear);
  if (it == table.begin()) {
    return 0;
  }
  if (it == table.end()) {
    return 255;
  }
  const int i = int(it - table.begin());
  return *it - aLinear < aLinear - table[i - 1] ? i : i - 1;
}

float Luminance(int aR, int aG, int aB) {
  const auto& table = LinearTable();
  return 0.2126f * table[aR] + 0.7152f * table[aG] + 0.0722f * table[aB];
}

// Read the authored background, including currentColor, without re-entering
// the frame-aware mapper. No paint cache: style/ancestor changes apply at once.
nscolor AuthoredBackground(const nsIFrame* aFrame) {
  return aFrame->StyleBackground()->mBackgroundColor.CalcColor(
      *aFrame->Style(), nullptr);
}

bool IsDarkSurface(nscolor aColor) {
  return Luminance(NS_GET_R(aColor), NS_GET_G(aColor), NS_GET_B(aColor)) <
         kAuthoredDarkLuminance;
}

nscolor AuthoredCanvas(const dom::Document* aDoc,
                       const nsIFrame** aSurfaceFrame = nullptr) {
  if (aSurfaceFrame) {
    const auto* root = aDoc->GetRootElement();
    *aSurfaceFrame = root ? root->GetPrimaryFrame() : nullptr;
  }
  // Match the canvas fallback: root background first, then the HTML body.
  for (const dom::Element* element :
       {aDoc->GetRootElement(), static_cast<dom::Element*>(aDoc->GetBody())}) {
    const nsIFrame* frame = element ? element->GetPrimaryFrame() : nullptr;
    if (frame) {
      const nscolor color = AuthoredBackground(frame);
      if (NS_GET_A(color) >= kSurfaceAlpha) {
        if (aSurfaceFrame) {
          *aSurfaceFrame = frame;
        }
        return color;
      }
    }
  }
  return NS_RGB(255, 255, 255);
}

nscolor AuthoredSurface(const nsIFrame* aFrame,
                        const nsIFrame** aSurfaceFrame = nullptr,
                        bool aIncludeSelf = true) {
  const dom::Document* doc = aFrame->PresContext()->Document();
  const nsIFrame* frame = aIncludeSelf ? aFrame : aFrame->GetParent();
  if (frame && (frame->IsSVGFrame() || frame->IsInSVGTextSubtree())) {
    // Shapes paint on the surrounding HTML surface, starting at the outer SVG.
    // A shape's fill is never itself a background for this decision.
    for (uint32_t i = 0;
         frame && !frame->IsSVGOuterSVGFrame() && i < kMaxSurfaceAncestors;
         ++i) {
      frame = frame->GetParent();
    }
    if (!frame || !frame->IsSVGOuterSVGFrame()) {
      return AuthoredCanvas(doc, aSurfaceFrame);
    }
  }
  for (uint32_t i = 0; frame && i < kMaxSurfaceAncestors;
       ++i, frame = frame->GetParent()) {
    const nscolor color = AuthoredBackground(frame);
    if (NS_GET_A(color) >= kSurfaceAlpha) {
      if (aSurfaceFrame) {
        *aSurfaceFrame = frame;
      }
      return color;
    }
  }
  return AuthoredCanvas(doc, aSurfaceFrame);
}

float Contrast(float a, float b) {
  return (std::max(a, b) + 0.05f) / (std::min(a, b) + 0.05f);
}

nscolor MutedBackground(nscolor aColor, float aSurfaceLight) {
  const float target = std::min(
      kMaxMutedBackgroundLuminance,
      (aSurfaceLight + 0.05f) * kMutedBackgroundContrast - 0.05f);
  const int r = NS_GET_R(aColor), g = NS_GET_G(aColor), b = NS_GET_B(aColor);
  // Equal sRGB offsets preserve hue and channel spread (chroma), subject to
  // gamut clipping, and give pure black a neutral lift. Find the offset with
  // the existing luminance table: at most eight steps, without allocation.
  const auto lightAt = [&](int aOffset) {
    return Luminance(std::min(255, r + aOffset),
                     std::min(255, g + aOffset),
                     std::min(255, b + aOffset));
  };
  int low = 0, high = 255;
  while (low < high) {
    const int mid = (low + high) / 2;
    if (lightAt(mid) < target) {
      low = mid + 1;
    } else {
      high = mid;
    }
  }
  if (low > 0 && target - lightAt(low - 1) < lightAt(low) - target) {
    --low;
  }
  return NS_RGBA(std::min(255, r + low), std::min(255, g + low),
                 std::min(255, b + low), NS_GET_A(aColor));
}

}  // namespace

bool IsAdaptiveDark(const nsIFrame* aFrame) {
  const auto* bc =
      aFrame ? aFrame->PresContext()->Document()->GetBrowsingContext() : nullptr;
  return bc && bc->GetIsWhimsyAdaptiveDark();
}

bool IsOnAdaptedLightSurface(const nsIFrame* aFrame) {
  if (!aFrame) {
    return false;
  }
  const nsIFrame* surface = nullptr;
  const nscolor authored = AuthoredSurface(aFrame, &surface);
  // Map the frame that owns the surface. An image's SVG siblings can be
  // colourful artwork, but that doesn't preserve its surrounding HTML white.
  return !IsDarkSurface(authored) &&
         IsDarkSurface(MapDarkStyleColor(authored, surface ? surface : aFrame,
                                         DarkColorRole::Background));
}

nscolor MapDarkStyleColor(nscolor aColor, const nsIFrame* aFrame,
                         DarkColorRole aRole) {
  const nscolor mapped =
      zen::nsZenBoostsBackend::ResolveStyleColor(aColor, aFrame);
  if (mapped == aColor || !aFrame) {
    return mapped;
  }
  // Keep the existing emoji exemption, including backgrounds inside an emoji.
  if (IsInSvgEmoji(aFrame)) {
    return aColor;
  }
  const dom::Document* doc = aFrame->PresContext()->Document();
  const dom::BrowsingContext* bc = doc->GetBrowsingContext();
  if (aRole == DarkColorRole::Image || doc->IsBeingUsedAsImage() || !bc ||
      !bc->Top()->IsZenBoostsInverted()) {
    return mapped;
  }
  if (aRole == DarkColorRole::Line && !IsDarkSurface(AuthoredSurface(aFrame))) {
    return mapped;
  }
  const float originalLight =
      Luminance(NS_GET_R(aColor), NS_GET_G(aColor), NS_GET_B(aColor));
  const float mappedLight =
      Luminance(NS_GET_R(mapped), NS_GET_G(mapped), NS_GET_B(mapped));
  const bool keepOriginal = aRole == DarkColorRole::Background
                                ? originalLight <= mappedLight
                                : originalLight >= mappedLight;
  // Translucent backgrounds (notably modal scrims) must still dim what is
  // behind them. Rescue opaque surfaces, without turning overlays into haze.
  if (aRole == DarkColorRole::Background && keepOriginal &&
      NS_GET_A(aColor) == 255) {
    const nsIFrame* surfaceFrame = nullptr;
    // A background paints on its parent surface, unlike a line on its own box.
    const nscolor surface = AuthoredSurface(aFrame, &surfaceFrame, false);
    const float surfaceLight =
        Luminance(NS_GET_R(surface), NS_GET_G(surface), NS_GET_B(surface));
    if (!IsDarkSurface(surface) && originalLight < surfaceLight) {
      // A light authored surface takes the ordinary mapping, so no recursive
      // MapDarkStyleColor call (or second ancestor walk) is needed here.
      const nscolor mappedSurface = zen::nsZenBoostsBackend::ResolveStyleColor(
          surface, surfaceFrame ? surfaceFrame : aFrame);
      const float mappedSurfaceLight = Luminance(
          NS_GET_R(mappedSurface), NS_GET_G(mappedSurface),
          NS_GET_B(mappedSurface));
      if (IsDarkSurface(mappedSurface) &&
          Contrast(originalLight, mappedSurfaceLight) <
              kCollapsedBackgroundContrast) {
        return MutedBackground(aColor, mappedSurfaceLight);
      }
    }
  }
  // Choose the entire colour, preserving the existing hue and alpha handling.
  return keepOriginal ? aColor : mapped;
}

void KeepLightnessFlipped(nscolor aOriginal, int& aR, int& aG, int& aB) {
  const auto& table = LinearTable();
  const int target = 255 - Level(Luminance(NS_GET_R(aOriginal),
                                           NS_GET_G(aOriginal),
                                           NS_GET_B(aOriginal)));
  const float luminance = Luminance(aR, aG, aB);
  const int level = Level(luminance);
  if (level > target + kTolerance && luminance > 0.0f) {
    // Too bright: scale linear light down, which keeps hue and saturation.
    const float k = table[target + kTolerance] / luminance;
    aR = Level(table[aR] * k);
    aG = Level(table[aG] * k);
    aB = Level(table[aB] * k);
  } else if (level < target - kTolerance && luminance < 1.0f) {
    // Too dark: mix toward white in linear light.
    const float f = (table[target - kTolerance] - luminance) / (1.0f - luminance);
    aR = Level(table[aR] + f * (1.0f - table[aR]));
    aG = Level(table[aG] + f * (1.0f - table[aG]));
    aB = Level(table[aB] + f * (1.0f - table[aB]));
  }
}

}  // namespace mozilla::whimsy
