---
id: property-testing
version: 0.1.0
name: "Property and stateful testing"
description: "Opt-in inventory for generated inputs, state-machine sequences and deterministic regressions."
config_owner: project
---

# 属性与状态机生成式验证（候选配方）

## 1. 选择条件

项目使用 Python、TS/JS 或 Java，且有难以列尽的边界算术、解析往返、有限域判定表或单进程状态机守卫时，询问是否采用。简单线性三态用普通单测；跨线程/进程交错、锁争用及崩溃恢复上移[形式化验证](formal-verification.md)；端到端交互留给项目 `verify-*`。抽样通过不是穷举证明。

## 2. 装配与核验

仅本轮 `3.F.property_testing` 明确接受且整体确认后，按[契约](property-testing.unit.json)复制两个项目自有种子（`preserve-existing`）。未问、待答或拒绝均不产生本配方动作。包内静态检查不调用目标脚本；不写业务依赖、Hook、CI 或常驻入口。契约第二条用内置的快慢层重叠清单执行同一校验器，必须退出 1；负例不依赖业务仓配置。

## 3. 使用与证据

按[工作区说明](../assets/property-testing/property/README.md)冻结不变量、分离快慢层并将收缩反例固化为确定性回归。工具选择及可运行夹具见 lazypack-discipline 仓 `docs/quality-gates/property-testing.md`。当前仅作为试点候选发布，未取得独立业务试点或外部 host-acceptance，不作官方模板推广；各平台实际证据以[矩阵](../references/unit-matrix.md)为准。
