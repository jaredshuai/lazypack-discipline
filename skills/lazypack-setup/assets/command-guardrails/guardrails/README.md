# 命令护栏与目录写锁（工作区说明）

本目录由 `command-guardrails` 按需配方播种，属于项目自有文件（`managed: false`）。工具只依赖 Node.js 标准库与系统原生 Shell，不引入第三方运行时依赖，也不修改常驻入口（`AGENTS.md` / `CLAUDE.md`）。

## 1. 两档命令拦截与 Fail-Closed

- 入口：
  - 核心引擎：`scripts/guardrails/guardrails.mjs`
  - POSIX Hook 包装：`scripts/guardrails/check-command.sh`
  - Windows PowerShell Hook 包装：`scripts/guardrails/check-command.ps1`
- 协议：通过确定性 `JSON.parse` 读取 `PreToolUse` stdin 载荷（兼容 Bash 与 PowerShell 的 `tool_name` / `tool_input.command`），不使用脆弱正则提取命令，防住引号截断（如 `git commit -m "wip" && rm -rf /`）、子 Shell 嵌套（如 `bash -c "..."`、`pwsh -Command "..."`）与分隔符拼接绕过。
- **Fail-Closed**：stdin JSON 非法、缺失关键字段、未闭合引号，或 `node` / `guardrails.mjs` 缺失异常时，一律降级输出 `ask` JSON 决策并给出原因，绝不静默放行。
- **分级**：
  - `deny`（硬阻断）：删根/家目录/系统目录、毁盘/格式化（如 `mkfs`、`dd of=/dev/...`、`Format-Volume`）、Fork 炸弹、以及目录写锁越界写入；
  - `ask`（二次确认）：`git push --force`/`-f`、`git reset --hard`、`git clean -fd`、非白名单递归删除（`rm -rf`、`Remove-Item -Recurse -Force`）、`Clear-Content`、`DROP DATABASE`/`TRUNCATE`、`kubectl delete` 等；
  - `allow`（放行）：常规只读/开发命令，以及严格限定于安全临时子目录（如 `/tmp/<subpath>`、`$TMPDIR/<subpath>`、`$env:TEMP\<subpath>`）或本地构建缓存（如 `dist`、`node_modules`、`.next`）且不含 `..` 穿越与拼接恶意段的目标。

## 2. 目录写锁（Freeze / Guard）

定向调试、审计或重构前，可将允许写入范围锁定到显式声明的单个或多个子目录；未锁定时零干扰：

```sh
# 锁定到单个或多个目录
node scripts/guardrails/guardrails.mjs freeze --allow src/auth --allow tests/auth --reason "auth refactor"

# 查看锁状态
node scripts/guardrails/guardrails.mjs status

# 检查待写路径（越界、.. 穿越、前缀伪装或符号链接逃逸均返回非零并 deny）
node scripts/guardrails/guardrails.mjs check-write --path src/auth/login.ts

# 完成后显式解锁
node scripts/guardrails/guardrails.mjs unfreeze
```

默认锁文件路径为 `.guardrails/freeze.json`（建议加入 `.gitignore`，避免把会话态写锁提交进仓库；也可用 `--lock-file` 或 `LAZYPACK_GUARDRAILS_LOCK` 指定仓外路径）。锁文件若被损坏或替换为符号链接，工具按 fail-closed 阻断写入。

## 3. 接入 PreToolUse Hook 示例

按宿主习惯选择 POSIX 或 Windows 包装脚本（也可直接调用 `node scripts/guardrails/guardrails.mjs hook`）：

```json
{
  "hooks": {
    "PreToolUse": [
      {
        "matcher": "Bash|PowerShell|Write|Edit",
        "hooks": [
          {
            "type": "command",
            "command": "node scripts/guardrails/guardrails.mjs hook"
          }
        ]
      }
    ]
  }
}
```

## 4. 离线自检

```sh
node scripts/guardrails/guardrails.mjs --verify-static
node scripts/guardrails/guardrails.mjs --check-invalid-fixture
```

第一条应退出 `0`（输出 `GUARDRAILS_STATIC_OK`）；第二条故意回放引号截断破坏命令，必须退出 `1`。
