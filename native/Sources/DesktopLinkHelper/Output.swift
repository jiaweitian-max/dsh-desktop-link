import Foundation
import Darwin

// One nonblocking writer serializes complete NDJSON lines. Responses are bounded,
// frames are latest-only, and no capture callback can block on a slow stdout pipe.
final class NDJSONOutput {
    private let queue = DispatchQueue(label: "desktop-link.stdout")
    private var source: DispatchSourceWrite?
    private var replies: [Data] = []
    private var latestFrame: (UUID, Data)?
    private var allowedSession: UUID?
    private var current: Data?
    private var offset = 0
    private var failed = false
    private var finishing: (() -> Void)?
    private let onFailure: () -> Void

    init(onFailure: @escaping () -> Void) {
        self.onFailure = onFailure
        let flags = fcntl(STDOUT_FILENO, F_GETFL)
        if flags >= 0 { _ = fcntl(STDOUT_FILENO, F_SETFL, flags | O_NONBLOCK) }
        let source = DispatchSource.makeWriteSource(fileDescriptor: STDOUT_FILENO, queue: queue)
        source.setEventHandler { [weak self] in self?.drain() }
        self.source = source
        // Suspended until data exists; permanently writable pipes must not spin.
    }

    private var resumed = false
    private func wake() {
        if !resumed { resumed = true; source?.resume() }
        drain()
    }

    private func encode(_ object: [String: Any]) -> Data? {
        guard var data = try? JSONSerialization.data(withJSONObject: object, options: [.sortedKeys]) else { return nil }
        data.append(10)
        return data
    }

    func reply(id: String, value: Any) { send(["id": id, "ok": true, "value": value]) }
    func error(id: String?, _ failure: NativeFailure) {
        // Invalid envelopes have no trustworthy request id; use empty string.
        send(["id": id ?? "", "ok": false, "error": ["code": failure.code, "message": failure.message]])
    }
    func stopped(_ reason: String) { send(["event": "stopped", "data": ["reason": reason]]) }
    private func send(_ object: [String: Any]) {
        guard let data = encode(object) else { return }
        queue.async {
            guard !self.failed else { return }
            guard self.replies.count < 128 else { self.fail(); return }
            self.replies.append(data)
            self.wake()
        }
    }
    func setSession(_ session: UUID?) {
        queue.async {
            self.allowedSession = session
            self.latestFrame = nil
        }
    }
    func frame(session: UUID, sequence: UInt64, width: Int, height: Int, jpeg: Data) {
        guard jpeg.count <= 2 * 1024 * 1024,
              let data = encode(["event": "frame", "data": ["sequence": sequence, "width": width, "height": height,
                                "mime": "image/jpeg", "base64": jpeg.base64EncodedString()]]) else { return }
        queue.async {
            guard !self.failed, self.allowedSession == session else { return }
            self.latestFrame = (session, data)
            self.wake()
        }
    }
    func finish(_ completion: @escaping () -> Void) {
        queue.async { self.latestFrame = nil; self.finishing = completion; self.wake() }
    }
    private func drain() {
        guard !failed else { return }
        // Bound each event handler's work, preserving responsiveness on stdout.
        var budget = 256 * 1024
        while budget > 0 {
            if current == nil {
                if !replies.isEmpty { current = replies.removeFirst() }
                else if let frame = latestFrame { current = frame.1; latestFrame = nil }
                else {
                    if resumed { resumed = false; source?.suspend() }
                    if let done = finishing { finishing = nil; done() }
                    return
                }
                offset = 0
            }
            guard let data = current else { return }
            let amount = min(data.count - offset, budget)
            let written: Int = data.withUnsafeBytes { raw in
                guard let base = raw.baseAddress else { return 0 }
                return Darwin.write(STDOUT_FILENO, base.advanced(by: offset), amount)
            }
            if written > 0 {
                offset += written; budget -= written
                if offset == data.count { current = nil; offset = 0 }
            } else if written < 0 && errno == EINTR { continue }
            else if written < 0 && (errno == EAGAIN || errno == EWOULDBLOCK) { return }
            else { fail(); return }
        }
    }
    private func fail() {
        guard !failed else { return }
        failed = true; replies.removeAll(); latestFrame = nil; current = nil
        if !resumed { resumed = true; source?.resume() }
        source?.cancel()
        onFailure()
    }
}
