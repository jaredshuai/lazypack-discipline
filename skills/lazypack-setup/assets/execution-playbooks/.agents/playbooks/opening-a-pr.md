---
name: opening-a-pr
description: Verify clean diff, commit with Conventional Commits and issue trailers, push, and open a GitHub PR or GitLab MR without merging.
when: Finalize verified local changes and submit a Pull Request on GitHub or Merge Request on enterprise GitLab.
---

# 提交与发起 PR / MR 流程（`opening-a-pr`）

本 Playbook 规范最终自检、提交信息、分支推送及在 **GitHub（PR）** 或 **企业 GitLab（MR）** 上发起代码评审请求的全过程。

> **刚性红线**：本流程终点是「创建评审请求并如实汇报链接与验证证据」，**严禁代理自行合并或开启自动合并**。

按需原则（遵循先索引后读叶规则）：
- [P02 以实证收口](../../docs/agents/execution-principles.md#p02-verify-with-evidence)
- [P11 诚实报告未验证边界](../../docs/agents/execution-principles.md#p11-honest-failure-reporting)
- [P15 保持最小 Diff](../../docs/agents/execution-principles.md#p15-minimal-diff-discipline)
- [P20 严禁自主合并](../../docs/agents/execution-principles.md#p20-no-auto-merge)
- [P24 平台中立交付](../../docs/agents/execution-principles.md#p24-platform-neutral-delivery)

平台命令映射见 [工具映射表](../../docs/agents/engine-tool-map.md#3-代码托管平台-cli-适配pr--mr)。

---

## 1. 提交前最终核对

1. **检查工作区干净度与范围**：
   - 运行 `git status` 与 `git diff --check`，确认无空白尾随、无调试残留、无误入的临时或敏感文件。
   - 确认未越权改动受保护文件（如固定层条文或非本轮范围模块）。
2. **重跑最终门禁**：
   - 确认**最后一次编辑之后**，项目适用的全部本地门禁（测试、lint、类型、静态检查及适用文档关系检查）均已真实执行且退出码为 `0`。

## 2. 规范提交（Conventional Commits + Issue 脚注）

1. **提交头**：严格遵循 Conventional Commits 1.0.0（`<type>(<scope>): <描述>`，type 仅用白名单如 `feat`、`fix`、`docs`、`refactor`、`test`、`chore`、`ci`、`build`、`perf`、`revert`）。
2. **提交正文与脚注**：
   - 说明改了什么、为什么改、有哪些显式未覆盖边界；
   - 关联工单严格使用末尾独立行脚注：`Refs #<n>`（阶段性关联）或 `Closes #<n>`（完全满足关闭条件）；**禁止使用 `Fixes` 或其他非规范保留关闭词**。

## 3. 识别托管平台并推送建单

1. **判定远端平台**：运行 `git remote get-url origin`：
   - **GitHub**：推送分支 `git push -u origin <branch>` 后，使用 `gh pr create --title "..." --body "..."` 创建 PR（不附带任何自动合入选项）。
   - **企业 GitLab**：推送分支时可直接使用 GitLab CLI `glab mr create --title "..." --description "..."`，或使用受支持的推送选项 `git push -u origin <branch> -o merge_request.create -o merge_request.title="..."`（同样严禁携带自动合并相关 option）。
   - 若远端认证或 CLI 缺失导致建单失败，保留已推送分支信息并按 [pause-safely](./pause-safely.md) 如实上报阻塞原因，不伪造链接。

## 4. PR / MR 正文必含内容

1. **变更摘要**：对应工单/规格及按层次列出的新增/修改资产；
2. **实跑验证证据**：最终 HEAD 提交下真实运行过的命令、通过数/失败数/预期失败数与退出码；
3. **未验证与未覆盖边界**：诚实注明当前运行环境未测平台、未接入的真实宿主或尚未在外部仓实测的范围；
4. **工单关联脚注**：按规范写 `Refs #<n>` 或 `Closes #<n>`。

建单成功后，如需跟进 CI 或自动审查评论，按需切换至 [babysit](./babysit.md)。
