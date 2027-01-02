import Foundation
import CoreGraphics

struct NativeFailure: Error {
    let code: String
    let message: String
    static func invalid(_ message: String) -> NativeFailure { .init(code: "invalid_request", message: message) }
}

struct NativeRequest {
    let id: String
    let method: String
    let params: [String: Any]

    static let methods: Set<String> = ["status", "sources", "start", "stop", "input", "releaseAll", "shutdown", "forget", "restore"]
    static func parse(_ data: Data) throws -> NativeRequest {
        guard let value = try? JSONSerialization.jsonObject(with: data), let object = value as? [String: Any],
              Set(object.keys) == ["id", "method", "params"],
              let id = object["id"] as? String, !id.isEmpty, id.utf8.count <= 128,
              let method = object["method"] as? String, methods.contains(method),
              let params = object["params"] as? [String: Any] else {
            throw NativeFailure.invalid("Expected {id:string, method:knownMethod, params:object} with no extra fields")
        }
        return NativeRequest(id: id, method: method, params: params)
    }
}

func exactKeys(_ value: [String: Any], required: Set<String>, optional: Set<String> = []) throws {
    let keys = Set(value.keys)
    guard required.isSubset(of: keys), keys.isSubset(of: required.union(optional)) else {
        throw NativeFailure.invalid("Unexpected or missing fields")
    }
}

func boolean(_ value: Any?) -> Bool? {
    guard let number = value as? NSNumber, CFGetTypeID(number) == CFBooleanGetTypeID() else { return nil }
    return number.boolValue
}

func finiteNumber(_ value: Any?) -> Double? {
    guard let number = value as? NSNumber, CFGetTypeID(number) != CFBooleanGetTypeID(), number.doubleValue.isFinite else { return nil }
    return number.doubleValue
}

struct StartOptions {
    let displayID: CGDirectDisplayID
    let fps: Int
    let maxWidth: Int
    let control: Bool
    let peerName: String?
    let peerFingerprint: String?
    let directID: String?
    let remoteID: String?
    let resume: Bool
    let owner: String?
    let peerID: String?
    let source: [String: Any]?
    let fields: [String: Any]
    init(_ params: [String: Any]) throws {
        try exactKeys(params, required: ["displayId"], optional: ["fps", "maxWidth", "control", "peerName", "peerFingerprint", "directId", "remoteId", "resume", "permanent", "owner", "peerId", "source"])
        guard let id = params["displayId"] as? String, let displayID = UInt32(id), String(displayID) == id else {
            throw NativeFailure.invalid("displayId must be a canonical display identifier from sources")
        }
        func integer(_ key: String, fallback: Int, maximum: Int) throws -> Int {
            guard let raw = params[key] else { return fallback }
            guard let number = finiteNumber(raw), number.rounded() == number, number >= 1, number <= Double(maximum) else {
                throw NativeFailure.invalid("\(key) must be an integer in 1...\(maximum)")
            }
            return Int(number)
        }
        if params["control"] != nil && boolean(params["control"]) == nil { throw NativeFailure.invalid("control must be boolean") }
        self.displayID = displayID
        fps = try integer("fps", fallback: 8, maximum: 15)
        maxWidth = try integer("maxWidth", fallback: 1280, maximum: 1920)
        control = boolean(params["control"]) ?? false
        func peerField(_ key: String, maximum: Int) throws -> String? {
            guard let value = params[key] else { return nil }
            guard let text = value as? String, !text.isEmpty, text.utf8.count <= maximum,
                  !text.unicodeScalars.contains(where: { CharacterSet.controlCharacters.contains($0) || CharacterSet.newlines.contains($0) }) else {
                throw NativeFailure.invalid("\(key) must be a bounded single-line string")
            }
            return text
        }
        peerName = try peerField("peerName", maximum: 128)
        peerFingerprint = try peerField("peerFingerprint", maximum: 256)
        directID = try peerField("directId", maximum: 36)
        remoteID = try peerField("remoteId", maximum: 256)
        if directID != nil || remoteID != nil || params["resume"] != nil {
            guard let id = directID, UUID(uuidString: id) != nil, remoteID != nil,
                  peerFingerprint != nil, let reuse = boolean(params["resume"]) else {
                throw NativeFailure.invalid("Incomplete reconnect authorization")
            }
            resume = reuse
        } else { resume = false }
        fields = params
        if !Set(params.keys).isDisjoint(with: ["permanent","owner","peerId","source"]) {
            guard boolean(params["permanent"]) == true, directID != nil,
                  let peer = try peerField("peerId", maximum: 128),
                  let screen = params["source"] as? [String:Any], screen["id"] as? String == id,
                  screen["name"] is String, finiteNumber(screen["width"]) != nil, finiteNumber(screen["height"]) != nil else {
                throw NativeFailure.invalid("Incomplete permanent authorization")
            }
            try exactKeys(screen, required: ["id","name","width","height"])
            owner = try GrantStore.owner(params)
            peerID = peer
            source = screen
        } else { owner = nil; peerID = nil; source = nil }
    }
}

enum NativeInput {
    case heartbeat
    case move(Double, Double)
    case button(String, Bool, Double, Double)
    case scroll(Double, Double, Double, Double)
    case key(String, Bool)

    static func parse(_ params: [String: Any]) throws -> NativeInput {
        guard let type = params["type"] as? String else { throw NativeFailure.invalid("input.type must be a string") }
        func coordinates() throws -> (Double, Double) {
            guard let x = finiteNumber(params["x"]), let y = finiteNumber(params["y"]), (0...1).contains(x), (0...1).contains(y) else {
                throw NativeFailure.invalid("Pointer coordinates must be finite normalized numbers in 0...1")
            }
            return (x, y)
        }
        switch type {
        case "heartbeat":
            try exactKeys(params, required: ["type"])
            return .heartbeat
        case "move":
            try exactKeys(params, required: ["type", "x", "y"])
            let (x, y) = try coordinates()
            return .move(x, y)
        case "button":
            try exactKeys(params, required: ["type", "button", "down", "x", "y"])
            guard let button = params["button"] as? String, ["left", "right"].contains(button), let down = boolean(params["down"]) else {
                throw NativeFailure.invalid("button must be left/right and down must be boolean")
            }
            let (x, y) = try coordinates()
            return .button(button, down, x, y)
        case "scroll":
            try exactKeys(params, required: ["type", "dx", "dy", "x", "y"])
            guard let dx = finiteNumber(params["dx"]), let dy = finiteNumber(params["dy"]), abs(dx) <= 10_000, abs(dy) <= 10_000 else {
                throw NativeFailure.invalid("Scroll deltas must be finite numbers within +/-10000")
            }
            let (x, y) = try coordinates()
            return .scroll(dx, dy, x, y)
        case "key":
            try exactKeys(params, required: ["type", "code", "down"])
            guard let code = params["code"] as? String, KeyMap.codes[code] != nil, let down = boolean(params["down"]) else {
                throw NativeFailure.invalid("Unsupported KeyboardEvent.code or non-boolean down")
            }
            return .key(code, down)
        default:
            throw NativeFailure.invalid("Unsupported input type")
        }
    }
}

// Physical ANSI keyboard positions. No arbitrary numeric keycodes, Unicode injection,
// AppleScript, shell execution or layout-dependent string-to-keystroke conversion.
enum KeyMap {
    static let codes: [String: CGKeyCode] = [
        "KeyA": 0, "KeyS": 1, "KeyD": 2, "KeyF": 3, "KeyH": 4, "KeyG": 5, "KeyZ": 6, "KeyX": 7,
        "KeyC": 8, "KeyV": 9, "KeyB": 11, "KeyQ": 12, "KeyW": 13, "KeyE": 14, "KeyR": 15, "KeyY": 16,
        "KeyT": 17, "Digit1": 18, "Digit2": 19, "Digit3": 20, "Digit4": 21, "Digit6": 22, "Digit5": 23,
        "Equal": 24, "Digit9": 25, "Digit7": 26, "Minus": 27, "Digit8": 28, "Digit0": 29, "BracketRight": 30,
        "KeyO": 31, "KeyU": 32, "BracketLeft": 33, "KeyI": 34, "KeyP": 35, "Enter": 36, "KeyL": 37,
        "KeyJ": 38, "Quote": 39, "KeyK": 40, "Semicolon": 41, "Backslash": 42, "Comma": 43,
        "Slash": 44, "KeyN": 45, "KeyM": 46, "Period": 47, "Tab": 48, "Space": 49, "Backquote": 50,
        "Backspace": 51, "Escape": 53, "MetaRight": 54, "MetaLeft": 55, "ShiftLeft": 56, "CapsLock": 57,
        "AltLeft": 58, "ControlLeft": 59, "ShiftRight": 60, "AltRight": 61, "ControlRight": 62,
        "NumpadDecimal": 65, "NumpadMultiply": 67, "NumpadAdd": 69, "NumLock": 71, "NumpadDivide": 75,
        "NumpadEnter": 76, "NumpadSubtract": 78, "NumpadEqual": 81, "Numpad0": 82, "Numpad1": 83,
        "Numpad2": 84, "Numpad3": 85, "Numpad4": 86, "Numpad5": 87, "Numpad6": 88, "Numpad7": 89,
        "Numpad8": 91, "Numpad9": 92, "F5": 96, "F6": 97, "F7": 98, "F3": 99, "F8": 100,
        "F9": 101, "F11": 103, "F13": 105, "F16": 106, "F14": 107, "F10": 109, "F12": 111,
        "F15": 113, "Help": 114, "Insert": 114, "Home": 115, "PageUp": 116, "Delete": 117, "F4": 118,
        "End": 119, "F2": 120, "PageDown": 121, "F1": 122, "ArrowLeft": 123, "ArrowRight": 124,
        "ArrowDown": 125, "ArrowUp": 126
    ]
    static let modifiers: [CGKeyCode: CGEventFlags] = [
        54: .maskCommand, 55: .maskCommand, 56: .maskShift, 60: .maskShift,
        58: .maskAlternate, 61: .maskAlternate, 59: .maskControl, 62: .maskControl
    ]
}

enum CaptureDimensions {
    static func fit(pixelWidth: Int, pixelHeight: Int, maxWidth: Int) -> (width: Int, height: Int) {
        guard pixelWidth > 0, pixelHeight > 0 else { return (1, 1) }
        let scale = min(1, Double(maxWidth) / Double(pixelWidth), 1920.0 / Double(pixelHeight))
        return (max(1, Int(floor(Double(pixelWidth) * scale))), max(1, Int(floor(Double(pixelHeight) * scale))))
    }
}

struct BoundedLines {
    static let maximum = 64 * 1024
    private var bytes = Data()
    private var discarding = false
    mutating func consume(_ chunk: Data, line: (Data) -> Void, oversized: () -> Void) {
        for byte in chunk {
            if byte == 10 {
                if !discarding {
                    if bytes.last == 13 { bytes.removeLast() }
                    line(bytes)
                }
                bytes.removeAll(keepingCapacity: true)
                discarding = false
            } else if !discarding {
                if bytes.count == Self.maximum {
                    bytes.removeAll(keepingCapacity: true)
                    discarding = true
                    oversized()
                } else { bytes.append(byte) }
            }
        }
    }
    // Unterminated requests are not executed; EOF is always a stop, even after
    // a partial or oversized line.
}
