# Glass 主干本地验收

2026-11-19。功能与测试源码提交为 `54de5ef`，以 `classic-ui@5dea707` 及该工作树的协作、市场和游戏内图标实现为基础。整合目标与版本矩阵见[主干整合清单](Unbox主干整合清单.md)。后续日常开发从本地 `main` 开分支。

## 本地包

`outputs/glass-integration-2026-11-19/` 含 macOS ARM64 的 `Unbox Client.app`、ZIP 和校验清单。从独立干净检出执行 `npm ci`、前端构建、资源核对及 Tauri debug 打包，使用内嵌前端与 macOS 本地 ad-hoc 签名。ZIP 解压后的应用也通过了 `codesign --verify --deep --strict`。构建沿用 0.2.27、`dev.unbox.client` 和原更新器。手动打开时使用正式 Unbox 的本机账号存储与 Profile 目录；验收使用隔离的测试 Profile。没有发布更新或变更生产服务。

## 验收结果

| 范围 | 本轮结果 |
| --- | --- |
| 桌面与服务 | 全套 Node 测试 123 项通过。包含 Chromium / WebKit、共享成员管理、真实拖动操作与模拟接收、聊天与来源确认、市场搜索、安装、已安装列表、更新入口、设置和旧 Profile |
| 原生与资源 | Rust 119 项通过，7 项环境相关测试按原配置忽略。图标源检查 5 项、跨版本源码检查 6 项通过。干净检出包含所需资源，最终应用内嵌资源与检出逐文件一致 |
| 游戏内图标 | 65 个模块 ID 使用 61 个符号，9 个 Beta 客户端中的矢量数据、PNG 与过滤元数据已核对，6 个冻结 Stable 客户端与原发行哈希一致 |
| 启动路径 | 从最终 .app 的可执行程序运行隔离启动检查。1.8.9 Forge（旧 Profile 缺省渠道）、1.20.1 Fabric 与 1.21.11 Fabric 完成实际启动准备。26.3 Fabric 进入游戏菜单并通过 24 项检查，覆盖多档 GUI Scale、卡片居中、图标矢量缓存、Installed 与详情 |
| 共享存储 | 本地 Worker / D1 / R2 通过上传校验、私有访问、成员下载、撤销成员访问和损坏内容拒绝；验收未向真实好友发送消息 |
| 外观 | 1000×720、1280×820、1920×1080 截图与 3840×2160 布局检查；Profile 切换、键盘关闭、导入背景持久化与减少透明度通过。首次打开使用现有 Alpine evening 风景，可切换到桌面透明背景或导入图片 |

[首页截图](../design/validation/glass-integration-2026-11-19/home-1920.png) · [好友聊天](../design/validation/glass-integration-2026-11-19/friends-1000.png) · [Mod 浏览](../design/validation/glass-integration-2026-11-19/discover-1440.png) · [包摘要与验收数据](../design/validation/glass-integration-2026-11-19/acceptance.json)

桌面画面和交互证据来自浏览器及 WebKit。macOS 系统桌面模糊在不同系统版本的表现、Windows/Linux 实机、多人异地联通及各版本进入世界后的实玩仍需另测。
