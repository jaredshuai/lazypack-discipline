# 本仓登记册追加日志

本文件保存 [ARTIFACTS.md](ARTIFACTS.md) 的每轮记录和历史说明。2026-11-10 按 #116 的裁定，由 #117 从登记册原第 4 节移出。它只存记录，不决定任何文档的归属或状态；归属与状态以登记册和各权威正文为准。

- 每轮一个条目，写在「每轮记录」标题下的最上面。从 #117 这一条起，每条只写 [文档防腐检查 §3](agents/freshness-check.md) 的五项（检查范围、依据版本、处理结果、未覆盖范围、未决事项），每项一到两句；命令原文和长输出放系统临时目录。
- #117 之前的条目是从登记册搬入的，保持原有顺序和原有格式，不重排。
- 已有条目和原始说明快照保持当时的记录，不改写。链接目标后来被移动时，只修正链接本身。
- 本文件的相对链接由 [文档关系声明](agents/doc-pairs.md) 的 P4 覆盖。

## 每轮记录

### 2026-12-13 #153 / PR #157 Round 2 增量收口（4 条精准 P1）

- 检查范围：P1–P5、P8–P11；逐条核对 Round 2 异构审查（Cursor grok-4.7）剩余 4 条精准 P1（`>&` 与规范化块设备路径、`f(){...}` 函数体、`setsid`/`stdbuf`/`flock`/`ionice` 包装器、Windows 多通配符与关键系统目录删除）及 `2>&1` 负例。
- 依据版本：起点 `e1c36ed`，收尾为 `feat/command-guardrails-recipe` 工作区；运行 `unit_contracts.mjs matrix/check`、`package_manifest.mjs generate/check`、`check_doc_pairs.mjs` 与 `test_command_guardrails.mjs`。
- 处理结果：P1–P5、P8–P11 未发现差异；已同步修复 4 条 P1 并补齐回归测试与 `MANIFEST.json`，固定层 `DECISIONS.md` 与常驻 `AGENTS.md` 零改动。
- 未覆盖范围：仍仅限本仓夹具与离线管线实跑（`fixture-test`），未开展独立外部业务仓试点或真实宿主 `host-acceptance`。
- 未决事项：待 PR #157 三平台 CI 绿灯与维护者最终裁定合并；按 ADR 001 继续保留 #153。

### 2026-12-13 #153 / PR #157 Round 1 审查返修（`command-guardrails` 0.1.0）

- 检查范围：P1–P5、P8–P11；人工逐条对照 Cursor grok-4.7（1 组 P0 / 8 组 P1 / 5 组 P2）与 Factory Droid（30 条 inline + 24 条 review body）审查发现，核对核心引擎、POSIX/PowerShell 包装脚本、工作区说明、质检手册、`SKILL.md`、`setup_helper.mjs` 与回归测试。
- 依据版本：起点 `f6face9`，收尾为 `feat/command-guardrails-recipe` 工作区；按 [文档关系声明](agents/doc-pairs.md) 运行 `check_doc_pairs.mjs`、`unit_contracts.mjs check`、`package_manifest.mjs check` 与全量 `run_tests.mjs --fast`。
- 处理结果：P1–P5、P8–P11 未发现差异；已同步修复 `allow` 省略 `hookSpecificOutput` 不覆盖宿主审批、控制流/脚本块/ANSI-C/行续接/包装器硬阻断绕过、Git/SQL/管道/`kubectl exec`/PowerShell/raw-device/临时目录环境变量与物理符号链接/绝对家目录规则、目录写锁逐段物理路径与悬空符号链接/别名/非锁文件保护/工作区根校验/递归 Shell 写入、`SKILL.md` 第 3 步顺序与 setup 新建种子 POSIX `0755` 权限位；重生成 `unit-matrix.md` 与 `MANIFEST.json`，固定层与常驻入口零改动。
- 未覆盖范围：仍仅在本仓合成夹具与离线管线实跑（`fixture-test`），未开展独立外部业务仓试点或真实宿主 `host-acceptance`。
- 未决事项：待 PR #157 三平台 CI 绿灯与 Round 2 异构复审；按 ADR 001 继续保留 #153。

### 2026-12-12 #153：新增破坏性命令两档拦截与目录写锁护栏按需候选配方（`command-guardrails` 0.1.0）

- 检查范围：P1–P5、P8–P11；人工核对 `3.G.command_guardrails` 显式授权、配方卡、单元契约、四项非受管种子、净室步骤覆盖表、质检手册及 ADR 001 `fixture-test` 证据口径。
- 依据版本：起点 `f1248d1`，收尾为 `feat/command-guardrails-recipe` 工作区；按 [文档关系声明](agents/doc-pairs.md) 运行 `node scripts/check_doc_pairs.mjs`、`unit_contracts.mjs check` 与 `package_manifest.mjs check`。
- 处理结果：P1–P5、P8–P11 未发现差异；新增 `command-guardrails` 配方/契约/纯 Node 核心引擎与 Bash+PowerShell 包装脚本、回归测试 `scripts/test_command_guardrails.mjs` 及三系统 CI 接入，同步 `SKILL.md`、`setup-pipeline.md`、`clean-room-install.md`、`README.md`、`docs/ARTIFACTS.md`、`unit-matrix.md` 与 `MANIFEST.json`；固定层 `DECISIONS.md` 与常驻 `AGENTS.md` 零改动。
- 未覆盖范围：仅在本仓合成夹具与离线管线实跑（标注 `fixture-test`），未开展独立外部业务仓试点或真实宿主 `host-acceptance`，不替代操作系统权限隔离。
- 未决事项：按 ADR 001 使用 `Refs #153` 保留议题，待独立业务仓试点实证、异构审查与维护者合并。

### 2026-12-07 #148：修复 `mutation-testing` v1.1.0 推广实测三处缺陷并升至 1.2.0（含 PR #155 审查返修）

- 检查范围：P1–P5、P8–P11；人工对照 #148 三处缺陷及 PR #155 异构审查 1×P1 + 7×P2 返修项，核对变异测试配方、工具脚本、统一报告与豁免契约、质检手册、单元契约及清单。
- 依据版本：起点 `9e9c263`，返修自 `ba4bcba`，收尾为 `fix/mutation-testing-148` 工作区；运行 `unit_contracts check`、`package_manifest check` 与 `check_doc_pairs`（9/9）。
- 处理结果：已同步；`mutmut_nightly.py run-tests` 改为进程内 `pytest.main()`（移除 `--exec` 与子进程套壳，避免 POSIX 超时 PTY 孤儿残留）并将 pytest 非零退出码（含退出码 `4`）归一为 `1`；`parse_mutmut_report.py` 用 `tokenize` 排除字符串/注释中的 `not` 误判、校验纯删除 hunk 行数并在单 hunk 内保留被删除段夹带的上下文行（拒多 hunk 纯删除，移除重复 `has_hunk`）；`equivalent-mutants.md` 升至 v1.1（26 值含 `StatementDeletion`，兼容 `"1.0"`）；`unified-mutation-report.md` 升至 v1.3、`docs/ARTIFACTS.md` 同步登记、配方与质检手册补齐 `--no-sync`/直指 venv 说明、老用户升级步骤与脚本分发来源；重生成 `unit-matrix.md` 与 `MANIFEST.json`，固定层与常驻入口零改动。
- 未覆盖范围：离线回归覆盖合成夹具、模拟与本地真实 pytest 退出码 `4` 及同 PID/强杀验证，不替代在真实业务仓重新执行全量夜跑与 GitHub Actions 定时触发。
- 未决事项：待 PR #155 复审与维护者锁 SHA 合并。

### 2026-12-06 PR #152：冻结公平性上下文与旧检查器迁移提示

- 检查范围：P1–P5、P8–P11；人工对照两条评审的复现场景、配方说明、种子保留和装配确认清单。
- 依据版本：开工 `d4917ff`，收尾为本次工作区；按 `docs/agents/doc-pairs.md` 运行 `node scripts/check_doc_pairs.mjs`。
- 处理结果：九项声明均为「未发现差异」；配方和随包说明「已同步」，明确直接包含公平性子句的算子体纳入比对，旧检查器需显式迁移。
- 未覆盖范围：不递归冻结辅助算子，不以静态核验代替项目自有检查器兼容性或业务模型验收。
- 未决事项：独立评审与合并由维护者决定。

### 2026-12-06 形式化配方：冻结规格与代码同步

- 检查范围：P1–P5、P8–P11；人工核对形式化配方、项目模板、运行手册及 setup 的种子数量与核验边界。
- 依据版本：本轮起点 `2b8f429`，形式化配方 1.1.0、单元契约及其包内脚本。
- 处理结果：文档对子 9/9 通过；契约、清单与净室断言同步，项目增加基线工具，不改固定层及常驻入口。
- 未覆盖范围：仅验证夹具；机械比对不判断规格变更是否合理，也不证明模型与真实产品等价。
- 未决事项：独立审查及真实宿主验收仍待进行。

### 2026-12-06 执行配方：只读注释审查

- 检查范围：P1–P5、P8–P11；人工核对执行配方、单元契约、种子清单、审查指引及净室安装说明。
- 依据版本：`56f14fb` 到本轮工作区；运行 `node scripts/check_doc_pairs.mjs`，另对照[执行配方](../skills/lazypack-setup/recipes/execution-playbooks.md)、[单元契约](agents/unit-contracts.md) 与[文档关系声明](agents/doc-pairs.md)。
- 处理结果：P1–P5、P8–P11 未发现差异；配方与 18 项种子的登记、清单已同步。
- 未覆盖范围：真实外部仓误报率、宿主验收、完整语言语法均未验证。
- 未决事项：等待独立审查及真实使用反馈，不补写宿主证据。

### 2026-12-05 #138 / PR #150 审查收口

- 检查范围：属性清单的占位文件、快慢层命名，以及 3.E / 3.F 显式选用的回答字段。
- 依据版本：开工 `c5d5557`，收尾核对本轮代码、种子说明和[文档关系声明](agents/doc-pairs.md)。
- 处理结果：种子与质检手册同步说明慢层命名限制，管线说明补充回答字段契约，包清单重新生成。
- 未覆盖范围：静态清单不解析下游自定义测试发现规则，不代替项目运行验证。
- 未决事项：独立业务仓试点与验收仍待完成，保留 #138。

### 2026-12-05 #138 属性与状态机测试候选配方

- 检查范围：核对 3.F 问答、种子与包内静态核验、快慢测试边界、净室步骤表和单元登记。
- 依据版本：开工 `cf03b2b`，收尾为本轮工作区，按[文档关系声明](agents/doc-pairs.md)检查。
- 处理结果：配方、工具、运营手册与索引已同步；P1、P2、P3、P4、P5、P8、P9、P10、P11 未发现差异。
- 未覆盖范围：单元证据不外推 Python/Java 或真实业务验收；运行器时长不是业务仓基线。
- 未决事项：独立业务试点及脱敏验收证据待补，暂不推广为官方模板。

### 2026-12-05 #136 / PR #149 第二轮收口

- 检查范围：核对 JAR 信任边界、按实例验证性质、3.E 回答与实际核验命令，并核对净室用例归属与单元登记。
- 依据版本：开工 `b337117`，收尾为本轮工作区；按[文档关系声明](agents/doc-pairs.md)运行 `node scripts/check_doc_pairs.mjs`。
- 处理结果：P1、P2、P3、P4、P5、P8、P9、P10、P11 未发现差异；配方使用说明、登记册与包清单已同步。
- 未覆盖范围：有限夹具不是外部业务仓验收；JVM 用户目录隔离不等于对不受信代码的安全沙箱。
- 未决事项：PR 合并与其他平台的 CI 结果留待维护者复核。

### 2026-12-05 #136 / PR #149 评审修订与试点补证

- 检查范围：复查 3.E 归一、计划与核验的契约，目标 README、配方资产、手册、登记入口、单元矩阵和包清单。
- 依据版本：开工 `97319ae`，收尾为本轮工作区；复跑 [文档关系声明](agents/doc-pairs.md) 的全部九项检查。
- 处理结果：P1、P2、P3、P4、P5、P8、P9、P10、P11 均为「未发现差异」（各项 PASS）；矩阵和包清单已按契约重新生成。
- 未覆盖范围：外部试点未验证本单元安装，不列为平台验收；不外推出货规模与任意状态空间。
- 未决事项：采用方仍须确认协议性质、出货参数与夜跑预算。

### 2026-12-04 #136 按需有限模型配方

- 检查范围：新增配方卡、单元契约、模型工作区模板与运营手册；对照 setup 流程、单元矩阵、包清单及登记入口。
- 依据版本：开工 `fab357b`，收尾为本次工作区；按 [doc-pairs](agents/doc-pairs.md) 运行 `node scripts/check_doc_pairs.mjs`。
- 处理结果：已同步配方入口、契约与生成件；固定层与常驻模板未改。
- 未覆盖范围：有限夹具不验证真实业务实现、不同业务规模或外部呈现层。
- 未决事项：协议级验收性质、出货参数及夜跑接入均由采用方确认。

### 2026-12-03 PR #147 Qoder CN 复审五条文档与测试断言收口

- 检查范围：P1–P5、P8–P11 全部 9 条；逐条核对 `qodercn-review` 对 `458baba` 的 5 条文档与测试断言建议，审校 `docs/ARTIFACTS-log.md`、`docs/agents/clean-room-install.md`、`docs/ARTIFACTS.md`、`scripts/test_clean_room_install.mjs` 与 `scripts/test_setup_helper.mjs`，确认 `skills/lazypack-setup/` 源码及 `DECISIONS.md` 零改动，本条不写任何仓外本地路径。
- 依据版本：开工 `458baba`；收尾为本轮 `feat/setup-pipeline-final-slice` 工作区；声明文件 `docs/agents/doc-pairs.md`，检查器 `node scripts/check_doc_pairs.mjs`。
- 处理结果：已同步；修正 `docs/ARTIFACTS-log.md` 上一 PR 评审条目标题，区分 Cubic 23 条（修 22 项、按规约答复保留 1 项）+ Qoder CN 6 项；将 `docs/agents/clean-room-install.md`「五类净室专项」对齐覆盖表扩正为六类（补入 `execution-playbooks`）并精准描述 `package_manifest` 停机点与 `preflight` 阻断分工；收紧 `docs/ARTIFACTS.md` `test_clean_room_install.mjs` 行覆盖范围说明；同步 `scripts/test_clean_room_install.mjs` `install()` 注释并在该测试与 `scripts/test_setup_helper.mjs` 第 5.9 步 `restore` 前先断言 `pnpm-lock.yaml` 与全量新建受管产物（含 `RELEASE.md`、`docs/agents/roles.md`、`.githooks/pre-commit`）已存在再断言删除。
- 未覆盖范围：本地离线测试使用零外网跨平台工具桩与合成仓，Windows 本机跳过 POSIX 权限位与硬链专项并留待 Linux/macOS CI 验证；本轮未修改 `skills/lazypack-setup/` 包内任何文件，未新建 worktree、未使用 Docker、未改任何 `DECISIONS.md`。
- 未决事项：待跑齐本地门禁、推送本轮收口提交并核对远端 CI 全绿后向协调者回报完成（关联 PR #147 / `#113`）。

### 2026-12-03 PR #147 Codex 复审两条 P2 修复收口（`setup_probe.mjs` 预检容错）

- 检查范围：P1–P5、P8–P11 全部 9 条；核对 `chatgpt-codex-connector[bot]` 提出的 3 条 P2 意见（非 Git 仓阻断已于 `2e43a89` 修完，另两项涉及缺失 `skillRoot` 与不可读 `issue-tracker.md` 时 `preflight` 抛裸异常）及同类 `inspectResidentEntry` 读盘逻辑，确认 `docs/DECISIONS.md` 与 `skills/lazypack-setup/references/DECISIONS.md` 零改动，本条不写任何仓外本地路径。
- 依据版本：开工 `2e43a89`；收尾为本轮 `feat/setup-pipeline-final-slice` 工作区；声明文件 `docs/agents/doc-pairs.md`，检查器 `node scripts/check_doc_pairs.mjs`。
- 处理结果：已同步；`skills/lazypack-setup/scripts/setup_probe.mjs` 在 `inspectFixedLayerSnapshot`、`checkIssueTrackerSubstantive`、`probeResidentCandidate` 与 `inspectResidentEntry` 均加入 `try/catch` 保护，确保缺少/损坏 `skillRoot` 或不可读 `docs/agents/issue-tracker.md`/`AGENTS.md` 时结构化返回 `lazypack-preflight/1` 阻断报告与退出码 1；在 `scripts/test_setup_helper_preflight_scan.mjs` 补齐缺失 `skillRoot`（全平台）与 `0o000` 不可读文件（POSIX 非 root）回归，并重新生成 `skills/lazypack-setup/MANIFEST.json`。
- 未覆盖范围：`chmod 0o000` 不可读回归仅在 POSIX 非 root 下运行，Windows 本机仅执行缺失 `skillRoot` 回归并在远端 Linux/macOS CI 补齐 POSIX 场景；离线测试不连接远端；未新建 worktree、未使用 Docker、未改任何 `DECISIONS.md`。
- 未决事项：待刷新清单、完成本地全部门禁并推送本轮修复后，核销 5 条已修评审线程并跟踪新 HEAD 上远端三平台 CI 全绿即可合并（关联 PR #147 / `#113`）。

### 2026-12-03 PR #147 首轮 CI 与两路评审（Cubic 23 条（修 22 项 / 按规约保留 1 项）+ Qoder CN 6 项）修复收口

- 检查范围：P1–P5、P8–P11 全部 9 条；逐条核对 Ubuntu/macOS 首轮 CI 失败、`cubic-dev-ai` 23 条建议与 `qodercn-review` 6 条意见，审校 `setup_probe.mjs`、`setup_register.mjs`、`setup_restore_report.mjs`、`setup_helper.mjs`、`references/setup-pipeline.md`、`docs/agents/clean-room-install.md`、`docs/ARTIFACTS.md`、`MANIFEST.json` 及四份测试套件，确认 `docs/DECISIONS.md` 与 `skills/lazypack-setup/references/DECISIONS.md` 零改动，本条不写任何仓外本地路径。
- 依据版本：开工 `d141ff5`；收尾为本轮 `feat/setup-pipeline-final-slice` 工作区；声明文件 `docs/agents/doc-pairs.md`，检查器 `node scripts/check_doc_pairs.mjs`。
- 处理结果：已同步；`setup_probe.mjs` 改为剥离全部 `GIT_*` 环境变量（含 `GIT_CONFIG_*`）、`checkIssueTrackerSubstantive` 复用 `annotateMarkdownFences` 完整跳过代码块围栏、如实暴露 `git status` 错误、在 `full` 模式 `preflight` 强制要求独立 Git worktree 根并导出原子独占新建工具 `writeExclusiveNewFileBuffer`；`setup_register.mjs` 禁止 `external-url` 含凭据 userinfo、新建登记册使用 `writeExclusiveNewFileBuffer` 防 TOCTOU 覆盖并在更新前二次复核基线、幂等重放经 `inspectArtifactsRegisterEndState` 核验 `baselineEntry.existingSection3Keys`（Cubic `setup_register.mjs:369` 涉及的 `unbound` `raw_qa` 保留按 `verification.md`/`managed-blocks.md`/`retention-sections.md` 既有规约不动并作线程答复）；`setup_restore_report.mjs` 与 `setup_helper.mjs` 严格追踪本轮代理实际写入文件、新建目录与 `git-config-set` 成功写状态（撤除 `.githooks` 盲目读盘兜底），隔离未归属并发修改、补齐新建文件 POSIX 权限位碰撞检查与 `O_NOFOLLOW`/`fstat` 写删前复核、支持重复 `restore` 将 `core.hooksPath` 判为 `already-restored`、合并多结果 `slots`、并在中止异常时写出请求 `--rollback-out` 路径；同步更新 `setup-pipeline.md`、`clean-room-install.md`（章节改名）、`docs/ARTIFACTS.md`、各专项回归测试（含修复 Ubuntu/macOS `readonly-repo` `t.after` 清理 `ENOENT` 及 Windows symlink `EPERM` 容错）及重新生成 `MANIFEST.json`。
- 未覆盖范围：本地离线测试使用零外网跨平台工具桩与合成仓，不连接远端 npm/PyPI 或 Git 托管平台（`chatgpt-codex-connector` 复审尚未返回新结果，`droid-review` 首轮达 40 轮上限出错终止）；Windows 本机跳过 POSIX 权限位与硬链接专项并留待 Linux/macOS CI 验证；内核级 compare-and-unlink/rename 原语由标准库最晚复核替代并持续保持 `completeRollbackClaim: false`；未新建 worktree、未使用 Docker、未改任何 `DECISIONS.md`。
- 未决事项：待完成全部本地门禁实跑、推送新提交至 `feat/setup-pipeline-final-slice` 并回复解决保留线程后，持续跟踪远端三平台 CI 与新一轮自动评审直到全绿可合并（关联 PR #147 / `#113`）。

### 2026-12-03 Item #113 收官切片（preflight / scan 1–10 / normalize-answers / Step 5.6 / Step 5.9 / Step 6 report）

- 检查范围：P1–P5、P8–P11 全部 9 条；人工核对 `setup_probe.mjs`、`setup_register.mjs`、`setup_restore_report.mjs`、`setup_helper.mjs`、`SKILL.md`、`references/setup-pipeline.md`、`docs/agents/clean-room-install.md`、`docs/ARTIFACTS.md`、`MANIFEST.json` 及 `test_setup_helper*.mjs` / `test_clean_room_install.mjs` 的一致性和契约边界，确认 `docs/DECISIONS.md` 与 `skills/lazypack-setup/references/DECISIONS.md` 零改动，本条不写任何仓外本地路径。
- 依据版本：开工 `e255679`；收尾为本轮 `feat/setup-pipeline-final-slice` 工作区；声明文件 `docs/agents/doc-pairs.md`，检查器 `node scripts/check_doc_pairs.mjs`。
- 处理结果：已同步；新增全 Node 标准库同包模块 `setup_probe.mjs`、`setup_register.mjs` 与 `setup_restore_report.mjs` 并集成进 `setup_helper.mjs`，完成 #113 迁移顺序表第 6 项余下可判定步骤迁入：前置双检 `preflight`（目录/Git 根与子仓边界/包完整性/固定层快照/Tracker/常驻入口/`--scope docs-only`）、第 2 步第 1–10 项全量只读探测（`scan --items all` / `--scope docs-only`，严格 `source: "machine"`，AI 仅补充 `judgments` `source: "ai"`）、第 3 步 `normalize-answers`（多选/混选 `pending`、`decisions-only` vs `暂不配置`、`raw_qa` 仓外别名 `bound`/`unbound` 与仓内 6 项守门、`repo-visibility` 默认 `public-repo`、`origin: "preset"` 标示与重跑零提问）、第 5.6 步 `docs/ARTIFACTS.md` 受管写入（前置零写入门禁、写前重读防并发、受管区与 Section 3 字节级合并、`artifacts-register` 核验与同轮 4/4 指针衔接）、第 5.9 步 `restore`（会话内 $S_{\text{pre}}$/$S_{\text{agent}}$ 三态还原、条件撤回 `core.hooksPath`、`partial-conflict` 防覆写、残留列报与 `completeRollbackClaim: false`）及第 6 步 `report` 诚实完成报告；新增 3 份独立回归套件（共 20 条）、在 `test_setup_helper.mjs` 末尾补齐端到端冒烟用例，升级 `test_clean_room_install.mjs` 接入 `preflight`/`normalize-answers`/`report`/`restore` 全链路并撤除 `buildRetention` 胶水，同步精简 `SKILL.md`、更新 `setup-pipeline.md` 与 `clean-room-install.md`、补充 `docs/ARTIFACTS.md` 登记并重生成 `MANIFEST.json`。
- 未覆盖范围：本地离线测试使用跨平台桩与临时合成仓，不连接远端 npm/PyPI 或 GitHub/托管平台查私有性（真实联网装包由 CI `real-toolchains` 独立覆盖）；AI 语义核验（`aiChecksRequired` 正文审查）、`coverage`/`repo-visibility`/`dissent` 主观生成及报告外上下文解释不在离线单测中实跑 AI 会话；Windows 本机跳过 POSIX 可执行位/硬链接专项且由 Linux/macOS runner 补全；`--scope docs-only` 与复杂 3.A/5.6/5.9 边界由 `test_setup_helper_*.mjs` 覆盖而非 netroom 夹具全排列；未修改任何 `DECISIONS.md`、未新建 worktree、未使用 Docker。
- 未决事项：待按序完成全部 10 项本地门禁复核、提交推送 `feat/setup-pipeline-final-slice` 并开 PR 后，在远端跟踪三平台 CI 与自动复审结果直至可合并（关联 `#113`）。

### 2026-12-03 PR #146 Cubic 增量复审 P2 修复（非 Windows 工具可执行位校验）

- 检查范围：P1–P5、P8–P11 全部 9 条；针对 Cubic 增量复审对 `8b34cf9` 的唯一剩余 P2（`isLocalPresetEnvReady` 未校验非 Windows 工具可执行权限）复核 `setup_helper.mjs`、`test_setup_helper.mjs` 与 `MANIFEST.json`，确认 `docs/DECISIONS.md` 与 `skills/lazypack-setup/references/DECISIONS.md` 零改动，本条不写任何仓外本地路径。
- 依据版本：开工 `8b34cf9`；收尾为本轮 `feat/setup-pipeline-install-baseline` 工作区；声明文件 `docs/agents/doc-pairs.md`，检查器 `node scripts/check_doc_pairs.mjs`。
- 处理结果：已同步；在 `skills/lazypack-setup/scripts/setup_helper.mjs` 抽离并导出 `isLocalExecutableCandidate`（先核对真实路径落于 `repoRoot` 内且 `isFile()`，非 Windows 平台再通过 `fs.accessSync(..., fs.constants.X_OK)` 验证可执行权限，Windows 保留 `.cmd`/`.exe` 检查），并同步导出 `isLocalPresetEnvReady`；在 `scripts/test_setup_helper.mjs` 为 `makeOfflineStubs` 与 `populateReadyEnv` 的 POSIX 桩文件补齐 `0o755` 赋权，新增跨平台单元测试与 POSIX `0o644` vs `0o755` 端到端回归，并重新生成 `skills/lazypack-setup/MANIFEST.json`。
- 未覆盖范围：本地离线测试使用跨平台桩与可注入可执行位探测，Windows 本机跳过 4 项 POSIX 权限/硬链接用例（含本轮新增 POSIX `0o644` 实跑回归），真实 Linux/macOS POSIX 权限位端到端执行由远端三平台 CI 覆盖；`Step 5.6`/`5.9` 与第 6 步尚未迁入管线；未新建 worktree、未使用 Docker。
- 未决事项：本地全部门禁实跑通过，仅留待推送后的远端三平台 CI 与 Cubic 增量复审确认（关联 PR #146）。

### 2026-12-03 PR #146 Cubic 二轮复审四项修复收口

- 检查范围：P1–P5、P8–P11 全部 9 条；逐条核对 Cubic 对 `37d3952` 的 1 条 P1（`RECIPES_DIR` 含边界校验）、1 条 P2（已声明包无本地环境时不得静默跳过安装）与 2 条 P3（拆分混合用例、`ARTIFACTS-log.md` 未决措辞），确认 `docs/DECISIONS.md` 与 `skills/lazypack-setup/references/DECISIONS.md` 零改动，本条不写任何仓外本地路径。
- 依据版本：开工 `37d3952`；收尾为本轮 `feat/setup-pipeline-install-baseline` 工作区；声明文件 `docs/agents/doc-pairs.md`，检查器 `node scripts/check_doc_pairs.mjs`。
- 处理结果：已同步；`readBundledFileChecked` 恢复对 `baseDir`（含 `RECIPES_DIR`）落于 `SKILL_ROOT` 内的严格真实路径与逐段非符号链接校验；`setup_helper.mjs` 新增 `syncSpec`（`pnpm install` / `uv sync`）与 `isLocalPresetEnvReady`（核对 `.venv`/`node_modules/.bin` 工具就绪），并将 Python 已声明判断收敛至默认同步域 `[project].dependencies` 与 `[dependency-groups].dev`，仅在已声明且本地工具就绪时省略 `dep-install`，否则生成 `packages: []` 同步动作并在 `validatePlanActions`/`renderPlan` 绑定校验与展示；将 `test_setup_helper.mjs` 原 12 合 1 用例按行为拆分为独立 `test(...)` 并补齐 `RECIPES_DIR` 越界与已声明无本地环境同步回归；同步更新 `setup-pipeline.md` 与 `MANIFEST.json`。
- 未覆盖范围：本地离线回归仍使用零外网跨平台桩，真实联网安装由 CI 仅运行于 Linux 的 `real-toolchains` 覆盖；Windows 跳过 3 项 POSIX 权限/硬链用例；`Step 5.6`/`5.9` 与第 6 步尚未迁入管线；未新建 worktree、未使用 Docker。
- 未决事项：六项本地门禁均已实跑通过，仅留待推送后的远端三平台 CI 与自动复审结果确认（关联 PR #146）。

### 2026-12-03 PR #146 首轮三路评审修复收口

- 检查范围：P1–P5、P8–P11 全部 9 条；逐条核对 Factory-Droid（33 项）、Cubic（11 项）与 Codex（3 项）对 `setup_helper.mjs`、`setup-pipeline.md`、`SKILL.md`、`clean-room-install.md`、`test_setup_helper.mjs`、`test_clean_room_install.mjs`、`docs/ARTIFACTS.md` 与 `MANIFEST.json` 的审校意见，确认 `docs/DECISIONS.md` 与 `skills/lazypack-setup/references/DECISIONS.md` 零改动，本条不写任何仓外本地路径。
- 依据版本：开工 `54c62ce`；收尾为本轮 `feat/setup-pipeline-install-baseline` 工作区；声明文件 `docs/agents/doc-pairs.md`，检查器 `node scripts/check_doc_pairs.mjs`。
- 处理结果：已同步；`setup_helper.mjs` 修复清单与配方边界（禁止 `pyproject.toml` `newProject: true` 自动生成并在缺失时干净退出配方保留通用纪律；检测 `[tool.poetry]`/`[tool.pdm]` 与隐式 `npm` 管理器冲突；阻断暂停/排除槽位自动 `accept`；workspace 暂停时前置阻止孤立写入与装包；无源码新仓 TS 在 Phase 0 创建 `src`；`package.json` 无损修补保留大整数；`pnpm-workspace.yaml` 支持引号键与 flow YAML 暂停；跳过已声明包并支持 `install-failed:preset:install-error` 读回重跑恢复；绑定非依赖摘要 `expectedNonDepFp`/`expectedProjectHeaderFp`；`pytest --version` 核验隔离插件与 conftest；收紧 `validateExecutionMatchesPlan`、有界递归残留扫描、`RUNTIME_PREREQUISITE_FAILED` `blocking: true`、隐式保留产物覆盖防护及 `assertSafeOutput` 非文件拒绝；清除死字段并对齐单一事实源派生）；补齐 `test_clean_room_install.mjs` 核验/恢复闭环回归与 `test_setup_helper.mjs` 专项回归；同步更新 `setup-pipeline.md`、`SKILL.md`、`docs/agents/clean-room-install.md`、`docs/ARTIFACTS.md`（收敛为 `5.1–5.5、5.7–5.8` 并明确 `real-toolchains` 为 Linux 独立作业）及 `MANIFEST.json`。
- 未覆盖范围：本地离线测试使用零外网跨平台工具桩，不连接远端 npm/PyPI；真实联网安装由 CI 仅运行于 Linux 的 `real-toolchains` 作业覆盖；Windows 本机跳过 3 项 POSIX 权限与硬链接用例；`Step 5.6`（`docs/ARTIFACTS.md`）、`Step 5.9`（三态恢复）与第 6 步完成报告渲染尚未迁入管线；未新建 worktree、未使用 Docker、未改任何仓外全局配置。
- 未决事项：六项本地门禁已通过，仅留待远端三平台 CI 与自动复审状态核验（关联 PR #146）。

### 2026-12-03 Item #97 切片 3 / #113 迁移第 5 项（Step 5.1–5.4）与退场 `assumed.slot_results`

- 检查范围：P1–P5、P8–P11 全部 9 条；人工核对 `setup_helper.mjs`、`setup-pipeline.md`、`SKILL.md`、`clean-room-install.md`、`test_setup_helper.mjs`、`test_clean_room_install.mjs`、`test_execution_playbooks.mjs`、四份净室 `answers.json`、`docs/ARTIFACTS.md` 与 `MANIFEST.json` 的一致性，确认 `docs/DECISIONS.md` 与 `skills/lazypack-setup/references/DECISIONS.md` 零改动，本条不写任何仓外本地路径。
- 依据版本：开工 `d93b1cd`；收尾为本轮 `feat/setup-pipeline-install-baseline` 工作区；声明文件 `docs/agents/doc-pairs.md`，检查器 `node scripts/check_doc_pairs.mjs`。
- 处理结果：已同步；`setup_helper.mjs` 新增声明式 `answers.setup.preset` 支持，从随包 `presets/*.md` 与 `presets/*.unit.json` 单一事实源派生最小新仓初始化与按字段补缺（`manifest-init`/`manifest-patch`）、单次去重批量依赖安装（`dep-install`，最多重试 1 次、保留真实 `residualFiles` 且 `rollbackClaim: false`）、逐项可调用核验（`callable-check`，失败精确隔离并标 `install-failed` 且不降级既有 `existing` 槽）、只读基线检查（`baseline-check`，覆盖 Python `pytest` 退出 5 与 TS 零测试 `not-ready` 与 `wired` 解耦）及 `conditional`/`execution`（`--execution-out`/`--execution`）条件物化 Hook 写入、`postManifestFactsFp` 授权复核与防伪造校验；彻底退场四份净室夹具中的 `assumed.slot_results` 占位并移除 `buildPreset` 胶水，改由跨平台离线 `pnpm`/`uv` 工具桩驱动完整 Step 5.1–5.5、5.7–5.8 管线并补充 `no-install`、安装失败残留归因与幂等重跑零外部调用测试；同步更新 `setup-pipeline.md`、`SKILL.md`、`docs/agents/clean-room-install.md`、`docs/ARTIFACTS.md` 并重生成 `MANIFEST.json`。
- 未覆盖范围：净室与 `test_setup_helper.mjs` 使用零外网跨平台离线工具桩，不连接远端 npm/PyPI 真实安装依赖；真实工具链集成仍由独立 Linux `test_preset_real_toolchains.mjs`（CI `real-toolchains`）覆盖，`--fast` 本地门禁按分类跳过该集成测试；第 5 步第 6 项 `docs/ARTIFACTS.md` 自动装配、第 5 步第 9 项三态恢复与第 6 步完成报告渲染尚未迁入管线；未新建 worktree、未使用 Docker、未改任何仓外全局配置。
- 未决事项：完成本轮全量 6 项本地门禁校验、提交推送并开 PR 后，待远端三系统 CI 与自动评审结果核验（关联 `#113` / `#104`）。

### 2026-12-03 Issue #135：新增 execution-playbooks 执行方法层按需配方单元

- 检查范围：P1–P5、P8–P11 全部 9 条；人工核对 `execution-playbooks` 的 L0–L4 分层边界、17 项随包资产、`check_playbooks.mjs` 静态校验及 `AGENTS.md` +0 字节增量，确认未修改 `docs/DECISIONS.md` 与 `skills/lazypack-setup/references/DECISIONS.md`，本条不写仓外本地路径。
- 依据版本：开工 `2a95b6e`；收尾为本轮 `feat/recipe-execution-playbooks-135` 工作区；声明文件 `docs/agents/doc-pairs.md`，检查器 `node scripts/check_doc_pairs.mjs`。
- 处理结果：已同步；新增 `skills/lazypack-setup/recipes/execution-playbooks.md`、`execution-playbooks.unit.json`（`evidence: []`）与 `assets/execution-playbooks/` 17 项资产，最小扩展 `setup_helper.mjs`、`setup-pipeline.md`、`SKILL.md` 3.D、`clean-room-install.md`、`test_clean_room_install.mjs`、`test_execution_playbooks.mjs` 及 `docs/ARTIFACTS.md` 并重生成 `references/unit-matrix.md` 与 `MANIFEST.json`，且已完成 PR #145 首轮 19 条与第二轮 5 条 Cubic P2 评审修复（含首轮 19 项修复，以及第二轮补齐 `check_playbooks.mjs` 对列表/非标量 `model:` 与派生 `verify-*/SKILL.md` `disable-model-invocation: true` 的硬校验、`setup_helper.mjs` 对选定 `execution-playbooks` 完整种子集与强制执行 `playbooks-static` 的绑定、以及 step 3 段落边界与符号链接权限回归）。全量本地门禁已实跑通过：`node scripts/run_tests.mjs --fast` 为 19 passed、0 failed、3 skipped（含 `test_execution_playbooks.mjs` 30/30、`test_clean_room_install.mjs` 7/7 与 `test_setup_helper.mjs`），`check_doc_pairs.mjs` 为 9/9 PASS，包清单六项、单元契约、`DECISIONS.md` 零改动与 `git diff --check` 均通过。
- 未覆盖范围：跨宿主长会话接续、`verify-<app>` 真实外部业务仓实跑与实际 tokenizer 开销目前均为未验证（已在配方卡 §8 与契约空 `evidence` 如实标明）；本机未跑按分类跳过的三个需夹具依赖与网络集成测试，亦未建新 worktree、未使用 Docker、未改任何用户级全局 Skill 目录。
- 未决事项：提交推送到 PR #145 后，在远端核验三平台 CI 与 Cubic 自动复审跟进结果。

### 2026-12-03 PR #144 首轮评审修复收尾

- 检查范围：P1–P5、P8–P11 全部 9 条；人工核对 Cubic 15 条与 Factory-Droid 30 条 inline 及 3 条 body 已落在工作区，确认未修改 `docs/DECISIONS.md`，本条不写仓外路径。
- 依据版本：开工 `3bc825b`；收尾为本轮工作区；声明文件 `docs/agents/doc-pairs.md`，检查器 `node scripts/check_doc_pairs.mjs`。
- 处理结果：已同步；去掉误建的仓库根转发脚本，保留新增分发脚本 `skills/lazypack-setup/assets/mutation/scripts/mutmut_nightly.py` 并已登记。本地门禁通过：`node scripts/run_tests.mjs --fast` 为 18 通过、3 项按分类跳过；`node scripts/test_nightly_loop.mjs --lang py` 为 13/13；`node scripts/test_workflow_templates.mjs --lang py` 为 17/17；包清单六项、单元契约、文档关系与 `git diff --check` 均无错误。Windows 上夜跑夹具调用改为设置 `PYTHONUTF8=1`，与共享辅助器一致。
- 未覆盖范围：本机未跑 TypeScript 夜跑闭环、TypeScript workflow 模板模拟与 Linux 真实工具链作业，留待 CI；未使用 Docker，未新建 worktree。
- 未决事项：推送后的远端 Tests CI 与自动复审仍待核验。

### 2026-12-02 Issue #133：mutmut 2.x 配方、夜跑脚本、解析器、建单工具与文档对齐

- 检查范围：P1–P5、P8–P11 全部 9 条；逐项核对 `jaredshuai/lazypack-discipline#133` 14 项缺陷与随包版本/清单/预设/契约联动，确认 `docs/DECISIONS.md` 与 `skills/lazypack-setup/references/DECISIONS.md` 未修改。
- 依据版本：开工 `db10f99`；收尾为本轮 `fix/mutation-recipe-133` 工作区；声明文件 `docs/agents/doc-pairs.md`，检查器 `node scripts/check_doc_pairs.mjs`。
- 处理结果：已同步；`skills/lazypack-setup/recipes/mutation-testing.md`（1.1.0）、`docs/quality-gates/mutation-testing.md`、`docs/quality-gates/nightly-mutation-loop.md` 与 `scripts/fixtures/sample-py/setup.cfg` 已统一为 `mutmut<3`（`mutmut version`、`--continue-on-collection-errors`、`setup.cfg [mutmut]`、单行规则与 core `command` runner）；`parse_mutmut_report.py` 与 `create-mutation-issues.mjs` 升至 `1.1.0`（扩展 2.x 变异分类、可选 `nativeId`、`--labels`/`--label`/`MUTATION_ISSUE_LABELS`、`--limit 1000`、行聚类、自动豁免与 `--min-survivors`）；`nightly-mutation-runner.sh` 与 `nightly-mutation-py.yml` 已修复运行前清理、跨平台 `mutmut result-ids` 导出与基线必检、全缓存命中识别、`test_time_multiplier`/`test_time_base` 转发；`docs/formats/unified-mutation-report.md` 升 `1.2`、`docs/formats/mutation-issue-template.md` 升 `1.1`、`presets/python-uv-ruff.md` 同步 `ty` `1.0`；修正 `docs/ARTIFACTS.md` 第 86 行并新增 `scripts/test_nightly_runner.mjs` 登记，重生成 `references/unit-matrix.md` 与 `MANIFEST.json`。
- 未覆盖范围：本机缺少 `scripts/fixtures/sample-ts/node_modules`，`test_nightly_loop.mjs --lang ts`、`test_workflow_templates.mjs --lang ts` 与 Linux `test_preset_real_toolchains.mjs` 本地未执行，留待 CI `integration` / `real-toolchains` 作业验证；未使用 Docker 或新建 git worktree。
- 未决事项：待 `fix/mutation-recipe-133` 推送开 PR 后，观察远端 CI（含 TS 端到端与 Linux 工具链实跑）及代码审查反馈。

### 2026-12-02 PR #143 Cubic 复审四条意见收口

- 检查范围：P1–P5、P8–P11 全部 9 条；人工核对 Cubic 提出的 3 条 P2 与 1 条 P3，覆盖 execute 幂等重放基线、Git 多值配置恢复、运行时前置失败与 blind-Git 未验证语义、登记表边界说明，确认未修改 `docs/DECISIONS.md`。
- 依据版本：开工 `5a4d4e6`；收尾为本轮工作区；声明文件 `docs/agents/doc-pairs.md`，检查器 `node scripts/check_doc_pairs.mjs`。
- 处理结果：已同步；幂等 `execute` 已为无外部基线（内部保留）与经校验外部基线两条路径保留/返回 `baselinePath` 并拦截伪造或未写盘基线，恢复规则改为 `--get-all` 恰好唯一值，补充 `RUNTIME_PREREQUISITE_FAILED` 注释更新与端到端 blind-Git `verify` 回归，恢复 `#114/#128/#113` 及 `verify` 保留基线与默认不实跑 Hook 边界；重新生成 `MANIFEST.json`，7 项本地门禁全绿。
- 未覆盖范围：Windows 本机未执行 POSIX 权限与硬链接专项，留待 Linux/macOS CI；未使用 Docker、未新建 worktree，远端 CI 与仓外真实目标仓安装不在本轮本地范围。
- 未决事项：提交推送后的 PR #143 新 HEAD、远端 Tests CI 与自动复审仍待核验。

### 2026-12-02 Item #97：PR #143 门禁与防腐收尾

- 检查范围：P1–P5、P8–P11 全部 9 条；复核本轮评审修复涉及的实现、回归测试、文档关系与随包清单，确认未修改 `docs/DECISIONS.md`；依次运行任务列出的本地门禁，并复跑收尾检查。
- 依据版本：开工 `67eff64`；收尾为本轮工作区；声明文件 `docs/agents/doc-pairs.md`，检查器 `node scripts/check_doc_pairs.mjs`。
- 处理结果：已同步；本地门禁全部通过：fast 聚合测试、净室安装、setup helper、文档关系、包清单、单元契约与 `git diff --check` 均无错误；追加本轮防腐记录后，文档关系与 diff 检查再次通过。
- 未覆盖范围：Windows 本机未执行 POSIX 权限/硬链接专项，留待 Linux/macOS CI；未使用 Docker、未新建 worktree，仓外真实目标仓安装与远端 CI 不在本轮本地门禁范围。
- 未决事项：提交推送后的 PR #143 新 HEAD、远端三平台 Tests CI 与自动复审仍待远端核验。
### 2026-12-02 PR #143 多模型 25 条审查意见收口

- 检查范围：P1–P5、P8–P11 全部 9 条；人工逐条核对 factory-droid、cubic 与 Codex 共 25 条评论及对应实现/契约，覆盖 Git 根与 includes、权限/硬链接、运行时授权前置、结果输出与解析、两阶段验证和登记文档，确认未修改 `docs/DECISIONS.md`。
- 依据版本：开工 `67eff64`；收尾为本轮工作区；声明文件 `docs/agents/doc-pairs.md`，检查器 `node scripts/check_doc_pairs.mjs`。
- 处理结果：已同步；25 条真实 P1/P2/P3 均修复并补自动化回归，8 项本地门禁通过（fast 17 通过、3 项按分类跳过；净室 6/6；管线 91 通过、3 项按平台跳过；包清单、单元契约、文档关系与 diff 检查通过），`MANIFEST.json` 已重生成。
- 未覆盖范围：本机 Windows 不执行 POSIX 权限/硬链接专项，留待 Linux/macOS CI；未使用 Docker、未新建 worktree，隔离夹具之外的真实目标仓安装不在本轮范围内。
- 未决事项：提交推送后的 PR #143 新 HEAD、三平台 Tests CI 与自动复审仍待远端核验。

### 2026-12-02 Item #97 切片 2：#113 迁移顺序第 4 项（第 5 步第 8 项与最终核验）

- 检查范围：P1–P5、P8–P11 全部 9 条；人工核对 `setup_helper.mjs` 的生效动作（`core.hooksPath` 先读后写、POSIX 可执行位）、`verify` 与验证结果文件、`SKILL.md` 第 4/5/6 步相关散文缩减、`setup-pipeline.md` §8 字段定义、`verification.md` 的管线指针、净室测试改调 `verify`，确认未修改 `docs/DECISIONS.md`。
- 依据版本：开工 `3d7a0ca`；收尾为本轮工作区；声明文件 `docs/agents/doc-pairs.md`，检查器 `node scripts/check_doc_pairs.mjs`。
- 处理结果：已同步；`check_doc_pairs.mjs` 9/9 均为未发现差异。`plan` 列出 `git-config-set` / `chmod-exec` 并纳入 `planFp` 与动作白名单，`execute` 先读后写（值已正确记 `already-set`、不碰 `.git/config`；自定义值或出计划后漂移则阻断），`verify` 委托 `managed_blocks.mjs verify`（只认 `execute` 用过的写前基线）与 `verify_hook_install.mjs` 并默认不实跑 Hook，`--hook-run authorized` 才经 `git hook run` 记录四槽证据；同步 SKILL、setup-pipeline、verification、clean-room-install、登记册、两份测试与 MANIFEST。
- 未覆盖范围：第 5 步第 1–4、6、9 项与第 6 步报告渲染仍未迁入；净室装配仓不实跑 Hook，授权实跑只在 `test_setup_helper.mjs` 用无害命令覆盖；POSIX 可执行位与 `git hook run` 路径需推送后由 CI 的 Linux/macOS 作业核验。
- 未决事项：本地 8 项门禁通过后提交推送并创建 PR，PR CI 与自动审查意见待核验。

### 2026-12-01 #142 多模型评审 P1/P2 问题修复与收口

- 检查范围：P4、P5、P9、P10；人工核对 `setup_helper.mjs` 执行边界与语义修复、`test_clean_room_install.mjs` 原始基线保留、`test_setup_helper.mjs` P1/P2 回归用例、5 份配套文档与 `MANIFEST.json`，确认未修改 `docs/DECISIONS.md`。
- 依据版本：开工 `ea79fb8`；收尾为本轮工作区；声明文件 `docs/agents/doc-pairs.md`，检查器 `node scripts/check_doc_pairs.mjs`。
- 处理结果：已同步；`check_doc_pairs.mjs` 检查范围 P4、P5、P9、P10（及全量 9/9）均为未发现差异；代码侧补齐目标仓强绑定、动作白名单、路径/符号链接/类型安全检查、包内 `changelog.mjs` 与独占种子复制、resolved 槽与无 preset 既有接线、独立文件 PAUSE、`retention` 严格校验与派生、两阶段 `stage` 与失败证据路径输出。
- 未覆盖范围：仍未迁入 `verify`、`docs/ARTIFACTS.md` Section 3 专用写入、依赖安装与真实 Hook 运行时验证；Windows 权限 EACCES 用例按平台跳过；远端 PR #142 CI 与二次审查需推送后核验。
- 未决事项：需在本地 7 项门禁全绿后提交并推送至 `feat/setup-pipeline-managed-block-spec`，完成 PR #142 更新与 CI 复核。

### 2026-12-01 #113 / Item #97 第一切片：托管块 spec 与 actions/render/execute 迁入

- 检查范围：P4、P5；人工核对第 5 步第 5、7 项的 setup_helper 入口、setup-pipeline 契约、净室消费路径与固定层边界，确认未修改 `docs/DECISIONS.md`。
- 依据版本：开工 `1c3d465`；收尾为 `ea79fb8`；声明文件 `docs/agents/doc-pairs.md`，检查器 `node scripts/check_doc_pairs.mjs`。
- 处理结果：已同步；P4、P5 均未发现差异；确定性生成托管块 spec、四行固定指针、出处行、命令转义、依赖采样与缺省种子 actions；plan 绑定 `planFp`，render 输出机械动作与 AI 判断依赖，execute 校验后委托 `managed_blocks.mjs` 并支持幂等重跑；同步 setup-pipeline、SKILL、登记册、净室测试与 MANIFEST。
- 未覆盖范围：本切片未迁入 `verify`、`docs/ARTIFACTS.md` Section 3 专用写入、依赖安装与真实 Hook 运行时验证；`doc_helper.mjs` 保持并列不动。
- 未决事项：本地门禁完成后已提交推送并创建 PR #142，后续高优先级评审意见转入下一条修复收口。

### 2026-11-30：Item #96 回填两个门禁配方 Linux 实跑证据

- 检查范围：P4；人工核对 `unit-contracts.md` 的证据收录规则、`real preset toolchains (Linux)` 作业对应的 main 提交与两个配方的真实 verify 范围，确认未修改固定层。
- 依据版本：开工 `3693b2f`；收尾为本轮工作区；声明文件 `docs/agents/doc-pairs.md`，检查器 `node scripts/check_doc_pairs.mjs`。
- 处理结果：已同步 `python-uv-ruff` 与 `ts-biome-vitest` 的 Linux `fixture-test` 证据，重新生成 `unit-matrix.md` 与 `MANIFEST.json`；`node scripts/check_doc_pairs.mjs` 为 `9/9 PASS`，其中 P4 为 `PASS`；Windows/macOS 保持未验证，未伪造未发生的平台证据。
- 未覆盖范围：本轮不修改 `docs/DECISIONS.md`，不把 PR 分支运行写入永久证据；两个配方的真实工具链证据仅覆盖 main@3693b2f 的 Linux Actions 作业。
- 未决事项：本地门禁、推送后的 PR CI 与自动评审仍需按本任务继续核验；如出现合理评审意见，需先修复并重新验绿。


### 2026-11-30 #140 五条 P1/P2 评审意见修复

- 检查范围：P4、P5；人工核对真实工具链测试的子进程环境隔离、四槽通过与 type 失败断言、TS `verifyDepsBeforeRun` 依赖漂移负例、`run_tests.mjs` fast 跳过列表与 Linux real-toolchains 登记，确认未修改固定层。
- 依据版本：开工 `2eec9b5`；收尾为本轮工作区；声明文件 `docs/agents/doc-pairs.md`，检查器 `node scripts/check_doc_pairs.mjs`。
- 处理结果：已同步，清理子进程 Git/uv 仓库覆盖环境变量，补齐四槽真实通过和精准 type 阻断断言，增加 TS workspace 依赖漂移拒绝及不自动安装断言，并同步测试入口、登记册和本日志。
- 未覆盖范围：本轮不修改 `docs/DECISIONS.md`，不做无关重构；远端 PR CI、自动评审和合并状态须在推送后继续核验。
- 未决事项：本地 Windows 真实配方通过，fast 17 项通过、3 项按分类跳过，指定的 4 项套件全部通过，文档关系 9/9、包清单及 diff 检查均通过；推送后的 CI 与自动评审另行核验；若仍有评审意见，需按新证据另行处理。


### 2026-11-30：两个门禁配方真实工具链验证与 CI 接入

- 检查范围：P4；人工核对真实实跑脚本、run_tests 集成入口、Linux CI 作业与 unit-contracts 的证据边界，确认未修改固定层。
- 依据版本：开工 `20e76b8`；收尾为本轮工作区；声明文件 `docs/agents/doc-pairs.md`，检查器 `node scripts/check_doc_pairs.mjs`。
- 处理结果：已同步 Node 标准库实跑脚本、`run_tests.mjs` 集成分类和 Linux real-toolchains 作业；本地真实执行通过，覆盖 uv/ruff/ty/pytest、pnpm/Biome/tsc/Vitest、`git hook run pre-commit` 通过路径、真实类型失败拦截与重跑不改源文件的 NO-OP。P4 及全量文档关系检查通过，随包清单未受影响。
- 未覆盖范围：CI 仅声明 Linux；本轮不把 PR 分支运行写入两个配方 `*.unit.json`，不伪造 main Actions 链接，也不修改 `docs/DECISIONS.md`。
- 未决事项：合入 main 后需用 real preset toolchains 作业的成功运行回填两个配方在对应平台的真实证据，并继续跟踪 PR CI 与自动 Review。


### 2026-11-29：main 三平台 Actions 单元证据回填

- 检查范围：P4；人工核对 unit-contracts.md 的证据收录规则、净室测试覆盖边界与 main@0cfc0a6 三个 clean-room 作业日志中的 OS、Node、runner 和通过结果；确认未修改固定层。
- 依据版本：开工 0cfc0a6；收尾本轮工作区；声明文件 docs/agents/doc-pairs.md，检查器 node scripts/check_doc_pairs.mjs。
- 处理结果：已同步 lazypack-core 三个平台 fixture-test 证据、验证矩阵与 MANIFEST.json；P4 未发现差异。两个门禁配方未写证据：unit-contracts §证据规则与 clean-room-install.md 均明确说明未安装依赖、未实跑 ruff/ty/biome/vitest，不构成配方 verify 证据。
- 未覆盖范围：本轮不宣称 python-uv-ruff 或 ts-biome-vitest 的 fixture 级验证，不覆盖真实工具命令、净室装配仓中的 Hook 或真实项目 git hook run pre-commit；test_verify_hook_install 在独立临时仓中对未启用真实门禁的完整模板执行的无害 Hook 回归另有记录，不等同于上述范围。
- 未决事项：独立分支的五项 CI、自动 Review 与合并前 ready-to-merge 状态仍待本轮 PR 运行核验。


### 2026-11-29 #132 最后四条评审意见收口

- 检查范围：P4、P5；人工核对 setup_helper.mjs 的单配方事实字段、回答配方排序与 existing 行边界，以及 #109 净室测试新增混合语言和过时文档夹具；确认未修改固定层。
- 依据版本：开工 dc237d7；收尾为本轮工作区；声明文件 docs/agents/doc-pairs.md，检查器 node scripts/check_doc_pairs.mjs。
- 处理结果：P4、P5 均未发现差异；旧单配方 readback 不再新增 presets: null，并补回归断言；#109 净室流程纳入两个夹具，覆盖单配方出处、重跑 NO-OP 与既有过时文档保留；随包清单已重生成。
- 未覆盖范围：本轮不修改 docs/DECISIONS.md，不写入 PR 分支 Actions 证据，也不宣称已完成多配方 Hook 生成/执行编排。
- 未决事项：提交推送后的三平台 CI、自动 Review 与合并后 main 证据仍由维护者继续核验。

### 2026-11-28 #132 评审补收口：配方来源摘要边界

- 检查范围：P4；人工核对新一轮评审指出的 `managed-blocks.md` 配方来源摘要描述与 `setup_helper.mjs` 读回/计划实际字段，确认本轮仍未修改 `docs/DECISIONS.md`。
- 依据版本：开工 `e7915e5`（已推送的第一轮收口提交）；收尾为本轮工作区；声明文件 `docs/agents/doc-pairs.md`，检查器 `node scripts/check_doc_pairs.mjs`。
- 处理结果：已同步，将文档改为明确当前只支持并比较多配方 `id` 与 `version`，不宣称未实现的 `presets[].src` 或顶层 `presetSrc`；随包清单已重生成。
- 未覆盖范围：本轮不实现全文件来源摘要的读回、计划比较或新字段；其余评审意见、固定层和其他仓库不在本补收口范围。
- 未决事项：若未来需要来源摘要校验，须另行设计 Hook 出处格式、事实 schema 与兼容迁移，并补对应回归测试。


### 2026-11-28 #132 第二轮评审修复最终收口

- 检查范围：P1、P2、P3、P4、P5、P8、P9、P10、P11；人工核对本轮 6 个评审修复文件与 cbcc765 后 PR #132 的三项 P2 意见（回答配方排序、任意 URI scheme、配方卡哈希边界），并确认未修改 `docs/DECISIONS.md`。
- 依据版本：开工 `cbcc76576f38b4839dd55823e2e8000263dc8555`；收尾为本轮工作区；声明文件 `docs/agents/doc-pairs.md`，检查器 `node scripts/check_doc_pairs.mjs`。
- 处理结果：九条声明均未发现差异；`skills/lazypack-setup/MANIFEST.json` 已按修改后的 4 个随包文件重生成，评审意见对应的测试与实现已对齐。
- 未覆盖范围：本轮不修改固定层、不做其他仓库或生产环境操作；CI、自动评审和合并需在提交推送后由维护者继续核验。
- 未决事项：提交推送后的 5 项测试 CI 与自动评审结果尚待完成；若出现新的 P1/P2 意见，需另行处理。


### 2026-11-27 #115 混合语言多配方 Hook 读回与夹具

- 检查范围：P4、P5；人工核对 #112 六项约束、旧单配方兼容边界及 `unit-contracts.md` 证据规则，未修改固定层。
- 依据版本：开工 `f4f1e92`，收尾本轮工作区；声明 `docs/agents/doc-pairs.md`，命令 `node scripts/check_doc_pairs.mjs`。
- 处理结果：P4 未发现差异（追加条目的相对链接可解析，检查行无 `declaration=`）；P5 未发现差异（入口文件未改，检查行无 `declaration=`）。功能方面已同步 Hook 多配方出处读回、既有命令独立出处行、全量校验与多配方槽出处，并新增 TS+Python 混合夹具和回归断言。
- 未覆盖范围：多配方 Hook 的生成/执行编排和双配方命令去重仍需继续接入 setup 装配路径；main 分支 Actions 证据不得在 PR 中提前填入。
- 未决事项：`input.presets` 的生成端字段互斥与数量校验需在装配实现完成后补充端到端验证。

### 2026-11-27 #115 过时文档确定性失效信号夹具

- 检查范围：P4、P5；人工核对 #115/#87 的夹具边界，未修改固定层 `docs/DECISIONS.md`。
- 依据版本：开工 `9746a99`，收尾本轮工作区；声明 `docs/agents/doc-pairs.md`，命令 `node scripts/check_doc_pairs.mjs`。
- 处理结果：P4 未发现差异（追加条目的相对链接可解析，检查行无 `declaration=`）；P5 未发现差异（入口文件未改，检查行无 `declaration=`）。功能方面已同步文档扫描器的扫描目录、检查信号和确定性失效发现记录；`node scripts/test_doc_scanner.mjs` 通过。
- 未覆盖范围：未做文档语义过时判断；混合语言多配方 Hook 与双门禁净室证据仍待本轮其他实现完成。
- 未决事项：`invalidPaths`/`coverage` 输出字段是否纳入长期公共契约，需维护者在 PR 评审中确认。


### 2026-11-17 #130 Hook 静态验收进入三系统 CI，末尾 CR 用例按平台断言

- 检查范围：P1、P4（本轮改了 `tests.yml`、`test_verify_hook_install.mjs`、登记册与日志；任务点名不动固定层，P1 只核验未受影响）；另跑其余全部编号确认未受影响。人工核对：CR 用例按 Git 实际读回值分支，读回带 CR 时断言 fail-closed，读回被归一化时断言静态验收通过，没有把失败改写成通过；`tests.yml` 只在既有三系统作业加关键字与说明，未动其他作业。
- 依据版本：开工 `b3ce72a`（main），收尾本轮工作区；声明 `docs/agents/doc-pairs.md`，命令 `node scripts/check_doc_pairs.mjs`。
- 处理结果：P1–P5、P8–P11 均未发现差异（9/9 PASS，退出码 0，各行均无 `declaration=`；P4 输出 register=127 log=124 failures=0）；`node scripts/test_verify_hook_install.mjs` 为 33/33 PASS，`node scripts/run_tests.mjs --fast` 为 17 passed, 0 failed, 2 skipped。PR #131 的 Windows 作业首跑暴露版本差异：runner 的 Git 2.56.0 保留末尾 CR，本机 2.45.2 吞掉；用例据实改为跟随读回值，不把版本差异写死成平台差异。第二次运行（`fea26ee`）五个作业全绿，Windows 作业里该用例 33/33，并实际执行了 CR 的 fail-closed 断言。
- 未覆盖范围：本机 Git 2.45 只能走归一化分支，fail-closed 分支由 CI Windows（2.56）与 POSIX 覆盖。未改固定层、其他 CI 作业与 skill 包，故未重生成 `MANIFEST.json`。
- 未决事项：本机 PATH 缺 npm 时 `test_aggregate_gates` 报 `npm: command not found`；补 PATH 后 14/14 通过、全量复跑通过，属本机环境问题。

### 2026-11-17 #128 既有 Hook 出处读回迁入管线：readback 与 plan --readback

- 检查范围：P1、P3、P4、P9、P10（本轮改了 `SKILL.md` 第 2 步第 4、7 项、`setup-pipeline.md`、`setup_helper.mjs`、`managed_blocks.mjs`、`test_setup_helper.mjs` 与登记册；P1 的固定层未改，只核验未受影响）；另跑其余全部编号确认未受影响。人工核对：`SKILL.md` 第 7 项只留调用入口与解释，读回口径仍在 `managed-blocks.md` §5.6；`drift`/`broken` 不出槽事实、不出 `preset`；`valid` 与 `no-provenance` 的槽事实逐字取自 Hook 字节。
- 依据版本：开工 `1fe7fc5`（main），收尾本轮工作区；声明 `docs/agents/doc-pairs.md`，命令 `node scripts/check_doc_pairs.mjs`。
- 处理结果：P1–P5、P8–P11 均未发现差异（9/9 PASS，退出码 0，各行均无 `declaration=`；P4 输出 register=127 log=124 failures=0）；`node scripts/run_tests.mjs --fast` 为 16 passed, 1 failed, 2 skipped（唯一失败是本机既有的 `test_verify_hook_install` Windows CR 用例，与 #128 无关），`node scripts/test_setup_helper.mjs` 为 57 passed, 1 skipped, 0 failed（新增 29 个读回与合并用例）。`SKILL.md` 第 7 项读回段由 1826 字节缩到 618 字节（UTF-8，含段末换行；不含换行为 1825 → 617），`MANIFEST.json` 已重生成。
- 未覆盖范围：只迁入第 2 步第 7 项；`render`、`execute`、`verify` 与 `gen`/`input` 重算未迁入，不宣称「重跑零提问」已端到端交付，本票只断言读回值不变。读回只认 `.githooks/pre-commit`，`.husky/` 等其它 Hook 路径未覆盖；测试夹具在系统临时目录生成，不联网。
- 未决事项：可由维护者推翻的裁定有：新增 `unmanaged`；`valid` / `no-provenance` 才产出恢复值而 `drift` / `broken` 零恢复值（按 §5.6 而非票面字面）；`current_fp` 按 §2 写入算法而非票面 §3.2；只有 `wired` 槽命令算既有命令；`pnpm run test` 与 `pnpm test` 视为同一调用。

### 2026-11-12 #114 既有门禁命令探测迁入管线：scan、plan 与逐字保留断言

- 检查范围：P4、P5（本轮改了登记册、`SKILL.md` 第 2 步第 4 项和资源清单、`tests.yml`、净室说明文档）；另跑了其余全部编号确认未受影响，固定层、`verification.md`、声明文件和检查器没有改。人工核对：`SKILL.md` 该项改后只剩入口与解释，口径仍在 `verification.md` §3.3；新文档与 #113 结论的字段逐项对过；登记册新增三行说明均不超过 80 个汉字。
- 依据版本：开工 `cfef2ce`，收尾本轮工作区；声明 `docs/agents/doc-pairs.md`，命令 `node scripts/check_doc_pairs.mjs`。
- 处理结果：P1–P5、P8–P11 均未发现差异（9/9 PASS，退出码 0，各行均无 `declaration=`；P4 输出 register=127 log=124 failures=0，P5 输出 agents=7 readme=12 failures=0），`node scripts/run_tests.mjs --fast` 为 17 passed, 0 failed, 2 skipped。新增管线入口脚本、格式说明、夹具与测试，登记册第 3 节加三行并缩短 `tests.yml` 一行，`tests.yml` 的三系统作业加跑新测试，净室说明文档第 2 步一行补了指向，已同步清单与矩阵。PR #127 评审后：事实改为覆盖根 `package.json` 的全部脚本；同槽冲突一律停下，不再让判断压过名字；`--cwd` 必填，事实文件自身被改坏改为退出 1；补了输出路径、读文件错误和判断与回答校验，文档同步重写。第二轮评审后：原型上的名字（如 `toString`）不再让 `plan` 崩溃；不合规判断只把它列出的槽标 PAUSE；不能安全拼进命令行的脚本名不认领槽；写文件失败改为干净报错；有同名脚本、但判断没列这个槽时，槽上标 `judged-not-covered`，不再写成没有既有命令。管线测试共 29 个用例（最初 17 个），`--fast` 的 17 passed, 0 failed, 2 skipped 是测试文件数；P4 register=127。
- 未覆盖范围：工具只探测根目录 `package.json` 的 `scripts`；`pyproject.toml`、`Makefile`、子目录工作区里的既有命令，以及 `render`、`execute`、验证结果文件都尚未迁入，没有可核对的实证。新测试在 Windows 与 macOS 上只由 PR 分支的 Actions 跑过（提交 `a70fe11`，[运行 43313172453](https://github.com/jaredshuai/lazypack-discipline/actions/runs/43313172453)，三个系统都通过），合并后的提交以 `main` 上的运行为准。
- 未决事项：本轮自行裁定的几点可由维护者推翻：脚本名到槽的对应只认 `format`、`lint`、`type`、`typecheck`、`type-check`、`test`；同槽被两条命令认领时停下而不择一；多出 `unassigned` 与槽上的 `reason` 两个字段；管线文件的摘要取全长而 `managed-blocks.md` §3.2 给块头用前 16 位；没有既有命令的槽 `outcomes` 留空，管线外查到的既有命令只用于这类槽。票面写「夹具在 #109 的测试里通过」，实际放在独立的 `test_setup_helper.mjs`、与净室测试同一个三系统作业里跑。

### 2026-11-11 #111 单元契约与验证矩阵：五份契约、校验器和生成的矩阵

- 检查范围：P4、P5（本轮改了登记册、README 和 `SKILL.md` 的说明文字，没有改声明、固定层和 `templates/`），另跑了其余全部编号确认未受影响。人工核对：七条证据的出处逐条打开过，[agents/unit-contracts.md](agents/unit-contracts.md) 引用的卡片条件与校验器行为对照源文件核过。
- 依据版本：开工 `54ec0e1`，收尾本轮工作区；声明 `docs/agents/doc-pairs.md`，命令 `node scripts/check_doc_pairs.mjs`。
- 处理结果：P1–P5、P8–P11 均未发现差异（9/9 PASS，退出码 0，各行均无 `declaration=`；P4 输出 register=123 log=124 failures=0，P5 输出 agents=7 readme=12 failures=0），`node scripts/run_tests.mjs --fast` 为 16 passed, 0 failed, 2 skipped。新增五份契约、校验与生成脚本、生成的矩阵、测试和说明文档，包检查加第六项 `units`，README 两处手写的验证状态改为指向矩阵，登记册第 1 节加一行、第 3 节加五行。
- 未覆盖范围：校验器不运行契约里的验证命令，不联网核对出处，也不核对 `applies_when` 与卡片正文是否一致。两个门禁配方没有合格记录，矩阵里三列都是「未验证」；本轮没有新增任何验收。
- 未决事项：本轮代为裁定的三点可由维护者推翻：证据加必填字段 `platform`（矩阵按操作系统分列）、证据须实跑过该单元且有公开出处（Actions 运行只收默认分支上的）、`lazypack-core` 的版本取固定层版本。文档迁移引擎的「AGY / Windows 限定沙箱验证」没有公开出处，README 保留原话并注明不在矩阵内；`tests.yml` 仍未设为必需检查。

### 2026-11-10 #109 净室安装测试：只拷出 skill 目录装配两份全新夹具

- 检查范围：P4（本轮改了登记册）；另跑了其余全部编号确认未受影响。本轮没有改 `skills/lazypack-setup/` 下任何文件，也没有改声明和固定层。人工核对：新测试 4 个用例本机通过；真改源模板去掉 shebang（不重生成清单、重生成清单各一次）时两个正向用例都失败，之后已还原；用 `core.autocrlf=true` 的克隆模拟 Windows 检出，4 个用例通过。PR #125 评审后修订了测试与说明文档：包检查失败即停止装配，反例拆成两段；出处行整行核对；覆盖表逐行核对第一列；重跑的不变断言加上 `.git/config` 的字节。修订后把出处行的一个槽位写错、给覆盖表加一行不合法编号各试一次，对应用例都失败，之后已还原。
- 依据版本：开工 `fea9974`，收尾本轮工作区；声明 `docs/agents/doc-pairs.md`，命令 `node scripts/check_doc_pairs.mjs`。
- 处理结果：P1–P5、P8–P11 均未发现差异（9/9 PASS，退出码 0，各行均无 `declaration=`），P4 输出 register=117 log=123 failures=0。新增 `scripts/test_clean_room_install.mjs`、夹具 `scripts/fixtures/clean-room/`、说明 [agents/clean-room-install.md](agents/clean-room-install.md)，`tests.yml` 新增三系统的 `clean-room` 作业；登记册第 3 节新增三行并更新 `tests.yml` 一行，README 的 `scripts/` 行补一句。`node scripts/run_tests.mjs --fast`：15 passed, 0 failed, 2 skipped。
- 未覆盖范围：测试不执行任何由 AI 完成的环节，不装依赖，不运行门禁命令和 Hook，不测迁移与存量仓；逐条见说明文档的步骤覆盖表。覆盖表里只有第一列的步骤编号由测试核对，「入口／胶水／预置／未覆盖」的归类是人工判断。重跑的不变断言不含 `.git` 里除 `config` 字节以外的内容，Windows 上不核对权限位。Windows 与 macOS 的实机结果以 PR 上 `clean-room` 作业的记录为准。
- 未决事项：说明文档「测试中的发现」六条（槽位状态无实证、三行指针文字包内无规定、想法池与纪要的可见性无判定规则、重跑只验证一条路径、临时目录须取真实路径、重跑时 `.git/config` 被重写）交 #113 处理，本轮没有改包内任何文字。`tests.yml` 仍未设为必需检查。

### 2026-11-10 #117 登记册瘦身：每轮记录移到本文件，第 3 节说明缩短

- 检查范围：P1–P5、P8–P11（本轮改了声明文件和检查脚本，按规程列入全部编号）。人工核对：登记册原第 4 节的全部条目和原第 3 节 92 行说明都逐字节出现在本文件，登记行的路径、类别、状态三列没有变。
- 依据版本：开工 `104c181`（当时在 #118 的分支上），#118 合入 main 后改以 main 的 `67f1bad` 为基，收尾本轮工作区；声明 `docs/agents/doc-pairs.md`，命令 `node scripts/check_doc_pairs.mjs`。
- 处理结果：P1–P5、P8–P11 均未发现差异（9/9 PASS，退出码 0，各行均无 `declaration=`）。P4 先改声明、再改脚本，覆盖范围扩大到本文件，输出 register=114 log=122 failures=0；新增 `scripts/test_check_doc_pairs.mjs`（5 个用例）断言这项改动。
- 未覆盖范围：第 3 节的短说明是人工缩写，没有机器核对它与被登记文件是否一致。新测试只断言 P4 一行：夹具里其余编号必然失败，「全部通过时退出码 0」没有覆盖。
- 未决事项：「提示词瘦、工具肥」的状态不一致仍待维护者核对，见下一条记录。登记册 DECISIONS 行原说明写的 0.4.0 已过期，短说明改为不写版本号。

### 2026-11-10 #118 为 docs/reviews 建讨论留档索引

- 检查范围：P4（本轮改了登记册）；另跑了其余全部编号确认未受影响。人工核对：索引 21 个链接全部可解析且目标不是占位桩；六个讨论目录全部有行；每行的版本取自目录内的裁决或计票文件，其中三行 DECISIONS.md 版本历史未列，一行两处矛盾写「待核对」；`docs/reviews/` 下已有文件未移动、未删除、未改写。
- 依据版本：开工 `9758632`，收尾本轮工作区；声明 `docs/agents/doc-pairs.md`，命令 `node scripts/check_doc_pairs.mjs`。
- 处理结果：新增 `docs/reviews/README.md`，登记册第 3 节新增一行指向它。按 #116 裁定不归档：固定层 §9.5 要求原文留在 `docs/reviews/`。PR #123 评审后补修：首段改为陈述 §9.5 的要求并写明索引不保证留档完整；日期列注明取自目录名；「提示词瘦、工具肥」的版本和两行查不到的关联 issue 不再给确定值；版本历史未列的三行在格里注明，表下补记一个登记册仍登记着、但工作区与 Git 树里都已不存在的 harvest 讨论目录。
- 检查结果（`node scripts/check_doc_pairs.mjs`，9/9 PASS，退出码 0，各行均无 `declaration=`）：P4 未发现差异（links=132 failures=0）；P1、P2、P3、P5、P8、P9、P10、P11 未发现差异。
- 未覆盖范围：索引的链接没有机器检查（P4 只覆盖登记册）；今后新增讨论目录时要人工加行。
- 未决事项：「提示词瘦、工具肥」的状态表述不一致，待维护者核对。DECISIONS.md 版本历史记 0.5.0（§6.6）已通过并裁定，该目录 README 末节记已收束，但 README 文首状态行仍是第一轮，本册该目录行仍写「讨论未收束」且称各席位产物为占位桩。本轮没有改动其中任何一处。「Commit 脚注词表语义」的目录名和 DECISIONS.md 版本历史 0.6.0 条都写 2026-01-07，该目录的提交都在 2026-10-07，同样待维护者核对。

### 2026-11-10 #108 后续补修：包检查增加 eol 项并堵住源路径写法缺口

- 检查范围：P1–P5、P8–P11（改了 SKILL、登记册行与检查脚本，按规程列入全部编号）；人工核对 `.gitattributes` 的 `eol=lf` 规则与包内实际命中文件一致，核对现有两份配方对新规则不误报。
- 依据版本：开工 `13b5c66`，收尾本轮工作区；声明 `docs/agents/doc-pairs.md`，命令 `node scripts/check_doc_pairs.mjs` 与 `node skills/lazypack-setup/scripts/package_manifest.mjs check`。
- 处理结果：`package_manifest.mjs` 新增第五项 `eol`：所有 `.sh` 与 `assets/mutation/config/` 下文件含 CR 字节即失败，其余文本文件的 CRLF 容忍不变。`sources` 改为除表格与「源模板位置」列表外，还检查配方正文（围栏之外）所有以行内代码写出的 `assets/` 路径是否存在，不再依赖表头写法；未采用「有 assets 引用但解析出 0 条源路径就报错」的规则，因为 `react-vite-app-shell.md` 以目录复制脚本装配、本就没有源模板表，该规则会误报。`skills/lazypack-setup/templates/` 未改，`gen` 不变。重新生成 `MANIFEST.json`，`SKILL.md` 第 1 步与本登记册相应行同步，测试共新增 13 个用例（登记册该行现为 34 个用例）。PR #122 评审后补修：`proseLines()` 的围栏识别容许任意前导空白与 `>` 引用标记（列表缩进、引用块里的围栏不再被当正文，影响 links 与 sources 两项）；正文 `assets/` 路径扫描先去掉转义反引号，并同时接受 `assets/` 与 `./assets/` 前缀。再一轮评审后补修：`checkSources` 的源模板表格与「源模板位置」列表解析也只看围栏之外的行（围栏打断表格，不结束外层列表，报错行号不变），围栏内的示例源表不再被当成源路径声明。第三轮评审后补修：`proseLines()` 返回值带 `unclosedFence`（开栏行号，闭合则为 null），`checkLinks` 对每份包内 Markdown 把未闭合围栏报成 `FAIL [links] <路径>:<开栏行号> 代码围栏未闭合，其后内容未被检查`（按 CommonMark 其后全是代码，但会让后文的断链与源路径被静默放行，故按失败处理；sources 不重复报）；同时把「源模板位置」列表中夹围栏的用例改为用不以 `assets/` 开头的缺失路径，使它只靠列表解析才能抓到，临时让围栏行结束列表时该用例确实失败。
- 检查结果（`node scripts/check_doc_pairs.mjs`，补修后实际运行，9/9 PASS，退出码 0，各行均无 `declaration=`，按 §3 逐项判定）：P1 未发现差异（sha256 `123389203c1c…`）；P2 未发现差异（blob `6f537b1ef390…`）；P3 未发现差异（version=0.7.0）；P4 未发现差异（links=131 failures=0）；P5 未发现差异（agents=7 readme=10 failures=0）；P8 未发现差异（commands=generate,verify）；P9 未发现差异（checks=5）；P10 未发现差异（checks=5）；P11 未发现差异（sha256 `cfd2f1d227626200…`）。包检查 `package_manifest.mjs check` 通过（五项均无差异）。
- Win11 复验（`core.autocrlf` 开启的克隆）发现 `CRLF checkout of text files still matches the manifest` 与 `generate output is stable` 两个测试用例在 CRLF 检出下失败：前者造 CRLF 的写法在已是 CRLF 的文件上产生 `\r\r\n`，后者按字节比较 CRLF 的已提交清单与 LF 的 generate 输出。已修测试（造 CRLF 一律用 `/\r?\n/`，比较前只规范化已提交清单）；检查器本身在两种检出下都通过。
- 未覆盖范围：Win11（Git for Windows 2.55、Node 24，`core.autocrlf` 开与关各一份克隆）在 `2233895`（含未闭合围栏报错）上复验通过，其后只改了本条记录；配方若把源路径写成不以 `assets/` 开头的形式不会被检查；`eol` 只管 CR 字节，不检查其他换行异常。
- 未决事项：无新增。

### 2026-11-10 #108 skill 自包含：资源入包、分发清单与包检查

- 检查范围：P1–P5、P8–P11（本轮改了 SKILL、配方卡与登记册，按规程列入全部编号）；人工核对搬迁文件里指向本仓源位置与指向目标仓落点的两类路径，只改前者；核对 `references/managed-blocks.md` §4 的 `gen` 计算范围。
- 依据版本：开工 `911b37e321882af7260956a7d3c65f9c9bd0df35`，收尾本轮工作区；声明 `docs/agents/doc-pairs.md`，命令 `node scripts/check_doc_pairs.mjs` 与 `node skills/lazypack-setup/scripts/package_manifest.mjs check`。
- 处理结果：用 `git mv` 把变异测试的 4 个工具脚本、runner、两份 workflow、三份 cron/systemd 模板搬到 `skills/lazypack-setup/assets/mutation/`，把 App Shell 1 起始副本搬到 `skills/lazypack-setup/assets/react-vite-app-shell-1/`，根目录 `templates/` 删除。落点用 `assets/` 而不是 #107 裁定的 `templates/`：`gen` 按 `templates/` 下全部文件计算，放进去会让所有已装仓库触发一次 `[UPGRADE]`，本轮 `skills/lazypack-setup/templates/` 与开工时逐字节相同。新增 `package_manifest.mjs`、`MANIFEST.json` 与 `scripts/test_skill_package.mjs`；SKILL 第 1 步开头要求装配前跑包检查、失败即停止。修正 SKILL 两处 `presets/mutation-testing.md` 链接（#102）。配方 §4 依赖的 `@version 1.0.0` 标记此前不存在，本轮补进 4 个脚本文件头（只加注释）。配方与参考文档里指向本仓 `docs/formats/`、`docs/quality-gates/`、`scripts/calculate_crap.mjs`、`docs/VISION.md` 的写法改为写明「lazypack-discipline 仓」。按 PR #121 的自动评审补修：包检查改按真实路径判断入口与包根（经符号链接调用时原先会不检查直接以 0 退出），配方源路径与链接不得经 `..` 或符号链接跳出包，畸形清单报 FAIL 而不崩溃，围栏按字符与长度配对，引用式链接与 `assets/` 下 Markdown 纳入检查，去掉无调用方的 `--root`；根 `.gitattributes` 的 LF 规则改到 `assets/mutation/` 新路径。测试、运营手册、夹具说明与本册登记行同步新路径。起始副本 `SHA256SUMS` 搬迁前后均 19/19；文档关系检查 9/9 PASS；包检查在本仓与单独拷出的 skill 目录均通过；`run_tests.mjs --fast` 13 通过、2 跳过（包检查测试 21 个用例）。`.vscode/tasks.json` 是复制到目标仓的任务模板，其中 `scripts/…` 是目标仓落点，按原样保留。
- 未覆盖范围：两个集成测试（`test_nightly_loop`、`test_workflow_templates`）本机未跑，交给 PR 上的 tests.yml。搬迁后的 skill 未在真实宿主上重跑 `/lazypack-setup`。4 个工具脚本头注与 `docs/formats/` 正文里「后续施工范围」等过时状态句未改。`docs/research/` 与 §4 历史记录里的旧路径按原样保留。
- 未决事项：#107 与 #110 的示例路径需按 `assets/` 更正（已在票下说明）；App Shell 1 起始副本使 skill 多出约 6.5k 行 lockfile，体积问题另议。

### 2026-11-10 #105 在 PR 上运行本仓测试

- 检查范围：P1–P5、P8–P11；人工核对各测试文件头与登记册测试行中「未接 hook/CI」的说法，以及检查器本身（`check_doc_pairs.mjs`、`check_commit_msg.mjs`、`changelog.mjs` 等）「未接 CI」的说法是否仍然成立。
- 依据版本：开工 `323fd1a4d6f98d16ab1613a51748d010205e08cb`，收尾本轮工作区；声明 `docs/agents/doc-pairs.md`，命令 `node scripts/check_doc_pairs.mjs`。
- 处理结果：新增 `.github/workflows/tests.yml` 与 `scripts/run_tests.mjs` 并登记。`test_nightly_loop.mjs` 与 `test_workflow_templates.mjs` 在 Linux 上失败的原因是环境假设：Python 命令写死为 `python`，bash 只认 Git for Windows 路径，夹具依赖未预装；已改为依次尝试 `LAZYPACK_PYTHON`、`python`、`python3`，非 Windows 平台使用 PATH 中的 bash，被测脚本行为未改。7 个测试文件头与 14 个登记册测试行的「未接 hook/CI」已同步为经 `tests.yml` 运行。检查器本身仍未接 CI，相关说法保留。文档关系检查未发现差异（9/9 PASS，退出码 0）。
- 未覆盖范围：本机（Linux，Node 26）跑通 `run_tests.mjs --fast`（12 通过、2 跳过）与 `test_workflow_templates.mjs --lang py`（17/17）；两个集成测试的 TS 路径以 CI 运行结果为准。未加 Windows、macOS runner（随 #109）。
- 未决事项：`tests.yml` 暂不设为必需检查，失败只报告不阻断合并；在 `main` 上稳定通过后再设为必需检查。

### 2026-11-10 #106 固定层版本号检查补漏

- 检查范围：P1–P5、P8–P11（本轮改了声明文件与检查器，按规程列入全部编号）；人工全仓搜索「固定层 / fixed layer / DECISIONS.md」附近的 SemVer，区分当前版本声明与历史记录、格式示例、测试夹具。
- 依据版本：开工 `323fd1a4d6f98d16ab1613a51748d010205e08cb`，收尾本轮工作区；声明 `docs/agents/doc-pairs.md`，命令 `node scripts/check_doc_pairs.mjs`。
- 处理结果：`SKILL.md` 参考文献一节原写「固定层 0.6.0 派生快照」，与 frontmatter 的 0.7.0 不符，已同步为不写版本号、指向 frontmatter。P3 目标范围扩大到 README 目录表的「当前版本 x.y.z」和 5 个 Markdown 模板说明行的「固定层 DECISIONS.md@x.y.z」，并修正检查器失败摘要对模板 `src` 戳只打印 `undefined` 的问题；先改声明，再改实现。文档关系检查未发现差异（9/9 PASS，退出码 0）。在仓库副本中逐一篡改 README 两处、模板说明行、模板与 hook 的 `src` 戳、SKILL frontmatter，以及删除一条说明行版本，P3 均为 FAIL 并指出所在文件。
- 未覆盖范围：`references/managed-blocks.md` 的 `DECISIONS.md@0.2.0` / `@0.3.0` 是格式示例，`scripts/test_managed_blocks.mjs` 的 `@0.7.0` 是测试夹具，`docs/proposals/issue-71-acceptance-oracle.md` 的 0.7.0 是历史先例，均不属当前版本声明，不纳入 P3；`docs/reviews/`、`CHANGELOG.md` 与 `DECISIONS.md` 版本历史同理。固定层版本号本身未改。
- 未决事项：无。

### 2026-11-10 #103 合并前修正（App Shell 1 配方 v1.0.1）

- 检查范围：P1–P5、P8–P11（即本次声明的全部九条）；人工核对起始副本路径在 skill 内的解析、复制脚本的失败分支、lockfile 副作用描述、剩余依赖公告与各处验证记录是否把 Linux 复验写成了 Windows 复验。
- 依据版本：开工 `a2ac545bbc599f871d3733e3dcce50ffccdd49a1`（PR #103 head），收尾本轮工作区；声明 `docs/agents/doc-pairs.md`，命令 `node scripts/check_doc_pairs.mjs`。
- 处理结果：已同步配方卡、SKILL 3.C 与第 4 步、起始副本 README / NOTICE / `SHA256SUMS` 与本册两行登记；文档关系检查未发现差异（9/9 PASS，退出码 0）。固定层正文、快照与既有 preset 未改。随后按 Multica JAR-90 的 Windows 11 复验结果同步配方 §11.2、起始副本 README 与本册两行登记。
- 未覆盖范围：Linux / Node 24.22.2 与 Windows 11 / PowerShell 5.1 / Node 24.21.0（Multica JAR-90）复验了 `npm ci`、`npm run verify` 与 §5.1、§5.2 两个脚本；v1.0.1 未重跑浏览器搜索/筛选交互，Windows 上 Edge 的窄屏视口模拟未做（JAR-90 的 `--window-size` 截图受 Chromium 500 宽最小窗口影响，结论作废，改由 Linux Chrome 视口模拟复测无溢出）。起始副本仍在本仓根目录，只安装 skill 目录时缺失。
- 未决事项：起始副本归属待 #107 裁定、搬迁随 #108；shadcn CLI 传递依赖的剩余安全公告需破坏性升级，本轮只记录不修。

### 2026-10-29 #72 React Vite App Shell 1 标准装配

- 检查范围：P1–P5、P8–P11（即本次声明的全部九条）；人工核对配方入口、起始副本许可与哈希，以及测试是否覆盖真正执行的搜索/筛选函数。
- 依据版本：开工 `323fd1a4d6f98d16ab1613a51748d010205e08cb`，收尾本轮工作区；声明 `docs/agents/doc-pairs.md`，命令 `node scripts/check_doc_pairs.mjs`。
- 处理结果：已同步新增配方与起始副本、SKILL 最短入口与本册登记；文档关系检查未发现差异（9/9 PASS，退出码 0）。固定层正文、快照、既有 preset 与六个托管模板未改。
- 未覆盖范围：只在 Windows 11 Pro / Node 24.22.1 / npm 11.19.1 / Edge headless（CDP）视口模拟下复验；真实业务接线、Windows 桌面运行时、其他浏览器与真实移动设备未验证；未重跑多 AI 讨论。
- 未决事项：#72 保持 Open；`New task` / `Open task` 仍是无回调占位，真实路由、API 与桌面打包留项目层；配方升级须按注册表哈希重新 diff，不自动跟随上游。

### 2026-10-18 托管写入失败路径与权限收尾

- 检查范围：P1–P5、P8–P11；人工核对随包工具、托管块写入契约及失败时的原始字节保护。
- 依据版本：开工 `7b91ac45352549bfd694d605d6eeef5dd519958e`，收尾本轮工作区；声明 `docs/agents/doc-pairs.md`，命令 `node scripts/check_doc_pairs.mjs`。
- 处理结果：已同步临时文件失败清理、当前权限保留与留存正文围栏边界的实现及回归；文档关系检查未发现差异（9/9 PASS，退出码 0）。固定层、六个托管模板及留存权威正文未改。
- 未覆盖范围：本机权限逻辑通过受控模拟核对，POSIX 执行位实机检查未运行（Windows 环境）；本轮不重跑完整 GLM 交互，不把故障注入等同于真实宿主交互通过。
- 未决事项：无新固定层决策；基线更新在目标替换后失败时仍显式阻断，未增加跨文件事务或擅自回滚。

### 2026-10-18 托管产物确定性写入修复

- 检查范围：P1–P5、P8–P11；人工核对 setup、留存正文与托管块契约的调用关系，以及登记册专用写入边界。
- 依据版本：开工 `8b331381e289c307fb91abfe9598d0b75bc22977`，收尾本轮工作区；声明 `docs/agents/doc-pairs.md`，命令 `node scripts/check_doc_pairs.mjs`。
- 处理结果：已同步随包工具及流程指针；文档关系检查未发现差异（9/9 PASS，退出码 0）。固定层正文、快照及六个托管模板未改。
- 未覆盖范围：本轮修复源码与回归用例，不把工具级验证称为重新完成 Claude Code + GLM 的交互盲测；真实业务仓不参与写入或 Hook 触发。
- 未决事项：无新固定层决策；后续真实宿主交互覆盖仍按对应 issue 单独判断，不由本条登记替代。

2026-09-09：维护者指出，文档应该由纪律预先规定归属，不应由用户每次提醒。核对发现固定层已有一般分类，本仓缺少登记册与 AI 读取入口，产品愿景也未被归类。本轮补齐这些入口并记录愿景。文档同步、归档与 AI 协作的程序化自动执行仍是产品工作，不能由本次文档补齐推导为已经完成。

2026-09-10：文档归属跨项目纪律正式采纳通过，固定层升版至 0.3.0 并完成规则汇编与三轮讨论正式留档（`reviews/2026-09-10-document-homes-adoption/`）。八区文档路由、迁移器与自动化执行待后续实施票开展，不因固定层已采纳而推导为目标项目已自动升级。

2026-09-10 (S1)：完成文档归属首期（S1）“原位识别、保留原位与安全登记（preserve-existing）”静态编排与规范集成。新增 8 大知识区路由参考规范 [document-routing.md](../skills/lazypack-setup/references/document-routing.md)，更新 setup skill、模板与托管块规范；静态验证完成，真实沙箱端到端演练交接至 S2。

2026-09-10 (S1-FIX1)：完成 S1 产品契约定点修复：实现内存合并与统一写前单次原子写盘，消除自身写入并发误判；规范未选中不等于被取代及替代关系显式确认机制；修正模板 superseded 归档指令为原位保留与四步关卡；明确声明合法仓内原件优先于通用剪枝并细化四类登记对象契约；为 Section 3 引入维护责任/更新触发 5 列丰富可用表头；静态核验脚本全量通过，为独立 S2 沙箱验收提供完备规约。

2026-09-12 (首期验收与证据留档)：首期“原位保留、安全登记与零物理迁移（preserve-existing）”已在当前 AGY/Windows 限定沙箱验收完成，并获主持验收认可（详见主持验收记录 [host-acceptance.md](file:///C:/Users/jared/AppData/Local/Temp/lazypack-discipline-handoff/document-homes-phase1-closeout-20260912/host-acceptance.md) 与全局验收索引 [acceptance-index.md](file:///C:/Users/jared/AppData/Local/Temp/lazypack-discipline-handoff/document-homes-phase1-closeout-20260912/acceptance-index.md)）。系统临时交接目录中的代表性验收凭证留档如下（仅作为交接与核验凭据，不伪装成本仓产品源码；历史 reviews 保持留档原样，不认作实施基线）：
- 首期收尾总报告：[document-homes-phase1-closeout-20260912/result.md](file:///C:/Users/jared/AppData/Local/Temp/lazypack-discipline-handoff/document-homes-phase1-closeout-20260912/result.md)
- 十项沙箱边界单测与快照：[document-homes-final-boundary-evidence-20260911/result.md](file:///C:/Users/jared/AppData/Local/Temp/lazypack-discipline-handoff/document-homes-final-boundary-evidence-20260911/result.md)（清单时间戳失配根因与纠正确认详见 [manifest-discrepancy.md](file:///C:/Users/jared/AppData/Local/Temp/lazypack-discipline-handoff/document-homes-phase1-closeout-20260912/manifest-discrepancy.md) 及 host-acceptance 说明）
- raw_qa 三边界真实 Agent 落地（R1 隔离区 / R2 私有仓 / R3 未绑定）：[document-homes-rawqa-real-agent-20260911/result.md](file:///C:/Users/jared/AppData/Local/Temp/lazypack-discipline-handoff/document-homes-rawqa-real-agent-20260911/result.md)（含真实写入 `docs/internal/qa-records.md` 与策略说明）
- 既有手工想法保护（ideas-pool 零写入拦截）：[document-homes-S2E-confirmation-checkpoint-20260910/checkpoint.md](file:///C:/Users/jared/AppData/Local/Temp/lazypack-discipline-handoff/document-homes-S2E-confirmation-checkpoint-20260910/checkpoint.md)
- 会议纪要追加写入（minutes-only）：[document-homes-minutes-real-agent-20260911/result.md](file:///C:/Users/jared/AppData/Local/Temp/lazypack-discipline-handoff/document-homes-minutes-real-agent-20260911/result.md)
- 混合种子创建（hybrid 模板初始化）：[document-homes-hybrid-real-agent-20260911/result.md](file:///C:/Users/jared/AppData/Local/Temp/lazypack-discipline-handoff/document-homes-hybrid-real-agent-20260911/result.md)

2026-09-13 (Phase 2 首个文档迁移试点完成)：经用户单次整体确认，完成首个非工单文档 `docs/handoff-verification.md` → `docs/agents/handoff-verification.md` 试点迁移，同步完成出站链接（指向 `../DECISIONS.md`）与全仓入站引用（`AGENTS.md`、`README.md`、`docs/ARTIFACTS.md`）更新；原文件核验后清理；全套快照与操作日志留存于系统临时交接目录（`document-migration-handoff-implement-20260912/`）。通用物理迁移器与链接重写尚未实现为通用自动化能力，本次为受控手工实施试点。

边界重申：本次验收确证的是文档归属识别与原位登记、基本确认/拒绝与保护、受管区和 Section 3 隔离、限定格式兼容、留存代表模式及 rawqa 三边界；证据严格限于对应 fixture 及当前宿主（AGY / Windows），不代表生产发布、全局安装、跨宿主适配或真实大型旧仓接入完成。本地 Helper 与规约已合入本仓工作区；外部目标仓通用自动化物理迁移与链接重写、跨宿主与大型旧仓接入仍未交付。沙箱验证不等于生产通用能力。

2026-09-20（发布基线收口）：工作区仍有未跟踪目录 `docs/reviews/2026-09-07-lazypack-harvest/`。目录内仅有主持 README 与三份第一轮提示词，`participants/` 为空，讨论未闭环。按固定层 §4.3 不把它视为现行 harvest 规格或 0.3.0 依据；本基线三个提交不收录、不删除。现行 harvest 入口仍是已跟踪的 `skills/lazypack-harvest/SKILL.md`。

2026-09-21（发布基线加固）：干净 Git 树物化后不能依赖上述未跟踪目录。Section 3 将该路径改为非链接叙事，避免 `git archive` 扫描把工作区副本误当成仓内入口。工作区仍保留该目录，仍不入库。本地受控迁移引擎已实现，Windows/AGY 沙箱已验证；外部目标仓生产迁移、跨宿主、大型旧仓、全局安装与发布仍为 UNPROVEN。

2026-09-21（#3）：`templates/RELEASE.md` 的 `release-discipline` 托管块改为只含固定发版纪律；「项目打包与发布」播种在 end 标记之后。setup 重跑按既有 §5.3 不覆盖块外。固定层条文未改。验收限于本机 Windows 契约沙箱（按 managed-blocks 算法模拟首次编译 / NO-OP / 晋升保护 / UPGRADE），不是完整 `/lazypack-setup` 访谈，也不代表跨宿主生产验证。

2026-09-21（#4）：块外种子增补「本机试打、发版与版本标签」：本机试打不等于发版、不发版不打版本标签、标签由谁打、与 CI 的先后。固定层 §5.7 条文未改。验收限于本机 Windows 契约沙箱；#3 与 #4 之间已编译仓的块外旧种子按不覆盖原则保留、不会自动补上试打指引。不代表完整 setup 访谈或跨宿主生产验证。

2026-09-21（#12）：新增本仓项目层对子清单 [agents/doc-pairs.md](agents/doc-pairs.md) 与只读检查脚本 [../scripts/check_doc_pairs.mjs](../scripts/check_doc_pairs.mjs)（P1–P5、P8）。固定层条文未改。检查器可手动运行，未接线到 pre-commit / CI，不宣称门禁已生效。验收限于本机 Windows 工作区：首次全过、负例检出后恢复、运行前后 git status 一致。

2026-09-22（#11）：`handoff_manifest.js` 的 generate 增加可选 `--include-git-blob`。blob id 只来自本机 `git hash-object`，不传 `-w`，不在 Node 里模拟。verify 在 raw 哈希不同但 LF 规范化哈希相同时记为换行规范化可解释差异，退出码仍非零。固定层未改。§3 原先没有该脚本登记行，本轮补上，并更新交接指引那一行的边界。验收在本机 Windows、临时仓 `core.autocrlf=true`：CRLF 与 LF 的 raw 哈希不同而 `git_blob_id` 相同；LF、MIXED、带 BOM 的 `line_endings` 分别为 LF、MIXED、LF；字节一致为通过，仅换行差异为可解释分类，改内容为 `SHA256_RAW_MISMATCH`，篡改 blob 字段可检出；非工作树与 PATH 中无 git 时字段缺席并写明降级原因。`git count-objects` 在调用前后都是 0 objects。#15 旧清单在本段写入前用新脚本 verify 通过。`check_doc_pairs` 在本段登记后仍为 6/6 PASS。未接 hook/CI。

2026-09-22（#15）：新增本仓提交说明格式只读检查器 [agents/commit-msg-check.md](agents/commit-msg-check.md) 与 [../scripts/check_commit_msg.mjs](../scripts/check_commit_msg.mjs)。type 词表在运行时从固定层 §5.1 抽出，脚本内不另写清单。固定层条文未改。未接线 hook/CI，不宣称门禁已生效。验收限于本机 Windows：含 scope、含 `!`、无 scope 三种标题为 format-pass（退出码 0）；`fix bug` 与 `wip: temp` 为 format-fail（退出码 1，输出写明命中规则）；消息文件缺失为 not-run（退出码 2）；临时副本上词表数量不符、以及副本中条文文件缺失，均为 exec-failed（退出码 3）。四态字面量与退出码两两可区分。检查器运行前后 git status 一致，本仓 `docs/DECISIONS.md` 未被改写。同轮 `node scripts/check_doc_pairs.mjs` 为 6/6 PASS。脚注与正文是否非空只作信息行，不计入失败。格式通过不等于语义已验证。

2026-09-22（#13）：harvest 的三份 references 与两份 helper 注释改为指向 `skills/lazypack-harvest/SKILL.md` 的现存步骤（生命周期对应「执行步骤与操作规范」步骤 1–6；脱敏对应步骤 3；批次汇总对应步骤 6，逐候选状态在步骤 4–5 赋值）。本仓没有冻结规格文件，也没有新建该文件。`document-routing.md` §2.2、setup `SKILL.md` 第 2 步与 `doc_scanner.mjs` 使用同一显式集合：排除目录为原集合加上 `.DS_Store`；敏感文件为 `.env`、`.env.*`、`credentials.json`、`client_secret.json`、`*.pem`、`*.key`、`id_rsa`、`id_ed25519`、`.ssh/`。`.envrc` 不在集合内，本轮未加入。`doc_scanner.mjs` 在抽链前剥离围栏与行内反引号，并忽略带 scheme 的 URL（含 `file:`）与纯锚点；标题抽取仍读原始正文。本仓只读 scan：123 个文件，死链 17→0，新增 0。消除的 17 条都是误报（9 条 `docs/ARTIFACTS.md` 的 `file://`，5 条 `document-routing.md` 行内示例，1 条 `doc-pairs.md` 行内示例，`managed-blocks.md` 与 setup `SKILL.md` 各 1 条目标仓指针文案）。临时 fixture 仍检出真死链 `./does-not-exist.md`；围栏内 `[a](b)`、行内 `` `[a](b)` `` 与 `file://` 不产生链接记录；围栏内标题仍被抽出。`.DS_Store` 目录被排除，`docs/credentials-architecture.md` 仍解析出到 `./ok.md` 的链接。`doc_plan.mjs` 未改行为：它只按迁移源路径查 `inboundReferences`，上述伪链接与 `file://` 修复后不再进入该图；`rewriteMarkdownContent` 在文件因其他真实引用被选中时，仍会改写其中的 `file:`、围栏链接和行内代码链接。固定层未改。`scripts/handoff_manifest.js` 与 `docs/agents/handoff-verification.md` 未改。未接 hook/CI。验收限于本机 Windows。

2026-09-22（#17 F1/F2）：`check_doc_pairs.mjs` 的 P8 改为动态抽取交接指引 §2 全部 `### 2.x` 子命令，与 `runCli` 双向比对，不再写死 generate/verify。P4/P5 抽链按 CommonMark 识别反引号与波浪号围栏，开闭须同一字符。固定层未改。未接 hook/CI。验收限于本机 Windows：基线 6/6 PASS；沙箱插入 `### 2.3 audit` 后 P8 为 FAIL（不再假 PASS）；`docs/ARTIFACTS.md` 末尾 `~~~` 围栏内的不存在链接不再令 P4 失败。

2026-09-22（#17 F3）：`handoff_manifest.js` 的 LF 规范化哈希保留开头 UTF-8 BOM（`TextDecoder` `ignoreBOM: true`）。verify 把「其余字节相同、只多或只少开头 BOM」记为 `UTF8_BOM_ONLY_DIFFERENCE`，不再记成换行可解释。退出码仍为 1。换行可解释、字节一致通过、改内容为 `SHA256_RAW_MISMATCH` 保持不变。BOM 与换行同时变化时两种单独理由都不使用。固定层未改。未接 hook/CI。回归：`node scripts/handoff_bom_classify_repro.js`。验收限于本机 Windows。

2026-09-22（#17 F4）：`templates/RELEASE.md` §2 导语改为与 setup `SKILL.md` 的播种条件一致：`[NEW]` 且块外无正文时播种；`[UPGRADE]` 且 end 标记之后无正文时允许一次性追加同一薄草稿；块外已有内容时不得覆盖、重排或再播种；`[NO-OP]` 不写盘。固定层未改。已编译仓的块外旧种子仍按不覆盖原则保留，不会因这次模板改字而重写。验收限于本机 Windows 的条文对照，不是完整 `/lazypack-setup` 访谈。

2026-09-22（#18）：`docs/VISION.md` 写入已确认的用户收益：任务交给 AI 之后，用户不必再替它整理提交；接续者应能从 Git 历史读懂改了什么、为什么改、影响哪里，以及哪些事项尚未完成。句子不指定工具。本仓 `scripts/check_commit_msg.mjs` 的行为未改，本仓仍未接 hook/CI。隔离验证限于本机 Git for Windows 2.54.0 与 Node v24.19.0 的临时仓：默认 `.git/hooks` 里预置 post-commit 探针，另有一个退出码 0 的 pre-commit；`commit-msg` 调用检查器的字节副本；全程未设置 `core.hooksPath`。`wip: temp` 的真实 `git commit` 被阻断（检查器 `format-fail`，退出码 1）。合法候选在 pre-commit 通过且格式通过后提交成功，探针记下新提交，`NOTES.md` 仍为未暂存修改。临时移走隔离仓 `docs/DECISIONS.md` 时检查器为 `exec-failed`（其 JSON 退出码 3），`git commit` 退出码 1，HEAD 不变。把钩子改去调用不存在的 node 时，没有检查器状态行，归类 `not-run`，提交未发生。暂存范围加入 `NOTES.md` 后，上一次 `format-pass` 作废并重新检查。格式通过但说明只谈 README 拼写的候选由审查记为语义不符，没有提交。规则来源是本仓 `docs/DECISIONS.md` 的 §5.1 行按字节复制到隔离仓同路径，type 仍由检查器运行时抽出，没有第二份手写词表。固定层与 `templates/RELEASE.md` 第 12 行未改。不表示其他宿主或其他提交入口已被阻断。

2026-09-22（#20）：`docs/VISION.md` 写入 #9 裁定确认的文档防腐目标与取舍，并在本节登记行写明这不是日常自动维护已交付。文档关系声明仍只在 `docs/agents/doc-pairs.md`：P1–P5、P8 改为来源、目标范围、检查方式、处理权限；`scripts/check_doc_pairs.mjs` 先核对 `## 声明` 的编号与四要素是否在场，再执行原来的内容检查。旧的 X/Y/判定 标记不再算声明。开工与收尾流程写在 `docs/agents/freshness-check.md`，`AGENTS.md` 增加指针。固定层、`templates/` 与 harvest skill 未改。未接 hook/CI，未建通用语义定位器。

本轮防腐检查记录：

- 检查范围：机器检查 P1、P2、P3、P4、P5、P8。人工阅读了愿景是否只写目标、流程文档是否把「流程已写」当成「自动维护已交付」、既有登记段是否被改写。
- 依据版本：开工提交 `ab1ca80`。声明正文为 `docs/agents/doc-pairs.md`。命令为仓库根 `node scripts/check_doc_pairs.mjs`。本段写入前工作区已含上述文档与检查器改动。
- 处理结果：P1–P5、P8 为未发现差异（写入前 6/6 PASS，退出码 0；P1 sha256 仍为 `e75802d27e4516f0492ab8bc910bfb68960fcffe2506c58a14cb6faf5a9054a7`，P4 links=40 failures=0，P5 agents=6 readme=8）。检查器运行前后 `git status` 一致。愿景句子与本册登记行为已同步。固定层正文与 setup 快照为未发现差异（P1，且上述路径的 `git diff` 为空）。
- 未覆盖：任意代码 diff 到文档段落的语义定位器未建设，也未运行。hook/CI 未接线，未运行。外部目标仓试用未授权。愿景措辞与登记册之间没有机器声明，本轮只人工阅读。未跟踪目录 `docs/reviews/2026-09-07-lazypack-harvest/` 未纳入。#14 隔离原型本轮未复跑。
- 未决：phase-2b 须维护者另行授权目标仓。确定性检查接入门禁须另开实施票。

开工时 `freshness-check.md` 还不存在。当时的识别依据是 #20 与 #9 裁定已经列出的任务、实际 diff、登记册和已有规则。本段按刚写入的流程记录五项。下一位 Agent 从 `AGENTS.md` 进入该流程。

负例在系统临时目录改写声明后写回，写回后检查器为 6/6 PASS、退出码 0：去掉 P1 的处理权限时该条 FAIL 且 `check=PASS`（`declaration=missing:处理权限`），退出码 1；增加 P9 时为 `declaration=no-implementation`，退出码 1；把 `## 声明` 改成 `## 清单` 时 0/6 FAIL，摘要为 `error=未找到标题`，内容对照没有执行，记为失败而不是缺基线或未运行；把来源改回 `X` 时 P1 为 `missing:来源`，退出码 1。这些负例都不是未发现差异。本段不新增 Markdown 链接；写入后复跑仍为 6/6 PASS，P4 links=40，退出码 0。验收限于本机 Windows。

2026-09-22（#22）：维护者已批准的 §5.7 发版与标签语义改定落盘，固定层升至 0.4.0。`docs/DECISIONS.md` 替换 §5.7 并加附注行，§4 发版规则行补上平台段定义，未定项新增两条仍标为待复审。setup 快照按字节复制。`templates/RELEASE.md` 块外薄草稿按发布意图改写，并增加「发版完成认定」槽位；块内固定段正文只改版本戳与来源内容标识。`SKILL.md` 的 `[NEW]` 播种句与参考文献里的快照版本号同步为 0.4.0。`[UPGRADE]` 与 `[NO-OP]` 未改。登记册把 `reviews/2026-09-22-release-tag-semantics/` 转为 current，并写明本仓自生效提交起打 `v0.4.0`，0.3.0 不追溯补标。未接 hook/CI。验收限于本机 Windows 的 `check_doc_pairs` 与随后的版本标签。

本轮防腐检查记录：

- 检查范围：机器检查 P1、P2、P3、P4、P5、P8。人工阅读了 §5.7 是否按裁定稿落盘、历史验收段有没有被改写、两条未定项有没有写成已决定、登记行有没有把施工写成已交付。
- 依据版本：开工提交 `193d398`。声明正文为 `docs/agents/doc-pairs.md`。命令为仓库根 `node scripts/check_doc_pairs.mjs`。本段写入前工作区已含上述条文、快照、模板与登记行改动，检查器为 6/6 PASS、退出码 0（P1 sha256 `ca41a963da97487dee4f95660777b1fc48126405502ed768f205debe2a2a12fd`，P2 blob `b0bfa054107a9a4c18d8e64a500b4db9bae059bb`，P3 version `0.4.0`，P4 links=41 failures=0，P5 agents=6 readme=8）。收尾提交号随 `v0.4.0` 标签所指提交，本段写不进尚未产生的提交号。
- 处理结果：P1、P2、P3 为已同步（本票授权改固定层、复制快照、升版本戳，并把五份模板的来源内容标识改到新 blob；收尾检查为 PASS，同一行没有 `declaration=`）。P4、P5、P8 为未发现差异。检查器运行前后 `git status` 一致。本段不新增 Markdown 链接。
- 未覆盖：任意代码 diff 到文档段落的语义定位器未建设，也未运行。hook/CI 未接线，未运行。外部目标仓试用未授权。未跟踪目录 `docs/reviews/2026-09-07-lazypack-harvest/` 未纳入、未删除。`references/managed-blocks.md` 未改（:64 笔误属 #21；:34 的 `DECISIONS.md@0.3.0` 仍是格式示例）。#19、#5、#6、#7、#10 未做。块内固定段除版本戳与来源内容标识外未改写。
- 未决：§5.4 两职张力，以及本仓钉版消费是否构成 §5.7 发布意图，仍写在固定层未定项，材料不足，不在本轮判决。phase-2b 与确定性检查接入门禁仍须另票授权。

2026-09-22（#24）：`docs/VISION.md`「先完善纪律自动化，再扩展模板组合」一节在接续者主题段落后写入 #5 裁定确认的方向。承诺范围是：用户在 AI 持续开发后仍能看懂项目结构、关键流程和变化依据；下一位 Agent 能依靠同一份项目知识接续工作。图是表达方式，不是交付数量指标。试点验证尚未开展。该段只记收益和边界。“Architecture as AI” 只作为探索背景，不是能力承诺。本节登记行只在来源描述补上 #5 裁定（2026-09-22 增补），类别与状态未改。固定层、模板、skill 未改。未跟踪目录 `docs/reviews/2026-09-07-lazypack-harvest/` 未纳入、未删除。未对任何目标仓开工。未接 hook/CI。

本轮防腐检查记录：

- 检查范围：机器检查 P1、P2、P3、P4、P5、P8。人工阅读了新段落是否只写用户收益与边界、试点有没有被写成已交付、既有验收段有没有被改写、登记行除来源描述外有没有被改。
- 依据版本：开工提交 `7a043b0`。收尾核对在包含本段的工作区；提交号与本段同一提交，写入时还没有。声明正文为 `docs/agents/doc-pairs.md`。命令为仓库根 `node scripts/check_doc_pairs.mjs`。本段写入前检查器为 6/6 PASS、退出码 0（P1 sha256 `ca41a963da97487dee4f95660777b1fc48126405502ed768f205debe2a2a12fd`，P2 blob `b0bfa054107a9a4c18d8e64a500b4db9bae059bb`，P3 version `0.4.0`，P4 links=41 failures=0，P5 agents=6 readme=8，P8 commands=generate,verify）。检查器运行前后 `git status` 一致。
- 处理结果：P1、P2、P3、P5、P8 为未发现差异。P4 为未发现差异（登记行来源描述有增补，检查方式只验证相对链接可解析；本段不新增 Markdown 链接，写入前与写入后均为 links=41 failures=0，写入后仍为 6/6 PASS、退出码 0）。固定层正文与 setup 快照为未发现差异（P1，且任务未授权改这两份文件）。
- 未覆盖：任意代码 diff 到文档段落的语义定位器未建设，也未运行。hook/CI 未接线，未运行。愿景措辞与登记册之间没有机器声明，本轮只人工阅读。未跟踪目录 `docs/reviews/2026-09-07-lazypack-harvest/` 未纳入。外部目标仓试用未授权，未开工。
- 未决：试点仓与最小实施规格仍是提案，维护者选定并授权前不对任何目标仓施工，本票不收尾。确定性检查接入门禁须另开实施票。

2026-09-22（#25 Phase C）：riviv 冷启动接续验证按开工提示词执行完毕。前置检查通过：riviv master 快进到 `ca1fd27`（PR #112 已含），`docs/overview.md` 播放列表段为十个扩展名，基线成立。五组问题（组成、流程、最近一次变化、未决项、入口质量）全部从 riviv 仓库入口（AGENTS.md 起步）作答并逐条给出处。发现 3 处 riviv 入口质量问题（overview 对照提交行过时、AGENTS.md 所述 CONTEXT.md 不在其仓库根、README Usage 段 CF_DIB 句与 #66 条目矛盾），只如实写入结果，未修 riviv 任何文件——修目标仓文档不属本轮授权。对 riviv 只读：未改、未提交、未推送、未跑构建与测试。结果文件在系统临时目录 `lazypack-discipline-handoff/issue25-phaseC-20260922/result.md`（含阅读路径、工具异常记录与自评）。结果文件为报告本体，按交接指引不参与清单；本轮无仓库内载荷，未生成同源清单。本仓本轮除本登记段外未改任何文件。

本轮防腐检查记录：

- 检查范围：机器检查 P1、P2、P3、P4、P5、P8。人工阅读了本段是否只写本轮做过的事、既有登记段是否被改写、结果文件在仓外是否被表述成仓内交付。
- 依据版本：开工与收尾同为提交 `1eeb0e8`（本仓本轮无新提交；收尾核对在工作区，除本段与既有未跟踪目录外无改动）。声明正文为 `docs/agents/doc-pairs.md`。命令为仓库根 `node scripts/check_doc_pairs.mjs`。
- 处理结果：P1、P2、P3、P4、P5、P8 均为未发现差异（写入本段前 6/6 PASS、退出码 0：P1 sha256 `ca41a963da97487dee4f95660777b1fc48126405502ed768f205debe2a2a12fd`，P2 blob `b0bfa054107a9a4c18d8e64a500b4db9bae059bb`，P3 version `0.4.0`，P4 links=41 failures=0，P5 agents=6 readme=8，P8 commands=generate,verify；写入本段后复跑仍 6/6 PASS、退出码 0、links=41 failures=0）。检查器运行前后 `git status` 一致。本段不新增 Markdown 链接。
- 未覆盖：riviv 仓库与本轮 Temp 交付物不在本仓任何声明的来源或目标范围。「任意代码 diff 到文档段落」的语义定位器未建设、未运行。hook/CI 未接线、未运行。既有未跟踪目录 `docs/reviews/2026-09-07-lazypack-harvest/` 未纳入、未删除。
- 未决：#25 后续阶段与整票收尾由维护者裁定；本轮发现的 riviv 文档问题是否开票修复由维护者决定，本轮不代为开票或修改。

2026-09-23（#25 收口，指挥补记）：#25 三期验收全部通过，整票已关（验收对照见 #25 收尾评论；六条验收重点中「不改架构含义的重构不引起总览大改」未覆盖，如实标注）。上段两条「未决」的后续：Phase C 发现的 riviv 三处文档过时已开 riviv#113；Phase B 两项另开票建议已开 riviv#114（Everything 搜索前缀）、riviv#115（安装器关联 .apng 线格式评估）。本轮仅补记此段，不改其他任何文件。

2026-09-23（#26）：`docs/VISION.md` 写入 #6、#7、#10 三份 2026-09-22 裁定确认的方向。#10 与 #7 落在「用户专注于产品，lazypack 处理开发中的家务」一节已有两段之后；#6 落在「先完善纪律自动化，再扩展模板组合」一节、文档防腐取舍段之后。三段都只记用户收益和边界，并写明试点尚未开展。#6 不指定工具。#7 不承诺完整设计系统或所有项目统一审美。#10 不表示无感全自动已经交付。既有段落文字未改。本节登记行只在来源描述补上这三条裁定（2026-09-22 增补），类别与状态未改。固定层、模板、skill 未改。未跟踪目录 `docs/reviews/2026-09-07-lazypack-harvest/` 未纳入、未删除。开工时已在工作区的 #25 Phase C 登记段未改写，也不纳入本提交。未对任何目标仓开工。未接 hook/CI。

本轮防腐检查记录：

- 检查范围：机器检查 P1、P2、P3、P4、P5、P8。人工阅读了三段是否只写用户收益与边界、试点有没有被写成已交付、有没有写进工具选型、既有段落和既有验收段有没有被改写、登记行除来源描述外有没有被改、#25 未提交段有没有被改写。
- 依据版本：开工提交 `1eeb0e8`。收尾核对在包含本段的工作区；提交号与本段同一提交，写入时还没有。声明正文为 `docs/agents/doc-pairs.md`。命令为仓库根 `node scripts/check_doc_pairs.mjs`。本段写入前检查器为 6/6 PASS、退出码 0（P1 sha256 `ca41a963da97487dee4f95660777b1fc48126405502ed768f205debe2a2a12fd`，P2 blob `b0bfa054107a9a4c18d8e64a500b4db9bae059bb`，P3 version `0.4.0`，P4 links=41 failures=0，P5 agents=6 readme=8，P8 commands=generate,verify）。检查器运行前后 `git status` 一致。Node v24.19.0。
- 处理结果：P1、P2、P3、P5、P8 为未发现差异。P4 为未发现差异（登记行来源描述有增补，检查方式只验证相对链接可解析；本段不新增 Markdown 链接，写入前与写入后均为 links=41 failures=0，写入后仍为 6/6 PASS、退出码 0）。固定层正文与 setup 快照为未发现差异（P1，且任务未授权改这两份文件）。
- 未覆盖：任意代码 diff 到文档段落的语义定位器未建设，也未运行。hook/CI 未接线，未运行。愿景措辞与登记册之间没有机器声明，本轮只人工阅读。未跟踪目录 `docs/reviews/2026-09-07-lazypack-harvest/` 未纳入。外部目标仓试用未授权，未开工。OCR 未安装、未运行。技能自动接续与 #19 未实施。
- 未决：#6、#7 的试点仓与 #10 的 #19 开工授权仍由维护者选定。选定并授权前不对任何目标仓施工，本票不收尾。确定性检查接入门禁须另开实施票。

2026-09-23（#6 收口，指挥补记）：#6 关票条件「试点选定与施工票验收」已成就——维护者选定试点仓 yifangbao（2026-09-23 路由回执），施工票 #27 的 Phase A 只读基线与 Phase B 完整闭环均验收通过并关票（验收对照见 #27 两条验收评论）；改动提交并推送 yifangbao dev（`102fd5d`），任务票 yifangbao#3 已关。盲审单次样本自行检出 tenders 未挂门、已挂门三组零误报；按裁定该样本不计检出率或误报率，不外推通用安全能力。`docs/VISION.md` 的 #6 方向句把「试点尚未开展」更新为首个试点验收事实，仍写明不指定工具、不表示安全审查能力已交付。本节 VISION 登记行的 #6 来源描述同步更新，类别与状态未改。固定层、模板、skill 未改。未跟踪目录 `docs/reviews/2026-09-07-lazypack-harvest/` 未纳入、未删除。#7 试点（yanxue #28）与 #10 的 #19 开工授权不在本票范围，#26 保持 open 继续跟进。评审意见第六节的凭据泄露发现按裁定另票处理（yifangbao#4，私有仓）。

本轮防腐检查记录：

- 检查范围：机器检查 P1、P2、P3、P4、P5、P8。人工阅读了 #6 关票条件是否两条都成就、VISION #6 句是否仍只记用户收益与边界且不外推、既有登记段与验收段有没有被改写、登记行除 #6 来源描述外有没有被改。
- 依据版本：开工提交 `db941d3`。收尾核对在包含本段的工作区；提交号与本段同一提交，写入时还没有。声明正文为 `docs/agents/doc-pairs.md`。命令为仓库根 `node scripts/check_doc_pairs.mjs`。本段写入前检查器为 6/6 PASS、退出码 0（P1 sha256 `ca41a963da97487dee4f95660777b1fc48126405502ed768f205debe2a2a12fd`，P2 blob `b0bfa054107a9a4c18d8e64a500b4db9bae059bb`，P3 version `0.4.0`，P4 links=41 failures=0，P5 agents=6 readme=8，P8 commands=generate,verify）。
- 处理结果：P1、P2、P3、P5、P8 为未发现差异。P4 为未发现差异（本段不新增 Markdown 链接，写入后仍为 6/6 PASS、退出码 0）。固定层正文与 setup 快照为未发现差异（P1，且本轮未授权改这两份文件）。检查器运行前后 `git status` 一致（除本轮两处文档改动与既有未跟踪目录外无其他变化）。
- 未覆盖：yifangbao 仓内产物不在本仓任何声明的来源或目标范围。语义定位器未建设、未运行。hook/CI 未接线、未运行。未跟踪目录 `docs/reviews/2026-09-07-lazypack-harvest/` 未纳入。#6 关票不代表 OCR 成为默认实现，也不代表安全审查能力已在其他仓交付。
- 未决：#7 试点（yanxue #28）与 #10 的 #19 开工授权待推进，由 #26 跟进。yifangbao#4 凭据作废第一步须维护者本人操作。GBK 控制台编码下 yifangbao 两条 import-linter 红线测试误炸为既有环境脆弱点，是否开票修由维护者决定。

2026-09-23（#19）：给 `scripts/check_commit_msg.mjs` 增加可选 `--rules <path>`。不传该参数时仍从脚本所在仓读 `docs/DECISIONS.md`，运行时抽出 §5.1 type，脚本内没有第二份词表。四态与退出码仍是 `format-pass` 0、`format-fail` 1、`not-run` 2、`exec-failed` 3。传入 `--rules` 时用同一抽法读指定文件；文件缺失、不是合法 UTF-8 或抽不出词表为 `exec-failed`。未给出消息文件，或消息文件不存在、不是普通文件时仍是 `not-run`，此时不读规则文件。`docs/agents/commit-msg-check.md` 写明用法与上述边界。固定层、setup 快照、模板、skill 未改。未接 hook/CI，不是门禁，格式通过不等于语义已验证。不表示通用规则引擎或跨仓装配已交付。本段是施工记录，不是验收结论。

本轮防腐检查记录：

- 检查范围：机器检查 P1、P2、P3、P4、P5、P8。人工阅读了 `--rules` 有没有被写成通用规则引擎、hook/CI 或跨仓装配已交付，历史验收段有没有被改写，登记行有没有把格式检查写成门禁，以及有没有新的纪律决策。
- 依据版本：开工提交 `6ec1badd2db2110d3c7ce8abe4abfe55c682c72f`。收尾核对在包含本段的工作区；本轮不提交，所以还没有收尾提交号。声明正文为 `docs/agents/doc-pairs.md`。命令为仓库根 `node scripts/check_doc_pairs.mjs`。Node v24.19.0。本段写入前检查器为 6/6 PASS、退出码 0（P1 sha256 `ca41a963da97487dee4f95660777b1fc48126405502ed768f205debe2a2a12fd`，P2 blob `b0bfa054107a9a4c18d8e64a500b4db9bae059bb`，P3 version `0.4.0`，P4 links=41 failures=0，P5 agents=6 readme=8 failures=0，P8 commands=generate,verify）。当时 `git status` 只有 `docs/agents/commit-msg-check.md`、`scripts/check_commit_msg.mjs` 与既有未跟踪目录。写入本段后复跑仍为 6/6 PASS、退出码 0，P4 links=41 failures=0。
- 处理结果：P1、P2、P3、P4、P5、P8 为未发现差异。P4 登记行只改了既有两行的边界说明，本段不新增 Markdown 链接。固定层正文与 setup 快照为未发现差异（P1，且本轮未授权改这两份文件）。检查器运行前后没有额外改动。
- 未覆盖：任意代码 diff 到文档段落的语义定位器未建设，也未运行。hook/CI 未接线，未运行。未跟踪目录 `docs/reviews/2026-09-07-lazypack-harvest/` 未纳入、未删除。#15 指挥沙箱的 21 项与 #18 隔离仓真实 `git commit` 未整包复跑。外部目标仓未装配。跨会话恢复未测。
- 未决：提交与推送不在本轮授权。`docs/VISION.md` 的 #10 句仍写试点尚未开展；改那一句不在本轮三份文件的授权里，本轮证据也不能写成自动接续已经交付。#10 不因这次施工自动收尾。

2026-09-23（#19 验收收口，指挥补记）：#19 施工已验收通过并提交（`c276e5e`，含 `scripts/check_commit_msg.mjs`、`docs/agents/commit-msg-check.md` 与本册施工段的最初版本）。指挥验收要点：亲手复跑十组缝用例（缺省四态与退出码不变、`--rules` 自定义词表翻转判定、缺失/无词表/缺路径/重复均为 exec-failed、缺省路径跟脚本所在仓）；`check_doc_pairs` 6/6 PASS；同源清单带 `--table` 复验 `table_verified: true`（不带该参数时 `table_verified` 恒 false，是调用口径不是内容不符）。#10 验证层：三次主动接续与三次自然的修正-复验循环在案，隔离负例均已标明，执行方在提交权限处准确停下。`docs/VISION.md` 的 #10 句与本节登记行同步更新为首个验证验收事实（宿主 Cursor 3.21.18 / Windows，单宿主单任务单技能基线，不外推），仍写明不表示无感全自动已交付。固定层、模板、skill 未改。未跟踪目录 `docs/reviews/2026-09-07-lazypack-harvest/` 未纳入、未删除。

本轮防腐检查记录：

- 检查范围：机器检查 P1、P2、P3、P4、P5、P8。人工阅读了 VISION #10 句是否仍只记收益与边界且不外推、施工方的登记段有没有被改写、登记行除 #10 来源描述外有没有被改。
- 依据版本：开工提交 `c276e5e`（即 #19 施工提交）。收尾核对在包含本段的工作区；提交号与本段同一提交，写入时还没有。声明正文为 `docs/agents/doc-pairs.md`。命令为仓库根 `node scripts/check_doc_pairs.mjs`。本段写入前检查器为 6/6 PASS、退出码 0（P1 sha256 `ca41a963da97487dee4f95660777b1fc48126405502ed768f205debe2a2a12fd`，P2 blob `b0bfa054107a9a4c18d8e64a500b4db9bae059bb`，P3 version `0.4.0`，P4 links=41 failures=0，P5 agents=6 readme=8，P8 commands=generate,verify）。
- 处理结果：P1、P2、P3、P4、P5、P8 为未发现差异。本段不新增 Markdown 链接，写入后复跑仍为 6/6 PASS、退出码 0。固定层正文与 setup 快照为未发现差异（P1，本轮未授权改这两份文件）。检查器运行前后 `git status` 一致。
- 未覆盖：语义定位器未建设、未运行。hook/CI 未接线、未运行。未跟踪目录未纳入。#19 验收只覆盖 Cursor 3.21.18 / Windows 这一宿主与当轮技能基线，不覆盖 Factory Droid、其他宿主或跨会话恢复。
- 未决：#10 保持 open，后续范围（是否换宿主复验、是否扩大验证任务）由维护者裁定。#7 试点 #28 在别的会话进行。yifangbao#4 凭据作废第一步仍须维护者本人操作。

2026-09-23（#8 收口与 #9 核验，指挥补记）：#8 关票条件核验成就——方向已登记 VISION（2026-09-22）、下一阶段施工票 #18 验收关票、其遗留建议 #19 今日验收关票（`--rules` 显式规则文件参数落实裁定第三节「目标仓装配不假定同名文件」）；裁定第四节的脚注词表议题今日立案 #29（§9 议题票，条文在讨论完成前保持原样）；第五节暂缓项维持暂缓。维护者指示收口，#8 已关。关票不表示提交纪律能力已在本仓或目标仓自动生效（检查器仍手动、未接 hook/CI）。**#9 核验结论：关票条件不成就**——其裁定要求 phase-2 含「一个经授权的小型真实项目试用」且阶段验收看真实使用效果；phase-2b 未授权、未做，#9 保持 open。本轮只补记本段，未改 VISION（#8/#9 的愿景句边界措辞仍准确），未改固定层与快照，未跟踪目录 `docs/reviews/2026-09-07-lazypack-harvest/` 未纳入、未删除。

本轮防腐检查记录：

- 检查范围：机器检查 P1、P2、P3、P4、P5、P8。人工阅读了 #8/#9 裁定原文与各自施工票验收记录、关票条件措辞、既有登记段有没有被改写。
- 依据版本：开工提交 `6e75d8f`。收尾核对在包含本段的工作区；提交号与本段同一提交，写入时还没有。声明正文为 `docs/agents/doc-pairs.md`。命令为仓库根 `node scripts/check_doc_pairs.mjs`。本段写入前检查器为 6/6 PASS、退出码 0（P1 sha256 `ca41a963da97487dee4f95660777b1fc48126405502ed768f205debe2a2a12fd`，P2 blob `b0bfa054107a9a4c18d8e64a500b4db9bae059bb`，P3 version `0.4.0`，P4 links=41 failures=0，P5 agents=6 readme=8，P8 commands=generate,verify）。
- 处理结果：P1、P2、P3、P4、P5、P8 为未发现差异。本段不新增 Markdown 链接，写入后复跑仍为 6/6 PASS、退出码 0。检查器运行前后 `git status` 一致。
- 未覆盖：#8/#9 的历史验收（#15/#16/#18/#20）本轮未复跑，引用其当时的验收结论。#29 的 §9 讨论未排期。语义定位器未建设。hook/CI 未接线。未跟踪目录未纳入。另一会话的 #28 线（yanxue）产物不在本段核验范围。
- 未决：#29 待维护者排期 §9 讨论。#9 phase-2b（小型真实项目试用）待维护者授权目标仓。#10 后续范围待裁定（见 #10 回执）。#7 试点 #28 在别的会话进行。yifangbao#4 凭据作废第一步仍须维护者本人操作。

2026-09-23（#21，指挥顺手清账）：`skills/lazypack-setup/references/managed-blocks.md:64` 的受管块名笔误修正，`release-standards` → `release-discipline`（与 `templates/RELEASE.md:1`、`:25` 的块标记一致）。票面确认纯文档笔误、不影响生成器与校验器行为；修正后全仓再无 `release-standards` 命中。同文件 `:34` 的 `DECISIONS.md@0.3.0` 是格式示例，按 #22 轮记录不属于本票，未改。固定层未改。未跟踪目录 `docs/reviews/2026-09-07-lazypack-harvest/` 未纳入、未删除。

本轮防腐检查记录：

- 检查范围：机器检查 P1、P2、P3、P4、P5、P8。人工核对改动只有票面点名的一行。
- 依据版本：开工提交 `49f9ff5`。声明正文为 `docs/agents/doc-pairs.md`。命令为仓库根 `node scripts/check_doc_pairs.mjs`。写入前 6/6 PASS、退出码 0（指标与上轮相同）。
- 处理结果：P1、P2、P3、P4、P5、P8 为未发现差异。本段不新增 Markdown 链接，写入后复跑仍为 6/6 PASS、退出码 0。检查器运行前后 `git status` 一致。
- 未覆盖：语义定位器未建设。hook/CI 未接线。未跟踪目录未纳入。
- 未决：#29 待排期 §9 讨论。#9 phase-2b 待授权。#10 后续范围待裁定。

2026-10-06（夜跑闭环 M1：统一变异体报告格式）：新增 `docs/formats/unified-mutation-report.md`（契约 v1.0）：顶层 tool/timestamp/mutants 结构、mutant 八字段约束与归一化规则（id、POSIX 路径、1-based 坐标、最小文本片段、确定性排序）、mutationType 闭合枚举 25 值（StrykerJS 19 mutator + Python 来源 5 类 + Unknown 兜底）、status 统一枚举 10 值与 Stryker/mutmut 归一化映射、draft-07 JSON Schema、TS/Py 完整示例、消费者约定与演进规则。解析器与消费脚本尚未实现，文档先于实现冻结契约；报告不含统计字段，分数类消费（killed/total）的衔接留给 baseline 工具施工票。README 与 AGENTS 指针未改（对外导航更新按夜跑闭环 M4 计划）。固定层未改。未跟踪目录 `docs/reviews/2026-09-07-lazypack-harvest/` 未纳入、未删除。

本轮防腐检查记录：

- 检查范围：机器检查 P1、P2、P3、P4、P5、P8，共跑三次（开工、插入 §3 登记行后、写入本段后）。人工阅读：新文档「状态与边界」一节不把解析器写成已交付；§3 登记行只指向本轮新建文档；§1 归属表与既有登记段未被改写。
- 依据版本：开工提交 `1a238c454362f242207bafdf0abf9c805e08ca65`。收尾核对在包含本段的工作区；提交号与本段同一提交，写入时还没有。声明正文为 `docs/agents/doc-pairs.md`。命令为仓库根 `node scripts/check_doc_pairs.mjs`。开工检查 6/6 PASS、退出码 0（P4 links=44 failures=0，P5 agents=6 readme=8，P8 commands=generate,verify）。
- 处理结果：P1、P2、P3、P4、P5、P8 为未发现差异。§3 登记行新增一条 Markdown 链接（目标为本轮新建的 `formats/unified-mutation-report.md`），本段不新增链接；插入登记行后复跑 6/6 PASS、退出码 0（P4 links=45 failures=0）。同源清单由 `scripts/handoff_manifest.js generate` 生成，长证据与清单在系统临时目录 `nightly-loop-m1-unified-format/`，登记册不手抄哈希。格式文档的机读校验（4 个 JSON 块解析、3 个示例过内嵌 schema、10 组负例被拒、相对链接可解析、§4 枚举表覆盖 schema 枚举）由临时脚本完成，未入库。
- 未覆盖：格式契约与其未来消费者脚本（解析器、baseline 工具、issue 创建）之间的语义一致性没有声明对子，脚本落地前无法机器核对；任意代码 diff 到文档段落的语义定位器未建设。hook/CI 未接线。
- 未决：统一报告只含存活变异体且无统计字段，与 baseline 分数计算所需 killed/total 的衔接待 baseline 工具施工票确认。夜跑验证契约 VAL-STRYKER-003 的字段名（mutator/replacement）与本文档字段名（mutationType/mutated）不一致，待主持者在解析器验证前对齐。

2026-10-06（夜跑闭环 M1：基线文件格式）：新增 `docs/formats/mutation-baseline.md`（契约 v1.0）：`.mutation-baseline.json` 的顶层 version/updated/baseline 结构与 baseline 的 score/killed/survived/total 字段约束；score 保留工具报告小数（最多 2 位、0–100、禁止取整，理由是整数门槛会放过小幅回归），并写明与 Stryker `thresholds.break` 整数下限的分工与 1e-9 浮点比较容差建议；文件位置为目标项目根、必须纳入版本库、不进工具状态目录；init/check/update 三场景的行为约定与退出码（0 成功 / 1 用户错误 / 2 门槛失败）、只涨不跌棘轮（update 拒绝下调、持平 no-op 不刷新 updated）、同源与 killed+survived≤total 跨字段规则、total≥1（空范围不得冻结基线）、draft-07 JSON Schema 与两个完整示例、消费者约定（门槛判定只看 score；更换工具或调整 mutate 范围须人工确认后重新 init，不走 update）。文档先于实现冻结契约，`scripts/mutation-baseline.mjs` 尚未实现，不表示门槛自动生效。分数数据源按架构既定决策读原始工具报告（统一报告 v1.0 无统计字段），衔接实现留给工具施工票。文档开头声明运营手册 §1.3 的内联基线示意（tool/date/mutationScore 字段名）不是本契约，以本文档为准；运营手册正文本轮未改。README 与 AGENTS 指针未改（对外导航更新按夜跑闭环 M4 计划）。固定层未改。未跟踪目录 `docs/reviews/2026-09-07-lazypack-harvest/` 未纳入、未删除。

本轮防腐检查记录：

- 检查范围：机器检查 P1、P2、P3、P4、P5、P8，共跑三次（开工、插入 §3 登记行后、写入本段后）。人工阅读：新文档「状态与边界」不把基线工具写成已交付、§5 命令示例注明以施工票为准；§3 登记行只指向本轮新建文档；§1 归属表、既有登记段与历史验收段未被改写；无新的纪律决策。
- 依据版本：开工提交 `6aaeae36a7d00fd9d6ab1feb618083a5ea64a332`。收尾核对在包含本段的工作区；提交号与本段同一提交，写入时还没有。声明正文为 `docs/agents/doc-pairs.md`。命令为仓库根 `node scripts/check_doc_pairs.mjs`。开工检查 6/6 PASS、退出码 0（P1 sha256 `619048d9602929e12d76fd10f561b897418b9881f7c13befb1121fcf5b5a9e26`，P2 blob `b0bfa054107a9a4c18d8e64a500b4db9bae059bb`，P3 version `0.4.0`，P4 links=45 failures=0，P5 agents=6 readme=8，P8 commands=generate,verify）。
- 处理结果：P1、P2、P3、P5、P8 为未发现差异。P4 为未发现差异（§3 登记行新增一条 Markdown 链接，目标为本轮新建的 `formats/mutation-baseline.md`，本段不新增链接；插入登记行后复跑 6/6 PASS、退出码 0，P4 links=46 failures=0）。检查器运行前后 `git status` 一致。同源清单由 `scripts/handoff_manifest.js generate` 生成，长证据与清单在系统临时目录 `nightly-loop-m1-baseline-format/`，登记册不手抄哈希。格式文档的机读校验（4 个 JSON 块解析、schema 形状断言、3 份示例过契约断言、11 组负例被拒、3 组边界值被接受、3 条相对链接可解析）由临时脚本完成，未入库。
- 未覆盖：格式契约与其未来消费者脚本（基线工具）之间的语义一致性没有声明对子，脚本落地前无法机器核对；任意代码 diff 到文档段落的语义定位器未建设，也未运行。hook/CI 未接线、未运行。外部目标仓试用未授权，未开工。
- 未决：`scripts/mutation-baseline.mjs` 的 init/check/update 实现与测试待工具施工票；分数数据源与统一报告无统计字段的衔接在该票落实。运营手册 §1.3 的内联基线示意字段名与本契约不同，是否为手册补一条指向本契约的说明属既有正文更新，交维护者裁定，本轮未改。夜跑验证契约 VAL-STRYKER-003 的字段名对齐事项延续上一轮记录，本轮不涉及解析器。

2026-10-06（夜跑闭环 M1：等价变异体豁免文件格式）：新增 `docs/formats/equivalent-mutants.md`（契约 v1.0）：`.equivalent-mutants.json` 的顶层 version/exemptions 结构与豁免条目八个必填字段（id/file/line/mutationType/reason/exemptedBy/exemptedAt/reviewRequired）；file+line+mutationType 三元组作为精确定位与豁免过滤的匹配键（不用工具 id 与 column 的理由、同三元组碰撞全部豁免且审查须覆盖全组、陈旧条目不报错由人工清理、重复三元组属冗余应合并）；reason 必填的可检验论证要求（恒等/支配、不变式、不可达三型，「现象→论证→失效条件」建议结构，四类反例不被接受）；reviewRequired 待复核语义（配置豁免/需第二人确认/外部条件未核实；不影响过滤行为）；配置级豁免登记（记触发变异体三元组，reason 注明「配置豁免」）；识别→审查→记录→提交→下一轮过滤→棘轮固化的工作流示例与 §8.3 过滤演示；draft-07 JSON Schema。文档开头声明运营手册 §2.4 的内联记录格式不是本契约，附字段映射（mutantId→id、operator→mutationType、reviewedBy→exemptedBy、date→exemptedAt）；运营手册正文本轮未改。与统一报告 §8 语义键表述的分歧在 §4.7 写明取舍与理由（豁免条目按架构不含 original，匹配键是三元组），统一报告文档的同步表述列为未决。README 与 AGENTS 指针未改（对外导航更新按夜跑闭环 M4 计划）。固定层未改。未跟踪目录 `docs/reviews/2026-09-07-lazypack-harvest/` 未纳入、未删除。

本轮防腐检查记录：

- 检查范围：机器检查 P1、P2、P3、P4、P5、P8，共跑三次（开工、插入 §3 登记行后、写入本段后）。人工阅读：新文档「状态与边界」不把豁免过滤写成已交付（明确 create-mutation-issues.mjs 尚未实现）；§6 工作流不把人工流程写成自动化；§3 登记行只指向本轮新建文档；§1 归属表、既有登记段与历史验收段未被改写；无新的纪律决策。
- 依据版本：开工提交 `655afb751c1071ad6b459461b8647e55ce366e53`。收尾核对在包含本段的工作区；提交号与本段同一提交，写入时还没有。声明正文为 `docs/agents/doc-pairs.md`。命令为仓库根 `node scripts/check_doc_pairs.mjs`。开工检查 6/6 PASS、退出码 0（P1 sha256 `619048d9602929e12d76fd10f561b897418b9881f7c13befb1121fcf5b5a9e26`，P2 blob `b0bfa054107a9a4c18d8e64a500b4db9bae059bb`，P3 version `0.4.0`，P4 links=46 failures=0，P5 agents=6 readme=8，P8 commands=generate,verify）。
- 处理结果：P1、P2、P3、P5、P8 为未发现差异。P4 为未发现差异（§3 登记行新增一条 Markdown 链接，目标为本轮新建的 `formats/equivalent-mutants.md`，本段不新增链接；插入登记行后复跑 6/6 PASS、退出码 0，P4 links=47 failures=0）。检查器运行前后 `git status` 一致（除本轮两处文档改动与既有未跟踪目录外无变化）。同源清单由 `scripts/handoff_manifest.js generate` 生成，长证据与清单在系统临时目录 `lazypack-discipline-handoff/nightly-loop-m1-exemption-format/`，登记册不手抄哈希。格式文档的机读校验（6 个 JSON 块解析、3 份完整示例与配置豁免条目过 draft-07 schema 断言、18 组负例被拒、mutationType 枚举与统一报告 schema 逐值比对为 25 值一致、28 条相对链接可解析、§8.3 过滤演示的三元组匹配逐步复算）由临时脚本完成，未入库。
- 未覆盖：格式契约与其未来消费者脚本（create-mutation-issues.mjs 的豁免过滤）之间的语义一致性没有声明对子，脚本落地前无法机器核对；任意代码 diff 到文档段落的语义定位器未建设，也未运行。hook/CI 未接线、未运行。外部目标仓试用未授权，未开工。
- 未决：统一报告 §8 把豁免匹配键写作 `file + line + mutationType + original`，与本契约三元组不一致（豁免条目按架构不含 original 字段），本契约 §4.7 已写明取舍与理由；统一报告文档该句的同步表述属既有正文更新，交维护者或统一报告文档维护轮裁定，本轮未改。`create-mutation-issues.mjs` 的 `--exemptions` 读取实现与测试待工具施工票；豁免文件缺失时「按无豁免处理还是报错」的最终口径由该票按验证契约确定。夜跑验证契约 VAL-STRYKER-003 的字段名对齐事项延续前两轮记录，本轮不涉及解析器。

2026-10-06（夜跑闭环 M1：补测 issue 模板）：新增 `docs/formats/mutation-issue-template.md`（契约 v1.0）：按统一报告 `file` 字段精确分组、每组双轨输出（人读 GitHub issue + 机读队列文件 `.mutation-queue/{file}.json`）；标题恒为 `[Mutation] {file} - N survivors`（N 为豁免过滤后存活数、创建时刻计数，survivors 恒复数不做单数化；`[Mutation] {file} - ` 前缀 + mutation 标签 + open 状态作为去重键，含前缀匹配而非全等匹配的理由与客户端精确过滤约定）；body 三小节固定（存活变异体清单逐字段呈现 mutant 对象 id/line/column/mutationType/status/original/mutated、机读数据相对链接、补测指引固定文案），占位符来源表与渲染规则（原样代入不截断、CommonMark 围栏加长规则、`gh issue create --body-file` 传入、issue body 不得链接本仓 docs）；队列文件字段 version/file/tool/timestamp/issueNumber（dry-run 省略）/mutants（统一报告 mutant 对象逐字段原样复制，写明选全量而非字段子集的理由）与 issue body 逐字段一致性要求；标签恒为 mutation+nightly（建议色与描述、创建前确保存在、不引入工具标签的理由），默认不指派 assignee 与可选 `--assignee` 规划接口（不做按文件路由）；去重跳过时队列文件照常重写、已关闭同名 issue 不阻塞新建、空输入零产物。文档先于实现冻结契约，`scripts/create-mutation-issues.mjs` 尚未实现，不表示 issue 自动创建已生效。与架构文档折叠队列文件名示意（`src-components-Button.tsx.json`）的分歧在 §4.1 写明取舍与理由（保留路径命名，避免碰撞、与施工票范围描述一致）。README 与 AGENTS 指针未改（对外导航更新按夜跑闭环 M4 计划）。固定层未改。未跟踪目录 `docs/reviews/2026-09-07-lazypack-harvest/` 未纳入、未删除。

本轮防腐检查记录：

- 检查范围：机器检查 P1、P2、P3、P4、P5、P8，共跑三次（开工、插入 §3 登记行后、写入本段后）。人工阅读：新文档「状态与边界」不把 issue 创建写成已交付（明确脚本待实现、开发期测试走 dry-run）；§6 assignee 默认策略与 `--assignee` 措辞不冒充已实现接口；§3 登记行只指向本轮新建文档；§1 归属表、既有登记段与历史验收段未被改写；无新的纪律决策。
- 依据版本：开工提交 `8dcebdd80023a3b152ea32e56711c78ebfb93ad1`。收尾核对在包含本段的工作区；提交号与本段同一提交，写入时还没有。声明正文为 `docs/agents/doc-pairs.md`。命令为仓库根 `node scripts/check_doc_pairs.mjs`。开工检查 6/6 PASS、退出码 0（P1 sha256 `619048d9602929e12d76fd10f561b897418b9881f7c13befb1121fcf5b5a9e26`，P2 blob `b0bfa054107a9a4c18d8e64a500b4db9bae059bb`，P3 version `0.4.0`，P4 links=47 failures=0，P5 agents=6 readme=8，P8 commands=generate,verify）。
- 处理结果：P1、P2、P3、P5、P8 为未发现差异。P4 为未发现差异（§3 登记行新增一条 Markdown 链接，目标为本轮新建的 `formats/mutation-issue-template.md`，本段不新增链接；插入登记行后复跑 6/6 PASS、退出码 0，P4 links=48 failures=0）。检查器运行前后 `git status` 一致（除本轮两处文档改动与既有未跟踪目录外无变化）。同源清单由 `scripts/handoff_manifest.js generate` 生成，长证据与清单在系统临时目录 `lazypack-discipline-handoff/nightly-loop-m1-issue-template/`，登记册不手抄哈希。格式文档的机读校验（围栏闭合、1 个 JSON 块解析与队列字段断言、队列 mutants 与统一报告 §7.1 示例逐字段比对一致、19 条正文相对链接可解析、标题模板/标签/队列路径/去重关键词在场、骨架三小节顺序）由临时脚本完成，未入库。
- 未覆盖：格式契约与其未来消费者脚本（create-mutation-issues.mjs）之间的语义一致性没有声明对子，脚本落地前无法机器核对；任意代码 diff 到文档段落的语义定位器未建设，也未运行。hook/CI 未接线、未运行。外部目标仓试用未授权，未开工。
- 未决：队列文件在夜跑中的落地方式（临时产物或随跑提交）与 body 预览文件路径由触发层施工票及 M4 操作指引确定；`--assignee` 最终 flag 形态、标签确保存在的 gh 调用细节与去重检索实现由 issue 创建脚本施工票确定。

2026-10-06（夜跑闭环 M1：基线管理工具）：新增 `scripts/mutation-baseline.mjs`（上一轮未决工具票落地）：init/check/update 三个子命令，读写 `.mutation-baseline.json`，实现基线文件契约 v1.0（顶层 version/updated/baseline 与 baseline 四统计值、total≥1 空范围拒绝、init 已有基线拒绝退出码 1、check 回归退出码 2 且 stdout 给分数差、update 棘轮只涨不跌且持平 no-op 不刷新 updated、1e-9 浮点比较容差、文件物理格式 2 空格缩进 LF 结尾换行无 BOM、退出码 0/1/2）。分数数据源按架构既定决策读原始工具报告（--input）：接受 Stryker JSON（变异体结果数组与 {schemaVersion, files} schema 报告）、mutmut 结果导出 JSON（类别数组）与最小统计对象 {score, killed, survived, total}（各语言通用）；--lang (ts|py) 缺省按报告形态自动检测；报告显式分数原样保留（不取整不截断，87.654321 实测往返一致），无显式分数时按检出口径计算 round2((killed+timeout)/total*100)（Timeout 计入检出，复算契约 §7 两示例 42.55/58.51 一致）。py 侧口径是 mutmut 结果导出 JSON，原始 .mutmut-cache（sqlite）的导出衔接由 mutmut 解析器施工票（M2）落实。配套 `scripts/test_mutation_baseline.mjs` 31 用例全过（node scripts/test_mutation_baseline.mjs 退出码 0），并人工核过 --help、init/check/update 主路径与缺文件/畸形 JSON/缺 --input 错误路径的退出码与 stderr。基线契约 §3 登记行「工具尚未实现」状态同步为已交付；契约正文「状态与边界」段未回填（属既有正文更新，交维护者裁定）。README 与 AGENTS 指针未改（对外导航更新按夜跑闭环 M4 计划）。固定层未改。未跟踪目录 `docs/reviews/2026-09-07-lazypack-harvest/` 未纳入、未删除。

本轮防腐检查记录：

- 检查范围：机器检查 P1、P2、P3、P4、P5、P8，共跑三次（本轮脚本落地后、插入 §3 登记行后、写入本段后；脚本先行不影响文档核对，未改任何声明来源文件）。人工阅读：§3 新增登记行只指向本轮新建脚本；基线契约登记行状态同步不冒充契约正文已改写；§1 归属表、既有登记段与历史验收段未被改写；无新的纪律决策。
- 依据版本：开工提交 `4cdef0d08ad9c905a265042d0a07d5bc3908ca9b`。收尾核对在包含本段的工作区；提交号与本段同一提交，写入时还没有。声明正文为 `docs/agents/doc-pairs.md`。命令为仓库根 `node scripts/check_doc_pairs.mjs`。脚本落地后（登记册未改时）检查 6/6 PASS、退出码 0（P4 links=48 failures=0）；插入登记行后复跑 6/6 PASS、退出码 0（P4 links=50 failures=0）。
- 处理结果：P1、P2、P3、P5、P8 为未发现差异。P4 为未发现差异（§3 登记行新增两条 Markdown 链接，目标为本轮新建的两个脚本；插入登记行后复跑 6/6 PASS、退出码 0，P4 links=50 failures=0；本段不新增链接）。检查器运行前后 `git status` 一致（除本轮脚本与登记册改动及既有未跟踪目录外无变化）。工具行为的机读校验由 `node scripts/test_mutation_baseline.mjs` 完成（31 用例、退出码 0），长输出不在登记册抄录。
- 未覆盖：基线工具与夜跑流水线、解析器输出夹具之间的集成语义没有声明对子，M2/M4 落地前无法机器核对；任意代码 diff 到文档段落的语义定位器未建设，也未运行。hook/CI 未接线、未运行。外部目标仓试用未授权，未开工。
- 未决：VAL-BASELINE-011 断言措辞要求基线文件含 score/timestamp/source 三字段，契约 schema（additionalProperties: false）无 source 字段（timestamp 对应 updated；来源信息在 init stdout 行呈现，不进文件），字面核对与契约核对可能分歧，交验证轮与维护者裁定。契约文档「状态与边界」仍写「工具属后续施工范围」，是否回填交维护者裁定，本轮未改。VAL-STRYKER-003 字段名对齐事项延续前几轮记录，本轮不涉及解析器。

2026-10-06（夜跑闭环 M2：Stryker 报告解析器）：新增 `scripts/parse-stryker-report.mjs` 与 `scripts/test_parse_stryker.mjs`（24 用例全过，node scripts/test_parse_stryker.mjs 退出码 0）：读取 StrykerJS v6/v7 schema 报告（{schemaVersion, files}，v7 的 testFiles 等额外小节忽略），提取 status=Survived 的变异体转换为统一报告——id 加 stryker- 前缀（原生 id 转字符串、禁空白）、坐标 0-based 换 1-based、original 从报告内 source 按 end 开区间切片（跨行以 \n 连接、空片段报错）、mutatorName 超出 §4 枚举归 Unknown、路径仅归一分隔符与 ./ 前缀且大小写逐字保留、mutants 按 file/line/column 升序；分数显式值（metrics.mutationScore、顶层 mutationScore/score）原样保留不取整，否则按检出口径 round2((killed+timeout)/total*100)（Timeout 计入检出，与 mutation-baseline.mjs 同口径），空范围记 100；未知状态按契约 §5.3 报错退出 1；--output 缺省输出纯 JSON 到 stdout，落盘时 stdout 改单行摘要。统一报告契约按其 §9.1 演进规则升 v1.1：新增可选顶层 `score` 字段（§6 schema properties 增项、required 不变，§0/§1/§8 补记，旧消费者可忽略），动机是夜跑验证契约 VAL-STRYKER-007 要求解析器输出含分数，而 v1.0 顶层 additionalProperties: false 无处安放；`formats/mutation-baseline.md` 两处统一报告引用同步注明 v1.1 展示性 score 不改变基线分数来源。§3 登记行新增两条脚本链接并同步统一报告登记行至 v1.1。README 与 AGENTS 指针未改（按夜跑闭环 M4 计划）。固定层未改。

本轮防腐检查记录：

- 检查范围：机器检查 P1、P2、P3、P4、P5、P8，共跑两次（开工、收尾全部改动落盘后）。人工阅读：统一报告契约 v1.1 增量不冒充 v1.0 行为（正文显式区分 1.0/1.1）；baseline 契约两处引用同步只加注不改语义；§3 登记行改动只涉及本轮脚本与统一报告行；无新的纪律决策；统一报告契约「状态与边界」与 §0 生产者表的「待实现」标记未回填（沿用 M1 基线轮先例，交维护者裁定）。
- 依据版本：开工提交 `fb9070094fd2fe5cae0ed6e7eb4becad6c3b5267`。收尾核对在包含本段的工作区；提交号与本段同一提交，写入时还没有。声明正文为 `docs/agents/doc-pairs.md`。命令为仓库根 `node scripts/check_doc_pairs.mjs`。开工检查 6/6 PASS、退出码 0（P4 links=50 failures=0）；收尾复跑结果见下方处理结果。
- 处理结果：P1、P2、P3、P5、P8 为未发现差异。P4 为未发现差异（§3 登记行新增两条 Markdown 链接，目标为本轮新建的两个脚本；本段不新增链接；收尾复跑 6/6 PASS、退出码 0，P4 links=52 failures=0）。检查器运行前后 `git status` 一致（除本轮改动与既有未跟踪目录外无变化）。工具行为的机读校验由 `node scripts/test_parse_stryker.mjs` 完成（24 用例、退出码 0）；契约 v1.1 的 4 个 JSON 块（含 §6 schema）以临时脚本逐块 JSON.parse 并手写断言核对（§7 两示例 7 个 mutant 满足必填与枚举、score 可选缺席合法），长证据在系统临时目录，登记册不抄录。
- 未覆盖：解析器与 mutmut 解析器（下一施工票）、issue 创建脚本之间的集成语义没有声明对子，M2/M4 落地前无法机器核对；v1.1 增量与夜跑验证契约 VAL-STRYKER-003/007 的字面核对（严格 additionalProperties 语义）由验证轮裁定；任意代码 diff 到文档段落的语义定位器未建设，也未运行。hook/CI 未接线、未运行。外部目标仓试用未授权，未开工。
- 未决：统一报告契约 §0 生产者表的「（待实现）」标记与「状态与边界」段（「解析器与消费脚本属后续施工范围」）已因本轮交付过时，是否回填交维护者裁定（沿用 M1 基线轮先例未改）。VAL-STRYKER-007 断言未指明 score 落点，本轮以契约 §9.1 向后兼容增量落为顶层可选字段；若验证轮裁定分数应留在统一 JSON 之外（如仅 stdout 摘要），需回退本轮契约增量并调整解析器输出。夜跑验证契约 VAL-STRYKER-003 早前记录的 mutator/replacement 字段名漂移已在现行契约文本对齐（mutationType/original/mutated），该未决可关闭，留验证轮确认。

2026-10-06（夜跑闭环 M2：mutmut 报告解析器）：新增 `scripts/parse_mutmut_report.py` 与 `scripts/test_parse_mutmut.py`（26 用例全过，`python scripts/test_parse_mutmut.py` 退出码 0）：读取 mutmut 输出（文本捕获或结果导出 JSON，自动识别），提取 Survived/Suspicious 变异体转换为统一报告契约 v1.1——文本捕获 = `mutmut results` 节（状态词按契约 §5.2 映射，进度噪声忽略）+ `mutmut show` unified diff 块，条目按 file+line 配对到 diff、缺配对退出 1；导出 JSON 与 mutation-baseline.mjs 的 mutmut 类别数组同形（killed/timeout/suspicious/untested/skipped），survived/suspicious 条目须为带 original+mutated 或 diff 的富对象，纯字符串拒绝；id 按 §3.5 排序后从 1 起编 mutmut-<序号>；单行 -/+ 对按词法记号求最小替换片段与列号（整行/多行回退列 1，契约 §3.3/§3.4）；mutationType 按 §4.2 归类、兜底 Unknown 带 stderr 警告；路径仅归一分隔符与 ./、大小写保留；分数显式值原样保留、否则检出口径 round2((killed+timeout)/total*100)（Timeout 计入检出、Suspicious 不计入，与 mutation-baseline.mjs 同口径）、空范围 100、纯 show 捕获无统计省略可选 score；未知状态类别退出 1。回归：test_calculate_crap 23/23、test_mutation_baseline 31/31、test_parse_stryker 24/24 全过（退出码均 0）。§3 登记行新增两条脚本链接并同步统一报告登记行的交付状态。README 与 AGENTS 指针未改（按夜跑闭环 M4 计划）。固定层未改。

本轮防腐检查记录：

- 检查范围：机器检查 P1、P2、P3、P4、P5、P8，共跑两次（开工、收尾全部改动落盘后）。人工阅读：统一报告契约「状态与边界」与 §0 生产者表的「待实现」标记未回填（沿用 M1/M2 先例，交维护者裁定）；§3 登记行改动只涉及本轮两个脚本与统一报告行；无新的纪律决策。
- 依据版本：开工提交 `0c62a8a21e1b6d8174eb9deab2f1f5c7baca611d`。收尾核对在包含本段的工作区；提交号与本段同一提交，写入时还没有。声明正文为 `docs/agents/doc-pairs.md`。命令为仓库根 `node scripts/check_doc_pairs.mjs`。开工检查 6/6 PASS、退出码 0（P4 links=52 failures=0）。
- 处理结果：P1、P2、P3、P5、P8 为未发现差异。P4 为未发现差异（§3 登记行新增两条 Markdown 链接，目标为本轮新建的两个脚本；登记行落盘后复跑 6/6 PASS、退出码 0，P4 links=54 failures=0；本段不新增链接）。检查器运行前后 `git status` 一致（除本轮改动与既有未跟踪目录外无变化）。工具行为的机读校验由 `python scripts/test_parse_mutmut.py` 完成（26 用例、退出码 0），长输出不在登记册抄录。
- 未覆盖：mutmut 解析器与 issue 创建脚本之间的集成语义没有声明对子，M2 后续施工票落地前无法机器核对；本机仅有 Python 3.14.0，VAL-MUTMUT-012 的 3.8–3.12 多版本运行未执行，以源码保守使用 3.8+ 兼容 API 加 py_compile 编译检查代替，多版本实证留有验证层；任意代码 diff 到文档段落的语义定位器未建设，也未运行。hook/CI 未接线、未运行。外部目标仓试用未授权，未开工。
- 未决：统一报告契约 §5.3 写「夜跑闭环当前只提取存活变异体、status 恒为 Survived」，而本施工票（VAL-MUTMUT-002）要求同时提取 Suspicious；解析器按施工票输出 Survived+Suspicious（schema 枚举已含 Suspicious，消费者按 status === "Survived" 过滤即安全兼容），契约该句是否扩写交维护者裁定。契约 §0 生产者表的「（待实现）」标记与「状态与边界」段已因两个解析器交付而过时，是否回填交维护者裁定（沿用先例未改）。results 文本中 survived 条目缺 `mutmut show` diff 时解析器退出 1（统一格式要求非空 original/mutated，results 单独无法构造），夜跑触发层须先收集 show 输出再调用解析器，该约束已写入 --help 与登记行。

2026-10-06（夜跑闭环 M2：补测 issue 创建脚本）：新增 `scripts/create-mutation-issues.mjs` 与 `scripts/test_create_issues.mjs`（30 用例全过，`node scripts/test_create_issues.mjs` 退出码 0）：读取统一变异体报告（契约 v1.1，严格校验），按消费者约定过滤 status === "Survived"，应用豁免文件（契约 v1.0 三元组匹配），按 file 分组双轨产出——人读 GitHub issue（标题/标签/body 三小节按补测 issue 模板契约 v1.0，占位符原样代入、围栏加长规则、--body-file 传入）+ 机读队列文件 `.mutation-queue/{file}.json`（mutants 逐字段原样复制，每轮覆盖，仅实跑创建成功的组写 issueNumber）。施工票裁定的接口形态：默认与 --dry-run 等同为预览模式（零 gh 调用，另写 body 预览 `.mutation-queue/{file}.body.md`，路径为本票决定），只有 `--create-issues` 才调用 gh（依据验证契约 VAL-ISSUES-004/005 的措辞：实跑面挂在 --create-issues 上）；`--create-issues` 实跑先 gh label list/create 幂等确保 mutation+nightly（契约建议色与描述），再 gh issue list 取 open+mutation 候选做客户端精确前缀去重（键「[Mutation] {file} - 」结尾含一个空格），命中跳过并在摘要与 manifest 记既有编号、队列文件照常重写；`--exemptions` 给出但文件缺失按用户错误退出码 1（按 VAL-ISSUES-012），缺省不过滤；`--assignee` 落地模板 §6 规划接口且仅实跑有效；`--output` 写本票定义的 manifest v1.0（mode/summary 含 totalMutants/exempted/nonSurvivedDropped/issuesCreated/issuesSkipped/staleExemptionIds/issues 条目）；失配（陈旧）豁免条目不报错、摘要与 manifest 留痕；空清单零产物退出码 0；退出码 0 成功 / 1 用户错误 / 2 gh 失败。测试钩子 MUTATION_ISSUES_GH（"|" 分隔 argv 前缀替换 gh）使实跑路径在临时目录用假 gh 脚本离线仿真，全程不触碰 GitHub。回归：test_calculate_crap 23/23、test_mutation_baseline 31/31、test_parse_stryker 24/24、test_parse_mutmut 26/26 全过（退出码均 0）。§3 登记行新增两条脚本链接，并同步 equivalent-mutants.md 与 mutation-issue-template.md 登记行的交付状态（沿用基线轮先例，契约正文「状态与边界」未回填）。README 与 AGENTS 指针未改（按夜跑闭环 M4 计划）。固定层未改。未跟踪目录 `docs/reviews/2026-09-07-lazypack-harvest/` 未纳入、未删除。

本轮防腐检查记录：

- 检查范围：机器检查 P1、P2、P3、P4、P5、P8，共跑三次（开工、插入 §3 登记行后、写入本段后）。人工阅读：两条格式契约登记行的状态同步不冒充契约正文回填；§3 新增登记行只指向本轮两个脚本；无新的纪律决策；统一报告/豁免/模板契约「状态与边界」与 §0 生产者表的「待实现」标记未回填（沿用 M1/M2 先例，交维护者裁定）。
- 依据版本：开工提交 `692a3527c5c1e0f7ca66e75555e152f60386d76a`。收尾核对在包含本段的工作区；提交号与本段同一提交，写入时还没有。声明正文为 `docs/agents/doc-pairs.md`。命令为仓库根 `node scripts/check_doc_pairs.mjs`。开工检查 6/6 PASS、退出码 0（P4 links=54 failures=0）；插入登记行后复跑 6/6 PASS、退出码 0（P4 links=56 failures=0）。
- 处理结果：P1、P2、P3、P5、P8 为未发现差异。P4 为未发现差异（§3 登记行新增两条 Markdown 链接，目标为本轮新建的两个脚本；本段不新增链接）。检查器运行前后 `git status` 一致（除本轮改动与既有未跟踪目录外无变化；开工时曾误从仓库根跑过一次 dry-run，把 `.mutation-queue/` 临时产物写进仓库根，已确认为本轮产物并整目录删除，删除后 `git status` 恢复干净）。工具行为的机读校验由 `node scripts/test_create_issues.mjs` 完成（30 用例、退出码 0），回归四套件全过，长输出不在登记册抄录。
- 未覆盖：create-mutation-issues.mjs 与触发层（M3 workflow/cron 模板）之间的集成语义没有声明对子，M3/M4 落地前无法机器核对；真实 gh 闭环（真实建 issue、真实标签、真实去重）因任务边界（不在开发期创建真实 issue）未实证，以假 gh 离线仿真加 JSON 输出验证代替，符合用户测试策略「实际 issue 创建在隔离测试仓库或通过 JSON 输出验证」的后一口径；任意代码 diff 到文档段落的语义定位器未建设，也未运行。hook/CI 未接线、未运行。外部目标仓试用未授权，未开工。
- 未决：VAL-ISSUES-004/006/007/008/009 的真实 gh 实证留验证轮在隔离测试仓库复核（本票按边界不创建真实 issue）；队列文件在夜跑中的落地方式（临时产物或随跑提交）与触发层调用形态由 M3 触发层施工票及 M4 操作指引确定（延续模板登记行未决）；统一报告/豁免/模板三份契约的「待实现」表述已过时，是否回填交维护者裁定（沿用先例未改）。

2026-10-06（夜跑闭环 parsers 里程碑：解析器计算修复）：修复两个解析器的计算缺陷并同步文档。Stryker 侧：核实 StrykerJS JSON 报告（schema v1.0）坐标已为 1-based——工具内部 0-based 位置在写报告前经 `toSchemaPosition` 逐项 +1（依据 stryker-js master `packages/core/src/utils/object-utils.ts` 与 `mutation-test-report-helper.ts`），`parse-stryker-report.mjs` 删除错误的 +1 偏移改为原样透传，original 切片与越界校验按 1-based 坐标换算 0-based 下标（`isNonNegativeInt` 改 `isPositiveInt`，最小值 1），--help 与文件头注释同步；`test_parse_stryker.mjs` 全部夹具改为真实报告的 1-based 坐标（原夹具误用 0-based、靠解析器补 +1 才碰对），新增坐标透传回归用例（输出坐标与报告 location 逐值相等、original 按同一坐标从 source 复算逐字一致），25/25 过。mutmut 侧：`parse_mutmut_report.py` 文本捕获的分数统计改为以节标题计数（如 `Killed 🔪 (9)`，容忍 emoji、一行多组、冲突告警保留先见值）为权威口径（新增 `SUMMARY_COUNT_RE` 与 `stats_from_summary_counts`），条目行仅在节标题无计数时回退参与统计，有节计数时未配对 diff 块不再加回统计；`test_parse_mutmut.py` 新增节计数权威（Killed (9) 条目缺失仍按 9/10 得 90.0）与无计数回退（条目口径 66.67）两用例，28/28 过。`formats/equivalent-mutants.md` §3.3 来源警告更正（原文误称 Stryker JSON 报告坐标为 0-based，会误导豁免条目手工加一）。回归：`test_mutation_baseline` 31/31、`test_create_issues` 30/30、`test_calculate_crap` 23/23 全过（退出码均 0）。§3 登记行同步两个解析器与两个测试套件的描述与用例数。README 与 AGENTS 指针未改。固定层未改。未跟踪目录 `docs/reviews/2026-09-07-lazypack-harvest/` 未纳入、未删除。

本轮防腐检查记录：

- 检查范围：机器检查 P1、P2、P3、P4、P5、P8，共跑两次（开工、收尾全部改动落盘后）。人工阅读：`equivalent-mutants.md` 来源警告只更正坐标系事实、不改动三元组匹配语义；§3 登记行只改本轮四个脚本的描述与用例数；既有登记段与历史验收段未被改写；无新的纪律决策。
- 依据版本：开工提交 `9d72543`。收尾核对在包含本段的工作区；提交号与本段同一提交，写入时还没有。声明正文为 `docs/agents/doc-pairs.md`。命令为仓库根 `node scripts/check_doc_pairs.mjs`。开工检查 6/6 PASS、退出码 0（P4 links=56 failures=0，P5 agents=6 readme=8，P8 commands=generate,verify）。
- 处理结果：P1、P2、P3、P5、P8 为未发现差异。P4 为未发现差异（本段不新增 Markdown 链接；收尾复跑结果见本段写入后的记录，检查器运行前后 `git status` 一致）。工具行为的机读校验由 `node scripts/test_parse_stryker.mjs`（25 用例）与 `python scripts/test_parse_mutmut.py`（28 用例）完成，退出码均 0，长输出不在登记册抄录。
- 未覆盖：解析器输出与下游消费脚本（create-mutation-issues、baseline 工具）之间的集成语义没有声明对子，坐标与分数字段以统一报告契约为边界各自核对；任意代码 diff 到文档段落的语义定位器未建设，也未运行。hook/CI 未接线、未运行。外部目标仓试用未授权，未开工。
- 未决：无新增未决。Stryker 坐标口径的证据（schema 1-based、内部 0-based 写盘前换算）来自上游 master 源码阅读，未在本仓内落自动校验；上游若变更报告口径需重看该两处源码。

2026-10-06（夜跑闭环 parsers 里程碑：mutmut 原生缓存解析）：`scripts/parse_mutmut_report.py` 新增 mutmut 2.x 原生 `.mutmut-cache`（SQLite）输入形态与 `--show` 旗标：按 SQLite 文件头魔数自动识别输入形态（文本/JSON 路径行为不变，非缓存输入带 --show 退出 1），以 mode=ro URI 只读打开不在缓存旁产生副作用文件；按 mutmut 2.5.1 源码核实的 Pony ORM schema（MiscData/SourceFile/Line/Mutant 四表，Mutant.status 取值 ok_killed/bad_survived/bad_timeout/ok_suspicious/skipped/untested，Line.line_number 0 基）三表连接提取权威状态、路径与行号（输出 +1 转 1 基），缺失表/损坏内容/断链行报错退出 1，未知状态按统一契约 §5.3 退出 1，版本失配告警不阻断、缺版本行不告警；缓存不含替换片段，survived/suspicious 条目经 --show 提供的 `mutmut show` 输出配对补齐 original/mutated（`mutmut results --diffs` 的 "# mutant <id>" 标记按 id 精确认领——同 file+line 多变异体可区分，纯 `mutmut show` 输出按 file+line 回退，带标记块只按 id 认领避免 killed 块误配同行存活者；results --diffs 的 "---- path (n) ----" 文件分隔头在块未闭合时终结当前块，不再被当删除行吞掉；diff 头与缓存坐标失配告警并用缓存值），缺配对退出 1 并列出逐 mutant 的 mutmut show 命令；分数按全缓存计数（killed+timeout / total，Timeout 计入检出）计算。设计依据：缓存本身不存变异后文本（mutmut show 靠重跑变异引擎现算，引擎依赖 parso），伪造片段会违反统一契约 §3.4，故沿用本解析器既有「survived/suspicious 条目片段必配对否则退出」口径。`scripts/test_parse_mutmut.py` 新增 13 用例（按真实 Pony schema 用 sqlite3 生成缓存夹具）共 41 用例全过（`python scripts/test_parse_mutmut.py` 退出码 0），回归 test_calculate_crap 23/23、test_mutation_baseline 31/31、test_parse_stryker 25/25、test_create_issues 31/31 全过（退出码均 0）。§3 登记行同步两个脚本的描述与用例数。README 与 AGENTS 指针未改（按夜跑闭环 M4 计划）。固定层未改。未跟踪目录 `docs/reviews/2026-09-07-lazypack-harvest/` 未纳入、未删除。

本轮防腐检查记录：

- 检查范围：机器检查 P1、P2、P3、P4、P5、P8，共跑两次（开工、收尾全部改动落盘后）。人工阅读：§3 登记行改动只涉及本轮两个脚本的描述与用例数；历史验收段与既有登记段未被改写；无新的纪律决策；--help 与文件头注释写明缓存不含片段数据、须 --show 配对，不冒充缓存自带片段。
- 依据版本：开工提交 `21bb62b`。收尾核对在包含本段的工作区；提交号与本段同一提交，写入时还没有。声明正文为 `docs/agents/doc-pairs.md`。命令为仓库根 `node scripts/check_doc_pairs.mjs`。开工检查 6/6 PASS、退出码 0（P4 links=56 failures=0，P5 agents=6 readme=8，P8 commands=generate,verify）。
- 处理结果：P1、P2、P3、P5、P8 为未发现差异。P4 为未发现差异（本段不新增 Markdown 链接；收尾复跑结果见写入后的记录，检查器运行前后 `git status` 一致）。工具行为的机读校验由 `python scripts/test_parse_mutmut.py`（41 用例）与四套件回归完成，退出码均 0，长输出不在登记册抄录。
- 未覆盖：解析器缓存路径与真实 mutmut 2.x 运行产物之间的对接未在本机实证（mutmut 未安装，任务边界不装外部依赖），以 mutmut 2.5.1 源码核实的 schema 生成夹具代替；任意代码 diff 到文档段落的语义定位器未建设，也未运行。hook/CI 未接线、未运行。外部目标仓试用未授权，未开工。
- 未决：mutmut 3.x 不再使用 .mutmut-cache，缓存解析仅适用 2.x 系列（--help 已注明形态来源版本）；夜跑触发层（M3）须先收集 `mutmut results --diffs` 输出再经 --show 传入解析器（与既有文本路径同一约束），衔接方式由触发层施工票确定。

2026-10-06（夜跑闭环 parsers 里程碑：issue 创建默认模式反转）：按施工票 fix-issue-creator-defaults 反转 `scripts/create-mutation-issues.mjs` 的默认行为：无模式旗标即实跑（gh label list/create 确保标签、gh issue list 前缀去重、gh issue create 创建，队列逐组原子落盘等既有实跑行为不变），`--dry-run` 显式进入预览（写队列与 body 预览，零 gh 调用）；`--create-issues` 保留为兼容 no-op（与 --dry-run 同用时按预览处理，移除原互斥报错）；`--assignee` 改为要求创建模式（与 --dry-run 同用退出码 1，报错文案同步）；--help 的 Modes/Options/Examples 与文件头注释同步改写。`scripts/test_create_issues.mjs` 用例同步：新增默认实跑用例（无旗标、假 gh、mode=create、队列带新编号、无 body 预览）；gh 失败用例改为默认实跑面；--assignee 透传用例去掉旧旗标依赖；「--assignee 缺 --create-issues 拒绝」改为「--assignee 带 --dry-run 拒绝」；「--dry-run 与 --create-issues 互斥」替换为「--create-issues 兼容 no-op」；原假 gh 实跑用例保留 --create-issues 作兼容回归。32 用例全过（`node scripts/test_create_issues.mjs` 退出码 0）；回归 test_calculate_crap 23/23、test_mutation_baseline 31/31、test_parse_stryker 25/25、test_parse_mutmut 41/41 全过（退出码均 0）。人工核验（全部在系统临时目录、gh 走 MUTATION_ISSUES_GH 假脚本，未触碰真实 GitHub）：--help 新 Modes 文案、--dry-run 零 gh 调用并写队列与 body 预览、默认实跑 mode=create 且队列 issueNumber 落盘、--dry-run 与 --create-issues 同用按预览处理、缺 --input 退出码 1、gh 不可用退出码 2。§3 登记行同步两个脚本的描述与用例数（套件行用例数由陈旧的 30 补齐为实际值 32，并修正该行遗留的「跳过组队列无 issueNumber」旧表述）。README 与 AGENTS 指针未改（按夜跑闭环 M4 计划）。固定层未改。未跟踪目录 `docs/reviews/2026-09-07-lazypack-harvest/` 未纳入、未删除。

本轮防腐检查记录：

- 检查范围：机器检查 P1、P2、P3、P4、P5、P8，共跑两次（开工、收尾全部改动落盘后）。人工阅读：§3 登记行改动只涉及本轮两个脚本的模式描述与用例描述（含同行为陈旧事实修正）；三份格式契约正文未改（mutation-issue-template.md 不钉死 CLI 默认旗标，dry-run 省略 issueNumber 的表述在新行为下仍成立）；历史登记段与验收段未被改写；无新的纪律决策。
- 依据版本：开工提交 `5a1b1da`。收尾核对在包含本段的工作区；提交号与本段同一提交，写入时还没有。声明正文为 `docs/agents/doc-pairs.md`。命令为仓库根 `node scripts/check_doc_pairs.mjs`。开工检查 6/6 PASS、退出码 0（P4 links=56 failures=0，P5 agents=6 readme=8，P8 commands=generate,verify）。
- 处理结果：P1、P2、P3、P5、P8 为未发现差异。P4 为未发现差异（登记行均为既有链接目标的行内文字修改，本段不新增 Markdown 链接；收尾复跑结果见写入后的记录，检查器运行前后 `git status` 一致）。工具行为的机读校验由 `node scripts/test_create_issues.mjs`（32 用例）与四套件回归完成，退出码均 0，长输出不在登记册抄录。
- 未覆盖：create-mutation-issues.mjs 与触发层（M3 workflow/cron 模板）之间的集成语义没有声明对子，M3 落地前无法机器核对；真实 gh 闭环（真实建 issue、真实标签、真实去重）延续前几轮边界在开发期不实证，以假 gh 离线仿真代替；任意代码 diff 到文档段落的语义定位器未建设，也未运行。hook/CI 未接线、未运行。外部目标仓试用未授权，未开工。
- 未决：验证契约 VAL-ISSUES-004 的措辞仍以 `--create-issues` 为实跑面，本轮改为兼容 no-op 后传入该旗标依旧创建 issue，断言字面仍成立；验证契约是否随本次默认反转更新措辞由主持者裁定。M3 触发层模板与 M4 操作指引应按新默认（无旗标实跑、`--dry-run` 预览）编写调用形态。

2026-10-06（夜跑闭环 parsers 里程碑：更正 mutmut show 捕获命令）：按施工票 fix-mutmut-show-command，把解析器与文档中的 `mutmut results --diffs` 写法更正为 `mutmut show all`：核对 mutmut 2.5.1 源码（GitHub tag 2.5.1 的 mutmut/__main__.py 与 mutmut/cache.py），`results` 子命令不接受任何旗标，全量 diff 输出来自 `show all`（print_result_cache(show_diffs=True)，每块前打印 "# mutant <id>" 标记、"---- path (n) ----" 文件分隔头、节标题与前置指引行）——解析器既有格式判定与夹具不变，仅更正命令口径文字：parse_mutmut_report.py 模块 docstring、parse_diff_blocks/pair_cache_entries docstring、三处注释、缺配对报错的示例命令（e.g. `mutmut show all > show.txt`）与 --help 正文，--help 新增版本差异注记（mutmut 2.x 的 results 无旗标、diff 用 show all 或 show <file> 采集；3.x 不再写 .mutmut-cache，本解析器的缓存路径仅适用 2.x）；test_parse_mutmut.py 夹具注释同步。docs/ARTIFACTS.md §3 两条登记行同步（解析器行与 mutmut 测试套件行）。`python scripts/test_parse_mutmut.py` 41 用例全过（退出码 0）。历史验收段及其未决项未改写，旧命令写法保留为当时记录。README 与 AGENTS 指针未改（按夜跑闭环 M4 计划）。固定层未改。既有未跟踪目录 .codegraph/ 未纳入、未删除。

本轮防腐检查记录：

- 检查范围：机器检查 P1、P2、P3、P4、P5、P8，共跑两次（开工、收尾全部改动落盘后）。人工阅读：改动只涉及命令口径文字与 --help 版本注记；历史验收段与历史未决项未被改写；无新的纪律决策。
- 依据版本：开工提交 `5a1b1da`。收尾核对在包含本段的工作区；提交号与本段同一提交，写入时还没有。声明正文为 `docs/agents/doc-pairs.md`。命令为仓库根 `node scripts/check_doc_pairs.mjs`。开工检查 6/6 PASS、退出码 0（P4 links=56 failures=0，P5 agents=6 readme=8，P8 commands=generate,verify）。
- 处理结果：P1、P2、P3、P5、P8 为未发现差异。P4 为未发现差异（登记行均为既有链接目标的行内文字修改，本段不新增 Markdown 链接；收尾复跑结果见写入后的记录，检查器运行前后 `git status` 一致）。工具行为的机读校验由 `python scripts/test_parse_mutmut.py`（41 用例）与四套件回归完成，退出码均 0，长输出不在登记册抄录。
- 未覆盖：解析器缓存路径与真实 mutmut 2.x 运行产物之间的对接未在本机实证（mutmut 未安装，任务边界不装外部依赖），以 mutmut 2.5.1 源码核实的 schema 生成夹具代替；任意代码 diff 到文档段落的语义定位器未建设，也未运行。hook/CI 未接线、未运行。外部目标仓试用未授权，未开工。
- 未决：mutmut 3.x 不再使用 .mutmut-cache，缓存解析仅适用 2.x 系列（--help 已注明形态来源版本）；夜跑触发层（M3）须先收集 `mutmut results --diffs` 输出再经 --show 传入解析器（与既有文本路径同一约束），衔接方式由触发层施工票确定。

2026-10-06（#26）：`docs/VISION.md` 写入 #6、#7、#10 三条 2026-09-22 裁定确认的方向（#26 任务）。#6 与 #10 已于 2026-09-23 完成首期验证（yifangbao #27、#19），措辞同步为验收事实并保持不外推边界；#7 试点尚未开展。三段只记用户收益与边界，不指定工具（#6），不承诺完整设计系统（#7），不表示无感全自动（#10）。本节 VISION 登记行来源描述同步增补 #26 任务记录。三条提案评论已发表在 #6、#7、#10：#6 记录首期完成情况与后续建议方向；#7 给出候选试点项目要求与最小实施规格，等待维护者选定；#10 记录首个验证完成情况与后续扩展方向。固定层、模板、skill 未改。未跟踪目录 `docs/reviews/2026-09-07-lazypack-harvest/` 未纳入、未删除。未对任何目标仓开工。未接 hook/CI。

本轮防腐检查记录：

- 检查范围：机器检查 P1、P2、P3、P4、P5、P8，共跑两次（开工、收尾全部改动落盘后）。人工阅读：三段是否只写用户收益与边界、试点/验证状态如实标注、有没有写进工具选型或能力承诺、既有段落和既有验收段有没有被改写、登记行除来源描述外有没有被改、三条提案评论是否符合 #26 交付要求。
- 依据版本：开工提交 `87092af`。收尾核对在包含本段的工作区；提交号与本段同一提交，写入时还没有。声明正文为 `docs/agents/doc-pairs.md`。命令为仓库根 `node scripts/check_doc_pairs.mjs`。开工检查 4/6 FAIL（P2 FAIL blob 不匹配、P3 FAIL 版本 0.5.0 vs 0.6.0，按任务边界本票不处理版本同步）。
- 处理结果：P1、P4、P5、P8 为未发现差异。P2、P3 失败延续开工状态（固定层已升至 0.6.0，模板与 README 停留在 0.5.0，版本同步不在本票范围）。本段新增 Markdown 链接指向三条提案评论（GitHub issue comment URLs）；收尾复跑结果：P1、P4、P5、P8 为 PASS，P2、P3 为 FAIL（同开工原因），检查器运行前后 `git status` 一致（除本轮两处文档改动外无变化）。三条提案评论已发表：[#6 comment](https://github.com/jaredshuai/lazypack-discipline/issues/6#issuecomment-6049926134)、[#7 comment](https://github.com/jaredshuai/lazypack-discipline/issues/7#issuecomment-6049926512)、[#10 comment](https://github.com/jaredshuai/lazypack-discipline/issues/10#issuecomment-6049926983)。
- 未覆盖：任意代码 diff 到文档段落的语义定位器未建设，也未运行。hook/CI 未接线、未运行。愿景措辞与登记册之间没有机器声明，本轮只人工阅读。未跟踪目录 `docs/reviews/2026-09-07-lazypack-harvest/` 未纳入。外部目标仓试用未授权，未开工。版本同步（P2、P3 失败）不在本票范围。
- 未决：#7 试点仓与 #10 后续验证任务待维护者选定。选定并授权前不对任何目标仓施工，本票不收尾。确定性检查接入门禁须另开实施票。
- 依据版本：开工提交 `28fcc90`。收尾核对在包含本段的工作区；提交号与本段同一提交，写入时还没有。声明正文为 `docs/agents/doc-pairs.md`。命令为仓库根 `node scripts/check_doc_pairs.mjs`。开工检查 6/6 PASS、退出码 0（P4 links=56 failures=0，P5 agents=6 readme=8，P8 commands=generate,verify）。
- 处理结果：P1、P2、P3、P5、P8 为未发现差异。P4 为未发现差异（登记行均为既有链接目标的行内文字修改，本段不新增 Markdown 链接；收尾复跑结果见写入后的记录，检查器运行前后 `git status` 一致）。工具行为的机读校验由 `python scripts/test_parse_mutmut.py` 完成（41 用例、退出码 0），长输出不在登记册抄录。
- 未覆盖：解析器缓存路径与真实 mutmut 2.x 运行产物之间的对接未在本机实证（mutmut 未安装，任务边界不装外部依赖），2.5.1 源码核对以 GitHub tag 为据；mutmut 3.x 的 CLI 行为未核对，版本注记仅陈述 2.x 源码事实与登记册既有 3.x 记录；任意代码 diff 到文档段落的语义定位器未建设，也未运行。hook/CI 未接线、未运行。外部目标仓试用未授权，未开工。
- 未决：取代缓存解析轮未决项中的旧命令写法：夜跑触发层（M3）须先收集 `mutmut show all` 输出（2.x；results 不接受旗标）再经 --show 传入解析器（与既有文本路径同一约束），衔接方式仍由触发层施工票确定。

2026-10-06（夜跑闭环 parsers 里程碑：失败组陈旧队列清理）：按施工票 fix-stale-queue-cleanup，修复 `scripts/create-mutation-issues.mjs` 实跑创建路径的队列文件陈旧问题：上一轮运行遗留的组队列文件若不在本次 gh issue create 前清理，gh 失败后会在磁盘上继续宣告未在本次运行完成的工作。新增 `removeStaleQueueFile`：每组创建的 gh 调用前先检查该组队列文件是否存在、存在即删除；成功组随后由既有 `writeQueueFile` 用本轮数据重建，失败组保持删除状态，不再残留上一轮陈旧条目误导 agent。去重跳过路径不经此清理（无组级 gh 调用，且命中后立即用本轮数据含既有编号重写）；dry-run 行为不变。--help Output 段与文件头注释同步。`scripts/test_create_issues.mjs` 新增回归用例：预置两组上轮陈旧队列文件（含陈旧键与旧编号）后实跑、第 2 组创建失败——断言退出码 2、失败组陈旧文件保持删除、成功组队列被本轮数据覆盖（file/tool/timestamp/issueNumber/mutants 为本轮值且无陈旧键）、无 .tmp- 残留，33 用例全过（`node scripts/test_create_issues.mjs` 退出码 0）。回归 test_calculate_crap 23/23、test_mutation_baseline 31/31、test_parse_stryker 25/25、test_parse_mutmut 41/41 全过（退出码均 0）。§3 登记行同步两个脚本的描述与用例数。README 与 AGENTS 指针未改（按夜跑闭环 M4 计划）。固定层未改。既有未跟踪目录 .codegraph/ 未纳入、未删除。

本轮防腐检查记录：

- 检查范围：机器检查 P1、P2、P3、P4、P5、P8，共跑两次（开工、收尾全部改动落盘后）。人工阅读：§3 登记行改动只涉及本轮两个脚本的描述与用例数；既有登记段、历史验收段与历史未决项未被改写；无新的纪律决策。
- 依据版本：开工提交 `0a6a9e6`。收尾核对在包含本段的工作区；提交号与本段同一提交，写入时还没有。声明正文为 `docs/agents/doc-pairs.md`。命令为仓库根 `node scripts/check_doc_pairs.mjs`。开工检查 6/6 PASS、退出码 0（P4 links=56 failures=0，P5 agents=6 readme=8，P8 commands=generate,verify）。
- 处理结果：P1、P2、P3、P5、P8 为未发现差异。P4 为未发现差异（登记行均为既有链接目标的行内文字修改，本段不新增 Markdown 链接；收尾复跑结果见写入后的记录，检查器运行前后 `git status` 一致）。工具行为的机读校验由 `node scripts/test_create_issues.mjs`（33 用例）与四套件回归完成，退出码均 0，长输出不在登记册抄录。
- 未覆盖：create-mutation-issues.mjs 与触发层（M3 workflow/cron 模板）之间的集成语义没有声明对子，M3 落地前无法机器核对；「gh 调用前删除」的时序语义在失败终态上与「失败后删除」不可区分，测试断言终态（失败组无文件、成功组为本轮数据），删除时序按实现与票面预期行为执行；真实 gh 闭环延续前几轮边界在开发期不实证，以假 gh 离线仿真代替；任意代码 diff 到文档段落的语义定位器未建设，也未运行。hook/CI 未接线、未运行。外部目标仓试用未授权，未开工。
- 未决：无新增未决。`ensureLabels`/`fetchOpenMutationIssues` 属组外全局 gh 操作，失败时各组预置队列文件不在「组的 gh 操作失败」语义内、本轮不做组级清理，如需全量预清理由后续票裁定。

2026-10-06（夜跑闭环 M3：VS Code scheduled tasks 调研与手动触发模板）：调研 VS Code 原生定时任务能力并交付触发层模板。调研结论：VS Code 原生不支持 scheduled tasks——官方任务文档（2026-09-30 更新版，快照 2026-10-06）的 `runOptions.runOn` 仅 `default`（手动 Run Task）与 `folderOpen`（打开文件夹时）两值，无任何时间驱动触发器；`folderOpen` 受 `task.allowAutomaticTasks`（默认 off、首次提示）与 workspace trust（不受信任工作区永不运行）限制，且是事件驱动非定时。扩展市场存在方案：Cron Tasks（zokugun.cron-tasks，0.2.1，2025-04 更新，约 70,158 安装，MIT，`cronTasks.tasks` 把 cron 表达式映射到 VS Code 命令、经 `workbench.action.tasks.runTask` + args 可调度任意 tasks.json 任务；Cron Jobs（mkloubert.vs-cron）未深审），但调度器寄生在 VS Code 进程：要求编辑器常开、机器不睡眠关机、错过不补跑，不适合无人值守夜跑。据此交付：(1) `.vscode/tasks.json`——手动触发模板，严格 JSON（无 JSONC 注释，满足验证契约 VAL-CONFIG-010 的 JSON 解析器口径，纯 JSON 是 VS Code 兼容子集）；任务为四核心 run-mutation-tests / parse-results / check-baseline / create-issues + 三 Python 变体（run-mutation-tests-py、parse-results-py、check-baseline-py）；全部任务 `options.cwd` 显式 `${workspaceFolder}`、脚本路径相对 workspace root 与 `scripts/` 实际布局一一对应（VAL-CONFIG-011 口径）；统一报告与 `.mutmut-show-all.txt` 落项目根（解析器 `--output` 不建父目录，且避免 TS 由 Stryker 建目录、Py 无人建目录的双语言差异；临时产物建议进 .gitignore）；`parse-results-py` 为「mutmut show all 捕获 + .mutmut-cache 解析」的 `&&` 链（cmd/bash/PowerShell 7 可用，PowerShell 5.1 不支持 `&&` 已在报告 §5.5 注明）；`create-issues` 默认实跑（需 gh 认证），`--dry-run` 预览与 `--exemptions`（文件缺失退出码 1）在报告 §5.4 说明；未做 compound task（`dependsOn` 序列子任务失败不阻断后续，会把半途产物送进 issue 创建）。(2) `docs/research/vscode-scheduled-tasks.md`——调研报告：调研范围与方法、原生能力盘点、扩展调研与共同局限、决策（VS Code 任务定位手动触发，夜跑定时推荐 GitHub Actions schedule / 本地 cron·systemd，模板由 integration 其余任务交付，报告不设前向死链）、模板任务表与路径口径、前置条件（Stryker json reporter、mutmut 2.x 缓存、Windows 需 WSL）、已知缺口、参考链接。已知缺口如实暴露：`mutation-baseline.mjs` 不读 `.mutmut-cache` 也不读统一报告，`check-baseline-py` 需自备 mutmut results-export JSON（shape 同解析器第 2 种输入形态），修复留后续票。本仓未安装 Stryker/mutmut/调度扩展，模板命令与扩展结论未实跑验证（模板面向复制 `scripts/` 后的目标项目）。§3 登记行新增两条。README 与 AGENTS 指针未改（按夜跑闭环 M4 计划）。固定层未改。既有未跟踪目录 `.codegraph/` 未纳入、未删除。

本轮防腐检查记录：

- 检查范围：机器检查 P1、P2、P3、P4、P5、P8，共跑三次（开工、插入 §3 登记行后、写入本段后）。人工阅读：调研报告不把扩展调度写成已验证方案（明确未实测、未安装）；tasks.json 登记行不冒充定时能力已交付；§3 新增登记行只指向本轮两个产物；§1 归属表、既有登记段与历史验收段未被改写；无新的纪律决策。
- 依据版本：开工提交 `f1206ee8ef2b57dd6e7df6a1da58f36defb20956`。收尾核对在包含本段的工作区；提交号与本段同一提交，写入时还没有。声明正文为 `docs/agents/doc-pairs.md`。命令为仓库根 `node scripts/check_doc_pairs.mjs`。开工检查 6/6 PASS、退出码 0（P4 links=56 failures=0，P5 agents=6 readme=8，P8 commands=generate,verify）。
- 处理结果：P1、P2、P3、P5、P8 为未发现差异。P4 为未发现差异（§3 登记行新增三条 Markdown 链接：tasks.json 行两条、调研报告行一条；插入登记行后复跑 6/6 PASS、退出码 0，P4 links=59 failures=0；本段不新增链接）。模板 JSON 语法机读校验（Node `JSON.parse`）通过；报告内相对链接逐条人工核对目标文件存在；本轮仓库内载荷的同源清单由 `scripts/handoff_manifest.js generate` 生成，长证据在系统临时目录，登记册不手抄哈希。
- 未覆盖：模板任务在真实目标项目（Stryker/mutmut 已安装）中的端到端运行未执行——本仓不装外部依赖，属任务边界，模板正确性以脚本 `--help` 核对的接口口径为准；Cron Tasks 扩展运行行为未实测（仅 Marketplace/GitHub 公开资料）；任意代码 diff 到文档段落的语义定位器未建设，也未运行。hook/CI 未接线、未运行。外部目标仓试用未授权，未开工。
- 未决：`mutation-baseline.mjs` 补 `.mutmut-cache`/统一报告桥接是否开票由维护者裁定（缺口已在调研报告 §7.1 与 tasks.json 登记行留痕）；M4 操作指引的 §5 应引用本报告结论（VS Code 手动触发 + 定时走 Actions/cron）；VAL-CONFIG-011 的「路径正确」口径为模板相对路径与 `scripts/` 布局一致——验证轮若以「在本仓直接运行任务」为准，会因本仓未装 Stryker/mutmut 失败，属预期（模板面向目标项目）。

2026-10-06（夜跑闭环 M3：GitHub Actions 夜跑 workflow 模板）：新增 `templates/.github/workflows/nightly-mutation-ts.yml`（TypeScript/Stryker）与 `templates/.github/workflows/nightly-mutation-py.yml`（Python/mutmut 2.x），交付调研报告 §4.2 预留给本票的 GitHub Actions 定时触发面。两模板同构：`on.schedule` cron `'0 2 * * *'`（UTC，头注注明与另一语言模板同仓启用宜错峰）+ `workflow_dispatch` 手动触发；顶层 `permissions` 最小化为 contents: read + issues: write；步骤顺序 checkout → setup（py 模板同时 setup-python 与 setup-node，因 baseline 与 issue 创建工具是 Node 程序）→ install deps → run mutation tests（`npx stryker run` / `mutmut run`）→ parse（解析器写统一报告落项目根，与 `.vscode/tasks.json` 同口径，py 先 `mutmut show all > .mutmut-show-all.txt` 再 `--input .mutmut-cache --show`）→ baseline（TS 用 `hashFiles` 判空分流首次 init 与常规 check，回归退出码 2 中止后续 issue 创建；py 步骤整体以 `hashFiles('mutmut-results-export.json')` 为条件，缺输入自动跳过，存在时 init-or-check）→ create-issues（`GH_TOKEN: ${{ secrets.GITHUB_TOKEN }}` 供 gh CLI 读取，shell 分支在存在 `.equivalent-mutants.json` 时加 `--exemptions`）→ `upload-artifact@v4` `if: always()` + `if-no-files-found: warn` + 保留 30 天（TS：原生报告、统一报告、`.mutation-queue/`；py 另含 `.mutmut-cache` 与 `.mutmut-show-all.txt`）。既有结论如实写入模板头注与步骤注释：py 依赖安装固定 `pip install "mutmut<3"`（3.x 不再写 `.mutmut-cache`）；Stryker 建议不配 thresholds.break（否则解析前即失败，门槛由 baseline check 承担）；`mutmut run` 的存活变异体非零退出用 `continue-on-error` 容忍（真实崩溃由解析步骤失败拦截）；基线文件须提交进版本库（否则每轮重 init、棘轮失效）；py baseline 需自备 mutmut results-export JSON（调研报告 §7.1 缺口，本模板不伪装）。命令与 `.vscode/tasks.json` §5.1 表逐条同口径；每步骤中文内联注释说明作用，文件头注含复制步骤与前置条件（本仓自身不运行该闭环，模板面向复制 `scripts/` 后的目标项目）。机读校验：PyYAML 6.0.3 `safe_load` 通过（VAL-CONFIG-001/012），断言脚本逐项核对 cron 值、步骤齐全与顺序、`secrets.GITHUB_TOKEN` 落位、`upload-artifact` paths（VAL-CONFIG-002/003/004/005），两文件全部通过。§3 登记行新增两条。README 与 AGENTS 指针未改（按夜跑闭环 M4 计划）。固定层未改。既有未跟踪目录 `.codegraph/` 未纳入、未删除。

本轮防腐检查记录：

- 检查范围：机器检查 P1、P2、P3、P4、P5、P8，共跑两次（开工、全部改动落盘后）。人工阅读：模板头注不冒充本仓已运行闭环（明确面向目标项目）；py baseline 步骤的输入缺口如实标注而非隐藏；§3 新增登记行只指向本轮两个产物；§1 归属表、既有登记段与历史验收段未被改写；无新的纪律决策。
- 依据版本：开工提交 `77004c0677a8c91a90c1834687853b581f385fd9`。收尾核对在包含本段的工作区；提交号与本段同一提交，写入时还没有。声明正文为 `docs/agents/doc-pairs.md`。命令为仓库根 `node scripts/check_doc_pairs.mjs`。开工检查 6/6 PASS、退出码 0（P4 links=59 failures=0，P5 agents=6 readme=8，P8 commands=generate,verify）。
- 处理结果：P1、P2、P3、P5、P8 为未发现差异。P4 为未发现差异（§3 登记行新增两条 Markdown 链接，目标为本轮两个模板文件；插入登记行后复跑 6/6 PASS、退出码 0，P4 links=61 failures=0；本段不新增链接）。YAML 语法与断言核对由 PyYAML `safe_load` 加临时断言脚本完成（见上段），长输出不在登记册抄录。
- 未覆盖：workflow 在真实 GitHub Actions runner 上的端到端运行未执行——本仓不装 Stryker/mutmut、不推送远端，属任务边界，模板正确性以四个工具脚本 `--help` 接口与 `.vscode/tasks.json` 既有口径为准；`hashFiles`/`upload-artifact@v4` 对隐藏文件（`.mutmut-cache`、`.mutation-queue/`）的实际行为按官方文档口径引用，未实测；任意代码 diff 到文档段落的语义定位器未建设，也未运行。hook/CI 未接线、未运行。外部目标仓试用未授权，未开工。
- 未决：M4 操作指引应把两模板与 `.vscode/tasks.json`、cron/systemd 模板并列为触发面选项，并说明双模板同仓启用的错峰与基线提交要求；py 路径 mutmut results-export JSON 的自动导出（baseline 缓存桥接）缺口延续调研报告 §7.1 与 tasks.json 登记行留痕，是否开票由维护者裁定。

2026-10-06（夜跑闭环 M3：本地 cron/systemd 定时触发面）：新增 `templates/scripts/nightly-mutation-runner.sh`（bash 包装脚本）、`templates/config/crontab.example`、`templates/config/mutation-testing.service`、`templates/config/mutation-testing.timer` 与最小 `.gitattributes`（`templates/scripts/*.sh` 与 `templates/config/*` 固定 `text eol=lf`，防 Windows 检出把 LF 转 CRLF 破坏 bash 与 cron/systemd 解析），交付调研报告 §4.2 预留给本票的本地定时触发面。包装脚本整合四步（运行变异测试 → 解析存活变异体 → baseline → 创建补测 issue），与两个 GitHub Actions workflow 模板、`.vscode/tasks.json` 逐条同口径：ts 读 `reports/mutation/mutation.json`、统一报告落项目根（解析器 --output 不建父目录）、基线首次 init/之后 check（回归退出码 2 中止闭环）、`.equivalent-mutants.json` 存在自动加 `--exemptions`；py 沿用 mutmut 2.x 与 `.mutmut-cache` 口径（`mutmut show all` 捕获后经 `--show` 传入解析器），baseline 缺 `mutmut-results-export.json` 跳过并记 WARN（调研报告 §7.1 缺口如实暴露，不伪装）；`mutmut run` 存活变异体非零退出不视为失败（与 Actions continue-on-error 同口径，真实崩溃由解析失败拦截）。日志管理：带时间戳日志落 `--log-dir`（默认 `MUTATION_LOG_DIR` 或 `/tmp/nightly-mutation`），stdout/stderr 经 tee 双写控制台与文件，`--log-keep`（默认 14 天）到期自动清理。错误处理：`set -euo pipefail`、ERR trap 兜底未包裹命令、run_step 逐步包装，任一步失败沿用工具退出码退出（冒烟实测退出码 1 正确传出）。service（user 级 oneshot，ExecStart 经 `/usr/bin/env bash` 保证占位路径下 verify 全绿，`TimeoutStartSec=4h`，无 `[Install]` 防开机自跑）+ timer（`OnCalendar=*-*-* 02:00:00`、`Persistent=true` 补跑、`RandomizedDelaySec=15m`、`WantedBy=timers.target`）。crontab 示例 TS 02:00/PY 03:30 错峰（本机时区），头注列 cron 三类坑与 gh 凭据来源，附 flock 防重叠可选变体。机读校验：`bash -n`（WSL Ubuntu bash 5.2.21）通过；shellcheck 0.10.0 零告警（含 style 级；官方静态二进制下载至系统临时目录运行，未安装进系统）；`systemd-analyze 255.4 --user verify` 两单元通过、`systemd-analyze calendar` 解析 `*-*-* 02:00:00` 正常（VAL-CONFIG-006/008/009）；INI 结构经 configparser（interpolation=None）核对；git 索引模式 100755（VAL-CONFIG-007 execute 权限，NTFS 工作区无 POSIX 位，以索引为准）。冒烟（WSL Ubuntu）：--help 退出 0；非法 --lang、非法 --log-keep、未知参数、项目目录不存在、缺 node 依赖各错误路径退出 1 且错误行落日志文件（经 wsl→Windows 退出码直测）。§3 登记行新增四条。README 与 AGENTS 指针未改（按夜跑闭环 M4 计划）。固定层未改。既有未跟踪目录 `.codegraph/` 未纳入、未删除。

本轮防腐检查记录：

- 检查范围：机器检查 P1、P2、P3、P4、P5、P8，共跑三次（开工、插入 §3 登记行后、追加本段后）。人工阅读：脚本与 crontab/service 头注不冒充本仓已运行闭环（明确面向复制 scripts/ 后的目标项目）；py baseline 缺 `mutmut-results-export.json` 的跳过行为如实记 WARN 而非静默；shellcheck 的获取方式如实记录（临时二进制，未装系统）；git 模式 100755 的口径如实记录（NTFS 工作区无 POSIX 位，以索引为准）；§3 新增登记行只指向本轮产物；§1 归属表、既有登记段与历史验收段未被改写；无新的纪律决策。
- 依据版本：开工提交 `2945a89b3838536266909003050f668d3ee53e80`。收尾核对在包含本段的工作区；提交号与本段同一提交，写入时还没有。声明正文为 `docs/agents/doc-pairs.md`。命令为仓库根 `node scripts/check_doc_pairs.mjs`。开工检查 6/6 PASS、退出码 0（P4 links=61 failures=0，P5 agents=6 readme=8，P8 commands=generate,verify）。
- 处理结果：P1、P2、P3、P5、P8 为未发现差异。P4 为未发现差异（§3 登记行新增四条 Markdown 链接，目标为本轮四个模板文件；插入登记行后复跑 6/6 PASS、退出码 0，P4 links=65 failures=0；本段不新增链接）。bash 语法（bash -n）、shellcheck、systemd-analyze verify/calendar、INI 结构与冒烟退出码核对见上段，长输出放系统临时目录不在登记册抄录。
- 未覆盖：包装脚本与 cron/systemd 在真实 Linux 目标项目的端到端运行未执行——本仓不装 Stryker/mutmut、不在本仓跑闭环，属任务边界，模板正确性以四个工具脚本 `--help` 接口与既有 Actions/tasks.json 口径为准；WSL 冒烟只覆盖参数解析与错误路径（缺 node 使依赖检查先行失败），Stryker 缺失分支与真实流水线未触达；systemd-analyze verify 不校验占位路径的最终可执行性（安装后以 `systemctl --user start` 实测为准）；WSL 挂载 NTFS 的 0777 权限告警属 drvfs 挂载层现象，与文件内容无关；任意代码 diff 到文档段落的语义定位器未建设，也未运行。hook/CI 未接线、未运行。外部目标仓试用未授权，未开工。
- 未决：M4 操作指引应把本组 cron/systemd 模板与 GitHub Actions 两模板、`.vscode/tasks.json` 并列为触发面选项，并统一错峰与基线提交要求；py 路径 mutmut results-export JSON 的自动导出（baseline 缓存桥接）缺口延续调研报告 §7.1 留痕，是否开票由维护者裁定。

2026-10-06（夜跑闭环 integration：py workflow 基线静默跳过修复）：按施工票 fix-python-workflow-baseline，修复 `templates/.github/workflows/nightly-mutation-py.yml` 的 scrutiny 阻断项（github-actions-templates 评审）：原基线步骤以 `hashFiles('mutmut-results-export.json')` 为条件，但 workflow 从不生成该文件，正常复制的项目上基线永远静默跳过。改动三点：(1) 新增步骤 6（紧跟 mutmut run、解析之前）在 workflow 内组装 `mutmut-results-export.json`。关键核对：施工票字面给的 `mutmut results-export` 不是 mutmut 2.x 的子命令——下载 PyPI mutmut 2.5.1（`mutmut<3` 在 CI 解析到的最新 2.x）源码核对 `__main__.py`，click CLI 只有 version/run/results/result-ids/apply/show/junitxml，无任何 JSON 导出命令（results 为人读文本、junitxml 为 XML），照抄会让 workflow 每晚在该步硬失败；故改用官方 `mutmut result-ids <status>`（killed/timeout/survived/suspicious/skipped/untested 六类，空类输出空行自然得空数组）组装本仓约定的 results-export 形态（各类别字符串数组）；该文件只供 baseline 按类别计数（score=(killed+timeout)/total，与解析器的缓存计分口径一致），不作为解析器输入（解析器仍走 `.mutmut-cache` + show，其导出形态对 survived/suspicious 有富对象要求）；该步不做任何容忍，缓存缺失或 result-ids 失败时 workflow 直接失败而非静默跳过。(2) 基线步骤改为 TS 模板同款互补条件两步：`hashFiles('.mutation-baseline.json')` 判空分流 init（首轮，冻结后提醒提交基线文件）/check（常规，回归退出码 2 中止后续 issue 创建），两条件互补、每轮必有其一执行。(3) artifacts 增补 `mutmut-results-export.json`；文件头注「已知边界」、使用方式第 4 条与全部步骤注释、编号同步改写。验收：PyYAML 6.0.3 `safe_load` 通过且断言 11 个步骤名、顺序、两步基线的互补条件与命令、artifact 路径、无 BOM/CRLF；导出脚本逐字从 YAML 抽取后经 WSL bash 5.2.21 + Python 3.12.3 以按 2.5.1 result-ids 口径编写的 mutmut 桩实跑通过，产物 JSON 接 `node scripts/mutation-baseline.mjs` 实测：init 冻结 57.14（(3+1)/7）、check 持平退出码 0、killed 3→2 回归退出码 2；`node scripts/test_mutation_baseline.mjs` 31 用例回归全过。解析器、基线工具、豁免与 issue 工具均未改。`.vscode/tasks.json` 与 `templates/scripts/nightly-mutation-runner.sh` 的 py 基线「自备导出文件、缺文件跳过」边界未随本票改动（其余触发面缺口仍如实保留，调研报告 §7.1 不改）。README 与 AGENTS 指针未改（按夜跑闭环 M4 计划）。固定层未改。既有未跟踪目录 `.codegraph/` 未纳入、未删除。

本轮防腐检查记录：

- 检查范围：机器检查 P1、P2、P3、P4、P5、P8，共跑两次（开工、收尾登记行与本段写入后）。人工阅读：登记行更新只描述本票对 workflow 的行为变化，不冒充 tasks.json/runner 脚本已同步修复；头注「已知边界」如实说明 mutmut 2.x 无 JSON 导出子命令与 result-ids 组装口径；施工票字面命令（`mutmut results-export`）在钉定版本下不存在的事实与替代方案如实记录；既有登记段、历史验收段与历史未决项未被改写；无新的纪律决策。
- 依据版本：开工提交 `a3900574e9c9af73ebcbe80968b2a9857089682c`。收尾核对在包含本段的工作区；提交号与本段同一提交，写入时还没有。声明正文为 `docs/agents/doc-pairs.md`。命令为仓库根 `node scripts/check_doc_pairs.mjs`。开工检查 6/6 PASS、退出码 0（P4 links=65 failures=0，P5 agents=6 readme=8，P8 commands=generate,verify）。
- 处理结果：P1、P2、P3、P5、P8 为未发现差异。P4 为未发现差异（§3 登记行只改既有链接行的行内文字，未增删链接，本段不新增 Markdown 链接；写入后复跑 6/6 PASS、退出码 0，P4 links=65 failures=0）。检查器运行前后 `git status` 一致（除本轮模板与登记册改动及既有未跟踪目录外无变化）。workflow 的机读校验（YAML 解析、结构断言、导出→init/check 实测）由临时脚本与 WSL 实跑完成，长证据在系统临时目录，登记册不抄录。
- 未覆盖：workflow 与真实 mutmut 2.5.1 缓存的端到端联跑未做——本仓不装 mutmut、不运行闭环，属任务边界，CLI 行为以 2.5.1 源码核对与按源码口径的桩实跑为准；真实 GitHub Actions runner 上的运行未执行（不推送远端）；任意代码 diff 到文档段落的语义定位器未建设，也未运行。hook/CI 未接线、未运行。外部目标仓试用未授权，未开工。
- 未决：`.vscode/tasks.json` 的 check-baseline-py 与 `templates/scripts/nightly-mutation-runner.sh` 的 py 基线仍是「自备导出文件、缺文件跳过」口径，是否把 result-ids 组装方案同步到这两个触发面交维护者裁定；调研报告 §7.1 的缺口表述指工具链本身（无原生导出命令、baseline 不读缓存），语义仍成立，本轮未改。

2026-10-06（夜跑闭环 integration：本地 runner mutmut 失败裁决修复）：按施工票 fix-local-runner-mutmut-failures，修复 `templates/scripts/nightly-mutation-runner.sh` py 流水线步骤 1 对 `mutmut run` 非零退出的一刀切容忍——原实现 `if ! mutmut run` 只记 WARN 就放行，配置错误、基线测试没跑干净、中途崩溃与「存在存活变异体」不可区分，崩溃后还会带着上一轮的陈旧 `.mutmut-cache` 进入解析。改为就地裁决：(1) 起跑前在 --log-dir 落标记文件 `.mutmut-run-start-<pid>`，mutmut 输出经 tee 整体捕获到项目根 `.mutmut-run-output.txt`（与 `.mutmut-show-all.txt` 同落点口径）备查；(2) 非零退出且输出含 Python traceback → mutmut 中途崩溃、缓存可能残缺，报错退出并沿用 mutmut 退出码；(3) `.mutmut-cache` 缺失或 mtime 不严格晚于标记（`find -newer`，即 mutmut 本轮没写缓存）→ 报错退出：退出码非零时报真实执行/配置失败并沿用该退出码，退出码 0 时单独报「无新缓存」配置异常（如 paths_to_mutate 未命中）退出 1；(4) 缓存在场且新鲜时，非零退出才按存活/可疑变异体的预期输入记 WARN 放行。与 GitHub Actions 模板 continue-on-error 的口径差异在脚本注释如实写明（那边由后续导出/解析步骤硬失败兜底）；头注「流程与前置条件」py 行同步改写。测试套件（test_parse_mutmut.py 等）与其它触发面（workflow、tasks.json）未改。机读校验：`bash -n`（WSL Ubuntu bash 5.2.21）通过；shellcheck 0.10.0（官方静态二进制下载至系统临时目录，未装系统）零告警退出码 0；裁决冒烟以 mutmut 桩实跑六条路径（全杀 0、存活 1 + 新鲜缓存继续进解析且解析桩退出码 3 传出；退出 1 无缓存更新、退出 0 无缓存、退出 1 含 traceback、退出 7 四条失败路径分别以对应退出码中止且不进解析；起跑标记无残留；--help 0、非法 --lang 1 回归不破），harness 与逐路径输出在系统临时目录。工作区 LF 与 git 索引模式 100755 未变。同源清单由 `scripts/handoff_manifest.js generate` 生成，登记册不手抄哈希。README 与 AGENTS 指针未改（按夜跑闭环 M4 计划）。固定层未改。既有未跟踪目录 `.codegraph/`、`docs/reviews/2026-10-06-prompt-lean-tool-rich/` 未纳入、未删除。

本轮防腐检查记录：

- 检查范围：机器检查 P1、P2、P3、P4、P5、P8，共跑两次（开工、收尾登记行与本段写入后）。人工阅读：登记行与本段不把「真实 mutmut 崩溃实测」写成已发生（本仓未装 mutmut，失败语义以按 2.x 行为建模的桩实跑为准）；§3 登记行只改既有链接行的行内文字；既有登记段、历史验收段与历史未决项未被改写；无新的纪律决策。
- 依据版本：开工提交 `979b475`。收尾核对在包含本段的工作区；提交号与本段同一提交，写入时还没有。声明正文为 `docs/agents/doc-pairs.md`。命令为仓库根 `node scripts/check_doc_pairs.mjs`。开工检查 6/6 PASS、退出码 0（P4 links=65 failures=0，P5 agents=6 readme=8，P8 commands=generate,verify）。
- 处理结果：P1、P2、P3、P5、P8 为未发现差异。P4 为未发现差异（§3 登记行只改既有链接行的行内文字，未增删链接，本段不新增 Markdown 链接；写入后复跑结果见本段落盘后的记录，检查器运行前后 `git status` 一致）。脚本行为校验（bash -n、shellcheck、桩冒烟六路径）命令与长输出放系统临时目录，不在登记册抄录。
- 未覆盖：真实 mutmut 2.x 下的裁决未实测（本仓不装 mutmut，属任务边界；失败信号与缓存写入时机按 2.x 已知行为建模并以桩实跑验证）；mtime 同秒边角已写进脚本注释，未做专门构造测试；traceback 信号只覆盖 Python 层崩溃，非 traceback 形态的早期失败由缓存新鲜度校验兜底；任意代码 diff 到文档段落的语义定位器未建设，也未运行。hook/CI 未接线、未运行。外部目标仓试用未授权，未开工。
- 未决：延续上轮记录——`.vscode/tasks.json` 与本脚本的 py 基线「自备导出文件、缺文件跳过」口径是否同步 result-ids 组装方案，交维护者裁定；本票不改该边界。

2026-10-06（§9 讨论第一轮：participant-2 提示词落位）：按固定层 §9.5 与本册 §1，把 `docs/reviews/2026-10-06-prompt-lean-tool-rich/round-1/prompts/participant-2-prompt.md` 的占位内容替换为第一轮提示词（第二席）。正文由 `templates/round-1-template.md` 作两处代入得到：`{PARTICIPANT_NAME}`→`B`、`{HANDOFF_DIR}`→`C:\Users\jared\AppData\Local\Temp`。落盘 5271 字节、无 BOM、LF、68 行，与模板代入结果及工作区未跟踪的 `round-1/prompts/participant-b-prompt.md` 逐字节一致。席位映射按「1→a、2→b、3→c、4→d、5→e」的顺序假定：脚手架用数字编号，EXECUTION-GUIDE.md 与既有提示词用字母，仓内没有文件声明该映射，故记为假定而非已确认事实；如维护者另有映射，本行需改并重做代入。只填本席提示词：§9.3 第一轮要求各席互不可见，§9.2 主持人不代其他席位产出意见，其余四席提示词及其 result/evidence 仍为占位，未代填。本轮不改固定层、不改 setup skill、未在 issue #36 发言。核对 issue #36（`gh issue view 36`，state=OPEN）：其「判断标准」与「AGENTS.md 只保留最少核心约定」两处与提示词所引草案一致；控制台输出的部分中文字符不可读，仅据可读部分比对，未逐字校对全文。

本轮防腐检查记录：

- 检查范围：机器检查 P1、P2、P3、P4、P5、P8。人工阅读：本段只记录已发生的提示词落位与字节级核对，不把第一轮讨论结果、条文采纳或 `/lazypack-setup` 改动写成已发生；席位映射是假定而非已确认事实，已如实标注；既有登记段、历史验收段与历史未决项未被改写；无新的纪律决策。
- 依据版本：开工提交 `dfc1469`。声明正文为 `docs/agents/doc-pairs.md`。命令为仓库根 `node scripts/check_doc_pairs.mjs`，检查 6/6 PASS、退出码 0（P4 links=65 failures=0，P5 agents=6 readme=8，P8 commands=generate,verify）。
- 处理结果：P1、P2、P3、P4、P5、P8 均为未发现差异（本段未新增或改写任何 Markdown 内联链接，未改固定层正文、模板与入口文件；检查器运行前后 `git status` 除本轮提示词与登记册改动及既有未跟踪目录外无变化）。
- 未覆盖：其余四席（1、3、4、5）第一轮提示词及其 result/evidence 未生成，属第一轮互不可见下的正常未完成，不作已核对；EXECUTION-GUIDE.md 与本议题 README.md 的轮次链接仍为占位，本轮未更新（讨论未收束）；`docs/reviews/2026-10-06-prompt-lean-tool-rich/` 未在本册 §3 登记具体入口（按本册 §1 于讨论收束时登记），本段不新增登记行；仓库根 `round-1/`（5 份提示词副本）与 `.codegraph/` 未纳入、未删除；任意代码 diff 到文档段落的语义定位器未建设，也未运行。hook/CI 未接线、未运行。
- 未决：本议题脚手架用 `round-1/participant-1…5` 且无 `participants/` 子目录，而 EXECUTION-GUIDE.md 与本议题 README.md 描述的是 `round-1/participants/participant-a…e`，两套路径与编号是否统一交维护者裁定；席位字母与数字编号的映射（同上假定）待确认；工作区根 `round-1/` 与本议题目录下的提示词内容重复，是否保留、迁入或删除，按四步清理关卡须由维护者裁定，本轮不移动不删除。

2026-10-06（§9 讨论第一轮：participant-5 提示词落位）：按固定层 §9.5 与本册 §1，把 `docs/reviews/2026-10-06-prompt-lean-tool-rich/round-1/prompts/participant-5-prompt.md` 的占位内容替换为第一轮提示词（第五席）。正文由 `templates/round-1-template.md` 作两处代入得到：`{PARTICIPANT_NAME}`→`Participant 5`、`{HANDOFF_DIR}/issue36-s9-round1/`→`C:\Users\jared\AppData\Local\Temp\participant-5\issue36-s9-round1/`，与工作区既有 participant-1 提示词的代入口径一致（席位数字编号、每席独立临时目录，各席交付目录互不重叠，符合 §9.3 第一轮互不可见）。落盘 5297 字节、无 BOM、LF、68 行；与 participant-1 提示词仅第 1、64 行两处席位标识不同（Participant 1→Participant 5、participant-1→participant-5，各出现一次），其余逐字节一致；与模板代入结果逐字节一致，代入字节数与上一段记录的 5271 字节口径吻合（模板未变）。工作区状态说明：开工时发现上一段所记 participant-2 提示词落位已被还原为占位、participant-1 提示词已为填充态，两项变化均无对应提交与登记段（推定为维护者手动调整，本轮如实记录、不代改）；本轮按 participant-1 现行口径执行，与上一段 participant-2 记录的字母命名 + 共享临时目录口径不同，该历史记录保持原样未改写。只填本席提示词：§9.3 第一轮要求各席互不可见，其余席位（2、3、4）提示词及各席 result/evidence 仍为占位，未代填。草案引文与 issue #36 的一致性沿上一段核对结论，本轮未复核。本轮不改固定层、不改 setup skill、未在 issue #36 发言、未动 `templates/scripts/nightly-mutation-runner.sh` 的未提交在途改动与上一段未提交登记。

本轮防腐检查记录：

- 检查范围：机器检查 P1、P2、P3、P4、P5、P8（提示词落盘后运行一次，本段写入后复跑）。人工阅读：本段只记录已发生的提示词落位与字节级核对，不把第一轮讨论结果、条文采纳或 `/lazypack-setup` 改动写成已发生；工作区状态变化（participant-2 还原为占位、participant-1 已填充）如实记录且未改写上一段历史记录；既有登记段、历史验收段与历史未决项未被改写；无新的纪律决策。
- 依据版本：开工提交 `dfc1469`（亦为当前 HEAD）。收尾核对在包含本段的工作区；提交号与本段同一提交，写入时还没有。工作区另有非本轮所写的未提交改动（上一段登记与 `templates/scripts/nightly-mutation-runner.sh` 在途改动），本轮未触碰。声明正文为 `docs/agents/doc-pairs.md`。命令为仓库根 `node scripts/check_doc_pairs.mjs`。提示词落盘后检查 6/6 PASS、退出码 0（P4 links=65 failures=0，P5 agents=6 readme=8，P8 commands=generate,verify）。
- 处理结果：P1、P2、P3、P4、P5、P8 均为未发现差异（本段未新增或改写任何 Markdown 内联链接，未改固定层正文、模板与入口文件；检查器运行前后 `git status` 除既有未提交改动、本轮提示词与登记册改动及既有未跟踪目录外无变化）。
- 未覆盖：其余三席（2、3、4）第一轮提示词及其 result/evidence 未生成，属第一轮互不可见下的正常未完成，不作已核对；草案引文与 issue #36 正文的一致性本轮未复核（模板未变，沿上一段结论）；EXECUTION-GUIDE.md 与本议题 README.md 的轮次链接仍为占位，本轮未更新（讨论未收束）；`docs/reviews/2026-10-06-prompt-lean-tool-rich/` 未在本册 §3 登记具体入口（按本册 §1 于讨论收束时登记）；仓库根 `round-1/`（5 份字母版提示词副本，旧口径）与 `.codegraph/` 未纳入、未删除；任意代码 diff 到文档段落的语义定位器未建设，也未运行。hook/CI 未接线，未运行。
- 未决：上一段所记 participant-2 落位已被还原为占位，其未提交登记段是否补注或保留原样交维护者裁定，本轮未改；席位口径现已由 participant-1 与本轮落位统一为数字编号 + 每席独立临时目录，EXECUTION-GUIDE.md / README.md 的字母路径描述是否同步修订交维护者裁定；工作区根 `round-1/` 与本议题目录下提示词内容重复且为旧口径，是否保留、迁入或删除，按固定层 §3.4 四步清理关卡须由维护者裁定，本轮不移动不删除。

2026-10-06（夜跑闭环 integration：mutmut 退出码按位标志语义分类）：按施工票 fix-runner-mutmut-exit-classification，把 `templates/scripts/nightly-mutation-runner.sh` py 流水线对 `mutmut run` 退出码的裁决从「非零即存活预期 + traceback 兜底」细化为按 mutmut 2.x 位标志语义的显式分类。上游事实核对：施工票字面口径「0-2=成功/存活/超时预期、>=3=真实失败」与 mutmut 文档不符——下载 PyPI mutmut 2.5.1（`pip install "mutmut<3"` 现今解析到的最新 2.x；2.1.0 同口径）源码核对 `__main__.py` run --help 帮助文本与 `mutmut/__init__.py` compute_exit_code 实现：退出码是结果类别的按位或组合，0=全部杀死、位 1=致命错误、位 2=存活、位 4=超时、位 8=可疑（1..15 为任意组合，奇数即致命错误位置位；--CI 归并为 0/1）。照字面实现会把超时（4）、可疑（8）及其组合这类预期结果误判为执行失败而中止闭环，又会把退出 1 的 mutmut 自报致命错误（缓存可能残缺）当预期放行，与本票「区分预期结果与真实失败」的意图相反，故按真实语义实现并留痕。改动：(1) 新增 mutmut_exit_meaning 把位组合与 >=16 越界码翻译成人读类别（供 WARN 与报错引用）；(2) 裁决顺序：traceback 信号（保留为额外保险）→ 奇数退出码或 >=16 按真实执行失败中止（沿用 mutmut 退出码）→ .mutmut-cache 缺失/陈旧中止（不变）→ 0 与偶数组合放行，非零放行时 WARN 写明退出码类别；(3) 报错与 WARN 附类别，头注「流程与前置条件」py 行同步改写，注释写明 click 用法错误（退出 2，与存活同码）由新鲜度校验拦截区分。预期放行面实为 0 与 2..14 偶数（宽于票面 0-2 的字面，但不含票面误认为预期的 1）；真实失败面为奇数与 >=16（1 从放行改为中止，更正上轮基于已证伪口径的冒烟结论）。测试套件与其它触发面（workflow、tasks.json）未改。机读校验：bash -n（WSL Ubuntu bash 5.2.21）通过；shellcheck 0.10.0（复用系统临时目录官方静态二进制）style 级零告警；裁决冒烟以 mutmut 桩实跑 12 条路径（WSL bash 5.2.21）：0/2/4/6/10 + 新鲜缓存五条预期路径均继续进解析（解析桩退出码 3 传出，WARN 类别逐字核对）；1/3/7 奇数、16 越界、退出 2 无缓存更新（click 用法错误口径）、退出 0 无缓存、退出 1 含 traceback 七条真实失败路径分别以对应退出码中止且不进解析；起跑标记无残留；--help 0、非法 --lang 1 回归不破。harness 与逐路径输出在系统临时目录。工作区 LF 未变，git 索引模式 100755 未变。同源清单由 `scripts/handoff_manifest.js generate` 生成，登记册不手抄哈希。README 与 AGENTS 指针未改（按夜跑闭环 M4 计划）。固定层未改。工作区同时存在另一会话的未提交 §9 议题登记与提示词（`docs/reviews/2026-10-06-prompt-lean-tool-rich/`、`round-1/`），非本轮产物，未触碰、不纳入本票提交；既有未跟踪目录 `.codegraph/` 未纳入、未删除。

本轮防腐检查记录：

- 检查范围：机器检查 P1、P2、P3、P4、P5、P8（开工与收尾各跑一次）。人工阅读：§3 登记行 py 裁决描述与冒烟证据句改写后与本轮行为一致，上轮「存活退出 1 继续」的字面不再保留为现行行为描述；历史验收段与另一会话登记段未被改写；无新的纪律决策。
- 依据版本：开工提交 `dfc1469d091eeb5399d2871deacda3ea10132886`（亦为当前 HEAD）。收尾核对在包含本段的工作区；提交号与本段同一提交，写入时还没有。工作区含另一会话未提交的 §9 登记段与提示词，本轮提交不含其内容（登记册以「HEAD + 本轮改动」plumbing 暂存，工作区保留其全文）。声明正文为 `docs/agents/doc-pairs.md`。命令为仓库根 `node scripts/check_doc_pairs.mjs`。开工检查 6/6 PASS、退出码 0（P1 sha256 `619048d9602929e12d76fd10f561b897418b9881f7c13befb1121fcf5b5a9e26`，P4 links=65 failures=0，P5 agents=6 readme=8，P8 commands=generate,verify）。
- 处理结果：P1、P2、P3、P5、P8 为未发现差异。P4 为未发现差异（§3 登记行只改既有行的行内文字，不新增 Markdown 链接；收尾复跑 6/6 PASS、退出码 0，P4 links=65 failures=0）。固定层正文与 setup 快照为未发现差异（P1，本轮未授权改这两份文件）。
- 未覆盖：真实 mutmut 2.x 下的分类未实测（本仓不装 mutmut，属任务边界；退出码语义按 2.5.1 源码核对并以桩实跑验证）；mtime 同秒边角沿用脚本既有注释，未做专门构造测试；任意代码 diff 到文档段落的语义定位器未建设，也未运行。hook/CI 未接线、未运行。外部目标仓试用未授权，未开工。
- 未决：施工票字面「0-2 继续、>=3 中止」与 mutmut 2.x 位标志文档不符，本票按真实语义落地并在正文留痕，如需按字面口径回改由维护者裁定；GitHub Actions 模板与 `.vscode/tasks.json` 触发面的 mutmut 容忍口径（continue-on-error + 后续导出/解析硬失败兜底）未随本票对齐，是否对齐属后续票。

2026-10-07（夜跑闭环 M4：README 与登记册文档收口）：按施工票 documentation-updates，把夜跑闭环工具面补入对外导航并补齐本册缺口登记。README 目录表 scripts/ 行增列夜跑闭环五个工具（mutation-baseline.mjs、parse-stryker-report.mjs、parse_mutmut_report.py、create-mutation-issues.mjs、test_nightly_loop.mjs）与 fixtures 夹具指针；docs 表新增 quality-gates/nightly-mutation-loop.md 与 formats/ 契约集两行（README 均为反引号路径，不加链接）。本册 §3 新增四条登记行：scripts/test_nightly_loop.mjs、scripts/fixtures/sample-ts/、scripts/fixtures/sample-py/、quality-gates/nightly-mutation-loop.md；四个工具脚本、四个工具测试套件与四份格式契约的登记行已由各自施工轮写入，本轮逐条核对在册、不重复登记。端到端验证：`node scripts/test_nightly_loop.mjs` 22/22 步通过、退出码 0（ts 与 py 全路径、基线回归拒绝、豁免过滤、CLI 表面），夹具产出与夹具 README 记录一致（ts 15 存活/66.23、py 25 存活/39.02）。VAL-DOCS-010 的 architecture.md 属 mission 目录任务工件、不在本仓，本轮核对其在场且含组件与数据流描述。仓库内载荷的同源清单由 `scripts/handoff_manifest.js generate` 生成，登记册不手抄哈希。固定层未改。未跟踪目录 `round-1/`、`.codegraph/` 未纳入、未删除；另一会话在本册的未提交 §9 议题登记段先以 `git stash push -- docs/ARTIFACTS.md` 暂存，本轮按「HEAD + 本轮改动」提交，提交后 stash pop 恢复工作区全文，其内容未改写、不纳入本票提交。

本轮防腐检查记录：

- 检查范围：机器检查 P1、P2、P3、P4、P5、P8，共跑三次（开工、README 与 §3 登记行落盘后、收尾本段落盘后）。人工阅读：新登记行不把触发面模板、夹具或指引写成已在本仓运行夜跑闭环（模板与指引面向复制 scripts/ 后的目标项目，夹具运行产物不入库）；README 行只做导航摘要、不复制登记册边界；既有登记段、历史验收段与历史未决项未被改写；无新的纪律决策。
- 依据版本：开工提交 `9633824`。收尾核对在包含本段的工作区；提交号与本段同一提交，写入时还没有。工作区含另一会话未提交的 §9 议题登记段与提示词（`docs/reviews/2026-10-06-prompt-lean-tool-rich/`、`round-1/`），本轮提交不含其内容。声明正文为 `docs/agents/doc-pairs.md`。命令为仓库根 `node scripts/check_doc_pairs.mjs`。开工检查 6/6 PASS、退出码 0（P4 links=65 failures=0，P5 agents=6 readme=8，P8 commands=generate,verify）；登记行落盘后复跑 6/6 PASS、退出码 0（P4 links=69 failures=0，P5 readme=8）。
- 处理结果：P1、P2、P3、P5、P8 为未发现差异。P4 为未发现差异（§3 登记行新增四条 Markdown 链接，目标为本轮四个登记产物；登记行落盘后与收尾复跑均 6/6 PASS、退出码 0，P4 links=69 failures=0，P5 readme=8；本段不新增链接）。固定层正文与 setup 快照为未发现差异（P1，本轮未授权改这两份文件）。检查器运行前后 `git status` 一致（除本轮三处文档改动与既有未跟踪目录外无变化）。
- 未覆盖：夜跑闭环在真实触发面（GitHub Actions runner、cron/systemd、VS Code）上的端到端运行未执行——模板与指引面向目标项目，本仓不装 Stryker/mutmut 触发面，属任务边界，正确性以 test_nightly_loop.mjs 实跑、工具 --help 接口与夹具 README 记录为准；`docs/quality-gates/nightly-mutation-loop.md` 为主持者代填的既有文稿，本轮只登记未改写正文，其示例命令与脚本旗标的逐条语义核对未做（抽样与 --help 口径一致）；任意代码 diff 到文档段落的语义定位器未建设，也未运行。hook/CI 未接线、未运行。外部目标仓试用未授权，未开工。
- 未决：无新增未决。

2026-10-07（夜跑闭环 M4 验证：GitHub Actions workflow 模板模拟执行验证）：按验证特征 github-actions-integration-validation（VAL-CROSS-005），新增 `scripts/test_workflow_templates.mjs`。act 未安装且不引入容器依赖，采用验证契约允许的「测试仓库」等效路径：用 `scripts/fixtures/sample-{ts,py}` 夹具在系统临时目录组装测试仓库（夹具源 + 模板头注随迁脚本副本 + workflow 模板安装到 `.github/workflows/`），先做结构校验（PyYAML safe_load 语法解析、cron `0 2 * * *` + workflow_dispatch、permissions contents read + issues write、`hashFiles` 基线互补条件、`GH_TOKEN: ${{ secrets.GITHUB_TOKEN }}` 引用落位、upload-artifact@v4 name/path/if: always()/保留期、run 块引用的 scripts/ 脚本存在且与头注随迁清单集合相等、uses 动作白名单与 Node/Python 版本钉位），再以 Git for Windows bash（system32 的 WSL bash 显式拒绝）按 ubuntu runner 默认 `bash -e` 口径逐块执行 workflow 自身的 run 文本并断言退出码与产物：TS 路径 npm ci → npx stryker run（77 变异体、15 存活、66.23）→ 解析 → 基线 init（无 `--output` 默认落仓库根，验证该默认行为）→ check（hashFiles 判非空分支，同分 PASS）→ create-issues if/else 两分支（注入 `--dry-run`，含豁免过滤链路）→ artifacts 三路径逐一在场；py 路径 mutmut run（退出码 2 按位标志容忍，与 continue-on-error 口径一致）→ heredoc 导出结果 JSON（killed=16 survived=25 total=41，与夹具 README 记录一致；该段此前从未被真实执行过，test_nightly_loop 用 JS 复刻等价逻辑）→ show all + 缓存解析（25 存活、39.02）→ 基线 init/check → create-issues → artifacts 五路径在场。两模板未发现需要修复的问题：首轮两次失败均为验证脚本自身缺陷（队列文件按源码目录嵌套而检查只读顶层、豁免分支重跑未对齐 CI 全新 checkout 语义——工具按本轮分组重写、不追溯清理整组消失的旧队列文件），修正脚本后复跑通过，并已写入脚本注释。已知偏差在脚本头注如实声明：npm ci 追加 --dry-run（真实 ci 先删 node_modules 会破坏夹具 junction；--dry-run 校验 lockfile 同步）、create-issues 注入 --dry-run（本仓边界禁止开发期建真实 issue，workflow 头注亦写明配置期用 --dry-run）、actions/* 步骤以结构校验与等价断言覆盖（checkout=沙箱即检出结果、setup-*/upload-artifact=本机工具链实跑与产物在场）。豁免分支重跑前清空 `.mutation-queue/` 以对齐 CI 语义。`--lang ts|py|all` 选路径（默认 all），`--keep` 保留沙箱；退出码 0 全过 / 1 任一失败或被跳过。需要 PyYAML、Git for Windows、TS 夹具 node_modules 与 py 夹具 venv（mutmut 2.x，缺失时自动装配）。2026-10-07 实跑 ts 17/17、py 16/16 步通过（退出码 0；同日后续合规修复轮在 py 路径新增 pip install 步并复跑 ts 17/17、py 17/17，见文末 2026-10-07 条目）。mission 侧 services.yaml 增补 commands.test_workflows。README 目录表 scripts/ 行与 §3 登记行同步增列。固定层未改。未跟踪目录 `round-1/`、`.codegraph/` 未纳入、未删除。

本轮防腐检查记录：

- 检查范围：机器检查 P1、P2、P3、P4、P5、P8，共跑三次（开工、登记行与 README 落盘后、本段写入后收尾复跑）。人工阅读：新登记行与本段不把本地模拟执行写成真实 GitHub Actions runner 运行（偏差与容忍口径如实声明）；上一轮记录的未覆盖项「真实触发面端到端运行未执行」本轮以本地 run 块执行收窄了 workflow 部分，但不冒充该缺口已全部消除（真实 runner 与真实 gh 建 issue 仍未执行）；既有登记段、历史验收段与历史未决项未被改写；无新的纪律决策。
- 依据版本：开工提交 `0e1d49b6fec00d75c5eb45e2f59d03c44f710793`。收尾核对在包含本段的工作区；提交号与本段同一提交，写入时还没有。声明正文为 `docs/agents/doc-pairs.md`。命令为仓库根 `node scripts/check_doc_pairs.mjs`。开工检查 6/6 PASS、退出码 0（P4 links=69 failures=0，P5 agents=6 readme=8，P8 commands=generate,verify）。
- 处理结果：P1、P2、P3、P5、P8 为未发现差异。P4 为未发现差异（§3 登记行新增一条 Markdown 链接，指向本轮新建脚本；README 行为反引号路径不加链接；本段不新增链接。登记行落盘后复跑 6/6 PASS、退出码 0，P4 links=70 failures=0；收尾复跑结果见本段写入后记录）。固定层正文与 setup 快照为未发现差异（P1，本轮未授权改这两份文件）。检查器运行前后 `git status` 一致（除本轮脚本、两处文档改动与既有未跟踪目录外无变化）。workflow 验证的逐步输出由脚本自身打印汇总（ts 17 步、py 16 步），长输出不在登记册抄录。
- 未覆盖：真实 GitHub Actions runner 上的运行未执行（不推送远端，属任务边界；run 块以 Git for Windows bash -e 口径模拟，`actions/*` 托管步骤无本地等效物，以结构校验与等价断言覆盖）；真实 gh CLI 建 issue 未执行（--dry-run 边界，创建/去重路径由 test_create_issues.mjs 假 gh 离线覆盖）；npm ci 真实安装未执行（junction 保护）；任意代码 diff 到文档段落的语义定位器未建设，也未运行。hook/CI 未接线、未运行。外部目标仓试用未授权，未开工。
- 未决：无新增未决。

2026-10-07（夜跑闭环验证轮修复：py 夹具 mutmut 退出码包装器 + requirements.txt + workflow 模拟补 pip 安装步）：按验证特征 fix-python-fixture-workflow-compliance，补齐 py 夹具与 workflow 验证的两处契约缺口。其一，`scripts/fixtures/sample-py/` 新增 `run_mutmut.py`：mutmut 2.x 退出码是按位标志（位 1 致命错误、位 2 存活、位 4 超时、位 8 可疑），本夹具设计上稳定产出存活变异体、裸 `mutmut run` 以退出码 2 结束属预期，直接对接 CI 会误报失败；包装器按位裁决——干净跑完（0）与偶数退出码（存活/超时/可疑位、无致命位）一律归一化为 0，命中致命错误位（奇数）才透传原值非零；内部经 `sys.executable -m mutmut` 调用、stdout/stderr 原样透传。同目录新增 `requirements.txt`，与 pyproject.toml [dev] extras 同源（pytest>=7.0,<9、mutmut>=2.4,<3），供 py workflow 模板步骤 4 `pip install -r requirements.txt` 使用；夹具 README 同步更新目录结构、快速开始、包装器用法与退出码表、预期结果表（新增包装器行）。包装器归一化语义以桩 mutmut 模块离线验证 8 例通过（0→0、2→0、1→1、3→3、4→0、6→0、9→9、无参默认 run）。`scripts/test_nightly_loop.mjs` py 路径 mutmut-run 步改经沙箱内的 `run_mutmut.py` 包装器执行（runMutmutWrapper 与 runMutmut 同一套 venv 环境/超时约定），断言包装器退出 0 且缓存生成——VAL-FIXTURES-009「退出码 0」口径自此成立，非零即真实失败。其二，`scripts/test_workflow_templates.mjs` caseSimulatePyWorkflow 在 mutmut run 前新增「[py-wf] pip install (requirements.txt)」步：以 pyEnv 注入夹具 .venv 的 PATH 原文执行 workflow 步骤 4 的 Install dependencies run 块（pip/python 解析到 venv 内、不触全局，依赖已就位秒过），并断言夹具 requirements.txt 与 PY_DEV_DEPENDENCIES 逐项一致防清单漂移；脚本头注已知偏差段补记该执行口径。端到端复跑：`node scripts/test_nightly_loop.mjs` 22/22 步通过（退出码 0，py 路径 killed=16 survived=25 total=41、39.02 与夹具 README 一致）；`node scripts/test_workflow_templates.mjs` 27/27 步通过（退出码 0，py-wf 由 9 步增至 10 步）。§3 三条登记行（sample-py 夹具、test_nightly_loop.mjs、test_workflow_templates.mjs）同步更新。固定层未改。未跟踪目录 `round-1/`、`.codegraph/` 未纳入、未删除。

本轮防腐检查记录：

- 检查范围：机器检查 P1、P2、P3、P4、P5、P8 共跑两次（开工与本轮三处登记行落盘后）。人工阅读：本段与登记行不把包装器桩验证写成对真实 mutmut 致命崩溃路径的端到端覆盖（夹具确定性产出存活变异体，奇数致命位透传仅由桩验证与代码审读支撑）；workflow 模板本身未改动（包装器是夹具/E2E 层修复，workflow 仍以 continue-on-error 口径容忍存活变异体退出码）；既有登记段、历史验收段与历史未决项未被改写；无新的纪律决策。
- 依据版本：开工提交 `10fea99a22fbb8624e88c9874224117efdb94c08`。收尾核对在包含本段的工作区；提交号与本段同一提交，写入时还没有。声明正文为 `docs/agents/doc-pairs.md`。命令为仓库根 `node scripts/check_doc_pairs.mjs`。开工检查 6/6 PASS、退出码 0（P4 links=70 failures=0）；登记行落盘后复跑 6/6 PASS、退出码 0（本轮登记行只改文字未增链接，P4 links=70 failures=0）。
- 处理结果：P1、P2、P3、P5、P8 为未发现差异；P4 为未发现差异（本轮未新增 Markdown 链接，links=70 不变）。固定层正文与 setup 快照为未发现差异（P1，本轮未改这两份文件）。检查器两次运行前后 `git status` 差异仅为本轮改动（两份夹具新文件、三份脚本/README 改动、本册登记段）与既有未跟踪目录。
- 未覆盖：真实 mutmut 致命崩溃路径未在端到端中触发（夹具确定性产出存活变异体，fatal 分支由桩模块验证覆盖）；真实 GitHub Actions runner 与真实 gh 建 issue 未执行（沿用上一轮边界，本轮未触及）；包装器未接入 py workflow 模板本身（模板继续以 continue-on-error 容忍存活变异体退出码，属模板既有设计而非缺口）。hook/CI 未接线、未运行。
- 未决：无新增未决。
2026-10-07（夜跑闭环验证轮修复：端到端脚本 junction 安全与产物 schema 校验强化）：按验证特征 fix-e2e-script-safety-validation，收口 `scripts/test_nightly_loop.mjs` 两处。其一，清理安全：main 的失败清理路径（finally）在递归删除沙箱根目录前，先以新增 `unlinkJunctionsUnder` 深度优先摘除沙箱内 junction/symlink（成功路径 `cleanupSandbox` 同口径复用同一实现；Dirent 的 lstat 语义使悬空 junction 也被摘除，替代原 existsSync 判断会漏掉悬空链接的写法），删树后 canary 缺失即向 stderr 告警、不掩盖原失败。junction 摘除语义以独立临时夹具（运行后即删）验证四例：摘链接不动链接目标、canary 完好、悬空 junction 可摘且不抛错、目录缺失按 0 处理；另观察到本机 Node 直接递归删树亦未伤及目标，摘前置属纵深防御并顺带修复悬空链接缺口。其二，产物契约校验按各格式文档补齐完整 schema：`assertUnifiedReport` 增 timestamp ISO-8601 UTC 形状、id 词形/前缀与 tool 一致/报告内唯一、file 项目根相对 POSIX 路径、column ≥1 整数、mutationType §4 闭合枚举（25 值）、original/mutated 为字符串且不等，返回值增 tool/timestamp 供下游比对；`assertBaselineFile` 增 updated 时间戳形状、score [0,100]、killed/survived/total 整数范围（total ≥1）、killed+survived≤total 跨字段一致性；`readDryRunManifest` 增 tool/timestamp 入参并与统一报告逐值比对、generatedAt 形状且不早于报告时刻、input/exemptionsFile 类型、summary 五计数整数非负与 dry-run 零创建零跳过、staleExemptionIds 数组、issue 条目 file/title 模板/labels/queuePath/previewPath/status=dry-run/无 issue 编号，队列文件增 tool/timestamp 比对并复用同一 mutant 八字段断言（含文件内 id 唯一）。端到端复跑 `node scripts/test_nightly_loop.mjs` 22/22 步通过（退出码 0；先 ts 单路径 11/11，后全量 ts+py+CLI）。§3 test_nightly_loop.mjs 登记行同步更新。
- 检查范围：P1–P5、P8 已运行（`node scripts/check_doc_pairs.mjs`，6/6 PASS、退出码 0）；人工阅读核对登记册归属与更新触发（本票只改脚本正文与本册登记行，未新增链接）。长输出与独立临时夹具放系统临时目录，仓库内载荷同源清单由 `scripts/handoff_manifest.js generate` 生成（登记册不手抄哈希）。
- 依据版本：开工提交 `a2314d5fda4f13d7c1109b0aba46d3a1e8d36f74`。收尾核对在包含本段的工作区；提交号与本段同一提交，写入时还没有。声明正文为 `docs/agents/doc-pairs.md`。命令为仓库根 `node scripts/check_doc_pairs.mjs`。登记行改动落盘后与本段落盘后各复跑一次，均 6/6 PASS、退出码 0（P4 links=70 failures=0 不变），运行前后 `git status` 差异仅为本轮两份文件改动与既有未跟踪目录。
- 处理结果：P1、P2、P3、P4、P5、P8 均为未发现差异（登记行与本段不含 Markdown 链接，P4 目标集合不变）。
- 未覆盖：强化校验的拒绝路径（畸形产物被拒）未单独构造负例，正例由 22/22 实跑覆盖、拒绝语义以类型/范围/枚举断言实现为准；真实 GitHub Actions runner 与真实 gh 建 issue 未执行（本仓边界，沿既有轮次口径）；失败清理路径的摘 junction 未在真实中途失败中触发（以独立临时夹具等价验证 helper 语义，成功路径 canary 校验每轮实跑覆盖）。
- 未决：无新增未决。

2026-10-07（夜跑闭环验证轮修复：运营指引与现行工具、模板、格式契约对齐）：按验证特征 fix-operational-guide-accuracy，全面校正 `docs/quality-gates/nightly-mutation-loop.md`（v1.0 → v1.1，1004 → 1093 行）与仓库现状脱节的表述，scripts/ 与 templates/ 正文未动。①模板清单与 §3.2：systemd 路径由 `templates/systemd/nightly-mutation.*` 改为现行 `templates/config/mutation-testing.service`/`.timer`（user 级、无需 root），安装与操作改写为 `systemctl --user`/`journalctl --user` 旗标口径，补 `loginctl enable-linger`、ExecStart 旗标与 TimeoutStartSec 说明；②§1.3 前置条件补版本事实（Node ≥24、验证环境 v24.19.0；Python ≥3.8、验证环境 3.14.0；mutmut 固定 `pip install "mutmut<3"`；gh ≥2.87、验证环境 2.87.3），并修正 §2 手册锚点（补全「流程」「process」词干）；③§2.2 删除不存在的 `export_mutmut_results.py` 引用，改按 py workflow 模板步骤 6 口径文档化内联组装（`mutmut result-ids` 六类状态 → `mutmut-results-export.json`）与 `mutmut show all` + 缓存解析，全文基线输入统一为 `mutmut-results-export.json`；④§3.1 运行器配置由「编辑脚本顶部变量」改为 CLI 旗标口径（`--lang`/`--project-dir`/`--log-dir`/`--log-keep`/`--dry-run` 选项表）并补工具脚本随迁步骤，crontab 行与 `templates/config/crontab.example` 对齐；⑤§4 VS Code：模板路径改为本仓根 `.vscode/tasks.json`（`templates/.vscode/` 不存在），任务清单改为与现行 tasks.json 一致的 7 个真实 label，删除不存在的 Full Mutation Loop 任务，补 VS Code 原生无定时触发的调研结论；⑥§6.2 豁免 schema 由旧版 `mutants` 数组（comment/reviewedBy/reviewedAt/issueRef）替换为现行契约 `exemptions` 数组八字段（id/file/line/mutationType/reason/exemptedBy/exemptedAt/reviewRequired）并指向 `../formats/equivalent-mutants.md`；⑦§6.3 明确 `--exemptions` 为显式旗标（缺省不过滤，文件缺失/非法退出码 1），`--output` 澄清为清单 JSON 路径而非队列目录（队列恒写 `.mutation-queue/`），§7.2 队列文件示例改为现行 schema（去 mode/summary，加 tool/timestamp）；⑧§8 新增 8.9（cron/systemd PATH 与凭据环境）与 8.10（mutmut 3.x 无 `.mutmut-cache`）达 10 个场景，8.2 删除不存在的 `--force`（改为先删后 init 并显式提交留痕）、8.8 改为 results-export 输入口径，统一报告路径全文对齐项目根 `unified-mutation-report.json`；⑨§9 交叉引用修复全部相对链接（`../../README.md`、`../../scripts/*`、`../formats/*`）。验证：一次性临时脚本核对全文 14 条相对链接全部可解析、4 个 JSON 围栏块全部可解析、故障排查场景数 10、陈旧引用（export_mutmut_results、`--force` 旗标用法、templates/systemd、templates/.vscode、PROJECT_ROOT、旧报告路径、旧 label 等）零残留（唯一 `--force` 命中为「工具没有该旗标」的说明文字）；`node scripts/check_doc_pairs.mjs` 开工与本段写入后各跑，均 6/6 PASS、退出码 0。仓库内载荷同源清单由 `scripts/handoff_manifest.js generate` 生成至系统临时目录。固定层未改。未跟踪目录 `round-1/`、`.codegraph/` 未纳入、未删除。

本轮防腐检查记录：

- 检查范围：机器检查 P1、P2、P3、P4、P5、P8 共跑两次（开工与本段写入后收尾复跑）。人工阅读：本段与指引改动不把文档修正写成工具行为变更（九处均为指引对齐现行实现，脚本与模板正文未动）；既有登记段、历史验收段与历史未决项未被改写；§3 quality-gates/nightly-mutation-loop.md 登记行为概要口径（场景列表带「等」字），与新正文不冲突，未改写；无新的纪律决策。
- 依据版本：开工提交 `11d0a4071f22505af22efc4d0a914d512ffcb414`。收尾核对在包含本段的工作区；提交号与本段同一提交，写入时还没有。声明正文为 `docs/agents/doc-pairs.md`。命令为仓库根 `node scripts/check_doc_pairs.mjs`。开工检查 6/6 PASS、退出码 0（P4 links=70 failures=0，P5 agents=6 readme=8，P8 commands=generate,verify）；本段写入后复跑 6/6 PASS、退出码 0（本段不新增 Markdown 链接，P4 links=70 不变）。
- 处理结果：P1、P2、P3、P4、P5、P8 均为未发现差异（本轮未改登记册链接目标，未改 AGENTS/README）。固定层正文与 setup 快照为未发现差异（P1，本轮未改这两份文件）。检查器运行前后 `git status` 差异仅为本轮指引与本册登记段改动及既有未跟踪目录。
- 未覆盖：指引属「文档对齐」，未在真实触发面（GitHub Actions runner、cron/systemd、VS Code）复核（沿既有轮次边界，模板与脚本本身本轮未改动，以其各自既有验证轮实跑为准）；文中 YAML/INI/bash 示例片段未做机器语法解析（仅 JSON 围栏做了机器解析、链接做了存在性解析，bash/ini 以人工阅读与模板原文一致性为准）；任意代码 diff 到文档段落的语义定位器未建设，也未运行。hook/CI 未接线、未运行。外部目标仓试用未授权，未开工。
- 未决：无新增未决。

2026-10-07（夜跑闭环验证轮修复：py 夹具包装器退出码归一化收敛为 0/2）：按验证特征 fix-wrapper-exit-code-precision，把 `scripts/fixtures/sample-py/run_mutmut.py` 的 normalize_exit_code 从「偶数退出码（存活/超时/可疑位）一律归 0、奇数致命位透传」改为显式两值白名单——仅 0（干净跑完）与 2（存在存活变异体，本夹具的预期结果）归一化为 0，其余退出码（超时位 4、可疑位 8、致命位 1 及任意组合）原值透传。旧实现会把超时（4）、存活+超时（6）、可疑（8）等本夹具不该出现的形态折叠成成功退出，掩盖真实结果类别；新口径下非 0/2 即失败，类别不被吞掉。夹具 README 包装器一节的裁决表与预期结果注记同步改写（0/2 归 0，4/6/8 等偶数组合与奇数致命码均透传非零），`scripts/test_nightly_loop.mjs` runMutmutWrapper 注释同步（本仓其它触发面不动：workflow 模板 continue-on-error 与 runner 脚本位标志裁决有各自独立口径，不经该包装器）。验证：模块级桩断言 10 例（0→0、2→0、1→1、3→3、4→4、5→5、6→6、8→8、9→9、15→15）改前 3 例失败（4/6/8 被折叠为 0）、改后全过；桩 mutmut 子进程 6 例（无参默认 run 与 run×{0,1,2,4,6}）退出码全部符合预期；`python -m py_compile` 通过；`node scripts/test_nightly_loop.mjs` 22/22 步通过、退出码 0（py 路径经包装器归一化退出 0，killed=16/survived=25/total=41、39.02 与夹具 README 记录一致）。§3 两条登记行（sample-py 夹具、test_nightly_loop.mjs）同步更新，夹具登记行的桩验证例数句改写为现行 0/2 语义（模块级 10 例 + 子进程 6 例）。固定层未改。未跟踪目录 `round-1/`、`round-2/`、`.codegraph/` 未纳入、未删除。

本轮防腐检查记录：

- 检查范围：机器检查 P1、P2、P3、P4、P5、P8 共跑两次（开工与收尾本段落盘后）。人工阅读：两条登记行与 README 的包装器裁决描述改写后与新行为一致；mutmut 位标志语义描述（奇数致命位=执行失败）属 mutmut 事实，未被改写；历史实跑记录（22/22、16/25/41、39.02）未被改写；既有登记段、历史验收段与历史未决项未被改写；无新的纪律决策。
- 依据版本：开工提交 `1165076e0e2af7caa3dff522249d0778c051a6c9`（亦为当前 HEAD，开工时工作区无已跟踪改动）。收尾核对在包含本段的工作区；提交号与本段同一提交，写入时还没有。声明正文为 `docs/agents/doc-pairs.md`。命令为仓库根 `node scripts/check_doc_pairs.mjs`。开工检查 6/6 PASS、退出码 0（P4 links=70 failures=0，P5 agents=6 readme=8，P8 commands=generate,verify）。
- 处理结果：P1、P2、P3、P5、P8 为未发现差异。P4 为未发现差异（登记行只改既有行内文字、本段不新增 Markdown 链接，收尾复跑 6/6 PASS、退出码 0，P4 links=70 不变）。固定层正文与 setup 快照为未发现差异（P1，本轮未改这两份文件）。检查器运行前后 `git status` 差异仅为本轮四份文件改动与既有未跟踪目录。
- 未覆盖：真实 mutmut 非零透传路径（超时/可疑/致命位）未在端到端中触发（夹具确定性产出存活变异体，透传语义由桩模块模块级与子进程两级离线验证覆盖）；其余 mutmut 触发面（py workflow 模板 continue-on-error、runner 脚本位标志裁决、test_workflow_templates 直接跑裸 mutmut）有各自独立口径，本轮未改未复跑。hook/CI 未接线、未运行。
- 未决：无新增未决。

2026-10-07（夜跑闭环验证轮修复：端到端 schema 校验精度——五处闭合字段集与基线分数两位小数上限）：按验证特征 fix-e2e-schema-precision，收口 `scripts/test_nightly_loop.mjs` 产物契约校验。其一，闭合字段集（各格式契约 schema additionalProperties:false）：新增 `assertNoUnknownFields`（只拒未知字段，必填与类型仍由既有断言负责），断言补入统一报告顶层（REPORT_TOP_KEYS=tool/timestamp/mutants/score）、mutant 对象（MUTANT_KEYS 八字段，统一报告与队列两处共用）、基线文件顶层（version/updated/baseline）与 baseline 对象（score/killed/survived/total）及队列文件校验（readDryRunManifest 内，QUEUE_TOP_KEYS=version/file/tool/timestamp/issueNumber/mutants，issueNumber 为实跑可选、dry-run 不在场的既有断言不变）五处。其二，基线 score 增「最多 2 位小数」断言（基线契约 §4 生产者约束）：新增 `hasAtMost2Decimals`，×100 后与最近整数距离 ≤1e-9 判定（与既有分数比较容差同口径），87.654321 与全精度浮点（如 76.92307692307692）被拒、42.55/42.5/整数放行。其三，统一报告顶层 score 按契约 v1.1 从必填改为可选：出现时校验 [0,100]；统一报告省略 score 时 `assertBaselineFile` 跳过分数比对、其余断言照常（本仓两解析器在这两条端到端管线都会写出 score，实际不受影响）。为让拒绝路径可离线验证，脚本底部新增内部导出与 import 守卫（直接执行行为不变，--help 与未知 --lang 退出码实测不变），新增伴侣单测 `scripts/test_nightly_loop_validators.mjs`（14 用例 42 断言：五个表面的未知字段拒绝、score 精度边界、可选字段省略、score 出现时校验、字段集常量契约；队列文档以与调用点同一份 QUEUE_TOP_KEYS 直接对 assertNoUnknownFields 断言）。services.yaml（mission 目录）commands 新增 test_loop_validators。本册 §3 同步改写 test_nightly_loop.mjs 登记行校验描述、新增 validators 单测登记行。设计取舍：闭合字段集只校验端到端管线自己的产物——两解析器/基线/issue 工具产出恰为契约字段集，实跑通过即证明未误伤；基线两位小数上限与本仓 baseline 工具「显式分数原样保留」（VAL-BASELINE-012）不冲突——E2E 两条路径的输入（Stryker schema 报告、mutmut 缓存/导出）都不带显式分数，分数按检出口径 round2 计算（66.23/39.02），显式分数高精度只在直接喂统计对象或带显式分数的报告时出现，E2E 不含该输入形态。验证：`node scripts/test_nightly_loop_validators.mjs` 14/14 通过、退出码 0（TDD：用例先行，红灯为缺导出 SyntaxError）；`node --check scripts/test_nightly_loop.mjs` 通过；`node scripts/test_nightly_loop.mjs` 22/22 步通过、退出码 0（ts 统一报告 15 存活 score=66.23、py 25 存活 score=39.02，基线冻结同分、回归拒绝与豁免过滤场景照常）；`node scripts/test_nightly_loop.mjs --help` 退出 0、`--lang bogus` 退出 1。固定层未改。未跟踪目录 `round-1/`、`round-2/`、`.codegraph/` 未纳入、未删除。

本轮防腐检查记录：

- 检查范围：机器检查 P1、P2、P3、P4、P5、P8 共跑两次（开工与本段写入后收尾复跑）。人工阅读：本段与两条登记行改动不把单测覆盖写成端到端能力（validators 单测只覆盖拒绝与可选字段路径，端到端能力仍由 22 步实跑承担）、不把「score 可选」写成解析器已省略 score（两解析器仍写出，仅校验放行省略形态）；历史实跑记录（22/22、66.23、39.02）为复跑新证，未被改写；既有登记段、历史验收段与历史未决项未被改写；无新的纪律决策。
- 依据版本：开工提交 `3cae31d77d6dc1b25ebe59a41316b6da50a76ff1`。收尾核对在包含本段的工作区；提交号与本段同一提交，写入时还没有。声明正文为 `docs/agents/doc-pairs.md`。命令为仓库根 `node scripts/check_doc_pairs.mjs`。开工检查 6/6 PASS、退出码 0（P4 links=70 failures=0，P5 agents=6 readme=8，P8 commands=generate,verify）；本段写入后复跑 6/6 PASS、退出码 0（P4 links=71，新增 validators 登记行 1 条链接）。
- 处理结果：P1、P2、P3、P5、P8 为未发现差异（本轮未改这些声明的来源与目标）。P4 为未发现差异（登记行只改行内文字与新增一条登记行，链接均可解析，收尾复跑 6/6 PASS、退出码 0）。固定层正文与 setup 快照为未发现差异（P1，本轮未改这两份文件）。检查器运行前后 `git status` 差异仅为本轮改动（scripts 两份、docs/ARTIFACTS.md）与既有未跟踪目录。
- 未覆盖：validators 单测以纯函数直断校验器，未经 readDryRunManifest 全流程驱动队列闭合字段集（调用点语义同一份常量，端到端 22 步实跑覆盖正路径）；基线 score >2 位小数在真实管线中不可达（见设计取舍），拒绝路径仅由单测覆盖；manifest 顶层未加闭合字段集断言（契约权威是 create-mutation-issues.mjs 施工票而非已发布 schema 文档，超出本票范围）。hook/CI 未接线、未运行。
- 未决：无新增未决。

2026-10-07（夜跑闭环验证轮修复：运营指引 #37 引用与 §3.1 工具随迁清单补齐）：按验证特征 fix-guide-references-commands，修正 `docs/quality-gates/nightly-mutation-loop.md`（v1.1 → v1.2）两处。其一，§3.1 步骤 1 的工具脚本随迁 `cp` 命令补入 `parse_mutmut_report.py`：原命令只复制 TypeScript 三件，与紧邻注释列出的 Python 工具集不符（runner 脚本 py 路径实际调用该解析器），注释同步改写为「TypeScript：parse-stryker-report.mjs；Python：parse_mutmut_report.py；两种语言共用：mutation-baseline.mjs、create-mutation-issues.mjs」，复制集与 runner 逐步调用面一致；其二，删除全文四处 `(#37)` 占位标记（开头配套工具两行、§9 交叉引用两行）——解析器属 #38 施工票交付物，#37 是质检分层节奏，占位挂在解析器条目上不适用；§9 新增「质检分层节奏工单 #37」真实链接（GitHub issue URL）指向 #37，保持 #37（质检分层节奏）与 #42（变异测试运营手册）两类交叉引用在场且可解析。scripts/ 与 templates/ 正文未动。验证：指引 15 条交叉引用逐一核对——14 条相对链接机器检查全部可解析（临时脚本抽链，跳过围栏与反引号），GitHub issue URL 经 `gh issue view 37`（与 42）实查存在（均 CLOSED）；§3.1 复制命令在 WSL bash 对临时副本仓库实跑（mkdir/cp/chmod/ls，五个文件全部落位、退出码 0，临时目录即删）；四个工具 `--help` 退出码全 0；§3.1 运行器选项表与脚本实际旗标（`--lang`/`--project-dir`/`--log-dir`/`--log-keep`/`--dry-run`/`-h` 及 `MUTATION_LOG_DIR` 缺省）逐一核对一致；§1-§8 与附录引用的 `scripts/`、`templates/`、`.vscode/tasks.json`、`docs/formats/` 路径全部存在；`node scripts/check_doc_pairs.mjs` 开工与本段写入后各跑一次，均 6/6 PASS、退出码 0。固定层未改。未跟踪目录 `round-1/`、`round-2/`、`.codegraph/` 未纳入、未删除。

本轮防腐检查记录：

- 检查范围：机器检查 P1、P2、P3、P4、P5、P8 共跑两次（开工与本段写入后收尾复跑）。人工阅读：本段与指引改动不把文档修正写成工具行为变更（脚本与模板正文未动，`cp` 命令补齐只是指引对齐 runner 的实际调用面）；既有登记段、历史验收段与历史未决项未被改写；§3 `quality-gates/nightly-mutation-loop.md` 登记行为概要口径（交叉引用概述含 #37 质检分层节奏与 #42），修正后 §9 仍同时引用两者，登记行与新正文不冲突，未改写；无新的纪律决策。
- 依据版本：开工提交 `51c07fbb11cf9d86a31087cadf3390e849ed3e81`。收尾核对在包含本段的工作区；提交号与本段同一提交，写入时还没有。声明正文为 `docs/agents/doc-pairs.md`。命令为仓库根 `node scripts/check_doc_pairs.mjs`。开工检查 6/6 PASS、退出码 0（P4 links=71 failures=0，P5 agents=6 readme=8，P8 commands=generate,verify）；本段写入后复跑 6/6 PASS、退出码 0（本段不新增 Markdown 链接，P4 links=71 不变）。
- 处理结果：P1、P2、P3、P5、P8 为未发现差异（本轮未改这些声明的来源与目标）。P4 为未发现差异（本段与指引改动均不新增登记册 Markdown 链接，收尾复跑 6/6 PASS、退出码 0）。固定层正文与 setup 快照为未发现差异（P1，本轮未改这两份文件）。检查器运行前后 `git status` 差异仅为本轮两份文件改动与既有未跟踪目录。
- 未覆盖：#37 GitHub issue 链接为外网 URL，可解析性以 `gh issue view` 实查为准（2026-10-07 快照，issue 均 CLOSED），未在浏览器复核渲染；§3.1 复制命令实跑在 WSL bash 执行（文档目标面之一），macOS/Git-Bash 未复核；`bash -n`/shellcheck 未跑（宿主策略限制直接调用 bash，runner 模板本轮未改动，沿其既有验证轮结论）；指引未改动章节的 YAML/INI 片段本轮未做机器语法解析（沿上一轮 fix-operational-guide-accuracy 的验证结论）。任意代码 diff 到文档段落的语义定位器未建设、未运行。hook/CI 未接线、未运行。
- 未决：无新增未决。

2026-10-07（夜跑闭环验证轮修复：基线 score 精度判定改词法校验——1e-12 级微小分数回归）：按验证特征 fix-decimal-precision，收紧 `scripts/test_nightly_loop.mjs` 的 `hasAtMost2Decimals`。原 ×100 取近整 + 1e-9 容差的浮点口径会把 0.000000000001（×100 后距 0 仅 1e-10）与 42.550000000001（×100 后距 4255 仅约 1e-12）这类字面量误判为 ≤2 位小数；改为对 JSON 序列化文本（JSON.stringify 最短往返表示，与文件实际字面量逐字一致）做词法判定：整数放行、非数字与非有限值显式拒绝，其余按 `^-?(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d+))?$` 解析，科学计数法按指数换算十进制位数后判 ≤2，任何 >2 位小数的 JSON 表示（含 1e-12 形式）一律拒绝。配套回归：`scripts/test_nightly_loop_validators.mjs` 新增 caseTinyFractionPrecisionRegression（旧口径放过的 0.000000000001、5e-12、1e-14、42.550000000001 被拒；0.01/0.1/42.55/42.5/整数放行；基线 score 契约表面对两类字面量以「2 位小数」精度错误拒绝）。分数比较口径未动：统一报告与基线的分数一致性比对、baseline 工具门槛判定的 1e-9 浮点容差是另一件事，本轮不改。E2E 两条管线不受影响：两夹具输入不带显式分数，分数按检出口径 round2 计算（66.23/39.02），词法判定照常放行。验证（TDD：用例先行，红灯即 1e-12 被旧口径放行）：`node scripts/test_nightly_loop_validators.mjs` 改前 14/15（新增用例红）、改后 15/15、退出码 0（54 断言）；另一次性核对边界（NaN/Infinity 拒、-42.55 放行、-42.553 拒、1e21 整数放行、0.005 拒、1e-6/1.5e-7 拒）无误判；`node scripts/test_nightly_loop.mjs` 22/22 步通过、退出码 0（ts score=66.23、py score=39.02，基线回归拒绝与豁免过滤场景照常）。固定层未改。未跟踪目录 `round-1/`、`round-2/`、`.codegraph/` 未纳入、未删除。

本轮防腐检查记录：

- 检查范围：机器检查 P1、P2、P3、P4、P5、P8 共跑两次（开工与本段写入后收尾复跑）。人工阅读：本段与两处登记行改动只更新现行行为描述，历史轮次记录（含 fix-e2e-schema-precision 轮登记的容差口径）保留为当时记录、未改写；未把单测覆盖写成端到端能力（新用例只覆盖校验器纯函数与 assertBaselineFile 拒绝路径，管线正路径仍由 22 步实跑承担）；分数比较容差与 score 精度判定是两个概念，未混写；无新的纪律决策。
- 依据版本：开工提交 `cc59354d7146f79456ba0ab32b72b806ffe388dd`。收尾核对在包含本段的工作区；提交号与本段同一提交，写入时还没有。声明正文为 `docs/agents/doc-pairs.md`。命令为仓库根 `node scripts/check_doc_pairs.mjs`。开工检查 6/6 PASS、退出码 0（P4 links=71 failures=0，P5 agents=6 readme=8，P8 commands=generate,verify）；本段写入后复跑 6/6 PASS、退出码 0（本段与登记行改动不新增 Markdown 链接，P4 links=71 不变）。
- 处理结果：P1、P2、P3、P5、P8 为未发现差异（本轮未改这些声明的来源与目标）。P4 为未发现差异（登记行只改行内文字，未增删链接，收尾复跑 6/6 PASS、退出码 0）。固定层正文与 setup 快照为未发现差异（P1，本轮未改这两份文件）。检查器运行前后 `git status` 差异仅为本轮改动（scripts 两份、docs/ARTIFACTS.md）与既有未跟踪目录。
- 未决：无新增未决。

2026-10-07（#36 第一轮 Participant 2 席位执行）：按 `docs/reviews/2026-10-06-prompt-lean-tool-rich/round-1/prompts/participant-2.md` 执行 issue #36「提示词瘦、工具肥」固定层提案的第一轮独立评审，产出 `round-1/participants/participant-2/result.md` 与 `evidence.md` 两份真实意见。**该 `participants/` 目录与其下 participant-1/4/5 空目录于 2026-10-06 23:13 已存在，但开工时其下无任何文件；`participants/participant-2/` 为本轮新建，未覆盖任何已跟踪文件**；`round-1/participant-1..5/`（无 s）下已跟踪的 71 字节占位桩原样保留、未读内容、未改、未删。意见结论为**不同意草案原文、建议改写后采纳**：判断标准应从「违反是否产生强制后果」改为「判定对象能否被机器复核」；二分法改为含「按粒度切分」的三分；章节归属建议并入 §6 改写 6.1/6.3 而非新设 §11，理由是 §6.1「能写成闸门的纪律先写闸门，再写散文」已是同一原则，新章会违反 §1.4「每条纪律只活在一处」；另建议在 §4 表补一行「工具门禁配置」类别（§6.1 已在指示迁入 lint 配置，但 §4 无此行，§4.3 又判「册上查不到 = 未登记」）。本席位**未改** `docs/DECISIONS.md`、setup 快照、任何模板与 skill，未升版本号，未提交、未推送，未在 issue #36 发言；未代写 participant-1/3/4/5 与 `round-2/`、`round-3/` 的产物，未读其他参与者意见（§9.3 第一轮独立要求）。本轮另在第 3 节登记本议题一行，并如实写明该讨论**未收束、且无任何可用评审原文**（各席位产物与 `round-3/tally.md` 全部为 71 字节占位桩），故本议题**不是条文生效依据**。另发现根目录有未跟踪的 `round-1/`（participant-a..e 提示词）与 `round-2/scrutiny-round-2-issue-analysis.md`，命名体系（a–e）与本议题不同，疑似此前运行写错目录，本轮未纳入、未读、未删除。

本轮防腐检查记录：

- 检查范围：机器检查 P1、P2、P3、P4、P5、P8，共跑两次（开工与本段写入前收尾复跑）。人工阅读：本段与新登记行只描述本轮实际做过的动作，没有把「提交了评审意见」写成「讨论已收束」或「条文已修订」；没有把占位桩目录的存在写成有效产出；没有替维护者决定根目录 `round-1/`、`round-2/` 的去留；既有轮次记录未改写；无新的纪律决策（草案本身仍是提案，固定层未改）。
- 依据版本：开工提交 `a11464c`。收尾核对在包含本段的工作区，尚未提交。声明正文为 `docs/agents/doc-pairs.md`。命令为仓库根 `node scripts/check_doc_pairs.mjs`。开工 6/6 PASS、退出码 0（P1 sha256 `619048d9602929e12d76fd10f561b897418b9881f7c13befb1121fcf5b5a9e26`，P2 blob `b0bfa054107a9a4c18d8e64a500b4db9bae059bb`，P3 version `0.4.0`，P4 links=71 failures=0，P5 agents=6 readme=8，P8 commands=generate,verify）。本段写入前复跑仍 6/6 PASS、退出码 0，P4 links=72 failures=0（本轮新增 1 条登记链接，指向本议题目录）。
- 处理结果：P1、P2、P3、P5、P8 为未发现差异（本轮未改这些声明的来源与目标范围）。P4 为未发现差异（新增 1 条本议题登记链接，目标目录存在且非空，收尾复跑 6/6 PASS、退出码 0）。固定层正文与 setup 快照为未发现差异（P1，且本轮明确不改这两份文件）。检查器运行前后 `git status` 差异仅为本轮改动（两份 participant-2 产物、`docs/ARTIFACTS.md`）与既有未跟踪目录。
- 未覆盖：参与者 1/3/4/5 的产物、`round-2/`、`round-3/`（含 `tally.md`）仍为占位桩，本轮未代写、未读、未纳入，其真实性与完整性未核。根目录未跟踪的 `round-1/`、`round-2/` 未纳入本轮依据、未读、未删除。`docs/ARTIFACTS.md` 第 3 节全部登记行未逐行读完（只按需读取本议题相关行与本轮要改的行）。`skills/lazypack-setup/SKILL.md` 只读到第 4 步开头，剩余部分未读，相关结论已在 evidence.md 标注读取范围。issue #36 的 1 条评论未读。hook/CI 未接线、未运行；`check_doc_pairs.mjs` 与 `check_commit_msg.mjs` 本轮仍为手动运行。任意代码 diff 到文档段落的语义定位器未建设、未运行。草案的判断标准是否真能降低违规率无数据支撑，属经验问题，条文讨论无法裁定。未对任何目标仓开工。
- 未决：评审意见列出的 P1–P3 三项须维护者裁（工具未接线时纪律归属哪一层；setup 能否写工具配置与其 `tool-or-user` 原则的冲突；§9 是否进目标项目常驻入口），S1–S4 四项待 §9 第二轮收敛；S5（本议题留档 `participants/` 与 `participant-N/` 路径不一致）待维护者择一并同步移动 15 个已跟踪文件。`templates/CODING_STANDARDS.md` §1.1 与固定层 §6.1 的措辞同步属连带项，须待条文改写后处理，本轮未改。根目录未跟踪的 `round-1/`、`round-2/` 去留待维护者裁定。固定层条文本轮未改，issue #36 仍为 OPEN。**并发提醒**：本轮执行期间（2026-10-07 09:31–09:34）`round-1/participants/participant-3/` 出现两份产物，说明其他席位在并行执行；本轮未读其内容以守 §9.3 独立性。若多个席位同轮各改本册第 4 节，后写者可能覆盖先写者段落，收尾须由主持人合并核对。

2026-10-04（#31）：为固定层 §5.5「由提交生成」承诺补齐真实机制，选定方案 A（把 CHANGELOG 纳入 setup 产物）。新增派发工具 `skills/lazypack-setup/templates/changelog.mjs`（`init`/`check`/`release` 三子命令、`created|exists-kept|not-run|exec-failed` 与 `released|refused|format-pass|format-fail` 四态退出、临时文件原子写盘加写后读回）与判定口径唯一正文 `docs/agents/changelog-tool.md`；`templates/RELEASE.md` 变更记录行由「由提交历史自动编译生成」改为显式命令与发版触发时机；`templates/roles.md` 书记员行补随包机制表述；`SKILL.md` 增加 `CHANGELOG.md`/`scripts/changelog.mjs` 探测、播种写盘顺序与诚实报告事实；`docs/agents/doc-pairs.md` 新增 P9 表述-机制一致性声明并由 `scripts/check_doc_pairs.mjs` 实现。本仓 dogfood：`init` 播种骨架后 `release --version 0.4.0 --to v0.4.0 --date 2026-09-22 --tag v0.4.0 --repo-url …/lazypack-discipline` 将 31 条提交编译为 18 条用户可见条目写入 `CHANGELOG.md`（新增本仓对外变更记录），`check` 为 format-pass。固定层 `docs/DECISIONS.md` 与 setup 快照字节未改（§5.5 承诺由新机制支撑，条文表述与本实现一致）；§2.3「六类产物」枚举未改——`CHANGELOG.md` 与 `scripts/changelog.mjs` 为非受管播种件，不是第七类受管产物。沙箱矩阵 20/20 通过（新仓播种/幂等/人工保留/缺失 not-run/提交编译/同版本拒绝/降级拒绝/非 git/非法 UTF-8 无残留/人工条目保留/链接策略/五类结构负例/CRLF 保持/setup 步骤重跑幂等/双版本链接演进），证据目录 `lazypack-issue31-changelog-20261004`。未接 hook/CI。验收限于本机 Windows 与临时沙箱；完整 `/lazypack-setup` 访谈未实跑。

本轮防腐检查记录：

- 检查范围：机器检查 P1、P2、P3、P4、P5、P8、P9。人工阅读了 RELEASE/roles/SKILL.md 中 CHANGELOG 表述与机制一致性、登记行是否把播种写成自动生成、既有验收段有没有被改写。
- 依据版本：开工提交 `b6ebe25`。收尾核对在包含本段的工作区；提交号与本段同一提交，写入时还没有。声明正文为 `docs/agents/doc-pairs.md`。命令为仓库根 `node scripts/check_doc_pairs.mjs`。本段写入前检查器为 7/7 PASS、退出码 0（P1 sha256 `619048d9602929e12d76fd10f561b897418b9881f7c13befb1121fcf5b5a9e26`，P2 blob `b0bfa054107a9a4c18d8e64a500b4db9bae059bb`，P3 version `0.4.0`，P4 links=44 failures=0，P5 agents=6 readme=8 failures=0，P8 commands=generate,verify，P9 checks=5）。检查器运行前后 `git status` 一致。Node v24.19.0。
- 处理结果：P1、P2、P3、P5、P8 为未发现差异；P4 为未发现差异（登记行新增三个相对链接均解析有效，links=44 failures=0）；P9 为新实现项首次 PASS。固定层正文与 setup 快照为未发现差异（P1，本轮未改这两份文件）。写入本段后复跑仍为 7/7 PASS、退出码 0。
- 未覆盖：完整 `/lazypack-setup` 访谈式装配未在真实目标仓实跑（沙箱按其规定步骤模拟 CHANGELOG 段）；语义定位器未建设；hook/CI 未接线；`check` 对既有松散格式 CHANGELOG 的宽松度未做大规模样本；跨宿主（macOS/Linux）与 Windows 以外 shell 未验。
- 未决：固定层 §2.3 若要把 CHANGELOG 升为第七类受管产物须走 §9，本轮未改固定层。Issue #31 是否关闭由本票收尾评论与维护者判定为准。

2026-10-04（#32/#33 共同改进）：两个 Issue 的共同根因是交付报告缺少「用户体验与证据分层」结构——#32 是测试编排前置条件混入产品用户步骤，#33 是只对照控制逻辑未对照用户可见体验。落点判定为项目层：固定层 §7.5 已规定「交接只写亲自验证过的事实」，分层段落是该条文的报告形态操作化，按 §2.4 项目层默认值扩展，无需 §9。实现沿用 #31 随包模式：新增派发工具 `skills/lazypack-setup/templates/check_report_layers.mjs`（`init` 在报告末尾追加规范骨架、已存在返回 `exists-kept` 不重复追加；`check` 四态 `format-pass|format-fail|not-run|exec-failed`）与判定口径唯一正文 `docs/agents/report-layers.md`（一个统一段落覆盖两票：四个层标签 `product_user_flow|operator_or_maintainer_flow|test_harness_prerequisite|environment_limitation`、两轴状态 `control_logic_status|user_experience_status`、`reference_product|observed_difference|evidence|unverified_boundary`）。机器可判定规则含：无声称词豁免的缺段拦截、`product_user_step_count` 与 `product_user_flow` 行数一致、错层可疑词拦截（编排/环境词不得冒充用户步骤）、`aligned` 三前提（有参考产品、非静态证据、无未解决 in-scope 差异）、`ref=none` 时体验只能 `unverified|not-applicable`、unverified 状态下体验事实声称拦截、占位值按未填写判失败。`SKILL.md` 将校验器纳入非受管随包播种（存在即保留不覆盖）；`handoff-verification.md` §1 挂分层指针；`doc-pairs.md` 新增 P10 表述-机制一致性声明并由 `scripts/check_doc_pairs.mjs` 实现。固定层 `docs/DECISIONS.md` 与 setup 快照字节未改；未跟踪目录 `docs/reviews/2026-09-07-lazypack-harvest/` 未纳入、未删除。沙箱 12/12 场景通过（分层区分/前置条件不计用户步骤/控制-体验分轴/未验证不生成已对齐/仅静态不生成体验通过/缺参考产品报未验证/init 幂等/旧文不覆盖/四态区分/环境限制不冒充交互/否定表述豁免/in-scope 未解决拒 aligned），证据目录 `lazypack-followup-32-33-20261004`。未接 hook/CI。验收限于本机 Windows 与临时沙箱。

本轮防腐检查记录：

- 检查范围：机器检查 P1、P2、P3、P4、P5、P8、P9、P10。人工阅读了 report-layers.md 是否把「播种校验器」写成「报告已核验」、SKILL.md 新增句是否如实、登记行是否把结构合规写成语义真实、既有验收段有没有被改写。
- 依据版本：开工提交 `6dd7529`（#31 接入后的 HEAD）。收尾核对在包含本段的工作区；提交号与本段同一提交，写入时还没有。声明正文为 `docs/agents/doc-pairs.md`。命令为仓库根 `node scripts/check_doc_pairs.mjs`。本段写入前检查器为 8/8 PASS、退出码 0（P1 sha256 `ca41a963da97487dee4f95660777b1fc48126405502ed768f205debe2a2a12fd`，P2 blob `b0bfa054107a9a4c18d8e64a500b4db9bae059bb`，P3 version `0.4.0`，P4 links=46 failures=0，P5 agents=6 readme=8 failures=0，P8 commands=generate,verify，P9 checks=5，P10 checks=5）。检查器运行前后 `git status` 一致。Node v24.19.0。
- 处理结果：P1、P2、P3、P5、P8、P9 为未发现差异；P4 为未发现差异（登记行新增两个相对链接均解析有效，links=46 failures=0）；P10 为新实现项首次 PASS。固定层正文与 setup 快照为未发现差异（P1，本轮未改这两份文件）。写入本段后复跑仍为 8/8 PASS、退出码 0。
- 未覆盖：完整 `/lazypack-setup` 访谈式装配未在真实目标仓实跑（沙箱按其规定步骤模拟随包播种段）；语义定位器未建设；hook/CI 未接线；分层词表的误伤率未做大规模样本；跨宿主（macOS/Linux）未验；`check` 只判结构不判报告语义真实。
- 未决：#32/#33 是否关票由本票收尾评论与维护者判定为准；分层段落是否升格为固定层条文或第七类受管产物须走 §9，本轮未改固定层。

2026-10-04（#32/#33 v2 加固）：v1 沙箱复现的五个绕行缺口全部转为确定性修复——1) 产品步骤改标 `test_harness_prerequisite` 绕过计数（S02b）；2) 维护者发版步骤标 `product_user_flow` 虚增用户步骤（S09b）；3) 中性措辞把编排前置条件写进产品步骤、词表拦不住（S03b）；4) `unverified` 状态正文写「已对齐」不在旧 FACT_CLAIM 词表（S08d）；5) `control_logic_status: verified` 无控制逻辑证据（S13c）。修复：`check_report_layers.mjs` 升为 v2——必填字段扩为 12 个（新增 `harness_paths`、`maintainer_paths`、`layer_review_status`、`layer_review_basis`、`control_evidence`、`ux_evidence`），步骤表改 5 列并明确拒绝旧格式（`legacy-steps-table-format`），新增「双方步骤对照」小节，来源格逐项做仓内相对路径存在性检查与路径类归属判定，状态证据分轴（control_evidence/ux_evidence），声称扫描前剥离代码块/引用行/行内代码/成对引号、FACT_CLAIM 新增 `已对齐` 含控制逻辑行豁免。`report-layers.md` 同步为 v2 判定口径正文，新增「机器判定与人工审查分工」一节：机器只判 R1–R9 确定性规则，层标签是否属实、路径声明是否如实划分、来源是否真支撑该行、参考产品侧是否亲自观察、自由文本语义、引号豁免是否被滥用均归人工并记录在 `layer_review_status`/`layer_review_basis`，`aligned` 以 reviewed 为前提。P10 声明与 `check_doc_pairs.mjs` 的必需标记从十个扩为十六个。固定层 `docs/DECISIONS.md` 与 setup 快照字节未改；未跟踪目录 `docs/reviews/2026-09-07-lazypack-harvest/` 未纳入、未删除。五只旧格式夹具在 v2 下全部 format-fail（含 `legacy-steps-table-format`）。复核又修掉三类确定性问题：`./`、`.//`、`/./` 与大小写变体能绕过路径类（改为 posix 规范化 + 不区分大小写比较）；路径类条目拼错不报错（新增 `path-class-entry-missing`）；围栏代码块内的示例标题被当成真实段落（段落定位与 init 跳过围栏内行）。未接 hook/CI。验收限于本机 Windows；目标仓内 v1 副本存在即保留不覆盖，无自动升级通道。

本轮防腐检查记录：

- 检查范围：机器检查 P1、P2、P3、P4、P5、P8、P9、P10。人工阅读了 spec-v2 与实现逐条对应、report-layers.md 是否把结构合规写成语义真实、登记行措辞、既有验收段有没有被改写。
- 依据版本：开工提交 `023faab`。收尾核对在包含本段的工作区；提交号与本段同一提交，写入时还没有。声明正文为 `docs/agents/doc-pairs.md`。命令为仓库根 `node scripts/check_doc_pairs.mjs`。检查器运行前后 `git status` 一致。
- 处理结果：机器检查按本段写入后的复跑结果为准；本段不新增 Markdown 链接。固定层正文与 setup 快照为未发现差异（P1，本轮未改这两份文件）。
- 未覆盖：完整 `/lazypack-setup` 访谈式装配未实跑；v2 场景驱动器（58 个场景，含前轮 25 个回归与复核补充场景）只在本机临时证据目录运行，不进本仓；真实报告演练只在 xy-automation 隔离副本中进行，目标仓主工作区未接入；v2 校验器对真实报告的误伤率未做大规模样本；跨宿主未验；`check` 只判结构不判报告语义真实。
- 未决：#32/#33 是否关票由维护者判定为准；v2 是否升为受管产物或固定层条文须走 §9。

2026-10-10（维护轮修复：报告分层校验器写盘路径 + 判定口径同步 + 讨论材料登记）：接续上一轮改掉的六处文档-实现偏差，本轮处理对抗校验翻出的两条未修完缺陷与两条登记缺口。其一，`skills/lazypack-setup/templates/check_report_layers.mjs` 的 `init` 写盘路径收口：上一轮只修了读路径的普通文件判定，`fs.renameSync(tmp, abs)` 仍留在 try/catch 之外。实测（系统临时目录、`chmod 444` 的既有报告）HEAD 版本抛未捕获 `EPERM`、Node 打印原始栈、进程退出码 1，并在同目录残留 `<name>.report-layers-tmp-<pid>`；现把写入、写后读回核验与 rename 三步整体包进 try/catch，失败落 `exec-failed`(3) 并清理自己创建的 tmp，与 `changelog.mjs` 的 init 同口径。其二，读取阶段的未捕获异常收口，并据此补齐两份判定口径正文的四态与退出码表：`check_report_layers.mjs` 此前在普通文件判定之后直接 `fs.readFileSync`，目录之外的读取失败（如超过 Node 读取上限约 2 GiB 的普通文件、I/O 错误）会抛未捕获异常、打印 Node 原始栈、退出码 1，同样落在承诺的四态之外。现新增 `readReportFile()`（读取与解码的失败一律转成状态，不冒泡）与统一文案 `readFailureReason()`／`inspectFailureReason()`，`init` 与 `check` 都在读取前先分类：`stat` 失败（非 `ENOENT`/`ENOTDIR`，如符号链接环 `ELOOP`、权限错误）与读取失败（含 `ERR_FS_FILE_TOO_LARGE`）均落 `exec-failed`(3)；实测超 2 GiB 普通文件在 init 与 check 下均为 `exec-failed`(3)、stderr 0 字节、无栈（此前抛 `RangeError`、退出码 1）。`stat` 类失败用「路径无法查看」而不再复用「文件无法读取」——init 在这一步还没读该路径。同一轮把两份口径文档的表格补齐到实现口径：`docs/agents/changelog-tool.md` 的 init 行退出码 2 由「前置不满足（如 `--cwd` 非目录）」补为「`--cwd` 非目录或不存在，或目标路径缺失/不是普通文件」（上一轮的改动让 init 对目录路径从 HEAD 的 `exists-kept`(1) 变为 `not-run`(2)，实现 reason 为「`<path>` 不存在或不是普通文件（不自动创建）」，该行须补齐；同表 check 行与 release 行早已写明普通文件口径），三行的 `exec-failed` 栏并补入「目标 `stat` 或读取失败」；`docs/agents/report-layers.md` 的 `check` 与 `init` 两行按同一口径补齐——`not-run` 补「路径不是普通文件」，`exec-failed` 列全路径 `stat` 失败（如 `ELOOP`、权限错误）与读取失败（含超过约 2 GiB 的 `ERR_FS_FILE_TOO_LARGE`），`init` 一行另加写盘失败（写临时文件、写后读回核验或 `rename` 失败；失败时清理自己创建的临时文件、不留半成品）。其三，按维护者裁定把 `docs/proposals/` 归入 §9 讨论材料类：§1 归属表该行同时命名 `proposals/` 与 `reviews/`，§3 补登记 `proposals/` 集合入口、issue-71 提案与（补登记）issue-29 提案，本轮又补登记 `docs/research/recipe-interaction-patterns.md`，并按能确证的范围为 `reviews/` 留档补两条专项行（`2026-01-07-commit-footer-semantics`、`2026-09-05-lazy-setup`）。该分类落点属**项目层**：登记册自述落实固定层 §4、§7 的本仓落点，固定层 §4 表已把研究笔记定在 `docs/research/`，本条未改固定层。其四，去掉三处已经漂移的硬计数——`doc-pairs.md`「七个编号」、`freshness-check.md`「这六条对子」、本册「不复述六条声明」——改为不写数字的表述。其五，两类既有边界分开陈述：Windows 保留设备名（`NUL`/`CON`）在 init 下会被 Node 建成真实文件并返回 `created`，行为随宿主而定，本轮只在口径文件 `docs/agents/changelog-tool.md` §1 如实声明该边界，未做代码层规避；两个模板不提供 `--help` 则**未**在口径文件中声明（`docs/agents/` 与 `skills/` 全目录检索 `--help` 零命中），本轮只在未决事项第 ③ 条如实记录，未改代码。

本轮防腐检查记录：

- 检查范围：机器检查 P1、P2、P3、P4、P5、P8、P9、P10（编号照抄检查器输出）。人工阅读的语义问题：目标有没有被写成已经交付（本轮只同步口径文字与登记行，不把写盘修复写成工具已接门禁）；历史记录有没有被改写（`docs/agents/report-layers.md` 与登记册既有段落保持当时记录）；有没有出现新的决策（`proposals/` 归类与 `reviews/` 补登记均为项目层登记动作，固定层未改）。
- 依据版本：开工提交 `d142ce2`。收尾核对在包含本段的工作区（尚未提交，故不写提交号）。声明正文为 `docs/agents/doc-pairs.md`。命令为仓库根 `node scripts/check_doc_pairs.mjs`。Node v24.19.0。本段写入前工作区已含上述七处文件改动，检查器 8/8 PASS、退出码 0（P1 sha256 `03daa315f189b32b3e8e3758678b60c6321b9ed5c80fc231618c3b0308b20ff7`，P2 blob `6f537b1ef390cbbfa9cea245fc615cb5f727fe2b`，P3 version `0.7.0`，P4 links=87 failures=0，P5 agents=7 readme=8 failures=0，P8 commands=generate,verify，P9 checks=5，P10 checks=5）。
- 处理结果：P1、P2、P3、P4、P5、P8、P9、P10 均为**未发现差异**。逐条依据：八条在收尾复跑中均为 `PASS`，且同一行没有 `declaration=`，符合 §3.3「检查已经运行，该检查方式下来源与目标一致」——P1/P2/P3 的来源是固定层与其快照、模板标识、版本字符串，本轮未动这些路径；P4/P5 的来源是本册与两个入口文件，本段与两条登记行改动新增多条 Markdown 相对链接（`proposals/` 入口、两条提案登记、两条 `reviews/` 专项行、`research/recipe-interaction-patterns.md`），收尾复跑仍为 `P4 links=87 failures=0`、`P5 agents=7 readme=8 failures=0`，抽取 99 条、检查 87 条、跳过 12 条，新链接目标均存在且非空；P8 抽取交接指引全部 `### 2.x` 与 `handoff_manifest.js` 实现双向比对一致，本轮未动这两份。P9 与 P10 的目标范围含本轮改动的文件（两个模板与两份口径文档），**本轮改动其目标范围内文件后复跑仍 PASS、无 `declaration=`**，故按 §3.3 记未发现差异；不改记「已同步」，是因为 §3.3 的「已同步」要求发现差异并在该条处理权限内改了唯一权威位置，而本轮改动是让口径正文追上已落地的实现行为，不是发现并修复声明本身不一致。固定层正文与 setup 快照为未发现差异（P1，且本轮未授权改这两份文件）。检查器运行前后 `git status` 一致（除本轮七处改动外无变化；本轮曾从仓库根误跑一次参数形态不对的调用，未写盘、`git status` 无新增）。
- 未覆盖范围：完整 `/lazypack-setup` 访谈式装配未在真实目标仓实跑；语义定位器未建设、未运行；`scripts/` 下其他工具本轮未跑；跨宿主（macOS/Linux）未验；两个模板派发到目标仓后的端到端行为未验（本仓不装 Stryker/mutmut、不跑闭环）。`docs/reviews/` 其余留档与未登记旧材料的权威性未逐项核实，沿用登记册既有口径。
- 未决事项：①Windows 保留设备名（`NUL`/`CON`）在 init 下会被 Node 建成真实文件并返回 `created`，行为随宿主而定，本轮只在口径文件 `docs/agents/changelog-tool.md` §1 声明该边界，未做代码层规避；`docs/agents/report-layers.md` 未写该边界（其校验器仍按同样 `fs.stat` 语义判定，风险同源）。②两个模板都不提供 `--help`（实测均为 `exec-failed`(3)，与 HEAD 相同，非本轮引入），是否补齐未定。③登记册与关系声明的检查器仍未接 hook/CI，本轮未接线。④R2 的 `DECISIONS.md 0.2.0` 历史版本记录仍未补入固定层：现行版本历史同时省略 0.3.0 与 0.4.0，单独补 0.2.0 会制造不完整的历史印象；R3 的研究日期与来源快照范围均保留现状，未凭提交日期推断正文事实。

本轮的机器命令原文与实际输出、写盘缺陷的 HEAD/工作区对照复现与新版本对照，落在系统临时目录 `lazypack-discipline-freshness-check-20261010/`（`check-doc-pairs-before.txt`、`check-doc-pairs-after.txt`、`git-status.txt`、`repro-*.txt`）。仓库内载荷的同源清单由 `scripts/handoff_manifest.js generate` 生成，落在该临时目录的 `handoff-manifest-final/`（`manifest.json` 与 `table.md`），并已用 `verify` 对当前工作区自验通过（退出码 0、无 mismatches）。同目录下的旧清单 `handoff-manifest/` 已被本轮取代：它生成于本变更集前三轮落盘之前，此后 `docs/ARTIFACTS.md` 与 `docs/agents/changelog-tool.md`、`docs/agents/report-layers.md`、`skills/lazypack-setup/templates/check_report_layers.mjs` 又各有改动，事后核对这 4 个路径的 SIZE 与 SHA256 双双失配（`verify` 退出码 1），不再声称与本轮同源。登记册不手抄同源清单中的任何哈希。

本轮续记（2026-10-10，接续交接裁定）：当前登记册行已改为如实反映 `docs/reviews/2026-09-07-lazypack-harvest/` 在工作区与 Git 树均不存在；历史段落保留其当时记录，未回写历史。R2 不补 `DECISIONS.md` 的 0.2.0：现行版本历史同时省略 0.3.0 与 0.4.0，单补一个旧版本会制造不完整的历史印象；R3 不凭提交日期推断研究正文日期，继续保留登记行已写明的 2024 占位疑点与 v0.1.0 快照边界。

本轮续记的收尾核验：`node scripts/check_doc_pairs.mjs` 为 8/8 PASS，退出码 0（P4 links=88 failures=0，P5 agents=7 readme=8；P1/P2/P3/P8/P9/P10 均 PASS）；两个模板 `node --check` 均退出 0，`git diff --check` 无输出。针对本轮边界的临时目录冒烟覆盖 CHANGELOG 缺失目标创建（0、stderr 0）、CHANGELOG 目录 init/check（2、stderr 0）、report-layers 缺失报告 init（2、stderr 0）、非法 UTF-8 check（3、stderr 0）与目录 check（2、stderr 0）。
本轮续记的同源清单：在系统临时目录新生成 `lazypack-manifest-continued-final-20261010/`，`generate` 与 `verify` 均成功，核对 7/7 文件且摘要表通过；交接文件所列旧清单目录仅对应前一状态，不再作为本轮当前载荷。

2026-10-15（#68）：§9 讨论规程升到 v1.2：输入材料不得用路径引用，只允许交付输出目录用绝对临时路径；自包含理由改为讨论独立性与可移植；主持人自查改为逐份核验，并核对实际日期与存档目录；辅助正则只做初筛。v1.1 的错误日期加注不改写。固定层未改。文档防腐记录：检查范围 P1、P2、P3、P4、P5、P8、P9、P10；依据版本 开工 8b70a59（原记分支提交 fa65056，压缩合并后不可达，改记主线基点）/ 收尾 工作区（本段与收尾核对同一提交，写入时尚无提交号），声明文件 `docs/agents/doc-pairs.md`，命令 `node scripts/check_doc_pairs.mjs`；处理结果 P1 未发现差异、P2 未发现差异、P3 未发现差异、P4 未发现差异、P5 未发现差异、P8 未发现差异、P9 未发现差异、P10 未发现差异；未覆盖范围：未用真实一轮讨论的提示词复验；未决事项：是否为提示词生成增加检查脚本，待真实复验后再定。

2026-10-15（#69）：setup 3.A 留存澄清改为强制集合选择：多选控件下三维度各自独立勾选，`decisions-only` 与 `暂不配置` 分列；无多选控件时一次自由文本问答；混选与跳过记 `pending`；勾选 raw_qa 不放宽授权约束。3.B 的重复段落改为指向 3.A。选择样例放在 `references/verification.md` §5，是判定口径，不是自动化测试。固定层未改。文档防腐记录：检查范围 P1、P2、P3、P4、P5、P8、P9、P10；依据版本 开工 ba7653e（原记分支提交 43fe8b6，压缩合并后不可达，改记主线基点）/ 收尾 工作区（本段与收尾核对同一提交，写入时尚无提交号），声明文件 `docs/agents/doc-pairs.md`，命令 `node scripts/check_doc_pairs.mjs`；处理结果 P1 未发现差异、P2 未发现差异、P3 未发现差异、P4 未发现差异、P5 未发现差异、P8 未发现差异、P9 未发现差异、P10 未发现差异；未覆盖范围：未在真实宿主运行 `/lazypack-setup`，多选控件实际呈现未验证；未决事项：#70 raw_qa 存储位置另行处理。

2026-10-15（#75）：`scripts/check_commit_msg.mjs` 的词表定位从「`5.1 ` 开头恰好一行」改为「§5.1 节（`5.1` 及其 `5.1.x` 子条款开头行）中带「N 个（`…`）」计数词表的行恰好一行」，恢复默认模式对固定层 0.7.0 现行布局（词表在 `5.1.1` 行）的可抽取性，旧布局 `--rules` 文件向后兼容；失败原因写明命中的行数。判定口径正文 `docs/agents/commit-msg-check.md` 同步措辞（§5.1 节）。新增 `scripts/test_check_commit_msg.mjs` 断言驱动回归（9 例，本节 §3 已登记）。固定层未改。文档防腐记录：检查范围 P1、P2、P3、P4、P5、P8、P9、P10；依据版本 开工 c0a6cb4 / 收尾 工作区（本段与收尾核对同一提交，写入时尚无提交号），声明文件 `docs/agents/doc-pairs.md`，命令 `node scripts/check_doc_pairs.mjs`；处理结果 P1 未发现差异、P2 未发现差异、P3 未发现差异、P4 未发现差异、P5 未发现差异、P8 未发现差异、P9 未发现差异、P10 未发现差异；未覆盖范围：未接 hook/CI，检查器仍手动运行；`commit-msg` 真实钩子接线不在本轮；未决事项：无。

2026-10-15（#73/#74 审查跟进）：处理 Codex 对 #73/#74 的七条审查意见并补一处分发模板缺口。留存语义统一为「用户明确回答『暂不配置』才算 `unconfigured`；宿主跳过、拒答、未答、超时均为 `pending`，不写策略」；勾选 `raw_qa` 但未给出经授权的私有存储位置（仓外安全引用别名，或私有仓内规范相对路径）时同轮只追问一次：给出位置按 `dimensions`/`paths`/`visibility` 结构记录、确认不留存按其余维度照常记录（raw_qa 为唯一勾选时回到集合选择）、追问无应答整题 `pending` 零写入；仓外别名在会话未获授权映射时记 `unbound`、不写材料，仓内私有相对路径无需会话映射。宿主多选仅在能列出 `ideas`/`minutes`/`raw_qa`/`decisions-only` 四个独立项时使用，`暂不配置` 容量允许列为第五项、否则走自由填写栏，两项皆不满足按不支持多选降级。§9 讨论规程升 v1.3：隔离执行器写明「能写盘则写交付目录、不能则按 `=== 文件：<文件名> ===` 标记逐文件分节回复、经维护者整段转交后由主持人切分保存，缺节重发不补写」两条通道；「待创建」仅限本轮新建的提示词与输出目录，被引用的前轮/既有存档必须已存在；会议目录与 session-id 在准备阶段锁定，宿主当前日期只用于本轮标题与署名。第二、三轮审查再统一限定语为「经授权的私有存储位置」与 `dimensions`/`paths`/`visibility` 结构措辞、明确拒答非「暂不配置」为 `pending`、回复通道改为维护者整段转交、主持人切分保存、合并 P1/P11 检查实现为共用函数；第四轮把 raw_qa 写盘门禁按 `private-storage`/`private-repo` 分支（仓内相对路径以仓库本身为私有为前提、无法核实为私有则不写盘并按缺位置处理），并去掉回复转交与提示词转发的时机绑定；第五轮把 `private-repo` 分支套用到 §4.6–§4.8 组合模式（含 raw_qa 的三个混合模式与 raw-qa 一致分支），并补充回复分节标记的防碰撞规则（文件内容不得出现同形独立标记行）。`skills/lazypack-setup/templates/section9-discussion-protocol.md` 与规程正文同步为字节一致，新增 P11 声明与检查器实现（与 P1 同形）。本册 #68/#69 段的开工基点改记主线合并基点并加注说明。固定层未改。文档防腐记录：检查范围 P1、P2、P3、P4、P5、P8、P9、P10、P11；依据版本 开工 872204a / 收尾 工作区（本段与收尾核对同一提交，写入时尚无提交号），声明文件 `docs/agents/doc-pairs.md`，命令 `node scripts/check_doc_pairs.mjs`；处理结果 P1 未发现差异、P2 未发现差异、P3 未发现差异、P4 未发现差异、P5 未发现差异、P8 未发现差异、P9 未发现差异、P10 未发现差异、P11 已同步；未覆盖范围：未在真实宿主/真实讨论中复验。

2026-10-15（#78）：新增 Factory Droid 第三方 AI 审查两个 workflow：`droid.yml` 只保留 PR 上下文触发（issue_comment 限 PR、review 与 review_comment 限本仓分支），`droid-review.yml` 自动审查限非 draft 且本仓分支的 PR；action 固定到 v10 提交 `ec767fc`。固定层未改。文档防腐记录：检查范围 P1、P2、P3、P4、P5、P8、P9、P10、P11；依据版本 开工 dd79d9f / 收尾 工作区（本段与收尾核对同一提交，写入时尚无提交号），声明文件 `docs/agents/doc-pairs.md`，命令 `node scripts/check_doc_pairs.mjs`；处理结果 P1 未发现差异、P2 未发现差异、P3 未发现差异、P4 未发现差异、P5 未发现差异、P8 未发现差异、P9 未发现差异、P10 未发现差异、P11 未发现差异；未覆盖范围：Droid 实际审查效果待 PR 运行验证。

2026-10-15（Qoder workflow 加固）：`qoder-assistant.yml` 的 Build Arguments 步骤原在 `run:` 中直接插值评论正文等字段，公共仓任意用户可注入 shell；改为全部值经 `env` 传入、`run:` 内零 `${{ }}`，`GITHUB_OUTPUT` 改用随机分隔符；`if` 增加 `OWNER`/`MEMBER`/`COLLABORATOR` 门禁；两个 workflow 的 checkout 均 `persist-credentials: false`，`QoderAI/qoder-action` 固定到 `0881d27`（v0/v0.1.0-beta.3）；`qoder-code-review.yml` 增加本仓分支限制。本地用含 `$(...)`、反引号、`EOF` 行的恶意正文模拟 Build Arguments：无命令执行，正文逐字落入输出块、随机分隔符完整。固定层未改。文档防腐记录：检查范围 P1、P2、P3、P4、P5、P8、P9、P10、P11；依据版本 开工 63a6eb6 / 收尾 工作区（本段与收尾核对同一提交，写入时尚无提交号），声明文件 `docs/agents/doc-pairs.md`，命令 `node scripts/check_doc_pairs.mjs`；处理结果 P1 未发现差异、P2 未发现差异、P3 未发现差异、P4 未发现差异、P5 未发现差异、P8 未发现差异、P9 未发现差异、P10 未发现差异、P11 未发现差异；未覆盖范围：Qoder 实际运行效果以本 PR 观测为准。

2026-10-15（Qoder CN 审查）：官方 `QoderAI/qoder-action` 硬编码国际站 token 交换端点（qoder.com），国内版账号经 `qoder.cn` 交换返回 403（not supported on cn surface），官方 Action 路线在国内账号下不可行；删除 `qoder-assistant.yml` 与 `qoder-code-review.yml`，新增 `qodercn-review.yml` 改为直接运行国内版 CLI（`@qodercn-ai/qoderclicn@1.1.65`，`QODERCN_PERSONAL_ACCESS_TOKEN` 环境变量鉴权）。安全模型：PR diff 为不可信输入，CLI 步骤禁用全部工具（`--tools ""`）、在空 cwd 与空 config-dir 中运行、环境内不含 GitHub 令牌，diff 与标题/描述全部经环境变量与文件/stdin 传入，`run:` 内不插值用户可控值；评论发布为独立步骤，凭 `GH_TOKEN` 以 `github-actions` 身份按 `<!-- qodercn-review -->` 标记原位更新；仅本仓分支非 draft PR 触发。固定层未改。文档防腐记录：检查范围 P1、P2、P3、P4、P5、P8、P9、P10、P11；依据版本 开工 cdc4453 / 收尾 工作区（本段与收尾核对同一提交，写入时尚无提交号），声明文件 `docs/agents/doc-pairs.md`，命令 `node scripts/check_doc_pairs.mjs`；处理结果 P1 未发现差异、P2 未发现差异、P3 未发现差异、P4 未发现差异、P5 未发现差异、P8 未发现差异、P9 未发现差异、P10 未发现差异、P11 未发现差异；未覆盖范围：实际审查效果以本 PR 运行观测为准。首轮运行后跟进：PR diff 改用三点语法（`BASE...HEAD`，从分叉点算起，避免 main 前进后混入无关基线改动）；审查正文按字节截断（`head -c 60000` + `iconv -c` 丢弃被切断的 UTF-8 尾序列，附截断注记），避免 60000 字符上限在中文场景下超出 GitHub 65536 字节限制。第三轮：diff 截断同样经 `iconv -c` 保证 UTF-8 边界安全；`npm install` 加 `--ignore-scripts` 阻断安装期脚本；评论查找改为完整捕获 `gh` 输出后用参数展开取首行，消除 `pipefail` 下 `head` 提前退出导致的 SIGPIPE 失败。

2026-10-15（#70 raw_qa 存储位置二选一）：`raw_qa` 存储位置改为同轮三选追问——A 仓外私有存储（推荐）填安全引用别名（选 A 未给别名时再提示一次、仍无则整题 `pending`）；B 当前仓库 `docs/raw-qa/` 仅在已核实仓库为私有时提供，提供时须告知原文将进入 git 历史、日后转公开即随之公开；C 不留存 raw_qa（语义不变）；公开或无法核实私有仓不提供 B 并在题干说明；无选择控件降级自由文本；追问无应答整题 `pending` 零写入。仓内规范路径定为 `docs/raw-qa/`（`paths.raw_qa`=`"docs/raw-qa"`，文件名同纪要 `YYYY-MM-DD-<主题>.md`），Agent 不得自创其他仓内路径，用户明确指定除外。「仓库本身为私有」定义为托管平台报告可见性 private（如 `gh repo view --json visibility` 返回 `PRIVATE`），`INTERNAL`/`PUBLIC`/无远端/查询失败均不可选仓内项；每次向仓内写入 raw_qa 前重新核实，核实失败不写盘并告知用户；不自动加 .gitignore。§4.4/§4.6/§4.7/§4.8 启动访谈措辞同步「写前重新核实」，document-routing.md 的留存绑定条目补齐 private-repo 分支与 managed-blocks.md 对齐，verification.md §5 补三选追问、B 选项与再提示后仍无别名的 `pending` 行。固定层未改。文档防腐记录：检查范围 P1、P2、P3、P4、P5、P8、P9、P10、P11；依据版本 开工 baee5b4 / 收尾 工作区（本段与收尾核对同一提交，写入时尚无提交号），声明文件 `docs/agents/doc-pairs.md`，命令 `node scripts/check_doc_pairs.mjs`；处理结果 P1 未发现差异、P2 未发现差异、P3 未发现差异、P4 未发现差异、P5 未发现差异、P8 未发现差异、P9 未发现差异、P10 未发现差异、P11 未发现差异；未覆盖范围：未在真实宿主交互中复验三选追问。审查跟进：「仓库本身为私有」改为核验每一个推送目标（含单独 `pushurl`）均被托管平台报告为 `PRIVATE`；仓内写入前校验路径不含 `..`、各级组件非符号链接/Junction 且解析后位于仓库根内；原文入 git 历史的告知义务扩至一切仓内落盘情形（不限于选项 B）；§4.4 Step 3 措辞与 §4.6–4.8 对齐为「已绑定或已核实为私有」；document-routing 与 managed-blocks 的仓内路径限 `docs/raw-qa/` 或用户明确指定路径。第三轮：枚举推送目标时本地剥离 URL userinfo、仅以去凭据的 owner/repo 查询平台，原始 URL 不打印不记录；四个组合围栏内 Step 3 增加 `private-repo` 形态下本会话首次仓内写入前的 git 历史提醒；document-routing 与 managed-blocks 补指回 retention-sections §1.4 的核验细则链接。

2026-10-16（#70 审查跟进 2）：处理 PR #81 上 Codex/cubic 未关闭的 6 条意见：前五条为渲染指引与写前核验的收紧；(6) 扫描排除为工具行为新增（`doc_scanner.mjs`/`doc_helper.mjs`/`doc_plan.mjs` 的排除、链接过滤与计划拒绝能力），后续轮次继续在其上收紧。(1) 主机绑定：仓内私有性查询必须把从 push URL 解析出的主机绑定到查询命令（`gh repo view [HOST/]OWNER/REPO --json visibility`），无法绑定到具体主机即按无法核实，堵住 Enterprise/多主机场景误查默认站同名仓。(2) 嵌套仓库：目标路径所在的 Git 顶层必须就是本仓根，落在 submodule 或其他嵌套 worktree 内即不可用。(3) 忽略规则：路径被 `.gitignore` 等覆盖（`git check-ignore` 命中）即不可用。(4) 发布站点源：目标不得落在仓库对外发布的站点内容范围（托管平台报告 Pages 等发布源覆盖该路径或其祖先目录即不可用）。(5) schema 例外：`paths.raw_qa` 规范值为 `docs/raw-qa`，用户明确指定其他仓内相对路径时记为该路径。(6) 扫描排除：`doc_scanner.mjs` 的 `excludedDirs` 加入 `raw-qa`（规范 raw_qa 目录名，路径段匹配，防扫描读取敏感原始问答），SKILL.md 第 2 步与 document-routing §2.2 同步为同一集合，并注明已配置的 `retention.paths.raw_qa` 仓内路径同样静默排除。§1.4 与 §4.4/§4.6/§4.7/§4.8 围栏、SKILL.md 第 3 步维度说明与第 5 步写盘段、document-routing/managed-blocks 指针、verification.md §5 样例同步更新。固定层（DECISIONS/VISION）未改。文档防腐记录：检查范围 P1、P2、P3、P4、P5、P8、P9、P10、P11；依据版本 开工 2d13768 / 收尾 工作区（本段与收尾核对同一提交，写入时尚无提交号），声明文件 `docs/agents/doc-pairs.md`，命令 `node scripts/check_doc_pairs.mjs`；处理结果 P1 未发现差异、P2 未发现差异、P3 未发现差异、P4 未发现差异、P5 未发现差异、P8 未发现差异、P9 未发现差异、P10 未发现差异、P11 未发现差异；未覆盖范围：新增核验项为规范文本，未在真实 Enterprise/多主机仓库或用例中实跑 `gh`/`git` 判定；`doc_scanner` 排除仅以临时 fixture 冒烟（`docs/raw-qa/*.md` 计入 boundedExclusionsCount、不入 files）。第二轮（cubic 复核 c81dee2）：把站点发布源检查从「未报告启用站点即可继续」改为失败关闭——查询失败、状态未知或无法查询该平台一律视为不可用，仅在确认未启用站点发布时才继续，§1.4 与四个围栏同步；`.gitignore` 命中即拒写为现行条文，不在未决。`doc_scanner.mjs` 的 `scanProjectDocuments` 增加 `excludePaths` 选项，`doc_helper.mjs` 的 `scan`/`plan` 相应增加可重复的 `--exclude <相对路径>`，使用户明确指定的非规范 raw_qa 仓内路径也能随扫描一并排除；SKILL.md 第 2 步与 document-routing §2.2 同步说明。第三轮（Codex/cubic 复核 e8b2a44）：`excludePaths` 增加归一化（分隔符归一并去尾斜杠，目录写法 `docs/x/` 与 `docs/x` 等价，修尾斜杠漏配）；扫描对指向排除目录的链接一并跳过（不写出站边、不写入站引用、不报死链），避免在扫描产物里暴露敏感路径与文件名；`buildMigrationPlan` 增加 `excludePaths`，计划项落在排除路径内即抛 `ERR_EXCLUDED_PATH`、拒绝读取或作为迁移目标写入；固定集合与配置排除统一由 `buildExclusionMatcher` 判定，扫描与计划共用一套匹配。补充断言驱动回归 `scripts/test_doc_scanner.mjs`（5 用例，见 §3 登记行），首跑即抓出 `normalizeExcludePaths` 未 trim 空白项的缺口并已修（`node scripts/test_doc_scanner.mjs` 5/5 PASS）；另有临时 fixture 冒烟：无 `--exclude` 时 README 指向 `docs/raw-qa/a.md` 的链接已被过滤、指向未排除的 `private-qa` 链接保留；`--exclude docs/private-qa/` 后两者均不泄漏；`plan` 命中排除项非零退出（exit=1）。第四轮（cubic 复核 407670f）：计划生成时的登记册 `docs/ARTIFACTS.md` 也纳入同一排除判定——落在排除路径内即抛 `ERR_EXCLUDED_PATH`（fieldName=`artifactsRelPath`），不读取其内容、不生成 `UPDATE_ARTIFACTS_REGISTER` 动作；`test_doc_scanner.mjs` 补该分支。第五轮（cubic 复核 3867961）：`normalizeExcludePaths` 与 `buildExclusionMatcher` 改用 `path.posix.normalize` 折叠 `.`/`..` 段（`docs/./private-qas` 与 `docs/private-qas` 等价），并剔除规范化后为 `.` 的无效项；§3 测试行与首段表述校正（区分 `excludePaths` API 与 CLI，区分指引收紧与工具行为新增）。第六轮（Codex 复核 9226bd0）：修复「排除仓根被静默丢弃」的失败开放——`normalizeExcludePaths` 只剔除空白项、保留 `.` 作为仓根哨兵，`buildExclusionMatcher` 见哨兵即命中仓内一切路径；同时在留存规范侧禁止仓内 raw_qa 目标落在仓根本身：§1.4 与 §4.4/4.6/4.7/4.8 围栏的路径要求补「非仓根（非 `.`）」，SKILL.md 第 5 步同步，verification.md §5 补该拒绝样例；测试套件补仓根哨兵与 `.`/`./` 归一化用例。第七轮（被复核 3372f51，改动落 534e762）：① 链接目标先做百分号解码再解析，`docs/raw%2Dqa/...` 不再以字面量绕过排除（非法编码按原文处理，不中断扫描）；② 忽略规则校验改为按每次待写入的具体文件路径（含最终文件名）逐一 `git check-ignore`——目录通过但文件被忽略（如 `docs/raw-qa/*.md`）不再放行，§1.4、四个围栏与 SKILL.md 同步；③ 排除集合随计划返回并计入 `planFp`（审批绑定当时的排除策略），`executePlan` 执行前按计划记录的排除集合复核每条动作，命中即返回 `APPROVAL_DRIFT_BLOCKED`/`EXCLUDED_PATH_BLOCKED`、不落盘；测试扩到 6 用例（6/6 PASS）。第八轮（被复核 534e762，改动落 8580bae）：① `executePlan` 不再信任计划里自称的 `planFp`——重算 `planSummary` 指纹并与记录比对，且要求 `plan.exclusions` 与指纹中的记录一致（缺失/不一致即 `PLAN_INTEGRITY_BLOCKED`）；② 排除复核扩到 `plan.inputDigests` 的键，避免仅列在该处的敏感文件仍被读取/备份；③ 排除复核同时按**真实路径**判定（`realRepoRelPath`），拦截仓内符号链接/Junction 别名指向被排除目录的绕过，扫描器 walk 亦对仓内符号链接别名加同一判定；④ `normalizeExcludePaths` 去重并排序，等价写法（`docs/x` 与 `docs/x/`）或参数顺序不再产生不同 `planFp` 而误触发重新审批；⑤ 台账登记行校正：区分执行器返回的**状态**（`APPROVAL_DRIFT_BLOCKED`）与**原因码**（`EXCLUDED_PATH_BLOCKED`）。第九轮（被复核 8580bae，改动落本提交）：① 扫描器的链接过滤同时按真实路径判定（`realRepoRelPath`），经仓内符号链接/Junction 别名指向被排除目录的链接不再写入出站/入站引用与死链；② 台账登记行改正 `realRepoRelPath` 的实际调用关系（由扫描器链接分支与计划器/执行器调用，walk 的符号链接条目另有内联防御分支），不再称其为扫描器排除实现；③ 第七、八轮记录补注「被复核 <commit>，改动落 <commit>」，避免审计追到错误 revision。第十轮（被复核 b80c569，改动落本提交，收尾提交）：链接过滤的真实路径判定改为失败关闭——词法在仓内但 `realRepoRelPath` 无法核验（经符号链接解析到仓外或不可解析）时同样跳过该链接，不写出站边/入站引用/死链；词法已在仓外的链接维持既有处理（继续入图），不因本检查新增丢弃；`realRepoRelPath` 对仓外路径返回 null 的行为与仓外词法链接仍入图补进断言（第 7 用例，7/7 PASS），「词法在仓内 + 真实路径不可核验」分支需符号链接夹具、未覆盖（issue #83）。收尾口径（维护者裁定）：#81 至本提交为止，后续审查意见为 P2/P3 的一律登记后续 Issue（#82 真实宿主验收、#83 测试缺口、#84 审批后策略漂移），不再向本 PR 加提交。未决事项：无（#81 范围内）。

2026-10-17（#85/#86/#87 建票，#85 修复落地）：处理 2026-10-17 真实项目安装验收报告（总体 FAIL，缺陷 A 定罪；报告原文在系统临时目录 `lazypack-setup-acceptance-report-2026-10-17.md`，按固定层临时报告口径不入库）。缺陷 A（严重，#85）：lazypack-setup 生成的 `.githooks/pre-commit` 缺 `#!/bin/sh` 首行（shebang 属块外内容，模板首行即有，执行会话漏写），Git 无法 spawn、目标仓提交全阻断；伴生过程缺陷为执行会话全程未跑契约要求的 `git hook run` 原生验证，反以 `sh <file>` 解释器直调冒充冒烟（解释器直调不要求 shebang，恰好掩盖缺陷）。本轮把报告建议的三件事落为技能确定性步骤：① `skills/lazypack-setup/SKILL.md` 第 5 步写盘规则新增——新建 Hook 首行固定 `#!/bin/sh`（块外，不纳入 `fp`）、写后立即读回断言第一行（不符即写盘失败暂停）、重跑发现本技能托管 Hook 缺首行时在整体确认中列出并按块外补齐（不影响块内 `fp` 与幂等）；② 第 5 步生效副作用新增「Hook 运行时必测」——本轮新建/更新 Hook 后必须 `git hook run pre-commit` 经 Git 原生机制触发验证并记录命令/退出码/输出，严禁解释器直调替代，仅客观无法执行才允许标 `未验证` 并写明原因；POSIX `chmod +x` 后以 `test -x` 核验执行位；③ 第 6 步完成报告 Git Hook 激活证据同步必测口径。`skills/lazypack-setup/references/verification.md` §2.2 同步：静态配置就绪补「首行字节恰为 `#!/bin/sh`（写后读回断言）」，运行时验证补「验证方式限定」（只认 Git 原生触发，解释器直调不作证据）。缺陷 B（minor，#86）：目标仓既有聚合命令 `npm test` 被拆解进 type/test 两槽，未按契约「仓库已有命令 100% 原样保留」逐字保留，完成报告"未改写"声称不准确。缺陷 C（minor，#87）：文档归属探测漏发现已过时的 `m3u8-queue-downloader/RELEASE.md`，依赖用户指出后才补登 `superseded`。B/C 本轮只建票未修。三票均按验收报告 §9 对账：不代关 #69（两轮未复现互斥单选，维护者可裁定）、不重复 #70/#82（其未验判据仍开）。固定层（DECISIONS/VISION）未改。文档防腐记录：检查范围 P1、P2、P3、P4、P5、P8、P9、P10、P11（机器），人工阅读 SKILL.md 三处改动与既有 Hook 契约（全拒绝分支零创建、NO-OP 零写盘、幂等）无冲突、verification.md 新增限定与 §2.2 既有边界声明/解耦条目无冲突、验收报告与既有 issue 对账无误；依据版本 开工 adc738f / 收尾 工作区（本段与收尾核对同一工作区，写入时尚无提交号），声明文件 docs/agents/doc-pairs.md，命令 `node scripts/check_doc_pairs.mjs`；处理结果 P1 未发现差异（固定层正文与快照本轮未动）、P2 未发现差异、P3 未发现差异、P4 未发现差异（复跑 links=93 failures=0，本段不新增 Markdown 相对链接）、P5 未发现差异、P8 未发现差异、P9 未发现差异（SKILL.md 改动未触及 `changelog.mjs init` 播种表述，复跑仍命中）、P10 未发现差异（同理 `check_report_layers.mjs` 播种表述未动）、P11 未发现差异，检查器运行前后 `git status` 一致（除本轮两处技能文件与本册本段外无变化），`git diff --check` 无输出；未覆盖范围：修复为规范文本层，未在真实宿主重跑完整 `/lazypack-setup` 访谈复验（同类真实验收见 #82）；验收目标仓缺陷现场（其 `chore/lazypack-setup` 分支提交仍被缺 shebang 阻断）未由本仓处置，处置选项见验收报告 §7；未决事项：#69 是否关票由维护者裁定；#82 判据 1/3 与 #70 私有仓路径仍未验；#86/#87 修复另行排期。

本轮仓库内载荷（`skills/lazypack-setup/SKILL.md`、`skills/lazypack-setup/references/verification.md`、`docs/ARTIFACTS.md`）的同源清单由 `scripts/handoff_manifest.js generate` 生成，落在系统临时目录 `lazypack-discipline-freshness-check-20261017/`，并已用 `verify` 自验通过；登记册不手抄清单哈希。

本轮续记（2026-10-17，PR #88 审查跟进）：处理 Cubic（6 条）、Qoder CN（3 条）、Factory Droid（3 条）审查意见，改动落 `89d1f49`：① shebang 断言与读回校验限定为「本技能新建的原生 `.githooks/pre-commit`」与「新建/修复场景」，既有合法解释器入口（`#!/bin/bash` 等）与管理器入口（`.husky/pre-commit` 等）不适用；② 运行时验证移除「真实 `git commit`」作为合法手段（避免污染提交历史），命令模板化为 `git hook run <hook-name>`；③ 探测阶段即检查首行，缺失/错误时标记为需写盘修复状态，不判 NO-OP 跳过；④ 运行时验证触发条件扩展为「新建/更新 Hook 文件 或 变更 `core.hooksPath` 等激活配置」；⑤ 运行时验证新增安全门控——含 `not-run` 或副作用未知命令时须显式授权或隔离环境，无法安全执行时保留 `not-run` 并如实标注原因；⑥ 模板 `templates/pre-commit.sh` 首行经核验为 `#!/bin/sh`，无需变更。本轮共 10 条 inline 评论（9 条实质性回复 + 1 条误发的「test」测试残留）+ 1 条顶层回复（`@qodercn`）均已发至 PR #88，计数口径为 `gh api repos/jaredshuai/lazypack-discipline/pulls/88/comments` 中 author=jaredshuai 的条目。文档防腐记录：检查范围 P1、P2、P3、P4、P5、P8、P9、P10、P11；依据版本 开工 674a2ff / 收尾 89d1f49，声明文件 docs/agents/doc-pairs.md，命令 `node scripts/check_doc_pairs.mjs`；处理结果 P1 未发现差异、P2 未发现差异、P3 未发现差异、P4 未发现差异、P5 未发现差异、P8 未发现差异、P9 未发现差异、P10 未发现差异、P11 未发现差异，检查器运行前后 `git status` 一致（除本轮两处技能文件与本册本段外无变化）；未覆盖范围：修复为规范文本层，未在真实宿主重跑完整 `/lazypack-setup` 访谈复验；未决事项：无（本轮审查意见已全部处理）。

2026-10-17（#85 PR #88 确定性验收补强）：新增 `skills/lazypack-setup/scripts/verify_hook_install.mjs` 与 `scripts/test_verify_hook_install.mjs`（均为 Node 标准库），并让 `SKILL.md` 第 5 步及 `references/verification.md` §2.2 引用静态检查器。当前隔离 Linux fixture 14/14 PASS：原始字节/首行、BOM、CRLF、合法既有解释器、标记、可执行权限、`core.hooksPath`、CLI 失败退出与隔离 Git 原生调用。检查器只读，静态 PASS 不等于 Runtime Verified；**真实 Windows 安装、原项目 Hook 的 Git 运行时验证以及第二次盲测尚未完成**。原始诊断 #85；本次未修改固定层（DECISIONS/VISION）、未自动合并 PR、未关闭 Issue。文档防腐检查仍需在最新完整分支运行 `node scripts/check_doc_pairs.mjs`，未运行不得记 PASS。

2026-10-17（PR #88 后续有界修复）：检查器由「仅包含 start 标记」升级为按 `managed-blocks.md` §1/§2 计算唯一完整 start/end 及 `fp`，拒绝 `.githooks` 父目录和目标文件符号链接/真实路径逃逸，使用当前用户的 `X_OK` 有效执行权限，区分 `INVALID_MODE`（退出 2）与检查失败（退出 1），处理从符号链接启动检查器的静默退出，并区分 Git 查询超时。使用本仓真实 `pre-commit.sh` 模板和隔离全局 Git 配置实跑回归：Linux / Node 22.16.0 / Git 2.47.3 非 root 用户 31/31 PASS，root 用户 30/30 PASS（owner 权限优先级测试因 root 豁免跳过）。已同步 `SKILL.md` / `verification.md` 对既有 Bash 解释器 CRLF 修复的保护。旧条目中的「14/14」为初期较小覆盖口径，已被本次回归替代；**完整主仓 `node scripts/check_doc_pairs.mjs`、Windows 真实宿主和目标仓完整 setup 仍未验证**，不得据本次静态及隔离测试宣称已解决 #82。本次仅完善 PR #88，未修改固定层或合并。

2026-10-17（#85 PR #88 最新审计补强与文档防腐记录）：根据 Codex/Cubic 后续审查（基线 `a4565db5`）新增 4 类确定性负例：新 Hook 首行 LF 而正文 CRLF、非 UTF-8 损坏却以替换字节重算指纹、受管块紧贴前置 `exit 0`、`core.hooksPath` 带尾空格。静态检查拒绝前 3 类的明确异常，Git 配置只剥离输出的最后换行，不剥离合法空白。Skill / verification 说明 Git 退出码 0 仍需四槽实际到达证据才能宣称 Runtime Verified。非 root Linux 隔离夹具 35/35 PASS，root 34/34 PASS，Node 两份脚本语法检查与模板 `sh -n` PASS（详见 PR #88 评论）。

- **检查范围**：P1–P5、P8–P11 对照关系应整体复核；人工查看新增 Hook 检查器、测试器、Skill 执行规程、验证说明及本登记册。不涉及固定层变更。
- **依据版本**：开工 `a4565db5e19d4020ba6babc5640e41a4c03b3a48`；收尾以本 PR 变更提交为准。声明路径 `docs/agents/doc-pairs.md`，命令 `node scripts/check_doc_pairs.mjs`。
- **处理结果**：上述机器文档对子检查标记为 **未运行**（当前工作环境无法取得完整 Git 仓，不能以单文件检查冒充全仓 PASS）。Node 脚本语法、真实模板 shell 语法、隔离 Git 回归为已运行的独立代码验证，不转写成文档对子 PASS。
- **未覆盖范围**：全量 `git diff --check`、Windows / Git for Windows 真实环境、Claude Code/GLM 干净安装、未经授权的目标项目 Hook 运行。
- **未决事项**：需完整仓本地 Agent 实跑文档对子检查，并在 Windows 隔离环境完成运行时证据验收；PR #88 不自动合并，#85 不提前关闭。

2026-10-17（PR #88 最新基线 Windows 隔离补救）：基线 1a4cf892911658c0fd97dc197a32ea4280b8959e；只追加 pre-commit.sh 精确路径 text eol=lf 属性与测试 fixture 内真实空 Git 配置文件。最新验证器及 conditional exit 0; fi 正例、全部断言和平台分支原样保留。历史正文保留，本记录不回写旧冻结 PR 的 FAIL 结论；未提交副本的结果不等于远程 PR 已修复。

- 检查范围：P1、P2、P3、P4、P5、P8、P9、P10、P11；人工核对差异仅为两项移植与本轮记录，固定层和最新验证器未改。
- 依据版本：开工 1a4cf892911658c0fd97dc197a32ea4280b8959e；收尾为 latest-remediation 未提交工作区；声明 docs/agents/doc-pairs.md；命令 node scripts/check_doc_pairs.mjs。
- 处理结果：两项 Windows 修复已同步；完整 Windows 回归实际 31 PASS、0 FAIL、0 显式 SKIP，另 5 项 POSIX 条件未运行；独立索引检出复跑相同。core.autocrlf=true 的基线检出 79 CRLF，补丁属性约束的新检出 79 LF、0 CR。P1、P2、P3、P4、P5、P8、P9、P10、P11 均未发现差异（实际 9/9 PASS）；两份 node --check 与 git diff --check 通过。
- 未覆盖范围：真实目标项目安装及 Hook、完整 setup、POSIX 和 CI 未运行；未安装依赖，无提交、推送、合并或全局配置更改；旧 remediation、旧 patch 与 regression 原证据不动。
- 未决事项：无；命令全输出、独立补丁和同源清单在同级 latest-remediation-evidence。

PR #88 合入前复核：用户明确授权提交、推送已验证补丁并在最终检查通过后合并；关联 Issue 保留。本轮仍仅在隔离源副本操作，真实源工作区与目标项目不改。

- 检查范围：P1–P5、P8–P11；核对两项 Windows 补救及已有断言/条件分支保护，固定层不变。
- 依据版本：1a4cf892911658c0fd97dc197a32ea4280b8959e 加本轮隔离补丁；文档声明 docs/agents/doc-pairs.md；命令 node scripts/check_doc_pairs.mjs。
- 处理结果：上述九项机器检查均未发现差异；Windows 适用 Hook 回归 31/31 PASS，5 项 POSIX 条件未运行；git diff --check 通过。首轮失败、独立检出证明和两个真实宿主安装/原生触发证据分层保存在本机验收记录，未上传用户目标源码或绝对路径。
- 未覆盖范围：真正私有仓 raw_qa、原生交互控件和未裁剪宿主环境；继续留在关联补验工单，不把候选演练改写成完整宿主 PASS。
- 未决事项：无新增产品或固定层决策；远程推送、检查与合并结果以随后实际 GitHub 回执为准，本段不预写合并完成。
2026-10-17（PR #88 合并后 Codex P2 修复）：PR #88 已 squash 合并（`0951b26600da979daa9b7ca2f9b8c9d1407afa08`），其合并前针对 Windows 补救提交 `16c5563` 的两条 Codex P2 未被处理，本轮单独修复并开新 PR #89（分支 `fix/hook-verifier-body-crlf-git-null`）。(1) **既有 Hook 正文 CRLF 假通过**：既有 Hook 只修首行时正文仍为 CRLF，检查器 `existing` 模式原先只把 CRLF 归一化后计算 `fp`，返回 `CONFIGURED_STATIC_ONLY`；该文件在 POSIX `sh` 下报 `\r: not found`（本轮复现退出码 2）并阻断每次提交。现 `new`/`existing` 都拒绝 shebang 之后的任何 CR 字节（新增原因码 `EXISTING_HOOK_NON_LF`），既有合法解释器仍原样保留，须经确认把整份文件行尾转为 LF 后复验（受管块 `fp` 基于 LF 归一化正文计算，转换后仍匹配）；受管块正文的 CRLF 归一化随之删除。(2) **`core.hooksPath` 尾随字面 CR 假通过**：配置值本身以 CR 结尾时 `git config --get` 输出 `值\r\n`，原 `replace(/\r?\n$/)` 把值内 CR 一并剥离，`.githooks\r` 被误判为 `.githooks` 并返回 `CONFIGURED_STATIC_ONLY`；现改用 `git config --null --get`，只剥离 NUL 记录终止符，值内 CR 与尾空格原样保留，随后按 `HOOKS_PATH_MISMATCH` 失败关闭。同步 `SKILL.md` 第 5 步与 `references/verification.md` §2.2 的 CR 行尾修复口径。固定层（DECISIONS/VISION）未改。

- 检查范围：P1、P2、P3、P4、P5、P8、P9、P10、P11；人工核对检查器、回归套件、Skill、verification 与本册四处改动，未触及固定层。
- 依据版本：开工 `0951b26600da979daa9b7ca2f9b8c9d1407afa08`（origin/main）；收尾为本轮工作区（写入时尚无提交号）。声明路径 `docs/agents/doc-pairs.md`，命令 `node scripts/check_doc_pairs.mjs`。
- 处理结果：`node scripts/test_verify_hook_install.mjs`（Node v24.15.0 / Git 2.39.5，非 root）**38/38 PASS**，含新增「既有 Hook LF shebang + CRLF 正文拒绝」与「`core.hooksPath` 尾随字面 CR 失败关闭」两例；两条缺陷均先独立复现（`existing` CRLF 正文返回 `STATIC_BYTES_OK`、`core.hooksPath` 尾随 CR 返回 `CONFIGURED_STATIC_ONLY`）再确认修复后行为；`node scripts/check_doc_pairs.mjs` 9/9 PASS；两份 `node --check` 与 `git diff --check` 通过。
- 未覆盖范围：Windows / Git for Windows 真实宿主、原目标项目完整 `/lazypack-setup`、POSIX 五条件用例的 root 分支以及真实安装未运行；本机为 Linux 非 root 单环境。本次为合并后跟进修复，需经新 PR 合入 main。
- 未决事项：新 PR 的远程检查与合并结果以实际 GitHub 回执为准，本段不预写；#85/#82/#69/#70 保持 OPEN，不因本轮静态与隔离测试关闭。

2026-10-18（#84 审批后留存策略漂移）：在计划指纹中加入固定角色文件的原始字节/缺失快照；execute 默认在迁移输入内容读取、备份、WAL 与写盘前重读比对。角色文件变更（含删除留存字段）、新增、删除或不可读时阻断；旧计划没有快照须重新生成、审批。采用整个文件快照是因为现有角色正文没有统一持久化的 retention JSON，不从散文猜路径；既有 --exclude 传递仍按 document-routing §2.2 执行。默认兼容始终缺失或不含留存字段但未变的角色文件；不提供关闭检查的旗标。

- 检查范围：P1–P5、P8–P11；人工核对 plan→execute→内容读取/备份/WAL 的顺序，角色文件与父目录的符号链接/Junction 防御、旧计划恢复步骤和 CLI 文案；固定层未改。
- 依据版本：开工 0d2dceeccff33b04ddf846f7c514503f5aa2b1ff；收尾本轮工作区；声明 docs/agents/doc-pairs.md，命令 node scripts/check_doc_pairs.mjs。
- 处理结果：策略漂移保护与执行契约已同步；新增 18 项 Windows 回归通过，既有扫描器 7/7 通过；旧实现失败输出保存在 TEMP。P1–P5、P8–P11 实际 9/9 PASS，均未发现差异。
- 未覆盖范围：POSIX、真实目标仓迁移及完整 setup 未运行；快照不是跨进程锁，不承诺验证后的并发变更被原子阻止；不验证原有策略语义，不自动推导 --exclude，不解决 #83 的全部扫描别名测试。
- 未决事项：无新的固定层或产品选项；无关角色正文/换行变化也需重生成并审批，已在执行契约披露。

2026-10-18（#84 / PR #90 集成审查补救）：保留首版18项通过的历史证据；远端审查指出该测试范围未覆盖真实 CLI 扫描顺序及 setup 自身写盘顺序。新增回归在首版 f40eda5 上实际 21/28 通过、7项失败，修复后 28/28 通过；最初测试预载脚本的 Windows URL 写法错误已修正，并在首版快照重新验证失败原因。

- CLI plan 在扫描前读取快照、扫描后和返回计划前核对，构建器自身也在结束前核对；策略不可读时不先扫描输入，扫描过程中变化不生成计划。
- 固定角色文件保留原位，计划器及执行器拒绝迁移源/目标/入站重写涉及它；真实扫描入站引用测试确认拒绝，避免把角色正文放入计划内容。入口根目录本身为 Junction/符号链接时拒绝；并发替换竞态按平台如实披露，未声称Windows有原子 O_NOFOLLOW。
- setup 第5步先完成保护裁决并执行已批准的迁移，再执行依赖安装和角色文件写入；规划排除参数覆盖现行与拟写策略的 raw_qa 路径并集。只有本次迁移已批准且验证的输出可作后续特定文件写前基线。新增初装与升级编排夹具通过，不冒充真实宿主完整setup。
- Qoder关于指纹自相矛盾及漂移分支不可达的两项意见不成立：删除计划快照并重算旧格式计划与修改已批准快照但不重算是不同情况；磁盘策略变化不会自动改变已序列化 planSummary，18项原测试已分别到达预期分支。
- 检查范围仍为 P1–P5、P8–P11 与上述代码/文档集成路径，依据 f40eda5 加本轮补丁；固定层未改。实际检查结果、语法与差异检查以本轮收尾日志为据；未覆盖POSIX、真实目标仓完整setup及并发原子性。#83仅顺带覆盖一条CLI排除路径，不据此关闭全票。


2026-10-18（#84 / PR #90 旧入口兼容补强）：SKILL 第2步明确允许常驻入口承载既有留存策略，故快照升级为 version 2，固定同时绑定 docs/agents/roles.md、根 AGENTS.md 与根 CLAUDE.md 的 SHA-256/缺失状态；不靠正文猜测实际生效来源。三个载体均受迁移写保护；旧单载体快照要求重规划。新增旧入口8项在97d9daa上全部失败（总28/36通过），补救加兼容断言后39/39通过；既有扫描器7/7与文档对子以最终日志核对。全文件变化仍需重新审批、原并发边界不变，固定层未改，真实宿主完整setup仍未复跑。

2026-10-18（#84 / PR #90 最终范围校正）：快照 v2 同时绑定三个策略载体；通过 dev/ino 比较拒绝其硬链接别名，真实 Windows 硬链接回归补丁前37/41通过、4项失败，补丁后41/41通过。最终套件移除了两项只调用 executePlan 后手写角色文件的编排夹具，它们不能证明 Skill 实际执行顺序；前段28项通过仅为历史执行事实，不再作为宿主顺序验证证据。新增测试覆盖旧入口变化及缺失兼容、旧v1基线拒绝与硬链接源/入站重写保护。

- 第2步明确在留存路径未决时延后递归发现和指针跟踪，先完成3.A留存澄清，再按当前与拟写路径并集恢复；已知未变策略不增加提问。第4步仅展示预期结果，实际结果在执行后报告。
- 最终检查：41项留存回归、7项扫描器回归与P1–P5、P8–P11共9项关系检查均通过，脚本语法及git diff --check通过；命令与完整输出存系统TEMP，本轮新同源清单对应最终提交。九项声明均未发现差异。
- 未覆盖：真实宿主完整setup、Claude Code + GLM、POSIX及跨进程原子性；Skill顺序仅静态核对，不计端到端PASS。固定层未改，不关闭#83或#84。

2026-10-18（#84 / PR90 独立scan入口补齐）：最终补充两项独立scan守卫测试，补丁前41/43通过、2项失败，补丁后43/43通过。scan现在与plan一样在扫描前读取策略、扫描后复核，变化时不写扫描结果。帮助文字改为完整docs/agents/roles.md路径。登记表同步43项；前述41项为此前版本事实，不改写历史。文档说明扫描可在内存读取策略元数据提取链接，但不得写进迁移动作。最终语法、扫描器7/7、文档关系9/9和diff检查通过；完整setup仍未运行。

2026-10-18（#84 / PR90 输出与排除边界收口）：新增20项回归在b699ff7上43/63通过、20项失败，补丁后63/63通过。scan/plan在扫描前及实际写盘前拒绝--out覆盖三个策略载体（含缺失状态、硬链接及Junction别名），输出文件和父目录有符号链接/Junction时失败关闭，避免悬空链接创建策略文件。CLI、计划器及执行器拒绝排除现存策略载体或其祖先目录，避免借--exclude隐藏入站引用；载体全缺失的旧项目不因此拒绝排除。该限制不解析留存正文，仍无并发锁保证。扫描器7/7与文档关系9/9通过；最终测试为63项，前述43项保留为阶段事实。完整真实宿主setup仍未运行。

2026-10-18（#86 聚合命令保持完整调用）：探测阶段冻结既有完整调用、工作目录和定义位置，再按实际脚本证据把同一调用分配给受覆盖槽；禁止用展开子命令冒充逐字保留。模板按原四槽顺序对相同非空wired命令共享本次执行结果，后续槽明确输出复用来源及passed/failed；每次Hook重置，不持久化。install-failed/非法状态与空命令仍先阻断，失败不被后续成功清除。全existing保持省略配方出处，混合配方沿用existing来源，commands本身承载完整调用、不新增aggregate输入协议。

- 检查范围：P1–P5、P8–P11；人工核对完整调用→多槽映射→精确匹配→结果复用及报告边界，固定层未改。
- 依据版本：开工3bc9bc61509a569929c983b25ac68b57e173d817，收尾本轮工作区；声明docs/agents/doc-pairs.md，命令node scripts/check_doc_pairs.mjs。
- 处理结果：初始12项在旧模板上6/12通过、6项失败，修复后12/12通过；Cubic复核指出Node测试运行器嵌套环境、wired空字符串覆盖和replace元字符三处测试边界，补齐后14项在直接运行及 `node --test` 两种方式均通过。旧渲染器的 `$&` 失败由回归实测；既有Hook33/33、扫描器7/7、文档关系9/9通过。独立克隆最终提交复验同样全部通过；6份载荷的原始字节清单生成与反查通过。
- 宿主证据：首次干净示例setup因缺前置tracker及resident入口按Skill规定BLOCKED并零写入；随后在另一份预置合成前置文件的隔离仓运行限定setup，type/test均接入完整 `npm test`，format/lint missing，原生 `git hook run pre-commit` 退出0且显示跳过与复用；静态检查通过，同范围复跑NO-OP、提问0次，所有原有fixture文件SHA256不变，仅新增 `.githooks/pre-commit` 并写该仓局部 `core.hooksPath`。合成前置由总控明确编写，未声称运行了 `setup-matt-pocock-skills`。完整证据见系统TEMP `setup-runner-report.md`、`setup-ready-runner-report.md`、两份运行日志及 `independent-target-verification.log`。
- 未覆盖：真实业务仓未触碰；完整bootstrap、真实Matt前置安装、Claude Code+GLM及POSIX宿主未验证。JS fixture的type覆盖仅指既有语法检查，不外推为完整类型检查。聚合失败只报告调用失败，不能证明短路后的内部检查已执行。无新固定层决策；PR开放待审，Issue未关闭。
- 未决事项：无新固定层条文或产品选项；已有拆写Hook须按实际项目证据展示修复diff，不从旧fp猜测原命令。模板gen变化遵守既有整体更新流程，不承诺仅Hook受影响。

2026-10-18（#86 / PR91 测试宿主边界补齐）：保留原12项6失败→12通过的阶段证据。新增wired空字符串与替换标记两项，当前14项。复现node --test外层运行时原套件11/12通过、1项失败：嵌套Node测试继承NODE_TEST_CONTEXT导致测试体未进入；现仅在测试夹具子进程环境移除该变量，生产Hook不改环境。测试渲染采用replace回调，$&等内容不再被当作替换语法；新增用例在旧渲染器上实际得到__TEST_CMD__而非$&，补丁后验证完整字面量。直接与--test两种启动方式均按最终收尾日志记录。

最终远端复核另外建议明确区分“同串槽复用”和“不同命令继续执行”；SKILL现已补明。空命令阻断检查位于原模板的 wired 非空验证，不属于本轮模板diff；空串和纯空白的两项原生Hook测试均通过。测试桩事件日志改为以脚本目录为锚点，降低未来工作目录变化时的脆弱性。最终14项回归在直接与 `node --test` 启动、文档关系9/9及差异检查均通过。

2026-10-18（#87 探测覆盖与本地失效信号留痕）：问题源于只读探测漏发现子项目 RELEASE.md 引用的本地 CI 路径（如 build_latest.yml）在磁盘上不存在，且 Section 3 登记覆盖会随模型判断静默收窄。本轮以 [document-routing.md](../skills/lazypack-setup/references/document-routing.md) 为唯一正文：①§2.1 新增第 5 项「子项目根发现」——枚举仓根**直接子目录**（不按容器名白名单）并以工程标记（项目清单）或文档标记（README/RELEASE/CHANGELOG/docs）判定候选子项目根，另并入项目清单声明的成员，把其 README/RELEASE/CHANGELOG/docs 纳入候选；②§2.3 新增「逐区探测覆盖记录」——范围先冻结再扫描，八大逻辑区域逐区记录实际搜索范围 / 发现情况 / 未覆盖原因，显式排除项只写类别、不复述敏感路径，「已完整覆盖」仅限声明的有界范围；每个发现项必须给出**去向**（已登记 / 拟登记 / 待裁 / 保护跳过 + 理由），不设登记行数下界；③§2.4 新增「本地 CI/脚本路径失效信号检查」——逐条记录出处 / 引用原文/目标相对路径 / 解析基准 / 实际检查结果，引用原文/目标相对路径仅对非敏感条目记录，敏感或仓外引用按第 6 项只记类别、不暴露路径或原文；仅可判定的仓内静态引用可记「不存在」，未知/动态/外部引用不伪判 missing；历史/示例语境的旧路径只作上下文事实、不推断现行流程失效；失效信号仅作待裁线索，绝不自动 `superseded`，不改写引用、不迁移删除，不执行所发现命令，不出仓或读取敏感文件。SKILL 第 2 步补一条探测指针、第 4 步预览与第 6 步报告各补配套条（判定口径不复述）；固定层、六类模板与 `scripts/` 未改，未新增脚本或工具依赖。首轮审查窄修同步：记录字段与 SKILL 预览/报告指针对齐；嵌套 Git 边界在合成夹具验证中未预检为 scan 9 份，逐项 `--exclude` 后为 3 份，计划器对已排除 `sub-gitfile/README.md` 迁移源返回 `ERR_EXCLUDED_PATH` 拒绝；均为非真实宿主验证。

- 检查范围：P1–P5、P8–P11；人工核对 SKILL 第 2/4/6 步指针与 reference 正文一致、document-routing.md §1 第 5 项与 §2.3 第 3 项无「登记行数下界/子集」冲突、固定层与模板字节未改。
- 依据版本：开工 1f5c1d6ebdad59630ebc1b1813c3bf476d62d841，收尾本轮工作区；声明 `docs/agents/doc-pairs.md`，命令 `node scripts/check_doc_pairs.mjs`。
- 处理结果：未发现差异。9/9 PASS、退出码 0（P2 blob=6f537b1e…、P3 version=0.7.0、P4 links=101 failures=0、P9/P10 各 5 项检查通过、P11 两文件字节同源）；`git diff --check` 退出码 0。
- 未覆盖范围：本轮为纯流程文字修复，未在真实宿主仓跑端到端 setup，逐区覆盖记录、子项目根发现与失效信号清单未做真实靶场演练；存在性分类仍由 Agent 按 §2.4 规则执行，未引入确定性辅助脚本；真实业务仓与本仓原仓未触碰。
- 未决事项：无新固定层条文或模板变更；是否把子项目根发现/逐区覆盖/失效信号升级为确定性检查脚本，留待后续实施票。

独立验证补记（历史）：Step-5 曾在合成夹具上走查八区逐区盘点、仓根直接子目录发布文档发现、三处本地 CI/脚本缺失引用分类及动态/外部/历史语境分类；原 17 份 Markdown 夹具扫描结果与基线一致，增补夹具扫描 18 份；文档关系 9/9、差异检查与交接哈希核验通过。这是知晓案例预期的历史受控非盲测，非真实宿主验证，不作为最终结论；Step-5 已停。最终验证由 DeepSeek Boyle 在同态合成夹具上执行，四命令退出码依次为 0/0/0/1，扫描 9→3，夹具哈希不变；该结果仍不证明真实目标仓完整 setup。

2026-10-18（#94 模板优先与质量责任边界）：按维护者实施授权落实本票及 Astra 裁决，产品路线与边界正文只在 VISION；同步根 AGENTS 的原指针、README 摘要与本册登记，取舍缘由见 [ADR 001](adr/001-template-first.md)。本次仅修改五份本仓文档，不改变 setup 行为或分发产物。

- 检查范围：P1–P5、P8–P11；人工逐句核对五份文档中的模板范围、标准装配、既有承诺与扩展、安全恢复边界、未验证状态、旧优先级替代及 ADR/登记互指。
- 依据版本：开工 `68b0c9abda233d30bc8619b29f78edb546a89467`；收尾为该基线加本轮工作区；声明 `docs/agents/doc-pairs.md`，命令 `node scripts/check_doc_pairs.mjs`。命令、退出码与输出存系统 TEMP 本轮目录，五份载荷按 `scripts/handoff_manifest.js` 生成并反查同源清单。
- 处理结果：产品政策、入口摘要、ADR 与登记为「已同步」；P1–P5、P8–P11 为「未发现差异」（实际 9/9 PASS、退出码 0）；差异格式为「未发现差异」（`git diff --check` 退出码 0）；固定层、skill、快照、分发模板及脚本范围为「未发现差异」（相对基线差异检查退出码 0）。原有历史记录保留。
- 未覆盖范围：本轮是产品路线文档落地，未运行目标项目 setup、真实 Hook、跨宿主或 Claude Code + GLM 验证；文档检查通过不表示新增产品能力验收通过。未扩大支持范围，未批量重判或关闭旧 Issue。
- 未决事项：无阻塞本票文档落地的新产品或固定层决策；未来新增支持及具体承诺冲突在对应事项另行裁定。

2026-10-18（#83 链接别名与 CLI 排除回归）：为已有排除契约补入真实 Junction、目录符号链接和 CLI 子进程断言；新增夹具复现悬空链接被普通父级回溯当作词法路径，进入出入站图和死链的缺陷。`realRepoRelPath` 在回溯缺失父级时识别悬空链接并返回不可核验，保持普通缺失目标与既有活链接的解析行为。新增覆盖与修复均限于已有保护责任，不扩展支持范围。

- 检查范围：P1–P5、P8–P11；人工核对固定/自定义排除的真实链接路径、walk 排除增量、链接图过滤、计划器字段与执行器动作/inputDigests 拒绝、阻断零写入、CLI 排除及正常文档/真实死链正向对照；原有登记册历史保持不改。
- 依据版本：开工 `93753850e10cd17ff5ac765d3df6f5b99716be7c`；收尾为该基线加本轮工作区；声明 `docs/agents/doc-pairs.md`，命令 `node scripts/check_doc_pairs.mjs`。原实现及测试冻结在系统 TEMP，命令退出码与完整输出同处留存，最终三份载荷用 `scripts/handoff_manifest.js` 生成并反查同源清单。
- 处理结果：路径保护、回归测试与登记为「已同步」；同一冻结测试在原实现为 16/18（2 项悬空链接失败）、修复后 18/18（0 SKIP），独立镜像再次复现；直接及 node --test 启动均通过。相邻留存回归 63/63、0 SKIP。P1–P5、P8–P11 为「未发现差异」（9/9、退出码 0），差异格式为「未发现差异」（git diff --check 退出码 0）。固定层、skill 正文、references、分发模板及 CI 为「未发现差异」（相对基线无改动）。
- 未覆盖范围：本机为 Windows 11 / Node v24.19.0，真实 Junction 与目录符号链接均可创建；未跑 POSIX 实机、真实项目迁移或 setup、Claude Code + GLM 宿主交互，不据夹具通过宣称这些能力已验收。未新增 Hook/CI 接线或全局配置。
- 未决事项：无新的产品或固定层决策；#83 保持开放，其他宿主交互与扩展事项不在本次范围。

2026-10-18（#83 / PR #97 审查跟进）：修复普通文件被当作目录时 ENOTDIR 导致死链漏报的问题，仅对该错误继续父级回溯，其他错误仍失败关闭。新增真实文件祖先正向对照及注入 ENOTDIR 的确定性分支回归；原版本 18/19（新增用例失败），修复后直接及 node --test 均为 19/19、0 SKIP。注入测试不冒充 POSIX 实机验证。

- 检查范围：P1–P5、P8–P11；人工核对普通死链、悬空链接拒绝及原有排除边界。
- 依据版本：开工 `2a1110ad2f941dc53339afaf95d427182bffd2ab`；收尾为该基线加本轮工作区；声明 `docs/agents/doc-pairs.md`，检查命令 `node scripts/check_doc_pairs.mjs`；命令与日志在系统 TEMP 原 #83 目录的 verification/review-*，三份载荷生成并反查新同源清单。
- 处理结果：扫描器、测试及登记为「已同步」；语法、相邻留存 63/63、文档关系 9/9 与差异格式为「未发现差异」（退出码 0）。
- 未覆盖范围：POSIX 实机、旧版 Node、真实项目 setup 和跨宿主交互未运行；不扩展支持范围或接入 Hook/CI。
- 未决事项：无新的产品或固定层决策；#83 保持开放。

2026-10-18（PR #98 GitHub Issue → Multica Run Only 冒烟接线）：新增仅允许仓库维护者以精确 Issue 评论触发的 Action，不使用 RDC 轮询。Webhook 地址只经 GitHub Actions Secret 配置；初始阶段只验证单 Agent 读 Issue 与回执，不扩展为自动讨论、Astra 裁决或全自动施工。

- 检查范围：人工核对 GitHub `issue_comment` 触发与非 PR 限制、大小写敏感的第二次校验、事件编号一致性、Runner `permissions: {}`、无 checkout、Secret 不落仓、Webhook 请求幂等及响应 `accepted`/`duplicate`/`skipped`/`ignored` 分类；不改固定层、分发模板、setup 或本仓其他 workflow。
- 依据版本：PR 基线 `08f580bc385d0a44e675d49bd28183e3cf2b2f55`；收尾为该基线加 PR #98 分支工作区；文档关系声明 `docs/agents/doc-pairs.md`，检查命令 `node scripts/check_doc_pairs.mjs`。
- 处理结果：workflow 与本册登记为「已同步」；以上触发条件与安全分支由 GitHub PR 差异人工核对。`check_doc_pairs`、运行时 webhook 投递与远端 Agent GitHub 回执为「未运行」：本轮通过 GitHub connector 远程修改和审查，未在本机/Runner 实际执行这些检查；不得把静态复核写成 9/9 PASS。新增链接目标已在 PR 同时创建。
- 未覆盖范围：Secret 内容不可由 GitHub connector 读取；实际 GitHub → Multica 触发、WebHook 响应的 Run 创建、Runtime 在线状态、Agent 获取事件载荷和发布回执仍需在合并后以真实事件验证；`accepted` 表示创建运行，不表示执行已完成。没有测试 Runtime 离线、旧 token 轮换或多 Agent 调度。
- 未决事项：首次真实冒烟通过前，PR #98 的实现仍不能视为端到端验收完成；失败时优先查 GitHub Actions 日志及 Multica Webhook delivery 记录，禁止因 `duplicate` 结果误认成功。

2026-10-19（GitHub Issue 多模型讨论路由，延续 PR #98 的最小闭环）：将用户每轮模型选择落实为 Owner-only 评论白名单，不修改现有 Pilot、不改固定层/正式产品模板。四个角色到 Agent / Runtime 的对应为：`gemini` → 既有「极速开发助手」/ Antigravity / `gemini-3.8-flash-high`；`glm` → 既有「GLM 编程助手」/ OMP / `zhipu-coding-plan/glm-5.3`；`deepseek` → 既有「快速执行者」/ CodeBuddy / `deepseek-v4.1-flash`；`qoder` → 新建「Qoder CN Discussant」/ Qoder CN / `Qwen3.8-Flash`。四条 **新建** 的独立 `run_only` Autopilot 复用上述 Agent（仅 Qoder Agent 新建），各自拥有 Webhook；不创建新的 Multica Issue。

- 检查范围：新 `.github/workflows/multica-issue-discussion.yml` 的用户身份、仓库、非 PR/open Issue、评论 ID 与原文精确匹配、角色白名单与去重、所有所选 Secret 的先行校验、请求幂等、Webhook 响应、异常信息不泄露凭据；人工核对 Agent Runbook 限制为只读讨论+同一 Issue 的一条回执，不授权源码修改或旗舰模型。
- 依据版本：开工 `dc095b39c7351ed4fb691771c339682afd2f44b7`；收尾为该基线加本轮 PR 分支改动；关联文档关系声明 `docs/agents/doc-pairs.md`，预期检查命令 `node scripts/check_doc_pairs.mjs`。
- 处理结果：workflow 和本册登记为「已同步」；独立本地模拟的 17 项调度解析/安全校验断言 **17/17 PASS**（包括大小写、权限、Secret 全量预检、幂等重复状态、Open Issue）；只是模拟网络，不能替代在线 E2E。`check_doc_pairs` 为「未运行」：本次通过 GitHub 连接器修改仓库且本地不具备完整同版仓库以执行项目检查器；不声称 P1–P11 通过。
- 未覆盖范围：四项 GitHub Actions Secret 尚待持有者从对应 Multica Webhook 复制到仓库；GitHub → 四模型真实 `accepted`、Qoder CN 的 `Qwen3.8-Flash` 实际权限、各 Agent 的 Issue 反馈、Multica 运行最终状态与模型用量尚未验证。不接入 Astra 自动裁决或多轮调度。
- 未决事项：Secret 配置完成后，以一条 `/multica discuss` 在合适的现有 Issue 做首次受控联调，确认三个独立评论与实际调用的模型。未实测前，本项只算路由代码完成、端到端未验收。

## 2026-11 登记册第 3 节原始说明快照

2026-11-10 #117 把登记册第 3 节每行的说明缩短到 80 个汉字以内。下表是缩短前的完整原文，一次性快照，今后不随登记册更新。表中写到的版本、数量和验证状态都是写入当时的情况，现行状态以登记册和各权威正文为准。

| 路径 | 类别 | 状态 | 依据与边界 |
|---|---|---|---|
| [VISION.md](VISION.md) | 产品愿景 | current | 2026-09-09 维护者明确方向；2026-09-22 确认提交历史的用户收益（#8 / #18），该句不表示 commit-msg 已在本仓或全部目标仓生效；2026-09-22 确认文档防腐产品目标（#9 / #20）：开发中检查受影响文档，能确定且已授权的同步，有疑问的指出，新决策交回用户。该段只记目标与取舍，不表示日常自动维护已交付；2026-09-22 增补 #5 裁定：用户在 AI 持续开发后仍能看懂项目结构、关键流程和变化依据，下一位 Agent 能依靠同一份项目知识接续工作。图是表达方式，不是交付数量指标。试点验证尚未开展，该句不表示总览、流程说明或图已交付；2026-09-22 增补 #6 裁定：用户把开发任务交给 AI 后，不必反复提醒安全检查或自己拼接多份报告；交付时能看清检查了什么、哪些问题有依据、如何处理、哪些范围仍未检查。不指定工具。首个试点 yifangbao（施工票 #27）2026-09-23 验收，单次样本不外推，该句仍不表示安全审查能力已交付；2026-09-22 增补 #7 裁定：新增页面和操作沿用项目已确认的视觉约定，用户不必反复提醒 AI 保持一致。不承诺完整设计系统或所有项目统一审美。试点尚未开展，该句不表示视觉约定维护已交付；2026-09-22 增补 #10 裁定：用户交代目标，AI 在已确认目标、验收范围与权限内选用已有技能、传递上下文、推进到完成或真实阻塞；用户不管理技能调用，但看得懂进展和需要自己决定的事项。不表示无感全自动。首个验证 #19 于 2026-09-23 验收（宿主 Cursor 3.21.18 / Windows，单宿主单任务样本，不外推），该句仍不表示自动接续已交付；2026-10-06 增补 #6/#7/#10 三条 2026-09-22 裁定（#26 任务）；2026-10-18 #94 按维护者裁定明确模板优先与质量责任边界，取代旧路线；取舍缘由见 [ADR 001](adr/001-template-first.md)，现行产品政策仍只在 VISION |
| [adr/001-template-first.md](adr/001-template-first.md) | 产品路线 ADR | current | #94 经多 AI 讨论、Astra 裁决与维护者实施授权，取代 VISION 原“先完善纪律自动化，再扩展模板组合”路线；长期投入方向有实际取舍且缺上下文易误读，按固定层 §7.4 留存；现行政策见 [VISION.md](VISION.md)，本行与 ADR 互指，不代表新增能力验收 |
| [DECISIONS.md](DECISIONS.md) | 固定层纪律 | current | 0.4.0；变更规则由正文自身定义 |
| [ARTIFACTS.md](ARTIFACTS.md) | 本仓文档归属 | current | 本轮补齐的内容分类、维护触发和入口登记 |
| [../AGENTS.md](../AGENTS.md) | 本仓 AI 入口 | current | 只提供读取指针。开工除登记册外，还指向文档防腐检查与文档关系声明；#94 扩展原 VISION 指针，设计功能、推进 Issue、处理自动审查及 setup/模板变更前按其判定，不复述政策 |
| [../README.md](../README.md) | 对外导航 | current | 仓库总入口；#94 同步产品摘要，区分支持边界与验证状态，现行政策指向 VISION；能力说明不代替验收 |
| [agents/handoff-verification.md](agents/handoff-verification.md) | 给 agent 的按需说明 | current | 按固定层 §4.1 迁至 docs/agents/。raw 字节仍是第一权威；LF 规范化不剥离 UTF-8 BOM。仅换行与仅 BOM 各自分类，且都非通过。可选 git_blob_id 只记录本机 git 规范化结果，拿不到则字段缺席并写明降级原因 |
| [../scripts/handoff_manifest.js](../scripts/handoff_manifest.js) | 本仓执行辅助 | current | 只读生成与核验交接清单。`--include-git-blob` 调用本机 git hash-object，不伪造 blob id。LF 规范化哈希保留开头 BOM。仅换行记为 `LINE_ENDING_NORMALIZATION_EXPLAINABLE`，仅 BOM 记为 `UTF8_BOM_ONLY_DIFFERENCE`，两者退出码仍非零。未接 hook/CI |
| [../scripts/handoff_bom_classify_repro.js](../scripts/handoff_bom_classify_repro.js) | 本仓执行辅助 | current | 上述分类的手动回归。在系统临时目录写夹具，不改仓库。未接 hook/CI。不是门禁 |
| [agents/doc-pairs.md](agents/doc-pairs.md) | 给 agent 的按需说明 | current | 本仓项目层文档关系声明（P1–P5、P8、P9、P10、P11）。每条只在本文件出现一次，并写明来源、目标范围、检查方式、处理权限。不是跨项目固定层，不要求其他仓手填同一批对子。P8 仍动态抽取交接指引全部 `### 2.x`；P9 核对 CHANGELOG 表述与随包机制一致；P10 核对报告分层表述与随包校验器一致；P11 核对 §9 讨论规程与 setup 分发模板字节 SHA-256 相等；P4/P5 围栏含反引号与波浪号。开工收尾的使用步骤不在本文件，见 freshness-check.md |
| [agents/freshness-check.md](agents/freshness-check.md) | 给 agent 的按需说明 | current | 本仓开工识别核对范围、收尾留下五态记录的流程。不复述这些声明，不新建角色。检查器仍手动运行，未接 hook/CI。流程已写明不等于日常自动维护已交付 |
| [../skills/lazypack-setup/scripts/managed_blocks.mjs](../skills/lazypack-setup/scripts/managed_blocks.mjs) | setup 随包执行辅助 | current | 角色等产物的确定性留存段渲染、托管块写入与最终字节核验；保留原始块外字节并拒绝未展开变量。入口与范围见 managed-blocks §5.3.1；登记册协作区仍走专用执行器，不执行项目命令或配置 Git |
| [../scripts/test_managed_blocks.mjs](../scripts/test_managed_blocks.mjs) | 本仓回归测试 | current | 使用 TEMP 无害夹具核对留存段展开、指纹、块外字节保护和重跑；手动运行，未接 hook，PR 与 main 上经 [tests.yml](../.github/workflows/tests.yml) 运行，不代表真实宿主交互已复验 |
| [../scripts/check_doc_pairs.mjs](../scripts/check_doc_pairs.mjs) | 本仓执行辅助 | current | 只读检查上述声明。先核对 `## 声明` 下的编号与四要素是否在场，再执行 P1–P5、P8、P9、P10、P11。缺字段、未声明或没有实现的编号为 FAIL，不能记 PASS。旧的 X/Y/判定 标记不再被认作声明。P8 不写死 generate/verify。P4/P5 按 CommonMark 跳过反引号与波浪号围栏，开闭须同字符。手动运行。未接 hook/CI。不宣称门禁已生效 |
| [agents/commit-msg-check.md](agents/commit-msg-check.md) | 给 agent 的按需说明 | current | 本仓提交说明格式的只读检查口径（§5.1 标题形状与运行时抽出的 type）。缺省仍读脚本所在仓的 `docs/DECISIONS.md`；`--rules <path>` 只改读哪一份含 §5.1 行的文件。本仓仍手动运行，未接 hook/CI。格式通过不等于语义已验证。不是门禁。2026-09-22 的隔离仓接线没有改这份口径 |
| [agents/section9-discussion-protocol.md](agents/section9-discussion-protocol.md) | 给 agent 的按需说明 | current | §9 多 AI 讨论执行规程（操作细则）。固化基于 issue #36 实践的流程最佳实践：角色定义（主持人/参与者/维护者）、阶段化流程（准备/一轮/二轮/三轮/裁决）、实施边界清晰化（强制项 vs 可选项）、文件与路径规范（统一 `participants/` 有 s）、用户交互协议（"好了"="全部完成"信号、主持人角色切换时机）、常见问题处理（缺席/收敛度/路径不一致等）。减少未来讨论的流程摩擦。与 DECISIONS.md §9 的关系：本文件是操作层，§9 是原则层；2026-10-15 v1.2（#68）：输入材料路径与交付输出目录分开，自包含理由改为独立性与可移植，逐份预检，日期与目录核对，附辅助正则；2026-10-15 v1.3（#74 审查跟进）：隔离执行器写明两条交付通道（能写盘则写交付目录；不能则按 `=== 文件：<文件名> ===` 标记逐文件分节回复，经维护者整段转交后由主持人切分保存，缺节重发不补写），「待创建」仅限本轮新建目录，会议目录与 session-id 在准备阶段锁定；`skills/lazypack-setup/templates/section9-discussion-protocol.md` 分发模板与正文按 P11 声明字节同源；仍为流程文字，未接脚本或 hook，未在真实讨论中复验 |
| [agents/iteration-scope.md](agents/iteration-scope.md) | 给 agent 的按需说明 | current | 迭代范围指引（0.7.0）。草案 C 行为层：两条对称禁令（禁止以"需求未打磨到完美"推迟开工、禁止以"快速迭代"跳过需求澄清）、粒度建议（过大/过小信号）、可验证闭环建议（技术层面）。与 §6.5 单迭代上限补充的关系：§6.5 是可判定的技术约束（进固定层），本文件是行为倡导（指引层），共同源自 #41/#40 讨论与 0.7.0 裁定 |
| [../scripts/check_commit_msg.mjs](../scripts/check_commit_msg.mjs) | 本仓执行辅助 | current | 只读检查候选提交说明的标题格式。不传 `--rules` 时，词表仍从脚本所在仓的固定层 §5.1 节在运行时抽取，脚本内不另写清单：候选行为 `5.1` 及其子条款（`5.1.x`…）开头行，取其中恰好一行带「N 个（`…`）」计数词表者（0.7.0 起为 `5.1.1` 行）。传入 `--rules <path>` 时用同一抽法读该文件；文件缺失或抽不出词表为 exec-failed。本仓仍手动运行，未接 hook/CI，不宣称门禁已生效。2026-09-22 只在本机 Git for Windows 隔离仓用未改行为的副本接通 commit-msg |
| [../scripts/test_check_commit_msg.mjs](../scripts/test_check_commit_msg.mjs) | 本仓执行辅助 | current | 提交说明格式检查器的断言驱动测试套件（issue #75）。9 个测试用例覆盖：默认模式对真实 DECISIONS.md（词表在 `5.1.1` 行）的 format-pass（`fix(setup)`、`chore`）、format-fail（`wip`、缺冒号标题）、not-run（消息文件缺失）；`--rules` 旧布局（词表在 `5.1` 行）向后兼容、现行布局（`5.1` 脚注行 + `5.1.1` 词表行）、无计数词表行 exec-failed（原因写明数量 0）、两行计数词表 exec-failed（数量 2）。在 os.tmpdir() 生成临时夹具，以子进程方式运行检查器，验证状态字面量与退出码，用后清理。手动运行。未接 hook，PR 与 main 上经 [tests.yml](../.github/workflows/tests.yml) 运行 |
| [../.github/workflows/droid.yml](../.github/workflows/droid.yml) | 本仓执行辅助 | current | Factory Droid 第三方 AI 审查触发面（#78）：`@droid` 仅响应 PR 内评论与审查（issue_comment 限 PR 评论，pull_request_review / review_comment 限本仓分支 PR）；action 固定到 v10 提交 `ec767fc`；需仓库 secret `FACTORY_API_KEY`；不是门禁，不替代 `check_doc_pairs`/`check_commit_msg`，结果只作参考 |
| [../.github/workflows/droid-review.yml](../.github/workflows/droid-review.yml) | 本仓执行辅助 | current | Factory Droid 第三方 AI 自动审查（#78）：非 draft 且本仓分支的 PR 在 opened/ready_for_review/reopened 时自动评审；action 固定到 v10 提交 `ec767fc`；需仓库 secret `FACTORY_API_KEY`；不是门禁，不替代 `check_doc_pairs`/`check_commit_msg`，结果只作参考 |
| [../.github/workflows/tests.yml](../.github/workflows/tests.yml) | 本仓执行辅助 | current | 本仓测试 CI（#105）：`pull_request`、推送 `main` 与手动触发；`permissions: contents: read`。`fast` 作业在 ubuntu / Node 24 / Python 3.12 上运行 `node scripts/run_tests.mjs --fast`；`integration` 作业另装 PyYAML 与 TS 夹具依赖后运行夜跑闭环的两个集成测试（Python 夹具 venv 由测试自动装配 mutmut 2.x）。只运行测试，不运行 `check_doc_pairs.mjs`、`check_commit_msg.mjs` 等检查器本身；未设为必需检查，失败只报告不阻断合并。不含 Windows、macOS runner |
| [../scripts/run_tests.mjs](../scripts/run_tests.mjs) | 本仓执行辅助 | current | 本仓测试单一入口（#105）：依次运行 `scripts/test_*.mjs` 与 `scripts/test_parse_mutmut.py`，汇总每个文件的退出码，任一失败退出 1。`--fast` 跳过两个需夹具依赖与网络的集成测试，按关键字参数只运行匹配的测试；被排除的测试在汇总里列为 SKIP 并写明原因。Python 命令依次尝试 `LAZYPACK_PYTHON`、`python`、`python3` |
| [../.github/workflows/qodercn-review.yml](../.github/workflows/qodercn-review.yml) | 本仓执行辅助 | current | Qoder CN 自动审查：官方 Action 不支持国内版账号（token 交换端点 403），绕开 Action 直接运行国内版 CLI `@qodercn-ai/qoderclicn@1.1.65`；CLI 禁用全部工具、空工作目录与配置目录、环境内无 GitHub 令牌，diff 与 PR 标题/描述经文件和 stdin 传入、不在 `run:` 中插值；评论由独立步骤以 `github-actions` 身份发布并按标记原位更新；仅本仓分支非 draft PR；需仓库 secret `QODERCN_PERSONAL_ACCESS_TOKEN`；不是门禁，不替代 `check_doc_pairs`/`check_commit_msg`，结果只作参考 |
| [../.github/workflows/multica-issue-pilot.yml](../.github/workflows/multica-issue-pilot.yml) | 本仓事件触发辅助 | current | PR #98 的 GitHub Issue 评论 → Multica `run_only` 冒烟入口；仅 `jaredshuai` 的精确 `/multica pilot` 在非 PR Issue 触发；GitHub Runner 无仓库写权限，只向 Webhook 转发仓库名、Issue 编号和评论 ID。需 GitHub Actions Secret `MULTICA_GITHUB_PILOT_WEBHOOK_URL`（仅存秘钥，非公开文件），使用评论 ID 幂等；只把 `accepted` 判为已创建 Run，`duplicate`/`skipped`/`ignored` 不冒充成功；Agent 完成、回执及跨阶段编排另行验收。不是本仓 CI 门禁，也不包含产品 setup 能力。 |
| [../.github/workflows/multica-issue-discussion.yml](../.github/workflows/multica-issue-discussion.yml) | 本仓个人调度辅助（非产品功能） | current | GitHub Issue 的 owner-only 命令 `/multica discuss`（默认 Gemini/GLM/Qoder）或显式指定 `gemini glm qoder deepseek` 中 1–4 个不重复角色；仅普通 OPEN Issue 的新评论触发，Python 二次核对账号、原文大小写与 Issue/评论 ID。通过四个独立 Actions Secrets（`MULTICA_DISCUSS_{GEMINI,GLM,QODER,DEEPSEEK}_WEBHOOK_URL`）向已有 `run_only` Autopilot 分发；所有所选 Secret 预检、评论 ID+角色幂等、`accepted` 仅代表创建执行，其他状态失败关闭；Agent 应各自将独立观点写回原 Issue。Runner `permissions: {}`、不 checkout、不允许 Astra/Opus 或任意模型 ID。该辅助仅服务本仓讨论，不替代 Multica Run 完成验收，亦不进入 setup 或跨项目模板；首次真实触发与各 Agent 回执尚待验收。 |
| [../skills/lazypack-setup/SKILL.md](../skills/lazypack-setup/SKILL.md) | setup 执行入口 | current | 以本仓磁盘正文为准；不代表所有宿主或目标仓实测通过。第 2 步有界扫描的排除目录与敏感文件与 document-routing §2.2、doc_scanner 为同一显式集合 |
| [../skills/lazypack-setup/references/document-routing.md](../skills/lazypack-setup/references/document-routing.md) | 文档路由规范 | current | S1 产物：既有文档 8 大知识区归属规范、原位保留登记与同主题判定；首期 preserve-existing 在当前 AGY/Windows 限定沙箱验收完成（见 §4）。Phase 2 受控迁移规约已合入本文件；通用生产迁移仍 UNPROVEN。§2.2 排除目录与敏感文件与 doc_scanner 为同一显式集合（含 `.DS_Store`；敏感文件为精确文件名或明确前后缀） |
| [../skills/lazypack-setup/scripts/verify_hook_install.mjs](../skills/lazypack-setup/scripts/verify_hook_install.mjs) | setup 执行辅助 | current | #85 原生 `.githooks/pre-commit` **只读静态验收**：拒绝缺 shebang/BOM、错误换行（shebang 之后任何 CR 字节，`new`/`existing` 均拒绝：`NEW_HOOK_NON_LF`/`EXISTING_HOOK_NON_LF`）、非法 UTF-8、残缺受管块或 `fp` 漂移、父目录/Hook 符号链接逃逸、明显 `exit` 前置、POSIX 下无有效执行权限及错误 `core.hooksPath`（以 `git config --null` 读取，不剥离值内合法 CR 与尾空格）。成功输出 `CONFIGURED_STATIC_ONLY`，失败非零并附原因码。`existing` 只验证解释器 shebang 语法，无法证明命令实际存在；不执行目标真实 Hook，不等于 Runtime Verified。Node 标准库，Windows 宿主未验收 |
| [../skills/lazypack-setup/scripts/doc_scanner.mjs](../skills/lazypack-setup/scripts/doc_scanner.mjs) | setup 执行辅助 | current | 有界 Markdown 扫描与引用图构建器。证据：Phase 2 主仓应用收尾与本仓只读 scan。已验证：当前 Windows/AGY 隔离沙箱与本仓只读扫描；本机 Windows 上 #13 复跑死链 17→0（消除项均为 `file:` 与代码语境伪链接），临时 fixture 仍检出真死链。不代表外部目标仓生产级自动迁移。排除目录含 `.DS_Store`（路径小写化后按 `.ds_store` 匹配）；敏感文件仍为精确匹配。忽略带 scheme 的 URL（含 `file:`）与纯锚点；抽链前剥离围栏与行内反引号，标题抽取仍用原始正文。排除判定由 `normalizeExcludePaths`（归一化、去重并排序）与 `buildExclusionMatcher` 实现；链接目标先做百分号解码，再按词法路径与 `realRepoRelPath`（真实路径）双重判定，指向排除目录的链接不写入出站/入站引用与死链；`realRepoRelPath` 由 `scanProjectDocuments` 的链接分支与计划器/执行器调用，walk 中的符号链接条目另有一段内联 realpath 防御分支（此类条目本身不被遍历，仅用于阻断越界或指向排除目录的别名）；#83 补齐父级回溯时的悬空链接识别，不把不可解析的链接当成普通缺失目录；普通缺失文件的死链记录与新迁移目标的父级解析保持原语义 |
| [../skills/lazypack-setup/scripts/doc_plan.mjs](../skills/lazypack-setup/scripts/doc_plan.mjs) | setup 执行辅助 | current | 迁移计划生成器（含双指纹与 Section 3 紧凑表修复；归一化排除集合及角色文件及两个根常驻入口的原始字节/缺失快照计入 `planFp`）。留存策略复核契约见 [document-routing §7.2](../skills/lazypack-setup/references/document-routing.md)。证据：Phase 2 应用收尾、fix2 与 #84 回归。已验证：Windows 隔离夹具。不代表外部目标仓生产级自动迁移 |
| [../skills/lazypack-setup/scripts/doc_executor.mjs](../skills/lazypack-setup/scripts/doc_executor.mjs) | setup 执行辅助 | current | 双指纹绑定的受控执行器（含补偿回滚；执行前重算 `planFp` 校验计划完整性，并把 `plan.exclusions` 与指纹中的记录比对，再按排除集合复核每条动作与 `inputDigests` 路径——命中时状态为 `APPROVAL_DRIFT_BLOCKED`、原因码 `EXCLUDED_PATH_BLOCKED`，完整性问题为 `PLAN_INTEGRITY_BLOCKED`，均不落盘）。证据：Phase 2 应用收尾与 S6 沙箱批次。已验证：当前 Windows/AGY 隔离沙箱。不宣称系统级抗崩溃原子性，不代表外部目标仓生产级自动迁移 |
| [../skills/lazypack-setup/scripts/doc_helper.mjs](../skills/lazypack-setup/scripts/doc_helper.mjs) | setup 执行辅助 | current | scan/plan/exec 调度入口。证据：Phase 2 应用收尾与 3 个沙箱 fixture 的真实 Agent 验收。已验证：当前 Windows/AGY 隔离沙箱。不代表外部目标仓生产级自动迁移 |
| [../skills/lazypack-setup/scripts/doc_retention_policy.mjs](../skills/lazypack-setup/scripts/doc_retention_policy.mjs) | setup 执行辅助 | current | #84 只读策略载体快照与结构验证，供计划器及执行器共同使用。契约及兼容边界见 [document-routing §7.2](../skills/lazypack-setup/references/document-routing.md)；不解析正文为 retention JSON，不读取 raw_qa 内容 |
| [../skills/lazypack-setup/scripts/package_manifest.mjs](../skills/lazypack-setup/scripts/package_manifest.mjs) | setup 执行辅助 | current | #108 包清单生成（`generate`）与包检查（`check`），Node 标准库零依赖，只读 skill 目录。检查五项：清单与包内文件一致（路径、LF 规范化后的 sha256、`@version` 工具版本）；`SKILL.md`、`assets/`、`presets/`、`recipes/`、`references/` 的相对链接解析到包内存在的文件、代码围栏必须闭合；配方「源模板」表格与列表的源路径、以及配方正文里以行内代码写出的每个 `assets/` 路径在包内存在；指向本仓的 `docs/formats/`、`docs/quality-gates/`、`scripts/calculate_crap.mjs` 须写明「lazypack-discipline 仓」；必须保持 LF 的文件（所有 `.sh` 与 `assets/mutation/config/` 下全部文件，同 `.gitattributes` 的 `eol=lf` 规则）不得含 CR（`eol`）。`SKILL.md` 第 1 步开头要求装配前运行，失败即停止。测试见 `scripts/test_skill_package.mjs` |
| [../skills/lazypack-setup/MANIFEST.json](../skills/lazypack-setup/MANIFEST.json) | setup 派发工具 | current | #108 分发清单（`lazypack-skill-manifest/1`）：skill 包内除自身外每个文件的路径与 sha256，以及带 `@version` 标记的工具脚本版本。由 `package_manifest.mjs generate` 生成并随包提交；改动包内任一文件后须重新生成，否则包检查失败 |
| [../scripts/test_doc_retention.mjs](../scripts/test_doc_retention.mjs) | 本仓执行辅助 | current | #84 的 63 项 Windows 隔离回归：策略变更/字段删除/文件删除/截断/非法字节/新增、不可读及目录/Junction、未变及缺失兼容、旧计划/指纹绑定、CLI 阻断与 plan→execute 成功、扫描前校验及扫描中漂移、根 Junction、策略载体迁移/覆盖/入站重写拒绝、显式 --exclude 传递、AGENTS/CLAUDE 两旧入口的修改/删除/新增/迁移拒绝、双入口未变兼容和旧单载体快照升级、三载体硬链接迁移及执行器硬链接重写拒绝、scan/plan输出载体及别名保护、载体排除绕过拒绝；阻断分支断言没有输入内容读取、备份/WAL 或迁移落盘。权限失败通过故障注入；Junction 与硬链接为实际夹具。未执行真实 setup 顺序。手动执行 `node --test scripts/test_doc_retention.mjs`，未接 hook，PR 与 main 上经 [tests.yml](../.github/workflows/tests.yml) 运行 |
| [../scripts/test_verify_hook_install.mjs](../scripts/test_verify_hook_install.mjs) | 本仓执行辅助 | current | #85 使用真实 `templates/pre-commit.sh` 四槽渲染、规范 SHA-256 fp 的隔离 Git 回归。新增新 Hook 正文混合 CRLF、既有 Hook（LF shebang + CRLF 正文）不得静默通过、非法 UTF-8 的 lossy-fp 假成功、明显提前 `exit 0`、条件式 `exit 0; fi` 不得误判为不可达、Git config 尾部空格与尾随字面 CR 负例；Linux Node v22.16.0 / Git v2.47.3 **非 root 35/35 PASS**、root 34/34 PASS（权限优先级用例按条件跳过）；补入条件式 `exit 0; fi` 用例后 Node v24.15.0 / Git v2.39.5 **非 root 36/36 PASS**；再补入既有 CRLF 正文与 `core.hooksPath` 尾随字面 CR 两例后 Node v24.15.0 / Git v2.39.5 **非 root 38/38 PASS**。所有真实执行仅在临时无害夹具中进行，不调用目标仓真实 Hook；完整 Windows 安装仍未验证。手动运行，未接 hook，PR 与 main 上经 [tests.yml](../.github/workflows/tests.yml) 运行 |
| [../scripts/test_aggregate_gates.mjs](../scripts/test_aggregate_gates.mjs) | 本仓执行辅助 | current | #86 的14项原生Git Hook隔离回归：完整npm test跨type/test执行一次、聚合失败及短路、每次Hook重新执行、非相邻共享、空白差异不合并、状态优先、空字符串与纯空白wired命令、引号/美元/换行/替换标记及失败隔离。只执行自身创建的无依赖无害夹具，不调用真实业务Hook；未接 hook，PR 与 main 上经 [tests.yml](../.github/workflows/tests.yml) 运行。手动运行 node scripts/test_aggregate_gates.mjs |
| [../scripts/test_doc_scanner.mjs](../scripts/test_doc_scanner.mjs) | 本仓执行辅助 | current | #70 既有 7 项及 #83 新增 12 项，共 19 项回归：归一化与词法排除、真实目录别名的 walk 排除增量、固定 raw-qa/自定义排除与编码链接过滤、仓外与悬空目标失败关闭、计划项真实路径拒绝、执行器自洽指纹后的动作及 inputDigests 复核与零写入、真实子进程 CLI 重复/尾斜杠 --exclude；正常文档和死链作正向对照，含普通文件祖先死链与注入 ENOTDIR 分支。在本机 Windows 11 / Node v22.23.2 与 v24.19.0 的 TEMP 合成夹具上实际使用 Junction 与目录符号链接，19/19 PASS、0 SKIP；其他环境能力不可用时仅对应创建能力记 SKIP，断言失败仍为 FAIL。用例在 os.tmpdir() 下运行，清理前核对根路径并先解除链接。手动运行 node scripts/test_doc_scanner.mjs 或 node --test scripts/test_doc_scanner.mjs，未接 hook，PR 与 main 上经 [tests.yml](../.github/workflows/tests.yml) 运行；不代表真实目标仓 setup 或 POSIX 实机验收 |
| [../skills/lazypack-harvest/SKILL.md](../skills/lazypack-harvest/SKILL.md) | harvest 执行入口 | current | 显式调用边界由该 skill 定义。其 references 与 helper 注释改指本文件现存步骤；本仓没有冻结规格 SPEC.md |
| [../scripts/calculate_crap.mjs](../scripts/calculate_crap.mjs) | 本仓执行辅助 | current | CRAP (Change Risk Anti-Patterns) 计算器 CLI 工具。读取覆盖率和圈复杂度报告（TypeScript: c8 + escomplex; Python: pytest-cov + radon），计算 CRAP 值（complexity² × (1 − coverage)³ + complexity），输出文本摘要和 JSON 报告。默认阈值 6（Uncle Bob 对 AI 代码的建议）。支持 --coverage, --complexity, --threshold, --lang (ts/py/js/javascript/typescript/python), --output。交付于 issue #42 任务 |
| [../scripts/test_calculate_crap.mjs](../scripts/test_calculate_crap.mjs) | 本仓执行辅助 | current | CRAP 计算器的断言驱动测试套件。23 个测试用例覆盖公式计算、阈值过滤、边界情况（0%/100% 覆盖率）、输入验证、TypeScript/Python 双语言支持。在 os.tmpdir() 生成临时 fixtures，以子进程方式运行计算器，验证输出和退出码。手动运行。未接 hook，PR 与 main 上经 [tests.yml](../.github/workflows/tests.yml) 运行 |
| [../scripts/test_skill_package.mjs](../scripts/test_skill_package.mjs) | 本仓执行辅助 | current | #108 包检查的回归测试（node:test，34 个用例）：在系统临时目录单独拷出 skill 目录后检查仍通过、普通文本的 CRLF 检出仍通过；`.sh` 与 `assets/mutation/config/` 下文件含 CR 时失败；改动、删除、新增文件或改 `@version` 而不重新生成清单时失败；断链、跳出包的链接、配方源路径缺失（含源表写法未被识别时的 `assets/` 路径）、裸写本仓路径时失败；代码块内（含列表缩进与引用块里的围栏）的链接、`assets/` 路径以及示例源表/源列表不计；未闭合的代码围栏失败并报开栏行号。未接 hook，PR 与 main 上经 [tests.yml](../.github/workflows/tests.yml) 运行 |
| [../skills/lazypack-setup/assets/mutation/scripts/mutation-baseline.mjs](../skills/lazypack-setup/assets/mutation/scripts/mutation-baseline.mjs) | setup 派发工具 | current | 变异分数基线管理 CLI 工具（夜跑闭环 M1）。从原始工具报告提取统计值并读写 `.mutation-baseline.json`（读写契约见 `formats/mutation-baseline.md` 登记行，v1.0）：init 首次冻结（已有基线或空变异范围拒绝，退出码 1）；check 比较本次分数与基线（回归退出码 2，比较带 1e-9 浮点容差，stdout 给比较结果）；update 棘轮只涨不跌（上调全量重写四个统计值与 updated、持平 no-op 不触碰文件、下调拒绝退出码 2、基线缺失时创建）。--input 指定原始报告，--lang (ts|py，别名 js/javascript/typescript/python，缺省按报告形态自动检测)，--output 覆盖写出路径（默认当前目录 `.mutation-baseline.json`）。报告形态：Stryker JSON（变异体结果数组或 {schemaVersion, files} schema 报告）、mutmut 结果导出 JSON（killed/survived/timeout/suspicious/untested/skipped 类别数组）、最小统计对象 {score, killed, survived, total}（各语言通用）；报告显式分数原样保留（不取整不截断），无显式分数时按检出口径计算 round2((killed+timeout)/total*100，Timeout 计入检出）。零 npm 依赖，纯函数解析，CliError 统一用户错误（退出码 1）。交付于夜跑闭环 M1 |
| [../scripts/test_mutation_baseline.mjs](../scripts/test_mutation_baseline.mjs) | 本仓执行辅助 | current | 变异基线管理工具的断言驱动测试套件。31 个测试用例覆盖：--help、缺子命令、未知子命令、init 缺 --input（stderr 含用法文本）、输入文件缺失、畸形 JSON、Stryker 变异体数组与 schema 报告解析、显式分数优先且原样保留（87.654321 精度不丢失）、统计对象、已有基线时 init 拒绝、空范围（total=0）拒绝、统计字段非法（缺字段、killed+survived>total、score 越界、负数）、check 通过（提高与持平）、浮点容差持平、回归（退出码 2 且 stdout 含分数差）、基线缺失（提示先 init）、基线畸形/未知版本/score 越界、update 上调（统计值与 updated 全刷新）、持平（文件逐字节不变）、拒绝下调（退出码 2）、缺失时创建、mutmut 导出计数与分数（--lang py）、语言别名、--lang 与形态不匹配、自动检测、--output、基线文件物理格式（无 BOM、LF、2 空格缩进、顶层与 baseline 字段集合、updated 时间戳格式）、Timeout 计入检出的分数口径。在 os.tmpdir() 生成临时夹具，以子进程方式运行工具，验证 stdout/stderr 与退出码，用后清理。手动运行。未接 hook，PR 与 main 上经 [tests.yml](../.github/workflows/tests.yml) 运行 |
| [../skills/lazypack-setup/assets/mutation/scripts/parse-stryker-report.mjs](../skills/lazypack-setup/assets/mutation/scripts/parse-stryker-report.mjs) | setup 派发工具 | current | Stryker JSON 报告解析器 CLI 工具（夜跑闭环 M2）。读取 StrykerJS v6/v7 schema 报告（{schemaVersion, files}，v7 的 testFiles 等额外小节忽略），提取 status=Survived 的变异体并转换为统一变异体报告契约 v1.1（顶层 tool/timestamp/mutants/score）：id 加 stryker- 前缀且不含空白、报告坐标已为 1-based 直接透传（Stryker schema 落盘前已把内部 0-based 坐标 +1）、original 从报告内 source 按 1-based 坐标与 end 开区间切片（跨行以 \n 连接）、mutatorName 超出 §4 枚举归 Unknown、路径仅归一分隔符与 ./ 前缀且大小写逐字保留、mutants 按 file/line/column 升序；分数显式值（metrics.mutationScore、顶层 mutationScore/score）原样保留不取整，否则按检出口径 round2((killed+timeout)/total*100)（Timeout 计入检出），空范围记 100；未知状态按契约 §5.3 报错退出 1。--input 必填，--output 缺省输出纯 JSON 到 stdout，落盘时 stdout 改摘要行。零 npm 依赖，纯函数解析，CliError 统一用户错误（退出码 1）。交付于夜跑闭环 M2，parsers 里程碑修复坐标透传 |
| [../scripts/test_parse_stryker.mjs](../scripts/test_parse_stryker.mjs) | 本仓执行辅助 | current | Stryker 报告解析器的断言驱动测试套件。25 个测试用例覆盖：--help、缺 --input（stderr 含用法文本）、未知/缺值/重复旗标、文件缺失、畸形 JSON、裸数组输入拒绝、有效报告（统一格式、仅 Survived、必填字段、排序、1-based 坐标、路径保留与归一）、坐标透传回归（输出坐标与报告 location 逐值相等、original 按同一 1-based 坐标从 source 复算逐字一致；夹具坐标为真实报告口径）、顶层与 mutant 严格字段集合、计算分数（28.57）与显式分数原样保留（42.55/87.654321）及越界拒绝、v6/v7 两代格式、空报告（空 files 与无非存活）、--output 文件物理格式（无 BOM、LF、2 空格缩进、单尾换行）、未知状态报错、坐标越界、替换文本相同、replacement 缺失、跨行 original 切片、id 归一化（数值/字符串/含空白拒绝）、mutatorName 归一化（透传/Unknown/缺失）。在 os.tmpdir() 生成临时夹具，以子进程方式运行工具，验证 stdout/stderr 与退出码，用后清理。手动运行。未接 hook，PR 与 main 上经 [tests.yml](../.github/workflows/tests.yml) 运行 |
| [../skills/lazypack-setup/assets/mutation/scripts/parse_mutmut_report.py](../skills/lazypack-setup/assets/mutation/scripts/parse_mutmut_report.py) | setup 派发工具 | current | mutmut 结果解析器 CLI 工具（夜跑闭环 M2）。读取 mutmut 输出（文本捕获、结果导出 JSON 或原生 .mutmut-cache SQLite，按文件头魔数自动识别），提取 Survived/Suspicious 变异体转换为统一变异体报告契约 v1.1（顶层 tool/timestamp/mutants/score）：文本捕获 = `mutmut results` 输出（状态节 + path:line 条目，进度噪声忽略）+ `mutmut show` 的 unified diff 块，survived/suspicious 条目须按 file+line 配对到 diff 否则退出 1；导出 JSON 与 mutation-baseline.mjs 的 mutmut 类别数组同形，killed/timeout/untested/skipped 等只计数，survived/suspicious 条目须为带 original+mutated 或 diff 的富对象（纯字符串无片段数据，拒绝）；.mutmut-cache（mutmut 2.x，Pony ORM schema v4，mode=ro 只读打开）按 Mutant/Line/SourceFile 三表连接提取权威状态（ok_killed/bad_survived/bad_timeout/ok_suspicious/skipped/untested 映射统一状态，未知值退出 1）、路径与 0 基行号（输出 +1 转 1 基），缓存不含替换片段，survived/suspicious 条目须用 --show 提供 `mutmut show` 输出配对补齐（`mutmut show all` 的 "# mutant <id>" 标记按 id 精确认领，纯 `mutmut show` 输出按 file+line 回退，带标记块只按 id 认领以免 killed 块误配同行存活者，show all 的 "---- path (n) ----" 文件分隔头终结未闭合块），缺配对退出 1 并列出 mutmut show 命令，缺表/损坏 SQLite/断链行退出 1，版本失配告警不阻断；id 按 §3.5 排序后从 1 起编 mutmut-<序号>；单行 -/+ 对按词法记号求最小替换片段并对齐列号（整行/多行回退列 1）；mutationType 按 §4.2 映射表从 diff 归类，兜底 Unknown 并向 stderr 打警告；路径仅归一分隔符与 ./ 前缀且大小写逐字保留；分数显式值原样保留，否则 round2((killed+timeout)/total*100)（Timeout 计入检出、Suspicious 不计入），文本捕获的统计以节标题计数（如 Killed (9) Survived (1)，容忍 emoji、一行多组）为权威口径、条目行仅在节标题无计数时回退参与统计，缓存按全缓存计数计算，空范围记 100，纯 show 捕获无统计省略可选 score；未知状态类别报错退出 1。--input 必填，--output 缺省输出纯 JSON 到 stdout，落盘时 stdout 改摘要行。零第三方依赖（Python 3.8+ 标准库），纯函数解析，CliError 统一用户错误（退出码 1）。交付于夜跑闭环 M2，parsers 里程碑修复分数口径、新增原生 .mutmut-cache 解析与 --show 旗标 |
| [../scripts/test_parse_mutmut.py](../scripts/test_parse_mutmut.py) | 本仓执行辅助 | current | mutmut 报告解析器的断言驱动测试套件。41 个测试用例覆盖：--help/-h、缺 --input（stderr 含用法文本）、未知/缺值/重复旗标、文件缺失、畸形 JSON、非 mutmut 文本与无类别/裸数组 JSON 拒绝、文本捕获有效路径（统一格式、Survived+Suspicious 状态过滤、killed 排除、词法级最小片段与列号、排序、计算分数）、节计数权威回归（Killed 节报 (9) 而条目行缺失仍按节计数得 90）与无计数回退（条目口径 66.67）、mutant 八字段严格集合与枚举、导出 JSON 富条目（列号缺省 1、计算分数 66.67）、计算分数口径（Timeout 计入检出、Suspicious 不计入）与显式分数原样保留（87.654321）及越界拒绝、条目 diff 字段提取、字符串 survivor 拒绝、未知状态类别拒绝、缺 diff 的 survivor 拒绝、纯 show 输出（缺省 Survived、省略 score）、空结果（全杀死文本与空类别数组，分数 100）、路径归一化与大小写保留、--output 文件物理格式（无 BOM、LF、2 空格缩进、单尾换行）、多行 diff 片段连接与坐标、§4.2 分类矩阵（18 对含 Unknown 警告）、id 排序后编号、原生缓存解析（真实 Pony schema sqlite3 夹具：状态映射、0 基行号 +1、--show 标记按 id 配对与 file+line 回退、show all 的 ---- 文件分隔头终结未闭合块、缺 --show 与缺 diff 拒绝并列出 mutmut show 命令、多余 killed 块告警忽略、diff 行号与缓存失配用缓存坐标、未知状态/缺表/损坏 SQLite 拒绝、版本失配告警与缺版本行不告警、无存活空清单不需 --show、文本命名 .mutmut-cache 仍按内容识别为文本、--show 与文本输入误用）、源码可编译（3.8+ 语法约束）。在 os.tmpdir() 生成临时夹具，以子进程方式运行工具，验证 stdout/stderr 与退出码，用后清理。手动运行。未接 hook，PR 与 main 上经 [tests.yml](../.github/workflows/tests.yml) 运行 |
| [../skills/lazypack-setup/assets/mutation/scripts/create-mutation-issues.mjs](../skills/lazypack-setup/assets/mutation/scripts/create-mutation-issues.mjs) | setup 派发工具 | current | 补测 issue 创建 CLI 工具（夜跑闭环 M2）。读取统一变异体报告（契约 v1.1，严格校验顶层与 mutant 八字段/闭合枚举/id 前缀与 tool 一致/POSIX 路径），按消费者约定只保留 status === "Survived"（摘要计 nonSurvivedDropped），应用 .equivalent-mutants.json 豁免（契约 v1.0，file+line+mutationType 三元组精确匹配，reviewRequired 不影响过滤，失配条目不报错、在摘要与 manifest.staleExemptionIds 留痕；--exemptions 缺省不过滤，文件缺失/畸形 JSON/schema 非法/未知 version 退出码 1），按 file 字段精确分组（组按 file 升序、组内保持报告顺序），双轨输出（契约 v1.0）：标题 `[Mutation] {file} - N survivors`（survivors 恒复数）、标签 mutation+nightly（实跑先 gh label list/create 幂等确保，颜色描述用契约建议值，容忍并发 already exists）、body 三小节固定（占位符原样代入不截断、片段含 ≥3 连续反引号时围栏加长、--body-file 传入）+ 队列文件 `.mutation-queue/{file}.json`（version/file/tool/timestamp/issueNumber/mutants 逐字段原样复制，每轮覆盖重写；实跑各组创建/跳过完成后立即原子落盘（临时文件 + rename 覆盖），创建组写新编号、去重跳过组写既有 open issue 编号，gh 中途失败时已完成组条目保留、失败组不写；创建 gh 调用前先删除该组既有队列文件（上轮遗留的陈旧条目先行失效），失败组不留上一轮陈旧条目（fix-stale-queue-cleanup））。模式（fix-issue-creator-defaults 反转默认）：默认（无模式旗标）实跑（去重键「[Mutation] {file} - 」前缀（结尾含一个空格）+ mutation 标签 + open 状态，gh issue list 取候选后客户端精确前缀过滤，命中跳过并在摘要、manifest 与该组队列文件记既有 issue 编号）；--dry-run 预览（写队列与 body 预览 `.mutation-queue/{file}.body.md`，零 gh 调用）；--create-issues 保留为兼容 no-op（创建已是默认行为，与 --dry-run 同用时按预览处理，不再互斥报错）；--assignee 仅实跑有效（与 --dry-run 同用拒绝）；--output 写 manifest（version/mode/tool/timestamp/generatedAt/input/exemptionsFile/summary 四计数/staleExemptionIds/issues 条目，created 条目含 issueNumber+issueUrl，skipped 条目含 skippedIssueNumber，dry-run 条目含 previewPath）。空清单零产物退出码 0。MUTATION_ISSUES_GH 可用 "|" 分隔 argv 前缀替换 gh 供离线测试。退出码 0 成功 / 1 用户错误 / 2 gh 失败。交付于夜跑闭环 M2，parsers 里程碑反转默认模式并清理失败组陈旧队列 |
| [../scripts/test_create_issues.mjs](../scripts/test_create_issues.mjs) | 本仓执行辅助 | current | 补测 issue 创建脚本的断言驱动测试套件。33 个测试用例覆盖：--help、缺 --input（stderr 含用法文本）、未知/缺值/重复旗标、输入文件缺失、畸形 JSON、统一报告 schema 负例（未知顶层字段、mutants 非数组、tool/timestamp 非法、mutant 缺字段/多字段/枚举非法/坐标越界/id 前缀与 tool 不一致/original=mutated/空片段/反斜杠路径/score 越界/非对象条目）、有效 dry-run（分组、队列 schema、mutant 逐字段复制、无 issueNumber、body 预览在场）、stdout 四计数摘要、豁免过滤（命中变异体消失、无 --exemptions 不过滤、空豁免数组合法）、豁免文件缺失/畸形、豁免 schema 负例（未知 version、缺字段/多字段、id/枚举/exemptedAt/reviewRequired 非法、空 reason、重复 id）、陈旧条目留痕（stdout 与 manifest）、空报告零产物、全部豁免零产物、非 Survived 过滤计数、manifest dry-run 面（分组升序、标题模板、labels、queuePath、无 issue 编号）与物理格式（无 BOM、LF、2 空格缩进）、body 模板（三小节顺序、intro 行、变异体小节字段、机读链接、补测指引固定文案）与队列文件逐字段一致、围栏加长（三反引号片段升四反引号）、多行片段逐行渲染、dry-run 零 gh 调用（gh 指向不存在可执行文件仍成功）、gh 失败退出码 2 且 stderr 带细节、兼容旗标假 gh 实跑（--create-issues 作为 no-op 兼容回归：label list 先行、缺失标签补建含建议色、issue create 标题/双标签/--body-file、队列 issueNumber、manifest issueUrl、创建计数）、默认实跑（无模式旗标直接创建：mode=create、队列带新编号、不写 body 预览）、去重跳过（前缀匹配既有 open issue、不再 create、摘要 skipped 计数与 #编号、跳过组队列带既有编号、manifest status skipped）、部分 gh 失败已完成组队列即时落盘且失败组不写、预置陈旧队列后实跑（失败组陈旧文件保持删除、成功组被本轮数据覆盖，fix-stale-queue-cleanup 回归）、--assignee 透传（默认实跑无需旧旗标）与带 --dry-run 拒绝、--create-issues 兼容 no-op（与 --dry-run 同用按预览处理、零 gh 调用）、队列文件覆盖重写。实跑经 MUTATION_ISSUES_GH 指向临时目录假 gh 脚本离线仿真（记录调用日志），不创建真实 issue。在 os.tmpdir() 生成临时夹具，以子进程方式运行工具，验证 stdout/stderr、产物文件与退出码，用后清理。手动运行。未接 hook，PR 与 main 上经 [tests.yml](../.github/workflows/tests.yml) 运行 |
| [../scripts/test_nightly_loop.mjs](../scripts/test_nightly_loop.mjs) | 本仓执行辅助 | current | 夜跑变异测试闭环端到端验证脚本（夜跑闭环 M4 scrutiny 门禁命令，对应本仓 services.yaml commands.test）。用 `scripts/fixtures/sample-{ts,py}` 夹具在系统临时目录独立沙箱各走一遍完整闭环并逐步断言：TS 路径 Stryker → parse-stryker-report → baseline init/check → create-issues --dry-run（VAL-CROSS-001），py 路径 mutmut run（经夹具 run_mutmut.py 包装器归一化退出码：0 与存活位 2 归 0、其余退出码透传非零，非零即失败）→ result-ids 导出 → show all 捕获 → parse_mutmut_report → baseline init/check → create-issues --dry-run（VAL-CROSS-002）；核对退出码与产物契约并按各格式文档完整 schema 断言（统一报告 v1.1：顶层闭合字段集（additionalProperties:false，score 为契约可选字段、出现时校验 [0,100]、省略时放行）、timestamp ISO-8601 UTC 形状、mutant 八字段类型/范围与闭合字段集、id 词形/前缀与 tool 一致且报告内唯一、file 项目根相对 POSIX 路径、mutationType §4 闭合枚举、mutated≠original；基线 v1.0：顶层与 baseline 对象闭合字段集、updated 时间戳形状、score [0,100] 且最多 2 位小数（JSON 序列化文本词法判定，>2 位十进制小数即拒）、killed/survived/total 整数范围、killed+survived≤total；manifest 与队列：tool/timestamp/generatedAt 元数据、summary 五计数、条目 title/labels/queuePath/previewPath/status、队列闭合字段集（issueNumber 实跑可选）、队列 tool/timestamp 与逐字段 mutant），另覆盖基线回归拒绝（VAL-CROSS-004，退出码 2）与豁免过滤（VAL-CROSS-003，豁免条目不入队列）两个跨环节场景与 CLI 表面（--help、非法参数）。--lang ts|py|all 选路径（默认 all），--keep 保留沙箱排查；默认跑完清理沙箱并校验夹具未被污染（node_modules canary），成功与失败清理路径同口径先摘沙箱内 junction（含悬空）再递归删树，防 Windows 删树顺链伤及夹具本体。TS 夹具 node_modules 经 junction 复用不复制；py 优先复用夹具 .venv，缺失时按 dev 依赖清单（pytest>=7,<9、mutmut>=2.4,<3）自动创建（需访问 PyPI 一次）。退出码 0 全过 / 1 任一失败或被跳过。2026-10-07 实跑 22/22 步通过（退出码 0）；同日强化校验与失败清理摘 junction 后复跑 22/22 仍过，junction 摘除语义另以独立临时夹具验证（摘链接不动目标、悬空可摘、缺目录按 0 处理）。同日验证轮 fix-e2e-schema-precision：统一报告顶层/mutant 对象/基线顶层与 baseline 对象/队列五处补闭合字段集断言（schema additionalProperties:false），基线 score 增最多 2 位小数断言，统一报告 score 按 v1.1 改为可选（出现时校验、缺省时基线分数比对跳过）；校验器经内部导出（import 守卫，直接执行本文件行为不变）交由新增伴侣单测离线覆盖拒绝路径与可选字段（14 用例 42 断言，见其登记行），改后复跑 22/22 步通过（退出码 0）。同日精度回归轮 fix-decimal-precision：hasAtMost2Decimals 改按 JSON 序列化文本词法判定（最多 2 位十进制小数，科学计数法按指数换算），0.000000000001、5e-12 等 1e-12 级微小分数与 42.550000000001 式尾差按 >2 位小数拒绝（旧 ×100+1e-9 容差口径会放过，见伴侣单测登记行）；改后 validators 单测 15/15、复跑端到端 22/22 步通过（退出码 0）。手动运行，未接 hook，PR 与 main 上经 [tests.yml](../.github/workflows/tests.yml) 运行。交付于夜跑闭环 M4 |
| [../scripts/test_workflow_templates.mjs](../scripts/test_workflow_templates.mjs) | 本仓执行辅助 | current | GitHub Actions workflow 模板验证脚本（夜跑闭环 M4，VAL-CROSS-005；对应 services.yaml commands.test_workflows）。act/容器不可用时的等效验证：用 `scripts/fixtures/sample-{ts,py}` 夹具在系统临时目录组装「测试仓库」（夹具源 + 模板头注随迁脚本副本 + workflow 模板安装到 `.github/workflows/`），先做结构校验（PyYAML safe_load 语法解析、cron `0 2 * * *` + workflow_dispatch、permissions contents read + issues write、`hashFiles` 基线互补条件、`GH_TOKEN: ${{ secrets.GITHUB_TOKEN }}` 引用、upload-artifact@v4 name/path/if: always()/保留期、run 块引用的 scripts/ 脚本存在且与头注随迁清单集合相等、uses 动作白名单、Node/Python 版本钉位），再以 Git for Windows bash（system32 的 WSL bash 会被拒绝）按 ubuntu runner 默认 `bash -e` 口径逐块执行 workflow 自身的 run 文本并断言退出码与产物：TS 路径 npm ci → npx stryker run → 解析 → 基线 init（无 `--output` 默认落仓库根，验证该默认行为）→ check（hashFiles 判非空分支）→ create-issues if/else 两分支（注入 `--dry-run`，验证豁免过滤链路）→ artifacts 路径逐一在场；py 路径 pip install -r requirements.txt（夹具依赖清单原文执行，经 pyEnv 注入夹具 .venv 的 PATH、不触全局环境，并断言与 pyproject [dev] extras 同源）→ mutmut run（按位标志容忍存活变异体退出码）→ heredoc 导出结果 JSON（该段此前从未被真实执行过，test_nightly_loop 用 JS 复刻等价逻辑）→ show all + 缓存解析 → 基线 init/check → create-issues → artifacts 五路径在场。已知偏差如实声明：npm ci 追加 --dry-run（真实 ci 先删 node_modules 会破坏夹具 junction；--dry-run 校验 lockfile 同步）、create-issues 注入 --dry-run（本仓边界禁止开发期建真实 issue）、actions/* 步骤以等价断言覆盖。豁免分支重跑前清空 `.mutation-queue/`（对齐 CI 全新 checkout 语义：整组被豁免的旧队列文件工具不追溯清理）。`--lang ts|py|all` 选路径（默认 all），`--keep` 保留沙箱；退出码 0 全过 / 1 任一失败或被跳过。需要 PyYAML（pip install pyyaml）、Git for Windows、TS 夹具 node_modules 与 py 夹具 venv（mutmut 2.x，缺失时自动装配）。2026-10-07 实跑 ts 17/17、py 16/16 通过（模板未发现需修复的问题）。手动运行，未接 hook，PR 与 main 上经 [tests.yml](../.github/workflows/tests.yml) 运行。交付于夜跑闭环 M4 验证 |
| [../scripts/test_nightly_loop_validators.mjs](../scripts/test_nightly_loop_validators.mjs) | 本仓执行辅助 | current | test_nightly_loop.mjs 内联校验器的离线模块级单测（夜跑闭环验证轮 fix-e2e-schema-precision 配套，services.yaml commands.test_loop_validators）。经 import 复用端到端脚本导出的校验器（assertUnifiedReport/assertMutantObject/assertBaselineFile/assertNoUnknownFields/hasAtMost2Decimals 与各闭合字段集常量；端到端脚本底部 import 守卫保证 import 不触发 main），只覆盖端到端正常管线跑不到的路径：统一报告顶层、mutant 对象、基线文件顶层与 baseline 对象、队列文档的未知字段拒绝（各契约 schema additionalProperties:false；队列文档以与 readDryRunManifest 调用点同一份 QUEUE_TOP_KEYS 直接断言）、基线 score 最多 2 位小数（87.654321 与全精度浮点被拒、42.55/42.5/整数放行；1e-12 级微小分数与 42.550000000001 式尾差经 caseTinyFractionPrecisionRegression 以词法判定回归拒绝，配套验证轮 fix-decimal-precision）、文档可选字段省略合法性（统一报告 score 可省略、队列 issueNumber 允许在场）与统一报告 score 出现时的类型/范围校验。15 用例 54 断言，毫秒级离线运行，与端到端实跑（commands.test）互补；退出码 0 全过 / 1 任一失败。手动运行，未接 hook，PR 与 main 上经 [tests.yml](../.github/workflows/tests.yml) 运行。交付于夜跑闭环验证轮 |
| [../scripts/fixtures/sample-ts/](../scripts/fixtures/sample-ts/) | 本仓执行辅助 | current | 夜跑变异测试闭环的 TypeScript/Stryker 端到端测试夹具（夜跑闭环 M4）：可独立运行的故意欠测试微型项目。`src/` 三个模块（calculator/grader/discount，77 个变异体）含植入的 `>` vs `>=` 折扣阈值 bug，`tests/` 12 个 mocha 用例刻意留出边界值与整函数覆盖缺口；Stryker 10 配置 json 报告落 `reports/mutation/mutation.json`，不配 thresholds.break（分数门槛由 baseline 承担）。夹具 README 记录 2026-10-06 实测预期：npm test 12 passing、npm run build 通过、Stryker 51 killed / 15 survived / 11 no coverage、分数 66.23%（检出口径）；mocha 钉 ^10.8.2（mocha 12 与 stryker mocha-runner 10 不兼容）、TypeScript 钉 5.9。2026-10-07 经 test_nightly_loop.mjs 实跑复核（15 存活、66.23 一致）。供端到端验证与人工链路演练；README 写明请勿补齐覆盖缺口（夹具价值在存活变异体）。node_modules/dist/reports/.stryker-tmp 不入库（目录内 .gitignore）。交付于夜跑闭环 M4 |
| [../scripts/fixtures/sample-py/](../scripts/fixtures/sample-py/) | 本仓执行辅助 | current | 夜跑变异测试闭环的 Python/mutmut 2.x 端到端测试夹具（夜跑闭环 M4）：可独立安装运行的故意欠测试微型项目。`src/samplepy/` 三个模块（41 个变异体）含与 TS 夹具同款的植入 bug，`tests/` 12 个 pytest 用例留出覆盖缺口；`setup.cfg` [mutmut] 段配置 paths_to_mutate/tests_dir/runner，mutmut 固定 <3（2.x 才写 `.mutmut-cache`，3.x 不认 setup.cfg 配置）；`run_mutmut.py` 包装器归一化 mutmut run 退出码（仅 0 与存活位 2 归一化为 0，其余退出码透传原值，见下），`requirements.txt` 与 [dev] extras 同源、供 py workflow 模板步骤 4 pip 安装。夹具 README 记录 2026-10-06 实测预期（Python 3.12.10 / mutmut 2.5.1 / pytest 8.4.2）：pytest 12 passed、mutmut run 16 killed / 25 survived、分数 39.02%（检出口径）、退出码 2 是存活变异体位标志（预期结果，奇数退出码才是执行失败）。2026-10-07 经 test_nightly_loop.mjs 实跑复核（25 存活、39.02 一致；裸 mutmut run 退出码 2，经 run_mutmut.py 包装器归一化退出 0，包装器 0/2 归一化语义另以桩模块离线验证 16 例通过（模块级 10 例 + 子进程 6 例））。供端到端验证与人工链路演练；README 写明请勿补齐覆盖缺口（夹具价值在存活变异体）。.venv/.mutmut-cache/.pytest_cache 等运行产物不入库（目录内 .gitignore）。交付于夜跑闭环 M4 |
| [../.vscode/tasks.json](../.vscode/tasks.json) | 本仓执行辅助 | current | 夜跑闭环 M3 的 VS Code 手动触发任务模板（vscode-tasks-research 调研交付）。调研结论：VS Code 原生不支持 scheduled tasks（`runOptions.runOn` 仅 `default` 与 `folderOpen`，见调研报告 §2），故按验证契约 VAL-CONFIG-010/011 交付手动触发模板。严格 JSON（无 JSONC 注释）以满足 JSON 解析器验证口径。7 个任务 = 四个核心（run-mutation-tests、parse-results、check-baseline、create-issues）+ 三个 Python 变体（`-py` 后缀）；全部任务 `options.cwd` 显式 `${workspaceFolder}`，脚本路径相对 workspace root 与 `scripts/` 实际布局一一对应；统一报告与 show 捕获落项目根（临时产物；解析器 `--output` 不建父目录，故不落 `reports/mutation/`）；`create-issues` 默认实跑需 gh 认证、预览加 `--dry-run`；`check-baseline-py` 的 `--input` 是 mutmut results-export JSON（baseline 工具不读 `.mutmut-cache`，自备输入，缺口见调研报告 §7.1）。模板面向复制了 `scripts/` 的目标项目，本仓不实际运行 Stryker/mutmut。选型依据与使用方式见 [research/vscode-scheduled-tasks.md](research/vscode-scheduled-tasks.md)。交付于夜跑闭环 M3 |
| [research/vscode-scheduled-tasks.md](research/vscode-scheduled-tasks.md) | 给 agent 的按需说明 | current | VS Code scheduled tasks 调研报告（2026-10-06 快照）：官方任务文档核对 `runOptions.runOn` 全部取值（default/folderOpen，无时间触发器）与 `folderOpen` 的限制（`task.allowAutomaticTasks` 默认 off、untrusted workspace 不运行、事件驱动非定时）；扩展市场调研（Cron Tasks `zokugun.cron-tasks` 主样本：机制、0.2.1、约 7 万安装、MIT；Cron Jobs `mkloubert.vs-cron` 次样本未深审）与「调度器寄生编辑器进程、无补跑」的共同局限；据此决策手动触发 tasks.json + 夜跑定时走 GitHub Actions schedule / 本地 cron·systemd（模板由 integration 里程碑其余任务交付，报告不设前向死链）；模板任务清单、路径口径、shell 注意事项（`&&` 在 Windows PowerShell 5.1 不可用）、已知缺口（baseline 不读 mutmut 缓存等）。时效声明：官方文档与扩展市场状态会过时，复用前重新核对；扩展未经本仓实测。交付于夜跑闭环 M3 |
| [research/recipe-interaction-patterns.md](research/recipe-interaction-patterns.md) | 给 agent 的按需说明 | current | setup 配方交互模式对照研究笔记：横向比对两个随包 preset——`skills/lazypack-setup/presets/python-uv-ruff.md` 与 `ts-biome-vitest.md`（均为 v0.1.0 快照）——归纳二者共同的交互模式，逐节以「Common Pattern / Established Rules」收束：提问时机与「按项补缺」（检测只读、逐项显式确认、未确认不装）、可选组件显式 opt-in 与零外部工具配置写入、前置优先级矩阵与优雅降级（配方失败≠整个 setup 中止）、既有门禁命令 100% 逐字保留与 `source=existing` 溯源、装后两段式验证（安装返回 0 + callable 校验）与零测试诚实报告、指纹漂移/冲突检测与保守退出、三层质检节奏与时间预算。边界与时效：正文首部标 Research Date 2024，与本文件 2026-10-07 提交及两个 preset 的 0.1.0 快照不符，疑为占位；结论只对该两版快照成立，preset 改版后须重新核对。只归纳既有正文，不新增固定层条文、不构成对目标仓的交付；为静态对照阅读，未实跑 preset 以验证这些交互模式在真实目标仓按所述发生。随附于提交 `cd92a9f`（integrate mutation testing recipe，同提交引入 recipes/mutation-testing.md，完成 Wayfinder map #60 下 tickets #65/#66）；正文未声明自身交付票，登记为随附研究材料 |
| [../skills/lazypack-setup/recipes/react-vite-app-shell.md](../skills/lazypack-setup/recipes/react-vite-app-shell.md) | setup 配方 | current | #72 首个可复现 UI 标准装配配方（v1.0.1；v1.0.1 把 Vite 从 8.3.0 升到 8.3.7 以避开已知安全公告）：L2 ShadcnStore 免费 App Shell 1 + L1 shadcn Base Nova，适用 Node 24 + npm + React 19 + Vite 8 + TypeScript 6 + Tailwind 4；含版本与哈希、许可、探测—差异预览—确认—复验步骤、升级 diff 与失败退出。不改固定层、不复述 TS 门禁规则、不迁移包管理器。只对该声明环境与起始副本实测，不外推。起始副本随包分发，在 `skills/lazypack-setup/assets/react-vite-app-shell-1/`（#108） |
| [../skills/lazypack-setup/assets/react-vite-app-shell-1/](../skills/lazypack-setup/assets/react-vite-app-shell-1/) | 官方起始模板 | current | #72 起始副本（0.1.0）：6 条合成任务的 Task catalog + App Shell 1。`SHA256SUMS` 固定 App Shell 1 三文件、16 个 Base Nova 控件与 lockfile；`NOTICE.md` 记免费 Block 的 MIT 来源，无付费 Block 或私人素材。Vite 8.3.0 时已验证 Windows 11 / Node 24.22.1 / npm 11.19.1 冷安装、typecheck、oxlint、Vitest 5/5、生产构建与 Edge 视口渲染；升到 Vite 8.3.7 后在 Linux / Node 24.22.2 与 Windows 11 / Node 24.21.0 复验冷安装与 `npm run verify`，两地构建产物哈希一致；§5.1、§5.2 两个 PowerShell 脚本只在 Windows PowerShell 5.1 上复验；v1.0.1 未重跑浏览器搜索/筛选交互；`New task` / `Open task`、路由、API、桌面外壳未接线 |
| [../skills/lazypack-setup/assets/mutation/workflows/nightly-mutation-ts.yml](../skills/lazypack-setup/assets/mutation/workflows/nightly-mutation-ts.yml) | setup 派发工具 | current | 夜跑变异测试闭环的 GitHub Actions 定时 workflow 模板（TypeScript/Stryker，夜跑闭环 M3）。`on.schedule` cron `0 2 * * *`（UTC，头注注明与 Python 模板同仓启用宜错峰）+ `workflow_dispatch`；顶层 `permissions` contents: read + issues: write；步骤顺序 checkout → setup-node@v4（Node 24）→ `npm ci` → `npx stryker run`（要求 reporters 含 "json"，报告落 `reports/mutation/mutation.json`；头注建议不配 thresholds.break，门槛由 baseline 承担）→ 解析器写统一报告落项目根（`--output` 不建父目录，与 `.vscode/tasks.json` 同口径）→ 基线首次 init（`hashFiles` 判空）/ 常规 check（回归退出码 2 中止后续 issue 创建）→ `create-mutation-issues.mjs`（`GH_TOKEN: ${{ secrets.GITHUB_TOKEN }}` 供 gh CLI，open 同名去重，存在 `.equivalent-mutants.json` 自动加 `--exemptions`）→ `upload-artifact@v4` `if: always()` 上传原生报告、统一报告与 `.mutation-queue/`。文件头注含复制步骤：模板复制到目标项目 `.github/workflows/`、`scripts/` 工具随迁、基线文件须提交进版本库（否则每轮重 init、棘轮失效）；每步骤有中文内联注释。YAML 经 PyYAML safe_load 验证通过。交付于夜跑闭环 M3 |
| [../skills/lazypack-setup/assets/mutation/workflows/nightly-mutation-py.yml](../skills/lazypack-setup/assets/mutation/workflows/nightly-mutation-py.yml) | setup 派发工具 | current | 夜跑变异测试闭环的 GitHub Actions 定时 workflow 模板（Python/mutmut 2.x，夜跑闭环 M3）。与 TS 模板同构（同一 cron `0 2 * * *`、permissions、issue 创建与 artifacts 面板），差异如实反映工具链：同时 setup-python@v5（3.12）与 setup-node@v4（baseline 与 issue 创建工具是 Node 程序）；依赖安装固定 `pip install "mutmut<3"`（3.x 不再写本模板读取的 `.mutmut-cache`）；`mutmut run` 用 `continue-on-error` 容忍存活变异体导致的非零退出（真实崩溃由下一步导出/解析失败拦截）；解析先 `mutmut show all > .mutmut-show-all.txt` 再 `--input .mutmut-cache --show` 传入解析器；导出步骤（fix-python-workflow-baseline 新增）：mutmut 2.x 无一键导出 JSON 的子命令（results 为人读文本、junitxml 为 XML），workflow 内用官方 `mutmut result-ids <status>` 按六类状态取变异体 ID 组装 `mutmut-results-export.json`（各类别字符串数组，只供基线按类别计数，不作为解析器输入；该步不容忍，缓存缺失直接失败）；基线不再条件跳过——按 TS 模板同款 `hashFiles('.mutation-baseline.json')` 互补条件拆为 init（首轮）/check（常规，回归退出码 2 中止后续 issue 创建）两步，输入即上述导出文件（`--lang py`），baseline 工具不读缓存、曾要求自备导出文件的历史缺口见调研报告 §7.1；artifacts 另含 `.mutmut-cache`、`.mutmut-show-all.txt` 与 `mutmut-results-export.json`。每步骤有中文内联注释，baseline 命令与 `.vscode/tasks.json` §5.1 表同口径（tasks.json 与 runner 脚本的自备输入边界未随本票改动）。YAML 经 PyYAML safe_load 验证通过；导出步骤经 WSL bash 5.2.21 + Python 3.12.3 以 mutmut 2.5.1 桩实跑验证，产物接 `mutation-baseline.mjs` init/check 实测。交付于夜跑闭环 M3，integration 里程碑修复基线静默跳过 |
| [../skills/lazypack-setup/assets/mutation/scripts/nightly-mutation-runner.sh](../skills/lazypack-setup/assets/mutation/scripts/nightly-mutation-runner.sh) | setup 派发工具 | current | 夜跑变异测试闭环的本地 cron/systemd 定时触发面包装脚本（夜跑闭环 M3 integration）。一条命令整合四步（与两个 GitHub Actions workflow 模板、.vscode/tasks.json 同口径）：运行变异测试（ts: npx stryker run，前置 node_modules/.bin/stryker 存在性检查避免无人值守时 npx 挂起等网络安装；py: mutmut run，存活/超时/可疑变异体的按位或退出码按预期输入放行，真实执行/配置失败就地裁决（按 mutmut 2.x 位标志语义显式分类：0=全部杀死、位 1=致命错误、位 2=存活、位 4=超时、位 8=可疑，1-15 按位组合、奇数即致命错误位、>=16 越界码中止并沿用退出码；traceback 信号保留为额外保险 + .mutmut-cache 存在性与 mtime 新鲜度校验，缺失/陈旧缓存不进入解析，click 用法错误的退出 2 由新鲜度校验拦截区分，mutmut_exit_meaning 把退出码翻译成人读类别；比 Actions continue-on-error 更严格，那边由后续导出/解析硬失败兜底））→ 解析存活变异体为统一报告落项目根（ts: parse-stryker-report.mjs 读 reports/mutation/mutation.json；py: 先 mutmut show all 捕获 .mutmut-show-all.txt 再 parse_mutmut_report.py --input .mutmut-cache --show）→ baseline 首次 init/之后 check（回归退出码 2 中止闭环；py 需自备 mutmut-results-export.json，缺文件跳过并记 WARN，缺口延续调研报告 §7.1 不伪装）→ create-mutation-issues.mjs（存在 .equivalent-mutants.json 自动加 --exemptions，--dry-run 零 gh 调用）。日志管理：带时间戳日志落 --log-dir（默认 MUTATION_LOG_DIR 或 /tmp/nightly-mutation），stdout/stderr 经 tee 双写控制台与文件，--log-keep（默认 14 天）到期自动清理。错误处理：set -euo pipefail + ERR trap 兜底未包裹命令 + run_step 逐步包装，任一步失败沿用工具退出码退出。参数：--lang ts|py（默认 ts）、--project-dir（默认脚本上级目录，即脚本位于 <项目>/scripts/ 时）、--log-dir、--log-keep、--dry-run、--help。验证：bash -n（WSL Ubuntu bash 5.2.21）通过、shellcheck 0.10.0 零告警（含 style 级，官方静态二进制放系统临时目录未装系统）、git 索引模式 100755（VAL-CONFIG-007 execute 权限，NTFS 工作区无 POSIX 位以索引为准）；冒烟：--help 退出 0，非法 --lang/--log-keep、未知参数、项目目录不存在、缺 node 依赖各错误路径退出 1 且日志落盘（经 wsl→Windows 退出码直测）；fix-local-runner-mutmut-failures 就地裁决冒烟与 fix-runner-mutmut-exit-classification 位标志分类冒烟（mutmut 桩，WSL bash 5.2.21）：全杀 0、存活 2、超时 4、存活+超时 6、存活+可疑 10 加新鲜缓存五条预期路径均继续进解析（解析桩退出码 3 传出，WARN 逐码类别核对）；致命位奇数 1/3/7、越界 16、退出 2 无缓存更新（click 用法错误口径）、退出 0 无缓存、退出 1 含 traceback 七条真实失败路径分别以对应退出码中止且不进解析，起跑标记无残留。.gitattributes 对该路径固定 eol=lf（bash 不容忍 CRLF）。交付于夜跑闭环 M3，integration 里程碑裁决 mutmut 非零退出（fix-local-runner-mutmut-failures）并按 mutmut 位标志语义细分退出码分类（fix-runner-mutmut-exit-classification） |
| [../skills/lazypack-setup/assets/mutation/config/crontab.example](../skills/lazypack-setup/assets/mutation/config/crontab.example) | setup 派发工具 | current | 夜跑变异测试闭环的 crontab 示例（夜跑闭环 M3 integration）：TS 每天 02:00 / PY 03:30 错峰（本机时区，与 GitHub Actions 的 UTC 不同），调用 nightly-mutation-runner.sh 并丢弃控制台输出避免 cron 邮件刷屏（完整日志由脚本自身落 --log-dir）；头注列 cron 三类坑（PATH 短需补 nvm/homebrew/~/.local 等位置、不加载 .bashrc/.profile、时区口径）与 gh 凭据来源（GH_TOKEN 优先，其次 gh auth login 持久凭据，都不可用先 --dry-run 验证链路）；附可选 flock 防重叠变体（cron 不防重叠，systemd timer 天然防）。占位符 YOUR_USER_HERE/YOUR_REPO_HERE。交付于夜跑闭环 M3 |
| [../skills/lazypack-setup/assets/mutation/config/mutation-testing.service](../skills/lazypack-setup/assets/mutation/config/mutation-testing.service) | setup 派发工具 | current | 夜跑变异测试闭环的 user 级 systemd service 模板（夜跑闭环 M3 integration，无需 root）：Type=oneshot，ExecStart 经 /usr/bin/env bash 调 nightly-mutation-runner.sh（argv[0] 恒存在，占位路径阶段也能过 systemd-analyze verify），--log-dir 演示 %h/.local/state/nightly-mutation；TimeoutStartSec=4h（超时按失败中止闭环）；GH_TOKEN 注释开关；无 [Install]（仅由同名 timer 触发，避免误 enable 成开机自跑）。头注含安装步骤（~/.config/systemd/user、daemon-reload、enable --now timer、list-timers、journalctl --user）、loginctl enable-linger 建议、py 复制改名错峰说明。systemd-analyze 255.4 --user verify 通过。交付于夜跑闭环 M3 |
| [../skills/lazypack-setup/assets/mutation/config/mutation-testing.timer](../skills/lazypack-setup/assets/mutation/config/mutation-testing.timer) | setup 派发工具 | current | 夜跑变异测试闭环的 user 级 systemd timer 模板（夜跑闭环 M3 integration，触发同名 mutation-testing.service）：OnCalendar=*-*-* 02:00:00（每天 02:00 本地时间，头注注明与 GitHub Actions 的 UTC 口径不同，py 版复制改名后 03:30 错峰）；Persistent=true（关机/休眠错过补跑）；RandomizedDelaySec=15m（避免整点集中，可删）；[Install] WantedBy=timers.target。systemd-analyze 255.4 verify 通过、calendar 解析 *-*-* 02:00:00 正常（Normalized form 一致、能算出下次触发）。交付于夜跑闭环 M3 |
| [quality-gates/mutation-testing.md](quality-gates/mutation-testing.md) | 给 agent 的按需说明 | current | 变异测试运营手册，包含三个操作程序：(1) 阈值冻结策略（baseline 冻结、新代码 ≥80%、遗留代码豁免、重构时提升）；(2) 等价变异体豁免流程（识别 → 审查 → 记录，含 equivalent-mutants.json 架构）；(3) 胶水代码边界定义（逻辑层需变异测试、适配层豁免，含架构信号与 Stryker/mutmut 配置示例）。引用 Uncle Bob 的 CRAP 阈值建议（人类 4，AI 6-8）。交付于 issue #42 任务 |
| [quality-gates/nightly-mutation-loop.md](quality-gates/nightly-mutation-loop.md) | 给 agent 的按需说明 | current | 夜跑变异测试闭环运营指引（夜跑闭环 M4）：从零到运行的完整操作手册——闭环流程与前置条件、GitHub Actions 设置（TS/PY workflow 模板复制步骤与 secrets 配置、触发与监控）、本地 cron 与 systemd timer 设置、VS Code tasks 设置（含已知限制）、基线管理（init/check/update 与棘轮策略、基线文件须提交版本库）、等价变异体豁免流程（识别→创建→过滤→维护）、agent 集成指引（队列文件格式与补测工作流示例）、故障排查（变异测试运行失败、基线误报回退、gh 创建失败、Windows mutmut、运行慢、等价变异体过多、CI 超时、py 基线格式等场景）与交叉引用（#37 质检分层节奏、#42 变异测试运营手册）、附录 TS/PY 完整命令序列。面向复制 scripts/ 与模板后的目标项目操作者与 agent；示例按现行脚本口径（`--dry-run` 预览、默认实跑创建）。本仓不运行该闭环，指引不表示任何目标项目已装配。交付于夜跑闭环 M4 |
| [formats/unified-mutation-report.md](formats/unified-mutation-report.md) | 给 agent 的按需说明 | current | 夜跑变异测试闭环的统一变异体报告格式契约 v1.1（unified-mutation-report.json）：顶层 tool/timestamp/mutants（1.1 起新增可选顶层 score）与 mutant 的 id/file/line/column/mutationType/original/mutated/status 字段约束，mutationType 与 status 闭合枚举及 Stryker/mutmut 归一化映射，draft-07 JSON Schema 与 TS/Py 完整示例，消费者约定与演进规则。是 parse-stryker-report.mjs 与 parse_mutmut_report.py 的输出契约（两个解析器均已交付，见各自登记行）。交付于夜跑闭环 M1，1.1 增量于 M2 |
| [formats/mutation-baseline.md](formats/mutation-baseline.md) | 给 agent 的按需说明 | current | 夜跑变异测试闭环的基线文件契约 v1.0（`.mutation-baseline.json`）：顶层 version/updated/baseline 与 baseline 的 score（保留工具报告小数、最多 2 位、0–100）/killed/survived/total 字段约束，同源与 killed+survived≤total 跨字段规则，init/check/update 三场景与只涨不跌棘轮、退出码约定（0/1/2），目标项目根存储位置与必须纳入版本库，draft-07 JSON Schema 与完整示例，更换工具或 mutate 范围须重新 init 的边界。是 mutation-baseline.mjs 的读写契约（工具已交付，见其登记行）。交付于夜跑闭环 M1 |
| [formats/equivalent-mutants.md](formats/equivalent-mutants.md) | 给 agent 的按需说明 | current | 夜跑变异测试闭环的等价变异体豁免文件契约 v1.0（`.equivalent-mutants.json`）：顶层 version/exemptions 与豁免条目的 id/file/line/mutationType/reason/exemptedBy/exemptedAt/reviewRequired 八个必填字段，file+line+mutationType 三元组定位与匹配语义（含同三元组碰撞、陈旧条目、与统一报告 §8 语义键表述的取舍与理由），reason 的可检验论证要求（恒等/不变式/不可达三型、建议结构与失效条件），reviewRequired 待复核语义与配置级豁免登记，draft-07 JSON Schema、完整示例与过滤演示。是 create-mutation-issues.mjs 豁免过滤的读取契约（工具已交付，见其登记行）。运营手册 §2.4 的内联记录格式不是本契约。交付于夜跑闭环 M1 |
| [formats/mutation-issue-template.md](formats/mutation-issue-template.md) | 给 agent 的按需说明 | current | 夜跑变异测试闭环的补测 issue 模板契约 v1.0：按统一报告 `file` 字段精确分组，每组产出双轨输出（一人读 GitHub issue + 一机读队列文件 `.mutation-queue/{file}.json`）。标题恒为 `[Mutation] {file} - N survivors`（N 为豁免过滤后存活数、创建时刻计数，survivors 恒复数，标题前缀兼 open 去重键），body 三小节固定（存活变异体清单逐字段呈现 mutant 对象、机读数据相对链接、补测指引固定文案）与渲染规则（占位符原样代入不截断、反引号围栏加长规则、--body-file 传入），队列文件 version/file/tool/timestamp/issueNumber（dry-run 省略）/mutants（逐字段原样复制）与 body 逐字段一致要求，标签恒为 mutation+nightly（创建前经 gh label list/create 确保存在，颜色描述为建议值）与默认不指派 assignee（可选 --assignee 规划接口，不做按文件路由）。是 create-mutation-issues.mjs 的输出契约（工具已交付，见其登记行；开发期测试走 dry-run）。交付于夜跑闭环 M1 |
| [../CHANGELOG.md](../CHANGELOG.md) | 本仓对外变更记录 | current | Keep a Changelog 1.1.0 骨架加版本区段，非受管文件（无 lazypack 标记）。版本区段经 `skills/lazypack-setup/templates/changelog.mjs` 的 `release` 子命令从提交历史编译；`[0.4.0]` 区段为 2026-10-04 按标签日期回填（`--to v0.4.0`）。本仓手动运行 init/check/release，未接 hook/CI；文件存在不等于后续版本区段会自动生成 |
| [agents/changelog-tool.md](agents/changelog-tool.md) | 给 agent 的按需说明 | current | `templates/changelog.mjs` 的唯一判定口径：子命令、四态退出码、check 结构子集、release 的提交映射与人工修改保护、setup 播种边界。脚本帮助文本不复述规则细节 |
| [../skills/lazypack-setup/templates/changelog.mjs](../skills/lazypack-setup/templates/changelog.mjs) | setup 派发工具 | current | CHANGELOG 播种（init）、结构校验（check）与发版编译（release）实现，Node 标准库零依赖。setup 将其原样复制为目标仓 `scripts/changelog.mjs`（非受管文件，存在即保留不覆盖）。结构合规不等于条目由提交真实生成。未接 hook/CI |
| [agents/report-layers.md](agents/report-layers.md) | 给 agent 的按需说明 | current | 交付报告「用户体验与证据分层」段落的唯一判定口径：何时必填、段落形态、四个层标签、两轴状态词、字段规则与边界。源于 #32（测试编排前置条件混入用户步骤）与 #33（只对照控制逻辑未对照体验）。本仓交接指引 §1 已挂指针 |
| [../skills/lazypack-setup/templates/check_report_layers.mjs](../skills/lazypack-setup/templates/check_report_layers.mjs) | setup 派发工具 | current | 分层段落播种（init，存在即 exists-kept 不重复追加）与结构校验（check，format-pass/format-fail/not-run/exec-failed）实现，Node 标准库零依赖。setup 将其原样复制为目标仓 `scripts/check_report_layers.mjs`（非受管文件，存在即保留不覆盖）。结构合规不等于报告陈述真实。未接 hook/CI |
| [interviews/2026-09-04-founding-interview.md](interviews/2026-09-04-founding-interview.md) | 立项来源 | reference | 历史去敏访谈，不覆盖现行愿景与纪律 |
| [proposals/](proposals/) | 讨论材料入口 | reference | §9 固定层讨论的提案原文入口，讨论前状态。提案不等于已采纳，采纳结果以 DECISIONS.md 与本册登记为准。子文档各自状态需要核实，不将整个目录认作实施基线 |
| [proposals/issue-71-acceptance-oracle.md](proposals/issue-71-acceptance-oracle.md) | 讨论材料 | reference | （补登记）2026-10-09（issue #71）验收基准冻结提案：测试预言机问题——代码与测试共享同一错误假设时测试全绿只证明实现符合断言，不证明断言符合需求；提案比较三种落点并起草条文，状态「待讨论」。不是条文生效依据，未收束；若开会讨论，留档落 reviews/ |
| [proposals/issue-29-commit-footer-semantics.md](proposals/issue-29-commit-footer-semantics.md) | 讨论材料 | reference | （补登记）issue #29 commit 脚注语义提案原文。讨论已于 reviews/2026-01-07-commit-footer-semantics/ 收束并经维护者裁定，现行条文为 DECISIONS.md §5.1（0.6.0）。本行只登记提案原文位置，不表示提案原文有现行效力。其讨论留档见下一条 reviews/ 行 |
| [reviews/2026-01-07-commit-footer-semantics/](reviews/2026-01-07-commit-footer-semantics/) | 讨论留档 | current | issue #29「Commit 脚注词表语义」§9 讨论留档（5 位参与者，两轮：独立意见 + 互评，第三轮投票经主持人建议跳过）。已收束：`RULING.md` 记维护者 jaredshuai 2026-01-07 裁定——保持 §5.1 集中（4:1）、版本 0.5.0→0.6.0（3:2）、检查器句不入条文（4:1）；实施清单已勾选。**为 DECISIONS.md 0.6.0 的生效依据**，对应现行条文 §5.1（脚注 `Refs` 关联 vs `Closes` 关闭、封闭白名单排除 `Fixes` 等平台保留词），见其版本历史 0.6.0 行（2026-01-07，同引 issue #29）。`round-1/`（提示词、五份 opinion.md 与 summary.md）与 `round-2/`（提示词、五份 round-2-response.md 与 summary.md）为真实内容。仅登记讨论留档与其生效版本，不表示下游目标仓已获取 0.6.0 快照 |
| [reviews/](reviews/) | 讨论材料集合入口 | reference | 子文档各自状态需要核实，不将整个目录认作实施基线 |
| [reviews/README.md](reviews/README.md) | 讨论留档索引 | current | 2026-11-10 #118 新增。`docs/reviews/` 下六个讨论目录各一行，指向裁决或综述文件和对应固定层版本。只是检索入口：不改写留档原文，不决定议题状态，状态以各目录裁决文件和 DECISIONS.md 版本历史为准 |
| [reviews/2026-09-10-document-homes-adoption/](reviews/2026-09-10-document-homes-adoption/) | 讨论留档 | current | 2026-09-10 文档归属正式采纳三轮会议留档、表决与维护者裁定，0.3.0 生效依据 |
| [reviews/2026-09-22-release-tag-semantics/](reviews/2026-09-22-release-tag-semantics/) | 讨论留档 | current | §5.7 发版与标签语义修订 §9 会议留档，维护者已裁定批准（round-3/tally.md §七），0.4.0 生效依据。**本仓自生效提交起打 v0.4.0，0.3.0 不追溯补标** |
| `docs/reviews/2026-09-07-lazypack-harvest/`（历史登记路径，当前工作区与 Git 树均不存在） | 讨论留档 | reference | 历史记录曾描述为未完成的讨论材料；当前未找到该目录或可保留的工作区副本，去向未核实，不把它当作可访问入口。不是现行 harvest 规范；现行入口仍是已跟踪的 [skills/lazypack-harvest/SKILL.md](../skills/lazypack-harvest/SKILL.md) |
| [reviews/2026-10-06-prompt-lean-tool-rich/](reviews/2026-10-06-prompt-lean-tool-rich/) | 讨论留档 | reference | 2026-10-06「提示词瘦、工具肥」固定层提案（issue #36）会议材料，**讨论未收束，不是条文生效依据**。按 §9.5 核对：**本议题无任何可用评审原文**——`round-1/`、`round-2/`、`round-3/` 下 `participant-1..5/` 全部产物与 `round-3/tally.md` 均为已跟踪的 71 字节占位桩（内容为「本文件在交互式对话中未生成真实内容。」），提交 `0b05e81` 的「round 1 complete」与磁盘事实不符。2026-10-07 补第一轮 Participant 2 席位真实意见，落在 `round-1/**participants**/participant-2/`（该路径开工时不存在，系按 `README.md` 输出清单与该席位提示词的交付路径新建）。**留档路径不一致待裁**：README 与五份提示词写 `participants/`（有 s），已跟踪桩在 `participant-N/`（无 s），`round-2/`、`round-3/` 同为无 s 写法；统一需移动 15 个已跟踪文件并更新提示词与 README 引用，属维护者动作。`round-1/prompts/`、`templates/` 与 `README.md`、`EXECUTION-*.md` 为真实内容。根目录另有未跟踪的 `round-1/`（participant-a..e 提示词）与 `round-2/scrutiny-round-2-issue-analysis.md`，命名体系（a–e）不同，疑似此前运行写错目录，未纳入、未读、未删除。固定层条文本轮未改，issue #36 仍为 OPEN |
| [reviews/2026-09-05-lazy-setup/](reviews/2026-09-05-lazy-setup/) | 讨论留档 | current | 2026-09-05「Lazy setup 大方案」§9 讨论留档（3 位参与者 A/B/C，三轮，19 项均形成多数：14 项 3∶0、5 项 2∶1，无僵局、无维护者待裁项）。已收束：`vote.md` 记第三轮计票与固定层落地范围——唯一改固定层者为 V15=A 在 §2.3 末追加 hook 句，按独立版本票升为 0.2.0；S1—S4 全流程已完工（`synthesis.md` 记 S1 规格 / S2 实现 / S3 隔离试用 / S4 文档收尾均 Done，含「已完成真实试点验证」等有限受控结论）。**其生效版本为 DECISIONS.md 0.2.0**；该版号不在 DECISIONS.md 现行版本历史与文首版本行中（现记 0.5.0 / 0.6.0 / 0.7.0 三条），故本条只据 `vote.md` 的「改为 0.2.0」与 §2.3 现行句自证对应条文为 §2.3（本仓不保留 0.2.0 版本记录）。`participants/` 下 A、B、C 三个子目录各自的 `round-1.md`—`round-3.md`，以及议题根目录的 `round-3-ballot.md`、`vote.md`、`synthesis.md` 为真实内容。仅登记讨论留档与其按票生效的条文，不表示该讨论提到的实施范围在任意目标仓已交付 |
| [reviews/2026-10-06-iterative-dev-architecture/](reviews/2026-10-06-iterative-dev-architecture/) | 讨论留档 | current | 2026-10-06「迭代开发与架构复盘」§9 会议留档（issue #41 反重前置规划 + 需求文档生命周期、issue #40 每轮迭代后的人工架构复盘），二轮讨论通过并经维护者裁定，0.7.0 生效依据。草案 A（§4.1 文档二分判据）与草案 B（§7.7 跨票据结构复盘）通过纳入固定层；草案 C（单迭代上限）拆分为 §6.5 可判定内核 + `docs/agents/iteration-scope.md` 行为指引。`round-1/` 五位参与者意见、`round-2/` 评估与维护者最终裁定（`FINAL-RULINGS.md`）为真实内容。Closes #41, Closes #40。2026-10-08 收尾文档防腐：P1/P2/P3 失败（固定层 0.7.0 需同步到 setup skill，待另有授权），P4/P5/P8 通过，iteration-scope.md 登记准确性人工审查通过，详见系统临时目录 `lazypack-discipline-freshness-check-2026-10-08.md` |
