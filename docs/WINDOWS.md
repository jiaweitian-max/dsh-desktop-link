# Windows native backend — 0.3.0-preview.2

## Supported target and runtime

Target: Windows 10 2004/build 19041+ or Windows 11, **x64**, ordinary interactive user. Windows ARM64/x86 helper not provided. The APIs require a normal unlocked interactive desktop; OS-version support is not a real-machine acceptance claim. Prefer an OS under security support.

Runtime: .NET **8 Windows Desktop Runtime x64**; SDK not required by end users. This machine has 8.0.25. Missing runtime is an explicit capability error and never triggers automatic installation. Install the official Microsoft runtime only with local user approval; it normally needs an Internet download. DSH Node >=24.9 is needed. The preview.2 download bundles JS runtime dependencies and their license texts; no manual npm installation or network npm dependency fetch is needed by end users (developer checkouts still use pnpm). The current unified ZIP is framework-dependent, not a self-contained runtime distribution.

## Technology choice

Existing machine has Framework C# compiler and .NET 8 Desktop runtime but no .NET SDK, Windows SDK, VS or C++ compiler. Build compiles original C# 5 source against the **existing .NET 8 managed runtime assemblies**, no SDK installation. WinForms provides owned nonmodal native consent and visible status. Explicit ShowWindow/IsWindowVisible is used only on helper-owned windows so a GUI parent's SW_HIDE startup flag cannot silently hide initial consent; no desktop thread attachment or synthesized activation input. Public GDI `GetDC`/`BitBlt` copies the chosen display and system JPEG codec encodes it. Public `SendInput` uses a fixed physical scan-code map (83 KeyboardEvent.code entries matching transport); no text synthesis, shell, exec, UIAccess, private APIs or elevation.

A Framework EXE experiment compiled but process activation returned `0x80131700` here. It is NOT the shipped backend. .NET 8 DLL through the installed dotnet host compiles and passes read-only process smoke; obsolete EXE/config/build experiment files are excluded from packaging.

GDI was chosen for this existing toolchain, not performance equivalence to ScreenCaptureKit/DXGI. Limitations: no hardware encode, no separate cursor overlay, GPU/DRM/protected/fullscreen content can be black or unavailable; no fallback bypasses protected content. Future Desktop Duplication or Windows Graphics Capture would require a separate implementation/review.

## Contract and limits

Same NativeBackend and wire protocol as macOS. Native stdin envelope exactly `{id,method,params}`; UTF-8 NDJSON <=65,536 bytes; depth <=16; duplicate keys, invalid UTF-8/booleans/numbers, unknown fields, numeric keys, partial EOF are rejected. Oversize line discarded through newline. At most 64 dispatched requests; at most 128 queued replies; one latest waiting JPEG frame, plus one writing line. Replies prioritized without interleaving partial NDJSON. Slow stdout never blocks UI revoke or adds an unbounded video queue. Stop invalidates the pending frame epoch; an already writing line may finish but parent ignores revoked sessions.

Methods: status/sources/start/stop/input/releaseAll/shutdown. `status` is preflight only; `sources` reads display metadata only. `start` chooses canonical display ID; fps 1–15 (default 8), maxWidth 1–1920 (default 1280), both image dimensions <=1920, decoded JPEG <=2 MiB. Only one worker capture at a time (less than existing queue depth 3); sequential frames and monotonic throttle. JPEG >2 MiB is retried at lower quality then refused, never emitted.

Normalization: monitor and virtual-screen bounds come from a PerMonitorV2 process in physical desktop pixels. `x/y` maps within selected monitor to `origin + normalized*(extent-1)`, then to SendInput 0..65535 across physical virtual desktop with `MOUSEEVENTF_VIRTUALDESK|ABSOLUTE`. JPEG resize pixels are never used as input coordinates. Negative origins, portrait and unequal DPI are supported by the math; actual mixed-DPI/rotation behavior remains attended-unverified. Geometry changes revoke and require new approval.

## Local consent, roles, lease

Every start (including view-only) has a native nonmodal consent displaying claimed peer, full pinned fingerprint supplied by trusted parent, selected display and permission scope. No positive Enter/Space/default shortcut; explicit mouse down AND up inside Start are required. Release-only, drag-in and cancelled presses are rejected. Cancel has default focus; Start is initially disabled for one second and physically separated. These controls reduce accidental authorization, but do not prove human intent against trusted local OS processes. Close/cancel/60-second timeout/stop/EOF/shutdown denies. No protocol approve, persisted grant or unattended switch. Peer identity authentication remains parent Noise/public-key pin responsibility.

Sharing creates a persistent visible topmost status window and registers **Ctrl+Alt+F12** local emergency stop; window close/minimize stops. Registration failure refuses capture. The helper excludes its own status window from capture where supported and refuses remote pointer interaction with its local UI. Other OS accessibility/physical-input processes are trusted local boundary; impossible to prove a click was human against a compromised local machine.

View-only heartbeats can renew capture but never authorize input. Control lease is 5 seconds monotonic, only current viewer heartbeat (forwarded by parent) renews, normal input cannot. Runtime binds inputs to peer public key, desktop session and connection lifetime, serializes a bounded 32-event native queue, rechecks epoch/lease at dequeue. Late heartbeats cannot revive expired local/remote leases. Changing role requires stop, new request, new session ID and fresh consent. A named local-interactive-session mutex prevents another helper from hosting concurrently; runtime already permits only one hosting/viewing session.

Stop/EOF/stdin error/shutdown/stdout failure/local stop/lease timeout/desktop failure first revoke, clear pending frames, cancel consent and attempt release of only helper-held keys/buttons. Duplicate downs/unmatched ups ignored; partial SendInput downs reserved for cleanup. Windows Node SIGTERM is forced termination, so parent uses stdin EOF first and only forces after bounded watchdog. Cannot guarantee delivered releases after process crash, force kill, power failure, UAC switch or OS refusal. No pretend success for delivery blocked by UIPI.

## OS protection boundaries

No automatic elevation and elevated helper invocation is refused. WTS active-session + OpenInputDesktop name `Default` gate capture/control. UAC/Winlogon/lock/disconnected/security desktop stops; no seamless resume. Foreground elevated/protected process refuses control; SendInput UIPI remains enforced. Hotkey may conflict with another application, causing fail closed. Third-party RPA/CUA input is not globally locked; stop it before testing.

Windows private identity directory gets **current-user-only inherited DACL** before key creation; no POSIX chmod illusion. Only Desktop Link's directory is modified, not Remote/profile/system ACLs. Directory identity cached per process; trust local same-user processes. lstat/file identity/hardlink checks protect stores, malformed pairs never regenerate silently. PowerShell constructs a fresh current-user-only DirectorySecurity DACL and applies Directory.SetAccessControl, no execution-policy bypass or privilege enablement. Reading inherited ACLs before replacement failed in real plugin activation (stage 3 InvalidOperationException); building a fresh DACL corrected it. Only classified stage/error codes reach diagnostics, never raw directory/key/token text. No private keys/tokens/input bodies/frames are logged.

## Build and safe test

```
node scripts/build-windows.mjs --test
node scripts/smoke-windows.mjs
pnpm run check
pnpm run test
pnpm run build
pnpm run verify
```

Pure C# tests compile WITHOUT WindowsDesktop/LocalUI/Main: fakes only, no Win32 capture/input/approval. Read-only smoke is strictly status/invalid status/shutdown/EOF. Actual start/input/screen permission tests need prior explicit user permission and local consent on a harmless test window. Build or mock passes do not establish any real remote-control combination.
