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
import { loadSuite, modelRoot } from './check-models.mjs';

// TLC 1.7.4 -tool events. A parse error, deadlock, timeout or other non-zero
// status is NOT a witness. Liveness event 2116 has no name: pass exactly one
// PROPERTY in that run, preserving the original transition system/fairness.
export function verdict(status, raw, property, kind) {
  const out = raw.replace(/\r/g, '');
  if (!property) return status === 0 && /^@!@!@STARTMSG 2193:0 @!@!@$/m.test(out);
  if (kind === 'PROPERTY') return status === 13 && /^@!@!@STARTMSG 2116:1 @!@!@\nTemporal properties were violated\./m.test(out);
  return status === 12 && ['2110','2107'].some(code => out.includes(`@!@!@STARTMSG ${code}:1 @!@!@\nInvariant ${property} is violated`));
}

function trial(jar, row, title, model, checks, expected) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tlc-instance-'));
  try {
    fs.writeFileSync(path.join(dir,row.model), model);
    fs.writeFileSync(path.join(dir,'Instance.cfg'), [...row.setup,...checks].join('\n')+'\n');
    const started = Date.now();
    const proc = spawnSync('java', ['-Xmx512m','-cp',jar,'tlc2.TLC','-tool','-workers','1','-config','Instance.cfg',row.model], {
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
    const {rows,mutations} = loadSuite(modelRoot(args));
    const jar = path.resolve(process.env.TLA2TOOLS || path.join(os.homedir(),'.cache','tla','tla2tools-v1.7.4.jar'));
    if (!fs.statSync(jar).isFile()) throw new Error('TLA2TOOLS must be an existing JAR');
    if (process.env.TLA2TOOLS_SHA256 !== undefined) {
      const digest = createHash('sha256').update(fs.readFileSync(jar)).digest('hex');
      if (digest !== process.env.TLA2TOOLS_SHA256.toLowerCase()) throw new Error('TLA2TOOLS_SHA256 mismatch');
    }
    const run = (...params) => { runs++; if (trial(jar,...params)) passed++; };
    for (const row of rows) {
      run(row,`baseline/${row.id}`,row.text,[...row.properties].map(([p,k]) => `${k} ${p}`));
      const witness = 'FormalReachWitness';
      if (!/^={4,}\s*$/m.test(row.text)) throw new Error(`${row.model}: missing module terminator`);
      run(row,`reach/${row.id}/${row.reach}`,row.text.replace(/^={4,}\s*$/m, line => `${witness} == ~(${row.reach})\n${line}`),
        [`INVARIANT ${witness}`],{property:witness,kind:'INVARIANT'});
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
