/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

#include "mozilla/whimsy/WhimsyDarkCanvas.h"

#include <algorithm>
#include <cstdlib>

#include "ImageContainer.h"
#include "mozilla/StyleColorInlines.h"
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
#include "nsFrameStateBits.h"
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

// Work in authored, unpremultiplied sRGB. A light blue hand is a light
// detail, too; restricting this to white/grey would miss coloured glyphs.
struct ArtworkPalette {
  bool mColour = false, mLight = false, mMultipleHues = false;
  bool mLightDetails = false;
  nscolor mFirstColour = 0, mFirstLight = 0;
  int mHue = 0;

  static bool Different(nscolor a, nscolor b) {
    return std::abs(int(NS_GET_R(a)) - int(NS_GET_R(b))) > 32 ||
           std::abs(int(NS_GET_G(a)) - int(NS_GET_G(b))) > 32 ||
           std::abs(int(NS_GET_B(a)) - int(NS_GET_B(b))) > 32;
  }

  static bool IsColour(nscolor aColor) {
    const int hi =
        std::max({NS_GET_R(aColor), NS_GET_G(aColor), NS_GET_B(aColor)});
    const int lo =
        std::min({NS_GET_R(aColor), NS_GET_G(aColor), NS_GET_B(aColor)});
    return hi - lo >= 16 && (hi - lo) * 4 > hi;
  }

  void Add(nscolor aColor) {
    if (NS_GET_A(aColor) < 128) {
      return;
    }
    const int r = NS_GET_R(aColor), g = NS_GET_G(aColor), b = NS_GET_B(aColor);
    const int hi = std::max({r, g, b}), lo = std::min({r, g, b});
    if (lo >= 96 && 54 * r + 183 * g + 19 * b >= 160 * 256) {
      mLightDetails |= mColour && Different(mFirstColour, aColor);
      if (!mLight) {
        mFirstLight = aColor;
      }
      mLight = true;
    }
    if (IsColour(aColor)) {
      mLightDetails |= mLight && Different(mFirstLight, aColor);
      const int spread = hi - lo;
      int hue = hi == r ? 60 * (g - b) / spread
                       : hi == g ? 120 + 60 * (b - r) / spread
                                 : 240 + 60 * (r - g) / spread;
      hue = (hue + 360) % 360;
      if (mColour) {
        const int distance = std::abs(hue - mHue);
        mMultipleHues |= std::min(distance, 360 - distance) > 30;
      } else {
        mHue = hue;
        mFirstColour = aColor;
      }
      mColour = true;
    }
  }

  bool HasLightDetails() const { return mLightDetails; }
};

static bool SvgArtwork(const nsIFrame* aFrame, ArtworkPalette& aPalette,
                       uint32_t& aRemaining, uint32_t aDepth) {
  // Bound paint-time work. Complex illustrations and paint servers are
  // conservatively artwork, rather than risking a partially recoloured image.
  if (!aRemaining || aDepth > 32) {
    return true;
  }
  --aRemaining;
  if (aFrame->HasAnyStateBits(NS_FRAME_IS_NONDISPLAY)) {
    return false;
  }
  if (aFrame->StyleVisibility()->IsVisible() &&
      (aFrame->IsSVGGeometryFrame() || aFrame->IsInSVGTextSubtree())) {
    const auto* svg = aFrame->StyleSVG();
    for (const auto* paint : {svg->HasFill() ? &svg->mFill : nullptr,
                              svg->HasStroke() ? &svg->mStroke : nullptr}) {
      if (!paint) {
        continue;
      }
      if (!paint->kind.IsColor()) {
        return true;  // gradient, pattern, or context paint
      }
      // Resolve currentColor without a frame: never re-enter mapped paints.
      aPalette.Add(paint->kind.AsColor().CalcColor(
          aFrame->StyleText()->mColor));
    }
    if (aPalette.mMultipleHues || aPalette.HasLightDetails()) {
      return true;
    }
  }
  for (const nsIFrame* child : aFrame->PrincipalChildList()) {
    if (SvgArtwork(child, aPalette, aRemaining, aDepth + 1)) {
      return true;
    }
  }
  return false;
}

bool IsSvgArtwork(const nsIFrame* aFrame) {
  if (!aFrame || (!aFrame->IsSVGFrame() && !aFrame->IsInSVGTextSubtree())) {
    return false;
  }
  const nsIFrame* root = aFrame;
  while (!root->IsSVGOuterSVGFrame()) {
    root = root->GetParent();
    if (!root || (!root->IsSVGFrame() && !root->IsInSVGTextSubtree())) {
      return false;
    }
  }
  ArtworkPalette palette;
  uint32_t remaining = 256;
  return SvgArtwork(root, palette, remaining, 0);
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

// Both negative classifications and recoloured pixels ride on the immutable
// decoded source. The container holds only the copy, never the source, so this
// ownership has no cycle. A new decoded surface gets a new classification.
struct DarkGlyphData {
  RefPtr<gfx::SourceSurface> mSurface;
  RefPtr<layers::ImageContainer> mImage;
};
static gfx::UserDataKey sDarkGlyphKey;

static void ReleaseDarkGlyph(void* aData) {
  delete static_cast<DarkGlyphData*>(aData);
}

// Compare premultiplied bytes directly: luma <96, channel spread <=48 and
// HSV saturation <=25%. The relative limit keeps even dark saturated colours
// intact. Ignore near-clear pixels whose unpremultiplied colour is unreliable.
static bool IsDarkNeutral(const uint8_t* aPixel) {
  const uint32_t a = aPixel[3];
  const uint32_t b = aPixel[0], g = aPixel[1], r = aPixel[2];
  const uint32_t hi = std::max({r, g, b});
  const uint32_t spread = hi - std::min({r, g, b});
  return a >= 8 && (54 * r + 183 * g + 19 * b) * 255 < 96 * 256 * a &&
         spread * 255 <= 48 * a && spread * 4 <= hi;
}

// Any hue, luma <96 and no channel above 140: the ink of a one-colour dark
// icon such as a navy glyph. Luma alone would take bright red or blue.
static bool IsDark(const uint8_t* aPixel) {
  const uint32_t a = aPixel[3];
  const uint32_t hi = std::max({aPixel[0], aPixel[1], aPixel[2]});
  return a >= 8 &&
         (54 * aPixel[2] + 183 * aPixel[1] + 19 * aPixel[0]) * 255 <
             96 * 256 * a &&
         hi * 255 <= 140 * a;
}

// What a transparent image's ink allows: nothing, its dark greys only (a
// colour mark beside a grey word), or every dark pixel (a one-colour icon,
// whatever its hue).
enum class DarkGlyph { None, Neutral, All };

static already_AddRefed<gfx::SourceSurface> LightenDarkGlyph(
    gfx::SourceSurface* aSurface, DarkGlyph aKind);

static DarkGlyph ClassifyDarkGlyph(gfx::SourceSurface* aSurface) {
  RefPtr<gfx::DataSourceSurface> data = aSurface->GetDataSurface();
  if (!data || data->GetFormat() != gfx::SurfaceFormat::B8G8R8A8) {
    return DarkGlyph::None;  // X8 surfaces are opaque.
  }
  const gfx::IntSize size = data->GetSize();
  gfx::DataSourceSurface::ScopedMap map(data, gfx::DataSourceSurface::READ);
  if (!map.IsMapped() || size.IsEmpty()) {
    return DarkGlyph::None;
  }
  uint64_t total = uint64_t(size.width) * size.height;
  if (total > kGlyphMaxPixels) {
    return DarkGlyph::None;
  }
  uint64_t clear = 0, solid = 0, dark = 0, anyDark = 0, paleNeutral = 0;
  ArtworkPalette palette;
  int minR = 255, minG = 255, minB = 255, maxR = 0, maxG = 0, maxB = 0;
  gfx::IntRect colourBounds, darkBounds;
  for (int32_t y = 0; y < size.height; y++) {
    const uint8_t* px = map.GetData() + y * map.GetStride();
    for (int32_t x = 0; x < size.width; x++, px += 4) {
      const uint32_t a = px[3];
      if (a < 8) {
        clear++;
      } else if (a >= 128) {
        solid++;
        const int r8 = px[2] * 255 / a, g8 = px[1] * 255 / a,
                  b8 = px[0] * 255 / a;
        const nscolor colour = NS_RGB(r8, g8, b8);
        palette.Add(colour);
        minR = std::min(minR, r8);
        minG = std::min(minG, g8);
        minB = std::min(minB, b8);
        maxR = std::max(maxR, r8);
        maxG = std::max(maxG, g8);
        maxB = std::max(maxB, b8);
        if (ArtworkPalette::IsColour(colour)) {
          colourBounds = colourBounds.Union(gfx::IntRect(x, y, 1, 1));
        }
        if (IsDark(px)) {
          anyDark++;
        }
        if (IsDarkNeutral(px)) {
          dark++;
          darkBounds = darkBounds.Union(gfx::IntRect(x, y, 1, 1));
          continue;
        }
        const uint32_t b = px[0], g = px[1], r = px[2];
        const uint32_t spread = std::max({r, g, b}) - std::min({r, g, b});
        if (spread * 255 <= 48 * a) {
          paleNeutral++;
        }
      }
    }
  }
  // A coloured mark no longer vetoes its neighbouring grey word, but the
  // image must read as flat ink: a real share of dark neutral pixels, and
  // almost no light or mid greys. Cut-out photos and black-and-white badges
  // have plenty of those, and flipping only their darks would wreck them.
  if (clear * 5 < total || solid * 50 < total || palette.HasLightDetails()) {
    return DarkGlyph::None;
  }
  // The old 90%-dark rule also took dark multicolour artwork. Only a
  // genuinely single ink colour may lighten all hues. Alpha edges have the
  // same unpremultiplied colour, within decode rounding.
  if (anyDark * 10 >= solid * 9 && !palette.mMultipleHues && maxR - minR <= 32 &&
      maxG - minG <= 32 && maxB - minB <= 32) {
    return DarkGlyph::All;
  }
  // A separate grey word beside a colour mark still lightens (Mail), while
  // dark interiors inside the colour artwork keep every original pixel.
  if (!colourBounds.IsEmpty() && colourBounds.Intersects(darkBounds)) {
    return DarkGlyph::None;
  }
  return dark * 10 >= solid && paleNeutral * 10 <= solid ? DarkGlyph::Neutral
                                                          : DarkGlyph::None;
}

static DarkGlyphData* GetDarkGlyphData(imgIRequest* aRequest,
                                       imgIContainer* aImage,
                                       const nsIFrame* aFrame) {
  if (!aRequest || !aImage || !aFrame ||
      !IsDarkInverted(aFrame->PresContext()->Document()) ||
      IsEmojiPicture(aFrame->GetContent())) {
    return nullptr;
  }
  uint32_t status = 0;
  if (NS_FAILED(aRequest->GetImageStatus(&status)) ||
      !(status & imgIRequest::STATUS_FRAME_COMPLETE) ||
      (status & imgIRequest::STATUS_ERROR) ||
      aImage->GetType() != imgIContainer::TYPE_RASTER) {
    return nullptr;
  }
  bool animated = false;
  if (NS_FAILED(aImage->GetAnimated(&animated)) || animated ||
      aImage->WillDrawOpaqueNow()) {
    return nullptr;
  }
  int32_t width = 0, height = 0;
  if (NS_FAILED(aImage->GetWidth(&width)) ||
      NS_FAILED(aImage->GetHeight(&height)) || width <= 0 || height <= 0 ||
      int64_t(width) * height > kGlyphMaxPixels) {
    return nullptr;
  }
  RefPtr<gfx::SourceSurface> surface = aImage->GetFrame(
      imgIContainer::FRAME_FIRST, imgIContainer::FLAG_ASYNC_NOTIFY);
  if (!surface) {
    return nullptr;
  }
  if (auto* kept =
          static_cast<DarkGlyphData*>(surface->GetUserData(&sDarkGlyphKey))) {
    return kept;
  }
  auto* data = new DarkGlyphData;
  if (DarkGlyph kind = ClassifyDarkGlyph(surface); kind != DarkGlyph::None) {
    data->mSurface = LightenDarkGlyph(surface, kind);
  }
  surface->AddUserData(&sDarkGlyphKey, data, ReleaseDarkGlyph);
  return data;
}

already_AddRefed<gfx::SourceSurface> DarkGlyphSurface(imgIRequest* aRequest,
                                                      imgIContainer* aImage,
                                                      const nsIFrame* aFrame) {
  DarkGlyphData* data = GetDarkGlyphData(aRequest, aImage, aFrame);
  if (!data) {
    return nullptr;
  }
  return do_AddRef(data->mSurface);
}

already_AddRefed<layers::ImageContainer> DarkGlyphImage(
    imgIRequest* aRequest, imgIContainer* aImage, const nsIFrame* aFrame) {
  DarkGlyphData* data = GetDarkGlyphData(aRequest, aImage, aFrame);
  if (!data || !data->mSurface) {
    return nullptr;
  }
  if (!data->mImage) {
    data->mImage = new layers::ImageContainer(
        layers::ImageUsageType::WebRenderFallbackData,
        layers::ImageContainer::SYNCHRONOUS);
    RefPtr<layers::SourceSurfaceImage> image =
        new layers::SourceSurfaceImage(data->mSurface);
    data->mImage->SetCurrentImageInTransaction(image);
  }
  return do_AddRef(data->mImage);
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

// The same fixed-point lightness flip as FlipFast, restricted to eligible
// ink. Copy every other byte verbatim, including alpha and saturated colour.
// Logos pay for this once per decoded surface, outside the canvas budget.
static already_AddRefed<gfx::SourceSurface> LightenDarkGlyph(
    gfx::SourceSurface* aSurface, DarkGlyph aKind) {
  RefPtr<gfx::DataSourceSurface> source = aSurface->GetDataSurface();
  if (!source || source->GetFormat() != gfx::SurfaceFormat::B8G8R8A8) {
    return nullptr;
  }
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
    constexpr int32_t rr = Fixed(kFlipR[0]), rg = Fixed(kFlipR[1]),
                      rb = Fixed(kFlipR[2]);
    constexpr int32_t gr = Fixed(kFlipG[0]), gg = Fixed(kFlipG[1]),
                      gb = Fixed(kFlipG[2]);
    constexpr int32_t br = Fixed(kFlipB[0]), bg = Fixed(kFlipB[1]),
                      bb = Fixed(kFlipB[2]);
    for (int32_t y = 0; y < size.height; y++) {
      const uint8_t* from = in.GetData() + y * in.GetStride();
      uint8_t* to = out.GetData() + y * out.GetStride();
      for (int32_t x = 0; x < size.width; x++, from += 4, to += 4) {
        std::copy_n(from, 4, to);
        if (aKind == DarkGlyph::All ? !IsDark(from) : !IsDarkNeutral(from)) {
          continue;
        }
        const int32_t top = int32_t(from[3]) << 12;
        const int32_t b = from[0], g = from[1], r = from[2];
        to[0] = uint8_t(
            (std::clamp(top + br * r + bg * g + bb * b, 0, top) + 2048) >> 12);
        to[1] = uint8_t(
            (std::clamp(top + gr * r + gg * g + gb * b, 0, top) + 2048) >> 12);
        to[2] = uint8_t(
            (std::clamp(top + rr * r + rg * g + rb * b, 0, top) + 2048) >> 12);
      }
    }
  }
  return result.forget();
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
