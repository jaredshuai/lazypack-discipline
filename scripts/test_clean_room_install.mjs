/**
 * scripts/test_clean_room_install.mjs
 *
 * 净室安装测试（#109，#113 迁移第 5–6 项）。只把 skills/lazypack-setup/ 拷到系统临时目录，
 * 再把夹具仓库拷到旁边，用拷出的那份 skill 里现有的确定性入口完成装配、恢复演练与报告生成，
 * 然后断言产物。全程不调用本仓库里 skill 目录以外的任何脚本。
 *
 * 装配由夹具旁的预置回答文件 answers.json 驱动，全链路走包内确定性入口：
 *   package_manifest.mjs check → preflight → scan → readback → normalize-answers →
 *   plan → render → execute（含可选 --rollback-out）→ verify → report / restore；
 *   第 5 步第 1–4 项（manifest、依赖安装、可调用核验与基线校验）由 setup_helper.mjs
 *   管线搭配跨平台离线桩命令驱动。
 *
 * 哪些环节走包内确定性入口、哪些由测试辅助断言或离线桩模拟、哪些未覆盖，逐条列在
 * docs/agents/clean-room-install.md。本测试同时核对那张表：每一行的步骤
 * 编号都出自 SKILL.md，SKILL.md 的每个步骤编号也都在表里。
 *
 * 用法: node scripts/test_clean_room_install.mjs
 * 由 scripts/run_tests.mjs 汇总运行；.github/workflows/tests.yml 在
 * Linux、Windows、macOS 三个 runner 上各跑一次。只用 Node 标准库和 git。
 */

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SKILL_SRC = path.join(REPO_ROOT, 'skills', 'lazypack-setup');
const FIXTURES = path.join(REPO_ROOT, 'scripts', 'fixtures', 'clean-room');
const COVERAGE_DOC = path.join(REPO_ROOT, 'docs', 'agents', 'clean-room-install.md');
const IS_WINDOWS = process.platform === 'win32';

const SLOTS = ['format', 'lint', 'type', 'test'];
/** Hook 出处行字段固定按 format/lint/test/type 顺序（managed-blocks.md §3.2、presets/*.md §6.1）；执行槽顺序 SLOTS 为 format/lint/type/test。 */
const PROVENANCE_SLOTS = ['format', 'lint', 'test', 'type'];
const HOOK_PATH = '.githooks/pre-commit';

/** 受管产物：目标路径、所用模板、托管块名。顺序即写入顺序（Layer 0 在前，常驻入口最后）。 */
const LAYER0 = [
  { path: HOOK_PATH, template: 'pre-commit.sh', block: 'pre-commit-hook' },
  { path: 'CODING_STANDARDS.md', template: 'CODING_STANDARDS.md', block: 'coding-standards' },
  { path: 'RELEASE.md', template: 'RELEASE.md', block: 'release-discipline' },
  { path: 'docs/agents/roles.md', template: 'roles.md', block: 'agent-roles' }
];

/** 常驻入口托管块的固定依赖（references/managed-blocks.md §3.1.2）与各自的指针占位符。 */
const RESIDENT_DEPENDENCIES = [
  { path: 'CODING_STANDARDS.md', token: '__STANDARDS_POINTER__', block: 'coding-standards' },
  { path: 'RELEASE.md', token: '__RELEASE_POINTER__', block: 'release-discipline' },
  { path: 'docs/ARTIFACTS.md', token: '__ARTIFACTS_POINTER__', block: 'artifacts-register' },
  { path: 'docs/agents/roles.md', token: '__ROLES_POINTER__', block: 'agent-roles' }
];

/** 步骤覆盖表里唯一不带 SKILL.md 编号的行：第 5 步末尾的最终产物检查在 SKILL.md 里没有编号。 */
const UNNUMBERED_COVERAGE_ROW = '5（最终产物检查）';

/** 包内唯一规定了文字的指针行（references/managed-blocks.md §3.1.2 的 P7）。 */
const ROLES_POINTER =
  '- **角色与职责**：查阅 [docs/agents/roles.md](docs/agents/roles.md)，遵循各角色防撞车边界与项目指引。';

/** 原样复制的种子文件：模板名 → 目标仓内路径（SKILL.md 第 5 步第 5 项）。 */
const SEED_COPIES = [
  { template: 'changelog.mjs', path: 'scripts/changelog.mjs' },
  { template: 'check_report_layers.mjs', path: 'scripts/check_report_layers.mjs' },
  { template: 'section9-discussion-protocol.md', path: 'docs/agents/section9-discussion-protocol.md' }
];

// ---------------------------------------------------------------------------
// 工作区与进程
// ---------------------------------------------------------------------------

/**
 * 建一个净室工作区：临时根目录下放 skill 的拷贝、夹具仓库的拷贝和一个放
 * 基线与 spec 的目录。三者互为兄弟，后者在目标仓之外，满足工具的路径要求。
 * 临时根取规范真实路径：macOS 的 /var 是符号链接，Windows 的 TEMP 可能是
 * 8.3 短名，两者都会被 skill 的脚本拒绝或误判。
 */
function makeWorkspace(t, fixtureName) {
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'lazypack-clean-room-')));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const workspace = {
    root,
    skill: path.join(root, 'lazypack-setup'),
    repo: path.join(root, 'repo'),
    artifacts: path.join(root, 'artifacts'),
    fixtureRepo: path.join(FIXTURES, fixtureName, 'repo'),
    answers: JSON.parse(fs.readFileSync(path.join(FIXTURES, fixtureName, 'answers.json'), 'utf8'))
  };
  fs.cpSync(SKILL_SRC, workspace.skill, {
    recursive: true,
    filter: (src) => !/[\\/](node_modules|\.git)([\\/]|$)/.test(src)
  });
  fs.cpSync(workspace.fixtureRepo, workspace.repo, { recursive: true });
  fs.mkdirSync(workspace.artifacts);
  run('git', ['init', '--quiet', workspace.repo], { cwd: root, expect: [0] });
  return workspace;
}

/** 运行一个子进程，返回退出码与输出。expect 给出时，退出码不在其中即抛错并带上输出。 */
function run(command, args, { cwd, expect, env = undefined } = {}) {
  const child = spawnSync(command, args, { cwd, env, encoding: 'utf8', timeout: 60000, windowsHide: true });
  if (child.error) {
    throw new Error(`无法运行 ${command} ${args.join(' ')}：${child.error.message}`);
  }
  if (expect && !expect.includes(child.status)) {
    throw new Error(
      `${command} ${args.join(' ')} 退出码 ${child.status}，预期 ${expect.join('/')}\n` +
        `stdout: ${child.stdout}\nstderr: ${child.stderr}`
    );
  }
  return { status: child.status, stdout: child.stdout, stderr: child.stderr };
}

/** 运行拷出的 skill 里的脚本。所有确定性入口都经这里调用，保证用的是拷贝而不是本仓库源目录。 */
function runSkillScript(workspace, script, args, options) {
  return run(process.execPath, [path.join(workspace.skill, 'scripts', script), ...args], options);
}

/** 调用 managed_blocks.mjs，成功时解析它输出的那一行 JSON。 */
function managedBlocks(workspace, args) {
  const result = runSkillScript(workspace, 'managed_blocks.mjs', args, { cwd: workspace.repo, expect: [0] });
  return JSON.parse(result.stdout);
}

/** 把 JSON 写到目标仓之外的 artifacts 目录，返回绝对路径。 */
function writeArtifact(dir, name, value) {
  const file = path.join(dir, name);
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
  return file;
}

// ---------------------------------------------------------------------------
// 测试辅助：断言产物校验与文本归一化
// ---------------------------------------------------------------------------

/** 去 BOM 并把 CRLF 规范化为 LF。 */
function normalizeText(text) {
  return text.replace(/^﻿/, '').replace(/\r\n/g, '\n');
}

/** 读取拷出的 skill 里的文本文件。 */
function readSkillText(workspace, ...segments) {
  return fs.readFileSync(path.join(workspace.skill, ...segments), 'utf8');
}

/** 读取配方 *.unit.json 的四槽推荐命令（不假设或手抄，源自包内单一事实源）。 */
function presetUnitCommands(workspace, presetId) {
  const unit = JSON.parse(readSkillText(workspace, 'presets', `${presetId}.unit.json`));
  return Object.fromEntries(unit.provides.map((slot, index) => [slot, unit.verify[index].command]));
}

/** 严格校验依赖产物的托管状态（references/managed-blocks.md §1.1 & §3.1.2）。 */
function sampleArtifactState(repo, rel, expectedBlock) {
  const abs = path.join(repo, ...rel.split('/'));
  if (!fs.existsSync(abs)) {
    return 'missing';
  }
  const stat = fs.lstatSync(abs);
  if (stat.isSymbolicLink() || !stat.isFile()) {
    return 'broken';
  }
  const text = normalizeText(fs.readFileSync(abs, 'utf8'));
  const lines = text.split('\n');
  const startMatches = lines.filter((line) => /^<!--\s*lazypack:start\b/.test(line.trimStart()));
  const endMatches = lines.filter((line) => /^<!--\s*lazypack:end\b/.test(line.trimStart()));
  if (startMatches.length === 0 && endMatches.length === 0) {
    return 'paused';
  }
  if (startMatches.length !== 1 || endMatches.length !== 1) {
    return 'broken';
  }
  const startMatch = /^<!-- lazypack:start block=(\S+) src=DECISIONS\.md@\d+\.\d+\.\d+ gen=[0-9a-f]{16} input=[0-9a-f]{16} fp=[0-9a-f]{16} -->$/.exec(startMatches[0]);
  const endMatch = /^<!-- lazypack:end block=(\S+) -->$/.exec(endMatches[0]);
  if (!startMatch || !endMatch || startMatch[1] !== endMatch[1] || startMatch[1] !== expectedBlock) {
    return 'broken';
  }
  if (/__[A-Z][A-Z0-9_]*__/.test(text)) {
    return 'broken';
  }
  return 'managed';
}

/**
 * 构造零外网跨平台离线工具桩（pnpm / uv，Linux/macOS POSIX 可执行脚本 + Windows .cmd 包装）。
 * 记录每次 { bin, argv, cwd }，按配置模拟安装（含部分写入失败）、--version 可调用核验与只读基线结果。
 */
function makeToolStubs(stubDir, config = {}) {
  fs.mkdirSync(stubDir, { recursive: true });
  const cfgPath = path.join(stubDir, 'config.json');
  const callsPath = path.join(stubDir, 'calls.jsonl');
  fs.writeFileSync(cfgPath, `${JSON.stringify(config, null, 2)}\n`, 'utf8');
  fs.writeFileSync(callsPath, '', 'utf8');

  const runnerPath = path.join(stubDir, 'stub-runner.mjs');
  const runnerCode = `import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const bin = process.argv[2];
const argv = process.argv.slice(3);
const cwd = fs.realpathSync.native(process.cwd());
const dir = path.dirname(fileURLToPath(import.meta.url));
const cfg = JSON.parse(fs.readFileSync(path.join(dir, 'config.json'), 'utf8'));
fs.appendFileSync(path.join(dir, 'calls.jsonl'), JSON.stringify({ bin, argv, cwd }) + '\\n', 'utf8');

function splitPkgSpec(spec) {
  const idx = spec.lastIndexOf('@');
  if (idx <= 0) return [spec, '*'];
  return [spec.slice(0, idx), spec.slice(idx + 1)];
}

if (bin === 'pnpm' && argv[0] === 'add') {
  if (cfg.failInstall) {
    if (cfg.partialWrite !== false) {
      fs.writeFileSync(path.join(cwd, 'pnpm-lock.yaml'), 'lockfileVersion: "9.0"\\n# partial\\n', 'utf8');
    }
    console.error(cfg.installError || 'ERR_PNPM_OFFLINE: simulated offline registry failure');
    process.exit(cfg.installExitCode ?? 1);
  }
  const pkgPath = path.join(cwd, 'package.json');
  if (fs.existsSync(pkgPath)) {
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
    pkg.devDependencies = pkg.devDependencies || {};
    for (const arg of argv.slice(1)) {
      if (arg.startsWith('-')) continue;
      const [name, ver] = splitPkgSpec(arg);
      pkg.devDependencies[name] = ver;
    }
    fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\\n', 'utf8');
  }
  fs.writeFileSync(path.join(cwd, 'pnpm-lock.yaml'), 'lockfileVersion: "9.0"\\n', 'utf8');
  fs.mkdirSync(path.join(cwd, 'node_modules'), { recursive: true });
  fs.writeFileSync(path.join(cwd, 'node_modules', '.pnpm-stub'), 'ok\\n', 'utf8');
  process.exit(0);
}

if (bin === 'uv' && argv[0] === 'add') {
  if (cfg.failInstall) {
    if (cfg.partialWrite !== false) {
      fs.writeFileSync(path.join(cwd, 'uv.lock'), '# partial uv.lock\\n', 'utf8');
    }
    console.error(cfg.installError || 'error: simulated offline uv index failure');
    process.exit(cfg.installExitCode ?? 1);
  }
  const pyPath = path.join(cwd, 'pyproject.toml');
  if (fs.existsSync(pyPath)) {
    let text = fs.readFileSync(pyPath, 'utf8');
    const deps = argv.slice(1).filter((a) => !a.startsWith('-'));
    if (!text.includes('[dependency-groups]')) {
      text += '\\n[dependency-groups]\\ndev = ' + JSON.stringify(deps) + '\\n';
      fs.writeFileSync(pyPath, text, 'utf8');
    }
  }
  fs.writeFileSync(path.join(cwd, 'uv.lock'), 'version = 1\\n', 'utf8');
  fs.mkdirSync(path.join(cwd, '.venv'), { recursive: true });
  fs.writeFileSync(path.join(cwd, '.venv', '.uv-stub'), 'ok\\n', 'utf8');
  process.exit(0);
}

if (bin === 'pnpm' && argv[0] === 'exec' && argv[2] === '--version') {
  const tool = argv[1];
  if ((cfg.failCallableTools || []).includes(tool)) {
    console.error('ERR_TOOL_UNAVAILABLE: ' + tool);
    process.exit(1);
  }
  console.log(tool + ' 0.0.0-stub');
  process.exit(0);
}

if (bin === 'uv' && argv[0] === 'run' && argv[1] === '--no-sync' && argv[3] === '--version') {
  const tool = argv[2];
  if ((cfg.failCallableTools || []).includes(tool)) {
    console.error('error: Failed to spawn: ' + tool);
    process.exit(1);
  }
  console.log(tool + ' 0.0.0-stub');
  process.exit(0);
}

if (bin === 'pnpm' && argv[0] === 'run') {
  const slot = argv[1];
  if (slot === 'test' && cfg.vitestNoTests) {
    console.log('No test files found, exiting with code 1');
    process.exit(1);
  }
  if ((cfg.failBaselineSlots || []).includes(slot)) {
    console.error('baseline check failed for ' + slot);
    process.exit(1);
  }
  console.log('pnpm run ' + slot + ': ok');
  process.exit(0);
}

if (bin === 'uv' && argv[0] === 'run' && argv[1] === '--no-sync') {
  const tool = argv[2];
  if (tool === 'pytest' && cfg.pytestExit5) {
    console.log('collected 0 items');
    process.exit(5);
  }
  if ((cfg.failBaselineSlots || []).includes(tool)) {
    console.error('uv baseline failed for ' + tool);
    process.exit(1);
  }
  console.log('uv run --no-sync ' + tool + ': ok');
  process.exit(0);
}

console.error('unexpected stub invocation: ' + bin + ' ' + JSON.stringify(argv));
process.exit(2);
`;
  fs.writeFileSync(runnerPath, runnerCode, 'utf8');

  for (const bin of ['pnpm', 'uv']) {
    const cmdContent = `@echo off\r\n"${process.execPath}" "${runnerPath}" "${bin}" %*\r\n`;
    fs.writeFileSync(path.join(stubDir, `${bin}.cmd`), cmdContent, 'utf8');
    const shContent = `#!/bin/sh\nexec "${process.execPath}" "${runnerPath}" "${bin}" "$@"\n`;
    const shPath = path.join(stubDir, bin);
    fs.writeFileSync(shPath, shContent, 'utf8');
    if (!IS_WINDOWS) fs.chmodSync(shPath, 0o755);
  }

  const env = { ...process.env };
  const currentPath = env.PATH ?? env.Path ?? '';
  const nextPath = `${stubDir}${path.delimiter}${currentPath}`;
  env.PATH = nextPath;
  if (Object.hasOwn(env, 'Path')) env.Path = nextPath;
  return { dir: stubDir, callsPath, env };
}

function readStubCalls(stubDir) {
  const raw = fs.readFileSync(path.join(stubDir, 'calls.jsonl'), 'utf8').trim();
  if (!raw) return [];
  return raw.split(/\r?\n/).map((line) => JSON.parse(line));
}

// ---------------------------------------------------------------------------
// 装配：先做第 1 步的包检查，再按 SKILL.md 第 5 步由 setup_helper 管线驱动执行
// ---------------------------------------------------------------------------

/**
 * 对工作区里的目标仓执行一遍装配。pass 用作 artifacts 子目录名，
 * 每一遍都重新取基线与执行记录（不允许覆盖）。
 * 包检查没通过时在写任何文件之前返回，record.stoppedAt 为 'package-check'；
 * 随后运行 preflight 并断言通过（preflight 阻断分支由 test_setup_helper_preflight_scan.mjs 覆盖）。
 */
function install(
  workspace,
  pass,
  {
    recipes = undefined,
    installPolicy = 'run',
    testBaseline = 'run',
    stubConfig = {},
    scanItems = null,
    artifactsConfig = undefined,
    rollbackOut = null
  } = {}
) {
  const { assumed, step3_answers: step3 } = workspace.answers;
  const residentEntry = assumed.resident_entry;
  const record = {
    preflight: null,
    facts: null,
    readback: null,
    normalizedAnswers: null,
    manifest: {},
    writes: {},
    artifactsRegister: null,
    seeds: {},
    activation: {},
    provision: null,
    execution: null,
    stubCalls: [],
    honestyReport: '',
    stoppedAt: null
  };

  // 第 1 步包完整性检查：在 skill 目录里运行，退出码非 0 时立即停止、不写入任何文件。
  record.packageCheck = runSkillScript(workspace, 'package_manifest.mjs', ['check'], { cwd: workspace.skill });
  if (record.packageCheck.status !== 0) {
    record.stoppedAt = 'package-check';
    return record;
  }
  const artifacts = path.join(workspace.artifacts, pass);
  fs.mkdirSync(artifacts);

  // 第 1 步前置双检（preflight）：只读核查目录、Git 仓、包完整性与前置常驻条件。
  const preflightFile = path.join(artifacts, 'preflight.json');
  runSkillScript(workspace, 'setup_helper.mjs', ['preflight', '--cwd', workspace.repo, '--out', preflightFile], {
    cwd: workspace.repo,
    expect: [0]
  });
  record.preflight = JSON.parse(fs.readFileSync(preflightFile, 'utf8'));
  assert.equal(record.preflight.schema, 'lazypack-preflight/1');
  assert.equal(record.preflight.ok, true, `preflight 应通过：${JSON.stringify(record.preflight.blockingReasons)}`);

  // 写前基线（仅传入由 managed_blocks.mjs 核验的产物，不包含第 5.6 步独立管理的 docs/ARTIFACTS.md）。
  const managedPaths = [...LAYER0.map((item) => item.path), residentEntry];
  assert.ok(!managedPaths.includes('docs/ARTIFACTS.md'));
  const baseline = path.join(artifacts, 'baseline.json');
  managedBlocks(workspace, [
    'snapshot',
    '--cwd',
    workspace.repo,
    '--files-json',
    writeArtifact(artifacts, 'files.json', managedPaths),
    '--out',
    baseline
  ]);

  // 第 2 步只读扫描与状态读回。
  const factsFile = path.join(artifacts, 'facts.json');
  const readbackFile = path.join(artifacts, 'readback.json');
  const scanArgs = ['scan', '--cwd', workspace.repo, '--out', factsFile, ...(scanItems ? ['--items', scanItems] : [])];
  runSkillScript(workspace, 'setup_helper.mjs', scanArgs, { cwd: workspace.repo, expect: [0] });
  runSkillScript(workspace, 'setup_helper.mjs', ['readback', '--cwd', workspace.repo, '--out', readbackFile], { cwd: workspace.repo, expect: [0] });
  record.facts = JSON.parse(fs.readFileSync(factsFile, 'utf8'));
  record.readback = JSON.parse(fs.readFileSync(readbackFile, 'utf8'));

  // 第 3 步回答归一：直接从夹具 step3_answers 由管线确定性归一出 lazypack-answers/1。
  const rawAnswersInput = structuredClone(workspace.answers);
  rawAnswersInput.origin = 'preset';
  rawAnswersInput.step3_answers['3.B.preset'] = {
    ...step3['3.B.preset'],
    newProject: false,
    installPolicy,
    testBaseline
  };
  rawAnswersInput.step3_answers.setup = {
    residentEntry,
    ...(recipes ? { recipes } : {}),
    ...(artifactsConfig ? { artifacts: artifactsConfig } : {})
  };
  const rawAnswersFile = writeArtifact(artifacts, 'raw-answers.json', rawAnswersInput);
  const answersFile = path.join(artifacts, 'answers.json');
  runSkillScript(
    workspace,
    'setup_helper.mjs',
    ['normalize-answers', '--cwd', workspace.repo, '--answers', rawAnswersFile, '--facts', factsFile, '--readback', readbackFile, '--out', answersFile],
    { cwd: workspace.repo, expect: [0] }
  );
  record.normalizedAnswers = JSON.parse(fs.readFileSync(answersFile, 'utf8'));
  assert.equal(record.normalizedAnswers.schema, 'lazypack-answers/1');
  assert.equal(record.normalizedAnswers.origin, 'preset');
  assert.equal(record.normalizedAnswers.presetSourceNotice, '回答来自预置文件');

  const planFile = path.join(artifacts, 'setup-plan.json');
  runSkillScript(workspace, 'setup_helper.mjs', [
    'plan', '--cwd', workspace.repo, '--facts', factsFile, '--readback', readbackFile, '--answers', answersFile, '--out', planFile
  ], { cwd: workspace.repo, expect: [0] });
  const setupPlan = JSON.parse(fs.readFileSync(planFile, 'utf8'));
  record.render = runSkillScript(workspace, 'setup_helper.mjs', ['render', '--plan', planFile], { cwd: workspace.repo, expect: [0] });
  record.plan = setupPlan;

  const stubs = makeToolStubs(path.join(artifacts, 'stubs'), stubConfig);
  const execFile = path.join(artifacts, 'execution.json');
  const executeArgs = [
    'execute', '--cwd', workspace.repo, '--plan', planFile, '--approved-fp', setupPlan.planFp, '--baseline', baseline, '--execution-out', execFile,
    ...(rollbackOut ? ['--rollback-out', rollbackOut] : [])
  ];
  const execution = runSkillScript(workspace, 'setup_helper.mjs', executeArgs, { cwd: workspace.repo, env: stubs.env, expect: [0] });
  const executionResult = lastJsonLine(execution.stdout);
  assert.ok(executionResult, 'setup_helper execute 应输出 JSON 结果');
  assert.equal(executionResult.status, 'applied', 'setup_helper execute 状态应为 applied');
  assert.ok(fs.existsSync(execFile), 'execute --execution-out 应写出执行记录文件');
  record.execution = JSON.parse(fs.readFileSync(execFile, 'utf8'));
  record.provision = executionResult.provision ?? null;
  record.stubCalls = readStubCalls(stubs.dir);

  for (const action of executionResult.actions) {
    if (action.action === 'manifest-init' || action.action === 'manifest-patch') record.manifest[action.path] = action.status;
    else if (action.action === 'managed-block-write') record.writes[action.path] = action.status;
    else if (action.action === 'artifacts-register-write') record.artifactsRegister = action.status;
    else if (action.action === 'seed-copy-if-absent' || action.action === 'directory-create-if-absent') record.seeds[action.path] = action.action === 'seed-copy-if-absent' && action.status === 'created' ? 'copied' : action.status;
    // SKILL.md 第 6 步与 changelog-tool.md 约定用 exists-kept 表示既有 CHANGELOG 原位保留
    else if (action.action === 'changelog-init-if-absent') record.changelogInit = action.status === 'created' ? 'created' : 'exists-kept';
    // 第 5 步第 8 项：生效动作由 execute 按计划执行；set 表示写入并读回，already-set 表示值已正确、没有写。
    else if (action.action === 'git-config-set' || action.action === 'chmod-exec') record.activation[action.action] = action.status;
  }
  record.artifactStates = Object.fromEntries(
    RESIDENT_DEPENDENCIES.map((item) => [item.path, sampleArtifactState(workspace.repo, item.path, item.block)])
  );

  // 第 5 步第 8 项与末尾的最终产物检查：生效配置、可执行位、登记册与 Step 5.1–5.4 执行记录由 verify 联合收口。
  const resultFile = path.join(artifacts, 'result.json');
  record.verify = runSkillScript(workspace, 'setup_helper.mjs', [
    'verify', '--cwd', workspace.repo, '--plan', planFile, '--baseline', baseline, '--execution', execFile, '--out', resultFile
  ], { cwd: workspace.repo });
  record.result = fs.existsSync(resultFile) ? JSON.parse(fs.readFileSync(resultFile, 'utf8')) : null;
  record.resultFile = fs.existsSync(resultFile) ? resultFile : null;
  record.planFile = planFile;
  record.preflightFile = preflightFile;
  if (record.result) {
    const reportFile = path.join(artifacts, 'report.md');
    runSkillScript(
      workspace,
      'setup_helper.mjs',
      [
        'report', '--result', resultFile, '--plan', planFile, '--preflight', preflightFile,
        ...(rollbackOut && fs.existsSync(rollbackOut) ? ['--rollback', rollbackOut] : []),
        '--out', reportFile
      ],
      { cwd: workspace.repo, expect: [0] }
    );
    record.honestyReport = fs.readFileSync(reportFile, 'utf8');
  }
  record.managedPaths = managedPaths;
  return record;
}

// ---------------------------------------------------------------------------
// 断言用的辅助
// ---------------------------------------------------------------------------

/**
 * 目标仓的文件清单，用来判断原样重跑动过什么。
 * 工作树里每个文件记字节摘要和修改时间，POSIX 上再记权限位（Windows 上不记）；
 * 目录只记存在。.git 目录里只记 .git/config，字节与修改时间都记：
 * 生效配置先读后写，值已正确的重跑不会再碰这个文件。
 */
function describeTree(repo) {
  const sha256 = (file) => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
  const tree = {};
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const abs = path.join(dir, entry.name);
      const rel = path.relative(repo, abs).split(path.sep).join('/');
      if (rel === '.git') {
        continue;
      }
      if (entry.isDirectory()) {
        tree[`${rel}/`] = 'dir';
        walk(abs);
      } else {
        const stat = fs.statSync(abs, { bigint: true });
        const mode = IS_WINDOWS ? '' : ` mode=${(Number(stat.mode) & 0o777).toString(8)}`;
        tree[rel] = `sha256=${sha256(abs)} mtime=${stat.mtimeNs}${mode}`;
      }
    }
  };
  walk(repo);
  const configStat = fs.statSync(path.join(repo, '.git', 'config'), { bigint: true });
  tree['.git/config'] = `sha256=${sha256(path.join(repo, '.git', 'config'))} mtime=${configStat.mtimeNs}`;
  return tree;
}

/** 解析工具输出的最后一行 JSON；解析不了时返回 null。 */
function lastJsonLine(text) {
  const line = text.trim().split('\n').pop() ?? '';
  try {
    return JSON.parse(line);
  } catch {
    return null;
  }
}

/**
 * 断言包内 verify 入口写出的验证结果：托管块与 Hook 静态验收通过，
 * Hook 运行时不实跑并写明原因（runtimeReason），每个动作的落盘终态相符。
 */
function assertVerified(record, outcome, hookMode, runtimeReason, { extraCheckIds = [] } = {}) {
  assert.equal(record.verify.status, 0, `setup_helper.mjs verify 应通过：${record.verify.stdout}${record.verify.stderr}`);
  const report = record.result;
  assert.equal(report.schema, 'lazypack-result/1');
  assert.equal(report.planFp, record.plan.planFp);
  assert.equal(report.answersOrigin, 'preset');
  assert.equal(report.outcome, outcome, `验证结果 outcome 应为 ${outcome}：${JSON.stringify(report.checks)}`);
  assert.deepEqual(report.checks.map((check) => check.id), ['managed-blocks', 'hook-static', 'hook-runtime', ...extraCheckIds]);
  const blocks = report.checks.find((check) => check.id === 'managed-blocks');
  assert.equal(blocks.ran, true);
  assert.equal(blocks.status, 'passed', JSON.stringify(blocks.failures));
  assert.equal(blocks.files, record.managedPaths.length);
  assert.deepEqual(blocks.failures, []);
  const hookStatic = report.checks.find((check) => check.id === 'hook-static');
  assert.equal(hookStatic.ran, true);
  assert.equal(hookStatic.status, 'passed', `${hookStatic.code}：${hookStatic.detail}`);
  assert.equal(hookStatic.code, 'CONFIGURED_STATIC_ONLY');
  assert.equal(hookStatic.mode, hookMode);
  assert.equal(hookStatic.executableBit, IS_WINDOWS ? 'skipped-windows' : 'verified');
  const hookRuntime = report.checks.find((check) => check.id === 'hook-runtime');
  assert.equal(hookRuntime.ran, false, '净室测试不实跑 Hook');
  assert.match(hookRuntime.reason, runtimeReason);
  assert.ok(report.actions.every((action) => action.ok), `每个动作的落盘终态应相符：${JSON.stringify(report.actions)}`);
  assert.ok(record.honestyReport.includes('回答来自预置文件'), '第 6 步诚实完成报告应显式标出回答来自预置文件');
  assert.ok(record.honestyReport.includes('`hook-runtime`'), '第 6 步诚实完成报告不应省略未实跑的 hook-runtime 项');
  assert.ok(record.honestyReport.includes(`\`${outcome}\``), `第 6 步诚实完成报告应如实报告 outcome=${outcome}`);
}

// ---------------------------------------------------------------------------
// 用例
// ---------------------------------------------------------------------------

for (const fixtureName of ['ts-new', 'py-new', 'mixed-language', 'doc-stale']) {
  test(`${fixtureName}：只用拷出的 skill 完成装配，产物通过核验，原样重跑不改工作树`, (t) => {
    const workspace = makeWorkspace(t, fixtureName);
    const { assumed, step3_answers: answers } = workspace.answers;
    const hookFile = path.join(workspace.repo, '.githooks', 'pre-commit');
    const residentEntry = assumed.resident_entry;
    const residentBefore = fs.readFileSync(path.join(workspace.fixtureRepo, residentEntry));

    const first = install(workspace, 'pass-1', { stubConfig: fixtureName === 'py-new' ? { pytestExit5: true } : {} });

    assert.equal(
      first.packageCheck.status,
      0,
      `拷出的 skill 应通过包检查：${first.packageCheck.stdout}${first.packageCheck.stderr}`
    );
    assert.equal(first.stoppedAt, null);

    // pre-commit hook：存在、第一行是 shebang、POSIX 上有可执行位。
    assert.ok(fs.statSync(hookFile).isFile(), 'pre-commit hook 应存在且是普通文件');
    const hookBytes = fs.readFileSync(hookFile);
    assert.equal(hookBytes.subarray(0, hookBytes.indexOf(0x0a) + 1).toString('utf8'), '#!/bin/sh\n');
    assert.ok(!hookBytes.includes(0x0d), 'pre-commit hook 全文应只有 LF');
    if (!IS_WINDOWS) {
      assert.equal(fs.statSync(hookFile).mode & 0o111, 0o111, 'pre-commit hook 应有可执行位');
    }
    assert.equal(
      run('git', ['-C', workspace.repo, 'config', '--get', 'core.hooksPath'], { expect: [0] }).stdout.trim(),
      '.githooks'
    );
    // 第 5 步第 8 项由计划动作执行：首遍写入并读回，确认清单里列出它们。
    const hooksPathAction = first.plan.actions.find((action) => action.action === 'git-config-set');
    assert.equal(hooksPathAction.effect, 'apply');
    assert.equal(first.activation['git-config-set'], 'set');
    if (IS_WINDOWS) {
      assert.equal(first.plan.actions.some((action) => action.action === 'chmod-exec'), false, 'Windows 不生成 chmod-exec');
    } else {
      assert.equal(first.activation['chmod-exec'], 'set');
    }
    assert.match(first.render.stdout, /- Git 本地配置 core\.hooksPath=\.githooks（当前 未设置，写入后读回核对）/);

    assert.match(first.render.stdout, new RegExp(`计划指纹：${first.plan.planFp}`), '首遍 render 应输出确认清单');

    // 第 5 步第 1–4 项实跑证据：manifest 补齐、单次批量依赖安装、逐项可调用核验与只读基线结果。
    const presetId = answers['3.B.preset'].id;
    const unitCommands = presetUnitCommands(workspace, presetId);
    const installCall = first.stubCalls.filter((call) => (call.bin === 'pnpm' || call.bin === 'uv') && call.argv[0] === 'add');
    assert.equal(installCall.length, 1, `${fixtureName} 首遍应恰有 1 次去重批量安装调用`);
    if (presetId === 'ts-biome-vitest') {
      assert.equal(first.manifest['package.json'], 'patched', `${fixtureName} 应补齐 package.json`);
      assert.equal(first.manifest['pnpm-workspace.yaml'], 'created', `${fixtureName} 应创建单包防护 pnpm-workspace.yaml`);
      const pkgAfter = JSON.parse(fs.readFileSync(path.join(workspace.repo, 'package.json'), 'utf8'));
      const pkgBefore = JSON.parse(fs.readFileSync(path.join(workspace.fixtureRepo, 'package.json'), 'utf8'));
      assert.equal(pkgAfter.name, pkgBefore.name, 'package.json 既有字段应保留');
      assert.equal(
        fs.readFileSync(path.join(workspace.repo, 'pnpm-workspace.yaml'), 'utf8'),
        'verifyDepsBeforeRun: error\n'
      );
      if (fixtureName === 'mixed-language') {
        assert.deepEqual(installCall[0].argv, ['add', '-D', '@biomejs/biome@2.5.12']);
        assert.deepEqual(pkgAfter.scripts.lint, pkgBefore.scripts.lint, 'mixed-language 既有 scripts.lint 应保留');
        assert.equal(pkgAfter.scripts.format, 'biome format src');
      } else {
        assert.equal(first.manifest['tsconfig.json'], 'preserved', `${fixtureName} 既有 tsconfig.json 应原位保留`);
        assert.ok(installCall[0].argv.includes('@types/node@^24.0.0'), 'Windows/POSIX 下 @types/node@^24.0.0 的 ^ 必须原样传达');
        assert.equal(installCall[0].argv.length, 7);
      }
    } else {
      assert.equal(first.manifest['pyproject.toml'], 'preserved', 'py-new 既有 pyproject.toml 应原位保留');
      assert.deepEqual(installCall[0].argv, ['add', '--dev', 'ruff', 'ty', 'pytest']);
    }

    const callableCalls = presetId === 'ts-biome-vitest'
      ? first.stubCalls.filter((call) => call.bin === 'pnpm' && call.argv[0] === 'exec' && call.argv[2] === '--version').map((call) => call.argv[1])
      : first.stubCalls.filter((call) => call.bin === 'uv' && call.argv[0] === 'run' && call.argv[1] === '--no-sync' && call.argv[3] === '--version').map((call) => call.argv[2]);
    const expectedCallable = presetId === 'python-uv-ruff'
      ? ['ruff', 'ty', 'pytest']
      : fixtureName === 'mixed-language'
        ? ['biome']
        : ['biome', 'tsc', 'vitest'];
    assert.deepEqual(callableCalls, expectedCallable, `${fixtureName} 应按去重工具顺序完成可调用核验`);

    const baselineCalls = presetId === 'ts-biome-vitest'
      ? first.stubCalls.filter((call) => call.bin === 'pnpm' && call.argv[0] === 'run').map((call) => call.argv[1])
      : first.stubCalls.filter((call) => call.bin === 'uv' && call.argv[0] === 'run' && call.argv[1] === '--no-sync' && call.argv[3] !== '--version').map((call) => call.argv.slice(2).join(' '));
    const expectedBaseline = presetId === 'python-uv-ruff'
      ? ['ruff format --check', 'ruff check --no-fix', 'ty check', 'pytest']
      : fixtureName === 'mixed-language'
        ? ['format']
        : ['format', 'lint', 'type', 'test'];
    assert.deepEqual(baselineCalls, expectedBaseline, `${fixtureName} 应按已采纳槽位完成只读基线检查`);

    // Hook 里的槽位状态、命令和出处行：既有扫描槽保留既有命令与出处，空槽由管线 Step 5.1–5.4 真实产出。
    const hookText = hookBytes.toString('utf8');
    const expectedSlots = fixtureName === 'mixed-language'
      ? {
          format: { state: 'wired', command: unitCommands.format, provenance: 'wired:preset:recommended' },
          lint: { state: 'wired', command: 'pnpm run lint', provenance: 'wired:existing:pre-existing' },
          test: { state: 'wired', command: 'pnpm test', provenance: 'wired:existing:pre-existing' },
          type: { state: 'wired', command: 'pnpm run type', provenance: 'wired:existing:pre-existing' }
        }
      : Object.fromEntries(SLOTS.map((slot) => [slot, {
          state: 'wired',
          command: unitCommands[slot],
          provenance: 'wired:preset:recommended'
        }]));
    for (const slot of SLOTS) {
      const { state, command } = expectedSlots[slot];
      assert.ok(hookText.includes(`${slot.toUpperCase()}_STATUS='${state}'\n`), `${slot} 槽位状态应写进 Hook`);
      assert.ok(hookText.includes(`${slot.toUpperCase()}_CMD='${command}'\n`), `${slot} 槽位命令应写进 Hook`);
    }
    const presetVersion = /^version: (\S+)\s*$/m.exec(readSkillText(workspace, 'presets', `${presetId}.md`))?.[1];
    assert.ok(presetVersion, '配方卡应带 version');
    const provenanceLine =
      `# lazypack:preset id=${presetId} version=${presetVersion} ` +
      PROVENANCE_SLOTS.map((slot) => `${slot}=${expectedSlots[slot].provenance}`).join(' ');
    assert.deepEqual(
      hookText.split('\n').filter((line) => line.startsWith('# lazypack:preset')),
      [provenanceLine],
      'Hook 应恰有一行出处行，且四个槽位的出处都与管线真实核验后的槽状态一致'
    );
    if (fixtureName === 'py-new') {
      const testSlot = first.result.slots.find((slot) => slot.slot === 'test');
      assert.equal(testSlot.state, 'wired', 'pytest 退出码 5 只反映尚无测试，不把槽位标成未接线');
      assert.equal(testSlot.baseline.status, 'failed (no tests collected)');
      assert.ok(first.honestyReport.includes('正常收集且无用例（exit=5）'), 'py-new 完成报告应如实反映 pytest=5');
    }

    if (fixtureName === 'mixed-language') {
      assert.ok(fs.existsSync(path.join(workspace.repo, 'pyproject.toml')), '混合语言夹具应保留 Python 清单');
      assert.ok(fs.existsSync(path.join(workspace.repo, 'python_app', 'main.py')), '混合语言夹具应保留 Python 入口');
      assert.ok(fs.existsSync(path.join(workspace.repo, 'src', 'index.ts')), '混合语言夹具应保留 TypeScript 入口');
      assert.equal(
        hookText.split('\n').filter((line) => line.startsWith('# lazypack:preset')).length,
        1,
        '净室装配的混合语言夹具仍只写单配方出处行，单配方格式不应提前升级'
      );
      const rb = JSON.parse(runSkillScript(workspace, 'setup_helper.mjs', ['readback', '--cwd', workspace.repo], { cwd: workspace.repo, expect: [0] }).stdout);
      assert.equal(rb.facts.find((fact) => fact.kind === 'hook-managed-block').value.state, 'valid');
    }
    if (fixtureName === 'doc-stale') {
      const releaseAfter = fs.readFileSync(path.join(workspace.repo, 'RELEASE.md'));
      const releaseFixture = fs.readFileSync(path.join(workspace.fixtureRepo, 'RELEASE.md'));
      assert.ok(releaseAfter.equals(releaseFixture), '既有无标记 RELEASE.md 应保持 PAUSE 逐字节不变');
      assert.ok(!releaseAfter.toString('utf8').includes('lazypack:start'), 'PAUSE 的 RELEASE.md 不得被追加托管块');
      assert.ok(fs.existsSync(path.join(workspace.repo, 'docs', 'README.md')), '过时文档夹具的文档目录应保留');
      assert.ok(first.honestyReport.includes('RELEASE.md') && first.honestyReport.includes('保持受保护原样'), 'doc-stale 完成报告应说明 RELEASE.md 受保护原样');
    }

    // 托管产物：新文件走 create，已有的常驻入口走 append 且块外字节不变；独立无标记文件保持 PAUSE 跳过写入。
    const expectedWrites = {};
    for (const item of LAYER0) {
      if (fixtureName === 'doc-stale' && item.path === 'RELEASE.md') continue;
      expectedWrites[item.path] = fs.existsSync(path.join(workspace.fixtureRepo, ...item.path.split('/'))) ? 'append' : 'create';
    }
    expectedWrites[residentEntry] = 'append';
    assert.deepEqual(first.writes, expectedWrites);
    assertVerified(first, 'partial', 'new', /未实跑/);
    for (const rel of first.managedPaths) {
      if (fixtureName === 'doc-stale' && rel === 'RELEASE.md') continue;
      const text = fs.readFileSync(path.join(workspace.repo, ...rel.split('/')), 'utf8');
      assert.doesNotMatch(text, /__[A-Z][A-Z0-9_]*__/, `${rel} 不应残留占位符`);
    }
    const residentAfter = fs.readFileSync(path.join(workspace.repo, residentEntry));
    assert.ok(
      residentAfter.subarray(0, residentBefore.length).equals(residentBefore),
      `${residentEntry} 原有内容应逐字节保留在托管块之前`
    );

    // 常驻入口的指针行跟随依赖的真实状态：登记册没写，PAUSE 产物省略指针。
    const expectedStates = {
      'CODING_STANDARDS.md': 'managed',
      'RELEASE.md': fixtureName === 'doc-stale' ? 'paused' : 'managed',
      'docs/ARTIFACTS.md': 'missing',
      'docs/agents/roles.md': 'managed'
    };
    assert.deepEqual(first.artifactStates, expectedStates);
    const residentText = residentAfter.toString('utf8');
    assert.ok(residentText.includes(ROLES_POINTER), '常驻入口应带角色指针行');
    assert.ok(!residentText.includes('docs/ARTIFACTS.md'), '登记册未生成时常驻入口不应指向它');
    assert.equal(residentText.includes('RELEASE.md'), fixtureName !== 'doc-stale', 'PAUSE 的 RELEASE.md 不应写入常驻指针');
    assert.ok(
      readSkillText(workspace, 'references', 'managed-blocks.md').includes(`\`${ROLES_POINTER}\``),
      '测试里的角色指针行文字应与 references/managed-blocks.md 规定的一致'
    );

    // 留存：角色文件里有留存段落，种子与入口跟随第 3 步的选择。
    const selected = answers['3.A.retention'].selected;
    const rolesText = fs.readFileSync(path.join(workspace.repo, 'docs', 'agents', 'roles.md'), 'utf8');
    assert.match(rolesText, /## 3\. 规划者访谈与碎片想法留存指引\n\n> [^\n]+\n\n\S/);
    assert.equal(fs.existsSync(path.join(workspace.repo, 'docs', 'ideas', 'inbox.md')), selected.includes('ideas'));
    assert.equal(fs.existsSync(path.join(workspace.repo, 'docs', 'interviews')), selected.includes('minutes'));

    // 非受管种子。
    for (const seed of SEED_COPIES) {
      assert.equal(first.seeds[seed.path], 'copied');
      assert.ok(
        fs
          .readFileSync(path.join(workspace.repo, ...seed.path.split('/')))
          .equals(fs.readFileSync(path.join(workspace.skill, 'templates', seed.template))),
        `${seed.path} 应与模板逐字节相同`
      );
    }
    assert.equal(first.changelogInit, 'created');
    assert.ok(fs.statSync(path.join(workspace.repo, 'CHANGELOG.md')).size > 0, 'CHANGELOG.md 应非空');

    // 原样重跑：render 输出空串（零确认），不触发安装/核验外部命令调用，每份已写入托管产物都是 noop，
    // 种子不覆盖，生效动作记 already-set（先读后写，不碰 .git/config）；工作树与 .git/config 的字节、修改时间都不变。
    const treeBefore = describeTree(workspace.repo);
    const second = install(workspace, 'pass-2', { stubConfig: { failInstall: true, failCallableTools: ['biome', 'tsc', 'vitest', 'ruff', 'ty', 'pytest'] } });
    assert.equal(second.render.stdout, '', '未变更重跑 render 应输出空串（零确认）');
    assert.deepEqual(second.stubCalls, [], '重跑不应再调用依赖安装、可调用核验或基线命令');
    assert.deepEqual(
      second.writes,
      Object.fromEntries(Object.keys(first.writes).map((rel) => [rel, 'noop']))
    );
    assert.ok(
      Object.values(second.seeds).every((action) => action === 'preserved'),
      `重跑时种子应全部原位保留：${JSON.stringify(second.seeds)}`
    );
    assert.equal(second.changelogInit, 'exists-kept');
    assert.equal(second.plan.actions.find((action) => action.action === 'git-config-set').effect, 'noop');
    assert.equal(second.activation['git-config-set'], 'already-set');
    if (!IS_WINDOWS) assert.equal(second.activation['chmod-exec'], 'already-set');
    assertVerified(second, 'noop', 'existing', /触发条件不满足/);
    assert.deepEqual(describeTree(workspace.repo), treeBefore);
  });
}

test('拷出的 skill 里去掉 Hook 模板的 shebang：包检查拦下并中止，清单一并改过时由 Hook 静态验收拦下', (t) => {
  const workspace = makeWorkspace(t, 'ts-new');
  const templateFile = path.join(workspace.skill, 'templates', 'pre-commit.sh');
  const template = fs.readFileSync(templateFile, 'utf8');
  assert.ok(template.startsWith('#!/bin/sh\n'), 'Hook 模板第一行应是 shebang');
  fs.writeFileSync(templateFile, template.slice('#!/bin/sh\n'.length), 'utf8');

  // 只改模板：清单对不上，包检查失败，装配在写任何文件之前停下。
  const treeBefore = describeTree(workspace.repo);
  const stopped = install(workspace, 'pass-1');
  assert.notEqual(stopped.packageCheck.status, 0, '模板被改后包检查应失败');
  assert.equal(stopped.stoppedAt, 'package-check');
  assert.deepEqual(stopped.writes, {});
  assert.deepEqual(describeTree(workspace.repo), treeBefore, '包检查失败后目标仓不应有任何改动');
  assert.deepEqual(fs.readdirSync(workspace.artifacts), [], '包检查失败后不应取基线');

  // 清单也按改过的模板重新生成：包检查不再能发现，装配继续，由 Hook 静态验收拦下。
  runSkillScript(workspace, 'package_manifest.mjs', ['generate'], { cwd: workspace.skill, expect: [0] });
  const record = install(workspace, 'pass-2');
  assert.equal(record.packageCheck.status, 0, '清单重新生成后包检查应通过');
  assert.equal(record.stoppedAt, null);
  assert.equal(record.writes[HOOK_PATH], 'create');
  assert.notEqual(
    fs.readFileSync(path.join(workspace.repo, '.githooks', 'pre-commit'), 'utf8').split('\n')[0],
    '#!/bin/sh'
  );
  assert.equal(record.verify.status, 1, 'Hook 静态验收失败时 verify 退出 1');
  assert.equal(record.result.outcome, 'blocked');
  const hookStatic = record.result.checks.find((check) => check.id === 'hook-static');
  assert.equal(hookStatic.status, 'failed');
  assert.equal(hookStatic.code, 'WRONG_NEW_SHEBANG');
  assert.equal(record.result.checks.find((check) => check.id === 'managed-blocks').status, 'passed', '托管块本身完好，失败只在 Hook 静态验收');
});

test('步骤覆盖表每一行的编号都出自 SKILL.md，SKILL.md 的每个步骤编号都在表里', () => {
  const skill = fs.readFileSync(path.join(SKILL_SRC, 'SKILL.md'), 'utf8').replace(/\r\n/g, '\n');
  const expected = new Set();
  const withSubItems = new Set();
  for (const match of skill.matchAll(/^#### (\d+)\.([A-Z]) /gm)) {
    expected.add(`${match[1]}.${match[2]}`);
    withSubItems.add(match[1]);
  }
  const stepFive = /^### 第 5 步[^\n]*\n([\s\S]*?)^### 第 6 步/m.exec(skill)?.[1] ?? '';
  for (const match of stepFive.matchAll(/^(\d+)\. \*\*/gm)) {
    expected.add(`5.${match[1]}`);
    withSubItems.add('5');
  }
  for (const match of skill.matchAll(/^### 第 (\d+) 步/gm)) {
    if (!withSubItems.has(match[1])) {
      expected.add(match[1]);
    }
  }
  assert.ok(expected.size >= 16, `应能从 SKILL.md 读出全部步骤编号，实际只有 ${[...expected].join(' ')}`);

  const doc = fs.readFileSync(COVERAGE_DOC, 'utf8').replace(/\r\n/g, '\n');
  const table = /^## 步骤覆盖表\n([\s\S]*?)(?=^## )/m.exec(doc)?.[1] ?? '';
  const firstCells = table
    .split('\n')
    .filter((line) => line.startsWith('|'))
    .map((line) => line.split('|')[1].trim());
  assert.deepEqual(firstCells.slice(0, 2), ['步骤', '---'], '步骤覆盖表应以表头行和分隔行开头');
  const listed = new Set();
  const unknown = [];
  for (const cell of firstCells.slice(2)) {
    if (expected.has(cell)) {
      listed.add(cell);
    } else if (cell !== UNNUMBERED_COVERAGE_ROW) {
      unknown.push(cell);
    }
  }
  assert.deepEqual(unknown, [], '步骤覆盖表里有不是 SKILL.md 步骤编号的行');
  const sorted = (set) => [...set].sort();
  assert.deepEqual(sorted(listed), sorted(expected), 'SKILL.md 的每个步骤编号都应在步骤覆盖表里');
});

test('ts-new 启用 execution-playbooks：净室全管线装配 17 项资产、常驻 +0 字节且重跑零改动', (t) => {
  const wsWithout = makeWorkspace(t, 'ts-new');
  const firstWithout = install(wsWithout, 'pass-1');
  assert.equal(firstWithout.stoppedAt, null);

  const wsWith = makeWorkspace(t, 'ts-new');
  const unit = JSON.parse(fs.readFileSync(path.join(wsWith.skill, 'recipes', 'execution-playbooks.unit.json'), 'utf8'));
  const first = install(wsWith, 'pass-1', { recipes: ['execution-playbooks'] });

  assert.equal(first.packageCheck.status, 0, first.packageCheck.stdout + first.packageCheck.stderr);
  assert.equal(first.stoppedAt, null);
  assertVerified(first, 'partial', 'new', /未实跑/, { extraCheckIds: ['playbooks-static'] });
  assert.equal(first.result.checks.find((c) => c.id === 'playbooks-static').status, 'passed');

  for (const entry of unit.files) {
    assert.equal(first.seeds[entry.target], 'copied', `${entry.target} 应在净室首遍 copied`);
    assert.ok(
      fs.readFileSync(path.join(wsWith.repo, ...entry.target.split('/')))
        .equals(fs.readFileSync(path.join(wsWith.skill, ...entry.source.split('/')))),
      `${entry.target} 应与包内源逐字节相同`
    );
  }
  assert.ok(
    fs.readFileSync(path.join(wsWith.repo, 'AGENTS.md'))
      .equals(fs.readFileSync(path.join(wsWithout.repo, 'AGENTS.md'))),
    '启用 execution-playbooks 对常驻 AGENTS.md 应保持 +0 字节增量'
  );

  const treeBefore = describeTree(wsWith.repo);
  const second = install(wsWith, 'pass-2', { recipes: ['execution-playbooks'] });
  assert.equal(second.render.stdout, '');
  assert.deepEqual(second.stubCalls, []);
  for (const entry of unit.files) {
    assert.equal(second.seeds[entry.target], 'preserved', `${entry.target} 在净室二遍应为 preserved`);
  }
  assert.ok(Object.values(second.seeds).every((action) => action === 'preserved'));
  assertVerified(second, 'noop', 'existing', /触发条件不满足/, { extraCheckIds: ['playbooks-static'] });
  assert.deepEqual(describeTree(wsWith.repo), treeBefore);
});

test('no-install 显式分支：工具已预装时跳过安装并判 wired（partial）；缺失工具时标 install-failed 且 verify 退出 1（blocked）', (t) => {
  const wsWired = makeWorkspace(t, 'ts-new');
  const wiredRun = install(wsWired, 'pass-1', { installPolicy: 'no-install' });
  assert.equal(wiredRun.provision.install.status, 'skipped');
  assert.equal(wiredRun.provision.install.attempts, 0);
  assert.equal(
    wiredRun.stubCalls.some((c) => c.bin === 'pnpm' && c.argv[0] === 'add'),
    false,
    'no-install 分支不得调用 pnpm add'
  );
  assertVerified(wiredRun, 'partial', 'new', /未实跑/);

  const wsMissing = makeWorkspace(t, 'ts-new');
  const blockedRun = install(wsMissing, 'pass-1', {
    installPolicy: 'no-install',
    stubConfig: { failCallableTools: ['biome', 'tsc', 'vitest'] }
  });
  assert.equal(blockedRun.provision.install.status, 'skipped');
  assert.equal(blockedRun.verify.status, 1);
  assert.equal(blockedRun.result.outcome, 'blocked');
  for (const slot of SLOTS) {
    const slotRec = blockedRun.result.slots.find((s) => s.slot === slot);
    assert.equal(slotRec.state, 'install-failed');
    assert.equal(slotRec.command, '');
    assert.equal(slotRec.provenance, 'install-failed:preset:install-error');
    assert.equal(slotRec.baseline.status, 'not-run');
  }
});

test('mixed-language 安装失败：最多重试一次后记 failed 且如实列部分写入残留，既有三槽保持不变', (t) => {
  const ws = makeWorkspace(t, 'mixed-language');
  const failed = install(ws, 'pass-1', {
    stubConfig: { failInstall: true, partialWrite: true }
  });
  assert.equal(failed.stoppedAt, null);
  assert.equal(failed.provision.install.status, 'failed');
  assert.equal(failed.provision.install.attempts, 2, '重试次数上限为 1（共 2 次尝试）');
  assert.equal(failed.provision.install.rollbackClaim, false);
  assert.equal(failed.provision.install.partialWritePossible, true);
  assert.ok(failed.provision.install.residualFiles.includes('pnpm-lock.yaml'), '部分写入残留应如实列出 pnpm-lock.yaml');

  assert.equal(failed.verify.status, 1, '安装失败后 verify 退出 1');
  assert.equal(failed.result.outcome, 'blocked');
  const hookText = fs.readFileSync(path.join(ws.repo, '.githooks', 'pre-commit'), 'utf8');
  assert.ok(hookText.includes("FORMAT_STATUS='install-failed'\n"));
  assert.ok(hookText.includes("FORMAT_CMD=''\n"));
  assert.ok(hookText.includes("LINT_STATUS='wired'\n"));
  assert.ok(hookText.includes("TEST_STATUS='wired'\n"));
  assert.ok(hookText.includes("TYPE_STATUS='wired'\n"));
  assert.ok(
    hookText.includes('format=install-failed:preset:install-error lint=wired:existing:pre-existing test=wired:existing:pre-existing type=wired:existing:pre-existing'),
    'Hook 出处行应将失败接入槽记 install-failed:preset:install-error，并保留既有三槽 wired:existing:pre-existing'
  );
  assert.equal(failed.result.checks.find((c) => c.id === 'managed-blocks').status, 'passed');
  assert.equal(failed.result.checks.find((c) => c.id === 'hook-static').status, 'passed');
  assert.ok(failed.honestyReport.includes('`blocked`'), '安装失败报告应标出 blocked');
  assert.ok(failed.honestyReport.includes('install-failed'), '安装失败报告应标出 install-failed 告警');
  assert.ok(failed.honestyReport.includes('rollbackClaim=false'), '安装失败报告必须声明 rollbackClaim=false');
  assert.ok(failed.honestyReport.includes('pnpm-lock.yaml'), '安装失败报告应如实列出残留文件');

  // 失败恢复闭环（Droid #4）：以健康桩重跑完整 scan -> readback -> plan --readback -> render -> execute -> verify，确认自动恢复为 wired
  const recovered = install(ws, 'pass-2', { stubConfig: {} });
  assert.equal(recovered.stoppedAt, null);
  assert.equal(recovered.provision.install.status, 'installed');
  assert.equal(recovered.provision.install.attempts, 1);
  assert.equal(recovered.provision.callable.biome.ok, true);
  assertVerified(recovered, 'partial', 'existing', /未实跑/);
  const recoveredFormat = recovered.result.slots.find((s) => s.slot === 'format');
  assert.equal(recoveredFormat.state, 'wired');
  assert.equal(recoveredFormat.provenance, 'wired:preset:recommended');
  const recoveredHook = fs.readFileSync(path.join(ws.repo, '.githooks', 'pre-commit'), 'utf8');
  assert.ok(recoveredHook.includes("FORMAT_STATUS='wired'\n"));
  assert.ok(
    recoveredHook.includes('format=wired:preset:recommended lint=wired:existing:pre-existing test=wired:existing:pre-existing type=wired:existing:pre-existing'),
    '恢复重跑后 Hook 应将失败槽位升级为 wired:preset:recommended'
  );
});

test('ts-new 全量 scan --items all：1–10 项全量机器事实经完整管线闭环且重跑零改动', (t) => {
  const ws = makeWorkspace(t, 'ts-new');
  const first = install(ws, 'pass-1', { scanItems: 'all' });
  assert.deepEqual(first.facts.covers, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  assert.ok(first.facts.facts.length > 0 && first.facts.facts.every((fact) => fact.source === 'machine'));
  assert.deepEqual(first.plan.factsCovers, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  assertVerified(first, 'partial', 'new', /未实跑/);

  const treeBefore = describeTree(ws.repo);
  const second = install(ws, 'pass-2', { scanItems: 'all' });
  assert.equal(second.render.stdout, '');
  assertVerified(second, 'noop', 'existing', /触发条件不满足/);
  assert.deepEqual(describeTree(ws.repo), treeBefore);
});

test('ts-new 第 5.6 步 docs/ARTIFACTS.md 受管写入与 Section 3 登记：同轮 4/4 指针生效且重跑零改动', (t) => {
  const ws = makeWorkspace(t, 'ts-new');
  const artifactsConfig = {
    enabled: true,
    section3Entries: [
      {
        kind: 'local-file',
        key: 'src/index.ts',
        zone: '现状与使用说明',
        status: 'current',
        maintainerTrigger: '入口变更时同步更新',
        description: 'TypeScript 示例入口模块'
      }
    ]
  };
  const first = install(ws, 'pass-1', { artifactsConfig });
  assert.equal(first.artifactsRegister, 'create');
  assert.equal(first.artifactStates['docs/ARTIFACTS.md'], 'managed');

  const residentText = fs.readFileSync(path.join(ws.repo, 'AGENTS.md'), 'utf8');
  for (const dep of RESIDENT_DEPENDENCIES) {
    assert.ok(residentText.includes(dep.path), `同轮写入登记册后 AGENTS.md 应含 ${dep.path} 指针`);
  }
  const registerText = fs.readFileSync(path.join(ws.repo, 'docs', 'ARTIFACTS.md'), 'utf8');
  const entryIdx = registerText.indexOf('[src/index.ts](../src/index.ts)');
  const commentIdx = registerText.indexOf('<!-- 示例：');
  assert.ok(entryIdx > 0 && commentIdx > entryIdx, 'Section 3 新建行应插入表尾示例注释之前');
  assertVerified(first, 'partial', 'new', /未实跑/, { extraCheckIds: ['artifacts-register'] });

  const treeBefore = describeTree(ws.repo);
  const second = install(ws, 'pass-2', { artifactsConfig });
  assert.equal(second.artifactsRegister, 'noop');
  assert.equal(second.render.stdout, '');
  assertVerified(second, 'noop', 'existing', /触发条件不满足/, { extraCheckIds: ['artifacts-register'] });
  assert.deepEqual(describeTree(ws.repo), treeBefore);
});

test('ts-new 第 5.9 步会话内三态恢复：干净回滚与残留如实报告、外部手改冲突退出 1 并渲染报告', (t) => {
  // 场景 A：完整装配 + 离线安装桩产生依赖残留后执行 restore
  const wsClean = makeWorkspace(t, 'ts-new');
  const rollbackClean = path.join(wsClean.artifacts, 'rollback-clean.json');
  const agentsBefore = fs.readFileSync(path.join(wsClean.fixtureRepo, 'AGENTS.md'));
  const pkgBefore = fs.readFileSync(path.join(wsClean.fixtureRepo, 'package.json'));
  install(wsClean, 'pass-1', { rollbackOut: rollbackClean });
  assert.ok(fs.existsSync(rollbackClean), 'execute --rollback-out 应写出 rollback.json');
  for (const createdRel of [
    'pnpm-lock.yaml',
    'node_modules',
    'CODING_STANDARDS.md',
    'RELEASE.md',
    'docs/agents/roles.md',
    '.githooks/pre-commit'
  ]) {
    assert.ok(fs.existsSync(path.join(wsClean.repo, createdRel)), `restore 前应确认本轮已创建 ${createdRel}`);
  }

  const restoreCleanOut = path.join(wsClean.artifacts, 'restore-clean.json');
  const restoreCleanRun = runSkillScript(
    wsClean,
    'setup_helper.mjs',
    ['restore', '--cwd', wsClean.repo, '--rollback', rollbackClean, '--out', restoreCleanOut],
    { cwd: wsClean.repo, expect: [0] }
  );
  assert.equal(restoreCleanRun.status, 0);
  const restoreClean = JSON.parse(fs.readFileSync(restoreCleanOut, 'utf8'));
  assert.equal(restoreClean.schema, 'lazypack-restore/1');
  assert.equal(restoreClean.completeRollbackClaim, false, '有外部依赖安装时绝不宣称完全回滚');
  assert.equal(restoreClean.outcome, 'restored-with-residuals');
  assert.equal(restoreClean.gitHooksPath.status, 'restored');
  assert.deepEqual(restoreClean.gitHooksPath.restoredTo, []);
  assert.equal(run('git', ['-C', wsClean.repo, 'config', '--local', '--get-all', 'core.hooksPath'], { expect: [1] }).status, 1);
  assert.ok(
    restoreClean.residualPaths.includes('node_modules'),
    `node_modules 等依赖环境残留不得暴力删除并应如实列入 residualPaths，实际=${JSON.stringify(restoreClean.residualPaths)}`
  );
  assert.equal(fs.existsSync(path.join(wsClean.repo, 'pnpm-lock.yaml')), false, '未经后续修改的新建 pnpm-lock.yaml 应安全删除');
  assert.equal(fs.existsSync(path.join(wsClean.repo, 'node_modules')), true, '依赖缓存目录 node_modules 应保留不被暴力删除');
  assert.ok(fs.readFileSync(path.join(wsClean.repo, 'AGENTS.md')).equals(agentsBefore), 'restore 应原字节还原 AGENTS.md');
  assert.ok(fs.readFileSync(path.join(wsClean.repo, 'package.json')).equals(pkgBefore), 'restore 应原字节还原 package.json');
  for (const removedRel of ['CODING_STANDARDS.md', 'RELEASE.md', 'docs/agents/roles.md', '.githooks/pre-commit', '.githooks']) {
    assert.equal(fs.existsSync(path.join(wsClean.repo, removedRel)), false, `restore 应删除本轮新建产物 ${removedRel}`);
  }

  // 场景 B：写后人工修改受管产物触发三态冲突保护，退出 1 且保留人工修改并进入 report
  const wsConflict = makeWorkspace(t, 'ts-new');
  const rollbackConflict = path.join(wsConflict.artifacts, 'rollback-conflict.json');
  const conflictInstall = install(wsConflict, 'pass-1', { rollbackOut: rollbackConflict });
  const standardsPath = path.join(wsConflict.repo, 'CODING_STANDARDS.md');
  const userEdited = `${fs.readFileSync(standardsPath, 'utf8')}\n<!-- user custom edit -->\n`;
  fs.writeFileSync(standardsPath, userEdited, 'utf8');

  const restoreConflictOut = path.join(wsConflict.artifacts, 'restore-conflict.json');
  const restoreConflictRun = runSkillScript(
    wsConflict,
    'setup_helper.mjs',
    ['restore', '--cwd', wsConflict.repo, '--rollback', rollbackConflict, '--out', restoreConflictOut],
    { cwd: wsConflict.repo, expect: [1] }
  );
  assert.equal(restoreConflictRun.status, 1);
  const restoreConflict = JSON.parse(fs.readFileSync(restoreConflictOut, 'utf8'));
  assert.equal(restoreConflict.outcome, 'partial-conflict');
  assert.equal(restoreConflict.completeRollbackClaim, false);
  assert.equal(fs.readFileSync(standardsPath, 'utf8'), userEdited, '冲突文件必须保持用户后续修改原样');

  const combinedReportOut = path.join(wsConflict.artifacts, 'report-with-restore.md');
  runSkillScript(
    wsConflict,
    'setup_helper.mjs',
    [
      'report', '--result', conflictInstall.resultFile, '--plan', conflictInstall.planFile,
      '--preflight', conflictInstall.preflightFile, '--rollback', rollbackConflict, '--restore', restoreConflictOut,
      '--out', combinedReportOut
    ],
    { cwd: wsConflict.repo, expect: [0] }
  );
  const combinedReport = fs.readFileSync(combinedReportOut, 'utf8');
  assert.ok(combinedReport.includes('partial-conflict'));
  assert.ok(combinedReport.includes('completeRollbackClaim=false'));
});
