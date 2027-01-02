# Historical notes · 0.3.0-preview.2

For current installation and permissions, see [Mac 被控端指南](MAC-HOST.md). The following describes an older release.

## Baseline and branch

Repository: https://github.com/jiaweitian-max/dsh-desktop-link
Baseline v0.2.0 commit c60396a. Windows branch `windows/attended-0.3.0-preview.1` is LOCAL ONLY; no push or release created. Ask owner to transfer source patch/bundle or explicitly authorize branch publication; do not assume it exists on origin.

Unified plugin name/version: dsh-desktop-link / 0.3.0-preview.2. Wire PROTOCOL_VERSION remains 1. No Swift source changes. Changes: native/windows (original C#), native platform selector, native-client graceful Windows EOF, runtime input serialization/expired-heartbeat rejection, Windows identity DACL, neutral UI/capability reporting, cross-platform packaging, safety tests/docs.

Original universal macOS helper preserved from v0.2.0 download, NOT recreated/faked. Archive SHA256 ef67edac329c3003758b7ef6f73632b15d1f866d90546903038994830acab735. Both helper files SHA256 14e4fbcb2d0fd77a7efce113762880b5bd46ebc03eb96c1c8c38de6375662507. Packaging retains executable ZIP modes 0755; sign/notarization unchanged (development helper).

## Review first (no screen access)

1. Read README, NATIVE, WINDOWS, THIRD_PARTY_NOTICES and ACCEPTANCE-WINDOWS.
2. Verify `git status`, owner changes, base commit; never overwrite working changes. Check MIT notices unchanged.
3. `pnpm install --ignore-scripts --frozen-lockfile`, typecheck/test/build/verify with installed DSH Node 24+. No Remote install file edits. Pure Swift protocol/coordinate tests per NATIVE are safe; never call start/input without explicit approval.
4. Inspect current installed DSH connection.admit/browserPeer and Remote 0.6.7 status/preview.open. Windows implementation verified source with DSH 0.2.2-rc.3 / Remote 0.6.7; future interface changes need adapter, not protocol bypass.
5. Review role switching: reverse request over already established Desktop Link encrypted transport is permitted after stop; opposite native helper must ask fresh approval. Do not switch Remote target automatically. Endpoint listeners remain opt-in 127.0.0.1:58901. Both independent keys must be pinned.
6. Check UI light/dark, Mac native consent/status and no source rendering regression. No browser automation available on Windows implementing session: source-level UX self-review only, not visual pass.

## Final follow-up boundary

Owner explicitly asked not to participate in further testing; complete safe automatic review without asking for screenshots/clicks or bypassing native approval. Do not auto-approve real native consent. Final JS install bundle is self-contained (no manual npm dependency install); source checkout still uses pnpm. Test nativePackageRoot for both bundled dist/main.js and emitted dist/host modules. Inspect fresh Windows DACL replacement, complete native pointer down/up gate, ShowWindow visibility and Cancel-first delayed layout. Local attempt with ambiguous cancellation produced 27 transient frames then lease stop; never count that as consent correctness or real dual-machine acceptance. Read FINAL-REPORT and the updated acceptance ledger.

The following is a future attended dual-machine plan, **not a request to this user to test now**, and requires a separate available local tester and explicit authorization.

## Future attended dual-machine plan — only after explicit authorization

Use harmless empty test windows, no account dialogs, documents, passwords or private data. Do NOT screenshot/save frames or log input/token/key bodies. Record only timestamps, outcome/error codes, OS/DSH/Remote version, chosen display geometry/DPI and throughput aggregates. Public fingerprint comparison is user-only; do not copy private identity/token/config stores.

A. Windows → Mac: Mac enables Desktop Link endpoint, locally allows 58901 in Remote settings. Windows connects Mac using existing Remote then clicks reuse. Compare full independent desktop fingerprints both directions, pin locally. Request view; Mac local native click. Check image then stop. Control is a NEW request/consent; confirm harmless keyboard/pointer events and release on stop.

B. Mac → Windows: after stop, Mac can request Windows on the same already-authenticated Desktop Link connection; Windows receives fresh native confirmation. Alternatively explicitly disconnect/reselect Remote direction and reuse Windows's opt-in endpoint. No reinstall or silent reconnection. Test view then separate control. Confirm Windows status window / Ctrl+Alt+F12 local stop.

C. Role exchange repeatedly: every direction yields a new session ID and fresh receiving-end approval; stale grant/heartbeat/input never works. Request during an active session is denied. Revoke trust stops.

D. Faults: Remote disconnect/target/generation change, Desktop Link disconnect, helper EOF/exit, browser panel hide/unmount, heartbeat loss, stale frames, native cancellation/timeouts. Ensure no silent retry or replay. UAC/lock must stop; unlock must NOT resume. Never disable UAC/Gatekeeper/SIP/Defender.

E. Geometry: each monitor, negative X/Y, 100/125/150/200% DPI, portrait, changed topology. Compare pointer targets with harmless markers; resized JPEG pixels must not be input coordinates. Windows cursor overlay not provided.

Do not mark any combination accepted solely from build, install, mock tests or a single local check. Four matrix rows remain Pending until separate attended evidence is recorded.
