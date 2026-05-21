import Foundation
import CoreText
import CryptoKit

/// Walks the macOS system font directories and probes each binary via
/// CoreText. The desktop client posts results to TypeStack as
/// source='system' (locked / OS-provided) or 'user-installed' (Font Book).
/// No binaries are uploaded — these fonts live on every Mac (system) or are
/// user-installed (cannot be redistributed cleanly), so we keep metadata only.
struct SystemFontScanner {

    /// `/System/Library/Fonts/` — the OS-protected font directory. These are
    /// the fonts macOS ships with (SF Pro, Helvetica Neue, etc.) and are
    /// always available. `/Library/Fonts/` is intentionally NOT scanned here
    /// because it's a writeable shared location (Office, foundry installers)
    /// rather than the OS-locked set.
    static let systemDirs: [String] = [
        "/System/Library/Fonts",
    ]

    /// `~/Library/Fonts/` — where Font Book drops "Install for this user"
    /// fonts. The OS auto-activates them, bypassing CoreText registration.
    static let userDir: String = {
        let home = (FileManager.default.homeDirectoryForCurrentUser.path as NSString)
        return home.appendingPathComponent("Library/Fonts")
    }()

    func scanSystem() -> [SystemFontEntry] {
        var out: [SystemFontEntry] = []
        for dir in Self.systemDirs {
            out.append(contentsOf: scanDirectory(dir))
        }
        return out
    }

    func scanUserInstalled() -> [SystemFontEntry] {
        return scanDirectory(Self.userDir)
    }

    private func scanDirectory(_ dir: String) -> [SystemFontEntry] {
        let url = URL(fileURLWithPath: dir)
        guard FileManager.default.fileExists(atPath: dir) else { return [] }
        guard let enumerator = FileManager.default.enumerator(
            at: url,
            includingPropertiesForKeys: [.isRegularFileKey],
            options: [.skipsHiddenFiles]
        ) else { return [] }

        var entries: [SystemFontEntry] = []
        for case let fileURL as URL in enumerator {
            let res = try? fileURL.resourceValues(forKeys: [.isRegularFileKey])
            guard res?.isRegularFile == true else { continue }
            // Only attempt obvious font extensions; CoreText is slow to call
            // on non-font files (e.g. `~/Library/Fonts/.DS_Store`).
            let ext = fileURL.pathExtension.lowercased()
            guard ["ttf", "otf", "ttc", "woff", "woff2", "dfont"].contains(ext) else { continue }
            entries.append(contentsOf: probe(url: fileURL))
        }
        return entries
    }

    /// One file can contain many faces (TTC collections like HelveticaNeue.ttc
    /// pack ~25 weights). Walk every descriptor and emit a SystemFontEntry per
    /// face, using `sha256(file) + ':' + postscriptName` as the sourceId so
    /// distinct faces don't collide on the server's (source, source_id) unique.
    private func probe(url: URL) -> [SystemFontEntry] {
        guard let descriptors = CTFontManagerCreateFontDescriptorsFromURL(url as CFURL) as? [CTFontDescriptor]
        else {
            return []
        }
        guard let data = try? Data(contentsOf: url) else { return [] }
        let digest = SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined()

        var out: [SystemFontEntry] = []
        for descriptor in descriptors {
            let family = CTFontDescriptorCopyAttribute(descriptor, kCTFontFamilyNameAttribute) as? String
            let style = CTFontDescriptorCopyAttribute(descriptor, kCTFontStyleNameAttribute) as? String
            let psName = CTFontDescriptorCopyAttribute(descriptor, kCTFontNameAttribute) as? String
            guard let family = family else { continue }

            // Apple uses leading-dot family names (.SF Compact, .Aqua Kana,
            // etc.) for internal system fonts that aren't exposed to CSS or
            // app-level font lookups. Browsers ignore those names, so
            // previews fall back to system-ui and look wrong.
            if family.hasPrefix(".") { continue }

            // Disambiguate per-face inside a TTC by appending postscript name.
            // Fall back to "$digest:$index" if the face has no postscript name
            // (rare).
            let suffix = psName ?? "\(out.count)"
            let sourceId = "\(digest):\(suffix)"

            out.append(SystemFontEntry(
                localPath: url.path,
                familyName: family,
                subfamily: style,
                postscriptName: psName,
                sourceId: sourceId
            ))
        }
        return out
    }
}
