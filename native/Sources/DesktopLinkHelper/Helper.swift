import AppKit
import ApplicationServices
import ScreenCaptureKit
import CoreGraphics

@MainActor
final class SharingIndicator: NSObject {
    private var item: NSStatusItem?
    private let stop: () -> Void
    private lazy var shortcut = EmergencyKey { [weak self] in self?.stop() }
    init(stop: @escaping () -> Void) { self.stop = stop }
    func show(options: StartOptions) throws {
        let control = options.control
        guard item == nil else { return }
        let item = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
        guard let button = item.button else {
            NSStatusBar.system.removeStatusItem(item)
            throw NativeFailure(code: "indicator_unavailable", message: "Cannot establish visible local sharing indicator")
        }
        let registered = shortcut.register()
        button.title = control ? "▣ 桌面控制" : "▣ 桌面共享"
        button.toolTip = "Desktop Link is sharing this display. Click for Emergency Stop."
        let menu = NSMenu()
        let title = NSMenuItem(title: control ? "Screen sharing with control enabled" : "Screen sharing (view only)", action: nil, keyEquivalent: "")
        title.isEnabled = false
        menu.addItem(title)
        let scope = options.owner != nil ? "永久" : (options.directID != nil ? "8 小时" : "单次")
        let details = NSMenuItem(title: "\(options.peerName ?? "Desktop Link") · 屏幕 \(options.displayID) · \(scope)", action: nil, keyEquivalent: "")
        details.isEnabled = false
        menu.addItem(details)
        let stopItem = NSMenuItem(title: (options.directID == nil ? "紧急停止共享" : "紧急停止并撤销授权") + (registered ? "  ⌃⌥F12" : ""), action: #selector(emergencyStop), keyEquivalent: "")
        stopItem.target = self; menu.addItem(stopItem)
        item.menu = menu
        self.item = item
    }
    func hide() { shortcut.unregister(); if let item { NSStatusBar.system.removeStatusItem(item) }; item = nil }
    @objc private func emergencyStop() { stop() }
}

@MainActor
final class CaptureSession {
    let id = UUID()
    let options: StartOptions
    var stream: SCStream?
    var consumer: FrameCapture?
    var active = false
    var cancelled = false
    var stoppedEvent = false
    var starting = true
    var cleanupRunning = false
    var deadline: TimeInterval = 0
    var timer: DispatchSourceTimer?
    var completion: [() -> Void] = []
    init(options: StartOptions) { self.options = options }
}

struct ReconnectGrant {
    let options: StartOptions
    let bounds: CGRect
    let expires: Date
    func permits(_ next: StartOptions, bounds current: CGRect, now: Date) -> Bool {
        next.owner == options.owner && next.peerID == options.peerID &&
        NSDictionary(dictionary: options.source ?? [:]).isEqual(to: next.source ?? [:]) &&
        next.resume && options.directID != nil && next.directID == options.directID &&
        next.remoteID == options.remoteID && next.peerFingerprint == options.peerFingerprint &&
        next.displayID == options.displayID && (!next.control || options.control) &&
        bounds == current && now < expires
    }
}

@MainActor
final class NativeHelper {
    private var grant: ReconnectGrant?
    private var session: CaptureSession?
    private var quitting = false
    private let input = InputInjector()
    private let consent = LocalConsent()
    private lazy var indicator = SharingIndicator { [weak self] in
        guard let self else { return }
        Task { await self.stop(reason: "local_stop") }
    }
    private lazy var output = NDJSONOutput { [weak self] in
        Task { @MainActor in await self?.terminate(reason: "stdout_closed", requestID: nil) }
    }
    // Limit outstanding async commands. Input callbacks read one bounded line at
    // a time and never retain an unbounded stdin burst on the main actor.
    private let admission = DispatchSemaphore(value: 64)
    private var signals: [DispatchSourceSignal] = []

    func launch() {
        _ = output
        let notifications = NSWorkspace.shared.notificationCenter
        for name in [NSWorkspace.sessionDidResignActiveNotification, NSWorkspace.screensDidSleepNotification, NSWorkspace.willSleepNotification] {
            notifications.addObserver(forName: name, object: nil, queue: .main) { [weak self] _ in
                Task { @MainActor in await self?.stop(reason: "desktop_unavailable") }
            }
        }
        for number in [SIGTERM, SIGINT, SIGHUP] {
            signal(number, SIG_IGN)
            let source = DispatchSource.makeSignalSource(signal: number, queue: .main)
            source.setEventHandler { [weak self] in Task { @MainActor in await self?.terminate(reason: "signal", requestID: nil) } }
            source.resume(); signals.append(source)
        }
        signal(SIGPIPE, SIG_IGN)
        let admission = self.admission
        DispatchQueue(label: "desktop-link.stdin").async { [weak self] in
            var lines = BoundedLines()
            var bytes = [UInt8](repeating: 0, count: 4096)
            while true {
                let count = Darwin.read(STDIN_FILENO, &bytes, bytes.count)
                if count > 0 {
                    lines.consume(Data(bytes.prefix(count)), line: { data in
                        admission.wait()
                        Task { @MainActor [weak self] in
                            defer { admission.signal() }
                            await self?.receive(data)
                        }
                    }, oversized: {
                        admission.wait()
                        Task { @MainActor [weak self] in
                            defer { admission.signal() }
                            self?.output.error(id: nil, NativeFailure(code: "line_too_large", message: "stdin line exceeds 65536 bytes"))
                        }
                    })
                } else if count < 0 && errno == EINTR { continue }
                else {
                    Task { @MainActor [weak self] in await self?.terminate(reason: count == 0 ? "stdin_eof" : "stdin_error", requestID: nil) }
                    return
                }
            }
        }
    }

    private func receive(_ data: Data) async {
        var request: NativeRequest?
        do {
            request = try NativeRequest.parse(data)
            guard let request else { return }
            guard !quitting else { throw NativeFailure(code: "shutting_down", message: "Helper is shutting down") }
            switch request.method {
            case "status":
                try exactKeys(request.params, required: [])
                output.reply(id: request.id, value: ["platform": "darwin", "screenRecording": CGPreflightScreenCaptureAccess(),
                                                  "accessibility": AXIsProcessTrusted(), "capturing": session?.active == true, "directAccess": true, "permanentAccess": true, "helperVersion": "0.3.0-preview.7"])
            case "restore":
                try exactKeys(request.params, required: ["owner"])
                guard session == nil else { throw NativeFailure.invalid("Session busy") }
                grant = try GrantStore.read(GrantStore.owner(request.params))
                if let o = grant?.options, let id = o.directID, let remote = o.remoteID,
                   let peer = o.peerID, let pin = o.peerFingerprint, let source = o.source {
                    let value: [String: Any] = ["directId": id, "remoteId": remote, "peerId": peer,
                                                "peerFingerprint": pin, "source": source, "control": o.control]
                    output.reply(id: request.id, value: value)
                } else { output.reply(id: request.id, value: NSNull()) }
            case "forget":
                try exactKeys(request.params, required: [], optional: ["owner"])
                if request.params["owner"] != nil { try GrantStore.forget(GrantStore.owner(request.params)) }
                grant = nil
                if session?.options.directID != nil { await stop(reason: "revoked") }
                output.reply(id: request.id, value: NSNull())
            case "sources":
                try exactKeys(request.params, required: [])
                output.reply(id: request.id, value: try displays())
            case "start":
                let options = try StartOptions(request.params)
                try await start(options)
                output.reply(id: request.id, value: NSNull())
            case "stop":
                try exactKeys(request.params, required: [])
                await stop(reason: "requested")
                output.reply(id: request.id, value: NSNull())
            case "releaseAll":
                try exactKeys(request.params, required: [])
                input.releaseAll()
                output.reply(id: request.id, value: NSNull())
            case "input":
                let event = try NativeInput.parse(request.params)
                try accept(event)
                output.reply(id: request.id, value: NSNull())
            case "shutdown":
                try exactKeys(request.params, required: [])
                await terminate(reason: "shutdown", requestID: request.id)
            default: throw NativeFailure.invalid("Unsupported method")
            }
        } catch let failure as NativeFailure { output.error(id: request?.id, failure) }
        catch { output.error(id: request?.id, NativeFailure(code: "native_error", message: "Native operation failed")) }
    }

    private func displays() throws -> [[String: Any]] {
        // No SCShareableContent enumeration here: on some OS releases it can
        // trigger a Screen Recording prompt. Quartz display metadata is read-only.
        var count: UInt32 = 0
        guard CGGetActiveDisplayList(0, nil, &count) == .success, count <= 128 else {
            throw NativeFailure(code: "sources_failed", message: "Cannot enumerate active displays")
        }
        var ids = [CGDirectDisplayID](repeating: 0, count: Int(count))
        guard CGGetActiveDisplayList(count, &ids, &count) == .success else {
            throw NativeFailure(code: "sources_failed", message: "Cannot enumerate active displays")
        }
        return ids.prefix(min(Int(count), 32)).map { id in
            let name = NSScreen.screens.first { ($0.deviceDescription[NSDeviceDescriptionKey("NSScreenNumber")] as? NSNumber)?.uint32Value == id }?.localizedName
            return ["id": String(id), "name": name ?? "Display \(id)", "width": CGDisplayPixelsWide(id), "height": CGDisplayPixelsHigh(id)]
        }
    }

    private func desktopAvailable() -> Bool {
        guard let info = CGSessionCopyCurrentDictionary() as? [String:Any] else { return false }
        return info[kCGSessionOnConsoleKey as String] as? Bool == true &&
               info["CGSSessionScreenIsLocked"] as? Bool != true
    }
    private func start(_ options: StartOptions) async throws {
        guard desktopAvailable() else { throw NativeFailure(code: "desktop_unavailable", message: "Please unlock the Mac and return to its desktop") }
        guard session == nil else { throw NativeFailure(code: "busy", message: "Capture is already running, starting, or stopping") }
        let current = CaptureSession(options: options)
        session = current
        do {
            let available = try displays()
            guard let selected = available.first(where: { $0["id"] as? String == String(options.displayID) }),
                  let displayName = selected["name"] as? String else {
                throw NativeFailure(code: "display_not_found", message: "Selected display is not available")
            }
            let approvedBounds = CGDisplayBounds(options.displayID)
            if let key = options.owner {
                guard NSDictionary(dictionary: selected).isEqual(to: options.source ?? [:]) else {
                    throw NativeFailure.invalid("Display changed")
                }
                if options.resume { grant = try GrantStore.read(key) }
            }
            if options.resume {
                guard grant?.permits(options, bounds: approvedBounds, now: Date()) == true,
                      CGPreflightScreenCaptureAccess(), !options.control || AXIsProcessTrusted() else {
                    throw NativeFailure(code: "grant_invalid", message: "Reconnection permission unavailable")
                }
            } else if !(await consent.request(options: options, displayName: displayName)) {
                throw NativeFailure(code: "local_consent_denied", message: "Local user cancelled or did not approve sharing within 60 seconds")
            }
            try ensureStarting(current)
            // Only an explicit start may request TCC consent. These are separate
            // permissions; view-only sharing never requests Accessibility.
            let screenAllowed = await withCheckedContinuation { continuation in
                DispatchQueue.global(qos: .userInitiated).async {
                    continuation.resume(returning: CGPreflightScreenCaptureAccess() || (!options.resume && CGRequestScreenCaptureAccess()))
                }
            }
            try ensureStarting(current)
            guard screenAllowed else {
                throw NativeFailure(code: "screen_recording_denied", message: "Screen Recording permission is not granted; macOS may require restarting the helper after approval")
            }
            if options.control && !AXIsProcessTrusted() {
                if options.resume { throw NativeFailure(code: "permission_revoked", message: "Accessibility permission revoked") }
                let accessibilityAllowed = await withCheckedContinuation { continuation in
                    DispatchQueue.global(qos: .userInitiated).async {
                        let prompt = [kAXTrustedCheckOptionPrompt.takeUnretainedValue() as String: true] as CFDictionary
                        continuation.resume(returning: AXIsProcessTrustedWithOptions(prompt))
                    }
                }
                try ensureStarting(current)
                guard accessibilityAllowed else {
                    throw NativeFailure(code: "accessibility_denied", message: "Explicit control requires Accessibility permission; retry after local approval")
                }
            }
            try ensureStarting(current)
            try indicator.show(options: options)
            let content = try await SCShareableContent.excludingDesktopWindows(false, onScreenWindowsOnly: true)
            try ensureStarting(current)
            guard let display = content.displays.first(where: { $0.displayID == options.displayID }) else {
                throw NativeFailure(code: "display_not_found", message: "Selected display is not available")
            }
            let pixelWidth = CGDisplayPixelsWide(options.displayID)
            let pixelHeight = CGDisplayPixelsHigh(options.displayID)
            guard pixelWidth > 0, pixelHeight > 0 else {
                throw NativeFailure(code: "display_unavailable", message: "Selected display has invalid dimensions")
            }
            let dimensions = CaptureDimensions.fit(pixelWidth: pixelWidth, pixelHeight: pixelHeight, maxWidth: options.maxWidth)
            let configuration = SCStreamConfiguration()
            configuration.width = dimensions.width; configuration.height = dimensions.height
            configuration.minimumFrameInterval = CMTime(value: 1, timescale: CMTimeScale(options.fps))
            configuration.queueDepth = 3; configuration.showsCursor = true
            configuration.capturesAudio = false
            configuration.pixelFormat = kCVPixelFormatType_32BGRA
            configuration.scalesToFit = true
            let consumer = FrameCapture(session: current.id, fps: options.fps, maxWidth: options.maxWidth, output: output) { [weak self] id in
                Task { @MainActor in
                    guard let self, self.session?.id == id else { return }
                    await self.stop(reason: "capture_error")
                }
            }
            current.consumer = consumer
            let stream = SCStream(filter: SCContentFilter(display: display, excludingWindows: []), configuration: configuration, delegate: consumer)
            current.stream = stream
            try stream.addStreamOutput(consumer, type: .screen, sampleHandlerQueue: consumer.queue)
            try await stream.startCapture()
            try ensureStarting(current)
            if options.directID != nil {
                guard approvedBounds == CGDisplayBounds(options.displayID),
                      !options.resume || grant?.permits(options, bounds: approvedBounds, now: Date()) == true else {
                    throw NativeFailure(code: "grant_invalid", message: "Display or grant changed during startup")
                }
                if !options.resume {
                    let approved = ReconnectGrant(options: options, bounds: approvedBounds,
                        expires: options.owner == nil ? Date().addingTimeInterval(28800) : .distantFuture)
                    if options.owner != nil { try GrantStore.save(approved) }
                    grant = approved
                }
            }
            current.starting = false; current.active = true
            current.deadline = ProcessInfo.processInfo.systemUptime + 5
            output.setSession(current.id)
            do {
                // Every share has a capture lease. View-only heartbeat may renew
                // capture, but never grants keyboard/mouse injection.
                let timer = DispatchSource.makeTimerSource(queue: .main)
                timer.schedule(deadline: .now() + .milliseconds(100), repeating: .milliseconds(100))
                timer.setEventHandler { [weak self, weak current] in
                    guard let self, let current, self.session === current, current.active else { return }
                    if !self.grantValid(current) {
                        self.revoke(current, reason: "grant_invalid")
                        Task { await self.cleanup(current) }
                        return
                    }
                    if ProcessInfo.processInfo.systemUptime >= current.deadline {
                        // Revoke and release synchronously before any async stop.
                        self.revoke(current, reason: "heartbeat_timeout")
                        Task { await self.cleanup(current) }
                    }
                }
                current.timer = timer; timer.resume()
            }
        } catch {
            current.starting = false
            revoke(current, reason: current.cancelled ? "cancelled" : "start_failed")
            await cleanup(current)
            if let failure = error as? NativeFailure { throw failure }
            throw NativeFailure(code: "capture_failed", message: "ScreenCaptureKit could not start the selected display")
        }
    }
    private func ensureStarting(_ current: CaptureSession) throws {
        guard session === current, !current.cancelled, !quitting, desktopAvailable() else {
            throw NativeFailure(code: "cancelled", message: "Capture start was cancelled")
        }
    }
    private func grantValid(_ current: CaptureSession) -> Bool {
        guard desktopAvailable(), CGDisplayIsActive(current.options.displayID) != 0 else { return false }
        guard let id = current.options.directID else { return true }
        guard let grant, grant.options.directID == id, Date() < grant.expires else { return false }
        return grant.bounds == CGDisplayBounds(current.options.displayID)
    }
    private func accept(_ event: NativeInput) throws {
        guard let current = session, current.active, !current.cancelled else {
            throw NativeFailure(code: "capture_not_active", message: "Heartbeat/input requires an active locally granted capture")
        }
        guard grantValid(current), ProcessInfo.processInfo.systemUptime < current.deadline else {
            revoke(current, reason: "heartbeat_timeout")
            Task { await self.cleanup(current) }
            throw NativeFailure(code: "lease_expired", message: "Control heartbeat lease has expired")
        }
        guard CGPreflightScreenCaptureAccess(), !current.options.control || AXIsProcessTrusted() else {
            revoke(current, reason: "permission_revoked")
            Task { await self.cleanup(current) }
            throw NativeFailure(code: "permission_denied", message: "Required capture or input permission was revoked")
        }
        if case .heartbeat = event { current.deadline = ProcessInfo.processInfo.systemUptime + 5; return }
        guard current.options.control else {
            throw NativeFailure(code: "control_not_granted", message: "Keyboard/mouse input requires explicit control:true and native local control approval")
        }
        let bounds = CGDisplayBounds(current.options.displayID)
        guard !bounds.isEmpty, CGDisplayIsActive(current.options.displayID) != 0 else {
            revoke(current, reason: "display_unavailable")
            Task { await self.cleanup(current) }
            throw NativeFailure(code: "display_unavailable", message: "Selected display is no longer active")
        }
        try input.inject(event, bounds: bounds)
    }
    private func revoke(_ current: CaptureSession, reason: String) {
        if reason != "requested" { grant = nil }
        current.cancelled = true; current.active = false
        consent.cancel()
        current.timer?.cancel(); current.timer = nil
        current.consumer?.invalidate()
        input.releaseAll(); indicator.hide(); output.setSession(nil)
        var eventReason = reason
        if reason == "local_stop", let owner = current.options.owner {
            do { try GrantStore.forget(owner) } catch { eventReason = "revoke_failed" }
        }
        if !current.stoppedEvent { current.stoppedEvent = true; output.stopped(eventReason) }
    }
    private func cleanup(_ current: CaptureSession) async {
        // startCapture must settle before stopCapture to avoid an overlapping
        // start/stop race in ScreenCaptureKit. stop/EOF revoke immediately and
        // wait for the pending start's catch path to perform stream teardown.
        guard !current.starting, !current.cleanupRunning else { return }
        current.cleanupRunning = true
        // Exit rather than leave a hidden/stuck native stream alive indefinitely.
        let stopWatchdog = DispatchWorkItem { Darwin._exit(0) }
        DispatchQueue.global().asyncAfter(deadline: .now() + 3, execute: stopWatchdog)
        defer { stopWatchdog.cancel() }
        if let stream = current.stream {
            do { try await stream.stopCapture() }
            catch {
                // A failed stop cannot prove ScreenCaptureKit has relinquished
                // capture. Fail closed by exiting this dedicated helper process.
                input.releaseAll()
                quitting = true
                output.finish { DispatchQueue.main.async { NSApplication.shared.terminate(nil) } }
                DispatchQueue.global().asyncAfter(deadline: .now() + 3) { Darwin._exit(0) }
            }
        }
        current.stream = nil; current.consumer = nil
        if session === current { session = nil }
        let completions = current.completion; current.completion.removeAll()
        completions.forEach { $0() }
    }
    private func stop(reason: String) async {
        guard let current = session else { input.releaseAll(); indicator.hide(); return }
        revoke(current, reason: reason)
        if !current.starting && !current.cleanupRunning { await cleanup(current); return }
        await withCheckedContinuation { continuation in current.completion.append { continuation.resume() } }
    }
    private func terminate(reason: String, requestID: String?) async {
        guard !quitting else { return }
        quitting = true
        // Exit watchdog bounds a stuck ScreenCaptureKit call, but releases happen
        // first on the main actor. SIGKILL is intentionally not claimed safe.
        DispatchQueue.global().asyncAfter(deadline: .now() + 3) { Darwin._exit(0) }
        await stop(reason: reason)
        if let requestID { output.reply(id: requestID, value: NSNull()) }
        output.finish { DispatchQueue.main.async { NSApplication.shared.terminate(nil) } }
    }
}
