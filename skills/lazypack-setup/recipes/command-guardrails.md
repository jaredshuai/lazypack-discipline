---
id: command-guardrails
version: 0.1.0
name: "Destructive command guardrails and directory write lock"
description: "Opt-in two-tier Bash/PowerShell command guardrails with fail-closed JSON parsing and directory freeze/guard."
config_owner: project
---

# 破坏性命令两档拦截与目录写锁护栏（候选配方）

## 1. 选择条件

当项目希望在 AI Agent 执行 Shell 命令或写文件前，增加确定性、零运行时重依赖的安全护栏（拦截灾难性命令、对高危命令触发二次确认、或在定向重构/审计前将写入范围锁定到显式子目录）时，询问是否采用。本配方不替代项目测试、代码审查或操作系统权限隔离。

## 2. 装配与核验

仅本轮 `3.G.command_guardrails` 明确接受且整体确认后，按[契约](command-guardrails.unit.json)复制四项项目自有种子（`preserve-existing`）：工作区说明、纯 Node 核心引擎以及 POSIX / Windows PowerShell 两套 fail-closed 薄包装入口。未问、待答或拒绝均不产生本配方动作。

setup 的 `guardrails-static` 仅执行包内受信任脚本的离线静态与内置自检，绝不执行目标仓脚本；本配方对常驻入口（`AGENTS.md` / `CLAUDE.md`）新增 **+0 字节**，不修改固定层，不安装第三方依赖，也不自动改动 Git Hook 或宿主全局配置。契约第二条回放引号截断破坏命令（`git commit -m "wip" && rm -rf /`），必须退出 `1`。

## 3. 使用与证据

按[工作区说明](../assets/command-guardrails/guardrails/README.md)接入宿主 `PreToolUse` Hook 或使用 `freeze` / `unfreeze` / `status` / `check-write` 管理目录写锁。设计细节、规则分层及回归复现见 lazypack-discipline 仓 `docs/quality-gates/command-guardrails.md`。当前仅作为候选配方发布，未取得独立业务仓试点或外部 host-acceptance，不作官方模板推广；各平台实际证据以[单元验证矩阵](../references/unit-matrix.md)为准。
