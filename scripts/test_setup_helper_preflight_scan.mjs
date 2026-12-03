/**
 * scripts/test_setup_helper_preflight_scan.mjs
 *
 * setup 管线前置双检（preflight）与第 2 步第 1–10 项全量只读探测（scan）的回归测试。
 * 将 skills/lazypack-setup 拷到系统临时目录运行，零联网、零 Docker；preflight/scan 自身零修改目标仓，末尾另含一次完整执行闭环回归。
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

function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const keys = Object.keys(value).sort((a, b) => Buffer.compare(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8')));
    return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

const independentDigest = (val) =>
  crypto.createHash('sha256').update(Buffer.from(canonicalJson(val), 'utf8')).digest('hex');

function makeWorkspace(t, { initGit = true, initPrereqs = true } = {}) {
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'lazypack-pf-scan-')));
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
  if (initPrereqs) {
    fs.mkdirSync(path.join(repo, 'docs', 'agents'), { recursive: true });
    fs.writeFileSync(
      path.join(repo, 'docs', 'agents', 'issue-tracker.md'),
      '# Issue Tracker\n\n使用 GitHub Issues 追踪本仓任务与验证结论。\n',
      'utf8'
    );
    fs.writeFileSync(
      path.join(repo, 'AGENTS.md'),
      '# Repo Guide\n\n## Agent skills\n\n- 查阅 [issue-tracker.md](docs/agents/issue-tracker.md)。\n',
      'utf8'
    );
  }
  return { root, skill, repo, out };
}

function runHelper(ws, args, { expect = undefined, env = undefined, cwd = ws.root } = {}) {
  const proc = spawnSync(process.execPath, [path.join(ws.skill, 'scripts', 'setup_helper.mjs'), ...args], {
    cwd,
    env,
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

function treeSnapshot(repo) {
  const out = {};
  const walk = (dir) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const abs = path.join(dir, ent.name);
      const rel = path.relative(repo, abs).split(path.sep).join('/');
      if (ent.isSymbolicLink()) {
        out[rel] = `symlink:${fs.readlinkSync(abs)}`;
      } else if (ent.isDirectory()) {
        out[`${rel}/`] = 'dir';
        walk(abs);
      } else {
        out[rel] = crypto.createHash('sha256').update(fs.readFileSync(abs)).digest('hex');
      }
    }
  };
  walk(repo);
  return out;
}

// ---------------------------------------------------------------------------
// 1. preflight 前置双检
// ---------------------------------------------------------------------------

test('preflight：健康全量仓通过、产出 aiChecksRequired 且零写入目标仓', (t) => {
  const ws = makeWorkspace(t);
  const before = treeSnapshot(ws.repo);
  const pfFile = path.join(ws.out, 'preflight.json');

  runHelper(ws, ['preflight', '--cwd', ws.repo, '--out', pfFile], { expect: EXIT.OK });
  const pf = JSON.parse(fs.readFileSync(pfFile, 'utf8'));

  assert.equal(pf.schema, 'lazypack-preflight/1');
  assert.equal(pf.scope, 'full');
  assert.equal(pf.ok, true);
  assert.equal(pf.checks.directory.ok, true);
  assert.equal(pf.checks.packageIntegrity.ok, true);
  assert.equal(pf.checks.fixedLayerSnapshot.ok, true);
  assert.equal(pf.checks.git.isGitRepo, true);
  assert.equal(pf.checks.git.isWorktreeRoot, true);
  assert.equal(pf.checks.issueTracker.ok, true);
  assert.equal(pf.checks.residentEntry.ok, true);
  assert.equal(pf.checks.residentEntry.selected, 'AGENTS.md');
  assert.ok(pf.aiChecksRequired.some((c) => c.id === 'issue-tracker-substantive'));
  assert.deepEqual(pf.blockingReasons, []);
  assert.equal(pf.relayHint, null);
  assert.deepEqual(treeSnapshot(ws.repo), before, 'preflight 全程不得改写目标仓');
});

test('preflight：缺目录、非目录、只读目录均退出 1 并照常写出机器可读报告，--out 落仓内退出 3', (t) => {
  const ws = makeWorkspace(t);
  const missingDir = path.join(ws.root, 'does-not-exist');
  const pfMissing = path.join(ws.out, 'pf-missing.json');
  runHelper(ws, ['preflight', '--cwd', missingDir, '--out', pfMissing], { expect: EXIT.ERROR });
  const missingObj = JSON.parse(fs.readFileSync(pfMissing, 'utf8'));
  assert.equal(missingObj.schema, 'lazypack-preflight/1');
  assert.equal(missingObj.ok, false);
  assert.equal(missingObj.checks.directory.exists, false);
  assert.match(missingObj.blockingReasons[0], /TARGET_DIR_MISSING/);

  const notDirFile = path.join(ws.root, 'plain.txt');
  fs.writeFileSync(notDirFile, 'hi\n', 'utf8');
  const pfNotDir = path.join(ws.out, 'pf-notdir.json');
  runHelper(ws, ['preflight', '--cwd', notDirFile, '--out', pfNotDir], { expect: EXIT.ERROR });
  const notDirObj = JSON.parse(fs.readFileSync(pfNotDir, 'utf8'));
  assert.equal(notDirObj.checks.directory.exists, true);
  assert.equal(notDirObj.checks.directory.isDirectory, false);
  assert.match(notDirObj.blockingReasons[0], /TARGET_NOT_DIRECTORY/);

  // 输出落在目标仓内拒绝写盘
  runHelper(ws, ['preflight', '--cwd', ws.repo, '--out', path.join(ws.repo, 'pf.json')], { expect: EXIT.UNSAFE });

  if (!IS_WINDOWS && typeof process.getuid === 'function' && process.getuid() !== 0) {
    const roDir = path.join(ws.root, 'readonly-repo');
    fs.mkdirSync(roDir, { recursive: true });
    fs.chmodSync(roDir, 0o555);
    try {
      const pfRo = path.join(ws.out, 'pf-ro.json');
      runHelper(ws, ['preflight', '--cwd', roDir, '--out', pfRo], { expect: EXIT.ERROR });
      const roObj = JSON.parse(fs.readFileSync(pfRo, 'utf8'));
      assert.equal(roObj.checks.directory.writable, false);
      assert.match(roObj.blockingReasons[0], /TARGET_NOT_WRITABLE/);
    } finally {
      if (fs.existsSync(roDir)) fs.chmodSync(roDir, 0o755);
    }
  }
});

test('preflight：issue-tracker 缺失/空模板/空围栏，及常驻入口注释假链接/作用域外链接均阻断并给出 relayHint', (t) => {
  // 1. 缺 tracker
  const wsNoTracker = makeWorkspace(t, { initPrereqs: false });
  fs.writeFileSync(path.join(wsNoTracker.repo, 'AGENTS.md'), '## Agent skills\n- docs/agents/issue-tracker.md\n', 'utf8');
  const r1 = runHelper(wsNoTracker, ['preflight', '--cwd', wsNoTracker.repo], { expect: EXIT.ERROR });
  const p1 = JSON.parse(r1.stdout);
  assert.equal(p1.checks.issueTracker.ok, false);
  assert.match(p1.relayHint, /\/setup-matt-pocock-skills/);

  // 2. 只有标题与代码块围栏（含围栏内部非空文本）及 HTML 注释的空模板 tracker
  const wsEmptyFence = makeWorkspace(t);
  fs.writeFileSync(
    path.join(wsEmptyFence.repo, 'docs', 'agents', 'issue-tracker.md'),
    '# Issue Tracker\n\n```sh\n# code example inside fence must not count as body\necho todo\n```\n\n<!-- placeholder -->\n',
    'utf8'
  );
  const r2 = runHelper(wsEmptyFence, ['preflight', '--cwd', wsEmptyFence.repo], { expect: EXIT.ERROR });
  assert.equal(JSON.parse(r2.stdout).checks.issueTracker.ok, false);

  // 3. HTML 注释内伪造 ## Agent skills 与链接
  const wsComment = makeWorkspace(t);
  fs.writeFileSync(
    path.join(wsComment.repo, 'AGENTS.md'),
    '# Repo\n\n<!--\n## Agent skills\n- docs/agents/issue-tracker.md\n-->\n',
    'utf8'
  );
  const r3 = runHelper(wsComment, ['preflight', '--cwd', wsComment.repo], { expect: EXIT.ERROR });
  const p3 = JSON.parse(r3.stdout);
  assert.equal(p3.checks.residentEntry.hasAgentSkillsHeading, false);
  assert.equal(p3.checks.residentEntry.ok, false);

  // 4. tracker 链接放在作用域之外
  const wsOutScope = makeWorkspace(t);
  fs.writeFileSync(
    path.join(wsOutScope.repo, 'AGENTS.md'),
    '# Repo\n\n## Agent skills\n- 无关内容\n\n## Other\n- docs/agents/issue-tracker.md\n',
    'utf8'
  );
  const r4 = runHelper(wsOutScope, ['preflight', '--cwd', wsOutScope.repo], { expect: EXIT.ERROR });
  const p4 = JSON.parse(r4.stdout);
  assert.equal(p4.checks.residentEntry.hasAgentSkillsHeading, true);
  assert.equal(p4.checks.residentEntry.linksIssueTrackerInScope, false);
  assert.equal(p4.checks.residentEntry.linksIssueTrackerOutsideScope, true);
  assert.equal(p4.checks.residentEntry.ok, false);
});

test('preflight：CLAUDE.md 与 AGENTS.md 并存优先选用 CLAUDE.md；父 Git 子目录阻断；--scope docs-only 规则正确', (t) => {
  // CLAUDE.md 优先
  const wsDual = makeWorkspace(t);
  fs.writeFileSync(
    path.join(wsDual.repo, 'CLAUDE.md'),
    '# Claude\n\n## Agent skills\n\nSee [docs/agents/issue-tracker.md](docs/agents/issue-tracker.md) & [domain.md](docs/agents/domain.md).\n',
    'utf8'
  );
  const resDual = JSON.parse(runHelper(wsDual, ['preflight', '--cwd', wsDual.repo], { expect: EXIT.OK }).stdout);
  assert.equal(resDual.checks.residentEntry.selected, 'CLAUDE.md');
  assert.equal(resDual.checks.residentEntry.bothPresent, true);
  assert.equal(resDual.checks.residentEntry.linksDomainMdInScope, true);

  // 父 Git 子目录阻断
  const subDir = path.join(wsDual.repo, 'packages', 'sub');
  fs.mkdirSync(path.join(subDir, 'docs', 'agents'), { recursive: true });
  fs.writeFileSync(path.join(subDir, 'docs', 'agents', 'issue-tracker.md'), '# Tracker\n\nsub\n', 'utf8');
  fs.writeFileSync(path.join(subDir, 'AGENTS.md'), '## Agent skills\n- docs/agents/issue-tracker.md\n', 'utf8');
  const subRes = JSON.parse(runHelper(wsDual, ['preflight', '--cwd', subDir], { expect: EXIT.ERROR }).stdout);
  assert.equal(subRes.checks.git.isGitRepo, true);
  assert.equal(subRes.checks.git.isWorktreeRoot, false);
  assert.ok(subRes.blockingReasons.some((r) => r.includes('GIT_SUBDIR_NOT_WORKTREE_ROOT')));

  // --scope docs-only：无 issue-tracker 与 AGENTS.md 但有 docs/ 与 .git 即通过
  const wsDocs = makeWorkspace(t, { initGit: true, initPrereqs: false });
  fs.mkdirSync(path.join(wsDocs.repo, 'docs'), { recursive: true });
  fs.writeFileSync(path.join(wsDocs.repo, 'docs', 'spec.md'), '# Spec\n\nok\n', 'utf8');
  const docsOk = JSON.parse(runHelper(wsDocs, ['preflight', '--cwd', wsDocs.repo, '--scope', 'docs-only'], { expect: EXIT.OK }).stdout);
  assert.equal(docsOk.scope, 'docs-only');
  assert.equal(docsOk.ok, true);
  assert.equal(docsOk.checks.docsOnlyReady.ok, true);

  // --scope docs-only：无 docs 目录阻断；非 Git 目录阻断
  const wsNoDocs = makeWorkspace(t, { initGit: true, initPrereqs: false });
  const docsMissing = JSON.parse(runHelper(wsNoDocs, ['preflight', '--cwd', wsNoDocs.repo, '--scope', 'docs-only'], { expect: EXIT.ERROR }).stdout);
  assert.ok(docsMissing.blockingReasons.some((r) => r.includes('DOCS_ONLY_MISSING_DOCS_DIR')));

  const wsNoGit = makeWorkspace(t, { initGit: false, initPrereqs: false });
  fs.mkdirSync(path.join(wsNoGit.repo, 'docs'), { recursive: true });
  const noGitRes = JSON.parse(runHelper(wsNoGit, ['preflight', '--cwd', wsNoGit.repo, '--scope', 'docs-only'], { expect: EXIT.ERROR }).stdout);
  assert.ok(noGitRes.blockingReasons.some((r) => r.includes('DOCS_ONLY_NOT_GIT_REPO')));
});

test('preflight：临时拷贝包被篡改清单或固定层版本不一致时立刻阻断且不写目标仓', (t) => {
  const wsBadPkg = makeWorkspace(t);
  const before1 = treeSnapshot(wsBadPkg.repo);
  fs.appendFileSync(path.join(wsBadPkg.skill, 'templates', 'CODING_STANDARDS.md'), '\ntampered\n', 'utf8');
  const bad1 = JSON.parse(runHelper(wsBadPkg, ['preflight', '--cwd', wsBadPkg.repo], { expect: EXIT.ERROR }).stdout);
  assert.equal(bad1.ok, false);
  assert.equal(bad1.checks.packageIntegrity.ok, false);
  assert.ok(bad1.blockingReasons.some((r) => r.includes('PACKAGE_INTEGRITY_FAILED')));
  assert.deepEqual(treeSnapshot(wsBadPkg.repo), before1);

  const wsBadVer = makeWorkspace(t);
  const skillPath = path.join(wsBadVer.skill, 'SKILL.md');
  fs.writeFileSync(skillPath, fs.readFileSync(skillPath, 'utf8').replace('fixed layer (0.7.0)', 'fixed layer (9.9.9)'), 'utf8');
  const bad2 = JSON.parse(runHelper(wsBadVer, ['preflight', '--cwd', wsBadVer.repo], { expect: EXIT.ERROR }).stdout);
  assert.equal(bad2.ok, false);
  assert.equal(bad2.checks.fixedLayerSnapshot.ok, false);
  assert.ok(bad2.blockingReasons.some((r) => r.includes('FIXED_LAYER_INVALID')));
});

// ---------------------------------------------------------------------------
// 2. scan 全量第 1–10 项只读探测与 plan 集成
// ---------------------------------------------------------------------------

test('scan：默认 covers=[4] 兼容；--scope docs-only 产 [1,2,7,8,10]；--items all 覆全 10 项且均为 source=machine', (t) => {
  const ws = makeWorkspace(t);
  fs.writeFileSync(
    path.join(ws.repo, 'package.json'),
    JSON.stringify({ name: 'scan-all', packageManager: 'pnpm@12.3.4', scripts: { test: 'vitest run' }, devDependencies: { vitest: '^5.0.0' } }, null, 2),
    'utf8'
  );
  fs.writeFileSync(path.join(ws.repo, 'tsconfig.json'), '{}\n', 'utf8');
  fs.mkdirSync(path.join(ws.repo, 'src'), { recursive: true });
  fs.writeFileSync(path.join(ws.repo, 'src', 'app.ts'), 'export const x = 1;\n', 'utf8');
  fs.mkdirSync(path.join(ws.repo, 'docs', 'ideas'), { recursive: true });
  fs.writeFileSync(path.join(ws.repo, 'docs', 'ideas', 'inbox.md'), '# ideas\n', 'utf8');

  const defScan = JSON.parse(runHelper(ws, ['scan', '--cwd', ws.repo], { expect: EXIT.OK }).stdout);
  assert.deepEqual(defScan.covers, [4]);
  assert.equal(defScan.scope, 'full');

  const docsScan = JSON.parse(runHelper(ws, ['scan', '--cwd', ws.repo, '--scope', 'docs-only'], { expect: EXIT.OK }).stdout);
  assert.equal(docsScan.scope, 'docs-only');
  assert.deepEqual(docsScan.covers, [1, 2, 7, 8, 10]);

  const fullScan = JSON.parse(runHelper(ws, ['scan', '--cwd', ws.repo, '--items', 'all'], { expect: EXIT.OK }).stdout);
  assert.equal(fullScan.scope, 'full');
  assert.deepEqual(fullScan.covers, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  assert.equal(fullScan.machineFp, independentDigest(fullScan.facts));
  assert.ok(fullScan.facts.every((f) => f.source === 'machine'));

  const byId = new Map(fullScan.facts.map((f) => [f.id, f]));
  assert.equal(byId.get('git:workspace').item, 1);
  assert.equal(byId.get('resident:entry').value.selected, 'AGENTS.md');
  assert.equal(byId.get('lang:manifests').item, 3);
  assert.equal(byId.get('lang:manifests').value.ts.tsSignal, true);
  assert.deepEqual(byId.get('lang:manifests').value.tsTestFrameworks, ['vitest']);
  assert.equal(byId.get('cmd:package.json#scripts.test').item, 4);
  assert.equal(byId.get('mutation:config').value.hasAny, false);
  assert.equal(byId.get('hooks:manager').value.nativeHookExists, false);
  assert.equal(byId.get('artifact:CODING_STANDARDS.md').value.state, 'missing');
  assert.equal(byId.get('seed:CHANGELOG.md').value.exists, false);
  assert.equal(byId.get('retention:status').value.cluePaths['docs/ideas/inbox.md'], true);
  assert.equal(byId.get('roles:capabilities').value.sessionCallableChecked, false);
  assert.equal(byId.get('docs:boundaries').value.issueTrackerExists, true);
});

test('scan --items all：TS 优先级 6 新仓（仅有 AGENTS.md + issue-tracker）与安全边界（敏感 symlink 不泄路径、失效留存指针）', (t) => {
  const ws = makeWorkspace(t);
  // 只有 AGENTS.md + issue-tracker，没有 package.json / pyproject.toml
  const scan1 = JSON.parse(runHelper(ws, ['scan', '--cwd', ws.repo, '--items', '3,8,10'], { expect: EXIT.OK }).stdout);
  const lang = scan1.facts.find((f) => f.id === 'lang:manifests').value;
  assert.equal(lang.ts.priority, 6);
  assert.equal(lang.ts.branch, 'new-ts-candidate');
  assert.equal(lang.ts.emptyOrNoManifest, true);
  assert.equal(lang.ts.uiDirEmpty, false);

  // 完全空白目录时 uiDirEmpty === true
  const wsBlank = makeWorkspace(t, { initGit: true, initPrereqs: false });
  const blankScan = JSON.parse(runHelper(wsBlank, ['scan', '--cwd', wsBlank.repo, '--items', '3'], { expect: EXIT.OK }).stdout);
  assert.equal(blankScan.facts[0].value.ts.priority, 6);
  assert.equal(blankScan.facts[0].value.ts.uiDirEmpty, true);

  // 写入无效指向的 roles.md §3、敏感 symlink、嵌套 git 与 .gitmodules
  fs.writeFileSync(
    path.join(ws.repo, 'docs', 'agents', 'roles.md'),
    '<!-- lazypack:start block=agent-roles src=DECISIONS.md@0.7.0 gen=0000000000000000 input=0000000000000000 fp=0000000000000000 -->\n## 3. 留存\n\n- **目标路径**：`docs/ideas/missing-inbox.md`（状态为 `exploration`）\n<!-- lazypack:end block=agent-roles -->\n',
    'utf8'
  );
  const outsideDir = path.join(ws.root, 'outside-secret');
  fs.mkdirSync(outsideDir, { recursive: true });
  fs.writeFileSync(path.join(outsideDir, 'secret.env'), 'SECRET=1\n', 'utf8');
  let fileSymlinkOk = false;
  try {
    fs.symlinkSync(path.join(outsideDir, 'secret.env'), path.join(ws.repo, '.env'), 'file');
    fileSymlinkOk = true;
  } catch (err) {
    if (err?.code !== 'EPERM') throw err;
  }
  fs.symlinkSync(outsideDir, path.join(ws.repo, 'escaped-dir'), IS_WINDOWS ? 'junction' : 'dir');
  fs.mkdirSync(path.join(ws.repo, 'nested-sub', '.git'), { recursive: true });
  fs.writeFileSync(path.join(ws.repo, 'nested-sub', 'package.json'), '{"name":"sub"}\n', 'utf8');
  fs.writeFileSync(path.join(ws.repo, '.gitmodules'), '[submodule "ext"]\n\tpath = vendor/ext # inline comment\n', 'utf8');

  const pfRes = JSON.parse(runHelper(ws, ['preflight', '--cwd', ws.repo], { expect: EXIT.OK }).stdout);
  assert.deepEqual(pfRes.checks.git.symlinkEscapes, ['escaped-dir']);
  assert.ok(!JSON.stringify(pfRes).includes('.env'), '敏感 symlink 路径绝不可写入 preflight 输出');

  const scan2 = JSON.parse(runHelper(ws, ['scan', '--cwd', ws.repo, '--items', '8,10'], { expect: EXIT.OK }).stdout);
  const retVal = scan2.facts.find((f) => f.id === 'retention:status').value;
  assert.ok(retVal.machineInvalidPointers.includes('missing-target:docs/ideas/missing-inbox.md'));
  const boundVal = scan2.facts.find((f) => f.id === 'docs:boundaries').value;
  assert.deepEqual(boundVal.symlinkEscapes, ['escaped-dir']);
  assert.deepEqual(boundVal.nestedGitRoots, ['nested-sub']);
  assert.deepEqual(boundVal.submodulePaths, ['vendor/ext']);
  assert.ok(!boundVal.subprojectRoots.includes('nested-sub'), 'nestedGitRoots 不应混入 subprojectRoots');
  if (fileSymlinkOk) assert.ok(boundVal.excludedCategories.includes('sensitive_file'));
  assert.ok(!JSON.stringify(scan2).includes('.env'), '敏感文件名绝不可写入 facts 输出');
});

test('scan + plan：AI 篡改 facts 退出 1，伪造 machineFp 盘面漂移退出 4，dissent 与全量闭环正常通过', (t) => {
  const ws = makeWorkspace(t);
  fs.writeFileSync(
    path.join(ws.repo, 'package.json'),
    JSON.stringify({ name: 'loop-app', type: 'module', packageManager: 'pnpm@12.3.4', scripts: { test: 'vitest run' } }, null, 2),
    'utf8'
  );
  const answersPath = path.join(ws.out, 'answers.json');
  fs.writeFileSync(
    answersPath,
    JSON.stringify({
      schema: 'lazypack-answers/1',
      origin: 'interactive',
      answers: {
        setup: {
          residentEntry: 'AGENTS.md',
          retention: {
            dimensions: [],
            mode: 'decisions-only',
            paths: { ideas: '', minutes: '', raw_qa: '' },
            visibility: { ideas: 'none', minutes: 'none', raw_qa: 'none' }
          },
          preset: null,
          hookManager: 'native'
        }
      },
      rulings: []
    }, null, 2),
    'utf8'
  );

  const factsPath = path.join(ws.out, 'facts.json');
  runHelper(ws, ['scan', '--cwd', ws.repo, '--items', 'all', '--out', factsPath], { expect: EXIT.OK });
  const facts = JSON.parse(fs.readFileSync(factsPath, 'utf8'));

  // 1. AI 篡改 machine fact 字段 -> 退出 1
  const tampered = structuredClone(facts);
  const cap = tampered.facts.find((f) => f.id === 'roles:capabilities');
  cap.value.codegraphIndexed = true;
  const tamperedFile = path.join(ws.out, 'facts-tampered.json');
  fs.writeFileSync(tamperedFile, JSON.stringify(tampered, null, 2), 'utf8');
  runHelper(ws, ['plan', '--cwd', ws.repo, '--facts', tamperedFile, '--answers', answersPath], { expect: EXIT.ERROR });

  // 2. 伪造自洽 machineFp -> 与真实仓重扫对不上，退出 4
  const forged = structuredClone(tampered);
  forged.machineFp = independentDigest(forged.facts);
  const forgedFile = path.join(ws.out, 'facts-forged.json');
  fs.writeFileSync(forgedFile, JSON.stringify(forged, null, 2), 'utf8');
  runHelper(ws, ['plan', '--cwd', ws.repo, '--facts', forgedFile, '--answers', answersPath], { expect: EXIT.STALE });

  // 3. 写入合法 dissent + repo-visibility 后跑通 plan -> render -> execute -> verify -> report
  const judged = structuredClone(facts);
  judged.judgments = [
    {
      id: 'j-dissent-cap',
      about: 'roles:capabilities',
      kind: 'dissent',
      source: 'ai',
      basis: '对话中尚无外部证明',
      value: { note: 'tool not yet tested' }
    },
    {
      id: 'j-vis',
      about: null,
      kind: 'repo-visibility',
      source: 'ai',
      basis: 'gh repo view verified',
      value: { result: 'private-repo', targets: 1 }
    }
  ];
  const judgedFile = path.join(ws.out, 'facts-judged.json');
  fs.writeFileSync(judgedFile, JSON.stringify(judged, null, 2), 'utf8');

  const planFile = path.join(ws.out, 'plan.json');
  runHelper(ws, ['plan', '--cwd', ws.repo, '--facts', judgedFile, '--answers', answersPath, '--out', planFile], { expect: EXIT.OK });
  const planObj = JSON.parse(fs.readFileSync(planFile, 'utf8'));
  assert.equal(planObj.factsScope, 'full');
  assert.deepEqual(planObj.factsCovers, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  assert.ok(typeof planObj.commandsFactsFp === 'string');

  const execRes = JSON.parse(runHelper(ws, [
    'execute', '--cwd', ws.repo, '--plan', planFile, '--approved-fp', planObj.planFp
  ], { expect: EXIT.OK }).stdout.trim());
  assert.equal(execRes.status, 'applied');

  const resultFile = path.join(ws.out, 'result.json');
  runHelper(ws, [
    'verify', '--cwd', ws.repo, '--plan', planFile, '--baseline', execRes.baselinePath, '--out', resultFile
  ], { expect: EXIT.OK });
  const reportText = runHelper(ws, [
    'report', '--result', resultFile, '--plan', planFile
  ], { expect: EXIT.OK }).stdout;
  assert.match(reportText, /# setup 完成报告/);
  assert.match(reportText, /`partial`/);
});

test('preflight full 模式拒收非 Git 目录与损坏 .git/index；scan 如实暴露 git status 错误并剥离 GIT_* 注入环境变量', (t) => {
  // 1. full 模式遇到非 Git 目录必须阻断
  const wsNoGitFull = makeWorkspace(t, { initGit: false, initPrereqs: true });
  const pfNoGit = JSON.parse(runHelper(wsNoGitFull, ['preflight', '--cwd', wsNoGitFull.repo], { expect: EXIT.ERROR }).stdout);
  assert.equal(pfNoGit.ok, false);
  assert.equal(pfNoGit.checks.git.ok, false);
  assert.equal(pfNoGit.checks.git.isGitRepo, false);
  assert.ok(pfNoGit.blockingReasons.some((r) => r.includes('PREFLIGHT_NOT_GIT_REPO')));

  // 2. 损坏 .git/index 导致 git status 失败时，preflight 阻断且 scan 如实标出 statusOk=false / dirty=null
  const wsCorrupt = makeWorkspace(t);
  fs.writeFileSync(path.join(wsCorrupt.repo, '.git', 'index'), Buffer.from('CORRUPT_INDEX_DATA', 'utf8'));
  const pfCorrupt = JSON.parse(runHelper(wsCorrupt, ['preflight', '--cwd', wsCorrupt.repo], { expect: EXIT.ERROR }).stdout);
  assert.equal(pfCorrupt.ok, false);
  assert.equal(pfCorrupt.checks.git.ok, false);
  assert.equal(pfCorrupt.checks.git.statusOk, false);
  assert.equal(pfCorrupt.checks.git.dirty, null);
  assert.ok(pfCorrupt.blockingReasons.some((r) => r.includes('GIT_STATUS_FAILED')));

  const scanCorrupt = JSON.parse(runHelper(wsCorrupt, ['scan', '--cwd', wsCorrupt.repo, '--items', '1'], { expect: EXIT.OK }).stdout);
  const gitFact = scanCorrupt.facts.find((f) => f.id === 'git:workspace');
  assert.equal(gitFact.value.statusOk, false);
  assert.equal(gitFact.value.dirty, null);
  assert.ok(typeof gitFact.value.statusError === 'string' && gitFact.value.statusError.length > 0);

  // 3. 宿主注入 GIT_CONFIG_* 变量时 scan 必须剥离全部 GIT_*，不得误报告 core.hooksPath=.evil
  const wsEnv = makeWorkspace(t);
  const injectedEnv = {
    ...process.env,
    GIT_CONFIG_COUNT: '1',
    GIT_CONFIG_KEY_0: 'core.hooksPath',
    GIT_CONFIG_VALUE_0: '.evil-hooks'
  };
  const scanEnv = JSON.parse(runHelper(wsEnv, ['scan', '--cwd', wsEnv.repo, '--items', '6'], { expect: EXIT.OK, env: injectedEnv }).stdout);
  const hookMgr = scanEnv.facts.find((f) => f.id === 'hooks:manager').value;
  assert.equal(hookMgr.coreHooksPathEffective, null);
  assert.equal(hookMgr.coreHooksPathLocal, null);
});

test('preflight：缺失 skillRoot 与不可读 issue-tracker/常驻入口均返回结构化失败而非崩溃', async (t) => {
  const ws = makeWorkspace(t);
  const { runPreflight } = await import(pathToFileURL(path.join(ws.skill, 'scripts', 'setup_probe.mjs')).href);
  const missingSkill = path.join(ws.root, 'missing-skill-dir');
  const pf = runPreflight({ cwd: ws.repo, scope: 'full', skillRoot: missingSkill });
  assert.equal(pf.schema, 'lazypack-preflight/1');
  assert.equal(pf.ok, false);
  assert.equal(pf.checks.packageIntegrity.ok, false);
  assert.equal(pf.checks.fixedLayerSnapshot.ok, false);
  assert.ok(pf.blockingReasons.some((r) => r.includes('PACKAGE_INTEGRITY_FAILED')));
  assert.ok(pf.blockingReasons.some((r) => r.includes('FIXED_LAYER_INVALID')));

  if (!IS_WINDOWS && typeof process.getuid === 'function' && process.getuid() !== 0) {
    const trackerAbs = path.join(ws.repo, 'docs', 'agents', 'issue-tracker.md');
    fs.chmodSync(trackerAbs, 0o000);
    try {
      const pfOut1 = path.join(ws.out, 'pf-unreadable-tracker.json');
      runHelper(ws, ['preflight', '--cwd', ws.repo, '--out', pfOut1], { expect: EXIT.ERROR });
      const res1 = JSON.parse(fs.readFileSync(pfOut1, 'utf8'));
      assert.equal(res1.schema, 'lazypack-preflight/1');
      assert.equal(res1.ok, false);
      assert.equal(res1.checks.issueTracker.ok, false);
      assert.ok(res1.blockingReasons.some((r) => r.includes('PREFLIGHT_ISSUE_TRACKER_UNSAFE')));
    } finally {
      if (fs.existsSync(trackerAbs)) fs.chmodSync(trackerAbs, 0o644);
    }

    const agentsAbs = path.join(ws.repo, 'AGENTS.md');
    fs.chmodSync(agentsAbs, 0o000);
    try {
      const pfOut2 = path.join(ws.out, 'pf-unreadable-agents.json');
      runHelper(ws, ['preflight', '--cwd', ws.repo, '--out', pfOut2], { expect: EXIT.ERROR });
      const res2 = JSON.parse(fs.readFileSync(pfOut2, 'utf8'));
      assert.equal(res2.schema, 'lazypack-preflight/1');
      assert.equal(res2.ok, false);
      assert.equal(res2.checks.residentEntry.ok, false);
      assert.ok(res2.blockingReasons.some((r) => r.includes('PREFLIGHT_RESIDENT_UNSAFE')));
    } finally {
      if (fs.existsSync(agentsAbs)) fs.chmodSync(agentsAbs, 0o644);
    }
  }
});

test('scan --items 4：package.json 为 symlink 退出 1', (t) => {
  const ws = makeWorkspace(t);
  const ext = path.join(ws.root, 'ext.json');
  fs.writeFileSync(ext, '{"name":"x"}\n', 'utf8');
  try {
    fs.symlinkSync(ext, path.join(ws.repo, 'package.json'), 'file');
  } catch (err) {
    if (err?.code === 'EPERM') {
      t.skip(`当前环境无创建文件 symlink 权限（${err.code}）`);
      return;
    }
    throw err;
  }
  const res = runHelper(ws, ['scan', '--cwd', ws.repo, '--items', '4'], { expect: EXIT.ERROR });
  assert.match(res.stderr, /package\.json 不是普通文件/);
});
