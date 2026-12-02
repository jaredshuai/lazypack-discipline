/**
 * scripts/test_clean_room_install.mjs
 *
 * 净室安装测试（#109）。只把 skills/lazypack-setup/ 拷到系统临时目录，
 * 再把夹具仓库拷到旁边，用拷出的那份 skill 里现有的确定性入口完成装配，
 * 然后断言产物。全程不调用本仓库里 skill 目录以外的任何脚本。
 *
 * 装配由夹具旁的预置回答文件 answers.json 驱动：
 *   - step3_answers 对应 SKILL.md 第 3 步会向用户提的问题；
 *   - assumed 替代真实装配中由探测、安装和 AI 撰写得到的结果。
 *
 * skill 里没有确定性入口的环节，由本文件「胶水」一节的函数代做。
 * 哪些环节是胶水、哪些完全没有覆盖，逐条列在
 * docs/agents/clean-room-install.md。本测试同时核对那张表：每一行的步骤
 * 编号都出自 SKILL.md，SKILL.md 的每个步骤编号也都在表里。
 *
 * 第 5 步第 8 项（core.hooksPath 先读后写、POSIX 可执行位）由 setup_helper.mjs 的计划动作执行；
 * 末尾的最终产物检查调用 setup_helper.mjs verify，断言它写出的验证结果文件。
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

/** 留存维度的默认落点（SKILL.md 第 5 步第 5 项）。 */
const RETENTION_DEFAULT_PATHS = { ideas: 'docs/ideas/inbox.md', minutes: 'docs/interviews' };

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
function run(command, args, { cwd, expect } = {}) {
  const child = spawnSync(command, args, { cwd, encoding: 'utf8', timeout: 60000, windowsHide: true });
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
// 胶水：skill 里没有确定性入口、真实装配中由 AI 按文档手算或手写的环节
// ---------------------------------------------------------------------------

/** 去 BOM 并把 CRLF 规范化为 LF。 */
function normalizeText(text) {
  return text.replace(/^﻿/, '').replace(/\r\n/g, '\n');
}

/** SHA-256 前 16 位小写十六进制。 */
function digest16(data) {
  return createHash('sha256').update(data).digest('hex').slice(0, 16);
}

/** 读取拷出的 skill 里的文本文件。 */
function readSkillText(workspace, ...segments) {
  return fs.readFileSync(path.join(workspace.skill, ...segments), 'utf8');
}

/** 由第 3 步的留存选择得到留存策略字典（references/managed-blocks.md §3.1.1）。 */
function buildRetention(workspace) {
  const { step3_answers: answers, assumed } = workspace.answers;
  const selected = answers['3.A.retention'].selected;
  const dimensions = selected.filter((item) => item !== 'decisions-only').sort();
  for (const dimension of dimensions) {
    assert.ok(dimension in RETENTION_DEFAULT_PATHS, `净室测试不支持留存维度 ${dimension}`);
  }
  const singleModes = { ideas: 'ideas-pool', minutes: 'minutes-only' };
  const mode =
    dimensions.length === 0 ? 'decisions-only' : dimensions.length === 1 ? singleModes[dimensions[0]] : 'hybrid';
  const enabled = (dimension) => dimensions.includes(dimension);
  const paths = {};
  const visibility = {};
  for (const dimension of ['ideas', 'minutes']) {
    paths[dimension] = enabled(dimension) ? RETENTION_DEFAULT_PATHS[dimension] : '';
    visibility[dimension] = enabled(dimension) ? assumed.repo_visibility : 'none';
  }
  paths.raw_qa = '';
  visibility.raw_qa = 'none';
  const retentionSrc = digest16(
    Buffer.from(normalizeText(readSkillText(workspace, 'references', 'retention-sections.md')), 'utf8')
  );
  return { dimensions, mode, paths, retentionSrc, visibility };
}

/** 读取所采纳的配方卡，返回身份、来源摘要和四槽的状态与命令。 */
function buildPreset(workspace) {
  const { step3_answers: answers, assumed } = workspace.answers;
  const chosen = answers['3.B.preset'];
  const card = readSkillText(workspace, 'presets', `${chosen.id}.md`);
  const id = /^id: (\S+)\s*$/m.exec(card)?.[1];
  const version = /^version: (\S+)\s*$/m.exec(card)?.[1];
  assert.equal(id, chosen.id, '配方卡 frontmatter 的 id 应与回答文件选的配方一致');
  assert.ok(version, '配方卡 frontmatter 应带 version');
  const slots = {};
  for (const slot of SLOTS) {
    assert.equal(chosen.slots[slot], 'accept', `净室测试只支持四槽全采纳的夹具，${slot} 不是 accept`);
    const { state, command } = assumed.slot_results[slot];
    assert.ok(
      card.includes(`\`${command}\``),
      `回答文件假定的 ${slot} 命令「${command}」应逐字出现在配方卡 ${chosen.id}.md 里`
    );
    slots[slot] = { state, command, provenance: `${state}:preset:recommended` };
  }
  return { id, version, presetSrc: digest16(Buffer.from(normalizeText(card), 'utf8')), slots };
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

// ---------------------------------------------------------------------------
// 装配：先做第 1 步的包检查，再按 SKILL.md 第 5 步的顺序走一遍；只记录结果，不做断言
// ---------------------------------------------------------------------------

/**
 * 对工作区里的目标仓执行一遍装配。pass 用作 artifacts 子目录名，
 * 每一遍都重新取基线（基线文件不允许覆盖）。
 * 返回各步的结果；快照、写入、留存段落渲染或 CHANGELOG 初始化意外失败时抛错。
 * 包检查没通过时在写任何文件之前返回，record.stoppedAt 为 'package-check'。
 */
function install(workspace, pass, { recipes = undefined } = {}) {
  const { assumed } = workspace.answers;
  const residentEntry = assumed.resident_entry;
  const record = { writes: {}, seeds: {}, activation: {}, stoppedAt: null };

  // 第 1 步里唯一的确定性入口：包完整性检查，在 skill 目录里运行。
  // SKILL.md 规定退出码非 0 时立即停止、不写入任何文件，这里照做。
  record.packageCheck = runSkillScript(workspace, 'package_manifest.mjs', ['check'], { cwd: workspace.skill });
  if (record.packageCheck.status !== 0) {
    record.stoppedAt = 'package-check';
    return record;
  }
  const artifacts = path.join(workspace.artifacts, pass);
  fs.mkdirSync(artifacts);

  // 写前基线。
  const managedPaths = [...LAYER0.map((item) => item.path), residentEntry];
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

  const preset = buildPreset(workspace);
  const retention = buildRetention(workspace);
  const pipelineAnswers = {
    schema: 'lazypack-answers/1',
    origin: 'preset',
    answers: {
      setup: {
        residentEntry,
        retention,
        preset,
        ...(recipes ? { recipes } : {})
      }
    },
    rulings: []
  };
  const factsFile = path.join(artifacts, 'facts.json');
  runSkillScript(workspace, 'setup_helper.mjs', ['scan', '--cwd', workspace.repo, '--out', factsFile], { cwd: workspace.repo, expect: [0] });
  const answersFile = writeArtifact(artifacts, 'answers.json', pipelineAnswers);
  const planFile = path.join(artifacts, 'setup-plan.json');
  runSkillScript(workspace, 'setup_helper.mjs', [
    'plan', '--cwd', workspace.repo, '--facts', factsFile, '--answers', answersFile, '--out', planFile
  ], { cwd: workspace.repo, expect: [0] });
  const setupPlan = JSON.parse(fs.readFileSync(planFile, 'utf8'));
  record.render = runSkillScript(workspace, 'setup_helper.mjs', ['render', '--plan', planFile], { cwd: workspace.repo, expect: [0] });
  record.plan = setupPlan;

  const execution = runSkillScript(workspace, 'setup_helper.mjs', [
    'execute', '--cwd', workspace.repo, '--plan', planFile, '--approved-fp', setupPlan.planFp, '--baseline', baseline
  ], { cwd: workspace.repo, expect: [0] });
  const executionResult = lastJsonLine(execution.stdout);
  assert.ok(executionResult, 'setup_helper execute 应输出 JSON 结果');
  assert.equal(executionResult.status, 'applied', 'setup_helper execute 状态应为 applied');
  for (const action of executionResult.actions) {
    if (action.action === 'managed-block-write') record.writes[action.path] = action.status;
    else if (action.action === 'seed-copy-if-absent' || action.action === 'directory-create-if-absent') record.seeds[action.path] = action.action === 'seed-copy-if-absent' && action.status === 'created' ? 'copied' : action.status;
    // SKILL.md 第 6 步与 changelog-tool.md 约定用 exists-kept 表示既有 CHANGELOG 原位保留
    else if (action.action === 'changelog-init-if-absent') record.changelogInit = action.status === 'created' ? 'created' : 'exists-kept';
    // 第 5 步第 8 项：生效动作由 execute 按计划执行；set 表示写入并读回，already-set 表示值已正确、没有写。
    else if (action.action === 'git-config-set' || action.action === 'chmod-exec') record.activation[action.action] = action.status;
  }
  record.artifactStates = Object.fromEntries(
    RESIDENT_DEPENDENCIES.map((item) => [item.path, sampleArtifactState(workspace.repo, item.path, item.block)])
  );

  // 第 5 步第 8 项与末尾的最终产物检查：生效配置与可执行位已由 execute 按计划动作完成（先读后写），
  // 这里只调用包内 verify 入口收口三项核验，并保留它写出的验证结果文件供断言。
  const resultFile = path.join(artifacts, 'result.json');
  record.verify = runSkillScript(workspace, 'setup_helper.mjs', [
    'verify', '--cwd', workspace.repo, '--plan', planFile, '--baseline', baseline, '--out', resultFile
  ], { cwd: workspace.repo });
  record.result = fs.existsSync(resultFile) ? JSON.parse(fs.readFileSync(resultFile, 'utf8')) : null;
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

    const first = install(workspace, 'pass-1');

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

    // Hook 里的槽位状态、命令和出处行：既有扫描槽保留既有命令与出处，空槽由配方补齐。
    const hookText = hookBytes.toString('utf8');
    const expectedSlots = fixtureName === 'mixed-language'
      ? {
          format: { state: 'wired', command: 'pnpm run format', provenance: 'wired:preset:recommended' },
          lint: { state: 'wired', command: 'pnpm run lint', provenance: 'wired:existing:pre-existing' },
          test: { state: 'wired', command: 'pnpm test', provenance: 'wired:existing:pre-existing' },
          type: { state: 'wired', command: 'pnpm run type', provenance: 'wired:existing:pre-existing' }
        }
      : Object.fromEntries(SLOTS.map((slot) => [slot, {
          state: assumed.slot_results[slot].state,
          command: assumed.slot_results[slot].command,
          provenance: `${assumed.slot_results[slot].state}:preset:recommended`
        }]));
    for (const slot of SLOTS) {
      const { state, command } = expectedSlots[slot];
      assert.ok(hookText.includes(`${slot.toUpperCase()}_STATUS='${state}'\n`), `${slot} 槽位状态应写进 Hook`);
      assert.ok(hookText.includes(`${slot.toUpperCase()}_CMD='${command}'\n`), `${slot} 槽位命令应写进 Hook`);
    }
    const presetId = answers['3.B.preset'].id;
    const presetVersion = /^version: (\S+)\s*$/m.exec(readSkillText(workspace, 'presets', `${presetId}.md`))?.[1];
    assert.ok(presetVersion, '配方卡应带 version');
    const provenanceLine =
      `# lazypack:preset id=${presetId} version=${presetVersion} ` +
      PROVENANCE_SLOTS.map((slot) => `${slot}=${expectedSlots[slot].provenance}`).join(' ');
    assert.deepEqual(
      hookText.split('\n').filter((line) => line.startsWith('# lazypack:preset')),
      [provenanceLine],
      'Hook 应恰有一行出处行，且四个槽位的出处都与解析后的槽计划一致'
    );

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

    // 原样重跑：render 输出空串（零确认），每份已写入托管产物都是 noop，种子不覆盖，
    // 生效动作记 already-set（先读后写，不碰 .git/config）；工作树与 .git/config 的字节、修改时间都不变。
    const treeBefore = describeTree(workspace.repo);
    const second = install(workspace, 'pass-2');
    assert.equal(second.render.stdout, '', '未变更重跑 render 应输出空串（零确认）');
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
  for (const entry of unit.files) {
    assert.equal(second.seeds[entry.target], 'preserved', `${entry.target} 在净室二遍应为 preserved`);
  }
  assert.ok(Object.values(second.seeds).every((action) => action === 'preserved'));
  assertVerified(second, 'noop', 'existing', /触发条件不满足/, { extraCheckIds: ['playbooks-static'] });
  assert.deepEqual(describeTree(wsWith.repo), treeBefore);
});
