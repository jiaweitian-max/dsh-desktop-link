import AppKit

@main
struct DesktopLinkMain {
    @MainActor static func main() {
        let app = NSApplication.shared
        // This standalone helper owns only its own accessory application/runloop.
        // Do not activate, replace, or terminate the DSH application's NSApplication.
        app.setActivationPolicy(.accessory)
        let helper = NativeHelper()
        helper.launch()
        withExtendedLifetime(helper) { app.run() }
    }
}
