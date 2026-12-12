---
name: lazypack-setup
description: >-
  Compiles project-layer engineering discipline from lazypack-discipline fixed layer (0.7.0)
  after Matt Pocock skills setup. Probes repository, asks only necessary unknowns, confirms
  changes once, generates six managed artifacts with fingerprint protection, and seeds the
  vendored changelog tool, the report-layer checker, plus CHANGELOG.md skeleton (all
  unmanaged, preserve-existing).
---

# /lazypack-setup

把 `lazypack-discipline` 的项目层纪律编译并装配到目标仓库中。本 Skill 是用户显式调用的 Prompt-driven skill，不在目标仓库安装常驻 CLI、常驻服务或 YAML 状态层。

支持按需进入文档整理子流程（`/lazypack-setup --docs-only` 或用户表达“整理文档归属”时），无需强行重跑包管理器探测、Hook 接线与依赖安装。

---

## 核心原则

1. **地基先行 (V06=B)**：在 `setup-matt-pocock-skills` 之后运行；严格执行前置双检，未就绪则零写入并提示接力。
2. **少问多探 (V04=NEEDED)**：仓库已有事实绝不重复询问；必要未知附带推荐答案与探测缺失原因，默认零问。
3. **单次整体确认 (V05=YES)**：所有文件改动、托管区 diff、脚本/配置/权限副作用一次性呈现，用户整体确认后写盘；无变化重跑为 no-op，不再提示确认。
4. **保护已有修改 (V08=FINGERPRINT, V09=B, V10=PRECISE)**：无标记既有文件暂停该文件并汇报待裁；托管区用指纹检测人工修改与升级；块外内容字节不变；无关脏工作区不阻塞。
5. **诚实报告门禁 (V14=A, V15=A)**：区分 setup 完成、命令接线、命令运行、Hook 激活与检查通过；缺命令不虚构，不谎称门禁已生效。
6. **原位保留优先 (PRESERVE-FIRST)**：文档归属整理默认采用 `preserve-existing`；确需物理迁移时必须取得基于计划指纹的单次整体确认，通过确定性 Helper 保证出站/入站链接重写与应用层补偿回滚，不宣称系统级抗崩溃原子性。

---

## 执行流程

### 第 1 步：前置双检 (Pre-flight Double Check)

**确定性前置入口**：先在 target 目录外运行一次只读前置双检（同时内含在本 skill 目录运行 `node scripts/package_manifest.mjs check` 的包完整性与固定层快照校验，详见 [references/setup-pipeline.md](references/setup-pipeline.md)）：

```bash
node <lazypack-setup目录>/scripts/setup_helper.mjs preflight --cwd <目标仓> [--scope full|docs-only] [--out <preflight.json>]
```

- **包完整性与固定层**：退出码非 0 或 `packageIntegrity.ok === false` 时**立即停止、零写入目标仓**，原样输出 `FAIL` 行并说明 skill 安装不完整、需重新安装（不得从网络或别处补取文件后继续）。
- **可判定前置核验（均 `ok === false` 时阻断、退出码 `1` 并保持零写入）**：目标目录存在且可写；目标为独立 Git 工作树根（禁止落在父 Git 子目录或存在未授权越界条件）；`full` 模式下另核验 `docs/agents/issue-tracker.md` 非空且含标题外正文，以及常驻入口（`CLAUDE.md` 优先于 `AGENTS.md`）`## Agent skills` 作用域内存在有效指向（遵循 [references/verification.md](references/verification.md) §1）；`--scope docs-only` 快速入口允许在具备 Git 根与文档目录时跳过包管理器与工具依赖核验直接进入文档梳理。
- **AI 语义核验与失败接力**：若 `preflight` 返回 `aiChecksRequired`（例如 `issue-tracker-substantive`），AI 需只读核验该正文是否确为实质性 tracker 说明而非空模板/占位句。任一项未通过均**立即停止、严禁写入任何文件**，向用户输出 `relayHint` 接力提示（核心句：`请先运行 /setup-matt-pocock-skills 完成前置配置，再运行 /lazypack-setup。`）。

---

### 第 2 步：项目只读探测 (Probing)

**严格禁止在确认前执行任何外部包管理器、构建工具或项目测试脚本**（如 `uv sync --check` 或 pytest 收集）。先调用确定性只读扫描与读回收集机器事实（全部标记 `source: "machine"`，AI 严禁改动 `facts` 或 `machineFp`）：

```bash
node <lazypack-setup目录>/scripts/setup_helper.mjs scan --cwd <目标仓> --items all [--scope full|docs-only] --out <facts.json>
node <lazypack-setup目录>/scripts/setup_helper.mjs readback --cwd <目标仓> --out <readback.json>
```

管线与 AI 的分工如下（探测规则详情见 [references/setup-pipeline.md](references/setup-pipeline.md) §3）：

1. **Git 根与工作区**：`scan` 只读探明 `.git`、worktree 根、HEAD、`core.hooksPath`（`--local --no-includes` 与 `--includes`）、本地分支状态与目标拟写路径变更状态。
2. **常驻规则入口**：`scan` 探测 `CLAUDE.md` 与 `AGENTS.md` 存在性并按 `CLAUDE.md` 优先选定入口；双文件并存时 AI 应在报告中注明双文件现状。
3. **语言、包管理器与支持矩阵优先级**：`scan` 只读采集 `package.json`/`pyproject.toml`/`Cargo.toml`/`go.mod` 与 lockfile 信号并按单一配方口径计算支持矩阵优先级（[presets/python-uv-ruff.md](presets/python-uv-ruff.md) §2 与 [presets/ts-biome-vitest.md](presets/ts-biome-vitest.md) §2）；证据冲突受限报告、不默认迁移管理器。无清单新仓中，仅当用户显式选择 TypeScript 时进入 TS 优先级 6 新仓模板分支（不猜语言、不因无清单误退出），缺对应清单或管理器绝不改写仓库已有其他有效门禁。
4. **既有质量门禁命令**：`scan` 探测根 `package.json` 全部脚本完整调用（不拆 `definition`）；AI 读取聚合脚本 `definition`，按 [verification.md §3.3](references/verification.md#33-门禁命令规范执行边界与缓存授权) 将 `coverage`（`slots`/`compliant`）或异议 `dissent`（固定 `source: "ai"`）写入 `facts.json` 的 `judgments`，并在第 3 步后带 `--readback` 交 `plan` 分槽。工具未查到的仓外/子项目命令按 §3.3 只读查找并在确认清单中单列；向用户说明命令原样保留、事实变更指明条目。
5. **既有变异测试配置**：`scan` 检查 `stryker.conf.*`/`.stryker.conf.json`、`pyproject.toml` `[tool.mutmut]` 与 `setup.cfg` `[mutmut]` 存在性；已有配置一律原样保留。
6. **既有 Hook 管理器**：`scan` 探测 `.husky/`、`lefthook.yml`、`package.json#simple-git-hooks`、`pre-commit` 配置等存在性。
7. **既有产物状态与受管 Hook 出处读回**：`scan` 与 `readback` 联合探明六类产物现状、非受管种子（`CHANGELOG.md`、`scripts/changelog.mjs`、`scripts/check_report_layers.mjs`，均按本地副本优先保留不覆盖）及 `.githooks/pre-commit` 的 `absent`/`unmanaged`/`no-provenance`/`valid`/`drift`/`broken` 状态与出处；随后以 `managed_blocks.mjs snapshot` 冻结除登记册外的写前基线（登记册由第 5.6 步专用流程独立保护，见 [managed-blocks.md §5.3.1](references/managed-blocks.md#531-确定性写入与最终核验) 与 [§5.6](references/managed-blocks.md#56-hook-托管块出处读回与重跑恢复契约-provenance-recovery-on-re-run)）。
8. **访谈材料与想法留存现状探测**：`scan` 从 `roles.md` §3、常驻入口与 `docs/ideas/`、`docs/interviews/`、`docs/plantree/ideas/` 提取现行留存策略及目标缺失/损坏/冲突三类失效指针线索；**探测不等于授权**，历史失效一律列入第 3.A 步必要未知澄清。
9. **角色技能可用性核实**：`scan` 采集定义文件、PATH 可执行候选、Hook 接线与 `.codegraph/` 索引状态（四维正交，非前置阻断项）；AI 补充当前会话内的「实际可调用证据」判定，按已就绪/未安装/部分依赖未验证或图谱未建如实填入角色说明。
10. **存量文档与归属探测 (Document Homes Discovery)**：`scan` 在有界枚举、敏感目录/文件静默排除、`raw_qa` 并集排除、嵌套 `.git`/submodule/symlink 越界防护下采集文档发现候选、子项目根与失效信号（不暴露任何敏感路径原文）；AI 遵循 [references/document-routing.md](references/document-routing.md) 完成留存前暂停门控（strategy 未决先完成 3.A 澄清再用新 `raw_qa` 并集恢复）、八大逻辑区域语义归属与同主题冲突识别、细粒度有效锚点确认、逐区覆盖/本地失效引用线索记录；如需调用 `doc_helper.mjs scan`/`plan`，务必把工具探得的嵌套 Git 根与 `raw_qa` 并集以可重复 `--exclude <相对路径>` 传入。如通过远端托管平台查询仓库私有性（仅在需要判别 `repo-visibility` 时联网执行），结果作为 `kind: "repo-visibility"` 写入 `judgments`（`source: "ai"`），**严禁把任何 remote URL 字段写入该判断对象**。

---

### 第 3 步：必要未知澄清 (拆分为通用澄清与门禁配置)

**执行顺序与确定性归一**：本步骤按 `3.A → 3.B → 3.C → 3.D → 3.E（仅遇到适用协议问题时提议）→ 3.F（仅遇到适用属性/状态机测试场景时提议）→ 3.G（仅在用户需要命令护栏或目录写锁时提议）` 顺序执行提问/澄清；收集到交互回答（或演练预置回答）后，调用确定性归一入口生成标准化 `lazypack-answers/1`（禁止覆盖原始输入）：

```bash
node <lazypack-setup目录>/scripts/setup_helper.mjs normalize-answers --cwd <目标仓> --answers <raw.json> [--facts <facts.json>] [--readback <readback.json>] --out <answers.json>
```

合法性校验、多选/自由文本解析与冲突保底 `pending`、正交维度的 `decisions-only` 与 `暂不配置`（`unconfigured`）区分、`raw_qa` 仓外别名 `bound`/`unbound` 与仓内私有路径 6 项守门、`repo-visibility` 默认 `public-repo`、全拒绝（`hookManager=none`）、`3.C` 非空目录冲突、`3.D`–`3.G` 装配开关、重跑读回零提问标记与「来自预置文件」标记全部由 `normalize-answers` 固化，详见 [references/setup-pipeline.md](references/setup-pipeline.md) §4。AI 在对话中承担以下交互与确认职责：

---

#### 3.A 通用纪律澄清（语言无关，总是执行）

本子阶段处理与编程语言无关的通用工程纪律事项，无论仓库是否为空、是否探测到语言清单，均需执行；**默认零提问**（能从 `scan`/`readback` 推导的有效策略不得重复询问）。

##### 访谈记录与碎片想法留存偏好澄清

- 当探测判定留存策略未决、失效或存在冲突时，向用户呈现单次集合选择问题（宿主支持独立 4–5 项多选控件时启用多选列出 `ideas`、`minutes`、`raw_qa`、`decisions-only` 及 `暂不配置`；否则降级为单次自由文本问题：`要留存哪些材料？可写 ideas + minutes + raw_qa（可选一项或多项）、都要、decisions-only（仅决议，不留过程材料），或暂不配置。`）。禁止互斥套餐单选；宿主跳过/拒答未说出「暂不配置」一律交工具记 `pending`（零写入，不写 `roles.md` §3、不生成假 header）。
- **启用 `raw_qa` 时的单轮存储追问与披露**：勾选 `raw_qa` 但未给出私有存储位置时，同轮只追问一次三选（或自由文本）：A「仓外私有存储别名（推荐，如 `vault:raw-qa`，公开产物仅存别名不落本机绝对路径，未在当前会话授权映射则记 `unbound` 且不写材料/不登记）」、B「当前私有仓 `docs/raw-qa/`」（仅在 `repo-visibility` 已核实为 `private-repo` 时提供，并**必须事先告知用户原文将进入 git 历史、仓库日后转公开即随之公开**）、C「不留存 `raw_qa`」（按其余已选维度记录；若为唯一勾选项则返回集合重选，不得记为 `decisions-only`）。

##### 同主题冲突与文档归属澄清 (Document Homes & Conflict Clarification)

- 遵循 [references/document-routing.md](references/document-routing.md) §4.2 执行同主题冲突澄清：用户选定项标为 `current`，**仅当用户明确确认存在替代/废弃关系时**才将旧项标为 `superseded`，否则旧项严格保持待裁、原件保持原位、不覆盖已有登记行。
- **Phase 1 原位保留 vs Phase 2 物理迁移**：默认坚持 `preserve-existing`；用户明确要求搬迁且仅接受迁移时，Phase 1 对登记册保持 `pending`/`declined`/`migration-unsupported-declined` 零写入门禁，并说明物理迁移须经 `doc_helper.mjs plan --cwd <targetRepo> --input <plan_spec.json>` 计算双指纹、入站/出站重写与可重复 `--exclude <相对路径>`（含新旧 `raw_qa` 路径并集与嵌套 Git 根）后另行确认执行。策略变更绝不追溯删除历史材料。

---

#### 3.B 语言与质量门禁配置（语言相关，按探测结果条件触发）

- **已探测到语言清单（优先级 1–5）或空仓选择「现在配置」**：按第 2 步矩阵推荐对应配方（Python: `python-uv-ruff`；TS/JS 优先级 3 或显式选择 TS 的优先级 6 新仓: `ts-biome-vitest`；可选夜跑 `mutation-testing`），允许按 `format`、`lint`、`type`、`test` 四槽独立 `accept`/`decline`；未提问或拒答交 `normalize-answers` 区分 `gate-unconfigured` / `pending` / `all-declined`（全拒绝且无既有命令时记 `hookManager: "none"`，不建 Hook、不写 `core.hooksPath`）。
- 每个问题须说明「为什么仓库内无法可靠确定」并附推荐项，明确接受推荐不等于已装好或门禁已生效。TS `cli_bin` / `mcp_server` 需人工按 [presets/ts-biome-vitest.md](presets/ts-biome-vitest.md) §5.3–§5.4 装配，不走自动清单生成。
- 重跑若 `readback` 有效（`valid` / `no-provenance`）且状态未变默认 **0 提问**；曾退出配方但有残留工具时不得自动接回，须请用户显式裁决。
- 留存与同主题文档归属澄清由 3.A 唯一承担，3.B 不再重复提问；发现新冲突时回到 3.A 处理。

---

#### 3.C 项目层 UI 装配（独立按需，不受 3.B 结果影响）

无论 3.B 是否执行（含跳过、全拒绝或 `gate-unconfigured`），进入第 4 步前均须单独询问一次是否装配 [recipes/react-vite-app-shell.md](recipes/react-vite-app-shell.md)（起始副本 [assets/react-vite-app-shell-1/](assets/react-vite-app-shell-1/)；首轮仅支持干净/空前端目录 + Node 24 + npm，存在非空冲突或版本不符由 `normalize-answers` 与配方 §5 阻断退出）。不采纳记 `ui-recipe-declined`，零写入。

---

#### 3.D 执行方法层（按需）

独立询问是否启用 `execution-playbooks`（[recipes/execution-playbooks.md](recipes/execution-playbooks.md)，18 项非受管随包资产在 [assets/execution-playbooks/](assets/execution-playbooks/)，对常驻入口新增 **+0 字节**，启用时随 `verify` 运行只读 `playbooks-static`）。不采纳记 `playbooks-recipe-declined`，严禁私自写入。

---

#### 3.E 有限协议模型（按需）

若存在难测的并发交错、状态机或协议边界，询问是否按[形式化验证配方](recipes/formal-verification.md)播种；明确接受才记 `3.E.formal_verification: accepted` 并展示契约所列种子，未采纳零写入。不改常驻入口，不装 Java，不运行 TLC。

---

#### 3.F 属性与单进程状态机测试（按需，可跳过）

仅在语言和行为符合[属性测试候选配方](recipes/property-testing.md)时询问。明确接受才记 `3.F.property_testing: accepted`；拒绝、未问、待答均不从旧配置推断同意。

---

#### 3.G 破坏性命令拦截与目录写锁护栏（按需，可跳过）

仅在用户需要确定性 Shell 命令拦截或目录写锁护栏（[命令护栏候选配方](recipes/command-guardrails.md)）时询问。明确接受才记 `3.G.command_guardrails: accepted`；拒绝、未问、待答均不从旧配置推断同意。常驻入口 +0 字节，不装第三方依赖，不改 Git Hook。

### 第 4 步：生成拟写入草案与整体确认 (Overall Confirmation)

**托管产物写前基线**：复用第 2 步在任何写入前采集的基线；如本轮新增目标路径，应在展示和确认草案前为尚未写过的路径另建基线，保留此前基线，最终逐份核验。显式文件列表、基线与写入 spec 均放系统临时目录，按 [managed-blocks.md §5.3.1](references/managed-blocks.md#531-确定性写入与最终核验) 操作；不得用实时文件刷新原基线来掩盖并发变化。草案渲染与最终写盘使用同一份已展开模板。

**条件渲染说明**：本步骤根据第 3 步的执行结果，条件渲染草案内容：
- 若 3.B 已执行（配置了质量门禁）：展示完整草案（通用纪律产物 + 质量门禁产物）
- 若 3.B 被跳过（用户选择"暂不配置"或空仓未配置门禁）：仅展示通用纪律产物，不展示 Hook 文件、依赖安装计划、门禁接线清单等质量门禁相关内容
- 若 3.C 采纳 Recipe 5：无论 3.B 是否执行，都额外展示"UI 装配产物"（完整复制清单、`npm ci` 副作用、复验命令与哈希核对）
- 若 3.G 明确接受：展示四项非受管种子（说明、纯 Node 核心引擎与 POSIX/PowerShell 包装脚本）及包内离线静态核验，常驻入口 +0 字节，不装依赖、不接 Git Hook、不执行目标仓脚本。
- 若 3.F 明确接受：展示两项非受管种子及包内静态核验，不装测试库、不接 Hook、不执行目标测试。
- 若 3.E 明确接受：展示三个非受管种子及离线静态核验；不预装 Java/JAR，不运行 TLC。
- 若 3.D 采纳 `execution-playbooks`：在确认清单中展示 18 项非受管种子复制/原位保留动作、常驻入口 +0 字节声明及 `check_playbooks.mjs` 只读核验说明

在对话中一次性展示完整变更草案，供用户统览与决策：

#### 通用纪律产物（总是展示）

1. **拟新建文件清单**：目标路径与完整拟写内容（使用 [templates/](templates/) 渲染，填入当前 `src`, `gen`, `input`, `fp`；其中 `docs/agents/roles.md` 依据探测到的环境可用证据如实填写状态说明，并在 §3 按 [references/retention-sections.md](references/retention-sections.md) 单一事实源与明确替换表渲染已确认的留存策略指引；若启用了想法池且目标文件不存在，列出新建非受管种子文件，其路径动态读取自 `retention.paths.ideas`，默认 `docs/ideas/inbox.md`；若启用了结构化纪要且入口目录不存在，列出新建空入口目录；若启用了原始问答且提供安全别名，列出私有存储安全引用，公开产物绝不出现本机绝对私有路径或凭据；若为新仓初始化分支或清单字段缺失，列出经整体确认的最小清单文件与补缺字段，包含新仓 `package.json`、scripts 动态路径、`packageManager` 声明、双 tsconfig 即 `tsconfig.json` 与 `tsconfig.build.json`、以及单包自安装保护 `pnpm-workspace.yaml`）；另含 CHANGELOG 非受管种子对：`scripts/changelog.mjs` 与 `scripts/check_report_layers.mjs`（`templates/` 同名文件原样复制，仅在缺失时写入）以及 `CHANGELOG.md`（仅在缺失时经 `node scripts/changelog.mjs init` 生成骨架；已存在则列为保留项不写入）。
2. **拟修改既有文件 diff 与拟新建产物**：
   - 常驻入口（`CLAUDE.md` 或 `AGENTS.md`）：
     * **条件渲染指针 (F05, P7 稳定性规范)**：根据各类产物的实际托管状态渲染指针行。若 `roles.md`、`ARTIFACTS.md`、`CODING_STANDARDS.md`、`RELEASE.md` 处于正常受管状态（NEW / MANAGED / UPGRADE / DRIFT / NO-OP），渲染对应指针行。为避免留存策略调整导致常驻入口误报 `[DRIFT]`，`__ROLES_POINTER__` 采用稳定文本：`- **角色与职责**：查阅 [docs/agents/roles.md](docs/agents/roles.md)，遵循各角色防撞车边界与项目指引。`；若处于 `PAUSE`、`BROKEN` 或未托管状态，**彻底省略对应指针行**，并在完成报告中记录为未托管；其余已就绪指针仍保留，不阻断常驻入口自身生成，绝不产生死链接，亦不绕过保护去强改人工文件。所有指针条件替换必须在计算正文指纹 (`fp`) 前完成，严禁遗留任何未展开占位符。
     * **双角色门禁明文 (R3-A)**：种子模板托管块内显式包含双角色门禁要求（执行者和审查者都必须运行适用的质量门禁；未接线、不适用、运行失败等按事实报告，不宣称通过或已生效），即使下游文档暂停，门禁纪律依然直接可见。
     * **手改与升级冲突判定 (F03)**：若托管区检测到用户手工修改且本次探测输入/模板升级（`[CONFLICT]`），展示磁盘当前手改内容与拟生成内容的 **2-way diff**，说明双重变动事实；由用户裁决是保留现状、采用候选还是手工合并，严禁虚构 3-way diff 或猜测基线。
     * 展示托管块内部 diff，明确块外已有内容字节完全保留。
   - 发版纪律（`RELEASE.md`）：
     * 托管块 `release-discipline` 只渲染固定发版纪律（提交头、提交正文、SemVer 映射、打标签、Keep a Changelog）。「项目打包与发布」位于 end 标记之后的块外项目层区域，仍属同一文件。
     * 展示托管块内部 diff；块外已有打包说明按 [references/managed-blocks.md](references/managed-blocks.md) §5.3 声明为逐字节保留。
     * 草案不得残留未展开占位符；未选定薄草稿不得写成已选定打包事实。
   - 产物登记册（`docs/ARTIFACTS.md`）：
     * **事实真实与类别自洽 (R2)**：取消对目标仓 `docs/DECISIONS.md` 的预登记（固定层为来源说明，不假设目标仓存在同名文件）；严格遵循固定层 §4.2“同一类别 current 唯一”原则，将产物类别细分为任务跟踪（`docs/agents/issue-tracker.md`）、编码规范（`CODING_STANDARDS.md`）、发版规范（`RELEASE.md`）、角色映射（`docs/agents/roles.md`）。
     * **条件渲染登记行与人工扩展区 (P6 追加与路径去重)**：根据各产物的真实存在与受管状态生成登记行。若某产物处于 `PAUSE`、`BROKEN` 或未托管状态，**彻底省略对应登记行**，严禁将其虚构为 `current` 或受管产物；其余有效产物正常登记；协作产物（如想法池）在托管块外部 Section 3 人工扩展区登记，绝不污染托管块固定依赖集。若目标仓已有 Section 3，按 POSIX 归一化相对路径执行去重追加，严禁修改或删除已有的人工登记行；若无 Section 3，确认后追加模板尾部。所有条件替换必须在计算指纹 (`fp`) 前完成，正文严禁残留未展开占位符。
     * **既有文档归属拟登记项预览 (Document Homes Section 3 Preview)**：
       - 展示**逐区覆盖记录**（按 [references/document-routing.md](references/document-routing.md) §2.3，八区各一行：实际搜索范围 / 发现情况 / 未覆盖原因；显式排除项只写类别，不复述敏感路径）与**每个发现项的去向**（已登记 / 拟登记 / 待裁 / 保护跳过 + 理由）；说明搜索范围如何冻结及本次范围调整（如有）。
       - 展示**本地引用检查清单**（按 §2.4，逐条：出处 / 引用原文/目标相对路径 / 解析基准 / 实际检查结果；引用原文/目标相对路径仅展示非敏感条目，敏感或仓外引用按 §2.4 第 6 项只记类别、不暴露路径或原文），分类展示存在、未知、动态、外部、历史/示例与不适用；仅将静态解析、现行语境且不存在的仓内引用标注为**待裁线索**。
     * **物理迁移与链接重写变更草案 (若包含迁移)**：
       - 展示拟迁移项清单（源路径 $\to$ 目标路径）；
       - 展示出站链接重写 diff（移动后自身内部相对链接调整）；
       - 展示全仓入站引用重写 diff（引用了被迁移文件的外部文档更新）；
       - 展示 `docs/ARTIFACTS.md` Section 3 拟追加/更新登记行；
       - 展示计划指纹 `plan_fp` 与输入指纹 `input_fp`，明确声明：**用户的批准将与本次计划指纹刚性绑定；若后续文件发生漂移，旧批准将自动失效并重新展示实际差异**。按 5 列推荐格式（相对路径/锚点 `path#anchor`、归属区域、状态、维护者/更新触发、来源/替代关系/依据说明）展示拟向 Section 3 追加的业务文档登记行；提案必须包含明确的维护职责与更新时机；若存在同主题多文件，展示裁决后的 current 归属、明确确认的 superseded 关系或未确认旧项的待裁状态；同时对目标 `docs/ARTIFACTS.md` 进行写前基线采样，记录当前 SHA256 哈希值 $H_{\text{baseline}}$（全新文件记录不存在）作为并发防御基线。
3. **暂停项说明**：若检测到第 2 至第 5 类产物已有人工文件且无 lazypack 标记，标记为暂停，说明保留原因。

#### 质量门禁产物（仅当 3.B 已执行时展示）

4. **新仓初始化配置（仅当为新仓初始化分支或清单字段缺失时展示）**：列出经整体确认的最小清单文件与补缺字段，包含新仓 `package.json`、scripts 动态路径、`packageManager` 声明、双 tsconfig 即 `tsconfig.json` 与 `tsconfig.build.json`、以及单包自安装保护 `pnpm-workspace.yaml`。
5. **副作用确认与安装分支 (F01, F06)**：
   - **依赖安装计划、自安装保护与统一失败归因**：
     * 列出已批准的单次批量安装命令（Python: `uv add --dev ruff ty pytest`，已按工具去重；TS/JS: 从配方卡单一候选基线生成精确批准命令 `pnpm add -D @biomejs/biome@2.5.12 typescript@6.0.3 vitest@5.0.0 vite@8.2.2 @types/node@^24.0.0`，已按工具去重且自动跳过清单中已声明的包，安装结果记录精确 resolved 版本；坚决不以无版本裸命令示例覆盖候选选择，部分采纳仅安装确认缺失项；新仓 `package.json` 的 `packageManager` 必须显式声明为 `pnpm@12.3.4`）及预计变更的文件（manifest / lockfile）；
     * 列出 TS 单包自安装保护文件 `pnpm-workspace.yaml`（包含 `verifyDepsBeforeRun: error`）计划，定义既有文件/父级 workspace/冲突/重跑保护（声明单包配置仅为锁定自安装门禁，绝不等同授权 monorepo；遇到父级 workspace 或既有 `packages:` 暂停时不改写 `package.json` 也不执行孤立安装）；
     * 动态生成路径参数（探测实际存在的 `src`, `test`, `tests`, `lib` 目录，坚决不把 `tests` 写成 `test`；空 TS 新仓仅创建 `src` 并传 `src`）；
     * 明确区分静态接线状态 (`wired`) 与运行时实跑结果，明确 `not-ready`（如零测试收集）只能是补充摘要，绝对不能作为 Hook 门禁状态；
     * 明确统一失败归因（非文件系统原子性）：
       - 若安装命令返回退出码 0 且可调用核验成功 -> 门禁状态确定为 `wired`；
       - 若安装命令失败（退出码非零或网络超时） -> 本次批准安装的所有缺失项统一归因为 `install-failed`，出处行记录 `install-failed:preset:install-error`；仓库原本已有的门禁工具（`source=existing`）绝不降级，保持 `wired:existing:pre-existing`；环境残留如实报告；
       - 若用户拒绝推荐安装 -> 对应槽位状态确定为 `missing`。
     * 明确原则：**接受推荐、返回退出码零、检查结果通过是完全不同的状态**。未获确认或超出计划的安装严禁执行；网络失败重试最多 1 次，严禁无限重跑，更不得追加未确认工具。
   - **日常 Hook 命令与授权缓存**：
     * 采用配方的槽位展示精确日常字面量（Python 均带 `--no-sync`，lint 带 `--no-fix`，format 带 `--check`；TS format 为 `biome format <paths>` 只读检查，lint 为 `biome lint <paths>` 只读检查，type 为 `tsc --noEmit`，test 为 `vitest run`）；仓库已有命令 100% 原样保留；
     * 明确披露授权写入的受控缓存目录（`.pytest_cache/`、`__pycache__/`、`.ruff_cache/`）与测试副作用边界（未知测试基线允许标 `not-run`）。
  - **Git 本地配置与管理器兼容**：
    * 两项生效变更已由 `setup_helper.mjs plan` 列为动作、`render` 写进确认清单，AI 不再手工列出或执行：`git-config-set` 分别读直接本地值与含 Git includes 的有效值，有效值已是 `.githooks` 记 `noop`（不写入），两者均未设置才在写站点复核后新增并读回；POSIX 另有 `chmod-exec` 给 `.githooks/pre-commit` 补执行位，计划快照含权限与硬链接数，no-op 前也检查漂移，多硬链文件拒绝；
    * 若仓库已有非 `.githooks` 的自定义 `core.hooksPath`，`plan` 退出 1 不出计划：按 [references/verification.md §2.1](references/verification.md#21-接线优先级与防冲突机制) 与用户确认兼容方式，改用 `hookManager: existing-manager` / `paused`，或由用户处理该配置后重新 `scan` / `plan`，工具不覆盖既有 Hook 路由；
    * 若处于全拒绝分支且无已有门禁，计划里没有 Hook 写入动作，也就没有 `core.hooksPath` 与可执行位动作，明确不创建 Hook、不配置 `core.hooksPath`。
6. **门禁接线清单与出处预览**：列出 `format`、`lint`、`type`、`test` 的拟接线命令、出处行与 input 字段；若全拒绝或全量已有工具且未采用配方，说明省略出处行与配方 input。
   - **退出配方预检与保护说明**：若本次操作涉及退出配方，向用户展示预检结果：
     * 若出处版本不匹配或命令不匹配当前推荐串且映射未知，**停止自动退出**，保留命令、出处与 input 并报告未解决项；
     * 若安全退出，重置配方槽位为 missing，移除 `# lazypack:preset` 出处行，重算 Hook `fp` 与 `input`；
     * **整文件物理删除必须同时满足三条件**（所有权可证明、无块外内容、**无任何 existing 或其他须保留槽位**）；混合 Hook 绝不物理删除，保留 existing 命令与可调用入口；
     * 明确告知：全仓其他纪律文档保留时，下次 shared commands 变动会走正常更新确认，不宣称全仓永久不变。

#### UI 装配产物（仅当 3.C 采纳 Recipe 5 时展示）

7. **完整复制清单**：逐条列出起始副本 40 个文件的相对路径（不含 `node_modules/`、`dist/`），并声明：任一目标路径已存在即整单零写入退出，首轮不支持覆盖、合并或改名绕过。
8. **副作用**：起始副本的 `package-lock.json` 在第 7 项的复制清单内，目标已有 lockfile 时按零写入判定整单退出，不会改写或覆盖它；复制完成后，`npm ci` 按这份复制过去的 lockfile 访问 npm registry，把约 370 个包写入目标 `node_modules/`；`npm run build` 写入目标 `dist/`；测试只读内存合成数据、不访问网络；不写全局配置、不安装全局工具、不改目标主题变量。
9. **复验命令**：`npm ci` → `npm run verify`（typecheck / lint / test / build），期望退出码全为 0；任一非零即停并附原始日志。
10. **哈希核对**：复制后按配方 §5.2 核对 `SHA256SUMS` 的 19 条记录；不匹配即停止采用，不得重算哈希让它通过。

> 提示用户输入确认：`以上为本次 setup 全部变更。确认写入？[y/N]`。用户拒绝则停止写入，如实报告未操作项。

---

### 第 5 步：精准写入顺序 (PRECISE Execution)

用户整体确认后，按以下严格顺序安全写盘（写入规则遵循 [references/managed-blocks.md](references/managed-blocks.md)）：

**确定性写入与执行管线入口（第 5 步第 1–9 项及末尾核验）**：最小新仓清单初始化与按字段补缺（5.1）、按配方去重后的单次批量依赖安装（5.2）、逐项可调用核验（5.3）、只读基线检查（5.4）、角色/编码标准/发布纪律/Hook 与种子写入（5.5）、`docs/ARTIFACTS.md` 登记册受管写入与 Section 3 合并（5.6）、常驻入口四行指针与既有管理器适配（5.7）、Hook 生效动作（5.8）及会话内三态恢复（5.9），统一由 `node scripts/setup_helper.mjs` 的 `plan → render → execute [--rollback-out <rollback.json>] → verify` 与 `restore` 确定性管线驱动。声明式 `answers.setup.preset` 产出条件计划分支，确认后一次调用 `execute --approved-fp <planFp> [--baseline <baseline.json>] [--execution-out <execution.json>] [--rollback-out <rollback.json>]` 按序完成全部写入；AI 不手写 `gen`/`input`/`fp`/转义，也不得改用文本 Edit 或临时指纹算法。字段、失败归因与幂等契约以 [references/setup-pipeline.md](references/setup-pipeline.md) 为准。

0. **先执行受控迁移与文档登记单批次顺序执行与补偿保护 (Deterministic Execution with Single Atomic Write & Rollback Defense)**：
   - 先完成下文第 6 项的前置保护及零写入门禁裁决；若登记册受保护或对应项仍待答/拒绝，本步及后续相关写入均暂停。以下第 6 项的保护规则在执行迁移前即适用。
   - 若本次变更包含文档归属整理或物理迁移，Agent 调用确定性执行器：
     `node skills/lazypack-setup/scripts/doc_helper.mjs execute --cwd <targetRepo> --plan <plan.json> --approved-fp <plan_fp>`
   - **执行器刚性防御**：
     * 复核 `approved_plan_fp === current_plan_fp` 且磁盘无输入漂移，否则返回 `APPROVAL_DRIFT_BLOCKED` 阻断写盘；
     * 严格检查 `backupRoot` 物理隔离（默认在系统临时目录，严禁位于目标代码仓内部）；
     * 执行入口统一执行路径边界防伪（防逃逸、防跨盘、防越界符号链接）；
     * 检查 `pre_write_target_collision`（目标物理路径是否已被占用）；
     * 顺序写盘目标文件（含出站链接重写）、重写全仓入站引用、写盘 `docs/ARTIFACTS.md` Section 3，并物理删除已迁移源文件；每步执行前记录 WAL 意向日志；
     * **物证核验**：核验目标文件最终哈希与预期输出哈希一致，源文件删除核验，有界扫描范围内的 Markdown 标准相对链接零死链核验；
     * **自愈与防覆写补偿**：若执行失败触发应用层逆序补偿回滚；回滚还原前逐一核对当前磁盘哈希；若遇 `pre_rollback_collision`（源路径被外部重建或引用文件/登记册被外部篡改），暂停并挂起当前状态 (`SUSPENDED_ON_CONFLICT`)，刚性禁止覆盖外部修改，保留现场与外部数据。
   - 本步必须早于清单写入、依赖安装及角色文件更新。若返回任何阻断状态，停止后续 setup 写入，展示差异并重新生成/确认计划；不得把实际磁盘变化重算为原审批基线。
   - 第 4 步同时展示本批次迁移的预期结果与其后 setup 的最终草案；实际执行结果在完成报告中展示。迁移成功后，后续步骤只对本批次实际改变的文件使用计划里已批准的预期输出哈希作写前基线；必须先核对磁盘与该哈希一致。其他文件仍用第 4 步原基线，不从任意实时磁盘内容刷新基线。
1. **应用已确认的最小新仓配置与清单补缺 (Pre-install Manifest & Config Provisioning)**：
   - 若为新仓初始化分支（如无源码目录的新仓 TS 在 Phase 0 先建 `src/`，再写最小文件）或已有工程清单字段缺失，优先写入整体确认清单内的最小新仓文件或补缺字段（新仓 `package.json`、scripts 动态路径、`packageManager` 声明、双 tsconfig 即 `tsconfig.json` 与 `tsconfig.build.json`、以及单包自安装保护 `pnpm-workspace.yaml`；Python 仅原位保留既有 `pyproject.toml`，不自动新建）；
   - **严格受控边界**：仅写入确认清单内明示的文件与字段（含 `package.json` 无损字段补缺与 `expectedNonDepFp`/`expectedProjectHeaderFp` 非依赖摘要保护）；既有文件与配置遵循按项补缺与冲突保护，若遇冲突、隐式无声明 `npm` 脚本或 `[tool.poetry]`/`[tool.pdm]` 暂停/阻断由人工裁决；父级 workspace 绝不覆盖篡改；空仓无测试时不捏造 dummy 测试用例获取绿灯；
   - 此步骤确保后续依赖安装、scripts 脚本及静态类型检查在可调用核验与基线阶段拥有完备合法的配置环境。
2. **执行已批准的批量依赖安装 (Approved Batch Installation, F01)**：
   - 若用户确认了推荐工具，在目标项目执行已批准的单次批量安装命令（引用已采纳配方单一事实源：Python 为 `uv add --dev ...`；TS 为 `pnpm add -D ...`；部分采纳仅安装确认批准项）；
   - 检查安装命令退出状态码；若遭遇网络波动最多重试 1 次，严禁循环重跑或私自换用其他工具；
   - 若命令退出码非零，按统一失败归因将**本次批准安装的所有缺失项**统一归因为 `install-failed`，出处行记录 `install-failed:preset:install-error`，记录环境残留；仓库原本已有的门禁工具（`source=existing`）**绝不降级**，保持 `wired:existing:pre-existing`。
3. **分派执行可调用核验 (Callable Verification)**：
   - 依据已采纳配方分派可调用核验，**只核验本次批准安装/采纳的实际槽位与工具**（引用对应配方事实源）：
     * **Python 配方**：执行 `uv run --no-sync <tool> --version`；
     * **TypeScript 配方**：执行卡规定的 `pnpm exec <tool> --version`（`@biomejs/biome` 对应 `pnpm exec biome --version`，`typescript` 对应 `pnpm exec tsc --version`，`vitest` 对应 `pnpm exec vitest --version`）；纯 TS 环境严禁调用 `uv`，绝不因缺少 `uv` 误判为 `install-failed`；
     * **部分采纳 (Partial Adoption)**：用户拒绝采纳的槽位状态保持 `missing`，绝不被强制核验；
     * **既有项 (Existing)**：`source=existing` 项原样保留既有接线，不在此处作为本次安装项核验；
   - 对应槽位核验通过记为 `wired`，核验失败记为 `install-failed`。
4. **分派执行基线校验 (Baseline Execution)**：
   - 仅对已 `wired` 的槽位执行只读基线检查，依据已采纳配方分派检查命令：
     * **Python 配方**：执行 `ruff format --check`、`ruff check --no-fix`、`ty check`（均带 `--no-sync`）；测试基线若存在未知副作用或不可信环境允许标为 `not-run`；零用例收集退出 5 如实记录为 `failed (no tests collected)`；
     * **TypeScript 配方**：执行卡规定的 `pnpm run` 四槽只读检查（`format` -> `pnpm run format`，`lint` -> `pnpm run lint`，`type` -> `pnpm run type`，`test` -> `pnpm run test`）；测试基线若存在未知副作用允许标为 `not-run`；Vitest 零测试用例收集按官方真实退出码（1）如实记录为 `wired`（接线状态）+ `failed (ExitCode 1: no test files found)`（实跑结果），并在报告中作为 `not-ready` 补充摘要，严禁将 `not-ready` 作为 Hook 门禁接线状态，亦不造 dummy 测试强行获取通过；
     * **已有门禁项与部分采纳**：被拒绝的槽位（`missing`）与未采用配方的槽位不执行配方基线；既有命令保持既有基线或 `not-run` 策略。
5. **按真实状态渲染并写入新建独立产物**：
    - 托管块与缺省种子动作由 `setup_helper.mjs` 的 `plan → render → execute` 负责；本节只保留业务边界，运行时核验的安全门控见第 8 项。具体 action 顺序、目标基线、四行固定指针、Hook 出处/命令转义、计划指纹和漂移阻断见 [references/setup-pipeline.md](references/setup-pipeline.md) §5。
   - `.githooks/pre-commit`（或对应管理器入口）：
     * **首行 shebang 固定（块外内容，仅限本技能新建的原生 Hook）**：新建 `.githooks/pre-commit` 文件时，文件第一行必须固定为 `#!/bin/sh`，**且整份新文件（含受管正文）必须只有 LF，不得混入 CRLF**，位于 `# lazypack:start` 标记行之前的块外区域（模板 `templates/pre-commit.sh` 首行即该行），写盘时照抄不得省略；该行属块外内容，不纳入 `fp` 计算；既有合法解释器入口（如 `#!/bin/bash`）与管理器入口（如 `.husky/pre-commit`）不适用本条，按各自契约保留；
     * **写后首行读回校验（按来源分支）**：本技能**新建**的原生 Hook 及历史**确实没有解释器**的修复，首行必须是 `#!/bin/sh` 加 LF；对既有合法解释器（如 `#!/usr/bin/env bash`）的 CRLF 修复，仅允许在取得确认后把该行结尾变为 LF，读回须验证**解释器字符串不变**，绝不强行改为 `#!/bin/sh`。对既有合法解释器 Hook 的正常追加/升级不触发固定解释器断言。任何读回不符均暂停报告；
     * **既有 Hook 首行缺陷探测与修复**：探测阶段检查受管原生 `.githooks/pre-commit` 的首行及 BOM/CRLF；缺少解释器、CRLF 或首行损坏必须单独列为待确认修复，即使 `fp` 未变也不得按 NO-OP 跳过。**写前检查** `.githooks` 父目录及文件不为符号链接/Junction，真实路径须位于目标 Git 根内，否则暂停、不得写盘或触发 Hook。已有合法解释器（如 `#!/bin/bash`、`#!/usr/bin/env bash`）必须原样保留，仅需 CRLF→LF 时不得换解释器，且文件任何位置的 CR 行尾都要一并转为 LF（静态检查器对 `existing` 模式同样拒绝 shebang 之后的 CR 字节）；BOM 必须经用户确认后安全移除，不得移至 shebang 后。无法安全修复则 `PAUSE`，块外修复不得修改受管块内 `fp`；
     * 若处于全拒绝分支且无任何已有门禁：**零创建 Hook 文件，绝对不执行 `git config core.hooksPath`**；
     * 若处于未变重跑（NO-OP）：**完全不写盘**（首行缺陷修复场景除外，见上条）；
     * 第 5.1–5.4 步的清单补缺、批量安装、可调用核验与只读基线现已由 `setup_helper.mjs` 的条件计划（`conditional`）一并编排：第 4 步 `render --plan` 同时展示声明式动作、候选包列表、失败归因约定与条件分支；整体确认一次 `planFp` 后，由 `execute` 在内存按实测结果将 `wired:preset:recommended` 或 `install-failed:preset:install-error` 物化写入 Hook（既有 `existing` 槽绝不降级），并在末尾携带 `--execution` 交 `verify` 校验终态与执行记录，无需再手工拼接 spec；
     * 确认后由 `setup_helper.mjs` 按解析槽位合并既有命令与配方补槽（不覆盖既有命令），将 `wired` / `missing` / `install-failed` / `n/a` 原样写入 Hook 令提交时 fail-closed，`execute` 仅在写前阻断未批准、被篡改、越界或漂移的计划；混合与无配方既有 Hook 均保留既有命令。
   - `CODING_STANDARDS.md`（若未暂停）；
   - `RELEASE.md`（若未暂停）：
     * 托管块 `release-discipline` 只写入固定发版纪律；`fp` 仅覆盖 start/end 标记之间的固定段正文。
     * 「这个项目怎么打包」写在 end 标记之后的块外项目层区域。
     * **`[NEW]`**：块外尚无正文时播种薄草稿，文案写明「打包方案未选定」，并区分「未选定」与「已选定未验证」；还须写明「本机试打不等于发版、不发版不打版本标签；标签由谁打、与 CI 的先后由项目层在本区写清」；须含「发版完成认定」槽位（上传或交付如何算完成、再次上传或分渠道如何标注由项目层写明），并按意图表述写明本机执行的正式发布是发版、云端产出的测试包可以不是发版；不得残留 `__PLATFORM_NAME__`，不写完整厂商打包教程，不写完整 CI 流水线教程。
     * **重跑**：块外已有任何字节则按 [references/managed-blocks.md](references/managed-blocks.md) §5.3 逐字节保留，不得覆盖、不得重排、不得再播种。陈述打包现状时只依据块外现行段。
     * **`[UPGRADE]`**：仅替换标记行之间的受管范围；若 end 标记之后无正文，才允许一次性追加薄草稿；块外已有说明不改写。
     * **`[NO-OP]`**：整文件零写盘。
   - `scripts/changelog.mjs`、`scripts/check_report_layers.mjs` 与 `CHANGELOG.md`（非受管播种，不进托管块决策树）：
     * 将 `templates/changelog.mjs` 原样复制为 `scripts/changelog.mjs`、`templates/check_report_layers.mjs` 原样复制为 `scripts/check_report_layers.mjs`；目标已存在时不覆盖（本地副本优先），在报告中注明未更新；
     * `CHANGELOG.md` 缺失时执行 `node scripts/changelog.mjs init` 生成骨架；已存在（含人工手写版）时 `init` 返回 `exists-kept`，字节不变，原位保留；
     * 环境无法运行 Node 时不手写伪造骨架，完成报告如实记 `未执行` 并给出命令；
     * setup **不生成任何版本区段**：版本区段只在发版时经 `node scripts/changelog.mjs release --version <x.y.z>` 编译；严禁把「骨架文件存在」陈述为「变更记录已由提交历史生成」；
     * setup 也不替交付报告填写分层段落：`scripts/check_report_layers.mjs` 只负责播种 `init` 骨架与 `check` 结构校验，填写与判定以 lazypack-discipline 仓 `docs/agents/report-layers.md` 为准；严禁把「校验器已复制」陈述为「报告已分层或已核验」；
     * `CHANGELOG.md`、`scripts/changelog.mjs` 与 `scripts/check_report_layers.mjs` 创建或原位保留成功后，在 `docs/ARTIFACTS.md` Section 3 按真实状态去重登记；判定口径分别以 lazypack-discipline 仓 `docs/agents/changelog-tool.md`、`docs/agents/report-layers.md` 为准；
   - **留存协作文件与入口安全写盘 (P3, P4, P6, P8)**：
     * **ideas 种子 (P4)**：若确认启用了想法池，目标路径读取自 `retention.paths.ideas`（默认 `docs/ideas/inbox.md`）。写盘前严格遵循“先审查再落盘 (Pre-write Inspection & Sanitization)”，剔除密钥与敏感数据。若磁盘上该文件已存在，触发既有文件保护，绝对不覆盖已有正文；若不存在，写入非受管种子文件并校验非空；
     * **minutes 入口 (P8)**：若确认启用了纪要归档，目标目录读取自 `retention.paths.minutes`（默认 `docs/interviews`）。若磁盘上该目录不存在，经整体确认后在目标路径建立空目录或入口索引，**严禁虚构伪造任何虚假访谈纪要会议记录**；若已存在则保护引用；
     * **raw_qa 绑定与核验 (P3, P8, R2)**：若确认启用了原始问答片段，按 `paths.raw_qa` 的形态分支：仓外安全引用别名（`private-storage`）必须在写前通过当前可见会话检查别名到宿主私有物理路径的显式授权映射（`session-authorized`）。若已在当前会话安全绑定，仅在授权私有位置写入初始引导/片段，公开产物仅存安全别名（如 `vault:raw-qa`），严禁落绝对私有路径或凭据；若当前会话未提供安全绑定映射，状态严格保持为 `unbound`（待绑定），不向任何地方写入文件，不虚报已可用，不预登记。仓内规范相对路径（`private-repo`，规范路径为 `docs/raw-qa/`，文件名同纪要 `YYYY-MM-DD-<主题>.md`）无需会话授权映射，但写前必须重新核实仓库本身为私有——核验每个推送目标均经其托管平台报告为 `PRIVATE` 并把解析出的主机绑定到查询命令（不能绑定主机即视为无法核实），任一目标 `INTERNAL`/`PUBLIC`/无法查询/无远端/查询失败则不写盘、如实报告并按未给出私有存储位置处理；仓内路径须为不含 `..` 且非仓根本身（非 `.`）的 POSIX 相对路径，写入前逐项校验解析后的真实路径位于仓库根内、各级路径组件非符号链接/Junction、目标所在的 Git 顶层就是本仓根（不在 submodule 或其他嵌套 worktree 内）、该目录与每次待写入的具体文件路径（含最终文件名）均未被忽略规则覆盖（`git check-ignore` 命中即不可用）、且不在仓库对外发布的站点内容范围内（如托管平台报告 GitHub Pages 从该路径或其祖先目录发布），任一项不满足则不写盘、告知用户并按未给出位置处理；核实通过则按与 ideas 相同的先审查再落盘、脱敏与既有文件保护写入该相对路径。两种形态均严禁写入宿主绝对路径；
   - `docs/agents/roles.md`（若未暂停）：留存段由 `setup_helper.mjs` 调用 `managed_blocks.mjs render-retention` 从 [references/retention-sections.md](references/retention-sections.md) 唯一正文源展开；工具非零则暂停，不自行拼接正文。留存策略处于 pending 时不渲染 §3，也不写入留存 input。
   - `docs/agents/section9-discussion-protocol.md`（§9 多 AI 讨论执行规程）：
     * **条件**：总是生成（与 AGENTS.md 同级）
     * **来源**：`templates/section9-discussion-protocol.md`（原样复制，不做变量替换）
     * **用途**：当需要改固定层条文时，提供 §9 多 AI 讨论的详细执行流程（临时目录、提示词隔离、三轮流程、独立性约束等）
6. **产物登记册写入与整文件保护**：
   - `docs/ARTIFACTS.md` 的受管写入、Section 3 合并、防并发篡改、零写入拦截与写后核验已全部迁入 `setup_helper.mjs` 的 `artifacts-register-write` 动作（详见 [references/setup-pipeline.md](references/setup-pipeline.md) §5–§8）：
     * 工具在 `plan`/`execute` 时强制执行整文件保护（`paused`/`broken`/`drift` 保持零写入）、零写入门禁（`pending`/`declined`/`migration-unsupported-declined`）、硬链/symlink 拒绝、统一写前重读防并发、内存合并（受管区依据 `issue-tracker.md` 与独立产物真实状态渲染；Section 3 支持表尾注释前插入、去重并逐字节保留 BOM/混合换行/旧表头与人工行）及单次原子写，并由 `verify` 通过 `artifacts-register` 核验。
     * **AI 职责边界**：AI 仅负责在启用 `answers.setup.artifacts` 时提供经第 2 步语义归属与第 3.A 步确认后冻结进 `planFp` 的 `section3Entries`（合法 `kind`/`zone`、固定 6 状态词之一 `current`/`reference`/`exploration`/`superseded`/`pipeline`/`wip`、非空 `maintainerTrigger` 与 `description`；`private-binding` 必须 `sessionBound: true`），绝不绕过计划自行手写或覆盖 `docs/ARTIFACTS.md`。
7. **后改既有入口 (F07)**：
   - 常驻入口（`CLAUDE.md` 或 `AGENTS.md`）：同轮启用 `answers.setup.artifacts` 时，`plan` 自动将 `docs/ARTIFACTS.md` 写入排在常驻入口之前，使单轮即可依据最新真实盘面一次生成 4/4 固定指针（若显式分 `stage: "layer0"` 与 `stage: "resident"` 两阶段执行亦同样受支持）；未启用的产物、或 `PAUSE`/`BROKEN` 产物自动省略对应指针。写入经 `managed_blocks.mjs` 保留原有换行与块外字节。
   - 若有既有 Hook 管理器（`hookManager: "existing-manager"`）：AI 按既有管理器约定追加受控调用行。
8. **生效副作用（已迁入管线）**：
    - `core.hooksPath` 与可执行位由 `setup_helper.mjs execute` 按计划里的生效动作完成，AI 不再手工执行 `git config` 或 `chmod`：原生 Hook 计划与执行要求 `--cwd` 就是 Git 实际 worktree 根；`git-config-set` 分别读取直接本地值与包含 Git includes 的有效值，任一非 `.githooks` 自定义值都拒绝覆盖。有效值已是 `.githooks` 时记 `already-set` 且不写入（重跑零写入）；仅在两者均未设置时于写站点再次复核并新增直接本地值，出现第三值即停。`chmod-exec` 只在 POSIX 生成，计划快照包含权限与硬链接数；计划 no-op 前也核对权限漂移，多硬链文件拒绝，确认后在当前权限位上加执行位并读回，Windows 不生成该动作。全拒绝分支无 Hook 写入动作，不配置 `core.hooksPath`；
    - **Hook 静态验收与最终核验（确定性只读入口）**：运行 `setup_helper.mjs verify` 委托 `verify_hook_install.mjs` 与 `managed_blocks.mjs verify` 收口核验；静态验收通过（`CONFIGURED_STATIC_ONLY`）仅能记 `静态配置就绪`，不等于运行时已验证或质量检查已通过；
    - **Hook 运行时验证（确定性步骤，含安全门控）**：仅在满足触发条件、静态/命令/configured-hooks 前置核验全过且显式获授权（`--hook-run authorized`）时执行原生 `git hook run pre-commit`（严禁用 `sh <file>` 替代）；未授权、含 `not-run` 或副作用未知指令、或客观环境受限时保持 `ran: false` 记「未运行」及原因；退出现象与证据判定见 [references/setup-pipeline.md](references/setup-pipeline.md) §8。
9. **会话内三态恢复保护**：
   - `execute --rollback-out <rollback.json>` 在写前冻结会话内受控临时快照 $S_{\text{pre}}$ 并在写后/中途失败时记录 $S_{\text{agent}}$；需要恢复时调用 `node <lazypack-setup目录>/scripts/setup_helper.mjs restore --cwd <目标仓> --rollback <rollback.json> [--dry-run] [--out <restore.json>]`（详见 [references/setup-pipeline.md](references/setup-pipeline.md) §9）：
   - 仅当 $S_{\text{curr}} == S_{\text{agent}}$ 时将已改文件精确还原为 $S_{\text{pre}}$ 原始字节（含升级前的旧标记头与原始 BOM/CRLF）或安全删除本轮新建文件与空目录；写后外部人工修改或移除触发 `conflict-preserved`（退出码 `1`，绝对不覆写外部内容）；
   - `core.hooksPath` 仅在直接本地恰好唯一且有效值均等于代理写入值 `.githooks` 时防覆盖恢复，否则同样触发 `conflict-preserved`；
   - 非空目录与依赖安装产物/残留（`node_modules/`、`.venv/`、中断部分写入）绝不暴力删除，如实记入 `residualPaths` 且固定 `completeRollbackClaim: false`。**严禁生成或执行全局 `git reset` / `git clean` 命令**。

**最终产物检查（已迁入管线）**：最后一次正文或元数据修改后，运行 `node <lazypack-setup目录>/scripts/setup_helper.mjs verify --cwd <目标仓根> --plan <plan.json> --baseline <本轮原始基线JSON> [--execution <execution.json>] --out <result.json>`（如含阶段性双计划则两份均须校验并在报告合并；`--hook-run authorized` 须安全前置通过）。结果文件（`lazypack-result/1`，含可选 `artifacts-register` 核验）直接作为第 6 步完成报告的机器数据源；任一结果退出码非零（`outcome: blocked`）即本轮未完成，字段定义见 [references/setup-pipeline.md](references/setup-pipeline.md) §8。

---

### 第 6 步：输出诚实完成报告 (Honesty Report)

第 6 步的确定性机器事实部分已迁入 `setup_helper.mjs report`（契约见 [references/setup-pipeline.md](references/setup-pipeline.md) §10，诚实口径见 [references/verification.md](references/verification.md) §4–§5）：

```bash
node <lazypack-setup目录>/scripts/setup_helper.mjs report --result <result.json> [--result <resident-result.json>] [--plan <plan.json>] [--preflight <preflight.json>] [--rollback <rollback.json>] [--restore <restore.json>] [--format markdown|json] [--out <report.md>]
```

- **工具确定性渲染**：固定基于 `lazypack-result/1` 等输入渲染整体四态 `outcome`（`blocked` / `partial` / `done` / `noop`）、各动作实际状态与证据、受保护 `paused` 项（明确保持原样未修改）、`answersOrigin === "preset"` 时的「回答来自预置文件」提示、批量安装命令/重试次数/`rollbackClaim=false`/残留文件、四槽接线/出处（全已有省略出处行）/基线结果（准确区分 `pytest` 退出 5「正常收集且无用例」与 Vitest 零测 `not-ready`；出现 `install-failed` 输出阻断告警）、收尾核验全部条目的命令/期望与实际退出码及 `ran: false` 项（绝不省略）、Hook 静态 vs 运行时激活状态与新克隆启用命令，以及会话内三态恢复/残留列表（若传 `--rollback`/`--restore`）。
- **AI 外部补充解释边界（禁止改写机器事实，禁止把 `ran: false` 说成通过）**：AI 在工具报告之外仅负责补充以下上下文说明与建议：
  1. 人工核验项说明（如第 1 步 `aiChecksRequired` 对 `issue-tracker.md` 实质性正文的判断结论、既有命令聚合覆盖 `aiItems` 与工作目录适配说明、第 2 步 §9 会话内技能实际可调用情况）；
  2. 文档归属与迁移补充事实（`preserve-existing` / 物理迁移重写详情、[references/document-routing.md](references/document-routing.md) §2.3 八大逻辑区域逐区覆盖摘要、§2.4 本地相对引用检查结果及未获授权的待裁线索）；
  3. 留存与 `RELEASE.md` 边界提醒（`raw_qa` 会话绑定 `unbound` / `private-repo` 风险说明，明确声明 `RELEASE.md` 块外打包段与未实操发版命令为「未验证」、不把选定方案或 `CHANGELOG.md` / `check_report_layers.mjs` 骨架存在描述为已发版或已核验，具体判定以 lazypack-discipline 仓 `docs/agents/changelog-tool.md`、`docs/agents/report-layers.md` 为准）。

---

## 参考文献与资源

- [references/DECISIONS.md](references/DECISIONS.md)：本包固定层的派生快照（只读事实源；版本以本文件 frontmatter 的 `fixed layer (x.y.z)` 为准）。
- [presets/python-uv-ruff.md](presets/python-uv-ruff.md)：首发 Python 质量门禁配方数据卡（只读源）。
- [presets/ts-biome-vitest.md](presets/ts-biome-vitest.md)：TypeScript/JavaScript 质量门禁配方数据卡（只读源）。
- [recipes/mutation-testing.md](recipes/mutation-testing.md)：变异测试配方数据卡（只读源，多语言优先级 0 补充质检层）；分发资源在 [assets/mutation/](assets/mutation/)。
- [recipes/execution-playbooks.md](recipes/execution-playbooks.md)：执行方法层按需配方数据卡（只读源）；随包分发 18 项资产在 [assets/execution-playbooks/](assets/execution-playbooks/)。
- [assets/react-vite-app-shell-1/](assets/react-vite-app-shell-1/)：App Shell 1 起始副本（随包分发，`SHA256SUMS` 固定关键文件）。
- [MANIFEST.json](MANIFEST.json) 与 [scripts/package_manifest.mjs](scripts/package_manifest.mjs)：本包分发清单（每个文件的路径与 sha256、工具脚本版本）与包检查；装配前的资源完整性核验见第 1 步开头。
- `lazypack-core.unit.json`、`presets/*.unit.json`、`recipes/*.unit.json` 与 [scripts/unit_contracts.mjs](scripts/unit_contracts.mjs)：各单元的机器可读契约（适用的必要条件、文件清单、验证命令、验证证据）与校验器。契约只放可判定的事实，目前只用于校验和生成矩阵；是否适用、怎么装配仍以卡片正文为准。
- [references/unit-matrix.md](references/unit-matrix.md)：由契约里的证据生成的「单元 × 操作系统」验证记录表，每条带公开出处，没有记录的格子写「未验证」。不手改。
- [references/retention-sections.md](references/retention-sections.md)：规划者访谈与碎片想法留存指引正文库（单一事实源）。
- [references/document-routing.md](references/document-routing.md)：既有文档归属与 8 大知识区路由规范（原位保留与安全登记），并含子项目根发现、逐区探测覆盖记录与本地 CI/脚本路径失效信号只读核对（§2.1 第 5 项、§2.3、§2.4）。
- [references/managed-blocks.md](references/managed-blocks.md)：标记语法、换行/编码规范、指纹与输入摘要算法、重跑决策树。
- [references/verification.md](references/verification.md)：前置检查规范、Hook 激活证据判定、门禁短路策略。
- [templates/](templates/)：六类产物的最小种子模板，以及随包派发的 `changelog.mjs`（复制至目标仓 `scripts/changelog.mjs`）与 `check_report_layers.mjs`（复制至目标仓 `scripts/check_report_layers.mjs`）。
- [templates/changelog.mjs](templates/changelog.mjs)：CHANGELOG 播种（`init`）、结构校验（`check`）与发版编译（`release`）工具；判定口径唯一正文为 lazypack-discipline 仓 `docs/agents/changelog-tool.md`。
- [templates/check_report_layers.mjs](templates/check_report_layers.mjs)：交付报告「用户体验与证据分层」段落播种（`init`）与结构校验（`check`）工具；判定口径唯一正文为 lazypack-discipline 仓 `docs/agents/report-layers.md`。
- [scripts/doc_helper.mjs](scripts/doc_helper.mjs)：文档扫描、计划生成、迁移执行与物证校验辅助工具。
- [scripts/setup_helper.mjs](scripts/setup_helper.mjs)（协作模块：[setup_probe.mjs](scripts/setup_probe.mjs)、[setup_register.mjs](scripts/setup_register.mjs)、[setup_restore_report.mjs](scripts/setup_restore_report.mjs)）与 [references/setup-pipeline.md](references/setup-pipeline.md)：setup 确定性管线全量入口（`preflight`、`scan`、`readback`、`normalize-answers`、`plan`、`render`、`execute`、`verify`、`restore`、`report`）及其契约；现已覆盖第 1–6 步全部可判定动作，AI 仅保留语义理解、交互补问与外部解释职责。
