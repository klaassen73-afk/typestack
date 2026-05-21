import Foundation

// Entry point for the TypeStack Swift bridge.
//
// Behaviour:
//   - Reads one JSON object per line from stdin
//   - Dispatches each command via FontActivator / AdobeScanner / AppWatcher
//   - Writes one JSON object per line to stdout (responses and async events)
//
// Stdout writes are serialized through a single queue because two producers
// (the stdin-reader thread and the AppWatcher notification handler) can both
// emit events.

let stdoutQueue = DispatchQueue(label: "com.pinnacleadvertising.typestack.stdout")
let encoder: JSONEncoder = {
    let e = JSONEncoder()
    e.outputFormatting = []
    return e
}()

func writeJSON<T: Encodable>(_ value: T) {
    guard let data = try? encoder.encode(value),
          let line = String(data: data, encoding: .utf8) else { return }
    stdoutQueue.sync {
        let payload = (line + "\n").data(using: .utf8) ?? Data()
        FileHandle.standardOutput.write(payload)
    }
}

func writeError(_ message: String) {
    writeJSON(OperationResult(success: false, errors: [message]))
}

let activator = FontActivator()
let scanner = AdobeScanner()
let systemScanner = SystemFontScanner()
let watcher = AppWatcher { bundleId, appName in
    writeJSON(AppChangedEvent(action: "appChanged", bundleId: bundleId, appName: appName))
}

// Drive stdin reading off the main thread so the main run loop is free to
// service NSWorkspace notifications. `readLine()` blocks until EOF, at which
// point the bridge exits cleanly (Electron has closed the pipe).
DispatchQueue.global(qos: .userInitiated).async {
    while let line = readLine() {
        let trimmed = line.trimmingCharacters(in: .whitespacesAndNewlines)
        if trimmed.isEmpty { continue }
        guard let data = trimmed.data(using: .utf8) else {
            writeError("non-utf8 input")
            continue
        }
        do {
            let cmd = try JSONDecoder().decode(IncomingCommand.self, from: data)
            switch cmd.action {
            case "activate":
                let paths = cmd.fontPaths ?? []
                let errors = activator.activate(paths: paths)
                writeJSON(OperationResult(success: errors.isEmpty, errors: errors))

            case "deactivate":
                let paths = cmd.fontPaths ?? []
                let errors = activator.deactivate(paths: paths)
                writeJSON(OperationResult(success: errors.isEmpty, errors: errors))

            case "scanAdobe":
                let fonts = scanner.scan()
                writeJSON(AdobeScanResult(action: "adobeScanResult", fonts: fonts))

            case "scanSystemFonts":
                let fonts = systemScanner.scanSystem()
                writeJSON(SystemScanResult(action: "systemScanResult", kind: "system", fonts: fonts))

            case "scanUserFonts":
                let fonts = systemScanner.scanUserInstalled()
                writeJSON(SystemScanResult(action: "systemScanResult", kind: "user-installed", fonts: fonts))

            case "watchFrontmostApp":
                DispatchQueue.main.async { watcher.start() }
                writeJSON(OperationResult(success: true, errors: []))

            default:
                writeError("unknown action: \(cmd.action)")
            }
        } catch {
            writeError("parse error: \(error.localizedDescription)")
        }
    }
    // Stdin closed — exit the run loop on the next tick.
    DispatchQueue.main.async {
        CFRunLoopStop(CFRunLoopGetMain())
    }
}

// Block on the main run loop so NSWorkspace notifications fire.
CFRunLoopRun()
watcher.stop()
