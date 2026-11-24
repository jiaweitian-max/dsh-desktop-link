# Acceptance ledger — 0.3.0-preview.2 final, 2026-11-24

## Scope of evidence

DSH installed 0.2.2-rc.3; Remote installed 0.6.7. Local Windows x64 build 26200 / 25H2, existing .NET 8 Desktop 8.0.25, DSH Node 24.21.0. No Windows SDK/.NET SDK/Visual Studio available or installed. Source baseline v0.2.0 c60396a; new local branch windows/attended-0.3.0-preview.1. Existing macOS Swift code preserved byte-for-byte.

| Verification tier | Result |
| --- | --- |
| Baseline source/typecheck | Pass |
| Baseline Node tests | 57/60 pass; 3 fail due POSIX mode and Windows symlink privilege assumptions; recorded before edits |
| Updated source/typecheck | Pass |
| Updated Node simulated/loopback encrypted tests | 10 files, 66 passed / 1 skipped (Windows file symlink privilege unavailable); explicit hardlink and DACL tests pass |
| Windows native helper compilation | Pass; independent C# helper DLL compiled against existing .NET 8 Desktop runtime |
| Windows pure C# protocol/geometry/permission/lease/input-release/lifecycle tests | 57 assertions pass, including actual PointerClickGate policy; compiled without actual Win32/consent/capture classes |
| Windows read-only process smoke | Pass: status, strict status parameters, shutdown, stdin EOF; no start/input/screen read |
| Production JS/package resource verification | Pass |
| Clean install directory with no node_modules | Pass: self-contained Host imports, local private ACL, native status, correct helper root, API-peer authority rejection; no sharing |
| Windows real local consent/screen | **Attempted, not accepted**: first confirmation not visible; timeout denied with zero frames. After explicit ShowWindow fix user saw dialog, but cancellation feedback conflicted with Start success/27 frames/heartbeat stop. Actual clicked button uncertain. No final real-capture retest |
| Windows real keyboard/mouse/UAC/DPI/multi-display | **NOT RUN**; no mouse/keyboard test events sent |
| Current DSH installed-plugin visual/interaction | preview.1 activation applied after dependency/DACL repairs, user confirmed sidebar entry visible. Full theme/flows not accepted. Old preview disabled before final deployment |
| macOS build on this Windows host | **NOT RUN**; preserved verified original Release helper |
| Windows ↔ Mac attended dual-machine | **NOT RUN** |

Four real combinations remain unaccepted:

| Initiator → sharing computer | Status |
| --- | --- |
| Mac → Mac | Pending attended validation (baseline also did not establish this) |
| Windows → Mac | Pending |
| Mac → Windows | Pending |
| Windows → Windows | Pending |

During the uncertain local consent test 27 real JPEG frames were received only transiently in diagnostic memory, counted/validated/discarded and never saved, displayed to the model, or sent to a remote peer. No real keyboard/mouse events were injected; no private keys/tokens/input bodies logged. This is NOT a cancellation pass or a remotely authenticated sharing pass. Generated test identities and synthetic JPEG data are test-only. User later asked for no further manual testing; final tests never start real capture/input or auto-approve native consent.

## Resolved build/security issues

- Git's saved 127.0.0.1:7890 proxy was offline. Used one-command `git -c http.proxy= -c https.proxy=` to clone; no global proxy changes.
- Baseline POSIX chmod tests failed on Windows; implemented current-user-only inherited DACL on Desktop Link private directory, no system/Remote ACL edits. File identity/hardlink rejection retained. Actual file-symlink test is explicitly skipped on Windows without privilege; no Developer Mode/elevation change.
- Unsigned PowerShell build script refused by existing execution policy. Did not bypass policy; supported build uses Node + existing C# compiler.
- Framework EXE activation errored 0x80131700. Changed supported distribution to original helper DLL running on already installed .NET 8 Windows Desktop. Experimental EXEs/configs excluded from package.
- Narrow ACL operation initially attempted Set-Acl and got SeSecurityPrivilege failure; corrected to DACL-only Directory.SetAccessControl without owner/audit/system settings or elevation.
- Input callback concurrency in baseline could overlap async native calls; serialized bounded parent queue with per-session/epoch recheck. Late heartbeat cannot renew expired lease before timer tick. Windows termination requests EOF first rather than treating forced SIGTERM as graceful cleanup.

## Installation and consent findings in follow-up

- Linked preview.1 installation first failed `ERR_MODULE_NOT_FOUND: zod`: profile pnpm add did not put transitive dependencies in the linked package directory. Final preview.2 bundles JS dependencies/licenses and emits an install manifest with no runtime dependencies/scripts. A completely isolated directory import/nativeStatus/authority test passes without node_modules.
- Real activation DACL operation failed at stage 3 while reading inherited DirectorySecurity. Fresh DirectorySecurity plus DACL-only SetAccessControl passes actual activation and regression tests; no policy/elevation changes.
- The first hidden-startup native confirmation timed out at 60 seconds with 0 frames, no grant. Explicit helper-owned ShowWindow/IsWindowVisible fixed observed visibility, confirmed by user.
- The second requested cancellation test returned Start grant and 27 frames at 1280x720, then heartbeat_timeout; zero heartbeats, zero input and zero saved frames. User first said cancelled, later could not remember which button. Root cause cannot be established from these observations. Complete down/up gate, separated labels/default Cancel, one-second activation delay added; 7 gate assertions pass. Do not silently convert this anomaly into a successful attended consent test.
- Old preview.1 bundle was disabled through Plugin Manager while final artifact is prepared. No continuing share/test background process remains.

## Source-level UX self-review

No subagent creation tool/browser control was available; review performed locally on source, not live UI. Neutral headings are Control another computer / Accept remote assistance. Missing helper/runtime is shown; endpoint-enable disabled without native capability; existing connected-device reverse initiation needs no reinstall. Stop remains enabled during busy/native confirmation. Main feedback covers current permission mode, sharing source, native consent, pending request, stale frames, reconnect and connection errors. Uses existing DSH theme variables, locale service and slots; no replacement server/DOM shell/CDN. Native status has a visible stop button/hotkey; actual layout, mixed DPI and theme rendering remain unverified.

## Known limitations / release gate

Original MIT licenses preserved; package unpublished. No signing/notarization/Authenticode added. Windows framework-dependent runtime requirement explicit; no ARM64 helper. GDI lacks hardware encode/cursor overlay and cannot promise performance/protected-content compatibility. UAC/elevated apps, lock/login/security desktops are refused; no resume. Cannot guarantee release after force kill/crash/power loss/OS denial. No global arbitration against other CUA/RPA processes. P2P/LAN/TURN/Relay routing belongs to Remote; not a new video transport. No unattended/audio/clipboard/exec/file-transfer features.

Before production: attended native UI/capture/input/fault/geometry matrix, independent Mac review, double-device results, performance measurements, signing/deployment security review and newer maintained .NET runtime target. .NET 8 is an existing-toolchain preview target; upgrading to a maintained runtime for distribution requires a separately approved prerequisite/build decision.
