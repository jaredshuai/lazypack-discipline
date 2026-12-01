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

function helper(workspace, args, { expect } = {}) {
  const child = spawnSync(process.execPath, [path.join(workspace.skill, 'scripts', 'setup_helper.mjs'), ...args], {
    cwd: workspace.root,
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

test('render 无动作时不输出确认清单，execute 缺参数拒绝，verify 仍未迁入', (t) => {
  const workspace = makeWorkspace(t);
  const { file } = scan(workspace);
  const planned = plan(workspace, file).plan;
  const planFile = path.join(workspace.out, 'plan-no-actions.json');
  fs.writeFileSync(planFile, `${JSON.stringify(planned)}\n`, 'utf8');
  const rendered = helper(workspace, ['render', '--plan', planFile], { expect: EXIT.OK });
  assert.equal(rendered.stdout, '');
  assert.match(helper(workspace, ['execute'], { expect: EXIT.USAGE }).stderr, /--cwd/);
  assert.match(helper(workspace, ['verify'], { expect: EXIT.USAGE }).stderr, /尚未迁入/);
  helper(workspace, ['nope'], { expect: EXIT.USAGE });
});

// ---------------------------------------------------------------------------
function makeSetupWorkspace(t, { scripts = { test: 'node --test' }, judgments = null, setup = {} } = {}) {
  const workspace = makeBareWorkspace(t);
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
  assert.equal('baselineReady' in firstResult, false);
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
  assert.deepEqual(snapshotRepo(workspace), beforeSecond, '幂等二次执行不得改变目标仓字节或目录');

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
