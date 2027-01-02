import AppKit
import Carbon

// The OS dispatches this one shortcut to the application event loop. There is
// no keyboard monitor or Input Monitoring permission requirement.
@MainActor
final class EmergencyKey {
    private var key: EventHotKeyRef?
    private var handler: EventHandlerRef?
    private let action: () -> Void
    init(action: @escaping () -> Void) { self.action = action }

    func register() -> Bool {
        unregister()
        let target = GetApplicationEventTarget()
        var type = EventTypeSpec(eventClass: OSType(kEventClassKeyboard), eventKind: UInt32(kEventHotKeyPressed))
        let installed = InstallEventHandler(target, { _, _, context in
            guard let context else { return OSStatus(eventNotHandledErr) }
            let shortcut = Unmanaged<EmergencyKey>.fromOpaque(context).takeUnretainedValue()
            DispatchQueue.main.async { shortcut.action() }
            return noErr
        }, 1, &type, Unmanaged.passUnretained(self).toOpaque(), &handler)
        guard installed == noErr else { return false }
        let id = EventHotKeyID(signature: 0x44534C4B, id: 1)
        let result = RegisterEventHotKey(UInt32(kVK_F12), UInt32(controlKey | optionKey), id, target, 0, &key)
        if result != noErr { unregister(); return false }
        return true
    }

    func unregister() {
        if let key { UnregisterEventHotKey(key); self.key = nil }
        if let handler { RemoveEventHandler(handler); self.handler = nil }
    }
}
