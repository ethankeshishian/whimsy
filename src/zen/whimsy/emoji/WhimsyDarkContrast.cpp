/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

#include "mozilla/whimsy/WhimsyDarkContrast.h"

#include <algorithm>
#include <array>
#include <cmath>

namespace mozilla::whimsy {

namespace {

// How far, in grey levels, an inverted colour may sit from the inverted grey
// of the same luminance. Small enough that black text reads at better than
// 5:1 on any inverted bright button; large enough that colours Zen already
// inverts well keep their exact values.
constexpr int kTolerance = 24;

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

}  // namespace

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
