# setup 管线：文件格式与入口用法

本文说明 `scripts/setup_helper.mjs` 读写的文件格式，以及 AI 在 setup 流程里怎么调用它。格式是逐步迁入的：一次迁一个步骤，没迁到的步骤仍按 `SKILL.md` 的写法执行，新旧并存。本文只写已经落地的部分，没迁入的部分写「尚未迁入」。本文建立之后以它为准。

## 1. 已迁入的范围

| 项 | 阶段 | 说明 |
|---|---|---|
| 第 2 步第 4 项：既有质量门禁命令 | `scan`、`plan` | 探测根 `package.json` 的全部脚本，把完整调用原样分给槽；不读 `definition` 拆命令 |
| 第 2 步第 7 项：受管 Hook 出处读回 | `readback`、`plan --readback` | 只读读回 `.githooks/pre-commit` 的受管块与出处行，输出 `covers [7]` 的事实文件；`plan` 以 Hook 记录覆盖扫描命令 |
| 第 5 步第 5、7 项：托管块 spec 与常驻入口 | `plan`、`render`、`execute` | 从 `answers.answers.setup` 确定性组装托管块 spec、固定指针和缺省种子动作；由计划指纹绑定并委托 `managed_blocks.mjs` 写入 |

本切片只把上述类别交给工具。事实文件与计划文件的 `covers` 写明了哪些类别已经归管线；第 5 步第 6 项 `docs/ARTIFACTS.md` 的 Section 3 登记仍由 `SKILL.md` 的专用契约处理，`doc_helper.mjs` 与文档迁移计划并列不动。`verify` 尚未迁入。

托管块 spec 的 `gen`、`input`、模板 `src`、留存基准 `retentionSrc`、出处行、shell 单引号转义、严格依赖状态采样和四行固定指针省略/保留均由包内入口派生；AI 不再手写这些值。Hook 槽位优先保留解析后的既有门禁命令，仅对空缺槽位采用配方回答；独立无标记纪律文档进入 `PAUSE` 跳过写入，不强制追加。

「整体确认」在有待写变更时由 `render` 输出固定格式清单；无动作计划或无变更重跑输出空串实现零确认。`execute` 强绑定目标仓 `repoRoot` 与计划 `planFp`，在计划完整性、动作白名单、包内模板/种子源、既有命令事实或目标基线漂移时先阻断，不写目标仓。

## 2. 入口

```
node scripts/setup_helper.mjs scan --cwd <目标仓> [--out <facts.json>]
node scripts/setup_helper.mjs readback --cwd <目标仓> [--out <readback.json>]
node scripts/setup_helper.mjs plan --cwd <目标仓> --facts <facts.json> --answers <answers.json> [--readback <readback.json>] [--out <plan.json>]
node scripts/setup_helper.mjs render --plan <plan.json>
node scripts/setup_helper.mjs execute --cwd <目标仓> --plan <plan.json> --approved-fp <planFp> [--baseline <baseline.json>]
```

- 只用 Node 标准库。路径相对 skill 目录。
- `--cwd` 必填，不再默认当前目录。`scan`、`readback`、`plan`、`execute` 不带它退出 2；不带子命令也退出 2 并打印用法；`--help` 退出 0。
- 事实、回答、读回、计划文件及可选 `--baseline` 都写在**目标仓之外**，放系统临时目录下本次运行专用的子目录（先取真实路径再用）。运行目录由 AI 在运行前建好，工具不会替它建。`--out` 的目录不存在时退出 3，不写任何东西；`--out` 落在目标仓内也退出 3。不带 `--out` 时 JSON 打印到标准输出。`readback` 只读目标仓，不写任何目标仓文件，也不执行 Hook。
- 运行成功后由 AI 删除这些文件；执行期间失败时 `execute` 会保留本次临时证据目录并在错误信息中输出 `已完成动作` 与 `恢复证据目录` 路径。文件内容不贴进报告正文。
- `render` 在有待写变更时输出固定确认清单，无动作或全 `noop`/`preserve` 重跑输出空字符串；`execute` 必须带 `--cwd`、`--plan`、`--approved-fp`，可选传 `--baseline <baseline.json>` 复用写前原始基线；`verify` 仍尚未迁入并以退出码 2 拒绝。

退出码：

| 码 | 含义 |
|---|---|
| `0` | 成功 |
| `1` | 输入或内容有错：文件读不到或不合法、事实或读回文件自身被改坏（`facts` 与自带的 `machineFp` 对不上）、判断或回答不合格、同槽冲突、Hook 与扫描命令不一致、`package.json` 读取失败 |
| `2` | 用法错误：缺 `--cwd`、缺 `--facts`/`--answers`、没有子命令、未知命令、调用了尚未迁入的命令 |
| `3` | 输出路径不安全 |
| `4` | 目标仓的既有命令或受管 Hook 自上次 `scan`/`readback` 以来变了，不出计划、不写文件 |

## 3. 事实文件（`lazypack-facts/1`）

| 字段 | 含义 |
|---|---|
| `schema` | 固定为 `lazypack-facts/1` |
| `scope` | 目前只支持 `full`。`docs-only` 尚未迁入 |
| `covers` | 本次由工具探测的 `SKILL.md` 第 2 步项号：`scan` 输出 `[4]`，`readback` 输出 `[7]`。没列出的项仍由 AI 按 `SKILL.md` 探测 |
| `facts` | 工具查到的事实，按 `id` 的码点升序 |
| `judgments` | AI 的判断。`scan` 输出空数组，由 AI 追加 |
| `machineFp` | `facts` 段的摘要，不含 `judgments` |

摘要一律是 SHA-256 的十六进制全长，输入按 `managed-blocks.md` §3.2 的规范序列化（键按码点升序、紧凑无空白、UTF-8）。注意：§3.2 里给块头 `input` 用的是前 16 位，管线文件用全长。

### `facts` 的每一项

| 字段 | 含义 |
|---|---|
| `id` | 稳定标识，同一仓库两次扫描相同，如 `cmd:package.json#scripts.test` |
| `item` | 来自第 2 步第几项：`4`（`scan`）或 `7`（`readback`） |
| `kind` | `existing-command`（`scan`）、`hook-managed-block` 或 `hook-slot`（`readback`）。其余种类尚未迁入 |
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
| `about` | 针对哪条事实的 `id`。非 `null` 时必须是现有事实的 `id`（含 `repo-visibility`）。`coverage` 不能为 `null`；`dissent` 可以为 `null`，用于针对管线外发现的异议 |
| `kind` | 目前接受 `coverage`、`dissent`、`repo-visibility`。其余尚未迁入，会被拒绝 |
| `value` | 随 `kind` 而定 |
| `source` | 固定为 `ai` |
| `basis` | 依据：读了哪个文件哪一处、按哪条口径，如 `references/verification.md §3.3` |

`plan` 目前只读 `coverage`；`dissent` 与 `repo-visibility` 只校验形状并计入 `judgmentsFp`，不影响 `slots`。每条事实最多一条 `coverage` 判断。

`coverage` 的 `value` 是 `{slots, compliant}`：

- `slots` 是这条既有命令认领的全部槽，`format`、`lint`、`type`、`test` 的不重复子集。空数组表示这条命令不认领任何槽。
- `compliant` 是它是否满足 `verification.md` §3.3 的「失败传播且输出归属清晰」。这两点要读懂脚本才能判，所以由 AI 判断；口径读自 §3.3 和配方卡片，不在工具里另写一份。
- AI 判断聚合脚本覆盖范围时，只看脚本是否确实覆盖，不能只凭 `test`、`check` 等脚本名推断。
- 有 `coverage` 判断的事实，判断的 `slots` 取代按名字的认领。`compliant` 为 `false` 表示 Hook PAUSE：这条事实不分配任何槽。

AI 只写 `judgments` 段，不改 `facts`，不改 `machineFp`。AI 对某条事实有不同看法时，加一条 `dissent` 备注，由用户裁；用户裁决前按工具查到的值走。

## 4. 回答文件（`lazypack-answers/1`）

| 字段 | 含义 |
|---|---|
| `schema` | 固定为 `lazypack-answers/1` |
| `origin` | `interactive`（AI 按用户当轮的回答记录）或 `preset`（测试预置） |
| `answers` | 对象，键是问题标识，如 `3.A.retention`、`3.B.preset`；第 5 步动作迁入时增加 `setup` 对象，见下方契约 |
| `rulings` | 用户对异议的裁决，数组，每项必须是对象，含字符串 `judgment` 与布尔 `adopt`，否则退出 1；可省略 |

每道题的值有三种状态：没有问 `{"asked": false, "reason": "…"}`；问了、用户还没答 `{"pending": true}`；答了则是该题自己的字段。

`plan` 校验这份文件的形状，把它的摘要记入 `answersFp`、把 `origin` 带进计划；若存在 `answers.setup`，还会校验其装配输入并从中生成 `actions`，但不把 AI 自由文本当成动作。预置回答只给测试用，报告必须如实显示「回答来自预置文件」。

### `answers.setup`（第 5 步第 5、7 项）

当本轮需要执行质量门禁/纪律产物装配时，回答文件可含 `answers.setup`：

| 字段 | 含义 |
|---|---|
| `residentEntry` | 常驻入口路径，默认 `AGENTS.md`；仅限 `AGENTS.md` 或 `CLAUDE.md`（防止与 Layer 0 路径冲突或破坏指针相对路径） |
| `retention` | 已按留存正文裁定的对象、`null`，或待答态（`{pending: true}` / `{mode: "pending"}` / `{asked: false, ...}`）；非对象或缺少必填键的残缺对象直接退出 1。待答或 `null` 时省略 `roles.md` §3 与 `retention` input，不假定 `decisions-only`；已裁定对象的 `retentionSrc` 由工具从随包 `references/retention-sections.md` 派生 |
| `preset` | 单配方对象，含合规 `id`、SemVer `version`、可选 `presetSrc` 与齐全四槽 `state/command/provenance`（均按严格枚举与读回语法校验，`wired` 时命令不得为空）；未采纳配方时为 `null`（若存在既有命令槽则仍生成无出处行的 Hook，否则不生成 Hook spec） |
| `hookManager` | 可选，`native`（默认）、`existing-manager`、`paused` 或 `none`；非 `native` 时不生成 `.githooks/pre-commit` 动作，保留既有管理器或暂停现状 |
| `stage` | 可选，`all`（默认）、`layer0`（只生成 Layer 0 与种子动作）或 `resident`（只读取当前磁盘依赖状态并生成常驻入口动作） |

回答文件仍放目标仓之外；`setup` 只描述已确认的输入，不是可由 AI 自由扩展的动作清单。

## 5. 计划文件（`lazypack-plan/1`）

| 字段 | 含义 |
|---|---|
| `schema` | 固定为 `lazypack-plan/1` |
| `repoRoot` | 出计划时目标仓的真实路径；仅供执行时核对，不写入目标仓 |
| `factsFp` | 出计划时重新扫描得到的摘要 |
| `judgmentsFp` | `judgments` 段的摘要，数组先按 `id` 的码点升序排列 |
| `answersFp` | 回答文件整体的摘要 |
| `answersOrigin` | 从回答文件带过来的 `origin` |
| `docPlanFp` | 文档迁移计划的 `planFp`；目前恒为 `null`。文档迁移仍走 `doc_helper.mjs`，两份计划并列不合并 |
| `covers` | 本计划覆盖的类别，固定顺序为 `gate-slots` → `managed-blocks`（有 `managed-block-write` 时）→ `seeds`（有种子/目录/CHANGELOG 动作时）；两者可共存 |
| `readbackFp` | 读回文件的 `machineFp`；没传 `--readback` 时为 `null` |
| `hooks` | 受管 Hook 状态事实的摘要 `[{from, path, state, preset|presets}]`；没传读回文件时为空数组 |
| `slots` | 四个门禁槽各自的决定，顺序 `format`、`lint`、`type`、`test` |
| `unassigned` | 没有分到任何槽的既有命令：`{from, reason}`，`reason` 为 `hook-pause`、`judged-no-slot:<判断 id>`、`no-slot-name` 或 `unsafe-name` |
| `aiItems` | 依赖 AI 判断的条目：全部 `coverage` 判断的 `id`，仅用于清单解释，不得增删机械动作 |
| `paused` | 被保护跳过未入 `actions` 的受管目标 `[{path, block, state}]`（无标记独立文件为 `paused`，标记损坏或符号链接为 `broken`） |
| `actions` | 确定性动作数组，见下方动作契约；路径唯一无冲突，动作顺序即写入顺序，纳入 `planFp` |
| `targetBaseline` | 动作目标路径的写前快照（缺失、文件 sha256 与块外期待摘要、目录）；纳入 `planFp` 并直接用于执行前整表比对 |
| `planFp` | 除 `planFp` 自身以外全部字段的摘要 |

### `actions`、`render` 与 `execute`

`actions` 的每项至少含 `action`、规范 POSIX 相对 `path`（全局不重复）与 `effect`（`create` / `append` / `replace` / `noop` / `preserve`）：

| 动作 | 额外字段与语义 |
|---|---|
| `managed-block-write` | `block`（白名单限定对应路径）、完整 `template` 与 `replacements`；所有托管块 `input` 共享解析后的 `commands`，`replacements` 包含确定性 `__GEN__`、`__INPUT__`、Hook 出处/命令/状态或四行固定指针文字 |
| `seed-copy-if-absent` | `source` 为包内 `templates/` 白名单路径及 `sourceSha256`；目标存在时只保留，不存在时校验无符号链接后独占创建 |
| `directory-create-if-absent` | 规划与执行前核验路径安全且非已有文件/符号链接；目录存在时只保留，不覆盖内容 |
| `changelog-init-if-absent` | `path` 固定为 `CHANGELOG.md`，`script` 固定为包内 `templates/changelog.mjs` 与 `sourceSha256`；目标缺失时直接调用受信任包内工具初始化，绝不执行目标仓自有脚本 |

`render --plan` 先校验 `planFp` 完整性与动作白名单，不渲染篡改或越权计划；全部动作为 `noop`/`preserve` 或空动作时输出空字符串，否则列出目标仓、`planFp`、每个动作的具体目标路径/参数/命令预览、`paused` 暂停项与 `aiItems`。`execute` 依次验证 `plan.repoRoot === repoRoot`、`approved-fp === planFp`、计划自洽、动作白名单、包内模板/种子源哈希、`factsFp` 及 `targetBaseline`（且对全部路径做符号链接与目标类型预检），再复用 `--baseline` 或校验内部快照后委托 `managed_blocks.mjs write` 并顺序执行种子动作。完整已应用状态（含块外字节与种子内容完全吻合）允许幂等重跑；部分漂移或中途失败保留临时证据目录并在错误信息输出目录路径及已完成动作。`verify` 与验证结果文件尚未迁入。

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

- `scan` 在第 2 步第 4 项运行；随后 AI 读事实里每条聚合脚本的 `definition`，按 §3.3 写 `coverage` 判断。
- `readback` 在第 2 步第 7 项运行；结果文件必须写在目标仓外。它是只读的：不执行 Hook，不读 PATH、`.venv/` 或锁文件去改写来源。
- `plan` 在第 3 步回答之后、第 4 步草案之前运行，并带上 `--readback`；若回答含 `answers.setup`，同时生成 `actions` 与目标基线。第 4 步的槽位解释取自 `slots[].command`，托管块 spec 不再由 AI 手工组装。若第 5.1–5.4 步修改了 `package.json` 或得出 `install-failed`，必须以最新仓库事实与实测槽位状态重新运行 `scan`、`plan` 与 `render`，待用户确认新 `planFp` 后再调用 `execute`。
- 同轮运行第 5.6 步写入 `docs/ARTIFACTS.md` 时，第 5.5 步应使用 `stage: "layer0"` 先写 Layer 0 与种子；完成 §5.6 登记册写入与核验后，再以 `stage: "resident"` 运行一次 `plan`/`execute` 采样最新盘面生成常驻入口的四行固定指针。
- `render --plan` 在整体确认时输出机械动作、暂停项与 AI 判断依赖（无变更重跑输出空串）；用户确认的计划指纹作为 `execute --approved-fp` 的唯一批准凭据。
- `execute` 在第 5 步写入时运行（建议传入第 2 步以 `managed_blocks.mjs snapshot` 采集的原始 `--baseline`，以便末尾 `managed_blocks.mjs verify` 校验写前块外字节）；若目标仓、计划完整性、包内源、既有命令或目标基线发生变化，先停下重出清单。`docs/ARTIFACTS.md` Section 3 仍按第 6 项专用流程执行。
- **重跑**：`plan --readback` 会自己重跑一遍读回做核对，读回文件本身仍由第 2 步第 7 项的 `readback` 产出。目标仓已有 lazypack 装好且验证过的 Hook 时，`SKILL.md` 第 2 步第 7 项优先。已有槽的命令和出处以 Hook 记录为准，不因计划把 `preset` 改成 `existing`。两者不一致时 `plan` 退出码 1 停下，重新向用户确认。
- **怎么解释读回结果**：
  - `valid`：说明恢复了哪个配方 `id`、`version`，每个槽的 `<state>:<source>:<reason>`、状态与命令，并指出这些值取自 Hook 字节；本轮扫描只用于核对，不改写来源。
  - `no-provenance`：说明块有效但没有出处行，四个槽按通用既有命令处理（`existing:pre-existing`），不假装是配方恢复的。
  - `absent` / `unmanaged`：说明没有可读回的受管 Hook（分别是没有 Hook 文件、文件里没有托管块），后面的计划全部来自本轮扫描与用户回答。
  - `drift` / `broken`：说明停在什么状态、`diff.kind` 与行号；不向用户展示任何「恢复出来的」值，请用户裁决差异。
- 向用户解释：既有命令原样保留；聚合脚本整条分给它覆盖的槽，没有拆；哪些命令是工具查到的，哪些覆盖判断是 AI 读脚本后的判断（`aiItems`）；`plan` 因事实变化停下时，说明是哪条变了。
- 报告里的「既有命令保留事实」仍按 `verification.md` §3.3 与 §4 的口径写：只有有效调用字符串确实一致才可声称原样保留。
