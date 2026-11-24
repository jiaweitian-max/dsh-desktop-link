# Desktop Link Windows 接续终稿 — 0.3.0-preview.2

日期：2026-11-24。交付是**未发布的实现终稿 / 自动验证测试版**，不是四种真实双机组合全部验收成功。用户已要求后续不再参与测试，本轮不再请求用户点击、截图、录屏或控制验证，也不自动批准共享。

## 一、交付与代码范围

- 仓库基线 v0.2.0 / c60396a；本地开发分支 `windows/attended-0.3.0-preview.1`，插件统一名称 dsh-desktop-link / 版本 0.3.0-preview.2。
- Windows 独立 C# helper：公开 GDI BitBlt + system JPEG、SendInput physical scan codes、WinForms 原生逐次确认/可见状态/Ctrl+Alt+F12、5 秒 lease、撤销与松键、PerMonitorV2/虚拟桌面坐标、单会话互斥。
- 平台自动选择；统一角色中立 UI；反向请求必须先停止并重新本机批准；独立 Noise 公钥固定；Remote target/generation 变化停会话，不静默重连/输入重放。
- JS runtime 已打包，不依赖本地安装目录 node_modules；安装包 manifest 无运行依赖/安装脚本，附完整第三方许可。Source checkout 仍通过锁定 pnpm 依赖开发。
- 原 macOS Swift 源码、MIT 声明未改变；universal helper 来自 v0.2.0 Release，archive SHA256 ef67edac329c3003758b7ef6f73632b15d1f866d90546903038994830acab735，helper SHA256 14e4fbcb2d0fd77a7efce113762880b5bd46ebc03eb96c1c8c38de6375662507；ZIP 0755 执行位保留。
- 不推 main、不覆盖 v0.2.0、无新 GitHub Release/对外发布，不改原 Remote 文件/配置、读复制私钥/账号凭证，不使用 exec/终端/文件协议绕过白名单。

## 二、这轮发现并修正的问题

1. **目录安装缺少 zod**：官方插件管理将目录链接到 profile，但未在链接目标下安装 transitive dependencies。preview.1 实际失败。preview.2 将纯 JS 依赖打入 Host/Relay bundle，隔离目录无 node_modules 的运行/接口检查通过。
2. **真实激活 DACL 读取异常**：读取 inherited DirectorySecurity 在实际激活环境 stage 3 InvalidOperationException。改为 fresh DirectorySecurity → current-user-only DACL → Directory.SetAccessControl，不变更 owner/SACL，不开启特权、不降级权限，实际 preview.1 激活与安全回归通过。仅分类 stage/错误码进入日志。
3. **原生确认初次不可见**：GUI 子进程 SW_HIDE 可隐藏第一窗口；60 秒超时拒绝、0 帧。仅对 helper 自有窗口显式 ShowWindow/IsWindowVisible，用户后来确认可见。
4. **取消意图与 Start 回执不一致**：第二次请用户取消时，用户先答已取消，实际 helper 回执为 Start grant，随后收到 27 帧 (1280×720)，5 秒无心跳自动停止；用户之后说不记得点击按钮。**不能判定取消成功，也不能证明特定按钮逻辑故障根因**。已增加 Start 完整 mouse-down/up、拒绝 release-only/drag-in/cancelled press、取消默认焦点、按钮明确分隔和初始 1 秒延迟；纯 policy 7 断言通过。最终版本不再真实采集重测、不自动授权。
5. Windows Node SIGTERM 是强杀，父进程失败采用 EOF 优先，bounded watchdog 才强制终止。异步输入重检 session/epoch/lease，过期 local/viewer heartbeat 不能在 timer tick 前复活控制。

**诚实记录实际画面事件**：上述 27 个 JPEG 仅被手工诊断进程短暂接收、计数/边界验证/丢弃，没有保存、打印、模型查看或发送给远端；没有发送心跳/键鼠事件。它只能证明旧诊断路径曾产生 JPEG 和 heartbeat stop，不构成取消正确性、当前修正版采集或真实远控验收。

## 三、最终验证

| 层级 | 最终结果 |
| --- | --- |
| TypeScript / Client syntax / 包元数据 / MIT 和打包资源 | 通过 |
| Node 核心安全/Noise/loopback/角色切换/权限/生命周期 | **10 文件，66 通过，1 明确跳过** |
| Windows C# native 编译 | 通过（既有编译器 + .NET 8 Desktop runtime，未安装 SDK） |
| 无 Win32 capture/input/UI 的纯 C# tests | **57 断言通过**，含 7 pointer gate cases |
| shipping helper read-only status / strict params / shutdown / stdin EOF | 通过；没有 start/input |
| 无 node_modules 隔离安装 Host bundle + nativeStatus + API peer 权限围栏 | 通过 |
| preview.1 官方 DSH 激活和 sidebar | 修复后应用成功，用户确认入口可见；不是 UI 全流程验收 |
| preview.2 最新安装 | **官方 Plugin Manager application: applied，warnings: []**；不启动共享，不能用安装替代远控成功 |
| Windows 本机真实键鼠 / UAC / 锁屏 / DPI 多屏 | 未验收 |
| macOS 此轮本机构建/录屏/输入 | 未验收（保留原 verified helper） |
| Mac→Mac / Windows→Mac / Mac→Windows / Windows→Windows | **四项均未真实双机验收** |

跳过测试为 Windows 文件 symlink 权限不可用；未开启 Developer Mode/提权。Windows DACL 和硬链接拒绝已实际测试。测试用 synthetic JPEG/模拟 input 不是用户桌面内容。

## 四、安装和系统要求

下载本轮 `desktop-link-0.3.0-preview.2-macos-windows.zip`，核对 SHA256，解压到永久目录，再在 DSH 插件管理从本地目录安装 `dsh-desktop-link`。源码 ZIP 不是即用包。

- **一个包含两平台 helper**，不分控制版/被控版；不需自行编译。
- Windows 10 2004/build19041+ / Windows11 **x64** 目标；不提供 Windows ARM64 helper。已有 .NET **8 Windows Desktop Runtime x64** 才能运行，不是只装 Core Runtime。缺失时明确不可用、不会自动安装；自行授权官方下载通常需联网。
- .NET8 现有环境的生命周期已结束，不作为生产安全认证；正式生产要换受维护 runtime 并独立确认安装/构建前提。本轮不自行安装系统组件或 SDK。
- macOS 14+ Intel/Apple Silicon，原开发 universal helper 未新增签名/公证；不关闭 Gatekeeper/SIP。Windows 未新增 Authenticode。
- JS 依赖/许可证内置，安装包不需要手工 npm 安装或联网获取 npm 运行依赖。DSH 自身插件安装管理仍受它的本机环境影响。
- 本机端点只监听 127.0.0.1:58901；用户仍需在被控端 Remote 手动允许该端口，不另建服务器或输入连接密钥。
- 先前 preview.1 已由官方管理器停用；最新版本仅安装激活、不自动开启端点/共享。原独立身份不应删除或重建。

## 五、限制

UAC/security desktop、锁屏/登录、elevated/protected foreground 应用拒绝，不自动提权/跨桌面/绕保护内容。GDI 无 hardware encoder/cursor overlay，GPU/DRM/独占全屏可能黑屏；8fps/CPU/网络带宽未作生产实测承诺。坐标代码考虑负原点、portrait、混合 DPI，实机行为未全部验收。无法保证 crash/force-kill/power-loss/UIPI 拒绝后的松键真实投递。不做 unattended、audio、clipboard、exec、file transfer。Remote 是 transport adapter 依赖，不是完全免维护依赖。

原生确认仍只由本机用户批准，不因安装、登录、设备 pin 自动授予。无用户参与不能安全地自证真正 local consent 和双机控制，因此这些项如实保留未验收；不伪造“最终全部通过”。

## 六、Mac Agent 复核

附完整 Git source bundle（包含 baseline + 当前分支完整历史），无需发布 GitHub 可转移。按 MAC-HANDOFF 检查原 Swift/native hash、MIT、bundle root/静态 JS 依赖、权限 API、input queue/epoch、反向角色新授权、Remote disconnect/target/generation、无 exec/凭证路径。无需让本用户继续测试；先完成纯自动/源码/安全审查。真实双机项只有具备两端有效本机同意的独立验收条件时才能追加证据，不能绕过原生确认。
