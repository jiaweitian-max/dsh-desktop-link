import AppKit
import Darwin

private enum ViewerKeys {
    static let codes: [UInt16: String] = [
        0: "KeyA", 1: "KeyS", 2: "KeyD", 3: "KeyF", 4: "KeyH", 5: "KeyG", 6: "KeyZ", 7: "KeyX",
        8: "KeyC", 9: "KeyV", 11: "KeyB", 12: "KeyQ", 13: "KeyW", 14: "KeyE", 15: "KeyR", 16: "KeyY",
        17: "KeyT", 18: "Digit1", 19: "Digit2", 20: "Digit3", 21: "Digit4", 22: "Digit6", 23: "Digit5",
        24: "Equal", 25: "Digit9", 26: "Digit7", 27: "Minus", 28: "Digit8", 29: "Digit0", 30: "BracketRight",
        31: "KeyO", 32: "KeyU", 33: "BracketLeft", 34: "KeyI", 35: "KeyP", 36: "Enter", 37: "KeyL",
        38: "KeyJ", 39: "Quote", 40: "KeyK", 41: "Semicolon", 42: "Backslash", 43: "Comma",
        44: "Slash", 45: "KeyN", 46: "KeyM", 47: "Period", 48: "Tab", 49: "Space", 50: "Backquote",
        51: "Backspace", 54: "MetaRight", 55: "MetaLeft", 56: "ShiftLeft", 57: "CapsLock", 58: "AltLeft",
        59: "ControlLeft", 60: "ShiftRight", 61: "AltRight", 62: "ControlRight", 96: "F5", 97: "F6", 98: "F7",
        99: "F3", 100: "F8", 101: "F9", 103: "F11", 109: "F10", 111: "F12", 114: "Insert", 115: "Home",
        116: "PageUp", 117: "Delete", 118: "F4", 119: "End", 120: "F2", 121: "PageDown", 122: "F1",
        123: "ArrowLeft", 124: "ArrowRight", 125: "ArrowDown", 126: "ArrowUp"
    ]
    // NSEvent includes the side-specific device flag in its low bits.
    static let modifierSides: [UInt16: (NSEvent.ModifierFlags, UInt, UInt)] = [
        54: (.command, 0x10, 0x18), 55: (.command, 0x08, 0x18),
        56: (.shift, 0x02, 0x06), 60: (.shift, 0x04, 0x06),
        58: (.option, 0x20, 0x60), 61: (.option, 0x40, 0x60),
        59: (.control, 0x01, 0x2001), 62: (.control, 0x2000, 0x2001)
    ]
}

@MainActor
private final class ViewerCanvas: NSView {
    private let control: Bool
    private let waiting: String
    private var image: NSImage?
    private var frameAt: TimeInterval = 0
    private var lastMoveAt: TimeInterval = -.infinity
    private var keys = Set<String>()
    private var buttons = Set<String>()
    private var arming = ViewerControlArming.idle {
        didSet { if oldValue.allowsInput != arming.allowsInput { onArmedChange?(arming.allowsInput) } }
    }
    var focused = false {
        didSet {
            if !focused {
                arming.disarm(); keys.removeAll(); buttons.removeAll(); lastMoveAt = -.infinity
            }
        }
    }
    var onArmedChange: ((Bool) -> Void)?
    var onInput: (([String: Any]) -> Void)?
    var onClose: (() -> Void)?

    init(control: Bool, waiting: String) {
        self.control = control
        self.waiting = waiting
        super.init(frame: .zero)
    }
    required init?(coder: NSCoder) { nil }
    override var acceptsFirstResponder: Bool { true }
    override var isFlipped: Bool { true }
    override var isOpaque: Bool { true }

    func show(_ frame: ViewerProtocol.Frame) {
        image = NSImage(cgImage: frame.image, size: NSSize(width: frame.image.width, height: frame.image.height))
        frameAt = ProcessInfo.processInfo.systemUptime
        needsDisplay = true
        displayIfNeeded()
    }

    override func draw(_ dirtyRect: NSRect) {
        NSColor.black.setFill()
        dirtyRect.fill()
        if let image {
            image.draw(in: ViewerGeometry.fit(image: image.size, in: bounds), from: .zero,
                       operation: .sourceOver, fraction: 1, respectFlipped: true, hints: nil)
        } else {
            let text = NSAttributedString(string: waiting, attributes: [
                .font: NSFont.systemFont(ofSize: 16), .foregroundColor: NSColor.white.withAlphaComponent(0.84)
            ])
            let size = text.size()
            text.draw(at: CGPoint(x: bounds.midX - size.width / 2, y: bounds.midY - size.height / 2))
        }
    }

    private var canArm: Bool {
        control && focused && window?.isKeyWindow == true && NSApp.isActive && image != nil
    }
    private var hasFreshFrame: Bool { ProcessInfo.processInfo.systemUptime - frameAt < 2 }
    private var inputFocused: Bool { canArm && arming.allowsInput }
    private var inputAllowed: Bool {
        inputFocused && hasFreshFrame
    }
    private func point(_ event: NSEvent, clamp: Bool) -> CGPoint? {
        guard let image else { return nil }
        return ViewerGeometry.normalized(convert(event.locationInWindow, from: nil),
                                         in: ViewerGeometry.fit(image: image.size, in: bounds), clamp: clamp)
    }
    private func button(_ event: NSEvent, side: String, down: Bool) {
        guard (down ? inputAllowed : inputFocused), down != buttons.contains(side),
              let p = point(event, clamp: !down) else { return }
        if down { buttons.insert(side) } else { buttons.remove(side) }
        onInput?(["type": "button", "button": side, "down": down, "x": p.x, "y": p.y])
    }
    private func move(_ event: NSEvent) {
        let now = ProcessInfo.processInfo.systemUptime
        guard inputAllowed, now - lastMoveAt >= 0.04, let p = point(event, clamp: !buttons.isEmpty) else { return }
        lastMoveAt = now
        onInput?(["type": "move", "x": p.x, "y": p.y])
    }
    override func mouseDown(with event: NSEvent) {
        let insideFreshFrame = canArm && hasFreshFrame && point(event, clamp: false) != nil
        if arming.beginLeftClick(insideFreshFrame: insideFreshFrame) { return }
        button(event, side: "left", down: true)
    }
    override func mouseUp(with event: NSEvent) {
        let insideFreshFrame = canArm && hasFreshFrame && point(event, clamp: false) != nil
        if arming.endLeftClick(insideFreshFrame: insideFreshFrame) { return }
        button(event, side: "left", down: false)
    }
    override func rightMouseDown(with event: NSEvent) { button(event, side: "right", down: true) }
    override func rightMouseUp(with event: NSEvent) { button(event, side: "right", down: false) }
    override func mouseMoved(with event: NSEvent) { move(event) }
    override func mouseDragged(with event: NSEvent) { arming.cancelClick(); move(event) }
    override func rightMouseDragged(with event: NSEvent) { move(event) }
    override func scrollWheel(with event: NSEvent) {
        guard inputAllowed, let p = point(event, clamp: false) else { return }
        let scale: CGFloat = event.hasPreciseScrollingDeltas ? 1 : 12
        let dx = -event.scrollingDeltaX * scale, dy = -event.scrollingDeltaY * scale
        guard dx.isFinite, dy.isFinite, dx != 0 || dy != 0 else { return }
        onInput?(["type": "scroll", "dx": min(10000, max(-10000, dx)),
                  "dy": min(10000, max(-10000, dy)), "x": p.x, "y": p.y])
    }

    private func key(_ code: String, down: Bool) {
        guard (down ? inputAllowed : inputFocused), down != keys.contains(code) else { return }
        if down { keys.insert(code) } else { keys.remove(code) }
        onInput?(["type": "key", "code": code, "down": down])
    }
    override func keyDown(with event: NSEvent) {
        if event.keyCode == 53 { onClose?(); return }
        guard !event.isARepeat, let code = ViewerKeys.codes[event.keyCode] else { return }
        key(code, down: true)
    }
    override func keyUp(with event: NSEvent) {
        if let code = ViewerKeys.codes[event.keyCode] { key(code, down: false) }
    }
    override func flagsChanged(with event: NSEvent) {
        guard inputFocused, let code = ViewerKeys.codes[event.keyCode] else { return }
        if event.keyCode == 57 {
            key(code, down: true); key(code, down: false)
        } else if let (family, side, sides) = ViewerKeys.modifierSides[event.keyCode] {
            let raw = event.modifierFlags.rawValue
            let down = event.modifierFlags.contains(family) && (raw & sides != 0 ? raw & side != 0 : !keys.contains(code))
            key(code, down: down)
        }
    }
}

@MainActor
private final class Viewer: NSObject, NSApplicationDelegate, NSWindowDelegate {
    private let control: Bool
    private let chinese: Bool
    private var window: NSWindow?
    private var canvas: ViewerCanvas?
    private var ready = false
    private var finished = false
    private var previousFocus: Bool?

    init(control: Bool, chinese: Bool) {
        self.control = control
        self.chinese = chinese
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        guard !finished else { return }
        let window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 960, height: 600),
                              styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false)
        window.title = "Desktop Link — " + (chinese ? (control ? "远程控制" : "远程观看") : (control ? "Control" : "View only"))
        window.minSize = NSSize(width: 360, height: 260)
        window.isReleasedWhenClosed = false
        window.acceptsMouseMovedEvents = true
        window.collectionBehavior.insert(.fullScreenPrimary)
        window.delegate = self
        let canvas = ViewerCanvas(control: control, waiting: chinese ? "正在等待远端画面…" : "Waiting for the remote desktop…")
        canvas.onInput = { [weak self] event in self?.emit(["type": "input", "event": event]) }
        canvas.onClose = { [weak self] in self?.finish(reportClose: true) }

        let container = NSView()
        let stopHint = chinese ? "按 Esc 或关闭窗口结束观看" : "Press Esc or close the window to stop viewing"
        let controlHint = chinese ? "点一下画面接管控制 · Esc 或关闭窗口结束" : "Click the picture to control · Esc or close to stop"
        let footer = NSTextField(labelWithString: control ? controlHint : stopHint)
        canvas.onArmedChange = { [weak footer] armed in footer?.stringValue = armed ? stopHint : controlHint }
        footer.textColor = .secondaryLabelColor
        footer.alignment = .center
        footer.font = .systemFont(ofSize: NSFont.smallSystemFontSize)
        for subview in [canvas, footer] {
            subview.translatesAutoresizingMaskIntoConstraints = false
            container.addSubview(subview)
        }
        NSLayoutConstraint.activate([
            canvas.topAnchor.constraint(equalTo: container.topAnchor),
            canvas.leadingAnchor.constraint(equalTo: container.leadingAnchor),
            canvas.trailingAnchor.constraint(equalTo: container.trailingAnchor),
            canvas.bottomAnchor.constraint(equalTo: footer.topAnchor, constant: -4),
            footer.leadingAnchor.constraint(equalTo: container.leadingAnchor, constant: 8),
            footer.trailingAnchor.constraint(equalTo: container.trailingAnchor, constant: -8),
            footer.bottomAnchor.constraint(equalTo: container.bottomAnchor, constant: -4)
        ])
        window.contentView = container
        window.initialFirstResponder = canvas
        self.window = window
        self.canvas = canvas
        window.center()
        window.makeKeyAndOrderFront(nil)
        window.makeFirstResponder(canvas)
        NSApp.activate()

        ready = true
        emit(["type": "ready"])
        reportFocus()
        DispatchQueue.global(qos: .userInitiated).async { [weak self] in
            ViewerProtocol.receive { command in
                DispatchQueue.main.sync { self?.receive(command) ?? false }
            }
            DispatchQueue.main.async { self?.finish(reportClose: false) }
        }
    }

    private func receive(_ command: ViewerProtocol.Command) -> Bool {
        guard !finished else { return false }
        switch command {
        case .frame(let frame):
            guard let canvas else { return false }
            canvas.show(frame)
            emit(["type": "frameAck", "sequence": frame.sequence])
            return !finished
        case .close: return false
        }
    }

    private func emit(_ payload: [String: Any]) {
        guard !finished else { return }
        if !ViewerOutput.send(payload) { finish(reportClose: false) }
    }
    private func reportFocus(forceInactive: Bool = false) {
        guard ready, !finished else { return }
        let focused = !forceInactive && NSApp.isActive && window?.isKeyWindow == true && window?.isMiniaturized == false
        guard previousFocus != focused else { return }
        previousFocus = focused
        canvas?.focused = focused
        emit(["type": "focus", "focused": focused])
    }
    func applicationDidBecomeActive(_ notification: Notification) { reportFocus() }
    func applicationWillResignActive(_ notification: Notification) { reportFocus(forceInactive: true) }
    func windowDidBecomeKey(_ notification: Notification) { reportFocus() }
    func windowDidResignKey(_ notification: Notification) { reportFocus(forceInactive: true) }
    func windowDidMiniaturize(_ notification: Notification) { reportFocus(forceInactive: true) }
    func windowDidDeminiaturize(_ notification: Notification) { reportFocus() }
    func windowWillClose(_ notification: Notification) { finish(reportClose: true) }
    func applicationWillTerminate(_ notification: Notification) {
        if !finished { _ = ViewerOutput.send(["type": "close"]) }
    }
    private func finish(reportClose: Bool) {
        guard !finished else { return }
        finished = true
        canvas?.focused = false
        if reportClose { _ = ViewerOutput.send(["type": "close"]) }
        NSApp.terminate(nil)
    }
}

@main
private struct ViewerMain {
    @MainActor static func main() {
        let args = CommandLine.arguments
        guard args.count == 4, args[1] == "--viewer", ["view", "control"].contains(args[2]),
              ["zh", "en"].contains(args[3]), ViewerOutput.configure() else { exit(64) }
        let app = NSApplication.shared
        guard app.setActivationPolicy(.regular) else { exit(1) }
        let delegate = Viewer(control: args[2] == "control", chinese: args[3] == "zh")
        app.delegate = delegate
        withExtendedLifetime(delegate) { app.run() }
    }
}
