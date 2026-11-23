import Foundation
import ScreenCaptureKit
import CoreMedia
import CoreImage
import ImageIO
import UniformTypeIdentifiers

final class FrameCapture: NSObject, SCStreamOutput, SCStreamDelegate {
    let session: UUID
    private let fps: Int
    private let maxWidth: Int
    private let output: NDJSONOutput
    private let onStop: (UUID) -> Void
    private let context = CIContext(options: [.cacheIntermediates: false])
    private let lock = NSLock()
    private var enabled = true
    private var cachedJPEG: (data: Data, width: Int, height: Int)?
    private var sequence: UInt64 = 0
    private var previous: TimeInterval = 0
    let queue = DispatchQueue(label: "desktop-link.capture", qos: .userInitiated)

    init(session: UUID, fps: Int, maxWidth: Int, output: NDJSONOutput, onStop: @escaping (UUID) -> Void) {
        self.session = session; self.fps = fps; self.maxWidth = maxWidth; self.output = output; self.onStop = onStop
    }
    func invalidate() { lock.lock(); enabled = false; cachedJPEG = nil; lock.unlock() }
    private var active: Bool { lock.lock(); defer { lock.unlock() }; return enabled }
    func stream(_ stream: SCStream, didStopWithError error: Error) { onStop(session) }
    func stream(_ stream: SCStream, didOutputSampleBuffer sampleBuffer: CMSampleBuffer, of type: SCStreamOutputType) {
        guard type == .screen, active, sampleBuffer.isValid,
              let attachments = CMSampleBufferGetSampleAttachmentsArray(sampleBuffer, createIfNecessary: false) as? [[SCStreamFrameInfo: Any]],
              let rawStatus = attachments.first?[.status] as? Int, let status = SCFrameStatus(rawValue: rawStatus),
              status == .complete || status == .idle else { return }
        let now = ProcessInfo.processInfo.systemUptime
        guard now - previous >= 1.0 / Double(fps) else { return }
        previous = now
        if status == .idle {
            // A real SCK idle callback proves this capture is still receiving
            // system samples. Never fabricate frames from a timer without a
            // sample, which could conceal a frozen/failed native stream.
            lock.lock()
            let cached = enabled ? cachedJPEG : nil
            lock.unlock()
            if let cached, active {
                sequence += 1
                output.frame(session: session, sequence: sequence, width: cached.width, height: cached.height, jpeg: cached.data)
            }
            return
        }
        guard let buffer = sampleBuffer.imageBuffer else { return }
        autoreleasepool {
            let image = CIImage(cvPixelBuffer: buffer)
            let scale = min(1, Double(maxWidth) / image.extent.width, 1920.0 / image.extent.height)
            var scaled = image.transformed(by: CGAffineTransform(scaleX: scale, y: scale))
            // A pathological noisy frame may need both lower quality and lower
            // resolution. Never emit a JPEG above the decoded-byte contract.
            for _ in 0..<4 {
                let rectangle = CGRect(x: 0, y: 0, width: max(1, floor(scaled.extent.width)), height: max(1, floor(scaled.extent.height)))
                guard let cgImage = context.createCGImage(scaled, from: rectangle) else { return }
                for quality in [0.72, 0.50, 0.30, 0.15] {
                    guard let encoded = Self.jpeg(cgImage, quality: quality) else { return }
                    if encoded.count <= 2 * 1024 * 1024 {
                        lock.lock()
                        guard enabled else { lock.unlock(); return }
                        cachedJPEG = (encoded, cgImage.width, cgImage.height)
                        lock.unlock()
                        guard active else { return }
                        sequence += 1
                        output.frame(session: session, sequence: sequence, width: cgImage.width, height: cgImage.height, jpeg: encoded)
                        return
                    }
                }
                scaled = scaled.transformed(by: CGAffineTransform(scaleX: 0.75, y: 0.75))
            }
            // Drop rather than emit an oversized frame.
        }
    }
    private static func jpeg(_ image: CGImage, quality: Double) -> Data? {
        let result = NSMutableData()
        guard let destination = CGImageDestinationCreateWithData(result, UTType.jpeg.identifier as CFString, 1, nil) else { return nil }
        CGImageDestinationAddImage(destination, image, [kCGImageDestinationLossyCompressionQuality: quality] as CFDictionary)
        guard CGImageDestinationFinalize(destination) else { return nil }
        return result as Data
    }
}
