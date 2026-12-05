# 共享世界游戏端验收

试点为 Minecraft 26.3、Fabric、Client Mods。启动器用 `-Dunbox.sharedWorld=<session 目录的绝对路径>` 标记一次共享世界游戏。游戏包分别为 `unbox-client-26.3-beta.jar` 和 `unbox-client-26.3-sync-preview.jar`。

## 本地复现

使用 JDK 25 和已准备的 26.3 游戏运行库。以下命令从仓库根目录执行。

```sh
python3 scripts/package-shared-world.py
python3 scripts/verify-beta-bundle.py
```

游戏测试使用独立 Linux 容器、Xvfb 和软件渲染。输入存档和运行库只读挂载，测试世界和写满磁盘测试使用容器专属的 80 MiB 临时卷。镜像需有 Java 25、Xvfb、xauth、Mesa OpenGL、mesa-vulkan-drivers、coreutils 和 procps。模板默认使用本仓库 26.3 性能基准的 `.cache/benchmarks/phase45-current`，也可用 `--template` 指向有相同结构（`saves/Benchmark`、`mods`、`options.txt`）的测试目录。

```sh
python3 scripts/test-shared-world-game.py enospc --context colima-unbox-linux --image unbox/storage-qa:mesa
python3 scripts/test-shared-world-game.py kill --context colima-unbox-linux --engine unbox-client-26.3-sync-preview.jar
python3 scripts/test-shared-world-game.py expire --context colima-unbox-linux
python3 scripts/test-shared-world-game.py wrong-owner --context colima-unbox-linux
python3 scripts/test-shared-world-game.py missing --context colima-unbox-linux
```

每次运行输出独立的 `.cache/shared-world-game/` 子目录。盘满测试在首个检查点后向接手玩家背包放入 13 颗钻石、向新箱子放入 11 颗绿宝石，再填满存档卷。脚本检查 JVM 在失败后仍运行、游戏端报告暂停、上一个检查点有效，并在释放空间后从最终关闭的玩家文件和区块直接核对两处物品。强杀与租约失效分别检查事件停留在最近的完整检查点。缺少存档和原所有者 UUID 不匹配的用例检查现有世界的打开边界。

## Beta 11 多人实测

在同一台设备的隔离 Linux/Xvfb 环境中运行了三个不同账号的真实 Minecraft 26.3 Fabric 客户端。A 正常退出后，B 接手已保存的世界，C 在原游戏进程中自动重连。A 再次进入时仍是唯一房主，OP 等级为 4；B 和 C 均为 0，箱中 3 颗钻石保留。停止 B 的续租后，游戏结束该次托管，协调服务进入恢复状态并保留最后确认的快照。

C 从离开原世界画面到进入新世界画面约 24.6 秒。另一次冷启动验收核对了 A 和 B 的背包及箱子变化。实测使用本地协调服务和模拟中继；三台异地设备、真实公网中继和 Windows 游戏内接力仍待实测。
