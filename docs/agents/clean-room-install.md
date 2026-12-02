# 净室安装测试

本文说明 `scripts/test_clean_room_install.mjs`（#109/#113）测了什么、没测什么，并逐步列出 `skills/lazypack-setup/SKILL.md` 的哪些环节有确定性入口。「步骤覆盖表」一节由该测试机器核对：表里每一行的第一列必须是 `SKILL.md` 的一个步骤编号，唯一的例外是没有编号的「5（最终产物检查）」；`SKILL.md` 的每个步骤编号也必须在表里出现。测试只核对第一列，不核对各行的「覆盖情况」写得对不对。

测试通过只说明：包里现有的确定性入口，在一个只有 skill 目录的环境里能把四份夹具装配到下文列出的程度。它不说明 setup 整体可用，表里标「未覆盖」的环节没有任何证据。

## 测试做什么

- 把 `skills/lazypack-setup/` 拷到系统临时目录，夹具仓库拷到旁边并 `git init`。装配全程只调用拷出的那份 skill 里的脚本，不调用本仓库其他脚本。
- 用夹具旁的 `answers.json` 组装管线输入 `answers.setup`（采用声明式 `preset`），先做第 1 步的包完整性检查，再由 `managed_blocks.mjs snapshot` 冻结原始写前基线，并在系统临时目录生成跨平台离线 `pnpm`/`uv` 工具桩追加至受测 `PATH`（零外网），然后调用 `setup_helper.mjs` 的 `scan → readback → plan --readback → render → execute --baseline --execution-out → verify --baseline --execution` 顺序完成首遍装配，再原样跑第二遍。包检查没通过就在写任何文件之前停下。
- 第一遍之后断言：
  - 拷出的 skill 通过包完整性检查；
  - `render --plan` 输出含计划指纹与 Step 5.1–5.4 动作预览的确认清单，且 `execute --baseline --execution-out` 返回 `status === 'applied'` 并写出执行记录；
  - Step 5.1–5.4 由管线真实执行并经离线工具桩调用日志核对：TS 仓按字段补齐 `package.json`（保留既有字段与 `mixed-language` 既有脚本，按 `detectTsSourcePaths` 动态填路径）并创建单包防护 `pnpm-workspace.yaml`，单次批量安装按采纳槽去重且 Windows/POSIX 原样透传 `@types/node@^24.0.0`，`py-new` 保留既有 `pyproject.toml` 且 `pytest` 退出 5 记为 `failed (no tests collected)` 同时槽位保持 `wired`；
  - `.githooks/pre-commit` 存在，第一行是 `#!/bin/sh`，全文没有 CR，POSIX 上有可执行位，`core.hooksPath` 指向 `.githooks`，并通过 `setup_helper.mjs verify`（内含 `verify_hook_install.mjs`）；
  - 既有门禁命令（如 `mixed-language` 已有的 `lint`/`test`/`type`）原样保留且出处为 `wired:existing:pre-existing`，仅空缺槽位由配方经 Step 5.1–5.4 补齐，并通过 `setup_helper.mjs readback`；Hook 里恰有一行出处行，配方身份与四槽出处整行核对；
  - 缺失产物走 `create`，已有的常驻入口走 `append` 且原有字节保留在托管块之前；独立无标记既有文件（如 `doc-stale` 的 `RELEASE.md`）保持 `PAUSE` 跳过写入且逐字节不变；已写入的受管文件都不残留占位符，并由 `verify` 携带 `execute` 用过的写前基线通过 `managed_blocks.mjs verify`；
  - 常驻入口的四行固定指针跟随依赖的真实状态：登记册未写或独立文档处于 `PAUSE` 时省略对应指针行；
  - 留存段落写进角色文件，想法池种子与纪要目录跟随第 3 步的选择；
  - 三份原样复制的种子与模板逐字节相同，`CHANGELOG.md` 由随包 `templates/changelog.mjs init` 建出。
  - 验证结果文件（`lazypack-result/1`）核验齐全：`managed-blocks` 与 `hook-static` 通过，`hook-runtime` 未运行并写明原因，首遍 `outcome` 为 `partial`（静态就绪、运行时未验证），各 Step 5.1–5.4 动作均 `ok: true`；生效动作 `git-config-set` 为 `set`，确认清单里列出了它；
- 第二遍之后断言：无变更重跑时 `render --plan` 输出空串（零确认），**零次外部工具桩调用**（不重装、不重复运行核验与基线），已写入的托管产物全部 `noop`，种子全部原位保留，生效动作记 `already-set`，验证结果 `outcome` 为 `noop`。工作树里（不含 `.git`）每个文件的字节和修改时间都没有变化，权限位只在 POSIX 上核对，Windows 上不核对。`.git` 目录里只核对 `.git/config`：生效配置先读后写，第二遍不写它，字节与修改时间都不变。
- 另有两类覆盖 Step 5.2–5.3 分支的净室专项：
  - `no-install` 显式契约分支：跳过 `pnpm add`（0 次安装调用），预装工具可用时经 `--version` 核验判 `wired`（`outcome: 'partial'`），工具不可调用时判 `install-failed:preset:install-error` 且 `verify` 退出 1（`outcome: 'blocked'`）；
  - `mixed-language` 安装失败专项：批量依赖安装两次失败后如实写出 `residualFiles`（含 `pnpm-lock.yaml`）、`rollbackClaim: false` 与 `partialWritePossible: true`，仅将接入槽 `format` 记为 `install-failed:preset:install-error`、原有 `lint`/`test`/`type` 保持 `wired:existing:pre-existing`，`verify` 退出 1（`outcome: 'blocked'`）。
- 反例分两段，都从「在拷出的 skill 里删掉 Hook 模板的 shebang」开始：
  - 只改模板：包检查失败，装配停下，目标仓没有任何改动，也没有取基线；
  - 再用 `package_manifest.mjs generate` 把清单按改过的模板重新生成：包检查通过，装配继续，写出的 Hook 第一行不是 shebang，`setup_helper.mjs verify` 退出 1，结果文件 `outcome` 为 `blocked`，`hook-static` 以 `WRONG_NEW_SHEBANG` 失败。

不做的事：

- 不执行任何由 AI 按提示词完成的环节（探测、访谈、草案确认、撰写、完成报告）。
- 净室本身不联网安装真实依赖，Step 5.2–5.4 的真实工具链实跑由 `scripts/test_preset_real_toolchains.mjs`（CI `real-toolchains`）覆盖；净室不触发真实提交。
- 不测文档迁移，只测默认的原位保留。
- 不测真正的存量仓：`ts-new`、`py-new` 是全新仓；`mixed-language` 与 `doc-stale` 带有混合语言入口或既有文档，但没有既有 Hook、既有托管块或既有登记册。

## 怎么运行

```
node scripts/test_clean_room_install.mjs
node scripts/run_tests.mjs test_clean_room_install
```

只用 Node 标准库和 git。`.github/workflows/tests.yml` 的 `clean-room` 作业在 Linux、Windows、macOS 三个 runner 上各跑一次。

## 夹具与回答文件

夹具在 `scripts/fixtures/clean-room/`，每份一个目录：`repo/` 是目标仓的初始内容，`answers.json` 是预置回答。

| 夹具 | 项目 | 留存选择 | 配方 |
|---|---|---|---|
| `ts-new` | 全新 TypeScript | 想法池与纪要 | `ts-biome-vitest`，四槽全采纳 |
| `py-new` | 全新 Python | 只留决议 | `python-uv-ruff`，四槽全采纳 |
| `mixed-language` | 含既有 TS 门禁与 Python 入口的混合仓 | 只留决议 | 接入 `ts-biome-vitest` 补齐 `format`，既有槽原样保留并过 `readback` |
| `doc-stale` | 含无标记 `RELEASE.md` 与死链的旧文档仓 | 只留决议 | `ts-biome-vitest`，`RELEASE.md` 保持 PAUSE 逐字节不变 |

`answers.json` 分两段，含义不同：

- `step3_answers`：`SKILL.md` 第 3 步会向用户提的问题和这份夹具的回答。
- `assumed`：仅保留常驻入口文件名（`resident_entry`）与仓库可见性（`repo_visibility`）；原 `slot_results` 与 `resident_pointers` 占位已彻底退场。四行固定指针由 `setup_helper.mjs` 的 `RESIDENT_POINTERS` 生成，Step 5.1–5.4 槽位状态与命令由管线联合跨平台离线工具桩真实产出。

夹具按通过第 1 步前置双检的样子准备：带 `docs/agents/issue-tracker.md` 和含 `## Agent skills` 块的 `AGENTS.md`。夹具不设换行属性，Windows 检出后 `AGENTS.md` 是 CRLF，顺带覆盖 `append` 沿用既有换行的路径。

## 步骤覆盖表

覆盖情况的四个词：

- **入口**：调用了包内脚本的确定性入口。
- **胶水**：包内没有入口，测试文件里的函数按参考文档代做。真实装配中这一环节由 AI 手算或手写。
- **预置**：没有执行，结论直接取自 `answers.json` 或夹具的形状。
- **未覆盖**：没有执行，也没有替代。

一个步骤可以占多行。第一列是 `SKILL.md` 的步骤编号：第 3 步按 3.A–3.D 小节，第 5 步按 0–9 编号条目。

| 步骤 | 环节 | 覆盖情况 | 说明 |
|---|---|---|---|
| 1 | 包完整性检查 | 入口 | `package_manifest.mjs check`，在拷出的 skill 目录里运行。退出码非 0 时测试停止装配 |
| 1 | 前置双检（Issue Tracker、常驻入口） | 预置 | 规则在 `references/verification.md` §1，没有脚本。夹具按通过双检的样子准备 |
| 1 | `--docs-only` 快速入口 | 未覆盖 | |
| 2 | 只读探测第 1–6、8–10 项 | 入口 + 预置 | 第 4 项调用 `setup_helper.mjs scan`（#114/#113），第 7 项调用 `setup_helper.mjs readback`；其余语言/管理器/文档由夹具形状与 `assumed` 最小上下文代替 |
| 2 | 第 7 项：写前基线 | 入口 | `managed_blocks.mjs snapshot` 冻结原始写前基线并传给 `execute --baseline`；每遍均调用 `setup_helper.mjs readback` 传给 `plan --readback` |
| 3.A | 留存偏好 | 预置 | 只覆盖 `ideas`、`minutes`、`decisions-only`。`raw_qa`、暂不配置、未答三条分支由 `scripts/test_setup_helper.mjs` 覆盖 |
| 3.A | 同主题冲突与文档归属 | 预置 | 夹具没有存量同主题冲突，不提问 |
| 3.B | 配方推荐与四槽取舍 | 入口 + 预置 | 回答通过声明式 `answers.setup.preset` 传入；配方定义与命令由 `setup_helper.mjs` 从 `presets/*` 单一事实源加载，既有命令与配方混合补槽由 `plan` 处理 |
| 3.B | 变异测试配方 | 预置 | 预置为拒绝。采纳分支未覆盖 |
| 3.C | UI 配方 | 预置 | 预置为拒绝。采纳分支未覆盖 |
| 3.D | 执行方法层按需配方 | 入口 + 预置 | 四份基础夹具未传 `recipes`（默认未启用）；专项 `execution-playbooks` 净室用例通过 `answers.setup.recipes` 走完 `plan → render → execute → verify`（含 `playbooks-static`、常驻 +0 字节与二次重跑零改动） |
| 4 | 草案展示与整体确认 | 入口 + 未覆盖 | 调用 `setup_helper.mjs render --plan` 生成固定确认清单（含 Step 5.1–5.4 动作、条件分支预览与生效动作；第二遍验证输出空串）；无人交互确认 |
| 5.0 | 受控迁移与文档登记 | 未覆盖 | #109 不测迁移。`doc_helper.mjs execute` 有入口 |
| 5.1 | 最小新仓配置与清单补缺 | 入口 | `setup_helper.mjs plan/execute/verify` 执行 `manifest-init`（TS 新仓 Phase 0 创建 `src`、`pyproject.toml` 仅 `preserve`）与无损按字段补缺 `manifest-patch`（保留既有字段与大整数精度，建单包防护 `pnpm-workspace.yaml`） |
| 5.2 | 批量依赖安装 | 入口 | `setup_helper.mjs execute` 执行去重并剔除已声明包后的单次批量安装；净室通过零外网跨平台离线 `pnpm`/`uv` 工具桩覆盖正常、部分采纳去重、`no-install` 与失败残留归因及故障重跑恢复；真实联网安装由 Linux 独立 `test_preset_real_toolchains.mjs` 覆盖 |
| 5.3 | 可调用核验 | 入口 | `setup_helper.mjs execute` 按配方去重执行 `--version` 可调用核验（`pytest --version` 隔离插件与 conftest），与 `verify` 校验 `execution.json` 防篡改，失败仅隔离对应槽并写 `install-failed:preset:install-error` |
| 5.4 | 基线校验 | 入口 | `setup_helper.mjs execute` 对 `wired` 槽执行只读基线检查，验证 `pytest` 退出 5 记 `failed (no tests collected)` 不降级 `wired`、`verify` 汇总 `slots[].baseline` |
| 5.5 | Hook、`CODING_STANDARDS.md`、`RELEASE.md`、`docs/agents/roles.md` 写入 | 入口 | `setup_helper.mjs plan` 生成 `gen`/`input`/出处行/转义/槽位合并 spec，`execute --baseline` 委托 `managed_blocks.mjs write` 写盘；无标记独立文件自动 PAUSE |
| 5.5 | 留存段落 | 入口 | `setup_helper.mjs plan` 从 `references/retention-sections.md` 派生 `retentionSrc` 并委托 `managed_blocks.mjs render-retention` 渲染 |
| 5.5 | `scripts/changelog.mjs`、`scripts/check_report_layers.mjs`、§9 规程 | 入口 | `setup_helper.mjs execute` 执行 `seed-copy-if-absent` |
| 5.5 | `CHANGELOG.md` | 入口 | `setup_helper.mjs execute` 调用随包 `templates/changelog.mjs init` |
| 5.5 | 想法池种子、纪要目录 | 入口 | `setup_helper.mjs execute` 独占复制种子并创建目录。写前审查与脱敏没有做 |
| 5.5 | `RELEASE.md` 块外薄草稿 | 未覆盖 | 由 AI 撰写 |
| 5.5 | `raw_qa` 绑定与核验 | 未覆盖 | |
| 5.6 | 登记册 `docs/ARTIFACTS.md` | 未覆盖 | 没有确定性入口，测试不写登记册 |
| 5.7 | 常驻入口 `AGENTS.md` | 入口 | `setup_helper.mjs plan` 严格校验依赖状态与生成四行固定指针，`execute --baseline` 委托 `managed_blocks.mjs write` 写盘 |
| 5.7 | `CLAUDE.md` 入口、既有 Hook 管理器追加调用行 | 未覆盖 | |
| 5.8 | `core.hooksPath` 与 POSIX 可执行位 | 入口 | `setup_helper.mjs plan` 列出 `git-config-set`（先读后写）与 `chmod-exec`，`execute --baseline` 执行；首遍 `set`，重跑 `already-set` 且不碰 `.git/config` |
| 5.8 | Hook 静态验收 | 入口 | `setup_helper.mjs verify` 委托 `verify_hook_install.mjs`，模式由写前基线决定：首遍 `new`，重跑 `existing` |
| 5.8 | Hook 运行时验证 | 入口 + 未覆盖 | `verify` 的 `hook-runtime` 默认 `ran: false` 并写明原因；净室装配仓没有运行 `git hook run pre-commit`，Hook 脚本一次也没有执行。授权实跑由 `scripts/test_setup_helper.mjs` 用无害命令覆盖 |
| 5.9 | 会话内三态恢复保护 | 未覆盖 | |
| 5（最终产物检查） | 最终核验与验证结果文件 | 入口 | `setup_helper.mjs verify --baseline` 委托 `managed_blocks.mjs verify`（用 `execute` 用过的写前基线）并写出 `lazypack-result/1`。这一条在 `SKILL.md` 里没有编号 |
| 6 | 诚实完成报告 | 未覆盖 | |

## 没有确定性入口的环节

经过 #114/#128/#113 迁移后，第 2 步第 4、7 项，第 5 步第 1–5、7、8 项与末尾的最终产物检查已全部具备包内确定性入口（`setup_helper.mjs`）；净室测试现已彻底退场 `assumed.slot_results` 占位并撤除 `buildPreset` 胶水，直接消费 `scan` / `readback` / `plan` / `render` / `execute --execution-out` / `verify --execution`，配合跨平台离线工具桩走完声明式清单补缺、安装、可调用核验、只读基线与条件 Hook 渲染。

**仍由测试胶水代做的**

| 环节 | 依据 | 测试里的函数 |
|---|---|---|
| 从夹具 `answers.json` 构造 `answers.setup.retention` | `references/setup-pipeline.md` §4 | `buildRetention` |
| 用零外网离线桩命令替代包管理器与工具进程 | `SKILL.md` 第 5.2–5.4 步 | `makeToolStubs` |
| 写后在测试侧抽检依赖状态字与表头 | `references/managed-blocks.md` §3.1.2 | `sampleArtifactState` |
| 把上述各步按顺序串起来 | `SKILL.md` 第 5 步 | `install` |

**测试没有做、包里也没有入口的**

- 第 1 步的前置双检。
- 第 2 步除第 4、7 项和文档扫描外的各项探测：语言与包管理器判定、既有变异测试配置、既有 Hook 管理器、角色技能可用性。
- 第 3 步的提问与回答归一，以及第 4 步的用户交互确认。
- 第 5 步第 6 项：登记册的写入与整文件保护。
- 第 5 步第 9 项的三态恢复，和第 6 步的完成报告。

## 测试中的发现

1. **槽位状态现由管线实跑得出，净室用离线桩隔离外网。** 首遍装配的槽位状态与命令不再取自夹具假定：TS 仓由 `manifest-patch` 补齐 `package.json`（含 `detectTsSourcePaths` 动态目录），并经离线桩实际驱动去重批量安装、`--version` 核验与基线命令（含 `pytest` 退出 5 与 `mixed-language` 安装失败残留归因及重跑恢复 `wired:preset:recommended`）。真实联网依赖与工具链行为由 CI 仅运行于 Linux 的 `real-toolchains` 作业 `scripts/test_preset_real_toolchains.mjs` 独立覆盖，三平台（Linux / Windows / macOS）均运行离线桩净室全管线回归。
2. **四行固定指针已由 `setup_helper.mjs` 固化。** `templates/resident-entry.md` 中的 `__ARTIFACTS_POINTER__`、`__STANDARDS_POINTER__`、`__RELEASE_POINTER__` 与 `__ROLES_POINTER__` 现已统一由 `setup_helper.mjs` 的 `RESIDENT_POINTERS` 确定性生成并按依赖真实状态省略，不再由 AI 临场撰写，消除了重跑指纹漂移。
3. **想法池与纪要的可见性取值没有判定规则。** `references/managed-blocks.md` 规定了 `visibility` 的取值范围，`SKILL.md` 只说明了 `raw_qa` 何时取 `private-repo` 或 `private-storage`。`ideas`、`minutes` 该填 `public-repo` 还是 `private-repo` 没有写；这个值进入 `input`，填法不同会让重跑误判为输入变化。
4. **重跑只验证了一条路径。** 测试覆盖的是输入完全不变时 `write` 返回 `noop` 且不写盘（含第二遍零次外部桩调用）。`references/managed-blocks.md` §5 的升级、漂移、冲突各分支仍由 `scripts/test_setup_helper.mjs` 补全。
5. **放基线、执行记录和 spec 的临时目录必须取真实路径。** `managed_blocks.mjs` 与 `setup_helper.mjs` 拒绝经由符号链接到达的基线、执行记录、文件列表与 spec 路径，向上每一级都查，退出码 3。macOS 的系统临时目录在 `/var` 下，而 `/var` 是符号链接；测试用 `fs.realpathSync.native` 处理。
6. **`.git/config` 在重跑时不再被重写。** `SKILL.md` 第 5 步第 8 项原先写的是直接执行 `git config core.hooksPath .githooks`，值已经正确时 git 仍会重写 `.git/config`。#113 裁定改成先读后写，现已由 `setup_helper.mjs` 的 `git-config-set` 动作实现：当前值已是 `.githooks` 时记 `already-set`、不写入；测试把 `.git/config` 的修改时间也纳入重跑不变断言。
