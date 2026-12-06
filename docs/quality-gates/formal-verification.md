# 运行有限模型门禁

先按[配方卡](../../skills/lazypack-setup/recipes/formal-verification.md)决定问题是否适合。按 [#71](https://github.com/jaredshuai/lazypack-discipline/issues/71) 先由需求方冻结协议级验收性质、出货参数及反例预期，再独立写模型和变异。实现变异测试或模型通过都不能替代验收基准；有限模型也不能证明任意规模的实现正确。

若只需核验单进程实现的不变量或解析往返，先考虑[属性测试](property-testing.md)，不必另写协议模型。

## 打包前的独立业务试点

[2026-11-29 两项试点的授权脱敏摘要](https://github.com/jaredshuai/lazypack-discipline/pull/149#issuecomment-7421593395)分别记录了人员离职/停用状态机的缩容保护，以及 OIDC 回调窗口协议中从模型发现、真实代码修复到回归变异的闭环。原始材料不公开。两项试点直接运行 TLC，早于配方固化，不能当作本单元安装或平台验收；本单元的夹具记录另见[验证矩阵](../../skills/lazypack-setup/references/unit-matrix.md)。

## 工具准备（一次性，另行授权）

从 [TLA+ 官方 v1.7.4 发布页](https://github.com/tlaplus/tlaplus/releases/tag/v1.7.4) 取得 `tla2tools.jar`。不要提交 JAR、容器、状态库或反例原始日志。仓外默认路径为 `~/.cache/tla/tla2tools-v1.7.4.jar`；可用 `TLA2TOOLS` 指向另一个已核验的文件。默认强制校验官方 v1.7.4 的固定 SHA-256；仅用独立受信来源核准的 `TLA2TOOLS_SHA256` 覆盖。摘要不符、真实路径在仓内或含 classpath 分隔符均拒绝启动 Java。每次运行用空的临时 JVM 用户目录，不继承宿主的 TLC 统计设置。运行期不下载，没有 Java 或 JAR 只能做静态检查。只运行已审核的模型，临时目录隔离输出，不是安全沙箱。

## 运行、判读、保留证据

在本仓运行以下命令，在目标项目则用[模板里的短命令](../../skills/lazypack-setup/assets/formal-verification/formal/README.md)。不进 pre-commit；业务仓夜跑或 CI 须另行确认 runner、资源预算与授权（固定层 §6.6④）。

```sh
node skills/lazypack-setup/assets/formal-verification/scripts/formal/check-models.mjs --root scripts/fixtures/sample-formal
node skills/lazypack-setup/assets/formal-verification/scripts/formal/run-model.mjs --root scripts/fixtures/sample-formal
```

原模型必须完整搜索且无错误；每个 `reach` 必须取得否定断言的反例；每个变异必须触发指定性质的反例。三者缺一则不通过。`SUMMARY` 汇总预期结果，不是 TLC 所有调用都退出 0。保留提交、时间、实例、工具版本和反例映射，区分夹具实测、业务复现与未验证的其他平台/规模。

Windows 原生 Java 21 实跑时，TLC 的 `-tool` 消息行以 CRLF 结束（运行器按原始 stdout 报 `crlf=true`）；按 LF 直接匹配消息边界会漏判。静态输入归一化 CRLF，运行器在判读前显式移除 `\r`；呈现层也须走相同归一化。可复核范围见[验证矩阵](../../skills/lazypack-setup/references/unit-matrix.md)。

若需面向操作者呈现最短反例路径，可单独评估 MIT `statechart` 的 TLA+ 呈现部分并生成 Mermaid；不随本配方分发，不替代 TLC 判定。引入前核实版本与许可、保留版权/NOTICE、裁剪无关测试语料并复验 Windows 正反例。运行器及模板原创，未复制或分发 GPL 工具实现。

## 规格防削弱与代码同步

目标项目首次评审后运行 `node scripts/formal/baseline.mjs record` 并提交基线；以后运行 `node scripts/formal/baseline.mjs compare`。`UNCHANGED` (0) 只说明冻结项一致；`CHANGED` (1) 按维度列差异；`ERROR` (2) 要先恢复可信输入。不要在 CI 中自动重录。机械检查防静默改动，无法判定有意变更合理；人工审查后显式重录，在独立提交说明理由。

从代码更新模型，不从运行结果倒推。对照实现后记录 `in sync`（无需改）、`updated`（模型已校准）、`bug`（发现缺陷）或 `blocked`（写明缺的证据）；允许 `updated` + `bug`。不能为了转绿放宽不变量、公平性或缩减矩阵。验证件与产品修复分提交或分 PR；更新通过后，故意破坏对应实现或运行 `.mutations`，确认指定性质仍能抓红。操作者的步骤与冻结边界见[项目模板](../../skills/lazypack-setup/assets/formal-verification/formal/README.md)。
