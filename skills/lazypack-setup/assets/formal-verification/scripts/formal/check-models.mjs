/**
 * @version 1.0.0
 * Offline contract for small, self-contained TLC models. Never evaluates model code.
 */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

function requireThat(ok, message) { if (!ok) throw new Error(message); }
const identifier = /^[A-Za-z][A-Za-z0-9_]*$/;
const lines = text => text.replace(/\r\n?/g, '\n').split('\n');
const records = text => lines(text).map(s => s.trim()).filter(s => s && !s.startsWith('#'));

const placeholders = new Set(['README.md', '.gitkeep', '.gitignore', '.DS_Store', 'Thumbs.db']);
// TLC config section names, including singular/plural spellings.
const configKeywords = new Set(('CONSTANT CONSTANTS CONSTRAINT CONSTRAINTS ACTION_CONSTRAINT ACTION_CONSTRAINTS ' +
  'INVARIANT INVARIANTS INIT NEXT VIEW SYMMETRY SPECIFICATION PROPERTY PROPERTIES TYPE TYPE_CONSTRAINT ' +
  'CHECK_DEADLOCK ALIAS POSTCONDITION').split(' '));

export const reachWitness = 'FormalReachWitness';

// Keep UTF-16 offsets and line breaks so inspection and insertion see the same tokens.
function maskComments(text) {
  let depth = 0, quoted = false, code = '';
  for (let i = 0; i < text.length; i++) {
    const c = text[i], pair = text.slice(i, i + 2);
    if (quoted) {
      code += c === '\n' ? c : ' ';
      if (c === '\\' && i + 1 < text.length) { code += text[++i] === '\n' ? '\n' : ' '; }
      else if (c === '"') quoted = false;
    } else if (pair === '(*') { depth++; code += '  '; i++; }
    else if (depth && pair === '*)') { depth--; code += '  '; i++; }
    else if (depth) code += c === '\n' ? c : ' ';
    else if (pair === '\\*') {
      while (i < text.length && text[i] !== '\n') { code += ' '; i++; }
      i--;
    } else { quoted = c === '"'; code += quoted ? ' ' : c; }
  }
  return code;
}

function moduleEnd(code, name) {
  let depth = 0;
  for (const m of code.matchAll(/-{4,}[ \t]+MODULE\b|(={4,})/g)) {
    if (!m[1]) depth++;
    else if (--depth === 0) return m.index;
  }
  throw new Error(`${name}: missing module terminator`);
}

function header(name, text) {
  const [, block, mod] = text.match(/^\s*\(\*([^]*?)\*\)\s*-{4,}\s+MODULE\s+(\w+)\s+-{4,}/) || [];
  requireThat(mod === name.slice(0,-4), `${name}: expected provenance comment followed by matching MODULE`);
  const fields = lines(block).map(s => s.trim());
  for (const pattern of [/^Source: [^\s:]+:[1-9]\d*-[1-9]\d*$/, /^Tracks: \S.*$/, /^Shared variables: \S.*$/, /^Source read at [a-f0-9]{7,40}$/, /^Assumptions: \S.*$/]) {
    requireThat(fields.filter(s => pattern.test(s)).length === 1, `${name}: missing or duplicate provenance ${pattern}`);
  }
  const [,source,first,last] = fields.find(s => s.startsWith('Source: ')).match(/^Source: ([^\s:]+):(\d+)-(\d+)$/) || [];
  requireThat(source && !source.includes('\\') && source.split('/').every(part => part && part !== '.' && part !== '..'), `${name}: expected repository-relative source path`);
  requireThat(Number(first) <= Number(last), `${name}: reversed source lines`);
}

// Deliberately narrow grammar: isolating one property for a witness must not
// accidentally retain another property (especially for unnamed liveness errors).
function parseConfig(text, file) {
  const properties = new Map(), setup = [];
  for (let line of lines(text)) {
    line = line.split('\\*')[0].trim();
    if (!line) continue;
    const [section, name] = line.split(/\s+/);
    if (['CONSTANT','INIT','NEXT','SPECIFICATION','INVARIANT','PROPERTY'].includes(section)) {
      requireThat(!configKeywords.has(name), file + ': reserved config name ' + name);
    }
    const match = /^(INVARIANT|PROPERTY) ([A-Za-z][A-Za-z0-9_]*)$/.exec(line);
    if (match) {
      requireThat(!properties.has(match[2]), `${file}: duplicate ${match[2]}`);
      properties.set(match[2], match[1]);
    } else {
      requireThat(/^(?:(?:INIT|NEXT|SPECIFICATION) [A-Za-z][A-Za-z0-9_]*|CONSTANT [A-Za-z][A-Za-z0-9_]* = (?:\d+|TRUE|FALSE)|CHECK_DEADLOCK (?:TRUE|FALSE))$/.test(line), `${file}: unsupported config line: ${line}`);
      setup.push(line);
    }
  }
  const count = key => setup.filter(line => line.startsWith(key + ' ')).length;
  requireThat((count('SPECIFICATION') === 1 && !count('INIT') && !count('NEXT')) ||
    (!count('SPECIFICATION') && count('INIT') === 1 && count('NEXT') === 1), `${file}: expected SPECIFICATION or INIT + NEXT`);
  requireThat(count('CHECK_DEADLOCK') <= 1, `${file}: duplicate CHECK_DEADLOCK`);
  requireThat(properties.size, `${file}: no checked properties`);
  return {setup, properties};
}

// Read only direct, ordinary files. No subdirectories, redirects, or shell paths.
export function loadSuite(root, allowEmpty = false) {
  requireThat(fs.lstatSync(root).isDirectory(), 'model root must be an ordinary directory');
  const names = fs.readdirSync(root);
  if (allowEmpty && names.every(n => placeholders.has(n) && fs.lstatSync(path.join(root,n)).isFile())) return {rows: [], mutations: []};
  const read = name => {
    const file = path.join(root, name);
    requireThat(fs.lstatSync(file).isFile(), `${name}: expected an ordinary file`);
    return lines(fs.readFileSync(file, 'utf8')).join('\n');
  };
  const rows = [], cases = new Set(), models = new Set(), configs = new Set();
  for (const line of records(read('.matrix'))) {
    const match = /^(\w+) (\w+\.tla) (\w+\.cfg) reach (\w+)$/.exec(line);
    requireThat(match, `.matrix: expected CASE MODULE.tla INSTANCE.cfg reach OPERATOR: ${line}`);
    const [,id,model,config,reach] = match;
    requireThat([id,model.slice(0,-4),config.slice(0,-4),reach].every(v => identifier.test(v)), `.matrix: invalid identifier: ${line}`);
    requireThat(!cases.has(id), `.matrix: duplicate case ${id}`); cases.add(id);
    const text = read(model); header(model,text);
    const cfg = parseConfig(read(config), config);
    // Mask comments before checking declarations; TLC remains the syntax authority.
    const code = maskComments(text);
    const end = moduleEnd(code, model);
    for (const label of [reach,...cfg.properties.keys()]) {
      requireThat(new RegExp(`^[ \t]*(?:LOCAL\\s+)?${label}\\s*==`, 'm').test(code), `${model}: undeclared label ${label}`);
    }
    requireThat(!cfg.properties.has(reach) && !new RegExp(`\\b${reachWitness}\\b`).test(code), `${model}: reach name collision`);
    rows.push({id,model,reach,text,code,end,...cfg}); models.add(model); configs.add(config);
  }
  requireThat(rows.length, '.matrix: empty matrix');
  for (const name of names) {
    if (/\.(tla|cfg)$/i.test(name)) requireThat(models.has(name) || configs.has(name), `.matrix: unlisted file ${name}`);
  }
  const mutations = [], ids = new Set();
  for (const line of records(read('.mutations'))) {
    let m; try { m = JSON.parse(line); } catch { throw new Error('.mutations: invalid JSON line'); }
    requireThat(m && Object.keys(m).sort().join(',') === 'case,from,id,property,to' && Object.values(m).every(v => typeof v === 'string' && v.length), '.mutations: expected id,case,property,from,to strings');
    const row = rows.find(r => r.id === m.case);
    requireThat(identifier.test(m.id) && !ids.has(m.id), `.mutations: invalid or duplicate id ${m.id}`); ids.add(m.id);
    requireThat(row?.properties.has(m.property), `${m.id}: property not checked by case ${m.case}`);
    const index = row.text.indexOf(m.from);
    requireThat(m.from !== m.to && index >= 0 && row.text.indexOf(m.from,index+1) < 0, `${m.id}: replacement must change exactly one match`);
    // Compare source ranges (including multiline replacements), not just strings.
    const definitions = [...row.code.slice(0,row.end).matchAll(/^[ \t]*(?:LOCAL\s+)?([A-Za-z]\w*)\s*==/gm)];
    const overlaps = (start,end) => index < end && start < index + m.from.length;
    for (const [i, def] of definitions.entries()) {
      if (def[1] !== m.property) continue;
      requireThat(!overlaps(def.index, definitions[i+1]?.index ?? row.end), m.id + ': mutation touches checked property ' + m.property);
    }
    for (const fair of row.code.matchAll(/^.*\b[WS]F_.*$/gm)) {
      requireThat(!overlaps(fair.index,fair.index+fair[0].length), m.id + ': mutation touches fairness premise');
    }
    const {id, property, from, to} = m;
    mutations.push({id, property, from, to, row});
  }
  for (const row of rows) for (const p of row.properties.keys()) {
    requireThat(mutations.some(m => m.row.id === row.id && m.property === p), `${row.id}: missing mutation for ${p}`);
  }
  return {rows,mutations};
}

export function modelRoot(args) {
  if (!args.length) return 'formal';
  requireThat(args.length === 2 && args[0] === '--root' && args[1], 'usage: [--root MODEL_DIRECTORY]');
  return args[1];
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    const args = process.argv.slice(2);
    if (args.length === 1 && args[0] === '--check-invalid-fixture') {
      // Exercise the same validator without reading or writing a project, or starting Java.
      parseConfig('INIT Init\nNEXT Next\nINVARIANT Invalid extra', 'invalid-fixture');
      console.log('unexpected acceptance');
    } else {
      const allow = args[0] === '--allow-unmodeled'; if (allow) args.shift();
      const {rows,mutations} = loadSuite(modelRoot(args), allow);
      console.log(rows.length ? `STATIC cases=${rows.length} mutations=${mutations.length}` : 'UNMODELED: no model files; no verification evidence');
    }
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
