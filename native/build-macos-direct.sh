#!/bin/sh
# Run manually on the receiving Mac with DSH closed. No permission requests.
set -eu
cd "$(dirname "$0")"
[ "$(uname -s)" = Darwin ] || { echo "Requires macOS 14+ and Swift 5.9+" >&2; exit 1; }
swift test
swift build -c release
binary="$(swift build -c release --show-bin-path)/desktop-link-helper"
python3 scripts/check_read_only.py "$binary"
target=bin/desktop-link-helper
if [ -f "$target" ]; then
  cp -p "$target" "$target.backup.$(date +%Y%m%d%H%M%S)"
fi
install -m 755 "$binary" "$target"
echo "Desktop Link helper installed for $(uname -m). Restart DSH to load it."
