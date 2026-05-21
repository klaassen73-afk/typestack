#!/usr/bin/env bash
#
# TypeStack release pipeline.
#
# Builds the server, web, Swift bridge, and Electron app, then signs and
# notarizes the resulting .dmg. Designed to fail loud on missing env vars so a
# half-configured run can't accidentally produce an unsigned binary.
#
# Required environment:
#   APPLE_ID                     Apple ID with notarytool access
#   APPLE_TEAM_ID                10-character team ID
#   APPLE_APP_SPECIFIC_PASSWORD  app-specific password from appleid.apple.com
#   CSC_NAME                     Developer ID Application: <Name> (TEAMID)
#   CSC_LINK                     path or base64 of the .p12 (electron-builder)
#   CSC_KEY_PASSWORD             .p12 password
#
# Usage:  bash scripts/release.sh
#
set -euo pipefail

cd "$(dirname "$0")/.."

require() {
  local name=$1
  if [ -z "${!name:-}" ]; then
    echo "❌ missing env: $name" >&2
    exit 1
  fi
}

for v in APPLE_ID APPLE_TEAM_ID APPLE_APP_SPECIFIC_PASSWORD CSC_NAME CSC_LINK CSC_KEY_PASSWORD; do
  require "$v"
done

echo "→ building server"
(cd server && npm ci && npm run build)

echo "→ building web"
(cd web && npm ci && npm run build)

echo "→ building Swift bridge (release)"
(cd desktop/swift-bridge && swift build -c release)

echo "→ building + packaging Electron app (signed + notarized via electron-builder)"
(cd desktop && npm ci && npm run package)

OUT=$(ls -t desktop/release/*.dmg | head -1)
if [ -z "$OUT" ]; then
  echo "❌ no .dmg produced under desktop/release/" >&2
  exit 1
fi

echo "→ verifying signature"
codesign --verify --deep --strict --verbose=2 "$OUT"
spctl --assess --type install --verbose=2 "$OUT" || {
  echo "❌ Gatekeeper rejected the bundle — likely not notarized yet" >&2
  exit 1
}

echo "✅ $OUT"
echo "   sha256 $(shasum -a 256 "$OUT" | awk '{print $1}')"
