/**
 * scripts/test_setup_helper_answers_register.mjs
 *
 * setup 管线第 3 步回答归一（normalize-answers）与第 5.6 步 docs/ARTIFACTS.md
 * 登记册受管写入、写前重读、内存合并、零写入门禁与核验的回归测试。
 * 将 skills/lazypack-setup 拷到系统临时目录运行，零联网、零 Docker。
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
const IS_WINDOWS = process.platform === 'win32';
const EXIT = { OK: 0, ERROR: 1, USAGE: 2, UNSAFE: 3, STALE: 4 };

function makeWorkspace(t, { initGit = true } = {}) {
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'lazypack-ans-reg-')));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const skill = path.join(root, 'lazypack-setup');
  const repo = path.join(root, 'repo');
  const out = path.join(root, 'artifacts');
  fs.cpSync(SKILL_SRC, skill, {
    recursive: true,
    filter: (src) => !/[\\/](node_modules|\.git)([\\/]|$)/.test(src)
  });
  fs.mkdirSync(repo, { recursive: true });
  fs.mkdirSync(out, { recursive: true });
  if (initGit) {
    const g = spawnSync('git', ['init', '--quiet', repo], { cwd: root, encoding: 'utf8', windowsHide: true });
    assert.equal(g.status, 0, g.stderr);
  }
  fs.mkdirSync(path.join(repo, 'docs', 'agents'), { recursive: true });
  fs.writeFileSync(
    path.join(repo, 'docs', 'agents', 'issue-tracker.md'),
    '# Issue Tracker\n\n使用 GitHub Issues 跟踪本仓事项。\n',
    'utf8'
  );
  fs.writeFileSync(
    path.join(repo, 'AGENTS.md'),
    '# Repo\n\n## Agent skills\n\n- 查阅 [issue-tracker.md](docs/agents/issue-tracker.md)。\n',
    'utf8'
  );
  return { root, skill, repo, out };
}

function runHelper(ws, args, { expect = undefined, cwd = ws.root } = {}) {
  const proc = spawnSync(process.execPath, [path.join(ws.skill, 'scripts', 'setup_helper.mjs'), ...args], {
    cwd,
    encoding: 'utf8',
    timeout: 60_000,
    windowsHide: true
  });
  if (proc.error) throw new Error(`setup_helper 无法运行：${proc.error.message}`);
  if (expect !== undefined && proc.status !== expect) {
    throw new Error(`期望退出码 ${expect}，实际 ${proc.status}\nargs: ${args.join(' ')}\nstdout: ${proc.stdout}\nstderr: ${proc.stderr}`);
  }
  return { status: proc.status, stdout: proc.stdout, stderr: proc.stderr };
}

function writeJson(dir, name, obj) {
  const p = path.join(dir, name);
  fs.writeFileSync(p, `${JSON.stringify(obj, null, 2)}\n`, 'utf8');
  return p;
}

const sha256Hex = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

// ---------------------------------------------------------------------------
// 1. 第 3 步回答归一（normalize-answers）
// ---------------------------------------------------------------------------

test('normalize-answers：留存多选/自由文本/混选冲突 pending/decisions-only 与暂不配置区分、预置标记', (t) => {
  const ws = makeWorkspace(t);
  const scanPath = path.join(ws.out, 'facts.json');
  runHelper(ws, ['scan', '--cwd', ws.repo, '--items', 'all', '--out', scanPath], { expect: EXIT.OK });

  // 自由文本 + preset 标记
  const freeRaw = writeJson(ws.out, 'raw-free.json', {
    schema: 'lazypack-answers/1',
    origin: 'preset',
    answers: {
      '3.A.retention': { text: 'ideas，minutes' },
      '3.B.gate_config': '暂不配置'
    }
  });
  const freeNorm = JSON.parse(runHelper(ws, [
    'normalize-answers', '--cwd', ws.repo, '--answers', freeRaw, '--facts', scanPath
  ], { expect: EXIT.OK }).stdout);
  assert.equal(freeNorm.origin, 'preset');
  assert.equal(freeNorm.presetSourceNotice, '回答来自预置文件');
  assert.deepEqual(freeNorm.answers.setup.retention.dimensions, ['ideas', 'minutes']);
  assert.equal(freeNorm.answers.setup.retention.mode, 'hybrid');
  assert.equal(freeNorm.answers.setup.retention.visibility.ideas, 'public-repo');
  assert.equal(freeNorm.normalizedMeta.gateStatus, 'gate-unconfigured');
  assert.equal(freeNorm.answers.setup.hookManager, 'none');

  // 混选冲突：ideas + decisions-only -> pending
  const conflictRaw = writeJson(ws.out, 'raw-conflict.json', {
    schema: 'lazypack-answers/1',
    origin: 'interactive',
    answers: {
      '3.A.retention': { selected: ['ideas', 'decisions-only'] }
    }
  });
  const conflictNorm = JSON.parse(runHelper(ws, [
    'normalize-answers', '--cwd', ws.repo, '--answers', conflictRaw, '--facts', scanPath
  ], { expect: EXIT.OK }).stdout);
  assert.equal(conflictNorm.presetSourceNotice, undefined);
  assert.equal(conflictNorm.answers['3.A.retention'].pending, true);
  assert.equal(conflictNorm.answers.setup.retention.pending, true);
  // 3.C interactive 缺选必须记 pending，不能默认拒绝
  assert.equal(conflictNorm.answers['3.C.ui_recipe'].pending, true);
  assert.equal(conflictNorm.normalizedMeta.uiRecipeStatus, 'pending');

  // decisions-only vs 暂不配置
  const decRaw = writeJson(ws.out, 'raw-dec.json', {
    step3_answers: { '3.A.retention': { text: 'decisions-only' } }
  });
  const decNorm = JSON.parse(runHelper(ws, ['normalize-answers', '--cwd', ws.repo, '--answers', decRaw], { expect: EXIT.OK }).stdout);
  assert.equal(decNorm.answers.setup.retention.mode, 'decisions-only');

  const uncfgRaw = writeJson(ws.out, 'raw-uncfg.json', {
    step3_answers: { '3.A.retention': { text: '暂不配置' } }
  });
  const uncfgNorm = JSON.parse(runHelper(ws, ['normalize-answers', '--cwd', ws.repo, '--answers', uncfgRaw], { expect: EXIT.OK }).stdout);
  assert.equal(uncfgNorm.answers.setup.retention.mode, 'unconfigured');
});

test('normalize-answers：raw_qa 仓外别名 bound/unbound、唯一勾选项回退 pending 与仓内路径 6 项守门', (t) => {
  const ws = makeWorkspace(t);
  const factsPath = path.join(ws.out, 'facts.json');
  runHelper(ws, ['scan', '--cwd', ws.repo, '--items', 'all', '--out', factsPath], { expect: EXIT.OK });
  const publicFacts = JSON.parse(fs.readFileSync(factsPath, 'utf8'));
  // 有 repo-visibility 带 url 字段必须被拒绝
  const urlFacts = structuredClone(publicFacts);
  urlFacts.judgments = [{
    id: 'j-url', about: null, kind: 'repo-visibility', source: 'ai', basis: 'git remote',
    value: { result: 'private-repo', url: 'https://github.com/a/b.git' }
  }];
  const urlFactsFile = writeJson(ws.out, 'facts-url.json', urlFacts);
  const unboundRaw = writeJson(ws.out, 'raw-unbound.json', {
    schema: 'lazypack-answers/1',
    origin: 'interactive',
    answers: {
      '3.A.retention': { selected: ['ideas', 'raw_qa'], rawQaStorage: 'vault:raw-qa', rawQaSessionAuthorized: false }
    }
  });
  runHelper(ws, ['normalize-answers', '--cwd', ws.repo, '--answers', unboundRaw, '--facts', urlFactsFile], { expect: EXIT.ERROR });

  // 1. 仓外别名未授权绑定 -> unbound
  const unboundNorm = JSON.parse(runHelper(ws, [
    'normalize-answers', '--cwd', ws.repo, '--answers', unboundRaw, '--facts', factsPath
  ], { expect: EXIT.OK }).stdout);
  assert.equal(unboundNorm.normalizedMeta.rawQaBinding, 'unbound');
  assert.equal(unboundNorm.answers.setup.retention.visibility.raw_qa, 'private-storage');

  // 2. 仓外别名已授权绑定 -> bound
  const boundRaw = writeJson(ws.out, 'raw-bound.json', {
    schema: 'lazypack-answers/1',
    origin: 'interactive',
    answers: {
      '3.A.retention': { selected: ['raw_qa'], rawQaStorage: 'vault:raw-qa', rawQaSessionAuthorized: true }
    }
  });
  const boundNorm = JSON.parse(runHelper(ws, [
    'normalize-answers', '--cwd', ws.repo, '--answers', boundRaw, '--facts', factsPath
  ], { expect: EXIT.OK }).stdout);
  assert.equal(boundNorm.normalizedMeta.rawQaBinding, 'bound');

  // 3. 唯一勾选 raw_qa 后用户选择不留存 -> 必须 pending（不得静默写成 decisions-only）
  const declinedOnlyRaw = writeJson(ws.out, 'raw-declined-only.json', {
    schema: 'lazypack-answers/1',
    origin: 'interactive',
    answers: {
      '3.A.retention': { selected: ['raw_qa'], rawQaDeclined: true }
    }
  });
  const declinedNorm = JSON.parse(runHelper(ws, [
    'normalize-answers', '--cwd', ws.repo, '--answers', declinedOnlyRaw, '--facts', factsPath
  ], { expect: EXIT.OK }).stdout);
  assert.equal(declinedNorm.answers['3.A.retention'].pending, true);
  assert.match(declinedNorm.answers['3.A.retention'].reason, /不得记为 decisions-only/);

  // 4. 仓内路径在公开仓/未核实私有下被拒绝
  const inRepoRaw = writeJson(ws.out, 'raw-inrepo.json', {
    schema: 'lazypack-answers/1',
    origin: 'interactive',
    answers: {
      '3.A.retention': { selected: ['raw_qa'], rawQaStorage: 'docs/raw-qa' }
    }
  });
  const inRepoPub = JSON.parse(runHelper(ws, [
    'normalize-answers', '--cwd', ws.repo, '--answers', inRepoRaw, '--facts', factsPath
  ], { expect: EXIT.OK }).stdout);
  assert.equal(inRepoPub.answers.setup.retention.pending, true);

  // 5. 写入合法 private-repo judgment
  const privFacts = structuredClone(publicFacts);
  privFacts.judgments = [{
    id: 'j-priv', about: null, kind: 'repo-visibility', source: 'ai', basis: 'gh repo view',
    value: { result: 'private-repo', targets: 1 }
  }];
  const privFactsFile = writeJson(ws.out, 'facts-priv.json', privFacts);

  // 被 .gitignore 忽略的仓内路径拒绝
  fs.writeFileSync(path.join(ws.repo, '.gitignore'), 'docs/raw-qa/\n', 'utf8');
  const ignoredNorm = JSON.parse(runHelper(ws, [
    'normalize-answers', '--cwd', ws.repo, '--answers', inRepoRaw, '--facts', privFactsFile
  ], { expect: EXIT.OK }).stdout);
  assert.equal(ignoredNorm.answers.setup.retention.pending, true);
  assert.match(ignoredNorm.answers['3.A.retention'].reason, /\.gitignore/);

  // Pages 发布源拒绝
  fs.rmSync(path.join(ws.repo, '.gitignore'));
  const pagesRaw = writeJson(ws.out, 'raw-pages.json', {
    schema: 'lazypack-answers/1',
    origin: 'interactive',
    answers: {
      '3.A.retention': { selected: ['raw_qa'], rawQaStorage: 'docs/raw-qa', rawQaInPublishedSite: true }
    }
  });
  const pagesNorm = JSON.parse(runHelper(ws, [
    'normalize-answers', '--cwd', ws.repo, '--answers', pagesRaw, '--facts', privFactsFile
  ], { expect: EXIT.OK }).stdout);
  assert.equal(pagesNorm.answers.setup.retention.pending, true);

  // .git 内部、越界 ../ 与仓根 .、嵌套 .git 与 symlink 拒绝；合法私有仓目录通过并提示 git 历史
  for (const badRawPath of ['.git/raw-qa', '../outside/raw-qa', '.']) {
    const badRaw = writeJson(ws.out, `raw-bad-${badRawPath.replace(/[^a-z0-9]/gi, '_')}.json`, {
      schema: 'lazypack-answers/1',
      origin: 'interactive',
      answers: { '3.A.retention': { selected: ['raw_qa'], rawQaStorage: badRawPath } }
    });
    const badNorm = JSON.parse(runHelper(ws, [
      'normalize-answers', '--cwd', ws.repo, '--answers', badRaw, '--facts', privFactsFile
    ], { expect: EXIT.OK }).stdout);
    assert.equal(badNorm.answers.setup.retention.pending, true, `应拦截仓内非法路径 ${badRawPath}`);
  }

  fs.mkdirSync(path.join(ws.repo, 'nested-sub', '.git'), { recursive: true });
  const nestedNorm = JSON.parse(runHelper(ws, [
    'normalize-answers', '--cwd', ws.repo, '--answers', writeJson(ws.out, 'raw-nested.json', {
      schema: 'lazypack-answers/1',
      origin: 'interactive',
      answers: { '3.A.retention': { selected: ['raw_qa'], rawQaStorage: 'nested-sub/raw-qa' } }
    }), '--facts', privFactsFile
  ], { expect: EXIT.OK }).stdout);
  assert.equal(nestedNorm.answers.setup.retention.pending, true, '嵌套 git 仓库内部目录不可作为 raw_qa');

  const outsideRawDir = path.join(ws.root, 'outside-raw-qa');
  fs.mkdirSync(outsideRawDir, { recursive: true });
  const linkPath = path.join(ws.repo, 'docs', 'raw-qa-link');
  let dirLinkCreated = false;
  try {
    fs.symlinkSync(outsideRawDir, linkPath, IS_WINDOWS ? 'junction' : 'dir');
    dirLinkCreated = true;
  } catch (err) {
    if (err?.code !== 'EPERM') throw err;
  }
  if (dirLinkCreated) {
    const linkNorm = JSON.parse(runHelper(ws, [
      'normalize-answers', '--cwd', ws.repo, '--answers', writeJson(ws.out, 'raw-symlink.json', {
        schema: 'lazypack-answers/1',
        origin: 'interactive',
        answers: { '3.A.retention': { selected: ['raw_qa'], rawQaStorage: 'docs/raw-qa-link' } }
      }), '--facts', privFactsFile
    ], { expect: EXIT.OK }).stdout);
    assert.equal(linkNorm.answers.setup.retention.pending, true, '符号链接或 Junction 路径不可作为 raw_qa');
    fs.rmSync(linkPath, { recursive: true, force: true });
  }

  const validPrivNorm = JSON.parse(runHelper(ws, [
    'normalize-answers', '--cwd', ws.repo, '--answers', inRepoRaw, '--facts', privFactsFile
  ], { expect: EXIT.OK }).stdout);
  assert.equal(validPrivNorm.normalizedMeta.rawQaBinding, 'private-repo');
  assert.equal(validPrivNorm.answers.setup.retention.visibility.raw_qa, 'private-repo');
  assert.ok(validPrivNorm.normalizedMeta.disclosures.some((d) => d.includes('git 历史')));
});

test('normalize-answers：全拒绝 hookManager=none、3.C 非空目录冲突、3.D playbooks、--readback 重跑零提问与输出不覆写输入', (t) => {
  const ws = makeWorkspace(t);
  fs.writeFileSync(path.join(ws.repo, 'README.md'), 'non-empty\n', 'utf8');

  const rawDeclineAll = writeJson(ws.out, 'raw-decline-all.json', {
    schema: 'lazypack-answers/1',
    origin: 'preset',
    answers: {
      '3.A.retention': { selected: ['decisions-only'] },
      '3.A.document_homes': { status: 'declined' },
      '3.B.preset': {
        id: 'ts-biome-vitest',
        slots: { format: 'decline', lint: 'decline', type: 'decline', test: 'decline' }
      },
      '3.C.ui_recipe': { answer: 'accepted' },
      '3.D.execution_playbooks': { answer: 'accepted' }
    }
  });
  const norm = JSON.parse(runHelper(ws, [
    'normalize-answers', '--cwd', ws.repo, '--answers', rawDeclineAll
  ], { expect: EXIT.OK }).stdout);
  assert.equal(norm.normalizedMeta.gateStatus, 'all-declined');
  assert.equal(norm.answers.setup.hookManager, 'none');
  assert.equal(norm.normalizedMeta.zeroWriteGate, 'declined');
  assert.equal(norm.answers.setup.artifacts.zeroWriteGate, 'declined');
  assert.equal(norm.normalizedMeta.uiRecipeStatus, 'ui-recipe-conflict-non-empty-dir');
  assert.equal(norm.answers['3.C.ui_recipe'].answer, 'ui-recipe-declined');
  assert.deepEqual(norm.answers.setup.recipes, ['execution-playbooks']);
  const optedIn = JSON.parse(fs.readFileSync(rawDeclineAll, 'utf8'));
  optedIn.answers['3.E.formal_verification'] = 'accepted';
  const withFormal = JSON.parse(runHelper(ws, ['normalize-answers', '--cwd', ws.repo, '--answers',
    writeJson(ws.out, 'with-formal.json', optedIn)], { expect: EXIT.OK }).stdout);
  assert.deepEqual(withFormal.answers.setup.recipes, ['execution-playbooks', 'formal-verification']);
  delete withFormal.answers['3.E.formal_verification'];
  const missing = JSON.parse(runHelper(ws, ['normalize-answers', '--cwd', ws.repo, '--answers',
    writeJson(ws.out, 'missing-choice.json', withFormal)], { expect: EXIT.OK }).stdout);
  assert.ok(!missing.answers.setup.recipes.includes('formal-verification'));
  withFormal.answers['3.E.formal_verification'] = 'declined';
  const withoutFormal = JSON.parse(runHelper(ws, ['normalize-answers', '--cwd', ws.repo, '--answers',
    writeJson(ws.out, 'without-formal.json', withFormal)], { expect: EXIT.OK }).stdout);
  assert.deepEqual(withoutFormal.answers.setup.recipes, ['execution-playbooks']);

  // 写入既有有效 Hook 后带 --readback：重跑零提问且即使暂不配置也不误降级 hookManager
  const planForHook = writeJson(ws.out, 'ans-hook.json', {
    schema: 'lazypack-answers/1',
    origin: 'preset',
    answers: {
      setup: {
        residentEntry: 'AGENTS.md',
        retention: norm.answers.setup.retention,
        preset: {
          mode: 'resolved', id: 'ts-biome-vitest', version: '1.0.0',
          slots: {
            format: { state: 'wired', command: 'echo fmt', provenance: 'wired:existing:pre-existing' },
            lint: { state: 'missing', command: '', provenance: 'missing:none:no-tool' },
            type: { state: 'missing', command: '', provenance: 'missing:none:no-tool' },
            test: { state: 'missing', command: '', provenance: 'missing:none:no-tool' }
          }
        },
        hookManager: 'native'
      }
    }
  });
  const f4 = path.join(ws.out, 'f4.json');
  runHelper(ws, ['scan', '--cwd', ws.repo, '--out', f4], { expect: EXIT.OK });
  const p4 = path.join(ws.out, 'p4.json');
  runHelper(ws, ['plan', '--cwd', ws.repo, '--facts', f4, '--answers', planForHook, '--out', p4], { expect: EXIT.OK });
  const p4Obj = JSON.parse(fs.readFileSync(p4, 'utf8'));
  runHelper(ws, ['execute', '--cwd', ws.repo, '--plan', p4, '--approved-fp', p4Obj.planFp], { expect: EXIT.OK });

  const rbFile = path.join(ws.out, 'rb.json');
  runHelper(ws, ['readback', '--cwd', ws.repo, '--out', rbFile], { expect: EXIT.OK });
  const rbRaw = writeJson(ws.out, 'raw-rb.json', {
    schema: 'lazypack-answers/1',
    origin: 'preset',
    answers: {
      '3.A.retention': { asked: false, reason: 'existing' },
      '3.B.gate_config': '暂不配置'
    }
  });
  const rbNorm = JSON.parse(runHelper(ws, [
    'normalize-answers', '--cwd', ws.repo, '--answers', rbRaw, '--readback', rbFile
  ], { expect: EXIT.OK }).stdout);
  assert.equal(rbNorm.normalizedMeta.rerunZeroQuestions, true);
  assert.equal(rbNorm.answers.setup.hookManager, 'native');

  // --out 覆写输入退出 3
  runHelper(ws, ['normalize-answers', '--cwd', ws.repo, '--answers', rawDeclineAll, '--out', rawDeclineAll], { expect: EXIT.UNSAFE });
});

// ---------------------------------------------------------------------------
// 2. 第 5.6 步 docs/ARTIFACTS.md 受管写入、Section 3 合并、防并发与核验
// ---------------------------------------------------------------------------

test('第 5.6 步：新建 ARTIFACTS.md 插入 Section 3 到示例注释前、同轮 AGENTS.md 带 4/4 指针、二次重跑 noop', (t) => {
  const ws = makeWorkspace(t);
  fs.mkdirSync(path.join(ws.repo, 'specs'), { recursive: true });
  fs.writeFileSync(path.join(ws.repo, 'specs', 'auth.md'), '# Auth Spec\n\n## 登录流程\n\n细节。\n', 'utf8');
  fs.mkdirSync(path.join(ws.repo, 'docs', 'adrs'), { recursive: true });

  const ansFile = writeJson(ws.out, 'answers.json', {
    schema: 'lazypack-answers/1',
    origin: 'preset',
    answers: {
      setup: {
        residentEntry: 'AGENTS.md',
        retention: {
          dimensions: ['ideas'],
          mode: 'ideas-pool',
          paths: { ideas: 'docs/ideas/inbox.md', minutes: '', raw_qa: '' },
          visibility: { ideas: 'public-repo', minutes: 'none', raw_qa: 'none' }
        },
        preset: null,
        hookManager: 'none',
        artifacts: {
          enabled: true,
          section3Entries: [
            {
              key: 'specs/auth.md#登录流程',
              kind: 'local-section',
              zone: '需求与验收',
              status: 'current',
              maintainerTrigger: '规划者 / 认证流程调整时',
              description: '核心登录流程规格锚点'
            },
            {
              key: 'docs/ideas/inbox.md',
              kind: 'retention-seed',
              zone: '来源材料',
              status: 'exploration',
              maintainerTrigger: '规划者 / 产生新想法时',
              description: '碎片想法池（同轮新建种子）'
            },
            {
              key: 'docs/adrs',
              kind: 'directory',
              zone: '设计与决策',
              status: 'current',
              maintainerTrigger: '架构师 / 新增 ADR 时',
              description: '架构决策记录目录'
            },
            {
              key: 'https://example.com/rfc-01',
              kind: 'external-url',
              zone: '来源材料',
              status: 'reference',
              maintainerTrigger: '维护者 / 外部标准更新时',
              description: '外部协议规范参考'
            },
            {
              key: 'vault:raw-qa',
              kind: 'private-binding',
              zone: '来源材料',
              status: 'reference',
              maintainerTrigger: '主持人 / 每轮会话授权后',
              description: '会话授权私有存储别名',
              sessionBound: true
            }
          ]
        }
      }
    }
  });

  const facts1 = path.join(ws.out, 'f1.json');
  runHelper(ws, ['scan', '--cwd', ws.repo, '--out', facts1], { expect: EXIT.OK });
  const plan1 = path.join(ws.out, 'p1.json');
  runHelper(ws, ['plan', '--cwd', ws.repo, '--facts', facts1, '--answers', ansFile, '--out', plan1], { expect: EXIT.OK });
  const p1Obj = JSON.parse(fs.readFileSync(plan1, 'utf8'));
  assert.ok(p1Obj.covers.includes('artifacts-register'));
  assert.ok(p1Obj.aiItems.includes('artifacts-section3:specs/auth.md#登录流程'));

  const resIdx = p1Obj.actions.findIndex((a) => a.action === 'managed-block-write' && a.block === 'resident-discipline');
  const regIdx = p1Obj.actions.findIndex((a) => a.action === 'artifacts-register-write');
  assert.ok(regIdx >= 0 && regIdx < resIdx, 'artifacts-register-write 必须排在 resident-discipline 之前');

  const render1 = runHelper(ws, ['render', '--plan', plan1], { expect: EXIT.OK }).stdout;
  assert.match(render1, /回答来源：预置文件（仅用于测试演练）/);
  assert.match(render1, /产物登记册写入 docs\/ARTIFACTS\.md/);
  assert.match(render1, /固定指针（4\/4）/);

  const exec1 = JSON.parse(runHelper(ws, [
    'execute', '--cwd', ws.repo, '--plan', plan1, '--approved-fp', p1Obj.planFp
  ], { expect: EXIT.OK }).stdout.trim());
  assert.equal(exec1.status, 'applied');

  const regContent = fs.readFileSync(path.join(ws.repo, 'docs', 'ARTIFACTS.md'), 'utf8');
  assert.ok(!regContent.includes('\r'), '新建 ARTIFACTS.md 应使用 LF');
  // Section 3 数据行必须位于分隔行之后、<!-- 示例 --> 注释之前
  const divIdx = regContent.indexOf('|---|---|---|---|---|\n| [specs/auth.md#登录流程]');
  const exampleIdx = regContent.indexOf('<!-- 示例：');
  assert.ok(divIdx > 0 && regContent.indexOf('| [specs/auth.md#登录流程]') < exampleIdx, '新行应插在表格与示例注释之间以保持合法 GFM 表格');

  const agentsText = fs.readFileSync(path.join(ws.repo, 'AGENTS.md'), 'utf8');
  assert.ok(agentsText.includes('[docs/ARTIFACTS.md](docs/ARTIFACTS.md)'), '同轮 stage=all 的 AGENTS.md 应含登记册指针');

  const res1Path = path.join(ws.out, 'r1.json');
  runHelper(ws, ['verify', '--cwd', ws.repo, '--plan', plan1, '--baseline', exec1.baselinePath, '--out', res1Path], { expect: EXIT.OK });
  const r1 = JSON.parse(fs.readFileSync(res1Path, 'utf8'));
  assert.equal(r1.outcome, 'done');
  assert.ok(r1.checks.some((c) => c.id === 'artifacts-register' && c.status === 'passed'));

  // 二次重跑 -> render 输出空串，noop，文件内容字节不变
  const beforeBytes = fs.readFileSync(path.join(ws.repo, 'docs', 'ARTIFACTS.md'));
  const plan2 = path.join(ws.out, 'p2.json');
  runHelper(ws, ['plan', '--cwd', ws.repo, '--facts', facts1, '--answers', ansFile, '--out', plan2], { expect: EXIT.OK });
  const p2Obj = JSON.parse(fs.readFileSync(plan2, 'utf8'));
  assert.equal(runHelper(ws, ['render', '--plan', plan2], { expect: EXIT.OK }).stdout, '');
  const exec2 = JSON.parse(runHelper(ws, [
    'execute', '--cwd', ws.repo, '--plan', plan2, '--approved-fp', p2Obj.planFp
  ], { expect: EXIT.OK }).stdout.trim());
  assert.equal(exec2.actions.find((a) => a.action === 'artifacts-register-write').status, 'noop');
  assert.ok(fs.readFileSync(path.join(ws.repo, 'docs', 'ARTIFACTS.md')).equals(beforeBytes));
  runHelper(ws, ['verify', '--cwd', ws.repo, '--plan', plan2, '--baseline', exec2.baselinePath], { expect: EXIT.OK });
});

test('第 5.6 步：既有 ARTIFACTS.md 更新/NO-OP 正交，逐字节保留 BOM/混合换行/人工行/注释与不兼容表头独立追加', async (t) => {
  const ws = makeWorkspace(t);
  fs.writeFileSync(path.join(ws.repo, 'README.md'), '# App\n', 'utf8');
  fs.writeFileSync(path.join(ws.repo, 'CHANGELOG.md'), '# Changelog\n', 'utf8');
  const regMod = await import(pathToFileURL(path.join(ws.skill, 'scripts', 'setup_register.mjs')).href);
  const { renderArtifactsManagedBody } = regMod;
  const { sampleArtifactState } = await import(pathToFileURL(path.join(ws.skill, 'scripts', 'setup_helper.mjs')).href);

  const tpl = fs.readFileSync(path.join(ws.skill, 'templates', 'ARTIFACTS.md'), 'utf8');
  // 构造含 BOM、区块前缀、既有受管块 + 混合换行（LF + CRLF）及手工 5 列表 + 人工注释的既有文件
  const { computeTemplateGen } = await import(pathToFileURL(path.join(ws.skill, 'scripts', 'setup_helper.mjs')).href);
  const renderedInit = renderArtifactsManagedBody({
    templateText: tpl,
    src: 'DECISIONS.md@0.7.0',
    gen: computeTemplateGen(),
    commands: { format: 'missing', lint: 'missing', type: 'missing', test: 'missing' },
    artifacts: {
      'docs/agents/issue-tracker.md': 'managed',
      'CODING_STANDARDS.md': 'missing',
      'RELEASE.md': 'missing',
      'docs/agents/roles.md': 'missing'
    }
  });
  const prefixText = '<!-- custom file header -->\r\n';
  const suffixMixed = [
    '\r\n## 3. 项目存量材料\r\n',
    '<!-- 手工注释不应被破坏 -->\n',
    '| 自定义路径列 | 区域 | 状态 | 触发 | 备注 |\r\n',
    '|---|---|---|---|---|\r\n',
    '| [README.md](../README.md) | 现状与使用说明 | current | 维护者 / 命令变更 | 原有手写条目 |\n',
    '\n## 4. 其它笔记\r\n保留结尾字节。\n'
  ].join('');
  const initialBuf = Buffer.concat([
    Buffer.from([0xef, 0xbb, 0xbf]),
    Buffer.from(prefixText, 'utf8'),
    renderedInit.blockLf,
    Buffer.from(suffixMixed, 'utf8')
  ]);
  fs.writeFileSync(path.join(ws.repo, 'docs', 'ARTIFACTS.md'), initialBuf);

  // 用新 Section 3 条目 + 同轮创建 Layer 0（受管块需更新）运行
  const ansFile = writeJson(ws.out, 'answers-merge.json', {
    schema: 'lazypack-answers/1',
    origin: 'preset',
    answers: {
      setup: {
        residentEntry: 'AGENTS.md',
        retention: {
          dimensions: [], mode: 'decisions-only',
          paths: { ideas: '', minutes: '', raw_qa: '' },
          visibility: { ideas: 'none', minutes: 'none', raw_qa: 'none' }
        },
        preset: null,
        hookManager: 'none',
        artifacts: {
          enabled: true,
          section3Entries: [
            { key: 'README.md', kind: 'local-file', zone: '现状与使用说明', status: 'current', maintainerTrigger: 'x', description: '去重不应重复添加' },
            { key: 'CHANGELOG.md', kind: 'local-file', zone: '现状与使用说明', status: 'current', maintainerTrigger: '发版时', description: '变更日志' }
          ]
        }
      }
    }
  });
  const factsPath = path.join(ws.out, 'f.json');
  runHelper(ws, ['scan', '--cwd', ws.repo, '--out', factsPath], { expect: EXIT.OK });
  const planPath = path.join(ws.out, 'p.json');
  runHelper(ws, ['plan', '--cwd', ws.repo, '--facts', factsPath, '--answers', ansFile, '--out', planPath], { expect: EXIT.OK });
  const pObj = JSON.parse(fs.readFileSync(planPath, 'utf8'));
  const execRes = JSON.parse(runHelper(ws, ['execute', '--cwd', ws.repo, '--plan', planPath, '--approved-fp', pObj.planFp], { expect: EXIT.OK }).stdout.trim());
  const regExec = execRes.actions.find((a) => a.action === 'artifacts-register-write');
  assert.deepEqual(regExec.skippedSection3Keys, ['README.md']);
  assert.deepEqual(regExec.addedSection3Keys, ['CHANGELOG.md']);

  const afterBuf = fs.readFileSync(path.join(ws.repo, 'docs', 'ARTIFACTS.md'));
  assert.deepEqual([...afterBuf.subarray(0, 3)], [0xef, 0xbb, 0xbf], 'BOM 必须原字节保留');
  const afterText = afterBuf.toString('utf8');
  assert.ok(afterText.includes('| [README.md](../README.md) | 现状与使用说明 | current | 维护者 / 命令变更 | 原有手写条目 |\n'), '既有手工行及原先 LF 换行必须逐字节保留');
  assert.ok(afterText.includes('<!-- 手工注释不应被破坏 -->\n'));
  assert.ok(afterText.includes('\n## 4. 其它笔记\r\n保留结尾字节。\n'));
  assert.ok(afterText.includes('| [CHANGELOG.md](../CHANGELOG.md) | 现状与使用说明 | current | 发版时 | 变更日志 |'));

  runHelper(ws, ['verify', '--cwd', ws.repo, '--plan', planPath, '--baseline', execRes.baselinePath], { expect: EXIT.OK });

  // 受管块 NO-OP + Section 3 追加正交 + 不兼容 3 列表头另起独立 5 列表
  fs.writeFileSync(path.join(ws.repo, 'GUIDE.md'), '# Guide\n', 'utf8');
  const incompatBuf = Buffer.concat([
    Buffer.from(renderArtifactsManagedBody({
      templateText: tpl,
      src: 'DECISIONS.md@0.7.0',
      gen: computeTemplateGen(),
      commands: { format: 'missing', lint: 'missing', type: 'missing', test: 'missing' },
      artifacts: {
        'docs/agents/issue-tracker.md': 'managed',
        'CODING_STANDARDS.md': sampleArtifactState(ws.repo, 'CODING_STANDARDS.md'),
        'RELEASE.md': sampleArtifactState(ws.repo, 'RELEASE.md'),
        'docs/agents/roles.md': sampleArtifactState(ws.repo, 'docs/agents/roles.md')
      }
    }).blockLf),
    Buffer.from('\n## 3. 旧自定义表格\n\n| 名称 | 类型 | 备注 |\n|---|---|---|\n| legacy | doc | keep |\n\n## 4. Tail\n', 'utf8')
  ]);
  fs.writeFileSync(path.join(ws.repo, 'docs', 'ARTIFACTS.md'), incompatBuf);
  const ansNoopSec2 = writeJson(ws.out, 'ans-incompat.json', {
    schema: 'lazypack-answers/1',
    origin: 'preset',
    answers: {
      setup: {
        residentEntry: 'AGENTS.md',
        retention: { dimensions: [], mode: 'decisions-only', paths: { ideas: '', minutes: '', raw_qa: '' }, visibility: { ideas: 'none', minutes: 'none', raw_qa: 'none' } },
        preset: null,
        hookManager: 'none',
        artifacts: {
          enabled: true,
          section3Entries: [
            { key: 'GUIDE.md', kind: 'local-file', zone: '现状与使用说明', status: 'current', maintainerTrigger: '维护者', description: '使用指引' }
          ]
        }
      }
    }
  });
  const planIncompat = path.join(ws.out, 'p-incompat.json');
  runHelper(ws, ['plan', '--cwd', ws.repo, '--facts', factsPath, '--answers', ansNoopSec2, '--out', planIncompat], { expect: EXIT.OK });
  const pInc = JSON.parse(fs.readFileSync(planIncompat, 'utf8'));
  assert.equal(pInc.actions.find((a) => a.action === 'artifacts-register-write').effect, 'update', '受管块 NO-OP 时追加 Section 3 应为 update');
  const execInc = JSON.parse(runHelper(ws, ['execute', '--cwd', ws.repo, '--plan', planIncompat, '--approved-fp', pInc.planFp], { expect: EXIT.OK }).stdout.trim());
  const finalInc = fs.readFileSync(path.join(ws.repo, 'docs', 'ARTIFACTS.md'), 'utf8');
  assert.ok(finalInc.includes('| legacy | doc | keep |'), '旧 3 列表应完整保留');
  assert.ok(finalInc.includes('| 产物相对路径 / 锚点 | 逻辑区域 | 状态 | 维护者 / 更新触发 | 来源 / 替代关系 / 依据说明 |'));
  assert.ok(finalInc.includes('| [GUIDE.md](../GUIDE.md) | 现状与使用说明 | current | 维护者 | 使用指引 |'));
  runHelper(ws, ['verify', '--cwd', ws.repo, '--plan', planIncompat, '--baseline', execInc.baselinePath], { expect: EXIT.OK });
});

test('第 5.6 步：paused/drift/broken 保护、三种 zeroWriteGate 零变化、写前重读防并发与输入安防', async (t) => {
  const ws = makeWorkspace(t);
  fs.writeFileSync(path.join(ws.repo, 'README.md'), '# App\n', 'utf8');
  const factsPath = path.join(ws.out, 'f.json');
  runHelper(ws, ['scan', '--cwd', ws.repo, '--out', factsPath], { expect: EXIT.OK });

  // 1. 无标记 docs/ARTIFACTS.md -> 进 plan.paused，零覆盖
  const manualBytes = Buffer.from('# 手工登记册\n绝不修改。\n', 'utf8');
  fs.writeFileSync(path.join(ws.repo, 'docs', 'ARTIFACTS.md'), manualBytes);
  const ansBase = {
    schema: 'lazypack-answers/1',
    origin: 'preset',
    answers: {
      setup: {
        residentEntry: 'AGENTS.md',
        retention: { dimensions: [], mode: 'decisions-only', paths: { ideas: '', minutes: '', raw_qa: '' }, visibility: { ideas: 'none', minutes: 'none', raw_qa: 'none' } },
        preset: null,
        hookManager: 'none',
        artifacts: {
          enabled: true,
          section3Entries: [
            { key: 'README.md', kind: 'local-file', zone: '现状与使用说明', status: 'current', maintainerTrigger: 'x', description: 'y' }
          ]
        }
      }
    }
  };
  const ansFile = writeJson(ws.out, 'ans-paused.json', ansBase);
  const pPaused = path.join(ws.out, 'p-paused.json');
  runHelper(ws, ['plan', '--cwd', ws.repo, '--facts', factsPath, '--answers', ansFile, '--out', pPaused], { expect: EXIT.OK });
  const pPausedObj = JSON.parse(fs.readFileSync(pPaused, 'utf8'));
  assert.ok(pPausedObj.paused.some((p) => p.path === 'docs/ARTIFACTS.md' && p.state === 'paused'));
  assert.equal(pPausedObj.actions.some((a) => a.action === 'artifacts-register-write'), false);
  const execPaused = JSON.parse(runHelper(ws, ['execute', '--cwd', ws.repo, '--plan', pPaused, '--approved-fp', pPausedObj.planFp], { expect: EXIT.OK }).stdout.trim());
  assert.ok(fs.readFileSync(path.join(ws.repo, 'docs', 'ARTIFACTS.md')).equals(manualBytes));
  runHelper(ws, ['verify', '--cwd', ws.repo, '--plan', pPaused, '--baseline', execPaused.baselinePath], { expect: EXIT.OK });

  // 2. 既有受管但 fp 漂移（drift）同样进 plan.paused
  const regMod = await import(pathToFileURL(path.join(ws.skill, 'scripts', 'setup_register.mjs')).href);
  const helperMod = await import(pathToFileURL(path.join(ws.skill, 'scripts', 'setup_helper.mjs')).href);
  const tpl = fs.readFileSync(path.join(ws.skill, 'templates', 'ARTIFACTS.md'), 'utf8');
  const validManaged = regMod.renderArtifactsManagedBody({
    templateText: tpl,
    src: 'DECISIONS.md@0.7.0',
    gen: helperMod.computeTemplateGen(),
    commands: { format: 'missing', lint: 'missing', type: 'missing', test: 'missing' },
    artifacts: { 'docs/agents/issue-tracker.md': 'managed', 'CODING_STANDARDS.md': 'managed', 'RELEASE.md': 'managed', 'docs/agents/roles.md': 'managed' }
  }).fullText;
  fs.writeFileSync(path.join(ws.repo, 'docs', 'ARTIFACTS.md'), validManaged.replace('原则：', '手改：'), 'utf8');
  const pDrift = JSON.parse(runHelper(ws, ['plan', '--cwd', ws.repo, '--facts', factsPath, '--answers', ansFile], { expect: EXIT.OK }).stdout);
  assert.ok(pDrift.paused.some((p) => p.path === 'docs/ARTIFACTS.md' && p.state === 'drift'));
  assert.equal(pDrift.actions.some((a) => a.action === 'artifacts-register-write'), false);

  // 3. 三种 zeroWriteGate 阻断 Section 3（后缀字节完全一致）
  const healthyFull = `${validManaged}\n| [README.md](../README.md) | 现状与使用说明 | current | x | existing |\n`;
  fs.writeFileSync(path.join(ws.repo, 'docs', 'ARTIFACTS.md'), healthyFull, 'utf8');
  const healthySha = sha256Hex(fs.readFileSync(path.join(ws.repo, 'docs', 'ARTIFACTS.md')));
  for (const gate of ['pending', 'declined', 'migration-unsupported-declined']) {
    const gatedAns = structuredClone(ansBase);
    gatedAns.answers.setup.artifacts.zeroWriteGate = gate;
    const gAnsPath = writeJson(ws.out, `ans-${gate}.json`, gatedAns);
    const gPlanPath = path.join(ws.out, `p-${gate}.json`);
    runHelper(ws, ['plan', '--cwd', ws.repo, '--facts', factsPath, '--answers', gAnsPath, '--out', gPlanPath], { expect: EXIT.OK });
    const gPlan = JSON.parse(fs.readFileSync(gPlanPath, 'utf8'));
    const regAct = gPlan.actions.find((a) => a.action === 'artifacts-register-write');
    assert.equal(regAct.section3BlockedReason, gate);
    assert.deepEqual(regAct.section3Entries, []);
    const gExec = JSON.parse(runHelper(ws, ['execute', '--cwd', ws.repo, '--plan', gPlanPath, '--approved-fp', gPlan.planFp], { expect: EXIT.OK }).stdout.trim());
    runHelper(ws, ['verify', '--cwd', ws.repo, '--plan', gPlanPath, '--baseline', gExec.baselinePath], { expect: EXIT.OK });
    assert.equal(sha256Hex(fs.readFileSync(path.join(ws.repo, 'docs', 'ARTIFACTS.md'))), healthySha, `zeroWriteGate=${gate} 下既有健康 ARTIFACTS.md 不应被改动`);
  }

  // 4. 写前重读并发拦截：出计划后从外部改写 docs/ARTIFACTS.md，execute 必须阻断；且幂等重放删除既有人工行也必须阻断
  const concAns = structuredClone(ansBase);
  concAns.answers.setup.artifacts.section3Entries.push({
    key: 'docs/agents/issue-tracker.md', kind: 'local-file', zone: '工作与进度', status: 'current', maintainerTrigger: 'x', description: 'z'
  });
  const concAnsFile = writeJson(ws.out, 'ans-conc.json', concAns);
  const concPlanFile = path.join(ws.out, 'p-conc.json');
  runHelper(ws, ['plan', '--cwd', ws.repo, '--facts', factsPath, '--answers', concAnsFile, '--out', concPlanFile], { expect: EXIT.OK });
  const concPlan = JSON.parse(fs.readFileSync(concPlanFile, 'utf8'));
  const concAction = concPlan.actions.find((a) => a.action === 'artifacts-register-write');
  const beforeConcBytes = fs.readFileSync(path.join(ws.repo, 'docs', 'ARTIFACTS.md'));
  fs.appendFileSync(path.join(ws.repo, 'docs', 'ARTIFACTS.md'), '\n<!-- concurrent external edit -->\n', 'utf8');
  const concExec = runHelper(ws, ['execute', '--cwd', ws.repo, '--plan', concPlanFile, '--approved-fp', concPlan.planFp], { expect: EXIT.ERROR });
  assert.match(concExec.stderr, /TARGET_BASELINE_DRIFT_BLOCKED/);
  // 还原后测试既有人工 Section 3 行被删时重放拦截
  fs.writeFileSync(path.join(ws.repo, 'docs', 'ARTIFACTS.md'), beforeConcBytes);
  runHelper(ws, ['execute', '--cwd', ws.repo, '--plan', concPlanFile, '--approved-fp', concPlan.planFp], { expect: EXIT.OK });
  const afterApplyText = fs.readFileSync(path.join(ws.repo, 'docs', 'ARTIFACTS.md'), 'utf8');
  fs.writeFileSync(
    path.join(ws.repo, 'docs', 'ARTIFACTS.md'),
    afterApplyText.replace('| [README.md](../README.md) | 现状与使用说明 | current | x | existing |\n', ''),
    'utf8'
  );
  const replayDelOld = runHelper(ws, ['execute', '--cwd', ws.repo, '--plan', concPlanFile, '--approved-fp', concPlan.planFp], { expect: EXIT.ERROR });
  assert.match(replayDelOld.stderr, /TARGET_BASELINE_DRIFT_BLOCKED/);

  // Direct unit check on executeArtifactsRegisterAction & writeExclusiveNewFileBuffer concurrent creation guard
  assert.throws(() => {
    regMod.executeArtifactsRegisterAction(
      ws.repo,
      concAction,
      { exists: false },
      { resolvedCommands: null, sampleArtifactStateFn: helperMod.sampleArtifactState }
    );
  }, /TARGET_CONCURRENT_WRITE_BLOCKED/);
  const { writeExclusiveNewFileBuffer } = await import(pathToFileURL(path.join(ws.skill, 'scripts', 'setup_probe.mjs')).href);
  const exclTarget = path.join(ws.out, 'excl-target.txt');
  fs.writeFileSync(exclTarget, 'concurrent-winner\n', 'utf8');
  assert.throws(() => writeExclusiveNewFileBuffer(exclTarget, Buffer.from('loser\n', 'utf8')), (err) => err?.code === 'EEXIST');
  assert.equal(fs.readFileSync(exclTarget, 'utf8'), 'concurrent-winner\n');

  // 5. 输入安防：0 字节文件、敏感凭据、带凭据 external-url、缺失锚点、unbound 私有别名均拒绝
  fs.writeFileSync(path.join(ws.repo, 'empty.md'), '', 'utf8');
  fs.writeFileSync(path.join(ws.repo, '.env'), 'K=V\n', 'utf8');
  for (const [label, badEntry, expectedCode, expectedRe] of [
    ['0 字节', { key: 'empty.md', kind: 'local-file', zone: '来源材料', status: 'reference', maintainerTrigger: 'a', description: 'b' }, EXIT.ERROR, /SECTION3_EMPTY_FILE/],
    ['敏感凭据', { key: '.env', kind: 'local-file', zone: '来源材料', status: 'reference', maintainerTrigger: 'a', description: 'b' }, EXIT.UNSAFE, /UNSAFE_SECTION3_ENTRY/],
    ['带凭据URL', { key: 'https://alice:supersecret@example.com/rfc', kind: 'external-url', zone: '来源材料', status: 'reference', maintainerTrigger: 'a', description: 'b' }, EXIT.UNSAFE, /UNSAFE_SECTION3_ENTRY/],
    ['缺失锚点', { key: 'README.md#不存在的标题', kind: 'local-section', zone: '现状与使用说明', status: 'current', maintainerTrigger: 'a', description: 'b' }, EXIT.ERROR, /SECTION3_MISSING_ANCHOR/],
    ['未绑定别名', { key: 'vault:raw-qa', kind: 'private-binding', zone: '来源材料', status: 'reference', maintainerTrigger: 'a', description: 'b', sessionBound: false }, EXIT.ERROR, /UNBOUND_PRIVATE_BINDING/]
  ]) {
    const badAns = structuredClone(ansBase);
    badAns.answers.setup.artifacts.section3Entries = [badEntry];
    const badAnsPath = writeJson(ws.out, `bad-${label}.json`, badAns);
    const badRes = runHelper(ws, ['plan', '--cwd', ws.repo, '--facts', factsPath, '--answers', badAnsPath], { expect: expectedCode });
    assert.match(badRes.stderr, expectedRe, label);
    assert.equal(badRes.stderr.includes('supersecret'), false, '凭据 URL 报错不得回显密码原文');
  }
});

test('POSIX 硬链接拒写 docs/ARTIFACTS.md，symlink 路径拒绝写入', (t) => {
  const ws = makeWorkspace(t);
  const outsideFile = path.join(ws.root, 'outside-art.md');
  fs.writeFileSync(outsideFile, '# outside\n', 'utf8');
  const factsPath = path.join(ws.out, 'f.json');
  runHelper(ws, ['scan', '--cwd', ws.repo, '--out', factsPath], { expect: EXIT.OK });
  const ansFile = writeJson(ws.out, 'ans.json', {
    schema: 'lazypack-answers/1',
    origin: 'preset',
    answers: {
      setup: {
        residentEntry: 'AGENTS.md',
        retention: { dimensions: [], mode: 'decisions-only', paths: { ideas: '', minutes: '', raw_qa: '' }, visibility: { ideas: 'none', minutes: 'none', raw_qa: 'none' } },
        preset: null,
        hookManager: 'none',
        artifacts: { enabled: true, section3Entries: [] }
      }
    }
  });

  // symlink docs/ARTIFACTS.md -> 退出 3（无文件 symlink 权限的环境跳过）
  try {
    fs.symlinkSync(outsideFile, path.join(ws.repo, 'docs', 'ARTIFACTS.md'), 'file');
    const symPlan = runHelper(ws, ['plan', '--cwd', ws.repo, '--facts', factsPath, '--answers', ansFile], { expect: EXIT.UNSAFE });
    assert.match(symPlan.stderr, /UNSAFE_TARGET_PATH/);
    fs.unlinkSync(path.join(ws.repo, 'docs', 'ARTIFACTS.md'));
  } catch (err) {
    if (err?.code !== 'EPERM') throw err;
  }

  if (!IS_WINDOWS) {
    fs.linkSync(outsideFile, path.join(ws.repo, 'docs', 'ARTIFACTS.md'));
    const linkPlan = runHelper(ws, ['plan', '--cwd', ws.repo, '--facts', factsPath, '--answers', ansFile], { expect: EXIT.UNSAFE });
    assert.match(linkPlan.stderr, /UNSAFE_MULTIPLY_LINKED_ARTIFACT/);
  }
});
