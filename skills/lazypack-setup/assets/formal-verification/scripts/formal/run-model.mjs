/**
 * @version 1.0.0
 * Run finite TLC instances, reach witnesses, and isolated property mutations.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadSuite, modelRoot, reachWitness } from './check-models.mjs';

// TLC 1.7.4 -tool events. A parse error, deadlock, timeout or other non-zero
// status is NOT a witness. Liveness event 2116 has no name: pass exactly one
// PROPERTY in that run, preserving the original transition system/fairness.
export function verdict(status, raw, property, kind) {
  const events = [...raw.replace(/\r/g, '').matchAll(/^@!@!@STARTMSG (\d+):(\d+) @!@!@\n([\s\S]*?)^@!@!@ENDMSG \1 @!@!@$/gm)];
  const has = (id, level, firstLine) => events.some(([,code,cls,body]) =>
    code === id && cls === level && (!firstLine || body.split('\n')[0] === firstLine));
  if (!property) {
    const stats = events.filter(([,code,cls]) => code === '2199' && cls === '0').at(-1)?.[3];
    return status === 0 && has('2193','0') && /^[\d,]+ states generated, [\d,]+ distinct states found, 0 states left on queue\.\n$/.test(stats ?? '');
  }
  if (kind !== 'INVARIANT' && kind !== 'PROPERTY') return false;
  if (status === 12) return has('2110','1',`Invariant ${property} is violated.`) ||
    has('2107','1',`Invariant ${property} is violated by the initial state:`);
  return status === 13 && kind === 'PROPERTY' && (
    has('2108','1',`Property ${property} is violated by the initial state:`) ||
    has('2112','1',`Action property ${property} is violated.`) || has('2116','1','Temporal properties were violated.'));
}

const pinnedDigest = '936a262061c914694dfd669a543be24573c45d5aa0ff20a8b96b23d01e050e88';

function checkout(dir) {
  const start = fs.realpathSync(dir);
  for (let p = start; ; p = path.dirname(p)) {
    if (fs.existsSync(path.join(p,'.git'))) return p;
    if (path.dirname(p) === p) return start;
  }
}

export function verifiedJar(file, modelDir, expected = pinnedDigest) {
  const jar = fs.realpathSync(file);
  if (jar.includes(path.delimiter)) throw new Error('TLA2TOOLS contains classpath delimiter');
  for (const root of [checkout(process.cwd()), checkout(modelDir)]) {
    const rel = path.relative(root,jar);
    if (!path.isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + path.sep)) throw new Error('TLA2TOOLS must be outside the checkout');
  }
  if (!fs.statSync(jar).isFile()) throw new Error('TLA2TOOLS must be an existing JAR');
  if (!/^[a-f0-9]{64}$/i.test(expected) || createHash('sha256').update(fs.readFileSync(jar)).digest('hex') !== expected.toLowerCase()) {
    throw new Error('TLA2TOOLS_SHA256 mismatch');
  }
  return jar;
}

function javaArgs(home, jar, model) {
  return ['-Xmx512m','-Duser.home=' + home,'-cp',jar,'tlc2.TLC','-tool','-workers','1','-config','Instance.cfg',model];
}

export function trial(jar, row, title, model, checks, expected, spawn = spawnSync) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tlc-instance-'));
  try {
    fs.writeFileSync(path.join(dir,row.model), model);
    fs.writeFileSync(path.join(dir,'Instance.cfg'), [...row.setup,...checks].join('\n')+'\n');
    const started = Date.now();
    const home = path.join(dir,'home');
    fs.mkdirSync(home);
    const proc = spawn('java', javaArgs(home,jar,row.model), {
      cwd: dir, encoding: 'utf8', timeout: 120_000, maxBuffer: 8*1024*1024, windowsHide:true
    });
    const raw = (proc.stdout || '') + (proc.stderr || '');
    const ok = !proc.error && verdict(proc.status,raw,expected?.property,expected?.kind);
    console.log(`${ok ? 'PASS' : 'FAIL'} ${title} exit=${proc.status} crlf=${raw.includes('\r\n')} ms=${Date.now()-started}`);
    if (!ok || expected) process.stdout.write(raw.replace(/\r/g, '').split('\n').filter(s => !s.startsWith('@!@!@')).join('\n')+'\n');
    if (proc.error) console.error(proc.error.message);
    return ok;
  } finally { fs.rmSync(dir, {recursive:true,force:true}); }
}

export function main(args) {
  let runs = 0, passed = 0, error = false;
  try {
    const root = modelRoot(args), {rows,mutations} = loadSuite(root);
    const jar = verifiedJar(process.env.TLA2TOOLS || path.join(os.homedir(),'.cache','tla','tla2tools-v1.7.4.jar'), root, process.env.TLA2TOOLS_SHA256);
    const run = (...params) => { runs++; if (trial(jar,...params)) passed++; };
    for (const row of rows) {
      run(row,`baseline/${row.id}`,row.text,[...row.properties].map(([p,k]) => `${k} ${p}`));
      const model = row.text.slice(0,row.end) + `
${reachWitness} == ~(${row.reach})\n` + row.text.slice(row.end);
      run(row,`reach/${row.id}/${row.reach}`,model,[`INVARIANT ${reachWitness}`],{property:reachWitness,kind:'INVARIANT'});
    }
    for (const m of mutations) {
      const kind = m.row.properties.get(m.property);
      run(m.row,`mutation/${m.id}/${m.property}`,m.row.text.replace(m.from,() => m.to),[`${kind} ${m.property}`],{property:m.property,kind});
    }
  } catch (e) { console.error(e.message); error = true; }
  console.log(`SUMMARY runs=${runs} passed=${passed} failed=${runs-passed}${error ? ' error=setup-or-io' : ''}`);
  return !error && runs === passed ? 0 : 1;
}
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) process.exitCode = main(process.argv.slice(2));
