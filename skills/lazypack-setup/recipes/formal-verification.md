---
id: formal-verification
version: 1.0.0
name: "Finite protocol models (TLA+/TLC)"
description: "Optional finite-model verification with reach witnesses and targeted specification mutations."
config_owner: project
---

# 有限协议模型验证（按需）

## 1. 选择条件

只有项目存在难以枚举的交错、关键状态机、协议边界或崩溃恢复，且用户明确采纳时才选用；先按[适用条件与六类红线](../assets/formal-verification/formal/README.md)判断。单元/集成测试检查具体实现，变异测试检查断言敏感度，本单元穷举有限模型，三者互不替代。

## 2. 装配与核验

`3.E.formal_verification` 明确接受才把 `formal-verification` 写入 `answers.setup.recipes`。整体确认清单按[单元契约](formal-verification.unit.json)列出三项 `seed-copy-if-absent`；重跑保留既有文件，拒绝或跳过不写此配方。常驻入口 +0 字节，不接 Hook、依赖安装或定时任务。setup 使用包内校验器检查目标 `formal/`，不执行目标仓脚本。

## 3. 验证边界

契约 verify 只依赖 Node，包含静态正例/负例；`UNMODELED` 仅说明模板已播种。模型格式、反例回放及同步提交纪律见[工作区模板](../assets/formal-verification/formal/README.md)。TLC 需另行准备仓外缓存并按需执行，不作为默认安装或提交前门禁；实跑范围只以[单元矩阵](../references/unit-matrix.md)中的来源为据。本仓运营手册为 lazypack-discipline 仓 `docs/quality-gates/formal-verification.md`。
