# 形式化验证工作区

## 先判断问题是否值得建模

适用四类目标：多个调用的**并发交错**；封闭关键状态机的**非法跃迁、死锁或活锁**；与协议状态相关的**时钟窗口、保护阈值和重试边界**；**崩溃恢复、重试幂等或 CAS**。先说清哪种交错不能用普通测试可靠覆盖。

六类不建模：纯函数性质用真实代码的属性测试；简单线性或三态机用表驱动测试；非确定性推理流水线用评测集；部署已消除的并发不虚构；外部黑盒只建模己方交互协议；UI 行为交给端到端测试。

## 从代码到可失败的检查

一目标一份自包含的 `.tla`。模块头之前的第一段 `(* … *)` 注释，每项独占一行：`Source: 相对路径:起行-止行`、`Tracks: 函数名`、`Shared variables: 共享变量`、`Source read at <7–40位Git提交>`、`Assumptions: 有限范围、原子步与公平性假设`。审查者对照该提交逐步检查原子性。工具只检查格式，不证明模型与代码等价。

同一目录里写 `.matrix`（每行 `实例名 模块.tla 参数.cfg reach 状态谓词名`）和 `.mutations`（每行一个 JSON 对象）；空行和 `#` 注释行忽略。用小实例 1、2 和可承受的出货边界。每行 reach 都是**希望可以达到**的状态：运行器单独加入其否定作为不变量，必须收到该不变量的反例。不要把 reach 谓词当作正式不变量。

```text
small Queue.tla Small.cfg reach Full
```

```json
{"id":"DoublePut","case":"small","property":"Bounded","from":"size + 1","to":"size + 2"}
```

名称使用以英文字母开头的字母、数字和下划线；模型与配置均为当前目录普通文件。`.cfg` 采用便于隔离性质的小子集：每行一个 `INIT Name` + `NEXT Name` 或 `SPECIFICATION Name`；允许 `CONSTANT Name = 数字/TRUE/FALSE`、`CHECK_DEADLOCK TRUE/FALSE`、`INVARIANT Name`、`PROPERTY Name`。不支持多行配置、额外本地模块或 TLC 参数透传。`FormalReachWitness` 为保留名。

每个实例的每条核心性质至少一个实际破坏协议步骤的变异；`from` 必须唯一。仅改实现步骤，不改性质定义或前提来制造红灯。先在原模型完整跑各实例，再独立对指定实例和性质应用每个变异。未触发、语法错误、死锁或其他性质报错都不是该变异的证据。时序变异只保留点名的一个 `PROPERTY`，因为 TLC 的时序违反消息不含性质名。

## 从项目根运行

静态检查只需 Node。要运行 TLC，先另行确认工具安装，准备 Java 21，并从 [TLA+ 官方 v1.7.4 发布页](https://github.com/tlaplus/tlaplus/releases/tag/v1.7.4) 取得 `tla2tools.jar`。将核验后的文件放到仓外 `~/.cache/tla/tla2tools-v1.7.4.jar`，或用 `TLA2TOOLS` 指向它的绝对路径。默认强制校验官方 v1.7.4 的固定 SHA-256；仅用独立受信来源核准的 `TLA2TOOLS_SHA256` 覆盖。摘要不符、真实路径在仓内或含 classpath 分隔符均拒绝启动 Java。每次运行用空的临时 JVM 用户目录，不继承宿主的 TLC 统计设置。没有 Java/JAR 时只运行第一条，不把静态通过当作模型实跑。

```sh
node scripts/formal/check-models.mjs
node scripts/formal/run-model.mjs
```

默认读取 `formal/`；可用 `--root` 指向另一组模型。目录仅含 README、`.gitkeep`、`.gitignore`、`.DS_Store`、`Thumbs.db` 这类普通文件或为空时，setup 报 `UNMODELED`，不是验证通过。运行器只执行信任的模型与仓外预置 JAR，不联网；每次在独立临时目录运行，模型原件不变。模型参数或规模导致超时，应记录未验证，不得放宽性质。控制台保留反例；公开前检查路径和变量值。

## 回放与维护

将反例逐步对应 `file:line`，记录参数、假设、基准提交与调度顺序。用 `reproduced` 标已在真实代码测试重现；`reachable at shipped settings` 标确证出货配置可达但尚未重放；仅模型可见或假设待核对标 `model-only`。模型发现保留为发现，不降低性质消除红灯。

产品修复与验证件分开提交。代码变动后先按新源码校准模型及溯源、再跑完整矩阵、再人为破坏新步骤验证性质仍会红；不要为了让旧模型变绿而反改实现。将真实缺陷固化为回归变异，并保留对应真实代码单测。
