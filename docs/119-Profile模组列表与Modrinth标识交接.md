# Profile 模组列表与 Modrinth 标识交接

**未修改客户端 UI 的分支请先读 [120：桌面客户端 UI 完整集成交接](120-桌面客户端UI完整集成交接.md)。**本文和 `profile-modlist.patch` 仅覆盖最后一次模组列表增量；完整 Dock、创建、启动区、聊天、市场、缓存及资源迁移已汇总到 120，并提供基于旧提交的累计前端补丁。

日期：2026-11-17。状态：已实现、通过本地验证、已构建 macOS ARM64 调试包。本轮没有部署服务，也没有发布 Release。

## 交付结果

Profile 的 Mods 卡片改为「图标 + 单行名称 + 介绍 + 删除」。名称过长显示省略号，悬停显示完整名称。图标优先使用已有资源；缺失或加载失败显示通用模组图形。卡片不再显示重复的文件名、文件大小、来源说明或分享按钮。

From host / Yours 仍区分来源，但改为上下分组，每组两列；窗口宽度不超过 1100px 时每组一列。旧实现把外层、内层都设成两列，导致卡片嵌套变窄；本轮去掉 Mods 的这一层嵌套。Packs / Shaders 继续使用原卡片。

- 介绍按钮：有 `projectId` 时进入客户端原有 `ProjectDetails`，返回按钮回到原 Profile 的 Mods。没有关联项目时保持低对比，鼠标／键盘操作均不跳转、不请求介绍。
- 删除按钮：继续按真实文件名调用原 `remove_content`；保留 Undo。只读 Profile、房主必需条目和游戏运行期间不可删除。
- 已安装模组列表移除 `ShareModButton`。该组件现在只接受 Modrinth 项目，前端移除 `profileId/name → send_mod` 路径。下载页依旧通过 `community('send', kind:'mod')` 分享项目卡片。没有删除后端旧 `send_mod` 路由或共享 Profile 的外部 JAR 同步能力，避免改变既有协议和协作行为。
- 下载页供应商标识替换为随包加载的官方 Modrinth SVG，不依赖额外网络请求。

## 文件与集成入口

| 文件 | 本轮修改 |
| --- | --- |
| `app/src/ContentList.tsx` | Mods 专用行、图标失败回退、名称省略、末端操作；新增 `ContentProject` 类型和 `onViewProject` 回调 |
| `app/src/content-list.css` | 新增仅作用于 `.installed-mods` 的布局；保留更高选择器优先级，避免旧 `style.css` 覆盖窄窗口单列 |
| `app/src/main.tsx` | market 状态携带可选 `project`，连接 Profile 列表与介绍页 |
| `app/src/Marketplace.tsx` | 可选 `initialProject` 直接进入详情；该入口不发隐藏的搜索／分类请求；替换供应商图标 |
| `app/src/ProjectDetails.tsx` | 可选返回标签；直达详情时从项目响应读取下载量，不显示空作者文案 |
| `app/src/Community.tsx` | 缩减分享按钮参数及发送分支，仅保留市场项目分享 |
| `app/src/marketplace.css` | 供应商标识改为 26px SVG 图片 |
| `app/public/assets/modrinth.svg`、`MODRINTH-SOURCE.md` | 官方标识、来源及使用记录 |
| `src-tauri/src/content.rs` | 补读 Forge / NeoForge 名称及 PNG 图标；兼容旧 Forge `modList` 与 Fabric 多尺寸图标；房主条目可使用哈希验证通过的市场索引；3 项新增测试 |
| `tests/profile-content-ui.test.mjs` | 新增 Chromium / WebKit 验证、三种窗口尺寸、详情返回、无关联点击、删除撤销、运行时禁用、官方图标 |
| `tests/community-ui.test.mjs` | 将旧的安装列表分享测试替换为「安装列表无分享、市场仍可分享」 |
| `tests/ui.test.mjs` | 更新房主条目断言：显示禁用的删除图标，不再显示 Required 胶囊 |
| `docs/117-Unbox-UI设计规范.md` | 补充以上视觉和交互规则 |

## 数据与行为边界

未增加依赖，未新增 Tauri 命令，未改 Profile 或云端数据结构。

`list_content` 仍返回 `name/title/icon/projectId/versionId/size/origin/source`。`name` 始终是实际文件名；不要把展示名称用于删除或磁盘路径。

Modrinth 关联来自目录中的 `.unbox-modrinth.json`，必须由已有 `catalog::decorate` 校验 SHA-512 后使用。房主条目使用索引后，仍保留 `origin:'host'` 和 `source:'Required by host'`。手动 JAR 没有索引时不会根据名称猜测项目，也不会为了显示列表对每个 JAR 联网查询；此时介绍按钮无操作。项目已经下架或网络失败时沿用详情页的错误与重试。

Forge / NeoForge 读取 `[[mods]]` 第一项的 `displayName`、`modId` 和 `logoFile`，支持根级 `logoFile`。元数据限制维持 256 KiB；图标沿用 PNG 小于 128 KiB、边长 1–1024 的限制。没有可读元数据时使用文件名和占位图，不改名、不修改 JAR。

## 集成方式

本轮开始时 HEAD 为 `9e8c74c911cacec7317efecadcab59eebdf1ddf5`，工作区已有大量未提交开发内容，尤其包括文档 118 对应的聊天、共享 Profile、市场布局和上一轮滚动／Logo 缓存修复。**补丁基于这些修改已经存在的工作区，不是直接基于干净 HEAD。**

集成包在 `outputs/profile-modlist-2026-11-17/`：

- `profile-modlist.patch`：仅本轮变更，不夹带工作区其他改动。
- `manifest.json`：每个文件的改前／改后 SHA-256，便于发现目标分支差异。

建议在目标分支先执行：

```sh
git apply --check /绝对路径/profile-modlist.patch
git apply /绝对路径/profile-modlist.patch
```

若检查失败，按上表合并相应片段；不要用整个工作区文件覆盖目标分支。先确认目标已有 `Community.tsx`、`marketplace.css`、`ProjectDetails.tsx` 和文档 118 所述功能。新增 CSS、SVG、测试文件也必须纳入提交。

不需要数据库迁移、Worker 发布或版本号升级。本轮没有创建提交，集成人员可按目标分支规则提交。

## 验证结果

| 检查 | 结果 |
| --- | --- |
| TypeScript + Vite 生产资源构建 | 通过 |
| `cargo test --manifest-path src-tauri/Cargo.toml content::tests -- --nocapture` | 8 项通过，覆盖新增元数据、图标、无效／过大元数据和哈希关联，以及原有导入验证 |
| `node --test tests/profile-content-ui.test.mjs` | 2 项通过，分别使用 Chromium / WebKit；每项检查 1000×720、1440×900、1920×1080 |
| `node --test tests/community-ui.test.mjs` | 11 项通过，包括市场分享、兼容 Profile 安装、聊天和共享成员 |
| `tests/ui.test.mjs` 定向回归 | 5 项通过：内容来源、删除／撤销、市场浏览、Packs／Shaders 安装及只读保护、错误恢复／取消 |
| `tests/market-stability.test.mjs` 长详情回归 | 1 项通过，内含 Chromium / WebKit；滚动回顶部后空闲轮询不再重建描述图片 |
| `npm run tauri -- build --debug --bundles app` | 通过，生成 macOS ARM64 调试包 |

定向回归命令：

```sh
# 浏览器测试前在另一个终端运行 npm run dev（127.0.0.1:1420）
node --test --test-name-pattern='home keeps the original tabs|file removal|marketplace|project details|catalog|market |content origins|installed icons' tests/ui.test.mjs
node --test --test-name-pattern='long project descriptions' tests/market-stability.test.mjs
```

视觉证据：`design/validation/profile-content-2026-11-17/`。已检查 WebKit 常规窗口和小窗口的布局，以及绿色官方标识。截图中的模组名、图标和项目响应是隔离测试数据，不代表真实在线下载或跨设备联机实测。

构建仍有既有 `skinview3d` 分块体积提醒，以及 `unpvp.rs` 未使用 import、`network.rs` 多余 mut 警告；本轮未处理无关代码。未测试 Windows / Linux 原生运行，未做 FPS 性能对比。

本地包：`src-tauri/target/debug/bundle/macos/Unbox Client.app`。源码版本继续为当前工作区的 `0.2.21`，不得把它发布覆盖其他测试版本。

## Modrinth 标识来源

官方文件：https://github.com/modrinth/code/blob/main/packages/assets/branding/logo.svg ，Git blob 为 `a6b2e380716a77c00e4080d5f8c187949a7975e5`。路径和 viewBox 保持原样，仅添加根级绿色以便作为 `<img>` 渲染。详细来源见 `app/public/assets/MODRINTH-SOURCE.md`。

官方仓库对品牌素材保留权利；公开分发前需确认品牌使用许可。本轮仅保留本地测试包。
