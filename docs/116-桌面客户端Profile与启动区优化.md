# 桌面客户端 Profile 与启动区优化

历史阶段记录。未修改 UI 的分支请从 [120：完整集成交接](120-桌面客户端UI完整集成交接.md) 开始；下文仅本机好友草稿的边界已被后续真实共享接口覆盖。

日期：2026-11-16。范围：现有 Tauri 桌面客户端的局部 UI 优化，不修改游戏内矢量 UI 实验，不发布更新。

## 本次实现

- Profile 创建入口和图标移至顶部栏；加号、图标无边框和底板。根据可用宽度分页，仅内容超出时显示左右翻页按钮，不显示页数，仅影响顶部显示，不改变当前选择。选中图标以明度、上移和金色小标记区分。文件夹和删除入口移至启动卡片左上角版本标题右侧。
- 桌面控件强调色使用紫色、金色；蓝灰底色调整为中性偏暖灰。选中/键盘焦点采用色块变化，取消外框。
- 创建流程为 Name → Version → Loader → Icon → Friends。左侧为流线轮廓侧栏，节点竖排并连接；名称输入居中，仅保留底部横线。
- 版本改为粗体号码卡片，描述为小字。当前可用版本仍为 26.3 / 26.1.2 / 26.1 / 1.8.9；未增加 1.21.11、1.20.1 的启动支持。
- 图标扩展至 24 个立体物品栏视角方块。使用本地 Minecraft 26.3 的纹理，离线生成三面投影 SVG；不启动额外 3D 渲染循环。来源和重建方式见 [图标说明](../app/public/assets/blocks-3d/README.md)。
- 最后一步显示已有好友头像、名称、代码，可滚动，最多选 8 人。空列表仍允许完成创建。
- Launch 按钮居于启动区正中，恢复原有立体圆角、播放图标及渐变样式，采用紫色底与白色字；去除右侧准备下载按钮。文字仅为 launch / launching / playing，launching 逐字循环跳动，下方保留任务进度。版本号和小字信息放左上方，取消左上方额外的 Profile 名称行。
- 左下方显示 Share with 和已选好友头像；悬停或键盘聚焦时头像上移，仅在头像正上方显示名字，无背景、边框或好友代码。
- 新增动画遵循系统及应用减少动态效果设置；应用隐藏时停止启动字母动画。

## 共享边界

本次未发送共享邀请，未创建多人协作权限，也未实现同步。好友选择按账号与 Profile ID 存入本机 WebView localStorage 的 `unbox-share-draft:` 键；只保存最多 8 个好友 ID。页面明确说明共同编辑与同步尚未开放。此前从好友获取的只读 Profile 权限保持原状。

## 实现入口

- [主界面](../app/src/main.tsx)：顶部栏、启动区和创建结果接入。
- [Profile 控件](../app/src/ProfileControls.tsx)：分页、五步流程、好友选择及本机草稿。
- [Profile 样式](../app/src/profile-controls.css)：布局、侧栏、色块选中与动画。
- [桌面通用样式](../app/src/style.css)：原有蓝色及蓝灰调整。
- [模型](../app/src/model.ts)与 [原生创建接口](../src-tauri/src/main.rs)：24 个方块白名单一致。原生改动仅扩展本轮需要的图标校验。
- [图标构建脚本](../scripts/build-profile-icons.py)：从 `.cache/client-26.3.jar` 重建静态资源。

## 验证

- `npm run build` 通过，TypeScript 与 Vite 编译成功。
- `cargo check --manifest-path src-tauri/Cargo.toml --quiet` 通过。
- `node --test tests/desktop-refinement.test.mjs tests/ui.test.mjs tests/pvp-ui.test.mjs`：39/39 通过；最后焦点样式调整后，单独重跑新增检查 5/5 通过。
- 检查宽度 1000 / 1280 / 1920 / 3840，包括往返缩放后的顶部分页、当前选择和按钮居中。
- Chromium 检查完整流程，WebKit 检查紧凑窗口创建页面；覆盖草稿返回、24 图标加载、8 人限制、取消选择、刷新保存、悬停提示、启动状态和减少动态效果。
- `npm run tauri -- build --debug --bundles app` 成功。产物位于 `src-tauri/target/debug/bundle/macos/Unbox Client.app`。保留仓库当前版本号 0.2.21，属于本地调试构建，不是新增发布版本。
- 未替换已安装客户端，未做真实账号共享/游戏启动实测，未验证 Windows/Linux。本轮截图使用测试好友数据，新闻连接错误是浏览器/测试接口的状态，不是生产新闻验证。
- 无新增 WebGL 画布或后台 JS 动画定时器；这属于实现事实，未进行本轮整体 FPS/功耗基准测试。

证据：[回归日志](../design/validation/desktop-ui-2026-11-16/regression.log)、[最终复查](../design/validation/desktop-ui-2026-11-16/refinement.log)、[主界面](../design/validation/desktop-ui-2026-11-16/home-shared.png)、[版本卡片](../design/validation/desktop-ui-2026-11-16/webkit-version.png)、[方块](../design/validation/desktop-ui-2026-11-16/icons.png)、[好友选择](../design/validation/desktop-ui-2026-11-16/friends.png)。

工作区已有其他未提交改动，本轮未提交、推送或清理这些改动。

## 同日细节修订

- 顶部箭头根据未占用翻页按钮时的完整宽度判断是否溢出，避免按钮本身挤占空间导致误判；有溢出时预留双向按钮空间。首页/末页的不可用方向禁用，翻页不改变选中项。
- 头像名字采用透明度与位移过渡，头像和标签不改变布局尺寸。启动字母动画首尾位置与透明度一致，避免循环跳变；playing 也保持紫色白字。
- 动画采样为本机 Chromium 的 requestAnimationFrame 间隔（119 个样本），记录见 [动画采样](../design/validation/desktop-ui-2026-11-16/animation-timing.json)。该数据用于检查本轮页面动画，不代表所有硬件或原生游戏的性能保证。

同日修订后的完整复查：39/39 通过；本机动画采样中位数与 P95 均约 16.7 ms，最大 16.8 ms。macOS 调试包已重新构建，未发布或替换已安装版本。
