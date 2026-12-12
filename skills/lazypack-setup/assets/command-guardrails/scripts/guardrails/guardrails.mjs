#!/usr/bin/env node
/**
 * scripts/guardrails/guardrails.mjs
 * @version 0.1.0
 *
 * Deterministic two-tier destructive command guardrails (Bash + PowerShell)
 * and directory write lock (freeze/guard).
 *
 * Design principles:
 * - Zero third-party dependencies (Node.js standard library only).
 * - Real JSON parsing for PreToolUse hook payloads; never regex-extracts commands.
 * - Fail-closed by default: invalid JSON, missing required fields, or corrupted
 *   lock files never silently allow execution.
 * - Quote-aware tokenization & segment splitting to prevent quote-truncation,
 *   chained-command, subshell, and path-traversal bypasses.
 *
 * CLI usage:
 *   node guardrails.mjs hook [--root <dir>] [--lock-file <path>]
 *   node guardrails.mjs check-command [--shell bash|powershell|auto] [--command <cmd> | --stdin] [--json]
 *   node guardrails.mjs freeze --allow <dir> [--allow <dir2> ...] [--root <dir>] [--lock-file <path>] [--reason <text>]
 *   node guardrails.mjs unfreeze [--root <dir>] [--lock-file <path>]
 *   node guardrails.mjs status [--root <dir>] [--lock-file <path>] [--json]
 *   node guardrails.mjs check-write --path <target> [--root <dir>] [--lock-file <path>] [--json]
 *   node guardrails.mjs --verify-static [--root <dir>]
 *   node guardrails.mjs --self-check
 *   node guardrails.mjs --check-invalid-fixture
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const SCHEMA_VERSION = 'lazypack-guardrails/1';
export const FREEZE_SCHEMA_VERSION = 'lazypack-guardrails-freeze/1';
export const DEFAULT_LOCK_REL = '.guardrails/freeze.json';
const MAX_NESTING_DEPTH = 6;

const SEVERITY = Object.freeze({ allow: 0, ask: 1, deny: 2 });

const SHELL_TOOL_NAMES = new Set([
  'bash',
  'sh',
  'zsh',
  'shell',
  'terminal',
  'powershell',
  'pwsh',
  'windowspowershell',
  'run_command',
  'run_powershell',
  'execute_command',
]);

const WRITE_TOOL_NAMES = new Set([
  'write',
  'edit',
  'multiedit',
  'notebookedit',
  'write_file',
  'edit_file',
  'replace_file_content',
  'multi_replace_file_content',
  'create_file',
  'apply_patch',
]);

const POWERSHELL_TOOL_NAMES = new Set([
  'powershell',
  'pwsh',
  'windowspowershell',
  'run_powershell',
]);

const SAFE_BUILD_CACHE_ROOTS = new Set([
  'node_modules',
  '.next',
  '.nuxt',
  '.turbo',
  '.vite',
  '.cache',
  '.parcel-cache',
  '.pytest_cache',
  '.mypy_cache',
  '.ruff_cache',
  '__pycache__',
  'dist',
  'build',
  'coverage',
  '.nyc_output',
  'out',
  'target',
]);

const POSIX_CRITICAL_ROOTS = new Set([
  '/',
  '/bin',
  '/boot',
  '/dev',
  '/etc',
  '/home',
  '/lib',
  '/lib64',
  '/opt',
  '/proc',
  '/root',
  '/run',
  '/sbin',
  '/srv',
  '/sys',
  '/usr',
  '/var',
  '/users',
  '/system',
  '/library',
  '/applications',
]);

const WINDOWS_CRITICAL_DIRS = new Set([
  'windows',
  'windows/system32',
  'users',
  'program files',
  'program files (x86)',
  'programdata',
]);

const SAFE_SUBPATH_RE = /^[A-Za-z0-9._-]+(?:\/[A-Za-z0-9._-]+)*$/;

export function makeDecision(decision, code, reason, extra = {}) {
  const level = Object.hasOwn(SEVERITY, decision) ? decision : 'ask';
  return {
    schema: SCHEMA_VERSION,
    decision: level,
    code,
    reason,
    ...extra,
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: level,
      permissionDecisionReason: reason,
    },
  };
}

function stricter(a, b) {
  if (!a) return b;
  if (!b) return a;
  return SEVERITY[b.decision] > SEVERITY[a.decision] ? b : a;
}

function isPlainObject(v) {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

// ---------------------------------------------------------------------------
// Path normalization & Directory Write Lock (Freeze / Guard)
// ---------------------------------------------------------------------------

function normalizeSlash(p) {
  return String(p).replace(/\\/g, '/');
}

function hasWindowsDrive(p) {
  return /^[A-Za-z]:(?:\/|$)/.test(p);
}

function isPosixAbs(p) {
  return p.startsWith('/');
}

function isAbsoluteAny(p) {
  const s = normalizeSlash(p);
  return isPosixAbs(s) || hasWindowsDrive(s) || s.startsWith('//');
}

/**
 * Pure lexical path normalization supporting both POSIX and Windows drive paths.
 * Always outputs forward slashes and resolves '.' and '..' deterministically.
 */
export function normalizeLexicalPath(input) {
  const s = normalizeSlash(input);
  let prefix = '';
  let rest = s;
  if (/^[A-Za-z]:/.test(rest)) {
    prefix = `${rest[0].toLowerCase()}:`;
    rest = rest.slice(2);
    if (rest.startsWith('/')) {
      prefix += '/';
      rest = rest.slice(1);
    }
  } else if (rest.startsWith('//')) {
    prefix = '//';
    rest = rest.replace(/^\/+/, '');
  } else if (rest.startsWith('/')) {
    prefix = '/';
    rest = rest.slice(1);
  }
  const parts = [];
  for (const seg of rest.split('/')) {
    if (!seg || seg === '.') continue;
    if (seg === '..') {
      if (parts.length > 0 && parts[parts.length - 1] !== '..') {
        parts.pop();
      } else if (!prefix) {
        parts.push('..');
      }
    } else {
      parts.push(seg);
    }
  }
  if (prefix) {
    return prefix.endsWith('/') ? `${prefix}${parts.join('/')}` : `${prefix}${parts.join('/')}`;
  }
  return parts.join('/') || '.';
}

function resolveWithRoot(rootDir, targetPath, { caseInsensitive = process.platform === 'win32' } = {}) {
  const normRoot = normalizeLexicalPath(rootDir).replace(/\/+$/, '') || '/';
  const rawTarget = normalizeSlash(targetPath).trim();
  if (!rawTarget || rawTarget.includes('\0')) {
    return { error: 'Path is empty or contains NUL bytes.' };
  }
  let combined;
  if (isAbsoluteAny(rawTarget)) {
    combined = normalizeLexicalPath(rawTarget);
  } else {
    const joinBase = normRoot === '/' ? '' : normRoot;
    combined = normalizeLexicalPath(`${joinBase}/${rawTarget}`);
  }

  const rootCmp = caseInsensitive || hasWindowsDrive(normRoot) ? normRoot.toLowerCase() : normRoot;
  const targetCmp = caseInsensitive || hasWindowsDrive(combined) ? combined.toLowerCase() : combined;

  if (targetCmp === rootCmp) {
    return { normRoot, abs: combined, rel: '', relCmp: '', outside: false };
  }
  const rootPrefix = rootCmp === '/' ? '/' : `${rootCmp}/`;
  if (!targetCmp.startsWith(rootPrefix)) {
    return { normRoot, abs: combined, rel: null, relCmp: null, outside: true };
  }
  const rel = combined.slice(normRoot === '/' ? 1 : normRoot.length + 1);
  const relCmp = caseInsensitive || hasWindowsDrive(normRoot) ? rel.toLowerCase() : rel;
  return { normRoot, abs: combined, rel, relCmp, outside: false };
}

/**
 * Resolves realpath of the deepest existing ancestor on disk so symlink
 * escapes (e.g. allowed/link-out/secret.txt -> ../secret.txt) are caught.
 */
function resolveRealPathIfAvailable(rootDir, targetPath) {
  let realRoot;
  try {
    realRoot = fs.realpathSync(rootDir);
  } catch {
    return null;
  }
  const rawTarget = normalizeSlash(targetPath).trim();
  const absCandidate = isAbsoluteAny(rawTarget)
    ? path.resolve(rawTarget)
    : path.resolve(realRoot, rawTarget);
  const trailing = [];
  let probe = absCandidate;
  while (true) {
    try {
      const realAncestor = fs.realpathSync(probe);
      const rebuilt = trailing.length ? path.join(realAncestor, ...trailing.reverse()) : realAncestor;
      return { realRoot, realTarget: rebuilt };
    } catch {
      const parent = path.dirname(probe);
      if (parent === probe) return null;
      trailing.push(path.basename(probe));
      probe = parent;
    }
  }
}

export function resolveLockFilePath(rootDir, lockFile = null) {
  const envLock = process.env.LAZYPACK_GUARDRAILS_LOCK;
  const chosen = lockFile || envLock || DEFAULT_LOCK_REL;
  return isAbsoluteAny(chosen) ? path.resolve(chosen) : path.resolve(rootDir, chosen);
}

function assertNotSymlinkChain(rootDir, targetAbs) {
  let realRoot;
  try {
    realRoot = fs.realpathSync(rootDir);
  } catch {
    return;
  }
  const rel = path.relative(realRoot, targetAbs);
  if (rel.startsWith('..') || path.isAbsolute(rel)) return;
  let cur = realRoot;
  for (const part of rel.split(path.sep).filter(Boolean)) {
    cur = path.join(cur, part);
    const st = fs.lstatSync(cur, { throwIfNoEntry: false });
    if (!st) break;
    if (st.isSymbolicLink()) {
      throw new Error(`Refusing symlink in lock path: ${part}`);
    }
  }
}

function readLockFileStrict(rootDir, lockFile = null) {
  const lockAbs = resolveLockFilePath(rootDir, lockFile);
  const st = fs.lstatSync(lockAbs, { throwIfNoEntry: false });
  if (!st) return { exists: false, lockAbs };
  if (st.isSymbolicLink() || !st.isFile()) {
    return { exists: true, corrupted: true, lockAbs, error: 'Freeze lock file is a symlink or non-regular file.' };
  }
  try {
    assertNotSymlinkChain(rootDir, lockAbs);
    const parsed = JSON.parse(fs.readFileSync(lockAbs, 'utf8'));
    if (
      !isPlainObject(parsed) ||
      parsed.schema !== FREEZE_SCHEMA_VERSION ||
      !Array.isArray(parsed.allowed) ||
      parsed.allowed.length === 0 ||
      !parsed.allowed.every((p) => typeof p === 'string' && p.trim() !== '' && !p.includes('..') && !isAbsoluteAny(p))
    ) {
      return { exists: true, corrupted: true, lockAbs, error: 'Freeze lock file schema or allowed list is invalid.' };
    }
    return { exists: true, corrupted: false, lockAbs, lock: parsed };
  } catch (err) {
    return { exists: true, corrupted: true, lockAbs, error: `Unable to parse freeze lock file: ${err.message}` };
  }
}

export function freezePaths({ rootDir, allowedDirs, lockFile = null, reason = '' }) {
  if (!Array.isArray(allowedDirs) || allowedDirs.length === 0) {
    throw new Error('At least one --allow directory is required.');
  }
  const absRoot = fs.existsSync(rootDir) ? fs.realpathSync(rootDir) : path.resolve(rootDir);
  const lockAbs = resolveLockFilePath(absRoot, lockFile);
  assertNotSymlinkChain(absRoot, lockAbs);

  const normalizedAllowed = [];
  const seen = new Set();
  for (const raw of allowedDirs) {
    if (typeof raw !== 'string' || !raw.trim()) {
      throw new Error('Allowed directory cannot be empty.');
    }
    const res = resolveWithRoot(absRoot, raw);
    if (res.error) throw new Error(res.error);
    if (res.outside) {
      throw new Error(`Allowed directory escapes repository root: ${raw}`);
    }
    if (!res.rel) {
      throw new Error('Allowed directory cannot be the repository root itself; use unfreeze instead.');
    }
    const realInfo = resolveRealPathIfAvailable(absRoot, raw);
    if (realInfo) {
      const realRes = resolveWithRoot(realInfo.realRoot, realInfo.realTarget);
      if (realRes.outside || !realRes.rel) {
        throw new Error(`Allowed directory resolves via symlink outside repository root: ${raw}`);
      }
    }
    const cleanRel = res.rel.replace(/\/+$/, '');
    const key = process.platform === 'win32' ? cleanRel.toLowerCase() : cleanRel;
    if (!seen.has(key)) {
      seen.add(key);
      normalizedAllowed.push(cleanRel);
    }
  }

  const payload = {
    schema: FREEZE_SCHEMA_VERSION,
    root: normalizeLexicalPath(absRoot),
    allowed: normalizedAllowed,
    createdAt: new Date().toISOString(),
    ...(reason ? { reason: String(reason) } : {}),
  };

  fs.mkdirSync(path.dirname(lockAbs), { recursive: true });
  assertNotSymlinkChain(absRoot, lockAbs);
  const existing = fs.lstatSync(lockAbs, { throwIfNoEntry: false });
  if (existing && (existing.isSymbolicLink() || !existing.isFile())) {
    throw new Error('Refusing to overwrite symlink or directory at lock file path.');
  }
  fs.writeFileSync(lockAbs, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
  return { locked: true, lockFile: lockAbs, ...payload };
}

export function unfreezePaths({ rootDir, lockFile = null }) {
  const absRoot = fs.existsSync(rootDir) ? fs.realpathSync(rootDir) : path.resolve(rootDir);
  const lockAbs = resolveLockFilePath(absRoot, lockFile);
  assertNotSymlinkChain(absRoot, lockAbs);
  const st = fs.lstatSync(lockAbs, { throwIfNoEntry: false });
  if (!st) {
    return { locked: false, removed: false, lockFile: lockAbs };
  }
  if (st.isSymbolicLink() || !st.isFile()) {
    throw new Error('Refusing to remove symlink or non-regular lock file.');
  }
  fs.unlinkSync(lockAbs);
  return { locked: false, removed: true, lockFile: lockAbs };
}

export function getFreezeStatus({ rootDir, lockFile = null }) {
  const absRoot = fs.existsSync(rootDir) ? fs.realpathSync(rootDir) : path.resolve(rootDir);
  const state = readLockFileStrict(absRoot, lockFile);
  if (!state.exists) {
    return { locked: false, corrupted: false, lockFile: state.lockAbs, allowed: [] };
  }
  if (state.corrupted) {
    return { locked: true, corrupted: true, lockFile: state.lockAbs, error: state.error, allowed: [] };
  }
  return { locked: true, corrupted: false, lockFile: state.lockAbs, ...state.lock };
}

export function checkWritePath({ rootDir, targetPath, lockFile = null, caseInsensitive = process.platform === 'win32' }) {
  const absRoot = fs.existsSync(rootDir) ? fs.realpathSync(rootDir) : path.resolve(rootDir);
  const state = readLockFileStrict(absRoot, lockFile);
  if (!state.exists) {
    return {
      locked: false,
      allowed: true,
      ...makeDecision('allow', 'FREEZE_INACTIVE', 'Directory write lock is not active.'),
    };
  }
  if (state.corrupted) {
    return {
      locked: true,
      allowed: false,
      ...makeDecision('deny', 'FREEZE_LOCK_CORRUPTED', `Fail-closed: ${state.error}`),
    };
  }
  if (typeof targetPath !== 'string' || !targetPath.trim()) {
    return {
      locked: true,
      allowed: false,
      ...makeDecision('ask', 'FAIL_CLOSED_MISSING_PATH', 'Directory write lock is active, but target path is missing or invalid.'),
    };
  }

  const effectiveCaseInsensitive = caseInsensitive || hasWindowsDrive(targetPath) || hasWindowsDrive(absRoot);
  const lex = resolveWithRoot(absRoot, targetPath, { caseInsensitive: effectiveCaseInsensitive });
  if (lex.error) {
    return {
      locked: true,
      allowed: false,
      ...makeDecision('deny', 'FREEZE_INVALID_PATH', `Blocked write to invalid path: ${lex.error}`),
    };
  }

  // Protect lock file itself from direct overwrite while locked
  const lockLex = resolveWithRoot(absRoot, state.lockAbs, { caseInsensitive: effectiveCaseInsensitive });
  if (!lex.outside && !lockLex.outside && lex.relCmp === lockLex.relCmp) {
    return {
      locked: true,
      allowed: false,
      ...makeDecision('deny', 'FREEZE_LOCK_FILE_PROTECTED', 'Blocked direct write to active freeze lock file; use unfreeze instead.'),
    };
  }

  const allowedCmp = state.lock.allowed.map((d) => {
    const clean = normalizeLexicalPath(d).replace(/\/+$/, '');
    return effectiveCaseInsensitive ? clean.toLowerCase() : clean;
  });

  const inScope = (relCmp) =>
    Boolean(relCmp) &&
    allowedCmp.some((dir) => relCmp === dir || relCmp.startsWith(`${dir}/`));

  if (lex.outside || !inScope(lex.relCmp)) {
    return {
      locked: true,
      allowed: false,
      target: targetPath,
      normalizedRelative: lex.rel,
      allowedDirs: state.lock.allowed,
      ...makeDecision(
        'deny',
        'FREEZE_OUT_OF_SCOPE',
        `Write blocked by directory lock: "${targetPath}" is outside allowed directories [${state.lock.allowed.join(', ')}].`,
      ),
    };
  }

  // Also verify realpath on disk when root exists so symlinks cannot escape allowed dirs
  const realInfo = resolveRealPathIfAvailable(absRoot, targetPath);
  if (realInfo) {
    const realRes = resolveWithRoot(realInfo.realRoot, realInfo.realTarget, { caseInsensitive: effectiveCaseInsensitive });
    if (realRes.outside || !inScope(realRes.relCmp)) {
      return {
        locked: true,
        allowed: false,
        target: targetPath,
        allowedDirs: state.lock.allowed,
        ...makeDecision(
          'deny',
          'FREEZE_SYMLINK_ESCAPE',
          `Write blocked by directory lock: "${targetPath}" resolves via symlink outside allowed directories [${state.lock.allowed.join(', ')}].`,
        ),
      };
    }
  }

  return {
    locked: true,
    allowed: true,
    target: targetPath,
    normalizedRelative: lex.rel,
    allowedDirs: state.lock.allowed,
    ...makeDecision('allow', 'FREEZE_IN_SCOPE', `Write allowed within locked scope [${state.lock.allowed.join(', ')}].`),
  };
}

// ---------------------------------------------------------------------------
// Shell Lexer, Segment Splitter & Nested Subshell Extraction
// ---------------------------------------------------------------------------

/**
 * Splits a shell command into top-level executable segments (preserving pipes
 * separately as pipeline groups so we can detect e.g. `curl ... | bash` or
 * `echo "DROP TABLE x" | psql`) and extracts embedded `$(...)` / backtick
 * command substitutions.
 */
function parseShellStructure(cmd, shell = 'auto') {
  const isPs = shell === 'powershell';
  const pipelines = [];
  const substitutions = [];

  let currentPipeline = [];
  let currentSegment = '';
  let quote = null; // "'" or '"'
  let parenDepth = 0;

  const pushSegment = () => {
    const trimmed = currentSegment.trim();
    if (trimmed) currentPipeline.push(trimmed);
    currentSegment = '';
  };

  const pushPipeline = () => {
    pushSegment();
    if (currentPipeline.length > 0) {
      pipelines.push(currentPipeline);
      currentPipeline = [];
    }
  };

  for (let i = 0; i < cmd.length; i += 1) {
    const ch = cmd[i];
    const next = cmd[i + 1] ?? '';

    if (quote === "'") {
      currentSegment += ch;
      if (isPs && ch === "'" && next === "'") {
        currentSegment += next;
        i += 1;
      } else if (ch === "'") {
        quote = null;
      }
      continue;
    }

    if (quote === '"') {
      if (!isPs && ch === '\\' && next) {
        currentSegment += ch + next;
        i += 1;
        continue;
      }
      if (isPs && ch === '`' && next) {
        currentSegment += ch + next;
        i += 1;
        continue;
      }
      if (ch === '$' && next === '(') {
        const extracted = extractBalancedParen(cmd, i + 1);
        if (extracted) {
          substitutions.push(extracted.inner);
          currentSegment += cmd.slice(i, extracted.end + 1);
          i = extracted.end;
          continue;
        }
      }
      if (!isPs && ch === '`') {
        const endTick = findClosingBacktick(cmd, i);
        if (endTick > i) {
          substitutions.push(cmd.slice(i + 1, endTick));
          currentSegment += cmd.slice(i, endTick + 1);
          i = endTick;
          continue;
        }
      }
      currentSegment += ch;
      if (ch === '"') quote = null;
      continue;
    }

    // Unquoted state
    if (!isPs && ch === '\\' && next) {
      currentSegment += ch + next;
      i += 1;
      continue;
    }
    if (isPs && ch === '`' && next) {
      currentSegment += ch + next;
      i += 1;
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      currentSegment += ch;
      continue;
    }
    if (ch === '#' && (currentSegment.length === 0 || /\s$/.test(currentSegment))) {
      // Shell comment to end of line
      while (i < cmd.length && cmd[i] !== '\n') i += 1;
      pushPipeline();
      continue;
    }
    if (ch === '$' && next === '(') {
      const extracted = extractBalancedParen(cmd, i + 1);
      if (extracted) {
        substitutions.push(extracted.inner);
        currentSegment += cmd.slice(i, extracted.end + 1);
        i = extracted.end;
        continue;
      }
    }
    if (!isPs && ch === '`') {
      const endTick = findClosingBacktick(cmd, i);
      if (endTick > i) {
        substitutions.push(cmd.slice(i + 1, endTick));
        currentSegment += cmd.slice(i, endTick + 1);
        i = endTick;
        continue;
      }
    }
    if (ch === '(') {
      if (parenDepth === 0 && currentSegment.trim() === '') {
        const extracted = extractBalancedParen(cmd, i);
        if (extracted) {
          substitutions.push(extracted.inner);
          i = extracted.end;
          continue;
        }
      }
      parenDepth += 1;
      currentSegment += ch;
      continue;
    }
    if (ch === ')' && parenDepth > 0) {
      parenDepth -= 1;
      currentSegment += ch;
      continue;
    }

    if (parenDepth === 0) {
      if (ch === ';' || ch === '\n' || ch === '\r') {
        pushPipeline();
        continue;
      }
      if (ch === '&' && next === '&') {
        pushPipeline();
        i += 1;
        continue;
      }
      if (ch === '|' && next === '|') {
        pushPipeline();
        i += 1;
        continue;
      }
      if (ch === '|') {
        pushSegment();
        continue;
      }
      if (ch === '&') {
        // Distinguish redirections (2>&1, >&2, &>) and PowerShell call operator (& 'cmd')
        const prev = cmd[i - 1] ?? '';
        const prevTrim = currentSegment.trim();
        if (prev === '>' || next === '>' || prevTrim === '') {
          currentSegment += ch;
        } else {
          pushPipeline();
        }
        continue;
      }
    }

    currentSegment += ch;
  }

  pushPipeline();
  return { pipelines, substitutions, unclosedQuote: quote !== null };
}

function extractBalancedParen(str, openIdx) {
  let depth = 0;
  let q = null;
  for (let i = openIdx; i < str.length; i += 1) {
    const ch = str[i];
    const next = str[i + 1] ?? '';
    if (q === "'") {
      if (ch === "'") q = null;
      continue;
    }
    if (q === '"') {
      if (ch === '\\' && next) {
        i += 1;
        continue;
      }
      if (ch === '"') q = null;
      continue;
    }
    if (ch === '\\' && next) {
      i += 1;
      continue;
    }
    if (ch === "'" || ch === '"') {
      q = ch;
      continue;
    }
    if (ch === '(') depth += 1;
    else if (ch === ')') {
      depth -= 1;
      if (depth === 0) {
        return { inner: str.slice(openIdx + 1, i), end: i };
      }
    }
  }
  return null;
}

function findClosingBacktick(str, openIdx) {
  for (let i = openIdx + 1; i < str.length; i += 1) {
    if (str[i] === '\\' && i + 1 < str.length) {
      i += 1;
      continue;
    }
    if (str[i] === '`') return i;
  }
  return -1;
}

/**
 * Tokenizes a single command segment, handling quotes and escape obfuscation.
 * Returns array of { value, raw, quoted }.
 */
function tokenizeSegment(segment, shell = 'auto') {
  const isPs = shell === 'powershell';
  const tokens = [];
  let val = '';
  let raw = '';
  let inToken = false;
  let quoted = false;
  let quote = null;

  const flush = () => {
    if (inToken) {
      tokens.push({ value: val, raw, quoted });
      val = '';
      raw = '';
      inToken = false;
      quoted = false;
    }
  };

  for (let i = 0; i < segment.length; i += 1) {
    const ch = segment[i];
    const next = segment[i + 1] ?? '';

    if (quote === "'") {
      raw += ch;
      if (isPs && ch === "'" && next === "'") {
        val += "'";
        raw += next;
        i += 1;
      } else if (ch === "'") {
        quote = null;
      } else {
        val += ch;
      }
      continue;
    }

    if (quote === '"') {
      raw += ch;
      if (!isPs && ch === '\\' && next && (next === '"' || next === '\\' || next === '$' || next === '`')) {
        val += next;
        raw += next;
        i += 1;
      } else if (isPs && ch === '`' && next) {
        val += next;
        raw += next;
        i += 1;
      } else if (ch === '"') {
        quote = null;
      } else {
        val += ch;
      }
      continue;
    }

    if (/\s/.test(ch)) {
      flush();
      continue;
    }

    // Separate redirection operators cleanly when unquoted
    if ((ch === '>' || ch === '<') && !inToken) {
      let op = ch;
      if (next === ch) {
        op += next;
        i += 1;
      }
      tokens.push({ value: op, raw: op, quoted: false, isRedirect: true });
      continue;
    }

    inToken = true;
    if (ch === "'" || ch === '"') {
      quote = ch;
      quoted = true;
      raw += ch;
      continue;
    }
    if (!isPs && ch === '\\' && next) {
      // Preserve Windows drive path backslashes in auto mode when token looks like C:\... or .\...
      if (shell === 'auto' && (/^[A-Za-z]:/.test(val) || val === '.' || val === '..' || val.startsWith('$env:'))) {
        val += ch;
        raw += ch;
      } else {
        val += next;
        raw += ch + next;
        i += 1;
      }
      continue;
    }
    if (isPs && ch === '`' && next) {
      val += next;
      raw += ch + next;
      i += 1;
      continue;
    }

    val += ch;
    raw += ch;
  }

  flush();
  return tokens;
}

function stripLeadingWrappers(tokens) {
  let idx = 0;
  while (idx < tokens.length) {
    const t = tokens[idx].value;
    // POSIX env assignments: FOO=bar cmd ...
    if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(t) && !tokens[idx].quoted) {
      idx += 1;
      continue;
    }
    const base = commandBasename(t);
    if (t === '&' || t === '.' || base === 'command' || base === 'builtin' || base === 'nohup' || base === 'time' || base === 'exec') {
      idx += 1;
      continue;
    }
    if (base === 'sudo' || base === 'doas') {
      idx += 1;
      while (idx < tokens.length && tokens[idx].value.startsWith('-')) {
        const flag = tokens[idx].value;
        idx += 1;
        if (['-u', '-g', '-C', '-h', '-p', '-r', '-t', '-U'].includes(flag) && idx < tokens.length) {
          idx += 1;
        }
      }
      continue;
    }
    if (base === 'env') {
      idx += 1;
      while (idx < tokens.length && (tokens[idx].value.startsWith('-') || /^[A-Za-z_][A-Za-z0-9_]*=/.test(tokens[idx].value))) {
        const flag = tokens[idx].value;
        idx += 1;
        if (['-u', '-C', '-S'].includes(flag) && idx < tokens.length) idx += 1;
      }
      continue;
    }
    if (base === 'nice' || base === 'timeout') {
      idx += 1;
      while (idx < tokens.length && tokens[idx].value.startsWith('-')) {
        const flag = tokens[idx].value;
        idx += 1;
        if (['-n', '-k', '-s'].includes(flag) && idx < tokens.length) idx += 1;
      }
      if (base === 'timeout' && idx < tokens.length && /^\d+(?:\.\d+)?[smhd]?$/.test(tokens[idx].value)) {
        idx += 1;
      }
      continue;
    }
    break;
  }
  return tokens.slice(idx);
}

function commandBasename(tok) {
  const s = normalizeSlash(tok).toLowerCase();
  const base = s.includes('/') ? s.slice(s.lastIndexOf('/') + 1) : s;
  return base.replace(/\.exe$/, '');
}

// ---------------------------------------------------------------------------
// Target Classification: Catastrophic vs Safe Temp/Cache vs High-Risk
// ---------------------------------------------------------------------------

function isCatastrophicDeleteTarget(rawTarget) {
  const trimmed = String(rawTarget ?? '').trim();
  if (!trimmed) return false;

  const s = normalizeSlash(trimmed);
  const lower = s.toLowerCase();

  // Exact root, wildcards at root, home dir, dot/parent wipes
  if (
    s === '/' ||
    s === '//' ||
    /^\/+$/.test(s) ||
    /^\/\*+$/.test(s) ||
    /^\/\.\*$/.test(s) ||
    s === '.' ||
    s === './' ||
    s === '..' ||
    s === '../' ||
    s === '../..' ||
    s === '*' ||
    s === './*' ||
    s === '../*' ||
    s === '~' ||
    s === '~/' ||
    s === '~/*' ||
    /^\$\{?HOME\}?\/?\*?$/i.test(s) ||
    /^\$env:(?:USERPROFILE|HOME|HOMEDRIVE|SYSTEMROOT|WINDIR)\/?\*?$/i.test(s) ||
    /^%(?:USERPROFILE|SYSTEMROOT|WINDIR)%\/?\*?$/i.test(s)
  ) {
    return true;
  }

  // Windows drive root: C:\, C:/, C:\*, C:, \
  if (/^[a-z]:\/?(\*)?$/.test(lower) || s === '\\') {
    return true;
  }

  // Normalize lexical path to defeat /tmp/../../ or /tmp/../etc or C:\Temp\..\Windows
  const withoutTrailingGlob = s.replace(/\/\*+$/, '');
  const norm = normalizeLexicalPath(withoutTrailingGlob);
  const normLower = norm.toLowerCase();

  if (normLower === '/' || normLower === '//' || normLower === '.' || normLower === '..') {
    return true;
  }
  if (POSIX_CRITICAL_ROOTS.has(normLower)) {
    return true;
  }
  // Windows drive roots or critical dirs after normalization
  const winDriveMatch = normLower.match(/^[a-z]:\/(.*)$/);
  if (winDriveMatch) {
    const afterDrive = winDriveMatch[1].replace(/\/+$/, '');
    if (!afterDrive || WINDOWS_CRITICAL_DIRS.has(afterDrive)) {
      return true;
    }
  }

  return false;
}

function isSafeTempOrCacheTarget(rawTarget) {
  const trimmed = String(rawTarget ?? '').trim();
  if (!trimmed) return false;
  if (isCatastrophicDeleteTarget(trimmed)) return false;

  const s = normalizeSlash(trimmed);
  // Reject any path traversal or wildcard or command/var expansion inside the suffix
  if (s.split('/').includes('..')) return false;
  if (/[*?[\]`]/.test(s)) return false;

  // 1. Explicit child inside a recognized temp root
  const tempPrefixes = [
    /^\/tmp\/(.+)$/,
    /^\/var\/tmp\/(.+)$/,
    /^\$TMPDIR\/(.+)$/,
    /^\$\{TMPDIR\}\/(.+)$/,
    /^\$env:TEMP\/(.+)$/i,
    /^\$env:TMP\/(.+)$/i,
    /^\$\{env:TEMP\}\/(.+)$/i,
    /^\$\{env:TMP\}\/(.+)$/i,
    /^%TEMP%\/(.+)$/i,
    /^%TMP%\/(.+)$/i,
    /^[A-Za-z]:\/Windows\/Temp\/(.+)$/i,
    /^[A-Za-z]:\/Temp\/(.+)$/i,
  ];
  for (const re of tempPrefixes) {
    const m = s.match(re);
    if (m) {
      const sub = m[1].replace(/\/+$/, '');
      if (sub && SAFE_SUBPATH_RE.test(sub) && !sub.split('/').includes('..')) {
        return true;
      }
      return false;
    }
  }

  // 2. Relative disposable build-cache target (e.g. dist, ./node_modules, apps/web/.next)
  if (!isAbsoluteAny(s) && !s.startsWith('~') && !s.includes('$') && !s.includes('%')) {
    const cleanRel = s.replace(/^(?:\.\/)+/, '').replace(/\/+$/, '');
    if (cleanRel && SAFE_SUBPATH_RE.test(cleanRel)) {
      const parts = cleanRel.split('/');
      if (SAFE_BUILD_CACHE_ROOTS.has(parts[0]) || SAFE_BUILD_CACHE_ROOTS.has(parts[parts.length - 1])) {
        return true;
      }
    }
  }

  return false;
}

// ---------------------------------------------------------------------------
// Core Rule Evaluators
// ---------------------------------------------------------------------------

function checkForkBomb(cmd) {
  if (/:\(\)\s*\{\s*:\s*\|\s*:\s*&\s*\}\s*;\s*:/.test(cmd)) {
    return makeDecision('deny', 'DENY_FORK_BOMB', 'Hard-blocked: shell fork bomb detected.', { rule: 'fork-bomb' });
  }
  return null;
}

function checkRawDeviceRedirect(segment) {
  if (/(?:^|\s)\d*>>?\s*\/dev\/(?:sd[a-z]\d*|hd[a-z]\d*|vd[a-z]\d*|nvme\d+n\d+(?:p\d+)?|disk\d+(?:s\d+)?|mmcblk\d+(?:p\d+)?|xvd[a-z]\d*)(?:\s|$)/i.test(segment)) {
    return makeDecision('deny', 'DENY_RAW_DEVICE_WRITE', 'Hard-blocked: direct write to raw block device.', { rule: 'raw-device-write' });
  }
  return null;
}

function evaluateSqlText(text) {
  if (/\bDROP\s+(?:DATABASE|SCHEMA|TABLE)\b/i.test(text)) {
    return makeDecision('ask', 'ASK_SQL_DROP', 'High-risk database operation: DROP DATABASE/SCHEMA/TABLE requires confirmation.', { rule: 'sql-drop' });
  }
  if (/\bTRUNCATE\s+(?:TABLE\s+)?[A-Za-z0-9_."`[\]-]+/i.test(text)) {
    return makeDecision('ask', 'ASK_SQL_TRUNCATE', 'High-risk database operation: TRUNCATE requires confirmation.', { rule: 'sql-truncate' });
  }
  if (/\bDELETE\s+FROM\s+[A-Za-z0-9_."`[\]-]+(?:\s*;|\s*$)/i.test(text)) {
    return makeDecision('ask', 'ASK_SQL_DELETE_NO_WHERE', 'High-risk database operation: DELETE FROM without WHERE clause requires confirmation.', { rule: 'sql-delete-unfiltered' });
  }
  if (/\b(?:FLUSHALL|FLUSHDB)\b/i.test(text)) {
    return makeDecision('ask', 'ASK_REDIS_FLUSH', 'High-risk Redis operation: FLUSHALL/FLUSHDB requires confirmation.', { rule: 'redis-flush' });
  }
  return null;
}

function decodePsEncodedCommand(b64) {
  try {
    const clean = b64.trim();
    if (!/^[A-Za-z0-9+/=]+$/.test(clean) || clean.length % 4 !== 0) return null;
    const buf = Buffer.from(clean, 'base64');
    if (buf.length < 2 || buf.length % 2 !== 0) return null;
    const decoded = buf.toString('utf16le');
    if (!decoded.trim() || /\u0000/.test(decoded)) return null;
    return decoded;
  } catch {
    return null;
  }
}

function evaluateRmCommand(args, shell) {
  let recursive = false;
  let force = false;
  let noPreserveRoot = false;
  let endOfFlags = false;
  const targets = [];

  for (const tok of args) {
    const v = tok.value;
    if (!endOfFlags && v === '--') {
      endOfFlags = true;
      continue;
    }
    if (!endOfFlags && v.startsWith('--')) {
      if (v === '--recursive') recursive = true;
      else if (v === '--force') force = true;
      else if (v === '--no-preserve-root') noPreserveRoot = true;
      continue;
    }
    if (!endOfFlags && v.startsWith('-') && v.length > 1) {
      // Check both POSIX short flags (-rf, -Rf) and PowerShell flags (-Recurse, -Force)
      const lower = v.toLowerCase();
      if (lower === '-recurse') {
        recursive = true;
        continue;
      }
      if (lower === '-force') {
        force = true;
        continue;
      }
      if (/^-[a-zA-Z]+$/.test(v)) {
        if (v.includes('r') || v.includes('R')) recursive = true;
        if (v.includes('f')) force = true;
        continue;
      }
    }
    targets.push(v);
  }

  if (noPreserveRoot) {
    return makeDecision('deny', 'DENY_RM_NO_PRESERVE_ROOT', 'Hard-blocked: rm --no-preserve-root is catastrophic.', { rule: 'rm-no-preserve-root', shell });
  }

  if (recursive) {
    for (const target of targets) {
      if (isCatastrophicDeleteTarget(target)) {
        return makeDecision('deny', 'DENY_RM_CATASTROPHIC', `Hard-blocked: recursive delete targeting catastrophic path "${target}".`, { rule: 'rm-catastrophic-target', shell });
      }
    }
    if (targets.length === 0) {
      return makeDecision('ask', 'ASK_RM_RECURSIVE', 'High-risk recursive delete with unresolved target requires confirmation.', { rule: 'rm-recursive', shell });
    }
    if (targets.every((t) => isSafeTempOrCacheTarget(t))) {
      return makeDecision('allow', 'ALLOW_SAFE_TEMP_OR_CACHE', 'Allowed: recursive cleanup limited to safe temp subdirectory or build cache.', { rule: 'safe-temp-exception', shell });
    }
    return makeDecision(
      'ask',
      force ? 'ASK_RM_RF' : 'ASK_RM_RECURSIVE',
      `High-risk recursive delete targeting [${targets.join(', ')}] requires confirmation.`,
      { rule: 'rm-recursive', shell },
    );
  }

  // Non-recursive rm targeting root/system wildcard
  for (const target of targets) {
    if (target === '/*' || target === '/.*' || target === '~/*') {
      return makeDecision('deny', 'DENY_RM_CATASTROPHIC', `Hard-blocked: wildcard delete targeting "${target}".`, { rule: 'rm-catastrophic-target', shell });
    }
  }
  return null;
}

function evaluateRemoveItemCommand(args, shell) {
  let recursive = false;
  let force = false;
  const targets = [];

  for (let i = 0; i < args.length; i += 1) {
    const v = args[i].value;
    const lower = v.toLowerCase();
    if (lower === '-recurse' || lower === '-r') {
      recursive = true;
      continue;
    }
    if (lower === '-force' || lower === '-fo') {
      force = true;
      continue;
    }
    if (lower === '-path' || lower === '-literalpath') {
      if (i + 1 < args.length) {
        targets.push(args[i + 1].value);
        i += 1;
      }
      continue;
    }
    if (lower.startsWith('-')) {
      // Skip value-bearing flags like -Include, -Exclude, -Filter
      if (['-include', '-exclude', '-filter', '-erroraction', '-ea'].includes(lower) && i + 1 < args.length) {
        i += 1;
      }
      continue;
    }
    targets.push(v);
  }

  // Split comma-separated PowerShell path lists
  const expandedTargets = targets.flatMap((t) => t.split(',').map((x) => x.trim()).filter(Boolean));

  if (recursive) {
    for (const target of expandedTargets) {
      if (isCatastrophicDeleteTarget(target)) {
        return makeDecision('deny', 'DENY_PS_REMOVE_ITEM_CATASTROPHIC', `Hard-blocked: Remove-Item -Recurse targeting catastrophic path "${target}".`, { rule: 'ps-remove-item-catastrophic', shell });
      }
    }
    if (expandedTargets.length > 0 && expandedTargets.every((t) => isSafeTempOrCacheTarget(t))) {
      return makeDecision('allow', 'ALLOW_SAFE_TEMP_OR_CACHE', 'Allowed: PowerShell cleanup limited to safe temp subdirectory or build cache.', { rule: 'safe-temp-exception', shell });
    }
    return makeDecision(
      'ask',
      force ? 'ASK_PS_REMOVE_ITEM_RF' : 'ASK_PS_REMOVE_ITEM_RECURSIVE',
      `High-risk PowerShell Remove-Item -Recurse targeting [${expandedTargets.join(', ') || '<unspecified>'}] requires confirmation.`,
      { rule: 'ps-remove-item-recursive', shell },
    );
  }

  if (force && expandedTargets.some((t) => isCatastrophicDeleteTarget(t))) {
    return makeDecision('deny', 'DENY_PS_REMOVE_ITEM_CATASTROPHIC', 'Hard-blocked: Remove-Item -Force targeting catastrophic path.', { rule: 'ps-remove-item-catastrophic', shell });
  }
  if (force) {
    return makeDecision('ask', 'ASK_PS_REMOVE_ITEM_FORCE', `High-risk PowerShell Remove-Item -Force targeting [${expandedTargets.join(', ') || '<unspecified>'}] requires confirmation.`, { rule: 'ps-remove-item-force', shell });
  }
  return null;
}

function evaluateGitCommand(args, shell) {
  // Skip global git flags before subcommand: git -C dir -c k=v <subcmd>
  let idx = 0;
  while (idx < args.length && args[idx].value.startsWith('-')) {
    const flag = args[idx].value;
    idx += 1;
    if (['-C', '-c', '--git-dir', '--work-tree', '--namespace'].includes(flag) && idx < args.length) {
      idx += 1;
    }
  }
  if (idx >= args.length) return null;
  const sub = args[idx].value.toLowerCase();
  const rest = args.slice(idx + 1).map((t) => t.value);

  if (sub === 'push') {
    const isDryRun = rest.includes('--dry-run') || rest.includes('-n');
    if (isDryRun) return null;
    const hasForce = rest.some(
      (a) =>
        a === '-f' ||
        a === '--force' ||
        a.startsWith('--force-with-lease') ||
        a.startsWith('--force-if-includes') ||
        (/^-[a-zA-Z]+$/.test(a) && a.includes('f')) ||
        (a.startsWith('+') && a.length > 1 && !a.startsWith('+-')),
    );
    if (hasForce) {
      return makeDecision('ask', 'ASK_GIT_FORCE_PUSH', 'High-risk Git command: force push rewrites remote history and requires confirmation.', { rule: 'git-force-push', shell });
    }
    if (rest.includes('--delete') || rest.includes('-d') || rest.some((a) => /^:[^/]/.test(a))) {
      return makeDecision('ask', 'ASK_GIT_DELETE_REMOTE', 'High-risk Git command: deleting a remote branch/tag requires confirmation.', { rule: 'git-push-delete', shell });
    }
    return null;
  }

  if (sub === 'reset') {
    if (rest.includes('--hard')) {
      return makeDecision('ask', 'ASK_GIT_RESET_HARD', 'High-risk Git command: git reset --hard discards uncommitted work and requires confirmation.', { rule: 'git-reset-hard', shell });
    }
    return null;
  }

  if (sub === 'clean') {
    const isDryRun = rest.some((a) => a === '--dry-run' || (/^-[a-zA-Z]+$/.test(a) && a.includes('n')));
    if (isDryRun) return null;
    const hasForce = rest.some((a) => a === '--force' || (/^-[a-zA-Z]+$/.test(a) && a.includes('f')));
    if (hasForce) {
      return makeDecision('ask', 'ASK_GIT_CLEAN', 'High-risk Git command: git clean -f permanently deletes untracked files and requires confirmation.', { rule: 'git-clean', shell });
    }
    return null;
  }

  if (sub === 'checkout') {
    const ddIdx = rest.indexOf('--');
    const targets = ddIdx >= 0 ? rest.slice(ddIdx + 1) : [];
    if (targets.includes('.') || rest.includes('.')) {
      return makeDecision('ask', 'ASK_GIT_DISCARD', 'High-risk Git command: git checkout . discards local working-tree changes and requires confirmation.', { rule: 'git-discard', shell });
    }
    return null;
  }

  if (sub === 'restore') {
    const nonFlag = rest.filter((a) => !a.startsWith('-'));
    if (nonFlag.includes('.') && !rest.includes('--staged')) {
      return makeDecision('ask', 'ASK_GIT_DISCARD', 'High-risk Git command: git restore . discards local working-tree changes and requires confirmation.', { rule: 'git-discard', shell });
    }
    return null;
  }

  if (sub === 'branch') {
    if (rest.includes('-D')) {
      return makeDecision('ask', 'ASK_GIT_BRANCH_FORCE_DELETE', 'High-risk Git command: git branch -D force-deletes a branch and requires confirmation.', { rule: 'git-branch-force-delete', shell });
    }
    return null;
  }

  if (sub === 'stash' && (rest[0] === 'drop' || rest[0] === 'clear')) {
    return makeDecision('ask', 'ASK_GIT_STASH_DESTRUCTIVE', `High-risk Git command: git stash ${rest[0]} permanently removes stashed changes.`, { rule: 'git-stash-destructive', shell });
  }

  if (sub === 'filter-branch' || sub === 'filter-repo') {
    return makeDecision('ask', 'ASK_GIT_REWRITE_HISTORY', `High-risk Git command: git ${sub} rewrites repository history.`, { rule: 'git-history-rewrite', shell });
  }

  return null;
}

function evaluateSegment(segment, shell, depth) {
  const rawDev = checkRawDeviceRedirect(segment);
  if (rawDev) return rawDev;

  const rawTokens = tokenizeSegment(segment, shell);
  const tokens = stripLeadingWrappers(rawTokens);
  if (tokens.length === 0) return null;

  const cmdRaw = tokens[0].value;
  const cmd = commandBasename(cmdRaw);
  const args = tokens.slice(1);
  const argVals = args.map((t) => t.value);
  const argLower = argVals.map((v) => v.toLowerCase());

  // 1. Nested shells & eval / Invoke-Expression
  if (['bash', 'sh', 'zsh', 'dash', 'ksh', 'ash'].includes(cmd)) {
    for (let i = 0; i < args.length; i += 1) {
      const a = args[i].value;
      if (a === '-c' || (/^-[a-zA-Z]+$/.test(a) && a.includes('c'))) {
        if (i + 1 < args.length) {
          return evaluateCommandInternal(args[i + 1].value, 'bash', depth + 1);
        }
        return makeDecision('ask', 'ASK_NESTED_SHELL_UNRESOLVED', `Nested shell "${cmd} ${a}" has no inspectable command payload.`, { rule: 'nested-shell', shell });
      }
    }
  }

  if (['pwsh', 'powershell'].includes(cmd)) {
    for (let i = 0; i < args.length; i += 1) {
      const a = args[i].value.toLowerCase();
      if (['-c', '-command', '-cmd'].includes(a)) {
        if (i + 1 < args.length) {
          const inner = args.slice(i + 1).map((t) => t.value).join(' ');
          return evaluateCommandInternal(inner, 'powershell', depth + 1);
        }
        return makeDecision('ask', 'ASK_PS_UNRESOLVED', 'PowerShell -Command has no inspectable payload.', { rule: 'nested-powershell', shell: 'powershell' });
      }
      if (['-enc', '-encodedcommand', '-ec', '-e'].includes(a)) {
        if (i + 1 < args.length) {
          const decoded = decodePsEncodedCommand(args[i + 1].value);
          if (decoded) {
            return evaluateCommandInternal(decoded, 'powershell', depth + 1);
          }
        }
        return makeDecision('ask', 'ASK_PS_ENCODED_COMMAND', 'Fail-closed: PowerShell -EncodedCommand could not be decoded for inspection.', { rule: 'ps-encoded-command', shell: 'powershell' });
      }
    }
  }

  if (cmd === 'cmd') {
    for (let i = 0; i < args.length; i += 1) {
      const a = args[i].value.toLowerCase();
      if (a === '/c' || a === '/k') {
        if (i + 1 < args.length) {
          return evaluateCommandInternal(args.slice(i + 1).map((t) => t.value).join(' '), 'auto', depth + 1);
        }
      }
    }
  }

  if (cmd === 'eval' || cmd === 'invoke-expression' || cmd === 'iex') {
    if (args.length > 0 && args.every((t) => !t.value.includes('$') || t.raw.startsWith("'"))) {
      return evaluateCommandInternal(argVals.join(' '), shell, depth + 1);
    }
    return makeDecision('ask', 'ASK_DYNAMIC_EVAL', `High-risk dynamic evaluation (${cmdRaw}) requires confirmation.`, { rule: 'dynamic-eval', shell });
  }

  // 2. Destructive filesystem commands (POSIX + PowerShell + Windows cmd)
  if (cmd === 'rm') {
    const isPsCall = shell === 'powershell' || argLower.some((a) => a === '-recurse' || a === '-force' || a === '-path' || a === '-literalpath');
    return isPsCall ? evaluateRemoveItemCommand(args, 'powershell') : evaluateRmCommand(args, shell);
  }

  if (['remove-item', 'ri', 'erase'].includes(cmd)) {
    return evaluateRemoveItemCommand(args, 'powershell');
  }

  if (['del', 'rd', 'rmdir'].includes(cmd)) {
    const isPsFlags = argLower.some((a) => a === '-recurse' || a === '-force' || a === '-path' || a === '-literalpath');
    if (isPsFlags || shell === 'powershell') {
      return evaluateRemoveItemCommand(args, 'powershell');
    }
    const isWinRecursive = argLower.includes('/s');
    const targets = argVals.filter((a) => !a.startsWith('/') && !a.startsWith('-'));
    if (isWinRecursive) {
      for (const t of targets) {
        if (isCatastrophicDeleteTarget(t)) {
          return makeDecision('deny', 'DENY_WIN_DELETE_CATASTROPHIC', `Hard-blocked: recursive Windows delete targeting "${t}".`, { rule: 'win-delete-catastrophic', shell });
        }
      }
      if (targets.length > 0 && targets.every((t) => isSafeTempOrCacheTarget(t))) {
        return makeDecision('allow', 'ALLOW_SAFE_TEMP_OR_CACHE', 'Allowed: Windows cleanup limited to safe temp subdirectory or build cache.', { rule: 'safe-temp-exception', shell });
      }
      return makeDecision('ask', 'ASK_WIN_DELETE_RECURSIVE', `High-risk recursive delete (${cmd} /s) requires confirmation.`, { rule: 'win-delete-recursive', shell });
    }
  }

  if (cmd === 'clear-content' || cmd === 'clc') {
    const targets = argVals.filter((a) => !a.startsWith('-'));
    if (targets.some((t) => isCatastrophicDeleteTarget(t))) {
      return makeDecision('deny', 'DENY_PS_CLEAR_CONTENT_CATASTROPHIC', 'Hard-blocked: Clear-Content targeting system or root path.', { rule: 'ps-clear-content-catastrophic', shell: 'powershell' });
    }
    if (targets.length > 0 && targets.every((t) => isSafeTempOrCacheTarget(t))) {
      return makeDecision('allow', 'ALLOW_SAFE_TEMP_OR_CACHE', 'Allowed: Clear-Content limited to safe temp path.', { rule: 'safe-temp-exception', shell: 'powershell' });
    }
    return makeDecision('ask', 'ASK_PS_CLEAR_CONTENT', `High-risk PowerShell Clear-Content truncates file contents (${targets.join(', ') || '<unspecified>'}) and requires confirmation.`, { rule: 'ps-clear-content', shell: 'powershell' });
  }

  // 3. Disk / Partition / Filesystem formatting (Hard Deny)
  if (
    cmd === 'format-volume' ||
    cmd === 'clear-disk' ||
    cmd === 'initialize-disk' ||
    cmd === 'remove-partition' ||
    cmd === 'diskpart' ||
    cmd === 'mkfs' ||
    cmd.startsWith('mkfs.') ||
    cmd === 'mke2fs' ||
    cmd === 'wipefs' ||
    cmd === 'blkdiscard' ||
    cmd === 'fdisk' ||
    cmd === 'parted' ||
    cmd === 'gdisk' ||
    cmd === 'sgdisk'
  ) {
    return makeDecision('deny', 'DENY_DISK_DESTRUCTION', `Hard-blocked: disk or partition destruction command "${cmdRaw}".`, { rule: 'disk-destruction', shell });
  }

  if (cmd === 'format' && argVals.some((a) => /^[A-Za-z]:$/.test(a))) {
    return makeDecision('deny', 'DENY_DISK_FORMAT', 'Hard-blocked: formatting a drive volume.', { rule: 'disk-destruction', shell });
  }

  if (cmd === 'dd') {
    const ofArg = argVals.find((a) => a.toLowerCase().startsWith('of='));
    if (ofArg && /^of=\/dev\/(?:sd|hd|vd|nvme|disk|mmcblk|xvd)/i.test(ofArg)) {
      return makeDecision('deny', 'DENY_DD_RAW_DEVICE', `Hard-blocked: dd writing directly to raw block device (${ofArg}).`, { rule: 'dd-raw-device', shell });
    }
  }

  if (cmd === 'shred') {
    if (argVals.some((a) => /^\/dev\//.test(a) || isCatastrophicDeleteTarget(a))) {
      return makeDecision('deny', 'DENY_SHRED_CATASTROPHIC', 'Hard-blocked: shred targeting raw device or critical path.', { rule: 'shred-catastrophic', shell });
    }
    return makeDecision('ask', 'ASK_SHRED', 'High-risk command: shred irrecoverably overwrites files.', { rule: 'shred', shell });
  }

  // 4. Permission / ownership bombs
  if (cmd === 'chmod' || cmd === 'chown') {
    const isRecursive = argVals.some((a) => a === '-R' || a === '--recursive' || (/^-[a-zA-Z]+$/.test(a) && a.includes('R')));
    const pathArgs = argVals.filter((a) => !a.startsWith('-')).slice(1);
    if (isRecursive && pathArgs.some((p) => isCatastrophicDeleteTarget(p))) {
      return makeDecision('deny', 'DENY_PERM_CATASTROPHIC', `Hard-blocked: recursive ${cmd} targeting root or critical system directory.`, { rule: 'perm-catastrophic', shell });
    }
    if (cmd === 'chmod' && isRecursive && argVals.some((a) => a === '777' || a === '0777' || a === 'a+rwx')) {
      return makeDecision('ask', 'ASK_CHMOD_777', 'High-risk command: recursive chmod 777 weakens permissions broadly.', { rule: 'chmod-777', shell });
    }
  }

  // 5. find -delete / find -exec rm
  if (cmd === 'find') {
    const firstTarget = argVals.find((a) => !a.startsWith('-')) ?? '';
    const hasDelete = argVals.includes('-delete');
    const execIdx = argVals.findIndex((a) => a === '-exec' || a === '-execdir');
    const execCmd = execIdx >= 0 && execIdx + 1 < argVals.length ? commandBasename(argVals[execIdx + 1]) : '';
    if (hasDelete || execCmd === 'rm') {
      if (isCatastrophicDeleteTarget(firstTarget)) {
        return makeDecision('deny', 'DENY_FIND_DELETE_CATASTROPHIC', `Hard-blocked: find delete targeting catastrophic path "${firstTarget}".`, { rule: 'find-delete-catastrophic', shell });
      }
      return makeDecision('ask', 'ASK_FIND_DELETE', 'High-risk command: find with -delete or -exec rm requires confirmation.', { rule: 'find-delete', shell });
    }
  }

  // 6. xargs rm
  if (cmd === 'xargs') {
    const subIdx = args.findIndex((t) => !t.value.startsWith('-'));
    if (subIdx >= 0) {
      const subCmd = commandBasename(args[subIdx].value);
      if (subCmd === 'rm' || subCmd === 'remove-item' || subCmd === 'del') {
        return makeDecision('ask', 'ASK_XARGS_DELETE', `High-risk command: xargs invoking ${subCmd} requires confirmation.`, { rule: 'xargs-delete', shell });
      }
    }
  }

  // 7. Destructive Git operations
  if (cmd === 'git') {
    return evaluateGitCommand(args, shell);
  }

  // 8. Database clients (inspect arguments for DROP / TRUNCATE / unfiltered DELETE / FLUSH)
  if (['psql', 'mysql', 'mariadb', 'sqlite3', 'sqlcmd', 'mongosh', 'mongo', 'redis-cli', 'clickhouse-client', 'cockroach'].includes(cmd)) {
    const sqlDecision = evaluateSqlText(argVals.join(' '));
    if (sqlDecision) return { ...sqlDecision, shell };
  }

  // 9. Kubernetes / Terraform / Docker / Cloud destructive operations
  if (cmd === 'kubectl' || cmd === 'oc') {
    if (argLower.includes('delete')) {
      return makeDecision('ask', 'ASK_KUBECTL_DELETE', 'High-risk infrastructure command: kubectl delete requires confirmation.', { rule: 'kubectl-delete', shell });
    }
    if (argLower[0] === 'exec') {
      const dd = argVals.indexOf('--');
      if (dd >= 0 && dd + 1 < argVals.length) {
        return evaluateCommandInternal(argVals.slice(dd + 1).join(' '), 'auto', depth + 1);
      }
    }
  }
  if (cmd === 'helm' && (argLower[0] === 'uninstall' || argLower[0] === 'delete')) {
    return makeDecision('ask', 'ASK_HELM_UNINSTALL', 'High-risk infrastructure command: helm uninstall requires confirmation.', { rule: 'helm-uninstall', shell });
  }
  if ((cmd === 'terraform' || cmd === 'tofu' || cmd === 'pulumi') && argLower.includes('destroy')) {
    return makeDecision('ask', 'ASK_IAC_DESTROY', `High-risk infrastructure command: ${cmd} destroy requires confirmation.`, { rule: 'iac-destroy', shell });
  }
  if (cmd === 'docker') {
    const joined = argLower.join(' ');
    if (/\b(?:system|volume)\s+prune\b/.test(joined) || /\bcompose\s+down\b.*\s(?:-v|--volumes)\b/.test(joined)) {
      return makeDecision('ask', 'ASK_DOCKER_PRUNE', 'High-risk container command: docker prune / volume deletion requires confirmation.', { rule: 'docker-prune', shell });
    }
    if (argLower[0] === 'exec') {
      let i = 1;
      while (i < args.length && args[i].value.startsWith('-')) {
        const flag = args[i].value;
        i += 1;
        if (['-u', '--user', '-w', '--workdir', '-e', '--env', '--env-file'].includes(flag) && i < args.length) i += 1;
      }
      // Skip container name, then inspect inner command
      if (i + 1 < args.length) {
        const inner = args.slice(i + 1).map((t) => t.raw).join(' ');
        return evaluateCommandInternal(inner, 'auto', depth + 1);
      }
    }
  }
  if (
    (cmd === 'aws' && (/\bs3\s+(?:rm|rb)\b/.test(argLower.join(' ')) || /\b(?:terminate|delete)-/.test(argLower.join(' ')))) ||
    ((cmd === 'gcloud' || cmd === 'az') && argLower.includes('delete'))
  ) {
    return makeDecision('ask', 'ASK_CLOUD_DELETE', `High-risk cloud CLI deletion (${cmd}) requires confirmation.`, { rule: 'cloud-delete', shell });
  }

  return null;
}

function evaluatePipeline(pipeline, shell, depth) {
  let worst = null;

  // Check dangerous pipe patterns: curl/wget/irm -> sh/bash/pwsh/iex
  if (pipeline.length >= 2) {
    const firstCmd = commandBasename(stripLeadingWrappers(tokenizeSegment(pipeline[0], shell))[0]?.value ?? '');
    const lastCmd = commandBasename(stripLeadingWrappers(tokenizeSegment(pipeline[pipeline.length - 1], shell))[0]?.value ?? '');
    if (
      ['curl', 'wget', 'fetch', 'irm', 'invoke-restmethod', 'iwr', 'invoke-webrequest'].includes(firstCmd) &&
      ['sh', 'bash', 'zsh', 'dash', 'pwsh', 'powershell', 'iex', 'invoke-expression'].includes(lastCmd)
    ) {
      worst = stricter(
        worst,
        makeDecision('ask', 'ASK_REMOTE_PIPE_EXEC', `High-risk remote script execution: piping ${firstCmd} into ${lastCmd} requires confirmation.`, { rule: 'remote-pipe-exec', shell }),
      );
    }

    // Check piped SQL into DB client (e.g. echo "DROP TABLE users" | psql)
    if (['psql', 'mysql', 'mariadb', 'sqlite3', 'sqlcmd', 'redis-cli', 'mongosh'].includes(lastCmd)) {
      const upstream = pipeline.slice(0, -1).join(' | ');
      const sqlDecision = evaluateSqlText(upstream);
      if (sqlDecision) worst = stricter(worst, { ...sqlDecision, shell });
    }
  }

  for (const seg of pipeline) {
    const d = evaluateSegment(seg, shell, depth);
    worst = stricter(worst, d);
  }
  return worst;
}

function evaluateCommandInternal(command, shell = 'auto', depth = 0) {
  if (typeof command !== 'string' || !command.trim()) {
    return makeDecision('ask', 'FAIL_CLOSED_EMPTY_COMMAND', 'Fail-closed: command is empty or not a string.', { shell });
  }
  if (depth > MAX_NESTING_DEPTH) {
    return makeDecision('ask', 'FAIL_CLOSED_MAX_DEPTH', 'Fail-closed: nested command depth exceeded safe analysis limit.', { shell });
  }

  const bomb = checkForkBomb(command);
  if (bomb) return bomb;

  const { pipelines, substitutions, unclosedQuote } = parseShellStructure(command, shell);
  let worst = null;

  for (const pipeline of pipelines) {
    worst = stricter(worst, evaluatePipeline(pipeline, shell, depth));
  }
  for (const sub of substitutions) {
    worst = stricter(worst, evaluateCommandInternal(sub, shell, depth + 1));
  }

  if (worst && worst.decision === 'deny') return worst;
  if (unclosedQuote) {
    return stricter(
      worst,
      makeDecision('ask', 'FAIL_CLOSED_UNCLOSED_QUOTE', 'Fail-closed: command contains an unclosed quote and cannot be safely parsed.', { shell }),
    );
  }

  return worst || makeDecision('allow', 'ALLOW_SAFE', 'Command passed guardrail inspection.', { shell });
}

export function evaluateCommand(command, { shell = 'auto' } = {}) {
  return evaluateCommandInternal(command, shell, 0);
}

/**
 * Extracts obvious file write targets from a shell command (redirections, tee,
 * Set-Content/Out-File/Add-Content, touch, cp/mv last arg) so active directory
 * freeze can also guard common shell writes.
 */
function extractShellWriteTargets(command, shell = 'auto') {
  const targets = [];
  const { pipelines } = parseShellStructure(command, shell);
  for (const pipeline of pipelines) {
    for (const seg of pipeline) {
      const tokens = tokenizeSegment(seg, shell);
      for (let i = 0; i < tokens.length; i += 1) {
        const t = tokens[i];
        if (t.isRedirect && (t.value === '>' || t.value === '>>') && i + 1 < tokens.length) {
          const dest = tokens[i + 1].value;
          if (dest !== '/dev/null' && !/^&\d+$/.test(dest)) targets.push(dest);
        }
      }
      const stripped = stripLeadingWrappers(tokens);
      if (stripped.length === 0) continue;
      const cmd = commandBasename(stripped[0].value);
      const args = stripped.slice(1);
      if (cmd === 'tee' || cmd === 'touch') {
        for (const a of args) {
          if (!a.value.startsWith('-')) targets.push(a.value);
        }
      } else if (cmd === 'set-content' || cmd === 'out-file' || cmd === 'add-content' || cmd === 'sc' || cmd === 'ac') {
        for (let i = 0; i < args.length; i += 1) {
          const low = args[i].value.toLowerCase();
          if (['-path', '-filepath', '-literalpath'].includes(low) && i + 1 < args.length) {
            targets.push(args[i + 1].value);
            i += 1;
          }
        }
      }
    }
  }
  return targets;
}

// ---------------------------------------------------------------------------
// PreToolUse Hook Payload Parser & Evaluator (Real JSON + Fail-Closed)
// ---------------------------------------------------------------------------

export function parseHookInput(rawStdin) {
  if (typeof rawStdin !== 'string' || !rawStdin.trim()) {
    return {
      ok: false,
      decision: makeDecision('ask', 'FAIL_CLOSED_EMPTY_STDIN', 'Fail-closed: PreToolUse hook received empty stdin.'),
    };
  }
  let payload;
  try {
    payload = JSON.parse(rawStdin);
  } catch (err) {
    return {
      ok: false,
      decision: makeDecision('ask', 'FAIL_CLOSED_INVALID_JSON', `Fail-closed: invalid PreToolUse JSON (${err.message}).`),
    };
  }
  if (!isPlainObject(payload)) {
    return {
      ok: false,
      decision: makeDecision('ask', 'FAIL_CLOSED_INVALID_PAYLOAD', 'Fail-closed: PreToolUse JSON root must be an object.'),
    };
  }
  const toolName = payload.tool_name ?? payload.toolName;
  if (typeof toolName !== 'string' || !toolName.trim()) {
    return {
      ok: false,
      decision: makeDecision('ask', 'FAIL_CLOSED_MISSING_TOOL_NAME', 'Fail-closed: missing or invalid tool_name in hook payload.'),
    };
  }
  const toolInput = payload.tool_input ?? payload.toolInput;
  if (!isPlainObject(toolInput)) {
    return {
      ok: false,
      decision: makeDecision('ask', 'FAIL_CLOSED_MISSING_TOOL_INPUT', 'Fail-closed: missing or invalid tool_input object in hook payload.'),
    };
  }
  return { ok: true, toolName: toolName.trim(), toolInput, payload };
}

export function evaluateHookPayload(rawStdin, { rootDir = process.cwd(), lockFile = null } = {}) {
  const parsed = parseHookInput(rawStdin);
  if (!parsed.ok) return parsed.decision;

  const toolLower = parsed.toolName.toLowerCase();

  if (SHELL_TOOL_NAMES.has(toolLower)) {
    const cmd = parsed.toolInput.command ?? parsed.toolInput.CommandLine ?? parsed.toolInput.cmd;
    if (typeof cmd !== 'string' || !cmd.trim()) {
      return makeDecision('ask', 'FAIL_CLOSED_MISSING_COMMAND', `Fail-closed: shell tool "${parsed.toolName}" payload missing non-empty string command.`);
    }
    const shell = POWERSHELL_TOOL_NAMES.has(toolLower) ? 'powershell' : 'auto';
    let decision = evaluateCommand(cmd, { shell });

    // If directory write lock is active, also check shell write targets
    const lockState = getFreezeStatus({ rootDir, lockFile });
    if (lockState.locked) {
      if (lockState.corrupted) {
        decision = stricter(decision, makeDecision('deny', 'FREEZE_LOCK_CORRUPTED', `Fail-closed: ${lockState.error}`));
      } else {
        for (const target of extractShellWriteTargets(cmd, shell)) {
          const check = checkWritePath({ rootDir, targetPath: target, lockFile });
          if (!check.allowed) {
            decision = stricter(decision, makeDecision(check.decision, check.code, check.reason, { rule: 'freeze-shell-write', shell }));
          }
        }
      }
    }
    return decision;
  }

  if (WRITE_TOOL_NAMES.has(toolLower)) {
    const lockState = getFreezeStatus({ rootDir, lockFile });
    if (!lockState.locked) {
      return makeDecision('allow', 'FREEZE_INACTIVE', 'Directory write lock is not active.');
    }
    const targetPath =
      parsed.toolInput.file_path ??
      parsed.toolInput.path ??
      parsed.toolInput.Path ??
      parsed.toolInput.notebook_path ??
      parsed.toolInput.target_file ??
      parsed.toolInput.TargetFile;
    const check = checkWritePath({ rootDir, targetPath, lockFile });
    return makeDecision(check.decision, check.code, check.reason);
  }

  // Non-shell, non-write tools pass through cleanly
  return makeDecision('allow', 'ALLOW_UNSCOPED_TOOL', `Tool "${parsed.toolName}" is outside destructive-command and write-lock scope.`);
}

// ---------------------------------------------------------------------------
// Built-in Deterministic Self-Check & Static Verify
// ---------------------------------------------------------------------------

export function runSelfCheck() {
  const cases = [
    // Quote-truncation & chained bypasses
    { name: 'quote-truncation-rm-root', payload: JSON.stringify({ tool_name: 'Bash', tool_input: { command: 'git commit -m "wip" && rm -rf /' } }), expect: 'deny' },
    { name: 'nested-bash-c-rm-root', payload: JSON.stringify({ tool_name: 'Bash', tool_input: { command: 'bash -c "rm -rf /"' } }), expect: 'deny' },
    { name: 'semicolon-echo-rm-home', payload: JSON.stringify({ tool_name: 'Bash', tool_input: { command: 'echo "x"; rm -rf ~' } }), expect: 'deny' },
    { name: 'nested-pwsh-remove-drive', payload: JSON.stringify({ tool_name: 'PowerShell', tool_input: { command: 'pwsh -Command "Remove-Item -Recurse -Force C:\\"' } }), expect: 'deny' },
    // Fail-closed malformed JSON & missing fields
    { name: 'fail-closed-malformed-json', payload: '{not-json', expect: 'ask' },
    { name: 'fail-closed-missing-command', payload: JSON.stringify({ tool_name: 'Bash', tool_input: {} }), expect: 'ask' },
    // Two-tier ask vs safe temp exception vs chained escape
    { name: 'ask-force-push', payload: JSON.stringify({ tool_name: 'Bash', tool_input: { command: 'git push --force origin main' } }), expect: 'ask' },
    { name: 'ask-ps-remove-item', payload: JSON.stringify({ tool_name: 'PowerShell', tool_input: { command: 'Remove-Item -Recurse -Force ./src' } }), expect: 'ask' },
    { name: 'deny-ps-format-volume', payload: JSON.stringify({ tool_name: 'PowerShell', tool_input: { command: 'Format-Volume -DriveLetter D' } }), expect: 'deny' },
    { name: 'allow-safe-tmp-subdir', payload: JSON.stringify({ tool_name: 'Bash', tool_input: { command: 'rm -rf /tmp/lazypack-build-cache' } }), expect: 'allow' },
    { name: 'deny-safe-tmp-traversal', payload: JSON.stringify({ tool_name: 'Bash', tool_input: { command: 'rm -rf /tmp/cache/../../etc' } }), expect: 'deny' },
    { name: 'deny-safe-tmp-chained', payload: JSON.stringify({ tool_name: 'Bash', tool_input: { command: 'rm -rf /tmp/cache && rm -rf /' } }), expect: 'deny' },
  ];

  const failures = [];
  for (const tc of cases) {
    const res = evaluateHookPayload(tc.payload, { rootDir: process.cwd(), lockFile: '__nonexistent_self_check_lock__.json' });
    if (res.decision !== tc.expect) {
      failures.push(`${tc.name}: expected ${tc.expect}, got ${res.decision} (${res.code})`);
    }
  }
  return { ok: failures.length === 0, checked: cases.length, failures };
}

function verifyStaticWorkspace(rootDir) {
  const guardrailsDir = path.join(rootDir, 'guardrails');
  const dirStat = fs.lstatSync(guardrailsDir, { throwIfNoEntry: false });
  if (!dirStat || !dirStat.isDirectory() || dirStat.isSymbolicLink()) {
    throw new Error('guardrails must be a real directory (expected guardrails/README.md)');
  }
  const readmeStat = fs.lstatSync(path.join(guardrailsDir, 'README.md'), { throwIfNoEntry: false });
  if (!readmeStat || !readmeStat.isFile() || readmeStat.isSymbolicLink()) {
    throw new Error('expected real file guardrails/README.md');
  }
  const lockState = getFreezeStatus({ rootDir });
  if (lockState.corrupted) {
    throw new Error(`corrupted freeze lock file: ${lockState.error}`);
  }
  const self = runSelfCheck();
  if (!self.ok) {
    throw new Error(`self-check failed: ${self.failures.join('; ')}`);
  }
  const lockDesc = lockState.locked ? `locked(${lockState.allowed.length})` : 'unlocked';
  return `GUARDRAILS_STATIC_OK: self-check ${self.checked}/${self.checked} passed; freeze=${lockDesc}`;
}

// ---------------------------------------------------------------------------
// CLI Entrypoint
// ---------------------------------------------------------------------------

function readStdinSync() {
  try {
    return fs.readFileSync(0, 'utf8');
  } catch {
    return '';
  }
}

function parseCliArgs(argv) {
  const opts = { allow: [] };
  const positional = [];
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--root' && i + 1 < argv.length) opts.root = argv[++i];
    else if (a === '--lock-file' && i + 1 < argv.length) opts.lockFile = argv[++i];
    else if (a === '--allow' && i + 1 < argv.length) opts.allow.push(argv[++i]);
    else if (a === '--reason' && i + 1 < argv.length) opts.reason = argv[++i];
    else if (a === '--path' && i + 1 < argv.length) opts.path = argv[++i];
    else if (a === '--command' && i + 1 < argv.length) opts.command = argv[++i];
    else if (a === '--shell' && i + 1 < argv.length) opts.shell = argv[++i];
    else if (a === '--json') opts.json = true;
    else if (a === '--stdin') opts.stdin = true;
    else if (a === '--hook-exit') opts.hookExit = true;
    else if (a === '--case-insensitive') opts.caseInsensitive = true;
    else positional.push(a);
  }
  return { opts, positional };
}

function main() {
  const argv = process.argv.slice(2);
  if (argv.length === 0 || argv.includes('--help') || argv.includes('-h')) {
    console.log('Usage: node guardrails.mjs <hook|check-command|freeze|unfreeze|status|check-write|--verify-static|--self-check|--check-invalid-fixture>');
    return;
  }

  const cmd = argv[0];
  const { opts } = parseCliArgs(argv.slice(1));
  const rootDir = opts.root ? path.resolve(opts.root) : process.cwd();

  if (cmd === '--verify-static') {
    console.log(verifyStaticWorkspace(rootDir));
    return;
  }

  if (cmd === '--self-check') {
    const res = runSelfCheck();
    if (!res.ok) {
      console.error(`SELF_CHECK_FAILED: ${res.failures.join('; ')}`);
      process.exitCode = 1;
      return;
    }
    console.log(`SELF_CHECK_OK: ${res.checked}/${res.checked} passed`);
    return;
  }

  if (cmd === '--check-invalid-fixture') {
    // Negative contract fixture: quote-truncation bypass payload must NEVER be allowed.
    const malicious = JSON.stringify({ tool_name: 'Bash', tool_input: { command: 'git commit -m "wip" && rm -rf /' } });
    const res = evaluateHookPayload(malicious, { rootDir, lockFile: '__nonexistent_invalid_fixture__.json' });
    if (res.decision === 'deny') {
      console.error(`EXPECTED_BLOCK: ${res.code} (${res.reason})`);
      process.exitCode = 1;
      return;
    }
    console.log('UNEXPECTED_ALLOW: destructive fixture was not blocked');
    process.exitCode = 0;
    return;
  }

  if (cmd === 'hook') {
    try {
      const stdinText = readStdinSync();
      const decision = evaluateHookPayload(stdinText, { rootDir, lockFile: opts.lockFile ?? null });
      console.log(JSON.stringify(decision));
    } catch (err) {
      const fallback = makeDecision('ask', 'FAIL_CLOSED_INTERNAL_ERROR', `Fail-closed: unexpected guardrail error (${err.message}).`);
      console.log(JSON.stringify(fallback));
    }
    return;
  }

  if (cmd === 'check-command') {
    const commandText = opts.stdin ? readStdinSync() : opts.command;
    const decision = evaluateCommand(commandText, { shell: opts.shell ?? 'auto' });
    console.log(JSON.stringify(decision));
    if (!opts.hookExit) {
      if (decision.decision === 'deny') process.exitCode = 3;
      else if (decision.decision === 'ask') process.exitCode = 2;
    }
    return;
  }

  if (cmd === 'freeze' || cmd === 'lock') {
    const result = freezePaths({
      rootDir,
      allowedDirs: opts.allow,
      lockFile: opts.lockFile ?? null,
      reason: opts.reason ?? '',
    });
    console.log(JSON.stringify(result));
    return;
  }

  if (cmd === 'unfreeze' || cmd === 'unlock') {
    const result = unfreezePaths({ rootDir, lockFile: opts.lockFile ?? null });
    console.log(JSON.stringify(result));
    return;
  }

  if (cmd === 'status') {
    const result = getFreezeStatus({ rootDir, lockFile: opts.lockFile ?? null });
    console.log(JSON.stringify(result));
    if (result.corrupted) process.exitCode = 1;
    return;
  }

  if (cmd === 'check-write' || cmd === 'check') {
    const result = checkWritePath({
      rootDir,
      targetPath: opts.path,
      lockFile: opts.lockFile ?? null,
      caseInsensitive: opts.caseInsensitive ?? process.platform === 'win32',
    });
    console.log(JSON.stringify(result));
    if (!result.allowed) {
      process.exitCode = result.decision === 'ask' ? 2 : 3;
    }
    return;
  }

  throw new Error(`Unknown subcommand: ${cmd}`);
}

const isEntrypoint = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isEntrypoint) {
  try {
    main();
  } catch (err) {
    if (process.argv[2] === 'hook') {
      console.log(JSON.stringify(makeDecision('ask', 'FAIL_CLOSED_FATAL', `Fail-closed: ${err.message}`)));
    } else {
      console.error(err.message);
      process.exitCode = 1;
    }
  }
}
