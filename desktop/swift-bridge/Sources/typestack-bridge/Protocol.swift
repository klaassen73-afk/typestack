import Foundation

// Wire protocol for the Electron <-> Swift bridge. One JSON object per line on
// each direction. Keep types in lockstep with desktop/src/bridge.ts.

// MARK: - Incoming commands

/// Permissive decoder — every field except `action` is optional, and the
/// caller dispatches on `action` to enforce required fields per command.
struct IncomingCommand: Decodable {
    let action: String
    let fontPaths: [String]?
}

// MARK: - Outgoing responses / events

/// Result of an `activate` or `deactivate` command.
struct OperationResult: Encodable {
    let success: Bool
    let errors: [String]
}

/// Result of a `scanAdobe` command.
struct AdobeScanFont: Encodable {
    let path: String
    let family: String
    let subfamily: String?
    let postscriptName: String?
    /// SHA-256 of the file contents — used by the server as the stable
    /// `sourceId` per binary. Spec calls out `path`/`family`/`subfamily`/
    /// `postscriptName` only; the extra `sourceId` field matches what the
    /// server's adobe scan validator requires.
    let sourceId: String
}

struct AdobeScanResult: Encodable {
    let action: String
    let fonts: [AdobeScanFont]
}

/// Event fired when the frontmost macOS application changes (after the host
/// has called `watchFrontmostApp`).
struct AppChangedEvent: Encodable {
    let action: String
    let bundleId: String
    let appName: String
}

/// Metadata entry emitted by SystemFontScanner — one per probed binary.
/// Field names mirror what the server's /integrations/system/scan endpoint
/// expects.
struct SystemFontEntry: Encodable {
    let localPath: String
    let familyName: String
    let subfamily: String?
    let postscriptName: String?
    let sourceId: String
}

/// Result wrapper for `scanSystemFonts` / `scanUserFonts`. `kind` is one of
/// `'system'` (OS-locked) or `'user-installed'` (Font Book).
struct SystemScanResult: Encodable {
    let action: String
    let kind: String
    let fonts: [SystemFontEntry]
}

/// Generic top-level event wrapper — encoded only when emitting `actionable`
/// events (`adobeScanResult`, `appChanged`). Plain operation responses use
/// `OperationResult` directly.
