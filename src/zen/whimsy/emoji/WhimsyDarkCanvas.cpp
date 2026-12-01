/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

#include "mozilla/whimsy/WhimsyDarkCanvas.h"

#include <algorithm>

#include "mozilla/TimeStamp.h"
#include "mozilla/dom/BrowsingContext.h"
#include "mozilla/dom/CanvasRenderingContext2D.h"
#include "mozilla/dom/Document.h"
#include "mozilla/dom/HTMLCanvasElement.h"
#include "mozilla/gfx/2D.h"
#include "mozilla/nsZenBoostsBackend.h"
#include "mozilla/whimsy/WhimsyEmoji.h"
#include "imgIContainer.h"
#include "imgIRequest.h"
#include "nsIFrame.h"
#include "nsIFrameInlines.h"
#include "nsPresContext.h"
#include "nsRefreshDriver.h"
#include "nsThreadUtils.h"

namespace mozilla::whimsy {

bool IsDarkInverted(const dom::Document* aDoc) {
  if (!aDoc) {
    return false;
  }
  const dom::BrowsingContext* bc = aDoc->GetBrowsingContext();
  return bc && bc->Top()->IsZenBoostsInverted();
}

nsIFrame* DarkMappingFrame(const dom::HTMLCanvasElement* aCanvas) {
  if (!aCanvas || !IsDarkInverted(aCanvas->OwnerDoc())) {
    return nullptr;
  }
  return aCanvas->GetPrimaryFrame();
}

nscolor MapDarkColor(nscolor aColor, const nsIFrame* aFrame) {
  return aFrame ? zen::nsZenBoostsBackend::ResolveStyleColor(aColor, aFrame)
                : aColor;
}

nscolor DarkShadowColor(nscolor aMapped, nscolor aAuthored,
                        const nsIFrame* aFrame) {
  if (aMapped == aAuthored || !aFrame ||
      !IsDarkInverted(aFrame->PresContext()->Document())) {
    return aMapped;
  }
  auto luma = [](nscolor aColor) {
    return 54 * NS_GET_R(aColor) + 183 * NS_GET_G(aColor) +
           19 * NS_GET_B(aColor);
  };
  return luma(aAuthored) < luma(aMapped) ? aAuthored : aMapped;
}

nscolor DarkScrimColor(nscolor aMapped, nscolor aAuthored,
                       const nsIFrame* aFrame) {
  const uint8_t alpha = NS_GET_A(aAuthored);
  if (aMapped == aAuthored || alpha == 0 || alpha == 255 || !aFrame ||
      !aFrame->IsAbsolutelyPositioned()) {
    return aMapped;
  }
  nsPresContext* presContext = aFrame->PresContext();
  if (!IsDarkInverted(presContext->Document())) {
    return aMapped;
  }
  const nsSize viewport = presContext->GetVisibleArea().Size();
  const nsSize size = aFrame->GetSize();
  if (int64_t(size.width) * 10 < int64_t(viewport.width) * 9 ||
      int64_t(size.height) * 10 < int64_t(viewport.height) * 9) {
    return aMapped;
  }
  return DarkShadowColor(aMapped, aAuthored, aFrame);
}

// Images larger than this are photos or illustrations, not logos, and aren't
// looked at.
static constexpr int64_t kGlyphMaxPixels = 1024 * 1024;

// The answer kept on a decoded surface: 1 no, 2 yes.
static gfx::UserDataKey sDarkGlyphKey;

static bool ClassifyDarkGlyph(gfx::SourceSurface* aSurface) {
  RefPtr<gfx::DataSourceSurface> data = aSurface->GetDataSurface();
  if (!data || data->GetFormat() != gfx::SurfaceFormat::B8G8R8A8) {
    return false;  // X8 surfaces are opaque.
  }
  const gfx::IntSize size = data->GetSize();
  gfx::DataSourceSurface::ScopedMap map(data, gfx::DataSourceSurface::READ);
  if (!map.IsMapped() || size.IsEmpty()) {
    return false;
  }
  uint64_t total = 0, clear = 0, solid = 0, dark = 0, tinted = 0;
  for (int32_t y = 0; y < size.height; y++) {
    const uint8_t* px = map.GetData() + y * map.GetStride();
    for (int32_t x = 0; x < size.width; x++, px += 4) {
      total++;
      const uint32_t a = px[3];
      if (a < 8) {
        clear++;
        continue;
      }
      if (a < 128) {
        continue;  // Antialiased edges say little about the colour.
      }
      solid++;
      // Premultiplied B, G, R.
      const uint32_t b = std::min<uint32_t>(px[0] * 255 / a, 255);
      const uint32_t g = std::min<uint32_t>(px[1] * 255 / a, 255);
      const uint32_t r = std::min<uint32_t>(px[2] * 255 / a, 255);
      if ((54 * r + 183 * g + 19 * b) < 96 * 256) {
        dark++;
      }
      if (std::max({r, g, b}) - std::min({r, g, b}) > 48) {
        tinted++;
      }
    }
  }
  return clear * 5 >= total && solid * 50 >= total && dark * 10 >= solid * 9 &&
         tinted * 20 <= solid;
}

bool IsDarkGlyphImage(imgIRequest* aRequest, const nsIFrame* aFrame) {
  if (!aRequest || !aFrame ||
      !IsDarkInverted(aFrame->PresContext()->Document()) ||
      IsEmojiPicture(aFrame->GetContent())) {
    return false;
  }
  uint32_t status = 0;
  if (NS_FAILED(aRequest->GetImageStatus(&status)) ||
      !(status & imgIRequest::STATUS_FRAME_COMPLETE) ||
      (status & imgIRequest::STATUS_ERROR)) {
    return false;
  }
  nsCOMPtr<imgIContainer> image;
  aRequest->GetImage(getter_AddRefs(image));
  if (!image || image->GetType() != imgIContainer::TYPE_RASTER) {
    return false;
  }
  bool animated = false;
  if (NS_FAILED(image->GetAnimated(&animated)) || animated ||
      image->WillDrawOpaqueNow()) {
    return false;
  }
  int32_t width = 0, height = 0;
  if (NS_FAILED(image->GetWidth(&width)) ||
      NS_FAILED(image->GetHeight(&height)) || width <= 0 || height <= 0 ||
      int64_t(width) * height > kGlyphMaxPixels) {
    return false;
  }
  RefPtr<gfx::SourceSurface> surface = image->GetFrame(
      imgIContainer::FRAME_FIRST, imgIContainer::FLAG_ASYNC_NOTIFY);
  if (!surface) {
    return false;
  }
  if (void* kept = surface->GetUserData(&sDarkGlyphKey)) {
    return kept == reinterpret_cast<void*>(2);
  }
  const bool glyph = ClassifyDarkGlyph(surface);
  surface->AddUserData(&sDarkGlyphKey, reinterpret_cast<void*>(glyph ? 2 : 1),
                       nullptr);
  return glyph;
}

bool CanvasNeedsDarkFilter(dom::HTMLCanvasElement* aCanvas,
                           const nsIFrame* aFrame) {
  if (!aCanvas || !aFrame) {
    return false;
  }
  const bool inverted = IsDarkInverted(aFrame->PresContext()->Document());
  if (aCanvas->IsOffscreen()) {
    return inverted;
  }
  switch (aCanvas->GetCurrentContextType()) {
    case dom::CanvasContextType::Canvas2D: {
      auto* context = static_cast<dom::CanvasRenderingContext2D*>(
          aCanvas->GetCurrentContext());
      const Maybe<bool> mapped =
          context ? context->WhimsyContentMapped() : Nothing();
      return mapped.isSome() && *mapped != inverted;
    }
    case dom::CanvasContextType::NoContext:
      return false;
    default:
      return inverted;
  }
}

// invert(1) then hue-rotate(180deg) on unpremultiplied colour is the affine
// map out = 1 + M * rgb, clamped to [0, 1]. These are M's rows.
static constexpr float kFlipR[3] = {0.574f, -1.430f, -0.144f};
static constexpr float kFlipG[3] = {-0.426f, -0.430f, -0.144f};
static constexpr float kFlipB[3] = {-0.426f, -1.430f, 0.856f};

// The exact flip, in float on unpremultiplied colour: the same lightness flip
// the WebRender path applies as filters.
static void FlipExact(const gfx::DataSourceSurface::ScopedMap& aIn,
                      const gfx::DataSourceSurface::ScopedMap& aOut,
                      const gfx::IntSize& aSize, bool aOpaque) {
  auto channel = [](float aValue) -> uint8_t {
    return uint8_t(std::clamp(aValue, 0.0f, 1.0f) * 255.0f + 0.5f);
  };
  for (int32_t y = 0; y < aSize.height; y++) {
    const uint8_t* from = aIn.GetData() + y * aIn.GetStride();
    uint8_t* to = aOut.GetData() + y * aOut.GetStride();
    for (int32_t x = 0; x < aSize.width; x++, from += 4, to += 4) {
      // B8G8R8A8 is premultiplied, stored B, G, R, A; X8's fourth byte is
      // unused.
      const uint8_t alpha = aOpaque ? 255 : from[3];
      if (alpha == 0) {
        to[0] = to[1] = to[2] = to[3] = 0;
        continue;
      }
      const float a = alpha / 255.0f;
      const float b = std::min(from[0] / 255.0f / a, 1.0f);
      const float g = std::min(from[1] / 255.0f / a, 1.0f);
      const float r = std::min(from[2] / 255.0f / a, 1.0f);
      const float outR = 1.0f + kFlipR[0] * r + kFlipR[1] * g + kFlipR[2] * b;
      const float outG = 1.0f + kFlipG[0] * r + kFlipG[1] * g + kFlipG[2] * b;
      const float outB = 1.0f + kFlipB[0] * r + kFlipB[1] * g + kFlipB[2] * b;
      to[0] = channel(std::clamp(outB, 0.0f, 1.0f) * a);
      to[1] = channel(std::clamp(outG, 0.0f, 1.0f) * a);
      to[2] = channel(std::clamp(outR, 0.0f, 1.0f) * a);
      to[3] = alpha;
    }
  }
}

// The cheaper flip for canvases past the per-frame budget (perf plan H1,
// owner-approved fallback): the same map applied straight to premultiplied
// colour, a * (1 + M * rgb) = a + M * (a * rgb), in 12-bit fixed point. No
// divides and no float, so it vectorises; it can differ from FlipExact by a
// rounding step on translucent pixels.
static constexpr int32_t Fixed(float aValue) {
  return int32_t(aValue * 4096.0f + (aValue < 0 ? -0.5f : 0.5f));
}

static void FlipFast(const gfx::DataSourceSurface::ScopedMap& aIn,
                     const gfx::DataSourceSurface::ScopedMap& aOut,
                     const gfx::IntSize& aSize, bool aOpaque) {
  constexpr int32_t rr = Fixed(kFlipR[0]), rg = Fixed(kFlipR[1]),
                    rb = Fixed(kFlipR[2]);
  constexpr int32_t gr = Fixed(kFlipG[0]), gg = Fixed(kFlipG[1]),
                    gb = Fixed(kFlipG[2]);
  constexpr int32_t br = Fixed(kFlipB[0]), bg = Fixed(kFlipB[1]),
                    bb = Fixed(kFlipB[2]);
  for (int32_t y = 0; y < aSize.height; y++) {
    const uint8_t* from = aIn.GetData() + y * aIn.GetStride();
    uint8_t* to = aOut.GetData() + y * aOut.GetStride();
    for (int32_t x = 0; x < aSize.width; x++, from += 4, to += 4) {
      const int32_t a = aOpaque ? 255 : from[3];
      // Premultiplied colour can't exceed alpha; clamp malformed pixels as
      // FlipExact's min(…, 1) does.
      const int32_t b = std::min<int32_t>(from[0], a);
      const int32_t g = std::min<int32_t>(from[1], a);
      const int32_t r = std::min<int32_t>(from[2], a);
      const int32_t top = a << 12;
      const int32_t outR =
          std::clamp<int32_t>(top + rr * r + rg * g + rb * b, 0, top);
      const int32_t outG =
          std::clamp<int32_t>(top + gr * r + gg * g + gb * b, 0, top);
      const int32_t outB =
          std::clamp<int32_t>(top + br * r + bg * g + bb * b, 0, top);
      to[0] = uint8_t((outB + 2048) >> 12);
      to[1] = uint8_t((outG + 2048) >> 12);
      to[2] = uint8_t((outR + 2048) >> 12);
      to[3] = uint8_t(a);
    }
  }
}

// Pixels the exact flip may spend per refresh, across all canvases (about
// 1-3 ms on the main thread); past it, FlipFast. WebRender pages never get
// here: they flip on the GPU (nsHTMLCanvasFrame's CreateWebRenderCommands).
static constexpr uint64_t kExactPixelsPerRefresh = 512 * 512;
static TimeStamp sBudgetRefresh;
static uint64_t sExactPixelsSpent = 0;

static bool TakeExactBudget(const nsIFrame* aFrame, uint64_t aPixels) {
  if (!NS_IsMainThread()) {
    return false;
  }
  TimeStamp refresh;
  if (aFrame) {
    if (nsRefreshDriver* driver = aFrame->PresContext()->RefreshDriver()) {
      refresh = driver->MostRecentRefresh();
    }
  }
  if (refresh != sBudgetRefresh) {
    sBudgetRefresh = refresh;
    sExactPixelsSpent = 0;
  }
  if (sExactPixelsSpent + aPixels > kExactPixelsPerRefresh) {
    return false;
  }
  sExactPixelsSpent += aPixels;
  return true;
}

// With aCache, the flipped copy rides on its source surface as user data, so
// painting an unchanged canvas again (a repaint over it, drawWindow, print)
// reuses it, and the copy is freed with the source. Only for sources that
// never change in place (an image-backed canvas's frame); a snapshot
// borrowed from a buffer provider may alias its buffer.
static gfx::UserDataKey sDarkFilteredKey;

static void ReleaseDarkFiltered(void* aData) {
  static_cast<gfx::SourceSurface*>(aData)->Release();
}

already_AddRefed<gfx::SourceSurface> DarkFiltered(gfx::SourceSurface* aSurface,
                                                  const nsIFrame* aFrame,
                                                  bool aCache) {
  if (!aSurface) {
    return nullptr;
  }
  if (aCache) {
    if (auto* cached = static_cast<gfx::SourceSurface*>(
            aSurface->GetUserData(&sDarkFilteredKey))) {
      return do_AddRef(cached);
    }
  }
  RefPtr<gfx::DataSourceSurface> source = aSurface->GetDataSurface();
  if (!source || (source->GetFormat() != gfx::SurfaceFormat::B8G8R8A8 &&
                  source->GetFormat() != gfx::SurfaceFormat::B8G8R8X8)) {
    return nullptr;
  }
  const bool opaque = source->GetFormat() == gfx::SurfaceFormat::B8G8R8X8;
  const gfx::IntSize size = source->GetSize();
  RefPtr<gfx::DataSourceSurface> result =
      gfx::Factory::CreateDataSourceSurface(size, source->GetFormat());
  if (!result) {
    return nullptr;
  }
  {
    gfx::DataSourceSurface::ScopedMap in(source, gfx::DataSourceSurface::READ);
    gfx::DataSourceSurface::ScopedMap out(result,
                                          gfx::DataSourceSurface::WRITE);
    if (!in.IsMapped() || !out.IsMapped()) {
      return nullptr;
    }
    const uint64_t pixels = uint64_t(size.width) * uint64_t(size.height);
    if (TakeExactBudget(aFrame, pixels)) {
      FlipExact(in, out, size, opaque);
    } else {
      FlipFast(in, out, size, opaque);
    }
  }
  RefPtr<gfx::SourceSurface> filtered = result.forget();
  if (aCache) {
    aSurface->AddUserData(&sDarkFilteredKey, do_AddRef(filtered).take(),
                          ReleaseDarkFiltered);
  }
  return filtered.forget();
}

}  // namespace mozilla::whimsy
