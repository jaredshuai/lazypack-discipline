#!/usr/bin/env bash
# =============================================================================
# 夜跑变异测试闭环本地包装脚本（cron / systemd timer 触发面）
# =============================================================================
# 作用：把夜跑闭环四步串成一条命令——运行变异测试、解析存活变异体为统一
#       报告、baseline 只涨不跌检查、按文件分组创建补测 issue（人读
#       GitHub issue + agent 队列 JSON）。全程写带时间戳的日志文件并自动
#       清理过期日志；任何一步失败立即退出，退出码沿用失败工具的退出码
#       （baseline 回归为门槛失败，退出码 2）。
#
# 使用方式（复制到目标项目后使用；本仓自身不运行该闭环）：
#   1. 把本文件复制为目标项目的 scripts/nightly-mutation-runner.sh 并
#      chmod +x；
#   2. 把lazypack-setup 包 assets/mutation/scripts/ 的工具脚本一并复制到目标项目 scripts/：
#      - TypeScript：parse-stryker-report.mjs、mutation-baseline.mjs、
#        create-mutation-issues.mjs；
#      - Python：parse_mutmut_report.py、mutation-baseline.mjs、
#        create-mutation-issues.mjs；
#   3. gh CLI 认证（gh auth login 的持久凭据，或导出 GH_TOKEN）；未认证时
#      先用 --dry-run 验证链路（零 gh 调用）；
#   4. 手动跑通后再挂定时：crontab 示例与 systemd service/timer 模板见
#      lazypack-setup 包 assets/mutation/config/。
#
# 用法：
#   scripts/nightly-mutation-runner.sh [选项]
#
# 选项：
#   --lang ts|py        变异测试工具链：ts=Stryker，py=mutmut（默认 ts）
#   --project-dir DIR   目标项目根（默认：本脚本所在目录的上一级，即脚本
#                       位于 <项目>/scripts/ 时的项目根）
#   --log-dir DIR       日志目录（默认环境变量 MUTATION_LOG_DIR，再默认
#                       /tmp/nightly-mutation）
#   --log-keep DAYS     日志保留天数，到期自动清理（默认 14）
#   --dry-run           issue 创建走 --dry-run：零 gh 调用，只写
#                       .mutation-queue/ 队列文件与 body 预览
#   --test-time-multiplier NUM
#                       py 透传给 mutmut run --test-time-multiplier（也可设
#                       MUTMUT_TEST_TIME_MULTIPLIER；绕开 mutmut 2.x 忽略配置
#                       文件中 test_time_multiplier 的陷阱）
#   --test-time-base NUM
#                       py 透传给 mutmut run --test-time-base（也可设
#                       MUTMUT_TEST_TIME_BASE；绕开 setup.cfg 读作字符串报
#                       TypeError 的陷阱）
#   --labels CSV        传给 create-mutation-issues.mjs（逗号分隔，覆盖
#                       MUTATION_ISSUE_LABELS；默认 mutation,nightly）
#   --label NAME        追加标签传给 create-mutation-issues.mjs（可重复）
#   --min-survivors N   文件组最小存活数阈值（传给 create-mutation-issues.mjs，
#                       覆盖 MUTATION_MIN_SURVIVORS；默认 1）
#   -h, --help          显示本帮助并退出
#
# 流程与前置条件（与 assets/mutation/workflows/ 同一口径）：
#   步骤 1  运行变异测试   ts: npx stryker run（要求 reporters 含 "json"，
#                          建议不配 thresholds.break，门槛由 baseline 承担）
#                          py: 先清理陈旧 mutmut-results-export.json /
#                          .mutmut-show-all.txt / unified-mutation-report.json，
#                          再跑 mutmut run（固定 2.x；存活/超时/可疑变异体
#                          按位或退出码属预期输入；致命错误位、越界退出码、
#                          traceback、损坏缓存与缺失完成信号在本步裁决为失败；
#                          合法全缓存命中重跑不改 mtime 时，经 SQLite 结构校验
#                          与 "2. Checking mutants" 完成信号放行）
#   步骤 2  解析存活变异体 ts: parse-stryker-report.mjs 读取
#                          reports/mutation/mutation.json
#                          py: 先 mutmut show all 捕获 diff，再由
#                          parse_mutmut_report.py 读 .mutmut-cache（输出保留
#                          可选 nativeId）；两者的统一报告落项目根
#                          unified-mutation-report.json
#   步骤 3  baseline 检查  ts: 读原生 Stryker 报告，首次 init、之后 check
#                          py: 经官方 `mutmut result-ids <status>` 自动生成
#                          mutmut-results-export.json 并必跑首次 init / 常规
#                          check（与 workflow 模板一致，不跳过、不读旧文件）
#   步骤 4  创建补测 issue gh CLI；存在 .equivalent-mutants.json 自动豁免
#                          过滤；--limit 1000 去重 open 同名 issue；支持路由
#                          标签与 --min-survivors 低噪防重开
#   首次运行自动 init 基线；.mutation-baseline.json 按契约提交进版本库
#   （否则每轮重 init，棘轮失效）。
# =============================================================================

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

# ----------------------------- 默认值 ---------------------------------------
lang="ts"
project_dir=""
log_dir="${MUTATION_LOG_DIR:-/tmp/nightly-mutation}"
log_keep_days="14"
dry_run="false"
mutmut_time_multiplier="${MUTMUT_TEST_TIME_MULTIPLIER:-}"
mutmut_time_base="${MUTMUT_TEST_TIME_BASE:-}"
issue_labels=""
declare -a extra_labels=()
min_survivors=""
LOG_FILE=""

# ----------------------------- 通用函数 -------------------------------------

usage() {
  cat <<'EOF'
夜跑变异测试闭环本地包装脚本（cron / systemd timer 触发面）

用法：
  scripts/nightly-mutation-runner.sh [选项]

选项：
  --lang ts|py                  变异测试工具链：ts=Stryker，py=mutmut（默认 ts）
  --project-dir DIR             目标项目根（默认：脚本所在目录的上一级）
  --log-dir DIR                 日志目录（默认 $MUTATION_LOG_DIR 或 /tmp/nightly-mutation）
  --log-keep DAYS               日志保留天数，到期自动清理（默认 14）
  --dry-run                     issue 创建走 --dry-run（零 gh 调用，只写队列与预览）
  --test-time-multiplier NUM    py 透传给 mutmut run（或用 $MUTMUT_TEST_TIME_MULTIPLIER）
  --test-time-base NUM          py 透传给 mutmut run（或用 $MUTMUT_TEST_TIME_BASE）
  --labels CSV                  传给 create-mutation-issues.mjs（覆盖 $MUTATION_ISSUE_LABELS）
  --label NAME                  追加标签传给 create-mutation-issues.mjs（可重复）
  --min-survivors N             文件组最小存活阈值（覆盖 $MUTATION_MIN_SURVIVORS）
  -h, --help                    显示本帮助并退出

流程：运行变异测试 -> 解析存活变异体 -> 导出(py)并 baseline 检查 -> 创建补测 issue。
任一步失败立即退出，退出码沿用失败工具（baseline 回归=2，用法错误=1）。
EOF
}

# 统一日志行：ISO-8601 本地时间 + 级别 + 正文（stdout/stderr 已整体经 tee
# 重定向，控制台与日志文件双写）
log() {
  printf '%s [%s] %s\n' "$(date '+%Y-%m-%dT%H:%M:%S%z')" "$1" "$2"
}

die() {
  log "ERROR" "$1"
  exit "${2:-1}"
}

# 包装每个流水线步骤：失败即记日志并沿用工具退出码退出
run_step() {
  local step_name="$1"
  shift
  log "INFO" "==> ${step_name}"
  if "$@"; then
    log "INFO" "完成：${step_name}"
  else
    local rc=$?
    log "ERROR" "步骤失败（退出码 ${rc}）：${step_name}"
    log "ERROR" "完整输出见日志：${LOG_FILE}"
    exit "$rc"
  fi
}

require_cmd() {
  if ! command -v "$1" >/dev/null 2>&1; then
    die "缺少依赖命令：$1（${2:-请先安装并确保在 PATH 中}）"
  fi
}

# ----------------------------- 参数解析 -------------------------------------

while [ $# -gt 0 ]; do
  case "$1" in
    -h|--help)
      usage
      exit 0
      ;;
    --lang)
      [ $# -ge 2 ] || die "参数 $1 缺少值"
      lang="$2"
      shift 2
      ;;
    --project-dir)
      [ $# -ge 2 ] || die "参数 $1 缺少值"
      project_dir="$2"
      shift 2
      ;;
    --log-dir)
      [ $# -ge 2 ] || die "参数 $1 缺少值"
      log_dir="$2"
      shift 2
      ;;
    --log-keep)
      [ $# -ge 2 ] || die "参数 $1 缺少值"
      log_keep_days="$2"
      shift 2
      ;;
    --dry-run)
      dry_run="true"
      shift
      ;;
    --test-time-multiplier)
      [ $# -ge 2 ] || die "参数 $1 缺少值"
      mutmut_time_multiplier="$2"
      shift 2
      ;;
    --test-time-base)
      [ $# -ge 2 ] || die "参数 $1 缺少值"
      mutmut_time_base="$2"
      shift 2
      ;;
    --labels)
      [ $# -ge 2 ] || die "参数 $1 缺少值"
      [ -n "$2" ] || die "--labels 不能为空"
      issue_labels="$2"
      shift 2
      ;;
    --label)
      [ $# -ge 2 ] || die "参数 $1 缺少值"
      [ -n "$2" ] || die "--label 不能为空"
      extra_labels+=("$2")
      shift 2
      ;;
    --min-survivors)
      [ $# -ge 2 ] || die "参数 $1 缺少值"
      min_survivors="$2"
      shift 2
      ;;
    --*)
      die "未知参数：$1（--help 查看用法）"
      ;;
    *)
      die "意外参数：$1（本脚本不接受位置参数，--help 查看用法）"
      ;;
  esac
done

case "$lang" in
  ts|py) ;;
  *) die "--lang 只接受 ts 或 py（收到：${lang}）" ;;
esac

case "$log_keep_days" in
  ''|*[!0-9]*) die "--log-keep 需要非负整数（收到：${log_keep_days}）" ;;
esac

if [ -n "$mutmut_time_multiplier" ] && ! [[ "$mutmut_time_multiplier" =~ ^[0-9]+(\.[0-9]+)?$ ]]; then
  die "--test-time-multiplier / MUTMUT_TEST_TIME_MULTIPLIER 需要非负数值（收到：${mutmut_time_multiplier}）"
fi

if [ -n "$mutmut_time_base" ] && ! [[ "$mutmut_time_base" =~ ^[0-9]+(\.[0-9]+)?$ ]]; then
  die "--test-time-base / MUTMUT_TEST_TIME_BASE 需要非负数值（收到：${mutmut_time_base}）"
fi

if [ -n "$min_survivors" ]; then
  if ! [[ "$min_survivors" =~ ^[1-9][0-9]*$ ]]; then
    die "--min-survivors 需要 >= 1 的正整数（收到：${min_survivors}）"
  fi
fi

[ -n "$project_dir" ] || project_dir="$(dirname "$SCRIPT_DIR")"
if [ ! -d "$project_dir" ]; then
  die "项目目录不存在：${project_dir}"
fi
if [ ! -d "${project_dir}/scripts" ]; then
  die "项目目录缺少 scripts/ 子目录（工具脚本应随迁到该处）：${project_dir}/scripts"
fi

# ----------------------------- 日志管理 -------------------------------------

mkdir -p "$log_dir"
LOG_FILE="${log_dir}/nightly-mutation-$(date '+%Y%m%d-%H%M%S').log"
# 控制台与日志文件双写（stdout/stderr 整体经 tee 重定向），cron 下也不丢输出
exec > >(tee -a "$LOG_FILE") 2>&1

# 日志清理：删除超过保留期的旧日志，避免日志目录无限增长
# （-mtime +N 匹配修改时间早于约 N 天的文件，本轮新建日志不受影响）
find "$log_dir" -maxdepth 1 -type f -name 'nightly-mutation-*.log' -mtime +"$log_keep_days" -delete

# 未包裹步骤的命令（cd、mkdir、find 等）失败时兜底报错
trap 'rc=$?; log "ERROR" "命令在第 ${LINENO} 行失败（退出码 ${rc}）；日志：${LOG_FILE}"; exit "$rc"' ERR

log "INFO" "夜跑变异测试闭环开始：lang=${lang} project_dir=${project_dir}"
log "INFO" "日志文件：${LOG_FILE}（保留 ${log_keep_days} 天）"

cd "$project_dir"

# ----------------------------- 依赖检查 -------------------------------------

require_cmd node "Node.js（解析器、baseline、issue 创建工具都是 Node 程序）"
if [ "$dry_run" = "false" ]; then
  require_cmd gh "GitHub CLI（issue 创建用；gh auth login 或设置 GH_TOKEN）"
  if [ -z "${GH_TOKEN:-}" ] && ! gh auth status >/dev/null 2>&1; then
    die "gh CLI 未认证：先 gh auth login，或在 cron/systemd 环境导出 GH_TOKEN"
  fi
fi

# ----------------------------- 流水线步骤 -----------------------------------

run_ts_pipeline() {
  require_cmd npx "npm 随 Node.js 安装"
  # 先确认 Stryker 已随项目本地安装，避免 npx 在无人值守环境里挂起等网络
  # 安装（cron/定时器里没有交互输入）
  if [ ! -x node_modules/.bin/stryker ]; then
    die "未找到本地 Stryker（node_modules/.bin/stryker）：请在项目里安装（npm install --save-dev @stryker-mutator/core）"
  fi

  # 步骤 1：全量变异测试（原生 JSON 报告默认落 reports/mutation/mutation.json）
  run_step "运行变异测试（npx stryker run）" npx stryker run

  # 步骤 2：解析存活变异体为统一报告（落项目根；--output 不创建父目录）
  run_step "解析存活变异体（parse-stryker-report.mjs）" \
    node scripts/parse-stryker-report.mjs \
    --input reports/mutation/mutation.json \
    --output unified-mutation-report.json

  # 步骤 3：baseline 只涨不跌检查（读原生 Stryker 报告；回归=退出码 2）
  if [ -f .mutation-baseline.json ]; then
    run_step "检查 baseline（check；回归=失败）" \
      node scripts/mutation-baseline.mjs check \
      --input reports/mutation/mutation.json \
      --lang ts
  else
    run_step "初始化 baseline（首次运行）" \
      node scripts/mutation-baseline.mjs init \
      --input reports/mutation/mutation.json \
      --lang ts
    log "WARN" "已生成 .mutation-baseline.json，请提交进版本库（否则每轮重 init，棘轮失效）"
  fi
}

# 把 mutmut 2.x run 的按位或退出码翻译成人读类别文本（供日志与报错引用；
# 退出码含义见 run_py_pipeline 步骤 1 注释，调用方无须自行拦截越界码）
mutmut_exit_meaning() {
  local rc="$1"
  if [ "$rc" -eq 0 ]; then
    printf '全部变异体被杀死'
    return
  fi
  if [ "$rc" -ge 16 ]; then
    printf '越界退出码（超出 mutmut 位标志空间 0-15，多为信号终止 128+n）'
    return
  fi
  local -a parts=()
  if [ "$((rc & 1))" -ne 0 ]; then parts+=("致命错误"); fi
  if [ "$((rc & 2))" -ne 0 ]; then parts+=("存活变异体"); fi
  if [ "$((rc & 4))" -ne 0 ]; then parts+=("超时变异体"); fi
  if [ "$((rc & 8))" -ne 0 ]; then parts+=("可疑变异体"); fi
  local IFS='|'
  printf '%s' "${parts[*]}"
}

resolve_python_bin() {
  if [ -n "${LAZYPACK_PYTHON:-}" ] && { [ -x "$LAZYPACK_PYTHON" ] || command -v "$LAZYPACK_PYTHON" >/dev/null 2>&1; }; then
    printf '%s' "$LAZYPACK_PYTHON"
  elif command -v python3 >/dev/null 2>&1; then
    printf 'python3'
  elif command -v python >/dev/null 2>&1; then
    printf 'python'
  else
    die "缺少依赖命令：python3（解析器 parse_mutmut_report.py、缓存检查与导出要求 Python 3.8+）"
  fi
}

inspect_mutmut_cache() {
  local python_bin="$1"
  local cache_before="$2"
  "$python_bin" - "$cache_before" <<'PY'
import os
import sqlite3
import sys
from pathlib import Path

cache_path = ".mutmut-cache"
before = sys.argv[1]
if not os.path.isfile(cache_path):
    print("missing=1")
    sys.exit(0)
st = os.stat(cache_path)
after = f"{st.st_mtime_ns}:{st.st_size}"
changed = "1" if after != before else "0"
try:
    uri = Path(os.path.abspath(cache_path)).as_uri() + "?mode=ro"
    conn = sqlite3.connect(uri, uri=True)
    tables = {row[0] for row in conn.execute("SELECT name FROM sqlite_master WHERE type='table'")}
    if not {"SourceFile", "Line", "Mutant"}.issubset(tables):
        print("valid=0")
        sys.exit(0)
    mutants = conn.execute('SELECT COUNT(*) FROM "Mutant"').fetchone()[0]
    conn.close()
except Exception:
    print("valid=0")
    sys.exit(0)
print(f"valid=1 changed={changed} mutants={mutants}")
PY
}

export_mutmut_results_json() {
  local python_bin="$1"
  local tmp_stream=".mutmut-result-ids.tmp-$$"
  local status out rc=0
  : > "$tmp_stream"
  for status in killed timeout survived suspicious skipped untested; do
    if ! out="$(mutmut result-ids "$status")"; then
      rc=$?
      rm -f "$tmp_stream"
      log "ERROR" "mutmut result-ids ${status} 失败（退出码 ${rc}）"
      return "$rc"
    fi
    {
      printf '===STATUS:%s===\n' "$status"
      if [ -n "$out" ]; then
        printf '%s\n' "$out"
      fi
    } >> "$tmp_stream"
  done

  "$python_bin" - "$tmp_stream" <<'PY' || rc=$?
import json
import os
import sys

statuses = ("killed", "timeout", "survived", "suspicious", "skipped", "untested")
export = {status: [] for status in statuses}
stream_path = sys.argv[1]
current = None
with open(stream_path, "r", encoding="utf-8") as fh:
    for raw in fh:
        line = raw.strip()
        if line.startswith("===STATUS:") and line.endswith("==="):
            current = line[len("===STATUS:"):-3]
            if current not in export:
                sys.exit(f"unexpected mutmut result-ids section: {current}")
        elif current is not None and line:
            export[current].extend(line.split())

tmp_path = f".mutmut-results-export.json.tmp-{os.getpid()}"
try:
    with open(tmp_path, "w", encoding="utf-8", newline="\n") as handle:
        json.dump(export, handle, indent=2)
        handle.write("\n")
    os.replace(tmp_path, "mutmut-results-export.json")
except Exception:
    if os.path.exists(tmp_path):
        os.remove(tmp_path)
    raise
PY
  rm -f "$tmp_stream"
  return "$rc"
}

run_py_pipeline() {
  local python_bin
  require_cmd mutmut "mutmut 2.x（pip install \"mutmut<3\"；3.x 不再写 .mutmut-cache）"
  python_bin="$(resolve_python_bin)"

  # 步骤 1：运行前清理上一轮可能遗留的中间/导出文件，防止失败后拿旧数据比对基线
  rm -f mutmut-results-export.json .mutmut-show-all.txt unified-mutation-report.json .mutmut-run-output.txt .mutmut-result-ids.tmp-*

  # mutmut 2.x 的 run 退出码是结果类别的按位或组合（0=全杀，1=致命错误，2=存活，
  # 4=超时，8=可疑，>=16=信号等越界退出）。
  # 注意：
  #   - 合法命中 .mutmut-cache 全量缓存重跑时，mutmut 2.x 不会重写缓存 mtime，
  #     但必然打印 "2. Checking mutants" 并保留完整 SQLite 缓存结构；
  #   - Click 用法错误（如 paths_to_mutate 缺失）同样退出 2，绝不会打印
  #     "2. Checking mutants"；本步联合校验缓存状态、SQLite 结构与完成信号，
  #     既不误杀合法缓存重跑，也能拦截配置/用法错误或损坏缓存。
  local mutmut_rc="0"
  local cache_before="missing"
  if [ -f .mutmut-cache ]; then
    cache_before="$("$python_bin" -c 'import os; st = os.stat(".mutmut-cache"); print(f"{st.st_mtime_ns}:{st.st_size}")')"
  fi

  local -a mutmut_args=()
  if [ -n "$mutmut_time_multiplier" ]; then
    mutmut_args+=(--test-time-multiplier "$mutmut_time_multiplier")
  fi
  if [ -n "$mutmut_time_base" ]; then
    mutmut_args+=(--test-time-base "$mutmut_time_base")
  fi

  log "INFO" "==> 运行变异测试（mutmut run；存活/超时/可疑变异体的非零退出属预期，致命错误位、损坏缓存或缺失完成信号中止）"
  set +e
  mutmut run ${mutmut_args[@]+"${mutmut_args[@]}"} 2>&1 | tee .mutmut-run-output.txt
  mutmut_rc=${PIPESTATUS[0]}
  set -e
  if [ "$mutmut_rc" -ne 0 ] && grep -q "Traceback (most recent call last)" .mutmut-run-output.txt; then
    die "mutmut run 中途崩溃（退出码 ${mutmut_rc}，输出含 Python traceback，缓存可能残缺）；完整输出：.mutmut-run-output.txt，日志：${LOG_FILE}" "$mutmut_rc"
  fi
  if [ "$((mutmut_rc & 1))" -ne 0 ] || [ "$mutmut_rc" -ge 16 ]; then
    die "mutmut run 真实执行失败（退出码 ${mutmut_rc}：$(mutmut_exit_meaning "$mutmut_rc")）——致命错误位（1）置位或超出 mutmut 退出码空间 0-15，不是存活/超时/可疑变异体的预期退出；先修复配置/测试再重跑；输出：.mutmut-run-output.txt，日志：${LOG_FILE}" "$mutmut_rc"
  fi

  local cache_info
  cache_info="$(inspect_mutmut_cache "$python_bin" "$cache_before")"
  if [ "$cache_info" = "missing=1" ]; then
    local fail_rc="$mutmut_rc"
    [ "$fail_rc" -ne 0 ] || fail_rc=1
    die "mutmut run 未生成 .mutmut-cache（退出码 ${mutmut_rc}：$(mutmut_exit_meaning "$mutmut_rc")，多为配置/用法错误或测试基线失败）；输出：.mutmut-run-output.txt，日志：${LOG_FILE}" "$fail_rc"
  fi
  if [ "$cache_info" = "valid=0" ]; then
    local fail_rc="$mutmut_rc"
    [ "$fail_rc" -ne 0 ] || fail_rc=1
    die "mutmut run 后的 .mutmut-cache 损坏或不是有效的 mutmut 2.x SQLite 缓存（退出码 ${mutmut_rc}）；输出：.mutmut-run-output.txt，日志：${LOG_FILE}" "$fail_rc"
  fi

  local cache_changed="0"
  local cache_mutants="0"
  if [[ "$cache_info" =~ changed=([01])\ mutants=([0-9]+) ]]; then
    cache_changed="${BASH_REMATCH[1]}"
    cache_mutants="${BASH_REMATCH[2]}"
  fi

  if [ "$cache_changed" -eq 0 ]; then
    if ! grep -q "2\. Checking mutants" .mutmut-run-output.txt || { [ "$mutmut_rc" -ne 0 ] && [ "$cache_mutants" -eq 0 ]; }; then
      local fail_rc="$mutmut_rc"
      [ "$fail_rc" -ne 0 ] || fail_rc=1
      die "mutmut run 失败或未完成（退出码 ${mutmut_rc}：$(mutmut_exit_meaning "$mutmut_rc")）且 .mutmut-cache 未更新、输出缺少 \"2. Checking mutants\" 完成信号（mutmut 的 Click 用法错误也以 2 退出）；先修复配置/测试再重跑；输出：.mutmut-run-output.txt，日志：${LOG_FILE}" "$fail_rc"
    fi
    log "INFO" "本轮全量命中 .mutmut-cache 缓存未重写（已通过完成信号与 SQLite 结构校验，mutants=${cache_mutants}）"
  fi

  if [ "$mutmut_rc" -ne 0 ]; then
    log "WARN" "mutmut run 退出码 ${mutmut_rc}（$(mutmut_exit_meaning "$mutmut_rc")）：.mutmut-cache 已确认有效，按存活/超时/可疑变异体的预期输入继续"
  fi

  # 步骤 2：捕获 mutmut show 全量 diff（缓存不含替换片段），并导出 results-export JSON
  log "INFO" "==> 捕获 mutmut show 全量输出（.mutmut-show-all.txt）"
  if ! mutmut show all > .mutmut-show-all.txt; then
    log "ERROR" "mutmut show all 失败（无法为存活变异体配 diff）；日志：${LOG_FILE}"
    exit 1
  fi
  run_step "解析存活变异体（parse_mutmut_report.py）" \
    "$python_bin" scripts/parse_mutmut_report.py \
    --input .mutmut-cache \
    --show .mutmut-show-all.txt \
    --output unified-mutation-report.json

  run_step "导出 mutmut 结果（mutmut-results-export.json）" \
    export_mutmut_results_json "$python_bin"

  # 步骤 3：baseline 只涨不跌检查（与 workflow 模板一致，每轮必跑不跳过）
  if [ -f .mutation-baseline.json ]; then
    run_step "检查 baseline（check；回归=失败）" \
      node scripts/mutation-baseline.mjs check \
      --input mutmut-results-export.json \
      --lang py
  else
    run_step "初始化 baseline（首次运行）" \
      node scripts/mutation-baseline.mjs init \
      --input mutmut-results-export.json \
      --lang py
    log "WARN" "已生成 .mutation-baseline.json，请提交进版本库（否则每轮重 init，棘轮失效）"
  fi
}

run_issue_creation() {
  # 步骤 4：按文件分组创建补测 issue + agent 队列 JSON（与 open 同名 issue
  # 去重；存在 .equivalent-mutants.json 自动应用豁免过滤）
  local -a issue_cmd
  issue_cmd=(node scripts/create-mutation-issues.mjs --input unified-mutation-report.json)
  if [ -f .equivalent-mutants.json ]; then
    issue_cmd+=(--exemptions .equivalent-mutants.json)
  fi
  if [ -n "$issue_labels" ]; then
    issue_cmd+=(--labels "$issue_labels")
  fi
  if [ "${#extra_labels[@]}" -gt 0 ]; then
    local lbl
    for lbl in "${extra_labels[@]}"; do
      issue_cmd+=(--label "$lbl")
    done
  fi
  if [ -n "$min_survivors" ]; then
    issue_cmd+=(--min-survivors "$min_survivors")
  fi
  if [ "$dry_run" = "true" ]; then
    issue_cmd+=(--dry-run)
    log "INFO" "dry-run 模式：不调用 gh，只写 .mutation-queue/ 队列文件与 body 预览"
  fi
  run_step "创建补测 issue（create-mutation-issues.mjs）" "${issue_cmd[@]}"
}

# ----------------------------- 主流程 ---------------------------------------

if [ "$lang" = "ts" ]; then
  run_ts_pipeline
else
  run_py_pipeline
fi
run_issue_creation

log "INFO" "夜跑闭环完成：统一报告 unified-mutation-report.json；agent 队列 .mutation-queue/；日志 ${LOG_FILE}"
