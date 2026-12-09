# 共享世界游戏端验收

试点为 Minecraft 26.3、Fabric、Client Mods。启动器用 `-Dunbox.sharedWorld=<session 目录的绝对路径>` 标记一次共享世界游戏。游戏包分别为 `unbox-client-26.3-beta.jar` 和 `unbox-client-26.3-sync-preview.jar`。

## Beta 13 地址与在线状态

两台机器都使用 26.3 Fabric Beta 的 Client Mods。Worlds 里复制的地址形如 `w1.coreless.localhost:25565`。编号跟随世界，已保存的 UUID 地址也可使用。游戏内的服务器列表会自动更新。

- `Online` 表示游戏已打开世界，托管租约有效。
- `Host is starting` 表示设备已取得托管权，游戏正在打开世界。
- `Ready to wake` 表示世界已休眠，允许托管的设备可以启动它。
- `Owner recovery required` 表示上次托管缺少确认的最终存档。房主在 **Worlds → Manage Coreless → Review recovery** 核对时间，选择 **Confirm recovery** 后再点 **Play**。

## Beta 12 双机清单

两台机器都选择 26.3 Fabric Beta 的 Client Mods，使用不同账号和相同 Mod 环境。

1. A 在 Worlds 选择测试存档，开启 Coreless，允许好友 B 加入并托管，复制地址。
2. B 在 Worlds 勾选 Allow this device to host；在游戏多人列表添加地址，检查状态并加入。可用 Unbox 账号和 Microsoft 账号各试一次。
3. 两人同服时把物品放进箱子。A 正常退出，检查 B 能接手、箱子数量正确，A 能通过原地址返回。
4. 移除 B 的成员权限后，B 用已保存的地址再次加入应被拒绝。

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
