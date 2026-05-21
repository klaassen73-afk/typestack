import Foundation
import AppKit

/// Wraps `NSWorkspace.shared.notificationCenter`'s frontmost-app notification
/// so the Electron host can react to app switches (e.g., auto-activate
/// collections tagged for the relevant output profile).
final class AppWatcher {

    private var observer: NSObjectProtocol?
    private let onChange: @Sendable (_ bundleId: String, _ appName: String) -> Void

    init(onChange: @escaping @Sendable (_ bundleId: String, _ appName: String) -> Void) {
        self.onChange = onChange
    }

    deinit {
        stop()
    }

    func start() {
        guard observer == nil else { return }
        observer = NSWorkspace.shared.notificationCenter.addObserver(
            forName: NSWorkspace.didActivateApplicationNotification,
            object: nil,
            queue: .main
        ) { [onChange] notification in
            guard let app = notification.userInfo?[NSWorkspace.applicationUserInfoKey] as? NSRunningApplication else {
                return
            }
            let bundleId = app.bundleIdentifier ?? "unknown"
            let appName = app.localizedName ?? bundleId
            onChange(bundleId, appName)
        }
    }

    func stop() {
        if let observer = observer {
            NSWorkspace.shared.notificationCenter.removeObserver(observer)
            self.observer = nil
        }
    }
}
