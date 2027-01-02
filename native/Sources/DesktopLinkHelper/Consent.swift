import AppKit

// Nonmodal AppKit window keeps NDJSON stop/EOF/shutdown and expiry responsive.
// Only an actual click on this local window can fulfill the positive result.
@MainActor
final class LocalConsent: NSObject, NSWindowDelegate {
    private var alert: NSAlert?
    private var continuation: CheckedContinuation<Bool, Never>?
    private var timeout: DispatchWorkItem?

    func request(options: StartOptions, displayName: String) async -> Bool {
        guard continuation == nil else { return false }
        return await withCheckedContinuation { continuation in
            self.continuation = continuation
            let alert = NSAlert()
            alert.alertStyle = .warning
            alert.messageText = options.control ? "允许共享屏幕和键鼠控制？ / Allow remote control?" : "允许共享屏幕？ / Allow screen viewing?"
            var details = "Display: \(displayName)\nMode: \(options.control ? "View and keyboard/mouse control" : "View only")"
            details += "\nRemote name (claimed): \(options.peerName ?? "not provided")"
            details += "\nPinned fingerprint: \(options.peerFingerprint ?? "not provided — verify in Desktop Link")"
            details += "\n\nOnly proceed if you requested this assistance and verified the peer in Desktop Link. Stop at any time using the Desktop Link menu bar item. This request expires in 60 seconds."
            if let remote = options.remoteID, options.owner != nil {
                details += "\n\nAllow reconnection without prompts until revoked, even after restart. Emergency Stop revokes access.\n永久允许重连，重启后仍有效，直到撤销。紧急停止将撤销授权。\nRemote ID: \(remote)"
            } else if let remote = options.remoteID {
                details += "\n\nAllow this device to reconnect without further prompts for 8 hours, even with the panel closed. Emergency Stop revokes access.\n允许该设备 8 小时内免确认重连，关闭面板后仍有效。紧急停止将撤销授权。\nRemote ID: \(remote)"
            }
            alert.informativeText = details
            let cancel = alert.addButton(withTitle: "Cancel")
            let allow = alert.addButton(withTitle: options.control ? "Start Sharing and Control" : "Start Sharing")
            if options.owner != nil {
                allow.title = options.control ? "永久控制 / Always control" : "永久只看 / Always view"
            } else if options.directID != nil {
                allow.title = options.control ? "允许控制 8 小时 / Control 8h" : "允许只看 8 小时 / View 8h"
            }
            cancel.target = self; cancel.action = #selector(deny)
            allow.target = self; allow.action = #selector(approve)
            // No Return/Space shortcut: positive consent requires a local click.
            allow.keyEquivalent = ""; cancel.keyEquivalent = "\u{1b}"
            alert.layout()
            alert.window.defaultButtonCell = nil
            alert.window.delegate = self
            alert.window.level = .modalPanel
            alert.window.center()
            self.alert = alert
            alert.window.makeKeyAndOrderFront(nil)
            NSApplication.shared.activate(ignoringOtherApps: true)
            let expiry = DispatchWorkItem { [weak self] in self?.resolve(false) }
            timeout = expiry
            DispatchQueue.main.asyncAfter(deadline: .now() + 60, execute: expiry)
        }
    }
    func cancel() { resolve(false) }
    @objc private func deny() { resolve(false) }
    @objc private func approve() { resolve(true) }
    func windowShouldClose(_ sender: NSWindow) -> Bool { resolve(false); return false }
    private func resolve(_ approved: Bool) {
        guard let continuation else { return }
        self.continuation = nil
        timeout?.cancel(); timeout = nil
        alert?.window.orderOut(nil); alert?.window.delegate = nil; alert = nil
        continuation.resume(returning: approved)
    }
}
