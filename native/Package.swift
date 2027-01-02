// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "DesktopLinkNative",
    platforms: [.macOS(.v14)],
    products: [.executable(name: "desktop-link-helper", targets: ["DesktopLinkHelper"])],
    targets: [
        .executableTarget(name: "DesktopLinkHelper", linkerSettings: [
            .linkedFramework("Carbon"), .linkedFramework("Security"), .linkedFramework("AppKit"), .linkedFramework("ScreenCaptureKit"),
            .linkedFramework("CoreGraphics"), .linkedFramework("CoreImage"),
            .linkedFramework("ImageIO"), .linkedFramework("ApplicationServices")
        ]),
        .testTarget(name: "DesktopLinkHelperTests", dependencies: ["DesktopLinkHelper"])
    ]
)
