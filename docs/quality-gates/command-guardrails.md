# 破坏性命令两档拦截与目录写锁护栏

本手册说明按需候选配方 `command-guardrails`（见[配方卡](../../skills/lazypack-setup/recipes/command-guardrails.md)与[工作区说明](../../skills/lazypack-setup/assets/command-guardrails/guardrails/README.md)）的设计原则、两档分级口径、目录写锁边界及本地复现方法。本能力完全原创，仅使用 Node.js 标准库与系统原生 Shell，不含任何第三方运行时依赖或 GPL 代码。

## 1. 为什么采用真实 JSON 解析与结构化词法分析

早期基于正则直接从 stdin JSON 提取 `tool_input.command` 的护栏存在两类经典缺陷：

1. **引号截断与控制流绕过**：如 `git commit -m "wip" && rm -rf /`、`bash -c "rm -rf /"`、`if true; then rm -rf /; fi`、`{ rm -rf /; }`、`$ 'rm' -rf $'/'` 或行续接拆行选项，正则截断或浅层切分会漏检后续破坏性片段。
2. **上下文盲区**：单纯全文子串匹配会误拦 `git commit -m "never > /dev/sda"`、带引号的 `cat <<'EOF'` 正文或 `SELECT 'DROP TABLE'` 字面量，却漏掉 `echo x>/dev/sda`、`DROP/**/TABLE`、中间管道执行（`curl ... | bash | tee log`）或 `/tmp/work` 符号链接指向项目目录的逃逸。

本配方统一采用带长度上限（1 MiB）的确定性 `JSON.parse` 解析 `PreToolUse` 载荷，通过引号/ANSI-C/行续接/heredoc 感知词法器拆分管道、控制流、进程替换、脚本块与子 Shell 嵌套（`bash -c`、`pwsh -Command`、`pwsh -EncodedCommand`、`cmd /c`、`$(...)`、反引号、`docker exec`、`kubectl exec`），逐段判定后取最高风险等级（`deny > ask > allow`）。

## 2. Fail-Closed、不覆盖宿主放行与两档决策

| 决策 | 语义 | 典型覆盖 |
|---|---|---|
| `deny` | 硬阻断（不可逆灾难或越界写锁，输出 `hookSpecificOutput.permissionDecision: "deny"`） | 删根/家目录（含绝对家目录 `/home/<user>`、`/Users/<user>`、`C:\Users\<user>`）/系统目录（含不带 `-Recurse` 的 `Remove-Item C:\`）、毁盘/格式化（`mkfs.*`、`dd of=/dev/...`、解析后的原始块设备重定向、`Format-Volume`、`Clear-Disk`、`diskpart`）、Fork 炸弹、目录写锁越界/穿越/逐段符号链接与悬空符号链接逃逸/锁文件或父目录符号链接损坏 |
| `ask` | 二次确认（高危或 fail-closed 降级，输出 `hookSpecificOutput.permissionDecision: "ask"`） | 非法/超限/缺失 JSON、缺失 `tool_name`/`command`、未闭合引号或语句块、不可解析包装器、运行时/辅助脚本缺失或非决策输出；`git push --force`/`-f`/`--mirror`、`git reset --hard`、`git clean`（含 `-c clean.requireForce=false`）、`git restore --staged --worktree .`、`git branch -D`/`--delete --force`；非白名单 `rm -rf`/`rm --recursiv`/`Remove-Item`/`Clear-Content`；经 SQL 词法剥离注释后的 `DROP`/`TRUNCATE`/无 `WHERE` `DELETE` 与 `-f` 外部脚本；`kubectl delete`、`terraform destroy`、任意管道位置的 `curl ... \| bash` |
| `allow` | 无异议放行（**省略 `hookSpecificOutput`**，不写入宿主 `permissionDecision: "allow"`，保留宿主自身审批流） | 常规开发/只读命令（含 `fdisk -l`、引号 heredoc 正文、`SELECT 'DROP TABLE'`、有效 dry-run `git clean -nd`），以及**全部目标经环境变量与磁盘物理路径确认**严格落于受信任临时子目录或无符号链接的相对构建缓存目录 |

## 3. 目录写锁（Freeze / Guard）

- **状态切换与非锁保护**：`freeze --root <repo> --allow <dir>` 写入默认锁文件 `.guardrails/freeze.json`；拒绝接受常规文件或符号链接别名作为允许目录，也拒绝覆写/删除非本仓合法锁文件（如误指 `config.json`）；`unfreeze` 显式解锁（损坏的默认锁需 `--force` 显式清理）；未锁定时零干扰。
- **物理路径与别名防线**：在原生平台路径语义下（POSIX 不把 `\` 当目录分隔符，不静默 `.trim()`），按路径段校验 `..`（允许合法目录名如 `safe..test`），逐段跟随磁盘符号链接后再解析 `..`（阻断 `safe/link/../note` 与悬空符号链接 `safe/dangling -> ../outside/new.txt`），同时对锁文件自身及指向锁文件的符号链接别名提供保护，并对仓外 `--lock-file` 校验工作区 `root` 身份与父目录符号链接链。
- **Shell 写入递归纳管**：锁定态下递归检查子 Shell、`cd`/`pushd`/`Set-Location`/`env -C` 后的相对写入、相邻重定向（`x>out`、`2>out`）、未解析 `$var`/通配符目标、`cp` 目标、`mv` 源与目标、`rm`/`Remove-Item` 删除、PowerShell 位置/数组参数与 `touch`/`tee` 选项终结符。
- **Fail-Closed**：锁文件或父级 `.guardrails` 目录损坏、跨仓不匹配或被替换为符号链接时，先于「未锁定」分支判定并阻断写入。

## 4. 离线复现

从仓库根运行：

```sh
node scripts/run_tests.mjs test_command_guardrails
```

该测试套件在临时目录按 `command-guardrails.unit.json` 播种全部资产并实跑契约 `verify` 命令，同时覆盖 `allow` 省略 `hookSpecificOutput`、引号截断/控制流/ANSI-C/行续接/包装器绕过、Git/SQL/管道/PowerShell/raw-device 规则、fail-closed 与包装脚本信封校验及 Windows 尾部反斜杠传参、目录写锁正负例，以及 setup 管线显式授权、POSIX `0755` 权限位、`AGENTS.md` +0 字节与包内 `guardrails-static` 核验。

## 5. 试点边界

按 [ADR 001](../adr/001-template-first.md) 与 [#153](https://github.com/jaredshuai/lazypack-discipline/issues/153)，独立外部业务仓试点实证在推广为官方模板之前。当前仅作为显式可选候选配方发布，已跑证据标注为 `fixture-test`，不代表独立业务仓实测或 `host-acceptance`；各平台已验证记录以[单元验证矩阵](../../skills/lazypack-setup/references/unit-matrix.md)为准。
