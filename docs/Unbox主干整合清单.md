# Unbox 主干整合清单与协作纪律

后续执行结果见[Glass 主干本地验收](Glass主干本地验收.md)。

盘点日期 2026-11-19。目标是用截图中的 Glass 桌面承载已有 Unbox 功能，并保留各 Minecraft 版本的游戏内 Client Mods 图标。本轮交付为盘点和工作规则。下文的整合分支、功能提交与验收均为下一阶段工作。

## 主干从哪里开始

**选 `codex/1.21.11-classic-ui@5dea707` 作已提交基线，补入该工作树中尚未提交的功能，再迁入 Glass 桌面差异。验收后的唯一日常开发主干为 `main`。** 这个选择同时保留 0.2.27 发布历史、邀请修复和经典游戏菜单。只检出这个提交得不到新版协作和图标，只复制 Glass Test 则会退回旧版启动配置。

| 来源 | 盘点结果 | 整合用途 |
| --- | --- | --- |
| 本地和远端 `main@d2fd570` | 远端默认分支。它是 `5dea707` 的祖先，落后 34 个提交 | 最终主干名。可沿现有历史向前推进，无需强推或重写历史 |
| `codex/ui-feedback-0.2.27@084044f` | 最新远端版本标签为 `v0.2.27`。分支头是发布核验文档提交；其后为 `2c44b3d → fabe23a → 5dea707` | 已发布对照线。不逐个重合并 0.2.24～0.2.27 |
| `codex/1.21.11-classic-ui` 的本机工作树 | `~/.codex/worktrees/classic-ui/启动器`。62 个已跟踪文件有修改，496 个未跟踪文件；此分支未见于远端 | 功能首选来源。共享协议、桌面、游戏内菜单、图标、生成工具、Wick 修复与测试按功能纳入 |
| 项目根目录，`codex/unpvp-ui@9e8c74c` | 与本地 `codex/cloudflare-release-site` 同提交。盘点前有 41 个已跟踪修改、1,348 个未跟踪文件；包含多个主题和输出副本 | 共享、聊天、市场原始实现及对照证据。只补 classic 树实际缺失且属于目标的改动 |
| 根目录 `outputs/unbox-glass-test/source/` | 独立测试应用源码在未跟踪的输出目录，沿用 0.2.21。预览脚本使用了截图中的 Duel Club／1.8.9，组件实现对应的底部选择器与右侧导航 | 新桌面外观与交互来源。按组件迁入，正式账号、启动器和更新器沿用功能基线 |
| 根目录 `outputs/desktop-ui-handoff-2026-11-17/` | 从 `9e8c74c` 生成的累计桌面交接，58 个前端变更文件。classic 树已吸收并扩展此成果 | 查漏与溯源。旧增量 `profile-modlist.patch`、累计前端补丁和后端参考补丁均不再向 classic 整包重打 |

桌面视觉依据为[用户提供的 3840×2160 参考图](../design/client-glass-preview/home-user-reference-2026-11-19.png)。原工作树的 `design/client-glass-preview/v2/`另有 Home、Mods、Packs、Shaders、News、Explore、Friends、Skins 八张导出图。原工作树的 `outputs/unbox-glass-test/preview/` 存有原型预览，主干整合后的实际画面见[Glass 验收截图](../design/validation/glass-integration-2026-11-19/)。截图中的 Profile 名、版本和登录状态是示例，界面读取当前用户的真实状态。

## 功能盘点与取舍

| 功能 | 已找到的成果与主来源 | 整合时保留或补齐 |
| --- | --- | --- |
| 1. Shared Profile | classic 的 `Community.tsx`、`collaboration.rs`、`cloudflare/messaging.mjs`、消息表、私有对象存储与权限检查。最多 8 位其他成员，版本冲突可选 Keep mine / Use shared | 将 Glass 顶部分享图标连到真实成员管理。复制、加入、同步保持账号隔离、权限撤回和 SHA-512 来源确认。同步名称、方块、版本、加载器、渠道及模组，保留个人存档、按键和 HUD |
| 2. 独立复制与好友聊天 | 拖 Profile 给好友产生独立副本；Friends 有好友、离线信箱、未读、文字、图片、Mod 卡片及兼容安装 | 右侧 Friends 导航接现有会话和未读提示。在新布局验证从 Profile 选择器实际拖到好友、接收 Copy、加入共享三条路径。成员移入弹窗后仍能识别和管理 |
| 3. Discover 与详情 | 全量 Modrinth 浏览、分类、筛选、加载器图标、详情返回、长图滚动稳定、市场分享与安装 | 搜索结果独立于当前 Profile，在安装时选兼容且可写的目标。沿用已有详情、依赖处理及账号 Logo 缓存 |
| 4. Profile 已安装列表 | From host / Yours、图标和项目名称、详情跳转、删除与 Undo；classic 又加入 managed 保护和内置模组显示规则 | 由 Glass 的 Home / Mods 切换进入；保留 Packs / Shaders。保留只读和运行中限制、公开托管项保护、隐藏私有客户端、市场分享入口 |
| 5. 跨版本游戏内 Client Mods | classic 图标 manifest 映射 65 个模块 ID，61 个独立 SVG。经典卡片、统一轮廓、按显示尺寸缓存、PNG 后备、居中与滚动对齐 | 以 classic 文档 124 为准。把 SVG 源、映射、桌面副本、矢量数据、游戏渲染、生成脚本、版本构建和测试作为一组迁入。旧候选图板作历史资料 |
| 6. Glass 桌面 | 左上品牌；顶栏创建、分享、设置和账号；右侧 Home / Discover / Friends / Skins；左下大版本、Profile 弹层及 Home / Mods；右下 Launch。另含桌面或导入图片背景、透明度、模糊和黑白文字 | 迁入 `GlassProfiles.tsx`、`WindowAppearance.tsx`、`backgroundImage.ts`、`glass-test.css` 和必要的路由、样式、窗口配置。沿用真实启动、进度、失败、登录、皮肤与更新入口。桌面 Glass 规则仅用于启动器 |
| 7. Profile 创建与启动 | classic 有五步创建、24 个方块；区分 3 个 Stable 版本项、6 个 Beta 版本项。Rust 和 Worker 都识别 channel，26.x 另有 Wick 清单解析回归 | 玻璃选择器接 classic 的模型、向导和创建参数；导入、共享、切换保留渠道；回查旧数据缺少 channel，尤其早期 1.8.9 快照。保留 Wick JSON 构建校验和真实启动路径 |

共享功能的历史证据是本地 Worker/D1/R2、隔离账号和原生测试。远端发布记录只证明旧版发布；新的生产消息表、私有存储、Worker 部署以及跨设备协作均待单独验收。[共享与聊天记录](118-Profile共享与好友聊天.md) · [累计桌面交接](120-桌面客户端UI完整集成交接.md)

### 版本和资源边界

| Minecraft | 已有的图标开发构建 | 启动器整合边界 |
| --- | --- | --- |
| 26.1 / 26.1.2 / 26.3 | 各有 Fabric、NeoForge | 新图标归 Beta。三个版本已有 Stable 入口及其原有 Vanilla 等组合；6 个冻结的 Stable 客户端 JAR 继续按哈希核对 |
| 1.21.11 | Fabric、NeoForge 有构建记录 | 当前 Beta 入口为 Fabric。NeoForge 构建记录不足以开放该入口 |
| 1.20.1 | Fabric | 当前 Beta 入口为 Fabric，Forge 尚未完成 |
| 1.8.9 | Forge / UnPvP | 保留真实 Beta 启动及旧 Profile 兼容；已停用的 Clean Test 创建入口不恢复 |

本轮直接核对了 classic 树的 SVG 校验值，65 条映射全部与源文件相符。按文档 124 的 `research/verification/mod-panel-alignment-2026-11-17/artifacts.json` 重算 SHA-256，9 个 Beta 客户端 JAR、6 个 Stable 客户端 JAR 全部相符。对照旧版 `src-tauri/resources/beta-release-integrity.json`，Stable 的 6 项仍相符，旧 Beta 清单 8 项中有 5 项与现物不同（26.3 两个加载器、1.21.11 客户端、1.8.9 客户端及其网络包）。这两张清单覆盖的文件集合也不同。整合版须按自己的随包资源生成并核验开发交付清单，保留原发布记录；不能直接拿某一张旧表给新包背书。

### 需要人工接合的接口

- **应用身份与更新。** Glass Test 的产品 ID、钥匙串服务名和数据目录有独立测试后缀，更新端点为空，原生更新插件注册与前端 Updates 入口被移除。保留正式产品身份、现有账号及数据路径、原 updater 公钥和更新能力，只抽取视觉和窗口差异。
- **窗口与构建。** Glass 的桌面模糊使用 macOS 原生桥接 `window_blur.m` 和可选的 WindowServer 接口。将对应编译步骤并入 classic 的 `build.rs`，保留其 JSON 清单校验。Windows/Linux 与不支持模糊的 macOS 需要验证可读回退。自定义背景保存在本机。
- **渠道和权限。** Glass 的旧版 `model.ts`、向导及列表不能覆盖 classic。前者缺少新增版本和渠道，后者的共享快照、Rust 应用逻辑、Worker 校验已经加入 channel；新版列表也增加了 managed 删除保护。
- **设置与导航。** Glass 测试外壳提供 Network 页，classic 当前没有相应原生命令；不可直接复制整组设置路由。保留正式设置与更新入口，Network 属于独立差异，补齐并验证原生接口后再启用。
- **文档重号。** 根目录的 120 是桌面交接、121 是性能研究；classic 树的 120 和 121 是游戏内跨版本模组面板与 1.21.11 浏览器实验。引用完整名称，迁入时保留各自文件及后继说明。桌面布局冲突以此次 Glass 参考为准；游戏内规则按 classic 的 124，并保留 125 的启动修复。

## 分支与工作树处置

盘点了全部 25 个本地分支、12 个登记工作树；只读查询到远端 14 个分支。相对 `5dea707`，23 个本地分支头（含它自己）在其历史中。这个统计只覆盖提交，不包含工作树中的修改。

| 组别 | 分支或工作树 | 处置 |
| --- | --- | --- |
| 已沿历史继承 | `main`；以下省略 `codex/` 前缀：`mod-toggle-audit`、`logo-scale`、`multiplayer-flow`、`release-0.2.16`、`join-startup-profile`、`skin-grave-updates`、`modrinth-market`、`voxlink-multiplayer`、`release-0.2.18`、`p2p-signaling-deploy`、`fix-macos-update-diagnostics`、`discover-project-details`、`public-mod-replacements`、`udp-relay-recovery`、`cloudflare-release-site`、`unpvp-ui`、`release-0.2.24`、`clean-test-0.2.25`、`auto-sprint-0.2.26`、`ui-feedback-0.2.27`、`signaling-invite-fix`、`1.21.11-classic-ui` | 不逐枝合并。根目录和 classic 的工作树修改按前述来源保全；signaling-fix 另有一份未提交的 Beta 哈希差异，和最终资源单独比对 |
| 旁支一 | `codex/installer-metadata-fix@b8a26de` | 有 3 个非祖先提交。classic 源码已找到多行元数据兼容、通用 JAR 安装回归；对照剩余更新器测试与发布证据，仅选真实遗漏，避免带回旧版本号 |
| 旁支二 | `codex/port-1.21.11-1.20.1@2129991` | 唯一非祖先提交更新 Beta 发布文档及核验记录。端口代码已经过共同历史进入基线。该工作树另有 469 个未跟踪 research 文件，按需要保留证据 |
| 其他工作树余项 | logo-scale 有 4 张海报；installer-metadata 有依赖与 target 路径；4 棵 release 工作树在根目录 `.cache/` 内；mod-toggle-audit 和 voxlink 工作树干净 | 都保留原位。尤其不能按目录名清空整个 `.cache/`，其中有登记在 Git 的工作树 |

网站与 Hobing 部署、Linux 安装包与网络调查、性能研究、旧海报和旧 UI 实验可各自留档。它们不因与功能共处一个工作树而进入这次整合，也不因本次排除而删除。根目录 `outputs/` 还混有与 Unbox 无关的 PDF，应留在项目交付清单之外。

## 从此次整合起使用的纪律

| 成果 | 唯一维护位置 | 进入主干的内容 |
| --- | --- | --- |
| 桌面、原生、服务和游戏代码 | `app/`、`src-tauri/`、`cloudflare/`、`client-mod/`、`ports/` | 功能源码、必要产品资源和依赖锁。新增 React 组件、Rust 模块、SQL、生成输入均随对应功能提交 |
| 图标与验证工具 | `design/mod-icons/`、`scripts/`、`tests/` | 保留一份源映射、生成工具与回归测试。运行时需要的副本进入相应资源目录，按 manifest 校验 |
| 设计与证据 | `design/client-glass-preview/`、`design/validation/<主题-日期>/`、`research/verification/<主题-日期>/` | 设计稿保留来源；视觉比对留关键截图；功能核验留平台、版本、命令、结果与限制 |
| 决策与交接 | `docs/` | 写清来源提交、未提交增量、覆盖的旧结论和仍待验收的事项。跨分支使用主题名，避免只按数字编号引用 |
| 可交付包 | `outputs/<主题-日期>/`；项目必须内置的 JAR 依既有打包规则放 `src-tauri/resources/` | 输出目录只存安装包、产物清单和必要说明。代码先进入正式源码目录和 Git；忽略的 JAR 须有可复建输入或明确来源与哈希 |
| 临时与私有资料 | 现有缓存、构建、测试数据目录；个人文件另行归属 | 不收录 `dist/`、`node_modules/`、`target/`、整棵源码副本、本机绝对路径、账户测试数据及无关附件。已存在的唯一成果先提取与核验 |

日常从 `main` 开短期 `codex/<主题>` 分支，一个主题提交对应源码、测试及必要资源。交接写出分支、提交与未提交文件；只有工作树路径的成果仍算进行中。合并时同时检查已跟踪差异、新文件和被忽略但打包必需的输入。发布线用标签记录，功能回到同一主干。整合、发布、服务部署分别记录；分支删除和旧目录清理另行处理。

## 下一阶段顺序与验收

1. 从 `5dea707` 建干净的 `codex/unbox-integration`。先按清单固定 classic 与 Glass 的唯一源、未跟踪文件和必要构建输入；原工作树保留至比对完成。
2. 在干净树按主题提交共享／聊天／市场、渠道适配、游戏内图标／构建和 Wick 回归。先验证这套功能基线，再迁入 Glass 外壳。根目录 118～120 用于核对行为。
3. 接合桌面入口、原生窗口及样式。用旧 Profile 和新建 Profile 验证 Stable / Beta、渠道传递、受管文件保护；用隔离账号验证同步冲突、权限撤回、独立复制、文字／图片、Mod 卡片、来源审批及失败重试。
4. 按截图验收 1000×720、普通窗口和全屏，检查 Profile 切换、Launch、详情返回、设置、更新入口、键盘操作及减少透明度。按上表核验 Beta 图标与渠道组合，重跑资源清单校验和实际启动冒烟；分别记录构建、进菜单、实玩的平台与范围。
5. 从干净检出复验可构建，再把验收通过的整合线并入 `main`。本地验收与生产联通分开记录，公开推送、发布客户端或部署 Worker 时另按相应授权执行。

本次核验使用 Git 引用、祖先关系、工作树状态、远端只读引用、源文件差异和资源哈希。没有重跑应用、游戏或服务测试。classic 已有本地测试报告，Glass 有本机测试包、预览及 WebKit 检查脚本；二者合在同一主干后的功能、平台表现和线上联通仍待实测。
