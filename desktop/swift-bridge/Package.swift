// swift-tools-version:6.0
import PackageDescription

// TypeStack Swift bridge — a CLI that reads JSON commands from stdin and
// drives macOS CoreText / NSWorkspace on Electron's behalf.
//
// Build:   swift build -c release
// Output:  .build/release/typestack-bridge
//
// The Electron main process (desktop/src/bridge.ts) spawns this binary and
// communicates over stdin/stdout. See desktop/swift-bridge/README.md.

let package = Package(
    name: "typestack-bridge",
    platforms: [
        // We declare the package minimum at macOS 15; the app's actual deploy
        // target (macOS Tahoe 26) is enforced by Info.plist via electron-builder.
        // All APIs used here (CoreText, NSWorkspace, CryptoKit) are old enough
        // that this minimum is fine.
        .macOS(.v15),
    ],
    targets: [
        .executableTarget(
            name: "typestack-bridge",
            path: "Sources/typestack-bridge",
            swiftSettings: [
                .define("TYPESTACK_BRIDGE"),
            ]
        ),
    ]
)
