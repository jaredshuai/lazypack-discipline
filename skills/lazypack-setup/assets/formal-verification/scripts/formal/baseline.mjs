/**
 * @version 1.0.1
 * Freeze selected review surfaces of a small flat TLC suite, never execute it.
 */
import fs from 'node:fs';
import path from 'node:path';
import {createHash, randomUUID} from 'node:crypto';
import * as checker from './check-models.mjs';
const {maskComments, modelRoot, parseConfig, readInputs, validateInputs} = checker;

const schema = 'formal-baseline/1';
const dimensions = ['matrix','config','definition','fairness','mutation'];
const sorted = values => [...values].sort();
const tokens = text => [...text.matchAll(/"(?:\\.|[^"\\])*"|[A-Za-z0-9_]+|\\[A-Za-z]+|<<|>>|[^\s]/g)].map(m => m[0]);
const digest = parts => createHash('sha256').update(JSON.stringify(parts)).digest('hex');

// Split modules before finding operator boundaries; an inner declaration with
// the same name is not a definition of a checked operator in the outer module.
function* operators(text, model) {
  const masked = maskComments(text), literal = maskComments(text,true);
  const scopes = [];
  let start = 0;
  for (const m of masked.matchAll(/-{4,}\s+MODULE\s+(\w+)\s+-{4,}|={4,}/g)) {
    if (scopes.length) {
      const scope = scopes.slice(1).join('!');
      for (const op of segment(masked.slice(start,m.index),literal.slice(start,m.index),model)) yield {...op,scope};
    }
    if (m[1]) scopes.push(m[1]);
    else {
      if (!scopes.length) throw Error(`${model}: unexpected module end`);
      scopes.pop();
      if (!scopes.length) return;
    }
    start = m.index+m[0].length;
  }
  throw Error(`${model}: missing module terminator`);
}

// A LET declaration is local, not the end of the enclosing property body.
function segment(code,literal,model) {
  const boundaries = [], headers = /^[ \t]*(?:LOCAL\s+)?([A-Za-z]\w*)\s*(?:\([^()=]*\)|\[[^\]=]*\])?\s*==|\b(LET|IN)\b/gm;
  let local = 0;
  for (const m of code.matchAll(headers)) {
    if (m[2] === 'LET') local++;
    else if (m[2] === 'IN') local--;
    else if (!local) boundaries.push({name:m[1], start:m.index, body:m.index+m[0].length});
    if (local < 0) throw Error(`${model}: unexpected IN`);
  }
  if (local) throw Error(`${model}: unclosed LET`);
  return [{name:'<module>',body:0}, ...boundaries].map((op,i) => ({
    name:op.name, parts:tokens(literal.slice(op.body,boundaries[i]?.start ?? code.length)),
  }));
}

function groupEnd(parts, i, left, right) {
  if (parts[i] !== left) throw Error(`expected ${left} in fairness clause`);
  let depth = 1;
  while (++i < parts.length) {
    if (parts[i] === left) depth++;
    if (parts[i] === right && --depth === 0) return i+1;
  }
  throw Error(`unclosed ${left} in fairness clause`);
}
function* fairness(parts) {
  for (const [i,word] of parts.entries()) {
    if (!/^[WS]F_/.test(word)) continue;
    let j = i+1;
    if (word.length === 3) {
      if (parts[j] === '<<') j = groupEnd(parts,j,'<<','>>');
      else if (parts[j] === '(') j = groupEnd(parts,j,'(',')');
      else if (/^[A-Za-z]\w*$/.test(parts[j] ?? '')) j++;
      else throw Error('unsupported fairness subscript');
    }
    j = groupEnd(parts,j,'(',')');
    yield parts.slice(i,j).join(' ');
  }
}

function snapshot(input, recording = false) {
  const sets = Object.fromEntries(dimensions.map(k => [k,[]]));
  const checked = new Map(), parsed = new Map();
  for (const [file,text] of input.configs) {
    const {setup,properties} = parseConfig(text,file,false);
    parsed.set(file,properties);
    for (const line of [...setup,...Array.from(properties, ([p,kind]) => `${kind} ${p}`)]) sets.config.push(`${file}: ${line}`);
  }
  for (const {id,model,config,reach} of input.matrix) {
    sets.matrix.push(`${id} ${model} ${config} reach ${reach}`);
    if (!checked.has(model)) checked.set(model,new Set());
    for (const p of parsed.get(config).keys()) checked.get(model).add(p);
  }
  for (const [model,text] of input.models) {
    const found = new Set();
    for (const {name,parts,scope} of operators(text,model)) {
      // A clause under a disjunction, negation or changed guard is not the same premise.
      // Lock its enclosing body too; independent operators remain outside this hash.
      const clauses = new Set(fairness(parts));
      if (clauses.size) {
        const owner = digest(parts);
        for (const clause of clauses) sets.fairness.push(`${model}: ${scope ? scope+'!' : ''}${name}: ${clause} (context ${owner})`);
      }
      if (scope || !checked.get(model)?.has(name)) continue;
      if (found.has(name)) throw Error(`${model}: ambiguous definition ${name}`);
      found.add(name);
      sets.definition.push(`${model}: ${name}: ${digest(parts)}`);
    }
    if (recording) for (const p of checked.get(model) ?? []) if (!found.has(p)) throw Error(`${model}: cannot locate checked definition ${p}`);
  }
  for (const m of input.mutations) sets.mutation.push(`${m.id} ${m.case} ${m.property}`);
  return {schema,...Object.fromEntries(dimensions.map(k => [k,sorted(sets[k])]))};
}

function readBaseline(file) {
  if (!fs.lstatSync(file).isFile()) throw Error('baseline must be an ordinary file');
  const data = JSON.parse(fs.readFileSync(file,'utf8'));
  if (data?.schema !== schema || Object.keys(data).length !== dimensions.length+1 ||
      !dimensions.every(k => Array.isArray(data[k]) && data[k].every(s => typeof s === 'string' && s.length))) throw Error('invalid baseline schema');
  return data;
}
function changes(before,after) {
  const diff = [];
  for (const k of dimensions) {
    const counts = new Map();
    for (const v of before[k]) counts.set(v,(counts.get(v) ?? 0)-1);
    for (const v of after[k]) counts.set(v,(counts.get(v) ?? 0)+1);
    for (const v of sorted(counts.keys())) {
      const n = counts.get(v);
      if (n) diff.push(`${k} ${n>0?'+':'-'} ${v}${Math.abs(n)>1?' x'+Math.abs(n):''}`);
    }
  }
  return diff;
}
function main([mode,...args]) {
  if (!['record','compare'].includes(mode)) throw Error('usage: baseline.mjs record|compare [--root MODEL_DIRECTORY]');
  if (![maskComments, modelRoot, parseConfig, readInputs, validateInputs].every(fn => typeof fn === 'function')) {
    throw Error('incompatible project-owned check-models.mjs; review and migrate the checker from recipe 1.1.0+ before using baseline');
  }
  const root = modelRoot(args), file = path.join(root,'.baseline.json');
  const input = readInputs(root);
  if (mode === 'record') {
    validateInputs(input); // validate exactly the bytes that will be fingerprinted
    const data = snapshot(input,true);
    const dest = fs.lstatSync(file,{throwIfNoEntry:false});
    if (dest && !dest.isFile()) throw Error('baseline must be an ordinary file');
    const tmp = path.join(root,`.baseline-${randomUUID()}.tmp`);
    fs.writeFileSync(tmp,JSON.stringify(data,null,2)+'\n',{flag:'wx'});
    try { fs.renameSync(tmp,file); } finally { fs.rmSync(tmp,{force:true}); }
    console.log('RECORDED .baseline.json');
    return 0;
  }
  const diff = changes(readBaseline(file),snapshot(input));
  console.log(diff.length ? ['CHANGED',...diff].join('\n') : 'UNCHANGED');
  return diff.length ? 1 : 0;
}
try { process.exitCode = main(process.argv.slice(2)); }
catch (error) { console.error(`ERROR: ${error.message}`); process.exitCode = 2; }
