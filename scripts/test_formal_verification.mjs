import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {loadSuite} from '../skills/lazypack-setup/assets/formal-verification/scripts/formal/check-models.mjs';
import {trial,verifiedJar,verdict} from '../skills/lazypack-setup/assets/formal-verification/scripts/formal/run-model.mjs';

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
  const normalized = old.replaceAll('\r\n','\n');
  assert.ok(normalized.includes(from)); fs.writeFileSync(name,normalized.replace(from,() => to));
}
test('static checks operate without Java and normalize native CRLF', t => {
  const root = copy(t);
  for (const name of fs.readdirSync(root).filter(n => fs.statSync(path.join(root,n)).isFile())) {
    const file = path.join(root,name); fs.writeFileSync(file,fs.readFileSync(file,'utf8').replace(/\r?\n/g,'\r\n'));
  }
  const args = ['--root',root];
  const result = cli('check-models.mjs',args,{...process.env,PATH:''});
  assert.equal(result.status,0,result.stderr); assert.match(result.stdout,/cases=2 mutations=4/);
  const negative = cli('check-models.mjs',['--check-invalid-fixture']);
  assert.equal(negative.status,1); assert.match(negative.stderr,/invalid-fixture: unsupported config/);
  fs.copyFileSync(path.join(root,'invalid','.mutations'),path.join(root,'.mutations'));
  assert.throws(() => loadSuite(root),/exactly one/);
});
for (const [title,file,from,to,err] of [
  ['duplicate deadlock switch','Limit1.cfg','SPECIFICATION Spec','SPECIFICATION Spec\nCHECK_DEADLOCK TRUE\nCHECK_DEADLOCK FALSE',/duplicate CHECK_DEADLOCK/],
  ['reserved witness','Reservation.tla','Full == used = Limit','FormalReachWitness == FALSE\nFull == used = Limit',/collision/],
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

test('JVM uses an isolated home and classpath is one verified external file', t => {
  const root = copy(t);
  let trialDir;
  const spawn = (exe, argv, {cwd}) => {
    trialDir = cwd;
    const home = path.join(cwd,'home');
    assert.equal(exe,'java'); assert.deepEqual(fs.readdirSync(home),[]);
    assert.notEqual(home,os.homedir()); assert.deepEqual(argv.slice(1,5),['-Duser.home='+home,'-cp','model.jar','tlc2.TLC']);
    return {status:0, stdout:event(2193,0,'OK')+'\n'+event(2199,0,'1 states generated, 1 distinct states found, 0 states left on queue.')};
  };
  assert.ok(trial('model.jar',{model:'Example.tla',setup:[]},'isolated-home','',[],undefined,spawn));
  assert.ok(!fs.existsSync(trialDir));
  const fixtureFile = path.join(fixture,'Reservation.tla');
  assert.throws(() => verifiedJar(fixtureFile,root),/outside the checkout/);
  const external = copy(t), file = path.join(external,'unverified.jar');
  fs.writeFileSync(file,'not the official tool');
  assert.throws(() => verifiedJar(file,root),/SHA256 mismatch/);
  const bad = path.join(external,'bad'+path.delimiter+'path.jar');
  fs.writeFileSync(bad,'not a classpath');
  assert.throws(() => verifiedJar(bad,root),/classpath delimiter/);
  const link = path.join(external,'alias');
  fs.symlinkSync(fixture,link,'junction');
  assert.throws(() => verifiedJar(path.join(link,'Reservation.tla'),root),/outside the checkout/);
});
test('unmodeled accepts only ordinary placeholder files', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(),'formal-empty-'));
  t.after(() => fs.rmSync(root,{recursive:true,force:true}));
  for (const name of ['.gitkeep','.gitignore','.DS_Store','Thumbs.db','README.md']) {
    fs.writeFileSync(path.join(root,name),''); assert.equal(loadSuite(root,true).rows.length,0);
  }
  for (const entry of ['unexpected.txt','Partial.tla','.matrix']) {
    fs.writeFileSync(path.join(root,entry),''); assert.throws(() => loadSuite(root,true)); fs.unlinkSync(path.join(root,entry));
  }
  fs.unlinkSync(path.join(root,'.gitkeep')); fs.mkdirSync(path.join(root,'.gitkeep'));
  assert.throws(() => loadSuite(root,true));
});
test('LOCAL labels, strings, nested modules and inline terminators', t => {
  const root=copy(t);
  edit(root,'Reservation.tla','Full == used = Limit','LOCAL Full == used = Limit');
  edit(root,'Reservation.tla','EventuallyFull == <>Full\n====','---- MODULE Inner ----\nIgnored == "====" ====\nEventuallyFull == <>Full ====');
  const {rows:[row]}=loadSuite(root); assert.equal(row.end,row.text.lastIndexOf('===='));
});
for (const decl of ['LOCAL FormalReachWitness == FALSE','VARIABLE FormalReachWitness','VARIABLES more, FormalReachWitness','CONSTANT FormalReachWitness','CONSTANTS more,\n FormalReachWitness']) {
  test('reserved witness: '+decl,t => {const root=copy(t);edit(root,'Reservation.tla','VARIABLE used',decl+'\nVARIABLE used');assert.throws(() => loadSuite(root),/collision/);});
}
test('TLC section keywords are not config names', t => {
  const root=copy(t), cfg=path.join(root,'Limit1.cfg');
  for (const line of ['INIT NEXT','NEXT ACTION_CONSTRAINT','SPECIFICATION TYPE','PROPERTY TYPE_CONSTRAINT','INVARIANT PROPERTIES','CONSTANT VIEW = 1','PROPERTY ALIAS','PROPERTY POSTCONDITION']) {
    fs.writeFileSync(cfg,line); assert.throws(() => loadSuite(root),/reserved config name/);
  }
});
test('mutations cannot replace the designated property or fairness premise', t => {
  const root=copy(t), f=path.join(root,'.mutations');
  const original=fs.readFileSync(f,'utf8');
  edit(root,'Reservation.tla','WithinLimit == used <= Limit','LOCAL WithinLimit ==\n  used <= Limit');
  for (const [from,err] of [['WithinLimit ==',/checked property/],['used <= Limit',/checked property/],['/\\ WF_used(Next)',/fairness premise/],['UNCHANGED used\nSpec',/fairness premise/]]) {
    fs.writeFileSync(f,original+'\n'+JSON.stringify({id:'Invalid',case:'single',property:'WithinLimit',from,to:'FALSE'}));
    assert.throws(() => loadSuite(root),err);
  }
});
test('another case checking the same module cannot supply a missing mutation', t => {
  const root=copy(t);edit(root,'.mutations','"OverfillPair","case":"pair"','"OverfillPair","case":"single"');
  assert.throws(() => loadSuite(root),/pair: missing mutation for WithinLimit/);
});
test('only the designated TLC tool event and exit code count as a witness', () => {
  const witness = '@!@!@STARTMSG 2110:1 @!@!@\r\nInvariant Safe is violated.\r\n@!@!@ENDMSG 2110 @!@!@';
  assert.ok(verdict(12,witness,'Safe','INVARIANT'));
  assert.ok(!verdict(12,witness,'Other','INVARIANT'));
  for (const status of [null,0,1,11,13]) assert.ok(!verdict(status,witness,'Safe','INVARIANT'));
});
const event = (id,level,body) => `@!@!@STARTMSG ${id}:${level} @!@!@\n${body}\n@!@!@ENDMSG ${id} @!@!@`;
test('baseline requires final statistics with an empty queue, not a progress line', () => {
  const success = event(2193,0,'Model checking completed. No error has been found.');
  const stats = n => event(2199,0,`12 states generated, 4 distinct states found, ${n} states left on queue.`);
  assert.ok(verdict(0,success+'\n'+stats(0)));
  for (const tail of ['',stats(2),stats(0)+'\n'+stats(1),stats(0).replaceAll('2199','2200')])
    assert.ok(!verdict(0,success+'\n'+tail));
});
test('TLC classifies isolated PROPERTY checks by formula, not config keyword', () => {
  for (const [id,exit,body] of [[2107,12,'Invariant Safe is violated by the initial state:'],[2110,12,'Invariant Safe is violated.'],
    [2108,13,'Property Safe is violated by the initial state:'],[2112,13,'Action property Safe is violated.']]) {
    const msg = event(id,1,body);
    assert.ok(verdict(exit,msg,'Safe','PROPERTY'));
    assert.ok(!verdict(exit,msg,'Sa','PROPERTY')); assert.ok(!verdict(exit === 12 ? 13 : 12,msg,'Safe','PROPERTY'));
  }
  assert.ok(!verdict(13,event(2113,1,'Action property Safe is violated.'),'Safe','PROPERTY'));
});
function decorate(root) {
  edit(root,'Reservation.tla','Full == used = Limit',String.raw`Open == "(*"
(* a real (* nested *) comment
====
*)
Full == used = Limit
Close == "*)"`);
}
test('TLA strings, nested comments and decorative terminators preserve source offsets', t => {
  const root = copy(t); decorate(root);
  const {rows:[row],mutations:[m]} = loadSuite(root);
  assert.equal(row.text.slice(row.end).trim(),'===='); assert.ok(!('config' in row)); assert.ok(!('case' in m));
  edit(root,'Reservation.tla','Full == used = Limit','(* only (* nested *)\nFull == used = Limit\n*)');
  assert.throws(() => loadSuite(root),/undeclared label Full/);
});
test('real TLC (only when an external JAR was explicitly supplied)', {skip:!process.env.TLA2TOOLS},t => {
  const root=copy(t), args=['--root',root];
  decorate(root);
  edit(root,'Reservation.tla','EventuallyFull == <>Full\n====','EventuallyFull == <>Full ====');
  const ok=cli('run-model.mjs',args);
  assert.equal(ok.status,0,ok.stdout+ok.stderr); assert.match(ok.stdout,/SUMMARY runs=8 passed=8 failed=0/);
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

test('real TLC safety PROPERTY, isolated state/action checks and early shutdown', {skip:!process.env.TLA2TOOLS}, t => {
  const root=copy(t), args=['--root',root];
  fs.unlinkSync(path.join(root,'Limit2.cfg'));
  fs.writeFileSync(path.join(root,'.matrix'),'single Reservation.tla Limit1.cfg reach Full\n');
  fs.writeFileSync(path.join(root,'Limit1.cfg'),'SPECIFICATION Spec\nCONSTANT Limit = 1\nPROPERTY AlwaysSafe\nPROPERTY First\nPROPERTY Step\n');
  edit(root,'Reservation.tla','====',"AlwaysSafe == [](used <= Limit)\nFirst == used = 0\nStep == [][used' <= Limit]_used\n====");
  const mutations = [['AlwaysSafe','used + 1','used + 2'],['Step','used + 1','used + 2'],['First','Init == used = 0','Init == used = 1']];
  fs.writeFileSync(path.join(root,'.mutations'),mutations.map(([property,from,to])=>JSON.stringify({id:property,case:'single',property,from,to})).join('\n'));
  const ok=cli('run-model.mjs',args); assert.equal(ok.status,0,ok.stdout+ok.stderr);
  assert.match(ok.stdout,/SUMMARY runs=5 passed=5 failed=0/);
  edit(root,'Reservation.tla','EXTENDS Naturals','EXTENDS Naturals, TLC');
  edit(root,'Reservation.tla','Init == used = 0','Init == used \\in 0..8');
  edit(root,'Reservation.tla',"Next == IF used < Limit THEN used' = used + 1 ELSE UNCHANGED used",'Next == TLCSet("exit", TRUE) /\\ UNCHANGED used');
  fs.writeFileSync(path.join(root,'Limit1.cfg'),'INIT Init\nNEXT Next\nCONSTANT Limit = 8\nINVARIANT WithinLimit\n');
  fs.writeFileSync(path.join(root,'.mutations'),JSON.stringify({id:'Initial',case:'single',property:'WithinLimit',from:'0..8',to:'0..9'}));
  const cutoff=cli('run-model.mjs',args); assert.equal(cutoff.status,1,cutoff.stdout+cutoff.stderr);
  assert.match(cutoff.stdout,/FAIL baseline\/single exit=0/); assert.match(cutoff.stdout,/[1-9]\d* states left on queue/);
});

// Exercise the distributed CLI, including its exit-code contract; no Java or network.
function baseline(root,mode,status,pattern) {
  const r=cli('baseline.mjs',[mode,'--root',root],{...process.env,PATH:''});
  const out=r.stdout+r.stderr;
  assert.equal(r.status,status,out); assert.match(out,pattern); return out;
}
const record = root => baseline(root,'record',0,/^RECORDED /);
for (const [title,file,from,to,expected] of [
  ['invariant body','Reservation.tla','used <= Limit','used <= Limit + 1',/definition - Reservation.tla: WithinLimit:/],
  ['temporal property','Reservation.tla','<>Full','[]Full',/definition - Reservation.tla: EventuallyFull:/],
  ['fairness','Reservation.tla','/\\ WF_used(Next)','/\\ SF_used(Next)',/fairness \+ Reservation.tla: Spec: SF_used/],
  ['matrix row','.matrix','single Reservation.tla Limit1.cfg reach Full','',/matrix - single Reservation.tla Limit1.cfg reach Full/],
  ['reach target','.matrix','reach Full','reach Init',/matrix \+ single Reservation.tla Limit1.cfg reach Init/],
  ['configured invariant','Limit2.cfg','INVARIANT WithinLimit','',/config - Limit2.cfg: INVARIANT WithinLimit/],
  ['configured constant','Limit1.cfg','Limit = 1','Limit = 3',/config \+ Limit1.cfg: CONSTANT Limit = 3/],
  ['deadlock switch','Limit1.cfg','SPECIFICATION Spec','SPECIFICATION Spec\nCHECK_DEADLOCK FALSE',/config \+ Limit1.cfg: CHECK_DEADLOCK FALSE/],
  ['mutation coverage','.mutations','{"id":"DoubleReserve","case":"single","property":"WithinLimit","from":"used + 1","to":"used + 2"}','',/mutation - DoubleReserve single WithinLimit/],
]) test('baseline reports changed '+title,t => {
  const root=copy(t); record(root); edit(root,file,from,to);
  assert.match(baseline(root,'compare',1,/^CHANGED\n/),expected);
});
test('baseline ignores order, implementation steps, comments and formatting but preserves quoted payloads',t => {
  const root=copy(t); decorate(root);
  edit(root,'Reservation.tla','used <= Limit',String.raw`LET S == "a (* b"
               IN used <= Limit`);
  record(root); assert.equal(cli('check-models.mjs',['--root',root]).status,0);
  baseline(root,'compare',0,/^UNCHANGED\s*$/);
  edit(root,'Reservation.tla','ELSE UNCHANGED used','ELSE used\' = used');
  edit(root,'Reservation.tla','used <= Limit','used (* fake SF_used(Init) (* nested *) *)\n                 <=    Limit');
  edit(root,'Reservation.tla','WF_used(Next)\nWithinLimit','WF_used(\n Next )\nWithinLimit');
  const mat=path.join(root,'.matrix'); fs.writeFileSync(mat,fs.readFileSync(mat,'utf8').trim().split(/\r?\n/).reverse().join('\r\n'));
  baseline(root,'compare',0,/^UNCHANGED\s*$/);
  edit(root,'Reservation.tla','"a (* b"','"a (*  b"'); baseline(root,'compare',1,/definition - Reservation.tla: WithinLimit:/);
});
test('invalid recording preserves the old baseline; missing, corrupt or redirected inputs fail closed',t => {
  const root=copy(t),file=path.join(root,'.baseline.json');
  baseline(root,'compare',2,/ERROR/); record(root); const old=fs.readFileSync(file);
  edit(root,'.mutations','used + 1','absent'); baseline(root,'record',2,/ERROR.*exactly one/);
  assert.deepEqual(fs.readFileSync(file),old);
  for (const invalid of ['{','{}','null']) {fs.writeFileSync(file,invalid); baseline(root,'compare',2,/ERROR/);}
  fs.writeFileSync(file,old); edit(root,'.matrix','Limit1.cfg','../Limit1.cfg');
  baseline(root,'compare',2,/ERROR.*matrix/); baseline(root,'record',2,/ERROR.*matrix/);
  edit(root,'.matrix','../Limit1.cfg','Limit1.cfg'); fs.unlinkSync(path.join(root,'Limit1.cfg'));
  baseline(root,'compare',2,/ERROR.*missing file/);
  const other=copy(t), outside=copy(t); fs.symlinkSync(outside,path.join(other,'.baseline.json'),'junction');
  baseline(other,'record',2,/ERROR.*ordinary file/); baseline(other,'compare',2,/ERROR.*ordinary file/);
});

test('one compare reports every changed dimension; a deliberate valid re-record freezes the new suite',t => {
  const root=copy(t); record(root);
  edit(root,'Reservation.tla','/\\ WF_used(Next)','/\\ SF_<<used>>(\n  Next /\\ (used = used))');
  edit(root,'Reservation.tla','used <= Limit','used < Limit + 1');
  edit(root,'Limit1.cfg','SPECIFICATION Spec','INIT Init\nNEXT Next');
  edit(root,'.matrix','reach Full','reach Init'); edit(root,'.mutations','DoubleReserve','DoubleReserveAgain');
  const diff=baseline(root,'compare',1,/^CHANGED/);
  for (const key of ['matrix','definition','fairness','config','mutation']) assert.match(diff,new RegExp('^'+key+' [-+]','m'));
  assert.match(diff,/fairness \+ .*SF_ << used >> \( Next .* used = used \) \)/);
  record(root); baseline(root,'compare',0,/^UNCHANGED\s*$/);
  const before=fs.readFileSync(path.join(root,'.baseline.json'));
  record(root); assert.deepEqual(fs.readFileSync(path.join(root,'.baseline.json')),before);
});

test('a fairness premise cannot be neutralized while retaining its literal clause',t => {
  const root=copy(t); record(root);
  edit(root,'Reservation.tla','/\\ WF_used(Next)','/\\ (TRUE \\/ WF_used(Next))');
  baseline(root,'compare',1,/fairness - Reservation.tla: Spec:/);
});
test('preserved 1.0 checker blocks baseline with migration guidance and never overwrites either file',t => {
  const root=copy(t), checker=path.join(root,'check-models.mjs'), script=path.join(root,'baseline.mjs');
  const legacy='export function loadSuite() {} export function modelRoot() {} export const reachWitness="FormalReachWitness";';
  fs.writeFileSync(checker,legacy); fs.copyFileSync(fileURLToPath(new URL('baseline.mjs',tools)),script);
  for (const mode of ['record','compare']) {
    const r=spawnSync(process.execPath,[script,mode,'--root',root],{encoding:'utf8',windowsHide:true});
    assert.equal(r.status,2,r.stderr); assert.match(r.stderr,/ERROR: incompatible.*review and migrate/);
  }
  assert.equal(fs.readFileSync(checker,'utf8'),legacy); assert.ok(!fs.existsSync(path.join(root,'.baseline.json')));
});
