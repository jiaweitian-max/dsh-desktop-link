#!/bin/sh
# Build the separate read/display-only AppKit viewer; does not open a window.
set -eu
cd "$(dirname "$0")/.."
[ "$(uname -s)" = Darwin ] || { echo "Requires macOS 14+ with Swift 5.9+" >&2; exit 1; }
out=".build/desktop-link-viewer"
mkdir -p "$out"
sdk="$(xcrun --sdk macosx --show-sdk-path)"
for arch in arm64 x86_64; do
  xcrun swiftc -parse-as-library -O -swift-version 5 -sdk "$sdk" -target "$arch-apple-macosx14.0" \
    -module-name DesktopLinkViewer viewer-macos/Main.swift viewer-macos/ViewerProtocol.swift -o "$out/viewer-$arch"
done
binary="$out/desktop-link-viewer"
xcrun lipo -create "$out/viewer-arm64" "$out/viewer-x86_64" -output "$binary"
xcrun lipo "$binary" -verify_arch arm64 x86_64
codesign --force --sign - --identifier com.dsh.desktop-link.viewer "$binary"
codesign --verify --all-architectures --strict --verbose "$binary"
mkdir -p bin
install -m 755 "$binary" bin/desktop-link-viewer
xcrun lipo -archs bin/desktop-link-viewer
shasum -a 256 bin/desktop-link-viewer
