/**
 * scripts/test_create_issues.mjs
 *
 * create-mutation-issues.mjs 断言驱动回归（仿 test_parse_stryker.mjs 模式）。
 * 在系统临时目录生成统一变异体报告与豁免文件夹具，以子进程方式调用
 * create-mutation-issues.mjs，校验队列文件、body 预览、manifest、stdout
 * 摘要与退出码。实跑路径（默认无模式旗标即实跑，fix-issue-creator-defaults；
 * --create-issues 保留为兼容 no-op）通过 MUTATION_ISSUES_GH 指向临时目录
 * 里的假 gh 脚本离线验证（不发任何 GitHub 请求），覆盖标签确保、去重跳过、
 * issue 创建与 gh 失败路径。不修改本仓库，不创建真实 issue。
 * 用法: node scripts/test_create_issues.mjs
 * 全过退出码 0；任一断言失败退出码 1。由 scripts/run_tests.mjs 汇总运行，PR 与 main 上经 .github/workflows/tests.yml 执行。
 */

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const CLI = path.join(__dirname, '..', 'skills', 'lazypack-setup', 'assets', 'mutation', 'scripts', 'create-mutation-issues.mjs');

const REPORT_TS = '2026-10-05T18:30:00Z';

/**
 * 断言条件成立，失败时抛出带场景信息的错误。
 */
function assertCase(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

/**
 * 以子进程运行脚本，返回 status/stdout/stderr。
 * envExtra 合并进当前环境（用于 MUTATION_ISSUES_GH / 假 gh 变量）。
 */
function runCli(args, cwd, envExtra = {}) {
  const result = spawnSync(process.execPath, [CLI, ...args], {
    encoding: 'utf8',
    windowsHide: true,
    cwd,
    env: { ...process.env, ...envExtra }
  });
  return {
    status: result.status,
    stdout: result.stdout || '',
    stderr: result.stderr || ''
  };
}

/**
 * 在临时根目录下建用例子目录。
 */
function makeCaseDir(base, name) {
  const dir = path.join(base, name);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

/**
 * 写文本夹具，返回路径。
 */
function writeText(dir, name, content) {
  const filePath = path.join(dir, name);
  fs.writeFileSync(filePath, content);
  return filePath;
}

/**
 * 写 JSON 夹具，返回路径。
 */
function writeJson(dir, name, data) {
  return writeText(dir, name, `${JSON.stringify(data, null, 2)}\n`);
}

/**
 * 队列文件路径（与工具的 .mutation-queue/{file}.json 命名一致）。
 */
function queuePath(cwd, file) {
  return path.join(cwd, '.mutation-queue', ...file.split('/')) + '.json';
}

function previewPath(cwd, file) {
  return path.join(cwd, '.mutation-queue', ...file.split('/')) + '.body.md';
}

/* ------------------------------------------------------------------ */
/* 夹具：统一变异体报告（docs/formats/unified-mutation-report.md §7.1） */
/* ------------------------------------------------------------------ */

/**
 * 构造统一格式 mutant（八字段全带）。
 */
function mutant(overrides = {}) {
  return {
    id: 'stryker-42',
    file: 'src/domain/pricing.ts',
    line: 8,
    column: 7,
    mutationType: 'ConditionalExpression',
    original: 'subtotalCents >= 100_00 || isMember',
    mutated: 'subtotalCents > 100_00 || isMember',
    status: 'Survived',
    ...overrides
  };
}

/**
 * 三 mutant 报告：pricing.ts 两个 + cart.ts 一个，全部 Survived。
 */
function validReport() {
  return {
    tool: 'stryker',
    timestamp: REPORT_TS,
    mutants: [
      mutant(),
      mutant({
        id: 'stryker-57',
        line: 15,
        column: 5,
        mutationType: 'ArithmeticOperator',
        original: 'fee += 300',
        mutated: 'fee -= 300'
      }),
      mutant({
        id: 'stryker-63',
        file: 'src/services/cart.ts',
        line: 23,
        column: 12,
        mutationType: 'StringLiteral',
        original: '"empty"',
        mutated: '""'
      })
    ]
  };
}

/**
 * 豁免文件：equiv-001 命中 pricing.ts 第 8 行的 ConditionalExpression。
 */
function exemptionsFile(extra = []) {
  return {
    version: '1.0',
    exemptions: [
      {
        id: 'equiv-001',
        file: 'src/domain/pricing.ts',
        line: 8,
        mutationType: 'ConditionalExpression',
        reason: '构建常量 DEBUG 恒为 true（构建脚本注入），左侧析取支配整体，该边界条件变异在任何输入下不改变条件结果。若 DEBUG 改为运行时可变，本条目须重审。',
        exemptedBy: 'alice',
        exemptedAt: '2026-10-12T10:20:00Z',
        reviewRequired: false
      },
      ...extra
    ]
  };
}

/* ------------------------------------------------------------------ */
/* 假 gh：离线仿真 gh CLI（记录调用 + 按环境变量回放响应）              */
/* ------------------------------------------------------------------ */

const FAKE_GH_SOURCE = [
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
  '  const lines = logPath ? fs.readFileSync(logPath, "utf8").trim().split("\\n") : [];',
  "  const creates = lines.filter((l) => l.includes('[\"issue\",\"create\"')).length;",
  '  const failFrom = Number(process.env.FAKE_GH_FAIL_CREATE_FROM || "0");',
  '  if (failFrom > 0 && creates >= failFrom) {',
  '    process.stderr.write("fake gh: simulated issue create failure\\n");',
  '    process.exit(1);',
  '  }',
  "  const n = 100 + creates;",
  "  process.stdout.write(`https://ghe.example/owner/repo/issues/${n}\\n`);",
  '} else {',
  "  process.stderr.write(`fake gh: unsupported command ${argv.join(' ')}\\n`);",
  '  process.exit(1);',
  '}',
  ''
].join('\n');

/**
 * 在用例目录写假 gh 脚本与日志路径，返回对应环境变量。
 * failCreateFrom：1 起算的第 N 次 issue create 起模拟失败（0/缺省不失败）。
 */
function setupFakeGh(dir, { labels = [], existing = [], failCreateFrom = 0 } = {}) {
  const fakeGh = writeText(dir, 'fake-gh.mjs', FAKE_GH_SOURCE);
  const logPath = path.join(dir, 'gh-log.jsonl');
  return {
    MUTATION_ISSUES_GH: `${process.execPath}|${fakeGh}`,
    FAKE_GH_LOG: logPath,
    FAKE_GH_LABELS: JSON.stringify(labels),
    FAKE_GH_EXISTING: JSON.stringify(existing),
    FAKE_GH_FAIL_CREATE_FROM: String(failCreateFrom),
    __logPath: logPath
  };
}

/**
 * 读假 gh 调用日志（每行一个 argv 数组）。
 */
function readGhLog(logPath) {
  const raw = fs.readFileSync(logPath, 'utf8');
  return raw
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line) => JSON.parse(line));
}

/* ------------------------------------------------------------------ */
/* 用例                                                                */
/* ------------------------------------------------------------------ */

/**
 * --help 输出用法、旗标与示例，退出码 0（VAL-ISSUES-018）。
 */
function caseHelp(base) {
  const dir = makeCaseDir(base, 'help');
  const cli = runCli(['--help'], dir);
  assertCase(cli.status === 0, `--help 退出码应为 0，实际 ${cli.status}: ${cli.stderr}`);
  assertCase(/usage/i.test(cli.stdout), `--help 输出应含用法说明，实际：${cli.stdout}`);
  assertCase(cli.stdout.includes('--input'), '--help 应说明 --input');
  assertCase(cli.stdout.includes('--exemptions'), '--help 应说明 --exemptions');
  assertCase(cli.stdout.includes('--dry-run'), '--help 应说明 --dry-run');
  assertCase(cli.stdout.includes('--output'), '--help 应说明 --output');
  assertCase(cli.stdout.includes('--create-issues'), '--help 应说明 --create-issues');
  assertCase(/default/i.test(cli.stdout), '--help 应说明默认模式（实跑），实际：' + cli.stdout.slice(0, 200));
  assertCase(cli.stdout.includes('no-op'), '--help 应说明 --create-issues 兼容为 no-op，实际：' + cli.stdout.slice(0, 400));
  assertCase(/example/i.test(cli.stdout), '--help 应含示例，实际：' + cli.stdout.slice(0, 200));
  assertCase(cli.stdout.includes('Exit codes'), '--help 应说明退出码');
}

/**
 * 缺 --input 时退出码 1，stderr 含用法文本。
 */
function caseNoInputFlag(base) {
  const dir = makeCaseDir(base, 'no-input');
  const cli = runCli([], dir);
  assertCase(cli.status === 1, `缺 --input 退出码应为 1，实际 ${cli.status}: ${cli.stdout}`);
  assertCase(cli.stderr.includes('Usage'), `stderr 应含用法文本，实际：${cli.stderr}`);
  assertCase(cli.stderr.includes('--input'), `stderr 用法应提到 --input，实际：${cli.stderr}`);
  assertCase(cli.stdout === '', `缺 --input 时 stdout 应为空，实际：${cli.stdout}`);
}

/**
 * 未知旗标报错退出码 1。
 */
function caseUnknownOption(base) {
  const dir = makeCaseDir(base, 'unknown-option');
  const cli = runCli(['--input', 'x.json', '--bogus'], dir);
  assertCase(cli.status === 1, `未知旗标退出码应为 1，实际 ${cli.status}`);
  assertCase(cli.stderr.includes('--bogus'), `stderr 应点名未知旗标，实际：${cli.stderr}`);
}

/**
 * 旗标缺值退出码 1。
 */
function caseMissingValue(base) {
  const dir = makeCaseDir(base, 'missing-value');
  const cli = runCli(['--input'], dir);
  assertCase(cli.status === 1, `旗标缺值退出码应为 1，实际 ${cli.status}`);
  assertCase(/missing value/i.test(cli.stderr), `stderr 应提示缺值，实际：${cli.stderr}`);
}

/**
 * 重复旗标退出码 1。
 */
function caseDuplicateOption(base) {
  const dir = makeCaseDir(base, 'duplicate-option');
  const input = writeJson(dir, 'r.json', validReport());
  const cli = runCli(['--input', input, '--input', input], dir);
  assertCase(cli.status === 1, `重复旗标退出码应为 1，实际 ${cli.status}`);
  assertCase(/duplicate/i.test(cli.stderr), `stderr 应提示重复，实际：${cli.stderr}`);
}

/**
 * --input 文件缺失退出码 1。
 */
function caseInputFileMissing(base) {
  const dir = makeCaseDir(base, 'input-missing');
  const cli = runCli(['--input', path.join(dir, 'nope.json')], dir);
  assertCase(cli.status === 1, `输入缺失退出码应为 1，实际 ${cli.status}`);
  assertCase(/not found/i.test(cli.stderr), `stderr 应含 file not found，实际：${cli.stderr}`);
}

/**
 * 畸形 JSON 退出码 1，stderr 含解析错误。
 */
function caseMalformedJson(base) {
  const dir = makeCaseDir(base, 'malformed');
  const input = writeText(dir, 'bad.json', '{ not json');
  const cli = runCli(['--input', input], dir);
  assertCase(cli.status === 1, `畸形 JSON 退出码应为 1，实际 ${cli.status}`);
  assertCase(/parse/i.test(cli.stderr), `stderr 应含解析错误，实际：${cli.stderr}`);
}

/**
 * 统一报告 schema 校验：非法输入逐个拒绝，退出码 1。
 */
function caseReportSchemaRejections(base) {
  const rejections = [
    ['unknown-top-key', { ...validReport(), extra: 1 }, /top-level|unknown/i],
    ['mutants-not-array', { tool: 'stryker', timestamp: REPORT_TS, mutants: {} }, /mutants/i],
    ['bad-tool', { ...validReport(), tool: 'pit' }, /tool/i],
    ['bad-timestamp', { ...validReport(), timestamp: '2026-10-05' }, /timestamp/i],
    [
      'mutant-missing-field',
      {
        tool: 'stryker',
        timestamp: REPORT_TS,
        mutants: [
          {
            id: 'stryker-1',
            file: 'a.ts',
            line: 1,
            column: 1,
            mutationType: 'Block',
            original: 'a',
            mutated: 'b'
            // status 缺失
          }
        ]
      },
      /status/i
    ],
    [
      'mutant-extra-field',
      {
        tool: 'stryker',
        timestamp: REPORT_TS,
        mutants: [{ ...mutant(), extra: true }]
      },
      /extra|field/i
    ],
    [
      'mutant-bad-enum',
      {
        tool: 'stryker',
        timestamp: REPORT_TS,
        mutants: [mutant({ mutationType: 'FooBar' })]
      },
      /mutationType/i
    ],
    [
      'mutant-bad-status',
      {
        tool: 'stryker',
        timestamp: REPORT_TS,
        mutants: [mutant({ status: 'Alive' })]
      },
      /status/i
    ],
    [
      'mutant-id-prefix-mismatch',
      {
        tool: 'stryker',
        timestamp: REPORT_TS,
        mutants: [mutant({ id: 'mutmut-3' })]
      },
      /id/i
    ],
    [
      'mutant-zero-line',
      {
        tool: 'stryker',
        timestamp: REPORT_TS,
        mutants: [mutant({ line: 0 })]
      },
      /line/i
    ],
    [
      'mutant-nonint-column',
      {
        tool: 'stryker',
        timestamp: REPORT_TS,
        mutants: [mutant({ column: 1.5 })]
      },
      /column/i
    ],
    [
      'mutant-original-equals-mutated',
      {
        tool: 'stryker',
        timestamp: REPORT_TS,
        mutants: [mutant({ mutated: 'subtotalCents >= 100_00 || isMember' })]
      },
      /mutated/i
    ],
    [
      'mutant-empty-original',
      {
        tool: 'stryker',
        timestamp: REPORT_TS,
        mutants: [mutant({ original: '' })]
      },
      /original/i
    ],
    [
      'mutant-backslash-path',
      {
        tool: 'stryker',
        timestamp: REPORT_TS,
        mutants: [mutant({ file: 'src\\a.ts' })]
      },
      /file/i
    ],
    ['score-out-of-range', { ...validReport(), score: 120 }, /score/i],
    ['non-object-mutant', { tool: 'stryker', timestamp: REPORT_TS, mutants: ['x'] }, /mutants\[0\]/i]
  ];
  const dir = makeCaseDir(base, 'schema-rejections');
  rejections.forEach(([name, data, pattern]) => {
    const input = writeJson(dir, `${name}.json`, data);
    const cli = runCli(['--input', input], dir);
    assertCase(cli.status === 1, `${name} 退出码应为 1，实际 ${cli.status}: ${cli.stdout}`);
    assertCase(
      pattern.test(cli.stderr),
      `${name} stderr 应匹配 ${pattern}，实际：${cli.stderr}`
    );
  });
}

/**
 * 有效报告 dry-run：按 file 分组写队列文件与 body 预览，exit 0
 * （VAL-ISSUES-001 / 003 / 015）。
 */
function caseValidDryRun(base) {
  const dir = makeCaseDir(base, 'valid-dry-run');
  const input = writeJson(dir, 'report.json', validReport());
  const cli = runCli(['--input', input, '--dry-run'], dir);
  assertCase(cli.status === 0, `dry-run 退出码应为 0，实际 ${cli.status}: ${cli.stderr}`);
  const pricingQueue = JSON.parse(fs.readFileSync(queuePath(dir, 'src/domain/pricing.ts'), 'utf8'));
  const cartQueue = JSON.parse(fs.readFileSync(queuePath(dir, 'src/services/cart.ts'), 'utf8'));
  assertCase(pricingQueue.version === '1.0', '队列文件 version 应为 1.0');
  assertCase(pricingQueue.file === 'src/domain/pricing.ts', '队列文件 file 应为分组键');
  assertCase(pricingQueue.tool === 'stryker', '队列文件 tool 应复制报告顶层 tool');
  assertCase(pricingQueue.timestamp === REPORT_TS, '队列文件 timestamp 应复制报告顶层 timestamp');
  assertCase(!('issueNumber' in pricingQueue), 'dry-run 队列文件不应含 issueNumber');
  assertCase(pricingQueue.mutants.length === 2, 'pricing 组应有 2 个 mutant');
  assertCase(cartQueue.mutants.length === 1, 'cart 组应有 1 个 mutant');
  const expected = validReport().mutants[0];
  assertCase(
    JSON.stringify(pricingQueue.mutants[0]) === JSON.stringify(expected),
    '队列文件 mutant 应逐字段原样复制统一报告'
  );
  assertCase(
    Object.keys(pricingQueue.mutants[0]).length === 8,
    '队列文件 mutant 应恰八字段'
  );
  assertCase(
    fs.existsSync(previewPath(dir, 'src/domain/pricing.ts')),
    'dry-run 应写 body 预览文件'
  );
}

/**
 * stdout 摘要包含四个计数（VAL-ISSUES-010）。
 */
function caseSummaryCounts(base) {
  const dir = makeCaseDir(base, 'summary');
  const input = writeJson(dir, 'report.json', validReport());
  const cli = runCli(['--input', input, '--dry-run'], dir);
  assertCase(cli.status === 0, `退出码应为 0，实际 ${cli.status}: ${cli.stderr}`);
  assertCase(cli.stdout.includes('total mutants: 3'), `stdout 应含 total mutants，实际：${cli.stdout}`);
  assertCase(cli.stdout.includes('exempted: 0'), `stdout 应含 exempted，实际：${cli.stdout}`);
  assertCase(cli.stdout.includes('issues created: 0'), `stdout 应含 issues created，实际：${cli.stdout}`);
  assertCase(cli.stdout.includes('issues skipped: 0'), `stdout 应含 issues skipped，实际：${cli.stdout}`);
}

/**
 * 豁免过滤：命中的变异体从队列与预览中消失（VAL-ISSUES-002 / 011）。
 */
function caseExemptionFiltering(base) {
  const dir = makeCaseDir(base, 'exemption-filter');
  const input = writeJson(dir, 'report.json', validReport());
  const exemptions = writeJson(dir, '.equivalent-mutants.json', exemptionsFile());
  const cli = runCli(['--input', input, '--exemptions', exemptions, '--dry-run'], dir);
  assertCase(cli.status === 0, `退出码应为 0，实际 ${cli.status}: ${cli.stderr}`);
  assertCase(cli.stdout.includes('exempted: 1'), `stdout 应含 exempted: 1，实际：${cli.stdout}`);
  const pricingQueue = JSON.parse(fs.readFileSync(queuePath(dir, 'src/domain/pricing.ts'), 'utf8'));
  assertCase(pricingQueue.mutants.length === 1, '豁免后 pricing 组应剩 1 个 mutant');
  assertCase(pricingQueue.mutants[0].id === 'stryker-57', '被豁免的 stryker-42 应消失');
  const preview = fs.readFileSync(previewPath(dir, 'src/domain/pricing.ts'), 'utf8');
  assertCase(!preview.includes('stryker-42'), '被豁免的 mutant 不应出现在 body 预览');
  assertCase(preview.includes('stryker-57'), '未豁免的 mutant 应保留在 body 预览');
  // 无 --exemptions 时不做过滤
  const dir2 = makeCaseDir(base, 'exemption-absent');
  const input2 = writeJson(dir2, 'report.json', validReport());
  const cli2 = runCli(['--input', input2, '--dry-run'], dir2);
  assertCase(cli2.status === 0, `无豁免退出码应为 0，实际 ${cli2.status}: ${cli2.stderr}`);
  assertCase(cli2.stdout.includes('exempted: 0'), '无豁免时 exempted 应为 0');
  // 空豁免数组合法
  const dir3 = makeCaseDir(base, 'exemption-empty');
  const input3 = writeJson(dir3, 'report.json', validReport());
  const exemptions3 = writeJson(dir3, 'ex.json', { version: '1.0', exemptions: [] });
  const cli3 = runCli(['--input', input3, '--exemptions', exemptions3, '--dry-run'], dir3);
  assertCase(cli3.status === 0, `空豁免数组退出码应为 0，实际 ${cli3.status}: ${cli3.stderr}`);
  assertCase(cli3.stdout.includes('exempted: 0'), '空豁免数组时 exempted 应为 0');
}

/**
 * --exemptions 文件缺失退出码 1（VAL-ISSUES-012）。
 */
function caseExemptionsFileMissing(base) {
  const dir = makeCaseDir(base, 'exemptions-missing');
  const input = writeJson(dir, 'report.json', validReport());
  const cli = runCli(['--input', input, '--exemptions', path.join(dir, 'nope.json')], dir);
  assertCase(cli.status === 1, `豁免文件缺失退出码应为 1，实际 ${cli.status}`);
  assertCase(/not found/i.test(cli.stderr), `stderr 应含 file not found，实际：${cli.stderr}`);
}

/**
 * 豁免文件畸形 JSON 退出码 1。
 */
function caseExemptionsMalformed(base) {
  const dir = makeCaseDir(base, 'exemptions-malformed');
  const input = writeJson(dir, 'report.json', validReport());
  const exemptions = writeText(dir, 'ex.json', 'nope {');
  const cli = runCli(['--input', input, '--exemptions', exemptions], dir);
  assertCase(cli.status === 1, `豁免畸形 JSON 退出码应为 1，实际 ${cli.status}`);
  assertCase(/parse/i.test(cli.stderr), `stderr 应含解析错误，实际：${cli.stderr}`);
}

/**
 * 豁免文件 schema 校验：非法输入逐个拒绝（VAL-ISSUES-013）。
 */
function caseExemptionsSchemaRejections(base) {
  const good = exemptionsFile().exemptions[0];
  const rejections = [
    ['unknown-version', { version: '2.0', exemptions: [] }, /version/i],
    ['missing-version', { exemptions: [] }, /version/i],
    ['top-level-array', [], /version|exemptions/i],
    ['unknown-top-key', { version: '1.0', exemptions: [], extra: 1 }, /top-level|unknown/i],
    ['entry-missing-field', { version: '1.0', exemptions: [{ ...good, reason: undefined }] }, /reason/i],
    ['entry-extra-field', { version: '1.0', exemptions: [{ ...good, extra: 1 }] }, /extra|field/i],
    ['entry-bad-id', { version: '1.0', exemptions: [{ ...good, id: 'exempt-1' }] }, /id/i],
    ['entry-bad-enum', { version: '1.0', exemptions: [{ ...good, mutationType: 'Foo' }] }, /mutationType/i],
    ['entry-bad-exemptedAt', { version: '1.0', exemptions: [{ ...good, exemptedAt: '2026-10-12' }] }, /exemptedAt/i],
    ['entry-bad-reviewRequired', { version: '1.0', exemptions: [{ ...good, reviewRequired: 'no' }] }, /reviewRequired/i],
    ['entry-empty-reason', { version: '1.0', exemptions: [{ ...good, reason: '' }] }, /reason/i],
    ['entry-zero-line', { version: '1.0', exemptions: [{ ...good, line: 0 }] }, /line/i],
    [
      'duplicate-id',
      { version: '1.0', exemptions: [good, { ...good }] },
      /duplicate|id/i
    ]
  ];
  const dir = makeCaseDir(base, 'exemptions-schema');
  const input = writeJson(dir, 'report.json', validReport());
  rejections.forEach(([name, data, pattern]) => {
    const exemptions = writeJson(dir, `${name}.json`, data);
    const cli = runCli(['--input', input, '--exemptions', exemptions], dir);
    assertCase(cli.status === 1, `${name} 退出码应为 1，实际 ${cli.status}: ${cli.stdout}`);
    assertCase(
      pattern.test(cli.stderr),
      `${name} stderr 应匹配 ${pattern}，实际：${cli.stderr}`
    );
  });
}

/**
 * 失配豁免条目不报错，在摘要与 manifest 里留痕。
 */
function caseStaleExemptionNote(base) {
  const dir = makeCaseDir(base, 'stale-exemption');
  const input = writeJson(dir, 'report.json', validReport());
  const exemptions = writeJson(dir, 'ex.json', {
    version: '1.0',
    exemptions: [
      {
        id: 'equiv-009',
        file: 'src/gone/tree.ts',
        line: 12,
        mutationType: 'OptionalChaining',
        reason: '陈旧条目：目标代码已删除，仅用于验证失配提示。',
        exemptedBy: 'bob',
        exemptedAt: '2026-10-01T09:00:00Z',
        reviewRequired: false
      }
    ]
  });
  const output = path.join(dir, 'manifest.json');
  const cli = runCli(['--input', input, '--exemptions', exemptions, '--dry-run', '--output', output], dir);
  assertCase(cli.status === 0, `失配条目退出码应为 0，实际 ${cli.status}: ${cli.stderr}`);
  assertCase(cli.stdout.includes('exempted: 0'), '失配时 exempted 应为 0');
  assertCase(cli.stdout.includes('equiv-009'), `stdout 应提示陈旧条目 id，实际：${cli.stdout}`);
  const manifest = JSON.parse(fs.readFileSync(output, 'utf8'));
  assertCase(
    JSON.stringify(manifest.staleExemptionIds) === JSON.stringify(['equiv-009']),
    'manifest 应记录陈旧条目 id'
  );
}

/**
 * 空报告合法：exit 0，不建 .mutation-queue、不写任何文件。
 */
function caseEmptyReport(base) {
  const dir = makeCaseDir(base, 'empty-report');
  const input = writeJson(dir, 'report.json', { tool: 'mutmut', timestamp: REPORT_TS, mutants: [] });
  const cli = runCli(['--input', input, '--dry-run'], dir);
  assertCase(cli.status === 0, `空报告退出码应为 0，实际 ${cli.status}: ${cli.stderr}`);
  assertCase(!fs.existsSync(path.join(dir, '.mutation-queue')), '空报告不应创建 .mutation-queue');
  assertCase(cli.stdout.includes('total mutants: 0'), '摘要应报 total mutants: 0');
}

/**
 * 全部被豁免：exit 0，不写队列文件。
 */
function caseAllExempted(base) {
  const dir = makeCaseDir(base, 'all-exempted');
  const report = validReport();
  const input = writeJson(dir, 'report.json', report);
  const exemptions = writeJson(dir, 'ex.json', {
    version: '1.0',
    exemptions: report.mutants.map((m, i) => ({
      id: `equiv-00${i + 1}`,
      file: m.file,
      line: m.line,
      mutationType: m.mutationType,
      reason: '演示：全部等价。',
      exemptedBy: 'alice',
      exemptedAt: '2026-10-12T10:20:00Z',
      reviewRequired: false
    }))
  });
  const cli = runCli(['--input', input, '--exemptions', exemptions, '--dry-run'], dir);
  assertCase(cli.status === 0, `全部豁免退出码应为 0，实际 ${cli.status}: ${cli.stderr}`);
  assertCase(cli.stdout.includes('exempted: 3'), '摘要应报 exempted: 3');
  assertCase(!fs.existsSync(path.join(dir, '.mutation-queue')), '全部豁免不应写队列文件');
}

/**
 * 非 Survived 变异体按契约过滤并计数。
 */
function caseNonSurvivedDropped(base) {
  const dir = makeCaseDir(base, 'non-survived');
  const input = writeJson(dir, 'report.json', {
    tool: 'mutmut',
    timestamp: REPORT_TS,
    mutants: [
      mutant({ id: 'mutmut-1', file: 'src/a.py', mutationType: 'ComparisonOperator', original: '<=', mutated: '<' }),
      mutant({
        id: 'mutmut-2',
        file: 'src/a.py',
        line: 9,
        column: 5,
        mutationType: 'EqualityOperator',
        original: '==',
        mutated: '!=',
        status: 'Killed'
      }),
      mutant({
        id: 'mutmut-3',
        file: 'src/a.py',
        line: 11,
        column: 5,
        mutationType: 'LogicalOperator',
        original: 'and',
        mutated: 'or',
        status: 'Suspicious'
      })
    ]
  });
  const cli = runCli(['--input', input, '--dry-run'], dir);
  assertCase(cli.status === 0, `退出码应为 0，实际 ${cli.status}: ${cli.stderr}`);
  assertCase(cli.stdout.includes('total mutants: 3'), 'total 应为报告原始计数 3');
  assertCase(cli.stdout.includes('non-survived dropped: 2'), `应提示过滤了 2 个非存活者，实际：${cli.stdout}`);
  const queue = JSON.parse(fs.readFileSync(queuePath(dir, 'src/a.py'), 'utf8'));
  assertCase(queue.mutants.length === 1, '队列文件应只含 Survived mutant');
  assertCase(queue.mutants[0].id === 'mutmut-1', 'Killed/Suspicious 不应进队列');
}

/**
 * --output manifest.json：dry-run 下记录计划，不含 issue 编号/URL
 * （VAL-ISSUES-014 的 dry-run 面）。
 */
function caseManifestDryRun(base) {
  const dir = makeCaseDir(base, 'manifest-dry-run');
  const input = writeJson(dir, 'report.json', validReport());
  const output = path.join(dir, 'manifest.json');
  const cli = runCli(['--input', input, '--dry-run', '--output', output], dir);
  assertCase(cli.status === 0, `退出码应为 0，实际 ${cli.status}: ${cli.stderr}`);
  const raw = fs.readFileSync(output, 'utf8');
  assertCase(!raw.startsWith('\uFEFF'), 'manifest 不应带 BOM');
  assertCase(raw.endsWith('\n') && !raw.includes('\r'), 'manifest 应为 LF 且单尾换行');
  assertCase(raw.includes('\n  "version"'), 'manifest 应为 2 空格缩进');
  const manifest = JSON.parse(raw);
  assertCase(manifest.version === '1.0', 'manifest version 应为 1.0');
  assertCase(manifest.mode === 'dry-run', 'manifest mode 应为 dry-run');
  assertCase(manifest.tool === 'stryker', 'manifest tool 应复制报告');
  assertCase(manifest.timestamp === REPORT_TS, 'manifest timestamp 应复制报告');
  assertCase(
    manifest.summary.totalMutants === 3 &&
      manifest.summary.exempted === 0 &&
      manifest.summary.issuesCreated === 0 &&
      manifest.summary.issuesSkipped === 0,
    'manifest summary 四计数应正确'
  );
  assertCase(Array.isArray(manifest.issues) && manifest.issues.length === 2, 'manifest 应有两个分组条目');
  // 分组按 file 升序：domain < services
  assertCase(manifest.issues[0].file === 'src/domain/pricing.ts', '分组顺序应按 file 升序');
  assertCase(manifest.issues[1].file === 'src/services/cart.ts', '分组顺序应按 file 升序');
  for (const entry of manifest.issues) {
    assertCase(entry.status === 'dry-run', 'dry-run 条目 status 应为 dry-run');
    assertCase(entry.title === `[Mutation] ${entry.file} - ${entry.mutantCount} survivors`, `标题应匹配模板，实际：${entry.title}`);
    assertCase(
      JSON.stringify(entry.labels) === JSON.stringify(['mutation', 'nightly']),
      'labels 应为 mutation + nightly'
    );
    assertCase(entry.queuePath === `.mutation-queue/${entry.file}.json`, 'queuePath 应为 .mutation-queue/{file}.json');
    assertCase(!('issueNumber' in entry), 'dry-run 条目不应含 issueNumber');
    assertCase(!('issueUrl' in entry), 'dry-run 条目不应含 issueUrl');
  }
}

/**
 * body 预览模板：三小节固定、占位符原样代入、与队列文件一致
 * （VAL-ISSUES-008 / 016）。
 */
function casePreviewBodyTemplate(base) {
  const dir = makeCaseDir(base, 'preview-template');
  const input = writeJson(dir, 'report.json', validReport());
  const cli = runCli(['--input', input, '--dry-run'], dir);
  assertCase(cli.status === 0, `退出码应为 0，实际 ${cli.status}: ${cli.stderr}`);
  const body = fs.readFileSync(previewPath(dir, 'src/services/cart.ts'), 'utf8');
  const iSurvivors = body.indexOf('## 存活变异体');
  const iMachine = body.indexOf('## 机读数据');
  const iGuide = body.indexOf('## 补测指引');
  assertCase(iSurvivors >= 0 && iMachine > iSurvivors && iGuide > iMachine, 'body 三小节应存在且顺序固定');
  assertCase(
    body.includes('`src/services/cart.ts` 在 2026-10-05T18:30:00Z 的夜跑中有 1 个存活变异体（工具：stryker）'),
    `intro 行应按模板渲染，实际：${body.slice(0, 300)}`
  );
  assertCase(body.includes('### stryker-63：line 23'), '变异体小节标题应为 {id}：line {line}');
  assertCase(body.includes('- column：12'), 'column 行应原样代入');
  assertCase(body.includes('- mutationType：`StringLiteral`'), 'mutationType 应以反引号包裹');
  assertCase(body.includes('- status：`Survived`'), 'status 应以反引号包裹');
  assertCase(body.includes('```text\n"empty"\n```'), 'original 应逐字节放围栏代码块');
  assertCase(body.includes('```text\n""\n```'), 'mutated 应逐字节放围栏代码块');
  assertCase(
    body.includes('[.mutation-queue/src/services/cart.ts.json](.mutation-queue/src/services/cart.ts.json)'),
    '机读数据链接应为 queuePath 原文'
  );
  assertCase(
    body.includes('补测判定标准：**新增测试在原代码上通过、在变异后代码上失败**'),
    '补测指引固定文案应在场'
  );
  assertCase(body.includes('棘轮式只涨不跌'), '补测指引第 5 条应在场');
  // 与队列文件逐字段一致（VAL-ISSUES-016）
  const queue = JSON.parse(fs.readFileSync(queuePath(dir, 'src/services/cart.ts'), 'utf8'));
  for (const m of queue.mutants) {
    assertCase(body.includes(`### ${m.id}：line ${m.line}`), `body 应含 ${m.id}`);
    assertCase(body.includes(`- column：${m.column}`), `body column 应与队列一致 (${m.id})`);
    assertCase(body.includes(`- mutationType：\`${m.mutationType}\``), `body mutationType 应与队列一致 (${m.id})`);
    assertCase(body.includes('```text\n' + m.original + '\n```'), `body original 应与队列一致 (${m.id})`);
    assertCase(body.includes('```text\n' + m.mutated + '\n```'), `body mutated 应与队列一致 (${m.id})`);
  }
}

/**
 * 片段含连续三个及以上反引号时，围栏自动加长（模板 §3.3）。
 */
function caseFenceEscalation(base) {
  const dir = makeCaseDir(base, 'fence-escalation');
  const input = writeJson(dir, 'report.json', {
    tool: 'stryker',
    timestamp: REPORT_TS,
    mutants: [
      mutant({
        id: 'stryker-77',
        file: 'src/md/docs.ts',
        line: 3,
        column: 1,
        mutationType: 'StringLiteral',
        original: 'const t = ```;',
        mutated: 'const t = ``;'
      })
    ]
  });
  const cli = runCli(['--input', input, '--dry-run'], dir);
  assertCase(cli.status === 0, `退出码应为 0，实际 ${cli.status}: ${cli.stderr}`);
  const body = fs.readFileSync(previewPath(dir, 'src/md/docs.ts'), 'utf8');
  assertCase(body.includes('````text\nconst t = ```;\n````'), `含三反引号片段应升级为四反引号围栏，实际：${body}`);
}

/**
 * 多行片段按真实换行渲染在代码块内。
 */
function caseMultiLineSnippet(base) {
  const dir = makeCaseDir(base, 'multiline');
  const input = writeJson(dir, 'report.json', {
    tool: 'stryker',
    timestamp: REPORT_TS,
    mutants: [
      mutant({
        id: 'stryker-88',
        file: 'src/a.ts',
        mutationType: 'Block',
        original: 'if (a) {\n  b();\n}',
        mutated: 'if (a) {\n  b();\n  c();\n}'
      })
    ]
  });
  const cli = runCli(['--input', input, '--dry-run'], dir);
  assertCase(cli.status === 0, `退出码应为 0，实际 ${cli.status}: ${cli.stderr}`);
  const body = fs.readFileSync(previewPath(dir, 'src/a.ts'), 'utf8');
  assertCase(body.includes('```text\nif (a) {\n  b();\n}\n```'), 'original 多行应逐行渲染');
  assertCase(body.includes('```text\nif (a) {\n  b();\n  c();\n}\n```'), 'mutated 多行应逐行渲染');
}

/**
 * dry-run 全程不调用 gh（VAL-ISSUES-005）：
 * 把 gh 指向不存在的可执行文件，脚本仍应成功。
 */
function caseNoGhInDryRun(base) {
  const dir = makeCaseDir(base, 'no-gh');
  const input = writeJson(dir, 'report.json', validReport());
  const cli = runCli(['--input', input, '--dry-run'], dir, {
    MUTATION_ISSUES_GH: 'definitely-not-a-real-gh-binary-xyz'
  });
  assertCase(cli.status === 0, `dry-run 不应触碰 gh，实际退出码 ${cli.status}: ${cli.stderr}`);
}

/**
 * gh CLI 失败：默认实跑（无模式旗标）下优雅失败，退出码 2，stderr 带细节
 * （VAL-ISSUES-017；默认模式即实跑）。
 */
function caseGhFailureGraceful(base) {
  const dir = makeCaseDir(base, 'gh-failure');
  const input = writeJson(dir, 'report.json', validReport());
  const cli = runCli(['--input', input], dir, {
    MUTATION_ISSUES_GH: 'definitely-not-a-real-gh-binary-xyz'
  });
  assertCase(cli.status === 2, `gh 失败退出码应为 2，实际 ${cli.status}`);
  assertCase(/gh/i.test(cli.stderr), `stderr 应含 gh 错误细节，实际：${cli.stderr}`);
}

/**
 * 假 gh 经兼容旗标 --create-issues 实跑（该旗标现为 no-op，创建已是默认，
 * 本用例兼作旧接口兼容回归）：标签确保、按组创建、队列文件带 issueNumber、
 * manifest 带 issue URL（VAL-ISSUES-004 / 007 / 009 / 014 / 010）。
 */
function caseCreateIssuesFakeGh(base) {
  const dir = makeCaseDir(base, 'create-fake-gh');
  const input = writeJson(dir, 'report.json', validReport());
  const fake = setupFakeGh(dir, { labels: [] });
  const output = path.join(dir, 'manifest.json');
  const cli = runCli(['--input', input, '--create-issues', '--output', output], dir, fake);
  assertCase(cli.status === 0, `实跑退出码应为 0，实际 ${cli.status}: ${cli.stderr}`);
  const log = readGhLog(fake.__logPath);
  // 标签确保：先 list 后补建缺失的 mutation/nightly（VAL-ISSUES-009）
  assertCase(
    log.some((argv) => argv[0] === 'label' && argv[1] === 'list' && argv.includes('--json')),
    '应先 gh label list 检查标签'
  );
  assertCase(
    log.some((argv) => argv[0] === 'label' && argv[1] === 'create' && argv.at(-1) === 'mutation' && argv.at(-2) === '--' && argv.includes('B60205')),
    '应补建 mutation 标签（建议色 B60205）'
  );
  assertCase(
    log.some((argv) => argv[0] === 'label' && argv[1] === 'create' && argv.at(-1) === 'nightly' && argv.at(-2) === '--' && argv.includes('1D76DB')),
    '应补建 nightly 标签（建议色 1D76DB）'
  );
  // 每组一次 issue create，参数含标题/标签（VAL-ISSUES-004 / 007）
  const creates = log.filter((argv) => argv[0] === 'issue' && argv[1] === 'create');
  assertCase(creates.length === 2, `应创建 2 个 issue，实际 ${creates.length}`);
  for (const argv of creates) {
    assertCase(argv.includes('--label') && argv.includes('mutation'), 'issue create 应带 mutation 标签');
    assertCase(argv.includes('--label') && argv.includes('nightly'), 'issue create 应带 nightly 标签');
    assertCase(argv.includes('--body-file'), 'issue create 应经 --body-file 传 body');
  }
  const titles = creates.map((argv) => argv[argv.indexOf('--title') + 1]);
  assertCase(
    titles.includes('[Mutation] src/domain/pricing.ts - 2 survivors') &&
      titles.includes('[Mutation] src/services/cart.ts - 1 survivors'),
    `issue 标题应匹配模板，实际：${JSON.stringify(titles)}`
  );
  // 队列文件带 issueNumber（与假 gh 的编号序列一致：101/102）
  const pricingQueue = JSON.parse(fs.readFileSync(queuePath(dir, 'src/domain/pricing.ts'), 'utf8'));
  const cartQueue = JSON.parse(fs.readFileSync(queuePath(dir, 'src/services/cart.ts'), 'utf8'));
  assertCase(pricingQueue.issueNumber === 101, `pricing 队列应带 issueNumber 101，实际 ${pricingQueue.issueNumber}`);
  assertCase(cartQueue.issueNumber === 102, `cart 队列应带 issueNumber 102，实际 ${cartQueue.issueNumber}`);
  // manifest 带 issue URL 与元数据（VAL-ISSUES-014）
  const manifest = JSON.parse(fs.readFileSync(output, 'utf8'));
  assertCase(manifest.mode === 'create', 'manifest mode 应为 create');
  assertCase(manifest.summary.issuesCreated === 2, 'manifest 应报 issuesCreated: 2');
  assertCase(
    manifest.issues[0].issueUrl === 'https://ghe.example/owner/repo/issues/101',
    `manifest 应含 issue URL，实际：${manifest.issues[0].issueUrl}`
  );
  assertCase(manifest.issues[0].issueNumber === 101, 'manifest 条目应含 issue 编号');
  assertCase(
    cli.stdout.includes('issues created: 2') && cli.stdout.includes('issues skipped: 0'),
    `stdout 摘要应计数正确，实际：${cli.stdout}`
  );
}

/**
 * 去重：已有 open 的同名前缀 issue 时跳过创建并计数（VAL-ISSUES-006）；
 * 跳过组的队列文件带既有 issue 编号（fix-queue-reliability）。
 */
function caseDedupSkip(base) {
  const dir = makeCaseDir(base, 'dedup-skip');
  const input = writeJson(dir, 'report.json', validReport());
  const fake = setupFakeGh(dir, {
    labels: ['mutation', 'nightly'],
    existing: [{ number: 12, title: '[Mutation] src/services/cart.ts - 99 survivors' }]
  });
  const output = path.join(dir, 'manifest.json');
  const cli = runCli(['--input', input, '--create-issues', '--output', output], dir, fake);
  assertCase(cli.status === 0, `退出码应为 0，实际 ${cli.status}: ${cli.stderr}`);
  const log = readGhLog(fake.__logPath);
  assertCase(
    !log.some((argv) => argv[0] === 'label' && argv[1] === 'create'),
    '标签已存在时不应再 label create'
  );
  const creates = log.filter((argv) => argv[0] === 'issue' && argv[1] === 'create');
  assertCase(creates.length === 1, `只应创建 1 个 issue，实际 ${creates.length}`);
  const createdTitle = creates[0][creates[0].indexOf('--title') + 1];
  assertCase(createdTitle.includes('pricing.ts'), '被跳过的组不应再创建');
  assertCase(cli.stdout.includes('issues skipped: 1'), `摘要应计 skipped: 1，实际：${cli.stdout}`);
  assertCase(cli.stdout.includes('#12'), `跳过消息应含目标 issue 编号，实际：${cli.stdout}`);
  const cartQueue = JSON.parse(fs.readFileSync(queuePath(dir, 'src/services/cart.ts'), 'utf8'));
  assertCase(cartQueue.issueNumber === 12, `跳过组的队列文件应带既有 issue 编号 12，实际 ${cartQueue.issueNumber}`);
  assertCase(cartQueue.mutants.length === 1, '跳过组的队列文件照常重写');
  const manifest = JSON.parse(fs.readFileSync(output, 'utf8'));
  const cartEntry = manifest.issues.find((e) => e.file === 'src/services/cart.ts');
  assertCase(cartEntry.status === 'skipped', 'manifest 跳过条目 status 应为 skipped');
  assertCase(cartEntry.skippedIssueNumber === 12, 'manifest 跳过条目应含既有 issue 编号');
  assertCase(manifest.summary.issuesCreated === 1 && manifest.summary.issuesSkipped === 1, 'manifest 摘要计数应正确');
}

/**
 * 部分 gh 失败：第 2 次 issue create 失败时，已完成的第 1 组队列文件已
 * 即时落盘（含编号），失败组不写，队列目录不残留临时文件
 * （fix-queue-reliability：逐组原子持久化）。
 */
function casePartialGhFailureKeepsCompletedQueues(base) {
  const dir = makeCaseDir(base, 'partial-gh-failure');
  const input = writeJson(dir, 'report.json', validReport());
  // 组按 file 升序：pricing 先创建成功（101），cart 第 2 次创建时失败
  const fake = setupFakeGh(dir, { labels: ['mutation', 'nightly'], failCreateFrom: 2 });
  const cli = runCli(['--input', input, '--create-issues'], dir, fake);
  assertCase(cli.status === 2, `部分失败退出码应为 2，实际 ${cli.status}`);
  assertCase(/gh/i.test(cli.stderr), `stderr 应含 gh 错误细节，实际：${cli.stderr}`);
  const log = readGhLog(fake.__logPath);
  const creates = log.filter((argv) => argv[0] === 'issue' && argv[1] === 'create');
  assertCase(creates.length === 2, `应恰有 2 次 issue create（第 2 次失败），实际 ${creates.length}`);
  // 已完成组：队列文件即时落盘，带本轮编号与全部 mutant
  const pricingQueue = JSON.parse(fs.readFileSync(queuePath(dir, 'src/domain/pricing.ts'), 'utf8'));
  assertCase(pricingQueue.issueNumber === 101, `已完成组队列应带 issueNumber 101，实际 ${pricingQueue.issueNumber}`);
  assertCase(pricingQueue.mutants.length === 2, '已完成组队列应含该组全部 mutant');
  assertCase(pricingQueue.file === 'src/domain/pricing.ts', '已完成组队列 file 应正确');
  // 失败组：不写队列文件
  assertCase(!fs.existsSync(queuePath(dir, 'src/services/cart.ts')), '失败组的队列文件不应存在');
  // 原子写：队列目录只含成品文件，无 .tmp- 残留
  const leftovers = fs
    .readdirSync(path.join(dir, '.mutation-queue'))
    .filter((name) => name.includes('.tmp-'));
  assertCase(leftovers.length === 0, `队列目录不应残留临时文件，实际：${JSON.stringify(leftovers)}`);
}

/**
 * 陈旧队列清理（fix-stale-queue-cleanup）：预置上一轮遗留的两组陈旧队列
 * 文件后实跑，gh 调用前先删除该组既有队列文件——成功组被本轮数据覆盖，
 * 失败组保持删除状态，磁盘上不留上一轮陈旧条目误导 agent。
 */
function caseStaleQueueRemovedOnGhFailure(base) {
  const dir = makeCaseDir(base, 'stale-queue-failure');
  const input = writeJson(dir, 'report.json', validReport());
  const queueDir = path.join(dir, '.mutation-queue');
  fs.mkdirSync(queueDir, { recursive: true });
  const stalePricing = queuePath(dir, 'src/domain/pricing.ts');
  const staleCart = queuePath(dir, 'src/services/cart.ts');
  fs.mkdirSync(path.dirname(stalePricing), { recursive: true });
  fs.mkdirSync(path.dirname(staleCart), { recursive: true });
  const staleBody = JSON.stringify({
    version: '1.0',
    file: 'stale-run',
    tool: 'mutmut',
    timestamp: '2000-01-01T00:00:00Z',
    issueNumber: 7,
    mutants: [],
    staleKey: true
  });
  fs.writeFileSync(stalePricing, `${staleBody}\n`);
  fs.writeFileSync(staleCart, `${staleBody}\n`);
  // 组按 file 升序：pricing 第 1 次创建成功（101），cart 第 2 次创建失败
  const fake = setupFakeGh(dir, { labels: ['mutation', 'nightly'], failCreateFrom: 2 });
  const cli = runCli(['--input', input, '--create-issues'], dir, fake);
  assertCase(cli.status === 2, `部分失败退出码应为 2，实际 ${cli.status}`);
  assertCase(/gh/i.test(cli.stderr), `stderr 应含 gh 错误细节，实际：${cli.stderr}`);
  // 失败组：陈旧队列文件已删除，不残留上一轮条目
  assertCase(!fs.existsSync(staleCart), '失败组的陈旧队列文件应保持删除状态（不留陈旧条目）');
  // 成功组：陈旧队列文件被本轮数据覆盖
  const pricingQueue = JSON.parse(fs.readFileSync(stalePricing, 'utf8'));
  assertCase(pricingQueue.file === 'src/domain/pricing.ts', '成功组队列应被本轮数据覆盖');
  assertCase(pricingQueue.tool === 'stryker', '成功组队列 tool 应为本轮报告值');
  assertCase(pricingQueue.timestamp === REPORT_TS, '成功组队列 timestamp 应为本轮报告值');
  assertCase(pricingQueue.issueNumber === 101, `成功组队列应带本轮编号 101，实际 ${pricingQueue.issueNumber}`);
  assertCase(pricingQueue.mutants.length === 2, '成功组队列应含本轮全部 mutant');
  assertCase(!('staleKey' in pricingQueue), '成功组队列不应残留陈旧键');
  // 原子写：队列目录只含成品文件，无 .tmp- 残留
  const leftovers = fs.readdirSync(queueDir).filter((name) => name.includes('.tmp-'));
  assertCase(leftovers.length === 0, `队列目录不应残留临时文件，实际：${JSON.stringify(leftovers)}`);
}

/**
 * 默认（无模式旗标）即实跑：假 gh 下直接创建 issue，队列带编号、manifest
 * mode=create、不写 body 预览（fix-issue-creator-defaults）。
 */
function caseDefaultCreatesIssues(base) {
  const dir = makeCaseDir(base, 'default-create');
  const input = writeJson(dir, 'report.json', validReport());
  const fake = setupFakeGh(dir, { labels: ['mutation', 'nightly'] });
  const output = path.join(dir, 'manifest.json');
  const cli = runCli(['--input', input, '--output', output], dir, fake);
  assertCase(cli.status === 0, `默认实跑退出码应为 0，实际 ${cli.status}: ${cli.stderr}`);
  assertCase(cli.stdout.includes('mode=create'), `默认应为 create 模式，实际：${cli.stdout}`);
  const creates = readGhLog(fake.__logPath).filter((argv) => argv[0] === 'issue' && argv[1] === 'create');
  assertCase(creates.length === 2, `默认应创建 2 个 issue，实际 ${creates.length}`);
  const pricingQueue = JSON.parse(fs.readFileSync(queuePath(dir, 'src/domain/pricing.ts'), 'utf8'));
  assertCase(pricingQueue.issueNumber === 101, `默认实跑队列应带 issueNumber 101，实际 ${pricingQueue.issueNumber}`);
  assertCase(!fs.existsSync(previewPath(dir, 'src/domain/pricing.ts')), '默认实跑不应写 body 预览文件');
  const manifest = JSON.parse(fs.readFileSync(output, 'utf8'));
  assertCase(manifest.mode === 'create', 'manifest mode 应为 create');
}

/**
 * --assignee 透传给 gh issue create（默认实跑，无需旧 --create-issues）。
 */
function caseAssigneeFlag(base) {
  const dir = makeCaseDir(base, 'assignee');
  const input = writeJson(dir, 'report.json', validReport());
  const fake = setupFakeGh(dir, { labels: ['mutation', 'nightly'] });
  const cli = runCli(['--input', input, '--assignee', 'bob'], dir, fake);
  assertCase(cli.status === 0, `退出码应为 0，实际 ${cli.status}: ${cli.stderr}`);
  const creates = readGhLog(fake.__logPath).filter((argv) => argv[0] === 'issue' && argv[1] === 'create');
  assertCase(creates.length === 2, '应创建 2 个 issue');
  for (const argv of creates) {
    const idx = argv.indexOf('--assignee');
    assertCase(idx >= 0 && argv[idx + 1] === 'bob', `issue create 应透传 --assignee bob，实际：${JSON.stringify(argv)}`);
  }
}

/**
 * --assignee 与 --dry-run 同用被拒（只有创建模式才有指派），退出码 1。
 */
function caseAssigneeWithDryRunRejected(base) {
  const dir = makeCaseDir(base, 'assignee-no-create');
  const input = writeJson(dir, 'report.json', validReport());
  const cli = runCli(['--input', input, '--dry-run', '--assignee', 'bob'], dir);
  assertCase(cli.status === 1, `--assignee 带 --dry-run 退出码应为 1，实际 ${cli.status}`);
  assertCase(/--assignee/i.test(cli.stderr), `stderr 应点名 --assignee，实际：${cli.stderr}`);
}

/**
 * --create-issues 兼容保留为 no-op：与 --dry-run 同用时按预览处理
 * （不再互斥报错），全程零 gh 调用（gh 指向不存在可执行文件仍成功）。
 */
function caseLegacyCreateIssuesFlagNoop(base) {
  const dir = makeCaseDir(base, 'legacy-create-flag');
  const input = writeJson(dir, 'report.json', validReport());
  const cli = runCli(['--input', input, '--dry-run', '--create-issues'], dir, {
    MUTATION_ISSUES_GH: 'definitely-not-a-real-gh-binary-xyz'
  });
  assertCase(cli.status === 0, `兼容 no-op 退出码应为 0，实际 ${cli.status}: ${cli.stderr}`);
  assertCase(cli.stdout.includes('mode=dry-run'), `--dry-run 应优先于兼容 no-op，实际：${cli.stdout}`);
  assertCase(fs.existsSync(previewPath(dir, 'src/domain/pricing.ts')), '应按预览模式写 body 预览文件');
}

/**
 * Issue #133 #5: nativeId 原样透传队列并渲染到 body，manifest 不重复投影；拒绝非法 nativeId。
 */
function caseNativeIdPassthroughAndRender(base) {
  const dir = makeCaseDir(base, 'native-id');
  const report = {
    tool: 'mutmut',
    timestamp: REPORT_TS,
    mutants: [
      mutant({
        id: 'mutmut-1',
        nativeId: '42',
        file: 'app/service.py',
        line: 12,
        column: 5,
        mutationType: 'StringLiteral',
        original: 'hello',
        mutated: 'XXhelloXX'
      }),
      mutant({
        id: 'mutmut-2',
        nativeId: '43',
        file: 'app/service.py',
        line: 14,
        column: 9,
        mutationType: 'KeywordLiteral',
        original: 'payload',
        mutated: 'None'
      })
    ]
  };
  const input = writeJson(dir, 'report.json', report);
  const output = path.join(dir, 'manifest.json');
  const cli = runCli(['--input', input, '--dry-run', '--output', output], dir);
  assertCase(cli.status === 0, `含 nativeId 报告退出码应为 0，实际 ${cli.status}: ${cli.stderr}`);
  const queue = JSON.parse(fs.readFileSync(queuePath(dir, 'app/service.py'), 'utf8'));
  assertCase(queue.mutants[0].nativeId === '42' && queue.mutants[1].nativeId === '43', '队列应原样保留 nativeId');
  const body = fs.readFileSync(previewPath(dir, 'app/service.py'), 'utf8');
  assertCase(body.includes('- nativeId：`42`（`mutmut show 42` / `mutmut apply 42`）'), `body 应包含 nativeId 与 mutmut 命令提示，实际：${body}`);
  assertCase(body.includes('原生 ID：`42`, `43`'), `body 概览应包含全部原生 ID，实际：${body}`);
  const manifest = JSON.parse(fs.readFileSync(output, 'utf8'));
  assertCase(!('nativeIds' in manifest.issues[0]), 'nativeId 权威配对只在队列，manifest 不维护未消费的重复投影');

  for (const [label, badVal] of [['empty', ''], ['whitespace', '4 2'], ['number', 42]]) {
    const badInput = writeJson(dir, `bad-native-${label}.json`, {
      tool: 'mutmut',
      timestamp: REPORT_TS,
      mutants: [mutant({ id: 'mutmut-1', nativeId: badVal })]
    });
    const badCli = runCli(['--input', badInput, '--dry-run'], dir);
    assertCase(badCli.status === 1, `非法 nativeId (${label}) 应退出 1，实际 ${badCli.status}`);
    assertCase(/nativeId/i.test(badCli.stderr), `stderr 应点名 nativeId，实际：${badCli.stderr}`);
  }
}

/**
 * Issue #133 #6: --labels / --label 与 MUTATION_ISSUE_LABELS 配置标签，自动保底 mutation 锚点。
 */
function caseCustomLabelsCliAndEnv(base) {
  const dir = makeCaseDir(base, 'custom-labels');
  const input = writeJson(dir, 'report.json', validReport());

  // 1. CLI --labels（无 mutation 时自动补回）+ 多次 --label 追加
  const d1 = makeCaseDir(dir, 'cli-override');
  const fake1 = setupFakeGh(d1, { labels: ['mutation'] });
  const out1 = path.join(d1, 'manifest.json');
  const c1 = runCli(
    ['--input', input, '--labels', 'nightly,route:credit-pool', '--label', 'team:core', '--label', 'nightly', '--output', out1],
    d1,
    { ...fake1, MUTATION_ISSUE_LABELS: 'should-be-overridden' }
  );
  assertCase(c1.status === 0, `--labels/--label 退出码应为 0，实际 ${c1.status}: ${c1.stderr}`);
  const log1 = readGhLog(fake1.__logPath);
  const labelListCall = log1.find((argv) => argv[0] === 'label' && argv[1] === 'list');
  assertCase(
    labelListCall && labelListCall.includes('--limit') && labelListCall.includes('1000'),
    `gh label list 应传 --limit 1000，实际：${JSON.stringify(labelListCall)}`
  );
  const createdLabels = log1.filter((argv) => argv[0] === 'label' && argv[1] === 'create').map((argv) => argv.at(-1));
  assertCase(
    createdLabels.includes('nightly') && createdLabels.includes('route:credit-pool') && createdLabels.includes('team:core') && !createdLabels.includes('mutation'),
    `应只补建缺失自定义标签，实际：${JSON.stringify(createdLabels)}`
  );
  const expectedLabels = ['mutation', 'nightly', 'route:credit-pool', 'team:core'];
  const issueCreates = log1.filter((argv) => argv[0] === 'issue' && argv[1] === 'create');
  assertCase(issueCreates.length === 2, '应创建 2 个 issue');
  for (const argv of issueCreates) {
    const passed = [];
    for (let i = 0; i < argv.length; i++) {
      if (argv[i] === '--label') passed.push(argv[i + 1]);
    }
    assertCase(JSON.stringify(passed) === JSON.stringify(expectedLabels), `issue create 标签顺序与去重应正确，实际：${JSON.stringify(passed)}`);
  }
  const m1 = JSON.parse(fs.readFileSync(out1, 'utf8'));
  assertCase(JSON.stringify(m1.issues[0].labels) === JSON.stringify(expectedLabels), 'manifest.issues[].labels 应反映实际标签');

  // 2. 环境变量 MUTATION_ISSUE_LABELS + --label 追加
  const d2 = makeCaseDir(dir, 'env-labels');
  const fake2 = setupFakeGh(d2, { labels: ['mutation', 'nightly', 'route:auth'] });
  const out2 = path.join(d2, 'manifest.json');
  const c2 = runCli(['--input', input, '--label', 'priority:p1', '--output', out2], d2, {
    ...fake2,
    MUTATION_ISSUE_LABELS: 'mutation, route:auth'
  });
  assertCase(c2.status === 0, `env labels 退出码应为 0，实际 ${c2.status}: ${c2.stderr}`);
  const m2 = JSON.parse(fs.readFileSync(out2, 'utf8'));
  assertCase(
    JSON.stringify(m2.issues[0].labels) === JSON.stringify(['mutation', 'nightly', 'route:auth', 'priority:p1']),
    `env + --label 结果不符，实际：${JSON.stringify(m2.issues[0].labels)}`
  );

  // 3. 空串环境变量（GitHub Actions vars 未配置）回退默认 mutation,nightly
  const d3 = makeCaseDir(dir, 'env-blank-fallback');
  const out3 = path.join(d3, 'manifest.json');
  const c3 = runCli(['--input', input, '--dry-run', '--output', out3], d3, { MUTATION_ISSUE_LABELS: '   ' });
  assertCase(c3.status === 0, `空串 env 回退默认退出码应为 0，实际 ${c3.status}: ${c3.stderr}`);
  const m3 = JSON.parse(fs.readFileSync(out3, 'utf8'));
  assertCase(JSON.stringify(m3.issues[0].labels) === JSON.stringify(['mutation', 'nightly']), '空串 env 应回退默认标签');

  // 4. 空 --labels / 空 --label / 重复 --labels 均退出码 1
  for (const badArgs of [['--input', input, '--labels', ''], ['--input', input, '--label', ' , '], ['--input', input, '--labels', 'a', '--labels', 'b']]) {
    const bad = runCli(badArgs, dir);
    assertCase(bad.status === 1, `非法标签参数 ${JSON.stringify(badArgs)} 应退出 1，实际 ${bad.status}`);
  }
}

/**
 * Issue #133 #7: 同文件相邻行区间轻量聚类展示与完整明细保留。
 */
function caseLightweightClustering(base) {
  const dir = makeCaseDir(base, 'clustering');
  const report = {
    tool: 'mutmut',
    timestamp: REPORT_TS,
    mutants: [
      mutant({ id: 'mutmut-1', nativeId: '101', file: 'app/notify.py', line: 10, column: 5, mutationType: 'StringLiteral', original: 'a', mutated: 'XXaXX' }),
      mutant({ id: 'mutmut-2', nativeId: '102', file: 'app/notify.py', line: 11, column: 5, mutationType: 'StringLiteral', original: 'b', mutated: 'XXbXX' }),
      mutant({ id: 'mutmut-3', nativeId: '103', file: 'app/notify.py', line: 13, column: 5, mutationType: 'StringLiteral', original: 'c', mutated: 'XXcXX' }),
      mutant({ id: 'mutmut-4', nativeId: '104', file: 'app/notify.py', line: 15, column: 5, mutationType: 'KeywordLiteral', original: 'msg', mutated: 'None' }),
      mutant({ id: 'mutmut-5', nativeId: '105', file: 'app/notify.py', line: 40, column: 3, mutationType: 'ComparisonOperator', original: '>', mutated: '>=' }),
      mutant({ id: 'mutmut-6', nativeId: '106', file: 'app/notify.py', line: 42, column: 3, mutationType: 'LogicalOperator', original: 'and', mutated: 'or' })
    ]
  };
  const input = writeJson(dir, 'report.json', report);
  const cli = runCli(['--input', input, '--dry-run'], dir);
  assertCase(cli.status === 0, `聚类预览退出码应为 0，实际 ${cli.status}: ${cli.stderr}`);
  const body = fs.readFileSync(previewPath(dir, 'app/notify.py'), 'utf8');
  assertCase(body.includes('行区间聚类（共 6 条，合并为 2 个区间；原生 ID：`101`, `102`, `103`, `104`, `105`, `106`）'), `应展示总条数与 2 个聚类区间，实际：${body.slice(0, 500)}`);
  assertCase(body.includes('| L10-L15 | 4 | `StringLiteral`×3, `KeywordLiteral` |'), `第一簇行区间摘要不符，实际：${body.slice(0, 600)}`);
  assertCase(body.includes('| L40-L42 | 2 | `ComparisonOperator`, `LogicalOperator` |'), `第二簇行区间摘要不符，实际：${body.slice(0, 600)}`);
  for (let i = 1; i <= 6; i++) {
    assertCase(body.includes(`### mutmut-${i}：line `), `聚类后仍应保留完整明细 mutmut-${i}`);
  }
}

/**
 * Issue #133 #8 (补充 1): 去重 gh issue list 传 --limit 1000，超过 30 条 open issue 时不漏判重复。
 */
function caseDedupLimit1000(base) {
  const dir = makeCaseDir(base, 'dedup-limit-1000');
  const input = writeJson(dir, 'report.json', validReport());
  const existing = [];
  for (let i = 1; i <= 44; i++) {
    existing.push({ number: i, title: `[Mutation] src/other/file-${i}.ts - 1 survivors` });
  }
  existing.push({ number: 45, title: '[Mutation] src/services/cart.ts - 5 survivors' });
  const fake = setupFakeGh(dir, { labels: ['mutation', 'nightly'], existing });
  const output = path.join(dir, 'manifest.json');
  const cli = runCli(['--input', input, '--output', output], dir, fake);
  assertCase(cli.status === 0, `去重退出码应为 0，实际 ${cli.status}: ${cli.stderr}`);
  const log = readGhLog(fake.__logPath);
  const listCall = log.find((argv) => argv[0] === 'issue' && argv[1] === 'list');
  assertCase(
    listCall && listCall.includes('--limit') && listCall[listCall.indexOf('--limit') + 1] === '1000',
    `gh issue list 必须传 --limit 1000，实际：${JSON.stringify(listCall)}`
  );
  const creates = log.filter((argv) => argv[0] === 'issue' && argv[1] === 'create');
  assertCase(creates.length === 1, `第 45 条命中后只应创建 1 个 issue，实际 ${creates.length}`);
  const manifest = JSON.parse(fs.readFileSync(output, 'utf8'));
  assertCase(manifest.summary.issuesSkipped === 1 && manifest.summary.issuesCreated === 1, 'manifest 计数应正确');
  const cartQueue = JSON.parse(fs.readFileSync(queuePath(dir, 'src/services/cart.ts'), 'utf8'));
  assertCase(cartQueue.issueNumber === 45, `跳过组队列应记录第 45 号 issue，实际 ${cartQueue.issueNumber}`);
}

/**
 * Issue #133 #9 (补充 2a): 自动加载 cwd .equivalent-mutants.json、--no-exemptions 与全部豁免零建单。
 */
function caseAutoLoadDefaultExemptionsAndNoExemptions(base) {
  const dir = makeCaseDir(base, 'auto-exemptions');
  const report = validReport();
  const input = writeJson(dir, 'report.json', report);
  // 1. cwd 放置全部命中的 .equivalent-mutants.json，不传 --exemptions 应自动豁免且零 gh 调用
  writeJson(dir, '.equivalent-mutants.json', {
    version: '1.0',
    exemptions: report.mutants.map((m, idx) => ({
      id: `equiv-00${idx + 1}`,
      file: m.file,
      line: m.line,
      mutationType: m.mutationType,
      reason: '自动加载豁免测试：全部等价。',
      exemptedBy: 'alice',
      exemptedAt: '2026-10-12T10:20:00Z',
      reviewRequired: false
    }))
  });
  const out1 = path.join(dir, 'manifest-auto.json');
  const c1 = runCli(['--input', input, '--output', out1], dir, {
    MUTATION_ISSUES_GH: 'definitely-not-a-real-gh-binary-xyz'
  });
  assertCase(c1.status === 0, `自动加载默认豁免退出码应为 0，实际 ${c1.status}: ${c1.stderr}`);
  assertCase(c1.stdout.includes('exempted: 3'), `应自动豁免全部 3 条，实际：${c1.stdout}`);
  assertCase(!fs.existsSync(path.join(dir, '.mutation-queue')), '全部豁免时不应创建 .mutation-queue');
  const m1 = JSON.parse(fs.readFileSync(out1, 'utf8'));
  assertCase(m1.exemptionsFile === '.equivalent-mutants.json', `manifest.exemptionsFile 应记录自动加载文件，实际：${m1.exemptionsFile}`);

  // 2. --no-exemptions 禁用自动加载
  const out2 = path.join(dir, 'manifest-noex.json');
  const c2 = runCli(['--input', input, '--no-exemptions', '--dry-run', '--output', out2], dir);
  assertCase(c2.status === 0, `--no-exemptions 退出码应为 0，实际 ${c2.status}: ${c2.stderr}`);
  assertCase(c2.stdout.includes('exempted: 0'), `--no-exemptions 时 exempted 应为 0，实际：${c2.stdout}`);
  const m2 = JSON.parse(fs.readFileSync(out2, 'utf8'));
  assertCase(m2.exemptionsFile === null, '--no-exemptions 时 exemptionsFile 应为 null');

  // 3. --exemptions 与 --no-exemptions 冲突拒绝
  const conflict = runCli(['--input', input, '--exemptions', '.equivalent-mutants.json', '--no-exemptions'], dir);
  assertCase(conflict.status === 1, `--exemptions 与 --no-exemptions 同用应退出 1，实际 ${conflict.status}`);

  // 4. cwd 默认 .equivalent-mutants.json 畸形时退出 1（不静默忽略）
  const badDir = makeCaseDir(dir, 'bad-default-ex');
  const badInput = writeJson(badDir, 'report.json', report);
  writeText(badDir, '.equivalent-mutants.json', '{ broken');
  const c4 = runCli(['--input', badInput, '--dry-run'], badDir);
  assertCase(c4.status === 1, `畸形默认豁免文件应退出 1，实际 ${c4.status}`);
}

/**
 * Issue #133 #9 (补充 2b): --min-survivors 与 MUTATION_MIN_SURVIVORS 过滤低噪文件组。
 */
function caseMinSurvivorsCliAndEnv(base) {
  const dir = makeCaseDir(base, 'min-survivors');
  const input = writeJson(dir, 'report.json', validReport()); // pricing 2 条，cart 1 条

  // 1. --min-survivors 2：保留 pricing (2)，跳过 cart (1)
  const d1 = makeCaseDir(dir, 'cli-min-2');
  const fake1 = setupFakeGh(d1, { labels: ['mutation', 'nightly'] });
  const out1 = path.join(d1, 'manifest.json');
  const c1 = runCli(['--input', input, '--min-survivors', '2', '--output', out1], d1, fake1);
  assertCase(c1.status === 0, `--min-survivors 2 退出码应为 0，实际 ${c1.status}: ${c1.stderr}`);
  assertCase(c1.stdout.includes('skipped below min-survivors (2): 1 groups (1 mutants)'), `stdout 应报告阈值跳过数，实际：${c1.stdout}`);
  const creates = readGhLog(fake1.__logPath).filter((argv) => argv[0] === 'issue' && argv[1] === 'create');
  assertCase(creates.length === 1, `仅 pricing 组达标，应建 1 个 issue，实际 ${creates.length}`);
  assertCase(fs.existsSync(queuePath(d1, 'src/domain/pricing.ts')), '达标组队列文件应存在');
  assertCase(!fs.existsSync(queuePath(d1, 'src/services/cart.ts')), '低于阈值组不应写队列文件');
  const m1 = JSON.parse(fs.readFileSync(out1, 'utf8'));
  assertCase(!('minSurvivors' in m1), 'manifest 不重复序列化仅 stdout 使用的阈值');
  assertCase(!('belowThresholdGroups' in m1.summary) && !('belowThresholdMutants' in m1.summary),
    'manifest 不维护无生产消费者的阈值统计字段');

  // 2. MUTATION_MIN_SURVIVORS=3：全部组低于阈值，不调用 gh、不建队列目录
  const d2 = makeCaseDir(dir, 'env-min-3');
  const out2 = path.join(d2, 'manifest.json');
  const c2 = runCli(['--input', input, '--output', out2], d2, {
    MUTATION_MIN_SURVIVORS: '3',
    MUTATION_ISSUES_GH: 'definitely-not-a-real-gh-binary-xyz'
  });
  assertCase(c2.status === 0, `全部低于阈值退出码应为 0，实际 ${c2.status}: ${c2.stderr}`);
  assertCase(!fs.existsSync(path.join(d2, '.mutation-queue')), '全部低于阈值不应创建 .mutation-queue');
  const m2 = JSON.parse(fs.readFileSync(out2, 'utf8'));
  assertCase(m2.issues.length === 0, '全部低于阈值时 manifest issues 应为空');
  assertCase(c2.stdout.includes('2 groups (3 mutants)'), 'stdout 保留全部过滤计数诊断');

  // 3. 非法阈值拒绝
  for (const badVal of ['0', '-1', 'abc', '1.5']) {
    const bad = runCli(['--input', input, '--min-survivors', badVal], dir);
    assertCase(bad.status === 1, `非法 --min-survivors=${badVal} 应退出 1，实际 ${bad.status}`);
  }
}

/**
 * 队列文件每轮覆盖重写，不留旧键。
 */
function caseQueueOverwrite(base) {
  const dir = makeCaseDir(base, 'queue-overwrite');
  const input = writeJson(dir, 'report.json', validReport());
  const staleQueue = queuePath(dir, 'src/services/cart.ts');
  fs.mkdirSync(path.dirname(staleQueue), { recursive: true });
  fs.writeFileSync(staleQueue, '{"version":"1.0","file":"stale","mutants":[],"oldKey":1}\n');
  const cli = runCli(['--input', input, '--dry-run'], dir);
  assertCase(cli.status === 0, `退出码应为 0，实际 ${cli.status}: ${cli.stderr}`);
  const queue = JSON.parse(fs.readFileSync(staleQueue, 'utf8'));
  assertCase(queue.file === 'src/services/cart.ts', '队列文件应被本轮数据覆盖');
  assertCase(!('oldKey' in queue), '旧键不应残留');
}

function caseOptionValueCannotConsumeDryRun(base) {
  const dir = makeCaseDir(base, 'option-value-dry-run');
  const input = writeJson(dir, 'report.json', validReport());
  const fake = setupFakeGh(dir, { labels: ['mutation', 'nightly'] });
  const cli = runCli(['--input', input, '--label', '--dry-run'], dir, fake);
  assertCase(cli.status === 1 && /missing value for --label/.test(cli.stderr),
    `--label 不得吞噬 --dry-run，实际 ${cli.status}: ${cli.stderr}`);
  assertCase(!fs.existsSync(fake.__logPath), '畸形预览参数不得触发任何 gh 调用');
  assertCase(!fs.existsSync(path.join(dir, '.mutation-queue')), '畸形参数不得写队列');
}

function caseBuiltinNameAndOptionLikeLabels(base) {
  const dir = makeCaseDir(base, 'label-own-metadata-and-terminator');
  const input = writeJson(dir, 'report.json', {
    tool: 'stryker', timestamp: REPORT_TS, mutants: [mutant()]
  });
  const fake = setupFakeGh(dir, { labels: ['mutation', 'nightly'] });
  const cli = runCli(['--input', input, '--labels', 'constructor,toString,-blocked'], dir, fake);
  assertCase(cli.status === 0, `继承属性/连字符标签应成功，实际 ${cli.status}: ${cli.stderr}`);
  const creates = readGhLog(fake.__logPath).filter((argv) => argv[0] === 'label' && argv[1] === 'create');
  assertCase(creates.length === 3, `应创建 3 个自定义标签，实际 ${JSON.stringify(creates)}`);
  for (const name of ['constructor', 'toString', '-blocked']) {
    const argv = creates.find((call) => call.at(-1) === name);
    assertCase(argv && argv.at(-2) === '--' && argv.includes('5319E7'),
      `${name} 应使用自定义元数据且位于 -- 后，实际 ${JSON.stringify(argv)}`);
  }
}

function caseOpaqueAndTableSafeNativeIds(base) {
  const dir = makeCaseDir(base, 'opaque-table-native-id');
  const specialNative = 'vendor|`7';
  const report = {
    tool: 'mutmut', timestamp: REPORT_TS,
    mutants: [
      mutant({ id: 'mutmut-vendor|123', nativeId: 'vendor:123', file: 'app/a.py', original: 'a', mutated: 'b' }),
      mutant({ id: 'mutmut-`x`|2', nativeId: specialNative, file: 'app/a.py', line: 9, original: 'c', mutated: 'd' })
    ]
  };
  const input = writeJson(dir, 'report.json', report);
  const cli = runCli(['--input', input, '--dry-run'], dir);
  assertCase(cli.status === 0, `opaque nativeId 应合法，实际 ${cli.status}: ${cli.stderr}`);
  const body = fs.readFileSync(previewPath(dir, 'app/a.py'), 'utf8');
  assertCase(!body.includes('mutmut show vendor'), '非数字 nativeId 不得生成 mutmut 命令提示');
  assertCase(body.includes('mutmut-vendor\\|123') && body.includes('vendor\\|`7'),
    `表格中的管道符必须转义，实际：${body.slice(0, 1200)}`);
  assertCase(body.includes('``mutmut-`x`\\|2``'), '含反引号 ID 应使用更长 code span 围栏');
  const queue = JSON.parse(fs.readFileSync(queuePath(dir, 'app/a.py'), 'utf8'));
  assertCase(queue.mutants[1].nativeId === specialNative && queue.mutants[1].id === 'mutmut-`x`|2',
    '展示转义不得改变队列原值');
}

function caseIssueBodyBudget(base) {
  const dir = makeCaseDir(base, 'issue-body-budget');
  const mutants = [];
  for (let index = 1; index <= 300; index++) {
    mutants.push(mutant({
      id: `mutmut-${index}`, nativeId: String(index), file: 'app/big.py',
      line: index, column: 3, mutationType: 'StringLiteral',
      original: `value-${index}`, mutated: `XXvalue-${index}XX`
    }));
  }
  const input = writeJson(dir, 'report.json', { tool: 'mutmut', timestamp: REPORT_TS, mutants });
  const cli = runCli(['--input', input, '--dry-run'], dir);
  assertCase(cli.status === 0, `300 条存活体应使用紧凑降级，实际 ${cli.status}: ${cli.stderr}`);
  const body = fs.readFileSync(previewPath(dir, 'app/big.py'), 'utf8');
  assertCase([...body].length <= 65536, `issue body 超过 GitHub 上限：${[...body].length}`);
  assertCase(body.includes('完整明细超过 GitHub') && body.includes('## 机读数据'),
    '紧凑 body 应说明降级并保留机读入口');
  assertCase(!body.includes('### mutmut-300：'), '紧凑 body 不应展开全部变异体明细');
  const queue = JSON.parse(fs.readFileSync(queuePath(dir, 'app/big.py'), 'utf8'));
  assertCase(queue.mutants.length === 300 && queue.mutants[299].nativeId === '300',
    '紧凑降级不得截断机读队列');
}

function caseFilteredQueuesInvalidated(base) {
  const dir = makeCaseDir(base, 'filtered-queue-invalidation');
  const input = writeJson(dir, 'report.json', validReport());
  const staleCart = queuePath(dir, 'src/services/cart.ts');
  const stalePreview = previewPath(dir, 'src/services/cart.ts');
  fs.mkdirSync(path.dirname(staleCart), { recursive: true });
  fs.writeFileSync(staleCart, '{"version":"1.0","file":"src/services/cart.ts","mutants":[{"old":true}]}\n');
  fs.writeFileSync(stalePreview, 'stale preview\n');
  const unrelated = queuePath(dir, 'other/unrelated.ts');
  fs.mkdirSync(path.dirname(unrelated), { recursive: true });
  fs.writeFileSync(unrelated, '{"version":"1.0","file":"other/unrelated.ts","mutants":[]}\n');

  const threshold = runCli(['--input', input, '--min-survivors', '2', '--dry-run'], dir);
  assertCase(threshold.status === 0, `阈值清理应成功，实际 ${threshold.status}: ${threshold.stderr}`);
  assertCase(!fs.existsSync(staleCart) && !fs.existsSync(stalePreview),
    '低于阈值组的旧队列与预览必须删除');
  assertCase(fs.existsSync(unrelated), '本轮报告未涉及的无关队列不得删除');

  writeJson(dir, '.equivalent-mutants.json', {
    version: '1.0',
    exemptions: validReport().mutants.map((m, index) => ({
      id: `equiv-00${index + 1}`, file: m.file, line: m.line, mutationType: m.mutationType,
      reason: '回归夹具：确认全豁免后的旧产物失效。', exemptedBy: 'test',
      exemptedAt: '2026-10-12T10:20:00Z', reviewRequired: false
    }))
  });
  const exempted = runCli(['--input', input], dir, {
    MUTATION_ISSUES_GH: 'definitely-not-a-real-gh-binary-xyz'
  });
  assertCase(exempted.status === 0, `全豁免清理应成功且零 gh 调用，实际 ${exempted.status}: ${exempted.stderr}`);
  assertCase(!fs.existsSync(queuePath(dir, 'src/domain/pricing.ts')) &&
    !fs.existsSync(previewPath(dir, 'src/domain/pricing.ts')), '全豁免组的旧队列与预览必须删除');
  assertCase(fs.existsSync(unrelated), '全豁免仍不得清理无关队列');
}

function casePureDeletionMutantsAcceptedAndRendered(base) {
  const dir = makeCaseDir(base, 'pure-deletion-mutants');
  const report = {
    tool: 'mutmut',
    timestamp: REPORT_TS,
    score: 80.0,
    mutants: [
      mutant({
        id: 'mutmut-1',
        nativeId: '11',
        file: 'src/app/cache.py',
        line: 5,
        column: 1,
        mutationType: 'DecoratorRemoval',
        original: '@lru_cache(maxsize=32)',
        mutated: ''
      }),
      mutant({
        id: 'mutmut-2',
        nativeId: '12',
        file: 'src/app/cache.py',
        line: 14,
        column: 1,
        mutationType: 'StatementDeletion',
        original: '    audit_log("done")',
        mutated: ''
      })
    ]
  };
  const input = writeJson(dir, 'report.json', report);
  const cli = runCli(['--input', input, '--dry-run'], dir);
  assertCase(cli.status === 0, `纯删除变异体 dry-run 应退出 0，实际 ${cli.status}: ${cli.stderr}`);
  const queue = JSON.parse(fs.readFileSync(queuePath(dir, 'src/app/cache.py'), 'utf8'));
  assertCase(queue.mutants.length === 2, '队列应保留两条纯删除变异体');
  assertCase(queue.mutants[0].mutated === '' && queue.mutants[0].mutationType === 'DecoratorRemoval',
    'DecoratorRemoval 空串 mutated 应原样写入队列');
  assertCase(queue.mutants[1].mutated === '' && queue.mutants[1].mutationType === 'StatementDeletion',
    'StatementDeletion 空串 mutated 应原样写入队列');
  const body = fs.readFileSync(previewPath(dir, 'src/app/cache.py'), 'utf8');
  assertCase(body.includes('`DecoratorRemoval`') && body.includes('`StatementDeletion`'),
    'body 预览应渲染两种纯删除变异类型');
  assertCase(body.includes('mutated：\n\n```text\n\n```'), '空串 mutated 应渲染为空围栏代码块');

  const badInput = writeJson(dir, 'bad-mutated.json', {
    tool: 'mutmut',
    timestamp: REPORT_TS,
    mutants: [mutant({ id: 'mutmut-1', file: 'src/app/cache.py', mutated: null })]
  });
  const badCli = runCli(['--input', badInput, '--dry-run'], dir);
  assertCase(badCli.status === 1 && /mutated/i.test(badCli.stderr),
    `非字符串 mutated 仍应拒绝，实际 ${badCli.status}: ${badCli.stderr}`);

  // 豁免契约 v1.1 与向后兼容的 v1.0 均接受 StatementDeletion
  for (const exVer of ['1.0', '1.1']) {
    const exDir = makeCaseDir(dir, `exempt-v${exVer}`);
    const exInput = writeJson(exDir, 'report.json', report);
    const exFile = writeJson(exDir, 'exemptions.json', {
      version: exVer,
      exemptions: [
        {
          id: 'equiv-001',
          file: 'src/app/cache.py',
          line: 14,
          mutationType: 'StatementDeletion',
          reason: '回归夹具：仅记录调试日志，无业务状态或输出副作用。',
          exemptedBy: 'test',
          exemptedAt: '2026-12-07T00:00:00Z',
          reviewRequired: false
        }
      ]
    });
    const exCli = runCli(['--input', exInput, '--exemptions', exFile, '--dry-run'], exDir);
    assertCase(exCli.status === 0, `version=${exVer} 的 StatementDeletion 豁免应通过，实际 ${exCli.status}: ${exCli.stderr}`);
    const filteredQueue = JSON.parse(fs.readFileSync(queuePath(exDir, 'src/app/cache.py'), 'utf8'));
    assertCase(
      filteredQueue.mutants.length === 1 && filteredQueue.mutants[0].mutationType === 'DecoratorRemoval',
      `version=${exVer} 应剔除 StatementDeletion 仅留 DecoratorRemoval，实际 ${JSON.stringify(filteredQueue.mutants)}`
    );
  }
}

/* ------------------------------------------------------------------ */
/* 主入口                                                              */
/* ------------------------------------------------------------------ */

/**
 * 依次跑全部用例，全过时向 stdout 写一行摘要。
 */
function main() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'test-create-issues-'));
  const cases = [
    caseHelp,
    caseNoInputFlag,
    caseUnknownOption,
    caseMissingValue,
    caseDuplicateOption,
    caseInputFileMissing,
    caseMalformedJson,
    caseReportSchemaRejections,
    caseValidDryRun,
    caseSummaryCounts,
    caseExemptionFiltering,
    caseExemptionsFileMissing,
    caseExemptionsMalformed,
    caseExemptionsSchemaRejections,
    caseStaleExemptionNote,
    caseEmptyReport,
    caseAllExempted,
    caseNonSurvivedDropped,
    caseManifestDryRun,
    casePreviewBodyTemplate,
    caseFenceEscalation,
    caseMultiLineSnippet,
    caseNoGhInDryRun,
    caseGhFailureGraceful,
    caseCreateIssuesFakeGh,
    caseDedupSkip,
    caseDefaultCreatesIssues,
    casePartialGhFailureKeepsCompletedQueues,
    caseStaleQueueRemovedOnGhFailure,
    caseAssigneeFlag,
    caseAssigneeWithDryRunRejected,
    caseLegacyCreateIssuesFlagNoop,
    caseNativeIdPassthroughAndRender,
    caseCustomLabelsCliAndEnv,
    caseLightweightClustering,
    caseDedupLimit1000,
    caseAutoLoadDefaultExemptionsAndNoExemptions,
    caseMinSurvivorsCliAndEnv,
    caseQueueOverwrite,
    caseOptionValueCannotConsumeDryRun,
    caseBuiltinNameAndOptionLikeLabels,
    caseOpaqueAndTableSafeNativeIds,
    caseIssueBodyBudget,
    caseFilteredQueuesInvalidated,
    casePureDeletionMutantsAcceptedAndRendered
  ];
  try {
    cases.forEach((runCase) => runCase(base));
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
  process.stdout.write(`test_create_issues: PASS cases=${cases.length}\n`);
}

try {
  main();
} catch (err) {
  process.stderr.write(`test_create_issues: FAIL ${err.message}\n`);
  process.exit(1);
}
