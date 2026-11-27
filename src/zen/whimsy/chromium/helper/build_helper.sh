#!/bin/sh
# W32 Chromium spike: builds the CEF helper bundles OUTSIDE the repo, next to
# the downloaded CEF distribution, in the layout CEF expects inside an app's
# Contents/Frameworks:
#   <dist>/runtime/Frameworks/Chromium Embedded Framework.framework -> Release/...
#   <dist>/runtime/Frameworks/Whimsy Chromium Helper[ (GPU|Renderer|Plugin|Alerts)].app
# Usage: sh build_helper.sh [cef-dist-dir]   (default: ~/Repos/whimsy-handoff/chromium/cef-dist/current)
# The binaries are linker-signed (ad hoc) by clang on arm64; nothing else is signed.
set -eu
DIST="${1:-$HOME/Repos/whimsy-handoff/chromium/cef-dist/current}"
DIST="$(cd "$DIST" && pwd -P)"
HERE="$(cd "$(dirname "$0")" && pwd)"
OUT="$(dirname "$DIST")/runtime/Frameworks"
mkdir -p "$OUT"
ln -sfn "$DIST/Release/Chromium Embedded Framework.framework" "$OUT/Chromium Embedded Framework.framework"
TMP="$(mktemp -d)"
xcrun clang -O2 -arch arm64 -mmacosx-version-min=12.0 -DCEF_API_VERSION=15800 \
  -I "$DIST" "$HERE/whimsy_chromium_helper.c" -o "$TMP/helper"
for variant in "" " (GPU)" " (Renderer)" " (Plugin)" " (Alerts)"; do
  name="Whimsy Chromium Helper$variant"
  suffix="$(printf '%s' "$variant" | tr -d ' ()' | tr 'A-Z' 'a-z')"
  id="org.whimsy.chromium.helper${suffix:+.$suffix}"
  app="$OUT/$name.app"
  rm -rf "$app"
  mkdir -p "$app/Contents/MacOS"
  cp "$TMP/helper" "$app/Contents/MacOS/$name"
  cat > "$app/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleDevelopmentRegion</key><string>en</string>
  <key>CFBundleDisplayName</key><string>$name</string>
  <key>CFBundleExecutable</key><string>$name</string>
  <key>CFBundleIdentifier</key><string>$id</string>
  <key>CFBundleInfoDictionaryVersion</key><string>6.0</string>
  <key>CFBundleName</key><string>$name</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleVersion</key><string>1.0</string>
  <key>LSEnvironment</key><dict><key>MallocNanoZone</key><string>0</string></dict>
  <key>LSFileQuarantineEnabled</key><true/>
  <key>LSMinimumSystemVersion</key><string>12.0</string>
  <key>LSUIElement</key><string>1</string>
  <key>NSSupportsAutomaticGraphicsSwitching</key><true/>
</dict>
</plist>
PLIST
done
rm -rf "$TMP"
echo "$OUT"
