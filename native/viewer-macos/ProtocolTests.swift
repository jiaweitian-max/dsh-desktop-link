import CoreGraphics
import Foundation
import ImageIO

@main
enum ViewerProtocolTests {
    static func main() {
        let source = CGContext(data: nil, width: 8, height: 4, bitsPerComponent: 8, bytesPerRow: 32,
                               space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)!
        source.setFillColor(red: 0.1, green: 0.5, blue: 0.9, alpha: 1)
        source.fill(CGRect(x: 0, y: 0, width: 8, height: 4))
        let encoded = NSMutableData()
        let writer = CGImageDestinationCreateWithData(encoded, "public.jpeg" as CFString, 1, nil)!
        CGImageDestinationAddImage(writer, source.makeImage()!, nil)
        precondition(CGImageDestinationFinalize(writer))
        let jpeg = encoded.base64EncodedString()
        func payload(sequence: Int = 7, width: Int = 8, height: Int = 4, base64: String? = nil) -> Data {
            try! JSONSerialization.data(withJSONObject: ["type": "frame", "sequence": sequence,
                "width": width, "height": height, "base64": base64 ?? jpeg])
        }
        if case .frame(let frame) = ViewerProtocol.decode(payload()) {
            precondition(frame.sequence == 7 && frame.image.width == 8 && frame.image.height == 4)
        } else { fatalError("valid JPEG rejected") }
        precondition(ViewerProtocol.decode(payload(width: 9)) == nil)
        precondition(ViewerProtocol.decode(payload(width: 8192, height: 8192)) == nil)
        precondition(ViewerProtocol.decode(payload(sequence: -1)) == nil)
        precondition(ViewerProtocol.decode(payload(base64: "AAEC")) == nil)
        precondition(ViewerProtocol.decode(payload(base64: Data(repeating: 0, count: ViewerProtocol.frameLimit + 1).base64EncodedString())) == nil)
        if case .close = ViewerProtocol.decode(Data(#"{"type":"close"}"#.utf8)) {} else { fatalError("close not recognized") }

        var lines = ViewerProtocol.Lines(), collected = [String]()
        func collect(_ line: Data) -> Bool { collected.append(String(decoding: line, as: UTF8.self)); return true }
        precondition(lines.push(Array("first\r".utf8)[...], accept: collect))
        precondition(lines.push(Array("\nnext\npartial".utf8)[...], accept: collect))
        precondition(collected == ["first", "next"])
        precondition(lines.push(Array("Line\n".utf8)[...], accept: collect))
        precondition(collected == ["first", "next", "partialLine"])
        var oversized = ViewerProtocol.Lines()
        let limit = ViewerProtocol.lineLimit
        precondition(oversized.push(Array(repeating: UInt8(32), count: limit)[...], accept: collect))
        precondition(!oversized.push([UInt8(32)][...], accept: collect))
        var terminal = ViewerProtocol.Lines(), calls = 0
        precondition(!terminal.push(Array("close\nnever\n".utf8)[...]) { _ in calls += 1; return false })
        precondition(calls == 1)

        let rect = ViewerGeometry.fit(image: CGSize(width: 160, height: 90), in: CGRect(x: 0, y: 0, width: 160, height: 160))
        precondition(rect == CGRect(x: 0, y: 35, width: 160, height: 90))
        precondition(ViewerGeometry.normalized(CGPoint(x: 80, y: 80), in: rect, clamp: false) == CGPoint(x: 0.5, y: 0.5))
        precondition(ViewerGeometry.normalized(CGPoint(x: 50, y: 20), in: rect, clamp: false) == nil)
        precondition(ViewerGeometry.normalized(CGPoint(x: -1, y: 200), in: rect, clamp: true) == CGPoint(x: 0, y: 1))

        var arming = ViewerControlArming.idle
        precondition(!arming.allowsInput)
        precondition(arming.beginLeftClick(insideFreshFrame: false))
        precondition(arming.endLeftClick(insideFreshFrame: true) && !arming.allowsInput)
        precondition(arming.beginLeftClick(insideFreshFrame: true) && !arming.allowsInput)
        precondition(arming.endLeftClick(insideFreshFrame: false) && !arming.allowsInput)
        precondition(arming.beginLeftClick(insideFreshFrame: true))
        arming.cancelClick()
        precondition(arming.endLeftClick(insideFreshFrame: true) && !arming.allowsInput)
        precondition(arming.beginLeftClick(insideFreshFrame: true) && !arming.allowsInput)
        precondition(arming.endLeftClick(insideFreshFrame: true) && arming.allowsInput)
        precondition(!arming.beginLeftClick(insideFreshFrame: true) && !arming.endLeftClick(insideFreshFrame: true))
        arming.disarm()
        precondition(arming.endLeftClick(insideFreshFrame: true) && !arming.allowsInput)
        precondition(arming.beginLeftClick(insideFreshFrame: true))
        arming.disarm()
        precondition(arming.endLeftClick(insideFreshFrame: true) && !arming.allowsInput)
        print("Mac viewer protocol: synthetic JPEG, frame bounds, line framing, aspect-fit coordinates, and input arming passed.")
    }
}
