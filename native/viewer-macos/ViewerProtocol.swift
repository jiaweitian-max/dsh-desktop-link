import CoreGraphics
import Darwin
import Foundation
import ImageIO

enum ViewerProtocol {
    static let frameLimit = 2 * 1024 * 1024
    static let lineLimit = ((frameLimit + 2) / 3) * 4 + 4096
    static let maxSide = 8192
    static let maxPixels = 16 * 1024 * 1024

    struct Frame {
        let sequence: Int
        let image: CGImage
    }

    enum Command {
        case frame(Frame)
        case close
    }

    private struct Envelope: Decodable {
        let type: String
        let sequence: Int?
        let width: Int?
        let height: Int?
        let base64: String?
    }

    static func decode(_ line: Data) -> Command? {
        guard !line.isEmpty, line.count <= lineLimit,
              let payload = try? JSONDecoder().decode(Envelope.self, from: line) else { return nil }
        if payload.type == "close" { return .close }
        guard payload.type == "frame", let sequence = payload.sequence,
              (0...9_007_199_254_740_991).contains(sequence),
              let width = payload.width, let height = payload.height,
              (1...maxSide).contains(width), (1...maxSide).contains(height),
              width * height <= maxPixels, let encoded = payload.base64,
              encoded.utf8.count <= ((frameLimit + 2) / 3) * 4,
              let bytes = Data(base64Encoded: encoded), (4...frameLimit).contains(bytes.count),
              bytes.starts(with: [0xff, 0xd8]), bytes.suffix(2).elementsEqual([0xff, 0xd9]),
              let source = CGImageSourceCreateWithData(bytes as CFData, nil),
              CGImageSourceGetType(source) as String? == "public.jpeg",
              let meta = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [String: Any],
              meta[kCGImagePropertyPixelWidth as String] as? Int == width,
              meta[kCGImagePropertyPixelHeight as String] as? Int == height,
              let image = CGImageSourceCreateImageAtIndex(source, 0, [kCGImageSourceShouldCacheImmediately: true] as CFDictionary),
              image.width == width, image.height == height,
              CGImageSourceGetStatusAtIndex(source, 0) == .statusComplete else { return nil }
        return .frame(Frame(sequence: sequence, image: image))
    }

    struct Lines {
        private var pending = Data()

        // False is terminal: do not queue/deliver anything after a close or a malformed line.
        mutating func push(_ chunk: ArraySlice<UInt8>, accept: (Data) -> Bool) -> Bool {
            var start = chunk.startIndex
            for end in chunk.indices where chunk[end] == 10 {
                guard end - start <= ViewerProtocol.lineLimit - pending.count else { return false }
                pending.append(contentsOf: chunk[start..<end])
                if pending.last == 13 { pending.removeLast() }
                guard accept(pending) else { return false }
                pending.removeAll(keepingCapacity: true)
                start = end + 1
            }
            guard chunk.endIndex - start <= ViewerProtocol.lineLimit - pending.count else { return false }
            pending.append(contentsOf: chunk[start...])
            return true
        }
    }

    // Runs on a single worker. Present is synchronous: one decoded frame in
    // flight, no unbounded application or renderer queue, and EOF stops promptly.
    static func receive(present: (Command) -> Bool) {
        var lines = Lines()
        var buffer = [UInt8](repeating: 0, count: 64 * 1024)
        while true {
            let count = buffer.withUnsafeMutableBytes { Darwin.read(STDIN_FILENO, $0.baseAddress, $0.count) }
            if count < 0 && errno == EINTR { continue }
            guard count > 0, lines.push(buffer.prefix(count), accept: { line in
                guard let command = decode(line) else { return false }
                return present(command)
            }) else { return }
        }
    }
}

struct ViewerOutput {
    static func configure() -> Bool {
        _ = signal(SIGPIPE, SIG_IGN)
        let flags = fcntl(STDOUT_FILENO, F_GETFL)
        return flags >= 0 && fcntl(STDOUT_FILENO, F_SETFL, flags | O_NONBLOCK) == 0
    }

    // Writes are single, nonblocking and below Darwin PIPE_BUF. If the host
    // stops consuming, finish rather than blocking the UI or dropping releases.
    static func send(_ message: [String: Any]) -> Bool {
        guard var bytes = try? JSONSerialization.data(withJSONObject: message), bytes.count < 512 else { return false }
        bytes.append(10)
        return bytes.withUnsafeBytes { raw in
            var written: Int
            repeat { written = Darwin.write(STDOUT_FILENO, raw.baseAddress, raw.count) } while written < 0 && errno == EINTR
            return written == raw.count
        }
    }
}

enum ViewerGeometry {
    static func fit(image: CGSize, in bounds: CGRect) -> CGRect {
        guard image.width > 0, image.height > 0, bounds.width > 0, bounds.height > 0 else { return .zero }
        let scale = min(bounds.width / image.width, bounds.height / image.height)
        let width = image.width * scale, height = image.height * scale
        return CGRect(x: bounds.midX - width / 2, y: bounds.midY - height / 2, width: width, height: height)
    }

    // The canvas is flipped: increasing local y and remote y both mean down.
    static func normalized(_ point: CGPoint, in rect: CGRect, clamp: Bool) -> CGPoint? {
        guard !rect.isEmpty, point.x.isFinite, point.y.isFinite, clamp || rect.contains(point) else { return nil }
        return CGPoint(x: min(1, max(0, (point.x - rect.minX) / rect.width)),
                       y: min(1, max(0, (point.y - rect.minY) / rect.height)))
    }
}

enum ViewerControlArming {
    case idle, consumingClick, armed

    var allowsInput: Bool { self == .armed }

    // The entire first click is local. In particular a drag after the first
    // down cannot forward motion, nor does releasing outside arm control.
    mutating func beginLeftClick(insideFreshFrame: Bool) -> Bool {
        guard self != .armed else { return false }
        if insideFreshFrame { self = .consumingClick }
        return true
    }

    mutating func endLeftClick(insideFreshFrame: Bool) -> Bool {
        guard self != .armed else { return false }
        self = self == .consumingClick && insideFreshFrame ? .armed : .idle
        return true
    }

    mutating func cancelClick() { if self == .consumingClick { self = .idle } }
    mutating func disarm() { self = .idle }
}
