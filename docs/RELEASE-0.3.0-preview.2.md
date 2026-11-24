# 0.3.0-preview.2 — Windows 接续终稿，未发布

本轮修复目录安装缺依赖、实际 DACL 激活异常、原生确认首窗不可见，以及原生 Start 防误触和按钮辨识。包含统一 macOS/Windows helper、自包含 JS runtime 和所有运行依赖许可。原 v0.2.0 / preview.1 归档不覆盖。

## 即用包

`desktop-link-0.3.0-preview.2-macos-windows.zip` → 校验 SHA256 → 解压到永久目录 → DSH 插件管理从本地目录安装 `dsh-desktop-link`。无需编译、无需手动 npm 安装；JS npm 依赖无需联网。Windows 缺 .NET8 Windows Desktop x64 Runtime 时必须自行明确批准官方下载/安装，插件不会代装或提权。没有 .NET SDK/Windows SDK 需求。macOS 原 universal helper 执行位保留，仍未公证。

本轮没有对外发布。已经安装旧 preview.1 的本机由官方 Plugin Manager 停用旧版本后更新，保留桌面 identity/trust，不删除密钥。安装和激活不等于远控通过，不开启端点/共享。

## 不变安全流程

一套插件，双向角色由会话决定。接受协助端本机启用 127.0.0.1:58901，Remote 手动允许端口；另一端用现有 authenticated Remote 再 reuse。双方固定独立 Noise desktop key。每次 receiving-end 本机明确批准，view 不能提升 control；交换角色须停止、新请求、新 session、新原生授权。Remote 变化则停、不恢复输入。Agent 不自动批准。

用户已要求不再参与测试，终稿不再请求手工点击/截图/录屏。自动验证使用模拟后端或 read-only status，绝不调用真实 start/input 或 auto-consent。

## 验证和重要限制

66 Node tests passed / 1 Windows symlink test explicitly skipped; 57 pure C# assertions; Windows compile/read-only smoke/isolated no-node_modules installation pass。四种真实双机组合全部仍未验收。

本机旧 consent attempt 实际产生 27 transient JPEG frames then heartbeat stop，用户取消反馈与 grant 回执冲突且记不清按钮，未作为 cancellation pass。没有保存/展示帧，没有输入注入。修正版防误触只做纯 policy 验证，真实录屏/键鼠维持暂停。详见 FINAL-REPORT 与 ACCEPTANCE-WINDOWS。

Windows build19041+ x64 / macOS14+ arm64+x64 目标；Windows ARM64 不支持。Windows .NET8 需外部 runtime（结束生命周期，不适用于生产安全认证）；生产升级需独立批准构建前提。UAC/lock/login/elevation/protected content 不支持；无无人值守/音频/剪贴板/隐藏共享。DPI/multimonitor code math 支持不代替实机验收。没有修改系统安全设置、Remote 安装文件或上传 release。
