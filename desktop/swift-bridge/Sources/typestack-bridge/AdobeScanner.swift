import Foundation
import CoreText
import CryptoKit

/// Walks Adobe Creative Cloud's local Fonts sync cache and extracts metadata.
///
/// Adobe stores activated Adobe Fonts at:
///   ~/Library/Application Support/Adobe/CoreSync/plugins/livetype/.r/
/// Files have no extension and use opaque hashed filenames, so we probe each
/// file with CoreText to read its family / subfamily / PostScript name.
///
/// IMPORTANT — Adobe Fonts is preview/browse only per project policy. These
/// paths must never be passed to FontActivator; the Electron desktop client
/// is responsible for filtering source='adobe' entries out of CoreText calls.
struct AdobeScanner {

    static let defaultCacheDir = "~/Library/Application Support/Adobe/CoreSync/plugins/livetype/.r"

    func scan() -> [AdobeScanFont] {
        let cacheDir = (Self.defaultCacheDir as NSString).expandingTildeInPath
        let cacheURL = URL(fileURLWithPath: cacheDir)

        guard FileManager.default.fileExists(atPath: cacheDir) else {
            return []
        }
        // Adobe Creative Cloud writes cache files as dotfiles (e.g.
        // `.10296.otf`), so we MUST NOT pass .skipsHiddenFiles here — that
        // would exclude every file in the cache.
        guard let enumerator = FileManager.default.enumerator(
            at: cacheURL,
            includingPropertiesForKeys: [.isRegularFileKey],
            options: []
        ) else {
            return []
        }

        var results: [AdobeScanFont] = []
        for case let fileURL as URL in enumerator {
            let resources = try? fileURL.resourceValues(forKeys: [.isRegularFileKey])
            guard resources?.isRegularFile == true else { continue }
            if let entry = probe(url: fileURL) {
                results.append(entry)
            }
        }
        return results
    }

    private func probe(url: URL) -> AdobeScanFont? {
        // CTFontManagerCreateFontDescriptorsFromURL returns nil for non-font files.
        guard let descriptors = CTFontManagerCreateFontDescriptorsFromURL(url as CFURL) as? [CTFontDescriptor],
              let descriptor = descriptors.first
        else {
            return nil
        }

        let family = CTFontDescriptorCopyAttribute(descriptor, kCTFontFamilyNameAttribute) as? String
        let style = CTFontDescriptorCopyAttribute(descriptor, kCTFontStyleNameAttribute) as? String
        let psName = CTFontDescriptorCopyAttribute(descriptor, kCTFontNameAttribute) as? String

        guard let family = family else { return nil }

        guard let data = try? Data(contentsOf: url) else { return nil }
        let digest = SHA256.hash(data: data)
        let sourceId = "adobe-" + digest.map { String(format: "%02x", $0) }.joined()

        return AdobeScanFont(
            path: url.path,
            family: family,
            subfamily: style,
            postscriptName: psName,
            sourceId: sourceId
        )
    }
}
