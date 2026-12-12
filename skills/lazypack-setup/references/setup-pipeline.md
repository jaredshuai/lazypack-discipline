# setup 管线：文件格式与入口用法

本文说明 `scripts/setup_helper.mjs`（协作模块：[setup_probe.mjs](../scripts/setup_probe.mjs)、[setup_register.mjs](../scripts/setup_register.mjs)、[setup_restore_report.mjs](../scripts/setup_restore_report.mjs)）读写的文件格式，以及 AI 在 setup 流程里怎么调用它。第 1–6 步中全部可判定步骤现已迁入确定性管线，AI 仅保留语义理解、交互补问与外部解释职责；`doc_helper.mjs` 与 Phase 2 文档迁移计划仍并列独立。本文建立之后以它为准。

## 1. 已迁入的范围

| 项 | 阶段 | 说明 |
|---|---|---|
| 第 1 步：前置双检 | `preflight` | 校验目标目录存在/可写、独立 Git worktree 根与嵌套/越界防线、随包 `package_manifest.mjs check` 与固定层快照、`issue-tracker.md` 非空及常驻入口 `## Agent skills` 作用域，支持 `--scope docs-only` 快速入口，并产出待 AI 语义核验项 `aiChecksRequired` |
| 第 2 步第 1–10 项：全量只读探测与读回 | `scan`、`readback`、`plan` | `scan` 默认保持 `covers: [4]` 兼容；传 `--scope docs-only` 时始终扫描文档子集 `[1,2,7,8,10]`（即使同时传 `--items all`）；在 `--scope full`（默认）下传 `--items all` 探测 1–10 项全量机器事实（`source: "machine"`），传 `--items 1,2,...` 按指定项号探测。`readback` 只读读回 `.githooks/pre-commit`；AI 仅补充 `judgments`（`source: "ai"`），不得改写 `facts`/`machineFp` |
| 第 3 步 3.A–3.G：回答校验与条件归一 | `normalize-answers` | 将 `step3_answers` 或半结构化 `lazypack-answers/1` 校验并归一为规范回答：多选/自由文本解析与冲突保底 `pending`、`decisions-only` vs `暂不配置`、`raw_qa` 仓外别名 `bound`/`unbound` 与仓内 6 项守门、`repo-visibility` 默认 `public-repo`、全拒绝 `hookManager=none`、`3.C` 冲突、`3.D` / `3.E` / `3.F` / `3.G` 开关、`origin: "preset"` 预置提示与重跑零提问标记 |
| 第 5 步第 1–4 项：清单、批量安装、可调用核验与基线 | `plan`、`render`、`execute`、`verify` | 声明式 `answers.setup.preset` 派生最小新仓初始化与按项补缺、单次去重批量安装（最多重试 1 次且不宣称自动完全回滚）、逐项 `--version` 可调用核验与只读基线检查，并由条件分支物化 Hook |
| 第 5 步第 5–7 项：托管块、登记册与常驻入口 | `plan`、`render`、`execute`、`verify` | 组装托管块 spec（含条件物化）与缺省种子动作；第 5.6 步 `artifacts-register-write` 覆盖 `docs/ARTIFACTS.md` 零写入门禁、整文件保护、写前重读防并发、受管区+Section 3 内存合并（示例注释前插入、保留 BOM/混合换行/旧表头/人工行）、单次原子写与 `artifacts-register` 核验；同轮自动排在常驻入口前以生成 4/4 指针 |
| 第 5 步第 8 项与最终核验 | `plan`、`execute`、`verify` | `git-config-set` 先读后写本地 `core.hooksPath`、POSIX `chmod-exec` 补执行位；`verify` 核验执行记录、托管块、Hook 静态验收、`artifacts-register` 与按需 `formal-static` / `property-static` / `guardrails-static` / `playbooks-static` 并出 `lazypack-result/1`，默认不实跑 Hook |
| 第 5 步第 9 项：会话内三态恢复保护 | `execute --rollback-out`、`restore` | 写前冻结 $S_{\text{pre}}$ / 写后记录 $S_{\text{agent}}$，仅在 $S_{\text{curr}} == S_{\text{agent}}$ 时精准回退原字节或删新建文件/空目录、条件撤回代理写入的 `core.hooksPath`、遇外部手改或路由变更触发 `conflict-preserved`（退出 1）并如实报告 `residualPaths`，固定 `completeRollbackClaim: false` |
| 第 6 步：诚实完成报告 | `report` | 由单/多份 `lazypack-result/1`（及可选计划/前置/回滚/恢复文件）确定性渲染 `blocked`/`partial`/`done`/`noop`、命令、期望与实际退出码、不省略 `ran: false`、`pytest` 退出 5 与 `not-ready` 区分、`install-failed` 告警、新克隆指引、预置提示及三态恢复清单；输出 Markdown 或 JSON |

## 2. 入口

```
node scripts/setup_helper.mjs preflight --cwd <目标仓> [--scope full|docs-only] [--out <preflight.json>]
node scripts/setup_helper.mjs scan --cwd <目标仓> [--scope full|docs-only] [--items all|1,2,...] [--out <facts.json>]
node scripts/setup_helper.mjs readback --cwd <目标仓> [--out <readback.json>]
node scripts/setup_helper.mjs normalize-answers --cwd <目标仓> --answers <raw.json> [--facts <facts.json>] [--readback <readback.json>] [--out <answers.json>]
node scripts/setup_helper.mjs plan --cwd <目标仓> --facts <facts.json> --answers <answers.json> [--readback <readback.json>] [--out <plan.json>]
node scripts/setup_helper.mjs render --plan <plan.json>
node scripts/setup_helper.mjs execute --cwd <目标仓> --plan <plan.json> --approved-fp <planFp> [--baseline <baseline.json>] [--execution-out <execution.json>] [--rollback-out <rollback.json>]
node scripts/setup_helper.mjs verify --cwd <目标仓> --plan <plan.json> [--baseline <baseline.json>] [--execution <execution.json>] [--hook-run never|authorized] [--out <result.json>]
node scripts/setup_helper.mjs restore --cwd <目标仓> --rollback <rollback.json> [--dry-run] [--out <restore.json>]
node scripts/setup_helper.mjs report --result <result.json> [--result <result2.json>...] [--plan <plan.json>] [--preflight <preflight.json>] [--rollback <rollback.json>] [--restore <restore.json>] [--format markdown|json] [--out <report.md>]
```

- 只用 Node 标准库。路径相对 skill 目录；各子命令的协作模块位于 `scripts/setup_probe.mjs`、`scripts/setup_register.mjs`、`scripts/setup_restore_report.mjs`。
- `--cwd` 对 `preflight`、`scan`、`readback`、`normalize-answers`、`plan`、`execute`、`verify`、`restore` 必填（不带退出 2）；`report` 至少需要一个 `--result <result.json>`（支持可重复 `--result` 合并两阶段结果）；无子命令退出 2；`--help` 退出 0。
- 中间产物（`preflight.json`、`facts.json`、`readback.json`、`answers.json`、`setup-plan.json`、`baseline.json`、`execution.json`、`rollback.json`、`result.json`、`restore.json`、`report.md`）都必须放在**目标仓之外**的系统临时目录下（先取真实路径再用）。运行目录由 AI 在运行前建好；`--out`、`--execution-out` 或 `--rollback-out` 会先解析父目录真实路径，若父目录不存在、目标路径本身是符号链接/非普通文件/存在多个硬链接、解析后落在目标仓内、或与该命令任一输入文件相同时均退出 3，不写入。输入产物 `--baseline`、`--execution` 与 `restore --rollback` 另逐级校验，路径落在目标仓内或经过符号链接/Junction 时均拒绝读取（退出 3）。
- 运行成功后由 AI 清理临时目录；`execute` 中途失败时保留临时证据目录并尽量写入 `rollback.json`，错误信息会输出 `已完成动作`、`恢复证据目录` 与 `回滚快照` 路径。

退出码：

| 码 | 含义 |
|---|---|
| `0` | 成功（含 `verify` 的 `done`/`partial`/`noop` 与 `restore` 的 `restored-clean`/`restored-with-residuals`） |
| `1` | 输入、内容或核验阻断：`preflight` 未通过、`facts` 与 `machineFp` 不一致、回答非法、同槽冲突、`verify` 返回 `outcome: blocked`、`restore` 遇到 `partial-conflict`（结果/恢复报告仍照常写出） |
| `2` | 用法错误：缺必填参数、未知子命令、无效 `--scope`/`--items`/`--hook-run`/`--format` |
| `3` | 输出、恢复快照或目标路径存在符号链接越界、硬链接过多或落盘安全风险 |
| `4` | 目标仓事实或 Hook 自上次 `scan`/`readback` 以来已漂移，不出计划、不写文件 |

## 3. 前置双检与事实文件（`lazypack-preflight/1` & `lazypack-facts/1`）

### 前置双检（`lazypack-preflight/1`）

`preflight` 全程只读目标仓与随包清单，出现不可写、非目录或阻断条件时照常输出合法 JSON 并以退出码 `1` 停下：

| 字段 | 含义 |
|---|---|
| `schema` | 固定为 `lazypack-preflight/1` |
| `scope` | `full` 或 `docs-only` |
| `ok` | 是否全部可判定门禁通过 |
| `cwd` / `repoRoot` | 请求路径与真实仓库根 |
| `checks` | 包含 `directory`、`packageIntegrity`（内嵌 `package_manifest.mjs check` 结论）、`fixedLayerSnapshot`、`git`（工作树根、parent subdir 防线、嵌套 Git、submodule、symlink 越界）、`issueTracker`、`residentEntry`、`docsOnlyReady` |
| `aiChecksRequired` | 需 AI 语义核验项列表（如 `issue-tracker-substantive`） |
| `blockingReasons` / `relayHint` | 阻断原因代码列表与前置失败接力提示 |

### 事实文件（`lazypack-facts/1`）

| 字段 | 含义 |
|---|---|
| `schema` | 固定为 `lazypack-facts/1` |
| `scope` | `full` 或 `docs-only` |
| `covers` | 本次探测的 `SKILL.md` 第 2 步项号：默认无 `--items` 的 `scan` 输出 `[4]`；`--scope docs-only` 始终输出 `[1,2,7,8,10]`；`--scope full --items all` 输出 `[1,2,3,4,5,6,7,8,9,10]`；`readback` 输出 `[7]` |
| `facts` | 工具查到的事实，按 `id` 的码点升序；每项固定 `source: "machine"` |
| `judgments` | AI 的判断。`scan` 输出空数组，由 AI 追加（固定 `source: "ai"`） |
| `machineFp` | `facts` 段的摘要，不含 `judgments` |

摘要一律是 SHA-256 的十六进制全长，输入按 `managed-blocks.md` §3.2 的规范序列化（键按码点升序、紧凑无空白、UTF-8）。注意：§3.2 里给块头 `input` 用的是前 16 位，管线文件用全长。

### `facts` 的每一项

| 字段 | 含义 |
|---|---|
| `id` | 稳定标识，同一仓库两次扫描相同，如 `cmd:package.json#scripts.test` |
| `item` | 来自第 2 步第几项（`1`–`10`，其中 `readback` 为 `7`） |
| `kind` | `scan` 覆盖：`git-workspace`(1)、`resident-entry`(2)、`language-manifests`(3)、`existing-command`(4)、`mutation-config`(5)、`hook-manager`(6)、`artifact-status` 与 `unmanaged-seed-status`(7)、`retention-status`(8)、`role-capabilities`(9)、`doc-boundaries`(10)；`readback` 覆盖：`hook-managed-block` 与 `hook-slot`(7) |
| `value` | 随 `kind` 而定，见下 |
| `source` | 固定为 `machine` |
| `evidence` | `{path, locator}`：在哪个文件的哪个位置查到的 |

`existing-command` 的 `value`：

| 字段 | 含义 |
|---|---|
| `invocation` | 项目现在怎么调用它，完整字符串，如 `npm run lint`、`npm test`。由包管理器与脚本名合成，依据 `packageManager` 字段或锁文件，默认 npm；不是从仓里逐字摘录的。脚本名带空白、引号、`;`、`&`、`|`、`$` 等不能安全拼进命令行的字符时为 `null` |
| `cwd` | 工作目录，相对目标仓根的 POSIX 路径，仓根写 `.` |
| `definedAt` | 定义位置 `{path, locator}`，如 `{"path": "package.json", "locator": "scripts.lint"}` |
| `definition` | 定义原文，逐字记录，如 `tsc --noEmit && vitest run`。**只作证据，任何阶段都不拿它拆出子命令** |

`hook-managed-block` 的 `value`（恒有一条，`id` 为 `hook:.githooks/pre-commit`）：

| 字段 | 含义 |
|---|---|
| `path` | 固定为 `.githooks/pre-commit` |
| `state` | `absent`、`unmanaged`、`no-provenance`、`valid`、`drift`、`broken` 之一 |
| `header` | 严格解析出的 `{src, gen, input, fp}`；无效时为 `null` |
| `currentFp` | 正文按 `managed-blocks.md` §2 规范化后的 16 位指纹；无效时为 `null` |
| `contentFp` | 整个文件去 BOM、CRLF→LF 后的 16 位指纹，只在 `unmanaged` / `broken` 且 Hook 是可读普通文件时给出：这两种状态没有可信的正文指纹，`plan` 靠它发现读回后文件又变了；其余状态（含符号链接、目录）为 `null` |
| `block` | `{name, style}`；没有有效块时为 `null` |
| `preset` | 单配方出处行的 `{id, version}`；多配方或没有出处时为 `null` |
| `presets` | 多配方出处行的 `[{id, version}]`，按 `id` 字典序排列；单配方、没有出处或 `broken` 时省略该字段 |
| `diff` | `null` 或差异 `{kind, detail, line}`；`line` 是文件内 1-based 行号，定位不到时为 `null`；`drift` 的两侧指纹在 `header.fp` 与 `currentFp` |

六种状态：

- `absent`：`.githooks` 或其下的 `pre-commit` 不存在。恢复值全 `null`。
- `unmanaged`：文件存在但没有 lazypack 托管块。恢复值全 `null`；`contentFp` 记整个文件。
- `no-provenance`：块有效（标记、header、`fp` 一致）但没有 `# lazypack:preset` 出处行。四个槽按 `existing` / `pre-existing` 恢复，`preset` 为 `null` 且省略 `presets`。
- `valid`：块有效且出处行严格合法。单配方恢复 `preset` 并省略 `presets`；多配方恢复 `presets`；四个槽均恢复出处、状态、命令及多配方的逐行记录。
- `drift`：`currentFp !== header.fp`。不产出槽事实，`preset` 为 `null` 且省略 `presets`；两侧指纹看 `header.fp` 与 `currentFp`。
- `broken`：标记残缺、header 非法、注释风格不对、块名不是 `pre-commit-hook`、保留变量残留、出处行歧义或语法非法、出处行状态与 `<SLOT>_STATUS` 不一致、槽变量缺失/重复/非法，或 `.githooks` / Hook 是符号链接、目录、非普通文件。零恢复值：不产出槽事实，`header`、`currentFp`、`block`、`preset` 均为 `null` 且省略 `presets`；可读普通文件时 `contentFp` 记整个文件，其余为 `null`。

`diff.kind`：`not-a-regular-file`、`boundary`、`header`、`style-mismatch`、`unexpected-block`、`placeholder`、`fp-mismatch`、`provenance-ambiguous`、`provenance-grammar`、`slot-variables`、`slot-state-mismatch`。`evidence.locator`：没有文件为 `none`，有文件但无托管块为 `file`，找到 start 标记为 `lazypack:start`，块名与风格核验通过为 `lazypack:start block=pre-commit-hook`。

`hook-slot` 的 `value`（仅 `valid` / `no-provenance` 产出；按 `format`、`lint`、`type`、`test` 产出，最终事实数组仍按 `id` 码点升序，`id` 为 `hook:.githooks/pre-commit#<slot>`）：

| 字段 | 含义 |
|---|---|
| `slot` | `format`、`lint`、`type`、`test` 之一 |
| `state` | `valid` 时取自出处行三段式的第一段；`no-provenance` 时为 `<SLOT>_STATUS` 的值 |
| `source` | `valid` 时取自第二段（`preset`、`existing`、`none`）；`no-provenance` 时固定 `existing` |
| `reason` | `valid` 时取自第三段；`no-provenance` 时固定 `pre-existing` |
| `status` | `<SLOT>_STATUS` 原值：`wired`、`missing`、`install-failed`、`n/a` |
| `command` | `<SLOT>_CMD` 原值，按 `managed-blocks.md` §5.4 把 `'\''` 还原为 `'`；未接线时为空串 |
| `provenances` | 多配方时按出处行顺序保留每个槽的三段式字符串；单配方或无出处时省略 |
| `provenanceRecords` | 多配方时按出处行顺序保留 `{kind, id, version, provenance}`；单配方或无出处时省略 |

`evidence.locator` 为 `<SLOT>_STATUS/<SLOT>_CMD`。命令、状态与三段式逐字保留；不得因当前环境里找到同名工具就把 `preset` 改写成 `existing`（No Regressive Reclassification）。

### 现在探测什么

- 只读目标仓根的 `package.json` 的 `scripts`，**每个**条目都记成一条事实（`definition` 不是非空字符串的除外）。包管理器按 `packageManager` 字段、再按锁文件（`pnpm-lock.yaml`、`yarn.lock`、`bun.lock`、`bun.lockb`）判定，都没有按 npm。`packageManager` 不是 `npm`、`pnpm`、`yarn`、`bun` 之一时忽略这个字段。
- 脚本名不能安全拼进命令行时，这条脚本仍记成事实，变了照样让 `plan` 停下，但 `invocation` 为 `null`，不认领任何槽；有 `coverage` 判断让它认领槽时 `plan` 退出 1。
- 只有 `format`、`lint`、`type`、`typecheck`、`type-check`、`test` 这六个名字按名字认领槽。其他名字（如 `check`、`verify`）默认不认领任何槽，进 `unassigned`，`reason` 为 `no-slot-name`，除非有 `coverage` 判断认领。它们变了，`machineFp` 也变，`plan` 重扫时退出 4。
- 调用字符串：`test` 脚本写 `<pm> test`，其余写 `<pm> run <名字>`；bun 一律写 `bun run <名字>`（`bun test` 是内置测试运行器，不是脚本）。
- 不运行包管理器、构建工具或项目测试。
- `package.json` 不存在（或其父路径不是目录）视为没有命令。其他读取错误（如权限不足）退出 1，不当作没有命令。`package.json` 是符号链接或目录时也退出 1，不读取。
- **尚未迁入**：子目录工作区、`pyproject.toml`、`Makefile`、其他配置文件里的既有命令，以及 `pre`/`post` 钩子脚本。这些命令仍由 AI 只读查找，按 `verification.md` §3.3 原样保留、不展开；它们不在事实文件里，`plan` 不会为它们分槽，AI 不得把它们写成工具查到的事实。
- 管线外的既有命令：AI 只读查到后，只能用于计划里 `origin` 为 `none` 的槽。写 Hook spec 时带上它的工作目录和定义位置，并在确认清单里作为 AI 条目单列。`origin` 为 `existing` 的槽以计划为准，AI 不改写。AI 认为该槽应换成另一条命令时，写一条 `about` 为 `null` 的 `dissent` 交用户裁。
- 根 `package.json` 里其他名字的脚本已经是事实。要让它覆盖某个槽，写 `coverage` 判断，不要走管线外。

### `judgments` 的每一项

| 字段 | 含义 |
|---|---|
| `id` | 稳定标识，文件内唯一 |
| `about` | 针对哪条事实的 `id`。非 `null` 时必须是现有事实的 `id`（`repo-visibility` 允许 `null`）；`coverage` 不能为 `null`；`dissent` 可以为 `null`，用于针对管线外发现的异议 |
| `kind` | 目前接受 `coverage`、`dissent`、`repo-visibility`。其余非法取值会被拒绝 |
| `value` | 随 `kind` 而定（`repo-visibility` 允许 `{}`、`{ visibility }` 等，但**严禁包含 `url`/`pushUrl`/`pushurl`/`remoteUrl`/`remote`/`remotes` 等远端地址键**） |
| `source` | 固定为 `ai` |
| `basis` | 依据：读了哪个文件哪一处或联网查询了哪条事实口径 |

`plan` 读取 `coverage` 决定分槽；`dissent` 与 `repo-visibility` 校验形状并计入 `judgmentsFp`（`repo-visibility` 亦可供 `normalize-answers` 确定 `raw_qa` 仓内路径可用性）。每条事实最多一条 `coverage` 判断。

`coverage` 的 `value` 是 `{slots, compliant}`：

- `slots` 是这条既有命令认领的全部槽，`format`、`lint`、`type`、`test` 的不重复子集。空数组表示这条命令不认领任何槽。
- `compliant` 是它是否满足 `verification.md` §3.3 的「失败传播且输出归属清晰」。这两点要读懂脚本才能判，所以由 AI 判断；口径读自 §3.3 和配方卡片，不在工具里另写一份。
- AI 判断聚合脚本覆盖范围时，只看脚本是否确实覆盖，不能只凭 `test`、`check` 等脚本名推断。
- 有 `coverage` 判断的事实，判断的 `slots` 取代按名字的认领。`compliant` 为 `false` 表示 Hook PAUSE：这条事实不分配任何槽。

AI 只写 `judgments` 段，不改 `facts`，不改 `machineFp`。AI 对某条事实有不同看法时，加一条 `dissent` 备注，由用户裁；用户裁决前按工具查到的值走。

## 4. 回答归一与回答文件（`lazypack-answers/1`）

`normalize-answers` 接收 `lazypack-answers/1` 或原始 `step3_answers` 形态（可选带 `assumed`、`--facts`、`--readback`），校验并输出规范化的 `lazypack-answers/1`（拒绝覆盖输入文件）：

| 字段 | 含义 |
|---|---|
| `schema` | 固定为 `lazypack-answers/1` |
| `origin` | `interactive`（用户当轮确认）或 `preset`（预置文件演练） |
| `presetSourceNotice` | 仅在 `origin === "preset"` 时输出，固定为 `"回答来自预置文件"` |
| `answers` | 3.E/3.F/3.G 的对象回答仅接受 `answer`、`status`、布尔标记 `asked` / `pending` 及说明字符串 `reason`；未知字段或矛盾的 `answer` / `status` 不可用作授权。规范化后的 `3.A.retention`、`3.A.document_homes`、`3.B.gate_config`（若暂不配置）、`3.B.preset`、`3.B.mutation_recipe`、`3.C.ui_recipe`、`3.D.execution_playbooks`、`3.E.formal_verification`（接受才计划契约所列非受管种子并执行包内 `formal-static`，不调用 TLC；未建模时仅报告 UNMODELED）、`3.F.property_testing`（明确接受才计划属性测试种子）、`3.G.command_guardrails`（明确接受才计划命令护栏与目录写锁种子）及可执行的 `setup` 对象 |
| `rulings` | 用户对异议的裁决，数组，每项必须是 `{ judgment: string, adopt: boolean }` |
| `normalizedMeta` | 归一化裁决元数据：`effectiveRepoVisibility`（默认 `public-repo`）、`rawQaBinding`（`none`/`bound`/`unbound`/`private-repo`）、`disclosures`（如 git 历史风险披露）、`gateStatus`、`zeroWriteGate`、`uiRecipeStatus`（含 `ui-recipe-conflict-non-empty-dir`）、`playbooksStatus`、`rerunZeroQuestions` |

- `raw_qa` 规则：仓外安全别名仅做安全前缀校验、不写入宿主绝对路径，会话已授权标记为 `bound`，未授权记为 `unbound`；唯一勾选项放弃时不回落 `decisions-only` 而返回 `pending`；仓内相对路径执行 6 项硬核验（私有仓可见性、无 `..` 且非 `.`、位于工作树根且非 submodule/nested Git、路径段与真实路径无 symlink、未命中 `git check-ignore`、不在发布站点目录内）。
- 全拒绝门禁分支（无既有命令且所有槽均拒绝或选暂不配置）自动将 `setup.hookManager` 设为 `"none"` 并置 `preset: null`。
- `plan` 校验这份文件的形状，把摘要记入 `answersFp`、把 `origin` 带进计划；预置回答只给测试用，报告必须如实显示「回答来自预置文件」。

### `answers.setup`（第 5 步第 1–9 项）

当本轮需要执行质量门禁/纪律产物装配时，回答文件可含 `answers.setup`：

| 字段 | 含义 |
|---|---|
| `residentEntry` | 常驻入口路径，默认 `AGENTS.md`；仅限 `AGENTS.md` 或 `CLAUDE.md`（防止与 Layer 0 路径冲突或破坏指针相对路径） |
| `retention` | 已按留存正文裁定的对象、`null`，或待答态（`{pending: true}` / `{mode: "pending"}` / `{asked: false, ...}`）；非对象或缺少必填键直接退出 1。待答或 `null` 时省略 `roles.md` §3 与 `retention` input；已裁定对象的 `retentionSrc` 由工具从随包 `references/retention-sections.md` 派生 |
| `preset` | 未采纳或全拒绝时为 `null`。支持声明式（`{ mode?: "declarative", id, newProject?, installPolicy?, testBaseline?, slots }`）与已解析模式（`{ mode?: "resolved", id, version, presetSrc?, slots }`），详见随包 `presets/<id>.md` |
| `hookManager` | 可选，`native`（默认）、`existing-manager`、`paused` 或 `none`；非 `native` 时不生成 `.githooks/pre-commit` 动作 |
| `stage` | 可选，`all`（默认）、`layer0` 或 `resident`（兼容显式两阶段装配） |
| `recipes` | 可选按需配方 ID 数组（支持 `execution-playbooks`、`formal-verification`、`property-testing` 和 `command-guardrails`；后三者分别须且仅须在 3.E、3.F、3.G 明确接受时列入，两者矛盾则 `plan` 拒绝）；按契约生成非受管 `seed-copy-if-absent` 动作，常驻入口增量 +0 字节 |
| `artifacts` | 可选，第 5.6 步登记册受管写入配置 `{ enabled: boolean, zeroWriteGate?: "pending"|"declined"|"migration-unsupported-declined", section3Entries?: [...] }`；每条 `section3Entries` 项含 `kind`（`local-file`、`local-section`、`directory`、`external-url`、`retention-seed`、`private-binding`）、`key`、`zone`（固定八大逻辑区域之一）、`status`（固定 6 状态词之一）、非空 `maintainerTrigger` 与 `description`，且 `private-binding` 必须带 `sessionBound: true` |

## 5. 计划文件（`lazypack-plan/1`）

| 字段 | 含义 |
|---|---|
| `schema` | 固定为 `lazypack-plan/1` |
| `repoRoot` | 出计划时目标仓的真实路径；仅供执行时核对，不写入目标仓 |
| `factsFp` | 出计划时重新扫描得到的摘要 |
| `factsScope` / `factsCovers` / `commandsFactsFp` | 可选，仅当输入的事实文件不是传统全量单 `[4]` 项（如 `--items all` 或 `--scope docs-only`）时存在：`commandsFactsFp` 专用于重核既有命令集合防漂移 |
| `postManifestFactsFp` | 可选，仅当本轮含 `manifest-init`（新建 `package.json`）或 `manifest-patch`（补齐 `package.json` 脚本/`packageManager`）时存在；供 `execute` 幂等重放与 `verify --hook-run authorized` 核对合法补缺后的 `package.json` 命令事实 |
| `judgmentsFp` | `judgments` 段的摘要，数组先按 `id` 的码点升序排列 |
| `answersFp` | 回答文件整体的摘要 |
| `answersOrigin` | 从回答文件带过来的 `origin` |
| `docPlanFp` | 文档迁移计划的 `planFp`；目前恒为 `null`。文档迁移仍走 `doc_helper.mjs`，两份计划并列不合并 |
| `covers` | 本计划覆盖的类别，固定顺序：`gate-slots`（始终包含）→ `manifest` → `dep-install` → `callable-check` → `baseline-check` → `managed-blocks` → `artifacts-register` → `seeds` → `hook-activation`（`gate-slots` 之后的各段仅在计划含对应动作时出现） |
| `readbackFp` | 读回文件的 `machineFp`；没传 `--readback` 时为 `null` |
| `hooks` | 受管 Hook 状态事实的摘要 `[{from, path, state, preset|presets}]`；没传读回文件时为空数组 |
| `slots` | 四个门禁槽各自的决定，顺序 `format`、`lint`、`type`、`test` |
| `unassigned` | 没有分到任何槽的既有命令：`{from, reason}`，`reason` 为 `hook-pause`、`judged-no-slot:<判断 id>`、`no-slot-name` 或 `unsafe-name` |
| `aiItems` | 依赖 AI 判断或提供的条目：全部 `coverage` 判断 `id` 以及拟写入的 `artifacts-section3:<key>`，仅用于清单解释，不得增删机械动作 |
| `paused` | 被保护跳过未入 `actions` 的受管目标 `[{path, block, state}]`（无标记独立文件为 `paused`，标记损坏、符号链接、`docs/ARTIFACTS.md` 暂停/损坏/漂移、`pnpm-workspace.yaml` 含 `packages:`/冲突或存在父级 `pnpm-workspace.yaml` 保护项亦列于此） |
| `recipes` | 可选，已通过 `answers.setup.recipes`（在含 Layer 0/种子的阶段）启用的按需配方 ID 数组（未启用时省略）；纳入 `planFp` 并在 `render` / `execute` / `verify` 阶段约束按需配方种子白名单（启用配方时其契约声明的全部种子动作必须完整出现在 `actions` 中，缺项以 `PLAN_ACTION_INVALID` 拒绝） |
| `conditional` | 可选，声明式配方接入空缺槽时包含 `{ preset, baseSlots, managedInputs }`：记录每个槽是固定值还是随 `callable-check` 结果切到 `wired:preset:recommended` / `install-failed:preset:install-error` 的合法二选一分支，纳入 `planFp` |
| `actions` | 确定性动作数组，见下方动作契约；按阶段顺序 `manifest → dep-install → callable-check → baseline-check → 托管块/登记册（先于常驻入口）与种子 → activation` 排列，纳入 `planFp` |
| `targetBaseline` | 动作目标路径的写前快照（不含仅执行命令的 `dep-install`/`callable-check`/`baseline-check`；包含 `manifest-*` 与 `docs/ARTIFACTS.md`）；纳入 `planFp` 并直接用于执行前整表比对 |
| `planFp` | 除 `planFp` 自身以外全部字段的摘要 |

### `actions`、`render` 与 `execute`

`actions` 的每项至少含 `action`、规范 POSIX 相对 `path`（仓根命令型核验动作 `callable-check` / `baseline-check` 固定 `.`）与 `effect`（`create` / `append` / `replace` / `patch` / `run` / `skip` / `apply` / `noop` / `preserve`）。除 `chmod-exec` 与同路径 `managed-block-write` 及只跑命令的三类动作外，落盘路径全局不重复，且阶段顺序不得倒挂：

| 动作 | 额外字段与语义 |
|---|---|
| `manifest-init` | 新仓最小文件初始化或既有清单文件原位保护；`effect: "create"` 仅限白名单 `package.json`、`pnpm-workspace.yaml`、`tsconfig.json`、`tsconfig.build.json`（均需匹配 `format`、`contentSha256` 及配方结构白名单，`package.json` 另附 `expectedNonDepFp`）；`pyproject.toml` 仅允许 `effect: "preserve"` 并附 `expectedProjectHeaderFp`（缺失时退出 `python-uv-ruff` 配方并记录 `paused`）。检测到 `yarn.lock`/`package-lock.json`/`bun.lock*`/`poetry.lock`/`pdm.lock`/`Pipfile`、`[tool.poetry]`/`[tool.pdm]`、带既有脚本却无 `packageManager`/`pnpm-lock.yaml` 的隐式管理器，或非目标包管理器字段时以 `MANIFEST_MANAGER_CONFLICT` 停下；新建独占写入（`wx`），不覆盖既有文件 |
| `manifest-patch` | 仅对已有 `package.json`（只增缺失的 `packageManager` 与白名单门禁 `scripts`，不覆写既有字段与脚本；冲突脚本报 `MANIFEST_CONFLICT`；无损文本修补保留大整数精度与格式并附 `expectedNonDepFp`）或 `pnpm-workspace.yaml`（只增 `verifyDepsBeforeRun: error`；`packages:` / flow YAML / `---` / 多键等非安全形态自动进 `paused` 并阻断孤立写盘与安装）按字段补缺；执行前核对写前 sha256 与硬链接数 `1` |
| `dep-install` | 唯一按配方去重并剔除已声明包（`package.json` 的 `dependencies`/`devDependencies` 或 `pyproject.toml` 默认同步域 `[project].dependencies` / `[dependency-groups].dev`）后的单次批量安装/同步命令：尚缺包时执行 `uv add --dev` 或 `pnpm add -D <基线版本列表>`；全部已声明但本地 `.venv` / `node_modules/.bin` 对应工具未就绪时降级生成 `uv sync` / `pnpm install`（`packages: []`），**仅当清单已声明且本地工具环境已就绪时才省略**；每份计划至多一条，`retries` 仅限 `0` 或 `1`（网络/离线失败最多重试 1 次）。`installPolicy: "no-install"` 时记 `effect: "skip"` 零执行；`installPolicy: "run"` 失败时前后对比仓内依赖产物（受控有界递归扫描并在目录截断时标 `residualScanIncomplete: true`）写出真实 `residualFiles` 且固定 `rollbackClaim: false`、`partialWritePossible: true`——**绝不宣称自动完全回滚或完全未写入**，随后继续 fail-forward 将对应新增接入槽写为 `install-failed:preset:install-error` |
| `callable-check` | 按配方 `callableSpec` 对去重工具执行 `--version` 核验（`uv run --no-sync <tool> --version` 或 `pnpm exec <tool> --version`，其中 `pytest --version` 隔离插件与 conftest 自动加载），`path` 固定 `.`、`expectExit: 0`。若同轮 `dep-install`（`policy: "run"`）已失败则直接判 `install-failed`，不将残余或仓外同名命令当作 `wired`；失败仅隔离影响 `decides` 所列槽，既有 `existing` 槽绝不降级 |
| `baseline-check` | 对 `wired` 槽分派只读基线命令（从配方单源派生的 `uv run --no-sync ...` 或 `pnpm run <slot>`），`testBaseline: "not-run"` 时标 `effect: "skip"`。Python `pytest` 退出 5 记 `failed (no tests collected)`，TS 零测试仅在退出码为 `1` 且输出 `no test files found` 时记 `failed (ExitCode 1: no test files found)` 与补充 `summaryTag: "not-ready"`（绝不写入 Hook 状态）；基线检查失败如实记录但**不阻断核验也不将已接线槽改回 `install-failed`** |
| `managed-block-write` | `block`（白名单限定对应路径）、完整 `template` 与 `replacements`；所有托管块 `input` 共享解析后的 `commands`，`replacements` 包含确定性 `__GEN__`、`__INPUT__`、Hook 出处/命令/状态或四行固定指针文字（带 `conditional` 时在 `execute` 内按 `resolvedSlots` 物化 `__INPUT__`、`__PRESET_PROVENANCE_LINE__` 与各槽命令/状态） |
| `artifacts-register-write` | `path` 固定 `docs/ARTIFACTS.md`、`block` 固定 `artifacts-register`，必须排在 `resident-discipline` 与生效动作之前。包含前置零写入门禁裁决（`pending`/`declined`/`migration-unsupported-declined`）、`paused`/`broken`/`drift` 整文件保护、POSIX 硬链接/符号链接拒绝、`section3Entries` 严格校验、写前重读防并发（NEW 验证物理不存在；既有文件核对当前字节 sha256 与写前快照一致，不一致则中止不写）、内存统一合并受管区与 Section 3（在表尾示例注释前去重追加并逐字节保留 BOM/混合换行/旧表头/人工行）、以及单次原子写入与读回校验 |
| `seed-copy-if-absent` | `source` 为包内 `templates/` 白名单路径或**本计划 `recipes` 明确启用**的按需配方 `assets/<recipe>/` 源路径及 `sourceSha256`；目标存在时只保留，不存在时校验无符号链接后独占创建 |
| `directory-create-if-absent` | 规划与执行前核验路径安全且非已有文件/符号链接；目录存在时只保留，不覆盖内容 |
| `changelog-init-if-absent` | `path` 固定为 `CHANGELOG.md`，`script` 固定为包内 `templates/changelog.mjs` 与 `sourceSha256`；目标缺失时直接调用受信任包内工具初始化，绝不执行目标仓自有脚本 |
| `git-config-set` | `path` 固定 `.githooks`，`key` 固定 `core.hooksPath`、`value` 固定 `.githooks`、`scope` 固定 `local`；`current` 是出计划时以 `--local --no-includes` 读到的直接本地值，`effectiveCurrent` 是包含 Git includes 与其他作用域后的有效值（未设置均为 `null`）。任一为其他自定义值时 `plan` 退出 1。有效值已是 `.githooks` 时 `effect: noop`，否则 `apply`；计划与执行都要求 `--cwd` 是 Git 实际 worktree 根。必须排在同一计划 `pre-commit-hook` 写入之后，每个计划至多一条 |
| `chmod-exec` | 只在 POSIX 生成，`path` 固定 `.githooks/pre-commit`；`current` 是出计划时的权限位（文件尚不存在为 `null`，新建文件按 `0644` 估算），`mode` 是预计结果（在当前权限位上加 x），目标基线另记权限位与硬链接数。已有执行位时 `effect: noop`。执行 no-op 前也复核权限，多硬链文件一律拒绝。只改权限位，所以允许与同路径的托管块写入并存，但必须排在其后，每个路径至多一条 |

`render --plan` 先校验 `planFp` 完整性、可选 `recipes`/`conditional` 与动作白名单，不渲染篡改或越权计划；全部动作为 `noop`/`preserve`/`skip` 或空动作时输出空字符串，否则列出目标仓、`planFp`、已启用的 `recipes`（若有）、每个动作的具体目标路径/参数/命令/失败归因与条件分支预览、`paused` 暂停项与 `aiItems`。`execute` 依次验证 `plan.repoRoot === repoRoot`、`approved-fp === planFp`、计划自洽、动作白名单、包内模板/种子源哈希、`factsFp` 及 `targetBaseline`（且对全部路径做符号链接、硬链接与目标类型预检），再复用 `--baseline` 或校验内部快照后按顺序执行 manifest 补齐、批量依赖安装（最多重试 1 次）、可调用核验与只读基线检查，在内存物化 `resolvedSlots` 与托管块 spec 后委托 `managed_blocks.mjs write` 并执行种子与生效动作，最后写入 `--execution-out` 或内部保留 `executionPath`（`lazypack-execution/1`）。完整已应用状态（含经 `postManifestFactsFp` 匹配的 `manifest-patch` + `dep-install` 幂等重放）允许幂等重跑且不再触发外部工具；部分漂移或中途失败保留临时证据目录并在错误信息输出目录路径及已完成动作。生效动作的执行语义见 §7，`verify` 与验证结果文件见 §8。

### `slots` 的每一项

| 字段 | 含义 |
|---|---|
| `slot` | `format`、`lint`、`type`、`test` 之一 |
| `origin` | `existing`（项目已有的命令）或 `none`（这个槽没有既有命令）；配方只针对 `none` 槽在 `actions` 生成 Hook 写入配置，不向 `slots` 写入虚假既有来源 |
| `command` | 要写进 Hook 的完整命令。读回记录只采信 Hook 状态为 `wired` 的命令；`missing`、`install-failed`、`n/a` 槽里即使记着命令串，那也只是当时渲染的推荐命令，不作既有命令，`command` 为 `null` |
| `cwd` | 工作目录；命令来自 Hook 记录时为 `.`（原样按仓根执行），没有命令时为 `null` |
| `from` | 出处：既有命令写事实 `id`；读回覆盖时写 hook 槽事实 `id`（即使该槽 `origin` 为 `none`，也指向记录「未接线」的 hook 槽事实）；其余 `none` 为 `null` |
| `needs` | 这个槽依赖的安装动作 `id`；既有命令为空数组 |
| `reason` | 只在 `none` 时出现：`no-existing-command`、`hook-pause:<事实 id>` 或 `judged-not-covered:<事实 id>` |
| `outcomes` | 键是状态词，值是 `{provenance, writeCommand}`；多配方读回时另带 `provenances` 与 `provenanceRecords`，按出处行顺序保留。`existing` 为 `wired` → `wired:existing:pre-existing`、`writeCommand` 为 `true`（Hook 写入这条命令）。没有读回事实的 `none` 是空对象：配方是否补这个槽尚未迁入，计划不预告它最后的状态。有读回事实时，键取 Hook 记录的状态词（含 `none` 槽），`writeCommand` 仅在状态为 `wired` 且有命令时为 `true`。状态词与三段式取自 `managed-blocks.md` §5.6 和 `verification.md` §3.3 |
| `commandSource` | 命令以谁为准：`hook`（读回记录；记录为空命令时也表示这个槽按 Hook 的「未接线」处理）、`scan`（本轮扫描）或 `null`（既没有读回记录也没有扫描命令） |
| `hook` | 读回槽事实的 `{state, provenance, provenances?, provenanceRecords?, status}`；没有对应读回事实时为 `null` |

带 `--readback` 且某个槽有读回事实时，以 Hook 为准：`commandSource` 为 `hook`，`from` 指向 hook 槽事实 `id`，`needs` 为空数组。只有 Hook 状态为 `wired` 时 `command` 才取读回命令（空串写 `null`）、`cwd` 为 `.`、`origin` 为 `existing`；其余状态即使 Hook 里记着命令串也写 `command: null`、`cwd: null`、`origin: none`，并把 `outcomes` 的 `writeCommand` 标为 `false`。`hook.provenance` 逐字保留；多配方时同时保留 `hook.provenances` 与 `hook.provenanceRecords`。不因当前环境或本轮扫描找到同名命令就把 `preset` 改写成 `existing`。同一包管理器的 `pnpm run test` 与 `pnpm test` 视为同一调用（同管理器、同脚本名）：`npm` 省略 `run` 只对 `test` / `start` / `stop` / `restart` 生效（`npm version` 是 npm 自己的命令，不是脚本），`pnpm` / `yarn` 对任意脚本名都允许省略 `run`。不因写法差异停下，命令仍逐字保留 Hook 里的写法。没有对应读回事实的槽保持分槽结果，`commandSource` 为 `scan`（有命令）或 `null`，`hook` 为 `null`。

分槽规则：

1. 有 `coverage` 判断的事实，判断的 `slots` 就是它认领的全部槽，取代按名字的认领。`slots` 为空数组则不认领任何槽，进 `unassigned`（`judged-no-slot:<判断 id>`）。`compliant` 为 `false` 仍不分配，槽上 `reason` 为 `hook-pause:<事实 id>`。有同名脚本、但它的判断没有列这个槽时，槽上 `reason` 为 `judged-not-covered:<事实 id>`，不是 `no-existing-command`，AI 不要把它当成缺口另补命令。不合规的判断不参与冲突检测：同一个槽另有一条命令认领时，槽就用那条命令。
2. 没有判断的事实，按脚本名认领同名的那一个槽（`typecheck`、`type-check` 视为 `type`）；名字不在六个之内则不认领。
3. 同一个槽被两条及以上不同事实认领（不论来自判断还是按名字），`plan` 以退出码 1 停下，stderr 列出该槽、所有认领者和各自来源（判断 id 或「按名字」）。不择一，也没有判断优先于名字的分层。补救分两种：判断对判断，改其中某条判断的 `slots`，去掉这个槽；名字对名字或名字对判断，为某条按名字认领的事实写一条 `coverage` 判断（`slots` 不含这个槽，可以为空数组）。
4. **一条聚合命令覆盖多个槽时，这几个槽的 `command` 都是同一条完整调用，`from` 指向同一条事实。多个槽 `from` 相同即同一条调用，组装 Hook spec 时只跑一次，这是必须项**；证据按槽各记一份（`verification.md` §3.3）。
5. 任何槽的 `command` 都不得是从 `definition` 里拆出来的片段。工具不读 `definition` 的内容，也没有拆分它的代码路径。

## 6. `plan` 的重扫与停止

`plan` 不信任事实文件里 `facts` 段自称的内容：

1. 先核对文件里的 `facts` 与它自带的 `machineFp` 是否自洽，不自洽说明文件被改坏，即停（退出码 1）。
2. 再重新扫描目标仓，与 `machineFp` 比对。不一致说明目标仓自 `scan` 后变了，即停，不写任何文件，错误里逐条列出新增、变化、消失的事实 `id`（退出码 4）。AI 应向用户说明哪条变了，并重新运行 `scan`。
3. 计划里的每个取值都能追到来处：某条事实、某条判断，或回答文件。追不到来处的不能进计划。
4. 带 `--readback` 时重新运行读回，与读回文件的 `machineFp` 比对。不一致说明 Hook 自 `readback` 后变了，即停，不写任何文件，错误里逐条列出变化的读回事实 `id`（退出码 4）。AI 应说明哪条变了并重新运行 `readback`。
5. Hook 记录的槽命令与本轮扫描的槽命令不一致（同一调用只差 `run` 写法除外），Hook 记录为未接线（状态不是 `wired`）而扫描找到命令，或本轮覆盖判断停用了该槽（`hook-pause`）而 Hook 记为已接线，`plan` 退出码 1 停下，不择一，并一次列出全部冲突槽。AI 应停下重新向用户确认，再重新运行 `scan` / `readback` 出计划。
6. 读回状态是 `drift` 或 `broken` 时，`plan` 退出码 1 停下：既不猜测出处，也不按本轮扫描继续，错误里给出 `diff.kind`、`detail` 和能定位时的行号。AI 应把差异位置交给用户裁决，再重新运行 `readback`。

## 7. 调用时机与怎么向用户解释

- `preflight` 在第 1 步最先运行（涵盖包检查、固定层与前置常驻校验）；随后 AI 核验 `aiChecksRequired` 并在未通过时按 `relayHint` 停止。
- `scan` 在第 2 步运行（传 `--items all` 或 `--scope docs-only` 获取全量机器事实）；AI 按 `verification.md` §3.3 与 `document-routing.md` 向 `judgments` 写入 `coverage` / `repo-visibility` / `dissent` 判断，绝不修改 `facts` 与 `machineFp`。
- `readback` 在第 2 步第 7 项运行；结果文件必须写在目标仓外。它是只读的：不执行 Hook，不读 PATH、`.venv/` 或锁文件去改写来源。
- `normalize-answers` 在第 3 步收集用户回答后运行，输出规范 `lazypack-answers/1`；禁止 `--out` 覆盖输入文件。
- `plan` 在第 3 步之后、第 4 步草案之前运行，并带上 `--readback`；若回答含 `answers.setup`（支持声明式 `preset` 与 `artifacts`），同时生成 Step 5.1–5.4 动作、`conditional`、`postManifestFactsFp`、`artifacts-register-write`（自动排在常驻入口之前，单轮即可出 4/4 指针）与 `targetBaseline`；显式两阶段 `stage: "layer0"` + `stage: "resident"` 同样兼容（两份计划与各自基线均需保留并在报告合并）。
- `render --plan` 在整体确认时输出机械动作、暂停项与 `aiItems`（无变更重跑输出空串）；用户确认的 `planFp` 作为 `execute --approved-fp` 唯一批准凭据。
- `execute` 在第 5 步写入时运行，建议始终传 `--rollback-out <rollback.json>` 在写前采集会话内 $S_{\text{pre}}$ 快照；同时传 `--baseline` 或保留返回的内部 `baselinePath` 与 `executionPath` 供 `verify` 使用。若需演练/执行会话内回滚，调用 `restore --cwd <目标仓> --rollback <rollback.json> [--dry-run] [--out <restore.json>]`。
- `verify` 在最后一次正文或元数据修改后运行，带上计划、基线及 `--execution`；仅满足触发条件、前置复核且获显式安全授权时带 `--hook-run authorized`。结果文件（§8）交由第 6 步 `report` 渲染完成报告，AI 在外部补充上下文解释并不得篡改机器渲染事实或把 `ran: false` 说成通过。
- **重跑**：`plan --readback` 会自己重跑一遍读回做核对，读回文件本身仍由第 2 步第 7 项的 `readback` 产出。目标仓已有 lazypack 装好且验证过的 Hook 时，`SKILL.md` 第 2 步第 7 项优先。已有槽的命令和出处以 Hook 记录为准，不因计划把 `preset` 改成 `existing`。两者不一致时 `plan` 退出码 1 停下，重新向用户确认。
- **怎么解释读回结果**：
  - `valid`：说明恢复了哪个配方 `id`、`version`，每个槽的 `<state>:<source>:<reason>`、状态与命令，并指出这些值取自 Hook 字节；本轮扫描只用于核对，不改写来源。
  - `no-provenance`：说明块有效但没有出处行，四个槽按通用既有命令处理（`existing:pre-existing`），不假装是配方恢复的。
  - `absent` / `unmanaged`：说明没有可读回的受管 Hook（分别是没有 Hook 文件、文件里没有托管块），后面的计划全部来自本轮扫描与用户回答。
  - `drift` / `broken`：说明停在什么状态、`diff.kind` 与行号；不向用户展示任何「恢复出来的」值，请用户裁决差异。
- 向用户解释：既有命令原样保留；聚合脚本整条分给它覆盖的槽，没有拆；哪些命令是工具查到的，哪些覆盖判断是 AI 读脚本后的判断（`aiItems`）；`plan` 因事实变化停下时，说明是哪条变了。
- 报告里的「既有命令保留事实」仍按 `verification.md` §3.3 与 §4 的口径写：只有有效调用字符串确实一致才可声称原样保留。

## 8. 验证结果文件（`lazypack-result/1`）

`verify --cwd <目标仓> --plan <plan.json> [--baseline <baseline.json>] [--execution <execution.json>] [--hook-run never|authorized] [--out <result.json>]` 在 `execute` 之后运行，只读目标仓。它先核对 `plan.repoRoot === repoRoot`、计划自洽、`conditional` 与动作白名单，并校验 `--execution`（或内部保留执行记录）中的 `resolvedSlots` 与 `callable-check` 一致（防止事后伪造 `wired`），再按下表写出结果。退出码 `1` 表示 `outcome` 为 `blocked`（结果文件照常写出，stderr 给出一行提示），`0` 表示 `noop`、`partial` 或 `done`，以结果文件的 `outcome` 为准。

| 字段 | 含义 |
|---|---|
| `schema` | 固定为 `lazypack-result/1` |
| `repoRoot` | 核验时目标仓的真实路径，与计划强绑定 |
| `planFp` | 核验的是哪份计划 |
| `answersOrigin` | 从计划带过来的 `origin`；为 `preset` 时报告必须显示「回答来自预置文件」 |
| `outcome` | `done`：计划有待写变更，且全部适用核验通过；`noop`：计划全是 `noop` / `preserve`，且全部适用核验通过；`partial`：其他核验通过，但存在适用的运行时核验而未验证（未授权、证据不全）；`blocked`：已运行核验失败、`dep-install`/`callable-check` 失败、必需核验或条件执行记录缺输入、运行时安全前置不满足，或任一动作落盘终态不符。Hook 不适用或不满足运行时条件时不要求运行时证据 |
| `actions` | 计划里每个动作的落盘或执行终态 `{action, path, effect, status, ok, evidence?}`。受管/种子/生效动作直接看盘面与 Git 配置，Step 5.2–5.4 工具动作核对受验执行记录；任一 `ok` 为 `false` 即 `blocked` |
| `slots` | 原生 Hook 四槽的最终状态 `{slot, state, command, provenance, baseline?, runtime}`，顺序 `format`、`lint`、`type`、`test`。`state` / `command` / `provenance` 取自按执行记录物化后的 Hook 写入动作，Hook 没有出处行时为 `null`；含 `baseline-check` 时另附 `baseline`（含 `status`、`command`、`ran`、`exit` 及可选 `summaryTag: "not-ready"` / `reason`）；计划没有原生 Hook 写入时为空数组 |
| `provision` | 可选，仅当本轮含 Step 5.2–5.4 执行记录时出现，汇总 `{ install?, callable, baseline }` 完整执行事实（含 `install.residualFiles`、`rollbackClaim: false`、`partialWritePossible` 等） |
| `checks` | 收尾核验：固定前三项 `managed-blocks` → `hook-static` → `hook-runtime`；若计划的 `recipes` 启用 `formal-verification` 则强制追加 `formal-static`；若启用 `property-testing` 则追加 `property-static`；若启用 `command-guardrails` 则追加 `guardrails-static`；若计划的 `recipes` 启用 `execution-playbooks` 则强制追加 `playbooks-static`；若计划含 `artifacts-register-write` 则追加 `artifacts-register`。每项至少 `{id, command, cwd, expectExit, exit, ran, status, timedOut}`；没跑的项不省略，写 `ran: false`、`status: "not-run"`、`timedOut: false` 与 `reason`，`blocking: true` 表示缺输入或安全前置失败导致 `blocked` |
| `kept` | 恒为 `null`：`verify` 只读，不产生需要保留的临时证据，结果文件本身就是证据 |

### `checks` 各项

| `id` | 委托谁 | 什么时候跑 | 通过条件 | 专有字段 |
|---|---|---|---|---|
| `managed-blocks` | `managed_blocks.mjs verify --cwd <目标仓> --baseline <基线>` | 给了 `--baseline` 就跑，核对基线里的全部路径；计划含托管块写入却没给基线时不跑并 `blocking: true` | 退出 0 | `files`（基线条目数）、`failures`（`{path, code, reason}`，失败诊断原样来自 `managed_blocks.mjs`） |
| `hook-static` | `verify_hook_install.mjs --cwd <目标仓> --mode new` 或 `existing` | 计划含原生 Hook 写入，或基线含写前已存在的 `.githooks/pre-commit`；基线仅记录故意缺席 Hook 且计划无 Hook 动作时不适用 | 退出 0 且 `code` 为 `CONFIGURED_STATIC_ONLY` | `mode`、`code`、`detail`、`executableBit`（`verified` / `failed` / `not-reached` / `skipped-windows`） |
| `hook-runtime` | `git hook run pre-commit` | 本轮新建或更新 Hook、变更 `core.hooksPath` 或补加执行权限，并且带 `--hook-run authorized`；实跑前另须静态/托管块通过、命令事实无漂移、无计划外 configured hooks | 退出 0 且四槽各有至少一条真实门禁记录 | `invocation`（`verified` / `unverified`：有没有真实 `[lazypack]` 门禁证据）、`gate`（`passed` / `failed` / `unverified`）、非零退出时的 `detail` |
| `property-static` | 按契约匹配 `--allow-unconfigured`，只执行包内脚本，记录实际 argv 和目标仓契约命令 | 计划启用 `property-testing` 时强制运行 | 静态检查成功；未运行生成测试 | `UNCONFIGURED` 表示未配置用例 |
| `guardrails-static` | 按契约匹配 `--verify-static`，只执行包内脚本，记录实际 argv 和目标仓契约命令 | 计划启用 `command-guardrails` 时强制运行 | 目录/锁文件合法且内置自检全部通过；不执行目标仓脚本 | `detail` 输出 `GUARDRAILS_STATIC_OK` 与锁状态 |
| `formal-static` | 匹配正式配方契约中 `--allow-unmodeled` 的命令和预期退出码，解析到包内受信任的脚本 | 计划启用 `formal-verification` 时强制运行；不启动 Java | 退出码符合契约且无超时或启动错误，否则阻断 | `detail` 中 `UNMODELED` 仅表示只有 README，没有模型验证证据 |
| `playbooks-static` | 包内受信任 `assets/execution-playbooks/scripts/check_playbooks.mjs --root <目标仓> --json` | 计划在 `recipes` 中启用 `execution-playbooks` 时强制运行（且计划校验保证完整种子集在场） | 退出 0 且 `ok: true` | `failures`（违规诊断数组 `{code, location, message}`） |
| `artifacts-register` | `inspectArtifactsRegisterEndState`（读回受管区+Section 3 与写前基线） | 计划包含 `artifacts-register-write` 时强制运行 | `status` 为 `create`/`replace`/`update`/`noop` 且 `ok: true` | `failures`（含 `ARTIFACTS_REGISTER_MISMATCH`） |

- **`--baseline` 必须是 `execute` 用过的那一份。** 工具先核对基线里的原始快照（`exists`、`originalSha256`，`write` 从不改这两项）与计划的写前 `targetBaseline` 逐路径一致，不一致退出 1 且不出结果文件；`managed_blocks.mjs verify` 再用基线里的原始块外字节与写后预期哈希核对盘面。写后另取的快照、别的计划的基线都过不了，这就是「保留写前基线以防自证」。
- **`hook-static` 的模式**由写前基线决定：基线里 Hook 原本不存在（本轮新建）用 `new`，否则 `existing`；没有基线时按计划里 Hook 写入动作的 `effect`（`create` 为 `new`）。`verify_hook_install.mjs` 本身不改：读原始字节查 shebang、CR、唯一完整起止标记与正文 `fp`、路径安全，非 Windows 查当前用户执行位，并以 `git config --null` 读实际生效的 Hook 路由。Windows 没有可执行位，`executableBit` 记 `skipped-windows`。
- **`hook-runtime` 的触发与安全前置**按计划与基线判断：Hook 写入动作的 `effect` 不是 `noop`、本轮新建 Hook、`git-config-set` 不是 `noop`，或 `chmod-exec` 不是 `noop`。不满足时不跑（`触发条件不满足`），且不影响 unchanged 计划的 `noop`；满足但没带 `authorized` 时不跑并记 `partial`。带授权后仍先直接基于受验 `execution` 核验前置依赖安装与全部 `callable-check` 均通过（缺失 `execution` 或 `install`/`callable` 未通过时均以 `blocking: true` 记 `RUNTIME_PREREQUISITE_FAILED` 拒绝实跑）、`managed-blocks` 与 `hook-static` 通过（未通过时同样以 `blocking: true` 阻断）、重扫既有命令与 `postManifestFactsFp ?? factsFp` 一致，并读取有效 `hook.pre-commit.command` 列表；静态失败、命令定义漂移、额外 configured hooks 或路由漂移都记 `ran: false` 且 `blocking: true` 并禁止 Git 实跑。实跑时两路输出合并后只匹配模板真实的 Running、passed/failed、reuse、skip、block 及 fail-closed 记录（每槽最多 20 行），任意 `[lazypack] <slot>:` 前缀不算证据。退出码非 0 且有真实证据时 `invocation: verified`、`gate: failed`；Git 本身失败且没有真实证据时 `invocation`、`gate` 都是 `unverified`，并保留 stderr/stdout 诊断，不能写成门禁失败。退出 0 但四槽证据不全时两者都是 `unverified`，`outcome` 为 `partial`。超过 10 分钟未结束按失败记（`timedOut: true`）。CLI 摘要按各 check 的 `status` 分别统计通过、失败、未验证与未运行。
- **`slots[].runtime`**：实跑过是 `{ran: true, reached, lines}`；没实跑是 `{ran: false, reached: null, lines: []}`。

### `actions[].status`

| 动作 | 通过时的 `status` | 不通过的 `status` |
|---|---|---|
| `manifest-init` | `created`（匹配 `contentSha256`；同轮 `dep-install` 写入 `package.json` 时核对 `expectedNonDepFp` 保护全部非依赖字段）或 `preserved`（按写前 `sha256` 校验不变；`pyproject.toml` 经同轮 `uv add --dev` 修改时核对 `expectedProjectHeaderFp`） | `absent`、`mismatch` |
| `manifest-patch` | `patched`（匹配 `expectedSha256`；同轮 `dep-install` 修改同一 `package.json` 时核对 `expectedNonDepFp` 保护全部非依赖字段）或 `noop`（按写前 `sha256` 校验不变；同轮 `dep-install` 运行时核对 `expectedNonDepFp`） | `absent`、`mismatch` |
| `dep-install` | `installed`（`policy: "run"` 退出 0）或 `skipped`（`policy: "no-install"`） | `failed`（附真实 `residualFiles` 与 `rollbackClaim: false`、`partialWritePossible: true`）或 `not-executed` |
| `callable-check` | `wired`（退出 0 且前序安装未失败） | `install-failed` 或 `not-executed` |
| `baseline-check` | 已运行的真实结果 `passed` / `failed` / `failed (no tests collected)` / `failed (ExitCode 1: no test files found)`（不因门禁自身失败而阻断），或因 `effect: "skip"` / 工具未就绪跳过的合法 `not-run` | 未运行且非预期跳过 `not-run`、`not-executed`，或超时/启动失败导致无退出码 |
| `managed-block-write` | `applied`：块内容与按执行记录物化后的计划一致，块外字节与写前基线一致 | `mismatch` |
| `artifacts-register-write` | `create` / `replace` / `update` / `noop`：受管区、`header.input`、表尾 Section 3 登记项与写前块外内容均符合计划预期，且 `nlink === 1` | `absent`、`mismatch`、`error` |
| `seed-copy-if-absent` | `present`；`effect: create` 时必须仍与包内源逐字节相同，`preserve` 允许本地修改（`evidence.matchesSource` 如实记录） | `absent`；本轮新建后内容漂移为 `mismatch` |
| `directory-create-if-absent`、`changelog-init-if-absent` | `present` | `absent` |
| `git-config-set` | `set`：有效值等于计划值，且直接本地值仍是批准值或已收敛到计划值（`evidence.current` / `local`） | `unset`、`different`，或直接本地值出现第三值时 `ok: false` |
| `chmod-exec` | `executable`：权限与批准的终态一致（`evidence.mode`） | `not-executable`、`mode-mismatch`、`multiply-linked`、`absent` |
| 任一动作核对时路径越界、遇符号链接或 git 读不到 | — | `error`（`evidence.error`） |

第 6 步完成报告里的状态、命令、退出码、预置提示与恢复清单都由 `report`（§10）基于本文件渲染；AI 只在外部补充解释和下一步建议，不得把 `ran: false` 说成通过。

## 9. 会话内三态恢复（`lazypack-rollback/1` 与 `lazypack-restore/1`）

`execute --rollback-out <rollback.json>`（以及 `execute` 中途失败时自动保留在证据目录下的 `rollback.json`）记录写前磁盘字节与 Git 配置状态 $S_{\text{pre}}$ 及写后状态 $S_{\text{agent}}$（schema: `lazypack-rollback/1`）；调用 `setup_helper.mjs restore --cwd <目标仓> --rollback <rollback.json> [--dry-run] [--out <restore.json>]` 执行第 5.9 步三态核对恢复并输出 `lazypack-restore/1`：

| 字段 | 含义 |
|---|---|
| `schema` | `lazypack-rollback/1`（快照） / `lazypack-restore/1`（恢复报告） |
| `outcome` | `restored-clean`（工作树与 `core.hooksPath` 均净还原，且无依赖残余）、`restored-with-residuals`（存在非空目录或包管理器环境残留）、`partial-conflict`（至少一项文件/目录/Git 配置出现 `conflict-preserved`、`unrestorable` 或 `error`，`restore` 退出码 `1`） |
| `completeRollbackClaim` | **恒为 `false`**，严禁任何环节对外宣称自动完全回滚 |
| `files[]` / `directories[]` | 逐项三态结果（仅在 $S_{\text{curr}} == S_{\text{agent}}$ 时还原 $S_{\text{pre}}$ 原字节或删除新建文件/空目录，写后手改返回 `conflict-preserved`；POSIX 硬链接或跨仓越界均拒绝破坏） |
| `gitHooksPath` | `{ status: 'restored'|'not-modified'|'conflict-preserved', restoredTo? }`；仅当直接本地恰好唯一且 `--includes` 有效值均等于代理写入值 `.githooks` 时恢复原本地配置 |
| `residualPaths` / `manualCleanupHints` | 非空目录、`node_modules/`、`.venv/`、`dep-install` 残留（单文件未修改的 `pnpm-lock.yaml` 等随 `files` 安全删除，其余保留）及精确人工清理指导；绝不给出全局 `git reset` / `git clean` |

## 10. 诚实完成报告（`lazypack-report/1`）

`setup_helper.mjs report --result <result.json> [--result ...] [--plan <plan.json>] [--preflight <preflight.json>] [--rollback <rollback.json>] [--restore <restore.json>] [--format markdown|json] [--out <report.md>]` 从同一目标仓的一份或多份 `lazypack-result/1` 聚合构建模型 `lazypack-report/1` 并渲染结构化报告：

- **四态优先级与来源标示**：按 `blocked > partial > done > noop` 合并 `outcome`；任一输入 `answersOrigin === "preset"` 时显式输出「回答来自预置文件（仅用于测试演练，不代表用户交互确认）」。
- **核验与基线真值**：完整列出 `checks[]` 每项的 `command`、`expectExit`、`exit`、`ran` 与 `status`，绝不省略 `ran: false` 项；区分 Python `pytest` exit 5（`正常收集且无用例（exit=5）`）与 Vitest `not-ready` 补充标签；出现 `install-failed` 槽位时输出阻断风险告警，出现 `paused` 项时注明「保持受保护原样，本轮未做修改或删改」，全已有工具时显式说明省略配方出处。
- **激活与恢复边界**：分别给出 Hook 静态就绪 vs 运行时验证状态、新克隆启用命令，以及三态恢复与残留路径摘要（含 `rollbackClaim=false`）；`--out` 同样受目标仓外与禁止覆盖任一输入文件保护。
