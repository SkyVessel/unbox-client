# Profile 共享、好友信箱与 Mod 分享

旧 UI 分支的总入口是 [120：桌面客户端 UI 完整集成交接](120-桌面客户端UI完整集成交接.md)，其中包含前序 Profile／启动区改版和最后的模组列表修订。

更新：2026-11-16。范围：桌面客户端真实实现及本地验证；线上好友服务未更新，未发布新的客户端 Release。

## 产品行为

- `Share with` 最后一个头像右侧为 `+`。弹窗读取真实共享成员，可添加、取消成员，最多 8 位其他成员。创建者保留在成员中；成员均可编辑 Profile。新成员在信箱收到加入卡片。
- 从顶部 Dock 拖动 Profile 到主页好友或聊天好友，发送当时的配置快照。接收方点击 `Copy` 创建独立 Profile，不建立持续同步关系。
- 侧栏 `Friends` 打开好友列表与聊天；信箱筛选已有对话，保留未读提示。支持添加好友、文字、图片和上述卡片。没有任意文件附件入口。
- 文字最多 4,000 字符。图片仅 PNG/JPEG/WebP，输入不超过 12 MB，发送前缩到最长边 1,280 像素并压缩到 350,000 字符以内；可粘贴图片和点击预览。
- 市场保留分享按钮；2026-11-17 已取消 Profile 已安装模组列表的分享入口，见文档 119。聊天中的模组卡片有 `Install`；先选择兼容 Profile，再安装。Modrinth 项目按平台公布的游戏版本和加载器过滤；非平台模组保守限制为发送时相同的版本与加载器，不能据此保证第三方模组运行兼容性。
- 市场改成横向项目行与右侧分类、加载器、游戏版本筛选。供应商只有 Modrinth，没有广告位。已有详情、依赖安装、资源包/光影入口继续保留。
- 继续灰阶大面积、紫色操作、金色提示；不使用蓝色选中外框。布局验证覆盖 1000×720、1440×900、1920×1080，含 WebKit。

## 共享内容与非平台模组确认

同步 Profile 名称、方块图标、Minecraft 版本、加载器、固定版本的 Modrinth 模组和手动导入 JAR。存档、个人按键、HUD、账号、完整 config、脚本、材质包及光影包不属于这次新增协作同步范围；既有联机环境同步逻辑未被替换。

来源判断以实际文件 SHA-512 为准。手动导入的文件可通过 Modrinth 哈希接口识别，识别成功后使用对应项目和版本。其余文件统一标记 `Unverified source`。当前没有已批准的 CurseForge 接口，文件名、来源文字或发送方声明不会把文件提升为已验证来源。

加入共享、复制 Profile、后续接收更新、安装单独分享的非平台模组，都先列出文件名、大小和摘要，请用户选择 `Accept mods` 或 `Decline`。确认前不下载或应用该批文件。确认按当前账号和精确内容摘要存储；文件内容改变后重新确认。拒绝会保留本地 Profile，后续共享更新仍可再次打开审查。

非平台文件通过私有 R2 存储传输，不生成公开下载地址。好友服务使用现有登录身份检查上传者、当前共享成员或已收到独立复制/模组卡片的接收人。删除共享成员会撤回共享访问，但之前已经接收的独立复制卡片仍属于该接收方；已下载的本地副本不会远程删除。

上传与下载均验证 SHA-512；本地另外验证大小、文件名和 JAR 结构。自带受管模组不作为普通共享 JAR 发布，个人目录与存档不上传。当前限制为每个 Profile 512 个模组、单个外部 JAR 64 MiB、每人已上传外部文件 512 MiB、共享存储预留总量 8 GiB。这些是应用限制，不代表服务费用保证。

## 同步与失败恢复

共享绑定按账号保存。当前窗口可见且游戏/安装空闲时，每 30 秒检查共享；会话每 4 秒读取增量消息，信箱每 10 秒检查。隐藏窗口暂停轮询。未变化的本地模组目录使用元数据指纹，避免周期性重新计算整包摘要；来源查询按 100 个哈希分批，存储可用性通过一次批量查询完成。

服务使用 revision 检查更新，成员通知与更新同批提交。双方都改变内容时显示 `Keep mine` / `Use shared`；不静默覆盖。仅成员列表改变不会丢弃本地内容编辑。同步到暂存目录、完成下载校验后替换模组；提交前再次检查账号、游戏状态及本地是否变化。同步保留当前选中的 Profile，复制/加入选中新建 Profile。旧界面保存不会覆盖刚同步的 Profile 元数据。

运行时提交失败会恢复原模组和 Profile。成功替换后保留 `.collab-backup-*` 目录供恢复；目前没有自动清理和完整断电恢复日志。大规模真实整合包、两台异地机器、长时间运行及 Windows 实玩尚未验证，不能由本地测试推断性能无损。

## 实现入口

- `app/src/Community.tsx`：共享选择、聊天、信箱、卡片、兼容安装和来源确认；`community.css` 为对应样式。
- `app/src/Marketplace.tsx` / `marketplace.css`：资源浏览布局和筛选。
- `src-tauri/src/collaboration.rs`：账号隔离的绑定、快照、来源审批、复制/加入、冲突同步和暂存应用。
- `src-tauri/src/social.rs`：复用身份认证，私有模组流式上传/下载；凭据不返回界面。
- `src-tauri/src/catalog.rs`：固定 Modrinth 版本安装、哈希识别和可安装 Profile 查询。
- `cloudflare/messaging.mjs` / `messaging-schema.sql`：消息、已读、协作 Profile 和模组索引。
- `cloudflare/profile-blobs.mjs`：私有对象访问、配额及内容校验。
- `cloudflare/social-community-wrangler.jsonc`：同一好友 Worker 的待部署配置，新增 `PROFILE_MODS` 私有 R2 绑定；旧部署配置保持原状。

## 验证证据

1. 原有及新增界面回归共 46 项通过；最后补充非平台单模组安装失败提示后，新增功能专项 9 项通过。检查真实成员选择、8 人上限、拖动复制、消息重试不重复、图片发送、兼容筛选、拒绝与接受、安装错误和窄窗口布局。界面测试使用隔离的模拟账号/响应，不向真实好友发消息。
2. Rust 全套 100 项通过、5 项原有忽略项。新增覆盖导入来源标记、摘要变更再确认、账号隔离、同步保留存档/按键/选中项、失败恢复、独立副本及旧界面状态保护。
3. 好友服务 22 项通过，含认证、好友关系、未读、消息幂等、游标、共享冲突、移除成员、来源不能伪装、私有文件授权及 512 模组快照。
4. 本地 Cloudflare Worker / D1 / R2 运行时验证通过：流式上传与摘要校验、陌生人拒绝、成员下载、成员撤回和损坏文件拒绝。证据 `design/validation/community-2026-11-16/worker-integration.json`。没有线上写入。
5. TypeScript/Vite 构建与 macOS ARM64 调试应用构建通过。保留原项目版本号 0.2.21，不将本地源码版本误称为已发布的 0.2.27 更新。产物 `src-tauri/target/debug/bundle/macos/Unbox Client.app`。

截图在 `design/validation/community-2026-11-16/`，包括 `chat.png`、`chat-webkit-1000.png`、`market-1440.png`、`share-picker.png`、`mod-install.png`、`unverified-mods.png`。构建原有的皮肤模块分包体积提示及两条 Rust 警告仍存在。

复查命令：

```sh
node --test tests/messaging.test.mjs tests/social.test.mjs
node --test tests/community-ui.test.mjs
cargo test --manifest-path src-tauri/Cargo.toml
npm run tauri -- build --debug --bundles app
```

界面测试要求本地 Vite 已在 127.0.0.1:1420 运行。`tests/community-worker-integration.mjs` 通过 `UNBOX_WRANGLER_PACKAGE` 指定本地 Wrangler package.json、`UNBOX_WORKER_BUNDLE` 指定 dry-run 输出的 social.js，在独立本地数据库/存储上运行。

## 上线前步骤与边界

用户于 2026-11-16 明确选择“先保留本地测试包”。本轮交付停留在本地，不执行线上数据库迁移、私有存储创建、好友服务部署或客户端 Release；后续上线需用户另行授权。

当前本地应用已经包含入口，但线上好友服务尚无本轮表及存储绑定，跨设备真实聊天和协作同步需要部署后验收。尚未创建 R2 bucket、更新线上 Worker、执行生产迁移或上传客户端 Release。

批准后：检查现有 D1 表及 `connection-feedback-schema.sql` 是否已应用；对好友数据库执行新增 `messaging-schema.sql`（只增加本轮表/索引）；创建私有 `unbox-profile-mods` bucket，不启用公开访问；采用 `social-community-wrangler.jsonc` 更新现有好友 Worker；使用两个明确的测试账号验收文字/图片、独立复制、双方编辑、非平台模组拒绝/接受和成员撤回。若账户要求开通付费资源则另行确认，不自动付费。客户端测试 Release 另行发布。

本轮使用现有好友认证和传输加密，未实现端到端加密。没有聊天删除、文件长期保留策略、外部模组自动清理或已上传模组扫描；正式开放更多用户前需要明确数据保留与容量维护。审批提示说明来源未验证，不表示恶意代码扫描结论。未接入 CurseForge 搜索或来源验证。

API 依据：[Cloudflare R2 Workers API](https://developers.cloudflare.com/r2/api/workers/workers-api-reference/)、[Modrinth 文件哈希查询](https://docs.modrinth.com/api/operations/versionfromhash/)。

## 2026-11-16 视觉修订

按新截图移除浏览页 Profile 下拉框、环境锁定行和兼容说明，搜索始终以空 Profile 请求，手动分类/版本/加载器筛选保留；无 Profile 的光影浏览也不再隐式限制为 Iris。安装兼容性与只读权限保留。

搜索与列表、顶部操作区与右栏共用网格；卡片在窄列表中把按钮移到下一行，标题及作者支持换行。Fabric / Forge / NeoForge 在卡片和筛选区以图标显示，Forge 使用现有 Lucide 的矢量铁砧图形。修正通用 `.modal` 样式覆盖造成的内容贴边，分享、安装及来源确认弹窗统一留白。

11 项社区界面检查、5 项市场与详情回归、8 项本地目录检查通过（另有 2 项原有线上 API 检查未运行）。新增断言覆盖入口及顶部 Profile 不影响浏览、列边缘对齐、图标替代文字、WebKit 长名字留白。最终图标修改后重跑 2 项视觉检查通过。截图在 `design/validation/market-polish-2026-11-16/`，覆盖 1000×720、1440×900、1920×1080。macOS 本地调试包已重新构建；继续不部署、不发布。

### 同日追加：顶部布局、详情稳定性与 Logo 缓存

- 移除浏览页 Discover 标题行与独立返回行，通过侧栏 Home 返回主页；三种资源分类与搜索框合并为一行，保留右侧 Filters / 排序与筛选栏的对齐。
- 详情 Markdown 原先在每次父级状态刷新时创建新的图片/链接组件类型。带 24 张图片的长说明测试中，静置约 3 秒记录到 Chromium 移除 72 张、WebKit 移除 96 张图片节点。组件类型固定并缓存未变化的说明后，两种引擎均不再重建图片；滚到底部再回顶部后，采样期间滚动位置与内容高度保持稳定。受控测试未复现截图用户环境中完整的持续跳动，但确认并修复了持续重建路径。
- Logo 资产放入当前账号的共享内存缓存，切换页面直接复用；优先使用已有好友状态中的资产，首次缺失时才读取。进行中的请求合并，兑换/装备结果即时更新，既有后台同步继续更新缓存；切换账号清空，旧账号迟到结果不写入新账号。未新增轮询或持久化个人资产。
- 4 项稳定性检查、8 项目录/详情/Logo 回归、2 项布局检查通过。覆盖首次加载失败重试、加载中往返、兑换与装备、账号隔离和后台资产更新。布局检查尺寸为 1000×720、1440×900、1920×1080。证据：`tests/market-stability.test.mjs`、`design/validation/market-stability-2026-11-16/` 和更新后的 `design/validation/market-polish-2026-11-16/`。

本轮为本地浏览器/WebKit 受控界面验证，不代表 Windows 原生实机验证或生产服务验收。继续保留本地测试包。
