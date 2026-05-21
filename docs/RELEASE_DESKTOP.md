# Desktop release — code-signed + notarized .dmg

Anything distributed to teammates' Macs needs to be **code-signed with an
Apple Developer ID** and **notarized by Apple**. Without it, Gatekeeper either
silently refuses to launch the app or shows the "damaged and can't be opened"
dialog the user has no good way to recover from.

This is a one-time pipeline setup, then `bash scripts/release.sh` ships a
build.

## One-time setup

### 1. Apple Developer account

- Enroll at <https://developer.apple.com/programs/> ($99/yr). Personal works;
  organization is cleaner long-term.
- Note your **Team ID** (10 characters, appears next to your name).

### 2. Developer ID Application certificate

In Keychain Access → Certificate Assistant → Request a Certificate from a
Certificate Authority. Upload the CSR to
<https://developer.apple.com/account/resources/certificates/list>, choosing
**Developer ID Application**. Download the resulting `.cer`, double-click to
install in your login keychain.

Export the certificate as a `.p12` file (right-click → Export). Set a strong
password — you'll feed it to electron-builder as `CSC_KEY_PASSWORD`.

### 3. App-specific password for notarytool

- Sign in at <https://appleid.apple.com> → Sign-In and Security → App-Specific
  Passwords → Generate.
- Label it "typestack-notary". Save the result somewhere safe; you can't view
  it again.

### 4. Confirm entitlements look right

`desktop/build/entitlements.mac.plist` should include:

- `com.apple.security.cs.allow-jit` only if Electron renderers need JIT
  (default: yes)
- `com.apple.security.cs.allow-unsigned-executable-memory` — required for
  Electron
- `com.apple.security.cs.disable-library-validation` — required so we can
  spawn the Swift `typestack-bridge` binary

If you change these, re-sign and re-notarize from scratch.

## Per-release

```bash
export APPLE_ID="…"
export APPLE_TEAM_ID="ABCDE12345"
export APPLE_APP_SPECIFIC_PASSWORD="xxxx-xxxx-xxxx-xxxx"
export CSC_NAME="Developer ID Application: Your Name (ABCDE12345)"
export CSC_LINK="$HOME/secrets/typestack-developer-id.p12"
export CSC_KEY_PASSWORD="…"

# (recommended) bump the version
npm --workspace desktop version patch

bash scripts/release.sh
```

The script:

1. Builds the server, web bundle, Swift bridge.
2. Runs `electron-builder` which signs everything with `CSC_NAME` and submits
   the `.dmg` to Apple's notary service via `notarytool`.
3. Staples the notarization ticket to the `.dmg`.
4. `codesign --verify` and `spctl --assess` — fails the build if either
   rejects the bundle.

You'll find the signed bundle at `desktop/release/TypeStack-<version>-arm64.dmg`.

## Distribution

Internal: drop the .dmg on Slack / Drive / S3 → coworker downloads → first
launch shows a normal "Are you sure you want to open" dialog → never again.

External (auto-update): set `TYPESTACK_UPDATE_URL` to a hosted endpoint that
serves the `latest-mac.yml` + `.dmg.blockmap` produced by electron-builder.
Then `autoUpdater.checkForUpdates()` (already wired in `main.ts`) will do the
rest.

## Verifying a copy somebody already installed

```bash
codesign --verify --deep --strict --verbose=2 /Applications/TypeStack.app
spctl --assess --type execute --verbose=2 /Applications/TypeStack.app
```

If `spctl` says "accepted" with `source=Notarized Developer ID`, you're good.

## Local dev — no signing needed

`npm run dev` from `desktop/` and direct `electron .` runs are unsigned. The
patched-asar workflow we use during development also tampers with the bundle;
that's expected and not a security regression because the app was never
launched off the developer's machine.
