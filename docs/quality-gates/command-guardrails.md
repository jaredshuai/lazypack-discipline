# 破坏性命令两档拦截与目录写锁护栏

本手册说明按需候选配方 `command-guardrails`（见[配方卡](../../skills/lazypack-setup/recipes/command-guardrails.md)与[工作区说明](../../skills/lazypack-setup/assets/command-guardrails/guardrails/README.md)）的设计原则、两档分级口径、目录写锁边界及本地复现方法。本能力完全原创，仅使用 Node.js 标准库与系统原生 Shell，不含任何第三方运行时依赖或 GPL 代码。

## 1. 为什么采用真实 JSON 解析与词法分段

早期基于正则直接从 stdin JSON 提取 `tool_input.command` 的护栏存在两类经典缺陷：

1. **引号截断绕过**：如 `git commit -m "wip" && rm -rf /` 或 `bash -c "rm -rf /"` 中，正则在第一个转义引号处截断，导致后续破坏性片段漏检。
2. **上下文盲区**：单纯全文子串匹配会误拦 `git commit -m "fix rm -rf / bug"` 等正常提交说明，却可能漏掉 `echo "x"; rm -rf ~`、`pwsh -Command "..."`、`$(rm -rf /)` 或 `/tmp/cache/../../etc` 路径穿越。

本配方统一采用确定性 `JSON.parse` 解析 `PreToolUse` 载荷，随后以引号感知词法器拆分 `&&`、`||`、`;`、`|`、换行及子 Shell 嵌套（`bash -c`、`pwsh -Command`、`pwsh -EncodedCommand`、`cmd /c`、`$(...)`、反引号、`docker exec`、`kubectl exec`），逐段判定后取最高风险等级（`deny > ask > allow`）。

## 2. Fail-Closed 与两档决策

| 决策 | 语义 | 典型覆盖 |
|---|---|---|
| `deny` | 硬阻断（不可逆灾难或越界写锁） | 删根/家目录/系统目录（`/`、`~`、`$HOME`、`/etc`、`C:\`、`C:\Windows`、`.`、`..`、`*` 及 `..` 规范化命中系统根）、毁盘/格式化（`mkfs.*`、`dd of=/dev/...`、`Format-Volume`、`Clear-Disk`、`diskpart`）、Fork 炸弹、目录写锁越界/穿越/符号链接逃逸/锁文件损坏 |
| `ask` | 二次确认（高危但偶有正当用途，或 fail-closed 降级） | 非法/缺失 JSON、缺失 `tool_name`/`command`、未闭合引号、运行时/辅助脚本缺失；`git push --force`/`-f`/`--force-with-lease`、`git reset --hard`、`git clean -fd`、`git checkout -- .`、`git branch -D`；非白名单 `rm -rf` / `Remove-Item -Recurse -Force` / `Clear-Content`；`DROP DATABASE`/`DROP TABLE`/`TRUNCATE`；`kubectl delete`、`terraform destroy`、`curl ... \| bash` |
| `allow` | 放行 | 常规开发/只读命令、dry-run（`git clean -nd`）、以及**全部目标**均严格落于安全临时子目录（`/tmp/<subpath>`、`$TMPDIR/<subpath>`、`$env:TEMP\<subpath>`）或相对构建缓存目录（`dist`、`node_modules`、`.next` 等）且不含 `..` 穿越、通配符或拼接恶意段的清理命令 |

## 3. 目录写锁（Freeze / Guard）

- **状态切换**：`freeze --allow <dir>`（可重复指定多目录）写入默认锁文件 `.guardrails/freeze.json`；`unfreeze` 显式解锁；未锁定时零干扰。
- **规范化防线**：统一正反斜杠（Windows `\` 与 POSIX `/`），解析 `.` 与 `..` 阻止 `allowed/../secret.txt` 路径穿越，按目录边界阻止 `src/auth` 前缀伪装成 `src/auth-evil`，并解析磁盘已有祖先的 `realpath` 阻止符号链接逃逸，同时阻止锁定态直接覆写锁文件自身。
- **Fail-Closed**：锁文件存在但 JSON 损坏、schema 非法或被替换为符号链接时，直接阻断写入而非放行。

## 4. 离线复现

从仓库根运行：

```sh
node scripts/run_tests.mjs test_command_guardrails
```

该测试套件在临时目录按 `command-guardrails.unit.json` 播种全部资产并实跑契约 `verify` 命令，同时覆盖引号截断绕过、fail-closed 损坏 JSON、Bash/PowerShell 规则与包装脚本、目录写锁正负例，以及 setup 管线显式授权、`AGENTS.md` +0 字节与包内 `guardrails-static` 核验。

## 5. 试点边界

按 [ADR 001](../adr/001-template-first.md) 与 [#153](https://github.com/jaredshuai/lazypack-discipline/issues/153)，独立外部业务仓试点实证在推广为官方模板之前。当前仅作为显式可选候选配方发布，已跑证据标注为 `fixture-test`，不代表独立业务仓实测或 `host-acceptance`；各平台已验证记录以[单元验证矩阵](../../skills/lazypack-setup/references/unit-matrix.md)为准。
