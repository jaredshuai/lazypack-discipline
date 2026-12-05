// Shared offline setup harness; runs against a copied package and a disposable target.
import {spawnSync} from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const REPO_ROOT = fileURLToPath(new URL('../../', import.meta.url));
const SKILL_SRC = path.join(REPO_ROOT, 'skills', 'lazypack-setup');
const TS_FIXTURE = path.join(REPO_ROOT, 'scripts', 'fixtures', 'clean-room', 'ts-new');

export function run(command, args, { cwd, expect } = {}) {
  const proc = spawnSync(command, args, { cwd, encoding: 'utf8', timeout: 60000, windowsHide: true });
  if (proc.error) throw new Error(`执行失败 ${command}: ${proc.error.message}`);
  if (expect && !expect.includes(proc.status)) {
    throw new Error(`${command} ${args.join(' ')} 退出码 ${proc.status}，预期 ${expect.join('/')}\nstdout: ${proc.stdout}\nstderr: ${proc.stderr}`);
  }
  return { status: proc.status, stdout: proc.stdout, stderr: proc.stderr, out: `${proc.stdout}${proc.stderr}` };
}

export function makePipelineWorkspace(t, { withRecipe = true } = {}) {
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'lazypack-recipe-pipe-')));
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

export function runSetupPass(ws, passName) {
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
