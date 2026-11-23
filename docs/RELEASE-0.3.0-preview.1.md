# Desktop Link 0.3.0-preview.1 — unpublished local test package

One package name/version/UI, both macOS and Windows helper artifacts, either computer can initiate assistance. No published GitHub release or main push. Original v0.2.0 release is unchanged.

## Install without compiling

1. Get `desktop-link-0.3.0-preview.1-macos-windows.zip` and matching SHA256 from the local implementing Agent's deliverables. This is not uploaded to GitHub. Verify checksum and trusted source before installing.
2. Extract to a permanent directory containing `dsh-desktop-link/package.json`. Preserve macOS helper execute permission (ZIP stores 0755); don't move a directory after DSH links it.
3. Windows x64: verify `.NET 8 Windows Desktop Runtime x64` is installed (`dotnet --list-runtimes` must include Microsoft.WindowsDesktop.App 8.x). No SDK required. If absent, obtain explicit user permission to download/install official Microsoft runtime; plugin never does this silently. Restart DSH after installation/PATH updates. Do not disable Defender/UAC or run DSH elevated.
4. macOS 14+: unchanged universal Intel/Apple Silicon development helper included; not newly notarized. Don't disable Gatekeeper/SIP. If system blocks a verified development component, use supported local system review/approval; do not claim production signing.
5. DSH Plugins → add/install from local directory. It normally needs network to obtain declared npm dependencies; no install/build lifecycle scripts in this plugin. This task did not change/install the local profile.
6. Refresh existing DSH UI (or restart only if DSH says required). The same Remote desktop panel should show macOS/Windows and this machine's capability. Missing native helper/runtime is an explicit error, not an implied support badge.

## First attended use

No sharing permission comes from installation, login, Remote connection or a pin. No capture on install or endpoint enable.

- On the computer accepting help, enable Desktop Link's local endpoint (127.0.0.1:58901) and **manually** allow port 58901 in Remote loopback settings.
- On initiator, select/connect target using existing Remote, then click reuse connection in Desktop Link. No new server or manually entered connection secret.
- Compare and pin complete independent Desktop Link fingerprints on both local computers using a trusted separate channel. Remote and desktop fingerprints are not interchangeable.
- Request view/control. Receiving computer selects display and mode; then its native confirmation requires a local pointer click, showing the fingerprint and scope. A view request cannot be elevated into control. Control must be newly approved.
- Both keep panel open/visible; viewer blur, closing/hiding, connection change or timeout stops. Windows also shows persistent native status; **Ctrl+Alt+F12** or local Stop ends sharing.
- Stop current session, then either side may request reverse assistance over the same current desktop transport. Reverse side must approve anew; no reinstall. If Remote target/connection generation changes, explicitly reconnect/reuse and request again; no silent resume or input replay.

Only do real capture/input after the owner explicitly authorizes the attended test, using non-sensitive windows. Native local approval remains mandatory even after that authorization.

## Compatibility and acceptance

Windows 10 2004+ x64 / Windows 11 x64 target; macOS 14+ Intel/Apple Silicon. Windows ARM64 helper not provided. Windows runtime framework-dependent and external. Existing DSH 0.2.2-rc.3 / Remote 0.6.7 interfaces read and checked; future changes may need an adapter update.

No actual Mac→Mac / Win→Mac / Mac→Win / Win→Win combination accepted yet. Typecheck/compilation/safe tests are separate evidence. See ACCEPTANCE-WINDOWS and MAC-HANDOFF. User approval for live tests was not requested or assumed; all live tiers remain pending.
