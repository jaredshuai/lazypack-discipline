/** Offline inventory only: never import target files, run tests, or follow links. */
import fs from 'node:fs';
import path from 'node:path';

const placeholders = new Set(['README', 'README.md', '.keep', '.gitkeep', '.gitignore', '.DS_Store', 'Thumbs.db']);
const requireThat = (ok, msg) => { if (!ok) throw new Error(msg); };
function matchesDefaultDiscovery(name) {
  if (name.endsWith('.py')) return /^test_|_test\.py$/i.test(name);
  if (name.endsWith('.java')) return /^Test|(?:Test|Tests|TestCase)\.java$/.test(name);
  const stem = path.parse(name).name;
  return /\.spec$|(?:^|[._-])test$|^test-/i.test(stem);
}
function validateSuite(suite, isFile) {
  requireThat(suite?.schema === 'property-suite/1', 'expected property-suite/1');
  requireThat(typeof suite.invariant === 'string' && suite.invariant.trim(), 'missing invariant');
  const used = new Set();
  for (const layer of ['fast', 'slow', 'regression']) {
    const names = suite[layer];
    requireThat(Array.isArray(names) && (layer === 'regression' || names.length > 0), `invalid ${layer} list`);
    for (const name of names) {
      requireThat(typeof name === 'string' && /^[\w-]+(?:\.[\w-]+)*\.(?:py|[cm]?[jt]sx?|java)$/.test(name), `invalid ${layer} test name`);
      requireThat(!used.has(name), `duplicate test: ${name}`);
      if (layer === 'slow') requireThat(!matchesDefaultDiscovery(name), `slow test matches default discovery: ${name}`);
      requireThat(isFile(name), `missing or linked test: ${name}`);
      used.add(name);
    }
  }
}
function check(allowEmpty) {
  const dir = 'property';
  requireThat(fs.lstatSync(dir).isDirectory(), 'property must be a real directory');
  const entries = fs.readdirSync(dir).filter(name => !placeholders.has(name));
  if (!entries.length && allowEmpty) return 'UNCONFIGURED: no property inventory; no tests run';
  const file = path.join(dir, 'suite.json');
  requireThat(fs.lstatSync(file, {throwIfNoEntry: false})?.isFile(), 'expected property/suite.json');
  const suite = JSON.parse(fs.readFileSync(file, 'utf8'));
  validateSuite(suite, name => fs.lstatSync(path.join(dir, name), {throwIfNoEntry: false})?.isFile());
  return 'CONFIGURED: inventory checked; no tests run';
}
try {
  const args = process.argv.slice(2);
  if (args.length === 1 && args[0] === '--check-invalid-fixture') {
    // A shared fast/slow entry would execute slow exploration in the fast layer.
    validateSuite({schema: 'property-suite/1', invariant: 'stock >= 0', fast: ['one.py'], slow: ['one.py'], regression: []}, () => true);
    console.log('unexpected acceptance');
  } else {
    requireThat(args.length === 1 && ['--allow-unconfigured', '--require-configured'].includes(args[0]), 'expected --allow-unconfigured or --require-configured');
    console.log(check(args[0] === '--allow-unconfigured'));
  }
} catch (err) { console.error(err.message); process.exitCode = 1; }
