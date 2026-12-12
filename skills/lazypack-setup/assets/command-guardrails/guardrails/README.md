# 命令护栏与目录写锁（工作区说明）

本目录由 `command-guardrails` 按需配方播种，属于项目自有文件（`managed: false`）。工具只依赖 Node.js 标准库与系统原生 Shell，不引入第三方运行时依赖，也不修改常驻入口（`AGENTS.md` / `CLAUDE.md`）。

## 1. 两档命令拦截与 Fail-Closed

- 入口：
  - POSIX Hook 包装（推荐默认）：`scripts/guardrails/check-command.sh`
  - Windows PowerShell Hook 包装（推荐默认）：`scripts/guardrails/check-command.ps1`
  - 纯 Node 核心引擎：`scripts/guardrails/guardrails.mjs`
- 协议：通过确定性 `JSON.parse` 读取 `PreToolUse` stdin 载荷（带 1 MiB 长度上限，兼容 Bash 与 PowerShell 的 `tool_name` / `tool_input.command`），不使用脆弱正则提取命令，防住引号截断（如 `git commit -m "wip" && rm -rf /`）、控制流/脚本块/ANSI-C 引号/行续接、子 Shell 嵌套（如 `bash -c "..."`、`pwsh -Command "..."`、`kubectl exec`）与分隔符拼接绕过。
- **Fail-Closed**：stdin JSON 非法、超限、缺失关键字段、未闭合引号/语句块，或 `node` / `guardrails.mjs` 缺失异常、输出非合法决策信封时，包装脚本与引擎一律降级输出 `ask` JSON 决策并给出原因，绝不静默放行。
- **不覆盖宿主放行审批**：`allow` 决策仅保留内部字段（`decision: "allow"`），**省略 `hookSpecificOutput.permissionDecision`**，让宿主按自身正常权限策略继续处理，绝不替宿主自动免确认放行。
- **分级**：
  - `deny`（硬阻断）：删根/家目录（含绝对家目录路径）/系统目录、毁盘/格式化（如 `mkfs`、`dd of=/dev/...`、原始块设备重定向、`Format-Volume`；允许 `fdisk -l` 等只读查看）、Fork 炸弹、以及目录写锁越界/符号链接逃逸/损坏锁；
  - `ask`（二次确认）：`git push --force`/`-f`/`--mirror`、`git reset --hard`、`git clean`（含 `-c clean.requireForce=false`）、`git restore --worktree .`、`git branch -D` / `--delete --force`、非白名单递归删除（`rm -rf`、`Remove-Item -Recurse -Force`、`Clear-Content`）、`DROP DATABASE`/`TRUNCATE`/无 `WHERE` 的 `DELETE`、`kubectl delete`、远程脚本管道执行等；
  - `allow`（无异议放行，不写入宿主 `permissionDecision: "allow"`）：常规只读/开发命令（含引用 heredoc 数据与只读磁盘查看），以及**物理路径实证落于受信任临时子目录**（`/tmp/<subpath>`、已校验环境变量的 `$TMPDIR/<subpath>` / `$env:TEMP\<subpath>` 且无符号链接逃逸）或本地构建缓存的清理命令。

## 2. 目录写锁（Freeze / Guard）

定向调试、审计或重构前，可将允许写入范围锁定到显式声明的单个或多个子目录；未锁定时零干扰：

```sh
# 锁定到单个或多个目录（显式 --root 锚定仓库根）
node scripts/guardrails/guardrails.mjs freeze --root /path/to/repo --allow src/auth --allow tests/auth --reason "auth refactor"

# 查看锁状态
node scripts/guardrails/guardrails.mjs status --root /path/to/repo

# 检查待写路径（越界、.. 穿越、前缀伪装、悬空/目录符号链接逃逸或别名覆写锁文件均返回非零并 deny）
node scripts/guardrails/guardrails.mjs check-write --root /path/to/repo --path src/auth/login.ts

# 完成后显式解锁（拒绝误删非锁文件或跨仓锁文件；清理已损坏的默认锁可显式加 --force）
node scripts/guardrails/guardrails.mjs unfreeze --root /path/to/repo
```

默认锁文件路径为 `.guardrails/freeze.json`（建议加入 `.gitignore`，避免把会话态写锁提交进仓库；也可用 `--lock-file` 或 `LAZYPACK_GUARDRAILS_LOCK` 指定仓外路径，读取时会校验锁记录的 `root` 工作区身份）。锁文件或父级 `.guardrails` 目录若被损坏或替换为符号链接，工具按 fail-closed 阻断写入。

## 3. 接入 PreToolUse Hook 示例（使用 fail-closed 包装脚本并锚定工作区根）

务必通过包装脚本接入，并将脚本路径与 `--root` 同时锚定到仓库根目录（例如把 `<REPO_ROOT>` 替换为宿主提供的项目根环境变量如 `$CLAUDE_PROJECT_DIR`，或绝对仓库路径），避免在子目录启动会话时找不到脚本或读取错位锁文件。若宿主支持失败阻断选项（如 fail-closed hook error policy），建议一并开启。

### POSIX（Linux / macOS）

```json
{
  "hooks": {
    "PreToolUse": [
      {
        "matcher": "Bash|Write|Edit",
        "hooks": [
          {
            "type": "command",
            "command": "\"$CLAUDE_PROJECT_DIR/scripts/guardrails/check-command.sh\" --root \"$CLAUDE_PROJECT_DIR\""
          }
        ]
      }
    ]
  }
}
```

### Windows（PowerShell）

```json
{
  "hooks": {
    "PreToolUse": [
      {
        "matcher": "PowerShell|Bash|Write|Edit",
        "hooks": [
          {
            "type": "command",
            "command": "pwsh -NoProfile -ExecutionPolicy Bypass -File \"<REPO_ROOT>\\scripts\\guardrails\\check-command.ps1\" --root \"<REPO_ROOT>\""
          }
        ]
      }
    ]
  }
}
```

（若同时使用 `freeze`/`unfreeze`，请传入与 Hook 相同的 `--root`；如使用仓外 `--lock-file`，请在 Hook 命令与 `freeze`/`unfreeze` 中传入同一绝对路径或统一设置 `LAZYPACK_GUARDRAILS_LOCK`。）

## 4. 离线自检

```sh
node scripts/guardrails/guardrails.mjs --verify-static
node scripts/guardrails/guardrails.mjs --check-invalid-fixture
```

第一条应退出 `0`（输出 `GUARDRAILS_STATIC_OK`）；第二条故意回放引号截断破坏命令，必须退出 `1`。
