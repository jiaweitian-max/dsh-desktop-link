#!/bin/sh
# Run manually on the receiving Mac with DSH closed. No permission requests.
set -eu
cd "$(dirname "$0")"
[ "$(uname -s)" = Darwin ] || { echo "Requires macOS 14+ and Swift 5.9+" >&2; exit 1; }
swift test
sh scripts/build-universal.sh
binary=".build/desktop-link-universal/desktop-link-helper"
mkdir -p bin
for target in bin/desktop-link-helper-universal bin/desktop-link-helper; do
  if [ -f "$target" ]; then
    cp -p "$target" "$target.backup.$(date +%Y%m%d%H%M%S)"
  fi
  install -m 755 "$binary" "$target"
done
echo "Desktop Link arm64 + x86_64 helper installed. Restart DSH to load it."
