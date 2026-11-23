import Foundation
import CoreGraphics

// Pure schema/math tests for Command Line Tools installations without XCTest.
// This executable never initializes AppKit, captures, requests TCC, or injects.
@main
struct ProtocolCheck {
    static func rejects(_ operation: () throws -> Void) {
        do { try operation(); fatalError("Expected schema rejection") } catch { }
    }
    @MainActor static func main() throws {
        let good = Data(#"{"id":"1","method":"status","params":{}}"#.utf8)
        let parsed = try NativeRequest.parse(good)
        precondition(parsed.method == "status")
        for text in [#"{"id":"1","method":"shell","params":{}}"#,
                     #"{"id":"1","method":"status","params":{},"extra":true}"#,
                     #"{"id":1,"method":"status","params":{}}"#,
                     #"{"id":"","method":"status","params":{}}"#,
                     #"{"id":"1","method":"status","params":[]}"#] {
            rejects { _ = try NativeRequest.parse(Data(text.utf8)) }
        }
        print("PASS strict request envelope")
        let defaults = try StartOptions(["displayId": "1"])
        precondition(defaults.fps == 8 && defaults.maxWidth == 1280 && !defaults.control)
        let maximum = try StartOptions(["displayId": "42", "fps": 15, "maxWidth": 1920, "control": true, "peerName": "Alice", "peerFingerprint": "sha256:123"])
        precondition(maximum.control && maximum.peerName == "Alice")
        for bad: [String: Any] in [["displayId": "01"], ["displayId": "1", "fps": true], ["displayId": "1", "fps": 16],
                                  ["displayId": "1", "maxWidth": 1921], ["displayId": "1", "control": 1],
                                  ["displayId": "1", "peerName": "Alice\ntrusted"], ["displayId": "1", "shell": "id"]] {
            rejects { _ = try StartOptions(bad) }
        }
        print("PASS start defaults, limits, strict booleans and peer metadata")
        for good: [String: Any] in [["type": "heartbeat"], ["type": "move", "x": 0.0, "y": 1.0],
                                   ["type": "key", "code": "KeyA", "down": true], ["type": "key", "code": "Insert", "down": true],
                                   ["type": "button", "button": "right", "down": false, "x": 0.5, "y": 0.5]] {
            _ = try NativeInput.parse(good)
        }
        for bad: [String: Any] in [["type": "heartbeat", "x": 0], ["type": "move", "x": true, "y": 0],
                                  ["type": "move", "x": -0.1, "y": 0], ["type": "move", "x": Double.infinity, "y": 0],
                                  ["type": "key", "code": "65", "down": true], ["type": "key", "code": "KeyA", "down": 1],
                                  ["type": "scroll", "dx": 10001, "dy": 0, "x": 0, "y": 0],
                                  ["type": "button", "button": "middle", "down": true, "x": 0, "y": 0]] {
            rejects { _ = try NativeInput.parse(bad) }
        }
        print("PASS input schemas, nonfinite coordinates, fixed keyboard allowlist")
        var parser = BoundedLines(); var lines: [Data] = []; var overflow = 0
        parser.consume(Data("first\r\nsec".utf8), line: { lines.append($0) }, oversized: { overflow += 1 })
        parser.consume(Data("ond\n".utf8), line: { lines.append($0) }, oversized: { overflow += 1 })
        parser.consume(Data(repeating: 65, count: BoundedLines.maximum + 1), line: { lines.append($0) }, oversized: { overflow += 1 })
        parser.consume(Data("\nvalid\n".utf8), line: { lines.append($0) }, oversized: { overflow += 1 })
        precondition(lines.map { String(decoding: $0, as: UTF8.self) } == ["first", "second", "valid"] && overflow == 1)
        print("PASS bounded fragmented stdin lines and overflow recovery")
        let bounds = CGRect(x: -1920, y: -200, width: 1920, height: 1080)
        precondition(InputInjector.point(x: 0, y: 0, displayBounds: bounds) == CGPoint(x: -1920, y: -200))
        precondition(InputInjector.point(x: 1, y: 1, displayBounds: bounds) == CGPoint(x: -1, y: 879))
        print("PASS logical negative-display coordinate conversion (no input)")
        let portrait = CaptureDimensions.fit(pixelWidth: 2160, pixelHeight: 3840, maxWidth: 1920)
        precondition(portrait.width == 1080 && portrait.height == 1920)
        let landscape = CaptureDimensions.fit(pixelWidth: 3840, pixelHeight: 2160, maxWidth: 1280)
        precondition(landscape.width == 1280 && landscape.height == 720)
        print("PASS aspect-preserving both-dimension bounds for portrait/landscape")
    }
}
