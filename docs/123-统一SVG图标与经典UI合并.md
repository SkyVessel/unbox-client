# 统一 SVG 图标、经典 UI 与桌面客户端合并

后续修订：面板对齐、半透明背景、六项旧图标恢复与按尺寸渲染矢量轮廓，以 [第 124 篇](124-Mod面板对齐与图标轮廓修复.md) 为准。下文保留本阶段历史记录。

日期：2026-11-17。工作目录：`/Users/ty/.codex/worktrees/classic-ui/启动器`，分支 `codex/1.21.11-classic-ui`。本轮交付为本地 Unbox Version Test；没有公开发布或云端部署。

## 最终画面要求

最新用户要求覆盖第 121 篇的 Mod Menu 列表实验和早期内置卡片作者 Logo 铺图方案：恢复经典卡片 Mods 页，去掉列表外层底板与列表背景模糊，保留卡片、搜索、设置、收藏与有边界的平滑滚动。内置公开模组使用统一功能图标，真实设置与后端继续保留。用户额外添加的模组仍列于 Installed，使用其元数据缩略图；没有配置的模组显示介绍，不编造设置。

覆盖 26.1、26.1.2、26.3、1.21.11、1.20.1、1.8.9 的开发构建。正式版 Profile 保持旧内容，不能覆盖被冻结的 stable JAR。

## SVG 与功能映射

共 65 个模块 ID、61 个独立功能符号。SVG 源文件在 `design/mod-icons/svg/`，映射与校验值在 `design/mod-icons/manifest.json`，预览在 `design/mod-icons/svg-contact-sheet.png`。桌面副本在 `app/public/assets/mod-icons/`。

保留用户圈出的 16 项：ping、fps、cps、keystrokes、coordinates、armor、sprint、zoom、chat、nickname、potions、fullbright、sneak、hurtcam、bobbing、lookback。原始来源存于 `design/mod-icons/preserved-source/`；按旧渲染器的单色结果处理填色。Fullbright 的旧显示来源实际为 time.svg，不能只按文件名推断。

仅允许四组同功能跨版本别名共用：time → daytime、blur → naturalmotionblur、lookbehind → lookback、itemphysics → items。其他不同功能使用不同图形。

游戏端离线输出 384×384 透明 PNG，使用现有纹理缓存和着色，不引入运行时 SVG 引擎。生成入口为 `scripts/build-unified-mod-icons.py` 和 `scripts/render-unified-mod-icons.mjs`。修改图标后同步 SVG、manifest、PNG 和网页副本，再运行 `python3 tests/test_unified_mod_icons.py`。不要逐帧解析 SVG 或按卡片重复创建纹理。

## 1.8.9 与高版本统一

此前 Home/Skins/Friends 仍使用旧矢量页，Home 入口还指向 VectorModsScreen。本轮修正实际导航路径，不能只改未被调用的 ModsScreen。

- 标题页使用高版本经典质感与既定布局：单人/多人在中央，设置/皮肤/Mods 在下排，退出 X 在右上角，移除服务器侧栏。
- 快捷菜单保留 Edit HUD、Mods、Settings；人物在左，紧凑好友区在右。HUD 编辑保持无按钮、退出自动保存。
- Mods 使用经典卡片和统一图标，PvP / Installed 分类、搜索、边界滚动、设置返回列表保持可用。
- Friends 使用经典好友列表、好友码、邀请和待处理操作，连接现有桥接接口。
- Skins 使用左侧皮肤列表、中间人物、右侧已拥有徽章布局，保留皮肤应用、手臂切换、徽章装备与兑换接口，不伪造所有权。
- 修复徽章纹理状态导致的空白显示；好友头像明确恢复纹理状态。通知时长读取真实保存偏好。
- 菜单入场保留 120ms 过渡，导航不等待动画结束；不再预热已停用的 VectorModsScreen。

关键实现位于 `client-mod/src/unpvp/java/dev/unbox/unpvp/` 的 HomeScreen、FriendsScreen、SkinsScreen、ModsScreen、UiScreen、SolidScreen、SocialPanel、BadgeTextures、SocialNotifications 与 UiWarmup。

## 桌面交接合并

来源是主工作目录第 120 篇桌面交接及 `outputs/desktop-ui-handoff-2026-11-17/`。本工作树第 120 篇同号文件是另一份跨版本文档，不能混淆。

已合并 Profile 底栏、五步创建、24 个方块图标、主页布局、好友/聊天/分享、Modrinth 标识和项目详情、Logo 缓存及对应本地接口。公开托管模组在列表可见但受保护，私有 unbox-client 不展示。创建向导扩展版本列表采用可滚动区域，避免小窗口截断。

创建向导包含三项 stable（26.3/26.1.2/26.1）和六项 beta（增加 1.21.11/1.20.1/1.8.9）。稳定版/测试版属性贯穿创建、导入、分享；保留原生端已停用 Clean Test 的限制。1.21.11、1.20.1 本地入口为 Fabric，1.8.9 为 Forge，26.x 提供 Fabric/NeoForge。1.21.11 NeoForge 虽已编译，本地入口仍未开放。

Cloudflare 的消息、共享 Profile 数据与数据库结构已合入源码并通过本地测试；未部署生产服务，依赖新接口的线上功能仍需服务端发布及真实账号验收。未接入原生命令的 NetworkSettings 未增加导航入口。

## 验证与边界

证据目录：`research/verification/unified-ui-2026-11-17/`。

| 检查 | 结果 |
|---|---|
| 桌面/服务本地测试 | 122 通过；最终向导单独复查 1 通过 |
| Rust 测试 | 117 通过，7 项环境相关测试跳过 |
| 图标覆盖、保留与唯一性 | 4 通过 |
| 版本源码生成 | 6 通过 |
| 26.1 / 26.1.2 / 26.3 | Fabric、NeoForge 构建通过 |
| 1.21.11 | Fabric、NeoForge 构建通过；Fabric 隔离菜单检查 61 项通过 |
| 1.20.1 | Fabric 构建与 9 项隔离菜单检查通过；Forge 仍为既有未完成项 |
| 1.8.9 | Forge 构建、27 项隔离菜单/配置检查通过；标题、快捷菜单、皮肤、好友、卡片和不同 GUI Scale 留有截图 |
| 本地 macOS 应用 | 前端与原生构建通过，应用签名检查通过 |

没有进行世界视角、实战、Windows 运行、线上好友服务或 FPS/启动时间对照测试。测试截图使用独立预览身份，不能代表真实账号在线资产验收。

## 本地测试包与后续构建

应用：`.cache/release-classic-launcher/Unbox Version Test.app`。独立数据目录继续保留；正在运行的旧进程需要正常退出后重开才能加载新桌面内容。未关闭用户的主 Unbox 或游戏。

`artifacts.json` 记录应用、9 个 Beta JAR、6 个旧版 stable JAR 的哈希。所有 Beta 包已校验包含统一图标，6 个 stable 包与公开 0.2.22 一致。未来构建不得覆写 stable：26.x Fabric/NeoForge 构建脚本统一输出带版本的 `-beta.jar`；相应菜单测试默认读取 Beta 包。

本地应用的固定测试数据目录和 Java 17/21 路径回退仅存在 `.cache` 打包副本。不得将本机绝对路径或测试身份写入正式分发源码。公开发布前须再次核对游戏包清单、更新完整性清单、服务端兼容性和平台构建。
