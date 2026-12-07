/**
 * scripts/test_nightly_runner.mjs
 *
 * nightly-mutation-runner.sh 的离线集成回归（用 Git Bash + Python + Node
 * 执行真实的包装脚本，以假 mutmut / 假 gh 覆盖运行前清理、全量缓存命中、
 * Click 用法错误 2、损坏缓存、时间倍增参数转发、标签与 --min-survivors 控噪）。
 *
 * 不依赖外部 npm/PyPI 包或网络，自动包含在 node scripts/run_tests.mjs --fast 中。
 * 本文件与临时写入的 bash 假工具须保持 LF 换行。
 *
 * 用法: node scripts/test_nightly_runner.mjs
 * 退出码: 0 = 全部用例通过；1 = 任一用例失败。
 */

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, '..');
const MUTATION_SCRIPTS_DIR = path.join(
  REPO_ROOT,
  'skills',
  'lazypack-setup',
  'assets',
  'mutation',
  'scripts'
);
const RUNNER_SRC = path.join(MUTATION_SCRIPTS_DIR, 'nightly-mutation-runner.sh');

const SPAWN_MAX_BUFFER = 8 * 1024 * 1024;
const RUNNER_TIMEOUT_MS = 60_000;

let checkCount = 0;

function assertCase(condition, message) {
  checkCount += 1;
  if (!condition) {
    throw new Error(message);
  }
}

/**
 * 定位 bash：Windows 只认 Git for Windows 的 bash.exe（system32 下的 bash 是 WSL 入口）。
 */
function resolveGitBash() {
  if (process.platform !== 'win32') {
    const probe = spawnSync('bash', ['--version'], {
      encoding: 'utf8',
      timeout: 15_000
    });
    if (probe.status === 0) {
      return 'bash';
    }
    throw new Error('PATH 中找不到可执行的 bash');
  }
  const candidates = [
    'C:/Program Files/Git/bin/bash.exe',
    'C:/Program Files (x86)/Git/bin/bash.exe',
    'C:/Program Files/Git/usr/bin/bash.exe'
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  throw new Error(
    '未找到 Git for Windows 的 bash.exe（C:/Program Files/Git/bin/bash.exe）'
  );
}

/**
 * 定位可用的 Python 可执行文件绝对路径，供 nightly-mutation-runner.sh 通过 LAZYPACK_PYTHON 调用。
 */
function resolvePythonExecutable() {
  const candidates = [process.env.LAZYPACK_PYTHON, 'python', 'python3'].filter(Boolean);
  for (const candidate of candidates) {
    const probe = spawnSync(candidate, ['-c', 'import sys; print(sys.executable)'], {
      encoding: 'utf8',
      windowsHide: true,
      timeout: 15_000
    });
    if (probe.status === 0 && probe.stdout.trim()) {
      const exe = probe.stdout.trim();
      return process.platform === 'win32' ? exe.replace(/\\/g, '/') : exe;
    }
  }
  throw new Error(`找不到可用的 Python 命令（已尝试 ${candidates.join('、')}）`);
}

function toBashPath(p) {
  return process.platform === 'win32' ? p.replace(/\\/g, '/') : p;
}

function writeExecutableLf(filePath, content) {
  const normalized = content.replace(/\r\n/g, '\n');
  fs.writeFileSync(filePath, normalized, { encoding: 'utf8' });
  fs.chmodSync(filePath, 0o755);
}

function readJson(filePath) {
  assertCase(fs.existsSync(filePath), `文件应存在：${filePath}`);
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

function readLatestLogText(logDir) {
  if (!fs.existsSync(logDir)) return '';
  const files = fs
    .readdirSync(logDir)
    .filter((n) => n.startsWith('nightly-mutation-') && n.endsWith('.log'))
    .sort();
  if (files.length === 0) return '';
  return fs.readFileSync(path.join(logDir, files[files.length - 1]), 'utf8');
}

const FAKE_MUTMUT_SH = `#!/usr/bin/env bash
set -euo pipefail

cmd="\${1:-}"
case "$cmd" in
  version)
    printf 'mutmut version %s\n' "\${FAKE_MUTMUT_VERSION:-2.5.1}"
    exit 0
    ;;
  run)
    shift
    if [ -n "\${FAKE_MUTMUT_ARGS_LOG:-}" ]; then
      : > "$FAKE_MUTMUT_ARGS_LOG"
      for arg in "$@"; do
        printf '%s\\n' "$arg" >> "$FAKE_MUTMUT_ARGS_LOG"
      done
    fi
    mode="\${FAKE_MUTMUT_MODE:-fresh-survived}"
    case "$mode" in
      fresh-survived)
        "$LAZYPACK_PYTHON" - <<'PY'
import sqlite3
conn = sqlite3.connect(".mutmut-cache")
try:
    conn.execute('DROP TABLE IF EXISTS "Mutant"')
    conn.execute('DROP TABLE IF EXISTS "Line"')
    conn.execute('DROP TABLE IF EXISTS "SourceFile"')
    conn.execute('DROP TABLE IF EXISTS "MiscData"')
    conn.execute('CREATE TABLE "MiscData" ("key" VARCHAR PRIMARY KEY NOT NULL, "value" VARCHAR)')
    conn.execute('CREATE TABLE "SourceFile" ("id" INTEGER PRIMARY KEY AUTOINCREMENT, "filename" VARCHAR NOT NULL, "hash" VARCHAR)')
    conn.execute('CREATE TABLE "Line" ("id" INTEGER PRIMARY KEY AUTOINCREMENT, "line_number" INTEGER NOT NULL, "line" VARCHAR, "sourcefile" INTEGER NOT NULL REFERENCES "SourceFile" ("id"))')
    conn.execute('CREATE TABLE "Mutant" ("id" INTEGER PRIMARY KEY AUTOINCREMENT, "index" INTEGER NOT NULL, "status" VARCHAR NOT NULL, "tested_against_hash" VARCHAR, "line" INTEGER NOT NULL REFERENCES "Line" ("id"))')
    conn.execute('INSERT INTO "MiscData" ("key", "value") VALUES (?, ?)', ("version", "4"))
    conn.execute('INSERT INTO "SourceFile" ("id", "filename", "hash") VALUES (?, ?, ?)', (1, "src/calc.py", "deadbeef"))
    conn.execute('INSERT INTO "Line" ("id", "line_number", "line", "sourcefile") VALUES (?, ?, ?, ?)', (1, 9, "    if x >= 10:", 1))
    conn.execute('INSERT INTO "Line" ("id", "line_number", "line", "sourcefile") VALUES (?, ?, ?, ?)', (2, 11, "    return x + 1", 1))
    conn.execute('INSERT INTO "Mutant" ("id", "index", "status", "tested_against_hash", "line") VALUES (?, ?, ?, ?, ?)', (101, 0, "bad_survived", "deadbeef", 1))
    conn.execute('INSERT INTO "Mutant" ("id", "index", "status", "tested_against_hash", "line") VALUES (?, ?, ?, ?, ?)', (102, 0, "bad_survived", "deadbeef", 2))
    conn.execute('INSERT INTO "Mutant" ("id", "index", "status", "tested_against_hash", "line") VALUES (?, ?, ?, ?, ?)', (103, 1, "ok_killed", "deadbeef", 1))
    conn.execute('INSERT INTO "Mutant" ("id", "index", "status", "tested_against_hash", "line") VALUES (?, ?, ?, ?, ?)', (104, 1, "ok_killed", "deadbeef", 2))
    conn.commit()
finally:
    conn.close()
PY
        printf '1. Running tests without mutations\\n'
        printf '2. Checking mutants\\n'
        exit 2
        ;;
      cache-hit-survived)
        printf '1. Running tests without mutations\\n'
        printf '2. Checking mutants\\n'
        exit 2
        ;;
      click-usage-error)
        printf 'Error: No such option or invalid configuration\\n' >&2
        exit 2
        ;;
      corrupt-cache)
        printf 'not a valid sqlite db\\n' > .mutmut-cache
        printf '2. Checking mutants\\n'
        exit 2
        ;;
      *)
        printf 'unknown FAKE_MUTMUT_MODE: %s\\n' "$mode" >&2
        exit 1
        ;;
    esac
    ;;
  show)
    if [ "\${2:-}" = "all" ]; then
      cat <<'EOF'
# mutant 101
--- src/calc.py
+++ src/calc.py
@@ -10 +10 @@
-    if x >= 10:
+    if x > 10:

# mutant 102
--- src/calc.py
+++ src/calc.py
@@ -12 +12 @@
-    return x + 1
+    return x - 1
EOF
      exit 0
    fi
    exit 1
    ;;
  result-ids)
    status="\${2:-}"
    if [ "\${FAKE_MUTMUT_RESULT_FAIL_STATUS:-}" = "$status" ]; then
      printf 'simulated result-ids failure: %s\n' "$status" >&2
      exit "\${FAKE_MUTMUT_RESULT_FAIL_RC:-7}"
    fi
    case "$status" in
      killed) printf '103 104\\n' ;;
      survived) printf '101 102\\n' ;;
      timeout|suspicious|skipped|untested) ;;
      *) printf 'unknown status: %s\\n' "$status" >&2; exit 2 ;;
    esac
    exit 0
    ;;
  *)
    printf 'unsupported fake mutmut subcommand: %s\\n' "$cmd" >&2
    exit 2
    ;;
esac
`;

const FAKE_GH_SH = `#!/usr/bin/env bash
exit 0
`;

const FAKE_GH_JS = [
  "import fs from 'node:fs';",
  'const logPath = process.env.FAKE_GH_LOG;',
  'const argv = process.argv.slice(2);',
  'if (logPath) fs.appendFileSync(logPath, JSON.stringify(argv) + "\\n");',
  'const [cmd, sub] = argv;',
  "if (cmd === 'label' && sub === 'list') {",
  "  const names = JSON.parse(process.env.FAKE_GH_LABELS || '[]');",
  "  process.stdout.write(JSON.stringify(names.map((n) => ({ name: n }))) + '\\n');",
  "} else if (cmd === 'label' && sub === 'create') {",
  "  process.stdout.write('');",
  "} else if (cmd === 'issue' && sub === 'list') {",
  "  const issues = JSON.parse(process.env.FAKE_GH_EXISTING || '[]');",
  "  process.stdout.write(JSON.stringify(issues) + '\\n');",
  "} else if (cmd === 'issue' && sub === 'create') {",
  "  process.stdout.write('https://github.com/example/repo/issues/101\\n');",
  '} else {',
  "  process.stderr.write('unexpected gh command: ' + argv.join(' ') + '\\n');",
  '  process.exit(1);',
  '}'
].join('\n') + '\n';

function createSandbox(base, name) {
  const root = path.join(base, name);
  const sandbox = path.join(root, 'project');
  const scriptsDir = path.join(sandbox, 'scripts');
  const srcDir = path.join(sandbox, 'src');
  const fakeBin = path.join(root, 'fake-bin');
  const logDir = path.join(root, 'logs');

  fs.mkdirSync(scriptsDir, { recursive: true });
  fs.mkdirSync(srcDir, { recursive: true });
  fs.mkdirSync(fakeBin, { recursive: true });
  fs.mkdirSync(logDir, { recursive: true });

  for (const entry of fs.readdirSync(MUTATION_SCRIPTS_DIR, { withFileTypes: true })) {
    if (entry.isFile()) {
      fs.copyFileSync(
        path.join(MUTATION_SCRIPTS_DIR, entry.name),
        path.join(scriptsDir, entry.name)
      );
    }
  }
  const calcLines = [
    'def calc(x):',
    '    a = x',
    '    b = a',
    '    c = b',
    '    d = c',
    '    e = d',
    '    f = e',
    '    g = f',
    '    h = g',
    '    if x >= 10:',
    '        return x',
    '    return x + 1'
  ];
  fs.writeFileSync(path.join(srcDir, 'calc.py'), calcLines.join('\n') + '\n', 'utf8');
  fs.writeFileSync(
    path.join(sandbox, 'setup.cfg'),
    '[mutmut]\npaths_to_mutate = src/\ntests_dir = tests/\n',
    'utf8'
  );

  writeExecutableLf(path.join(fakeBin, 'mutmut'), FAKE_MUTMUT_SH);
  writeExecutableLf(path.join(fakeBin, 'gh'), FAKE_GH_SH);
  const fakeGhJsPath = path.join(root, 'fake-gh.mjs');
  fs.writeFileSync(fakeGhJsPath, FAKE_GH_JS, 'utf8');

  return {
    root,
    sandbox,
    logDir,
    fakeBin,
    fakeGhJsPath,
    runnerPath: path.join(scriptsDir, 'nightly-mutation-runner.sh')
  };
}

function buildPath(bashExe, fakeBin) {
  if (process.platform === 'win32') {
    const bashBinDir = path.dirname(bashExe);
    const gitUsrBin = path.resolve(bashBinDir, '..', 'usr', 'bin');
    const dirs = [fakeBin, gitUsrBin, bashBinDir, process.env.PATH].filter(
      (dir, idx) => Boolean(dir) && (idx === 0 || idx === 3 || fs.existsSync(dir))
    );
    return dirs.join(path.delimiter);
  }
  return [fakeBin, process.env.PATH].filter(Boolean).join(path.delimiter);
}

function runRunner(bashExe, pythonExe, ctx, extraArgs, envExtra = {}) {
  const env = { ...process.env };
  delete env.MUTMUT_TEST_TIME_MULTIPLIER;
  delete env.MUTMUT_TEST_TIME_BASE;
  delete env.MUTATION_ISSUE_LABELS;
  delete env.MUTATION_MIN_SURVIVORS;
  delete env.MUTATION_LOG_DIR;
  delete env.GH_TOKEN;

  Object.assign(env, {
    PATH: buildPath(bashExe, ctx.fakeBin),
    LAZYPACK_PYTHON: pythonExe,
    ...envExtra
  });

  const args = [
    toBashPath(ctx.runnerPath),
    '--project-dir',
    toBashPath(ctx.sandbox),
    '--log-dir',
    toBashPath(ctx.logDir),
    ...extraArgs
  ];
  const res = spawnSync(bashExe, args, {
    encoding: 'utf8',
    cwd: ctx.sandbox,
    env,
    windowsHide: true,
    maxBuffer: SPAWN_MAX_BUFFER,
    timeout: RUNNER_TIMEOUT_MS
  });
  const logText = readLatestLogText(ctx.logDir);
  return {
    status: res.status,
    stdout: res.stdout || '',
    stderr: res.stderr || '',
    error: res.error,
    logText,
    combined: `${res.stdout || ''}\n${res.stderr || ''}\n${logText}`
  };
}

function casePyFreshRunCleansStaleExportAndInitializesBaseline(base, bashExe, pythonExe) {
  const ctx = createSandbox(base, 'fresh-and-cache-hit');
  fs.writeFileSync(
    path.join(ctx.sandbox, 'mutmut-results-export.json'),
    JSON.stringify({ stale: true, killed: ['old:1'] }) + '\n',
    'utf8'
  );
  fs.writeFileSync(
    path.join(ctx.sandbox, 'unified-mutation-report.json'),
    JSON.stringify({ stale: true }) + '\n',
    'utf8'
  );

  const run = runRunner(bashExe, pythonExe, ctx, ['--lang', 'py', '--dry-run'], {
    FAKE_MUTMUT_MODE: 'fresh-survived'
  });
  assertCase(
    run.status === 0,
    `fresh py run 应退出 0，实际 ${run.status}${run.error ? `（${run.error.message}）` : ''}：${run.combined}`
  );

  const exportDoc = readJson(path.join(ctx.sandbox, 'mutmut-results-export.json'));
  assertCase(exportDoc.stale === undefined, '运行后 mutmut-results-export.json 不应保留陈旧内容');
  assertCase(
    JSON.stringify(exportDoc.killed) === JSON.stringify(['103', '104']) &&
      JSON.stringify(exportDoc.survived) === JSON.stringify(['101', '102']),
    `mutmut-results-export.json 内容不符：${JSON.stringify(exportDoc)}`
  );

  const baselineDoc = readJson(path.join(ctx.sandbox, '.mutation-baseline.json'));
  assertCase(
    baselineDoc.baseline.score === 50 &&
      baselineDoc.baseline.killed === 2 &&
      baselineDoc.baseline.survived === 2 &&
      baselineDoc.baseline.total === 4,
    `基线应初始化为 score=50, killed=2, survived=2, total=4，实际 ${JSON.stringify(baselineDoc)}`
  );

  const unified = readJson(path.join(ctx.sandbox, 'unified-mutation-report.json'));
  assertCase(unified.stale === undefined, '统一报告不应含陈旧字段');
  assertCase(unified.mutants.length === 2, `应有 2 条存活变异体，实际 ${unified.mutants.length}`);
  assertCase(
    unified.mutants.map((m) => m.nativeId).join(',') === '101,102',
    `统一报告应保留 nativeId 101,102，实际 ${JSON.stringify(unified.mutants.map((m) => m.nativeId))}`
  );

  const queueJsonPath = path.join(ctx.sandbox, '.mutation-queue', 'src', 'calc.py.json');
  const queueBodyPath = path.join(ctx.sandbox, '.mutation-queue', 'src', 'calc.py.body.md');
  assertCase(fs.existsSync(queueJsonPath), `应产出队列 JSON：${queueJsonPath}`);
  assertCase(fs.existsSync(queueBodyPath), `应产出 body 预览：${queueBodyPath}`);
  const queueDoc = readJson(queueJsonPath);
  assertCase(
    queueDoc.mutants.length === 2 &&
      queueDoc.mutants.map((m) => m.nativeId).join(',') === '101,102',
    `队列 JSON 应保留 nativeId 101,102，实际 ${JSON.stringify(queueDoc.mutants)}`
  );
  return ctx;
}

function casePyFullCacheHitRerunSucceeds(ctx, bashExe, pythonExe) {
  const cachePath = path.join(ctx.sandbox, '.mutmut-cache');
  const before = fs.statSync(cachePath, { bigint: true });

  const run = runRunner(bashExe, pythonExe, ctx, ['--lang', 'py', '--dry-run'], {
    FAKE_MUTMUT_MODE: 'cache-hit-survived'
  });
  assertCase(
    run.status === 0,
    `全缓存命中重跑应退出 0，实际 ${run.status}：${run.combined}`
  );

  const after = fs.statSync(cachePath, { bigint: true });
  assertCase(
    after.mtimeNs === before.mtimeNs && after.size === before.size,
    `cache-hit 测试不得修改 .mutmut-cache（mtimeNs/size 发生变化）`
  );
  assertCase(
    run.combined.includes('全量命中 .mutmut-cache'),
    `日志应记录全量命中 .mutmut-cache，实际：${run.combined}`
  );
  assertCase(
    run.combined.includes('PASS') && run.combined.includes('检查 baseline'),
    `次轮重跑应执行且通过 baseline check，实际：${run.combined}`
  );
}

function casePyClickExit2WithExistingCacheFailsAndLeavesNoStaleExport(base, bashExe, pythonExe) {
  const ctx = createSandbox(base, 'click-usage-error');
  runRunner(bashExe, pythonExe, ctx, ['--lang', 'py', '--dry-run'], {
    FAKE_MUTMUT_MODE: 'fresh-survived'
  });
  assertCase(
    fs.existsSync(path.join(ctx.sandbox, '.mutmut-cache')),
    '前置步骤应生成 .mutmut-cache'
  );
  fs.writeFileSync(
    path.join(ctx.sandbox, 'mutmut-results-export.json'),
    JSON.stringify({ stale: true }) + '\n',
    'utf8'
  );

  const run = runRunner(bashExe, pythonExe, ctx, ['--lang', 'py', '--dry-run'], {
    FAKE_MUTMUT_MODE: 'click-usage-error'
  });
  assertCase(run.status === 2, `Click 用法错误应沿用退出码 2，实际 ${run.status}：${run.combined}`);
  assertCase(
    run.combined.includes('2. Checking mutants'),
    `报错应提示缺少 "2. Checking mutants" 完成信号，实际：${run.combined}`
  );
  assertCase(
    !fs.existsSync(path.join(ctx.sandbox, 'mutmut-results-export.json')),
    'Click 用法错误失败后不应残留陈旧 mutmut-results-export.json'
  );
}

function casePyCorruptCacheFails(base, bashExe, pythonExe) {
  const ctx = createSandbox(base, 'corrupt-cache');
  const run = runRunner(bashExe, pythonExe, ctx, ['--lang', 'py', '--dry-run'], {
    FAKE_MUTMUT_MODE: 'corrupt-cache'
  });
  assertCase(run.status === 2, `损坏缓存应沿用退出码 2，实际 ${run.status}：${run.combined}`);
  assertCase(
    run.combined.includes('.mutmut-cache 损坏'),
    `输出应提示 .mutmut-cache 损坏，实际：${run.combined}`
  );
}

function casePyTimeFlagsAndEnvForwarding(base, bashExe, pythonExe) {
  const ctx = createSandbox(base, 'time-flags');
  const argsLog = path.join(ctx.root, 'mutmut-args.log');

  const envRun = runRunner(bashExe, pythonExe, ctx, ['--lang', 'py', '--dry-run'], {
    FAKE_MUTMUT_MODE: 'fresh-survived',
    FAKE_MUTMUT_ARGS_LOG: toBashPath(argsLog),
    MUTMUT_TEST_TIME_MULTIPLIER: '4.5',
    MUTMUT_TEST_TIME_BASE: '1.5'
  });
  assertCase(envRun.status === 0, `环境变量透传应退出 0，实际 ${envRun.status}：${envRun.combined}`);
  const envArgs = fs.readFileSync(argsLog, 'utf8').split(/\r?\n/).filter(Boolean);
  assertCase(
    JSON.stringify(envArgs) === JSON.stringify(['--test-time-multiplier', '4.5', '--test-time-base', '1.5']),
    `环境变量应透传给 mutmut run，实际 ${JSON.stringify(envArgs)}`
  );

  const cliRun = runRunner(
    bashExe,
    pythonExe,
    ctx,
    ['--lang', 'py', '--dry-run', '--test-time-multiplier', '6', '--test-time-base', '2'],
    {
      FAKE_MUTMUT_MODE: 'cache-hit-survived',
      FAKE_MUTMUT_ARGS_LOG: toBashPath(argsLog),
      MUTMUT_TEST_TIME_MULTIPLIER: '4.5',
      MUTMUT_TEST_TIME_BASE: '1.5'
    }
  );
  assertCase(cliRun.status === 0, `CLI 覆盖参数应退出 0，实际 ${cliRun.status}：${cliRun.combined}`);
  const cliArgs = fs.readFileSync(argsLog, 'utf8').split(/\r?\n/).filter(Boolean);
  assertCase(
    JSON.stringify(cliArgs) === JSON.stringify(['--test-time-multiplier', '6', '--test-time-base', '2']),
    `CLI 参数应覆盖环境变量，实际 ${JSON.stringify(cliArgs)}`
  );

  const badRun = runRunner(bashExe, pythonExe, ctx, [
    '--lang',
    'py',
    '--dry-run',
    '--test-time-multiplier',
    'abc'
  ]);
  assertCase(badRun.status === 1, `非法 --test-time-multiplier 应退出 1，实际 ${badRun.status}`);
  assertCase(
    badRun.combined.includes('非负数值'),
    `非法参数报错应指出需要非负数值，实际：${badRun.combined}`
  );
}

function casePyLabelsAndMinSurvivorsForwarding(base, bashExe, pythonExe) {
  const ctx = createSandbox(base, 'labels-and-min-survivors');
  const fakeGhLog = path.join(ctx.root, 'fake-gh.log');

  const commonEnv = {
    FAKE_MUTMUT_MODE: 'fresh-survived',
    GH_TOKEN: 'test-token',
    MUTATION_ISSUES_GH: `${process.execPath}|${ctx.fakeGhJsPath}`,
    FAKE_GH_LOG: fakeGhLog,
    FAKE_GH_LABELS: JSON.stringify(['mutation', 'nightly'])
  };

  const suppressed = runRunner(
    bashExe,
    pythonExe,
    ctx,
    [
      '--lang',
      'py',
      '--labels',
      'mutation,nightly,route:backend',
      '--label',
      'priority:high',
      '--min-survivors',
      '3'
    ],
    commonEnv
  );
  assertCase(
    suppressed.status === 0,
    `--min-survivors 3 控噪运行应退出 0，实际 ${suppressed.status}：${suppressed.combined}`
  );
  const suppressedCalls = fs.existsSync(fakeGhLog)
    ? fs
        .readFileSync(fakeGhLog, 'utf8')
        .split(/\r?\n/)
        .filter(Boolean)
        .map((line) => JSON.parse(line))
    : [];
  assertCase(
    suppressedCalls.filter((argv) => argv[0] === 'issue' && argv[1] === 'create').length === 0,
    `2 个存活体低于 --min-survivors 3 时不应触发 issue create，实际调用：${JSON.stringify(suppressedCalls)}`
  );

  fs.rmSync(fakeGhLog, { force: true });
  const createdRun = runRunner(
    bashExe,
    pythonExe,
    ctx,
    [
      '--lang',
      'py',
      '--labels',
      'mutation,nightly,route:backend',
      '--label',
      'priority:high',
      '--min-survivors',
      '2'
    ],
    {
      ...commonEnv,
      FAKE_MUTMUT_MODE: 'cache-hit-survived'
    }
  );
  assertCase(
    createdRun.status === 0,
    `--min-survivors 2 实跑应退出 0，实际 ${createdRun.status}：${createdRun.combined}`
  );

  const calls = fs
    .readFileSync(fakeGhLog, 'utf8')
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => JSON.parse(line));
  const issueLists = calls.filter((argv) => argv[0] === 'issue' && argv[1] === 'list');
  assertCase(issueLists.length >= 1, '实跑应查询 open issue 去重列表');
  for (const listArgs of issueLists) {
    const limitIdx = listArgs.indexOf('--limit');
    assertCase(
      limitIdx !== -1 && listArgs[limitIdx + 1] === '1000',
      `gh issue list 应传 --limit 1000，实际 ${JSON.stringify(listArgs)}`
    );
  }

  const issueCreates = calls.filter((argv) => argv[0] === 'issue' && argv[1] === 'create');
  assertCase(
    issueCreates.length === 1,
    `--min-survivors 2 命中 1 个文件组时应触发 1 次 issue create，实际 ${issueCreates.length}`
  );
  const createArgs = issueCreates[0];
  const passedLabels = [];
  for (let i = 0; i < createArgs.length; i += 1) {
    if (createArgs[i] === '--label' && createArgs[i + 1]) {
      passedLabels.push(createArgs[i + 1]);
    }
  }
  for (const expectedLabel of ['mutation', 'nightly', 'route:backend', 'priority:high']) {
    assertCase(
      passedLabels.includes(expectedLabel),
      `issue create 应携带标签 ${expectedLabel}，实际 ${JSON.stringify(passedLabels)}`
    );
  }
}

function casePyExportFailurePreservesStatusAndStopsBaseline(base, bashExe, pythonExe) {
  const ctx = createSandbox(base, 'export-failure-stops-baseline');
  const first = runRunner(bashExe, pythonExe, ctx, ['--lang', 'py', '--dry-run'], {
    FAKE_MUTMUT_MODE: 'fresh-survived'
  });
  assertCase(first.status === 0, `前置运行应成功：${first.combined}`);
  const run = runRunner(bashExe, pythonExe, ctx, ['--lang', 'py', '--dry-run'], {
    FAKE_MUTMUT_MODE: 'cache-hit-survived',
    FAKE_MUTMUT_RESULT_FAIL_STATUS: 'survived',
    FAKE_MUTMUT_RESULT_FAIL_RC: '7'
  });
  assertCase(run.status === 7, `result-ids 原始失败码 7 不得被吞，实际 ${run.status}：${run.combined}`);
  assertCase(!run.stdout.includes('==> 检查 baseline') && !run.stdout.includes('==> 初始化 baseline'),
    `导出失败后 baseline 不得启动，实际：${run.stdout}`);
  assertCase(!fs.existsSync(path.join(ctx.sandbox, 'mutmut-results-export.json')),
    '导出失败不得留下可被后续消费的旧 JSON');
}

function casePyMinimumVersionAndLock(base, bashExe, pythonExe) {
  const oldCtx = createSandbox(base, 'minimum-version');
  const old = runRunner(bashExe, pythonExe, oldCtx, ['--lang', 'py', '--dry-run'], {
    FAKE_MUTMUT_VERSION: '2.0.0',
    FAKE_MUTMUT_MODE: 'fresh-survived'
  });
  assertCase(old.status === 1 && old.combined.includes('>=2.5.1,<3'),
    `旧 mutmut 应在运行前拒绝，实际 ${old.status}：${old.combined}`);
  assertCase(!fs.existsSync(path.join(oldCtx.sandbox, '.mutmut-cache')), '旧版本不得启动变异运行');

  const lockCtx = createSandbox(base, 'project-lock');
  fs.mkdirSync(path.join(lockCtx.sandbox, '.mutation-nightly.lock'));
  fs.writeFileSync(path.join(lockCtx.sandbox, '.mutation-nightly.lock', 'pid'), '12345\n');
  const locked = runRunner(bashExe, pythonExe, lockCtx, ['--lang', 'py', '--dry-run']);
  assertCase(locked.status === 1 && locked.combined.includes('已有另一轮夜跑'),
    `已有项目锁时第二实例应失败，实际 ${locked.status}：${locked.combined}`);
  assertCase(!fs.existsSync(path.join(lockCtx.sandbox, '.mutmut-cache')), '锁冲突不得触碰共享缓存');
  assertCase(fs.existsSync(path.join(lockCtx.sandbox, '.mutation-nightly.lock', 'pid')),
    '锁冲突不得删除其他实例的锁');
}

function casePyChangedScopeInvalidatesCache(base, bashExe, pythonExe) {
  const ctx = createSandbox(base, 'changed-cache-scope');
  const first = runRunner(bashExe, pythonExe, ctx, ['--lang', 'py', '--dry-run'], {
    FAKE_MUTMUT_MODE: 'fresh-survived'
  });
  assertCase(first.status === 0, `前置运行应成功：${first.combined}`);
  fs.mkdirSync(path.join(ctx.sandbox, 'src', 'narrow'), { recursive: true });
  fs.writeFileSync(path.join(ctx.sandbox, 'src', 'narrow', 'other.py'), 'x = 1\n');
  fs.writeFileSync(
    path.join(ctx.sandbox, 'setup.cfg'),
    '[mutmut]\npaths_to_mutate = src/narrow/\ntests_dir = tests/\n',
    'utf8'
  );
  const run = runRunner(bashExe, pythonExe, ctx, ['--lang', 'py', '--dry-run'], {
    FAKE_MUTMUT_MODE: 'cache-hit-survived'
  });
  assertCase(run.status !== 0, '假工具不重建新范围缓存时不得导出旧结果');
  assertCase(run.combined.includes('缓存范围已变化') && run.combined.includes('src/calc.py'),
    `应先识别并删除范围外旧缓存，实际：${run.combined}`);
  assertCase(!fs.existsSync(path.join(ctx.sandbox, 'mutmut-results-export.json')),
    '范围失效后的旧结果不得进入 baseline');
}

function casePyLeadingZeroThresholdUsesConsumerValidation(base, bashExe, pythonExe) {
  const ctx = createSandbox(base, 'leading-zero-threshold');
  const run = runRunner(bashExe, pythonExe, ctx, ['--lang', 'py', '--min-survivors', '02', '--dry-run'], {
    FAKE_MUTMUT_MODE: 'fresh-survived'
  });
  assertCase(run.status === 0, `与 issue 消费者一致的 02 阈值应接受，实际 ${run.status}：${run.combined}`);
  assertCase(fs.existsSync(path.join(ctx.sandbox, '.mutation-queue', 'src', 'calc.py.json')),
    '02 应按消费者的数值 2 处理并生成队列');
}

function caseMutmutNightlyRunTestsExitCodeNormalization(base, _bashExe, pythonExe) {
  const dir = path.join(base, 'run-tests-exit-normalization');
  const fakePytestDir = path.join(dir, 'fake-pytest-pkg', 'pytest');
  const brokenPytestDir = path.join(dir, 'broken-pytest-pkg', 'pytest');
  fs.mkdirSync(fakePytestDir, { recursive: true });
  fs.mkdirSync(brokenPytestDir, { recursive: true });
  const stateLog = path.join(dir, 'pytest-state.json');

  // 进程内 fake pytest：验证 run-tests 直接调用 pytest.main() 且不派生子进程
  fs.writeFileSync(
    path.join(fakePytestDir, '__init__.py'),
    [
      'import json, os, sys, time',
      'def main(args=None):',
      '    log_path = os.environ.get("FAKE_PYTEST_STATE_LOG")',
      '    if log_path:',
      '        with open(log_path, "w", encoding="utf-8") as handle:',
      '            json.dump({"pid": os.getpid(), "ppid": os.getppid(), "args": list(args or []), "argv": list(sys.argv), "path0": sys.path[0] if sys.path else None}, handle)',
      '    mode = os.environ.get("FAKE_PYTEST_MODE", "return")',
      '    if mode == "hang":',
      '        sys.stdout.write("READY\\n")',
      '        sys.stdout.flush()',
      '        time.sleep(60)',
      '        return 0',
      '    if mode == "sysexit":',
      '        raw = os.environ.get("FAKE_PYTEST_SYSEXIT", "4")',
      '        raise SystemExit(None if raw == "none" else int(raw))',
      '    if mode == "raise":',
      '        raise RuntimeError("synthetic plugin crash")',
      '    return int(os.environ.get("FAKE_PYTEST_RC", "0"))'
    ].join('\n') + '\n',
    'utf8'
  );
  fs.writeFileSync(
    path.join(brokenPytestDir, '__init__.py'),
    'raise ImportError("synthetic missing pytest")\n',
    'utf8'
  );

  const nightlyScript = path.join(MUTATION_SCRIPTS_DIR, 'mutmut_nightly.py');
  const pythonPathBase = path.dirname(fakePytestDir);
  const runSub = (subArgs, extraEnv = {}) => {
    const env = { ...process.env, ...extraEnv };
    return spawnSync(pythonExe, [nightlyScript, ...subArgs], {
      cwd: dir,
      env,
      encoding: 'utf8',
      windowsHide: true,
      timeout: RUNNER_TIMEOUT_MS
    });
  };

  // --help 正常退出 0，列出 run-tests 且不再暴露冗余 --exec
  const helpRes = runSub(['--help']);
  assertCase(helpRes.status === 0 && helpRes.stdout.includes('run-tests'),
    `mutmut_nightly.py --help 应退出 0 并列出 run-tests，实际 ${helpRes.status}: ${helpRes.stdout}${helpRes.stderr}`);
  assertCase(!helpRes.stdout.includes('--exec'),
    `mutmut_nightly.py --help 不应残留冗余 --exec 选项，实际：${helpRes.stdout}`);

  // 进程内 fake pytest 返回 0/1/2/3/4/5：仅 0 保持 0，其余全部归一为 1，且 PID 一致（零子进程）
  for (const [rc, expected] of [['0', 0], ['1', 1], ['2', 1], ['3', 1], ['4', 1], ['5', 1]]) {
    const res = runSub(
      ['run-tests', '--', '-x', '--assert=plain', '--continue-on-collection-errors'],
      {
        PYTHONPATH: pythonPathBase,
        FAKE_PYTEST_RC: rc,
        FAKE_PYTEST_STATE_LOG: stateLog
      }
    );
    assertCase(
      res.status === expected,
      `run-tests 遇到 pytest 退出码 ${rc} 应归一为 ${expected}，实际 ${res.status}（stderr=${res.stderr}）`
    );
    const state = JSON.parse(fs.readFileSync(stateLog, 'utf8'));
    const sameProcess = process.platform === 'win32'
      ? (state.pid === res.pid || state.ppid === res.pid)
      : state.pid === res.pid;
    assertCase(
      sameProcess,
      `pytest.main 应在 mutmut_nightly.py 同进程内执行（spawn pid=${res.pid}, pytest pid=${state.pid}, ppid=${state.ppid}）`
    );
    if (rc === '4') {
      assertCase(
        res.stderr.includes('exited 4') && res.stderr.includes('normalized to 1'),
        `退出码 4 归一时应在 stderr 说明来源退出码，实际：${res.stderr}`
      );
      assertCase(
        JSON.stringify(state.args) === JSON.stringify(['-x', '--assert=plain', '--continue-on-collection-errors']),
        `run-tests 应原样透传 pytest 参数，实际：${JSON.stringify(state.args)}`
      );
      assertCase(
        state.path0 === '',
        `run-tests 应将 sys.path[0] 对齐为 cwd（""），实际：${JSON.stringify(state.path0)}`
      );
    }
  }

  // 严格同进程断言（绕开 Windows venvlauncher.exe 重定向器）：wrapper 自身 os.getpid() 必须等于 pytest.main 的 os.getpid()
  // 使用 -B 禁止在 skills/lazypack-setup/assets/ 下生成 __pycache__ 污染包清单检查
  const strictPidRes = spawnSync(
    pythonExe,
    [
      '-B',
      '-c',
      'import importlib.util, os, sys; spec = importlib.util.spec_from_file_location("mn", sys.argv[1]); mod = importlib.util.module_from_spec(spec); spec.loader.exec_module(mod); print(os.getpid()); sys.exit(mod.main(["run-tests", "--", "-q"]))',
      nightlyScript
    ],
    {
      cwd: dir,
      env: { ...process.env, PYTHONPATH: pythonPathBase, FAKE_PYTEST_RC: '4', FAKE_PYTEST_STATE_LOG: stateLog },
      encoding: 'utf8',
      windowsHide: true,
      timeout: RUNNER_TIMEOUT_MS
    }
  );
  const strictState = JSON.parse(fs.readFileSync(stateLog, 'utf8'));
  const strictWrapperPid = Number(strictPidRes.stdout.trim().split(/\r?\n/)[0]);
  assertCase(
    strictPidRes.status === 1 && strictState.pid === strictWrapperPid,
    `run-tests 必须在同一 Python 进程内调用 pytest.main（wrapper=${strictWrapperPid}, pytest=${strictState.pid}, rc=${strictPidRes.status}）`
  );

  // SystemExit / 未捕获异常 / 导入 pytest 失败均正确归一
  for (const [val, expected] of [['4', 1], ['0', 0], ['none', 0]]) {
    const res = runSub(['run-tests'], {
      PYTHONPATH: pythonPathBase,
      FAKE_PYTEST_MODE: 'sysexit',
      FAKE_PYTEST_SYSEXIT: val
    });
    assertCase(res.status === expected, `SystemExit(${val}) 应归一为 ${expected}，实际 ${res.status}`);
  }
  const crashRes = runSub(['run-tests'], {
    PYTHONPATH: pythonPathBase,
    FAKE_PYTEST_MODE: 'raise'
  });
  assertCase(crashRes.status === 1 && crashRes.stderr.includes('synthetic plugin crash'),
    `pytest.main 未捕获异常应退出 1 并输出诊断，实际 ${crashRes.status}: ${crashRes.stderr}`);

  const missingRes = runSub(['run-tests'], {
    PYTHONPATH: path.dirname(brokenPytestDir)
  });
  assertCase(missingRes.status === 1 && missingRes.stderr.includes('无法导入 pytest'),
    `缺少 pytest 时应退出 1 并输出清晰 stderr，实际 ${missingRes.status}: ${missingRes.stderr}`);

  // 强杀直接 PID（模拟 mutmut 2.5.1 超时 kill()）：POSIX 下经 openpty 验证无孙进程持住 PTY/管道
  const killCheck = spawnSync(
    pythonExe,
    [
      '-c',
      [
        'import os, subprocess, sys, time',
        'env = os.environ.copy()',
        'env["PYTHONPATH"] = sys.argv[2]',
        'env["FAKE_PYTEST_MODE"] = "hang"',
        'cmd = [sys.executable, sys.argv[1], "run-tests"]',
        'if os.name == "nt":',
        '    p = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, env=env)',
        '    line = p.stdout.readline()',
        '    assert b"READY" in line, line',
        '    t0 = time.monotonic()',
        '    p.kill()',
        '    rest = p.stdout.read()',
        '    p.wait(timeout=5)',
        '    assert time.monotonic() - t0 < 5, "stdout did not close promptly"',
        'else:',
        '    master, slave = os.openpty()',
        '    p = subprocess.Popen(cmd, stdout=slave, stderr=slave, env=env)',
        '    os.close(slave)',
        '    buf = b""',
        '    while b"READY" not in buf:',
        '        buf += os.read(master, 64)',
        '    t0 = time.monotonic()',
        '    p.kill()',
        '    try:',
        '        while os.read(master, 64):',
        '            pass',
        '    except OSError:',
        '        pass',
        '    os.close(master)',
        '    p.wait(timeout=5)',
        '    assert time.monotonic() - t0 < 5, "PTY did not close promptly"'
      ].join('\n'),
      nightlyScript,
      pythonPathBase
    ],
    { cwd: dir, encoding: 'utf8', windowsHide: true, timeout: 15_000 }
  );
  assertCase(
    killCheck.status === 0,
    `强杀 run-tests PID 后应立即关闭 PTY/stdout 且无孙进程残留，实际 ${killCheck.status}: ${killCheck.stderr}`
  );

  // 若当前 Python 解释器安装了真实 pytest，验证真实 exit 0 / exit 1 / exit 4（conftest 崩溃）及同 PID
  const hasRealPytest = spawnSync(pythonExe, ['-m', 'pytest', '--version'], {
    cwd: dir,
    encoding: 'utf8',
    windowsHide: true,
    timeout: 15_000
  });
  if (hasRealPytest.status === 0) {
    const passDir = path.join(dir, 'real-pass');
    fs.mkdirSync(passDir, { recursive: true });
    const realPidFile = path.join(passDir, 'real.pid');
    fs.writeFileSync(
      path.join(passDir, 'test_pass.py'),
      `import json, os\ndef test_ok():\n    with open(${JSON.stringify(realPidFile)}, 'w', encoding='utf-8') as f:\n        json.dump({"pid": os.getpid(), "ppid": os.getppid()}, f)\n    assert True\n`,
      'utf8'
    );
    const realPass = spawnSync(pythonExe, [nightlyScript, 'run-tests', '--', '-q'], {
      cwd: passDir, encoding: 'utf8', windowsHide: true, timeout: 30_000
    });
    assertCase(realPass.status === 0, `真实 pytest 全通过应返回 0，实际 ${realPass.status}: ${realPass.stderr}`);
    const realInfo = JSON.parse(fs.readFileSync(realPidFile, 'utf8'));
    const realSameProcess = process.platform === 'win32'
      ? (realInfo.pid === realPass.pid || realInfo.ppid === realPass.pid)
      : realInfo.pid === realPass.pid;
    assertCase(
      realSameProcess,
      `真实 pytest 应在同进程内执行（spawn pid=${realPass.pid}, pytest pid=${realInfo.pid}, ppid=${realInfo.ppid}）`
    );

    const failDir = path.join(dir, 'real-fail');
    fs.mkdirSync(failDir, { recursive: true });
    fs.writeFileSync(path.join(failDir, 'test_fail.py'), 'def test_bad():\n    assert 1 == 2\n', 'utf8');
    const realFail = spawnSync(pythonExe, [nightlyScript, 'run-tests', '--', '-q'], {
      cwd: failDir, encoding: 'utf8', windowsHide: true, timeout: 30_000
    });
    assertCase(realFail.status === 1, `真实 pytest 用例失败应返回 1，实际 ${realFail.status}`);

    const crashDir = path.join(dir, 'real-conftest-crash');
    fs.mkdirSync(crashDir, { recursive: true });
    fs.writeFileSync(path.join(crashDir, 'conftest.py'), 'import nonexistent_synthetic_dep_148\n', 'utf8');
    fs.writeFileSync(path.join(crashDir, 'test_dummy.py'), 'def test_ok():\n    assert True\n', 'utf8');

    const rawPytest = spawnSync(
      pythonExe,
      ['-m', 'pytest', '-x', '--assert=plain', '--continue-on-collection-errors'],
      { cwd: crashDir, encoding: 'utf8', windowsHide: true, timeout: 30_000 }
    );
    assertCase(
      rawPytest.status === 4,
      `基线验证：conftest.py 导入期崩溃时原始 pytest 应返回退出码 4，实际 ${rawPytest.status}`
    );

    const wrapped = spawnSync(
      pythonExe,
      [nightlyScript, 'run-tests', '--', '-x', '--assert=plain', '--continue-on-collection-errors'],
      { cwd: crashDir, encoding: 'utf8', windowsHide: true, timeout: 30_000 }
    );
    assertCase(
      wrapped.status === 1,
      `经 mutmut_nightly.py run-tests 包装后，conftest.py 导入崩溃应归一为 1，实际 ${wrapped.status}`
    );
  }
}

function main() {
  const runnerBytes = fs.readFileSync(RUNNER_SRC);
  assertCase(!runnerBytes.includes(13), 'nightly-mutation-runner.sh 必须保持 LF，不得包含 CR 字节');

  const bashExe = resolveGitBash();
  const pythonExe = resolvePythonExecutable();
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'test-nightly-runner-'));

  let failed = 0;
  let sharedCtx = null;

  const cases = [
    [
      'casePyFreshRunCleansStaleExportAndInitializesBaseline',
      () => {
        sharedCtx = casePyFreshRunCleansStaleExportAndInitializesBaseline(base, bashExe, pythonExe);
      }
    ],
    [
      'casePyFullCacheHitRerunSucceeds',
      () => {
        assertCase(sharedCtx !== null, '依赖 casePyFreshRunCleansStaleExportAndInitializesBaseline');
        casePyFullCacheHitRerunSucceeds(sharedCtx, bashExe, pythonExe);
      }
    ],
    [
      'casePyClickExit2WithExistingCacheFailsAndLeavesNoStaleExport',
      () => casePyClickExit2WithExistingCacheFailsAndLeavesNoStaleExport(base, bashExe, pythonExe)
    ],
    [
      'casePyCorruptCacheFails',
      () => casePyCorruptCacheFails(base, bashExe, pythonExe)
    ],
    [
      'casePyTimeFlagsAndEnvForwarding',
      () => casePyTimeFlagsAndEnvForwarding(base, bashExe, pythonExe)
    ],
    [
      'casePyLabelsAndMinSurvivorsForwarding',
      () => casePyLabelsAndMinSurvivorsForwarding(base, bashExe, pythonExe)
    ],
    [
      'casePyExportFailurePreservesStatusAndStopsBaseline',
      () => casePyExportFailurePreservesStatusAndStopsBaseline(base, bashExe, pythonExe)
    ],
    [
      'casePyMinimumVersionAndLock',
      () => casePyMinimumVersionAndLock(base, bashExe, pythonExe)
    ],
    [
      'casePyChangedScopeInvalidatesCache',
      () => casePyChangedScopeInvalidatesCache(base, bashExe, pythonExe)
    ],
    [
      'casePyLeadingZeroThresholdUsesConsumerValidation',
      () => casePyLeadingZeroThresholdUsesConsumerValidation(base, bashExe, pythonExe)
    ],
    [
      'caseMutmutNightlyRunTestsExitCodeNormalization',
      () => caseMutmutNightlyRunTestsExitCodeNormalization(base, bashExe, pythonExe)
    ]
  ];

  try {
    for (const [name, fn] of cases) {
      try {
        fn();
        process.stdout.write(`PASS ${name}\n`);
      } catch (err) {
        failed += 1;
        process.stderr.write(`FAIL ${name}: ${err.message}\n`);
      }
    }
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }

  process.stdout.write(
    `test_nightly_runner: ${cases.length - failed}/${cases.length} passed (${checkCount} checks)\n`
  );
  process.exit(failed === 0 ? 0 : 1);
}

main();
