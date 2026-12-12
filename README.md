# lazypack-discipline

面向代码项目的工程纪律懒人包：在 [Matt Pocock 的 skills](https://github.com/mattpocock/skills) 地基上，装配正式维护的纪律、Hook、脚本、配置与配方。支持边界和验证状态见 [产品愿景](docs/VISION.md)。

产品目标与设计取舍见 [产品愿景](docs/VISION.md)；维护本仓时，先读 [文档归属与产物登记册](docs/ARTIFACTS.md)。愿景描述目标，实际能力以产品文件与验收证据为准。

## 两层结构

- **固定层**:跨项目不变的条文,当前版本为 0.7.0,见 [docs/DECISIONS.md](docs/DECISIONS.md)。改它要走多 AI 讨论章程。
- **项目层**：每个仓库编译一次的平台细节（打包上传、lint/format/类型工具、验证命令、访谈材料留存策略）。由 [skills/lazypack-setup](skills/lazypack-setup/) skill 生成。

## 目录

| 路径 | 放什么 |
|---|---|
| `docs/VISION.md` | 产品核心思想与设计判断，当前产品方向的正文 |
| `docs/adr/001-template-first.md` | 记录模板优先路线取代旧优先级的决定、理由与代价 |
| `docs/ARTIFACTS.md` | 本仓文档归属、更新触发、入口状态与维护流程 |
| `AGENTS.md` | 维护本仓的 AI 读取入口 |
| `docs/DECISIONS.md` | 固定层条文，当前版本 0.7.0，唯一事实源 |
| `docs/agents/handoff-verification.md` | 多 Agent 跨阶段交接清单与核验指引 |
| `docs/agents/doc-pairs.md` | 本仓文档关系声明：来源、目标范围、检查方式、处理权限 |
| `docs/agents/freshness-check.md` | 本仓开工与收尾的文档防腐检查；写明流程不等于自动维护已交付 |
| [属性与状态机生成式验证](docs/quality-gates/property-testing.md) | 候选门禁：从普通单测到有限模型之间的选择、快慢分层与反例回归 |
| [破坏性命令拦截与目录写锁护栏](docs/quality-gates/command-guardrails.md) | 候选护栏：真实 JSON 解析、fail-closed 两档命令拦截（Bash + PowerShell）与目录写锁 |
| `docs/quality-gates/mutation-testing.md` | 变异测试运营手册：阈值冻结、等价变异体豁免、胶水代码边界定义（含 Stryker/mutmut 配置示例） |
| `docs/quality-gates/nightly-mutation-loop.md` | 夜跑变异测试闭环运营指引：GitHub Actions / 本地 cron / VS Code 三种触发面设置、基线管理、等价变异体豁免流程、agent 集成与故障排查 |
| `docs/formats/` | 夜跑闭环数据契约四份：统一变异体报告、基线文件、等价变异体豁免、补测 issue 模板 |
| `docs/interviews/` | 立项访谈的去敏整理稿；原始记录在私有 vault |
| `docs/reviews/` | 多 AI 讨论留档（按 `<日期>-<议题>/`）；使用具体材料前按登记册核实其状态 |
| `CHANGELOG.md` | 本仓对外变更记录（Keep a Changelog 1.1.0；版本区段经 `skills/lazypack-setup/templates/changelog.mjs` 从提交历史编译） |
| `docs/agents/changelog-tool.md` | `changelog.mjs` 的判定口径：子命令、四态退出码、结构子集与保护行为 |
| `docs/agents/report-layers.md` | 交付报告「用户体验与证据分层」的判定口径；配套随包校验器 `templates/check_report_layers.mjs` |
| `scripts/` | 通用辅助脚本；`scripts/handoff_manifest.js` 提供跨阶段交接同源清单生成与核验；`scripts/calculate_crap.mjs` 为 CRAP 值计算器（支持 TypeScript/Python 覆盖率与复杂度报告），`scripts/test_calculate_crap.mjs` 为其测试套件；夜跑变异测试闭环的分发脚本与触发面模板随 skill 打包在 `skills/lazypack-setup/assets/mutation/`（`mutation-baseline.mjs` 基线 init/check/update 与只涨不跌棘轮、`parse-stryker-report.mjs` 与 `parse_mutmut_report.py` 报告解析、`create-mutation-issues.mjs` 补测 issue 创建、`nightly-mutation-runner.sh` 本地夜跑入口，以及 workflow、cron、systemd 模板），本目录留其测试 `scripts/test_nightly_loop.mjs`（端到端验证）、`scripts/test_workflow_templates.mjs`（GitHub Actions workflow 模板验证）；`scripts/fixtures/sample-{ts,py}/` 为配套端到端测试夹具；`scripts/test_skill_package.mjs` 测试 skill 包的分发清单与包检查（`skills/lazypack-setup/scripts/package_manifest.mjs`）；`scripts/test_clean_room_install.mjs` 是净室安装测试，只拷出 skill 目录装配 `scripts/fixtures/clean-room/` 下的两份夹具，覆盖范围见 `docs/agents/clean-room-install.md`；`scripts/test_unit_contracts.mjs` 测试单元契约校验与验证矩阵生成（`skills/lazypack-setup/scripts/unit_contracts.mjs`），字段与证据规则见 `docs/agents/unit-contracts.md` |
| `skills/` | [`skills/lazypack-setup`](skills/lazypack-setup/) 已实现（支持门禁装配、项目自选访谈材料留存指引，以及文档归属首期原位保留与安全登记；各单元在各操作系统上的验证记录见 [单元验证矩阵](skills/lazypack-setup/references/unit-matrix.md)）；[`skills/lazypack-harvest`](skills/lazypack-harvest/) 已实现（有限离线验证） |

## 来源

2026-09-04 一次完整访谈定稿，见 [docs/interviews/2026-09-04-founding-interview.md](docs/interviews/2026-09-04-founding-interview.md)。原始对话记录（含具体项目细节）存于私有仓库 `lazypack-discipline-vault`，不公开。

## 贡献方式

在真实项目长对话后手动触发 [`/lazypack-harvest`](skills/lazypack-harvest/)，它会向本仓库提 `harvest` 标签的 issue（已脱敏）。issue 走 Matt 的 `triage` 流程，不直接改条文。

> **说明**：
> - `skills/lazypack-setup` 已集成文档归属首期 preserve-existing，并已合入本地受控迁移引擎（`doc_helper.mjs` 的 scan / plan / exec）。各单元（通用纪律产物、质量门禁配方、按需配方）在各操作系统上的验证记录见 [单元验证矩阵](skills/lazypack-setup/references/unit-matrix.md)：它由各单元契约里的证据生成，每条记录带公开出处，没有记录的格子写「未验证」。矩阵不含文档迁移引擎；迁移引擎只做过 AGY / Windows 限定沙箱验证，那次验证没有公开出处。对任意目标仓和环境的通用自动改造不是当前承诺；在已声明条件内，跨宿主（macOS/Linux）、大型旧仓和外部目标仓生产迁移的实测仍不足，状态为 UNPROVEN；全局安装与发布也尚未验证。仓库大小不单独决定支持，具体边界见 [产品愿景](docs/VISION.md)。
> - `skills/lazypack-harvest` 当前完成有限离线验证（状态机阶梯、账本防覆写保护与离线模拟）；真实 GitHub 创建与网络恢复链路尚未验证。运行前需具备可用写通道（如已认证的 `gh` CLI）及目标仓 `harvest` 标签，缺失标签时默认阻断发送。
