# 用生成输入验证不变量

先选择一个可以观察的行为，写清输入域与不变量，再决定是否引入生成器。例：向空库存取一件必须返回拒绝，且库存不变。状态模型可以用独立的物品列表校验真实实现里的计数；不要把实现原样翻译成断言。

| 问题 | 门禁与工具 | 运行时机 |
|---|---|---|
| 简单线性三态、已知最小反例 | 确定性示例或表驱动单测 | 普通测试 |
| 舍入边界、解析往返、有限域判定表 | 纯函数属性；小域可全部枚举 | 快层、小预算 |
| 单进程状态机守卫、拒绝后状态不变 | 生成动作序列，对照独立模型；保留被拒绝的动作 | 深探索与收缩走慢层 |
| 线程/进程交错、锁争用、崩溃恢复 | [有限模型门禁](formal-verification.md) | 独立建模与验收 |
| 页面、接口等真实交互 | 项目 `verify-*` | 端到端验收 |

## 选型与回放

- **Python**：[Hypothesis](https://hypothesis.readthedocs.io/en/latest/) 与 pytest：`@given` 生成纯函数输入，`RuleBasedStateMachine` 生成动作。用 `@example` 或普通单测保留最小输入；状态机反例写成显式动作列表，不能只留本地 examples 数据库。
- **TS/JS**：[fast-check](https://fast-check.dev/docs/advanced/model-based-testing/) 与 Vitest：`fc.property` 检查输入，`fc.commands` 和 `fc.modelRun` 驱动模型和真实实现。失败后保留 seed、path、命令生成器的 replayPath 及工具版本；最小动作另写成不依赖该版本随机流的单测。
- **Java**：[jqwik](https://jqwik.net/docs/current/user-guide.html) 的 `@Property` 与 `ActionChain` 适合有限域与状态序列，可使用 JUnit Platform 分开运行快慢层。把收缩样本改写为普通 JUnit 回归，不以重抽 seed 代替修复。

只在隔离夹具装 MIT 许可的 fast-check/Vitest。Hypothesis（MPL-2.0）与 jqwik（EPL-2.0）仅作项目自行评估的文档指引，不声明它们采用 MIT/Apache/BSD，不分发其源码或二进制。没有第三方测试实现被复制到种子中。

## 从静态登记到实际运行

按[配方卡](../../skills/lazypack-setup/recipes/property-testing.md)显式选用，setup 只复制说明与离线检查器。快/慢/确定性回归清单格式、收缩反例固化步骤见[种子说明](../../skills/lazypack-setup/assets/property-testing/property/README.md)。每层有自己的入口：快层可纳入常规套件，慢层文件名不能匹配默认发现模式（如 `*.test.js`、`test_*.py`），离线检查器会拒绝这些条目。项目仍须核对自定义发现规则与 Hook，再按预算手动或夜跑；本配方不改 pre-commit、不自动创建工作流。

本仓[库存夹具](../../scripts/fixtures/sample-property/)在临时目录执行。从仓库根复现：

```sh
LAZYPACK_PROPERTY_REAL=1 node scripts/run_tests.mjs test_property_testing
```

PowerShell 先设 `$env:LAZYPACK_PROPERTY_REAL='1'`，再运行同一条 Node 命令。依赖 Node、pnpm、git 及可访问的包缓存或 registry，无容器。先按契约复制 `files`、执行 `verify`；再安装锁定的测试依赖，分别运行默认 Vitest 发现及显式 `--config nightly.config.js`。测试在临时副本故意破坏取货守卫，要求生成器给出收缩反例，且确定性用例也必须失败。静态 `CONFIGURED` 只说明清单存在，不能替代这两条运行路径。

## 试点边界

按 [ADR 001](../adr/001-template-first.md) 与 [#138](https://github.com/jaredshuai/lazypack-discipline/issues/138)，独立业务试点在推广为官方模板之前。当前是可选择的候选种子，没有独立业务试点、真实业务耗时基线或外部 `host-acceptance`；合成夹具仅证明相应 `files/verify` 和具名工具链，不能证明 Python/Java 路径或生产行为。推广前需在获授权真实项目冻结不变量，记录收缩→确定性回归与快慢层耗时，并按[契约证据规则](../agents/unit-contracts.md)单独验收。
