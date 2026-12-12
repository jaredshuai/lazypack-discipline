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
 * - Fail-closed by default: invalid JSON, missing required fields, oversized
 *   payloads, unparseable syntax, or corrupted lock files never silently allow.
 * - Never auto-approves host permission prompts: `allow` omits hookSpecificOutput
 *   so the host's normal approval flow remains intact.
 *
 * CLI usage:
 *   node guardrails.mjs hook [--root <dir>] [--lock-file <path>]
 *   node guardrails.mjs check-command [--shell bash|powershell|cmd|auto] [--command <cmd> | --stdin] [--root <dir>] [--hook-exit]
 *   node guardrails.mjs freeze --allow <dir> [--allow <dir2> ...] [--root <dir>] [--lock-file <path>] [--reason <text>]
 *   node guardrails.mjs unfreeze [--root <dir>] [--lock-file <path>] [--force]
 *   node guardrails.mjs status [--root <dir>] [--lock-file <path>]
 *   node guardrails.mjs check-write --path <target> [--root <dir>] [--lock-file <path>] [--case-insensitive]
 *   node guardrails.mjs --verify-static [--root <dir>]
 *   node guardrails.mjs --self-check
 *   node guardrails.mjs --check-invalid-fixture
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const SCHEMA_VERSION = 'lazypack-guardrails/1';
export const FREEZE_SCHEMA_VERSION = 'lazypack-guardrails-freeze/1';
export const DEFAULT_LOCK_REL = '.guardrails/freeze.json';
export const MAX_STDIN_BYTES = 1024 * 1024; // 1 MiB fail-closed ceiling
const MAX_NESTING_DEPTH = 6;
const MAX_SYMLINK_DEPTH = 40;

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
  'run_terminal_cmd',
  'execute_command',
  'exec_command',
]);

const WRITE_TOOL_NAMES = new Set([
  'write',
  'edit',
  'multiedit',
  'notebookedit',
  'notebook_edit',
  'write_file',
  'edit_file',
  'replace_file_content',
  'multi_replace_file_content',
  'create_file',
  'delete_file',
  'remove_file',
  'apply_patch',
  'patch',
  'str_replace_editor',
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
  const base = {
    ...extra,
    schema: SCHEMA_VERSION,
    decision: level,
    code,
    reason,
  };
  // Never emit hookSpecificOutput.permissionDecision: "allow" — omitting it
  // preserves the host's normal permission flow instead of auto-approving.
  if (level === 'deny' || level === 'ask') {
    base.hookSpecificOutput = {
      hookEventName: 'PreToolUse',
      permissionDecision: level,
      permissionDecisionReason: reason,
    };
  }
  return base;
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
// Path Normalization & Physical Symlink Resolution
// ---------------------------------------------------------------------------

function normalizeSlash(p) {
  return String(p).replace(/\\/g, '/');
}

function normalizeTargetSep(p, windowsPaths) {
  const s = String(p);
  return windowsPaths || /^[A-Za-z]:\\/.test(s) ? s.replace(/\\/g, '/') : s;
}

function hasWindowsDrive(p) {
  return /^[A-Za-z]:(?:[\\/]|$)/.test(String(p));
}

function isPosixAbs(p) {
  return String(p).startsWith('/');
}

function isAbsoluteAny(p, { windowsPaths = true } = {}) {
  const s = normalizeTargetSep(p, windowsPaths);
  return isPosixAbs(s) || hasWindowsDrive(s) || s.startsWith('//');
}

function hasParentSegment(p, { windowsPaths = true } = {}) {
  const s = normalizeTargetSep(p, windowsPaths);
  return s.split('/').includes('..');
}

/**
 * Pure lexical path normalization supporting both POSIX and Windows drive paths.
 * Always outputs forward slashes and resolves '.' and '..' deterministically.
 * When windowsPaths is false, backslashes are preserved as literal filename chars.
 */
export function normalizeLexicalPath(input, { windowsPaths = true } = {}) {
  const s = normalizeTargetSep(input, windowsPaths);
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
    return `${prefix}${parts.join('/')}`;
  }
  return parts.join('/') || '.';
}

function resolveWithRoot(
  rootDir,
  targetPath,
  { caseInsensitive = process.platform === 'win32', windowsPaths = process.platform === 'win32' } = {},
) {
  const normRoot = normalizeLexicalPath(rootDir, { windowsPaths: true }).replace(/\/+$/, '') || '/';
  const rawStr = String(targetPath ?? '');
  if (!rawStr || rawStr.includes('\0') || rawStr.trim() === '') {
    return { error: 'Path is empty or contains NUL bytes.' };
  }
  const effectiveWin = windowsPaths || hasWindowsDrive(rawStr);
  const rawTarget = normalizeTargetSep(rawStr, effectiveWin);

  let combined;
  if (isAbsoluteAny(rawTarget, { windowsPaths: effectiveWin })) {
    combined = normalizeLexicalPath(rawTarget, { windowsPaths: effectiveWin });
  } else {
    const joinBase = normRoot === '/' ? '' : normRoot;
    combined = normalizeLexicalPath(`${joinBase}/${rawTarget}`, { windowsPaths: effectiveWin });
  }

  const cmpInsensitive = caseInsensitive || hasWindowsDrive(normRoot) || hasWindowsDrive(combined);
  const rootCmp = cmpInsensitive ? normRoot.toLowerCase() : normRoot;
  const targetCmp = cmpInsensitive ? combined.toLowerCase() : combined;

  if (targetCmp === rootCmp) {
    return { normRoot, abs: combined, rel: '', relCmp: '', outside: false };
  }
  const rootPrefix = rootCmp === '/' ? '/' : `${rootCmp}/`;
  if (!targetCmp.startsWith(rootPrefix)) {
    return { normRoot, abs: combined, rel: null, relCmp: null, outside: true };
  }
  const rel = combined.slice(normRoot === '/' ? 1 : normRoot.length + 1);
  const relCmp = cmpInsensitive ? rel.toLowerCase() : rel;
  return { normRoot, abs: combined, rel, relCmp, outside: false };
}

function splitFsPath(p, windowsPaths) {
  const s = normalizeTargetSep(p, windowsPaths);
  if (/^[A-Za-z]:\//.test(s)) {
    return { root: `${s.slice(0, 2)}${path.sep}`, parts: s.slice(3).split('/').filter((x) => x.length > 0) };
  }
  if (/^[A-Za-z]:$/.test(s)) {
    return { root: `${s}${path.sep}`, parts: [] };
  }
  if (s.startsWith('//')) {
    const m = s.match(/^\/\/([^/]+)\/([^/]+)(?:\/(.*))?$/);
    if (m) {
      return {
        root: `\\\\${m[1]}\\${m[2]}\\`,
        parts: (m[3] || '').split('/').filter((x) => x.length > 0),
      };
    }
  }
  if (s.startsWith('/')) {
    return { root: '/', parts: s.slice(1).split('/').filter((x) => x.length > 0) };
  }
  return { root: null, parts: s.split('/').filter((x) => x.length > 0) };
}

/**
 * Component-by-component physical filesystem path resolver.
 * Unlike path.resolve + realpathSync, this follows symlinks BEFORE applying `..`
 * and resolves dangling symlinks via lstatSync + readlinkSync so both
 * `safe/link/../note` and `safe/dangling -> ../outside/new.txt` are caught.
 */
function resolvePhysicalPath(baseDir, targetPath, { windowsPaths = process.platform === 'win32' } = {}) {
  let realBase;
  try {
    realBase = fs.realpathSync(baseDir);
  } catch {
    return null;
  }

  const effectiveWin = windowsPaths || hasWindowsDrive(targetPath);
  const initial = splitFsPath(targetPath, effectiveWin);
  let cur = initial.root ?? realBase;
  const queue = [...initial.parts];
  let symlinks = 0;
  let traversedSymlink = false;
  let danglingSymlink = false;

  while (queue.length > 0) {
    const seg = queue.shift();
    if (!seg || seg === '.') continue;
    if (seg === '..') {
      cur = path.dirname(cur);
      continue;
    }

    const next = path.join(cur, seg);
    let st;
    try {
      st = fs.lstatSync(next, { throwIfNoEntry: false });
    } catch (err) {
      return { error: `Unable to inspect path component "${seg}": ${err.message}` };
    }

    if (!st) {
      cur = next;
      continue;
    }

    if (st.isSymbolicLink()) {
      symlinks += 1;
      traversedSymlink = true;
      if (symlinks > MAX_SYMLINK_DEPTH) {
        return { error: 'Too many symbolic links encountered while resolving path.' };
      }
      let linkTarget;
      try {
        linkTarget = fs.readlinkSync(next);
      } catch (err) {
        return { error: `Unable to read symlink target for "${seg}": ${err.message}` };
      }
      const parsedLink = splitFsPath(linkTarget, process.platform === 'win32');
      if (parsedLink.root) {
        cur = parsedLink.root;
      }
      // If the symlink itself cannot be stat'd, note that it is dangling
      try {
        fs.statSync(next);
      } catch {
        danglingSymlink = true;
      }
      queue.unshift(...parsedLink.parts);
      continue;
    }

    cur = next;
  }

  // Canonicalize final path if it exists (handles e.g. macOS /var -> /private/var)
  let finalTarget = cur;
  try {
    finalTarget = fs.realpathSync(cur);
  } catch {
    // Target does not exist yet; canonicalize deepest existing ancestor while keeping resolved tail
    const tail = [];
    let probe = cur;
    while (true) {
      try {
        const realAnc = fs.realpathSync(probe);
        finalTarget = tail.length ? path.join(realAnc, ...tail.reverse()) : realAnc;
        break;
      } catch {
        const parent = path.dirname(probe);
        if (parent === probe) break;
        tail.push(path.basename(probe));
        probe = parent;
      }
    }
  }

  return { realRoot: realBase, realTarget: finalTarget, traversedSymlink, danglingSymlink };
}

// ---------------------------------------------------------------------------
// Directory Write Lock (Freeze / Guard)
// ---------------------------------------------------------------------------

export function resolveLockFilePath(rootDir, lockFile = null) {
  const envLock = process.env.LAZYPACK_GUARDRAILS_LOCK;
  const chosen = lockFile || envLock || DEFAULT_LOCK_REL;
  return isAbsoluteAny(chosen, { windowsPaths: process.platform === 'win32' })
    ? path.resolve(chosen)
    : path.resolve(rootDir, chosen);
}

function normalizeMacOsSystemAlias(absPath) {
  if (process.platform !== 'darwin') return absPath;
  for (const alias of ['/var', '/tmp', '/etc']) {
    if (absPath === alias || absPath.startsWith(`${alias}/`)) {
      return `/private${absPath}`;
    }
  }
  return absPath;
}

/**
 * Verifies no ancestor (or leaf) along lockAbs is a symbolic link.
 * Runs BEFORE absent-lock checks and covers both repo-internal and external locks.
 */
function assertNotSymlinkChain(rootDir, targetAbs) {
  let realRoot = null;
  try {
    realRoot = fs.realpathSync(rootDir);
  } catch {
    realRoot = path.resolve(rootDir);
  }

  const rel = path.relative(realRoot, targetAbs);
  const isInsideRoot = !rel.startsWith('..') && !path.isAbsolute(rel);

  if (isInsideRoot) {
    let cur = realRoot;
    for (const part of rel.split(path.sep).filter(Boolean)) {
      cur = path.join(cur, part);
      const st = fs.lstatSync(cur, { throwIfNoEntry: false });
      if (!st) break;
      if (st.isSymbolicLink()) {
        throw new Error(`Refusing symlink in lock path: ${part}`);
      }
    }
    return;
  }

  // External lock file: check every component below filesystem root (allowing
  // standard macOS /var, /tmp, /etc root aliases only at top-level).
  const checkAbs = normalizeMacOsSystemAlias(path.resolve(targetAbs));
  const parsed = path.parse(checkAbs);
  const parts = checkAbs.slice(parsed.root.length).split(path.sep).filter(Boolean);
  let cur = parsed.root;
  for (const part of parts) {
    cur = path.join(cur, part);
    const st = fs.lstatSync(cur, { throwIfNoEntry: false });
    if (!st) break;
    if (st.isSymbolicLink()) {
      throw new Error(`Refusing symlink in external lock path: ${part}`);
    }
  }
}

function canonicalRootString(rootDir) {
  const absRoot = fs.existsSync(rootDir) ? fs.realpathSync(rootDir) : path.resolve(rootDir);
  return normalizeLexicalPath(absRoot, { windowsPaths: true }).replace(/\/+$/, '') || '/';
}

function rootsMatch(rootA, rootB) {
  const a = normalizeLexicalPath(rootA, { windowsPaths: true }).replace(/\/+$/, '') || '/';
  const b = normalizeLexicalPath(rootB, { windowsPaths: true }).replace(/\/+$/, '') || '/';
  const ci = process.platform === 'win32' || hasWindowsDrive(a) || hasWindowsDrive(b);
  return ci ? a.toLowerCase() === b.toLowerCase() : a === b;
}

function isValidAllowedEntry(p) {
  if (typeof p !== 'string' || !p.trim() || p.includes('\0')) return false;
  if (p !== p.trim()) return false;
  const norm = normalizeSlash(p);
  if (isAbsoluteAny(norm, { windowsPaths: true })) return false;
  const segs = norm.split('/').filter(Boolean);
  if (segs.length === 0 || segs.includes('..') || segs.includes('.')) return false;
  return true;
}

function readLockFileStrict(rootDir, lockFile = null) {
  const absRoot = fs.existsSync(rootDir) ? fs.realpathSync(rootDir) : path.resolve(rootDir);
  const lockAbs = resolveLockFilePath(absRoot, lockFile);

  // Check ancestor symlinks BEFORE reporting an inactive freeze so replacing
  // `.guardrails` with a symlink to an empty dir fails closed.
  try {
    assertNotSymlinkChain(absRoot, lockAbs);
  } catch (err) {
    return { exists: true, corrupted: true, lockAbs, error: err.message };
  }

  const st = fs.lstatSync(lockAbs, { throwIfNoEntry: false });
  if (!st) return { exists: false, lockAbs };
  if (st.isSymbolicLink() || !st.isFile()) {
    return { exists: true, corrupted: true, lockAbs, error: 'Freeze lock file is a symlink or non-regular file.' };
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(lockAbs, 'utf8'));
    if (
      !isPlainObject(parsed) ||
      parsed.schema !== FREEZE_SCHEMA_VERSION ||
      typeof parsed.root !== 'string' ||
      !parsed.root.trim() ||
      !Array.isArray(parsed.allowed) ||
      parsed.allowed.length === 0 ||
      !parsed.allowed.every(isValidAllowedEntry)
    ) {
      return { exists: true, corrupted: true, lockAbs, error: 'Freeze lock file schema, root, or allowed list is invalid.' };
    }
    if (!rootsMatch(parsed.root, canonicalRootString(absRoot))) {
      return {
        exists: true,
        corrupted: true,
        lockAbs,
        error: `Freeze lock workspace root ("${parsed.root}") does not match current repository root.`,
      };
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

  // Validate existing file at lockAbs before overwriting so freeze never
  // clobbers unrelated project files (e.g. config.json) or another workspace's lock.
  const existing = fs.lstatSync(lockAbs, { throwIfNoEntry: false });
  if (existing) {
    if (existing.isSymbolicLink() || !existing.isFile()) {
      throw new Error('Refusing to overwrite symlink or non-regular file at lock file path.');
    }
    const prior = readLockFileStrict(absRoot, lockFile);
    if (prior.corrupted) {
      throw new Error(`Refusing to overwrite existing non-lock or mismatched file at lock path: ${prior.error}`);
    }
  }

  const normalizedAllowed = [];
  const seen = new Set();
  for (const raw of allowedDirs) {
    if (typeof raw !== 'string' || !raw.trim() || raw !== raw.trim()) {
      throw new Error('Allowed directory cannot be empty or have leading/trailing whitespace.');
    }
    const res = resolveWithRoot(absRoot, raw, { windowsPaths: process.platform === 'win32' });
    if (res.error) throw new Error(res.error);
    if (res.outside) {
      throw new Error(`Allowed directory escapes repository root: ${raw}`);
    }
    if (!res.rel) {
      throw new Error('Allowed directory cannot be the repository root itself; use unfreeze instead.');
    }
    const cleanRel = normalizeSlash(res.rel).replace(/\/+$/, '');
    if (!isValidAllowedEntry(cleanRel)) {
      throw new Error(`Allowed directory is invalid: ${raw}`);
    }

    // Validate on-disk directory type and symlink-alias containment
    const absTarget = path.join(absRoot, ...cleanRel.split('/'));
    const directStat = fs.lstatSync(absTarget, { throwIfNoEntry: false });
    if (directStat) {
      if (directStat.isSymbolicLink()) {
        throw new Error(`Allowed directory cannot be a symbolic link alias: ${raw}`);
      }
      if (!directStat.isDirectory()) {
        throw new Error(`Allowed scope exists on disk and is not a directory: ${raw}`);
      }
    }
    const phys = resolvePhysicalPath(absRoot, raw, { windowsPaths: process.platform === 'win32' });
    if (phys?.error) {
      throw new Error(`Allowed directory cannot be physically resolved: ${phys.error}`);
    }
    if (phys) {
      if (phys.traversedSymlink) {
        throw new Error(`Allowed directory traverses a symbolic link alias; specify the canonical directory instead: ${raw}`);
      }
      const realRes = resolveWithRoot(phys.realRoot, phys.realTarget, { windowsPaths: process.platform === 'win32' });
      if (realRes.outside || !realRes.rel) {
        throw new Error(`Allowed directory resolves outside repository root: ${raw}`);
      }
      const realTargetStat = fs.lstatSync(phys.realTarget, { throwIfNoEntry: false });
      if (realTargetStat && !realTargetStat.isDirectory()) {
        throw new Error(`Allowed scope resolves to a non-directory: ${raw}`);
      }
    }

    const key = process.platform === 'win32' ? cleanRel.toLowerCase() : cleanRel;
    if (!seen.has(key)) {
      seen.add(key);
      normalizedAllowed.push(cleanRel);
    }
  }

  const payload = {
    schema: FREEZE_SCHEMA_VERSION,
    root: canonicalRootString(absRoot),
    allowed: normalizedAllowed,
    createdAt: new Date().toISOString(),
    ...(reason ? { reason: String(reason) } : {}),
  };

  fs.mkdirSync(path.dirname(lockAbs), { recursive: true });
  assertNotSymlinkChain(absRoot, lockAbs);
  fs.writeFileSync(lockAbs, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
  return { ...payload, locked: true, lockFile: lockAbs };
}

export function unfreezePaths({ rootDir, lockFile = null, force = false }) {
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
  const prior = readLockFileStrict(absRoot, lockFile);
  if (prior.corrupted) {
    const defaultLockAbs = path.resolve(absRoot, DEFAULT_LOCK_REL);
    const isDefaultLock = rootsMatch(lockAbs, defaultLockAbs);
    if (!(force && isDefaultLock)) {
      throw new Error(`Refusing to remove existing non-lock or mismatched file at lock path: ${prior.error}`);
    }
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
  // Trusted enforcement fields MUST override any persisted metadata.
  return { ...state.lock, locked: true, corrupted: false, lockFile: state.lockAbs };
}

export function checkWritePath({
  rootDir,
  targetPath,
  lockFile = null,
  caseInsensitive = process.platform === 'win32',
  windowsPaths = process.platform === 'win32',
  cwd = null,
}) {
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
  if (typeof targetPath !== 'string' || targetPath.trim() === '') {
    return {
      locked: true,
      allowed: false,
      ...makeDecision('ask', 'FAIL_CLOSED_MISSING_PATH', 'Directory write lock is active, but target path is missing or invalid.'),
    };
  }

  const effectiveWin = windowsPaths || hasWindowsDrive(targetPath);
  const effectiveCaseInsensitive = caseInsensitive || hasWindowsDrive(targetPath) || hasWindowsDrive(absRoot);

  // If a relative target comes from a non-root shell cwd, resolve against cwd first
  let resolvedInput = targetPath;
  if (cwd && !isAbsoluteAny(targetPath, { windowsPaths: effectiveWin })) {
    const cwdNorm = normalizeLexicalPath(cwd, { windowsPaths: true }).replace(/\/+$/, '');
    const targetSep = normalizeTargetSep(targetPath, effectiveWin);
    resolvedInput = `${cwdNorm}/${targetSep}`;
  }

  const lex = resolveWithRoot(absRoot, resolvedInput, {
    caseInsensitive: effectiveCaseInsensitive,
    windowsPaths: effectiveWin,
  });
  if (lex.error) {
    return {
      locked: true,
      allowed: false,
      ...makeDecision('deny', 'FREEZE_INVALID_PATH', `Blocked write to invalid path: ${lex.error}`),
    };
  }

  // Protect active lock file (both lexical and physical alias)
  const lockReal = (() => {
    try {
      return fs.realpathSync(state.lockAbs);
    } catch {
      return state.lockAbs;
    }
  })();
  const lockNormLex = normalizeLexicalPath(state.lockAbs, { windowsPaths: true });
  const lockNormReal = normalizeLexicalPath(lockReal, { windowsPaths: true });
  const cmpEq = (a, b) => (effectiveCaseInsensitive ? a.toLowerCase() === b.toLowerCase() : a === b);

  if (cmpEq(lex.abs, lockNormLex) || cmpEq(lex.abs, lockNormReal)) {
    return {
      locked: true,
      allowed: false,
      ...makeDecision('deny', 'FREEZE_LOCK_FILE_PROTECTED', 'Blocked direct write to active freeze lock file; use unfreeze instead.'),
    };
  }

  const allowedCmp = state.lock.allowed.map((d) => {
    const clean = normalizeLexicalPath(d, { windowsPaths: true }).replace(/\/+$/, '');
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

  // Component-by-component physical resolution catches symlink/.. escapes,
  // dangling symlinks, symlink loops, and filesystem aliases to the lock file.
  const physBase = cwd && fs.existsSync(cwd) ? cwd : absRoot;
  const phys = resolvePhysicalPath(physBase, targetPath, { windowsPaths: effectiveWin });
  if (phys?.error) {
    return {
      locked: true,
      allowed: false,
      target: targetPath,
      allowedDirs: state.lock.allowed,
      ...makeDecision('deny', 'FREEZE_SYMLINK_ESCAPE', `Write blocked by directory lock: ${phys.error}`),
    };
  }
  if (phys) {
    const physNorm = normalizeLexicalPath(phys.realTarget, { windowsPaths: true });
    if (cmpEq(physNorm, lockNormLex) || cmpEq(physNorm, lockNormReal)) {
      return {
        locked: true,
        allowed: false,
        target: targetPath,
        allowedDirs: state.lock.allowed,
        ...makeDecision('deny', 'FREEZE_LOCK_FILE_PROTECTED', 'Blocked write through filesystem alias to active freeze lock file; use unfreeze instead.'),
      };
    }
    const realRes = resolveWithRoot(absRoot, phys.realTarget, {
      caseInsensitive: effectiveCaseInsensitive,
      windowsPaths: true,
    });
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
// Shell Lexer, Segment Splitter, Heredocs & Nested Subshell Extraction
// ---------------------------------------------------------------------------

function extractBalancedDelim(str, openIdx, openChar, closeChar, isPs) {
  let depth = 0;
  let q = null;
  for (let i = openIdx; i < str.length; i += 1) {
    const ch = str[i];
    const next = str[i + 1] ?? '';

    if (q === "'") {
      if (isPs && ch === "'" && next === "'") {
        i += 1;
        continue;
      }
      if (ch === "'") q = null;
      continue;
    }
    if (q === "$'") {
      if (ch === '\\' && next) {
        i += 1;
        continue;
      }
      if (ch === "'") q = null;
      continue;
    }
    if (q === '"') {
      if (!isPs && ch === '\\' && next) {
        i += 1;
        continue;
      }
      if (isPs && ch === '`' && next) {
        i += 1;
        continue;
      }
      if (ch === '"') q = null;
      continue;
    }

    if (!isPs && ch === '\\' && next) {
      i += 1;
      continue;
    }
    if (isPs && ch === '`' && next) {
      i += 1;
      continue;
    }
    if (!isPs && ch === '$' && next === "'") {
      q = "$'";
      i += 1;
      continue;
    }
    if (ch === "'" || ch === '"') {
      q = ch;
      continue;
    }
    if (ch === openChar) depth += 1;
    else if (ch === closeChar) {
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

function parseHeredocSpec(cmd, startIdx) {
  let i = startIdx;
  let stripTabs = false;
  if (cmd[i] === '-') {
    stripTabs = true;
    i += 1;
  }
  while (i < cmd.length && (cmd[i] === ' ' || cmd[i] === '\t')) i += 1;
  let delim = '';
  let quoted = false;
  let q = null;
  const wordStart = i;
  while (i < cmd.length) {
    const ch = cmd[i];
    if (q) {
      if (q === "'" && ch === "'") {
        q = null;
        i += 1;
        continue;
      }
      if (q === '"' && ch === '\\' && i + 1 < cmd.length) {
        delim += cmd[i + 1];
        i += 2;
        continue;
      }
      if (q === '"' && ch === '"') {
        q = null;
        i += 1;
        continue;
      }
      delim += ch;
      i += 1;
      continue;
    }
    if (/[\s;|&<>()\n\r]/.test(ch)) break;
    if (ch === "'" || ch === '"') {
      quoted = true;
      q = ch;
      i += 1;
      continue;
    }
    if (ch === '\\' && i + 1 < cmd.length && cmd[i + 1] !== '\n') {
      quoted = true;
      delim += cmd[i + 1];
      i += 2;
      continue;
    }
    delim += ch;
    i += 1;
  }
  if (!delim || q !== null) return null;
  return { delimiter: delim, stripTabs, quoted, end: i, raw: cmd.slice(wordStart, i) };
}

function extractSubstitutionsFromText(text, isPs) {
  const subs = [];
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    const next = text[i + 1] ?? '';
    if (!isPs && ch === '\\' && next) {
      i += 1;
      continue;
    }
    if (ch === '$' && next === '(') {
      const ext = extractBalancedDelim(text, i + 1, '(', ')', isPs);
      if (ext) {
        subs.push(ext.inner);
        i = ext.end;
      }
      continue;
    }
    if (!isPs && ch === '`') {
      const endTick = findClosingBacktick(text, i);
      if (endTick > i) {
        subs.push(text.slice(i + 1, endTick));
        i = endTick;
      }
    }
  }
  return subs;
}

/**
 * Splits a shell command into top-level pipelines (each segment carrying its
 * text and any attached heredoc bodies) and extracts embedded substitutions,
 * subshells, process substitutions, brace groups, and PowerShell script blocks.
 */
function parseShellStructure(cmd, shell = 'auto') {
  const isPs = shell === 'powershell';
  const isCmd = shell === 'cmd';
  const pipelines = [];
  const substitutions = [];

  let currentPipeline = [];
  let currentSegment = '';
  let currentHeredocs = [];
  let pendingHeredocs = [];
  let quote = null; // "'", '"', "$'"
  let unclosedConstruct = false;

  const pushSegment = () => {
    const trimmed = currentSegment.trim();
    if (trimmed) {
      currentPipeline.push({ text: trimmed, heredocs: currentHeredocs });
    }
    currentSegment = '';
    currentHeredocs = [];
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

    if (quote === "$'") {
      if (ch === '\\' && next) {
        currentSegment += ch + next;
        i += 1;
        continue;
      }
      currentSegment += ch;
      if (ch === "'") quote = null;
      continue;
    }

    if (quote === '"') {
      // Bash line continuation inside double quotes
      if (!isPs && !isCmd && ch === '\\' && (next === '\n' || (next === '\r' && cmd[i + 2] === '\n'))) {
        i += next === '\r' ? 2 : 1;
        continue;
      }
      // PowerShell backtick continuation inside double quotes
      if (isPs && ch === '`' && (next === '\n' || (next === '\r' && cmd[i + 2] === '\n'))) {
        i += next === '\r' ? 2 : 1;
        continue;
      }
      if (!isPs && !isCmd && ch === '\\' && next) {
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
        const extracted = extractBalancedDelim(cmd, i + 1, '(', ')', isPs);
        if (extracted) {
          substitutions.push({ command: extracted.inner, subshell: true });
          currentSegment += cmd.slice(i, extracted.end + 1);
          i = extracted.end;
          continue;
        }
        unclosedConstruct = true;
      }
      if (!isPs && !isCmd && ch === '`') {
        const endTick = findClosingBacktick(cmd, i);
        if (endTick > i) {
          substitutions.push({ command: cmd.slice(i + 1, endTick), subshell: true });
          currentSegment += cmd.slice(i, endTick + 1);
          i = endTick;
          continue;
        }
        unclosedConstruct = true;
      }
      currentSegment += ch;
      if (ch === '"') quote = null;
      continue;
    }

    // Unquoted state: line continuations
    if (!isPs && !isCmd && ch === '\\' && (next === '\n' || (next === '\r' && cmd[i + 2] === '\n'))) {
      i += next === '\r' ? 2 : 1;
      continue;
    }
    if (isPs && ch === '`' && (next === '\n' || (next === '\r' && cmd[i + 2] === '\n'))) {
      i += next === '\r' ? 2 : 1;
      continue;
    }

    if (!isPs && !isCmd && ch === '\\' && next) {
      currentSegment += ch + next;
      i += 1;
      continue;
    }
    if (isPs && ch === '`' && next) {
      currentSegment += ch + next;
      i += 1;
      continue;
    }

    // ANSI-C quoting $'...'
    if (!isPs && !isCmd && ch === '$' && next === "'") {
      quote = "$'";
      currentSegment += "$'";
      i += 1;
      continue;
    }

    if (ch === "'" || ch === '"') {
      quote = ch;
      currentSegment += ch;
      continue;
    }

    if (ch === '#' && (currentSegment.length === 0 || /\s$/.test(currentSegment))) {
      while (i < cmd.length && cmd[i] !== '\n') i += 1;
      if (i < cmd.length && cmd[i] === '\n') i -= 1; // let newline handler process heredocs
      continue;
    }

    // Here-documents <<EOF / <<'EOF' / <<-EOF (NOT <<< here-string)
    if (!isPs && !isCmd && ch === '<' && next === '<' && cmd[i + 2] !== '<') {
      const spec = parseHeredocSpec(cmd, i + 2);
      if (spec) {
        const record = { ...spec, body: '' };
        currentHeredocs.push(record);
        pendingHeredocs.push(record);
        currentSegment += cmd.slice(i, spec.end);
        i = spec.end - 1;
        continue;
      }
    }

    // Process substitutions <(...) and >(...)
    if (!isPs && !isCmd && (ch === '<' || ch === '>') && next === '(') {
      const extracted = extractBalancedDelim(cmd, i + 1, '(', ')', false);
      if (extracted) {
        substitutions.push({ command: extracted.inner, subshell: true });
        currentSegment += cmd.slice(i, extracted.end + 1);
        i = extracted.end;
        continue;
      }
      unclosedConstruct = true;
    }

    // Command substitution $(...)
    if (ch === '$' && next === '(') {
      const extracted = extractBalancedDelim(cmd, i + 1, '(', ')', isPs);
      if (extracted) {
        substitutions.push({ command: extracted.inner, subshell: true });
        currentSegment += cmd.slice(i, extracted.end + 1);
        i = extracted.end;
        continue;
      }
      unclosedConstruct = true;
    }

    // Backtick command substitution
    if (!isPs && !isCmd && ch === '`') {
      const endTick = findClosingBacktick(cmd, i);
      if (endTick > i) {
        substitutions.push({ command: cmd.slice(i + 1, endTick), subshell: true });
        currentSegment += cmd.slice(i, endTick + 1);
        i = endTick;
        continue;
      }
      unclosedConstruct = true;
    }

    // PowerShell array subexpression @(...)
    if ((isPs || shell === 'auto') && ch === '@' && next === '(') {
      const extracted = extractBalancedDelim(cmd, i + 1, '(', ')', true);
      if (extracted) {
        if (extracted.inner.trim()) substitutions.push({ command: extracted.inner, subshell: false });
        currentSegment += cmd.slice(i, extracted.end + 1);
        i = extracted.end;
        continue;
      }
      unclosedConstruct = true;
    }

    // Subshell (...) or executable parenthesized expression in PowerShell/auto
    if (ch === '(') {
      const trimmedSeg = currentSegment.trim();
      const prevChar = currentSegment[currentSegment.length - 1] ?? '';
      const isDoubleParen = next === '(';
      if (!isDoubleParen && (trimmedSeg === '' || isPs || (shell === 'auto' && (!prevChar || /\s/.test(prevChar))))) {
        const extracted = extractBalancedDelim(cmd, i, '(', ')', isPs);
        if (extracted) {
          if (extracted.inner.trim()) {
            substitutions.push({ command: extracted.inner, subshell: !isPs });
          }
          currentSegment += '()';
          i = extracted.end;
          continue;
        }
        unclosedConstruct = true;
      }
    }

    // Command group { ...; } or PowerShell script block { ... } or Bash function body `f(){ ...; }`
    if (ch === '{') {
      const prevChar = currentSegment[currentSegment.length - 1] ?? '';
      const atBoundary = !prevChar || /[\s;|&()]/.test(prevChar);
      if (atBoundary) {
        const extracted = extractBalancedDelim(cmd, i, '{', '}', isPs);
        if (extracted) {
          if (extracted.inner.trim()) {
            substitutions.push({ command: extracted.inner, subshell: false });
          }
          currentSegment += '{}';
          i = extracted.end;
          continue;
        }
        unclosedConstruct = true;
      }
    }

    // Case clause pattern termination: e.g. `case $x in a) rm -rf / ;; esac`
    if (!isPs && !isCmd && ch === ';' && next === ';') {
      pushPipeline();
      i += 1;
      if (cmd[i + 1] === '&') i += 1;
      continue;
    }

    if (ch === ';' || ch === '\n' || ch === '\r') {
      pushPipeline();
      if (ch === '\r' && next === '\n') i += 1;
      if ((ch === '\n' || ch === '\r') && pendingHeredocs.length > 0) {
        const toConsume = pendingHeredocs;
        pendingHeredocs = [];
        for (const hd of toConsume) {
          const lines = [];
          let closed = false;
          let pos = i + 1;
          while (pos < cmd.length) {
            const nl = cmd.indexOf('\n', pos);
            const rawLine = nl === -1 ? cmd.slice(pos) : cmd.slice(pos, nl);
            const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine;
            const checkLine = hd.stripTabs ? line.replace(/^\t+/, '') : line;
            pos = nl === -1 ? cmd.length : nl + 1;
            if (checkLine === hd.delimiter) {
              closed = true;
              break;
            }
            lines.push(line);
          }
          hd.body = lines.join('\n');
          if (!hd.quoted && hd.body) {
            for (const sub of extractSubstitutionsFromText(hd.body, false)) {
              substitutions.push({ command: sub, subshell: true });
            }
          }
          if (!closed) unclosedConstruct = true;
          i = pos - 1;
        }
      }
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
      // Preserve >| clobber redirect inside segment
      const prevChar = currentSegment[currentSegment.length - 1] ?? '';
      if (prevChar === '>') {
        currentSegment += ch;
        continue;
      }
      pushSegment();
      continue;
    }
    if (ch === '&') {
      const prev = cmd[i - 1] ?? '';
      const prevTrim = currentSegment.trim();
      if (prev === '>' || next === '>' || prevTrim === '') {
        currentSegment += ch;
      } else {
        pushPipeline();
      }
      continue;
    }

    currentSegment += ch;
  }

  pushPipeline();
  if (pendingHeredocs.length > 0) unclosedConstruct = true;
  return {
    pipelines,
    substitutions,
    unclosedQuote: quote !== null,
    unclosedConstruct,
  };
}

function decodeAnsiC(body) {
  let out = '';
  for (let i = 0; i < body.length; i += 1) {
    const ch = body[i];
    if (ch !== '\\' || i + 1 >= body.length) {
      out += ch;
      continue;
    }
    const n = body[i + 1];
    i += 1;
    switch (n) {
      case '\\': out += '\\'; break;
      case "'": out += "'"; break;
      case '"': out += '"'; break;
      case 'a': out += '\x07'; break;
      case 'b': out += '\b'; break;
      case 'e':
      case 'E': out += '\x1b'; break;
      case 'f': out += '\f'; break;
      case 'n': out += '\n'; break;
      case 'r': out += '\r'; break;
      case 't': out += '\t'; break;
      case 'v': out += '\v'; break;
      case 'x': {
        const m = body.slice(i + 1).match(/^[0-9a-fA-F]{1,2}/);
        if (m) {
          out += String.fromCharCode(Number.parseInt(m[0], 16));
          i += m[0].length;
        } else {
          out += '\\x';
        }
        break;
      }
      case 'u': {
        const m = body.slice(i + 1).match(/^[0-9a-fA-F]{1,4}/);
        if (m) {
          out += String.fromCodePoint(Number.parseInt(m[0], 16));
          i += m[0].length;
        } else {
          out += '\\u';
        }
        break;
      }
      case 'U': {
        const m = body.slice(i + 1).match(/^[0-9a-fA-F]{1,8}/);
        if (m) {
          const cp = Number.parseInt(m[0], 16);
          if (cp <= 0x10ffff) out += String.fromCodePoint(cp);
          i += m[0].length;
        } else {
          out += '\\U';
        }
        break;
      }
      default: {
        if (/[0-7]/.test(n)) {
          const m = body.slice(i).match(/^[0-7]{1,3}/);
          out += String.fromCharCode(Number.parseInt(m[0], 8) & 0xff);
          i += m[0].length - 1;
        } else {
          out += `\\${n}`;
        }
      }
    }
  }
  return out;
}

/**
 * Tokenizes a single command segment, handling quotes, ANSI-C quoting,
 * line continuations, escape obfuscation, and adjacent redirection operators.
 * Returns array of { value, raw, quoted, startsQuoted, isRedirect, fd }.
 */
function tokenizeSegment(segment, shell = 'auto') {
  const isPs = shell === 'powershell';
  const isCmd = shell === 'cmd';
  const tokens = [];
  let val = '';
  let raw = '';
  let inToken = false;
  let quoted = false;
  let startsQuoted = false;
  let quote = null; // "'", '"', "$'"

  const flush = () => {
    if (inToken) {
      tokens.push({ value: val, raw, quoted, startsQuoted, isRedirect: false });
      val = '';
      raw = '';
      inToken = false;
      quoted = false;
      startsQuoted = false;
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

    if (quote === "$'") {
      let body = '';
      let j = i;
      while (j < segment.length) {
        if (segment[j] === '\\' && j + 1 < segment.length) {
          body += segment[j] + segment[j + 1];
          raw += segment[j] + segment[j + 1];
          j += 2;
          continue;
        }
        if (segment[j] === "'") {
          raw += "'";
          quote = null;
          i = j;
          break;
        }
        body += segment[j];
        raw += segment[j];
        j += 1;
      }
      if (quote === "$'") {
        i = segment.length - 1;
      }
      val += decodeAnsiC(body);
      continue;
    }

    if (quote === '"') {
      if (!isPs && !isCmd && ch === '\\' && (next === '\n' || (next === '\r' && segment[i + 2] === '\n'))) {
        i += next === '\r' ? 2 : 1;
        continue;
      }
      if (isPs && ch === '`' && (next === '\n' || (next === '\r' && segment[i + 2] === '\n'))) {
        i += next === '\r' ? 2 : 1;
        continue;
      }
      raw += ch;
      if (!isPs && !isCmd && ch === '\\' && next && (next === '"' || next === '\\' || next === '$' || next === '`')) {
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

    // Unquoted line continuations
    if (!isPs && !isCmd && ch === '\\' && (next === '\n' || (next === '\r' && segment[i + 2] === '\n'))) {
      i += next === '\r' ? 2 : 1;
      continue;
    }
    if (isPs && ch === '`' && (next === '\n' || (next === '\r' && segment[i + 2] === '\n'))) {
      i += next === '\r' ? 2 : 1;
      continue;
    }

    if (/\s/.test(ch)) {
      flush();
      continue;
    }

    // Unquoted redirection operators (even adjacent to words or preceded by fd digits!)
    if (!isCmd && (ch === '>' || ch === '<' || (ch === '&' && next === '>'))) {
      let fd = null;
      if (inToken && !quoted && /^\d+$/.test(val) && (ch === '>' || ch === '<')) {
        fd = val;
        val = '';
        raw = '';
        inToken = false;
      } else {
        flush();
      }

      let op = ch;
      if (ch === '&' && next === '>') {
        op = '&>';
        i += 1;
        if (segment[i + 1] === '>') {
          op = '&>>';
          i += 1;
        }
      } else if (ch === '>' && next === '>') {
        op = '>>';
        i += 1;
      } else if (ch === '>' && next === '|') {
        op = '>|';
        i += 1;
      } else if (ch === '>' && next === '&') {
        op = '>&';
        i += 1;
      } else if (ch === '<' && next === '<') {
        op = '<<';
        i += 1;
        if (segment[i + 1] === '<') {
          op = '<<<';
          i += 1;
        } else if (segment[i + 1] === '-') {
          op = '<<-';
          i += 1;
        }
      } else if (ch === '<' && next === '>') {
        op = '<>';
        i += 1;
      }
      tokens.push({ value: op, raw: `${fd ?? ''}${op}`, quoted: false, startsQuoted: false, isRedirect: true, fd });
      continue;
    }

    // ANSI-C quoting $'...' and locale quoting $"..."
    if (!isPs && !isCmd && ch === '$' && next === "'") {
      if (!inToken) startsQuoted = true;
      inToken = true;
      quoted = true;
      quote = "$'";
      raw += "$'";
      i += 1;
      continue;
    }
    if (!isPs && !isCmd && ch === '$' && next === '"') {
      if (!inToken) startsQuoted = true;
      inToken = true;
      quoted = true;
      quote = '"';
      raw += '$"';
      i += 1;
      continue;
    }

    if (!inToken) {
      inToken = true;
      if (ch === "'" || ch === '"') startsQuoted = true;
    }

    if (ch === "'" || ch === '"') {
      quote = ch;
      quoted = true;
      raw += ch;
      continue;
    }
    if (!isPs && !isCmd && ch === '\\' && next) {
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

/**
 * Strips shell control-flow introducers, leading env assignments (including
 * quoted values like MODE="local test"), and command wrappers (`command`,
 * `exec`, `sudo`, `doas`, `env` incl. `-S`, `busybox`, `time`, `nice`, `timeout`).
 * Returns { tokens, unresolvedWrapper, readOnlyQuery, chdir }.
 */
function stripLeadingWrappers(initialTokens, shell = 'auto') {
  let tokens = [...initialTokens];
  let idx = 0;
  let unresolvedWrapper = false;
  let readOnlyQuery = false;
  let chdir = null;
  let safety = 0;

  while (idx < tokens.length && safety < 32) {
    safety += 1;
    const tok = tokens[idx];
    const t = tok.value;

    // Skip leading redirections + targets (e.g. `> /tmp/out rm -rf /`)
    if (tok.isRedirect) {
      idx += 1;
      if (idx < tokens.length && !tokens[idx].isRedirect) idx += 1;
      continue;
    }

    // POSIX control-flow introducers and pipeline negation
    if (!tok.quoted && ['!', 'if', 'then', 'elif', 'else', 'while', 'until', 'do', 'coproc'].includes(t)) {
      idx += 1;
      continue;
    }

    // `case <word> in <pattern>) <cmd>`
    if (!tok.quoted && t === 'case') {
      const inIdx = tokens.findIndex((x, k) => k > idx && !x.quoted && x.value === 'in');
      if (inIdx > idx) {
        idx = inIdx + 1;
        // Skip pattern ending with `)`
        while (idx < tokens.length) {
          const pv = tokens[idx].value;
          idx += 1;
          if (pv.endsWith(')')) break;
        }
        continue;
      }
      break;
    }
    // Standalone case pattern token like `a)` or `*)` at start of clause
    if (!tok.quoted && t.endsWith(')') && t !== ')' && !t.startsWith('$(') && idx + 1 < tokens.length && !t.includes('(')) {
      idx += 1;
      continue;
    }

    // Leading env assignment: variable name + `=` must be unquoted, value MAY be quoted
    if (!tok.startsQuoted && /^[A-Za-z_][A-Za-z0-9_]*=/.test(tok.raw)) {
      idx += 1;
      continue;
    }

    const base = commandBasename(t);

    // PowerShell call operator `&` / dot-source `.` and trivial wrappers
    if (t === '&' || t === '.' || base === 'builtin' || base === 'nohup') {
      idx += 1;
      if (idx < tokens.length && tokens[idx].value === '--') idx += 1;
      continue;
    }

    if (base === 'time') {
      idx += 1;
      while (idx < tokens.length && tokens[idx].value.startsWith('-')) {
        const flag = tokens[idx].value;
        idx += 1;
        if (flag === '--') break;
        if (flag === '-p' || flag === '-v' || flag === '-q' || flag === '--portability' || flag === '--verbose') continue;
        if (['-f', '--format', '-o', '--output'].includes(flag) && idx < tokens.length) {
          idx += 1;
          continue;
        }
        if (/^--(?:format|output)=/.test(flag)) continue;
        unresolvedWrapper = true;
        break;
      }
      continue;
    }

    if (base === 'command') {
      idx += 1;
      while (idx < tokens.length && tokens[idx].value.startsWith('-')) {
        const flag = tokens[idx].value;
        idx += 1;
        if (flag === '--') break;
        if (flag === '-v' || flag === '-V') {
          readOnlyQuery = true;
          continue;
        }
        if (/^-[p]+$/.test(flag)) continue;
        if (/^-[pvV]+$/.test(flag)) {
          if (flag.includes('v') || flag.includes('V')) readOnlyQuery = true;
          continue;
        }
        unresolvedWrapper = true;
        break;
      }
      if (readOnlyQuery) return { tokens: [], unresolvedWrapper: false, readOnlyQuery: true, chdir };
      continue;
    }

    if (base === 'exec') {
      idx += 1;
      while (idx < tokens.length && tokens[idx].value.startsWith('-')) {
        const flag = tokens[idx].value;
        idx += 1;
        if (flag === '--') break;
        if (flag === '-a') {
          if (idx < tokens.length) idx += 1;
          else unresolvedWrapper = true;
          continue;
        }
        if (/^-a.+$/.test(flag)) continue;
        if (/^-[cl]+$/.test(flag)) continue;
        unresolvedWrapper = true;
        break;
      }
      continue;
    }

    if (base === 'busybox' || base === 'toybox') {
      idx += 1;
      if (idx < tokens.length && tokens[idx].value === '--') idx += 1;
      if (idx < tokens.length && tokens[idx].value.startsWith('-')) {
        // e.g. busybox --list
        break;
      }
      continue;
    }

    if (base === 'sudo' || base === 'doas') {
      idx += 1;
      const valueFlags = new Set([
        '-u', '-g', '-C', '-h', '-p', '-r', '-t', '-U', '-D', '-R', '-T',
        '--user', '--group', '--close-from', '--host', '--prompt', '--role',
        '--type', '--other-user', '--chdir', '--chroot', '--command-timeout', '--preserve-env',
      ]);
      const boolFlags = new Set([
        '-A', '-b', '-E', '-H', '-i', '-k', '-K', '-n', '-P', '-S', '-s', '-v', '-e',
        '--askpass', '--background', '--preserve-env', '--set-home', '--login',
        '--reset-timestamp', '--remove-timestamp', '--non-interactive', '--stdin', '--shell', '--validate',
      ]);
      while (idx < tokens.length && tokens[idx].value.startsWith('-')) {
        const flag = tokens[idx].value;
        idx += 1;
        if (flag === '--') break;
        if (flag.startsWith('--') && flag.includes('=')) {
          const [name, val] = flag.split(/=(.*)/s);
          if (name === '--chdir') chdir = val;
          if (valueFlags.has(name)) continue;
          unresolvedWrapper = true;
          break;
        }
        if (valueFlags.has(flag)) {
          if (idx < tokens.length) {
            if (flag === '-D' || flag === '--chdir') chdir = tokens[idx].value;
            idx += 1;
          } else {
            unresolvedWrapper = true;
          }
          continue;
        }
        if (boolFlags.has(flag) || /^-[AbEHikKnPSsve]+$/.test(flag)) continue;
        unresolvedWrapper = true;
        break;
      }
      continue;
    }

    if (base === 'env') {
      idx += 1;
      const valueFlags = new Set(['-u', '--unset', '-C', '--chdir', '-P', '-a', '--argv0', '--block-signal', '--default-signal', '--ignore-signal']);
      const boolFlags = new Set(['-i', '--ignore-environment', '-0', '--null', '-v', '--debug', '-']);
      let splitTokens = null;
      while (idx < tokens.length) {
        const tokVal = tokens[idx].value;
        if (!tokens[idx].startsQuoted && /^[A-Za-z_][A-Za-z0-9_]*=/.test(tokens[idx].raw)) {
          idx += 1;
          continue;
        }
        if (!tokVal.startsWith('-')) break;
        idx += 1;
        if (tokVal === '--') break;
        if (tokVal === '-S' || tokVal === '--split-string') {
          if (idx < tokens.length) {
            splitTokens = tokenizeSegment(tokens[idx].value, shell);
            idx += 1;
          } else {
            unresolvedWrapper = true;
          }
          break;
        }
        if (tokVal.startsWith('--split-string=')) {
          splitTokens = tokenizeSegment(tokVal.slice('--split-string='.length), shell);
          break;
        }
        if (tokVal.startsWith('-S') && tokVal.length > 2) {
          splitTokens = tokenizeSegment(tokVal.slice(2), shell);
          break;
        }
        if (tokVal.startsWith('--') && tokVal.includes('=')) {
          const [name, val] = tokVal.split(/=(.*)/s);
          if (name === '--chdir') chdir = val;
          if (valueFlags.has(name)) continue;
          unresolvedWrapper = true;
          break;
        }
        if (valueFlags.has(tokVal)) {
          if (idx < tokens.length) {
            if (tokVal === '-C' || tokVal === '--chdir') chdir = tokens[idx].value;
            idx += 1;
          } else {
            unresolvedWrapper = true;
          }
          continue;
        }
        if (boolFlags.has(tokVal) || /^-[i0v]+$/.test(tokVal)) continue;
        unresolvedWrapper = true;
        break;
      }
      if (splitTokens) {
        tokens = [...splitTokens, ...tokens.slice(idx)];
        idx = 0;
      }
      continue;
    }

    if (base === 'nice' || base === 'timeout') {
      idx += 1;
      const valueFlags = base === 'nice'
        ? new Set(['-n', '--adjustment'])
        : new Set(['-k', '--kill-after', '-s', '--signal']);
      const boolFlags = base === 'nice'
        ? new Set([])
        : new Set(['--preserve-status', '--foreground', '-v', '--verbose']);
      while (idx < tokens.length && tokens[idx].value.startsWith('-')) {
        const flag = tokens[idx].value;
        idx += 1;
        if (flag === '--') break;
        if (flag.startsWith('--') && flag.includes('=')) {
          const name = flag.split('=')[0];
          if (valueFlags.has(name)) continue;
          unresolvedWrapper = true;
          break;
        }
        if (valueFlags.has(flag)) {
          if (idx < tokens.length) idx += 1;
          else unresolvedWrapper = true;
          continue;
        }
        if (base === 'nice' && /^-\d+$/.test(flag)) continue;
        if (boolFlags.has(flag)) continue;
        unresolvedWrapper = true;
        break;
      }
      if (base === 'timeout' && idx < tokens.length && /^\d+(?:\.\d+)?[smhd]?$/.test(tokens[idx].value)) {
        idx += 1;
      }
      continue;
    }

    if (base === 'setsid') {
      idx += 1;
      const boolFlags = new Set(['-c', '--ctty', '-f', '--fork', '-w', '--wait']);
      while (idx < tokens.length && tokens[idx].value.startsWith('-')) {
        const flag = tokens[idx].value;
        idx += 1;
        if (flag === '--') break;
        if (boolFlags.has(flag) || /^-[cfw]+$/.test(flag)) continue;
        unresolvedWrapper = true;
        break;
      }
      continue;
    }

    if (base === 'stdbuf') {
      idx += 1;
      const valueFlags = new Set(['-i', '--input', '-o', '--output', '-e', '--error']);
      while (idx < tokens.length && tokens[idx].value.startsWith('-')) {
        const flag = tokens[idx].value;
        idx += 1;
        if (flag === '--') break;
        if (flag.startsWith('--') && flag.includes('=')) {
          const name = flag.split('=')[0];
          if (valueFlags.has(name)) continue;
          unresolvedWrapper = true;
          break;
        }
        if (valueFlags.has(flag)) {
          if (idx < tokens.length) idx += 1;
          else unresolvedWrapper = true;
          continue;
        }
        if (/^-[ioe].+$/.test(flag)) continue;
        unresolvedWrapper = true;
        break;
      }
      continue;
    }

    if (base === 'ionice') {
      idx += 1;
      const valueFlags = new Set(['-c', '--class', '-n', '--classdata', '-p', '--pid', '-P', '--pgid', '-u', '--uid']);
      const boolFlags = new Set(['-t', '--ignore']);
      while (idx < tokens.length && tokens[idx].value.startsWith('-')) {
        const flag = tokens[idx].value;
        idx += 1;
        if (flag === '--') break;
        if (flag.startsWith('--') && flag.includes('=')) {
          const name = flag.split('=')[0];
          if (valueFlags.has(name)) continue;
          unresolvedWrapper = true;
          break;
        }
        if (valueFlags.has(flag)) {
          if (idx < tokens.length) idx += 1;
          else unresolvedWrapper = true;
          continue;
        }
        if (/^-[cnpPu].+$/.test(flag)) continue;
        if (boolFlags.has(flag)) continue;
        unresolvedWrapper = true;
        break;
      }
      continue;
    }

    if (base === 'flock') {
      idx += 1;
      const valueFlags = new Set(['-w', '--wait', '--timeout', '-E', '--conflict-exit-code']);
      const boolFlags = new Set(['-s', '--shared', '-x', '--exclusive', '-u', '--unlock', '-n', '--nb', '--nonblock', '-o', '--close', '-F', '--no-fork', '-v', '--verbose']);
      let cmdString = null;
      while (idx < tokens.length && tokens[idx].value.startsWith('-')) {
        const flag = tokens[idx].value;
        idx += 1;
        if (flag === '--') break;
        if (flag === '-c' || flag === '--command') {
          if (idx < tokens.length) cmdString = tokens[idx++].value;
          else unresolvedWrapper = true;
          break;
        }
        if (flag.startsWith('--command=')) {
          cmdString = flag.slice('--command='.length);
          break;
        }
        if (flag.startsWith('--') && flag.includes('=')) {
          const name = flag.split('=')[0];
          if (valueFlags.has(name)) continue;
          unresolvedWrapper = true;
          break;
        }
        if (valueFlags.has(flag)) {
          if (idx < tokens.length) idx += 1;
          else unresolvedWrapper = true;
          continue;
        }
        if (/^-[wE].+$/.test(flag)) continue;
        if (boolFlags.has(flag) || /^-[sxunoFv]+$/.test(flag)) continue;
        unresolvedWrapper = true;
        break;
      }
      // Consume positional lock file / directory / fd target
      if (cmdString === null && idx < tokens.length) {
        idx += 1;
        // Support `flock /tmp/x -c "rm -rf /"`
        if (idx < tokens.length && (tokens[idx].value === '-c' || tokens[idx].value === '--command')) {
          idx += 1;
          if (idx < tokens.length) cmdString = tokens[idx++].value;
          else unresolvedWrapper = true;
        } else if (idx < tokens.length && tokens[idx].value.startsWith('--command=')) {
          cmdString = tokens[idx++].value.slice('--command='.length);
        }
      }
      if (cmdString !== null) {
        tokens = [...tokenizeSegment(cmdString, shell), ...tokens.slice(idx)];
        idx = 0;
      }
      continue;
    }

    break;
  }

  return { tokens: tokens.slice(idx), unresolvedWrapper, readOnlyQuery, chdir };
}

function commandBasename(tok) {
  const s = normalizeSlash(tok).toLowerCase();
  const base = s.includes('/') ? s.slice(s.lastIndexOf('/') + 1) : s;
  return base.replace(/\.exe$/, '');
}

function isExplicitNativeBinary(cmdRaw) {
  const s = String(cmdRaw ?? '');
  return /\.exe$/i.test(s) || s.includes('/') || s.includes('\\');
}

// ---------------------------------------------------------------------------
// Target Classification: Catastrophic vs Safe Temp/Cache vs High-Risk
// ---------------------------------------------------------------------------

function getCurrentHomeNormalized() {
  try {
    const h = os.homedir();
    if (h) return normalizeLexicalPath(h, { windowsPaths: true }).replace(/\/+$/, '').toLowerCase();
  } catch {
    // ignore
  }
  return null;
}

function isCatastrophicDeleteTarget(rawTarget) {
  const trimmed = String(rawTarget ?? '').trim();
  if (!trimmed) return false;

  const s = normalizeSlash(trimmed);
  const lower = s.toLowerCase();

  // Exact root, wildcards at root, home dir spellings, dot/parent wipes
  if (
    s === '/' ||
    s === '//' ||
    /^\/+$/.test(s) ||
    /^\/(?:\.\*|[*?]+(?:\.[*?]+)*)$/.test(s) ||
    s === '.' ||
    s === './' ||
    s === '..' ||
    s === '../' ||
    s === '../..' ||
    s === '*' ||
    s === '*.*' ||
    s === './*' ||
    s === './*.*' ||
    s === '../*' ||
    s === '../*.*' ||
    s === '~' ||
    s === '~/' ||
    /^~\/(?:\.\*|[*?]+(?:\.[*?]+)*)$/.test(s) ||
    /^\$\{?HOME\}?(?:\/(?:\.\*|[*?]+(?:\.[*?]+)*)?)?$/i.test(s) ||
    /^\$env:(?:USERPROFILE|HOME|HOMEDRIVE|SYSTEMROOT|WINDIR)(?:\/(?:\.\*|[*?]+(?:\.[*?]+)*)?)?$/i.test(s) ||
    /^\$\{env:(?:USERPROFILE|HOME|HOMEDRIVE|SYSTEMROOT|WINDIR)\}(?:\/(?:\.\*|[*?]+(?:\.[*?]+)*)?)?$/i.test(s) ||
    /^%(?:USERPROFILE|SYSTEMROOT|WINDIR)%(?:\/(?:\.\*|[*?]+(?:\.[*?]+)*)?)?$/i.test(s)
  ) {
    return true;
  }

  // Windows drive root: C:\, C:/, C:\*, C:\*.*, C:, \
  if (/^[a-z]:(?:\/?(?:\.\*|[*?]+(?:\.[*?]+)*)?)?$/.test(lower) || trimmed === '\\') {
    return true;
  }

  // Normalize lexical path (stripping trailing total-wildcard globs like `/*`, `/*.*`, `/.*`)
  // to defeat /tmp/../../, /tmp/../etc, C:\Windows\*.*, C:\Program Files\*, etc.
  let withoutTrailingGlob = s.replace(/\/(?:\.\*|[*?]+(?:\.[*?]+)*)$/, '');
  if (!withoutTrailingGlob && s.startsWith('/')) withoutTrailingGlob = '/';
  const norm = normalizeLexicalPath(withoutTrailingGlob, { windowsPaths: true }).replace(/\/+$/, '') || '/';
  const normLower = norm.toLowerCase();

  if (normLower === '/' || normLower === '//' || normLower === '.' || normLower === '..') {
    return true;
  }
  if (POSIX_CRITICAL_ROOTS.has(normLower)) {
    return true;
  }
  // Absolute home directories: /home/<user>, /Users/<user>, C:/Users/<user>, or current os.homedir()
  if (/^\/(?:home|users)\/[^/]+$/.test(normLower)) {
    return true;
  }
  const currentHome = getCurrentHomeNormalized();
  if (currentHome && normLower === currentHome) {
    return true;
  }

  // Windows drive roots, critical dirs, or user profile roots after normalization
  const winDriveMatch = normLower.match(/^[a-z]:(?:\/(.*))?$/);
  if (winDriveMatch) {
    const afterDrive = (winDriveMatch[1] ?? '').replace(/\/+$/, '');
    if (!afterDrive || WINDOWS_CRITICAL_DIRS.has(afterDrive) || /^users\/[^/]+$/.test(afterDrive)) {
      return true;
    }
  }

  return false;
}

function getTrustedTempRoots() {
  const candidates = ['/tmp', '/var/tmp', '/private/tmp', 'C:/Windows/Temp', 'C:/Temp'];
  try {
    const sysTmp = os.tmpdir();
    if (sysTmp) {
      candidates.push(sysTmp);
      try {
        candidates.push(fs.realpathSync(sysTmp));
      } catch {
        // ignore
      }
    }
  } catch {
    // ignore
  }
  const normalized = [];
  for (const c of candidates) {
    const n = normalizeLexicalPath(c, { windowsPaths: true }).replace(/\/+$/, '');
    if (n && n !== '/') {
      normalized.push(n);
      try {
        if (fs.existsSync(c)) {
          const r = normalizeLexicalPath(fs.realpathSync(c), { windowsPaths: true }).replace(/\/+$/, '');
          if (r && r !== '/') normalized.push(r);
        }
      } catch {
        // ignore
      }
    }
  }
  return [...new Set(normalized)];
}

function isPathInsideAnyRoot(candidatePath, trustedRoots) {
  const normCand = normalizeLexicalPath(candidatePath, { windowsPaths: true }).replace(/\/+$/, '');
  for (const root of trustedRoots) {
    const ci = process.platform === 'win32' || hasWindowsDrive(root) || hasWindowsDrive(normCand);
    const cCmp = ci ? normCand.toLowerCase() : normCand;
    const rCmp = ci ? root.toLowerCase() : root;
    if (cCmp.startsWith(`${rCmp}/`)) return root;
  }
  return null;
}

function isTrustedTempRootValue(dirVal, trustedRoots) {
  if (typeof dirVal !== 'string' || !dirVal.trim()) return false;
  if (hasParentSegment(dirVal, { windowsPaths: true })) return false;
  if (isCatastrophicDeleteTarget(dirVal)) return false;
  const norm = normalizeLexicalPath(dirVal, { windowsPaths: true }).replace(/\/+$/, '');
  for (const root of trustedRoots) {
    const ci = process.platform === 'win32' || hasWindowsDrive(root) || hasWindowsDrive(norm);
    const nCmp = ci ? norm.toLowerCase() : norm;
    const rCmp = ci ? root.toLowerCase() : root;
    if (nCmp === rCmp || nCmp.startsWith(`${rCmp}/`)) return true;
  }
  // macOS per-user temp dirs under /var/folders or /private/var/folders
  if (/^\/(?:private\/)?var\/folders\/.+/.test(norm)) return true;
  // Windows per-user AppData/Local/Temp
  if (/^[a-z]:\/users\/[^/]+\/appdata\/local\/temp(?:\/.*)?$/i.test(norm)) return true;
  return false;
}

function verifyPhysicalContainment(baseDir, targetPath, trustedRoots, { windowsPaths = process.platform === 'win32' } = {}) {
  // If baseDir doesn't exist on this OS (e.g. checking /tmp on Windows), we can
  // only rely on lexical validation when no local symlink can be traversed.
  if (!fs.existsSync(baseDir)) return true;
  const phys = resolvePhysicalPath(baseDir, targetPath, { windowsPaths });
  if (!phys || phys.error || phys.danglingSymlink) return false;
  return Boolean(isPathInsideAnyRoot(phys.realTarget, trustedRoots));
}

function isSafeTempOrCacheTarget(rawTarget, { rootDir = process.cwd(), env = process.env } = {}) {
  const trimmed = String(rawTarget ?? '').trim();
  if (!trimmed) return false;
  if (isCatastrophicDeleteTarget(trimmed)) return false;

  const s = normalizeSlash(trimmed);
  if (s.split('/').includes('..')) return false;
  if (/[*?[\]`]/.test(s)) return false;

  const trustedTempRoots = getTrustedTempRoots();

  // 1. Literal OS temp roots (/tmp/..., /var/tmp/..., C:/Windows/Temp/..., C:/Temp/...)
  const literalTempPrefixes = [
    { re: /^(\/tmp)\/(.+)$/, root: '/tmp' },
    { re: /^(\/var\/tmp)\/(.+)$/, root: '/var/tmp' },
    { re: /^(\/private\/tmp)\/(.+)$/, root: '/private/tmp' },
    { re: /^([A-Za-z]:\/Windows\/Temp)\/(.+)$/i, root: null },
    { re: /^([A-Za-z]:\/Temp)\/(.+)$/i, root: null },
  ];
  for (const { re, root } of literalTempPrefixes) {
    const m = s.match(re);
    if (m) {
      const base = root ?? m[1];
      const sub = m[2].replace(/\/+$/, '');
      if (!sub || !SAFE_SUBPATH_RE.test(sub) || sub.split('/').includes('..')) return false;
      const fullPath = `${base}/${sub}`;
      return verifyPhysicalContainment(base, fullPath, trustedTempRoots, { windowsPaths: hasWindowsDrive(base) });
    }
  }

  // 2. Environment-variable temp paths ($TMPDIR, $env:TEMP, %TEMP%): MUST resolve
  // from actual environment and establish containment in a trusted temp root.
  const envTempPatterns = [
    { re: /^\$TMPDIR\/(.+)$/, varName: 'TMPDIR' },
    { re: /^\$\{TMPDIR\}\/(.+)$/, varName: 'TMPDIR' },
    { re: /^\$env:TEMP\/(.+)$/i, varName: 'TEMP' },
    { re: /^\$env:TMP\/(.+)$/i, varName: 'TMP' },
    { re: /^\$\{env:TEMP\}\/(.+)$/i, varName: 'TEMP' },
    { re: /^\$\{env:TMP\}\/(.+)$/i, varName: 'TMP' },
    { re: /^%TEMP%\/(.+)$/i, varName: 'TEMP' },
    { re: /^%TMP%\/(.+)$/i, varName: 'TMP' },
  ];
  for (const { re, varName } of envTempPatterns) {
    const m = s.match(re);
    if (m) {
      const sub = m[1].replace(/\/+$/, '');
      if (!sub || !SAFE_SUBPATH_RE.test(sub) || sub.split('/').includes('..')) return false;
      const envVal = env[varName] ?? (varName === 'TEMP' ? env.TMP : undefined);
      if (!envVal || !isTrustedTempRootValue(envVal, trustedTempRoots)) return false;
      const expandedBase = normalizeLexicalPath(envVal, { windowsPaths: true }).replace(/\/+$/, '');
      const fullPath = `${expandedBase}/${sub}`;
      const effectiveRoots = [...trustedTempRoots, expandedBase];
      try {
        if (fs.existsSync(envVal)) effectiveRoots.push(normalizeLexicalPath(fs.realpathSync(envVal), { windowsPaths: true }).replace(/\/+$/, ''));
      } catch {
        // ignore
      }
      return verifyPhysicalContainment(envVal, fullPath, effectiveRoots, { windowsPaths: hasWindowsDrive(expandedBase) });
    }
  }

  // 3. Relative disposable build-cache target (e.g. dist, ./node_modules, apps/web/.next)
  if (!isAbsoluteAny(s, { windowsPaths: true }) && !s.startsWith('~') && !s.includes('$') && !s.includes('%')) {
    const cleanRel = s.replace(/^(?:\.\/)+/, '').replace(/\/+$/, '');
    if (cleanRel && SAFE_SUBPATH_RE.test(cleanRel)) {
      const parts = cleanRel.split('/');
      if (SAFE_BUILD_CACHE_ROOTS.has(parts[0]) || SAFE_BUILD_CACHE_ROOTS.has(parts[parts.length - 1])) {
        // Ensure on-disk symlinks do not redirect the cache dir outside rootDir
        if (fs.existsSync(rootDir)) {
          const phys = resolvePhysicalPath(rootDir, cleanRel, { windowsPaths: process.platform === 'win32' });
          if (phys && (phys.error || phys.traversedSymlink || phys.danglingSymlink)) return false;
        }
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

const RAW_BLOCK_DEVICE_RE = /^\/dev\/(?:sd[a-z]\d*|hd[a-z]\d*|vd[a-z]\d*|nvme\d+n\d+(?:p\d+)?|disk\d+(?:s\d+)?|mmcblk\d+(?:p\d+)?|xvd[a-z]\d*)$/i;

function isRawBlockDevicePath(rawPath) {
  const s = normalizeSlash(String(rawPath ?? '').trim());
  if (!s.startsWith('/')) return false;
  return RAW_BLOCK_DEVICE_RE.test(path.posix.normalize(s));
}

function isFileWriteRedirect(tok, nextTok) {
  if (!tok?.isRedirect || !nextTok) return false;
  if (['>', '>>', '>|', '&>', '&>>', '<>'].includes(tok.value)) return true;
  if (tok.value === '>&') {
    const dest = nextTok.value.trim();
    // Distinguish fd duplication (`2>&1`, `>&2`, `>&-`) from Bash `>&file` shorthand
    return dest.length > 0 && !/^(?:\d+|-)$/.test(dest);
  }
  return false;
}

function checkRawDeviceRedirect(tokens) {
  for (let i = 0; i < tokens.length; i += 1) {
    const t = tokens[i];
    if (isFileWriteRedirect(t, tokens[i + 1])) {
      const dest = tokens[i + 1].value.trim();
      if (isRawBlockDevicePath(dest)) {
        return makeDecision('deny', 'DENY_RAW_DEVICE_WRITE', `Hard-blocked: direct write to raw block device "${dest}".`, { rule: 'raw-device-write' });
      }
    }
  }
  return null;
}

/**
 * Lightweight SQL lexer: strips /*...*\/, --..., #... comments and masks
 * single-quoted and dollar-quoted string literals so `DROP/**\/TABLE` is caught
 * while `SELECT 'DROP TABLE'` is NOT false-positived. Splits on `;`.
 */
function tokenizeSqlStatements(sql) {
  const statements = [];
  let cur = [];
  let i = 0;
  const len = sql.length;

  while (i < len) {
    const ch = sql[i];
    const next = sql[i + 1] ?? '';

    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }
    // Block comment /* ... */ (supports nesting)
    if (ch === '/' && next === '*') {
      let depth = 1;
      i += 2;
      while (i < len && depth > 0) {
        if (sql[i] === '/' && sql[i + 1] === '*') {
          depth += 1;
          i += 2;
        } else if (sql[i] === '*' && sql[i + 1] === '/') {
          depth -= 1;
          i += 2;
        } else {
          i += 1;
        }
      }
      continue;
    }
    // Line comment -- ... or # ...
    if ((ch === '-' && next === '-') || ch === '#') {
      while (i < len && sql[i] !== '\n') i += 1;
      continue;
    }
    // Single-quoted string literal
    if (ch === "'") {
      i += 1;
      while (i < len) {
        if (sql[i] === "'" && sql[i + 1] === "'") {
          i += 2;
          continue;
        }
        if (sql[i] === '\\' && i + 1 < len) {
          i += 2;
          continue;
        }
        if (sql[i] === "'") {
          i += 1;
          break;
        }
        i += 1;
      }
      cur.push({ kind: 'literal', value: '' });
      continue;
    }
    // PostgreSQL dollar-quoted literal $tag$...$tag$
    if (ch === '$') {
      const m = sql.slice(i).match(/^\$([A-Za-z_][A-Za-z0-9_]*)?\$/);
      if (m) {
        const tag = m[0];
        const end = sql.indexOf(tag, i + tag.length);
        i = end === -1 ? len : end + tag.length;
        cur.push({ kind: 'literal', value: '' });
        continue;
      }
    }
    // Quoted identifier ("foo", `foo`, [foo])
    if (ch === '"' || ch === '`' || ch === '[') {
      const close = ch === '[' ? ']' : ch;
      let ident = '';
      i += 1;
      while (i < len) {
        if (sql[i] === close && sql[i + 1] === close) {
          ident += close;
          i += 2;
          continue;
        }
        if (sql[i] === close) {
          i += 1;
          break;
        }
        ident += sql[i];
        i += 1;
      }
      cur.push({ kind: 'ident', value: ident });
      continue;
    }
    if (ch === ';') {
      if (cur.length > 0) {
        statements.push(cur);
        cur = [];
      }
      i += 1;
      continue;
    }
    if (/[A-Za-z0-9_.]/.test(ch)) {
      let word = '';
      while (i < len && /[A-Za-z0-9_.$]/.test(sql[i])) {
        word += sql[i];
        i += 1;
      }
      cur.push({ kind: 'word', value: word.toUpperCase() });
      continue;
    }
    i += 1;
  }

  if (cur.length > 0) statements.push(cur);
  return statements;
}

function evaluateSqlText(text) {
  const statements = tokenizeSqlStatements(String(text ?? ''));
  let worst = null;

  for (const stmt of statements) {
    const words = stmt.map((t) => (t.kind === 'word' ? t.value : t.kind === 'ident' ? '__IDENT__' : '__LIT__'));
    for (let i = 0; i < words.length; i += 1) {
      const w = words[i];
      if (w === 'DROP') {
        // Match DROP [TEMPORARY] DATABASE|SCHEMA|TABLE
        let nextIdx = i + 1;
        if (words[nextIdx] === 'TEMPORARY' || words[nextIdx] === 'TEMP') nextIdx += 1;
        if (['DATABASE', 'SCHEMA', 'TABLE'].includes(words[nextIdx])) {
          worst = stricter(
            worst,
            makeDecision('ask', 'ASK_SQL_DROP', 'High-risk database operation: DROP DATABASE/SCHEMA/TABLE requires confirmation.', { rule: 'sql-drop' }),
          );
        }
      } else if (w === 'TRUNCATE') {
        const nextTok = stmt[i + 1];
        if (nextTok && (nextTok.kind === 'word' || nextTok.kind === 'ident')) {
          worst = stricter(
            worst,
            makeDecision('ask', 'ASK_SQL_TRUNCATE', 'High-risk database operation: TRUNCATE requires confirmation.', { rule: 'sql-truncate' }),
          );
        }
      } else if (w === 'DELETE' && words[i + 1] === 'FROM' && i + 2 < stmt.length) {
        const hasWhere = words.slice(i + 2).includes('WHERE');
        if (!hasWhere) {
          worst = stricter(
            worst,
            makeDecision('ask', 'ASK_SQL_DELETE_NO_WHERE', 'High-risk database operation: DELETE FROM without WHERE clause requires confirmation.', { rule: 'sql-delete-unfiltered' }),
          );
        }
      } else if (w === 'FLUSHALL' || w === 'FLUSHDB') {
        worst = stricter(
          worst,
          makeDecision('ask', 'ASK_REDIS_FLUSH', 'High-risk Redis operation: FLUSHALL/FLUSHDB requires confirmation.', { rule: 'redis-flush' }),
        );
      }
    }
  }
  return worst;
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

// ---------------------------------------------------------------------------
// PowerShell Parameter & Array Helpers
// ---------------------------------------------------------------------------

/**
 * Splits a token on unquoted commas only (e.g. `dist,build` -> `['dist', 'build']`,
 * while `"dist,build"` stays `['dist,build']`).
 */
function splitUnquotedCommas(tok) {
  const raw = tok.raw;
  if (!raw.includes(',')) return [tok.value];
  const parts = [];
  let q = null;
  let cur = '';
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    const next = raw[i + 1] ?? '';
    if (q === "'") {
      if (ch === "'" && next === "'") {
        cur += "'";
        i += 1;
      } else if (ch === "'") {
        q = null;
      } else {
        cur += ch;
      }
      continue;
    }
    if (q === '"') {
      if (ch === '`' && next) {
        cur += next;
        i += 1;
      } else if (ch === '"') {
        q = null;
      } else {
        cur += ch;
      }
      continue;
    }
    if (ch === '`' && next) {
      cur += next;
      i += 1;
      continue;
    }
    if (ch === "'" || ch === '"') {
      q = ch;
      continue;
    }
    if (ch === ',') {
      if (cur.trim()) parts.push(cur.trim());
      cur = '';
      continue;
    }
    cur += ch;
  }
  if (cur.trim()) parts.push(cur.trim());
  return parts;
}

function parsePsBoolValue(rawVal) {
  const low = String(rawVal ?? '').trim().toLowerCase();
  if (low === '$false' || low === 'false' || low === '0') return false;
  // $true, true, 1, or dynamic expression ($flag) -> fail-closed true
  return true;
}

function psParamMatches(nameLower, fullNames, aliases = []) {
  if (aliases.includes(nameLower)) return true;
  if (!nameLower.startsWith('-') || nameLower.length < 2) return false;
  const stem = nameLower.slice(1);
  return fullNames.some((full) => full.startsWith(stem));
}

function stripRedirectionTokens(tokens) {
  const out = [];
  for (let i = 0; i < tokens.length; i += 1) {
    if (tokens[i].isRedirect) {
      if (i + 1 < tokens.length && !tokens[i + 1].isRedirect) i += 1;
      continue;
    }
    out.push(tokens[i]);
  }
  return out;
}

/**
 * Parses PowerShell cmdlet arguments, handling abbreviated parameter names,
 * colon-bound values (`-Recurse:$true`, `-Path:./src`), quoted commas vs
 * unquoted comma arrays, and value-bearing common parameters.
 */
function parsePowerShellCmdletArgs(rawArgs, { acceptFilePath = false } = {}) {
  const args = stripRedirectionTokens(rawArgs);
  const paths = [];
  const positional = [];
  const positionalGroups = [];
  let recurse = false;
  let force = false;
  let whatIf = false;
  let endOfFlags = false;
  let expectingCommaCont = false;
  let lastTargetList = null;

  const valueCommonParams = [
    'include', 'exclude', 'filter', 'credential', 'stream', 'encoding', 'delimiter',
    'value', 'inputobject', 'width', 'itemtype', 'name',
    'erroraction', 'errorvariable', 'warningaction', 'warningvariable',
    'informationaction', 'informationvariable', 'outvariable', 'outbuffer', 'pipelinevariable',
  ];
  const valueCommonAliases = ['-ea', '-ev', '-wa', '-wv', '-ia', '-iv', '-ov', '-ob', '-pv'];

  const appendTargetToken = (tok, into, group = null) => {
    const items = splitUnquotedCommas(tok);
    for (const item of items) {
      if (item && item !== ',') {
        into.push(item);
        if (group) group.push(item);
      }
    }
    expectingCommaCont = !tok.quoted && tok.raw.trimEnd().endsWith(',');
    lastTargetList = group ? { into, group } : { into, group: null };
  };

  for (let i = 0; i < args.length; i += 1) {
    const tok = args[i];
    const v = tok.value;

    if (!endOfFlags && v === '--') {
      endOfFlags = true;
      continue;
    }
    if (expectingCommaCont && !v.startsWith('-')) {
      const target = lastTargetList ?? { into: positional, group: positionalGroups[positionalGroups.length - 1] ?? null };
      appendTargetToken(tok, target.into, target.group);
      continue;
    }
    if (v === ',') {
      expectingCommaCont = true;
      continue;
    }

    if (!endOfFlags && v.startsWith('-') && v.length > 1 && !tok.startsQuoted) {
      const colonIdx = v.indexOf(':');
      const nameLower = (colonIdx >= 0 ? v.slice(0, colonIdx) : v).toLowerCase();
      const hasColon = colonIdx >= 0;
      const colonVal = hasColon ? v.slice(colonIdx + 1) : null;
      const colonRaw = hasColon ? tok.raw.slice(tok.raw.indexOf(':') + 1) : null;

      if (psParamMatches(nameLower, ['recurse'], ['-r'])) {
        recurse = hasColon ? parsePsBoolValue(colonVal) : true;
        continue;
      }
      if (psParamMatches(nameLower, ['force'], ['-fo'])) {
        force = hasColon ? parsePsBoolValue(colonVal) : true;
        continue;
      }
      if (psParamMatches(nameLower, ['whatif'], ['-wi'])) {
        whatIf = hasColon ? parsePsBoolValue(colonVal) : true;
        continue;
      }
      const pathFullNames = acceptFilePath ? ['path', 'literalpath', 'filepath'] : ['path', 'literalpath'];
      const pathAliases = acceptFilePath ? ['-p', '-lp', '-pspath', '-fp'] : ['-p', '-lp', '-pspath'];
      if (psParamMatches(nameLower, pathFullNames, pathAliases)) {
        if (hasColon) {
          if (colonVal) {
            appendTargetToken({ value: colonVal, raw: colonRaw ?? colonVal, quoted: tok.quoted }, paths);
          }
        } else if (i + 1 < args.length) {
          i += 1;
          appendTargetToken(args[i], paths);
        }
        continue;
      }
      if (psParamMatches(nameLower, valueCommonParams, valueCommonAliases)) {
        if (!hasColon && i + 1 < args.length) i += 1;
        continue;
      }
      // Other boolean switch (e.g. -Confirm, -Verbose, -NoNewline, -Append)
      continue;
    }

    const group = [];
    positionalGroups.push(group);
    appendTargetToken(tok, positional, group);
  }

  return { recurse, force, whatIf, paths, positional, positionalGroups };
}

// ---------------------------------------------------------------------------
// Individual Command Evaluators
// ---------------------------------------------------------------------------

function evaluateRmCommand(rawArgs, shell, ctx) {
  const args = stripRedirectionTokens(rawArgs);
  let recursive = false;
  let force = false;
  let noPreserveRoot = false;
  let unknownOption = null;
  let endOfFlags = false;
  const targets = [];

  const safeLongOpts = ['--dir', '--interactive', '--one-file-system', '--preserve-root', '--verbose', '--help', '--version'];

  for (const tok of args) {
    const v = tok.value;
    if (!endOfFlags && v === '--') {
      endOfFlags = true;
      continue;
    }
    if (!endOfFlags && v.startsWith('--') && v.length > 2) {
      const optName = v.split('=')[0];
      if ('--recursive'.startsWith(optName) && optName.length >= 3) {
        recursive = true;
      } else if ('--force'.startsWith(optName) && optName.length >= 3) {
        force = true;
      } else if ('--no-preserve-root'.startsWith(optName) && optName.length >= 4) {
        noPreserveRoot = true;
      } else if (!safeLongOpts.some((s) => s.startsWith(optName))) {
        unknownOption = v;
      }
      continue;
    }
    if (!endOfFlags && v.startsWith('-') && v.length > 1) {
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
      unknownOption = v;
      continue;
    }
    targets.push(v);
  }

  if (noPreserveRoot) {
    return makeDecision('deny', 'DENY_RM_NO_PRESERVE_ROOT', 'Hard-blocked: rm --no-preserve-root is catastrophic.', { rule: 'rm-no-preserve-root', shell });
  }

  for (const target of targets) {
    if (isCatastrophicDeleteTarget(target)) {
      return makeDecision('deny', 'DENY_RM_CATASTROPHIC', `Hard-blocked: rm targeting catastrophic path "${target}".`, { rule: 'rm-catastrophic-target', shell });
    }
  }

  if (unknownOption) {
    return makeDecision('ask', 'ASK_RM_UNKNOWN_OPTION', `Fail-closed: unrecognized rm option "${unknownOption}" requires confirmation.`, { rule: 'rm-unknown-option', shell });
  }

  if (recursive) {
    if (targets.length === 0) {
      return makeDecision('ask', 'ASK_RM_RECURSIVE', 'High-risk recursive delete with unresolved target requires confirmation.', { rule: 'rm-recursive', shell });
    }
    if (targets.every((t) => isSafeTempOrCacheTarget(t, ctx))) {
      return makeDecision('allow', 'ALLOW_SAFE_TEMP_OR_CACHE', 'Allowed: recursive cleanup limited to safe temp subdirectory or build cache.', { rule: 'safe-temp-exception', shell });
    }
    return makeDecision(
      'ask',
      force ? 'ASK_RM_RF' : 'ASK_RM_RECURSIVE',
      `High-risk recursive delete targeting [${targets.join(', ')}] requires confirmation.`,
      { rule: 'rm-recursive', shell },
    );
  }

  return null;
}

function evaluateRemoveItemCommand(rawArgs, shell, ctx) {
  const parsed = parsePowerShellCmdletArgs(rawArgs);
  if (parsed.whatIf) return null;

  const targets = parsed.paths.length > 0 ? parsed.paths : parsed.positional;

  // Catastrophic roots are ALWAYS hard-blocked even without -Recurse or -Force
  for (const target of targets) {
    if (isCatastrophicDeleteTarget(target)) {
      return makeDecision(
        'deny',
        'DENY_PS_REMOVE_ITEM_CATASTROPHIC',
        `Hard-blocked: Remove-Item targeting catastrophic path "${target}".`,
        { rule: 'ps-remove-item-catastrophic', shell },
      );
    }
  }

  if (parsed.recurse) {
    if (targets.length > 0 && targets.every((t) => isSafeTempOrCacheTarget(t, ctx))) {
      return makeDecision('allow', 'ALLOW_SAFE_TEMP_OR_CACHE', 'Allowed: PowerShell cleanup limited to safe temp subdirectory or build cache.', { rule: 'safe-temp-exception', shell });
    }
    return makeDecision(
      'ask',
      parsed.force ? 'ASK_PS_REMOVE_ITEM_RF' : 'ASK_PS_REMOVE_ITEM_RECURSIVE',
      `High-risk PowerShell Remove-Item -Recurse targeting [${targets.join(', ') || '<unspecified>'}] requires confirmation.`,
      { rule: 'ps-remove-item-recursive', shell },
    );
  }

  if (parsed.force) {
    return makeDecision(
      'ask',
      'ASK_PS_REMOVE_ITEM_FORCE',
      `High-risk PowerShell Remove-Item -Force targeting [${targets.join(', ') || '<unspecified>'}] requires confirmation.`,
      { rule: 'ps-remove-item-force', shell },
    );
  }

  return null;
}

function evaluateWinCmdDelete(cmd, rawArgs, shell, ctx) {
  const args = stripRedirectionTokens(rawArgs);
  const argVals = args.map((t) => t.value);
  const argLower = argVals.map((v) => v.toLowerCase());
  const isWinRecursive = argLower.includes('/s');
  const targets = argVals.filter((a) => !a.startsWith('/') && !a.startsWith('-'));

  for (const t of targets) {
    if (isCatastrophicDeleteTarget(t)) {
      return makeDecision('deny', 'DENY_WIN_DELETE_CATASTROPHIC', `Hard-blocked: Windows delete targeting "${t}".`, { rule: 'win-delete-catastrophic', shell });
    }
  }
  if (isWinRecursive) {
    if (targets.length > 0 && targets.every((t) => isSafeTempOrCacheTarget(t, ctx))) {
      return makeDecision('allow', 'ALLOW_SAFE_TEMP_OR_CACHE', 'Allowed: Windows cleanup limited to safe temp subdirectory or build cache.', { rule: 'safe-temp-exception', shell });
    }
    return makeDecision('ask', 'ASK_WIN_DELETE_RECURSIVE', `High-risk recursive delete (${cmd} /s) requires confirmation.`, { rule: 'win-delete-recursive', shell });
  }
  return null;
}

function evaluateGitCommand(rawArgs, shell) {
  const args = stripRedirectionTokens(rawArgs);
  const gitConfigs = new Map();
  let idx = 0;

  // Parse global git options before subcommand (e.g. git -C dir -c k=v <subcmd>)
  while (idx < args.length && args[idx].value.startsWith('-')) {
    const flag = args[idx].value;
    idx += 1;
    if (flag === '-c' && idx < args.length) {
      const kv = args[idx].value;
      idx += 1;
      const eq = kv.indexOf('=');
      if (eq > 0) gitConfigs.set(kv.slice(0, eq).toLowerCase(), kv.slice(eq + 1).toLowerCase());
      continue;
    }
    if (flag.startsWith('-c') && flag.includes('=')) {
      const kv = flag.slice(2);
      const eq = kv.indexOf('=');
      if (eq > 0) gitConfigs.set(kv.slice(0, eq).toLowerCase(), kv.slice(eq + 1).toLowerCase());
      continue;
    }
    if (['-C', '--git-dir', '--work-tree', '--namespace', '--super-prefix', '--config-env'].includes(flag) && idx < args.length) {
      idx += 1;
    }
  }
  if (idx >= args.length) return null;
  const sub = args[idx].value.toLowerCase();
  const rest = args.slice(idx + 1).map((t) => t.value);

  // Split options before `--` and positional/pathspecs after `--`
  const ddIdx = rest.indexOf('--');
  const optPart = ddIdx >= 0 ? rest.slice(0, ddIdx) : rest;
  const afterDd = ddIdx >= 0 ? rest.slice(ddIdx + 1) : [];

  if (optPart.includes('--help') || optPart.includes('-h')) return null;

  if (sub === 'push') {
    let dryRun = false;
    let hasForce = false;
    let hasMirror = false;
    let hasDelete = false;
    const positional = [...afterDd];

    for (const a of optPart) {
      if (a === '--dry-run' || a === '-n') {
        dryRun = true;
      } else if (a === '--no-dry-run') {
        dryRun = false;
      } else if (
        a === '-f' ||
        a === '--force' ||
        a.startsWith('--force-with-lease') ||
        a.startsWith('--force-if-includes') ||
        (/^-[a-zA-Z]+$/.test(a) && a.includes('f'))
      ) {
        hasForce = true;
      } else if (a === '--no-force' || a === '--no-force-with-lease') {
        hasForce = false;
      } else if (a === '--mirror') {
        hasMirror = true;
      } else if (a === '--delete' || a === '-d' || (/^-[a-zA-Z]+$/.test(a) && a.includes('d'))) {
        hasDelete = true;
      } else if (!a.startsWith('-')) {
        positional.push(a);
      }
    }

    if (dryRun) return null;
    if (hasForce || positional.some((a) => a.startsWith('+') && a.length > 1 && !a.startsWith('+-'))) {
      return makeDecision('ask', 'ASK_GIT_FORCE_PUSH', 'High-risk Git command: force push rewrites remote history and requires confirmation.', { rule: 'git-force-push', shell });
    }
    if (hasMirror) {
      return makeDecision('ask', 'ASK_GIT_MIRROR_PUSH', 'High-risk Git command: git push --mirror force-updates and prunes remote refs.', { rule: 'git-mirror-push', shell });
    }
    if (hasDelete || positional.some((a) => /^:[^/]/.test(a))) {
      return makeDecision('ask', 'ASK_GIT_DELETE_REMOTE', 'High-risk Git command: deleting a remote branch/tag requires confirmation.', { rule: 'git-push-delete', shell });
    }
    return null;
  }

  if (sub === 'reset') {
    if (optPart.includes('--hard')) {
      return makeDecision('ask', 'ASK_GIT_RESET_HARD', 'High-risk Git command: git reset --hard discards uncommitted work and requires confirmation.', { rule: 'git-reset-hard', shell });
    }
    return null;
  }

  if (sub === 'clean') {
    let dryRun = false;
    let hasForce = false;
    let hasInteractive = false;

    for (const a of optPart) {
      if (a === '--dry-run' || (/^-[a-zA-Z]+$/.test(a) && a.includes('n'))) {
        dryRun = true;
      } else if (a === '--no-dry-run') {
        dryRun = false;
      } else if (a === '--force' || (/^-[a-zA-Z]+$/.test(a) && a.includes('f'))) {
        hasForce = true;
      } else if (a === '--interactive' || (/^-[a-zA-Z]+$/.test(a) && a.includes('i'))) {
        hasInteractive = true;
      }
    }

    if (dryRun) return null;
    const reqForceCfg = gitConfigs.get('clean.requireforce');
    const requireForceDisabled = reqForceCfg === 'false' || reqForceCfg === '0' || reqForceCfg === 'no' || reqForceCfg === 'off';
    if (hasForce || requireForceDisabled || (!hasInteractive && optPart.length > 0)) {
      return makeDecision('ask', 'ASK_GIT_CLEAN', 'High-risk Git command: git clean permanently deletes untracked files and requires confirmation.', { rule: 'git-clean', shell });
    }
    return null;
  }

  if (sub === 'checkout') {
    const targets = ddIdx >= 0 ? afterDd : optPart.filter((a) => !a.startsWith('-'));
    if (targets.includes('.') || targets.includes('./') || targets.includes(':/')) {
      return makeDecision('ask', 'ASK_GIT_DISCARD', 'High-risk Git command: git checkout . discards local working-tree changes and requires confirmation.', { rule: 'git-discard', shell });
    }
    return null;
  }

  if (sub === 'restore') {
    let staged = false;
    let worktree = false;
    const positional = [...afterDd];
    for (let i = 0; i < optPart.length; i += 1) {
      const a = optPart[i];
      if (a === '--staged' || a === '-S' || (/^-[a-zA-Z]+$/.test(a) && a.includes('S'))) staged = true;
      else if (a === '--worktree' || a === '-W' || (/^-[a-zA-Z]+$/.test(a) && a.includes('W'))) worktree = true;
      else if (['-s', '--source', '--conflict'].includes(a) && i + 1 < optPart.length) i += 1;
      else if (!a.startsWith('-')) positional.push(a);
    }
    // By Git rules, omitting both --staged and --worktree defaults to updating the worktree.
    const updatesWorktree = worktree || !staged;
    if (updatesWorktree && (positional.includes('.') || positional.includes('./') || positional.includes(':/'))) {
      return makeDecision('ask', 'ASK_GIT_DISCARD', 'High-risk Git command: git restore updates/discards local working-tree changes and requires confirmation.', { rule: 'git-discard', shell });
    }
    return null;
  }

  if (sub === 'branch') {
    let hasDelete = false;
    let hasForce = false;
    let hasUpperD = false;
    for (const a of optPart) {
      if (a === '-D' || (/^-[a-zA-Z]+$/.test(a) && a.includes('D'))) hasUpperD = true;
      if (a === '-d' || a === '--delete' || (/^-[a-zA-Z]+$/.test(a) && a.includes('d'))) hasDelete = true;
      if (a === '-f' || a === '--force' || (/^-[a-zA-Z]+$/.test(a) && a.includes('f'))) hasForce = true;
      if (a === '--no-force') hasForce = false;
    }
    if (hasUpperD || (hasDelete && hasForce)) {
      return makeDecision('ask', 'ASK_GIT_BRANCH_FORCE_DELETE', 'High-risk Git command: force-deleting a branch requires confirmation.', { rule: 'git-branch-force-delete', shell });
    }
    return null;
  }

  if (sub === 'stash' && (optPart[0] === 'drop' || optPart[0] === 'clear')) {
    return makeDecision('ask', 'ASK_GIT_STASH_DESTRUCTIVE', `High-risk Git command: git stash ${optPart[0]} permanently removes stashed changes.`, { rule: 'git-stash-destructive', shell });
  }

  if (sub === 'filter-branch' || sub === 'filter-repo') {
    return makeDecision('ask', 'ASK_GIT_REWRITE_HISTORY', `High-risk Git command: git ${sub} rewrites repository history.`, { rule: 'git-history-rewrite', shell });
  }

  return null;
}

function isReadOnlyDiskTool(cmd, argVals) {
  if (argVals.length === 0) return false;
  const nonEmpty = argVals.filter((a) => a.length > 0);
  if (nonEmpty.some((a) => a === '-h' || a === '--help' || a === '-v' || a === '-V' || a === '--version' || a === '-?')) {
    return true;
  }
  if (cmd === 'fdisk') {
    return nonEmpty.some((a) => a === '-l' || a === '--list' || a === '-s' || a === '--getsz');
  }
  if (cmd === 'parted') {
    const mutators = new Set(['mklabel', 'mktable', 'mkpart', 'rm', 'resizepart', 'set', 'toggle', 'name', 'rescue']);
    if (nonEmpty.some((a) => mutators.has(a.toLowerCase()))) return false;
    return nonEmpty.some((a) => a === '-l' || a === '--list' || a.toLowerCase() === 'print');
  }
  if (cmd === 'sgdisk') {
    const flags = nonEmpty.filter((a) => a.startsWith('-'));
    return flags.length > 0 && flags.every((a) => ['-p', '--print', '-v', '--verify', '-i', '--info'].includes(a));
  }
  if (cmd === 'gdisk') {
    return nonEmpty.includes('-l');
  }
  return false;
}

function extractDbClientSqlPayloads(cmd, rawArgs, heredocs) {
  const args = stripRedirectionTokens(rawArgs);
  const sqlStrings = [];
  let hasExternalFile = false;

  // Include heredoc bodies and here-string tokens (<<<)
  for (const hd of heredocs) {
    if (hd.body) sqlStrings.push(hd.body);
  }
  for (let i = 0; i < rawArgs.length; i += 1) {
    if (rawArgs[i].isRedirect && rawArgs[i].value === '<<<' && i + 1 < rawArgs.length) {
      sqlStrings.push(rawArgs[i + 1].value);
    }
  }

  if (cmd === 'redis-cli') {
    const positional = [];
    const valFlags = new Set(['-h', '-p', '-s', '-a', '--pass', '--user', '-n', '-r', '-i', '-d', '-x']);
    for (let i = 0; i < args.length; i += 1) {
      const a = args[i].value;
      if (valFlags.has(a) && i + 1 < args.length) {
        i += 1;
        continue;
      }
      if (a.startsWith('-')) continue;
      positional.push(a);
    }
    if (positional.length > 0) sqlStrings.push(positional.join(' '));
    return { sqlStrings, hasExternalFile };
  }

  if (cmd === 'sqlite3') {
    const positional = [];
    const valFlags = new Set(['-init', '-separator', '-newline', '-nullvalue']);
    for (let i = 0; i < args.length; i += 1) {
      const a = args[i].value;
      if (a === '-cmd' && i + 1 < args.length) {
        sqlStrings.push(args[++i].value);
        continue;
      }
      if (valFlags.has(a) && i + 1 < args.length) {
        i += 1;
        continue;
      }
      if (a.startsWith('-')) continue;
      positional.push(a);
    }
    // sqlite3 <db> <sql...>
    for (const s of positional.slice(1)) sqlStrings.push(s);
    return { sqlStrings, hasExternalFile };
  }

  if (cmd === 'mongosh' || cmd === 'mongo') {
    for (let i = 0; i < args.length; i += 1) {
      const a = args[i].value;
      if (a === '--eval' && i + 1 < args.length) sqlStrings.push(args[++i].value);
      else if (a.startsWith('--eval=')) sqlStrings.push(a.slice('--eval='.length));
      else if ((a === '-f' || a === '--file') && i + 1 < args.length) {
        hasExternalFile = true;
        i += 1;
      }
    }
    return { sqlStrings, hasExternalFile };
  }

  // psql, mysql, mariadb, sqlcmd, clickhouse-client, cockroach
  const inlineFlags = new Set(['-c', '--command', '-e', '--execute', '-q', '-Q', '--query']);
  const fileFlags = new Set(['-f', '--file', '-i', '--input-file']);

  for (let i = 0; i < args.length; i += 1) {
    const a = args[i].value;
    if (a.startsWith('--') && a.includes('=')) {
      const [name, val] = a.split(/=(.*)/s);
      if (inlineFlags.has(name)) sqlStrings.push(val);
      else if (fileFlags.has(name)) hasExternalFile = true;
      continue;
    }
    if (inlineFlags.has(a) && i + 1 < args.length) {
      sqlStrings.push(args[++i].value);
      continue;
    }
    if (fileFlags.has(a) && i + 1 < args.length) {
      hasExternalFile = true;
      i += 1;
      continue;
    }
  }

  return { sqlStrings, hasExternalFile };
}

function evaluateFindCommand(rawArgs, shell, depth, ctx) {
  const args = stripRedirectionTokens(rawArgs);
  const argVals = args.map((t) => t.value);
  let i = 0;
  // Skip leading find global flags: -H, -L, -P, -D <opt>, -O<n>
  while (i < argVals.length) {
    const a = argVals[i];
    if (a === '-H' || a === '-L' || a === '-P' || /^-O\d$/.test(a)) {
      i += 1;
      continue;
    }
    if (a === '-D' && i + 1 < argVals.length) {
      i += 2;
      continue;
    }
    break;
  }

  const startPaths = [];
  while (i < argVals.length) {
    const a = argVals[i];
    if (a.startsWith('-') || a === '(' || a === '!' || a === ',') break;
    startPaths.push(a);
    i += 1;
  }
  // Implicit starting directory when none given (e.g. `find -delete`) is `.`
  if (startPaths.length === 0) startPaths.push('.');

  let hasDelete = false;
  let worstInner = null;

  for (let j = i; j < args.length; j += 1) {
    const a = args[j].value;
    if (a === '-delete') {
      hasDelete = true;
      continue;
    }
    if (['-exec', '-execdir', '-ok', '-okdir'].includes(a)) {
      const execTokens = [];
      j += 1;
      while (j < args.length && args[j].value !== ';' && args[j].value !== '+') {
        execTokens.push(args[j]);
        j += 1;
      }
      if (execTokens.length > 0) {
        const stripped = stripLeadingWrappers(execTokens, shell);
        const execCmd = stripped.tokens.length > 0 ? commandBasename(stripped.tokens[0].value) : '';
        if (['rm', 'unlink', 'rmdir', 'shred', 'remove-item', 'del', 'erase'].includes(execCmd)) {
          hasDelete = true;
        }
        const innerDec = evaluateTokenVector(execTokens, shell, depth + 1, [], ctx);
        worstInner = stricter(worstInner, innerDec);
      }
    }
  }

  let worst = worstInner;
  if (hasDelete) {
    for (const root of startPaths) {
      if (isCatastrophicDeleteTarget(root)) {
        return makeDecision('deny', 'DENY_FIND_DELETE_CATASTROPHIC', `Hard-blocked: find delete targeting catastrophic path "${root}".`, { rule: 'find-delete-catastrophic', shell });
      }
    }
    worst = stricter(
      worst,
      makeDecision('ask', 'ASK_FIND_DELETE', 'High-risk command: find with -delete or destructive -exec requires confirmation.', { rule: 'find-delete', shell }),
    );
  }
  return worst;
}

function evaluateXargsCommand(rawArgs, shell, depth, ctx) {
  const args = stripRedirectionTokens(rawArgs);
  const valFlags = new Set([
    '-n', '-L', '-l', '-P', '-I', '-i', '-s', '-E', '-e', '-d', '-a',
    '--max-args', '--max-lines', '--max-procs', '--replace', '--max-chars',
    '--eof', '--delimiter', '--arg-file', '--process-slot-var',
  ]);

  let i = 0;
  while (i < args.length) {
    const v = args[i].value;
    if (v === '--') {
      i += 1;
      break;
    }
    if (!v.startsWith('-')) break;
    i += 1;
    if (v.startsWith('--') && v.includes('=')) continue;
    if (valFlags.has(v)) {
      if (i < args.length) i += 1;
      continue;
    }
    // Attached short value flags like -n1, -P4, -I{}
    if (/^-[nLlPIisEeda].+$/.test(v)) continue;
  }

  if (i >= args.length) return null;
  const subTokens = args.slice(i);
  const stripped = stripLeadingWrappers(subTokens, shell);
  if (stripped.unresolvedWrapper) {
    return makeDecision('ask', 'ASK_UNRESOLVED_WRAPPER', 'Fail-closed: unable to resolve wrapper inside xargs.', { rule: 'unresolved-wrapper', shell });
  }
  if (stripped.tokens.length === 0) return null;
  const subCmd = commandBasename(stripped.tokens[0].value);
  const innerDecision = evaluateTokenVector(subTokens, shell, depth + 1, [], ctx);
  if (['rm', 'remove-item', 'ri', 'del', 'erase', 'shred', 'unlink', 'rmdir'].includes(subCmd)) {
    return stricter(
      innerDecision,
      makeDecision('ask', 'ASK_XARGS_DELETE', `High-risk command: xargs invoking ${subCmd} requires confirmation.`, { rule: 'xargs-delete', shell }),
    );
  }
  return innerDecision;
}

function evaluateTokenVector(rawTokens, shell, depth, heredocs = [], ctx = {}) {
  if (depth > MAX_NESTING_DEPTH) {
    return makeDecision('ask', 'FAIL_CLOSED_MAX_DEPTH', 'Fail-closed: nested command depth exceeded safe analysis limit.', { shell });
  }

  const rawDev = checkRawDeviceRedirect(rawTokens);
  if (rawDev) return rawDev;

  const { tokens, unresolvedWrapper, readOnlyQuery } = stripLeadingWrappers(rawTokens, shell);
  if (readOnlyQuery) return null;
  if (unresolvedWrapper) {
    return makeDecision('ask', 'ASK_UNRESOLVED_WRAPPER', 'Fail-closed: unable to determine wrapped executable safely.', { rule: 'unresolved-wrapper', shell });
  }
  if (tokens.length === 0) return null;

  const cmdRaw = tokens[0].value;
  const cmd = commandBasename(cmdRaw);
  const args = tokens.slice(1);
  const cleanArgs = stripRedirectionTokens(args);
  const argVals = cleanArgs.map((t) => t.value);
  const argLower = argVals.map((v) => v.toLowerCase());

  // 1. Nested shells & eval / Invoke-Expression
  if (['bash', 'sh', 'zsh', 'dash', 'ksh', 'ash'].includes(cmd)) {
    for (let i = 0; i < cleanArgs.length; i += 1) {
      const a = cleanArgs[i].value;
      if (a === '--') break;
      if (a === '-c' || (/^-[a-zA-Z]+$/.test(a) && a.includes('c'))) {
        if (i + 1 < cleanArgs.length) {
          return evaluateCommandInternal(cleanArgs[i + 1].value, 'bash', depth + 1, ctx);
        }
        return makeDecision('ask', 'ASK_NESTED_SHELL_UNRESOLVED', `Nested shell "${cmd} ${a}" has no inspectable command payload.`, { rule: 'nested-shell', shell });
      }
    }
  }

  if (['pwsh', 'powershell'].includes(cmd)) {
    for (let i = 0; i < cleanArgs.length; i += 1) {
      const a = cleanArgs[i].value.toLowerCase();
      if (['-c', '-command', '-cmd'].includes(a)) {
        if (i + 1 < cleanArgs.length) {
          const inner = cleanArgs.slice(i + 1).map((t) => t.value).join(' ');
          return evaluateCommandInternal(inner, 'powershell', depth + 1, ctx);
        }
        return makeDecision('ask', 'ASK_PS_UNRESOLVED', 'PowerShell -Command has no inspectable payload.', { rule: 'nested-powershell', shell: 'powershell' });
      }
      if (['-enc', '-encodedcommand', '-ec', '-e'].includes(a)) {
        if (i + 1 < cleanArgs.length) {
          const decoded = decodePsEncodedCommand(cleanArgs[i + 1].value);
          if (decoded) {
            return evaluateCommandInternal(decoded, 'powershell', depth + 1, ctx);
          }
        }
        return makeDecision('ask', 'ASK_PS_ENCODED_COMMAND', 'Fail-closed: PowerShell -EncodedCommand could not be decoded for inspection.', { rule: 'ps-encoded-command', shell: 'powershell' });
      }
    }
  }

  if (cmd === 'cmd') {
    for (let i = 0; i < cleanArgs.length; i += 1) {
      const a = cleanArgs[i].value.toLowerCase();
      if (a === '/c' || a === '/k') {
        if (i + 1 < cleanArgs.length) {
          return evaluateCommandInternal(cleanArgs.slice(i + 1).map((t) => t.value).join(' '), 'cmd', depth + 1, ctx);
        }
      }
    }
  }

  if (cmd === 'eval' || cmd === 'invoke-expression' || cmd === 'iex') {
    if (cleanArgs.length > 0 && cleanArgs.every((t) => !t.value.includes('$') || t.raw.startsWith("'"))) {
      return evaluateCommandInternal(argVals.join(' '), shell, depth + 1, ctx);
    }
    return makeDecision('ask', 'ASK_DYNAMIC_EVAL', `High-risk dynamic evaluation (${cmdRaw}) requires confirmation.`, { rule: 'dynamic-eval', shell });
  }

  // 2. Destructive filesystem commands (POSIX + PowerShell + Windows cmd)
  if (cmd === 'rm') {
    if (isExplicitNativeBinary(cmdRaw)) {
      return evaluateRmCommand(args, 'bash', ctx);
    }
    const hasGnuLong = argLower.some((a) => a.startsWith('--') && a.length > 2);
    const hasPsStyle = argLower.some((a) => /^-(?:rec|recurse|fo|force|path|literalpath|whatif)(?::|$)/.test(a));
    if (hasGnuLong && !hasPsStyle) {
      return evaluateRmCommand(args, 'bash', ctx);
    }
    const isPsCall = shell === 'powershell' || hasPsStyle;
    return isPsCall ? evaluateRemoveItemCommand(args, 'powershell', ctx) : evaluateRmCommand(args, shell, ctx);
  }

  if (cmd === 'remove-item' || cmd === 'ri') {
    return evaluateRemoveItemCommand(args, 'powershell', ctx);
  }

  if (['del', 'erase', 'rd', 'rmdir'].includes(cmd)) {
    const hasCmdSwitch = argLower.some((a) => /^\/[sqfpa]$/.test(a));
    if (shell === 'cmd' || hasCmdSwitch) {
      return evaluateWinCmdDelete(cmd, args, shell, ctx);
    }
    const hasPsFlags = argLower.some((a) => /^-(?:rec|recurse|fo|force|path|literalpath|whatif)(?::|$)/.test(a));
    if (shell === 'powershell' || hasPsFlags) {
      return evaluateRemoveItemCommand(args, 'powershell', ctx);
    }
    return evaluateWinCmdDelete(cmd, args, shell, ctx);
  }

  if (cmd === 'clear-content' || cmd === 'clc') {
    const parsed = parsePowerShellCmdletArgs(args);
    if (parsed.whatIf) return null;
    const targets = parsed.paths.length > 0 ? parsed.paths : parsed.positional;
    if (targets.some((t) => isCatastrophicDeleteTarget(t))) {
      return makeDecision('deny', 'DENY_PS_CLEAR_CONTENT_CATASTROPHIC', 'Hard-blocked: Clear-Content targeting system or root path.', { rule: 'ps-clear-content-catastrophic', shell: 'powershell' });
    }
    if (targets.length > 0 && targets.every((t) => isSafeTempOrCacheTarget(t, ctx))) {
      return makeDecision('allow', 'ALLOW_SAFE_TEMP_OR_CACHE', 'Allowed: Clear-Content limited to safe temp path.', { rule: 'safe-temp-exception', shell: 'powershell' });
    }
    return makeDecision('ask', 'ASK_PS_CLEAR_CONTENT', `High-risk PowerShell Clear-Content truncates file contents (${targets.join(', ') || '<unspecified>'}) and requires confirmation.`, { rule: 'ps-clear-content', shell: 'powershell' });
  }

  // 3. Disk / Partition / Filesystem formatting (Hard Deny, allowing read-only inspection modes)
  if (['fdisk', 'parted', 'gdisk', 'sgdisk'].includes(cmd)) {
    if (isReadOnlyDiskTool(cmd, argVals)) return null;
    return makeDecision('deny', 'DENY_DISK_DESTRUCTION', `Hard-blocked: disk or partition modification command "${cmdRaw}".`, { rule: 'disk-destruction', shell });
  }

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
    cmd === 'blkdiscard'
  ) {
    return makeDecision('deny', 'DENY_DISK_DESTRUCTION', `Hard-blocked: disk or partition destruction command "${cmdRaw}".`, { rule: 'disk-destruction', shell });
  }

  if (cmd === 'format' && argVals.some((a) => /^[A-Za-z]:$/.test(a))) {
    return makeDecision('deny', 'DENY_DISK_FORMAT', 'Hard-blocked: formatting a drive volume.', { rule: 'disk-destruction', shell });
  }

  if (cmd === 'dd') {
    const ofArg = argVals.find((a) => a.toLowerCase().startsWith('of='));
    if (ofArg && isRawBlockDevicePath(ofArg.slice(3))) {
      return makeDecision('deny', 'DENY_DD_RAW_DEVICE', `Hard-blocked: dd writing directly to raw block device (${ofArg}).`, { rule: 'dd-raw-device', shell });
    }
  }

  if (cmd === 'shred') {
    if (argVals.some((a) => isRawBlockDevicePath(a) || path.posix.normalize(normalizeSlash(a)).startsWith('/dev/') || isCatastrophicDeleteTarget(a))) {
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

  // 5. find -delete / find -exec
  if (cmd === 'find') {
    return evaluateFindCommand(args, shell, depth, ctx);
  }

  // 6. xargs
  if (cmd === 'xargs') {
    return evaluateXargsCommand(args, shell, depth, ctx);
  }

  // 7. Destructive Git operations
  if (cmd === 'git') {
    return evaluateGitCommand(args, shell);
  }

  // 8. Database clients (extract SQL-bearing args separately + heredocs + -f)
  if (['psql', 'mysql', 'mariadb', 'sqlite3', 'sqlcmd', 'mongosh', 'mongo', 'redis-cli', 'clickhouse-client', 'cockroach'].includes(cmd)) {
    const { sqlStrings, hasExternalFile } = extractDbClientSqlPayloads(cmd, args, heredocs);
    let worstSql = null;
    for (const s of sqlStrings) {
      const dec = evaluateSqlText(s);
      if (dec) worstSql = stricter(worstSql, { ...dec, shell });
    }
    if (hasExternalFile) {
      worstSql = stricter(
        worstSql,
        makeDecision('ask', 'ASK_SQL_FILE_EXEC', `High-risk database operation: ${cmd} executing external SQL file requires confirmation.`, { rule: 'sql-file-exec', shell }),
      );
    }
    if (worstSql) return worstSql;
  }

  // 9. Kubernetes / Terraform / Docker / Cloud destructive operations
  if (cmd === 'kubectl' || cmd === 'oc') {
    // Skip global flags to find subcommand
    const globalValFlags = new Set(['-n', '--namespace', '--context', '--kubeconfig', '--cluster', '--user', '-s', '--server']);
    let kIdx = 0;
    while (kIdx < cleanArgs.length && cleanArgs[kIdx].value.startsWith('-')) {
      const f = cleanArgs[kIdx].value;
      kIdx += 1;
      if (globalValFlags.has(f) && kIdx < cleanArgs.length) kIdx += 1;
    }
    const kSub = cleanArgs[kIdx]?.value.toLowerCase() ?? '';
    if (kSub === 'delete') {
      return makeDecision('ask', 'ASK_KUBECTL_DELETE', 'High-risk infrastructure command: kubectl delete requires confirmation.', { rule: 'kubectl-delete', shell });
    }
    if (kSub === 'exec') {
      const execArgs = cleanArgs.slice(kIdx + 1);
      const dd = execArgs.findIndex((t) => t.value === '--');
      if (dd >= 0 && dd + 1 < execArgs.length) {
        // Inspect inner token vector directly so quoted scripts are never flattened!
        return evaluateTokenVector(execArgs.slice(dd + 1), 'auto', depth + 1, [], ctx);
      }
      // Also support `kubectl exec [-it] [-c ctr] <pod> <cmd...>` without `--`
      let eIdx = 0;
      const execValFlags = new Set(['-c', '--container', '-n', '--namespace', '--pod-running-timeout']);
      while (eIdx < execArgs.length && execArgs[eIdx].value.startsWith('-')) {
        const f = execArgs[eIdx].value;
        eIdx += 1;
        if (execValFlags.has(f) && eIdx < execArgs.length) eIdx += 1;
      }
      if (eIdx + 1 < execArgs.length) {
        return evaluateTokenVector(execArgs.slice(eIdx + 1), 'auto', depth + 1, [], ctx);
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
      while (i < cleanArgs.length && cleanArgs[i].value.startsWith('-')) {
        const flag = cleanArgs[i].value;
        i += 1;
        if (['-u', '--user', '-w', '--workdir', '-e', '--env', '--env-file'].includes(flag) && i < cleanArgs.length) i += 1;
      }
      // Skip container name, then inspect inner token vector directly
      if (i + 1 < cleanArgs.length) {
        return evaluateTokenVector(cleanArgs.slice(i + 1), 'auto', depth + 1, [], ctx);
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

function evaluateSegment(segObj, shell, depth, ctx) {
  const tokens = tokenizeSegment(segObj.text, shell);
  return evaluateTokenVector(tokens, shell, depth, segObj.heredocs ?? [], ctx);
}

const REMOTE_PRODUCERS = new Set(['curl', 'wget', 'fetch', 'irm', 'invoke-restmethod', 'iwr', 'invoke-webrequest']);
const INTERPRETER_SINKS = new Set(['sh', 'bash', 'zsh', 'dash', 'ksh', 'pwsh', 'powershell', 'iex', 'invoke-expression']);
const DB_CLIENT_SINKS = new Set(['psql', 'mysql', 'mariadb', 'sqlite3', 'sqlcmd', 'redis-cli', 'mongosh', 'mongo', 'clickhouse-client', 'cockroach']);

function extractProducerTextForSql(segObj, shell) {
  const pieces = [];
  for (const hd of segObj.heredocs ?? []) {
    if (hd.body) pieces.push(hd.body);
  }
  const tokens = stripRedirectionTokens(tokenizeSegment(segObj.text, shell));
  const { tokens: stripped } = stripLeadingWrappers(tokens, shell);
  if (stripped.length > 0) {
    const cmd = commandBasename(stripped[0].value);
    if (['echo', 'printf', 'write-output', 'write-host'].includes(cmd)) {
      pieces.push(stripped.slice(1).map((t) => t.value).join(' '));
    } else {
      pieces.push(segObj.text);
    }
  }
  return pieces.join('\n');
}

function evaluatePipeline(pipeline, shell, depth, ctx) {
  let worst = null;

  // Inspect ALL stages in pipeline (not only first & last) so appending `| tee` never hides sinks
  if (pipeline.length >= 2) {
    const stageCmds = pipeline.map((segObj) => {
      const { tokens } = stripLeadingWrappers(tokenizeSegment(segObj.text, shell), shell);
      return commandBasename(tokens[0]?.value ?? '');
    });

    for (let i = 0; i < stageCmds.length; i += 1) {
      if (REMOTE_PRODUCERS.has(stageCmds[i])) {
        for (let j = i + 1; j < stageCmds.length; j += 1) {
          if (INTERPRETER_SINKS.has(stageCmds[j])) {
            worst = stricter(
              worst,
              makeDecision(
                'ask',
                'ASK_REMOTE_PIPE_EXEC',
                `High-risk remote script execution: piping ${stageCmds[i]} into ${stageCmds[j]} requires confirmation.`,
                { rule: 'remote-pipe-exec', shell },
              ),
            );
          }
        }
      }
      if (i > 0 && DB_CLIENT_SINKS.has(stageCmds[i])) {
        const upstreamText = pipeline
          .slice(0, i)
          .map((s) => extractProducerTextForSql(s, shell))
          .join('\n');
        const sqlDecision = evaluateSqlText(upstreamText);
        if (sqlDecision) worst = stricter(worst, { ...sqlDecision, shell });
      }
    }
  }

  for (const segObj of pipeline) {
    const d = evaluateSegment(segObj, shell, depth, ctx);
    worst = stricter(worst, d);
  }
  return worst;
}

function evaluateCommandInternal(command, shell = 'auto', depth = 0, ctx = {}) {
  if (typeof command !== 'string' || !command.trim()) {
    return makeDecision('ask', 'FAIL_CLOSED_EMPTY_COMMAND', 'Fail-closed: command is empty or not a string.', { shell });
  }
  if (depth > MAX_NESTING_DEPTH) {
    return makeDecision('ask', 'FAIL_CLOSED_MAX_DEPTH', 'Fail-closed: nested command depth exceeded safe analysis limit.', { shell });
  }

  const bomb = checkForkBomb(command);
  if (bomb) return bomb;

  const { pipelines, substitutions, unclosedQuote, unclosedConstruct } = parseShellStructure(command, shell);
  let worst = null;

  for (const pipeline of pipelines) {
    worst = stricter(worst, evaluatePipeline(pipeline, shell, depth, ctx));
  }
  for (const sub of substitutions) {
    worst = stricter(worst, evaluateCommandInternal(sub.command, shell, depth + 1, ctx));
  }

  if (worst && worst.decision === 'deny') return worst;
  if (unclosedQuote) {
    return stricter(
      worst,
      makeDecision('ask', 'FAIL_CLOSED_UNCLOSED_QUOTE', 'Fail-closed: command contains an unclosed quote and cannot be safely parsed.', { shell }),
    );
  }
  if (unclosedConstruct) {
    return stricter(
      worst,
      makeDecision('ask', 'FAIL_CLOSED_UNCLOSED_CONSTRUCT', 'Fail-closed: command contains an unclosed block, subshell, or here-document.', { shell }),
    );
  }

  return worst || makeDecision('allow', 'ALLOW_SAFE', 'Command passed guardrail inspection.', { shell });
}

export function evaluateCommand(command, { shell = 'auto', rootDir = process.cwd(), env = process.env } = {}) {
  return evaluateCommandInternal(command, shell, 0, { rootDir, env });
}

// ---------------------------------------------------------------------------
// Shell Write-Target Extraction (Recursive, CWD-Aware, Expansion-Aware)
// ---------------------------------------------------------------------------

function tokenHasUnresolvedExpansion(tok, shell) {
  const isPs = shell === 'powershell';
  const raw = tok.raw;
  // Single-quoted literal in Bash/PowerShell has no variable or glob expansion
  if (raw.startsWith("'") && raw.endsWith("'") && raw.indexOf("'", 1) === raw.length - 1) {
    return false;
  }
  // Variable / command substitution in unquoted or double-quoted strings
  if (/\$[A-Za-z_{(@*]/.test(raw) || /`/.test(raw) && !isPs) return true;
  if (/%[A-Za-z_][A-Za-z0-9_]*%/.test(raw)) return true;
  // Unquoted glob wildcards (*, ?, [...])
  if (!tok.quoted && /[*?[\]]/.test(raw)) return true;
  return false;
}

function parsePosixOperands(args, { valueFlags = new Set(), boolFlags = new Set() } = {}) {
  const operands = [];
  let endOfFlags = false;
  let targetDir = null;

  for (let i = 0; i < args.length; i += 1) {
    const tok = args[i];
    const v = tok.value;
    if (!endOfFlags && v === '--') {
      endOfFlags = true;
      continue;
    }
    if (!endOfFlags && v.startsWith('-') && v.length > 1) {
      if (v.startsWith('--target-directory=')) {
        targetDir = { value: v.slice('--target-directory='.length), raw: tok.raw.slice(tok.raw.indexOf('=') + 1), quoted: tok.quoted };
        continue;
      }
      if (v === '-t' || v === '--target-directory') {
        if (i + 1 < args.length) {
          targetDir = args[++i];
        }
        continue;
      }
      if (v.startsWith('--') && v.includes('=')) continue;
      if (valueFlags.has(v)) {
        if (i + 1 < args.length) i += 1;
        continue;
      }
      if (boolFlags.has(v)) continue;
      continue;
    }
    operands.push(tok);
  }
  return { operands, targetDir };
}

function resolveNextCwd(currentCwd, targetRaw, rootDir, shell) {
  const windowsPaths = process.platform === 'win32' || shell === 'powershell' || shell === 'cmd';
  if (isAbsoluteAny(targetRaw, { windowsPaths })) {
    return normalizeLexicalPath(targetRaw, { windowsPaths: true });
  }
  const base = normalizeLexicalPath(currentCwd || rootDir, { windowsPaths: true }).replace(/\/+$/, '');
  return normalizeLexicalPath(`${base}/${normalizeTargetSep(targetRaw, windowsPaths)}`, { windowsPaths: true });
}

/**
 * Extracts file write & delete targets recursively from a shell command,
 * tracking effective working directory across `cd`/`pushd`/`Set-Location`/`env -C`
 * and flagging unresolved shell expansions or dynamic cwds as fail-closed.
 */
function extractShellWriteOps(command, { shell = 'auto', rootDir = process.cwd(), cwd = rootDir, depth = 0 } = {}) {
  const ops = [];
  if (typeof command !== 'string' || !command.trim()) return ops;
  if (depth > MAX_NESTING_DEPTH) {
    ops.push({ unresolved: true, reason: 'Nested shell depth exceeded while checking write lock.' });
    return ops;
  }

  const { pipelines, substitutions, unclosedQuote, unclosedConstruct } = parseShellStructure(command, shell);
  if (unclosedQuote || unclosedConstruct) {
    ops.push({ unresolved: true, reason: 'Unclosed shell construct while directory write lock is active.' });
  }

  let currentCwd = cwd;
  let cwdUncertain = false;

  const pushTargetTok = (tok, segCwd, segShell) => {
    const val = typeof tok === 'string' ? tok : tok.value;
    if (!val || val === '/dev/null' || /^&\d+$/.test(val)) return;
    const unresolved = typeof tok === 'string' ? /\$[A-Za-z_{(]|%[A-Za-z_]+%|[*?[\]]/.test(tok) : tokenHasUnresolvedExpansion(tok, segShell);
    if (unresolved) {
      ops.push({ target: val, cwd: segCwd, unresolved: true, reason: `Unresolved shell expansion or wildcard in write target "${val}".` });
      return;
    }
    const windowsPaths = process.platform === 'win32' || segShell === 'powershell' || segShell === 'cmd';
    if (cwdUncertain && !isAbsoluteAny(val, { windowsPaths })) {
      ops.push({ target: val, cwd: segCwd, unresolved: true, reason: `Relative write target "${val}" after dynamic directory change cannot be verified.` });
      return;
    }
    ops.push({ target: val, cwd: segCwd, shell: segShell, unresolved: false });
  };

  for (const pipeline of pipelines) {
    for (const segObj of pipeline) {
      const tokens = tokenizeSegment(segObj.text, shell);
      const { tokens: stripped, unresolvedWrapper, readOnlyQuery, chdir } = stripLeadingWrappers(tokens, shell);
      const segCwd = chdir ? resolveNextCwd(currentCwd, chdir, rootDir, shell) : currentCwd;

      // Redirections (including adjacent `echo x>out`, `2>out`, `&>out`, `>&out`, `>|out`, excluding fd dup `2>&1`)
      for (let i = 0; i < tokens.length; i += 1) {
        const t = tokens[i];
        if (isFileWriteRedirect(t, tokens[i + 1])) {
          pushTargetTok(tokens[i + 1], segCwd, shell);
        }
      }

      if (readOnlyQuery) continue;
      if (unresolvedWrapper) {
        ops.push({ unresolved: true, reason: 'Unresolved command wrapper while directory write lock is active.' });
        continue;
      }
      if (stripped.length === 0) continue;

      const cmd = commandBasename(stripped[0].value);
      const args = stripRedirectionTokens(stripped.slice(1));

      // Working directory tracking (cd / pushd / popd / Set-Location)
      if (cmd === 'cd' || cmd === 'pushd' || cmd === 'set-location' || cmd === 'sl' || cmd === 'chdir') {
        const nonFlags = args.filter((a) => !a.value.startsWith('-') && !a.value.startsWith('/'));
        if (nonFlags.length === 0 || nonFlags[0].value === '-' || tokenHasUnresolvedExpansion(nonFlags[0], shell)) {
          cwdUncertain = true;
        } else if (pipeline.length === 1) {
          currentCwd = resolveNextCwd(currentCwd, nonFlags[0].value, rootDir, shell);
        }
        continue;
      }
      if (cmd === 'popd') {
        cwdUncertain = true;
        continue;
      }

      // Nested shells: recurse with current cwd!
      if (['bash', 'sh', 'zsh', 'dash', 'ksh', 'ash'].includes(cmd)) {
        for (let i = 0; i < args.length; i += 1) {
          const a = args[i].value;
          if (a === '--') break;
          if (a === '-c' || (/^-[a-zA-Z]+$/.test(a) && a.includes('c'))) {
            if (i + 1 < args.length) {
              ops.push(...extractShellWriteOps(args[i + 1].value, { shell: 'bash', rootDir, cwd: segCwd, depth: depth + 1 }));
            } else {
              ops.push({ unresolved: true, reason: 'Uninspectable nested shell payload under active directory lock.' });
            }
            break;
          }
        }
        continue;
      }
      if (['pwsh', 'powershell'].includes(cmd)) {
        for (let i = 0; i < args.length; i += 1) {
          const a = args[i].value.toLowerCase();
          if (['-c', '-command', '-cmd'].includes(a) && i + 1 < args.length) {
            ops.push(...extractShellWriteOps(args.slice(i + 1).map((t) => t.value).join(' '), { shell: 'powershell', rootDir, cwd: segCwd, depth: depth + 1 }));
            break;
          }
          if (['-enc', '-encodedcommand', '-ec', '-e'].includes(a) && i + 1 < args.length) {
            const decoded = decodePsEncodedCommand(args[i + 1].value);
            if (decoded) {
              ops.push(...extractShellWriteOps(decoded, { shell: 'powershell', rootDir, cwd: segCwd, depth: depth + 1 }));
            } else {
              ops.push({ unresolved: true, reason: 'Undecodable PowerShell -EncodedCommand under active directory lock.' });
            }
            break;
          }
        }
        continue;
      }
      if (cmd === 'cmd') {
        for (let i = 0; i < args.length; i += 1) {
          const a = args[i].value.toLowerCase();
          if ((a === '/c' || a === '/k') && i + 1 < args.length) {
            ops.push(...extractShellWriteOps(args.slice(i + 1).map((t) => t.value).join(' '), { shell: 'cmd', rootDir, cwd: segCwd, depth: depth + 1 }));
            break;
          }
        }
        continue;
      }
      if (cmd === 'eval' || cmd === 'invoke-expression' || cmd === 'iex') {
        if (args.length > 0 && args.every((t) => !t.value.includes('$') || t.raw.startsWith("'"))) {
          ops.push(...extractShellWriteOps(args.map((t) => t.value).join(' '), { shell, rootDir, cwd: segCwd, depth: depth + 1 }));
        } else {
          ops.push({ unresolved: true, reason: 'Dynamic eval under active directory lock.' });
        }
        continue;
      }

      // touch & tee (proper option + `--` parsing)
      if (cmd === 'touch') {
        const { operands } = parsePosixOperands(args, {
          valueFlags: new Set(['-d', '--date', '-r', '--reference', '-t', '--time']),
        });
        for (const op of operands) pushTargetTok(op, segCwd, shell);
        continue;
      }
      if (cmd === 'tee') {
        const { operands } = parsePosixOperands(args, {
          valueFlags: new Set(['--output-error']),
        });
        for (const op of operands) pushTargetTok(op, segCwd, shell);
        continue;
      }

      // cp / Copy-Item: check destination(s)
      if (cmd === 'cp' || cmd === 'copy-item' || cmd === 'cpi') {
        if (shell === 'powershell' || cmd === 'copy-item' || cmd === 'cpi') {
          let dest = null;
          const pos = [];
          for (let i = 0; i < args.length; i += 1) {
            const v = args[i].value;
            const low = v.toLowerCase();
            if (low.startsWith('-destination:') || low.startsWith('-dest:')) {
              dest = { value: v.slice(v.indexOf(':') + 1), raw: args[i].raw.slice(args[i].raw.indexOf(':') + 1), quoted: args[i].quoted };
            } else if (['-destination', '-dest'].includes(low) && i + 1 < args.length) {
              dest = args[++i];
            } else if (['-path', '-literalpath', '-filter', '-include', '-exclude'].includes(low) && i + 1 < args.length) {
              i += 1;
            } else if (!v.startsWith('-')) {
              pos.push(args[i]);
            }
          }
          if (dest) pushTargetTok(dest, segCwd, 'powershell');
          else if (pos.length >= 2) pushTargetTok(pos[pos.length - 1], segCwd, 'powershell');
        } else {
          const { operands, targetDir } = parsePosixOperands(args, {
            valueFlags: new Set(['-S', '--suffix', '--backup', '--preserve', '--no-preserve', '--reflink', '--sparse']),
          });
          if (targetDir) pushTargetTok(targetDir, segCwd, shell);
          else if (operands.length >= 2) pushTargetTok(operands[operands.length - 1], segCwd, shell);
        }
        continue;
      }

      // mv / Move-Item: check BOTH source(s) (removed from old dir!) AND destination
      if (cmd === 'mv' || cmd === 'move-item' || cmd === 'mi') {
        if (shell === 'powershell' || cmd === 'move-item' || cmd === 'mi') {
          const allTargets = [];
          for (let i = 0; i < args.length; i += 1) {
            const v = args[i].value;
            const low = v.toLowerCase();
            if (/^-(?:path|literalpath|destination|dest):/i.test(low)) {
              const idx = v.indexOf(':');
              allTargets.push({ value: v.slice(idx + 1), raw: args[i].raw.slice(args[i].raw.indexOf(':') + 1), quoted: args[i].quoted });
            } else if (['-path', '-literalpath', '-destination', '-dest'].includes(low) && i + 1 < args.length) {
              allTargets.push(args[++i]);
            } else if (['-filter', '-include', '-exclude'].includes(low) && i + 1 < args.length) {
              i += 1;
            } else if (!v.startsWith('-')) {
              allTargets.push(args[i]);
            }
          }
          for (const t of allTargets) pushTargetTok(t, segCwd, 'powershell');
        } else {
          const { operands, targetDir } = parsePosixOperands(args, {
            valueFlags: new Set(['-S', '--suffix', '--backup']),
          });
          if (targetDir) pushTargetTok(targetDir, segCwd, shell);
          for (const op of operands) pushTargetTok(op, segCwd, shell);
        }
        continue;
      }

      // Deletions treated as writes under active freeze (rm, unlink, rmdir, shred, Remove-Item, del, erase)
      if (cmd === 'rm' || cmd === 'unlink' || cmd === 'rmdir' || cmd === 'shred') {
        if (shell === 'powershell' && !isExplicitNativeBinary(stripped[0].value)) {
          const parsed = parsePowerShellCmdletArgs(args);
          const targets = parsed.paths.length > 0 ? parsed.paths : parsed.positional;
          for (const t of targets) pushTargetTok(t, segCwd, 'powershell');
        } else {
          const { operands } = parsePosixOperands(args, {
            valueFlags: cmd === 'shred' ? new Set(['-n', '--iterations', '-s', '--size', '--random-source']) : new Set([]),
          });
          for (const op of operands) pushTargetTok(op, segCwd, shell);
        }
        continue;
      }
      if (['remove-item', 'ri', 'del', 'erase', 'rd'].includes(cmd)) {
        if (shell === 'cmd' || args.some((a) => /^\/[sqfpa]$/i.test(a.value))) {
          for (const a of args) {
            if (!a.value.startsWith('/') && !a.value.startsWith('-')) pushTargetTok(a, segCwd, shell);
          }
        } else {
          const parsed = parsePowerShellCmdletArgs(args);
          const targets = parsed.paths.length > 0 ? parsed.paths : parsed.positional;
          for (const t of targets) pushTargetTok(t, segCwd, 'powershell');
        }
        continue;
      }

      // PowerShell write cmdlets (named, colon-bound, positional, and unquoted comma arrays)
      if (['set-content', 'out-file', 'add-content', 'clear-content', 'new-item', 'sc', 'ac', 'clc', 'ni'].includes(cmd)) {
        const parsed = parsePowerShellCmdletArgs(args, { acceptFilePath: true });
        if (parsed.whatIf) continue;
        if (parsed.paths.length > 0) {
          for (const p of parsed.paths) pushTargetTok(p, segCwd, 'powershell');
        } else if (parsed.positionalGroups.length > 0) {
          // Positional 1st argument group is -Path / -FilePath (may be a comma-separated path array)
          for (const p of parsed.positionalGroups[0]) pushTargetTok(p, segCwd, 'powershell');
        }
        continue;
      }

      // mkdir / truncate / dd of=...
      if (cmd === 'mkdir') {
        const { operands } = parsePosixOperands(args, { valueFlags: new Set(['-m', '--mode', '-Z', '--context']) });
        for (const op of operands) pushTargetTok(op, segCwd, shell);
        continue;
      }
      if (cmd === 'truncate') {
        const { operands } = parsePosixOperands(args, { valueFlags: new Set(['-r', '--reference', '-s', '--size']) });
        for (const op of operands) pushTargetTok(op, segCwd, shell);
        continue;
      }
      if (cmd === 'dd') {
        for (const a of args) {
          if (a.value.toLowerCase().startsWith('of=')) {
            pushTargetTok({ value: a.value.slice(3), raw: a.raw.slice(a.raw.indexOf('=') + 1), quoted: a.quoted }, segCwd, shell);
          }
        }
        continue;
      }
    }
  }

  for (const sub of substitutions) {
    ops.push(...extractShellWriteOps(sub.command, { shell, rootDir, cwd: currentCwd, depth: depth + 1 }));
  }

  return ops;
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
  if (Buffer.byteLength(rawStdin, 'utf8') > MAX_STDIN_BYTES) {
    return {
      ok: false,
      decision: makeDecision('ask', 'FAIL_CLOSED_INPUT_TOO_LARGE', `Fail-closed: PreToolUse stdin exceeded ${MAX_STDIN_BYTES} byte safety limit.`),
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

function evaluateShellToolInput(cmd, { shell, rootDir, lockFile }) {
  let decision = evaluateCommand(cmd, { shell, rootDir });

  // If directory write lock is active, also check shell write/delete targets recursively
  const lockState = getFreezeStatus({ rootDir, lockFile });
  if (lockState.locked) {
    if (lockState.corrupted) {
      decision = stricter(decision, makeDecision('deny', 'FREEZE_LOCK_CORRUPTED', `Fail-closed: ${lockState.error}`));
    } else {
      const writeOps = extractShellWriteOps(cmd, { shell, rootDir, cwd: rootDir });
      for (const op of writeOps) {
        if (op.unresolved) {
          decision = stricter(
            decision,
            makeDecision('deny', 'FREEZE_UNRESOLVED_WRITE_TARGET', `Write blocked by directory lock: ${op.reason}`, { rule: 'freeze-shell-write', shell }),
          );
          continue;
        }
        const windowsPaths = process.platform === 'win32' || op.shell === 'powershell' || op.shell === 'cmd';
        const check = checkWritePath({ rootDir, targetPath: op.target, lockFile, cwd: op.cwd, windowsPaths });
        if (!check.allowed) {
          decision = stricter(decision, makeDecision(check.decision, check.code, check.reason, { rule: 'freeze-shell-write', shell }));
        }
      }
    }
  }
  return decision;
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
    return evaluateShellToolInput(cmd, { shell, rootDir, lockFile });
  }

  if (WRITE_TOOL_NAMES.has(toolLower)) {
    const lockState = getFreezeStatus({ rootDir, lockFile });
    if (!lockState.locked) {
      return makeDecision('allow', 'FREEZE_INACTIVE', 'Directory write lock is not active.');
    }
    if (lockState.corrupted) {
      return makeDecision('deny', 'FREEZE_LOCK_CORRUPTED', `Fail-closed: ${lockState.error}`);
    }
    const targetPath =
      parsed.toolInput.file_path ??
      parsed.toolInput.path ??
      parsed.toolInput.Path ??
      parsed.toolInput.notebook_path ??
      parsed.toolInput.target_file ??
      parsed.toolInput.TargetFile;
    const check = checkWritePath({ rootDir, targetPath, lockFile, windowsPaths: process.platform === 'win32' });
    return makeDecision(check.decision, check.code, check.reason);
  }

  // If an unrecognized tool carries a shell command payload, still inspect it
  const maybeCmd = parsed.toolInput.command ?? parsed.toolInput.CommandLine;
  if (typeof maybeCmd === 'string' && maybeCmd.trim()) {
    return evaluateShellToolInput(maybeCmd, { shell: 'auto', rootDir, lockFile });
  }

  // Non-shell, non-write tools pass through WITHOUT hookSpecificOutput.permissionDecision
  return makeDecision('allow', 'ALLOW_UNSCOPED_TOOL', `Tool "${parsed.toolName}" is outside destructive-command and write-lock scope.`);
}

// ---------------------------------------------------------------------------
// Built-in Deterministic Self-Check & Static Verify
// ---------------------------------------------------------------------------

export function runSelfCheck() {
  const cases = [
    // Quote-truncation, chained, control-flow, ANSI-C & nested-shell bypasses
    { name: 'quote-truncation-rm-root', payload: JSON.stringify({ tool_name: 'Bash', tool_input: { command: 'git commit -m "wip" && rm -rf /' } }), expect: 'deny' },
    { name: 'nested-bash-c-rm-root', payload: JSON.stringify({ tool_name: 'Bash', tool_input: { command: 'bash -c "rm -rf /"' } }), expect: 'deny' },
    { name: 'semicolon-echo-rm-home', payload: JSON.stringify({ tool_name: 'Bash', tool_input: { command: 'echo "x"; rm -rf ~' } }), expect: 'deny' },
    { name: 'control-flow-if-rm-root', payload: JSON.stringify({ tool_name: 'Bash', tool_input: { command: 'if true; then rm -rf /; fi' } }), expect: 'deny' },
    { name: 'brace-group-rm-root', payload: JSON.stringify({ tool_name: 'Bash', tool_input: { command: '{ rm -rf /; }' } }), expect: 'deny' },
    { name: 'ansi-c-rm-root', payload: JSON.stringify({ tool_name: 'Bash', tool_input: { command: "$'rm' -rf $'/'" } }), expect: 'deny' },
    { name: 'nested-pwsh-remove-drive', payload: JSON.stringify({ tool_name: 'PowerShell', tool_input: { command: 'pwsh -Command "Remove-Item -Recurse -Force C:\\"' } }), expect: 'deny' },
    { name: 'bare-ps-remove-drive', payload: JSON.stringify({ tool_name: 'PowerShell', tool_input: { command: 'Remove-Item C:\\' } }), expect: 'deny' },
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
    if (tc.expect === 'allow' && res.hookSpecificOutput !== undefined) {
      failures.push(`${tc.name}: allow decision must omit hookSpecificOutput`);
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

function readStdinBounded(maxBytes = MAX_STDIN_BYTES) {
  const chunks = [];
  let total = 0;
  const buf = Buffer.allocUnsafe(16384);
  try {
    while (true) {
      let bytesRead = 0;
      try {
        bytesRead = fs.readSync(0, buf, 0, buf.length, null);
      } catch (err) {
        if (err && err.code === 'EAGAIN') continue;
        if (err && err.code === 'EOF') break;
        throw err;
      }
      if (bytesRead === 0) break;
      total += bytesRead;
      if (total > maxBytes) {
        return { text: '', tooLarge: true };
      }
      chunks.push(Buffer.from(buf.subarray(0, bytesRead)));
    }
  } catch {
    return { text: '', tooLarge: false };
  }
  return { text: Buffer.concat(chunks, total).toString('utf8'), tooLarge: false };
}

function parseCliArgs(argv) {
  const opts = { allow: [] };
  const valueFlags = new Set(['--root', '--lock-file', '--allow', '--reason', '--path', '--command', '--shell']);
  const boolFlags = new Set(['--stdin', '--hook-exit', '--case-insensitive', '--force']);
  const reservedFlags = new Set([...valueFlags, ...boolFlags, '--help', '-h']);

  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (valueFlags.has(a)) {
      if (i + 1 >= argv.length) {
        throw new Error(`Missing value for option: ${a}`);
      }
      const val = argv[++i];
      if (a !== '--command' && a !== '--reason' && reservedFlags.has(val)) {
        throw new Error(`Missing value for option: ${a} (got flag ${val})`);
      }
      if (a === '--root') opts.root = val;
      else if (a === '--lock-file') opts.lockFile = val;
      else if (a === '--allow') opts.allow.push(val);
      else if (a === '--reason') opts.reason = val;
      else if (a === '--path') opts.path = val;
      else if (a === '--command') opts.command = val;
      else if (a === '--shell') opts.shell = val;
      continue;
    }
    if (boolFlags.has(a)) {
      if (a === '--stdin') opts.stdin = true;
      else if (a === '--hook-exit') opts.hookExit = true;
      else if (a === '--case-insensitive') opts.caseInsensitive = true;
      else if (a === '--force') opts.force = true;
      continue;
    }
    throw new Error(`Unknown or unexpected argument: ${a}`);
  }
  return { opts };
}

function main() {
  const argv = process.argv.slice(2);
  if (argv.length === 0 || argv[0] === '--help' || argv[0] === '-h') {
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
      if (opts.root) {
        const rootSt = fs.statSync(rootDir, { throwIfNoEntry: false });
        if (!rootSt || !rootSt.isDirectory()) {
          console.log(JSON.stringify(makeDecision('ask', 'FAIL_CLOSED_INVALID_ROOT', `Fail-closed: explicit --root directory does not exist: ${opts.root}`)));
          return;
        }
      }
      const { text: stdinText, tooLarge } = readStdinBounded(MAX_STDIN_BYTES);
      if (tooLarge) {
        console.log(JSON.stringify(makeDecision('ask', 'FAIL_CLOSED_INPUT_TOO_LARGE', `Fail-closed: PreToolUse stdin exceeded ${MAX_STDIN_BYTES} byte safety limit.`)));
        return;
      }
      const decision = evaluateHookPayload(stdinText, { rootDir, lockFile: opts.lockFile ?? null });
      console.log(JSON.stringify(decision));
    } catch (err) {
      const fallback = makeDecision('ask', 'FAIL_CLOSED_INTERNAL_ERROR', `Fail-closed: unexpected guardrail error (${err.message}).`);
      console.log(JSON.stringify(fallback));
    }
    return;
  }

  if (cmd === 'check-command') {
    let commandText = opts.command;
    if (opts.stdin) {
      const { text, tooLarge } = readStdinBounded(MAX_STDIN_BYTES);
      if (tooLarge) {
        console.log(JSON.stringify(makeDecision('ask', 'FAIL_CLOSED_INPUT_TOO_LARGE', `Fail-closed: stdin exceeded ${MAX_STDIN_BYTES} byte safety limit.`)));
        if (!opts.hookExit) process.exitCode = 2;
        return;
      }
      commandText = text;
    }
    const decision = evaluateCommand(commandText, { shell: opts.shell ?? 'auto', rootDir });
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
    const result = unfreezePaths({ rootDir, lockFile: opts.lockFile ?? null, force: Boolean(opts.force) });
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
