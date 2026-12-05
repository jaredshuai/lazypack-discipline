import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('../skills/lazypack-setup/assets/execution-playbooks/scripts/check_comment_slop.mjs', import.meta.url));
function fixture(t) {
  const outer = fs.mkdtempSync(path.join(os.tmpdir(), 'comment-gate-'));
  t.after(() => fs.rmSync(outer, {recursive: true, force: true}));
  const cwd = path.join(outer, 'project');
  fs.mkdirSync(cwd);
  return {
    cwd,
    write: (name, text) => fs.writeFileSync(path.join(cwd, name), text),
    scan(status, ...args) {
      const r = spawnSync(process.execPath, [script, ...args], {cwd, encoding: 'utf8'});
      assert.equal(r.status, status, r.stdout + r.stderr);
      return r.stdout + r.stderr;
    },
    git: (...args) => execFileSync('git', ['-c', 'user.name=Fixture', '-c', 'user.email=fixture@localhost', '-c', 'commit.gpgsign=false', ...args], {cwd, encoding: 'utf8'})
  };
}

test('real comments across four languages; do not print or edit their text', t => {
  const f = fixture(t);
  const files = {
    'a.ts': 'const x = "// TODO"; // @ts-ignore\n// @ts-nocheck\n// eslint-disable-next-line no-unused-vars\n',
    'b.js': '/* FIXME: private fixture text */\n// return the result\n',
    'c.py': 'x = "# noqa"  # type: ignore[assignment]\n# noqa: E501, F401\n# HACK\n',
    'D.java': 'class D {\n@SuppressWarnings({"unused", "unchecked"})\nint n; // TODO\n}\n'
  };
  for (const [name, text] of Object.entries(files)) f.write(name, text);
  const out = f.scan(1, '.');
  assert.match(out, /files=4 MUST KILL=10 REVIEW=0/);
  for (const [name, lines] of Object.entries({'a.ts':[1,2,3], 'b.js':[1,2], 'c.py':[1,2,3], 'D.java':[2,3]})) {
    for (const line of lines) assert.ok(out.includes(`MUST KILL "${name}":${line} `));
  }
  assert.doesNotMatch(out, /private fixture text/);
  assert.equal(f.scan(0, '--report-only', '.'), out);
  for (const [name, text] of Object.entries(files)) assert.equal(fs.readFileSync(path.join(f.cwd, name),'utf8'), text);
});

test('five exemptions, strings, nested templates, regex literals and docstrings', t => {
  const f = fixture(t);
  f.write('a.js', ['/* SPDX-License-Identifier: MIT', ' * legal', ' * text', ' * more', ' */', '/**', ' * @param n item count', ' * @returns record', ' * @public', ' */', '// prettier-ignore', '// biome-ignore format: generated layout', '// TODO #123', '// FIXME: ADR-0001', '// HACK RFC 9110', '// @ts-ignore upstream requires a string', 'const s = `// TODO ${`/* HACK */`} // FIXME`;', String.raw`const re = /[/*]TODO\/\//;`].join('\n'));
  f.write('b.py', ['def f():', '    """Shared API.', '    # noqa', '    """', '    # fmt: off', '    return r"# HACK"', '    # fmt: on'].join('\n'));
  f.write('C.java', ['/**', ' * Computes total.', ' * @return total', ' * @since 1', ' */', 'String s = """', '// TODO', '@SuppressWarnings("unused")', '""";', '@SuppressWarnings("unused") // protocol requires field presence'].join('\n'));
  assert.match(f.scan(0,'.'), /files=3 MUST KILL=0 REVIEW=0/);
  f.write('interp.js', 'const s = `raw /* TODO */ ${1 /* TODO */}`;');
  assert.match(f.scan(1,'interp.js'), /MUST KILL=1 REVIEW=0/);
});

test('reasons and long ordinary blocks are REVIEW only', t => {
  const f = fixture(t);
  f.write('x.ts', '// eslint-disable-line no-console -- diagnostic channel is intentional\n// @ts-ignore: declaration omits symbol\n/*\n * long\n * internal\n * explanation\n */');
  f.write('y.py', '# noqa: E501  # preserve byte layout\n# type: ignore[attr-defined]  # dynamic attribute');
  f.write('Z.java', '@SuppressWarnings("unused") // reflection calls this');
  assert.match(f.scan(0,'.'), /files=3 MUST KILL=0 REVIEW=6/);
});

test('index and working tree scan only changed lines with full lexical context', t => {
  const f = fixture(t); f.git('init','-q');
  const name = 'file with space.ts';
  const base = '// TODO historical\nconst text = `\nold\n`;\n';
  f.write(name,base); f.git('add','--',name); f.git('commit','-qm','baseline');
  const changed = base.replace('old','// @ts-ignore') + '// FIXME staged\n';
  f.write(name,changed); f.git('add','--',name); f.write(name,changed.replace('// FIXME staged','// TODO #123'));
  assert.match(f.scan(1,'--staged'), /MUST KILL "file with space.ts":5 untracked-task[\s\S]*MUST KILL=1 REVIEW=0/);
  assert.match(f.scan(0,'--diff','HEAD'), /MUST KILL=0 REVIEW=0/);
  f.write(name,changed); assert.match(f.scan(1,'--diff','HEAD'), /MUST KILL=1 REVIEW=0/);
  f.write(name,base.replace('old\n','')); assert.match(f.scan(0,'--diff','HEAD'), /MUST KILL=0 REVIEW=0/);
  f.write(name,base); f.git('add','--',name); f.git('mv','--',name,'moved.ts');
  assert.match(f.scan(0,'--staged'), /MUST KILL=0 REVIEW=0/);
});

test('reject invalid CLI, bad refs and paths outside scope; never follows directory links', t => {
  const f = fixture(t); f.git('init','-q'); f.write('../outside.js','// TODO');
  for (const args of [[],['--oops'],['--staged','.'],['--diff'],['--diff','--help'],['--diff','unknown'],['not-present.js'],['../outside.js'],['.git']]) {
    assert.match(f.scan(2,...args), /ERROR:/);
  }
  assert.match(f.scan(0,'--report-only','../outside.js'), /ERROR:/);
  fs.symlinkSync(path.dirname(f.cwd),path.join(f.cwd,'alias'), process.platform === 'win32' ? 'junction' : 'dir');
  assert.match(f.scan(2,'alias/outside.js'), /ERROR:/);
  assert.match(f.scan(0,'.'), /files=0 MUST KILL=0 REVIEW=0/);
});
