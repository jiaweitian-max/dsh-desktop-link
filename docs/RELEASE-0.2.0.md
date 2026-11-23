# Desktop Link 0.2.0 — 测试版

默认复用现有 DSH Remote 连接的 macOS 有人值守远程桌面插件。

## 下载与安装

下载 Release 资产 **desktop-link-0.2.0-macos.zip**（不是 GitHub 自动生成的 Source code ZIP），解压后在 DSH 插件管理中选择 `dsh-desktop-link` 目录安装。已包含 JavaScript 与 Intel/Apple Silicon 双架构组件；不用自行编译。仍需网络安装运行依赖。

两端都安装0.2.0。被控电脑开启本机桌面端点，在 Remote 设置中显式允许58901；控制电脑先通过 Remote 连接它，再点击「复用 Remote 连接」。双方核对独立桌面指纹，并逐次在被控电脑本机确认共享。无需另外部署服务器或输入新连接密钥。

## 已验证

- 60项自动协议/身份/加密/本机转发/模拟桌面策略测试通过。
- macOS arm64/x86_64 编译通过、只读原生组件检查通过。
- 本机DSH Host激活及按钮显示已确认。

## 重要限制

- 这是 **prerelease**，没有完成真实两台电脑的画面和键鼠验收。
- macOS14+被控端；原生组件尚未Developer ID公证。
- JPEG帧流，不含音频、剪贴板、无人值守、登录/锁屏或Windows/Linux被控。
- Remote网络路径可为LAN/P2P/TURN/Relay，但本插件没有独立硬件WebRTC视频引擎。
- 复用层依赖Remote0.6.7的preview接口，未来接口变化可能需要适配；不修改Remote本身，也不复制其凭证。
- 保留ds-harness-remote MIT归属与许可证。

请使用附带SHA256校验文件验证下载。更完整边界见README与docs/ACCEPTANCE.md。
