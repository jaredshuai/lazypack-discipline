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

**包完整性（先于双检）**：在本 skill 目录运行 `node scripts/package_manifest.mjs check`，核对 [MANIFEST.json](MANIFEST.json) 登记的每个文件存在且内容一致、包内文档的相对链接与配方引用的 `assets/` 源路径都在包内、必须保持 LF 的脚本与 cron/systemd 配置不含 CR、各单元契约（`*.unit.json`）字段齐全、`id` 与 `version` 同卡片相同、引用的文件都在包内，且 [references/unit-matrix.md](references/unit-matrix.md) 与契约一致。退出码非 0 时**立即停止，不写入任何文件**，把输出的 `FAIL` 行原样告诉用户，并说明 skill 安装不完整、需要重新安装；不得从网络、本仓克隆或其他目录补取缺失资源后继续装配。

执行前置只读检查，规则遵循 [references/verification.md](references/verification.md) §1：

1. **Issue Tracker**：核验 `docs/agents/issue-tracker.md` 是否存在、非空且包含实质性 tracker 说明正文（除标题行外必须包含正文描述，纯中文实质说明有效，仅有标题或空模板视为无效）。
2. **常驻入口**：跟随 Matt 的选择。若 `CLAUDE.md` 存在则优先选用，否则选用 `AGENTS.md`；核验文件内是否存在 `## Agent skills` 入口块，且该标题块作用域内部有效指向 `docs/agents/issue-tracker.md`（若指向 `domain.md` 则一并引用，但缺失 `domain.md` 绝不阻断）。

> **前置失败判定**：若任一检查项未通过，**立即停止，严禁写入任何文件**，向用户输出准确接力提示：
> `请先运行 /setup-matt-pocock-skills 完成前置配置，再运行 /lazypack-setup。`

> **文档整理子流程 (`--docs-only`) 快速入口**：
> 当用户仅要求整理文档归属（或输入包含 `--docs-only`）时，若目标项目已具备基本 Git 根与文档目录，允许直接进入第 2 步 §9（存量文档与归属探测），跳过语言包管理器、Hook 接线与工具依赖的重复核验。

---

### 第 2 步：项目只读探测 (Probing)

按以下顺序只读收集项目事实（**严格禁止在确认前执行任何外部包管理器、构建工具或项目测试脚本**，如 `uv sync --check` 或 pytest 收集；仅允许只读文件系统、Git 元数据、PATH 查找与代码图谱查询）：
1. **Git 根与工作区**：定位 `.git` 目录，检查目标写入路径是否存在已暂存/未暂存修改。
2. **常驻规则入口**：确认选用 `CLAUDE.md` 还是 `AGENTS.md`（若两者并存，选 `CLAUDE.md`，并在报告中注明双文件现状）。
3. **语言、包管理器与支持矩阵优先级**：
   - 检查 `package.json`、`Cargo.toml`、`go.mod`、`pyproject.toml`、`uv.lock`、`poetry.lock` 等；
   - 识别 Python 管理器时综合清单与配置文件（不仅看 lockfile 存在），证据冲突时受限报告，坚决不默认迁移；
   - 按语言与包管理器判定对应配方支持矩阵优先级（保留原 Python 探测与支持矩阵；增加 TypeScript/JavaScript 判定）：
     * **Python 矩阵**（遵循 [presets/python-uv-ruff.md](presets/python-uv-ruff.md) §2）：
       · 优先级 1（多语言）：100% 保留非 Python 语言现有门禁；
       · 优先级 2（非 uv 管理器如 Poetry/PDM）：保留现有命令，缺失项仅给适配当前管理器的手动指引，不迁移至 uv；
       · 优先级 3（标准 pyproject.toml 且 PATH 有 uv）：完全支持，提供完整配方推荐；
       · 优先级 4（有 pyproject.toml 但缺失 uv）：受限分支，报告 uv 缺失并提示手动安装，setup 绝不在全局静默安装软件；
       · 优先级 5（传统 setup.py/requirements.txt）：传统布局受限分支，保留已有命令，缺失项给手动指引；
       · 优先级 6（无 Python 清单）：退出 Python 配方，但通用 setup 继续装配通用工程纪律。
     * **TypeScript/JavaScript 矩阵**（遵循 [presets/ts-biome-vitest.md](presets/ts-biome-vitest.md) §2）：
       · 优先级 1（多语言）：100% 保留非 TS 语言现有门禁；
       · 优先级 2（非 pnpm 管理器如 yarn/npm/bun）：保留现有命令，缺失项仅给适配当前管理器的手动指引，不迁移至 pnpm；
       · 优先级 3（标准 package.json、PATH 有 pnpm，且存在 tsconfig.json 或 .ts/.tsx 文件）：完全支持，提供完整配方推荐（Biome + tsc + Vitest 按项补缺）；
       · 优先级 4（有 package.json 及 TS 信号，但缺失 pnpm）：受限分支，报告 pnpm 缺失并提示手动安装，setup 绝不在全局静默安装软件；
       · 优先级 5（传统纯 JS/无 tsconfig）：受限分支，保留已有命令，缺失项给手动指引；
       · 优先级 6（显式选择 TS 的新仓分支）：**恢复明确选择 TS 的新仓分支**；当目标目录为空目录或未初始化工程，且用户显式指定/选择了 TypeScript 时，**绝对不因无清单而直接退出，亦不自行猜测语言**；直接提供标准 TS 最小化工程模板初始化（ESM `"type": "module"`、最小 package/scripts、双 tsconfig、CLI `parseArgs`、bin/files、可选 MCP、单包 `pnpm-workspace.yaml: verifyDepsBeforeRun: error` 契约）。
   - **解耦声明**：缺对应清单或缺对应包管理器仅限制特定语言配方补缺，**绝对不关闭、不改写仓库已有的其他有效门禁**，亦不阻断通用纪律装配。
4. **既有质量门禁命令**：按 [setup-pipeline.md](references/setup-pipeline.md)，带 `--cwd <目标仓>` 运行 `scripts/setup_helper.mjs scan`；第 3 步后带上 `--readback` 运行 `plan` 分槽，同槽冲突即停，补判断。聚合脚本覆盖按 [verification.md §3.3](references/verification.md#33-门禁命令规范执行边界与缓存授权) 判断，写入 `judgments`。工具没查到的由你只读查找。向用户说明：命令原样保留、不拆；事实变了指出哪条。
5. **既有变异测试配置**：检查是否存在变异测试工具配置：
   - TypeScript 项目：检查 `stryker.conf.js`、`stryker.conf.mjs`、`.stryker.conf.json`；
   - Python 项目：检查 `pyproject.toml` 中的 `[tool.mutmut]` 段、`setup.cfg` 中的 `[mutmut]` 段。
   已有配置原样保留。
6. **既有 Hook 管理器**：探测 `.husky/`、`lefthook.yml`、`package.json` 中的 `simple-git-hooks` 等。
7. **既有产物状态与受管 Hook 出处读回**：
   - 对本轮涉及的角色、常驻入口、编码标准、发布纪律与 Hook 产物（含拟新建项）先按 [managed-blocks.md §5.3.1](references/managed-blocks.md#531-确定性写入与最终核验) 采集一次原始基线并执行只读 `verify`；重跑判定 NO-OP 前也必须执行。占位符残留、无效 header 或指纹不符均不得因 `input` 相同而跳过；首次发现问题只列修复差异，不自动覆写。后续写盘复用这份基线，草案阶段不重新采样。登记册单独按第 5 步第 6 项处理其受管区与获批 Section 3，不把该专用协作写入吸收为通用基线。
   - 检查根目录与 `docs/` 下是否已存在六类产物，解析是否存在有效 lazypack 托管标记（见 [references/managed-blocks.md](references/managed-blocks.md)）；
   - 探测 `CHANGELOG.md`、`scripts/changelog.mjs` 与 `scripts/check_report_layers.mjs`：三者均为**非受管对象**（无 lazypack 标记，不参与 fp/input 决策树）。`CHANGELOG.md` 存在即原位保留并记入 Section 3 登记候选；两个 `.mjs` 已存在时视为本地副本，不覆盖；
   - **受管 Hook 出处读回**：带 `--cwd <目标仓>` 运行 `node scripts/setup_helper.mjs readback --out <readback.json>`，再把该文件以 `--readback` 传给 `plan`；按 [setup-pipeline.md §7](references/setup-pipeline.md#7-调用时机与怎么向用户解释) 解释结果：`valid` / `no-provenance` 说明恢复了哪些值，`absent` / `unmanaged` / `drift` / `broken` 说明停在什么状态、差异在哪一行。读回口径留在 [managed-blocks.md §5.6](references/managed-blocks.md#56-hook-托管块出处读回与重跑恢复契约-provenance-recovery-on-re-run)，不在这里复述。
8. **访谈材料与想法留存现状探测**：
   - 读取 `docs/agents/roles.md` §3 或常驻入口中是否已存在生效的留存策略与路径配置；
   - 探测是否存在 `docs/plantree/ideas/`、`docs/ideas/`、`docs/interviews/` 等线索目录；
   - **约束（探测不等于授权，失效指针具体判定）**：目录存在仅作为路径线索。具体判定“失效指针”：①目标缺失（历史配置记录了路径但磁盘上目标文件/目录不存在）；②标记损坏（协作文件或登记中标记残缺破坏）；③规则与路径不自洽（条文与实际路径冲突）。严格区分“用户确认计划新建”与“历史失效”：历史失效列入必要未知澄清，不能凡发现目录缺失就擅自自动修改路径；仅当存在明确生效条文且路径自洽时，才判定为“已知策略（0 提问）”。
9. **角色技能可用性核实**：只读核实分配给各角色的 Skill / MCP 的实际可用证据，严格区分四种正交维度：
   - **技能已安装证据**（如定义文件存在、命令在 PATH 中）；
   - **实际可调用证据**（如会话中实测调用通过）；
   - **门禁接线状态**（如 pre-commit Hook 已接线并配置对应检查命令）；
   - **项目图谱索引状态**（如存在 `.codegraph/` 索引目录，区分于工具未安装）。
   四种维度分别描述，不彼此替代。三类输入场景与示例输出如下：
   - **已知可用**（工具已安装且实测可调用）：`依赖已就绪 (技能已安装，当前会话调用已验证) [已就绪]`；
   - **明确缺失**（环境中未检测到工具）：`依赖缺失 (宿主环境未检测到对应工具/Skill) [未安装]`；
   - **未验证**（未经当前会话调用或项目图谱未建）：`依赖约束 (...)；工具可用但本项目未建立 .codegraph/ 索引目录 [部分依赖未验证/图谱未建]` 或 `未验证 (...) [未验证]`。
   不将所有 MCP 的安装作为前置双检的阻断项（非阻断项，仅如实反映在角色表中）。
10. **存量文档与归属探测 (Document Homes Discovery)**：
   - **扫描前留存边界**：先仅探测固定策略载体（`docs/agents/roles.md`、根 `AGENTS.md` / `CLAUDE.md`）和目录是否存在。留存策略或路径未决、失效、冲突，或本次将变更路径但尚未确认时，暂停递归发现、指针跟踪与文档内容读取，先进入 3.A 的留存澄清；确认后再以当前及拟写策略的 raw_qa 仓内路径并集恢复本项探测，然后处理文档归属。已有生效策略且本次不变时可直接使用现行排除集合；之后若提出路径变更，先确认新路径并更新排除集合，再继续扫描。
   - 遵循 [references/document-routing.md](references/document-routing.md) 执行指针先行探测与八大逻辑区域归属识别；
   - **指针先行**:
     * 优先读取目标项目现存 `docs/ARTIFACTS.md` 提取已登记项；
     * 读取 `docs/agents/issue-tracker.md`，若明确声明工单路径在 `.scratch/`（如 `.scratch/tickets/`），该路径内的文件严格作为持久权威来源纳入候选；未在声明中的文件（如 `.scratch/cache/tmp.log`）仅作为不在本次已授权登记范围，不臆断为可丢弃缓存；
     * 读取常驻入口（`AGENTS.md` / `CLAUDE.md`）指针；
    - **有界扫描与安全边界**:
      * **声明在先优先于通用剪枝**: 项目已明确声明的合法仓内路径（例如 `docs/agents/issue-tracker.md` 明确声明的 `.scratch/tickets/` 或常驻入口指向的规格文件）优先于通用剪枝，正常追踪纳入候选；
      * **未声明的排除目录**（路径段精确匹配，与 [document-routing.md](references/document-routing.md) §2.2 及 `doc_scanner.mjs` 同一集合）：`node_modules`, `.git`, `vendor`, `dist`, `build`, `target`, `out`, `.cache`, `.pytest_cache`, `__pycache__`, `.venv`, `venv`, `.idea`, `.vscode`, `.lazypack-backup`, `.DS_Store`, `raw-qa`；
      * **敏感文件**（精确匹配，与上述两处同一集合，以免误杀设计文档）：`.env`（文件名恰好等于 `.env`）、`.env.*`（文件名以 `.env.` 开头）、`credentials.json`、`client_secret.json`、`*.pem`（文件名以 `.pem` 结尾）、`*.key`（文件名以 `.key` 结尾）、`id_rsa`、`id_ed25519`、`.ssh/`（路径以 `.ssh/` 开头，或路径中含有 `/.ssh/`）。一律静默排除且不读取。普通设计文档（如 `docs/credentials-architecture.md`）正常解析。在扫描报告中概括说明“部分敏感与系统目录已按安全边界排除，本次探测属于有界扫描”，不虚报无界全覆盖；
      * **敏感留存目录**：规范 raw_qa 目录（路径段 `raw-qa`，与 `doc_scanner.mjs` 同一排除集合）连同当前及本次已确认拟写策略的 `retention.paths.raw_qa` 仓内路径并集一律静默排除、不读取内容，避免把敏感原始问答的路径/哈希/标题带入扫描结果，上报时并入「按安全边界排除」；调用 `doc_helper.mjs scan`/`plan` 时用可重复的 `--exclude <相对路径>` 传入该并集；
      * **嵌套 Git 边界预检**: 调用 `doc_helper.mjs scan`/`plan` 前，先用受既有排除集合与符号链接/Junction 边界约束的只读安全目录枚举，发现含 `.git` 目录或 `.git` 文件的嵌套仓库根，以及 `.gitmodules` 已声明的 submodule 路径；不穿透这些边界。每个根都以可重复 `--exclude <相对路径>` 传入 helper。无法完成预检时只做已界定范围并报告未覆盖，绝不直接运行全仓 helper；不新增扫描器，也不假设 `doc_scanner.mjs` 自动跳过整个嵌套仓库；
      * 符号链接指向工作区外时立即停止深入并报告，绝不自动穿透读取；外部网络资源与私有存储未获显式授权不读取；
      * 区分四类登记对象（本地文件/有效章节锚点、存在的目录索引入口、声明的外部 URL、留存种子/私有绑定），维持既有非空与授权契约；
    - **逻辑归属与权威范围**:
      * 识别八大逻辑区域（方向、需求与验收、设计与决策、规则与术语、工作与进度、现状与使用说明、验证与观察、来源材料）；八区为逻辑导航，不强制预建八个物理目录；
      * `current` 状态在同一业务主题/用途范围内全局唯一；多 feature 需求规格或多个有效 ADR 各自主管对应主题，合法共存为 `current`；集合目录不自动批准其全部子文件；
      * 提取细粒度章节锚点（`path#anchor`），基于标准 Markdown 标题 Slug 规则解析；若锚点不确定或存在重名标题，不盲目猜测死锚点，退回使用相对路径并在说明列文字标注；
      * 发现同主题竞争基准时，标记为冲突项，留待第 3 步聚合澄清。
    - **逐区覆盖与本地失效信号留痕**：遵循 [references/document-routing.md](references/document-routing.md) §2.1 第 5 项（子项目根发现）、§2.3、§2.4；先冻结搜索范围再扫描，八大逻辑区域逐区记录「实际搜索范围 / 发现情况 / 未覆盖原因」，并为每个发现项给出去向（已登记 / 拟登记 / 待裁 / 保护跳过 + 理由）；对已读取存量文档中的仓内相对路径引用记录「出处 / 引用原文/目标相对路径 / 解析基准 / 实际检查结果」；引用原文/目标相对路径仅记录非敏感条目，敏感或仓外引用按 §2.4 第 6 项只记类别、不暴露路径或原文；仅静态解析、现行语境且不存在的仓内引用标为待裁线索。判定口径、排除/敏感/静默边界与去向契约以该 reference 为唯一正文，本节不复述。

---

### 第 3 步：必要未知澄清 (拆分为通用澄清与门禁配置)

**执行顺序说明**：本步骤拆分为四个子阶段，按顺序执行：
- **3.A 通用纪律澄清**：语言无关，总是执行（访谈留存、文档归属）
- **3.B 语言与质量门禁配置**：语言相关，按探测结果条件触发（仅当探测到语言或用户显式选择配置时）
- **3.C 项目层 UI 装配（按需）**：语言无关，独立于 3.B；即使 3.B 被跳过（含空仓拒绝质量门禁）也要询问一次
- **3.D 执行方法层（按需）**：语言无关，独立于 3.B/3.C；引导用户按需启用 [execution-playbooks](recipes/execution-playbooks.md)

---

#### 3.A 通用纪律澄清（语言无关，总是执行）

本子阶段处理与编程语言无关的通用工程纪律事项，无论仓库是否为空、是否探测到语言清单，均需执行。

- **默认零提问**：能从仓库探测推导的事实不得提问。

##### 访谈记录与碎片想法留存偏好澄清

- 当探测判定留存策略未决、失效或存在冲突时，向用户呈现单次澄清问题；
- 阐明：需求研讨（如 `/grill-with-docs`）中产生的碎片想法对长期演进具有参考价值，但直接代码化存在偏离基准风险。直接收集启用的维度集合（支持 8 种任意正交组合，或明确回答「暂不配置」）：
  - `ideas`：想法池（在 docs/ideas/inbox.md 或用户选定路径留存未立项想法，标为 exploration）；
  - `minutes`：结构化纪要（在 docs/interviews/ 留存经脱敏的研讨背景、决议摘要与参与者记录，作为 reference）；
  - `raw_qa`：原始问答片段（独立敏感维度，默认不启用；仅在用户显式要求并提供经授权的私有存储位置时开启——推荐仓外安全引用别名（`private-storage`），其次为仓内规范相对路径 `docs/raw-qa/`（`private-repo`，仅在已核实仓库为私有时可选，且仓内路径须通过第 5 步的写前核验；Agent 不得自创其他仓内路径，用户明确指定除外；选仓内路径须先告知原文将进入 git 历史、仓库日后转公开即随之公开）；仓外别名遵循 `session-authorized` 机制，公开产物仅存安全别名，宿主绝对私有路径不入代码仓亦不建持久绑定表；仓外别名在当前会话未获明确授权映射则保持 unbound 待绑定，不写材料，下一会话重新按需授权，仓内私有相对路径无需会话授权映射）；
  - 或选择极简 `decisions-only`（全关：仅保留 CONTEXT.md 与 ADR，过程材料用完即弃）；
- **交互与确权契约**：
  - **交互类型必须为集合选择**：宿主提问工具提供多选能力（如多选/multi-select 开关）时，必须开启多选，`ideas`、`minutes`、`raw_qa` 各为一个独立可勾选项，`decisions-only`（仅决议，不留过程材料）也作为选项列出；仅当宿主多选能把 `ideas`、`minutes`、`raw_qa`、`decisions-only` 四项全部列为独立可选项时才使用多选；`暂不配置` 在容量允许时列为第五个选项，放不下时在题干写明「暂不配置请在自由填写栏写『暂不配置』」；四项列不全、或第五项放不下且控件无自由填写栏时，视同不支持多选控件，按下条自由文本降级处理。禁止以单选提问，禁止把 `ideas+minutes` 等组合列为互斥套餐来代替多选；宿主侧跳过或拒答按下文 `pending` 处理，不等于 `暂不配置`；
  - **宿主不支持多选控件时的降级**：只问一次自由文本问题：`要留存哪些材料？可写 ideas + minutes + raw_qa（可选一项或多项）、都要、decisions-only（仅决议，不留过程材料），或暂不配置。` 允许中文分隔符、空格及加号，不要求用户按编号单选，也不逐项追问已明确的维度；
  - **集合解析与歧义保护**：三维度去重后作为无序集合；`都要` 等明确表达为三项全开；`decisions-only` 是已确认的空集合，`暂不配置` 是 `unconfigured`，两者不能混同。维度与 `decisions-only`/`暂不配置` 混选、或表达不清时，仅就冲突澄清并保持 `pending`，不猜测用户选择。核验样例见 [references/verification.md](references/verification.md) §5；
  - **raw_qa 勾选不放宽约束**：勾选 `raw_qa` 或回答 `都要` 视为用户显式要求 raw_qa，但只确认留存意愿，不代替经授权的私有存储位置——仓外安全引用别名（`visibility.raw_qa` = `private-storage`），或仓库本身为私有时的仓内规范相对路径（`private-repo`）。勾选 raw_qa 但未给出私有存储位置时，同轮只追问一次三选问题：A「仓外私有存储（推荐）」填写安全引用别名（如 `vault:raw-qa`），选 A 而未给别名时在同一追问内再提示一次，仍无别名则整个留存问题 `pending`、零写入；B「当前仓库 docs/raw-qa/」仅在已核实仓库为私有时提供，提供时须告知用户原始问答将进入 git 历史、仓库日后转为公开即随之公开，记 `paths.raw_qa`=`"docs/raw-qa"`、`private-repo`，无需会话映射；C「不留存 raw_qa」按其余已选维度照常记录并告知用户 raw_qa 未生效（raw_qa 为唯一勾选时回到集合选择问题，不记录，不得记为 `decisions-only`）；仓库为公开或无法核实为私有时不提供 B，并在题干说明「当前仓库为公开或无法核实为私有，仓内选项不可用」；宿主无选择控件时降级为自由文本「raw_qa 存在哪里？可写：仓外别名（如 vault:raw-qa，推荐）、当前仓库（docs/raw-qa/，仅私有仓可选）或不留存。」（B 不可用时省略「当前仓库」部分）；追问无应答则整个留存问题保持 `pending`、零写入；选择时已随答案给出位置的不再追问；凡 raw_qa 落入仓内路径（经 B、随选择答案给出或用户指定的非规范路径），记录前均须告知用户原始问答将进入 git 历史、仓库日后转为公开即随之公开。位置齐备时 `dimensions` 中加入 `raw_qa`，位置写入 `paths.raw_qa`，`visibility.raw_qa` 取非 `none` 值（`private-storage` 或 `private-repo`）；仓外别名在当前会话未完成授权映射时记为 `unbound`、不写材料、不登记 ARTIFACTS，并明确告知用户「raw_qa 尚未生效，需提供授权存储后才会留存」，仓内私有相对路径无需会话授权映射；
  - **未答/超时（pending）**：用户无应答、超时或未回答时，保持问题待答，状态为 `pending`，**严禁静默假定默认选项，严禁在 `roles.md` 中写入任何 §3 留存策略或假定配置，严禁生成带未展开占位符的假 header，严禁写入留存文件**；
  - **明确暂不配置（unconfigured）**：用户明确回复「暂不配置」时，记录为 `unconfigured`，在 `roles.md` §3 写入 unconfigured 权威段落，继续其他独立 setup 事项；不作为 Matt 前置阻断项，不影响质量门禁；拒答或放弃作答但未说出「暂不配置」按上条 `pending` 处理，不写入；
  - 策略变更绝不追溯删除磁盘上已有历史材料。

##### 同主题冲突与文档归属澄清 (Document Homes & Conflict Clarification)

- **同主题冲突聚合与替代确认**:
  - 遵循 [references/document-routing.md](references/document-routing.md) §4.2 执行；
- **受控物理迁移规划 (Phase 2)**:
  - **默认首选**: 坚持 `preserve-existing`（原位保留与登记）为默认路径，绝不把"整理文档"等同于"必须迁移"；
  - **正当性准入**: 仅当用户显式要求重组目录，或存量文档位置严重违背工程规范时，Agent 方可生成迁移计划规范 `plan_spec.json`；
  - **确定性计划计算**: 调用 `node skills/lazypack-setup/scripts/doc_helper.mjs plan --cwd <targetRepo> --input <plan_spec.json>` 计算出站/入站相对链接重写、`docs/ARTIFACTS.md` Section 3 登记行追加、预期哈希以及双指纹（`input_fp` 与 `plan_fp`）；在命令中以重复 `--exclude <相对路径>` 传入当前生效策略与本次已确认拟写策略的 raw_qa 仓内路径并集，以及按 §2.1 第 5 项/§2.2 预检发现的嵌套 Git 根，保证迁移先执行时两种策略的敏感路径和嵌套仓库边界都受保护；角色文件及根 AGENTS.md / CLAUDE.md 均由 setup 保持原位，迁移源、目标或入站重写涉及它时停止该迁移计划，采用保留原位方案或先完成独立的角色引用更新后重新规划。
- **三种在途流程状态与写前零写入拦截**: 当探测到同一业务主题存在多份竞争基准（如 `specs/pay-v1.md` 与 `specs/pay-v2.md`）时，向用户呈现单次合并澄清；用户选定项标为 `current`；**仅当用户明确确认存在替代/废弃关系时**，被取代项才标记为 `superseded` 并互指新项；**若用户仅选定 current 但未确认其他旧项状态或关系未知，其他旧项严格保持待裁（`待裁 / unconfirmed`），严禁擅自自动降级为 `superseded` 或 `reference`**；原件物理位置保持不变，**首期绝不自动执行 git mv 归档**；已有登记行依首期保护不予覆盖；
- **用户请求迁移处理**: 若用户在交互中要求将文件物理搬迁至标准推荐目录，Agent 明确告知 Phase 1 仅支持保留既有原位登记（`preserve-existing`），物理迁移与链接重构属于 Phase 2 治理规划；询问用户是否接受原位保留登记；若用户不接受，保持**零写入并安全退出**；
- **三种在途流程状态与写前零写入拦截**: 未答/超时记为 `pending`，明确拒绝记为 `declined`，迁移未果记为 `migration-unsupported-declined`；三者均严禁写入登记册，对应零写入门禁必须在写盘前判定拦截，原件不降级，保持目标文件严格零相关写入；
- 策略变更绝不追溯删除磁盘已有历史文档。

---

#### 3.B 语言与质量门禁配置（语言相关，按探测结果条件触发）

本子阶段处理编程语言相关的质量门禁配置，按第 2 步探测结果条件触发。

##### 触发条件判定

- **已探测到语言清单**（优先级 1-5 分支）：
  - 若探测到有效的 `package.json`、`pyproject.toml`、`Cargo.toml`、`go.mod` 等语言清单文件，直接进入对应语言的配方推荐逻辑；
  - 根据第 2 步 §3 探测到的支持矩阵优先级，推荐对应配方或给出受限分支说明。

- **空仓或无语言清单场景**（优先级 6 新仓分支或完全空仓）：
  - 若目标目录为空目录或未探测到任何语言清单文件，**不自动假设用户需要配置质量门禁**；
  - 向用户明确询问：**"本仓库未探测到语言清单。是否需要配置质量门禁？"**
    * **选项 A：暂不配置**：跳过 3.B 全部内容，仅装配通用纪律（3.A 已完成），继续第 4 步；**3.C 的 UI 模板仍会单独询问，不随 3.B 一起跳过**；
    * **选项 B：现在配置**：进入语言选择与配方推荐流程（见下文"语言选择与配方推荐"）。
  - 若用户选择"暂不配置"，记录为 `gate-unconfigured`，继续装配通用纪律产物（常驻入口、`CODING_STANDARDS.md`、`RELEASE.md`、`docs/ARTIFACTS.md`、`docs/agents/roles.md`），不创建 Hook 文件，不配置 `core.hooksPath`。

##### 语言选择与配方推荐

当用户选择"现在配置"或已探测到语言清单时，根据固定层 §6.2 推荐默认工具：
    * Python 项目（满足优先级 3 条件）：推荐 `uv` + `ruff` + `ty` + `pytest` 配方（按项补缺提问：用户可按门禁槽位独立选择采纳或拒绝）；
    * TS/JS 项目（满足优先级 3 或优先级 6 新仓 TS 分支）：推荐 `ts-biome-vitest` 配方（包含 Biome、tsc 与 Vitest；按项补缺提问：用户可按 format, lint, type, test 槽位独立选择采纳或拒绝；CLI 产物询问是否需要 bin/parseArgs，询问是否启用 MCP 服务，这两项由人工按 [presets/ts-biome-vitest.md](presets/ts-biome-vitest.md) §5.3–§5.4 手工装配，暂不由 `setup_helper.mjs` 自动生成清单；配置所有权遵循 `tool-or-user` 原则，setup 实行零工具私有配置写入；单包 `pnpm-workspace.yaml` 仅用于自安装保护，不等同授权 monorepo；存在父级 workspace 或既有 `packages:` 时触发保护暂停，退出自动装包与 `package.json` 修改）；
    * **Recipe 4: 变异测试配方**（多语言优先级 0，可与基础配方并存的补充质检层）：
      - **适用条件探测**（遵循 [recipes/mutation-testing.md](recipes/mutation-testing.md) §2）：
        · TypeScript 路径：探测到 `package.json` 且依赖中包含测试框架（vitest / jest / mocha / karma）；
        · Python 路径：探测到 `pyproject.toml` 或 `requirements.txt`；
        · 可同时支持 TypeScript 与 Python（混合项目）。
      - **推荐时机**：在基础配方推荐之后、作为独立可选层询问；
      - **推荐内容**：
        · TypeScript：安装 `@stryker-mutator/{runner}`（根据探测到的测试框架选择 vitest-runner / jest-runner / mocha-runner / karma-runner）；
        · Python：安装 `mutmut>=2.5.1,<3`（result-ids 与缓存校验下限）；
        · 分发 5 个核心工具脚本到 `scripts/`（mutation-baseline.mjs, parse-stryker-report.mjs, parse_mutmut_report.py, mutmut_nightly.py, create-mutation-issues.mjs；源在包内 `assets/mutation/scripts/`）；
        · 多选触发面配置（GitHub Actions / 本地 cron/systemd / VS Code tasks）。
      - **未探测到测试框架处理**：若 TypeScript 项目未探测到支持的测试框架，给出信息性警告并跳过 Stryker 安装，但**仍分发工具脚本**（框架无关，可用于手动配置）；
      - **退出处理**：用户可选择退出变异测试配方；退出后不自动删除工具脚本与触发面文件（保护用户修改），再次 setup 时将其作为未接线的环境既有工具展示，需用户显式选择是否重新启用；
      - **边界声明**：变异测试**不进入 pre-commit Hook**（属于夜跑质检层，不是秒级提交前门禁）；零工具私有配置写入（不创建 `stryker.conf.js` / `setup.cfg [mutmut]`）。
  - **未命中配方适用条件时的处理**：若缺少 `pyproject.toml`（`python-uv-ruff` 不支持自动新建 `pyproject.toml`）或不满足配方条件，明确告知退出 Python 门禁配方并记为暂停项，通用纪律装配继续，不向用户发起无意义的配方提问；
  - **重跑与退出后的澄清边界**：
    * 若重跑探测成功恢复了有效出处与接线事实，且仓库状态未变：**默认零提问 (0 questions)**，不向用户重复报价或再次询问是否采纳已决定项；
    * 若仓库此前已退出配方且环境中有残留工具：再次 setup 时**严禁自动接线回配方**；将其作为未接线的环境既有工具向用户展示，明确询问用户是否重新启用配方接线或保持现状，必须有用户的显式选择；
  - **全拒绝分支行为规范**：
    * 若用户在澄清提问中**全部拒绝所有推荐工具**，且项目中无任何既有门禁：
    * **绝对不创建 `.githooks/pre-commit` 文件**；
    * **绝对不配置 Git `core.hooksPath`**；
    * 常驻入口 `AGENTS.md` / `CLAUDE.md` **保持原有通用稳定指针文本，坚决不向其中动态注入未接线状态**；
    * 仅在完成报告中如实记录未接线事实。
  - 明确询问用户是否采纳推荐安装默认工具，还是保持未接线（`missing`）。
  - 阐明：用户接受推荐仅授权生成安装计划与条件分支，不等于工具已装好，更不等于门禁已生效。
  - 每个问题必须声明“为什么仓库内无法可靠确定”并附推荐选项。
  - **跨子阶段复用**：访谈留存澄清由 3.A 唯一承担；3.B 不再次展示留存问题，也不把已确认的维度集合压缩为互斥单选。只有新发现真实冲突时回到 3.A 按原契约澄清。
  - **同主题冲突与文档归属澄清 (Document Homes & Conflict Clarification)**：
    * **同主题冲突聚合与替代确认**:
      - 遵循 [references/document-routing.md](references/document-routing.md) §4.2 执行；
    * **受控物理迁移规划 (Phase 2)**:
      - **默认首选**: 坚持 `preserve-existing`（原位保留与登记）为默认路径，绝不把“整理文档”等同于“必须迁移”；
      - **正当性准入**: 仅当用户显式要求重组目录，或存量文档位置严重违背工程规范时，Agent 方可生成迁移计划规范 `plan_spec.json`；
      - **确定性计划计算**: 沿用 3.A 的计划计算与排除参数契约（当前及拟写策略的 raw_qa 仓内路径并集）；已有计划不重复生成。新增真实变更须回到整体确认，不能沿用另一份计划的审批指纹；
    * **三种在途流程状态与写前零写入拦截**: 当探测到同一业务主题存在多份竞争基准（如 `specs/pay-v1.md` 与 `specs/pay-v2.md`）时，向用户呈现单次合并澄清；用户选定项标为 `current`；**仅当用户明确确认存在替代/废弃关系时**，被取代项才标记为 `superseded` 并互指新项；**若用户仅选定 current 但未确认其他旧项状态或关系未知，其他旧项严格保持待裁（`待裁 / unconfirmed`），严禁擅自自动降级为 `superseded` 或 `reference`**；原件物理位置保持不变，**首期绝不自动执行 git mv 归档**；已有登记行依首期保护不予覆盖；
    * **用户请求迁移处理**: 若用户在交互中要求将文件物理搬迁至标准推荐目录，Agent 明确告知 Phase 1 仅支持保留既有原位登记（`preserve-existing`），物理迁移与链接重构属于 Phase 2 治理规划；询问用户是否接受原位保留登记；若用户不接受，保持**零写入并安全退出**；
    * **三种在途流程状态与写前零写入拦截**: 未答/超时记为 `pending`，明确拒绝记为 `declined`，迁移未果记为 `migration-unsupported-declined`；三者均严禁写入登记册，对应零写入门禁必须在写盘前判定拦截，原件不降级，保持目标文件严格零相关写入；
    * 策略变更绝不追溯删除磁盘已有历史文档。

---

#### 3.C 项目层 UI 装配（独立按需，不受 3.B 结果影响）

本子阶段只决定"要不要套用 UI 模板"，与语言质量门禁彼此独立：**即使 3.B 被跳过**（用户选择"暂不配置"、空仓拒绝质量门禁、或记录为 `gate-unconfigured`），也必须在此单独询问一次。

- **询问时机**：3.A 完成后、进入第 4 步之前，单独问一次，与 3.B 是否执行无关。
- **适用条件**（Recipe 5: React + Vite App Shell 1）：
  - 目标是文件/任务/消息/设置型 Web 客户端，需要开箱可跑的 L2 外壳 + L1 控件；
  - 目标为空目录或干净前端目录，Node 24 + npm 可用（**首轮唯一保证路径**）；
  - 已有 Ant Design/ProComponents、其他 shadcn style、Next.js/Vue、非 npm 包管理器，或 Node 主版本不是 24：退出，说明冲突项，不混装、不迁移、不换源。
- **与语言门禁的关系**：不是"与语言门禁配方并存"。UI 配方不复制 TS 门禁规则，也不把起始副本的 npm + oxlint 脚本当成目标门禁政策；npm 项目即使采纳 TS 配方也只走 `alternative-manager` 受限分支（保留现有命令、不迁 pnpm）。
- **配方正文**：[recipes/react-vite-app-shell.md](recipes/react-vite-app-shell.md)；起始副本随包分发，在 [assets/react-vite-app-shell-1/](assets/react-vite-app-shell-1/)（ShadcnStore 免费 Block + shadcn/ui Base Nova，MIT，合成数据）；缺失或包检查失败时按配方 §5.1 报错停止，不从别处补取。
- **边界**：L2 App Shell + L1 控件，不是 L3 业务页；不覆盖已存在文件（首轮只支持干净/空目标，任一目标路径已存在即零写入退出）；`New task` / `Open task`、侧栏移动端搜索框是未接线占位。
- **不采纳时**：记录 `ui-recipe-declined`，不展示模板产物、不产生任何写入；重跑 setup 时作为按需项再次询问，但不自动套用。

---

#### 3.D 执行方法层（按需）

本子阶段决定是否装配项目级执行方法层模板，与语言门禁（3.B）及 UI 模板（3.C）彼此独立，可单独启用或跳过：

- **询问内容**：询问用户是否装配 `execution-playbooks`（含 10 份任务执行 Playbook、24 条按需原则单文件、子代理契约、项目本地验证技能模板、多引擎工具映射表与 Node 标准库静态校验器；配方正文见 [recipes/execution-playbooks.md](recipes/execution-playbooks.md)，随包资产在 [assets/execution-playbooks/](assets/execution-playbooks/)）。
- **激活与上下文预算**：显式按需点名激活，不注册常驻 SessionStart Hook，对常驻 `AGENTS.md` / `CLAUDE.md` 受管块新增 **+0 字节**；按需单任务读取仅加载命中 Playbook 与原则叶正文。
- **写盘与保护**：全部 17 项资产均以 `seed-copy-if-absent`（`managed: false`）写入，目标已存在时原位保留不覆盖；如启用，随 `setup_helper.mjs verify` 一并运行只读 `playbooks-static` 校验。
- **不采纳时**：记录 `playbooks-recipe-declined`，不纳入计划、零写入；严禁未获用户选择私自写入。

---

### 第 4 步：生成拟写入草案与整体确认 (Overall Confirmation)

**托管产物写前基线**：复用第 2 步在任何写入前采集的基线；如本轮新增目标路径，应在展示和确认草案前为尚未写过的路径另建基线，保留此前基线，最终逐份核验。显式文件列表、基线与写入 spec 均放系统临时目录，按 [managed-blocks.md §5.3.1](references/managed-blocks.md#531-确定性写入与最终核验) 操作；不得用实时文件刷新原基线来掩盖并发变化。草案渲染与最终写盘使用同一份已展开模板。

**条件渲染说明**：本步骤根据第 3 步的执行结果，条件渲染草案内容：
- 若 3.B 已执行（配置了质量门禁）：展示完整草案（通用纪律产物 + 质量门禁产物）
- 若 3.B 被跳过（用户选择"暂不配置"或空仓未配置门禁）：仅展示通用纪律产物，不展示 Hook 文件、依赖安装计划、门禁接线清单等质量门禁相关内容
- 若 3.C 采纳 Recipe 5：无论 3.B 是否执行，都额外展示"UI 装配产物"（完整复制清单、`npm ci` 副作用、复验命令与哈希核对）
- 若 3.D 采纳 `execution-playbooks`：在确认清单中展示 17 项非受管种子复制/原位保留动作、常驻入口 +0 字节声明及 `check_playbooks.mjs` 只读核验说明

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

**确定性写入与执行管线入口（第 5 步第 1–5、7、8 项及末尾核验）**：最小新仓清单初始化与按字段补缺（5.1）、按配方去重后的单次批量依赖安装（5.2）、逐项可调用核验（5.3）、只读基线检查（5.4）、角色/常驻入口/编码标准/发布纪律/Hook 的托管块与固定指针渲染（5.5、5.7）及生效动作（5.8），统一由 `node scripts/setup_helper.mjs` 的 `plan → render → execute → verify` 确定性管线驱动：声明式 `answers.setup.preset` 产出条件计划分支，确认后一次调用 `execute --approved-fp <planFp> [--baseline <baseline.json>] [--execution-out <execution.json>]` 按序完成安装、核验、基线与托管块条件物化写入；AI 不手写 `gen`/`input`/`fp`/转义，也不得改用文本 Edit 或临时指纹算法。字段、失败归因与幂等契约以 [references/setup-pipeline.md](references/setup-pipeline.md) 为准；`docs/ARTIFACTS.md` Section 3 仍按第 6 项专用契约处理。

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
   - `docs/ARTIFACTS.md`：
     * **前置门禁裁决与整文件保护**：在对本文件开展任何写入前，首先裁决前置保护与零写入门禁。若目标文件处于 `PAUSE`、`BROKEN` 或未托管状态，保持整文件保护零写入；若同主题冲突或留存策略处于 `pending` 或 `declined`，对应项的零写入门禁必须在写盘前判定拦截，严禁写入后再宣布零写入；
     * **统一写前重读防外部并发篡改 (Unified Pre-write Re-read Defense)**：在执行写盘前，重新读取磁盘上的目标文件：
       - 若目标文件为 NEW（拟新建）且本轮第 0 项迁移没有创建它：校验磁盘上目标文件物理不存在；若磁盘上已意外出现该文件，立即触发 `PAUSE`；
       - 若目标文件为既有文件：读取其实时磁盘字节并计算 SHA256，与第 4 步记录的统一写前基线哈希 $H_{\text{baseline}}$ 比对；仅本轮第 0 项迁移已改变的文件，按该步已批准且核验一致的预期输出哈希比对。若哈希不符（表明在用户确认期间被外部并发修改），**立即触发 `PAUSE` 暂停写盘并向用户告警**；绝对禁止覆写外部改动，亦不执行回滚；绝不将外部并发变更吸收为己方基线；
     * **内存统一合并 (In-Memory Merge, 彻底消除自身写入误判并发)**：重读核验通过后，在内存中统一计算受管区与协作区变更：
       - 受管区：严格基于前置存在核验（`docs/agents/issue-tracker.md`）及上述独立产物的真实写入成功状态渲染登记行；重新从磁盘采样 Layer 0 依赖状态生成最终 `header.input` 并计算 `fp`；若某产物处于 `PAUSE`、`BROKEN` 或未托管状态，彻底省略对应登记行；若受管块内容与磁盘已有托管块完全一致，判定为 `NO-OP`；
       - 协作区 (Section 3)：四类登记对象（本地文件/章节存在且非空、存在的目录索引入口、声明的外部 URL 不抓取、留存协作种子与私有绑定维持原有 session-auth 契约）经确认后按 5 列推荐表头（或既有兼容排版）与 POSIX 规范相对路径/章节锚点（`path#anchor`）去重追加；绝不覆盖已有旧表头与人工行；
     * **单次原子写盘 (Single Atomic Write)**：将合并后的完整文档一次性写入磁盘，写后立即读回核验；托管块 NO-OP 与 Section 3 追加完全正交（即使受管块 NO-OP，若有经确认的协作区条目，单次写入仅更新协作区内容，块外与块内字节均精确受控）；原生换行格式（CRLF 或 LF）、BOM 状态及缺失末尾换行时的单换行分隔符严格保持。
7. **后改既有入口 (F07)**：
   - 常驻入口（`CLAUDE.md` 或 `AGENTS.md`）：由 `setup_helper.mjs` 按 Layer 0/1 依赖真实状态决定四行固定指针的保留或省略（同轮若经第 5.6 步写入 `docs/ARTIFACTS.md`，须按 `stage: "layer0"` → §5.6 → `stage: "resident"` 两阶段生成与执行），随后由 `managed_blocks.mjs` 以目标文件原始换行和块外字节保护写入；不再由 AI 自由撰写指针或指纹。
   - 若有既有 Hook 管理器：按既有约定追加受控调用行。
8. **生效副作用（已迁入管线）**：
    - `core.hooksPath` 与可执行位由 `setup_helper.mjs execute` 按计划里的生效动作完成，AI 不再手工执行 `git config` 或 `chmod`：原生 Hook 计划与执行要求 `--cwd` 就是 Git 实际 worktree 根；`git-config-set` 分别读取直接本地值与包含 Git includes 的有效值，任一非 `.githooks` 自定义值都拒绝覆盖。有效值已是 `.githooks` 时记 `already-set` 且不写入（重跑零写入）；仅在两者均未设置时于写站点再次复核并新增直接本地值，出现第三值即停。`chmod-exec` 只在 POSIX 生成，计划快照包含权限与硬链接数；计划 no-op 前也核对权限漂移，多硬链文件一律拒绝，确认后在当前权限位上加执行位并读回（相当于 `chmod a+x`，由 `verify` 等价 `test -x` 核验）。Windows 没有可执行位，不生成该动作。全拒绝分支（计划里没有 Hook 写入动作）不生成这两项，也就不配置 `core.hooksPath`；
    - **Hook 静态验收与最终核验（确定性只读入口）**：原生 `.githooks/pre-commit` 写盘、生效配置完成后，运行 `node <lazypack-setup目录>/scripts/setup_helper.mjs verify ...`（命令见下方「最终产物检查」）。它读取**原始字节**，委托随包 `scripts/verify_hook_install.mjs` 检查 shebang（含 BOM / 首行换行）、shebang 之后的任何 CR 字节、**唯一完整起止标记及正文 `fp`**、父目录/文件真实路径安全、当前用户 POSIX 有效执行权限以及以 `git config --null` 读取的实际生效 Git Hook 路由，并委托 `managed_blocks.mjs verify` 核对托管块；不运行真实 Hook、不运行项目测试、不修改 Git 配置、不写目标仓文件。对 Husky、Lefthook 等管理器入口不套用本原生 Hook 检查器。Node 不可用时不得声称脚本已运行；只可按同等字节与路由检查逐项给出真实证据，做不到则静态激活状态标 `未验证`。静态验收通过（`CONFIGURED_STATIC_ONLY`）仅能记 `静态配置就绪`，**不能**代替下条 Git 原生调用或证明质量检查已通过；
    - **Hook 运行时验证（确定性步骤，含安全门控）**：触发条件为本轮实际新建/更新了 Hook 文件、变更了 `core.hooksPath` 或补加了执行权限；`verify` 据此判断。触发后默认仍只做静态核验，结果文件里 `hook-runtime` 记 `ran: false` 与原因；仅当已获用户显式安全授权（或在隔离验证环境中运行）时带 `--hook-run authorized`；实跑前还必须由 `managed-blocks` 与 `hook-static` 通过、重扫命令事实与 `factsFp` 一致、有效 Hook 列表没有计划外 `hook.pre-commit.command`，任一不满足都禁止执行。满足后才由 Git 原生 `git hook run pre-commit`（当前仅管理 `pre-commit`，后续扩展按同一模板）触发验证，记录实际调用的命令、退出码与四槽各自的 `[lazypack]` 输出证据；**仅凭 Git 退出码 0 不足以宣称门禁执行**，四槽各有至少一条模板真实的 Running、结果、复用、跳过或阻断 `[lazypack]` 记录才算运行时已验证；任意槽位前缀文本不算证据。若已有 Hook 在块前 `exit 0` 或无证据证明四槽实际到达，记 `运行时未验证`，不得称门禁通过；严禁以 `sh <file>` 等显式解释器直调替代——解释器直调不要求 shebang，会掩盖首行缺失缺陷；**安全门控**：若 Hook 内含 `not-run` 或副作用未知的接线命令，不得直接执行整条 Hook——须先获用户显式安全授权，或在隔离验证环境中运行；无法安全执行时保留 `not-run` 并在完成报告中如实标注运行时验证不可用及原因；仅当环境客观无法执行（如无 git 可用）时才允许跳过，且必须在完成报告中标注 `未验证` 并写明具体原因。
9. **会话内三态恢复保护**：
   - 若操作中断或失败，回退升级块时完整恢复旧块字节 $S_{\text{pre\_block}}$（含旧头与旧标记）；
   - 依赖文件仅在 $S_{\text{curr}} == S_{\text{agent}}$ 时直接写回 $S_{\text{pre}}$ 原始字节文件；
   - `core.hooksPath` 仅在当前值等于代理写入值时执行防覆盖恢复。

**最终产物检查（已迁入管线）**：最后一次正文或元数据修改后，运行 `node <lazypack-setup目录>/scripts/setup_helper.mjs verify --cwd <目标仓根> --plan <plan.json> --baseline <本轮原始基线JSON> [--execution <execution.json>] --out <result.json>`。`plan.json`、基线与执行记录必须是 `execute` 用过或产出的那几份（工具核对基线原始快照、执行记录 `resolvedSlots`/执行结果/退化状态一致性以及清单非依赖摘要 `expectedNonDepFp`/`expectedProjectHeaderFp`，不接受事后另取快照或篡改结果），结果文件放目标仓外（且不能是目录等非普通文件）并不得覆盖计划、基线（含内部保留基线）或执行记录（含内部保留执行记录）。若 `execute` 未收到外部 `--baseline` 或 `--execution-out`，其成功结果会返回并保留内部生成的 `baselinePath` 与 `executionPath`，后续 `verify` 必须使用（带 `--hook-run authorized` 时若缺失或未通过前置安装/可调用核验均以 `blocking: true` 记 `RUNTIME_PREREQUISITE_FAILED` 并阻断实跑）。两阶段安装必须分别保留并核验 `layer0` 与 `resident` 的**两份 plan/baseline**，完成报告合并两份结果；只验其中一份不算完成。任一结果退出码非零（`outcome: blocked`）则本轮未完成，按对应结果文件的 `checks[].failures` 与 `actions[]` 列明原因并暂停；不得只修好 Hook 指纹就宣称所有产物有效。结果文件（`lazypack-result/1`）里的 `outcome`、`checks`、`actions`、`slots`（含 `baseline`）与 `provision` 是第 6 步完成报告的数据来源：`ran: false` 的项如实写「未运行」及原因，不得写成通过；`partial` 表示存在适用的运行时核验但未验证，不适用的 Hook 运行时检查不妨碍纪律产物得到 `done` 或 unchanged 重跑得到 `noop`。该检查确认受管 header、变量展开、正文指纹、原始块外字节、Step 5.1–5.4 执行记录及本轮预期写入状态；除带 `--hook-run authorized` 且通过前置安全复核外不执行项目命令。NO-OP 需通过同一检查，不能只比较 input/fp。字段定义见 [references/setup-pipeline.md §8](references/setup-pipeline.md#8-验证结果文件lazypack-result1)。

---

### 第 6 步：输出诚实完成报告 (Honesty Report)

写入完成后，输出结构化报告，严格区分各层次事实（遵循 [references/verification.md](references/verification.md) §4 与 §5）：
- **既有命令保留事实**：逐字比对结果与聚合覆盖、执行来源、共享槽按 verification §3.3/§4 报告；只有有效调用字符串确实一致才可声称原样保留，工作目录适配另列。
- **依赖安装事实**：列出实际执行的批量安装命令、退出码与命令可调用核验结果；未执行真实安装的环境明确说明为“流程演练”；若有环境残留独立说明。
- **产物写入与登记事实**：逐项列出路径、实际操作状态（`new` / `append` / `unchanged` / `preserved` / `skipped`）、`src`、`gen`、`fp`。必须准确描述实际发生的操作，严禁使用含混的“已省略”掩盖保护或未修改事实：
  * **拟生成与写入项**：若产物已受管写入，且某下游依赖暂停/损坏，分别准确报告“本轮拟生成内容未纳入该产物指针/登记行”及“实际写入后该文件不存在该行”；
  * **登记册本身处于 PAUSE / BROKEN / 未托管时**：明确报告“登记册已保留受保护原样，本轮未做登记变更”；严禁声称在其中删改或省略了任何登记行；即便原始人工登记册包含过时记录亦不擅改，如实解释未托管保护边界；
  * **登记册处于受管 NO-OP 时**：明确报告“登记册内容未变（未写盘）”，如实说明磁盘当前已有登记行，严禁虚报为本轮重写；
  * **常驻入口按实际状态报告**：仅在实际追加/更新托管块时报告“指针已按受管产物实际状态条件写入”；若常驻入口被保护、暂停或未写入，严禁声称已修改指针；
  * **部分失败或中断时**：分别记录实际成功写入项与保留未动项，严禁虚报交付状态。
  * **CHANGELOG 播种事实**：如实报告 `scripts/changelog.mjs` 与 `scripts/check_report_layers.mjs`（`copied` / `preserved` / `skipped`）及 `CHANGELOG.md`（`created` / `exists-kept` / `not-run` / `exec-failed`）的实际状态与 Section 3 登记结果；严禁把骨架文件存在描述为「版本区段已由提交生成」，严禁把校验器已复制描述为「报告已分层核验」。
- **文档归属与迁移事实 (Document Homes & Migration Facts)**：
  * 列出原位保留项与 Section 3 登记结果；
  * 列出物理迁移项（源路径、目标路径、预期 SHA256 核验结果、源文件删除核验）；
  * 列出全仓入站引用重写结果；
  * 列出 WAL 终态记录与隔离备份目录位置；
  * 若发生冲突或失败，明确报告是补偿回滚成功（恢复初态）还是因 `pre_rollback_collision` 暂停挂起；
  * 明确死链核验范围仅限于有界扫描范围内的 Markdown 标准相对链接。
  *如实列出识别到的业务文档、物理路径（保留原位）、归属的 8 个知识区、分配的角色与状态（`current` / `superseded`）、同主题裁决结果；若因并发冲突或用户拒绝而暂停/未写入，如实记录为 `pending` / `declined` / `migration-unsupported-declined` 并说明零写入事实；明确报告“所有既有文档保留原位，未执行物理移动或迁移”。
  * **逐区覆盖事实**：按 [references/document-routing.md](references/document-routing.md) §2.3 列出八大逻辑区域逐区记录（实际搜索范围 / 发现情况 / 未覆盖原因；显式排除项只写类别，不复述敏感路径）与每个发现项的去向（已登记 / 拟登记 / 待裁 / 保护跳过 + 理由）；某区未发现时保留实际搜索范围并写明「未发现」；「已完整覆盖」仅指声明的有界范围；说明搜索范围如何冻结及本次范围调整（如有）。
  * **本地引用检查事实**：按 §2.4 列出本轮所有已读取文档中的仓内相对引用检查清单（CI/脚本路径引用为其中一类）（出处 / 引用原文/目标相对路径 / 解析基准 / 实际检查结果；引用原文/目标相对路径仅记录非敏感条目，敏感或仓外引用按 §2.4 第 6 项只记类别、不暴露路径或原文），仅将静态解析、现行语境且不存在的仓内引用标注为**待裁线索**，如实记录本轮是否获得用户授权处理以及实际处理结果（未获授权即保持原样）；对存在、未知、动态、外部与历史/示例引用写明类别，未伪判 missing；未执行任何所发现命令，未出仓或读取敏感文件。
- **留存策略与协作材料事实**：如实报告访谈留存模式与启用维度（`decisions-only` / `ideas-pool` / `minutes-only` / `raw-qa` / `hybrid` / `unconfigured` / `pending`）、目标路径、纪要入口建立情况与可见性；未答或超时如实报告为“待确认 pending（未配置，零写入）”；用户明确回答「暂不配置」报告为“用户明确暂不配置 unconfigured”；私有原文报告存储形态与状态（仓外别名未绑定标 `unbound`，仓内私有相对路径标 `private-repo`，不虚报已交付）；既有人工文件报告为“人工产物受保护引用（未覆盖写盘）”。
- **门禁状态**：逐项列出 `format`、`lint`、`type`、`test` 的接线状态（`wired` / `missing` / `install-failed` / `n/a`）；若存在 `install-failed`，重点告警阻断风险。
- **门禁实跑与出处事实**：记录各命令实跑退出码（若 pytest 因无用例退出 5 明确说明为无用例收集而非错误）；记录配方标识、版本与四槽出处记录（全已有未采用时明确记录省略出处行）。
- **Git Hook 激活证据 (F06)**：
  * 严格区分 `静态配置就绪 (Configured)` 与 `运行时已验证 (Runtime Verified)`；激活状态、实际调用的命令、退出码与四槽 `[lazypack]` 证据一律从验证结果文件的 `checks[]` 与 `slots[].runtime` 渲染，`ran: false` 的项写「未运行」及原因，不凭记忆或推断补写；
  * 本轮实际新建/更新了 Hook 文件、变更了 `core.hooksPath` 或补加了执行权限时，`git hook run <hook-name>` 为必测项（见第 5 步「生效副作用」），不得以解释器直调替代；含 `not-run` 或副作用未知命令时须经安全门控（显式授权或隔离环境），无法安全执行时保留 `not-run` 并如实标注运行时验证不可用及原因；仅因客观环境限制未执行时才允许标注 `未验证` 并写明具体原因；其余未经 Git 原生机制实际触发调用的情形，激活状态必须如实标为 `未验证`（仅标明配置就绪）；
  * 若 Git 原生调用了 Hook 但门禁命令返回非零，如实记录“Git 调用已验证，但门禁检查失败”，绝不谎称检查通过；若处于全拒绝分支，明确断言 Hook 缺席。
  * 注明新克隆机器启用步骤。
- **未验证项标注**：`RELEASE.md` 块外平台打包段与未经实操的发布命令明确标 `未验证`。选定方案不等于上传已验证；未选定草稿不得陈述为现行打包事实。
- **三态恢复清单**：依据会话内 $S_{\text{pre}}$ 快照提供新建文件的精确删除清单（`rm ...`）、既有修改的托管块行级恢复指引与依赖文件写回说明；绝不提供全局 reset/clean 命令。

---

## 参考文献与资源

- [references/DECISIONS.md](references/DECISIONS.md)：本包固定层的派生快照（只读事实源；版本以本文件 frontmatter 的 `fixed layer (x.y.z)` 为准）。
- [presets/python-uv-ruff.md](presets/python-uv-ruff.md)：首发 Python 质量门禁配方数据卡（只读源）。
- [presets/ts-biome-vitest.md](presets/ts-biome-vitest.md)：TypeScript/JavaScript 质量门禁配方数据卡（只读源）。
- [recipes/mutation-testing.md](recipes/mutation-testing.md)：变异测试配方数据卡（只读源，多语言优先级 0 补充质检层）；分发资源在 [assets/mutation/](assets/mutation/)。
- [recipes/execution-playbooks.md](recipes/execution-playbooks.md)：执行方法层按需配方数据卡（只读源）；随包分发 17 项资产在 [assets/execution-playbooks/](assets/execution-playbooks/)。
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
- [scripts/setup_helper.mjs](scripts/setup_helper.mjs) 与 [references/setup-pipeline.md](references/setup-pipeline.md)：setup 管线入口（`scan`、`readback`、`plan`、`render`、`execute`、`verify`）及其事实、回答、计划与验证结果文件的格式；当前已迁入第 2 步第 4、7 项，第 5 步第 5、7、8 项与末尾的最终产物检查，第 5 步第 6 项登记册仍按本文执行。
