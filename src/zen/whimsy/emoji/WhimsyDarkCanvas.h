/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

#ifndef mozilla_whimsy_WhimsyDarkCanvas_h_
#define mozilla_whimsy_WhimsyDarkCanvas_h_

#include "mozilla/AlreadyAddRefed.h"
#include "nsColor.h"

class imgIContainer;
class imgIRequest;
class nsIFrame;

namespace mozilla {
namespace dom {
class Document;
class HTMLCanvasElement;
}  // namespace dom
namespace gfx {
class SourceSurface;
}  // namespace gfx
namespace layers {
class ImageContainer;
}  // namespace layers

namespace whimsy {

// W30 canvas dark pages. A 2D canvas on a page that adaptive dark (or a Zen
// Boosts inversion) recolours gets its colours recoloured as it draws, the
// way the paint-time StyleColor mapping recolours CSS colours: fills,
// strokes, text, shadows and gradient stops. Colour-font glyphs (emoji)
// ignore the fill colour, and images keep their pixels, as <img> does.

// Whether the page aDoc belongs to is recoloured (its top browsing context
// is inverted).
bool IsDarkInverted(const dom::Document* aDoc);

// The frame a 2D canvas maps its colours through: its own primary frame
// while the page is recoloured, else null (no mapping). A canvas that isn't
// rendered (detached, display: none, a worker's) draws its colours as given,
// so hidden hit-testing canvases read back what they drew.
nsIFrame* DarkMappingFrame(const dom::HTMLCanvasElement* aCanvas);

// aColor through the page's mapping for aFrame (DarkMappingFrame's result);
// unchanged for a null frame.
nscolor MapDarkColor(nscolor aColor, const nsIFrame* aFrame);

// Whole SVG artwork keeps its authored paints: multiple saturated hues, or
// saturated colour with its own light details. Used by the Boosts resolver
// after it has established inversion, including an SVG image's override.
// Reads unmapped computed paints, including rendered <use> clones. No cached
// classification can outlive a style, animation, or sprite change.
bool IsSvgArtwork(const nsIFrame* aFrame);

// W31 box shadows on a recoloured page. A blurred shadow is a shadow, not a
// colour the page shows: inverting a dark one turns it into a light halo
// around its box. It stays a dark shadow of the same shape: the darker of
// its authored colour (aAuthored) and its recoloured one (aMapped). Returns
// aMapped unchanged when the page isn't recoloured.
nscolor DarkShadowColor(nscolor aMapped, nscolor aAuthored,
                        const nsIFrame* aFrame);

// W33 scrims on a recoloured page. A translucent dark backdrop laid over the
// whole viewport (a modal's or a menu's scrim) is there to dim what's under
// it; inverting it into a translucent white haze brightens the page instead.
// Its background stays the darker of its authored colour (aAuthored) and its
// recoloured one (aMapped) when aFrame is absolutely or fixed positioned,
// covers at least 90% of the viewport both ways, and its authored colour is
// translucent. Everything else, small translucent tints and tooltips
// included, keeps aMapped.
nscolor DarkScrimColor(nscolor aMapped, nscolor aAuthored,
                       const nsIFrame* aFrame);

// W33 raster logos and transparent ink artwork, in generated dark only and
// only over an authored-light surface mapped to dark. Extend the established
// logo classifier with sparse neutral ink up to 16M pixels, sampling at most
// 256x256 pixels once. Small one-colour icons and mixed lockups retain their
// existing rules. Opaque images, animations, emoji, colourful artwork, and
// vector image documents are excluded. Alpha and original pixels are unchanged.
// aImage is the oriented image used for painting aRequest. Rejection and both
// orientation copies are cached on the request's imgIContainer; later paints
// do no pixel analysis. Native-only analysis includes cross-origin images; nothing is
// exposed to page canvas/readback. Null means paint the original.
already_AddRefed<gfx::SourceSurface> DarkGlyphSurface(imgIRequest* aRequest,
                                                      imgIContainer* aImage,
                                                      const nsIFrame* aFrame);

// The same cached pixels in a synchronous image container for WebRender.
// Created once per image container, lazily when WebRender needs it.
already_AddRefed<layers::ImageContainer> DarkGlyphImage(imgIRequest* aRequest,
                                                        imgIContainer* aImage,
                                                        const nsIFrame* aFrame);

// Display time: whether this canvas's pixels still need the lightness flip
// as a filter. Contexts that can't recolour as they draw (WebGL, WebGPU,
// bitmap renderer, a worker's canvas) keep the old filter on a recoloured
// page, and a 2D canvas whose pixels were drawn in the other mode (before
// the page switched, or a print copy of a recoloured canvas) gets it until
// it next draws.
bool CanvasNeedsDarkFilter(dom::HTMLCanvasElement* aCanvas,
                           const nsIFrame* aFrame);

// aSurface through invert(1) hue-rotate(180deg), for the software paint
// path, keeping each pixel's alpha (a transparent canvas stays
// transparent); null if it couldn't be made. aFrame (the canvas's frame)
// dates the per-refresh pixel budget for the exact flip; past it, a cheaper
// fixed-point flip is used. aCache keeps the result on aSurface for the next
// paint; pass it only for a surface that never changes in place.
already_AddRefed<gfx::SourceSurface> DarkFiltered(gfx::SourceSurface* aSurface,
                                                  const nsIFrame* aFrame,
                                                  bool aCache);

}  // namespace whimsy
}  // namespace mozilla

#endif
