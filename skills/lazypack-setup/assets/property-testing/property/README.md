# 属性测试工作区

先由需求方写下不变量、适用输入域、失败时的期望，以及哪些动作不能改变状态。不要从被测函数复制同一套算法当作判定依据。

初次仅有本说明；不安装依赖、不运行测试。准备好项目测试后可在本目录建立 `suite.json`（文件名以本目录为基准，只接受普通文件，不接受子路径或链接）：

```json
{"schema":"property-suite/1","invariant":"库存不得为负；被拒绝的取走动作不得改变库存","fast":["stock.test.js"],"slow":["stock.nightly.js"],"regression":[]}
```

- `fast`：普通测试套件里的小预算生成、边界与往返性质；先测运行时间，再决定是否纳入现有快速测试。`slow`：长动作序列、多轮探索、深收缩，须显式执行或另行批准夜跑；清单拒绝常见默认发现名（例如 `*.test.js`、`*.spec.ts`、`test_*.py`、`*_test.py`、`*Test.java`）。可用 `stock.nightly.js`、`stock_slow.py` 或 `StockNightly.java`；项目自定义发现规则及 pre-commit 也须排除慢层。
- `regression`：发现失败时记录生成器/运行器版本、seed、收缩路径（命令序列还需 replayPath，如适用）、最小输入或动作序列、冻结的期望与实际差异。去敏后把最小例写成无需随机种子就能失败的确定性单测，在原实现上验红、修后验绿；在这里列出其文件名并同改提交。无历史反例可为空，种子/缓存不是回归测试。
- `node scripts/property/check-properties.mjs --allow-unconfigured` 只核验清单和文件是否存在，不执行其内容；仅有 README/占位文件时报告 `UNCONFIGURED`。需要拒绝空工作区时用 `--require-configured`。`CONFIGURED` 不是不变量通过或业务验收证据。
