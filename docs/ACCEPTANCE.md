# Desktop Link 0.2.0 acceptance status

## Remote reuse change (2026-11-23)
User selected existing Remote loopback forwarding rather than modifying Remote. Default UI now exposes explicit local endpoint enable/disable (127.0.0.1:58901) and reuse-current-Remote action. It does not copy Remote keys, credentials or account tokens. Bootstrap uses an ephemeral Desktop Link endpoint token held only in memory; no new deployment or saved shared secret is required. Both desktop keys must still be pinned and each capture must be locally approved.

Remote adapter checks public status connected target/generation before and after preview establishment and monitors ongoing target/lifetime; changed connection is not silently replayed. Final automatic tests:9 files/60passed, including21new real loopback HTTP/WS endpoint/Host/Origin/forwarding cases. SourceUI review completed; substantiated cancelled-transition/reconnect/revoke-pin issues addressed. Integration targets Remote0.6.7 preview.open; a future API change can require adapting this narrow layer, not replacing desktop core.

The sidebar entry and refreshed0.2.0 enable-endpoint/reuse-Remote buttons were confirmed visible by the local user. Real cross-machine Remote preview, permitted port, capture and input are not yet attended-verified. Tests use localhost proxy/HTTP/WebSocket and mock native only.

## Verified automatically (2026-11-23)
- Original source locked to Remote v0.6.5 / eef232d2c43b0c9d04998a18db98cbc9e673e488; notices retained; no runtime ds-harness-remote imports.
- TypeScript compile, Client syntax, package resources; production dependency audit reports no known vulnerabilities at time of query (not a security certification).
- Protocol/identity/Noise/real loopback Relay/mock-desktop policy suites, including view/control separation, rejection, identity pin, ciphertext replay, frame splitting and paired channel teardown.
- Native arm64/x86_64 macOS14+ compilation; six pure Swift schema/math groups; read-only status/shutdown/EOF/SIGTERM smoke checks. No start/input/capture or permission requests in tests.
- DSH official plugin manager successfully activated the standalone Host row after fixing contextual service access: direct webServer registration with official Connection.admit(). No raw profile modifications.
- Existing GUI http://127.0.0.1:58843 unauthenticated /desktop-link-v1/status returns401.

## Installation diagnostics resolved
Initial generic Connection.rpc.handle registration failed with `cannot get property webServer without inject` in this installation. The implementation now registers its bounded route through its own explicitly injected webServer and uses official Connection.admit for Host/Origin/authentication/Peer selection. Its browser uses the existing Connection.rpc.call wire shape. Exact Fetch frame route is not used: pixels and grant operations are browserPeer-only.

Historical automated Client probes returned404 because the authenticated advertised graph URL was unavailable. Subsequently the local user confirmed the sidebar entry and refreshed0.2.0 buttons were visible. This confirms local entry rendering, not full visual/interaction acceptance or real Remote desktop operation.

Historical0.1.1 automated Node suites:6files/34tests passed; current0.2.0 suites:9files/60tests passed. XCTest was unavailable in Command Line Tools (`no such module XCTest`); six standalone pure Swift groups and read-only helper smoke checks passed instead. This is not an XCTest pass. The dual-architecture helper was combined with lipo and the arm64 branch safely smoke-tested. The original local implementation was left staged because no Git author was configured; publishing uses the confirmed GitHub account’s noreply identity without changing global Git author settings.

## Manual acceptance required
- Refresh existing DSH page; confirm left sidebar Desktop Link entry, Chinese/English title/icon, no slot crash, light/dark themes and actionable errors.
- Install0.2.0 on both computers. Controlled Host enables58901 endpoint and manually allows58901 in Remote loopback settings. Viewer connects target in existingRemote and reuses it; explicitly compare complete desktop fingerprints both ways. No independentRelay deployment required for this default path.
- View-only request must require native local click; reject/cancel never captures. Control needs separate grant/accessibility permission. No stored unattended grant.
- Capture/stop true desktop content with an attended user. Verify actual first frame, static SCK idle sample behavior, FPS/bandwidth/CPU, Retina, negative-origin second display and portrait sizing.
- Validate click/drag/scroll/key/IME behavior with harmless test applications. Stop/connection loss/heartbeat expiry must release helper-held state.
- Validate native consent remains cancellable during page close, stopped request and permission delays. Keyboard-only positive consent is currently unsupported: explicit click is required.
- Verify stale frame warning (>2s prevents new inputs), >5s stops viewing/control; a functioning control heartbeat must not silently justify stale pixels.
- macOS unsigned development helper TCC identity, stable signing/notarization and public distribution are not accepted yet.
- Production TLS/Relay deployment, public-network interoperability, long-duration security review and rekey remain unverified.

## Current deliberate scope limits
JPEG frames through existing Remote forwarding; LAN/P2P/TURN/Relay selection belongs to Remote. No independent native WebRTC video or hardware video tracks. No audio/clipboard/file transfer/shell/AI input tool. Windows/Linux cannot be controlled by this release. No login/lock/security desktop/unattended support. Other CUA/RPA processes are outside the native helper's lock; do not run them concurrently. E2EE does not protect an already-compromised local browser, OS, plugin or unrestricted local agent.

Both devices must keep the panel open and visible; Host may focus another app, viewer blur stops control. Independent original Remote upgrades do not replace this package, but DSH/OS/dependency updates still need maintenance.
