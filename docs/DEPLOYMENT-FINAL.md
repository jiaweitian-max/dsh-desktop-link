# 本机终稿部署回执 — 2026-11-24

版本 dsh-desktop-link 0.3.0-preview.2 已通过**官方 Plugin Manager**从新永久目录安装并激活，回执 `application: applied`，`warnings: []`。

新目录：`desktop-link-test-0.3.0-preview.2/dsh-desktop-link`（工作区根目录下）；无需手动安装 npm dependencies，安装目录没有 node_modules。

旧 preview.1 已先停用、再经官方工具移除 profile 依赖；旧安装目录/旧发布 ZIP 没有删除或覆盖。Desktop Link 独立身份/信任文件没有删除、读取打印或重建。Remote 安装文件/配置未改。没有启动分享、开启 58901、建立远端连接或注入输入。

本机应用回执证明插件加载与激活，**不证明终稿界面已渲染或真实远控成功**。此前用户确认旧入口可见；终稿无需要求用户测试，通常下一次刷新现有 DSH 页面加载新版客户端。

交付 archive：desktop-link-0.3.0-preview.2-macos-windows.zip
SHA256：c72de79307fc93d09bf16fb5e9348b69eedd7e9162f7b4326f8cbeb211c11e76

最终 ZIP 校验以工具输出为准。源码通过本地分支提交与 Git bundle 交接，不推送 main、不对外发布或覆盖 v0.2.0。
