# 变异测试运营手册（Mutation Testing Operations Guide）

本文是工单 #42 的变异测试运营文档，覆盖三件事：门槛冻结策略、等价变异豁免流程、胶水代码边界定义。

读者是第一次在项目里接入变异测试的开发者，不要求事先了解 Stryker 或 mutmut。

**状态与边界**：本文是工具层运营手册，所述流程为手动执行。本仓未接 hook/CI，也未安装 Stryker 或 mutmut；文中配置示例供目标项目接入使用。配套工具 `scripts/calculate_crap.mjs` 已在本仓可用（用法见 §1.7）。

工具官方文档（本文配置键均据此核对）：

- StrykerJS: <https://stryker-mutator.io/docs/stryker-js/configuration/>
- mutmut: <https://mutmut.readthedocs.io/en/latest/>

---

## 0. 快速上手（Quickstart）

### JS/TS 项目（StrykerJS）

1. 安装：

```bash
npm install --save-dev @stryker-mutator/core @stryker-mutator/vitest-runner
```

2. 最小运行（没有配置文件也能跑，工具自动探测 `src` 与测试）：

```bash
npx stryker run
```

3. 预期输出：控制台先打进度条，结束输出逐文件分数表（`# killed`、`# total`、`mutation score`）与总分；完整 HTML 报告写入 `reports/mutation.html`，JSON 报告写入 `reports/mutation/mutation.json`。退出码：变异分数不低于 `thresholds.break` 时为 0，低于时为 1（未配置 `break` 时恒为 0）。

### Python 项目（mutmut 2.x）

1. 安装（**固定安装 `mutmut>=2.5.1,<3`**；Windows 需在 WSL 内运行，mutmut 依赖 `fork`）：

```bash
pip install "mutmut>=2.5.1,<3"
mutmut version   # 核验可用性；注意 2.x 中 mutmut --version 会退出码 2
```

> 说明：本仓工具链、解析器与夜跑模板按 mutmut 2.x（`.mutmut-cache`）设计；mutmut 3.x 改用 `mutants/` 目录并弃用了 `setup.cfg [mutmut]` 旧键，与本仓夜跑链路不兼容。

2. 准备退出码归一脚本并做最小运行（自动探测 `tests/` 或 `test/` 与 `src/`，或在 `setup.cfg [mutmut]` 显式配置；`scripts/mutmut_nightly.py` **不会**随 `pip install mutmut` 安装，而是由 `/lazypack-setup` 的 `mutation-testing` 配方分发到目标仓 `scripts/`，也可先从本仓 `skills/lazypack-setup/assets/mutation/scripts/mutmut_nightly.py` 手动复制后再配置 `runner`，否则未变异基线会因缺脚本失败；详见 §3.6）：

```bash
mutmut run
```

3. 预期输出：实时显示 `Killed` / `Timeout` / `Suspicious` / `Survived` / `Skipped` 计数，结果缓存在项目根的 `.mutmut-cache`（SQLite）。中断后可随时续跑；用 `mutmut results` 查看汇总、`mutmut show <id>` 或 `mutmut show all` 查看 diff、`mutmut apply <id>` 在工作区重放单个变异体。

跑通最小运行后，按第 1 章冻结基线，再按第 3 章把变异范围收敛到逻辑层。

---

## 1. 门槛冻结策略（Threshold Freezing Strategy）

### 1.1 概念定义

**门槛冻结（threshold freezing）**：第一次跑变异测试时，把当前变异分数（mutation score，被杀死的变异体占总数的百分比）原样冻结为门禁线；之后任何变更只要让分数低于冻结值即判失败。

它解决的问题：遗留项目首次接入时分数往往只有 30%–60%，若直接要求 80%，全部存量代码同时红灯，工作无法开展。冻结让存量问题显性化但不阻塞交付。

冻结不等于放弃目标。冻结值是**下限**，用棘轮方式只升不降：分数一旦改善立即上调门禁线，回归立即拦截。

### 1.2 何时使用

- **遗留代码首次接入变异测试**：存量分数低，必须先冻结再爬升。
- **历史模块补测试期间**：模块分数未达标前冻结在当前值，不阻塞其他工作。
- **新项目或新模块**：可以不冻结，直接以目标分数（80%，见 §1.5）起步。

### 1.3 冻结基线的操作步骤（首次运行）

1. **跑一次全量变异测试。** 首次运行慢（每个变异体都要跑一遍测试），安排夜间或容忍本地等待；Stryker 可配 `"concurrency"` 与 `"incremental"` 加速后续运行。
2. **记录基线分数。** 从报告读总分（如 `mutation score: 42.55%`），连同日期、工具版本写进交接说明或门槛文件。
3. **冻结为门禁线。**
   - Stryker：把 `thresholds.break` 设为基线分数的整数下限（42.55 → `42`），随 `stryker.config.json` 提交，见 §1.4。
   - mutmut：没有内置阈值，把分数写入版本库内的 `mutation-baseline.json`，由脚本或人工比对。
4. **验证门禁生效。** 人为削弱一个断言再跑：分数应跌破冻结值、Stryker 退出码变 1。验证后恢复测试。
5. **进入棘轮循环。** 分数每次提升后立即上调 `break` 或基线文件；分数永不回落。

mutmut 基线文件示例（版本库内，与 `.equivalent-mutants.json` 平级）：

```json
{
  "tool": "mutmut",
  "date": "2026-10-05",
  "mutationScore": 42.55,
  "killed": 40,
  "total": 94
}
```

### 1.4 具体示例：从 42.55% 冻结并爬升

某遗留 TS 项目首次运行，`clear-text` 报告（示例数据）：

```text
All files    | # killed | # total | mutation score
src/services |       31 |      68 |          45.59
src/domain   |        9 |      26 |          34.62
-----------------------------------------------------
All files    |       40 |      94 |          42.55
```

1. 基线分数：**42.55%**。
2. 冻结配置写入 `stryker.config.json`：

```json
{
  "thresholds": { "high": 80, "low": 42, "break": 42 }
}
```

3. 预期结果：当前分数 42.55 ≥ 42，Stryker 退出码 0；任何人削弱测试使分数降到 41.x，退出码变 1、构建失败。`high: 80` 只是报告里的绿色目标线，`break` 才参与退出码判定。此后每补一批测试使总分上升，就把 `break`（和 `low`）上调到新的整数下限：42 → 50 → 60 → 80。

### 1.5 增量提升：新代码 ≥ 80%，旧代码祖父条款

- **新代码**：新增或重写的函数，变异分数必须 ≥ 80%（对应 `thresholds.high = 80` 的绿色线）。新代码不允许挂第二章豁免清单以外的债。
- **旧代码（grandfathered）**：冻结基线覆盖的历史模块不追溯；它们受 §1.3 的冻结门禁保护，分数只许升不许降。
- **混合提交**：一次改动同时触碰新旧代码时，看报告里的逐文件分数——被触碰的存量文件分数不得下降，新增文件分数必须 ≥ 80%。

合入前判定：

```text
改动是否可合入？
├─ 文件是新增的？
│  ├─ 是 → 该文件 mutation score ≥ 80%？
│  │        ├─ 是 → 放行
│  │        └─ 否 → 补测试后再合入
│  └─ 否（存量文件）→ 总分 ≥ 冻结 break 且该文件分数未下降？
│           ├─ 是 → 放行
│           └─ 否 → 拦截，修复后重跑
```

### 1.6 重构机会：把冻结值当作技术债台账

冻结分数是存量测试质量的公开台账，三类重构时机：

1. **触碰即达标**：任务本身要改某遗留模块时，顺手把该模块分数补到 80%，再上调该模块的 `break`。改前欠的债改后清零，不新欠。
2. **等价变异体扎堆**：某模块的豁免清单条目持续增长（见第 2 章），说明测试写不到行为本身，优先重构该模块的分支结构，而不是继续记豁免。
3. **CRAP 先导信号**：CRAP 值高的函数（见 §1.7）补测试性价比最高——复杂度高且覆盖差，变异分数通常也差，先啃分数低的。

### 1.7 相关阈值：CRAP（Uncle Bob 建议）

变异分数之外，本仓另有 CRAP 静态指标作廉价先导信号：

```text
CRAP = complexity² × (1 − coverage)³ + complexity
```

Uncle Bob（Robert C. Martin）对 CRAP 阈值的建议：

- **4**：人工编写代码的警戒线。
- **6–8**：AI 生成代码可放宽到的区间（产出快、量大，稍高的 CRAP 可接受，但测试要跟上）。

本仓 `scripts/calculate_crap.mjs` 默认阈值 **6**（取 AI 建议区间），可用 `--threshold` 覆盖：

```bash
node scripts/calculate_crap.mjs --coverage coverage.json --complexity escomplex.json --lang ts --threshold 6
```

CRAP 超标表示「复杂度高 × 覆盖差」，是变异测试的重点目标；变异分数是最终裁判。

---

## 2. 等价变异豁免流程（Equivalent Mutant Exemption Process）

### 2.1 定义

**等价变异体（equivalent mutant）**：变异改变了代码文本，但在所有可达输入下行为与原代码完全一致，因此任何测试都无法杀死它。

等价变异体不是测试失败，也不是代码缺陷。放任不管会永久压低变异分数，诱导人去写没有意义的测试。正确处置是：确认、记录、豁免。

### 2.2 识别流程（identify → review → record）

1. **识别**：跑变异测试，收集存活（Survived）变异体。先排除工具噪声：编译失败、超时的变异体按工具超时/编译配置处理，不入豁免清单；只有「测试全绿 + 变异存活」才进入审查。
2. **审查**：打开工具报告中的变异 diff，人工回答一个问题——是否存在任何输入使变异前后行为不同？
   - 能找到这样的输入：不是等价体，是测试缺口，回 §2.3 决策树补测试或重构。
   - 确定不存在（给出可检验的论证：数学恒等、不可达分支、代码不变式）：判定等价。
3. **记录**：等价判定必须落盘到版本库内的 `.equivalent-mutants.json`（schema 见 §2.4），并写明 `reason`。「大概等价」没有论证，不允许入清单。

> **位置约定**：`.equivalent-mutants.json` 放在项目根、纳入版本库，与工具状态目录平级（Stryker 的 `reports/`、mutmut 2.x 的 `.mutmut-cache`）。不要放进 Stryker 的 `.stryker-tmp/`——那是每次运行后会被清理的沙箱，放进去等于丢记录。

### 2.3 决策树

```text
变异体存活（survived，测试全绿）
   │
   ├─ Q1. 运行结果正常吗？（非编译错误、非超时）
   │      ├─ 否 → 工具噪声：调 timeoutMS / 编译配置；不入豁免清单
   │      └─ 是 → 进入 Q2
   │
   ├─ Q2. 人工审查 diff：存在使行为改变的输入吗？
   │      ├─ 是 → 行为确实变了 → 写测试杀死它
   │      │        ├─ 能写出合理测试 → 补完重跑 → 已杀死，结束
   │      │        └─ 写不出合理测试 → 该行为本就不该存在吗？
   │      │              ├─ 是（冗余分支 / 死代码）→ 重构代码：删除或合并分支后重跑
   │      │              └─ 否 → 升级评审：两人确认下一步
   │      └─ 否（有论证的行为恒等）→ 判定等价 → Q3
   │
   └─ Q3. 等价体是系统性模式吗？（同一模块同一操作符反复等价）
          ├─ 是 → 配置级豁免（仍须在 .equivalent-mutants.json 记一条 reason，注明「配置豁免」）
          │        Stryker：mutator.excludedMutations 排除该操作符，并用 mutate 范围限定到该模块
          │        mutmut 2.x：行尾 # pragma: no mutate，或 mutmut_config.py 的 pre_mutation 按上下文 skip；
          │        paths_to_exclude 只按文件/目录 basename 过滤，不能排除单个操作符
          └─ 否（孤立个案）→ 记入 .equivalent-mutants.json（§2.4），继续跑
```

三个出口对应三种处置：**补测试或重构**（Q2 为「是」分支）、**配置豁免**（Q3 系统性模式）、**个案豁免**（Q3 孤立个案）。凡判定等价的条目，在相关代码被修改后必须重新审查——等价性常依赖代码不变式，不变式没了，等价就不成立了。

### 2.4 记录格式：.equivalent-mutants.json

项目根的 `.equivalent-mutants.json` 使用[豁免文件契约](../formats/equivalent-mutants.md)的顶层 `version` + `exemptions` 对象结构；旧的无点文件名、顶层数组及 `mutantId` / `operator` / `reviewedBy` / `date` 字段均不会被夜跑消费者读取。每条记录必须填写 `id`、`file`、`line`、`mutationType`、`reason`、`exemptedBy`、`exemptedAt`、`reviewRequired` 八字段，例如：

```json
{
  "version": "1.0",
  "exemptions": [
    {
      "id": "equiv-001",
      "file": "src/services/access.ts",
      "line": 17,
      "mutationType": "EqualityOperator",
      "reason": "赋值侧不变式保证 role 为 'admin' 时 isAdmin 必为 true，因此条件 `user.isAdmin || user.role === 'admin'` 的第二子句被取反不改变整体。若该不变式被移除，本条目须重审。",
      "exemptedBy": "alice",
      "exemptedAt": "2026-10-05T10:00:00Z",
      "reviewRequired": false
    }
  ]
}
```

`file` / `line` / `mutationType` 从统一报告复制；匹配语义、碰撞规则与重审要求均以[权威契约](../formats/equivalent-mutants.md)为准。

---

## 3. 胶水代码边界定义（Glue Code Boundary Definition）

### 3.1 定义

**胶水代码（glue code，适配层）**：自身不做业务决策，只把一层的东西搬运到另一层的代码——纯委托、参数透传、框架绑定、序列化往返。

**逻辑代码（逻辑层）**：包含 if/else 分支、循环、计算、数据变换的代码。

判断标准不是文件名或目录名，而是内容：**这段代码改掉一个分支或一个常量，业务结果会变吗？** 会，是逻辑；它根本没有分支和常量可改，是胶水。

### 3.2 变异测试策略

| 层 | 典型内容 | 变异测试 | 理由 |
| --- | --- | --- | --- |
| 逻辑层（`src/domain`、`src/services`） | 业务规则、分支、循环、计算 | **必测**，目标 80%+ | 分支与变换是缺陷藏身处，变异测试的收益全部在这里 |
| 适配层（`src/adapters`、DTO 映射、框架胶水） | 纯委托、参数透传、序列化 | **豁免**（排除出 mutate 范围） | 无分支可变异；硬测只会产生噪声与假存活 |
| 入口 / 配置 / 生成代码 | main、构建产物、codegen | 豁免 | 同上 |

豁免是**结构性的**（目录层面写进工具配置），不是逐行贴忽略注释；逐行 pragma 只用于第二章确认等价的个别变异体。

### 3.3 代码对照示例

**逻辑层（纳入 mutate 范围）**——有分支、有计算，变异体值得杀：

```ts
// src/domain/pricing.ts —— 必测
export function shippingFee(subtotalCents: number, isMember: boolean): number {
  if (subtotalCents <= 0) {
    throw new RangeError('subtotal must be positive');
  }
  if (subtotalCents >= 100_00 || isMember) {
    return 0;
  }
  let fee = 500;
  if (subtotalCents < 20_00) {
    fee += 300;
  }
  return fee;
}
```

**适配层（豁免）**——纯委托、无分支，变异测试不产生任何信息：

```ts
// src/adapters/http-pricing.ts —— 排除出 mutate
import { shippingFee } from '../domain/pricing.js';
import type { HttpRequest, HttpResponse } from './types.js';

export async function handleShippingFee(req: HttpRequest): Promise<HttpResponse> {
  const body = await readJson(req);
  const fee = shippingFee(body.subtotalCents, body.isMember === true);
  return json(200, { fee });
}
```

Python 同理。逻辑层：

```python
# src/domain/pricing.py —— 纳入变异
def shipping_fee(subtotal_cents: int, is_member: bool) -> int:
    if subtotal_cents <= 0:
        raise ValueError("subtotal must be positive")
    if subtotal_cents >= 10_000 or is_member:
        return 0
    fee = 500
    if subtotal_cents < 2_000:
        fee += 300
    return fee
```

适配层：

```python
# src/adapters/cli.py —— 不列入 paths_to_mutate（或写入 paths_to_exclude）：纯透传
import sys

from domain.pricing import shipping_fee


def main(argv: list[str]) -> int:
    subtotal, member = parse_args(argv)
    print(shipping_fee(subtotal, member))
    return 0
```

边界走查：适配层里的 `body.isMember === true` 算逻辑吗？算最薄的一类布尔规整，与业务无关、由接口契约保证，可以留在适配层。一旦适配层出现**业务含义**的条件（比如「会员打八折」），它已经越界，见 §3.4。

### 3.4 架构信号：适配层出现逻辑 = 重构信号

发现以下任何一条，按对应动作处理：

- **适配层出现业务 if/else 分支** → 把分支体移入 `src/services/` 或 `src/domain/`，适配层只留调用。例：HTTP 适配器里出现「满 100 免运费」判断 → 移到 `src/domain/pricing.ts`。
- **适配层出现数据变换或计算**（单位换算、金额聚合等序列化之外的加工） → 移入 domain，适配层只做序列化。
- **适配层出现循环聚合**（sum / group / reduce） → 移入 services；适配层允许的单对象字段映射不算。
- **豁免后总分仍上不去**（adapters 已排除，domain 分数依旧低） → 排查是否有逻辑挂在适配层的名字下，先移出再补测。
- **允许的例外**：适配层的防御性参数校验（fail-fast 的 `if (!input) throw`）可以留下，但必须有测试覆盖，或标注 `# pragma: no mutate` 并在 PR 说明理由。

反向信号也成立：domain 里出现纯透传函数 → 直接删除下沉，不要为它写变异测试。

### 3.5 Stryker 配置示例（JS/TS）

文件：项目根 `stryker.config.json`（或 `stryker.conf.json`）。以下配置可直接复制使用，所有键出自官方文档：`testRunner`、`coverageAnalysis`、`mutator`、`mutate`、`ignorePatterns`、`thresholds`。

```json
{
  "$schema": "./node_modules/@stryker-mutator/core/schema/stryker-schema.json",
  "packageManager": "npm",
  "testRunner": "vitest",
  "coverageAnalysis": "perTest",
  "mutator": { "excludedMutations": [] },
  "mutate": [
    "src/domain/**/*.ts",
    "src/services/**/*.ts",
    "!src/**/*.spec.ts"
  ],
  "ignorePatterns": ["dist", "coverage"],
  "reporters": ["clear-text", "html"],
  "thresholds": { "high": 80, "low": 42, "break": 42 }
}
```

> **`ignorePatterns` 与 `mutate` 的区别**：`ignorePatterns` 里的文件根本不会被拷进 Stryker 沙箱（`.stryker-tmp`），对工具而言等于不存在；`mutate` 只决定沙箱内哪些文件被变异。适配层绝不能进 `ignorePatterns`——测试 import 适配器时需要它真实存在，移出沙箱会直接报 missing module。适配器的豁免方式是：留在沙箱里作为测试的运行时依赖，仅靠不列入 `mutate` 白名单来排除变异。

要点：

- `mutate` 用白名单只列逻辑层目录，适配层天然不在变异范围，这是推荐的胶水豁免方式。
- 等价的黑名单写法（官方同样支持，`!` 前缀为排除）：`"mutate": ["src/**/*.ts", "!src/adapters/**", "!src/**/*.spec.ts"]`。
- `mutator.excludedMutations` 保持空数组起步；仅当 §2.3 Q3 判定某操作符在某模块系统性等价时，才加入该操作符名，并用 `mutate` 范围限定影响面。
- `coverageAnalysis: "perTest"` 让 Stryker 只执行覆盖该变异体的测试，显著提速。
- `thresholds` 即 §1 的冻结门禁：分数低于 `break` 退出码 1；`high` / `low` 只影响报告颜色。三个键必须同时给出（或 `"break": null` 表示永不因分数失败）。
- `ignorePatterns` 只决定哪些文件不拷进沙箱，不能用它替代 `mutate` 做变异豁免。

### 3.6 mutmut 2.x 配置示例（Python）

文件：项目根 `setup.cfg`（固定 `mutmut>=2.5.1,<3` 口径；注意 `paths_to_mutate`、`paths_to_exclude` 与 `runner` 为 2.x 键名，**不要**使用 3.x 的 `source_paths` 或 `do_not_mutate`）：

```ini
[mutmut]
paths_to_mutate = src/domain/,src/services/
tests_dir = tests/
paths_to_exclude = *__init__.py,adapters
runner = .venv/bin/python scripts/mutmut_nightly.py run-tests -- -x --assert=plain --continue-on-collection-errors
```

> **前置脚本来源**：`scripts/mutmut_nightly.py` 由 `lazypack-setup` 的 `mutation-testing` 配方（`skills/lazypack-setup/assets/mutation/scripts/mutmut_nightly.py`）分发到目标仓 `scripts/`，`pip install mutmut` 不会安装它；启用下方 `runner` 前请先运行 `/lazypack-setup`（启用变异测试）或手动复制该脚本。
>
> **解释器选择**：`uv` 项目请先执行 `uv sync` 备好 `.venv/`，并**优先直指 `.venv/bin/python`**（已激活 venv / CI 可直接写 `python`），避免 `uv run` 在 POSIX 上多套一层父进程影响 `mutmut 2.x` 单变异体超时 SIGKILL 直达测试进程。若确需通过 `uv run` 调用，按配方 §7.1 **必须加 `--no-sync`**：`runner = uv run --no-sync python scripts/mutmut_nightly.py run-tests -- -x --assert=plain --continue-on-collection-errors`。

- `paths_to_mutate`：只列逻辑层目录，适配层不列入即为结构性豁免；**必须单行逗号/冒号分隔**（`ConfigParser` 会保留续行里的 `\n`，导致路径拆分失败）。
- `runner`：**须经 `mutmut_nightly.py run-tests` 进程内运行 pytest、归一非零退出码并保留 `--continue-on-collection-errors`**（同时须单行）。`mutmut 2.x` 的 `tests_pass` 仅把退出码 `1` 视为测试失败；测试收集期崩溃返回退出码 `2`（可由 `--continue-on-collection-errors` 转为 `1`），但当变异破坏模块顶层导入或装饰器导致 `conftest.py` 导入期崩溃时，pytest 在收集之前即返回退出码 `4`，单靠 `--continue-on-collection-errors` 无法兜住，会被误标为假存活 `Survived`。`mutmut_nightly.py run-tests` 在当前进程内直接调用 `pytest.main()`（不派生子进程，避免 POSIX 超时 PTY 孤儿残留），并将所有非零退出码统一归一为 `1`（零 Docker）。
- `paths_to_exclude`：mutmut 2.5.1 对遍历到的目录名与文件名 basename 分别应用 `fnmatch`，不匹配项目相对路径；例如 `adapters` 排除同名目录，`*__init__.py` 排除对应文件，`src/adapters/*` 不会排除该目录。它只能做文件/目录级排除，不能排除某个操作符；操作符级需求使用行级 pragma 或 `mutmut_config.py` 的 `pre_mutation(context)` 设置 `context.skip = True`。
- 使用 `pyproject.toml` 时，`mutmut 2.5.1` 读取 `[tool.mutmut]` 段中的同名 2.x 键（`paths_to_mutate`、`tests_dir`、`paths_to_exclude`、`runner`），且优先级高于 `setup.cfg`；请勿写入 3.x 的 `source_paths`、`pytest_add_cli_args_test_selection` 等未知键。

**mutmut 2.x 常见陷阱（必读）**：

1. **`test_time_multiplier` 与 `test_time_base`**：`mutmut 2.x` 仅在 CLI 参数取假值时才读取配置文件，而 CLI 默认 `--test-time-multiplier=2.0` 恒真，导致配置里的 `test_time_multiplier` 被静默忽略；`setup.cfg` 里的 `test_time_base` 还会被 `ConfigParser` 读作字符串并在运行时引发 `TypeError`。需要调高可疑阈值避免 CI 抖动误判时，请通过 CLI `--test-time-multiplier` / `--test-time-base` 或环境变量 `MUTMUT_TEST_TIME_MULTIPLIER` / `MUTMUT_TEST_TIME_BASE` 传给 `nightly-mutation-runner.sh` / workflow。
2. **不存在的路径被静默丢弃**：`paths_to_mutate` 写错目录不会报错而是被 `split_paths` 静默忽略（仅全部失效时报错）；配好后须核对 `mutmut results` 覆盖到的文件。
3. **改 `runner` 不会自动失效 `.mutmut-cache`**：缓存只哈希源码与测试文件，修改 `runner` 参数后须手动 `rm -f .mutmut-cache` 清缓存再重跑。
4. **`from __future__ import annotations` 下的 `str | None` → `str & None`**：延迟求值只在注解始终作为字符串处理时使两者不可区分；`typing.get_type_hints()`、Pydantic 等运行时解析会重新求值，并在 `str & None` 上抛出 `TypeError`。只有审查确认该注解不会被运行时解析后，才可用行尾 `# pragma: no mutate` 或 `.equivalent-mutants.json` 豁免；否则它是真实测试缺口。

mutmut 没有内置分数阈值选项：门禁线用 §1.3 的基线文件加脚本比对实现。个别确认等价的代码行使用 mutmut 2.x 行级 pragma（2.x **没有** `# pragma: no mutate block` 块级写法）：

```python
def render(row):
    label: str | None = row.get("label")  # pragma: no mutate 仅在确认无 get_type_hints 等运行时解析后使用
    return str(label or "")
```

临时只测单个文件或单个变异体可用：`mutmut run src/domain/pricing.py` 或 `mutmut run <mutant_id>`（3.x 的通配符参数 `mutmut run "my_module*"` 在 2.x 中不适用）。

### 3.7 与 CRAP 计算器的配合

先跑 `scripts/calculate_crap.mjs`（秒级、静态）找出复杂度高 × 覆盖差的函数，再对它们做变异测试（分钟级、动态）。两者阈值语义相互衔接：CRAP 阈值 4（人工）/ 6–8（AI，本仓默认 6），见 §1.7；变异分数目标 80%，见 §1.5。

---

参考：工单 #42；StrykerJS 与 mutmut 官方配置文档（链接见文首）；本仓 `scripts/calculate_crap.mjs`。
