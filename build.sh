#!/usr/bin/env bash
#
# Builds the installable zip into dist/.
#
# The zip must contain a single top-level what-renders-this/ directory. A flat
# zip unpacks loose into wp-content/plugins/ and WordPress will not recognise
# it as a plugin, so the structure is asserted before the script exits.
#
# Usage: ./build.sh
# Then:  gh release create "v$(./build.sh --version)" dist/what-renders-this.zip

set -euo pipefail

SLUG="what-renders-this"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT"

version_from_header() {
  sed -n 's/^ \* Version:[[:space:]]*\([0-9][0-9.]*\).*/\1/p' "$SLUG.php" | head -n1
}

VERSION="$(version_from_header)"

if [ -z "$VERSION" ]; then
  echo "build: could not read Version from $SLUG.php header" >&2
  exit 1
fi

if [ "${1:-}" = "--version" ]; then
  echo "$VERSION"
  exit 0
fi

# The header, the runtime constant, and readme.txt's Stable tag all state the
# version independently. Shipping them out of sync means the .org listing
# advertises a version the zip does not contain.
CONST_VERSION="$(sed -n "s/^define('WRT_INSPECTOR_VERSION', '\([0-9.]*\)').*/\1/p" "$SLUG.php" | head -n1)"
STABLE_TAG="$(sed -n 's/^Stable tag:[[:space:]]*\([0-9][0-9.]*\).*/\1/p' readme.txt | head -n1)"

for pair in "WRT_INSPECTOR_VERSION:$CONST_VERSION" "readme.txt Stable tag:$STABLE_TAG"; do
  label="${pair%:*}"
  value="${pair##*:}"
  if [ "$value" != "$VERSION" ]; then
    echo "build: $label is '$value' but the plugin header says '$VERSION'" >&2
    exit 1
  fi
done

rm -rf dist
mkdir -p "dist/$SLUG"

cp "$SLUG.php" readme.txt README.md LICENSE "dist/$SLUG/"
cp -r includes assets "dist/$SLUG/"

if command -v zip >/dev/null 2>&1; then
  (cd dist && zip -rq "$SLUG.zip" "$SLUG")
else
  pwsh -NoProfile -Command "Compress-Archive -Path 'dist/$SLUG' -DestinationPath 'dist/$SLUG.zip' -Force"
fi

# Assert the single top-level directory rather than trusting the archiver.
if command -v unzip >/dev/null 2>&1; then
  TOP="$(unzip -Z1 "dist/$SLUG.zip" | cut -d/ -f1 | sort -u)"
  if [ "$TOP" != "$SLUG" ]; then
    echo "build: zip has unexpected top-level entries:" >&2
    echo "$TOP" >&2
    exit 1
  fi
fi

echo "built dist/$SLUG.zip ($VERSION)"
