import Foundation
import CoreGraphics
import ApplicationServices

@MainActor
final class InputInjector {
    private(set) var keys = Set<CGKeyCode>()
    private(set) var buttons = Set<String>()
    private var lastPoint = CGPoint.zero
    private let source = CGEventSource(stateID: .privateState)

    static func point(x: Double, y: Double, displayBounds: CGRect) -> CGPoint {
        // CGEvent and CGDisplayBounds share global Quartz *logical* coordinates,
        // including top-left origin and negative origins on secondary displays.
        // Frame pixels/Retina scale must never be multiplied into CGEvent points.
        CGPoint(x: displayBounds.minX + x * max(0, displayBounds.width - 1),
                y: displayBounds.minY + y * max(0, displayBounds.height - 1))
    }
    private var flags: CGEventFlags {
        keys.reduce(into: CGEventFlags()) { result, key in
            if let flag = KeyMap.modifiers[key] { result.insert(flag) }
        }
    }
    private func pointer(_ type: CGEventType, button: CGMouseButton, point: CGPoint) throws {
        guard let event = CGEvent(mouseEventSource: source, mouseType: type, mouseCursorPosition: point, mouseButton: button) else {
            throw NativeFailure(code: "input_failed", message: "Cannot allocate pointer event")
        }
        event.flags = flags
        event.post(tap: .cghidEventTap)
        lastPoint = point
    }
    func inject(_ input: NativeInput, bounds: CGRect) throws {
        guard AXIsProcessTrusted() else { throw NativeFailure(code: "accessibility_denied", message: "Accessibility permission is not granted") }
        switch input {
        case .heartbeat: return
        case .move(let x, let y):
            let type: CGEventType = buttons.contains("left") ? .leftMouseDragged : (buttons.contains("right") ? .rightMouseDragged : .mouseMoved)
            try pointer(type, button: buttons.contains("right") && !buttons.contains("left") ? .right : .left,
                        point: Self.point(x: x, y: y, displayBounds: bounds))
        case .button(let name, let down, let x, let y):
            let button: CGMouseButton = name == "left" ? .left : .right
            let type: CGEventType = name == "left" ? (down ? .leftMouseDown : .leftMouseUp) : (down ? .rightMouseDown : .rightMouseUp)
            // Ignore unmatched ups and duplicate downs; maintain only our held state.
            guard down != buttons.contains(name) else { return }
            try pointer(type, button: button, point: Self.point(x: x, y: y, displayBounds: bounds))
            if down { buttons.insert(name) } else { buttons.remove(name) }
        case .scroll(let dx, let dy, let x, let y):
            try pointer(.mouseMoved, button: .left, point: Self.point(x: x, y: y, displayBounds: bounds))
            guard let event = CGEvent(scrollWheelEvent2Source: source, units: .pixel, wheelCount: 2,
                                      wheel1: Int32(-dy.rounded()), wheel2: Int32(-dx.rounded()), wheel3: 0) else {
                throw NativeFailure(code: "input_failed", message: "Cannot allocate scroll event")
            }
            event.location = lastPoint; event.flags = flags; event.post(tap: .cghidEventTap)
        case .key(let code, let down):
            guard let key = KeyMap.codes[code] else { throw NativeFailure.invalid("Unsupported key") }
            guard down != keys.contains(key) else { return }
            guard let event = CGEvent(keyboardEventSource: source, virtualKey: key, keyDown: down) else {
                throw NativeFailure(code: "input_failed", message: "Cannot allocate keyboard event")
            }
            if down { keys.insert(key) } else { keys.remove(key) }
            event.flags = flags; event.post(tap: .cghidEventTap)
        }
    }
    func releaseAll() {
        // Do not re-check permission: cleanup must attempt ups even if TCC was
        // revoked. macOS may refuse delivery after revocation; no software can
        // guarantee delivery after SIGKILL/power loss.
        for key in keys.sorted() {
            keys.remove(key)
            if let event = CGEvent(keyboardEventSource: source, virtualKey: key, keyDown: false) {
                event.flags = flags; event.post(tap: .cghidEventTap)
            }
        }
        for name in buttons.sorted() {
            let button: CGMouseButton = name == "left" ? .left : .right
            try? pointer(name == "left" ? .leftMouseUp : .rightMouseUp, button: button, point: lastPoint)
        }
        keys.removeAll(); buttons.removeAll()
    }
}
