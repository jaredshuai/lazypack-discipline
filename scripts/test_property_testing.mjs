import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {fileURLToPath} from 'node:url';
import {makePipelineWorkspace, run, runSetupPass} from './support/recipe-pipeline.mjs';

const skill = fileURLToPath(new URL('../skills/lazypack-setup/', import.meta.url));
const fixture = fileURLToPath(new URL('./fixtures/sample-property/', import.meta.url));
const recipe = 'property-testing';
const key = '3.F.property_testing';
const unit = JSON.parse(fs.readFileSync(path.join(skill, `recipes/${recipe}.unit.json`)));
const inventory = 'scripts/property/check-properties.mjs';
const read = f => fs.readFileSync(f, 'utf8');

function seeded(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'property-fixture-'));
  t.after(() => fs.rmSync(dir, {recursive: true, force: true}));
  for (const {source, target} of unit.files) {
    fs.mkdirSync(path.dirname(path.join(dir, target)), {recursive: true});
    fs.copyFileSync(path.join(skill, source), path.join(dir, target));
  }
  for (const {command, expect_exit, cwd} of unit.verify) {
    const [node, ...args] = command.split(' ');
    assert.equal(node, 'node'); assert.equal(cwd, 'target-root');
    run(process.execPath, args, {cwd: dir, expect: [expect_exit]});
  }
  return dir;
}

test('contract commands work on installed seeds; only a real test inventory counts', t => {
  const dir = seeded(t);
  const check = (exit, flag = '--allow-unconfigured') => run(process.execPath, [inventory, flag], {cwd: dir, expect: [exit]}).out;
  fs.unlinkSync(path.join(dir, 'property/README.md'));
  for (const name of ['.keep', 'README', 'README.md', '.gitkeep', '.gitignore', '.DS_Store', 'Thumbs.db']) {
    const placeholder = path.join(dir, 'property', name);
    fs.writeFileSync(placeholder, '');
    assert.match(check(0), /UNCONFIGURED/);
    fs.unlinkSync(placeholder);
  }
  const stray = path.join(dir, 'property/unlisted.js');
  fs.writeFileSync(stray, '');
  assert.match(check(1), /expected property\/suite\.json/);
  fs.unlinkSync(stray);
  assert.match(check(1, '--require-configured'), /suite.json/);
  assert.match(check(1, '--check-invalid-fixture'), /duplicate test/);
  const manifest = path.join(dir, 'property/suite.json');
  fs.writeFileSync(manifest, '{}'); assert.match(check(1), /schema|property-suite/);
  fs.cpSync(path.join(fixture, 'property'), path.join(dir, 'property'), {recursive: true});
  assert.match(check(0, '--require-configured'), /CONFIGURED: inventory checked; no tests run/);
  const spec = JSON.parse(read(manifest));
  for (const name of ['y.test.js', 'stock.slow.spec.tsx', 'test_stock_slow.py', 'slow_stock_test.py', 'StockNightlyTest.java', 'test-stock.mjs', 'stock_test.cjs']) {
    fs.writeFileSync(path.join(dir, 'property', name), '');
    fs.writeFileSync(manifest, JSON.stringify({...spec, slow: [name]}));
    assert.match(check(1), /slow test matches default discovery/);
  }
  for (const [field, value] of [['fast', []], ['slow', ['missing.py']], ['regression', spec.fast], ['regression', ['../other.py']], ['invariant', ' ']]) {
    fs.writeFileSync(manifest, JSON.stringify({...spec, [field]: value}));
    check(1);
  }
});

test('explicit opt-in only; target checker never executed; resident, dependencies and hook unchanged', t => {
  const ws = makePipelineWorkspace(t, {withRecipe: false});
  const base = runSetupPass(ws, 'without');
  assert.equal(base.verify.status, 0, base.verify.out);
  for (const {target} of unit.files) assert.ok(!fs.existsSync(path.join(ws.repo, target)));
  assert.ok(!base.result.checks.some(c => c.id === 'property-static'));
  const watched = ['AGENTS.md','.githooks/pre-commit','package.json'];
  const snapshot = () => watched.map(f => fs.readFileSync(path.join(ws.repo, f)));
  const before = snapshot();
  const answers = JSON.parse(read(ws.answersPath));
  answers.answers.setup.recipes = [recipe];
  const helper = path.join(ws.skill, 'scripts/setup_helper.mjs');
  function invoke(cmd, ...args) {
    fs.writeFileSync(ws.answersPath, JSON.stringify(answers));
    return run(process.execPath, [helper, cmd, '--cwd', ws.repo, '--answers', ws.answersPath, ...args], {cwd: ws.repo});
  }
  for (const choice of [undefined, 'decline', {pending: true}, {asked: false, answer: 'accepted'}, {answer: 'accept', status: 'decline'}, {answer: 'decline', status: 'accepted'}]) {
    answers.answers[key] = choice;
    const norm = invoke('normalize-answers');
    if (choice?.status) { assert.notEqual(norm.status, 0); assert.match(norm.out, /answer 与 status 冲突/); }
    else { assert.equal(norm.status, 0, norm.out); assert.ok(!JSON.parse(norm.stdout).answers.setup.recipes?.includes(recipe)); }
    const plan = invoke('plan', '--facts', path.join(ws.artifacts,'without/facts.json'));
    assert.notEqual(plan.status, 0); assert.match(plan.out, /3\.F\.property_testing/);
  }
  for (const choice of [{answer: 'accepted', consent: false}, {status: 'accepted', approved: 'no'}, {answer: 'accept', pending: 'true'}]) {
    answers.answers[key] = choice;
    for (const result of [invoke('normalize-answers'), invoke('plan', '--facts', path.join(ws.artifacts,'without/facts.json'))]) {
      assert.notEqual(result.status, 0);
      assert.match(result.out, /3\.F\.property_testing/);
    }
  }
  answers.answers[key] = {answer:'accept', status:'accepted'};
  const norm = invoke('normalize-answers'); assert.equal(norm.status, 0, norm.out);
  assert.deepEqual(JSON.parse(norm.stdout).answers.setup.recipes, [recipe]);
  const pass = runSetupPass(ws, 'with');
  assert.equal(pass.verify.status, 0, pass.verify.out);
  assert.deepEqual(snapshot(), before);
  assert.deepEqual(pass.plan.actions.filter(a => a.source?.startsWith(`assets/${recipe}/`)).map(a => a.path).sort(), unit.files.map(f=>f.target).sort());
  const targetChecker = path.join(ws.repo, inventory);
  fs.writeFileSync(targetChecker, 'throw Error("must not run target code")');
  const again = runSetupPass(ws, 'rerun');
  assert.equal(again.verify.status, 0, again.verify.out);
  assert.equal(read(targetChecker), 'throw Error("must not run target code")');
  const check = again.result.checks.find(c => c.id === 'property-static');
  assert.equal(check.contractCommand, unit.verify[0].command);
  assert.deepEqual(check.executedArgv, [process.execPath, path.join(ws.skill, `assets/${recipe}`, inventory), '--allow-unconfigured']);
  const report = run(process.execPath, [helper, 'report', '--result', path.join(ws.artifacts,'rerun/result.json')], {cwd: ws.repo, expect: [0]});
  const line = report.stdout.split('\n').find(l => l.startsWith('| `property-static` |'));
  assert.ok(line.includes('(bundled)') && line.includes(check.contractCommand) && line.includes('UNCONFIGURED'));
  fs.writeFileSync(path.join(ws.repo,'property/suite.json'), '{}');
  const bad = runSetupPass(ws, 'invalid');
  assert.notEqual(bad.verify.status, 0); assert.equal(bad.result.checks.find(c=>c.id==='property-static').status,'failed');
});

test('real Vitest + fast-check: separate layers and detect broken guard', {skip: process.env.LAZYPACK_PROPERTY_REAL !== '1' && 'set LAZYPACK_PROPERTY_REAL=1 for the networked fixture'}, t => {
  const dir = seeded(t);
  fs.cpSync(fixture, dir, {recursive:true});
  const pnpm = (args, expect = 0) => {
    const windows = process.platform === 'win32';
    return run(windows ? process.env.ComSpec : 'pnpm', windows ? ['/d','/c','pnpm.cmd',...args] : args, {cwd:dir, expect:[expect]}).out;
  };
  run(process.execPath, [inventory, '--require-configured'], {cwd:dir, expect:[0]});
  pnpm(['install','--frozen-lockfile','--ignore-scripts']);
  const fast = ['exec','vitest','run','--no-color'];
  const slow = [...fast,'--config','nightly.config.js'];
  assert.match(pnpm(fast), /2 passed/);
  assert.match(pnpm(slow), /1 passed/);
  const source = path.join(dir,'stock.js');
  fs.writeFileSync(source, read(source).replace('n > this.#units', 'n < this.#units'));
  const failure = pnpm(slow, 1);
  assert.match(failure, /withdrawal guard/); assert.match(failure, /Counterexample:/);
  assert.match(pnpm([...fast,'property/empty.test.js'], 1), /taking one from empty/);
});
