# Third-party notices

## ds-harness-remote fixed-source derivation

Upstream: https://github.com/liguobao/ds-harness-remote
Tag: v0.6.5
Commit: eef232d2c43b0c9d04998a18db98cbc9e673e488
Retrieved: 2026-11-23

`src/vendor/remote-crypto/index.ts` and `noise.ts` derive from `packages/crypto/src/index.ts` and `noise.ts`. Changes: narrower retained API, strict canonical base64url decoding, full SHA-256 identity fingerprint, Desktop Link domain separation and per-channel prologue, no optional accelerator. No original Remote runtime dependency, no original account/credential/terminal/session code. Connection and Relay orchestration are independently implemented for a smaller desktop-only protocol, following reviewed upstream connection boundaries; they are not wire-compatible with the original Remote Server.

MIT License

Copyright (c) 2026 DSH Remote contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

## Runtime dependencies

Pinned versions and their transitive dependencies are recorded in pnpm-lock.yaml. Dependencies include @lukeburns/clatterjs (MIT), @noble/ciphers, @noble/curves, @noble/hashes, ws and zod (MIT). Preview.2 JS bundles runtime dependencies for offline linked-directory installation, retaining legal comments and full dependency license texts at dist/licenses/RUNTIME-NOTICES.md; inspect licenses before public publication. No third-party native accelerators are included. Node.js, Swift and macOS frameworks are platform prerequisites rather than bundled Remote code. The Windows helper is original MIT implementation using public Win32 APIs and system .NET 8 Windows Desktop runtime; no NuGet libraries, Windows SDK redistributables, .NET runtime binaries, or Remote binaries/credentials are bundled. Windows runtime must be installed separately if absent. The unified preview retains the unchanged macOS universal helper from the v0.2.0 release, whose archive SHA-256 is ef67edac329c3003758b7ef6f73632b15d1f866d90546903038994830acab735 and helper SHA-256 is 14e4fbcb2d0fd77a7efce113762880b5bd46ebc03eb96c1c8c38de6375662507. This package is independent community code, not an official DeepSeek feature.
