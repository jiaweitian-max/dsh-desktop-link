# Desktop Link · 独立远程桌面插件

基于 ds-harness-remote **v0.6.5 / eef232d2c43b0c9d04998a18db98cbc9e673e488** 的 MIT 加密封装派生，桌面业务、协调服务和身份存储独立实现。不依赖已安装 Remote 的内部接口，不读取它的设备私钥或凭证，不修改其安装文件。

## 当前范围

- DSH 左侧「远程桌面」面板；双方设备发现、指纹核对和显式本地信任。
- **默认复用已连接的 DSH Remote**：通过其已授权的本机端口转发，无需另外部署服务器或填写新账号密钥。桌面内容额外使用独立 Noise IK 身份与 control/media 加密会话。
- macOS 14+ 被控端：ScreenCaptureKit 持续整屏采集，JPEG 帧流默认 8fps / 最大宽1280；公开 CGEvent 鼠标、滚轮与固定键盘事件。
- 每次共享先由本机原生确认；观看/控制分别授权，不因登录或信任自动开放。
- 本机停止菜单、单会话控制权、5秒心跳超时、断线停止及松键，不重放输入。
- 安装不自动连接服务，不申请录屏权限，不启动共享。

**这是有人值守 MVP，不是成熟远控产品。**网络路径复用 Remote 的 LAN/P2P/TURN/Relay，但并非新增独立原生 WebRTC 视频引擎。尚未提供硬件视频编码、音频、剪贴板、无人值守、锁屏/登录/UAC、安全桌面或 Windows/Linux 采集控制后端。JPEG 初版可能有明显带宽和CPU开销，不能承诺8fps实测值。控制端原则上可为其他 DSH 平台，但本轮需要跨机验收。

## 下载测试版（推荐）

打开 [GitHub Releases](https://github.com/jerrytian98-max/dsh-desktop-link/releases)，下载 **desktop-link-0.2.0-macos.zip**，解压得到 `dsh-desktop-link` 目录。在 DSH「插件管理 → 从本地目录安装」选择该目录。安装包包含已编译 JavaScript 和 macOS Intel / Apple Silicon 双架构 helper，**不用自己编译**；安装时仍需要网络下载所声明的运行依赖。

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
