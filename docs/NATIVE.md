# Native Desktop Link helpers

Windows implementation and identical bounded NDJSON contract: see WINDOWS.md. The unified platform selector chooses `native/bin/win32-x64/desktop-link-helper.dll` through the installed .NET 8 Desktop runtime on Windows, and the original `native/bin/desktop-link-helper` on macOS. Missing platform artifacts/runtime are reported; installation does not launch either helper or share a screen.

The following macOS contract and baseline validation are preserved. Windows does not change Swift sources or the desktop wire protocol.

# macOS Native Desktop Link helper

## Build and launch contract

Requires macOS 14+, a macOS SDK containing ScreenCaptureKit, and Swift 5.9+ (SwiftPM language mode 5). No external package dependencies and no private Apple APIs. Build from the `native` directory:

```sh
swift build -c release
swift build -c release --arch x86_64
swift test
```

On toolchains where `dsymutil` stalls during release-symbol generation, SwiftPM's supported `-debug-info-format none` build/test flag omits debug symbols (does not weaken runtime safety): `swift build -c release -debug-info-format none`, `swift build -c release --arch x86_64 -debug-info-format none`, `swift test -debug-info-format none`.

The executable product is `desktop-link-helper`; the usual native-architecture path is `native/.build/release/desktop-link-helper`. SwiftPM architecture-specific builds live beneath `.build/<architecture>-apple-macosx/release/`. These are separate architecture binaries, not a universal binary. Production distributors should package/sign/notarize a stable helper identity; moving/rebuilding an unsigned development binary can change macOS TCC permission behavior. This package does not grant permissions, change privacy/system configuration, install a launch service, or modify the DSH application's AppKit lifecycle.

The helper is a **standalone AppKit accessory process** with its own `NSApplication.run()` loop. It does not activate or show a menu item on `status`/`sources`. A sharing-confirmation window activates only when `start` is requested. Do not load this executable's entry point into the DSH application process. The parent should keep stdin open for the full session, parse stdout continuously, and close/terminate the process on parent failure.

## NDJSON interface

stdin: UTF-8 JSON lines, maximum **65,536 bytes per line**, envelope `{ "id": "...", "method": "...", "params": {} }`. `id` is a nonempty string of at most 128 UTF-8 bytes. Extra/missing fields, invalid types, unsupported methods, nonfinite/out-of-range numbers, and unknown keys are rejected. Oversized lines are discarded through the next newline; partial lines at EOF are never executed. At most 64 asynchronous request operations are admitted; stdout replies are bounded to 128 queued entries. Invalid envelopes have an empty reply id because no trustworthy id exists. All diagnostics stay off stdout.

Success: `{ "id": "...", "ok": true, "value": ... }`.
Failure: `{ "id": "...", "ok": false, "error": { "code": "...", "message": "..." } }`.
All mutating successful methods return `value:null`. Replies may arrive out of order: match by id, not line order.

| Method | Params | Result / behavior |
| --- | --- | --- |
| `status` | `{}` | `{platform:"darwin",screenRecording:boolean,accessibility:boolean,capturing:boolean}`; permission **preflight only**, never asks for authorization |
| `sources` | `{}` | `[{id,name,width,height}]`; up to 32 active displays through public Quartz + `NSScreen`, dimensions in physical pixels; no ScreenCaptureKit enumeration or screen read |
| `start` | `{displayId,fps?,maxWidth?,control?,peerName?,peerFingerprint?}` | Native local confirmation is mandatory; then distinct Screen Recording and optional Accessibility checks; asynchronous stream start |
| `stop` | `{}` | Immediate lease revocation/input release, then waits for stream teardown |
| `input` | strict event below | Heartbeat renews an active view/control capture lease; keyboard/mouse allowed only with literal boolean `control:true` and unexpired lease |
| `releaseAll` | `{}` | Always available, idempotently attempts release of helper-held keys/buttons |
| `shutdown` | `{}` | Releases/stops, replies, drains stdout, and exits (3-second exit watchdog for stalled stream/stdout) |

`displayId` is the canonical decimal identifier returned by `sources`. `fps`: integer 1–15, default **8**. `maxWidth`: integer 1–1920, default **1280**. Values above bounds are rejected rather than silently clamped. `control` defaults false and must be a JSON boolean. Optional `peerName` and `peerFingerprint` are nonempty single-line strings of at most 128 / 256 UTF-8 bytes. The peer name is labeled **claimed**; the fingerprint is supplied by the parent and must be its explicitly pinned peer identity. The helper itself does not authenticate peers or grant trust.

### Native local approval

Every `start`, even a view-only one, displays a nonmodal `NSAlert` window naming the selected display, requested view/control mode, claimed peer name, and parent-supplied fingerprint. **Only a local click on Start can proceed**; there is no positive default-key shortcut, protocol approve method, automatic trust, or remembered grant. Cancel, closing the window, 60-second timeout, `stop`, stdin EOF, signals, or `shutdown` cancels the request. The main AppKit loop remains responsive while waiting (no blocking `runModal`). The parent should allow approximately 120 seconds for `start`; TCC system permission interactions can have their own delays.

Only after local consent may `start` call `CGRequestScreenCaptureAccess` if needed. Accessibility uses a separate `AXIsProcessTrustedWithOptions` prompt only when `control:true`; view-only starts never request it. If either required permission is denied/not yet effective, start fails closed. macOS may require locally granting permission and restarting the helper before retrying. `status` independently reports both permissions and never triggers a prompt.

When starting/actively sharing, a helper-owned `NSStatusItem` visibly says Desktop Link Sharing or Control and offers **Emergency Stop Sharing**. If no status-item button can be established, capture does not start. The item is removed on every stop/failure. Parent UI must additionally maintain persistent local sharing state as required by the higher-level contract. The menu bar can be auto-hidden by the user's macOS preferences; this package does not alter those preferences or guarantee OS presentation under all desktop modes.

### Capture events

Continuous public `ScreenCaptureKit.SCStream`, selected whole display including cursor, **no audio**. Capture width is bounded by `maxWidth` and **both dimensions are bounded by 1920**, including portrait displays; aspect ratio is retained with physical display dimensions. A monotonic sample throttle enforces output ≤ requested FPS, which is never above 15. The stream queue depth is 3. JPEG compression progressively reduces quality then resolution if needed; a JPEG above **2 MiB decoded bytes is never emitted**. No images are written to disk, logged, persisted, or read outside a locally approved capture. Base64 inflates the NDJSON frame line above 2 MiB; the decoded JPEG limit, not the whole-line length, is the contract.

```json
{"event":"frame","data":{"sequence":1,"width":1280,"height":720,"mime":"image/jpeg","base64":"..."}}
{"event":"stopped","data":{"reason":"heartbeat_timeout"}}
```

A serial nonblocking stdout writer prioritizes bounded replies and stores only the newest waiting frame; slow readers cause frame drops rather than a growing video queue. A frame already partially written must finish before another NDJSON line; queued stale frames are invalidated on stop. Sequences restart at 1 per capture. A real `SCFrameStatus.idle` callback may resend the last bounded JPEG with a fresh sequence, at no more than the requested FPS; this supports static desktops without synthesizing evidence from an independent timer. The transient cached JPEG is cleared on stop and never persisted. If ScreenCaptureKit produces no samples at all, no fresh frame is fabricated. Typical stopped reasons: `requested`, `local_stop`, `heartbeat_timeout`, `stdin_eof`, `stdin_error`, `shutdown`, `signal`, `stdout_closed`, `capture_error`, `permission_revoked`, `display_unavailable`, `start_failed`, `cancelled`.

### Public input and lease

```text
{type:"heartbeat"}
{type:"move",x,y}
{type:"button",button:"left"|"right",down:boolean,x,y}
{type:"scroll",dx,dy,x,y}
{type:"key",code:string,down:boolean}
```

Pointer x/y are finite normalized 0–1 coordinates relative to the selected display. Conversion uses current `CGDisplayBounds` (global Quartz logical coordinates, including negative display origins); Retina capture pixels are **not** multiplied into CGEvent coordinates. Right/bottom endpoints are kept one logical point within display bounds. Scroll deltas are finite and bounded ±10,000; browser positive-down deltas are inverted to public CGEvent pixel-scroll direction. Dragged move events reflect held buttons.

Keyboard input uses a fixed browser `KeyboardEvent.code` → physical ANSI `CGKeyCode` table: letters, digits, punctuation, left/right modifiers, navigation, F1–F16, and numpad. `Insert` maps to the public macOS Help/Insert physical keycode 114; macOS applications may treat it as Help. The transport's allowlist currently exposes only F1–F12 and no numpad; end-to-end usable codes are the intersection of both allowlists. Unknown codes/numeric codes are refused. Layout-dependent text synthesis, arbitrary Unicode typing, arbitrary executable/path/script/shell access, AppleScript, SkyLight and other private APIs are **not supported**. Held modifier flags are derived from helper-held keys, not the user's physical modifiers; duplicate downs/unmatched ups are ignored. IME, non-ANSI physical layouts and OS-reserved key combinations need attended validation.

Every view/control capture starts a **5-second monotonic capture lease**. Only `input {type:"heartbeat"}` refreshes it; ordinary input does not. Heartbeat is accepted for a locally approved active view-only share **without** granting mouse/keyboard input, and refused for stopped, cancelled or expired sessions. The parent must forward current authorized viewer heartbeats, not fabricate an independent perpetual grant. Expiry synchronously revokes input and releases held keys/buttons before asynchronous stream stop; input paths also check the deadline so timer delays cannot reopen the lease. A fresh native `start` with local approval is required to resume.

Every stop, failed/cancelled start, EOF, shutdown, handled SIGTERM/SIGINT/SIGHUP, capture error, and control permission/lease failure attempts to release helper-held keyboard/mouse state. Stream teardown has a 3-second process-exit watchdog; a `stopCapture` error exits the dedicated helper rather than falsely claiming that an unresolved native stream is safe to reuse. No cleanup input is emitted when nothing is held. No implementation can guarantee release delivery after SIGKILL, power loss, a process crash, or macOS refusing CGEvent delivery after revoking Accessibility. Parent-side stop/connection-loss handling remains mandatory.

## Validation and known limits

Automated Swift tests exercise strict envelopes/params, invalid boolean/numeric handling, capture limits, bounded stdin recovery, fixed key allowlist and normalized negative-origin coordinate math **without invoking capture, TCC requests or CGEvent injection**. `swift test` requires XCTest from a full Xcode installation; this machine's Command Line Tools lacks the `XCTest` module, so it cannot run that target. An equivalent dependency-free pure Swift check is supplied for CLT environments:

```sh
# From native/; compiles schema and coordinate math only, never AppKit/capture entrypoints.
swiftc -parse-as-library -target arm64-apple-macosx14.0 Sources/DesktopLinkHelper/Protocol.swift Sources/DesktopLinkHelper/Input.swift scripts/ProtocolCheck.swift -o .build/protocol-check -framework CoreGraphics -framework ApplicationServices
.build/protocol-check
# From workspace root; only status/schema/shutdown/idle EOF/SIGTERM checks.
python3 native/scripts/check_read_only.py native/.build/arm64-apple-macosx/release/desktop-link-helper
```

The observed final builds used Swift 6.3.3 targeting macOS 14.0, `-debug-info-format none`; arm64 and x86_64 compiled successfully. The pure Swift check passed six schema/math groups; the read-only process smoke check passed status schema, strict status params, shutdown, idle EOF and idle SIGTERM. No native start/input/capture/TCC prompt was executed. This does **not** claim that the XCTest target passed. Runtime read-only checks may invoke only `status`/`sources` and `shutdown` on a separately launched helper; do not use `start`/`input` as automated tests.

Actual capture, JPEG rendering of real display content, input delivery, Retina/multi-display/rotation behavior, permission dialogs and revocation, visible NSStatusItem placement, native-consent click UX, real heartbeat timeout during control, and remote end-to-end throughput must be validated by an attended local user. No such screen read/control is authorized by this implementation task. Build and safe-check evidence is recorded by the implementing agent's final report.
