/**
 * scripts/test_setup_helper_restore_report.mjs
 *
 * setup 管线第 5.9 步会话内三态恢复（restore）与第 6 步诚实完成报告（report）的回归测试。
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

function worktreeSnapshot(repo) {
  const out = {};
  const walk = (dir) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (dir === repo && ent.name === '.git') continue;
      const abs = path.join(dir, ent.name);
      const rel = path.relative(repo, abs).split(path.sep).join('/');
      if (ent.isSymbolicLink()) {
        out[rel] = `symlink:${fs.readlinkSync(abs)}`;
      } else if (ent.isDirectory()) {
        out[`${rel}/`] = 'dir';
        walk(abs);
      } else {
        const st = fs.statSync(abs);
        const mode = IS_WINDOWS ? 'win' : (st.mode & 0o777).toString(8).padStart(3, '0');
        out[rel] = `${crypto.createHash('sha256').update(fs.readFileSync(abs)).digest('hex')}:${mode}`;
      }
    }
  };
  walk(repo);
  return out;
}

function makeWorkspace(t, { initGit = true } = {}) {
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'lazypack-rest-rep-')));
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
    spawnSync('git', ['-C', repo, 'config', 'user.email', 'test@example.com'], { cwd: root, encoding: 'utf8', windowsHide: true });
    spawnSync('git', ['-C', repo, 'config', 'user.name', 'Test'], { cwd: root, encoding: 'utf8', windowsHide: true });
  }
  fs.mkdirSync(path.join(repo, 'docs', 'agents'), { recursive: true });
  fs.writeFileSync(path.join(repo, 'docs', 'agents', 'issue-tracker.md'), '# Tracker\n\nok\n', 'utf8');
  fs.writeFileSync(path.join(repo, 'AGENTS.md'), '## Agent skills\n\n- [tracker](docs/agents/issue-tracker.md)\n', 'utf8');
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

function writeJson(dir, name, obj) {
  const p = path.join(dir, name);
  fs.writeFileSync(p, `${JSON.stringify(obj, null, 2)}\n`, 'utf8');
  return p;
}

function makeOfflinePnpmStubs(stubDir, { failInstall = false } = {}) {
  fs.mkdirSync(stubDir, { recursive: true });
  const runner = path.join(stubDir, 'stub.mjs');
  fs.writeFileSync(runner, `import fs from 'node:fs';
import path from 'node:path';
const argv = process.argv.slice(2);
const cwd = process.cwd();
if (argv[0] === 'add') {
  if (${failInstall ? 'true' : 'false'}) {
    fs.writeFileSync(path.join(cwd, 'pnpm-lock.yaml'), 'lockfileVersion: "9.0"\\n# partial\\n', 'utf8');
    fs.mkdirSync(path.join(cwd, 'node_modules'), { recursive: true });
    fs.writeFileSync(path.join(cwd, 'node_modules', '.partial'), 'partial\\n', 'utf8');
    console.error('ERR_OFFLINE');
    process.exit(1);
  }
  const p = path.join(cwd, 'package.json');
  const pkg = JSON.parse(fs.readFileSync(p, 'utf8'));
  pkg.devDependencies = { ...(pkg.devDependencies || {}), '@biomejs/biome': '2.5.12', typescript: '6.0.3', vitest: '5.0.0', vite: '8.2.2', '@types/node': '^24.0.0' };
  fs.writeFileSync(p, JSON.stringify(pkg, null, 2) + '\\n', 'utf8');
  fs.writeFileSync(path.join(cwd, 'pnpm-lock.yaml'), 'lockfileVersion: "9.0"\\n', 'utf8');
  fs.mkdirSync(path.join(cwd, 'node_modules'), { recursive: true });
  fs.writeFileSync(path.join(cwd, 'node_modules', '.stub'), 'ok\\n', 'utf8');
  process.exit(0);
}
if (argv[0] === 'exec' && argv[2] === '--version') { console.log(argv[1] + ' 0.0.0'); process.exit(0); }
if (argv[0] === 'run') {
  if (argv[1] === 'test') { console.log('No test files found'); process.exit(1); }
  console.log('ok'); process.exit(0);
}
process.exit(0);
`, 'utf8');
  fs.writeFileSync(path.join(stubDir, 'pnpm.cmd'), `@echo off\r\n"${process.execPath}" "${runner}" %*\r\n`, 'utf8');
  const sh = path.join(stubDir, 'pnpm');
  fs.writeFileSync(sh, `#!/bin/sh\nexec "${process.execPath}" "${runner}" "$@"\n`, 'utf8');
  if (!IS_WINDOWS) fs.chmodSync(sh, 0o755);
  const env = { ...process.env };
  const nextPath = `${stubDir}${path.delimiter}${env.PATH ?? env.Path ?? ''}`;
  env.PATH = nextPath;
  if (Object.hasOwn(env, 'Path')) env.Path = nextPath;
  return env;
}

// ---------------------------------------------------------------------------
// 1. 第 5.9 步会话内三态恢复（restore）
// ---------------------------------------------------------------------------

test('第 5.9 步 restore：精确删除新建文件/空目录、还原旧字节与 BOM/CRLF 托管块、恢复 core.hooksPath、--dry-run 与绝不宣称完全回滚', (t) => {
  const ws = makeWorkspace(t);
  const pkgPath = path.join(ws.repo, 'package.json');
  const prePkgBytes = Buffer.from('{\r\n  "name": "restore-app",\r\n  "private": true\r\n}\r\n', 'utf8');
  fs.writeFileSync(pkgPath, prePkgBytes);
  fs.mkdirSync(path.join(ws.repo, 'src'), { recursive: true });
  fs.writeFileSync(path.join(ws.repo, 'src', 'index.ts'), 'export const v = 1;\n', 'utf8');

  // 既有旧版本托管块 + BOM + CRLF + 块外笔记
  const csPath = path.join(ws.repo, 'CODING_STANDARDS.md');
  const preCsBytes = Buffer.concat([
    Buffer.from([0xef, 0xbb, 0xbf]),
    Buffer.from(
      '<!-- custom top -->\r\n' +
      '<!-- lazypack:start block=coding-standards src=DECISIONS.md@0.6.0 gen=1111111111111111 input=2222222222222222 fp=21dddc31109c656c -->\r\n' +
      '# old block\r\n' +
      '<!-- lazypack:end block=coding-standards -->\r\n' +
      '\r\n## user appendix\r\nkeep me\r\n',
      'utf8'
    )
  ]);
  fs.writeFileSync(csPath, preCsBytes);
  const preAgentsBytes = fs.readFileSync(path.join(ws.repo, 'AGENTS.md'));

  const ansFile = writeJson(ws.out, 'ans.json', {
    schema: 'lazypack-answers/1',
    origin: 'preset',
    answers: {
      setup: {
        residentEntry: 'AGENTS.md',
        retention: {
          dimensions: ['ideas', 'minutes'],
          mode: 'hybrid',
          paths: { ideas: 'docs/ideas/inbox.md', minutes: 'docs/interviews', raw_qa: '' },
          visibility: { ideas: 'public-repo', minutes: 'public-repo', raw_qa: 'none' }
        },
        preset: {
          mode: 'declarative',
          id: 'ts-biome-vitest',
          newProject: false,
          installPolicy: 'no-install',
          testBaseline: 'not-run',
          slots: { format: 'accept', lint: 'decline', type: 'n/a', test: 'n/a' }
        },
        hookManager: 'native'
      }
    }
  });

  const factsFile = path.join(ws.out, 'facts.json');
  runHelper(ws, ['scan', '--cwd', ws.repo, '--out', factsFile], { expect: EXIT.OK });
  const planFile = path.join(ws.out, 'plan.json');
  runHelper(ws, ['plan', '--cwd', ws.repo, '--facts', factsFile, '--answers', ansFile, '--out', planFile], { expect: EXIT.OK });
  const planObj = JSON.parse(fs.readFileSync(planFile, 'utf8'));

  const rollbackFile = path.join(ws.out, 'rollback.json');
  const stubsEnv = makeOfflinePnpmStubs(path.join(ws.out, 'stubs'));
  const execRes = JSON.parse(runHelper(ws, [
    'execute', '--cwd', ws.repo, '--plan', planFile, '--approved-fp', planObj.planFp, '--rollback-out', rollbackFile
  ], { expect: EXIT.OK, env: stubsEnv }).stdout.trim());
  assert.equal(execRes.rollbackPath, rollbackFile);
  assert.ok(fs.existsSync(rollbackFile));

  // dry-run 不改动任何工作树文件、权限或 Git 配置
  const worktreeBeforeDry = worktreeSnapshot(ws.repo);
  const gitConfigBeforeDry = fs.readFileSync(path.join(ws.repo, '.git', 'config'));
  const hooksBeforeDry = spawnSync('git', ['-C', ws.repo, 'config', '--local', '--get-all', 'core.hooksPath'], { encoding: 'utf8', windowsHide: true });
  const dryOut = path.join(ws.out, 'restore-dry.json');
  runHelper(ws, ['restore', '--cwd', ws.repo, '--rollback', rollbackFile, '--dry-run', '--out', dryOut], { expect: EXIT.OK });
  const dryRes = JSON.parse(fs.readFileSync(dryOut, 'utf8'));
  assert.equal(dryRes.dryRun, true);
  assert.equal(dryRes.completeRollbackClaim, false);
  assert.equal(dryRes.outcome, 'restored-clean');
  assert.deepEqual(worktreeSnapshot(ws.repo), worktreeBeforeDry, '--dry-run 绝不能改写、删改任何工作树文件或权限位');
  assert.ok(fs.readFileSync(path.join(ws.repo, '.git', 'config')).equals(gitConfigBeforeDry), '--dry-run 绝不能修改 .git/config');
  const hooksAfterDry = spawnSync('git', ['-C', ws.repo, 'config', '--local', '--get-all', 'core.hooksPath'], { encoding: 'utf8', windowsHide: true });
  assert.equal(hooksAfterDry.status, hooksBeforeDry.status);
  assert.equal(hooksAfterDry.stdout, hooksBeforeDry.stdout);

  // 真实恢复
  const restOut = path.join(ws.out, 'restore.json');
  runHelper(ws, ['restore', '--cwd', ws.repo, '--rollback', rollbackFile, '--out', restOut], { expect: EXIT.OK });
  const restRes = JSON.parse(fs.readFileSync(restOut, 'utf8'));
  assert.equal(restRes.schema, 'lazypack-restore/1');
  assert.equal(restRes.dryRun, false);
  assert.equal(restRes.outcome, 'restored-clean');
  assert.equal(restRes.completeRollbackClaim, false);
  assert.equal(JSON.stringify(restRes).includes('git reset'), false);
  assert.equal(JSON.stringify(restRes).includes('git clean'), false);

  assert.ok(fs.readFileSync(pkgPath).equals(prePkgBytes), 'package.json 应恢复完整写入前原字节');
  assert.ok(fs.readFileSync(csPath).equals(preCsBytes), 'CODING_STANDARDS.md 应还原含 BOM/CRLF/旧版标记头完整原字节');
  assert.ok(fs.readFileSync(path.join(ws.repo, 'AGENTS.md')).equals(preAgentsBytes));
  assert.equal(fs.existsSync(path.join(ws.repo, '.githooks', 'pre-commit')), false);
  assert.equal(fs.existsSync(path.join(ws.repo, '.githooks')), false, '新建空目录 .githooks 应逆序安全删除');
  assert.equal(fs.existsSync(path.join(ws.repo, 'docs', 'ideas', 'inbox.md')), false);
  assert.equal(fs.existsSync(path.join(ws.repo, 'docs', 'ideas')), false);
  assert.equal(fs.existsSync(path.join(ws.repo, 'docs', 'interviews')), false);
  assert.equal(fs.existsSync(path.join(ws.repo, 'RELEASE.md')), false);
  assert.equal(fs.existsSync(path.join(ws.repo, 'CHANGELOG.md')), false);

  const hooksCfg = spawnSync('git', ['-C', ws.repo, 'config', '--local', '--get-all', 'core.hooksPath'], { encoding: 'utf8', windowsHide: true });
  assert.equal(hooksCfg.status, 1, 'core.hooksPath 仅等于代理写入值时应撤销恢复为未设置');

  // 重复执行同一快照：幂等返回 restored-clean 且 gitHooksPath 为 already-restored
  const secondOut = path.join(ws.out, 'restore-second.json');
  runHelper(ws, ['restore', '--cwd', ws.repo, '--rollback', rollbackFile, '--out', secondOut], { expect: EXIT.OK });
  const secondRes = JSON.parse(fs.readFileSync(secondOut, 'utf8'));
  assert.equal(secondRes.outcome, 'restored-clean');
  assert.equal(secondRes.gitHooksPath.status, 'already-restored');
});

test('第 5.9 步 restore：外部手改/core.hooksPath 变更/多值路由均触发 conflict-preserved，非空目录与依赖残留不暴力删除', (t) => {
  const ws = makeWorkspace(t);
  fs.writeFileSync(path.join(ws.repo, 'package.json'), JSON.stringify({ name: 'res-app', packageManager: 'pnpm@12.3.4' }, null, 2), 'utf8');
  fs.mkdirSync(path.join(ws.repo, 'src'), { recursive: true });
  fs.writeFileSync(path.join(ws.repo, 'src', 'a.ts'), 'export const a = 1;\n', 'utf8');

  const ansFile = writeJson(ws.out, 'ans.json', {
    schema: 'lazypack-answers/1',
    origin: 'preset',
    answers: {
      setup: {
        residentEntry: 'AGENTS.md',
        retention: {
          dimensions: ['minutes'],
          mode: 'minutes-only',
          paths: { ideas: '', minutes: 'docs/interviews', raw_qa: '' },
          visibility: { ideas: 'none', minutes: 'public-repo', raw_qa: 'none' }
        },
        preset: {
          mode: 'declarative',
          id: 'ts-biome-vitest',
          newProject: false,
          installPolicy: 'run',
          testBaseline: 'not-run',
          slots: { format: 'accept', lint: 'decline', type: 'n/a', test: 'n/a' }
        },
        hookManager: 'native'
      }
    }
  });
  const factsFile = path.join(ws.out, 'f.json');
  runHelper(ws, ['scan', '--cwd', ws.repo, '--out', factsFile], { expect: EXIT.OK });
  const planFile = path.join(ws.out, 'p.json');
  runHelper(ws, ['plan', '--cwd', ws.repo, '--facts', factsFile, '--answers', ansFile, '--out', planFile], { expect: EXIT.OK });
  const planObj = JSON.parse(fs.readFileSync(planFile, 'utf8'));
  const rollbackFile = path.join(ws.out, 'rb.json');

  // 模拟依赖安装失败残留 pnpm-lock.yaml，且 Hook/RELEASE 写出完成
  const failEnv = makeOfflinePnpmStubs(path.join(ws.out, 'stubs-fail'), { failInstall: true });
  runHelper(ws, [
    'execute', '--cwd', ws.repo, '--plan', planFile, '--approved-fp', planObj.planFp, '--rollback-out', rollbackFile
  ], { expect: EXIT.OK, env: failEnv });

  // 模拟用户在执行后手改了 RELEASE.md，在新建的 docs/interviews 中写了用户笔记，且改了 core.hooksPath 为自定义路由
  fs.appendFileSync(path.join(ws.repo, 'RELEASE.md'), '\n用户手写笔记\n', 'utf8');
  fs.writeFileSync(path.join(ws.repo, 'docs', 'interviews', 'user-note.md'), 'keep me\n', 'utf8');
  spawnSync('git', ['-C', ws.repo, 'config', '--local', '--add', 'core.hooksPath', '.husky'], { encoding: 'utf8', windowsHide: true });

  const conflictOut = path.join(ws.out, 'restore-conflict.json');
  const rProc = runHelper(ws, ['restore', '--cwd', ws.repo, '--rollback', rollbackFile, '--out', conflictOut], { expect: EXIT.ERROR });
  assert.match(rProc.stderr, /外部修改|配置冲突/);
  const rObj = JSON.parse(fs.readFileSync(conflictOut, 'utf8'));
  assert.equal(rObj.outcome, 'partial-conflict');
  assert.equal(rObj.completeRollbackClaim, false);
  assert.equal(rObj.files.find((f) => f.path === 'RELEASE.md').status, 'conflict-preserved');
  assert.equal(rObj.directories.find((d) => d.path === 'docs/interviews').status, 'non-empty-preserved');
  assert.equal(rObj.gitHooksPath.status, 'conflict-preserved');
  assert.ok(rObj.residualPaths.includes('RELEASE.md'));
  assert.ok(rObj.residualPaths.includes('docs/interviews/'));
  assert.ok(rObj.residualPaths.includes('node_modules'), '不可暴力删除的安装残留 node_modules 应如实列入残留');
  assert.equal(fs.existsSync(path.join(ws.repo, 'pnpm-lock.yaml')), false, 'S_curr==S_agent 的新增锁文件应被精确删除');
  assert.ok(fs.existsSync(path.join(ws.repo, 'node_modules', '.partial')), '包管理器目录残留应保留不暴力删除');
  assert.ok(fs.existsSync(path.join(ws.repo, 'RELEASE.md')));
  assert.ok(fs.existsSync(path.join(ws.repo, 'docs', 'interviews', 'user-note.md')));

  // 输出不允许覆写输入快照
  runHelper(ws, ['restore', '--cwd', ws.repo, '--rollback', rollbackFile, '--out', rollbackFile], { expect: EXIT.UNSAFE });
});

test('第 5.9 步：execute 中途失败在证据目录写出 rollback.json，且支持 POSIX 硬链与跨仓拒恢复防线', async (t) => {
  const ws = makeWorkspace(t);
  const wsOther = makeWorkspace(t);
  fs.writeFileSync(path.join(ws.repo, 'package.json'), JSON.stringify({ name: 'fail-mid', packageManager: 'pnpm@12.3.4' }, null, 2), 'utf8');

  const ansFile = writeJson(ws.out, 'ans.json', {
    schema: 'lazypack-answers/1',
    origin: 'preset',
    answers: {
      setup: {
        residentEntry: 'AGENTS.md',
        retention: { dimensions: [], mode: 'decisions-only', paths: { ideas: '', minutes: '', raw_qa: '' }, visibility: { ideas: 'none', minutes: 'none', raw_qa: 'none' } },
        preset: { mode: 'declarative', id: 'ts-biome-vitest', newProject: false, installPolicy: 'no-install', testBaseline: 'not-run', slots: { format: 'decline', lint: 'decline', type: 'decline', test: 'decline' } },
        hookManager: 'native'
      }
    }
  });
  const factsFile = path.join(ws.out, 'f.json');
  runHelper(ws, ['scan', '--cwd', ws.repo, '--out', factsFile], { expect: EXIT.OK });
  const planFile = path.join(ws.out, 'p.json');
  runHelper(ws, ['plan', '--cwd', ws.repo, '--facts', factsFile, '--answers', ansFile, '--out', planFile], { expect: EXIT.OK });
  const planObj = JSON.parse(fs.readFileSync(planFile, 'utf8'));

  // 触发 execute 在写完前序文件后失败：先把 CODING_STANDARDS.md 替换成目录使后续步骤中途出错，或者用已存在且在 execute 启动时改坏的目标：
  // 构造一个带 package.json patch + CODING_STANDARDS.md 的正常计划，执行中途 changelog.mjs 失败是不好制造；改用修改 managed-block-write 的模板使其后写失败？不改校验通过就用合法场景：
  // 创建带 dep-install 和 Hook，并在 Hook 写入前的某个 seed 放进目录冲突：在 plan 后把 scripts/changelog.mjs 创为已出现 -> TARGET_BASELINE_DRIFT_BLOCKED 拦截前不写入。
  // 如果把 CODING_STANDARDS.md 的基线保持不存在，写到 RELEASE.md 前如果把 RELEASE.md 锁成只读或目录冲突 -> 等：先建好计划里不存在的 scripts/check_report_layers.mjs 让它跑到 seed 时才报错！
  const pCopy = structuredClone(planObj);
  assert.ok(pCopy.actions.some((a) => a.action === 'seed-copy-if-absent' && a.path === 'scripts/check_report_layers.mjs'));
  // 绕过前序 actionTargetSnapshot？不行，targetBaseline 必须一致。所以在 plan 之后、execute 之前保持 CODING_STANDARDS 不在：改为先写入一个会被 execute 过程中破坏？
  // Actually look: manifest-init / manifest-patch writes package.json BEFORE managed-block-write! No, actionTargetSnapshot checks ALL action paths at start!
  // Wait: chmod-exec fails in the middle if on POSIX? No, if CODING_STANDARDS.md is first and RELEASE.md has a race or if baseline is passed from external that succeeds start check? Yes! Or simply run execute when an internal step like changelog init fails: what triggers mid-execute failure? A dep-install is fail-forward. How about `hooksPath` written to `.git/config` by an action BEFORE a failing step? Wait: `git-config-set` IS last; `managed-block-write` on `AGENTS.md` runs before `git-config-set`. If before calling execute, user had already verified `targetBaseline`, and `managed-block-write` runs in order, then inside `execute` if a later step hits error (e.g. `.git` config locked or missing template only happens early). Wait: on POSIX/Win, `chmod` only runs last. What IS mid-execute failure?
  // 只要在一个测试目录中故意将 `.git/config.lock` 存在！Git `config --add` 会失败，而前面所有的 `CODING_STANDARDS.md`、`RELEASE.md`、`docs/agents/roles.md`、`.githooks/pre-commit`、`AGENTS.md`、`CHANGELOG.md` 全部已经写完！完美！！
  const hookAnsFile = writeJson(ws.out, 'ans-hook.json', {
    schema: 'lazypack-answers/1',
    origin: 'preset',
    answers: {
      setup: {
        residentEntry: 'AGENTS.md',
        retention: { dimensions: [], mode: 'decisions-only', paths: { ideas: '', minutes: '', raw_qa: '' }, visibility: { ideas: 'none', minutes: 'none', raw_qa: 'none' } },
        preset: {
          mode: 'resolved', id: 'ts-biome-vitest', version: '1.0.0',
          slots: {
            format: { state: 'wired', command: 'echo ok', provenance: 'wired:existing:pre-existing' },
            lint: { state: 'missing', command: '', provenance: 'missing:none:no-tool' },
            type: { state: 'missing', command: '', provenance: 'missing:none:no-tool' },
            test: { state: 'missing', command: '', provenance: 'missing:none:no-tool' }
          }
        },
        hookManager: 'native'
      }
    }
  });
  const hookPlanFile = path.join(ws.out, 'p-hook.json');
  runHelper(ws, ['plan', '--cwd', ws.repo, '--facts', factsFile, '--answers', hookAnsFile, '--out', hookPlanFile], { expect: EXIT.OK });
  const hookPlan = JSON.parse(fs.readFileSync(hookPlanFile, 'utf8'));

  // 制造 .git/config.lock 阻塞最后一步 git-config-set，并验证 --rollback-out 请求路径在中途失败时同样写出快照
  const gitConfigLock = path.join(ws.repo, '.git', 'config.lock');
  fs.writeFileSync(gitConfigLock, 'locked\n', 'utf8');
  const requestedMidRollback = path.join(ws.out, 'requested-mid-rollback.json');
  const failExec = runHelper(
    ws,
    ['execute', '--cwd', ws.repo, '--plan', hookPlanFile, '--approved-fp', hookPlan.planFp, '--rollback-out', requestedMidRollback],
    { expect: EXIT.ERROR }
  );
  fs.unlinkSync(gitConfigLock);
  assert.ok(fs.existsSync(requestedMidRollback), 'execute 中途失败时必须写出用户请求的 --rollback-out');
  assert.match(failExec.stderr, /回滚快照：/);
  const evidenceMatch = /恢复证据目录：([^\r\n]+)/.exec(failExec.stderr);
  const internalRbMatch = /内部回滚副本：([^\r\n]+)/.exec(failExec.stderr);
  assert.ok(internalRbMatch && fs.existsSync(internalRbMatch[1].trim()));
  const midRollbackPath = requestedMidRollback;
  if (evidenceMatch) t.after(() => fs.rmSync(evidenceMatch[1].trim(), { recursive: true, force: true }));

  assert.ok(fs.existsSync(path.join(ws.repo, 'CODING_STANDARDS.md')), '失败前写入的文件确实在盘上');

  // 验证未写入 git-config-set 时即使外部在失败期间设置了 core.hooksPath=.githooks，也不误删
  const midSnapObj = JSON.parse(fs.readFileSync(midRollbackPath, 'utf8'));
  assert.equal(midSnapObj.gitHooksPath.agentWrittenValue, null, 'git-config-set 未写入成功绝不可认领 .githooks');

  // POSIX 下新建文件仅修改权限位时触发 conflict-preserved 不误删（先 dryRun 不动盘面，再改回 0o644 还原）
  if (!IS_WINDOWS) {
    const newCsPath = path.join(ws.repo, 'CODING_STANDARDS.md');
    const origMode = fs.statSync(newCsPath).mode & 0o777;
    fs.chmodSync(newCsPath, 0o755);
    const modeConflictOut = path.join(ws.out, 'restore-mode-conflict.json');
    runHelper(ws, ['restore', '--cwd', ws.repo, '--rollback', midRollbackPath, '--dry-run', '--out', modeConflictOut], { expect: EXIT.ERROR });
    assert.equal(JSON.parse(fs.readFileSync(modeConflictOut, 'utf8')).files.find((f) => f.path === 'CODING_STANDARDS.md').status, 'conflict-preserved');
    fs.chmodSync(newCsPath, origMode);
  }

  // 跨仓恢复拒绝
  runHelper(ws, ['restore', '--cwd', wsOther.repo, '--rollback', midRollbackPath], { expect: EXIT.ERROR });

  // 对原仓恢复 -> 精确清理中途失败前已写的文件
  runHelper(ws, ['restore', '--cwd', ws.repo, '--rollback', midRollbackPath], { expect: EXIT.OK });
  assert.equal(fs.existsSync(path.join(ws.repo, 'CODING_STANDARDS.md')), false);
  assert.equal(fs.existsSync(path.join(ws.repo, '.githooks', 'pre-commit')), false);

  // POSIX 多硬链接拒恢复保护 & recordAgentPostState 未归属外部并发修改隔离保护
  const restoreMod = await import(pathToFileURL(path.join(ws.skill, 'scripts', 'setup_restore_report.mjs')).href);
  {
    const extWs = makeWorkspace(t);
    fs.writeFileSync(path.join(extWs.repo, 'README.md'), 'before\n', 'utf8');
    const dummyPlan = {
      planFp: 'f'.repeat(64),
      actions: [
        { action: 'managed-block-write', path: 'CODING_STANDARDS.md' },
        { action: 'seed-copy-if-absent', path: 'CHANGELOG.md' },
        { action: 'directory-create-if-absent', path: 'docs/interviews' }
      ]
    };
    const preSnap = restoreMod.capturePreStateSnapshot({ repoRoot: extWs.repo, plan: dummyPlan });
    // 模拟：agentWrites 为空（还没写任何文件就中止），此时外部进程改坏了 CODING_STANDARDS.md、建了 docs/interviews、设了 core.hooksPath=.githooks
    fs.writeFileSync(path.join(extWs.repo, 'CODING_STANDARDS.md'), 'external-created\n', 'utf8');
    fs.mkdirSync(path.join(extWs.repo, 'docs', 'interviews'), { recursive: true });
    spawnSync('git', ['-C', extWs.repo, 'config', '--local', 'core.hooksPath', '.githooks'], { encoding: 'utf8', windowsHide: true });
    const postSnap = restoreMod.recordAgentPostState(preSnap, {
      repoRoot: extWs.repo,
      results: [],
      agentWrites: new Map(),
      agentCreatedDirs: new Set(),
      hooksWriteState: { writtenValue: null }
    });
    assert.equal(postSnap.gitHooksPath.agentWrittenValue, null);
    assert.deepEqual(postSnap.createdDirectories, []);
    const conflictOut = restoreMod.restoreFromSnapshot({ cwd: extWs.repo, snapshot: postSnap });
    assert.equal(conflictOut.outcome, 'partial-conflict');
    assert.equal(conflictOut.files.find((f) => f.path === 'CODING_STANDARDS.md').status, 'conflict-preserved');
    assert.equal(fs.readFileSync(path.join(extWs.repo, 'CODING_STANDARDS.md'), 'utf8'), 'external-created\n', '未归属变更绝不能在恢复时被删除');
    assert.equal(conflictOut.gitHooksPath.status, 'not-modified');
    const extHooks = spawnSync('git', ['-C', extWs.repo, 'config', '--local', '--get-all', 'core.hooksPath'], { encoding: 'utf8', windowsHide: true });
    assert.equal(extHooks.stdout.trim(), '.githooks', '未由代理写入的 core.hooksPath 绝不能被恢复删除');
  }

  if (!IS_WINDOWS) {
    const rbSnap = JSON.parse(fs.readFileSync(midRollbackPath, 'utf8'));
    const entry = rbSnap.files.find((f) => f.path === 'CODING_STANDARDS.md');
    fs.writeFileSync(path.join(ws.repo, 'CODING_STANDARDS.md'), Buffer.from(crypto.createHash('sha256').update('x').digest('hex'), 'utf8'));
    // 使 currSha256 === agentSha256，但附加多硬链接
    const outside = path.join(ws.root, 'outside-link.md');
    const preCsBuf = Buffer.from('a'.repeat(16), 'utf8');
    fs.writeFileSync(outside, preCsBuf);
    entry.agentExists = true;
    entry.preExists = true;
    entry.preSha256 = crypto.createHash('sha256').update(preCsBuf).digest('hex');
    entry.preBytesBase64 = preCsBuf.toString('base64');
    entry.agentSha256 = entry.preSha256; // 绕过 preEquals 提前返回以便走到 nlink 检查：使 pre != curr 而 agent == curr
    entry.preSha256 = '0'.repeat(64);
    entry.preBytesBase64 = Buffer.from('diff', 'utf8').toString('base64');
    entry.touched = true;
    fs.rmSync(path.join(ws.repo, 'CODING_STANDARDS.md'));
    fs.linkSync(outside, path.join(ws.repo, 'CODING_STANDARDS.md'));
    const hlSnapPath = writeJson(ws.out, 'rb-hardlink.json', rbSnap);
    const hlOut = path.join(ws.out, 'restore-hl.json');
    runHelper(ws, ['restore', '--cwd', ws.repo, '--rollback', hlSnapPath, '--out', hlOut], { expect: EXIT.ERROR });
    assert.equal(JSON.parse(fs.readFileSync(hlOut, 'utf8')).files.find((f) => f.path === 'CODING_STANDARDS.md').status, 'conflict-preserved');
  }
});

// ---------------------------------------------------------------------------
// 2. 第 6 步诚实完成报告渲染（report）
// ---------------------------------------------------------------------------

test('第 6 步 report：preset 提示、四态 outcome、ran=false 不省略、pytest=5 与 Vitest not-ready、install-failed、paused 与双阶段合并', (t) => {
  const ws = makeWorkspace(t);
  const planFile = writeJson(ws.out, 'plan-stage1.json', {
    schema: 'lazypack-plan/1',
    repoRoot: ws.repo,
    planFp: 'a'.repeat(64),
    paused: [{ path: 'RELEASE.md', block: 'release-discipline', state: 'paused' }],
    aiItems: ['j-cov', 'artifacts-section3:README.md']
  });

  const resLayer0 = writeJson(ws.out, 'result-layer0.json', {
    schema: 'lazypack-result/1',
    repoRoot: ws.repo,
    planFp: 'a'.repeat(64),
    answersOrigin: 'preset',
    outcome: 'blocked',
    actions: [
      { action: 'dep-install', path: 'package.json', effect: 'run', status: 'failed', ok: false, evidence: { attempts: 2, exit: 1, residualFiles: ['pnpm-lock.yaml'], rollbackClaim: false } },
      { action: 'artifacts-register-write', path: 'docs/ARTIFACTS.md', effect: 'create', status: 'applied', ok: true, evidence: { fp: '1234567890abcdef' } }
    ],
    slots: [
      { slot: 'format', state: 'install-failed', command: '', provenance: 'install-failed:preset:install-error', baseline: { status: 'not-run', ran: false, exit: null, reason: 'dep-install 失败' }, runtime: { ran: false, reached: null, lines: [] } },
      { slot: 'type', state: 'wired', command: 'uv run --no-sync ty check', provenance: 'wired:preset:recommended', baseline: { status: 'passed', ran: true, exit: 0 }, runtime: { ran: false, reached: null, lines: [] } },
      { slot: 'test', state: 'wired', command: 'uv run --no-sync pytest', provenance: 'wired:existing:pre-existing', baseline: { status: 'failed (no tests collected)', ran: true, exit: 5 }, runtime: { ran: true, reached: true, lines: ['[lazypack] test check failed!'] } }
    ],
    provision: {
      install: {
        command: 'pnpm add -D @biomejs/biome',
        policy: 'run',
        status: 'failed',
        attempts: 2,
        exit: 1,
        timedOut: false,
        residualFiles: ['pnpm-lock.yaml'],
        rollbackClaim: false,
        partialWritePossible: true,
        detail: 'ERR_OFFLINE'
      },
      callable: {
        biome: { tool: 'biome', command: 'pnpm exec biome --version', ran: false, exit: null, ok: false, decides: ['format'] }
      },
      baseline: {}
    },
    checks: [
      { id: 'managed-blocks', command: 'node managed_blocks.mjs verify', expectExit: 0, exit: 0, ran: true, timedOut: false, status: 'passed', failures: [] },
      { id: 'hook-static', command: 'node verify_hook_install.mjs', expectExit: 0, exit: 0, ran: true, timedOut: false, status: 'passed', code: 'CONFIGURED_STATIC_ONLY', executableBit: 'verified' },
      { id: 'hook-runtime', command: 'git hook run pre-commit', expectExit: 0, exit: 1, ran: true, timedOut: false, status: 'failed', invocation: 'verified', gate: 'failed' }
    ]
  });

  const resResident = writeJson(ws.out, 'result-resident.json', {
    schema: 'lazypack-result/1',
    repoRoot: ws.repo,
    planFp: 'b'.repeat(64),
    answersOrigin: 'interactive',
    outcome: 'done',
    actions: [
      { action: 'managed-block-write', path: 'AGENTS.md', effect: 'append', status: 'applied', ok: true }
    ],
    slots: [
      { slot: 'test', state: 'wired', command: 'pnpm test', provenance: 'wired:preset:recommended', baseline: { status: 'failed (ExitCode 1: no test files found)', summaryTag: 'not-ready', ran: true, exit: 1 }, runtime: { ran: false, reached: null, lines: [] } }
    ],
    checks: [
      { id: 'managed-blocks', command: 'node managed_blocks.mjs verify', expectExit: 0, exit: 0, ran: true, timedOut: false, status: 'passed', failures: [] },
      { id: 'hook-static', command: 'node verify_hook_install.mjs', expectExit: 0, exit: null, ran: false, timedOut: false, status: 'not-run', reason: '无原生 Hook 写入，不适用' },
      { id: 'hook-runtime', command: 'git hook run pre-commit', expectExit: 0, exit: null, ran: false, timedOut: false, status: 'not-run', reason: '未实跑' }
    ]
  });

  const mdOut = path.join(ws.out, 'report.md');
  runHelper(ws, ['report', '--result', resLayer0, '--result', resResident, '--plan', planFile, '--out', mdOut], { expect: EXIT.OK });
  const md = fs.readFileSync(mdOut, 'utf8');
  assert.match(md, /整体结论 \(outcome\)\*\*：`blocked`/, '多 result 合并优先级应为 blocked > partial > done > noop');
  assert.match(md, /回答来自预置文件/);
  assert.match(md, /RELEASE\.md.*保持受保护原样/);
  assert.match(md, /`install-failed` 门禁槽位/);
  assert.match(md, /rollbackClaim=false/);
  assert.match(md, /pnpm-lock\.yaml/);
  assert.match(md, /正常收集且无用例（exit=5）/);
  assert.match(md, /\| `type` \| `wired` \| `uv run --no-sync ty check`/);
  assert.match(md, /\| `test` \| `wired` \| `pnpm test` \| `wired:preset:recommended` \| .*\[not-ready\]/);
  assert.match(md, /未运行 \(not-run\)/);
  assert.match(md, /Git 调用已验证，但门禁检查失败/);
  assert.match(md, /git config core\.hooksPath \.githooks/);

  // 顺序无关：调换两份 --result 参数顺序产出相同 outcome、answersOrigin 与全量合并后的 4 个 slots
  const jsonReversed = JSON.parse(runHelper(ws, [
    'report', '--result', resResident, '--result', resLayer0, '--format', 'json'
  ], { expect: EXIT.OK }).stdout);
  assert.equal(jsonReversed.schema, 'lazypack-report/1');
  assert.equal(jsonReversed.outcome, 'blocked');
  assert.equal(jsonReversed.answersOrigin, 'preset');
  assert.equal(jsonReversed.presetSourceNotice, '回答来自预置文件');
  assert.equal(jsonReversed.slots.length, 4);
  assert.ok(jsonReversed.slots.some((s) => s.slot === 'test' && s.command === 'uv run --no-sync pytest'));
  assert.ok(jsonReversed.slots.some((s) => s.slot === 'test' && s.command === 'pnpm test'));

  // 无 preset 与无 Hook（全拒绝 noop）表述验证
  const resNoop = writeJson(ws.out, 'result-noop.json', {
    schema: 'lazypack-result/1',
    repoRoot: ws.repo,
    planFp: 'c'.repeat(64),
    answersOrigin: 'interactive',
    outcome: 'noop',
    actions: [{ action: 'managed-block-write', path: 'CODING_STANDARDS.md', effect: 'noop', status: 'applied', ok: true }],
    slots: [],
    checks: [{ id: 'hook-runtime', command: 'git hook run pre-commit', expectExit: 0, exit: null, ran: false, timedOut: false, status: 'not-run', reason: '不适用' }]
  });
  const mdNoop = runHelper(ws, ['report', '--result', resNoop], { expect: EXIT.OK }).stdout;
  assert.equal(mdNoop.includes('回答来自预置文件'), false);
  assert.match(mdNoop, /未生成原生 Hook（全拒绝分支或已跳过原生 Hook 接线）/);
  assert.equal(mdNoop.includes('git config core.hooksPath .githooks'), false);

  // 全已有工具（provenance 全 null）省略配方出处文案
  const resExistingOnly = writeJson(ws.out, 'result-existing.json', {
    schema: 'lazypack-result/1',
    repoRoot: ws.repo,
    planFp: 'd'.repeat(64),
    answersOrigin: 'interactive',
    outcome: 'partial',
    actions: [{ action: 'managed-block-write', path: '.githooks/pre-commit', effect: 'create', status: 'applied', ok: true }],
    slots: [{ slot: 'format', state: 'wired', command: 'npm run format', provenance: null, runtime: { ran: false, reached: null, lines: [] } }],
    checks: [{ id: 'hook-static', command: 'node verify_hook_install.mjs', expectExit: 0, exit: 0, ran: true, timedOut: false, status: 'passed', code: 'CONFIGURED_STATIC_ONLY', executableBit: 'verified' }]
  });
  const mdExisting = runHelper(ws, ['report', '--result', resExistingOnly], { expect: EXIT.OK }).stdout;
  assert.match(mdExisting, /全部已有工具，省略配方出处/);

  // 安全防线：--out 指向仓内或覆写输入退出 3；跨仓合并退出 1
  runHelper(ws, ['report', '--result', resNoop, '--out', path.join(ws.repo, 'report.md')], { expect: EXIT.UNSAFE });
  runHelper(ws, ['report', '--result', resNoop, '--out', resNoop], { expect: EXIT.UNSAFE });
  const resOther = writeJson(ws.out, 'result-other.json', {
    schema: 'lazypack-result/1',
    repoRoot: path.join(ws.root, 'other-repo'),
    planFp: 'e'.repeat(64),
    answersOrigin: 'preset',
    outcome: 'done',
    actions: [],
    slots: [],
    checks: []
  });
  runHelper(ws, ['report', '--result', resNoop, '--result', resOther], { expect: EXIT.ERROR });
});
