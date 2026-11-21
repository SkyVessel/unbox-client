# 第 4、5 阶段本地验收

## 本地交付

macOS ARM64 测试包保留第三阶段的游戏内卡片和现有 Profile。Windows Vulkan 已接入启动流程，硬件验收仍待 Windows 测试机。开发分支为 `codex/mods-glass-prototype`。

## 更多游戏版本

创建 Profile 时，进入 **Version → More Fabric versions**，可在 Releases 和 Snapshots 中搜索。每次打开此入口会从 Mojang 官方清单与 Fabric 游戏版本取交集。断网时显示最近一次成功保存的清单。当前边界从 1.19.3 开始，本次命中 26 个正式版与 234 个快照类条目。后者包含官方标记为 snapshot 的预发布版本和候选版。[Mojang 版本清单](https://piston-meta.mojang.com/mc/game/version_manifest_v2.json) · [Fabric Meta](https://meta.fabricmc.net/)

创建时为具体版本查询稳定的 Fabric Loader 并将版本号保存到 Profile。启动时校验游戏元数据，按照 Mojang 的 Java 主版本要求选运行时。快照更新后仍可启动原先固定的游戏与 Loader。个人模组独立于整合包，使用现有的导入与 Modrinth 安装流程。扩展版 Profile 仅在本机使用。旧 Profile 的加载器和共享规则继续沿用。

| 实机样本 | 启动模式 | 验证结果 |
| --- | --- | --- |
| 1.19.3、1.20.6 Fabric | YourOwnMods | 空 Mod 目录启动，完成渲染资源与声音初始化 |
| 26.4-snapshot-10 Fabric | YourOwnMods | 空目录启动成功；再加入自制测试 JAR，确认 Fabric 调用了其客户端入口 |
| 26.2 Fabric | FpsBoostOnly | 实际加载 Fabric API 0.161.0、Sodium 0.9.2、Lithium 0.25.3，进入渲染阶段 |

上述样本均固定 Fabric Loader 0.20.1。其他目录条目按发布方的兼容元数据开放 YourOwnMods；Client Mods 继续使用已移植的原生版本。26.2 另提供 YourOwnMods，与 FPS 模式各有独立的 Mod 目录。

## 渲染与 FPS

在 Apple M3 Max、macOS 27.2、Minecraft 26.3 Fabric 上复用同一存档副本和固定视角，帧缓冲 2560 × 1440、视距 12 区块。每轮预热 30 秒、采样 45 秒。指标来自客户端渲染循环。它衡量游戏生成帧的速度，显示器呈现速度还受刷新率等因素限制。保留了原始帧时间和世界截图。此单场景未覆盖大型整合包、长距离移动或着色器负载。

| 对照组 | 实际渲染后端 | 平均 FPS | 1% Low FPS | P95 帧时间 ms | P99 帧时间 ms |
| --- | --- | ---: | ---: | ---: | ---: |
| 现有整合 A | OpenGL | 406.0 | 138.1 | 4.43 | 6.09 |
| 现有整合 B | OpenGL | 241.6 | 101.6 | 5.82 | 8.91 |
| 现有整合加入 Pure Metal，Iris 触发回退 | OpenGL | 232.8 | 96.7 | 7.76 | 9.63 |
| 现有整合加入 C2ME | OpenGL | 245.3 | 102.6 | 5.73 | 8.21 |
| 现有整合加入 More Culling 1.9.1 与 Cloth Config | OpenGL | 245.2 | 111.3 | 5.87 | 8.21 |
| 精简整合 OpenGL A | OpenGL | 435.1 | 149.7 | 4.75 | 5.78 |
| 精简整合 OpenGL B | OpenGL | 259.3 | 119.3 | 5.57 | 7.83 |
| 精简整合 Pure Metal A | Metal | 1868.0 | 383.6 | 0.81 | 1.37 |
| 精简整合 Pure Metal B | Metal | 2179.9 | 817.5 | 0.65 | 1.02 |
| 精简整合原生 Vulkan，经 MoltenVK | Vulkan | 120.0 | 103.6 | 9.03 | 9.33 |

- **Pure Metal 0.5.1** 在现有带 Iris 的整合中自动回退 OpenGL。精简组共同移除 Iris、ImmediatelyFast 和 Wick，再比较 OpenGL 与 Metal。两次 Metal 运行均由日志确认后端启用，复测截图显示世界与 HUD 正常。默认整合继续兼容光影；此结果仅适用于所测组合。[Pure Metal](https://github.com/imCinq/pure-metal/releases/tag/v0.5.1)
- **Windows Vulkan** 在支持的 Profile 和模式中从 **Settings → Game → Graphics API** 选择。当前为 26.2、26.3 和 26.4 快照系列的 YourOwnMods / FpsBoostOnly。选择按 Profile 和模式保存，实际启动传递原版参数 `--graphicsBackend VULKAN`，选择 Minecraft default 时交由游戏决定。Mac 测试实际启用了 Vulkan，日志报告 MoltenVK 1.4.2。Windows 驱动和显卡性能待实机验证。性能脚本会在请求后端与日志不符时将测试判为失败。[Minecraft 26.3 渲染说明](https://www.minecraft.net/en-us/article/minecraft-java-edition-26-3)
- **More Culling** 最新测试版本 1.9.2 与现有 Sodium 0.9.2 的依赖冲突，Fabric 拒绝启动。可用的 1.9.1 单独测量。**C2ME** 以区块并行生成为主，本次测到的是固定视角表现。现有整合的两次成绩有明显波动，这个样本不足以决定新增默认性能 Mod。ModernFix 与 Noisium 在查询时没有匹配 26.3 Fabric 的发布文件。[More Culling](https://github.com/FxMorin/MoreCulling) · [C2ME](https://github.com/RelativityMC/C2ME-fabric)
- **OneConfig** 按用户指定仓库检查。其 HUD 管理器在状态和渲染上下文匹配时复用已记录的绘制指令，事件管理器按事件类查找处理器。可参考这两处降低 Unbox 自身 HUD 的重复工作；本轮没有把配置库加入 FPS 整合。[HUD 实现](https://github.com/Polyfrost/OneConfig/blob/630e7ea45e14a8f4da5c4f74c7d5bbe034812ba4/modules/hud/src/main/kotlin/org/polyfrost/oneconfig/api/hud/v1/HudManager.kt#L1381) · [事件分发](https://github.com/Polyfrost/OneConfig/blob/630e7ea45e14a8f4da5c4f74c7d5bbe034812ba4/modules/events/src/main/java/org/polyfrost/oneconfig/api/event/v1/EventManager.java#L253)

## 复核

在准备好的 26.3 Fabric 开发运行时中，`scripts/benchmark.py optimized WORLD RUN_ID CLIENT_JAR` 接受 `UNBOX_MINECRAFT_VERSION=26.3`、`UNBOX_RENDERER_TEST=1` 和 `UNBOX_BENCH_BACKEND=opengl|vulkan|default`。两组使用同一存档、整合与 Java 25，每次使用新的 RUN_ID。可用 `UNBOX_BENCH_EXTRA_JARS` 提供本地候选 JAR，多个路径用系统分隔符连接。首轮 Metal 安装回退与早期仅写 options 的 Vulkan 回退均没有计入对应原生后端的结果。

Rust 常规测试通过 126 项，另有在线测试实际核对目录、固定加载器和缓存。桌面测试涵盖 WebKit 的版本筛选、快照创建、加载器限制和 Windows 图形选择器的命令参数。原生游戏样本在隔离 Profile 中启动，通过初始化检查后由测试程序结束。测试包的 74 个原有随包资源与第三阶段逐文件一致，仅新增 26.2 性能锁定清单。
