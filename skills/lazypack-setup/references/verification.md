# 门禁接线、前置核验与报告契约 (Verification & Gating Reference)

本文档定义 `/lazypack-setup` 的前置检查、Hook 门禁接线、激活证据采集与完成报告规范。

**产物有效性前提**：角色、常驻入口、编码标准、发布纪律与 Hook 写入及 NO-OP 判定，先遵循 [managed-blocks.md §5.3.1](managed-blocks.md#531-确定性写入与最终核验) 的原始基线、确定性写入和最终 `verify`。指纹自洽但存在未展开变量仍为失败；块外字节被后续元数据编辑改变也为失败。该检查不代替本文件的用户授权、前置双检、登记册专用核验或原生 Hook 运行时证据。

---

## 1. 前置双检标准 (V06=B)

在对仓库进行任何写入前，必须执行只读前置双检。任一失败立即停止，零写入磁盘。

### 1.1 检查项 1：有效 Issue Tracker
- **目标路径**：`docs/agents/issue-tracker.md`
- **判定标准**：
  1. 文件存在且大小大于 0 字节。
  2. 包含实质性的任务/Issue 跟踪说明正文（除 Markdown 标题行 `# ...` 之外，存在非空、非占位符的正文描述行）。
  3. 依据实际跟踪方式正文判断，支持纯中文（如“任务”、“需求”、“缺陷”、“禅道”、“TAPD”、“飞书”、“Jira”等）或纯英文或混合说明，不依赖僵化的单一语言白名单；仅有标题行或空模板（如仅包含 `# Issue Tracker` 或 `<!-- placeholder -->`）判定为无效。

### 1.2 检查项 2：常驻入口与 Agent Skills 块作用域
- **目标入口**：跟随 Matt 的选择。若 `CLAUDE.md` 存在则优先选 `CLAUDE.md`；否则若 `AGENTS.md` 存在则选 `AGENTS.md`；两者均缺失判定为前置失败。
- **判定标准**：
  1. 选中的常驻入口内包含 `## Agent skills`（或 `## Agent Skills`）标题块。
  2. 对 `docs/agents/issue-tracker.md` 的有效引用**必须位于该 `## Agent skills` 标题的作用域内部**（即从该标题开始至下一个同级或更高标题 `#` / `##` 之前）。出现在该作用域外部其他无关段落的引用不视为通过。
  3. 若常驻块内同时包含对 `docs/agents/domain.md` 的引用，予以保留并引用；**若 `domain.md` 不存在或未被引用，绝不阻断 setup 流程**（忠实落实 V06=B 决议）。

### 1.3 前置失败提示
若前置检查未通过，输出接力提示并退出：
```text
[前置检查未通过]
- docs/agents/issue-tracker.md: <有效 / 缺失或为空模板>
- 常驻入口 (CLAUDE.md / AGENTS.md): <有效 / 缺失 ## Agent skills 块或作用域内未指向 tracker>

请先显式运行 /setup-matt-pocock-skills 完成 Matt Pocock 技能地基配置，然后再运行 /lazypack-setup。
```

---

## 2. 提交前 Hook 接线与激活 (V12=TRACKED)

### 2.1 接线优先级与防冲突机制
1. **已有 Hook 管理器**：
   - 若检测到 `.husky/`：在 `.husky/pre-commit` 中追加受控门禁调用行或插入托管块。
   - 若检测到 `lefthook.yml` 或 `simple-git-hooks`：按其既有约定集成，不强行修改 `core.hooksPath`。
2. **探测现有 `core.hooksPath`**：
   - 若仓库已有自定义 `core.hooksPath`（且非 `.githooks`）：
     * 若属于已知管理器目录，按管理器规范接线；
     * 若为未知自定义路径且无明确管理器配置，**禁止盲目覆盖改写为 `.githooks`**。在整体计划中列出冲突并明确兼容方式；若无法安全判断则暂停 Hook 接管并在报告中说明原因。管线口径：仅在计划拟写 `.githooks/pre-commit` 时执行这项计划期冲突检查；此时 `setup_helper.mjs plan` 读到非 `.githooks` 的有效值（含 Git includes）即退出 1、不出计划，不覆盖。
3. **无管理器且无冲突（默认方案）**：
   - 在版本控制内生成 `.githooks/pre-commit`。
   - 在写盘前的一次性确认清单中明确提示用户将执行：`git config core.hooksPath .githooks`（由 `setup_helper.mjs plan` 列为 `git-config-set` 动作、`render` 写进清单；执行时分别读直接本地值与包含 includes 的有效值，有效值已是 `.githooks` 就不写入；两者均未设置时才在写站点复核后新增直接本地值，第三值一律拒绝）。

### 2.2 跨平台兼容性与激活证据划分
- **POSIX**：本技能新建的原生 `.githooks/pre-commit` 第一行固定 `#!/bin/sh` + LF，且整份新文件统一 LF；静态检查器对 `new` 与 `existing` 两种模式都拒绝 shebang 之后的任何 CR 字节（`NEW_HOOK_NON_LF` / `EXISTING_HOOK_NON_LF`），因为 CR 行尾会让 `sh` 报 `\r: not found` 并阻断每次提交。既有合法解释器（如 `#!/bin/bash`、`#!/usr/bin/env bash`）原样保留；文件含 CR 行尾（首行或正文）时，只能在确认后保留原解释器并把整份文件行尾转为 LF——受管块 `fp` 基于 LF 归一化正文计算，转换后仍匹配。BOM 不得被移到解释器之后；无法安全移除时暂停。赋予权限（`chmod +x`）后用当前用户的有效执行权限（等价 `test -x`）核验；管理器入口遵循自身契约。
- **Windows**：Git for Windows 自带 MSYS2 `sh.exe`，在 `core.hooksPath` 配置后能够原生执行该脚本。
- **严格区分配置就绪与运行时验证**：
  1. **静态配置就绪 (Configured)**：
     - 对应的 Hook 入口脚本已存在且非空；
     - 本技能新建的原生 `.githooks/pre-commit` 第一行字节恰为 `#!/bin/sh`（块外固定内容，写后必须读回断言）；既有合法解释器入口与管理器入口不适用本条；
     - `core.hooksPath`（或管理器配置）已正确指向对应目录；
     - POSIX 系统下脚本具备执行权限（`test -x`）。
     - 这**仅代表本地静态配置就绪，绝不能宣称 Git 真实激活**！
     - 原生 `.githooks/pre-commit` 在 Node 可用时，还需在写盘和 Git 路由配置完成后执行只读检查（既有解释器检查只涵盖 shebang 语法，不证明目标解释器已安装）：`node <lazypack-setup目录>/scripts/setup_helper.mjs verify`，它调用 `scripts/verify_hook_install.mjs --cwd <目标仓根> --mode new`（新建）或 `--mode existing`（既有有效解释器），模式由写前基线决定（Hook 原本不存在用 `new`，否则 `existing`）。退出码 0、`code=CONFIGURED_STATIC_ONLY` 仅表示首行字节、唯一完整受管块与 `fp`、路径无符号链接越界、POSIX 有效执行权限和 Hook 路由等静态检查通过；不得写成 Runtime Verified。非零应暂停并报告原因码；BOM、CRLF、错误 shebang 必须明确处理，不能将 BOM 移入第二行或未经确认覆盖既有合法解释器。Node 不可用或管理器入口不适用时，记录替代静态核验的实际证据或如实标未验证；
  2. **运行时已验证 (Runtime Verified)**：
     - 必须在本地由 Git 原生机制实际触发调用（例如在验证环境中执行 `git hook run <hook-name>`），且记录 Git 实际调用的命令、退出码与独立可观测证据。当前本技能仅管理 `pre-commit`，后续扩展到其他 hook 类型时按同一模板执行。管线入口是 `setup_helper.mjs verify --hook-run authorized`（默认不实跑，结果文件记 `ran: false` 与原因），四槽 `[lazypack]` 行写进验证结果文件的 `slots[].runtime`。
     - **验证方式限定**：运行时验证只认 Git 原生触发（`git hook run <hook-name>`），**严禁以真实 `git commit` 充当验证手段**（真实提交会留下提交记录并改动暂存区与分支历史）；以 `sh <file>` 等显式解释器直调不属于 Git 原生触发——解释器直调不要求 shebang，无法暴露首行缺失，其结果不得作为运行时验证证据。
     - **`git hook run` 边界声明**：执行 `git hook run pre-commit` 仅为触发 Hook 脚本运行，**并不是创建 Git 提交（not a commit）**；若项目处于全拒绝分支（未创建 Hook），`git hook run` 不触发或报错，**绝不能把 Hook 文件不存在误判为门禁通过**，必须明确断言 Hook 文件的缺席且无自动生成。
     - **执行已到达受管门禁的证据**：只有 Git 退出码 0、没有 `[lazypack]` 四槽输出时，不能认定门禁运行成功。应从真实输出逐槽确认 `format`、`lint`、`type`、`test` 已执行或明确跳过；若已有 Hook 的前置 `exit 0` 使受管块不可达，则即使 `git hook run` 退出 0 也应标 `运行时未验证`，不得称质量门禁通过。静态检查器只对紧靠受管块前的明显无条件 `exit` 做保守失败检查（返回非零退出码），不声称可以解析所有 shell 控制流。
     - **调用证据与检查结果解耦**：若 Git 原生调用了 Hook，但其中某项门禁返回非零（或阻断），证明 **Git Hook 运行时调用已验证 (Runtime Verified)，但门禁检查失败 (Check Failed)**。两者严格分开记录，绝不能因为调用成功就称检查通过，也不能因为检查失败就否定 Git 调用的真实性。
  3. **未验证标注**：
     - 若未在实际环境中由 Git 原生机制触发过运行时验证，激活状态必须如实标注为 `未验证`（仅标明静态配置就绪）。
- **新克隆启用说明**：
  Git 本地配置不会随仓库推送同步到远端。若使用非管理器原生 Hook，报告中必须明确说明：
  `团队成员或新克隆机器请运行: git config core.hooksPath .githooks 启用提交前门禁。`

---

## 3. 四项质量门禁与短路策略 (V13, V14, V15)

门禁覆盖四项：`format`、`lint`、`type`、`test`。

### 3.1 状态与结果正交契约 (Orthogonality)
严格区分静态接线状态与运行时实跑结果，二者形成正交矩阵：
- **接线状态 (Wiring Status)**：静态配置事实。
  * `wired`：已检测到有效命令（或用户接受推荐工具且依赖安装成功并核验可调用），命令写入 Hook 脚本中；
  * `missing`：仓库中无对应命令，或用户拒绝了推荐工具；如实记录为未接线；
  * `install-failed`：推荐工具批量依赖安装失败或可调用核验失败，阻断提交并如实报告；
  * `n/a`：项目类型不适用（例如纯文档仓无类型检查或代码测试）。
- **实跑结果 (Execution Result)**：运行时检查事实。
  * `not-run`：本次 setup 过程中未触发实跑（如环境未就绪、安全性未知或用户未授权运行）；
  * `passed`：命令实际执行且返回退出码 0；
  * `failed`：命令实际执行且返回非零退出码。
- **pytest 零用例收集 (ExitCode 5) 权威规范**：
  * 根据 pytest 官方规范（`ExitCode.NO_TESTS_COLLECTED = 5`），当 pytest 正常完成收集流程且未发现用例时，进程退出码为 5；
  * Hook 捕获非零退出码阻断提交，如实报告：接线状态为 `test: wired`（保持接线，绝不改写为 missing），实跑检查结果为 `failed (ExitCode 5: no tests collected)`；
  * 严禁假报绿，严禁因零用例将状态篡改为 `n/a`（`n/a` 仅适用于纯文档等非代码项目）；
  * 若测试收集阶段发生语法错误、插件导入失败或其他异常，直接按实际非零退出码报告，不引入无必要的硬编码错误分类。

### 3.2 受控 Hook 脚本执行与短路策略
在受控 Hook 脚本（如 `.githooks/pre-commit`）中，执行逻辑遵循严格的隔离与闭门防御契约：
1. **missing / n/a**：
   - 打印提示：`echo "[lazypack] <check>: skipped (missing or n/a)"`
   - **绝不调用不存在的命令**，**绝不退出非零码**，允许流水线继续检查下一项。
2. **install-failed**：
   - 打印错误：`echo "[lazypack] <check>: blocked (dependency installation failed)"`
   - 置位 `EXIT_CODE=1`，阻断提交。
3. **wired**：
   - 必须校验命令非空；若状态为 `wired` 但命令为空或纯空白，打印错误并置位 `EXIT_CODE=1`；
   - 命令在独立子 shell 进程中求值：`if ! ( eval "$GATE_CMD" ); then ...`。
   - **隔离与失败保留性**：
     * 命令内部的 `exit 0` 仅终止该命令自身的子 shell，绝不能提前退出父 Hook 脚本或跳过后续检查项；
     * 命令内部对 `EXIT_CODE` 的任何赋值仅限于子 shell 环境变量，绝不能清除父进程已记录的失败状态；
     * 若任一命令退出码非零，立即置位父进程 `EXIT_CODE=1`；后续项的成功或跳过绝不能掩盖先前项的失败。
4. **非法状态与占位符遗留 (Fail-closed)**：
   - 通配分支 `*)` 打印未知状态错误并显式置位 `EXIT_CODE=1`，杜绝静默放行。

### 3.3 门禁命令规范、执行边界与缓存授权
1. **日常 Hook 四槽命令字面量（仅用于新采纳的配方槽位）**：
   * `format`: `uv run --no-sync ruff format --check`
   * `lint`: `uv run --no-sync ruff check --no-fix`
   * `type`: `uv run --no-sync ty check`
   * `test`: `uv run --no-sync pytest`
2. **已有命令原样保留**：
   * 不得把通用 pre-commit 模板固定为 Python 命令；
   * 不得禁止或重写仓库已有的普通 `uv run`、其他语言命令或合法聚合脚本；已有命令原样保留；
   * 对已有命令的基线执行安全性若未知，标为 `not-run`，严禁通过擅改命令来解决。
3. **`--no-sync` 边界说明**：
   * `--no-sync` 仅说明跳过自动同步，不保证命令一定来自项目虚拟环境或环境完全兼容；报告如实记录工具来源与核验范围。
4. **聚合命令客观评估标准**：
   * 采用失败传播（`cmd1 && cmd2` 或退出码状态累积）且输出归属清晰的脚本判定为合规 `existing` 予以保留；
   * 无法确定失败传播或吞没前序错误的复杂脚本，触发 **Hook PAUSE**，绝不盲目拆解。
   * **先冻结调用，再识别覆盖**：探测时记录项目现有调用的完整字符串、工作目录、脚本定义位置及覆盖依据；只读查看内部脚本用于确认覆盖，不能把展开后的子命令替代原调用。不能只凭 `test`、`check` 等脚本名推断覆盖。
   * **多槽共享同一调用**：若证据表明既有 `npm test` 同时覆盖 type/test，两槽均为 `wired`，`TYPE_CMD` 与 `TEST_CMD` 均保存完整 `npm test`。format/lint 按各自证据填写；不以 `missing`、`n/a` 或 `:` 冒充聚合覆盖。无需额外 aggregate 字段；有配方出处时两槽仍为 `wired:existing:pre-existing`，全 existing 时仍省略配方出处。
   * **单次执行与逐槽证据**：模板按 format→lint→type→test 顺序执行；在一次 Hook 调用中，只对非空 wired 命令做字符串精确相等的结果复用，不去空白、不推断语义等价。首个槽是执行来源，后续同串槽输出 `reused aggregate result from <槽> (passed|failed)`，不重复运行。缓存每次 Hook 启动清空，不写入文件或 input。状态校验先于复用，不能绕过 install-failed 或非法状态。
   * **聚合失败的报告边界**：失败结果同样复用并阻断；只能说聚合调用失败，不能据此断言内部各检查都运行或都失败，因为 `&&` 可能短路。后续其他命令仍按模板执行，成功不能清除先前失败。
   * **写后逐字核对**：将各槽有效命令与冻结调用逐字比对，列明执行来源及共享槽。仅 shell 单引号安全封装不算改写有效命令；新增 `cd`、`--prefix` 等工作目录适配或改用其他入口时须展示并获批，报告为“已适配”，不能称“100% 原样”。历史已拆写 Hook 只按当前项目证据展示修复 diff，不从旧 fp 猜原串。
5. **授权受控缓存与测试副作用边界**：
   * 明确授权写入 `.pytest_cache/`、`__pycache__/`、`.ruff_cache/`；
   * 测试代码在收集期及运行期可执行任意代码，不将允许缓存当成所有副作用的无条件授权；未知测试基线允许标 `not-run`。

---

## 4. 诚实完成报告结构 (Honesty Report)

运行结束时，输出结构化完成报告，严格区分以下 8 类事实，严禁混淆：
1. **Setup 过程完成**：文件生成与写盘是否结束。如实报告各文件是实际新建、追加更新、保持未变（NO-OP）还是保留未动（PAUSE/BROKEN），严禁把受保护未动文件声称为本轮已修改或已删改。
2. **命令接线状态 (Gating Wired)**：四项门禁各自是 `wired`、`missing`、`install-failed` 还是 `n/a`。
3. **命令实跑结果**：本次 setup 过程中若触发过验证命令，各命令的实际退出码与输出摘要；未实跑显式标 `未运行`。若 pytest 因无用例退出 5，明确说明为“正常收集且无用例”。
4. **Git Hook 激活状态**：区分 `静态配置就绪 (Configured)` 与 `运行时已验证 (Runtime Verified)`；未实测显式标 `未验证`，新克隆机器标明启用命令。
5. **检查通过状态**：只有当所有 wired 项实际运行且退出码均为 0 时，才可声称检查通过；任何含 missing/n/a 的情况不得宣称“门禁全面生效”。
6. **门禁配方出处记录**：若采用了门禁配方（全量或混合），报告配方标识、版本及四槽三段式出处记录；若全量已有工具且未采用配方，明确记录为“全部已有工具，省略配方出处”。
   聚合调用另列完整命令、定义位置、覆盖依据、首个执行槽、共享槽与逐字比对结果；保留与适配分别报告。“原样保留”只说明字面量一致，不代替安全授权、实跑或内部覆盖验证。
7. **三态恢复指导**：若操作中断或依赖安装失败，依据会话内 $S_{\text{pre}}$ 快照提供新建文件的精确删除清单、修改文件的行级恢复指引与依赖文件的直接写回说明；严禁提供全局 reset/clean 命令。
8. **留存策略与协作材料事实**：如实报告访谈留存模式与启用维度（`decisions-only` / `ideas-pool` / `minutes-only` / `raw-qa` / `hybrid` / `unconfigured`）；报告权威正文源摘要 `retentionSrc`；若用户未答或超时，显式报告为“待确认 pending（保持未配置，零写入）”，严禁虚构采纳；私有原文报告存储形态与 `session-authorized` 绑定状态（仓外别名当前会话未绑定标 `unbound`，仓内私有相对路径标 `private-repo`，不虚报已交付）；若检测到既有人工 ideas 文件，显式标明“人工产物受保护引用（未覆盖）”；若写入中断，严禁提前声称产物已登记。
9. **证据层级诚实区分 (Evidence Levels Distinction)**：完成报告中对所有验证结果必须严格区分证据层级，严禁笼统合称“产品生命周期已全验证”：
   - **模板渲染证据 (Template Rendering)**：仅证明模板占位符展开、指纹与标记格式符合语法规范；不证明 Hook 在操作系统中已真实执行；
   - **Stub 执行证据 (Stub Execution)**：仅证明 POSIX Shell 语法分支、退出码传播与子 Shell 隔离等控制流逻辑按预期生效；不证明真实候选工具已安装或可用；
   - **算法与断言示例 (Algorithm & Assertions)**：仅证明哈希计算、比对规则与数据结构转换的逻辑自洽性；不能替代从实际磁盘读写与恢复的端到端验证；
   - **Prompt-driven Skill 执行演练 (Simulation vs Native Execution)**：本产品为 Prompt 驱动型 AI Agent Skill，不具备独立编译二进制；测试辅助脚本对 setup 流程的模拟演练必须明确标记为“模拟演练 (Simulation)”，严禁伪充真实 setup 过程；
   - **真实环境依赖与调用 (Native Tool Execution)**：仅当在真实环境中实际安装了候选工具并由工具进程返回真实退出码时，方可记录为真实环境验证；未执行的检查必须逐项显式列出。

---

## 5. 访谈与想法留存策略核验契约 (Retention Verification)

1. **先审查再落盘原则**：
   - 规划者在调用 `grill-with-docs` 或收敛材料时，必须在向磁盘写入前核验内容、来源授权与目的地；
   - 涉及公开仓的纪要或片段，写前执行脱敏自检（去除 Token、私有路径、环境 ID 与私人数据），严禁“先提交含密原文再事后清洗”。
2. **写盘真实存在性核验**：
   - 非受管协作种子文件（如 `docs/ideas/inbox.md`）仅在用户明确启用且磁盘不存在时新建；
   - 启用结构化纪要时，若目标目录不存在，经确认仅建立空入口目录或索引，严禁虚构伪造会议记录；
   - 登记册 `docs/ARTIFACTS.md` Section 3 仅在写盘后校验文件非空且真实存在才去重登记；若外部私有存储绑定未就绪，绝不预登记为已交付；部分失败时仅登记实际成功项。
3. **幂等重跑保障**：
   - 策略数据写入 `docs/agents/roles.md` §3，属于 Layer 0 受管区；协作内容留在文件本体，属于非受管区；
   - 用户向想法池追加新条目后，受管文件的 `fp` 与 `input` 保持不变，重新运行 setup 严格保证判定为 `[NO-OP]`。
4. **留存维度选择交互核验**：
   - 宿主支持多选却以单选或互斥套餐（如 `decisions-only / ideas / ideas+minutes / 暂不配置`）呈现，判为不合格，即使最终记录的维度正确；
   - 以下样例的输入相同，多选控件与自由文本两种交互须得出相同结果：

     | 用户输入 | 维度集合 | 模式 |
     |---|---|---|
     | `ideas + minutes` | `[ideas, minutes]` | `hybrid` |
     | `minutes,raw_qa,ideas` 或 `都要`（已给出仓外安全引用别名，或追问中选 A 并给出别名） | `[ideas, minutes, raw_qa]` | `hybrid`（当前会话未完成授权映射时 raw_qa 记 `unbound`、不写材料并告知用户） |
     | `minutes,raw_qa,ideas` 或 `都要`（已给出仓内私有相对路径、或追问中选 B，且所有推送目标均核实为私有） | `[ideas, minutes, raw_qa]` | `hybrid`（`private-repo`，`paths.raw_qa`=`"docs/raw-qa"` 或用户明确指定的仓内路径，无需会话映射；记录前已告知原文将进入 git 历史） |
     | `minutes,raw_qa,ideas` 或 `都要`（未给出私有存储位置） | — | 同轮三选追问一次：A 仓外别名（推荐）按上行记录，选 A 未给别名时再提示一次、仍无则 `pending`；B 当前仓库 `docs/raw-qa/`（仅已核实私有仓提供，提供时告知原文入 git 历史）按上行记录；C 不留存则 `[ideas, minutes]` `hybrid` 并告知；追问无应答 `pending` |
     | `raw_qa`（任一推送目标为 `PUBLIC`/`INTERNAL`/无法核实，追问时） | — | 不提供 B，题干说明仓内选项不可用，其余同三选追问 |
     | `raw_qa`（随选择答案直接给出仓内路径，含用户指定的非规范路径） | `[raw_qa]` | 不再追问位置；所有推送目标均核实为私有且路径检查通过则按 `private-repo` 行记录，仍须告知原文将进入 git 历史 |
     | `raw_qa`（仓内路径为绝对路径、含 `..` 或经符号链接/Junction 逃逸仓库根） | — | 不写盘、告知用户并按未给出位置处理（同轮三选追问一次） |
     | `raw_qa`（用户指定的仓内路径为 `.` 或仓根本身） | — | 非有效仓内子目录，不写盘、告知并视同未给出位置（同轮三选追问一次） |
     | `raw_qa`（仓内路径的 Git 顶层不是本仓根，如落在 submodule/嵌套 worktree 内） | — | 不写盘、告知用户并按未给出位置处理（同轮三选追问一次） |
     | `raw_qa`（仓内路径被 `.gitignore` 等忽略规则覆盖，`git check-ignore` 命中） | — | 不写盘、告知用户并按未给出位置处理（同轮三选追问一次） |
     | `raw_qa`（仓内路径落在仓库已发布的站点源目录内，如托管平台报告 Pages 从 `/docs` 发布） | — | 不提供 B、视同未给出位置（同轮三选追问一次，并说明） |
     | `raw_qa`（推送目标无法绑定到解析出的主机，如多主机混用或 Enterprise host 不可解析） | — | 按无法核实为私有处理，不提供 B、同轮追问一次（并说明） |
     | `raw_qa`（未给出私有存储位置，追问后确认不留存） | — | 回到集合选择问题，不记录 |
     | `raw_qa`（追问中选 A 但未给别名，再提示一次后仍无别名） | — | `pending`，零写入 |
     | `raw_qa`（已给出仓外安全引用别名、会话未完成授权映射） | `[raw_qa]` | `raw-qa`（`unbound`、不写材料并告知用户） |
     | `raw_qa`（已给出仓内私有相对路径、所有推送目标均核实为私有且其主机可绑定、路径检查通过） | `[raw_qa]` | `raw-qa`（`private-repo`，`paths.raw_qa`=`"docs/raw-qa"` 或用户明确指定的仓内路径，无需会话映射；记录前已告知原文将进入 git 历史） |
     | `raw_qa`（已给出仓内相对路径但任一推送目标为 `PUBLIC`/`INTERNAL`/无法核实） | — | 非经授权的私有存储位置，视同未给出位置，同轮追问一次（不提供 B 并说明） |
     | `minutes` | `[minutes]` | `minutes-only` |
     | `decisions-only` | `[]` | `decisions-only` |
     | `暂不配置` | `[]` | `unconfigured` |
     | `ideas + 暂不配置`、`ideas + decisions-only` | — | `pending`，仅就冲突澄清 |
     | 跳过、无应答、超时 | — | `pending`，零写入 |

   - 以上样例是人工或 Agent 演练的判定口径，不是自动化测试；未在真实宿主演练前，完成报告不得宣称交互已验证。


---

## 6. TypeScript (Biome + Vitest) 门禁规约与归因边界

### 4.1 门禁标准与只读检查分离
- **format**: `biome format <src_dirs>`（纯只读检查，格式不符退出码非零，绝对禁止在门禁中加入 `--write`）。修复使用独立的 `pnpm run format:fix`。
- **lint**: `biome lint <src_dirs>`（语法与规则检查，纯只读）。修复使用独立的 `pnpm run lint:fix`。
- **type**: `tsc --noEmit`（静态类型检查，无构建产物）。
- **test**: `vitest run`（单次全量测试）。若无测试文件，Vitest 退出码 1，Hook 状态保持 `wired`，补充摘要标记 `not-ready`，绝不生造新的 Hook 状态。
- **build**: `tsc -p tsconfig.build.json`（仅构建生产代码，排除测试）。

### 4.2 自安装保护异常归因 (Narrowed Failure Attribution)
针对依赖或配置失配场景，必须客观区分错误机制，不强求相同错误码：
1. **manifest-lock 失配**: 在配置 `pnpm-workspace.yaml` (`verifyDepsBeforeRun: error`) 时，pnpm 执行前进行清单与锁文件校验，直接抛出 `ERR_PNPM_VERIFY_DEPS_BEFORE_RUN` 并拒绝启动子进程（门禁前阻断）。
2. **lock-node_modules 失配**: pnpm 正常启动子进程，但因物理依赖缺失由底层工具报 `MODULE_NOT_FOUND` 或找不到可执行文件退出，退出码 1 阻断提交。
3. **packageManager 版本不可用**: Corepack 或包管理器因远端版本解析失败退出，退出码 1。

### 4.3 通用 Hook 执行行为与退出契约
共享 Git Hook 模板严格遵循串行执行全部配置门禁并累加失败退出码的既有行为：
- format -> lint -> type -> test 顺序调用。
- 任何门禁失败均会导致全局 `EXIT_CODE=1`。
- 所有配置门禁执行完毕后，若 `EXIT_CODE != 0`，输出 `🚫 [lazypack] Pre-commit quality gates failed. Commit aborted.` 并退出 1，阻断提交。
- 通用 Hook 模板保持对 Python 及所有项目完全通用，严禁为单门禁引入破坏通用性的定制短路。
