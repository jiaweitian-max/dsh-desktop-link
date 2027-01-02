import XCTest
@testable import DesktopLinkHelper

final class ProtocolTests: XCTestCase {
    private func request(_ text: String) throws -> NativeRequest { try NativeRequest.parse(Data(text.utf8)) }
    func testStrictEnvelope() throws {
        XCTAssertEqual(try request(#"{"id":"1","method":"status","params":{}}"#).method, "status")
        for text in [#"{"id":"1","method":"shell","params":{}}"#, #"{"id":"1","method":"status","params":{},"extra":true}"#,
                     #"{"id":1,"method":"status","params":{}}"#, #"{"id":"","method":"status","params":{}}"#,
                     #"{"id":"1","method":"status","params":[]}"#] {
            XCTAssertThrowsError(try request(text))
        }
    }
    func testStartBoundsAndConsentMetadata() throws {
        let defaults = try StartOptions(["displayId": "1"])
        XCTAssertEqual(defaults.fps, 8); XCTAssertEqual(defaults.maxWidth, 1280); XCTAssertFalse(defaults.control)
        let control = try StartOptions(["displayId": "42", "control": true, "fps": 15, "maxWidth": 1920,
                                        "peerName": "Alice", "peerFingerprint": "sha256:123"])
        XCTAssertTrue(control.control); XCTAssertEqual(control.peerName, "Alice")
        for bad: [String: Any] in [["displayId": "01"], ["displayId": "1", "fps": true], ["displayId": "1", "fps": 16],
                                  ["displayId": "1", "maxWidth": 1921], ["displayId": "1", "control": 1],
                                  ["displayId": "1", "peerName": "Alice\ntrusted"], ["displayId": "1", "shell": "id"]] {
            XCTAssertThrowsError(try StartOptions(bad))
        }
    }
    func testReconnectScope() throws {
        var fields: [String: Any] = ["displayId": "1", "remoteId": "device", "directId": UUID().uuidString,
                                     "peerFingerprint": "pin", "resume": false]
        let bounds = CGRect(x: 0, y: 0, width: 800, height: 600)
        let expiry = Date().addingTimeInterval(60)
        let grant = ReconnectGrant(options: try StartOptions(fields), bounds: bounds, expires: expiry)
        fields["resume"] = true
        let resume = try StartOptions(fields)
        XCTAssertTrue(grant.permits(resume, bounds: bounds, now: Date()))
        XCTAssertFalse(grant.permits(resume, bounds: bounds, now: expiry))
        XCTAssertFalse(grant.permits(resume, bounds: .zero, now: Date()))
        fields["control"] = true
        XCTAssertFalse(grant.permits(try StartOptions(fields), bounds: bounds, now: Date()))
        fields["remoteId"] = nil
        XCTAssertThrowsError(try StartOptions(fields))
    }
    func testPermanentGrantScoping() throws {
        var fields: [String: Any] = ["displayId": "1", "remoteId": "remote", "directId": UUID().uuidString,
                                     "peerFingerprint": "pin", "resume": false, "permanent": true,
                                     "owner": String(repeating: "B", count: 64), "peerId": "peer",
                                     "source": ["id": "1", "name": "Test", "width": 800, "height": 600] as [String: Any]]
        let bounds = CGRect(x: 0, y: 0, width: 800, height: 600)
        let grant = ReconnectGrant(options: try StartOptions(fields), bounds: bounds, expires: .distantFuture)
        fields["resume"] = true
        XCTAssertTrue(grant.permits(try StartOptions(fields), bounds: bounds, now: Date().addingTimeInterval(31536000)))
        fields["owner"] = String(repeating: "A", count: 64)
        XCTAssertFalse(grant.permits(try StartOptions(fields), bounds: bounds, now: Date()))
        fields["owner"] = nil
        XCTAssertThrowsError(try StartOptions(fields))
    }
    func testKeychainRecordRoundTrip() throws {
        // Disposable synthetic identity. No actual desktop keys or remote traffic.
        let owner = (UUID().uuidString + UUID().uuidString).replacingOccurrences(of: "-", with: "")
        XCTAssertNil(try GrantStore.read(owner))
        var fields: [String: Any] = ["displayId": "1", "remoteId": "fixture", "directId": UUID().uuidString,
            "peerFingerprint": "fixture", "resume": false, "permanent": true, "owner": owner, "peerId": "fixture",
            "source": ["id": "1", "name": "Test", "width": 800, "height": 600] as [String: Any]]
        let bounds = CGRect(x: -800, y: 0, width: 800, height: 600)
        let original = ReconnectGrant(options: try StartOptions(fields), bounds: bounds, expires: .distantFuture)
        try GrantStore.save(original)
        defer { try? GrantStore.forget(owner) }
        let restored = try XCTUnwrap(GrantStore.read(owner))
        fields["resume"] = true
        XCTAssertTrue(restored.permits(try StartOptions(fields), bounds: bounds, now: Date()))
        for (key, replacement) in ["remoteId":"other", "peerId":"other", "peerFingerprint":"other", "directId":UUID().uuidString] {
            var changed = fields
            changed[key] = replacement
            XCTAssertFalse(restored.permits(try StartOptions(changed), bounds: bounds, now: Date()))
        }
        fields["control"] = true
        XCTAssertFalse(restored.permits(try StartOptions(fields), bounds: bounds, now: Date()))
        try GrantStore.forget(owner)
        XCTAssertNil(try GrantStore.read(owner))
    }
    func testInputStrictSchemas() throws {
        _ = try NativeInput.parse(["type": "heartbeat"])
        _ = try NativeInput.parse(["type": "move", "x": 0.0, "y": 1.0])
        _ = try NativeInput.parse(["type": "key", "code": "KeyA", "down": true])
        _ = try NativeInput.parse(["type": "key", "code": "Insert", "down": true])
        _ = try NativeInput.parse(["type": "button", "button": "right", "down": false, "x": 0.5, "y": 0.5])
        for bad: [String: Any] in [["type": "heartbeat", "x": 0], ["type": "move", "x": true, "y": 0],
                                  ["type": "move", "x": -0.1, "y": 0], ["type": "move", "x": Double.infinity, "y": 0],
                                  ["type": "key", "code": "65", "down": true], ["type": "key", "code": "KeyA", "down": 1],
                                  ["type": "scroll", "dx": 10001, "dy": 0, "x": 0, "y": 0],
                                  ["type": "button", "button": "middle", "down": true, "x": 0, "y": 0]] {
            XCTAssertThrowsError(try NativeInput.parse(bad))
        }
    }
    func testBoundedLinesAndRecovery() {
        var parser = BoundedLines()
        var lines: [Data] = []; var overflow = 0
        parser.consume(Data("first\r\nsec".utf8), line: { lines.append($0) }, oversized: { overflow += 1 })
        parser.consume(Data("ond\n".utf8), line: { lines.append($0) }, oversized: { overflow += 1 })
        parser.consume(Data(repeating: 65, count: BoundedLines.maximum + 1), line: { lines.append($0) }, oversized: { overflow += 1 })
        parser.consume(Data("\nvalid\n".utf8), line: { lines.append($0) }, oversized: { overflow += 1 })
        XCTAssertEqual(lines.map { String(decoding: $0, as: UTF8.self) }, ["first", "second", "valid"])
        XCTAssertEqual(overflow, 1)
    }
    func testPortraitAndLandscapeDimensionBounds() {
        let portrait = CaptureDimensions.fit(pixelWidth: 2160, pixelHeight: 3840, maxWidth: 1920)
        XCTAssertEqual(portrait.width, 1080); XCTAssertEqual(portrait.height, 1920)
        let landscape = CaptureDimensions.fit(pixelWidth: 3840, pixelHeight: 2160, maxWidth: 1280)
        XCTAssertEqual(landscape.width, 1280); XCTAssertEqual(landscape.height, 720)
    }
    @MainActor func testDisplayCoordinatesRemainLogicalAndNegative() {
        let bounds = CGRect(x: -1920, y: -200, width: 1920, height: 1080)
        XCTAssertEqual(InputInjector.point(x: 0, y: 0, displayBounds: bounds), CGPoint(x: -1920, y: -200))
        XCTAssertEqual(InputInjector.point(x: 1, y: 1, displayBounds: bounds), CGPoint(x: -1, y: 879))
    }
}
