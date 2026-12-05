/**
 * scripts/test_execution_playbooks.mjs
 *
 * #135 execution-playbooks 按需配方单元回归测试：
 *   1. 验证随包资产完整性（10 份 Playbook、24 条原则叶短索引与叶、子代理契约、
 *      验证技能模板三大铁律、多引擎映射表、NOTICE.md）及 check_playbooks.mjs 退出 0；
 *   2. 按 execution-playbooks.unit.json 的 files 与 verify 在临时仓跑通正例(0)与预期失败自检(1)；
 *   3. 预期失败用例覆盖：extends 目标缺失、循环继承、相对链接/锚点断链、
 *      缺必填 frontmatter、原则短索引与叶失配、越界自动合并/worktree/SessionStart/硬编码模型；
 *   4. 通过 setup_helper.mjs 验证常驻 AGENTS.md +0 字节增量、17 项落盘与幂等保留、
 *      verify 的 playbooks-static 拦截篡改，以及非法配方/伪造动作阻断。
 *
 * 经 scripts/run_tests.mjs --fast 运行，只用 Node 标准库与 git。
 */

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SKILL_SRC = path.join(REPO_ROOT, 'skills', 'lazypack-setup');
const ASSETS_SRC = path.join(SKILL_SRC, 'assets', 'execution-playbooks');
const UNIT_PATH = path.join(SKILL_SRC, 'recipes', 'execution-playbooks.unit.json');
const CHECKER_SRC = path.join(ASSETS_SRC, 'scripts', 'check_playbooks.mjs');
const TS_FIXTURE = path.join(REPO_ROOT, 'scripts', 'fixtures', 'clean-room', 'ts-new');

const EXPECTED_PLAYBOOKS = [
  'autonomous-run',
  'babysit',
  'bug-fix',
  'feature',
  'investigation',
  'multi-phase-plan',
  'opening-a-pr',
  'pause-safely',
  'refactoring',
  'session-pickup'
];

function run(command, args, { cwd, expect } = {}) {
  const proc = spawnSync(command, args, { cwd, encoding: 'utf8', timeout: 60000, windowsHide: true });
  if (proc.error) throw new Error(`执行失败 ${command}: ${proc.error.message}`);
  if (expect && !expect.includes(proc.status)) {
    throw new Error(`${command} ${args.join(' ')} 退出码 ${proc.status}，预期 ${expect.join('/')}\nstdout: ${proc.stdout}\nstderr: ${proc.stderr}`);
  }
  return { status: proc.status, stdout: proc.stdout, stderr: proc.stderr, out: `${proc.stdout}${proc.stderr}` };
}

function resignPlan(plan) {
  const { planFp: _oldFp, ...withoutFp } = plan;
  const canonical = (v) =>
    Array.isArray(v)
      ? `[${v.map(canonical).join(',')}]`
      : v !== null && typeof v === 'object'
        ? `{${Object.keys(v).sort((a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b))).map((k) => `${JSON.stringify(k)}:${canonical(v[k])}`).join(',')}}`
        : JSON.stringify(v);
  return {
    ...withoutFp,
    planFp: crypto.createHash('sha256').update(Buffer.from(canonical(withoutFp), 'utf8')).digest('hex')
  };
}

function makeTargetRepoFromUnit(t) {
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'lazypack-playbooks-target-')));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const unit = JSON.parse(fs.readFileSync(UNIT_PATH, 'utf8'));
  for (const entry of unit.files) {
    const src = path.join(SKILL_SRC, ...entry.source.split('/'));
    const dst = path.join(root, ...entry.target.split('/'));
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.copyFileSync(src, dst);
  }
  return { root, unit };
}

function makePipelineWorkspace(t, { withRecipe = true } = {}) {
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'lazypack-playbooks-pipe-')));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const skill = path.join(root, 'lazypack-setup');
  const repo = path.join(root, 'repo');
  const artifacts = path.join(root, 'artifacts');
  fs.cpSync(SKILL_SRC, skill, {
    recursive: true,
    filter: (src) => !/[\\/](node_modules|\.git)([\\/]|$)/.test(src)
  });
  fs.cpSync(path.join(TS_FIXTURE, 'repo'), repo, { recursive: true });
  fs.mkdirSync(artifacts);
  run('git', ['init', '--quiet', repo], { cwd: root, expect: [0] });

  const unit = JSON.parse(fs.readFileSync(path.join(skill, 'presets', 'ts-biome-vitest.unit.json'), 'utf8'));
  const card = fs.readFileSync(path.join(skill, 'presets', 'ts-biome-vitest.md'), 'utf8');
  const version = /^version: (\S+)\s*$/m.exec(card)?.[1];
  const slots = Object.fromEntries(
    unit.provides.map((slot, index) => [
      slot,
      {
        state: 'wired',
        command: unit.verify[index].command,
        provenance: 'wired:preset:recommended'
      }
    ])
  );
  const retentionRef = fs.readFileSync(path.join(skill, 'references', 'retention-sections.md'), 'utf8').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
  const retentionSrc = crypto.createHash('sha256').update(Buffer.from(retentionRef, 'utf8')).digest('hex').slice(0, 16);
  const setup = {
    residentEntry: 'AGENTS.md',
    retention: {
      dimensions: ['ideas', 'minutes'],
      mode: 'hybrid',
      paths: { ideas: 'docs/ideas/inbox.md', minutes: 'docs/interviews', raw_qa: '' },
      retentionSrc,
      visibility: { ideas: 'public-repo', minutes: 'public-repo', raw_qa: 'none' }
    },
    preset: { id: 'ts-biome-vitest', version, slots },
    ...(withRecipe ? { recipes: ['execution-playbooks'] } : {})
  };
  const answersObj = { schema: 'lazypack-answers/1', origin: 'preset', answers: { setup }, rulings: [] };
  const answersPath = path.join(artifacts, 'answers.json');
  fs.writeFileSync(answersPath, `${JSON.stringify(answersObj, null, 2)}\n`, 'utf8');

  return { root, skill, repo, artifacts, answersPath };
}

function runSetupPass(ws, passName) {
  const dir = path.join(ws.artifacts, passName);
  fs.mkdirSync(dir, { recursive: true });
  const helperPath = path.join(ws.skill, 'scripts', 'setup_helper.mjs');
  const factsPath = path.join(dir, 'facts.json');
  const planPath = path.join(dir, 'plan.json');
  const resultPath = path.join(dir, 'result.json');
  run(process.execPath, [helperPath, 'scan', '--cwd', ws.repo, '--out', factsPath], { cwd: ws.repo, expect: [0] });
  run(process.execPath, [helperPath, 'plan', '--cwd', ws.repo, '--facts', factsPath, '--answers', ws.answersPath, '--out', planPath], {
    cwd: ws.repo,
    expect: [0]
  });
  const plan = JSON.parse(fs.readFileSync(planPath, 'utf8'));
  const render = run(process.execPath, [helperPath, 'render', '--plan', planPath], { cwd: ws.repo, expect: [0] });
  const exec = run(process.execPath, [helperPath, 'execute', '--cwd', ws.repo, '--plan', planPath, '--approved-fp', plan.planFp], {
    cwd: ws.repo,
    expect: [0]
  });
  const execResult = JSON.parse(exec.stdout.trim().split('\n').pop());
  const verify = run(
    process.execPath,
    [helperPath, 'verify', '--cwd', ws.repo, '--plan', planPath, '--baseline', execResult.baselinePath, '--out', resultPath],
    { cwd: ws.repo }
  );
  const result = JSON.parse(fs.readFileSync(resultPath, 'utf8'));
  return { plan, planPath, render, execResult, verify, result };
}

test('bundled execution-playbooks assets contain all required files and pass static checker', () => {
  const unit = JSON.parse(fs.readFileSync(UNIT_PATH, 'utf8'));
  assert.equal(unit.schema, 'lazypack-unit/1');
  assert.equal(unit.id, 'execution-playbooks');
  assert.equal(unit.kind, 'recipe');
  assert.equal(unit.files.length, 17);
  assert.deepEqual(unit.evidence, []);

  const r = run(process.execPath, [CHECKER_SRC, '--root', ASSETS_SRC, '--json'], { cwd: REPO_ROOT, expect: [0] });
  const parsed = JSON.parse(r.stdout);
  assert.equal(parsed.ok, true);
  assert.deepEqual(parsed.playbooks, EXPECTED_PLAYBOOKS);
  assert.deepEqual(parsed.errors, []);

  const principles = fs.readFileSync(path.join(ASSETS_SRC, 'docs', 'agents', 'execution-principles.md'), 'utf8');
  const lines = principles.split(/\r?\n/);
  const s1 = lines.findIndex((l) => l.startsWith('## 1.'));
  const s2 = lines.findIndex((l) => l.startsWith('## 2.'));
  const indexBytes = Buffer.byteLength(lines.slice(s1, s2).join('\n'), 'utf8');
  assert.ok(indexBytes >= 1800 && indexBytes <= 2600, `短索引节预期约 2-2.5KB，实际 ${indexBytes}B`);

  const notice = fs.readFileSync(path.join(ASSETS_SRC, 'NOTICE.md'), 'utf8');
  assert.match(notice, /cursor\/plugins/);
  assert.match(notice, /0\.15\.49/);
  assert.match(notice, /michael-denyer\/pstack-claude/);
  assert.match(notice, /0\.9\.160/);
  assert.equal((notice.match(/MIT License/g) || []).length >= 2, true);

  const verifyTemplate = fs.readFileSync(path.join(ASSETS_SRC, '.agents', 'skills', 'verify-app-template', 'SKILL.md'), 'utf8');
  assert.match(verifyTemplate, /disable-model-invocation:\s*true/);
  const step3Match = verifyTemplate.match(/3\.\s*\*\*创建项目本地技能目录\*\*([\s\S]*?)4\.\s*\*\*编写/);
  assert.ok(step3Match, 'verify-app-template/SKILL.md 应包含第 3 步到第 4 步段落');
  assert.match(step3Match[1], /disable-model-invocation:\s*true/);
  assert.match(verifyTemplate, /Existing harnesses first/);
  assert.match(verifyTemplate, /Never weaken the journey/);
  assert.match(verifyTemplate, /交付前未真实运行过只是草稿/);

  const babysit = fs.readFileSync(path.join(ASSETS_SRC, '.agents', 'playbooks', 'babysit.md'), 'utf8');
  assert.match(babysit, /`check`/);
  assert.match(babysit, /`threads-only`/);

  const openingPr = fs.readFileSync(path.join(ASSETS_SRC, '.agents', 'playbooks', 'opening-a-pr.md'), 'utf8');
  assert.match(openingPr, /GitHub/);
  assert.match(openingPr, /GitLab/);
  assert.match(openingPr, /glab mr create/);
});

test('installed target repository executes unit.verify commands with expected exit codes (0 and 1)', (t) => {
  const { root, unit } = makeTargetRepoFromUnit(t);
  const realRoot = fs.realpathSync(root);
  for (const v of unit.verify) {
    assert.equal(typeof v.cwd, 'string');
    assert.notEqual(v.cwd.trim(), '');
    const verifyCwd = v.cwd === 'target-root' ? root : path.resolve(root, ...v.cwd.split('/'));
    assert.ok(fs.statSync(verifyCwd).isDirectory(), `verify cwd 不是目录：${v.cwd}`);
    const realCwd = fs.realpathSync(verifyCwd);
    assert.ok(realCwd === realRoot || realCwd.startsWith(realRoot + path.sep), `verify cwd 越界：${v.cwd}`);
    const [cmd, ...args] = v.command.split(' ');
    const proc = run(cmd === 'node' ? process.execPath : cmd, args, { cwd: verifyCwd });
    assert.equal(proc.status, v.expect_exit, `${v.command} 预期退出 ${v.expect_exit}，实际 ${proc.status}\n${proc.out}`);
  }
});

test('expected failures: missing extends, cycle, broken links/anchors, missing frontmatter, principles mismatch, forbidden directives', async (t) => {
  const cases = [
    {
      name: 'missing extends target exits non-zero',
      mutate(root) {
        const p = path.join(root, '.agents', 'playbooks', 'bug-fix.md');
        fs.writeFileSync(p, fs.readFileSync(p, 'utf8').replace('extends: investigation', 'extends: ghost-playbook'));
      },
      code: 'EXTENDS_TARGET_MISSING'
    },
    {
      name: 'two-node extends cycle exits non-zero',
      mutate(root) {
        const p1 = path.join(root, '.agents', 'playbooks', 'investigation.md');
        fs.writeFileSync(p1, fs.readFileSync(p1, 'utf8').replace('when: ', 'extends: bug-fix\nwhen: '));
      },
      code: 'EXTENDS_CYCLE'
    },
    {
      name: 'self extends cycle exits non-zero',
      mutate(root) {
        const p1 = path.join(root, '.agents', 'playbooks', 'investigation.md');
        fs.writeFileSync(p1, fs.readFileSync(p1, 'utf8').replace('when: ', 'extends: investigation\nwhen: '));
      },
      code: 'EXTENDS_CYCLE'
    },
    {
      name: 'broken relative markdown link exits non-zero',
      mutate(root) {
        const p = path.join(root, '.agents', 'playbooks', 'feature.md');
        fs.appendFileSync(p, '\n见 [不存在](./does-not-exist.md)。\n');
      },
      code: 'LINK_TARGET_MISSING'
    },
    {
      name: 'broken anchor in markdown link exits non-zero',
      mutate(root) {
        const p = path.join(root, '.agents', 'playbooks', 'feature.md');
        fs.appendFileSync(p, '\n见 [不存在锚点](../../docs/agents/execution-principles.md#p99-missing)。\n');
      },
      code: 'LINK_ANCHOR_MISSING'
    },
    {
      name: 'missing required frontmatter field when exits non-zero',
      mutate(root) {
        const p = path.join(root, '.agents', 'playbooks', 'refactoring.md');
        fs.writeFileSync(p, fs.readFileSync(p, 'utf8').replace(/^when:.*\r?\n/m, ''));
      },
      code: 'FRONTMATTER_MISSING_FIELD'
    },
    {
      name: 'frontmatter name mismatch with filename exits non-zero',
      mutate(root) {
        const p = path.join(root, '.agents', 'playbooks', 'pause-safely.md');
        fs.writeFileSync(p, fs.readFileSync(p, 'utf8').replace('name: pause-safely', 'name: other-name'));
      },
      code: 'FRONTMATTER_NAME_MISMATCH'
    },
    {
      name: 'principles index/leaf mismatch exits non-zero',
      mutate(root) {
        const p = path.join(root, 'docs', 'agents', 'execution-principles.md');
        const text = fs.readFileSync(p, 'utf8').replace(/### P24 Platform Neutral Delivery[\s\S]*$/, '');
        fs.writeFileSync(p, text);
      },
      code: 'PRINCIPLES_LEAF_MISSING'
    },
    {
      name: 'principles anchor mismatch exits non-zero',
      mutate(root) {
        const p = path.join(root, 'docs', 'agents', 'execution-principles.md');
        fs.writeFileSync(p, fs.readFileSync(p, 'utf8').replace('#p24-platform-neutral-delivery', '#p24-wrong-anchor'));
      },
      code: 'PRINCIPLES_ANCHOR_MISMATCH'
    },
    {
      name: 'forbidden auto-merge command exits non-zero',
      mutate(root) {
        fs.appendFileSync(path.join(root, '.agents', 'playbooks', 'babysit.md'), '\nRun gh pr merge --auto\n');
      },
      code: 'FORBIDDEN_DIRECTIVE'
    },
    {
      name: 'forbidden worktree-per-writer command exits non-zero',
      mutate(root) {
        fs.appendFileSync(path.join(root, '.agents', 'playbooks', 'multi-phase-plan.md'), '\ngit worktree add ../wt-1\n');
      },
      code: 'FORBIDDEN_DIRECTIVE'
    },
    {
      name: 'forbidden hardcoded vendor model in frontmatter exits non-zero',
      mutate(root) {
        const p = path.join(root, '.agents', 'playbooks', 'autonomous-run.md');
        fs.writeFileSync(p, fs.readFileSync(p, 'utf8').replace('when: ', 'model: claude-opus-4\nwhen: '));
      },
      code: 'FORBIDDEN_DIRECTIVE'
    },
    {
      name: 'forbidden quoted vendor model in frontmatter exits non-zero',
      mutate(root) {
        const p = path.join(root, '.agents', 'playbooks', 'autonomous-run.md');
        fs.writeFileSync(p, fs.readFileSync(p, 'utf8').replace('when: ', 'model: "claude-opus-4"\nwhen: '));
      },
      code: 'FORBIDDEN_DIRECTIVE'
    },
    {
      name: 'forbidden inline YAML list model in frontmatter exits non-zero',
      mutate(root) {
        const p = path.join(root, '.agents', 'playbooks', 'autonomous-run.md');
        fs.writeFileSync(p, fs.readFileSync(p, 'utf8').replace('when: ', 'model: [claude-opus-4]\nwhen: '));
      },
      code: 'FORBIDDEN_DIRECTIVE'
    },
    {
      name: 'forbidden block YAML list model in frontmatter exits non-zero',
      mutate(root) {
        const p = path.join(root, '.agents', 'playbooks', 'autonomous-run.md');
        fs.writeFileSync(p, fs.readFileSync(p, 'utf8').replace('when: ', 'model:\n  - gpt-5\nwhen: '));
      },
      code: 'FORBIDDEN_DIRECTIVE'
    },
    {
      name: 'derived verify-<app>/SKILL.md missing disable-model-invocation exits non-zero',
      mutate(root) {
        const skillPath = path.join(root, '.agents', 'skills', 'verify-demo', 'SKILL.md');
        fs.mkdirSync(path.dirname(skillPath), { recursive: true });
        fs.writeFileSync(skillPath, '---\nname: verify-demo\ndescription: demo verification\n---\n\n# Demo Verify\n', 'utf8');
      },
      code: 'VERIFY_SKILL_INVOCATION_GUARD_MISSING'
    },
    {
      name: 'derived verify-<app>/SKILL.md with disable-model-invocation: false exits non-zero',
      mutate(root) {
        const skillPath = path.join(root, '.agents', 'skills', 'verify-demo', 'SKILL.md');
        fs.mkdirSync(path.dirname(skillPath), { recursive: true });
        fs.writeFileSync(
          skillPath,
          '---\nname: verify-demo\ndescription: demo verification\ndisable-model-invocation: false\n---\n\n# Demo Verify\n',
          'utf8'
        );
      },
      code: 'VERIFY_SKILL_INVOCATION_GUARD_MISSING'
    },
    {
      name: 'broken angle-bracket link with spaces exits non-zero without false positive on external angle links',
      mutate(root) {
        const p = path.join(root, '.agents', 'playbooks', 'feature.md');
        fs.appendFileSync(p, '\n见 [外链](<https://example.com>) 与 [空格断链](<./does not exist.md>)。\n');
      },
      code: 'LINK_TARGET_MISSING',
      assertResult(parsed) {
        const linkErrors = parsed.errors.filter((e) => e.code === 'LINK_TARGET_MISSING');
        assert.equal(linkErrors.length, 1);
        assert.match(linkErrors[0].message, /does not exist\.md/);
      }
    },
    {
      name: 'symlinked playbook directory (or junction on Windows) exits non-zero',
      mutate(root, t2) {
        const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'lazypack-playbooks-outside-'));
        t2.after(() => fs.rmSync(outside, { recursive: true, force: true }));
        try {
          fs.symlinkSync(
            outside,
            path.join(root, '.agents', 'playbooks', 'evil-link'),
            process.platform === 'win32' ? 'junction' : 'dir'
          );
        } catch (err) {
          if (err.code === 'EPERM' || err.code === 'EACCES') {
            t2.skip('当前宿主不允许创建目录符号链接/Junction');
            return false;
          }
          throw err;
        }
      },
      code: 'SYMLINK_NOT_ALLOWED'
    },
    {
      name: 'symlinked markdown file in playbooks exits non-zero',
      mutate(root, t2) {
        const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'lazypack-playbooks-outside-file-'));
        t2.after(() => fs.rmSync(outside, { recursive: true, force: true }));
        const victim = path.join(outside, 'evil.md');
        fs.writeFileSync(victim, '---\nname: evil\ndescription: x\nwhen: x\n---\n\n# Evil\n', 'utf8');
        try {
          fs.symlinkSync(victim, path.join(root, '.agents', 'playbooks', 'evil.md'), 'file');
        } catch (err) {
          if (err.code === 'EPERM' || err.code === 'EACCES') {
            t2.skip('当前宿主不允许创建文件符号链接');
            return false;
          }
          throw err;
        }
      },
      code: 'SYMLINK_NOT_ALLOWED'
    },
    {
      name: 'forbidden SessionStart hook registration exits non-zero',
      mutate(root) {
        fs.appendFileSync(path.join(root, '.agents', 'playbooks', 'autonomous-run.md'), '\n"SessionStart": []\n');
      },
      code: 'FORBIDDEN_DIRECTIVE'
    }
  ];

  for (const tc of cases) {
    await t.test(tc.name, (t2) => {
      const { root } = makeTargetRepoFromUnit(t2);
      if (tc.mutate(root, t2) === false) return;
      const r = run(process.execPath, [path.join(root, 'scripts', 'check_playbooks.mjs'), '--root', root, '--json'], { cwd: root });
      assert.equal(r.status, 1, `预期退出 1，实际 ${r.status}\n${r.out}`);
      const parsed = JSON.parse(r.stdout);
      assert.equal(parsed.ok, false);
      assert.ok(parsed.errors.some((e) => e.code === tc.code), `应含错误码 ${tc.code}，实际：${JSON.stringify(parsed.errors)}`);
      tc.assertResult?.(parsed);
    });
  }
});

test('CLI usage checks: --help exits 0 and invalid args/root exit 2', () => {
  const help = run(process.execPath, [CHECKER_SRC, '--help'], { cwd: REPO_ROOT });
  assert.equal(help.status, 0);
  const badArg = run(process.execPath, [CHECKER_SRC, '--unknown-flag'], { cwd: REPO_ROOT });
  assert.equal(badArg.status, 2);
  const missingRoot = run(process.execPath, [CHECKER_SRC, '--root', path.join(os.tmpdir(), 'definitely-missing-playbooks-dir-xyz')], {
    cwd: REPO_ROOT
  });
  assert.equal(missingRoot.status, 2);
});

test('setup_helper with execution-playbooks keeps resident AGENTS.md +0 bytes, preserves custom playbooks, and fails verify on drift', async (t) => {
  const wsWithout = makePipelineWorkspace(t, { withRecipe: false });
  const wsWith = makePipelineWorkspace(t, { withRecipe: true });

  const passWithout = runSetupPass(wsWithout, 'pass-1');
  const passWith = runSetupPass(wsWith, 'pass-1');

  assert.equal(passWithout.verify.status, 0, passWithout.verify.out);
  assert.equal(passWith.verify.status, 0, passWith.verify.out);
  assert.match(passWith.render.stdout, /按需配方：execution-playbooks/);
  assert.doesNotMatch(passWithout.render.stdout, /按需配方：/);

  // 常驻 AGENTS.md 受管块及整文件字节数增量严格为 +0 字节
  const agentsWithout = fs.readFileSync(path.join(wsWithout.repo, 'AGENTS.md'));
  await t.test('formal-verification opt-in seeds only three project-owned files and leaves resident bytes unchanged', t2 => {
    const ws = makePipelineWorkspace(t2, { withRecipe: false });
    const answers = JSON.parse(fs.readFileSync(ws.answersPath, 'utf8'));
    answers.answers.setup.recipes = ['formal-verification'];
    const helper = path.join(ws.skill, 'scripts', 'setup_helper.mjs');
    const facts = path.join(ws.artifacts, 'facts.json');
    run(process.execPath, [helper, 'scan', '--cwd', ws.repo, '--out', facts], {cwd: ws.repo, expect:[0]});
    for (const choice of [undefined, {answer:'formal-recipe-declined'}, {pending:true}, {asked:false,answer:'accepted'},
      {answer:'accepted',status:'declined'}, {answer:'decline',status:'accept'}]) {
      answers.answers['3.E.formal_verification'] = choice;
      fs.writeFileSync(ws.answersPath, JSON.stringify(answers));
      const blocked = run(process.execPath, [helper,'plan','--cwd',ws.repo,'--facts',facts,'--answers',ws.answersPath], {cwd:ws.repo});
      assert.notEqual(blocked.status,0); assert.match(blocked.out,/3.E.formal_verification/);
    }
    answers.answers['3.E.formal_verification'] = {answer:'accept',status:'accepted'};
    fs.writeFileSync(ws.answersPath, JSON.stringify(answers));
    const pass = runSetupPass(ws, 'formal');
    assert.equal(pass.verify.status, 0, pass.verify.out);
    assert.ok(fs.readFileSync(path.join(ws.repo, 'AGENTS.md')).equals(agentsWithout));
    assert.deepEqual(pass.plan.actions.filter(a => a.source?.startsWith('assets/formal-verification/')).map(a => a.path).sort(),
      ['formal/README.md', 'scripts/formal/check-models.mjs', 'scripts/formal/run-model.mjs']);
    const check = pass.result.checks.find(c => c.id === 'formal-static');
    assert.match(check.detail, /UNMODELED/);
    const unitPath = path.join(ws.skill, 'recipes', 'formal-verification.unit.json');
    const unit = JSON.parse(fs.readFileSync(unitPath,'utf8'));
    assert.deepEqual(check.executedArgv,[process.execPath,path.join(ws.skill,'assets/formal-verification/scripts/formal/check-models.mjs'),'--allow-unmodeled']);
    assert.equal(check.contractCommand,unit.verify[0].command); assert.equal(check.expectExit,unit.verify[0].expect_exit);
    const report = run(process.execPath,[helper,'report','--result',path.join(ws.artifacts,'formal','result.json')],{cwd:ws.repo,expect:[0]});
    const line = report.stdout.split('\n').find(v => v.startsWith('| `formal-static` |'));
    assert.ok(line.includes('(bundled) assets/formal-verification/scripts/formal/check-models.mjs'));
    assert.ok(line.includes('契约期望：'+check.contractCommand));
    fs.writeFileSync(path.join(ws.repo, 'formal', '.matrix'), 'broken');
    const bad = runSetupPass(ws, 'formal-invalid');
    assert.notEqual(bad.verify.status, 0);
    assert.equal(bad.result.checks.find(c => c.id === 'formal-static').status, 'failed');
    // Change the trusted fixture contract, not the target checker or implementation.
    unit.verify.reverse(); fs.writeFileSync(unitPath,JSON.stringify(unit));
    const swapped = runSetupPass(ws, 'formal-contract').result.checks.find(c => c.id === 'formal-static');
    assert.equal(swapped.contractCommand,check.contractCommand); assert.equal(swapped.expectExit,0);
    assert.notEqual(swapped.exit,0); assert.equal(swapped.status,'failed');
    for (const verify of [[unit.verify[0]], [{...unit.verify[1],expect_exit:1}]]) {
      fs.writeFileSync(unitPath,JSON.stringify({...unit,verify}));
      const invalid = run(process.execPath,[helper,'verify','--cwd',ws.repo,'--plan',pass.planPath,'--baseline',pass.execResult.baselinePath],{cwd:ws.repo});
      assert.notEqual(invalid.status,0); assert.match(invalid.out,/invalid bundled verify command/);
    }
  });
  const agentsWith = fs.readFileSync(path.join(wsWith.repo, 'AGENTS.md'));
  assert.ok(agentsWith.equals(agentsWithout), '启用 execution-playbooks 后常驻 AGENTS.md 必须与未启用时逐字节一致 (+0 字节)');

  assert.deepEqual(
    passWith.result.checks.map((c) => c.id),
    ['managed-blocks', 'hook-static', 'hook-runtime', 'playbooks-static']
  );
  assert.equal(passWith.result.checks.find((c) => c.id === 'playbooks-static').status, 'passed');

  // 二次重跑：render 空串，17 个种子全部 preserved，outcome 为 noop
  const pass2 = runSetupPass(wsWith, 'pass-2');
  assert.equal(pass2.render.stdout, '');
  assert.equal(pass2.verify.status, 0, pass2.verify.out);
  assert.equal(pass2.result.outcome, 'noop');
  const recipeSeeds = pass2.execResult.actions.filter((a) => a.path.startsWith('.agents/') || a.path === 'scripts/check_playbooks.mjs' || a.path.startsWith('docs/agents/execution-') || a.path === 'docs/agents/subagent-contract.md' || a.path === 'docs/agents/engine-tool-map.md');
  assert.equal(recipeSeeds.length, 17);
  assert.ok(recipeSeeds.every((a) => a.status === 'preserved'));

  // 篡改目标仓内 playbook 后 verify 必须阻断 (blocked, exit 1)
  fs.appendFileSync(path.join(wsWith.repo, '.agents', 'playbooks', 'babysit.md'), '\n[broken](./no-such-file.md)\n');
  const tamperedVerify = run(
    process.execPath,
    [
      path.join(wsWith.skill, 'scripts', 'setup_helper.mjs'),
      'verify',
      '--cwd',
      wsWith.repo,
      '--plan',
      pass2.planPath,
      '--baseline',
      pass2.execResult.baselinePath
    ],
    { cwd: wsWith.repo }
  );
  assert.equal(tamperedVerify.status, 1);
  const tamperedReport = JSON.parse(tamperedVerify.stdout.slice(tamperedVerify.stdout.indexOf('{')));
  assert.equal(tamperedReport.outcome, 'blocked');
  assert.equal(tamperedReport.checks.find((c) => c.id === 'playbooks-static').status, 'failed');

  // 已有自定义文件原位保留不被覆盖
  await t.test('existing custom playbook is preserved on initial install', (t2) => {
    const wsCustom = makePipelineWorkspace(t2, { withRecipe: true });
    const customPath = path.join(wsCustom.repo, '.agents', 'playbooks', 'bug-fix.md');
    fs.mkdirSync(path.dirname(customPath), { recursive: true });
    const customBody = '---\nname: bug-fix\ndescription: custom\nwhen: custom bug flow\n---\n\n# Custom Bug Fix\n';
    fs.writeFileSync(customPath, customBody, 'utf8');
    const p1 = runSetupPass(wsCustom, 'pass-1');
    assert.equal(p1.verify.status, 0, p1.verify.out);
    assert.equal(fs.readFileSync(customPath, 'utf8'), customBody);
    assert.equal(p1.execResult.actions.find((a) => a.path === '.agents/playbooks/bug-fix.md').status, 'preserved');
  });

  // 非法配方名与篡改计划目标路径阻断
  await t.test('unknown recipe name and unauthorized seed target are rejected', (t2) => {
    const wsBad = makePipelineWorkspace(t2, { withRecipe: true });
    const ans = JSON.parse(fs.readFileSync(wsBad.answersPath, 'utf8'));
    ans.answers.setup.recipes = ['unknown-recipe'];
    fs.writeFileSync(wsBad.answersPath, JSON.stringify(ans), 'utf8');
    const facts = path.join(wsBad.artifacts, 'facts.json');
    run(process.execPath, [path.join(wsBad.skill, 'scripts', 'setup_helper.mjs'), 'scan', '--cwd', wsBad.repo, '--out', facts], {
      cwd: wsBad.repo,
      expect: [0]
    });
    const badPlan = run(
      process.execPath,
      [path.join(wsBad.skill, 'scripts', 'setup_helper.mjs'), 'plan', '--cwd', wsBad.repo, '--facts', facts, '--answers', wsBad.answersPath],
      { cwd: wsBad.repo }
    );
    assert.equal(badPlan.status, 1);
    assert.match(badPlan.out, /answers\.answers\.setup\.recipes\[0\] 不支持/);

    // 伪造 seed-copy-if-absent 目标路径（在合法计划中改掉 target path 并试跑 render 与 execute）
    const wsForge = makePipelineWorkspace(t2, { withRecipe: true });
    const passOk = runSetupPass(wsForge, 'pass-1');
    const forgedPlan = JSON.parse(fs.readFileSync(passOk.planPath, 'utf8'));
    const idx = forgedPlan.actions.findIndex((a) => a.source === 'assets/execution-playbooks/scripts/check_playbooks.mjs');
    assert.ok(idx >= 0);
    forgedPlan.actions[idx] = { ...forgedPlan.actions[idx], path: '.githooks/evil.mjs' };
    const signedForged = resignPlan(forgedPlan);
    const forgedPath = path.join(wsForge.artifacts, 'forged-plan.json');
    fs.writeFileSync(forgedPath, JSON.stringify(signedForged), 'utf8');
    const badRender = run(process.execPath, [path.join(wsForge.skill, 'scripts', 'setup_helper.mjs'), 'render', '--plan', forgedPath], {
      cwd: wsForge.repo
    });
    assert.equal(badRender.status, 1);
    assert.match(badRender.out, /PLAN_ACTION_UNAUTHORIZED/);
    const badExec = run(
      process.execPath,
      [
        path.join(wsForge.skill, 'scripts', 'setup_helper.mjs'),
        'execute',
        '--cwd',
        wsForge.repo,
        '--plan',
        forgedPath,
        '--approved-fp',
        signedForged.planFp
      ],
      { cwd: wsForge.repo }
    );
    assert.equal(badExec.status, 1);
    assert.match(badExec.out, /PLAN_ACTION_UNAUTHORIZED/);
    assert.equal(fs.existsSync(path.join(wsForge.repo, '.githooks', 'evil.mjs')), false);
  });

  // 未选按需配方时，在计划中夹带 execution-playbooks 种子必须被 render 与 execute 拒绝
  await t.test('smuggling unselected recipe seeds is rejected by both render and execute', (t2) => {
    const wsNoRecipe = makePipelineWorkspace(t2, { withRecipe: false });
    const helperPath = path.join(wsNoRecipe.skill, 'scripts', 'setup_helper.mjs');
    const facts = path.join(wsNoRecipe.artifacts, 'facts.json');
    const basePlanPath = path.join(wsNoRecipe.artifacts, 'base-plan.json');
    run(process.execPath, [helperPath, 'scan', '--cwd', wsNoRecipe.repo, '--out', facts], { cwd: wsNoRecipe.repo, expect: [0] });
    run(
      process.execPath,
      [helperPath, 'plan', '--cwd', wsNoRecipe.repo, '--facts', facts, '--answers', wsNoRecipe.answersPath, '--out', basePlanPath],
      { cwd: wsNoRecipe.repo, expect: [0] }
    );
    const smuggled = JSON.parse(fs.readFileSync(basePlanPath, 'utf8'));
    assert.equal(Object.hasOwn(smuggled, 'recipes'), false);
    const checkerSha = crypto
      .createHash('sha256')
      .update(fs.readFileSync(path.join(wsNoRecipe.skill, 'assets', 'execution-playbooks', 'scripts', 'check_playbooks.mjs')))
      .digest('hex');
    smuggled.actions.push({
      action: 'seed-copy-if-absent',
      source: 'assets/execution-playbooks/scripts/check_playbooks.mjs',
      sourceSha256: checkerSha,
      path: 'scripts/check_playbooks.mjs',
      effect: 'create'
    });
    smuggled.targetBaseline['scripts/check_playbooks.mjs'] = { exists: false };
    const signedSmuggled = resignPlan(smuggled);
    const smuggledPath = path.join(wsNoRecipe.artifacts, 'smuggled-plan.json');
    fs.writeFileSync(smuggledPath, JSON.stringify(signedSmuggled), 'utf8');

    const badRender = run(process.execPath, [helperPath, 'render', '--plan', smuggledPath], { cwd: wsNoRecipe.repo });
    assert.equal(badRender.status, 1);
    assert.match(badRender.out, /PLAN_ACTION_UNAUTHORIZED/);

    const badExec = run(
      process.execPath,
      [helperPath, 'execute', '--cwd', wsNoRecipe.repo, '--plan', smuggledPath, '--approved-fp', signedSmuggled.planFp],
      { cwd: wsNoRecipe.repo }
    );
    assert.equal(badExec.status, 1);
    assert.match(badExec.out, /PLAN_ACTION_UNAUTHORIZED/);
    assert.equal(fs.existsSync(path.join(wsNoRecipe.repo, 'scripts', 'check_playbooks.mjs')), false);
  });

  // 已启用 execution-playbooks 却在计划中省略 checker 种子时，render/execute/verify 一律以 PLAN_ACTION_INVALID 拒绝
  await t.test('plan selecting execution-playbooks but omitting checker seed is rejected by render, execute, and verify', (t2) => {
    const wsOmit = makePipelineWorkspace(t2, { withRecipe: true });
    const helperPath = path.join(wsOmit.skill, 'scripts', 'setup_helper.mjs');
    const pass1 = runSetupPass(wsOmit, 'pass-1');
    const omittedPlan = JSON.parse(fs.readFileSync(pass1.planPath, 'utf8'));
    assert.deepEqual(omittedPlan.recipes, ['execution-playbooks']);
    const beforeLen = omittedPlan.actions.length;
    omittedPlan.actions = omittedPlan.actions.filter((a) => a.source !== 'assets/execution-playbooks/scripts/check_playbooks.mjs');
    assert.equal(omittedPlan.actions.length, beforeLen - 1);
    delete omittedPlan.targetBaseline['scripts/check_playbooks.mjs'];
    const signedOmitted = resignPlan(omittedPlan);
    const omittedPath = path.join(wsOmit.artifacts, 'omitted-checker-plan.json');
    fs.writeFileSync(omittedPath, JSON.stringify(signedOmitted), 'utf8');

    const badRender = run(process.execPath, [helperPath, 'render', '--plan', omittedPath], { cwd: wsOmit.repo });
    assert.equal(badRender.status, 1);
    assert.match(badRender.out, /PLAN_ACTION_INVALID/);

    const badExec = run(
      process.execPath,
      [helperPath, 'execute', '--cwd', wsOmit.repo, '--plan', omittedPath, '--approved-fp', signedOmitted.planFp],
      { cwd: wsOmit.repo }
    );
    assert.equal(badExec.status, 1);
    assert.match(badExec.out, /PLAN_ACTION_INVALID/);

    const badVerify = run(
      process.execPath,
      [helperPath, 'verify', '--cwd', wsOmit.repo, '--plan', omittedPath, '--baseline', pass1.execResult.baselinePath],
      { cwd: wsOmit.repo }
    );
    assert.equal(badVerify.status, 1);
    assert.match(badVerify.out, /PLAN_ACTION_INVALID/);
  });
});
