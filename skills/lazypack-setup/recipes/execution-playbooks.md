---
id: execution-playbooks
version: 1.1.0
name: "Execution Playbooks (Method Layer)"
description: "On-demand execution playbooks, 24 indexed execution principles, subagent contract, verification skill generator template, engine tool map, and stdlib static checker."
config_owner: project
upstream_sources: "cursor/plugins (pstack 0.15.49, MIT); michael-denyer/pstack-claude (0.9.160, MIT)"
---

# 执行方法层按需配方（`execution-playbooks`）

本文件是 `/lazypack-setup` 按需消费的执行方法层配方数据卡（只读源），以**方案 B（萃取式吸收）**向目标仓库提供标准化的任务执行流程、按需工程原则、子代理边界契约、项目本地验证技能生成器与只读静态校验器。

- **ID**: `execution-playbooks`
- **Version**: `1.1.0`
- **入口**: `/lazypack-setup` 第 3 步 `3.D 执行方法层（按需）`；**不启用时不向目标仓写入任何文件**。
- **常驻增量**: 对常驻规则入口（`AGENTS.md` / `CLAUDE.md`）受管块新增 **+0 字节**。

---

## 1. 配方定位与分层落点

本配方补齐固定层纪律与质量门禁之间的**执行方法层**，严格服从 L0–L4 分层边界：

- **L0 固定层（lazypack-discipline 仓 `docs/DECISIONS.md`）**：**零改动**；方法层内容不进固定层。
- **L1 模板单元**：本配方卡、`execution-playbooks.unit.json` 与随包资产目录 `assets/execution-playbooks/`。
- **L2 装配引擎**：沿用 `scripts/setup_helper.mjs` 的 `scan / plan / render / execute / verify`，通过 `seed-copy-if-absent` 与只读 `playbooks-static` 核验接入，不造第二套装配引擎。
- **L3 交互外壳**：`SKILL.md` 第 3 步 `3.D` 按需询问块。
- **L4 测试与夹具**：正例校验、至少三类预期失败静态校验与三平台净室覆盖。

---

## 2. 适用条件与触发方式

### 2.1 适用条件

| 优先级 | 条件 | 分支行为 |
|---|---|---|
| 1 | 用户在 `/lazypack-setup` 3.D 明确选择启用 `execution-playbooks` | **支持装配**：复制 18 个随包资产文件（已有文件原位保留），并可运行 Node 静态校验 |
| 2 | 目标仓仅有部分或已有同名自定义 `.agents/playbooks/*.md` | **保留既有**：`seed-copy-if-absent` 仅对缺失目标执行独占创建，已有文件标为 `preserved` 不覆盖（注意：`check_playbooks.mjs` 会校验 `.agents/playbooks/` 下除 `NOTICE.md` / `README.md` 外的全部 `.md` 文件，被保留的既有/自定义 Playbook 若缺必填 frontmatter 或含违规链接/指令同样会导致 `verify` 阻断，须先补齐或移除） |
| 3 | 用户选择不启用（或跳过 3.D） | **退出本配方**：记录 `playbooks-recipe-declined`，零写入 |

### 2.2 触发方式

- **显式按需点名激活**：执行代理按任务类型仅读取匹配的一份 `.agents/playbooks/<name>.md`（及其 `extends` 父链），并通过 `docs/agents/execution-principles.md` 顶部短索引按锚点加载命中原则叶。
- **零常驻注入**：不安装常驻 `SessionStart` Hook，不修改常驻 `AGENTS.md` / `CLAUDE.md` 指针块，不改动任何用户级全局 Skill 目录。

---

## 3. 上游溯源、许可与舍弃清单

### 3.1 上游溯源与许可

- **上游 A**：`cursor/plugins`（`pstack` 目录，版本 `0.15.49`，MIT License，仓源 `https://github.com/cursor/plugins`）。
- **上游 B**：`michael-denyer/pstack-claude`（版本 `0.9.160`，MIT License，仓源 `https://github.com/michael-denyer/pstack-claude`）。
- **随包许可声明**：[assets/execution-playbooks/NOTICE.md](../assets/execution-playbooks/NOTICE.md) 完整保留两份上游版权与 MIT 许可正文，落地目标仓 `.agents/playbooks/NOTICE.md`。
- **演进边界**：上述上游版本由本单元钉版留痕；后续上游演进仅通过只读漂移审查由维护者决定是否吸收，绝不自动覆盖本仓受控副本。

### 3.2 明确舍弃清单

1. **每写手独立 worktree（`worktree-per-writer` / `worktree-cleanup`）**：与固定层「少用 worktree」及同仓串行防写撞车冲突，全部舍弃。
2. **自动合并（`shipping` / `autopilot-full` / `autopilot-stack`）**：严禁代理自主合并或开启自动合并；`babysit.md` 仅保留 `check` 与 `threads-only`。
3. **硬编码厂商模型面板**：改为继承当前宿主/协调者默认配置，异构复审交由协调者调度。
4. **常驻 SessionStart 路由 Hook**：避免每轮额外上下文注水与全局配置污染。
5. **「不规划」立场**：保留规划者职责与前置规划技能（`grill-with-docs → to-spec → to-tickets`），Playbook 仅消费已确认规格与票据。
6. **单一 IDE 专属云端代理或循环命令**：改为映射宿主等价原语，并同时兼容 GitHub PR 与企业 GitLab MR。

---

## 4. 随包分发清单与装配策略

全部 18 个随包资产均为**非受管独占种子（`managed: false`）**：目标路径不存在时独占创建，目标路径已存在时保留用户既有文件不覆盖。

| 类别 | 源模板 | 目标位置 | 托管属性 |
|---|---|---|---|
| 许可声明 | `assets/execution-playbooks/NOTICE.md` | `.agents/playbooks/NOTICE.md` | 非受管，缺省创建/已有保留 |
| Playbook | `assets/execution-playbooks/.agents/playbooks/investigation.md` | `.agents/playbooks/investigation.md` | 非受管，缺省创建/已有保留 |
| Playbook | `assets/execution-playbooks/.agents/playbooks/bug-fix.md` | `.agents/playbooks/bug-fix.md` | 非受管，缺省创建/已有保留 |
| Playbook | `assets/execution-playbooks/.agents/playbooks/feature.md` | `.agents/playbooks/feature.md` | 非受管，缺省创建/已有保留 |
| Playbook | `assets/execution-playbooks/.agents/playbooks/refactoring.md` | `.agents/playbooks/refactoring.md` | 非受管，缺省创建/已有保留 |
| Playbook | `assets/execution-playbooks/.agents/playbooks/multi-phase-plan.md` | `.agents/playbooks/multi-phase-plan.md` | 非受管，缺省创建/已有保留 |
| Playbook | `assets/execution-playbooks/.agents/playbooks/autonomous-run.md` | `.agents/playbooks/autonomous-run.md` | 非受管，缺省创建/已有保留 |
| Playbook | `assets/execution-playbooks/.agents/playbooks/session-pickup.md` | `.agents/playbooks/session-pickup.md` | 非受管，缺省创建/已有保留 |
| Playbook | `assets/execution-playbooks/.agents/playbooks/pause-safely.md` | `.agents/playbooks/pause-safely.md` | 非受管，缺省创建/已有保留 |
| Playbook | `assets/execution-playbooks/.agents/playbooks/babysit.md` | `.agents/playbooks/babysit.md` | 非受管，缺省创建/已有保留 |
| Playbook | `assets/execution-playbooks/.agents/playbooks/opening-a-pr.md` | `.agents/playbooks/opening-a-pr.md` | 非受管，缺省创建/已有保留 |
| 原则单文件 | `assets/execution-playbooks/docs/agents/execution-principles.md` | `docs/agents/execution-principles.md` | 非受管，缺省创建/已有保留 |
| 子代理契约 | `assets/execution-playbooks/docs/agents/subagent-contract.md` | `docs/agents/subagent-contract.md` | 非受管，缺省创建/已有保留 |
| 引擎工具映射 | `assets/execution-playbooks/docs/agents/engine-tool-map.md` | `docs/agents/engine-tool-map.md` | 非受管，缺省创建/已有保留 |
| 验证技能模板 | `assets/execution-playbooks/.agents/skills/verify-app-template/SKILL.md` | `.agents/skills/verify-app-template/SKILL.md` | 非受管，缺省创建/已有保留 |
| 验证旅程结构 | `assets/execution-playbooks/.agents/skills/verify-app-template/features/README.md` | `.agents/skills/verify-app-template/features/README.md` | 非受管，缺省创建/已有保留 |
| 注释审查器 | `assets/execution-playbooks/scripts/check_comment_slop.mjs` | `scripts/check_comment_slop.mjs` | 非受管，缺省创建/已有保留 |
| 静态校验器 | `assets/execution-playbooks/scripts/check_playbooks.mjs` | `scripts/check_playbooks.mjs` | 非受管，缺省创建/已有保留 |

> 另附契约与校验位置：`recipes/execution-playbooks.unit.json` 对应本卡。

---

## 5. 上下文预算与按需读取规约

| 负载类别 | 体积 / 估算开销 | 说明 |
|---|---|---|
| 常驻 `AGENTS.md` / `CLAUDE.md` 增量 | **+0 字节** | 本配方不改写常驻入口托管块指针 |
| 原则文件顶部短索引（§1） | 约 **2–2.5 KB**（校验上限 `4096B`） | 开工先读短索引定位原则 ID，不整文件载入 24 条叶正文 |
| 单任务按需加载总量 | 约 **0.6–1.8K tokens**（估算） | 1 份 Playbook（及父链） + §1 短索引 + 命中的 2–4 条原则叶 |

**诚实引用约束**：执行代理在回答与交付报告中，只允许引用本轮实际读过叶正文的 `P01`–`P24` 原则编号。

---

## 6. 校验命令与预期失败用例

静态校验器 `scripts/check_playbooks.mjs` 仅使用 Node 标准库，可在目标仓根目录或包内资产目录只读运行：

| 命令 | 期望退出码 | 覆盖内容 |
|---|---|---|
| `node scripts/check_playbooks.mjs` | `0` | 校验目标仓 `.agents/playbooks/` 下全部 Playbook（仅排除 `NOTICE.md` / `README.md`，含随包 10 份及保留的既有/自定义 `.agents/playbooks/*.md`）frontmatter（`name` / `description` / `when`）、`extends` 目标与无环、相对链接与标题锚点存在、无符号链接、24 条原则短索引与叶正文 1:1 对应、无禁止词与越界指令 |
| `node scripts/check_playbooks.mjs --check-invalid-fixture` | `1` | 隔离临时目录运行同一套 `validatePlaybooks` 校验违规夹具（缺 `when`、缺失 `extends`、循环继承、断链、原则失配、越界自动合并命令），验证拦截真实生效 |

注释审查与安装核验分开：契约命令 `node scripts/check_comment_slop.mjs scripts/check_comment_slop.mjs` 在已装配目标验证脚本可运行，预期退出 `0`，不扫描业务仓。提交或评审时按 [opening-a-pr](../assets/execution-playbooks/.agents/playbooks/opening-a-pr.md) 的实跑规则选择范围：

- 在仓根传入一个或多个文件或目录（相对当前目录），或用 `--staged` 检查暂存快照、`--diff <base>` 检查基线提交到当前工作区的已跟踪新增/修改行。只有路径模式包含未跟踪文件。报告只列位置、规则与计数，不自动修复。
- `MUST KILL`：无原因的抑制（仅列规则码不算原因）、无追踪编号的 TODO/FIXME/HACK、精确命中旁白短句；`REVIEW`：带原因的抑制、未分类的五行以上块注释。许可头、明确的上游/平台/协议约束、格式化指令、公共 API 契约文档和带 Issue/ADR/RFC 编号的约束不报。ESLint 原因用 ` -- 原因`；Java 注解原因放在右括号后同一行的注释中。
- 仅 `REVIEW` 或无命中退出 `0`，有 `MUST KILL` 退出 `1`（`--report-only` 仍列出并退出 `0`）。非法参数、越界或读取失败输出 `ERROR` 并退出 `2`；显式 `--report-only` 保留错误报告但退出 `0`，不可将该模式的退出码作为验收。扫描器识别 JS/TS、Python、Java 的常见词法，不是编译器，不识别 JSX/TSX，不据此判定缺陷或替代人工复核。

当启用本配方走 `setup_helper.mjs verify` 时，系统运行包内受信任校验脚本对目标仓盘面执行只读 `playbooks-static` 核验；无论违规来自随包副本还是保留的既有 `.agents/playbooks/*.md` 自定义/遗留文件，任一违规都会使 `outcome` 置为 `blocked` 并退出 `1`（须先修复或移除后再核验）。

---

## 7. 退出与清理边界

- 本配方分发的全部文件均为非受管普通文件，**退出配方时绝不自动删除**目标仓中 `.agents/playbooks/`、`docs/agents/execution-*.md`、`.agents/skills/verify-app-template/` 或两份 `scripts/check_*.mjs` 配方脚本，以免误删项目自定义修订。
- 若需停用或移除，由项目维护者按需审查后手动删除并重跑 `setup_helper.mjs`。

---

## 8. 当前验证边界（未验证声明）

依据 `lazypack-discipline` 仓 `docs/adr/001-template-first.md` 与 `docs/agents/unit-contracts.md`，诚实声明以下边界当前均为 **【未验证】**：

1. 跨宿主真实长会话中的 `session-pickup` / `pause-safely` 接续行为尚未在真实外部业务仓完成端到端宿主验收；
2. 由 `verify-app-template` 派生 `.agents/skills/verify-<app>/SKILL.md` 在真实外部业务应用上的实跑效果尚未收集公开验收证据；
3. 上下文预算「~0.6–1.8K tokens」为基于文本字节的估算区间，尚未实测统计多引擎 tokenizer 真实开销；
4. 当前 `execution-playbooks.unit.json` 的 `evidence` 为空数组，三系统矩阵列按规则保持「未验证」，待合入默认分支取得公开 CI / 外部真仓实跑评论后再补充。

---

## 9. 与固定层及既有技能的关系

- 不替代 `setup-matt-pocock-skills`（前置技能）或规划流程（`grill-with-docs → to-spec → to-tickets`）。
- 遵循固定层 `§3.2` 防撞车边界、`§3.3` 少用 worktree、`§5.1` 脚注闭名单（`Refs #n` / `Closes #n`）、`§6.4` 双角色门禁与 `§7.5` 交接诚实规则。
- 与质量门禁配方（`python-uv-ruff`、`ts-biome-vitest`）、变异测试配方（`mutation-testing`）及 UI 配方（`react-vite-app-shell`）完全正交，可独立按需启用或并存。
