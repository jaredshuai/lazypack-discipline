/**
 * setup_probe.mjs
 *
 * setup 管线的前置双检（preflight）与第 2 步第 1–10 项只读探测（#113 收官切片）。
 * 零第三方依赖，仅使用 Node 标准库与包内同源辅助模块。
 *
 * 设计红线：
 *   - 全程只读目标仓：不在目标仓创建探测文件，不运行包管理器/构建工具/测试脚本，不联网。
 *   - 所有只读 git 调用一律附带 `--no-optional-locks` 并剥离宿主 `GIT_*` 环境变量。
 *   - 敏感文件与 `raw-qa/` 一律静默排除，不读取内容也不将敏感路径写入事实输出。
 *   - 遵循固定层：每条工具事实严格标 `source: 'machine'`，AI 仅能写入 `judgments`。
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { scanBlock, parseStrictMarkers, fp16, lfNormalize, RESERVED_TOKEN } from './managed_blocks.mjs';
import { checkPackage } from './package_manifest.mjs';
import { isExcludedOrSensitive } from './doc_scanner.mjs';

export const EXIT = Object.freeze({ OK: 0, ERROR: 1, USAGE: 2, UNSAFE: 3, STALE: 4 });
export const PREFLIGHT_SCHEMA = 'lazypack-preflight/1';
export const FACTS_SCHEMA = 'lazypack-facts/1';
export const ALL_SCAN_ITEMS = Object.freeze([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
export const DOCS_ONLY_SCAN_ITEMS = Object.freeze([1, 2, 7, 8, 10]);

export const GIT_OVERRIDE_ENV = Object.freeze([
  'GIT_DIR',
  'GIT_WORK_TREE',
  'GIT_INDEX_FILE',
  'GIT_COMMON_DIR',
  'GIT_PREFIX',
  'GIT_OBJECT_DIRECTORY',
  'GIT_ALTERNATE_OBJECT_DIRECTORIES',
  'GIT_QUARANTINE_PATH'
]);

const GIT_TIMEOUT_MS = 8_000;
const BOUNDED_SCAN_MAX_DEPTH = 6;
const BOUNDED_SCAN_MAX_ENTRIES = 4000;

const MANAGED_AND_SEED_PATHS = Object.freeze([
  '.githooks/pre-commit',
  'CODING_STANDARDS.md',
  'RELEASE.md',
  'docs/ARTIFACTS.md',
  'docs/agents/roles.md',
  'AGENTS.md',
  'CLAUDE.md',
  'CHANGELOG.md',
  'scripts/changelog.mjs',
  'scripts/check_report_layers.mjs',
  'docs/agents/section9-discussion-protocol.md'
]);

const ARTIFACT_BLOCK_CANDIDATES = Object.freeze([
  ['.githooks/pre-commit', 'pre-commit-hook'],
  ['AGENTS.md', 'resident-discipline'],
  ['CLAUDE.md', 'resident-discipline'],
  ['CODING_STANDARDS.md', 'coding-standards'],
  ['RELEASE.md', 'release-discipline'],
  ['docs/ARTIFACTS.md', 'artifacts-register'],
  ['docs/agents/roles.md', 'agent-roles']
]);

const UNMANAGED_SEED_CANDIDATES = Object.freeze([
  'CHANGELOG.md',
  'scripts/changelog.mjs',
  'scripts/check_report_layers.mjs'
]);

const DOC_DIR_CANDIDATES = Object.freeze(['docs', 'doc', 'specs', 'design', 'architecture']);

export class CliError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
    this.isCliError = true;
  }
}

// ---------------------------------------------------------------------------
// 通用规范序列化、路径安全与原子文件工具（供管线各模块复用，无循环依赖）
// ---------------------------------------------------------------------------

/** UTF-8 字节序与 Unicode 码点序一致，按字节比较排序键。 */
export function compareCodePoints(a, b) {
  return Buffer.compare(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8'));
}

export function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const keys = Object.keys(value).sort(compareCodePoints);
    return `{${keys.map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(',')}}`;
  }
  const text = JSON.stringify(value);
  if (text === undefined) throw new CliError(EXIT.ERROR, '内部错误：规范序列化遇到不可序列化的值');
  return text;
}

export function digest(value) {
  return crypto.createHash('sha256').update(Buffer.from(canonicalJson(value), 'utf8')).digest('hex');
}

export function sha256Hex(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

export function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function normalizeTemplateText(text) {
  return text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
}

export function detectEol(buf) {
  let crlf = 0;
  let loneLf = 0;
  for (let i = 0; i < buf.length; i += 1) {
    if (buf[i] === 0x0a) (i > 0 && buf[i - 1] === 0x0d) ? (crlf += 1) : (loneLf += 1);
  }
  return crlf > 0 && crlf >= loneLf ? 'crlf' : 'lf';
}

export function lstatOrNull(abs, label) {
  try {
    return fs.lstatSync(abs);
  } catch (err) {
    if (err?.code === 'ENOENT' || err?.code === 'ENOTDIR') return null;
    throw new CliError(EXIT.ERROR, `读取 ${label} 的状态失败（${err?.code ?? err?.message}），不继续：${abs}`);
  }
}

export function isInside(parent, child) {
  const rel = path.relative(parent, child);
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel));
}

export function realRepoRoot(cwd) {
  let real;
  try {
    real = fs.realpathSync(path.resolve(cwd));
  } catch {
    throw new CliError(EXIT.ERROR, `目标仓目录不存在：${cwd}`);
  }
  if (!fs.statSync(real).isDirectory()) throw new CliError(EXIT.ERROR, `目标仓不是目录：${cwd}`);
  return real;
}

export function canonicalFilePath(file) {
  const abs = path.resolve(file);
  try {
    return fs.realpathSync(abs);
  } catch {
    return abs;
  }
}

export function shellPath(relPath) {
  if (typeof relPath !== 'string' || !relPath || path.posix.isAbsolute(relPath) || path.win32.isAbsolute(relPath)) {
    throw new CliError(EXIT.ERROR, `动作路径必须是非空 POSIX 相对路径：${JSON.stringify(relPath)}`);
  }
  const normalized = relPath.replaceAll('\\', '/');
  if (normalized === '.' || normalized.split('/').some((part) => part === '..' || part === '.' || part === '')) {
    throw new CliError(EXIT.ERROR, `动作路径越界或格式非法：${relPath}`);
  }
  return normalized;
}

export function resolveSafeRepoTarget(repoRoot, relPath, { expectedKind = null } = {}) {
  const safeRel = shellPath(relPath);
  const segments = safeRel.split('/');
  let current = repoRoot;
  let deepestExisting = repoRoot;
  let targetStat = null;
  let missingReached = false;
  for (let i = 0; i < segments.length; i += 1) {
    current = path.join(current, segments[i]);
    if (missingReached) continue;
    const stat = lstatOrNull(current, safeRel);
    if (!stat) {
      missingReached = true;
      continue;
    }
    if (stat.isSymbolicLink()) {
      throw new CliError(EXIT.UNSAFE, `UNSAFE_TARGET_PATH: 目标路径经过符号链接或 Junction（${safeRel} -> ${segments[i]}）`);
    }
    if (i < segments.length - 1 && !stat.isDirectory()) {
      throw new CliError(EXIT.ERROR, `INCOMPATIBLE_TARGET_TYPE: 父路径不是目录（${safeRel} -> ${segments[i]}）`);
    }
    deepestExisting = current;
    if (i === segments.length - 1) targetStat = stat;
  }
  const realAncestor = fs.realpathSync(deepestExisting);
  if (!isInside(repoRoot, realAncestor)) {
    throw new CliError(EXIT.UNSAFE, `UNSAFE_TARGET_PATH: 目标路径真实位置越出目标仓（${safeRel}）`);
  }
  if (targetStat) {
    if (expectedKind === 'file' && !targetStat.isFile()) {
      throw new CliError(EXIT.ERROR, `INCOMPATIBLE_TARGET_TYPE: 期望普通文件但实际不是（${safeRel}）`);
    }
    if (expectedKind === 'directory' && !targetStat.isDirectory()) {
      throw new CliError(EXIT.ERROR, `INCOMPATIBLE_TARGET_TYPE: 期望目录但实际不是（${safeRel}）`);
    }
  }
  return { safeRel, abs: path.join(repoRoot, ...segments), stat: targetStat };
}

export function assertSafeOutput(repoRoot, out) {
  const abs = path.resolve(out);
  let parent;
  try {
    parent = fs.realpathSync(path.dirname(abs));
  } catch {
    throw new CliError(EXIT.UNSAFE, `输出目录不存在：${path.dirname(abs)}`);
  }
  const target = path.join(parent, path.basename(abs));
  if (repoRoot && isInside(repoRoot, target)) {
    throw new CliError(EXIT.UNSAFE, `输出文件不能放在目标仓内：${out}（事实、回答、计划文件放系统临时目录下本次运行专用的子目录）`);
  }
  try {
    const stat = fs.lstatSync(target);
    if (stat.isSymbolicLink()) throw new CliError(EXIT.UNSAFE, `输出路径是符号链接：${out}`);
    if (!stat.isFile()) throw new CliError(EXIT.UNSAFE, `输出路径已存在且不是普通文件：${out}`);
    if (stat.nlink > 1) {
      throw new CliError(EXIT.UNSAFE, `输出路径有多个硬链接，可能是目标仓文件的别名：${out}`);
    }
  } catch (err) {
    if (err instanceof CliError || err?.isCliError) throw err;
  }
  return target;
}

export function assertOutputDoesNotOverwriteInputs(target, inputs) {
  if (!target) return;
  const canonicalTarget = canonicalFilePath(target);
  for (const { label, file } of inputs) {
    if (file && canonicalTarget === canonicalFilePath(file)) {
      throw new CliError(EXIT.UNSAFE, `UNSAFE_OUTPUT_OVERWRITES_INPUT: 输出文件不能覆盖${label}：${file}`);
    }
  }
}

export function readJsonFile(file, label) {
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch {
    throw new CliError(EXIT.ERROR, `读不到${label}：${file}`);
  }
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  try {
    return JSON.parse(text);
  } catch (err) {
    throw new CliError(EXIT.ERROR, `${label}不是合法 JSON：${err.message}`);
  }
}

export function writeAtomicFileBuffer(dest, dataBuf, { mode = 0o600 } = {}) {
  const dir = path.dirname(dest);
  const tmp = path.join(dir, `.tmp-${process.pid}-${crypto.randomBytes(6).toString('hex')}`);
  let created = false;
  let committed = false;
  try {
    const fd = fs.openSync(tmp, 'wx', mode);
    created = true;
    try {
      if (process.platform !== 'win32') fs.fchmodSync(fd, mode);
      fs.writeFileSync(fd, dataBuf);
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(tmp, dest);
    committed = true;
  } finally {
    if (created && !committed) {
      try { fs.unlinkSync(tmp); } catch { /* 仅清理本调用创建的临时文件 */ }
    }
  }
}

/**
 * 原子独占新建目标文件（绝不覆盖已存在文件；用于无基线新建路径防 TOCTOU 并发覆盖）。
 * 先写入同目录独占临时文件，再通过硬链接发布（不覆写既有 dest）；不支持硬链接时退回 O_EXCL。
 */
export function writeExclusiveNewFileBuffer(dest, dataBuf, { mode = 0o644 } = {}) {
  const dir = path.dirname(dest);
  const tmp = path.join(dir, `.tmp-excl-${process.pid}-${crypto.randomBytes(6).toString('hex')}`);
  let tmpCreated = false;
  try {
    const fd = fs.openSync(tmp, 'wx', mode);
    tmpCreated = true;
    try {
      if (process.platform !== 'win32') fs.fchmodSync(fd, mode);
      fs.writeFileSync(fd, dataBuf);
    } finally {
      fs.closeSync(fd);
    }
    try {
      fs.linkSync(tmp, dest);
      return;
    } catch (err) {
      if (!['EXDEV', 'EPERM', 'ENOSYS', 'ENOTSUP'].includes(err?.code)) {
        throw err;
      }
    }
  } finally {
    if (tmpCreated) {
      try { fs.unlinkSync(tmp); } catch { /* 清理临时硬链接或孤儿文件 */ }
    }
  }

  let destFd;
  let destCreated = false;
  let committed = false;
  try {
    destFd = fs.openSync(dest, 'wx', mode);
    destCreated = true;
    if (process.platform !== 'win32') fs.fchmodSync(destFd, mode);
    fs.writeFileSync(destFd, dataBuf);
    committed = true;
  } finally {
    if (destFd !== undefined) {
      try { fs.closeSync(destFd); } catch { /* ignore */ }
    }
    if (destCreated && !committed) {
      try { fs.unlinkSync(dest); } catch { /* 清理半成品文件 */ }
    }
  }
}

export function sanitizedToolEnv() {
  const env = { ...process.env };
  for (const key of Object.keys(env)) {
    if (/^GIT_/i.test(key)) {
      delete env[key];
    }
  }
  return env;
}

export function runReadOnlyGit(repoRoot, args, { timeout = GIT_TIMEOUT_MS } = {}) {
  const proc = spawnSync('git', ['--no-optional-locks', '-C', repoRoot, ...args], {
    env: sanitizedToolEnv(),
    encoding: 'utf8',
    timeout,
    windowsHide: true
  });
  const timedOut = proc.error?.code === 'ETIMEDOUT';
  return {
    exit: proc.error ? null : proc.status,
    timedOut,
    error: proc.error ? (timedOut ? `超时（${timeout} ms）` : proc.error.message) : null,
    stdout: proc.stdout ?? '',
    stderr: proc.stderr ?? ''
  };
}

// ---------------------------------------------------------------------------
// Markdown 围栏跳过与前置双检
// ---------------------------------------------------------------------------

/**
 * 线性移除 HTML 注释 `<!-- ... -->`（避免正则回溯风险）。
 * 若存在未闭合 `<!--`，剔除到文本末尾以防止占位模板误判为正文。
 */
function stripHtmlComments(text) {
  let out = '';
  let idx = 0;
  while (idx < text.length) {
    const open = text.indexOf('<!--', idx);
    if (open === -1) {
      out += text.slice(idx);
      break;
    }
    out += text.slice(idx, open);
    const close = text.indexOf('-->', open + 4);
    if (close === -1) break;
    idx = close + 3;
  }
  return out;
}

/**
 * 按 CommonMark 围栏规则并跨行剥离 HTML 注释（仅在围栏外部剥离），
 * 返回每行的 `{ line, visible, lineNo, insideFence }`。
 */
export function annotateMarkdownFences(text) {
  const lines = text.split(/\r?\n/);
  let openFence = null;
  let inHtmlComment = false;
  const result = [];
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const m = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (openFence) {
      result.push({ line, visible: '', lineNo: i + 1, insideFence: true });
      if (m && m[1][0] === openFence.ch && m[1].length >= openFence.len && m[2].trim() === '') {
        openFence = null;
      }
      continue;
    }
    if (!inHtmlComment && m && !(m[1][0] === '`' && m[2].includes('`'))) {
      openFence = { ch: m[1][0], len: m[1].length };
      result.push({ line, visible: '', lineNo: i + 1, insideFence: true });
      continue;
    }
    let visible = '';
    let pos = 0;
    while (pos < line.length) {
      if (inHtmlComment) {
        const close = line.indexOf('-->', pos);
        if (close === -1) {
          pos = line.length;
        } else {
          inHtmlComment = false;
          pos = close + 3;
        }
      } else {
        const open = line.indexOf('<!--', pos);
        if (open === -1) {
          visible += line.slice(pos);
          break;
        }
        visible += line.slice(pos, open);
        inHtmlComment = true;
        pos = open + 4;
      }
    }
    result.push({ line, visible, lineNo: i + 1, insideFence: false });
  }
  return result;
}

const TRIVIAL_PLACEHOLDER_LINE_RE = /^(?:todo|tbd|placeholder|\.{3}|待补充|待填写|占位)$/i;

/**
 * 核验 `docs/agents/issue-tracker.md`（verification.md §1.1）：
 *   1. 非 symlink 普通文件，存在且大小 > 0；
 *   2. 除标题行、分隔线与注释/空行外，存在至少一行非空正文（支持纯中文说明）。
 */
export function checkIssueTrackerSubstantive(repoRoot) {
  const rel = 'docs/agents/issue-tracker.md';
  let target;
  try {
    target = resolveSafeRepoTarget(repoRoot, rel, { expectedKind: 'file' });
  } catch (err) {
    return {
      ok: false,
      path: rel,
      exists: true,
      isRegularFile: false,
      nonEmpty: false,
      hasBodyOutsideHeadings: false,
      unsafeReason: err instanceof Error ? err.message : String(err)
    };
  }
  if (!target.stat) {
    return {
      ok: false,
      path: rel,
      exists: false,
      isRegularFile: false,
      nonEmpty: false,
      hasBodyOutsideHeadings: false
    };
  }
  if (target.stat.size === 0) {
    return {
      ok: false,
      path: rel,
      exists: true,
      isRegularFile: true,
      nonEmpty: false,
      hasBodyOutsideHeadings: false
    };
  }
  let text;
  try {
    text = normalizeTemplateText(fs.readFileSync(target.abs, 'utf8'));
  } catch (err) {
    return {
      ok: false,
      path: rel,
      exists: true,
      isRegularFile: true,
      nonEmpty: true,
      hasBodyOutsideHeadings: false,
      unsafeReason: `无法读取 ${rel}：${err instanceof Error ? err.message : String(err)}`
    };
  }
  const annotated = annotateMarkdownFences(text);
  let bodyLines = 0;
  for (let i = 0; i < annotated.length; i += 1) {
    const entry = annotated[i];
    if (entry.insideFence) continue;
    const trimmed = entry.visible.trim();
    if (!trimmed) continue;
    if (/^#{1,6}(?:\s|$)/.test(trimmed)) continue;
    if (/^(?:(?:-[ \t]*){3,}|(?:_[ \t]*){3,}|(?:\*[ \t]*){3,})$/.test(trimmed)) continue;
    if (
      i + 1 < annotated.length &&
      !annotated[i + 1].insideFence &&
      /^(?:=+|-+)[ \t]*$/.test(annotated[i + 1].visible.trim())
    ) {
      i += 1; // 跳过 Setext 标题文本行及其下划线
      continue;
    }
    if (/^(?:=+|-+)[ \t]*$/.test(trimmed)) continue;
    if (TRIVIAL_PLACEHOLDER_LINE_RE.test(trimmed)) continue;
    bodyLines += 1;
  }
  return {
    ok: bodyLines > 0,
    path: rel,
    exists: true,
    isRegularFile: true,
    nonEmpty: true,
    hasBodyOutsideHeadings: bodyLines > 0
  };
}

const AGENT_SKILLS_HEADING_RE = /^ {0,3}##[ \t]+agent[ \t]+skills(?:[ \t]+#+)?[ \t]*$/i;
const TOP_OR_SECOND_HEADING_RE = /^ {0,3}#{1,2}(?:[ \t]|$)/;
const ISSUE_TRACKER_REF_RE = /(?:^|[\s(`"\[<，。；：:、])(?:\.\/)?docs\/agents\/issue-tracker\.md(?:#[^\s)>`"\]]*)?(?=$|[\s)`"\]>,.;:，。；：、])/;
const DOMAIN_MD_REF_RE = /(?:^|[\s(`"\[<，。；：:、])(?:\.\/)?docs\/agents\/domain\.md(?:#[^\s)>`"\]]*)?(?=$|[\s)`"\]>,.;:，。；：、])/;

function probeResidentCandidate(repoRoot, rel) {
  let rawStat;
  try {
    rawStat = lstatOrNull(path.join(repoRoot, rel), rel);
  } catch (err) {
    return { exists: true, ok: false, unsafeReason: err instanceof Error ? err.message : String(err), abs: null };
  }
  if (!rawStat) return { exists: false, ok: false, unsafeReason: null, abs: null };
  try {
    const target = resolveSafeRepoTarget(repoRoot, rel, { expectedKind: 'file' });
    return { exists: true, ok: true, unsafeReason: null, abs: target.abs };
  } catch (err) {
    return { exists: true, ok: false, unsafeReason: err instanceof Error ? err.message : String(err), abs: null };
  }
}

/**
 * 核验常驻入口与 `## Agent skills` 块作用域（verification.md §1.2）：
 *   1. CLAUDE.md 存在则优先选 CLAUDE.md，否则 AGENTS.md；两者皆缺失败。
 *   2. 存在围栏外 `## Agent skills` 标题，且作用域内部有效指向 `docs/agents/issue-tracker.md`。
 *   3. `docs/agents/domain.md` 若被引用予以记录，缺失绝不阻断。
 */
export function inspectResidentEntry(repoRoot) {
  const claude = probeResidentCandidate(repoRoot, 'CLAUDE.md');
  const agents = probeResidentCandidate(repoRoot, 'AGENTS.md');
  const selected = claude.exists ? 'CLAUDE.md' : agents.exists ? 'AGENTS.md' : null;
  const bothPresent = claude.exists && agents.exists;
  const chosen = claude.exists ? claude : agents.exists ? agents : null;

  if (!selected) {
    return {
      ok: false,
      selected: null,
      claudeExists: false,
      agentsExists: false,
      bothPresent: false,
      hasAgentSkillsHeading: false,
      linksIssueTrackerInScope: false,
      linksIssueTrackerOutsideScope: false,
      linksDomainMdInScope: false
    };
  }
  if (!chosen.ok || !chosen.abs) {
    return {
      ok: false,
      selected,
      claudeExists: claude.exists,
      agentsExists: agents.exists,
      bothPresent,
      hasAgentSkillsHeading: false,
      linksIssueTrackerInScope: false,
      linksIssueTrackerOutsideScope: false,
      linksDomainMdInScope: false,
      unsafeReason: chosen.unsafeReason
    };
  }

  let text;
  try {
    text = normalizeTemplateText(fs.readFileSync(chosen.abs, 'utf8'));
  } catch (err) {
    return {
      ok: false,
      selected,
      claudeExists: claude.exists,
      agentsExists: agents.exists,
      bothPresent,
      hasAgentSkillsHeading: false,
      linksIssueTrackerInScope: false,
      linksIssueTrackerOutsideScope: false,
      linksDomainMdInScope: false,
      unsafeReason: `无法读取 ${selected}：${err instanceof Error ? err.message : String(err)}`
    };
  }
  const annotated = annotateMarkdownFences(text);
  let headingIdx = -1;
  for (let i = 0; i < annotated.length; i += 1) {
    const entry = annotated[i];
    if (!entry.insideFence && AGENT_SKILLS_HEADING_RE.test(entry.visible)) {
      headingIdx = i;
      break;
    }
  }
  let scopeEnd = annotated.length;
  if (headingIdx >= 0) {
    for (let i = headingIdx + 1; i < annotated.length; i += 1) {
      const entry = annotated[i];
      if (!entry.insideFence && TOP_OR_SECOND_HEADING_RE.test(entry.visible)) {
        scopeEnd = i;
        break;
      }
    }
  }

  let linksIssueTrackerInScope = false;
  let linksIssueTrackerOutsideScope = false;
  let linksDomainMdInScope = false;
  for (let i = 0; i < annotated.length; i += 1) {
    const entry = annotated[i];
    if (entry.insideFence) continue;
    const inScope = headingIdx >= 0 && i > headingIdx && i < scopeEnd;
    if (ISSUE_TRACKER_REF_RE.test(entry.visible)) {
      if (inScope) linksIssueTrackerInScope = true;
      else linksIssueTrackerOutsideScope = true;
    }
    if (inScope && DOMAIN_MD_REF_RE.test(entry.visible)) {
      linksDomainMdInScope = true;
    }
  }

  const hasAgentSkillsHeading = headingIdx >= 0;
  return {
    ok: hasAgentSkillsHeading && linksIssueTrackerInScope,
    selected,
    claudeExists: claude.exists,
    agentsExists: agents.exists,
    bothPresent,
    hasAgentSkillsHeading,
    linksIssueTrackerInScope,
    linksIssueTrackerOutsideScope,
    linksDomainMdInScope
  };
}

// ---------------------------------------------------------------------------
// Git 工作区、嵌套仓库边界与有界目录安全扫描
// ---------------------------------------------------------------------------

function parsePorcelainZPaths(stdout) {
  const tokens = stdout.split('\0');
  const paths = [];
  for (let i = 0; i < tokens.length; i += 1) {
    const tok = tokens[i];
    if (!tok) continue;
    const xy = tok.slice(0, 2);
    const filePath = tok.slice(3).replaceAll('\\', '/');
    if (filePath) paths.push(filePath);
    if (xy[0] === 'R' || xy[0] === 'C') i += 1;
  }
  return [...new Set(paths)].sort(compareCodePoints);
}

export function probeGitWorkspace(repoRoot) {
  const dotGitStat = lstatOrNull(path.join(repoRoot, '.git'), '.git');
  const gitDirKind = !dotGitStat
    ? 'none'
    : dotGitStat.isSymbolicLink()
      ? 'symlink'
      : dotGitStat.isDirectory()
        ? 'directory'
        : dotGitStat.isFile()
          ? 'file'
          : 'other';

  const topProc = runReadOnlyGit(repoRoot, ['rev-parse', '--show-toplevel']);
  if (topProc.error || topProc.exit !== 0 || topProc.stdout.trim() === '') {
    return {
      isGitRepo: false,
      isWorktreeRoot: false,
      toplevel: null,
      gitDirKind,
      isSubmoduleOrNested: false,
      superproject: null,
      dirty: false,
      dirtyTargetPaths: [],
      statusOk: false,
      statusError: null,
      gitAvailable: topProc.error === null
    };
  }

  const toplevel = canonicalFilePath(topProc.stdout.trim());
  const isWorktreeRoot = toplevel === repoRoot;
  const superProc = runReadOnlyGit(repoRoot, ['rev-parse', '--show-superproject-working-tree']);
  const superproject = (superProc.exit === 0 && superProc.stdout.trim() !== '')
    ? canonicalFilePath(superProc.stdout.trim())
    : null;
  const isSubmoduleOrNested = Boolean(superproject || !isWorktreeRoot);

  const statusProc = runReadOnlyGit(repoRoot, ['status', '--porcelain=v1', '-z']);
  const statusOk = !statusProc.error && statusProc.exit === 0;
  const statusError = statusOk
    ? null
    : (statusProc.error ?? (statusProc.stderr.trim() || `git status 退出码 ${statusProc.exit}`));
  const dirtyPaths = statusOk ? parsePorcelainZPaths(statusProc.stdout) : [];
  const managedSet = new Set(MANAGED_AND_SEED_PATHS);
  const dirtyTargetPaths = dirtyPaths.filter((p) => managedSet.has(p));

  return {
    isGitRepo: true,
    isWorktreeRoot,
    toplevel,
    gitDirKind,
    isSubmoduleOrNested,
    superproject,
    dirty: statusOk ? dirtyPaths.length > 0 : null,
    dirtyTargetPaths,
    statusOk,
    statusError,
    gitAvailable: true
  };
}

function stripIniCommentOutsideQuotes(rawVal) {
  let inSingle = false;
  let inDouble = false;
  let escaped = false;
  for (let i = 0; i < rawVal.length; i += 1) {
    const ch = rawVal[i];
    if (escaped) { escaped = false; continue; }
    if (inDouble) {
      if (ch === '\\') escaped = true;
      else if (ch === '"') inDouble = false;
      continue;
    }
    if (inSingle) {
      if (ch === '\'') inSingle = false;
      continue;
    }
    if (ch === '"') inDouble = true;
    else if (ch === '\'') inSingle = true;
    else if (ch === '#' || ch === ';') return rawVal.slice(0, i);
  }
  return rawVal;
}

function readSubmodulePathsFromGitmodules(repoRoot) {
  const rel = '.gitmodules';
  const rawStat = lstatOrNull(path.join(repoRoot, rel), rel);
  if (!rawStat || rawStat.isSymbolicLink() || !rawStat.isFile()) return [];
  const real = fs.realpathSync(path.join(repoRoot, rel));
  if (!isInside(repoRoot, real)) return [];
  const lines = normalizeTemplateText(fs.readFileSync(real, 'utf8')).split('\n');
  const out = [];
  let inSubmoduleSection = false;
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith(';')) continue;
    if (trimmed.startsWith('[')) {
      inSubmoduleSection = /^\[submodule\s+/i.test(trimmed);
      continue;
    }
    if (!inSubmoduleSection) continue;
    const m = /^path\s*=\s*(.+?)\s*$/.exec(trimmed);
    if (!m) continue;
    const val = stripIniCommentOutsideQuotes(m[1])
      .trim()
      .replace(/^["']|["']$/g, '')
      .replaceAll('\\', '/')
      .replace(/^\.\//, '')
      .replace(/\/+$/, '');
    if (!val) continue;
    try {
      out.push(shellPath(val));
    } catch {
      // 拒绝含 .. 或绝对路径的异常 .gitmodules 条目
    }
  }
  return [...new Set(out)].sort(compareCodePoints);
}

function hasSubprojectMarker(dirAbs, rootReal) {
  let entries;
  try {
    entries = fs.readdirSync(dirAbs, { withFileTypes: true });
  } catch {
    return false;
  }
  const engMarkers = new Set(['package.json', 'Cargo.toml', 'go.mod', 'pyproject.toml', 'build.gradle', 'pom.xml']);
  for (const entry of entries) {
    if (entry.isSymbolicLink()) continue;
    if (entry.isFile()) {
      if (engMarkers.has(entry.name) || entry.name.endsWith('.sln')) return true;
      if (/^(?:README|RELEASE|CHANGELOG)(?:\.(?:md|rst|txt))?$/i.test(entry.name)) return true;
    } else if (entry.isDirectory()) {
      if (entry.name === 'docs' || entry.name === 'specs') {
        try {
          if (isInside(rootReal, fs.realpathSync(path.join(dirAbs, entry.name)))) return true;
        } catch {
          return false;
        }
      }
    }
  }
  return false;
}

/**
 * 在排除集合与符号链接/Junction 防护内有界枚举：
 * 识别嵌套 `.git` 根、`.gitmodules` 声明的 submodule、根 Markdown、子项目根、TS 源码信号及目录是否为空。
 * 敏感文件与 `raw-qa/` 静默跳过，绝不输出路径或文件名。
 */
export function scanRepoBoundaries(repoRoot) {
  const nestedGitRoots = [];
  const symlinkEscapes = [];
  const excludedCategories = new Set();
  const rootMarkdownFiles = [];
  const subprojectRoots = [];
  let hasTsSource = false;
  let uiDirEmpty = true;
  let entryCount = 0;
  let truncated = false;

  const submodulePaths = readSubmodulePathsFromGitmodules(repoRoot);
  const docsDirsPresent = [];
  for (const cand of DOC_DIR_CANDIDATES) {
    const st = lstatOrNull(path.join(repoRoot, cand), cand);
    if (st && !st.isSymbolicLink() && st.isDirectory()) {
      const real = fs.realpathSync(path.join(repoRoot, cand));
      if (isInside(repoRoot, real)) docsDirsPresent.push(cand);
    }
  }

  const walk = (dirAbs, relPrefix, depth) => {
    if (entryCount >= BOUNDED_SCAN_MAX_ENTRIES) {
      truncated = true;
      return;
    }
    let dirents;
    try {
      dirents = fs.readdirSync(dirAbs, { withFileTypes: true }).sort((a, b) => compareCodePoints(a.name, b.name));
    } catch {
      truncated = true;
      return;
    }
    if (depth === 1) {
      uiDirEmpty = dirents.every((entry) => entry.name === '.git');
    }
    if (relPrefix !== '' && dirents.some((entry) => entry.name === '.git')) {
      nestedGitRoots.push(relPrefix);
      return;
    }

    for (const entry of dirents) {
      if (entryCount >= BOUNDED_SCAN_MAX_ENTRIES) {
        truncated = true;
        return;
      }
      entryCount += 1;
      const rel = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
      const full = path.join(dirAbs, entry.name);
      if (depth === 1 && entry.name === '.git') continue;

      const check = isExcludedOrSensitive(rel);
      if (check.excluded) {
        excludedCategories.add(check.reason);
        continue;
      }

      if (entry.isSymbolicLink()) {
        let escaped = true;
        try {
          const real = fs.realpathSync(full);
          escaped = !isInside(repoRoot, real);
        } catch {
          escaped = true;
        }
        if (escaped) symlinkEscapes.push(rel);
        continue; // 即使在仓内也不跟踪符号链接目录/文件
      }

      if (entry.isDirectory()) {
        if (depth === 1 && !submodulePaths.includes(rel)) {
          if (hasSubprojectMarker(full, repoRoot)) subprojectRoots.push(rel);
        }
        if (depth < BOUNDED_SCAN_MAX_DEPTH) {
          walk(full, rel, depth + 1);
        } else {
          truncated = true;
        }
      } else if (entry.isFile()) {
        if (depth === 1 && /\.md$/i.test(entry.name)) {
          rootMarkdownFiles.push(rel);
        }
        if (/\.tsx?$/i.test(entry.name) && !entry.name.endsWith('.d.ts')) {
          hasTsSource = true;
        }
      }
    }
  };

  walk(repoRoot, '', 1);
  const dedupedNested = [...new Set(nestedGitRoots)].sort(compareCodePoints);
  const filteredSubprojects = [...new Set(subprojectRoots)]
    .filter((p) => !dedupedNested.some((ng) => p === ng || p.startsWith(`${ng}/`)))
    .sort(compareCodePoints);
  return {
    nestedGitRoots: dedupedNested,
    submodulePaths,
    symlinkEscapes: [...new Set(symlinkEscapes)].sort(compareCodePoints),
    excludedCategories: [...excludedCategories].sort(compareCodePoints),
    docsDirsPresent,
    rootMarkdownFiles: rootMarkdownFiles.sort(compareCodePoints),
    subprojectRoots: filteredSubprojects,
    hasTsSource,
    uiDirEmpty,
    truncated
  };
}

// ---------------------------------------------------------------------------
// 包固定层检查与 preflight 入口
// ---------------------------------------------------------------------------

function inspectFixedLayerSnapshot(skillRoot) {
  let realSkillRoot;
  try {
    realSkillRoot = fs.realpathSync(skillRoot);
  } catch (err) {
    return {
      ok: false,
      path: 'references/DECISIONS.md',
      version: null,
      frontmatterVersion: null,
      sha256: null,
      detail: `无法读取 skill 目录或固定层快照：${err instanceof Error ? err.message : String(err)}`
    };
  }
  const readSafe = (rel) => {
    try {
      const parts = rel.split('/');
      let cur = realSkillRoot;
      for (let i = 0; i < parts.length; i += 1) {
        cur = path.join(cur, parts[i]);
        const st = lstatOrNull(cur, rel);
        if (!st || st.isSymbolicLink()) return null;
        if (i < parts.length - 1 ? !st.isDirectory() : !st.isFile()) return null;
      }
      const real = fs.realpathSync(cur);
      if (!isInside(realSkillRoot, real)) return null;
      return fs.readFileSync(real);
    } catch {
      return null;
    }
  };

  const decBuf = readSafe('references/DECISIONS.md');
  const skillBuf = readSafe('SKILL.md');
  if (!decBuf || !skillBuf) {
    return {
      ok: false,
      path: 'references/DECISIONS.md',
      version: null,
      frontmatterVersion: null,
      sha256: null,
      detail: '缺少包内 references/DECISIONS.md 或 SKILL.md（或存在越界符号链接）'
    };
  }
  const decText = normalizeTemplateText(decBuf.toString('utf8'));
  const skillText = normalizeTemplateText(skillBuf.toString('utf8'));
  const version = /^版本：(\d+\.\d+\.\d+)/m.exec(decText)?.[1] ?? null;
  const frontmatterVersion = /fixed layer \((\d+\.\d+\.\d+)\)/.exec(skillText.split('\n').slice(0, 12).join('\n'))?.[1] ?? null;
  const ok = Boolean(version && frontmatterVersion && version === frontmatterVersion);
  return {
    ok,
    path: 'references/DECISIONS.md',
    version,
    frontmatterVersion,
    sha256: sha256Hex(decBuf),
    ...(ok ? {} : { detail: `固定层版本（${version ?? '缺失'}）与 SKILL.md frontmatter（${frontmatterVersion ?? '缺失'}）不一致` })
  };
}

export function runPreflight({ cwd, scope = 'full', skillRoot }) {
  if (scope !== 'full' && scope !== 'docs-only') {
    throw new CliError(EXIT.USAGE, `--scope 只接受 full 或 docs-only，收到 ${JSON.stringify(scope)}`);
  }

  let pkgFailures = [];
  let pkgCheckOk = false;
  try {
    pkgFailures = checkPackage(skillRoot);
    pkgCheckOk = pkgFailures.length === 0;
  } catch (err) {
    pkgFailures = [{ check: 'manifest', detail: err instanceof Error ? err.message : String(err) }];
    pkgCheckOk = false;
  }
  const packageIntegrity = {
    ok: pkgCheckOk,
    failureCount: pkgFailures.length,
    failures: pkgFailures
  };
  const fixedLayerSnapshot = inspectFixedLayerSnapshot(skillRoot);

  const resolvedCwd = path.resolve(cwd);
  const blockingReasons = [];
  if (!packageIntegrity.ok) {
    blockingReasons.push('PACKAGE_INTEGRITY_FAILED: skill 包完整性检查失败，请重新安装 lazypack-setup，禁止从网络或别处补取资源');
  }
  if (!fixedLayerSnapshot.ok) {
    blockingReasons.push(`FIXED_LAYER_INVALID: ${fixedLayerSnapshot.detail ?? '固定层快照核验失败'}`);
  }

  let dirStat = null;
  let realRoot = null;
  try {
    dirStat = fs.statSync(resolvedCwd);
    if (dirStat.isDirectory()) {
      realRoot = fs.realpathSync(resolvedCwd);
    }
  } catch {
    dirStat = null;
  }
  const dirExists = Boolean(dirStat);
  const isDirectory = Boolean(dirStat?.isDirectory());
  let writable = false;
  if (realRoot) {
    try {
      fs.accessSync(realRoot, fs.constants.W_OK);
      writable = true;
    } catch {
      writable = false;
    }
  }
  const directory = {
    ok: dirExists && isDirectory && writable,
    exists: dirExists,
    isDirectory,
    writable
  };

  if (!directory.ok) {
    const msg = !dirExists
      ? `TARGET_DIR_MISSING: 目标目录不存在：${resolvedCwd}`
      : !isDirectory
        ? `TARGET_NOT_DIRECTORY: 目标路径不是目录：${resolvedCwd}`
        : `TARGET_NOT_WRITABLE: 目标目录不可写：${resolvedCwd}`;
    blockingReasons.push(msg);
    return {
      schema: PREFLIGHT_SCHEMA,
      scope,
      ok: false,
      cwd: resolvedCwd,
      repoRoot: realRoot,
      checks: {
        directory,
        packageIntegrity,
        fixedLayerSnapshot,
        git: { ok: false, isGitRepo: false, isWorktreeRoot: false, nestedGitRoots: [], submodulePaths: [], dirty: false, dirtyTargetPaths: [] },
        issueTracker: { ok: false, path: 'docs/agents/issue-tracker.md', exists: false },
        residentEntry: { ok: false, selected: null },
        docsOnlyReady: { ok: false, applicable: scope === 'docs-only', hasDocsDir: false, docsDirsPresent: [] }
      },
      aiChecksRequired: [],
      blockingReasons,
      relayHint: null
    };
  }

  const gitProbe = probeGitWorkspace(realRoot);
  const boundaries = scanRepoBoundaries(realRoot);
  const gitSubdirBlock = gitProbe.isGitRepo && !gitProbe.isWorktreeRoot;
  const gitOk = gitProbe.isGitRepo && gitProbe.isWorktreeRoot && gitProbe.statusOk;
  const git = {
    ok: gitOk,
    ...gitProbe,
    nestedGitRoots: boundaries.nestedGitRoots,
    submodulePaths: boundaries.submodulePaths,
    symlinkEscapes: boundaries.symlinkEscapes
  };
  if (gitSubdirBlock) {
    blockingReasons.push(
      `GIT_SUBDIR_NOT_WORKTREE_ROOT: --cwd 落在父 Git 仓库子目录（实际工作树根为 ${gitProbe.toplevel}），拒绝操作父仓根目录与配置`
    );
  } else if (!gitProbe.isGitRepo) {
    blockingReasons.push(
      scope === 'docs-only'
        ? 'DOCS_ONLY_NOT_GIT_REPO: --scope docs-only 需要目标目录为 Git 仓库根'
        : 'PREFLIGHT_NOT_GIT_REPO: 目标目录不是 Git 仓库根（请先初始化独立 Git 仓库后再运行 /lazypack-setup）'
    );
  } else if (!gitProbe.statusOk) {
    blockingReasons.push(
      `GIT_STATUS_FAILED: 无法读取 Git 工作区状态（${gitProbe.statusError ?? '未知错误'}）`
    );
  }

  const issueTracker = checkIssueTrackerSubstantive(realRoot);
  const residentEntry = inspectResidentEntry(realRoot);
  const hasDocsDir = boundaries.docsDirsPresent.length > 0;
  const docsOnlyReady = {
    ok: gitOk && hasDocsDir,
    applicable: scope === 'docs-only',
    hasDocsDir,
    docsDirsPresent: boundaries.docsDirsPresent
  };

  if (scope === 'full') {
    if (!issueTracker.ok) {
      blockingReasons.push(
        issueTracker.unsafeReason
          ? `PREFLIGHT_ISSUE_TRACKER_UNSAFE: ${issueTracker.unsafeReason}`
          : 'PREFLIGHT_ISSUE_TRACKER_INVALID: docs/agents/issue-tracker.md 缺失、为空或缺少实质正文'
      );
    }
    if (!residentEntry.ok) {
      blockingReasons.push(
        residentEntry.unsafeReason
          ? `PREFLIGHT_RESIDENT_UNSAFE: ${residentEntry.unsafeReason}`
          : 'PREFLIGHT_RESIDENT_INVALID: 常驻入口（CLAUDE.md/AGENTS.md）缺失或 ## Agent skills 作用域内未指向 docs/agents/issue-tracker.md'
      );
    }
  } else if (!hasDocsDir) {
    blockingReasons.push('DOCS_ONLY_MISSING_DOCS_DIR: --scope docs-only 未检测到 docs/ 等文档目录');
  }

  const aiChecksRequired = [];
  if (scope === 'full' && issueTracker.ok) {
    aiChecksRequired.push({
      id: 'issue-tracker-substantive',
      path: 'docs/agents/issue-tracker.md',
      basis: 'references/verification.md §1.1',
      reason: '工具只核验文件非空且含标题外正文；正文是否构成实质性跟踪说明（非空模板或占位数句）须由 AI 语义核验'
    });
  }

  const ok = scope === 'full'
    ? directory.ok && packageIntegrity.ok && fixedLayerSnapshot.ok && gitOk && issueTracker.ok && residentEntry.ok
    : directory.ok && packageIntegrity.ok && fixedLayerSnapshot.ok && gitOk && docsOnlyReady.ok;

  let relayHint = null;
  if (scope === 'full' && (!issueTracker.ok || !residentEntry.ok)) {
    relayHint = [
      '[前置检查未通过]',
      `- docs/agents/issue-tracker.md: ${issueTracker.ok ? '有效' : '缺失或为空模板'}`,
      `- 常驻入口 (CLAUDE.md / AGENTS.md): ${residentEntry.ok ? '有效' : '缺失 ## Agent skills 块或作用域内未指向 tracker'}`,
      '',
      '请先运行 /setup-matt-pocock-skills 完成前置配置，再运行 /lazypack-setup。'
    ].join('\n');
  }

  return {
    schema: PREFLIGHT_SCHEMA,
    scope,
    ok,
    cwd: resolvedCwd,
    repoRoot: realRoot,
    checks: {
      directory,
      packageIntegrity,
      fixedLayerSnapshot,
      git,
      issueTracker,
      residentEntry,
      docsOnlyReady
    },
    aiChecksRequired,
    blockingReasons,
    relayHint
  };
}

// ---------------------------------------------------------------------------
// 第 2 步第 1–10 项只读探测（scan 补全）
// ---------------------------------------------------------------------------

/** 纯文件系统查找 PATH 中的可执行命令；绝不 spawn 外部工具。 */
export function findToolOnPath(command, { platform = process.platform, pathEnv = process.env.PATH ?? process.env.Path ?? '' } = {}) {
  const dirs = pathEnv.split(path.delimiter).map((d) => d.trim().replace(/^"(.*)"$/, '$1')).filter(Boolean);
  const hasExt = /\.[A-Za-z0-9]+$/.test(command);
  const exts = platform === 'win32'
    ? (hasExt ? [''] : ['.com', '.exe', '.cmd', '.bat', ''])
    : [''];

  for (const dir of dirs) {
    for (const ext of exts) {
      const candidate = path.join(dir, `${command}${ext}`);
      try {
        const st = fs.statSync(candidate);
        if (!st.isFile()) continue;
        if (platform !== 'win32') {
          fs.accessSync(candidate, fs.constants.X_OK);
        }
        return true;
      } catch {
        // 继续查找下一候选
      }
    }
  }
  return false;
}

function readSafeRepoTextOrNull(repoRoot, relPath, label) {
  const target = resolveSafeRepoTarget(repoRoot, relPath, { expectedKind: 'file' });
  if (!target.stat) return null;
  return {
    abs: target.abs,
    buf: fs.readFileSync(target.abs),
    text: normalizeTemplateText(fs.readFileSync(target.abs, 'utf8')),
    label
  };
}

function readOptionalSafeText(repoRoot, relPath) {
  const st = lstatOrNull(path.join(repoRoot, ...relPath.split('/')), relPath);
  if (!st || st.isSymbolicLink() || !st.isFile()) return null;
  const real = fs.realpathSync(path.join(repoRoot, ...relPath.split('/')));
  if (!isInside(repoRoot, real)) return null;
  return { abs: real, buf: fs.readFileSync(real), text: normalizeTemplateText(fs.readFileSync(real, 'utf8')) };
}

function hasRegularRepoFile(repoRoot, relPath) {
  const st = lstatOrNull(path.join(repoRoot, ...relPath.split('/')), relPath);
  if (!st || st.isSymbolicLink() || !st.isFile()) return false;
  try {
    return isInside(repoRoot, fs.realpathSync(path.join(repoRoot, ...relPath.split('/'))));
  } catch {
    return false;
  }
}

function hasRegularRepoDir(repoRoot, relPath) {
  const st = lstatOrNull(path.join(repoRoot, ...relPath.split('/')), relPath);
  if (!st || st.isSymbolicLink() || !st.isDirectory()) return false;
  try {
    return isInside(repoRoot, fs.realpathSync(path.join(repoRoot, ...relPath.split('/'))));
  } catch {
    return false;
  }
}

function stripTomlComment(line) {
  let inSingle = false;
  let inDouble = false;
  let escaped = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (escaped) { escaped = false; continue; }
    if (inDouble) {
      if (ch === '\\') escaped = true;
      else if (ch === '"') inDouble = false;
      continue;
    }
    if (inSingle) {
      if (ch === '\'') inSingle = false;
      continue;
    }
    if (ch === '"') inDouble = true;
    else if (ch === '\'') inSingle = true;
    else if (ch === '#') return line.slice(0, i);
  }
  return line;
}

function probeLanguageManifests(repoRoot, boundaries) {
  const rootFiles = [
    'package.json', 'tsconfig.json', 'pnpm-workspace.yaml',
    'pnpm-lock.yaml', 'yarn.lock', 'package-lock.json', 'bun.lock', 'bun.lockb',
    'pyproject.toml', 'setup.py', 'setup.cfg', 'requirements.txt',
    'uv.lock', 'poetry.lock', 'pdm.lock', 'Pipfile',
    'Cargo.toml', 'go.mod', 'pom.xml', 'build.gradle'
  ];
  const present = Object.fromEntries(rootFiles.map((file) => [file, hasRegularRepoFile(repoRoot, file)]));
  const pathTools = {
    uv: findToolOnPath('uv'),
    pnpm: findToolOnPath('pnpm'),
    npm: findToolOnPath('npm'),
    node: findToolOnPath('node'),
    git: findToolOnPath('git')
  };

  let pkgManagerField = null;
  const tsTestFrameworks = [];
  const pkgStat = lstatOrNull(path.join(repoRoot, 'package.json'), 'package.json');
  if (pkgStat) {
    if (pkgStat.isSymbolicLink() || !pkgStat.isFile()) {
      throw new CliError(EXIT.ERROR, 'package.json 不是普通文件（符号链接或目录），不读取');
    }
    const pkgSafe = readSafeRepoTextOrNull(repoRoot, 'package.json', 'package.json');
    if (pkgSafe) {
      const pkg = readJsonFile(pkgSafe.abs, 'package.json');
      if (!isPlainObject(pkg)) {
        throw new CliError(EXIT.ERROR, 'package.json 顶层必须是对象');
      }
      if (typeof pkg.packageManager === 'string' && pkg.packageManager.trim() !== '') {
        pkgManagerField = pkg.packageManager.split('@')[0];
      }
      const allDeps = {
        ...(isPlainObject(pkg.dependencies) ? pkg.dependencies : {}),
        ...(isPlainObject(pkg.devDependencies) ? pkg.devDependencies : {})
      };
      for (const fw of ['vitest', 'jest', 'mocha', 'karma']) {
        if (Object.hasOwn(allDeps, fw)) tsTestFrameworks.push(fw);
      }
    }
  }

  let hasPoetryConfig = false;
  let hasPdmConfig = false;
  const pyproject = readOptionalSafeText(repoRoot, 'pyproject.toml');
  if (pyproject) {
    for (const rawLine of pyproject.text.split('\n')) {
      const clean = stripTomlComment(rawLine).trim();
      if (/^\[tool\.poetry(?:\.|\])/.test(clean)) hasPoetryConfig = true;
      if (/^\[tool\.pdm(?:\.|\])/.test(clean)) hasPdmConfig = true;
    }
  }

  const pyManagers = [];
  if (present['uv.lock']) pyManagers.push('uv');
  if (present['poetry.lock'] || hasPoetryConfig) pyManagers.push('poetry');
  if (present['pdm.lock'] || hasPdmConfig) pyManagers.push('pdm');
  if (present.Pipfile) pyManagers.push('pipenv');
  const nonUvPy = pyManagers.filter((m) => m !== 'uv');

  const tsManagers = [];
  if (present['pnpm-lock.yaml'] || pkgManagerField === 'pnpm') tsManagers.push('pnpm');
  if (present['yarn.lock'] || pkgManagerField === 'yarn') tsManagers.push('yarn');
  if (present['package-lock.json'] || pkgManagerField === 'npm') tsManagers.push('npm');
  if (present['bun.lock'] || present['bun.lockb'] || pkgManagerField === 'bun') tsManagers.push('bun');
  const nonPnpmTs = tsManagers.filter((m) => m !== 'pnpm');

  const hasPyManifest = present['pyproject.toml'] || present['setup.py'] || present['setup.cfg'] || present['requirements.txt'];
  const hasTsManifest = present['package.json'];
  const hasOtherNonPy = present['package.json'] || present['Cargo.toml'] || present['go.mod'] || present['pom.xml'] || present['build.gradle'];
  const hasOtherNonTs = hasPyManifest || present['Cargo.toml'] || present['go.mod'] || present['pom.xml'] || present['build.gradle'];

  let pyPriority;
  let pyBranch;
  if (nonUvPy.length > 0) {
    pyPriority = 2;
    pyBranch = 'alternative-manager';
  } else if (present['pyproject.toml'] && pathTools.uv) {
    pyPriority = 3;
    pyBranch = 'full-support';
  } else if (present['pyproject.toml'] && !pathTools.uv) {
    pyPriority = 4;
    pyBranch = 'uv-binary-missing';
  } else if (!present['pyproject.toml'] && (present['setup.py'] || present['setup.cfg'] || present['requirements.txt'])) {
    pyPriority = 5;
    pyBranch = 'unsupported-legacy-layout';
  } else {
    pyPriority = 6;
    pyBranch = 'uninitialized-python-project';
  }

  const tsSignal = present['tsconfig.json'] || boundaries.hasTsSource;
  let tsPriority;
  let tsBranch;
  if (hasTsManifest && nonPnpmTs.length > 0) {
    tsPriority = 2;
    tsBranch = 'alternative-manager';
  } else if (hasTsManifest && tsSignal && pathTools.pnpm) {
    tsPriority = 3;
    tsBranch = 'full-support';
  } else if (hasTsManifest && tsSignal && !pathTools.pnpm) {
    tsPriority = 4;
    tsBranch = 'pnpm-binary-missing';
  } else if (hasTsManifest && !tsSignal) {
    tsPriority = 5;
    tsBranch = 'unsupported-legacy-layout';
  } else if (!hasTsManifest && !hasOtherNonTs) {
    tsPriority = 6;
    tsBranch = 'new-ts-candidate';
  } else {
    tsPriority = null;
    tsBranch = 'uninitialized-ts-project';
  }

  const isMultilang = Boolean(
    (hasPyManifest && hasOtherNonPy) ||
    (hasTsManifest && hasOtherNonTs) ||
    (present['Cargo.toml'] && (hasPyManifest || hasTsManifest || present['go.mod'])) ||
    (present['go.mod'] && (hasPyManifest || hasTsManifest || present['Cargo.toml']))
  );

  return {
    files: present,
    pathTools,
    isMultilang,
    tsTestFrameworks: tsTestFrameworks.sort(compareCodePoints),
    python: {
      hasManifest: Boolean(hasPyManifest),
      priority: pyPriority,
      branch: pyBranch,
      managers: [...new Set(pyManagers)].sort(compareCodePoints),
      multilangNote: Boolean(hasOtherNonPy)
    },
    ts: {
      hasManifest: Boolean(hasTsManifest),
      tsSignal: Boolean(tsSignal),
      priority: tsPriority,
      branch: tsBranch,
      managers: [...new Set(tsManagers)].sort(compareCodePoints),
      packageManagerField: pkgManagerField,
      emptyOrNoManifest: !hasTsManifest && !hasOtherNonTs,
      uiDirEmpty: boundaries.uiDirEmpty,
      multilangNote: Boolean(hasOtherNonTs)
    }
  };
}

function probeMutationConfig(repoRoot) {
  const tsConfigs = [];
  for (const rel of ['stryker.conf.js', 'stryker.conf.mjs', '.stryker.conf.json']) {
    if (hasRegularRepoFile(repoRoot, rel)) tsConfigs.push(rel);
  }
  const pyConfigs = [];
  const pyproject = readOptionalSafeText(repoRoot, 'pyproject.toml');
  if (pyproject) {
    for (const rawLine of pyproject.text.split('\n')) {
      const clean = stripTomlComment(rawLine).trim();
      if (/^\[tool\.mutmut(?:\.|\])/.test(clean)) {
        pyConfigs.push('pyproject.toml#[tool.mutmut]');
        break;
      }
    }
  }
  const setupCfg = readOptionalSafeText(repoRoot, 'setup.cfg');
  if (setupCfg) {
    if (/^\s*\[mutmut\]\s*$/m.test(setupCfg.text)) {
      pyConfigs.push('setup.cfg#[mutmut]');
    }
  }
  return {
    tsConfigs,
    pyConfigs,
    hasAny: tsConfigs.length > 0 || pyConfigs.length > 0
  };
}

function probeHookManager(repoRoot, gitProbe) {
  const hasHusky = hasRegularRepoDir(repoRoot, '.husky');
  const lefthookFile = ['lefthook.yml', '.lefthook.yml', 'lefthook.yaml', '.lefthook.yaml']
    .find((rel) => hasRegularRepoFile(repoRoot, rel)) ?? null;

  let hasSimpleGitHooks = false;
  if (hasRegularRepoFile(repoRoot, 'package.json')) {
    try {
      const pkg = JSON.parse(fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf8').replace(/^\uFEFF/, ''));
      if (isPlainObject(pkg) && Object.hasOwn(pkg, 'simple-git-hooks')) {
        hasSimpleGitHooks = true;
      }
    } catch {
      // package.json 语法错误将在 item 3/4 严格阻断
    }
  }

  let coreHooksPathLocal = null;
  let coreHooksPathEffective = null;
  if (gitProbe.isGitRepo) {
    const localProc = runReadOnlyGit(repoRoot, ['config', '--local', '--no-includes', '--null', '--get', 'core.hooksPath']);
    if (localProc.exit === 0) coreHooksPathLocal = localProc.stdout.replace(/\0$/, '');
    const effProc = runReadOnlyGit(repoRoot, ['config', '--includes', '--null', '--get', 'core.hooksPath']);
    if (effProc.exit === 0) coreHooksPathEffective = effProc.stdout.replace(/\0$/, '');
  }

  const detectedManagers = [];
  if (hasHusky) detectedManagers.push('husky');
  if (lefthookFile) detectedManagers.push('lefthook');
  if (hasSimpleGitHooks) detectedManagers.push('simple-git-hooks');

  return {
    detectedManagers,
    hasHusky,
    lefthookFile,
    hasSimpleGitHooks,
    coreHooksPathLocal,
    coreHooksPathEffective,
    nativeHookExists: hasRegularRepoFile(repoRoot, '.githooks/pre-commit')
  };
}

function inspectManagedArtifactStatus(repoRoot, relPath, expectedBlock) {
  const rawStat = lstatOrNull(path.join(repoRoot, ...relPath.split('/')), relPath);
  if (!rawStat) {
    return { path: relPath, block: expectedBlock, state: 'missing', header: null, currentFp: null, hasBom: false, eol: null };
  }
  if (rawStat.isSymbolicLink() || !rawStat.isFile()) {
    return { path: relPath, block: expectedBlock, state: 'broken', header: null, currentFp: null, hasBom: false, eol: null };
  }
  const real = fs.realpathSync(path.join(repoRoot, ...relPath.split('/')));
  if (!isInside(repoRoot, real)) {
    return { path: relPath, block: expectedBlock, state: 'broken', header: null, currentFp: null, hasBom: false, eol: null };
  }
  const buf = fs.readFileSync(real);
  const hasBom = buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf;
  const eol = detectEol(hasBom ? buf.subarray(3) : buf);
  const scan = scanBlock(buf);

  let hookExtra = {};
  if (relPath === '.githooks/pre-commit') {
    const rawStr = (hasBom ? buf.subarray(3) : buf).toString('latin1');
    const firstNl = rawStr.indexOf('\n');
    const firstLine = firstNl >= 0 ? rawStr.slice(0, firstNl).replace(/\r$/, '') : rawStr.replace(/\r$/, '');
    const hasShebang = /^#![^\r\n]+$/.test(firstLine);
    const hasCr = buf.includes(0x0d);
    hookExtra = {
      firstLine: hasShebang ? firstLine : null,
      hasShebang,
      hasCr,
      hookShebangIssue: !hasShebang || hasBom || hasCr
    };
  }

  if (!scan.present) {
    return { path: relPath, block: expectedBlock, state: 'paused', header: null, currentFp: null, hasBom, eol, ...hookExtra };
  }
  if (!scan.wellFormed) {
    return { path: relPath, block: expectedBlock, state: 'broken', header: null, currentFp: null, hasBom, eol, ...hookExtra };
  }
  const header = parseStrictMarkers(scan.startLine.text, scan.endLine.text);
  const expectedStyle = expectedBlock === 'pre-commit-hook' ? 'sh' : 'md';
  if (!header.ok || header.block !== expectedBlock || header.style !== expectedStyle) {
    return { path: relPath, block: expectedBlock, state: 'broken', header: null, currentFp: null, hasBom, eol, ...hookExtra };
  }
  if (RESERVED_TOKEN.test(scan.startLine.text) || RESERVED_TOKEN.test(scan.body.toString('utf8'))) {
    return { path: relPath, block: expectedBlock, state: 'broken', header: null, currentFp: null, hasBom, eol, ...hookExtra };
  }
  const currentFp = fp16(lfNormalize(scan.body));
  const state = currentFp === header.fp ? 'managed' : 'drift';
  return {
    path: relPath,
    block: expectedBlock,
    state,
    header: { src: header.src, gen: header.gen, input: header.input, fp: header.fp },
    currentFp,
    hasBom,
    eol,
    ...hookExtra
  };
}

function inspectUnmanagedSeedStatus(repoRoot, relPath) {
  const st = lstatOrNull(path.join(repoRoot, ...relPath.split('/')), relPath);
  if (!st) return { path: relPath, exists: false, isRegularFile: false, nonEmpty: false };
  if (st.isSymbolicLink() || !st.isFile()) return { path: relPath, exists: true, isRegularFile: false, nonEmpty: false };
  const real = fs.realpathSync(path.join(repoRoot, ...relPath.split('/')));
  if (!isInside(repoRoot, real)) return { path: relPath, exists: true, isRegularFile: false, nonEmpty: false };
  return { path: relPath, exists: true, isRegularFile: true, nonEmpty: st.size > 0 };
}

function probeRetentionStatus(repoRoot, rolesArtifactStatus) {
  const rolesSafe = readOptionalSafeText(repoRoot, 'docs/agents/roles.md');
  const hasRetentionHeading = Boolean(rolesSafe && /^##[ \t]+3\./m.test(rolesSafe.text));
  const cluePaths = {
    'docs/ideas/inbox.md': hasRegularRepoFile(repoRoot, 'docs/ideas/inbox.md'),
    'docs/plantree/ideas': hasRegularRepoDir(repoRoot, 'docs/plantree/ideas'),
    'docs/ideas': hasRegularRepoDir(repoRoot, 'docs/ideas'),
    'docs/interviews': hasRegularRepoDir(repoRoot, 'docs/interviews'),
    'docs/raw-qa': hasRegularRepoDir(repoRoot, 'docs/raw-qa') // 只检查目录是否存在，绝不读取内部文件
  };
  const machineInvalidPointers = [];
  if (rolesArtifactStatus?.state === 'broken') {
    machineInvalidPointers.push('broken-markers:docs/agents/roles.md');
  }
  let declaredIdeasPath = null;
  let declaredMinutesDir = null;
  if (rolesSafe && hasRetentionHeading) {
    const lines = rolesSafe.text.split('\n');
    const sec3Idx = lines.findIndex((l) => /^##[ \t]+3\./.test(l));
    let sec3End = lines.length;
    for (let i = sec3Idx + 1; i < lines.length; i += 1) {
      if (/^##[ \t]+[^3]/.test(lines[i])) {
        sec3End = i;
        break;
      }
    }
    const sec3Text = annotateMarkdownFences(lines.slice(sec3Idx, sec3End).join('\n'))
      .filter((entry) => !entry.insideFence)
      .map((entry) => entry.visible)
      .join('\n');
    const ideasMatch = /-\s*\*\*目标路径\*\*：`([^`\r\n]+)`（状态为 `exploration`）|-\s*想法池：`([^`\r\n]+)`/.exec(sec3Text);
    const minutesMatch = /-\s*\*\*目标路径\*\*：`([^`\r\n]+)`（状态为 `reference`）|-\s*纪要归档：`([^`\r\n]+)`/.exec(sec3Text);
    declaredIdeasPath = (ideasMatch?.[1] ?? ideasMatch?.[2] ?? null);
    declaredMinutesDir = (minutesMatch?.[1] ?? minutesMatch?.[2] ?? null);

    const checkDeclaredTarget = (rawTarget, kind, fieldLabel) => {
      if (!rawTarget) return null;
      const clean = rawTarget.trim().replaceAll('\\', '/').replace(/^\.\//, '').replace(/\/+$/, '');
      let safeRel;
      try {
        safeRel = shellPath(clean);
      } catch {
        machineInvalidPointers.push(`invalid-path:${fieldLabel}`);
        return null;
      }
      if (isExcludedOrSensitive(safeRel).excluded) {
        machineInvalidPointers.push(`sensitive-target:${fieldLabel}`);
        return safeRel;
      }
      const ok = kind === 'file'
        ? hasRegularRepoFile(repoRoot, safeRel)
        : hasRegularRepoDir(repoRoot, safeRel);
      if (!ok) {
        machineInvalidPointers.push(`missing-target:${safeRel}`);
      }
      return safeRel;
    };

    declaredIdeasPath = checkDeclaredTarget(declaredIdeasPath, 'file', 'ideas');
    declaredMinutesDir = checkDeclaredTarget(declaredMinutesDir, 'directory', 'minutes');
  }
  return {
    rolesState: rolesArtifactStatus?.state ?? 'missing',
    hasRetentionHeading,
    declaredPaths: {
      ideas: declaredIdeasPath,
      minutes: declaredMinutesDir
    },
    cluePaths,
    machineInvalidPointers: [...new Set(machineInvalidPointers)].sort(compareCodePoints),
    needsAiConsistencyCheck: true
  };
}

export function normalizeScanItems(scope = 'full', itemsOpt = null) {
  if (scope !== 'full' && scope !== 'docs-only') {
    throw new CliError(EXIT.USAGE, `--scope 只接受 full 或 docs-only，收到 ${JSON.stringify(scope)}`);
  }
  if (itemsOpt === null || itemsOpt === undefined) {
    return scope === 'docs-only' ? [...DOCS_ONLY_SCAN_ITEMS] : [4];
  }
  if (typeof itemsOpt === 'string') {
    const trimmed = itemsOpt.trim();
    if (trimmed === 'all') {
      return scope === 'docs-only' ? [...DOCS_ONLY_SCAN_ITEMS] : [...ALL_SCAN_ITEMS];
    }
    if (!trimmed) throw new CliError(EXIT.USAGE, '--items 不能为空');
    const parsed = trimmed.split(',').map((tok) => {
      const part = tok.trim();
      if (!/^\d+$/.test(part)) throw new CliError(EXIT.USAGE, `--items 包含非法项号：${part}`);
      const num = Number(part);
      if (!ALL_SCAN_ITEMS.includes(num)) throw new CliError(EXIT.USAGE, `--items 项号必须在 1–10 之间，收到 ${num}`);
      return num;
    });
    return [...new Set(parsed)].sort((a, b) => a - b);
  }
  if (Array.isArray(itemsOpt)) {
    const valid = itemsOpt.every((n) => Number.isInteger(n) && ALL_SCAN_ITEMS.includes(n));
    if (!valid || itemsOpt.length === 0) throw new CliError(EXIT.USAGE, 'items 必须是 1–10 整数组成的非空数组');
    return [...new Set(itemsOpt)].sort((a, b) => a - b);
  }
  throw new CliError(EXIT.USAGE, '--items 参数类型非法');
}

export function scanRepoProbes(repoRoot, { scope = 'full', items = null, scanExistingCommandsFn }) {
  const covers = normalizeScanItems(scope, items);
  const coverSet = new Set(covers);
  const facts = [];

  const needsGit = coverSet.has(1) || coverSet.has(6) || coverSet.has(9);
  const needsBoundaries = coverSet.has(3) || coverSet.has(10);
  const gitProbe = needsGit ? probeGitWorkspace(repoRoot) : null;
  const boundaries = needsBoundaries ? scanRepoBoundaries(repoRoot) : null;

  if (coverSet.has(1)) {
    facts.push({
      id: 'git:workspace',
      item: 1,
      kind: 'git-workspace',
      value: {
        isGitRepo: gitProbe.isGitRepo,
        isWorktreeRoot: gitProbe.isWorktreeRoot,
        gitDirKind: gitProbe.gitDirKind,
        isSubmoduleOrNested: gitProbe.isSubmoduleOrNested,
        statusOk: gitProbe.statusOk,
        ...(gitProbe.statusError ? { statusError: gitProbe.statusError } : {}),
        dirty: gitProbe.dirty,
        dirtyTargetPaths: gitProbe.dirtyTargetPaths
      },
      source: 'machine',
      evidence: { path: '.git', locator: 'git-worktree', command: 'git --no-optional-locks status --porcelain=v1 -z' }
    });
  }

  if (coverSet.has(2)) {
    const resident = inspectResidentEntry(repoRoot);
    facts.push({
      id: 'resident:entry',
      item: 2,
      kind: 'resident-entry',
      value: {
        selected: resident.selected,
        claudeExists: resident.claudeExists,
        agentsExists: resident.agentsExists,
        bothPresent: resident.bothPresent,
        hasAgentSkillsHeading: resident.hasAgentSkillsHeading,
        linksIssueTrackerInScope: resident.linksIssueTrackerInScope,
        linksDomainMdInScope: resident.linksDomainMdInScope
      },
      source: 'machine',
      evidence: { path: resident.selected ?? 'AGENTS.md', locator: 'resident-entry' }
    });
  }

  if (coverSet.has(3)) {
    facts.push({
      id: 'lang:manifests',
      item: 3,
      kind: 'language-manifests',
      value: probeLanguageManifests(repoRoot, boundaries),
      source: 'machine',
      evidence: { path: '.', locator: 'root-manifests-and-PATH' }
    });
  }

  if (coverSet.has(4)) {
    if (typeof scanExistingCommandsFn !== 'function') {
      throw new CliError(EXIT.ERROR, '内部错误：scanRepoProbes 缺少 scanExistingCommandsFn');
    }
    facts.push(...scanExistingCommandsFn(repoRoot));
  }

  if (coverSet.has(5)) {
    facts.push({
      id: 'mutation:config',
      item: 5,
      kind: 'mutation-config',
      value: probeMutationConfig(repoRoot),
      source: 'machine',
      evidence: { path: '.', locator: 'mutation-configs' }
    });
  }

  if (coverSet.has(6)) {
    facts.push({
      id: 'hooks:manager',
      item: 6,
      kind: 'hook-manager',
      value: probeHookManager(repoRoot, gitProbe),
      source: 'machine',
      evidence: { path: '.', locator: 'hook-managers-and-git-config' }
    });
  }

  let rolesStatus = null;
  if (coverSet.has(7)) {
    for (const [relPath, block] of ARTIFACT_BLOCK_CANDIDATES) {
      const value = inspectManagedArtifactStatus(repoRoot, relPath, block);
      if (relPath === 'docs/agents/roles.md') rolesStatus = value;
      facts.push({
        id: `artifact:${relPath}`,
        item: 7,
        kind: 'artifact-status',
        value,
        source: 'machine',
        evidence: { path: relPath, locator: 'managed-block-scan' }
      });
    }
    for (const relPath of UNMANAGED_SEED_CANDIDATES) {
      facts.push({
        id: `seed:${relPath}`,
        item: 7,
        kind: 'unmanaged-seed-status',
        value: inspectUnmanagedSeedStatus(repoRoot, relPath),
        source: 'machine',
        evidence: { path: relPath, locator: 'file-stat' }
      });
    }
  }

  if (coverSet.has(8)) {
    if (!rolesStatus) rolesStatus = inspectManagedArtifactStatus(repoRoot, 'docs/agents/roles.md', 'agent-roles');
    facts.push({
      id: 'retention:status',
      item: 8,
      kind: 'retention-status',
      value: probeRetentionStatus(repoRoot, rolesStatus),
      source: 'machine',
      evidence: { path: 'docs/agents/roles.md', locator: 'retention-probes' }
    });
  }

  if (coverSet.has(9)) {
    const hookStatus = inspectManagedArtifactStatus(repoRoot, '.githooks/pre-commit', 'pre-commit-hook');
    const pathCommands = {
      git: gitProbe.gitAvailable && findToolOnPath('git'),
      node: findToolOnPath('node'),
      uv: findToolOnPath('uv'),
      pnpm: findToolOnPath('pnpm'),
      gh: findToolOnPath('gh')
    };
    facts.push({
      id: 'roles:capabilities',
      item: 9,
      kind: 'role-capabilities',
      value: {
        codegraphIndexed: hasRegularRepoDir(repoRoot, '.codegraph'),
        hookWired: hookStatus.state === 'managed',
        pathCommands,
        sessionCallableChecked: false
      },
      source: 'machine',
      evidence: { path: '.', locator: 'role-capabilities-readonly' }
    });
  }

  if (coverSet.has(10)) {
    const issueTracker = checkIssueTrackerSubstantive(repoRoot);
    facts.push({
      id: 'docs:boundaries',
      item: 10,
      kind: 'doc-boundaries',
      value: {
        artifactsRegisterExists: hasRegularRepoFile(repoRoot, 'docs/ARTIFACTS.md'),
        issueTrackerExists: issueTracker.exists && issueTracker.isRegularFile,
        docsDirsPresent: boundaries.docsDirsPresent,
        nestedGitRoots: boundaries.nestedGitRoots,
        submodulePaths: boundaries.submodulePaths,
        symlinkEscapes: boundaries.symlinkEscapes,
        rootMarkdownFiles: boundaries.rootMarkdownFiles,
        subprojectRoots: boundaries.subprojectRoots,
        uiDirEmpty: boundaries.uiDirEmpty,
        excludedCategories: boundaries.excludedCategories,
        truncated: boundaries.truncated
      },
      source: 'machine',
      evidence: { path: '.', locator: 'bounded-doc-scan' }
    });
  }

  facts.sort((a, b) => compareCodePoints(a.id, b.id));
  return { scope, covers, facts };
}

export function buildFactsFileWithProbes(cwd, { scope = 'full', items = null, scanExistingCommandsFn }) {
  const repoRoot = realRepoRoot(cwd);
  const { scope: normScope, covers, facts } = scanRepoProbes(repoRoot, { scope, items, scanExistingCommandsFn });
  return {
    schema: FACTS_SCHEMA,
    scope: normScope,
    covers,
    facts,
    judgments: [],
    machineFp: digest(facts)
  };
}
