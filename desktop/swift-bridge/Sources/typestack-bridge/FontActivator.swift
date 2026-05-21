import Foundation
import CoreText

/// Registers/unregisters font files with the system CoreText font manager,
/// scoped to the current user (no admin rights needed).
struct FontActivator {

    func activate(paths: [String]) -> [String] {
        var errors: [String] = []
        for path in paths {
            let url = URL(fileURLWithPath: path) as CFURL
            var cfError: Unmanaged<CFError>?
            let ok = CTFontManagerRegisterFontsForURL(url, .user, &cfError)
            if !ok {
                errors.append(describe(error: cfError, path: path))
            }
        }
        return errors
    }

    func deactivate(paths: [String]) -> [String] {
        var errors: [String] = []
        for path in paths {
            let url = URL(fileURLWithPath: path) as CFURL
            var cfError: Unmanaged<CFError>?
            let ok = CTFontManagerUnregisterFontsForURL(url, .user, &cfError)
            if !ok {
                errors.append(describe(error: cfError, path: path))
            }
        }
        return errors
    }

    private func describe(error: Unmanaged<CFError>?, path: String) -> String {
        guard let cfError = error?.takeRetainedValue() else {
            return "\(path): unknown error"
        }
        let description = CFErrorCopyDescription(cfError) as String? ?? "unknown"
        let code = CFErrorGetCode(cfError)
        return "\(path): \(description) (code=\(code))"
    }
}
