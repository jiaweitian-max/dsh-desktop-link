#!/bin/sh
# Builds from this checkout only. No TCC request, desktop capture or input.
set -eu
cd "$(dirname "$0")/.."
[ "$(uname -s)" = Darwin ] || { echo "Requires macOS 14+ with Swift 5.9+" >&2; exit 1; }
out=".build/desktop-link-universal"
mkdir -p "$out"
sdk="$(xcrun --sdk macosx --show-sdk-path)"
for arch in arm64 x86_64; do
  xcrun swiftc -parse-as-library -O -swift-version 5 -sdk "$sdk" -target "$arch-apple-macosx14.0" \
    -module-name DesktopLinkHelper Sources/DesktopLinkHelper/*.swift -o "$out/helper-$arch"
done
binary="$out/desktop-link-helper"
xcrun lipo -create "$out/helper-arm64" "$out/helper-x86_64" -output "$binary"
xcrun lipo -archs "$binary"
xcrun lipo "$binary" -verify_arch arm64 x86_64
codesign --force --sign - --identifier com.dsh.desktop-link.helper "$binary"
codesign --verify --all-architectures --strict --verbose "$binary"
python3 scripts/check_read_only.py "$binary"
if [ "$(uname -m)" = arm64 ] && /usr/bin/arch -x86_64 /usr/bin/true >/dev/null 2>&1; then
    echo "Checking Intel slice via Rosetta"
    python3 scripts/check_read_only.py "$binary" --intel
fi
cd "$out"
shasum -a 256 desktop-link-helper > SHA256SUMS
cat SHA256SUMS
