# typestack-bridge

The macOS Swift helper that the TypeStack Electron client spawns to talk to
CoreText and `NSWorkspace`.

## Build

```bash
cd desktop/swift-bridge
swift build -c release
```

The binary lands at `.build/release/typestack-bridge`. The npm script
`build:swift` at the repo root runs the same command.

## Wire protocol

One JSON object per line on each direction.

**Commands accepted on stdin** (sent by `desktop/src/bridge.ts`):

```json
{ "action": "activate",    "fontPaths": ["/fonts/local/Family/Regular.ttf"] }
{ "action": "deactivate",  "fontPaths": ["/fonts/local/Family/Regular.ttf"] }
{ "action": "scanAdobe" }
{ "action": "watchFrontmostApp" }
```

**Responses + events on stdout:**

```json
{ "success": true,  "errors": [] }
{ "success": false, "errors": ["/path/font.otf: ...", "..."] }

{ "action": "adobeScanResult",
  "fonts": [
    { "path": "/Users/.../livetype/.r/abc",
      "family": "Helvetica Now",
      "subfamily": "Regular",
      "postscriptName": "HelveticaNow-Regular",
      "sourceId": "adobe-<sha256>"
    }
  ]
}

{ "action": "appChanged", "bundleId": "com.adobe.InDesign", "appName": "Adobe InDesign" }
```

## CoreText APIs used

- `CTFontManagerRegisterFontsForURL` — scope `kCTFontManagerScopeUser`
- `CTFontManagerUnregisterFontsForURL` — scope `kCTFontManagerScopeUser`
- `CTFontManagerCreateFontDescriptorsFromURL` — probes the (extension-less) Adobe binaries

## Adobe Fonts policy

The bridge **must never** be asked to activate Adobe-source paths. The
filtering happens upstream in `desktop/src/main.ts:applyActivationDiff`, which
drops `source === 'adobe'` entries before calling `bridge.activate()`. See
[[project-typestack-decisions]] #1 in the memory bank.

## Signing for release

`electron-builder` packages this binary as an `extraResource`. The Mac
deployment target is set in `desktop/package.json` to **macOS 26.0 (Tahoe)**,
arm64 only.

When you're ready to ship signed builds, set the Apple Developer Team ID by
exporting an env var before running `electron-builder`:

```bash
export APPLE_TEAM_ID="ABCDE12345"            # replaces DEVELOPMENT_TEAM_PLACEHOLDER
export APPLE_ID="ops@pinnacleadvertising.com"
export APPLE_APP_SPECIFIC_PASSWORD="…"        # app-specific password for notarization
npm run package
```

For local dev / unsigned builds, leave the env vars unset — `electron-builder`
falls back to ad-hoc signing and the app runs locally without notarization.
