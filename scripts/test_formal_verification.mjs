import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {loadSuite} from '../skills/lazypack-setup/assets/formal-verification/scripts/formal/check-models.mjs';
import {verdict} from '../skills/lazypack-setup/assets/formal-verification/scripts/formal/run-model.mjs';

const fixture = fileURLToPath(new URL('./fixtures/sample-formal/',import.meta.url));
const tools = new URL('../skills/lazypack-setup/assets/formal-verification/scripts/formal/', import.meta.url);
function cli(name,args,env=process.env) {
  return spawnSync(process.execPath,[fileURLToPath(new URL(name,tools)),...args],{encoding:'utf8',env,windowsHide:true});
}
function copy(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(),'formal-test-'));
  t.after(() => fs.rmSync(root,{recursive:true,force:true}));
  fs.cpSync(fixture,root,{recursive:true}); return root;
}
function edit(root,file,from,to) {
  const name = path.join(root,file), old = fs.readFileSync(name,'utf8');
  assert.ok(old.includes(from)); fs.writeFileSync(name,old.replace(from,() => to));
}
test('static checks operate without Java and normalize native CRLF', t => {
  const root = copy(t);
  for (const name of fs.readdirSync(root).filter(n => fs.statSync(path.join(root,n)).isFile())) {
    const file = path.join(root,name); fs.writeFileSync(file,fs.readFileSync(file,'utf8').replace(/\r?\n/g,'\r\n'));
  }
  const args = ['--root',root];
  const result = cli('check-models.mjs',args,{...process.env,PATH:''});
  assert.equal(result.status,0,result.stderr); assert.match(result.stdout,/cases=2 mutations=2/);
  const negative = cli('check-models.mjs',['--check-invalid-fixture']);
  assert.equal(negative.status,1); assert.match(negative.stderr,/invalid-fixture: unsupported config/);
  fs.copyFileSync(path.join(root,'invalid','.mutations'),path.join(root,'.mutations'));
  assert.throws(() => loadSuite(root),/exactly one/);
});
for (const [title,file,from,to,err] of [
  ['missing header','Reservation.tla','Source read at','Source seen at',/provenance/],
  ['non-relative source','Reservation.tla','Source: scripts','Source: ../scripts',/repository-relative/],
  ['missing reach','.matrix','reach Full','',/expected CASE/],
  ['undefined reach','.matrix','reach Full','reach Absent',/undeclared label/],
  ['path escape','.matrix','Limit1.cfg','../Limit1.cfg',/expected CASE/],
  ['malformed mutation','.mutations','{"id"','{id',/invalid JSON/],
  ['ambiguous mutation','.mutations','used + 1','used',/exactly one/],
  ['uncovered property','.mutations','"EventuallyFull"','"WithinLimit"',/missing mutation/],
  ['wrong configuration','.mutations','"single"','"absent"',/not checked/],
  ['missing transition system','Limit1.cfg','SPECIFICATION Spec','',/expected SPECIFICATION/],
]) test(title,t => {const root=copy(t);edit(root,file,from,to);assert.throws(() => loadSuite(root),err);});

test('only the designated TLC tool event and exit code count as a witness', () => {
  const witness = '@!@!@STARTMSG 2110:1 @!@!@\r\nInvariant Safe is violated.\r\n@!@!@ENDMSG 2110 @!@!@';
  assert.ok(verdict(12,witness,'Safe','INVARIANT'));
  assert.ok(!verdict(12,witness,'Other','INVARIANT'));
  for (const status of [null,0,1,11,13]) assert.ok(!verdict(status,witness,'Safe','INVARIANT'));
});
test('real TLC (only when an external JAR was explicitly supplied)', {skip:!process.env.TLA2TOOLS},t => {
  const root=copy(t), args=['--root',root];
  const ok=cli('run-model.mjs',args);
  assert.equal(ok.status,0,ok.stdout+ok.stderr); assert.match(ok.stdout,/SUMMARY runs=6 passed=6 failed=0/);
  assert.match(ok.stdout,/mutation\/DoubleReserve\/WithinLimit exit=12/);
  assert.match(ok.stdout,/mutation\/LostReservation\/EventuallyFull exit=13/);
  const badHash=cli('run-model.mjs',args,{...process.env,TLA2TOOLS_SHA256:'00'});
  assert.equal(badHash.status,1); assert.match(badHash.stderr,/SHA256 mismatch/);
  edit(root,'Reservation.tla','Full == used = Limit','Full == FALSE');
  edit(root,'.mutations','used + 2','used + 1 + 0');
  const bad=cli('run-model.mjs',args); assert.equal(bad.status,1);
  assert.match(bad.stdout,/FAIL reach\/single\/Full exit=0/); assert.match(bad.stdout,/FAIL mutation\/DoubleReserve\/WithinLimit exit=0/);
  assert.deepEqual(fs.readdirSync(root),fs.readdirSync(fixture));
});
