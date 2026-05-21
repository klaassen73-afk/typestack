# Desktop client build

The Electron desktop client targets **macOS Tahoe (26.0+) arm64 only**. It's
distributed as a signed, notarized `.dmg` to the team's ~20 Mac users via an
internal download link or an MDM push.

## One-time setup

```bash
# Apple Developer account stuff (needed only for signed releases)
# - A Developer ID Application certificate installed in your Keychain
# - An app-specific password for notarytool

# Repo-side
cd typestack/desktop
npm install
cd swift-bridge && swift build -c release && cd ..
```

The Swift build needs Xcode CLT (`xcode-select --install`) but not full Xcode.

## Local unsigned build (for dev / smoke tests)

```bash
cd desktop
npm run dev            # tsc -w + vite + electron, all 3 in parallel
```

The dev shell loads the renderer from Vite's dev server, hot-reloads on save,
and spawns the Swift bridge in dev mode (binary at
`swift-bridge/.build/release/typestack-bridge`).

## Production build

```bash
cd desktop
npm run build          # compiles main process + bundles renderer
npm run package        # electron-builder → dmg in release/
```

`electron-builder` produces `release/TypeStack-0.1.0-arm64.dmg`. The Swift
bridge binary is included as an `extraResource` and ends up at
`Contents/Resources/typestack-bridge` inside the bundle.

## Signing — replacing DEVELOPMENT_TEAM_PLACEHOLDER

The placeholder lives in one place: the `mac` block of
`desktop/package.json` (electron-builder configuration). It's resolved at
package time from these env vars:

```bash
export APPLE_TEAM_ID="ABCDE12345"          # ← your real Team ID (Apple Developer portal)
export APPLE_ID="ops@pinnacleadvertising.com"
export APPLE_APP_SPECIFIC_PASSWORD="xxxx-xxxx-xxxx-xxxx"
export CSC_LINK=…                          # path to .p12 or keychain reference
export CSC_KEY_PASSWORD=…

npm run package
```

electron-builder reads `APPLE_TEAM_ID` to set the binary's signing identity,
and notarizes via `notarytool` using `APPLE_ID` + the app-specific password.

If any of these env vars are missing, electron-builder falls back to ad-hoc
signing — the build still produces a `.dmg` but macOS will refuse to launch
it without right-click → Open the first time. Fine for dev, not OK for
distribution.

### Where else `DEVELOPMENT_TEAM_PLACEHOLDER` is referenced

Search the repo: `grep -r DEVELOPMENT_TEAM_PLACEHOLDER`. It is referenced in
documentation only (this file and the Swift bridge README). The runtime path is
through environment variables as described above. There's no hard-coded
identifier in source code that needs to change before the first signed build.

## Notarization

Notarization is automatic when `APPLE_TEAM_ID` + `APPLE_ID` +
`APPLE_APP_SPECIFIC_PASSWORD` are all set. electron-builder calls Apple's
`notarytool` and staples the resulting ticket onto the `.dmg`. Expect 30-90
seconds per submission.

To verify a notarized build:

```bash
spctl -a -vv release/TypeStack-0.1.0-arm64.dmg
# Expect:  accepted   source=Notarized Developer ID
```

## Auto-update channel

The packaged app polls `GET /api/updates/latest` on launch and every 24h. The
response shape is:

```json
{
  "version": "0.1.0",
  "downloadUrl": "/downloads/TypeStack-0.1.0-arm64.dmg",
  "releaseNotes": "…",
  "releasedAt": "2026-05-14T00:00:00.000Z"
}
```

`downloadUrl` is treated as relative to the server's origin. The implementation
is currently a static value in `server/src/controllers/updatesController.ts`.
For a real release flow, swap that for a JSON file stored under
`storage/updates/latest.json` and have your CI write to it after a successful
package.

The `publish.url` in `desktop/package.json` defaults to
`http://localhost:3001/api/updates`. Override it for production releases:

```bash
export TYPESTACK_UPDATE_URL=https://typestack.pinnacleadvertising.com/api/updates
npm run package
```

## Distribution to the team

Two practical paths, pick one:

### Option A — Internal HTTPS download

1. Drop the signed `.dmg` into your TypeStack server's storage volume at
   `storage/downloads/TypeStack-0.1.0-arm64.dmg`.
2. Configure nginx to serve `/downloads/*` from `/fonts/downloads` (or wherever
   the server mounts `storage/`).
3. Tell users to grab the file from `https://typestack.example.com/downloads/...`.
4. The auto-updater takes over from there.

### Option B — MDM (Jamf, Kandji, Mosyle)

Push the signed `.dmg` to all 20 Macs via your MDM's package distribution.
Most MDMs can install Electron apps directly from a `.dmg` or convert to `.pkg`.

## Gotchas

**The Swift bridge binary must be code-signed by the same Team ID as the
parent app.** electron-builder handles this automatically — the
`extraResources` declaration ships the binary inside `Contents/Resources/`
where signing applies.

**Hardened runtime entitlements** are in `desktop/build/entitlements.mac.plist`.
The current set allows: JIT (V8), disabled library validation (so we can spawn
the Swift child process from a different signer in dev), network client
(API calls), and user-selected read/write (drag-and-drop font import). Tighten
these once the app is stable in production.

**The first launch on a sealed-cache Mac may take ~3-5 seconds.** macOS
Gatekeeper verifies the notarization ticket on first run. Subsequent launches
are instant.

**`Can't determine timestamp for 0009`** noise in the server logs has nothing
to do with the desktop build. See `docs/SETUP.md`.
