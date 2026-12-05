#!/usr/bin/env node
// Read-only CLI; output locations and rule names, never source text.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const usage = 'node scripts/check_comment_slop.mjs [--report-only] (<path>... | --staged | --diff <base>)';
const supported = /\.(?:[cm]?[jt]s|pyi?|java)$/i;
const omitted = new Set(['.git', 'node_modules', '.venv', '__pycache__']);
const root = fs.realpathSync('.');
const git = (...args) => execFileSync('git', ['--no-optional-locks', '--literal-pathspecs', '-c', 'core.fsmonitor=false', ...args], {
  cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024, windowsHide: true,
});

function location(file) {
  const rel = path.relative(root, path.resolve(root, file));
  if (path.isAbsolute(rel) || rel === '..' || rel.startsWith('..' + path.sep) || rel.split(path.sep).some(p => omitted.has(p.toLowerCase()))) throw Error('path outside scan scope');
  return rel.split(path.sep).join('/');
}

function checkedStat(rel) {
  let current = root;
  for (const part of rel.split('/')) {
    current = path.join(current, part);
    if (fs.lstatSync(current).isSymbolicLink()) throw Error('symbolic link is outside scan scope');
  }
  return fs.statSync(current);
}

// Walk lexical tokens, not raw lines: a delimiter inside a literal is not a comment.
function tokens(source, file) {
  const py = /\.pyi?$/i.test(file), java = /\.java$/i.test(file), js = !py && !java;
  const comments = [], annotations = [];
  let i = 0, line = 1, expression = true;
  const advance = () => { if (source[i++] === '\n') line++; };
  const take = n => { while (n-- > 0 && i < source.length) advance(); };
  function quoted(delimiter) {
    take(delimiter.length);
    while (i < source.length) {
      if (source.startsWith(delimiter, i)) { take(delimiter.length); break; }
      if (source[i] === '\\') take(2); else advance();
    }
  }
  function template() {
    advance();
    while (i < source.length) {
      if (source[i] === '`') { advance(); break; }
      if (source.startsWith('${', i)) { take(2); expression = true; code(true); }
      else if (source[i] === '\\') take(2); else advance();
    }
  }
  // Treat a regexp as a literal only when a closing slash is found on this line.
  const regexLiteral = /\/(?:\\[^\n]|\[(?:\\[^\n]|[^\]\\\n])*\]|[^/\\[\n])+\/[a-z]*/y;
  const word = /[\w$]+/y;
  const annotation = /@(?:java\.lang\.)?SuppressWarnings\s*\(\s*(?:value\s*=\s*)?(?:\{\s*)?"(?:\\.|[^"\\])*"(?:\s*,\s*"(?:\\.|[^"\\])*")*\s*,?\s*\}?\s*\)/y;
  function code(interpolation) {
    let braces = 0;
    while (i < source.length) {
      const ch = source[i], next = source[i + 1];
      const block = !py && ch === '/' && next === '*';
      if (block || (py ? ch === '#' : ch === '/' && next === '/')) {
        const start = line, pos = i;
        take(py ? 1 : 2);
        const begin = i;
        while (i < source.length && !(block ? source.startsWith('*/', i) : source[i] === '\n')) advance();
        comments.push({ start, end: line, pos, text: source.slice(begin, i), block, doc: block && source[begin] === '*' });
        if (block) take(2);
      } else if (ch === '"' || ch === "'") {
        quoted((py || java && ch === '"') && source.startsWith(ch.repeat(3), i) ? ch.repeat(3) : ch);
        expression = false;
      } else if (js && ch === '`') { template(); expression = false; }
      else if (java && ch === '@' && (annotation.lastIndex = i, annotation.test(source))) {
        const start = line; take(annotation.lastIndex - i); annotations.push({start, end: line, pos: i});
      } else if (js && ch === '/' && expression && (regexLiteral.lastIndex = i, regexLiteral.test(source))) {
        take(regexLiteral.lastIndex - i); expression = false;
      } else if (/\s/.test(ch)) advance();
      else if ((word.lastIndex = i, word.test(source))) {
        expression = /^(?:return|throw|case|yield|await|typeof|void|delete|in|of|instanceof)$/.test(source.slice(i, word.lastIndex));
        take(word.lastIndex - i);
      } else {
        advance();
        if (ch === '}' && interpolation && braces === 0) return;
        if (ch === '{') braces++; else if (ch === '}') braces--;
        expression = !')]}'.includes(ch);
      }
    }
  }
  code(false);
  return {comments, annotations};
}

const tracked = /(?:#\d+\b|\b(?:ADR|RFC)[ -]?\d+\b|\/issues\/\d+\b)/i;
const constraint = /(?:\b(?:upstream|platform|protocol)\b.*\b(?:requires?|forbids?|expects?|rejects?|cannot|must)\b|(?:上游|平台|协议).*(?:要求|限制|禁止|不支持|必须))/i;
const exempt = s => tracked.test(s) || constraint.test(s);
const format = /^(?:prettier-ignore(?:-start|-end)?\b|biome-ignore\s+format\b|fmt:[\t ]*(?:off|on|skip)\b)/i;
const suppress = /^(eslint-disable(?:-next-line|-line)?\b|@ts-(?:ignore|nocheck|expect-error)\b|type:[\t ]*ignore\b|noqa\b)(.*)$/i;
function explained(directive, tail) {
  if (/^eslint/i.test(directive)) return /\s--\s+\S/.test(tail);
  if (/^noqa$/i.test(directive)) tail = tail.replace(/^\s*:\s*[A-Z]+\d+(?:\s*,\s*[A-Z]+\d+)*/i, '');
  if (/^type:/i.test(directive)) tail = tail.replace(/^\s*\[[^\]]*\]/, '');
  return /[\p{L}\p{N}]/u.test(tail);
}

function scan(file, source, ranges, emit) {
  source = source.replace(/\r\n?/g, '\n');
  const {comments, annotations} = tokens(source, file);
  const changed = (start, end = start) => !ranges ? start : ranges.reduce((hit, [lo, hi]) => hit ?? (start <= hi && end >= lo ? Math.max(lo, start) : undefined), undefined);
  function report(level, rule, start, end) {
    const line = changed(start, end);
    if (line !== undefined) emit(level, rule, line);
  }
  for (const a of annotations) {
    const next = comments.find(c => c.start === a.end && c.pos >= a.pos && !source.slice(a.pos, c.pos).trim());
    const reason = next?.text.trim() || '';
    if (!exempt(reason)) report(reason ? 'REVIEW' : 'MUST KILL', 'SuppressWarnings', a.start, next?.end ?? a.end);
  }
  for (const c of comments) {
    const lines = c.text.split('\n').map(l => l.replace(/^\s*\*?\s*/, '').trimEnd());
    if (lines.some(l => /^(?:SPDX-License-Identifier:|copyright\b|licensed under\b|MIT License\b|Apache License\b)/i.test(l))) continue;
    let classified = false;
    lines.forEach((s, n) => {
      if (format.test(s) || exempt(s)) { classified = true; return; }
      const match = suppress.exec(s);
      if (match) {
        report(explained(match[1], match[2]) ? 'REVIEW' : 'MUST KILL', 'suppression', c.start + n); classified = true;
      } else if (/^(?:TODO|FIXME|HACK)\b/i.test(s)) {
        report('MUST KILL', 'untracked-task', c.start + n); classified = true;
      } else if (/^(?:increment (?:the )?counter|return (?:the )?result|返回结果|计数器加一)[.!。]?$/i.test(s) || /^(?:I (?:have )?(?:added|updated|changed) this (?:line|code)|我(?:在这里)?(?:新增|修改)了这行代码)[.!。]?$/i.test(s)) {
        report('MUST KILL', 'narration', c.start + n); classified = true;
      }
    });
    if (!classified && !c.doc && c.block && c.end - c.start >= 4) report('REVIEW', 'long-block', c.start, c.end);
  }
}

function main(argv) {
  if (argv.length === 1 && argv[0] === '--help') { console.log(usage); return; }
  const reportOnly = argv.includes('--report-only');
  const args = argv.filter(a => a !== '--report-only');
  if (argv.length - args.length > 1 || !args.length) throw Error(usage);
  let kills = 0, reviews = 0, files = 0;
  function inspect(file, text, ranges) {
    files++;
    scan(file, text, ranges, (level, rule, line) => {
      if (level === 'REVIEW') reviews++; else kills++;
      console.log(`${level} ${JSON.stringify(file)}:${line} ${rule}`);
    });
  }
  const staged = args[0] === '--staged';
  if (staged || args[0] === '--diff') {
    if (args.length !== (staged ? 1 : 2) || (!staged && (!args[1] || args[1].startsWith('-')))) throw Error(usage);
    if (git('rev-parse', '--show-prefix').trim()) throw Error('run Git modes at repository root');
    const base = staged ? '--cached' : git('rev-parse', '--verify', `${args[1]}^{commit}`).trim();
    const diff = ['diff', '--no-ext-diff', '--no-textconv', '--no-color', '--find-renames', '--diff-filter=AMRT', base];
    const changes = git(...diff, '--name-status', '-z', '--').split('\0');
    for (let i = 0; i < changes.length - 1;) {
      const status = changes[i++];
      const names = status.startsWith('R') ? [changes[i++], changes[i++]] : [changes[i++]];
      const name = names.at(-1);
      if (!supported.test(name)) continue;
      const file = location(name);
      let text;
      if (staged) {
        const entry = /^100(?:644|755) ([\da-f]+) 0\t/.exec(git('ls-files', '--stage', '-z', '--', file));
        if (!entry) throw Error('not a regular staged file');
        text = git('cat-file', 'blob', entry[1]);
      } else {
        if (!checkedStat(file).isFile()) throw Error('not a regular file');
        text = fs.readFileSync(file, 'utf8');
      }
      const patch = git(...diff, '--unified=0', '--inter-hunk-context=0', '--', ...names);
      const ranges = Array.from(patch.matchAll(/^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/gm), m => [+m[1], +m[1] + Number(m[2] ?? 1) - 1]).filter(([a,b]) => a <= b);
      inspect(file, text, ranges);
    }
  } else {
    if (args.some(a => !a || a.startsWith('-'))) throw Error(usage);
    const paths = new Set();
    function walk(rel, explicit = false) {
      const st = checkedStat(rel);
      if (st.isFile()) { if (supported.test(rel)) paths.add(rel); else if (explicit) throw Error('unsupported file type'); }
      else if (st.isDirectory()) {
        for (const entry of fs.readdirSync(path.join(root, rel), {withFileTypes: true})) {
          if (!omitted.has(entry.name.toLowerCase()) && !entry.isSymbolicLink() && (entry.isDirectory() || supported.test(entry.name))) walk(path.posix.join(rel, entry.name));
        }
      } else throw Error('not a regular file or directory');
    }
    for (const a of args) walk(location(a), true);
    for (const file of [...paths].sort()) inspect(file, fs.readFileSync(file, 'utf8'));
  }
  console.log(`files=${files} MUST KILL=${kills} REVIEW=${reviews}`);
  if (kills && !reportOnly) process.exitCode = 1;
}
try { main(process.argv.slice(2)); }
catch (e) { console.error(`ERROR: ${e.code || (e.status !== undefined ? 'Git input unavailable' : e.message)}`); process.exitCode = process.argv.slice(2).includes('--report-only') ? 0 : 2; }
