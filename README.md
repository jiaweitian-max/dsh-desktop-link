# Desktop Link · 独立远程桌面插件

## 0.3.0-preview.5 · 指定设备免确认重连

**一次授权**　按下方 1–3 步连接并核对指纹。被控端在收到请求后点「读取显示器」，选择屏幕，点「允许 8 小时只看」或「允许 8 小时控制」，在本机原生弹窗核对并确认。默认按钮仍只允许一次。仅支持 Remote 原生入站流，每台被控机同时保留一份授权。

**下次直连**　控制端在设备列表点「直连只看」或「直连控制」。已连接桌面通道时，直接点「请求只看」或「请求控制」。在授权范围内，被控端无需再点等待或确认。只看授权拒绝控制请求。按钮出现只代表本机保存过桌面指纹，不代表目标电脑已授权。关闭被控端面板仍可重连，空闲时不采集。控制权限允许操作整个普通用户桌面，所选屏幕限制采集范围，不能隔离键盘输入。

**取消授权**　被控端点「撤销直连并断开」、撤销指纹信任、停止共享、使用原生紧急停止或重启 DSH。授权不落盘，8 小时后自动失效，重连不续期。控制端停止或断网会结束当前共享，授权仍可用于重连。每次连接都要通过 Remote 的数据流授权并重新验证双方桌面身份。预览端口、独立 Relay 和 API Peer 无法使用此授权。

**Mac 被控端**　Windows x64 已带新版 helper。Mac 作控制端可直接使用。此 Windows 打包版保留旧版 Mac 通用二进制，Mac 被控默认逐次确认。如果要在 Mac 上启用 8 小时直连，请先退出 DSH，在解压后的插件目录运行 `sh native/build-macos-direct.sh`（macOS 14+、Swift 5.9+、Python 3）。脚本先运行测试和只读检查，再备份并安装当前架构的 helper。重启 DSH，按系统提示授予录屏、辅助功能权限。Mac 构建和双机操作尚待实机验证。

### 首次连接与单次共享

两台电脑都安装此版 Desktop Link，重启 DSH 后在「远程桌面」标题下核对版本。Windows x64 需要 .NET 8 Windows Desktop Runtime，macOS 14+ 需要录屏权限和控制时的辅助功能权限。请在可信设备之间使用。

1. **接收连接的电脑**打开 DSH Remote 设置，在「第三方插件授权」找到 `dsh-desktop-link`，单独允许 `stream dsh-desktop-link/desktopV1`。回到「远程桌面」，点击「等待 Remote 连接」，保持面板打开。这一步不会采集屏幕。无需开放 58901。
2. **发起连接的电脑**打开「远程桌面」，在目标电脑旁点击「连接桌面」。如果它已经是当前 Remote 工作区，则点「复用 Remote 连接」。无需先切换工作区。面板空闲可见时约每 30 秒刷新一次，也可点「刷新设备」。离线设备不提供连接按钮，只有 Agent 分享权限的设备不会列出。
3. 双方通过另一种可信方式核对各自显示的完整桌面指纹，再分别点「核对后信任」。若指纹有变化，先查清原因。等双方都显示「桌面加密通道已就绪」，选择「请求只看」或「请求控制」。
4. 收到请求的一方点「读取显示器」，选屏幕，点「允许只看」或「允许控制」，再核对本机原生弹窗并亲自确认。如需直连，按上文选择限时授权。控制方点击画面获得键盘焦点，用 Esc 停止。Windows 被控端可按 Ctrl+Alt+F12 紧急停止。
5. 在面板内停止后可以反向申请，反向共享需另行批准。要换一台电脑，先点「断开桌面连接」。后台连接始终绑定你点选的设备，不会跟随工作区跳转。复用前台工作区的连接在切换目标或重连时停止。无直连授权时，数据流中断后双方需重新等待和连接。需长期关闭入口时，在 Remote 设置中撤销该数据流授权。

**故障排查**

- 没出现数据流授权项时，请确认插件已重载、两端版本正确且 Remote 已启用。授权只在接收连接的电脑上设置。普通 RPC 白名单不能替代数据流授权。
- 点击复用失败时，确认两端 Remote 连接仍在，接收端已经点击等待或已允许该设备直连。只授权一个数据流即可。旧版端口方案可手动展开「兼容模式」，按原有规则配置 58901。新版流连接失败不会自行改用端口。
- 有画面却不能控制时，检查双方选的是控制模式，点击画面获取焦点。画面过期时停止输入。锁屏、UAC 和提升权限的应用不支持。无音频和剪贴板。
- 使用 JPEG 和 Remote 分片确认，弱网时可能出现较低帧率。关闭或隐藏观看面板、观看端切换应用、授权撤销、心跳超时都会停止当前共享。单次共享还要求被控端面板保持打开。切勿同时运行其他自动键鼠工具。

**实现与验证**

设备列表由 DSH Remote 0.6.13 的 `devices()` 提供，只允许本机界面读取。每次建立后台连接前重新确认设备在线，再调用 `openPluginStream`。Remote 负责复用已有连接或按需后台连接，无需切换当前会话。若列表为空，请先确认两台电脑均已登录 Remote，目标电脑允许接入，并刷新列表。列表在线只表示 Remote 在线，桌面授权与等待状态仍由对端独立控制。

插件通过 `dsHarnessRemoteClient.status()` 读取前台连接，通过 `openPluginStream` 和 `dsHarnessRemote.registerPluginStream` 建立受 Remote 授权约束的双向流。只使用当前选定设备，保留 Desktop Link 的独立双通道 Noise 握手、指纹信任与原生授权。不开新端口、不读取 Remote 凭证、不更改 Remote 授权。兼容模式仍使用 `preview.open`。桌面端通过 DSH 本身的验证器复核 Electron 专用会话，拒绝仅有 API 身份的授权和输入请求。Windows 改为用 .NET 读取私有目录 ACL，并验证只有当前用户拥有完整权限。

在源码仓库使用 Node 24 执行 `node scripts/test-remote-stream.mjs <Remote安装目录> [DesktopLink安装目录]`。该测试只在独立进程中加载本机 0.6.13 的数据流模块，使用临时身份、模拟的 Cordis 注册环境、网络和桌面，覆盖授权拒绝、双向会话、分片传输、输入顺序与断线回收。它不代表真实双机采集或输入验收。真实验收时先只看，再在空白文本窗口中测试移动、单击、滚轮及按键，最后测试主动停止和切换目标。

---

## 历史版本记录（以下旧操作步骤只适用于兼容模式）

基于 ds-harness-remote **v0.6.5 / eef232d2c43b0c9d04998a18db98cbc9e673e488** 的 MIT 加密封装派生，桌面业务、协调服务和身份存储独立实现。不依赖已安装 Remote 的内部接口，不读取它的设备私钥或凭证，不修改其安装文件。

## Windows 接续终稿：0.3.0-preview.2（未发布）

同一个插件、同一个安装目录，macOS / Windows 双方都可以「控制其他电脑」或「接受远程协助」，角色由会话决定。Windows 后端使用独立 C# / .NET 8 Windows Desktop helper，公开 GDI BitBlt 采集与 SendInput 输入；没有把 Windows 代码并入 Swift。

- Windows 最低目标：Windows 10 2004 / build 19041+，x64；Windows 11 x64。Windows ARM64 原生 helper 尚未提供。Windows 10 已结束一般支持，建议受安全更新支持的 Windows 11。
- macOS 14+ Intel / Apple Silicon；原 Swift 源码不变，统一测试包保留 v0.2.0 Release 的已校验 universal helper。
- Windows 运行前需要 **.NET 8 Windows Desktop x64 Runtime**（不是只有 .NET Core Runtime，也不需要 SDK）。当前机器已有 8.0.25；没有安装任何系统组件。若目标缺少运行时，用户须先明确选择安装官方微软运行时，通常需联网下载；插件不会自动安装或提权。
- 测试包包含编译后的 JS、Windows helper DLL、macOS universal helper；无需用户自行编译。JS 运行依赖与许可证已内置，下载包不需要用户手动 npm 安装，也不需要联网下载 npm 依赖；Windows 系统 .NET 运行时仍须用户已有或自行授权安装。
- Windows 每次共享弹出显示指纹 / 显示器 / 权限的本机确认，需鼠标点击。共享有常驻置顶状态窗及 **Ctrl+Alt+F12** 紧急停止；热键不可注册则拒绝共享。
- 一次共享一个会话。停止后，另一方可在现有桌面加密连接中发起反向请求，无需重装；反向共享必须重新本机批准。切换 Remote 目标 / 代次必须先停止并显式重新连接。
- 不支持 UAC / 安全桌面、锁屏 / 登录、提升权限的目标应用；不绕过受保护内容。DPI / 多屏使用 PerMonitorV2 与物理虚拟桌面坐标，不使用 JPEG 像素映射输入。GDI 采集无鼠标光标叠加，不能保证 GPU / DRM / 独占全屏内容；JPEG 帧率和带宽尚未实测。

**终稿证据：66 项 Node 测试通过 / 1 明确跳过，57 项纯 C# 安全断言通过，编译与只读 helper 验证、无 node_modules 的隔离安装测试通过。四种组合均未真实双机验收。** 先前有人值守取消测试出现反馈与协议回执不一致：本机 helper 曾接受原生 Start，接收 27 帧后 5 秒租约自动停止；没有键鼠事件、没有保存或回显帧。用户不记得实际点击按钮，因此不能认定取消正确或判定确切根因。已增强完整按下/松开、取消默认焦点、按钮分隔与初始延迟；最终真实采集暂停，不自动批准或要求用户继续测试。详见 docs/FINAL-REPORT.md、docs/WINDOWS.md、docs/MAC-HANDOFF.md、docs/ACCEPTANCE-WINDOWS.md。

开发命令（使用配套 Node 24+）：

```sh
pnpm install --ignore-scripts --frozen-lockfile
pnpm run check
pnpm run test
pnpm run build:windows
pnpm run test:windows
node scripts/smoke-windows.mjs # 仅 status、schema、shutdown、EOF
pnpm run build
pnpm run verify
node scripts/verify-isolated.mjs # 无依赖目录的安装与权限接口检查；不共享
```

Windows 构建复用已有 Framework C# 编译器与已安装 .NET 8 runtime 的程序集，不安装 SDK，不绕过 PowerShell 执行策略。macOS 使用原 build:native 路径。源码开发分支为 `windows/attended-0.3.0-preview.1`；没有推送、覆盖 Release 或发布。

以下内容记录 v0.2.0 基线；其中「仅 macOS 被控」范围已由上面的未发布 Windows 测试版扩展，v0.2.0 下载仍保持原样。

## 当前范围（v0.2.0 基线）

- DSH 左侧「远程桌面」面板；双方设备发现、指纹核对和显式本地信任。
- **默认复用已连接的 DSH Remote**：通过其已授权的本机端口转发，无需另外部署服务器或填写新账号密钥。桌面内容额外使用独立 Noise IK 身份与 control/media 加密会话。
- macOS 14+ 被控端：ScreenCaptureKit 持续整屏采集，JPEG 帧流默认 8fps / 最大宽1280；公开 CGEvent 鼠标、滚轮与固定键盘事件。
- 每次共享先由本机原生确认；观看/控制分别授权，不因登录或信任自动开放。
- 本机停止菜单、单会话控制权、5秒心跳超时、断线停止及松键，不重放输入。
- 安装不自动连接服务，不申请录屏权限，不启动共享。

**这是有人值守 MVP，不是成熟远控产品。**网络路径复用 Remote 的 LAN/P2P/TURN/Relay，但并非新增独立原生 WebRTC 视频引擎。尚未提供硬件视频编码、音频、剪贴板、无人值守、锁屏/登录/UAC、安全桌面或 Windows/Linux 采集控制后端。JPEG 初版可能有明显带宽和CPU开销，不能承诺8fps实测值。控制端原则上可为其他 DSH 平台，但本轮需要跨机验收。

## 下载测试版（推荐）

打开 [GitHub Releases](https://github.com/jiaweitian-max/dsh-desktop-link/releases)，下载 **desktop-link-0.2.0-macos.zip**，解压得到 `dsh-desktop-link` 目录。在 DSH「插件管理 → 从本地目录安装」选择该目录。安装包包含已编译 JavaScript 和 macOS Intel / Apple Silicon 双架构 helper，**不用自己编译**；安装时仍需要网络下载所声明的运行依赖。

不要使用 GitHub 默认的「Source code.zip」作为即用安装包：源码不包含构建产物。不要移动已被 DSH 链接的安装目录。两台电脑都安装同一测试版，并按下文允许被控端58901、核对指纹。

**当前发布是 prerelease / 测试版**，尚未完成真实双机远控验收，原生组件未公证。如果 macOS 阻止组件启动，不要关闭 Gatekeeper 或全局安全保护；先核对来源/校验和，再按系统支持的本机授权流程处理。

## 构建

需要 Node.js >=24.9；macOS 本机编译需 Swift / Xcode Command Line Tools。交付安装包包含 arm64/x86_64 双架构开发版 helper；它尚未公证。项目不含安装时自动执行的脚本。

```sh
pnpm install --ignore-scripts
pnpm run check
pnpm run test
pnpm run build:native
pnpm run build
pnpm run verify
```

使用 DSH bundled Node 时，请用其配套 Node 可执行文件运行 pnpm 脚本；测试依赖 Rollup 采用 WASM 以避免 macOS library-validation 限制，不改变系统签名或权限。开发版本helper未公证；macOS权限识别/授权体验需要在真正安装机器上验收。正式生产发布前需要稳定签名身份、公证与arm64/x64产物；当前 GitHub prerelease 仅供有人值守测试。

## 推荐：复用现有 Remote

1. 被控电脑在 Desktop Link 点击「开启本机桌面端点」，仅绑定 `127.0.0.1:58901`，不监听局域网或公网。不自动采集屏幕。
2. **在被控电脑的 Remote 设置中将 `58901` 加入 `loopback.ports` 并保存**。这是显式授权端口；插件不自动修改原 Remote 设置。
3. 控制电脑照常使用 Remote 连接被控电脑；在 Desktop Link 点击「复用 Remote 连接」。不用另建服务器，不复制 Remote 私钥或登录凭证。
4. 通过现有加密 Remote 转发取得临时桌面端点密钥；该密钥只存在内存、不保存到credentials/config。桌面身份仍须双方核对并信任，每次共享仍须本机原生批准。
5. Remote 断开、切换目标或恢复到新连接代次时停止桌面会话，不自动重放操作。重新点击复用连接并授权。

Remote 适配仅使用当前0.6.7可读的 `status()` 与 `handleControl('preview.open')` 本机控制接口，不访问其 `.connected` 私有对象，不修改上游安装文件。因此桌面核心保持独立；**这种默认模式需要 Remote 提供相同的端口转发接口，未来接口变动时只需适配这一层，不能宣称完全不受 Remote 升级影响。**

两端桌面指纹独立于 Remote 指纹，不能混用。启用本机端点意味着本机可信进程和已被允许转发该端口的Remote连接能读取临时握手材料，但不能跳过独立Noise公钥固定或本机录屏/控制确认。不含通用exec或文件接口。

## 可选：独立服务部署

保留原自部署 WSS Relay 代码供开发/独立模式使用，默认界面不再要求。原 Remote 服务不接受独立桌面协议；不要把其账号或token填入独立Relay。独立模式通过Host API configure/connect配置自己的服务，密钥仅进Desktop Link credentials。

```sh
# 生成至少32字符的随机密钥；不要写入仓库/日志/URL。
export DESKTOP_LINK_TOKEN="<随机生成的独立密钥>"
export DESKTOP_LINK_HOST=127.0.0.1
export DESKTOP_LINK_PORT=58900
node dist/server.js
```

启动命令是用户部署步骤，插件不会自动开启公共服务。跨设备使用TLS反向代理，映射 `/desktop-link/v1` WebSocket，外部URL例如 `wss://desktop.example.com/desktop-link/v1`；HTTP `/health` 只返回健康状态。`ws://127.0.0.1`仅适合同机自动测试，不可用于两台电脑互连。服务端不会解密或记录桌面业务消息；有界设备/连接/流量配额。共享token不等于带外设备身份核验，须在双方本地核对完整指纹。

建议反向代理限流、短请求/升级超时、限制来源网络，并保持TLS证书验证。初版没有账户系统、持久化在线设备目录或token轮换管理；轮换token需重启服务并重新配置客户端。生产安全审计、长连接rekey仍未完成。

## 安装与使用

通过 DSH「插件管理 → 从本地目录安装」选择本项目构建目录，或由官方插件管理工具安装。两端安装同一协议版本。不要修改 profile 文件或覆盖原 Remote。安装后刷新已有DSH页面（如提示重启则先重启），左侧出现「远程桌面」。

1. 按上面的「复用现有 Remote」步骤开启被控端58901，并在控制端复用当前目标连接。双向协助时交换Host/Client角色，两台电脑分别允许自己的端口。
2. 查看本机指纹，通过可信的另一通信方式与对方核对完整指纹；两端分别点击信任。
3. 控制端请求只看或控制；被控端选择显示器，再点击允许。
4. 被控电脑**原生弹窗**显示远端名称、完整指纹、显示器和权限范围。本机用户必须确认；如缺系统权限，按系统提示授权后重新发起。
5. 控制端点击画面获得键盘焦点。Esc、切换应用、关闭面板或任意端停止会结束会话。初版要求双方保持该面板打开且页面可见；被控端允许切换到其他应用，控制端切换应用会停止。隐藏/关闭面板会停止，这不是后台无人值守。
6. 可随时点击「停止共享 / 观看」，或在macOS状态栏停止共享。撤销信任立即断开该设备。

为避免与AI电脑操作争抢，请共享时停止任何其他CUA/RPA工具。当前DSH computerUse只是provider名称登记，并不提供跨进程桌面锁，本插件不能保证阻止所有第三方输入；此限制需由部署者知晓。

## 验证与安全边界

自动测试使用模拟桌面，不采集用户屏幕、不注入真实键鼠。构建/测试通过不等于两台真实电脑完整验收。验收清单见 docs/ACCEPTANCE.md（交付时记录）。只有安装元数据、语法和接口检查不能证明实际画面、权限或主题呈现。原生确认目前要求鼠标点击，不支持仅键盘正向批准。收到新帧超过2秒会停止发送新输入，超过5秒或frame RPC失败会结束观看，防止盲控。

桌面帧仅存最近一帧于内存，不写会话历史、模型附件或磁盘。Agent只提供 sanitized status和紧急stop工具，不提供信任、共享批准或输入工具。授权相关RPC拒绝非当前browserPeer；最终本机原生确认不能由API Peer跳过。DSH与所有本机插件/进程仍属于可信主机边界；主机被入侵或其他进程读取内存不在E2EE保护范围。

原 Remote 插件升级或卸载不替换本包；卸载会让默认连接复用模式不可用，接口变化可能需要适配。DSH/操作系统/依赖安全更新仍需独立维护。本机安装采用工作区目录链接，请不要移动或删除该项目目录；安装包可用于另一台机器的独立安装。上游参考目录不进入安装包，来源和许可证见 THIRD_PARTY_NOTICES.md。
