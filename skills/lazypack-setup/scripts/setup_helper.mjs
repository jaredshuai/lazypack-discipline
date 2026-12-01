#!/usr/bin/env node
/**
 * setup_helper.mjs
 *
 * setup 管线入口（#113 结论的迁移顺序第 1 项，#114）。只用 Node 标准库。
 * 文件格式与取舍见 references/setup-pipeline.md；本文件是该格式的实现。
 *
 * 命令列表:
 *   scan --cwd <repoRoot> [--out <facts.json>]
 *       只读探测第 2 步第 4 项：既有质量门禁命令。输出事实文件
 *       (schema lazypack-facts/1, covers [4])，facts 里只有 kind=existing-command；
 *       根 package.json 的每个 scripts 条目都是一条事实。
 *   readback --cwd <repoRoot> [--out <readback.json>]
 *       只读第 2 步第 7 项：读回既有 Hook 的受管块与出处行。输出事实文件
 *       (schema lazypack-facts/1, covers [7])，状态固定在 hook:.githooks/pre-commit；
 *       valid / no-provenance 时另出四个 hook-slot 事实。不写目标仓，不执行 Hook。
 *   plan --cwd <repoRoot> --facts <facts.json> --answers <answers.json> [--readback <readback.json>] [--out <plan.json>]
 *       重扫目标仓并与事实文件的 machineFp 比对，一致才出计划
 *       (schema lazypack-plan/1)；本票只出 slots，不出 actions。
 *       带 --readback 时重跑读回比对，Hook 有命令以 Hook 为准。
 *   render、execute、verify：尚未迁入。
 *
 * 退出码: 0 成功 | 1 输入或内容错误（含事实文件自身被改坏、同槽冲突） | 2 用法错误（含缺 --cwd）
 *         | 3 输出路径不安全 | 4 目标仓自 scan 后变了（零输出）
 *
 * 要点：
 *   - invocation 由包管理器与脚本名合成（依据 packageManager 字段或锁文件，默认 npm），
 *     不是逐字摘录；逐字记录的是 definition，它只作证据，任何阶段都不拿它拆子命令。
 *   - 探测只读，不运行包管理器、构建工具或项目测试。
 *   - 事实、回答、计划文件必须写在目标仓之外。
 */

import crypto from 'node:crypto';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { scanBlock, parseStrictMarkers, fp16, lfNormalize, RESERVED_TOKEN } from './managed_blocks.mjs';

export const EXIT = Object.freeze({ OK: 0, ERROR: 1, USAGE: 2, UNSAFE: 3, STALE: 4 });
export const FACTS_SCHEMA = 'lazypack-facts/1';
export const ANSWERS_SCHEMA = 'lazypack-answers/1';
export const PLAN_SCHEMA = 'lazypack-plan/1';
/** 槽的固定顺序与 verification.md §3.3 的执行顺序一致。 */
export const SLOTS = Object.freeze(['format', 'lint', 'type', 'test']);
/** Hook provenance 行的固定字段顺序，必须与 managed-blocks.md §3.2 的语法一致。 */
export const PROVENANCE_SLOTS = Object.freeze(['format', 'lint', 'test', 'type']);
export const RESIDENT_POINTERS = Object.freeze({
  __ARTIFACTS_POINTER__: '- **产物登记册**：查阅 [docs/ARTIFACTS.md](docs/ARTIFACTS.md)，以登记册中的归属、状态和关系声明为准。',
  __STANDARDS_POINTER__: '- **编码标准**：查阅 [CODING_STANDARDS.md](CODING_STANDARDS.md)。',
  __RELEASE_POINTER__: '- **发版纪律**：查阅 [RELEASE.md](RELEASE.md)。',
  __ROLES_POINTER__: '- **角色与职责**：查阅 [docs/agents/roles.md](docs/agents/roles.md)，遵循各角色防撞车边界与项目指引。'
});
const TEMPLATE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'templates');
const RESIDENT_DEPENDENCIES = Object.freeze([
  { path: 'CODING_STANDARDS.md', token: '__STANDARDS_POINTER__' },
  { path: 'RELEASE.md', token: '__RELEASE_POINTER__' },
  { path: 'docs/ARTIFACTS.md', token: '__ARTIFACTS_POINTER__' },
  { path: 'docs/agents/roles.md', token: '__ROLES_POINTER__' }
]);
/** 脚本名到槽的对应：只认这几个名字；其余脚本默认不认领任何槽，要覆盖某个槽须由 AI 读脚本后写 coverage 判断。 */
const NAME_TO_SLOT = Object.freeze({
  format: 'format',
  lint: 'lint',
  type: 'type',
  typecheck: 'type',
  'type-check': 'type',
  test: 'test'
});

/** 名字到槽。只认自有键：`toString`、`constructor` 这类原型上的名字不是槽。 */
const slotForName = (name) => (Object.hasOwn(NAME_TO_SLOT, name) ? NAME_TO_SLOT[name] : undefined);

/**
 * 能安全拼进命令行的脚本名。Hook 用 shell 执行完整调用，名字里带空白、引号、`;`、`&`、`|`、`$`
 * 等字符会被当成另一段命令。这类脚本仍记成事实（参与指纹），但 invocation 为 null，不能认领槽。
 */
const SAFE_SCRIPT_NAME = /^[A-Za-z0-9_][A-Za-z0-9_:.\/@+-]*$/;
const JUDGMENT_KINDS = ['coverage', 'dissent', 'repo-visibility'];
const ANSWER_ORIGINS = ['interactive', 'preset'];

export class CliError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

// ---------------------------------------------------------------------------
// 规范序列化与摘要（references/managed-blocks.md §3.2：键按码点升序、紧凑 JSON、UTF-8；
// 摘要取 SHA-256 十六进制全长）
// ---------------------------------------------------------------------------

/** UTF-8 字节序与 Unicode 码点序一致，所以用字节比较排键。 */
function compareCodePoints(a, b) {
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

// ---------------------------------------------------------------------------
// 路径与文件
// ---------------------------------------------------------------------------

function realRepoRoot(cwd) {
  let real;
  try {
    real = fs.realpathSync(path.resolve(cwd));
  } catch {
    throw new CliError(EXIT.ERROR, `目标仓目录不存在：${cwd}`);
  }
  if (!fs.statSync(real).isDirectory()) throw new CliError(EXIT.ERROR, `目标仓不是目录：${cwd}`);
  return real;
}

function isInside(parent, child) {
  const rel = path.relative(parent, child);
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel));
}

/** 输出文件必须在目标仓之外；父目录取真实路径再比较（macOS 的临时目录经过符号链接）。 */
function assertSafeOutput(repoRoot, out) {
  const abs = path.resolve(out);
  let parent;
  try {
    parent = fs.realpathSync(path.dirname(abs));
  } catch {
    throw new CliError(EXIT.UNSAFE, `输出目录不存在：${path.dirname(abs)}`);
  }
  const target = path.join(parent, path.basename(abs));
  if (isInside(repoRoot, target)) {
    throw new CliError(EXIT.UNSAFE, `输出文件不能放在目标仓内：${out}（事实、回答、计划文件放系统临时目录下本次运行专用的子目录）`);
  }
  try {
    const stat = fs.lstatSync(target);
    if (stat.isSymbolicLink()) throw new CliError(EXIT.UNSAFE, `输出路径是符号链接：${out}`);
    if (stat.isFile() && stat.nlink > 1) {
      throw new CliError(EXIT.UNSAFE, `输出路径有多个硬链接，可能是目标仓文件的别名：${out}`);
    }
  } catch (err) {
    if (err instanceof CliError) throw err;
  }
  return target;
}

function readJsonFile(file, label) {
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

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

// ---------------------------------------------------------------------------
// scan：既有质量门禁命令（第 2 步第 4 项）
// ---------------------------------------------------------------------------

function detectPackageManager(repoRoot, manifest) {
  if (typeof manifest.packageManager === 'string') {
    const name = manifest.packageManager.split('@')[0];
    if (['npm', 'pnpm', 'yarn', 'bun'].includes(name)) return name;
  }
  const has = (file) => fs.existsSync(path.join(repoRoot, file));
  if (has('pnpm-lock.yaml')) return 'pnpm';
  if (has('yarn.lock')) return 'yarn';
  if (has('bun.lock') || has('bun.lockb')) return 'bun';
  return 'npm';
}

/** 项目现在怎么调用这个脚本。bun 的 `bun test` 是内置测试运行器，不是脚本，所以一律写 run。 */
function invocationFor(packageManager, scriptName) {
  if (!SAFE_SCRIPT_NAME.test(scriptName)) return null;
  if (scriptName === 'test' && packageManager !== 'bun') return `${packageManager} test`;
  return `${packageManager} run ${scriptName}`;
}

/**
 * `pnpm run test` 与 `pnpm test` 是同一个脚本的两种合法写法。读回比对时按同一调用
 * 处理，避免配方模板的 `run` 写法与扫描合成写法打成本不存在的冲突；仍然逐字保留
 * Hook 里的命令。省略 `run` 的规则按包管理器区分：npm 只认 test/start/stop/restart
 * 这四个生命周期脚本（`npm version` 是 npm 自己的命令，不是脚本），pnpm / yarn 对
 * 任意脚本名都允许省略 `run`。
 */
export function sameScriptInvocation(left, right) {
  const parse = (value) => /^(npm|pnpm|yarn) (run )?([A-Za-z0-9_][A-Za-z0-9_:.\/@+-]*)$/.exec(value);
  const a = parse(left);
  const b = parse(right);
  if (!a || !b || a[1] !== b[1] || a[3] !== b[3]) return false;
  if (Boolean(a[2]) === Boolean(b[2])) return true;
  if (a[1] !== 'npm') return true;
  const bare = a[2] ? b : a;
  return ['test', 'start', 'stop', 'restart'].includes(bare[3]);
}

export function scanExistingCommands(cwd) {
  const repoRoot = realRepoRoot(cwd);
  const manifestPath = path.join(repoRoot, 'package.json');
  let stat;
  try {
    stat = fs.lstatSync(manifestPath);
  } catch (err) {
    if (err?.code === 'ENOENT' || err?.code === 'ENOTDIR') return [];
    throw new CliError(EXIT.ERROR, `读取 package.json 的状态失败（${err?.code ?? err?.message}），不继续：${manifestPath}`);
  }
  if (!stat.isFile()) throw new CliError(EXIT.ERROR, 'package.json 不是普通文件（符号链接或目录），不读取');
  const manifest = readJsonFile(manifestPath, 'package.json');
  if (!isPlainObject(manifest) || !isPlainObject(manifest.scripts)) return [];

  const packageManager = detectPackageManager(repoRoot, manifest);
  const facts = [];
  for (const name of Object.keys(manifest.scripts)) {
    const definition = manifest.scripts[name];
    if (typeof definition !== 'string' || definition.trim() === '') continue;
    const locator = `scripts.${name}`;
    facts.push({
      id: `cmd:package.json#${locator}`,
      item: 4,
      kind: 'existing-command',
      value: {
        invocation: invocationFor(packageManager, name),
        cwd: '.',
        definedAt: { path: 'package.json', locator },
        definition
      },
      source: 'machine',
      evidence: { path: 'package.json', locator }
    });
  }
  facts.sort((a, b) => compareCodePoints(a.id, b.id));
  return facts;
}

export function buildFactsFile(cwd) {
  const facts = scanExistingCommands(cwd);
  return {
    schema: FACTS_SCHEMA,
    scope: 'full',
    covers: [4],
    facts,
    judgments: [],
    machineFp: digest(facts)
  };
}

// ---------------------------------------------------------------------------
// readback：既有 Hook 的出处行读回（第 2 步第 7 项，#128）
// ---------------------------------------------------------------------------

export const HOOK_PATH = '.githooks/pre-commit';
const HOOK_BLOCK = 'pre-commit-hook';
const HOOK_STATE_FACT_ID = `hook:${HOOK_PATH}`;
const HOOK_KINDS = ['hook-managed-block', 'hook-slot'];
const HOOK_STATES = ['absent', 'unmanaged', 'no-provenance', 'valid', 'drift', 'broken'];
const SLOT_STATUS_VALUES = ['wired', 'missing', 'install-failed', 'n/a'];
const PROVENANCE_LINE_RE = /^# lazypack:preset id=([a-z0-9][a-z0-9-]*) version=(\d+\.\d+\.\d+) format=(\S+) lint=(\S+) test=(\S+) type=(\S+)$/;
const EXISTING_PROVENANCE_LINE_RE = /^# lazypack:preset existing format=(\S+) lint=(\S+) test=(\S+) type=(\S+)$/;
const PROVENANCE_VALUE_RE = new RegExp(
  `^(${SLOT_STATUS_VALUES.join('|')}):(preset|existing|none):(recommended|declined|pre-existing|no-tool|install-error|not-applicable)$`
);
// 只认行首的注释，避免命令或说明文字里出现 `lazypack:preset` 被误判成出处行。
const PROVENANCE_MARKER_RE = /^\s*#\s*lazypack:preset\b/;
// §5.4 允许命令含换行，所以赋值要按单引号扫描，不能按行切分。
const SLOT_ASSIGNMENT_START_RE = /(^|\n)([A-Z][A-Z0-9]*)_(STATUS|CMD)='/g;

function hookStateValue() {
  return {
    path: HOOK_PATH,
    state: 'absent',
    header: null,
    currentFp: null,
    contentFp: null,
    block: null,
    preset: null,
    diff: null
  };
}

/** broken 状态不带任何恢复值：header、currentFp、block、preset 全清空，只留 diff 与原始内容指纹。 */
function markBroken(value, diff, contentFp = null) {
  value.state = 'broken';
  value.header = null;
  value.currentFp = null;
  value.block = null;
  value.preset = null;
  delete value.presets;
  value.contentFp = contentFp;
  value.diff = { line: null, ...diff };
  return value;
}

function lstatOrNull(abs, label) {
  try {
    return fs.lstatSync(abs);
  } catch (err) {
    if (err?.code === 'ENOENT' || err?.code === 'ENOTDIR') return null;
    throw new CliError(EXIT.ERROR, `读取 ${label} 的状态失败（${err?.code ?? err?.message}），不继续：${abs}`);
  }
}

function withoutBom(buf) {
  return buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf ? buf.subarray(3) : buf;
}

function lineNumberAt(buf, offset) {
  let line = 1;
  for (let i = 0; i < offset; i += 1) {
    if (buf[i] === 0x0a) line += 1;
  }
  return line;
}

function textLineAt(text, offset) {
  let line = 1;
  for (let i = 0; i < offset; i += 1) {
    if (text.charCodeAt(i) === 0x0a) line += 1;
  }
  return line;
}

/** 标记不完整时 scanBlock 不返回行号，这里自己找第一条 start/end 标记，供 diff 定位。 */
function firstMarkerLine(buf) {
  const lines = withoutBom(buf).toString('latin1').split('\n');
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i].replace(/\r$/, '');
    if (/^\s*(?:#|<!--)\s*lazypack:(?:start|end)\b/.test(line)) return i + 1;
  }
  return null;
}

function headerInfo(header) {
  return { src: header.src, gen: header.gen, input: header.input, fp: header.fp };
}

/**
 * 解析正文里的 `NAME_STATUS='...'` / `NAME_CMD='...'` 赋值。
 * §5.4 明确命令可能含换行，因此按单引号边界扫描整段正文，不按行切分；
 * 只接受行首的赋值，转义序列 `'\''` 还原为字面单引号。
 */
function parseAssignments(text) {
  const assignments = new Map();
  const errors = [];
  let match;
  SLOT_ASSIGNMENT_START_RE.lastIndex = 0;
  while ((match = SLOT_ASSIGNMENT_START_RE.exec(text)) !== null) {
    const name = match[2];
    const kind = match[3];
    const line = textLineAt(text, match.index + match[1].length);
    let index = SLOT_ASSIGNMENT_START_RE.lastIndex;
    let value = '';
    let closed = false;
    while (index < text.length) {
      if (text[index] === "'") {
        if (text[index + 1] === '\\' && text[index + 2] === "'" && text[index + 3] === "'") {
          value += "'";
          index += 4;
          continue;
        }
        closed = true;
        index += 1;
        break;
      }
      value += text[index];
      index += 1;
    }
    if (!closed) {
      errors.push({ name, kind, line, detail: '单引号赋值未闭合' });
      break;
    }
    let end = index;
    while (end < text.length && text[end] !== '\n') end += 1;
    if (text.slice(index, end).trim() !== '') {
      errors.push({ name, kind, line, detail: '闭合引号后还有多余内容' });
    }
    if (!assignments.has(name)) assignments.set(name, { STATUS: [], CMD: [] });
    assignments.get(name)[kind].push({ value, line });
    SLOT_ASSIGNMENT_START_RE.lastIndex = end;
  }
  return { assignments, errors };
}

function readHook(repoRoot) {
  const value = hookStateValue();
  let locator = 'none';
  const dirStat = lstatOrNull(path.join(repoRoot, '.githooks'), '.githooks');
  if (!dirStat) return { value, slotFacts: null, locator };
  if (dirStat.isSymbolicLink() || !dirStat.isDirectory()) {
    return {
      value: markBroken(value, {
        kind: 'not-a-regular-file',
        detail: '.githooks 不是普通目录（符号链接或文件），不读取',
        line: null
      }),
      slotFacts: null,
      locator: 'file'
    };
  }
  const fileAbs = path.join(repoRoot, HOOK_PATH);
  const fileStat = lstatOrNull(fileAbs, HOOK_PATH);
  if (!fileStat) return { value, slotFacts: null, locator: 'none' };
  if (fileStat.isSymbolicLink() || !fileStat.isFile()) {
    return {
      value: markBroken(value, {
        kind: 'not-a-regular-file',
        detail: `${HOOK_PATH} 不是普通文件（符号链接或目录），不读取`,
        line: null
      }),
      slotFacts: null,
      locator: 'file'
    };
  }

  let buf;
  try {
    buf = fs.readFileSync(fileAbs);
  } catch (err) {
    throw new CliError(EXIT.ERROR, `读不到 ${HOOK_PATH}（${err?.code ?? err?.message}）`);
  }
  // 内容指纹只给 broken/unmanaged 用：这两种状态没有可信的正文指纹，
  // 需要靠整个文件内容变化让 plan 发现「readback 之后 Hook 又变了」。
  // 与 fp 同一口径（去 BOM、CRLF→LF），否则 CRLF 检出或带 BOM 的同一份 Hook
  // 会算出不同的内容指纹，同一份记录换平台就误报变化。
  const contentFp = fp16(lfNormalize(withoutBom(buf)));
  const scan = scanBlock(buf);
  if (!scan.present) {
    value.state = 'unmanaged';
    value.contentFp = contentFp;
    return { value, slotFacts: null, locator: 'file' };
  }
  locator = 'lazypack:start';
  const startLineNo = scan.startLine ? lineNumberAt(buf, scan.startLine.start) : firstMarkerLine(buf);
  if (!scan.wellFormed) {
    return {
      value: markBroken(value, {
        kind: 'boundary',
        detail: '托管块标记不完整：需要恰好一对按顺序出现的 start/end 标记',
        line: startLineNo
      }, contentFp),
      slotFacts: null,
      locator
    };
  }

  const header = parseStrictMarkers(scan.startLine.text, scan.endLine.text);
  if (!header.ok) {
    return {
      value: markBroken(value, { kind: 'header', detail: header.reason, line: startLineNo }, contentFp),
      slotFacts: null,
      locator
    };
  }
  if (header.style !== 'sh') {
    return {
      value: markBroken(value, {
        kind: 'style-mismatch',
        detail: `托管块使用 ${header.style} 注释风格，Hook 必须是 sh`,
        line: startLineNo
      }, contentFp),
      slotFacts: null,
      locator
    };
  }
  if (header.block !== HOOK_BLOCK) {
    return {
      value: markBroken(value, {
        kind: 'unexpected-block',
        detail: `托管块名是 ${header.block}，期望 ${HOOK_BLOCK}`,
        line: startLineNo
      }, contentFp),
      slotFacts: null,
      locator
    };
  }
  locator = `lazypack:start block=${HOOK_BLOCK}`;

  const headerToken = RESERVED_TOKEN.exec(scan.startLine.text);
  const bodyToken = RESERVED_TOKEN.exec(scan.body.toString('latin1'));
  if (headerToken || bodyToken) {
    const line = headerToken
      ? lineNumberAt(buf, scan.startLine.start + headerToken.index)
      : lineNumberAt(buf, scan.bodyStart + bodyToken.index);
    return {
      value: markBroken(value, {
        kind: 'placeholder',
        detail: '托管块 header 或正文仍含未展开的保留模板变量',
        line
      }, contentFp),
      slotFacts: null,
      locator
    };
  }

  const block = { name: header.block, style: header.style };
  const currentFp = fp16(lfNormalize(scan.body));
  if (currentFp !== header.fp) {
    value.state = 'drift';
    value.header = headerInfo(header);
    value.currentFp = currentFp;
    value.block = block;
    value.diff = {
      kind: 'fp-mismatch',
      detail: `正文指纹与 header.fp 不一致（header ${header.fp}，当前 ${currentFp}）`,
      line: null
    };
    return { value, slotFacts: null, locator };
  }

  const bodyText = lfNormalize(scan.body).toString('utf8');
  const bodyLines = bodyText.split('\n');
  const provenanceLines = [];
  bodyLines.forEach((line, index) => {
    if (PROVENANCE_MARKER_RE.test(line)) provenanceLines.push(index);
  });
  const firstNonEmpty = bodyLines.findIndex((line) => line.trim() !== '');
  const bodyLineToFile = (bodyIndex) => (startLineNo == null ? null : startLineNo + bodyIndex + 1);

  let provenanceBySlot = null;
  let preset = null;
  let presets = null;
  let provenanceState = 'no-provenance';
  let provenanceEntries = null;
  if (provenanceLines.length >= 1) {
    if (provenanceLines[0] !== firstNonEmpty || provenanceLines.some((line, index) => line !== firstNonEmpty + index)) {
      return {
        value: markBroken(value, {
          kind: 'provenance-ambiguous',
          detail: 'lazypack:preset 出处行必须连续位于正文头部',
          line: bodyLineToFile(provenanceLines.find((line) => line !== firstNonEmpty) ?? provenanceLines[0])
        }, contentFp),
        slotFacts: null,
        locator
      };
    }
    const parsedLines = [];
    for (const index of provenanceLines) {
      const line = bodyLines[index];
      const match = PROVENANCE_LINE_RE.exec(line);
      const existing = EXISTING_PROVENANCE_LINE_RE.exec(line);
      if (!match && !existing) {
        return {
          value: markBroken(value, {
            kind: 'provenance-grammar',
            detail: '出处行不符合严格语法',
            line: bodyLineToFile(index)
          }, contentFp),
          slotFacts: null,
          locator
        };
      }
      const values = match ? match.slice(3) : existing.slice(1);
      const kind = match ? 'recipe' : 'existing';
      const parsed = { format: values[0], lint: values[1], test: values[2], type: values[3] };
      for (const slot of SLOTS) {
        const provenance = parsed[slot];
        if (!PROVENANCE_VALUE_RE.test(provenance)) {
          return {
            value: markBroken(value, {
              kind: 'provenance-grammar',
              detail: `出处行的 ${slot} 段不是 <state>:<source>:<reason>`,
              line: bodyLineToFile(index)
            }, contentFp),
            slotFacts: null,
            locator
          };
        }
        const source = provenance.split(':')[1];
        const expectedSource = kind === 'recipe' ? 'preset' : 'existing';
        if (source !== expectedSource) {
          return {
            value: markBroken(value, {
              kind: 'provenance-source',
              detail: `${kind === 'recipe' ? '配方' : '既有命令'}出处行的 ${slot} 段来源必须是 ${expectedSource}`,
              line: bodyLineToFile(index)
            }, contentFp),
            slotFacts: null,
            locator
          };
        }
      }
      parsedLines.push({
        kind,
        id: match ? match[1] : null,
        version: match ? match[2] : null,
        values: parsed
      });
    }
    const recipeLines = parsedLines.filter((entry) => entry.kind === 'recipe');
    const existingLines = parsedLines.filter((entry) => entry.kind === 'existing');
    const recipeIds = recipeLines.map((entry) => entry.id);
    const sortedRecipeIds = [...recipeIds].sort(compareCodePoints);
    if (recipeIds.some((id, index) => id !== sortedRecipeIds[index]) || new Set(recipeIds).size !== recipeIds.length) {
      return {
        value: markBroken(value, {
          kind: 'provenance-order',
          detail: '多配方出处行必须按 id 字典序且不得重复',
          line: bodyLineToFile(provenanceLines[0])
        }, contentFp),
        slotFacts: null,
        locator
      };
    }
    if (existingLines.length > 1 || (existingLines.length > 0 && recipeLines.length < 2)) {
      return {
        value: markBroken(value, {
          kind: 'provenance-shape',
          detail: 'existing 出处行只能在至少两个配方的多配方正文中出现一次',
          line: bodyLineToFile(provenanceLines[0])
        }, contentFp),
        slotFacts: null,
        locator
      };
    }
    if (recipeLines.length === 0) {
      return {
        value: markBroken(value, {
          kind: 'provenance-shape',
          detail: '出处行至少需要一条配方行；无配方时不得出现 existing 行',
          line: bodyLineToFile(provenanceLines[0])
        }, contentFp),
        slotFacts: null,
        locator
      };
    }
    const existingLine = existingLines[0] ?? null;
    provenanceEntries = [...recipeLines, ...(existingLine ? [existingLine] : [])];
    if (recipeLines.length === 1 && !existingLine) {
      provenanceBySlot = recipeLines[0].values;
      preset = { id: recipeLines[0].id, version: recipeLines[0].version };
    } else {
      presets = recipeLines.map((entry) => ({ id: entry.id, version: entry.version }));
      provenanceBySlot = Object.fromEntries(SLOTS.map((slot) => [slot, provenanceEntries.map((entry) => entry.values[slot])]));
    }
    provenanceState = 'valid';
  }

  const { assignments, errors } = parseAssignments(bodyText);
  if (errors.length > 0) {
    const first = errors[0];
    return {
      value: markBroken(value, {
        kind: 'slot-variables',
        detail: `${first.name}_${first.kind}：${first.detail}`,
        line: first.line
      }, contentFp),
      slotFacts: null,
      locator
    };
  }

  const slotFacts = [];
  for (const slot of SLOTS) {
    const upper = slot.toUpperCase();
    const hits = assignments.get(upper) ?? { STATUS: [], CMD: [] };
    const prefix = `${slot}/${upper}`;
    for (const variable of ['STATUS', 'CMD']) {
      const occurrences = hits[variable];
      if (occurrences.length === 0) {
        return {
          value: markBroken(value, {
            kind: 'slot-variables',
            detail: `${prefix}_${variable} 缺失`,
            line: null
          }, contentFp),
          slotFacts: null,
          locator
        };
      }
      if (occurrences.length > 1) {
        return {
          value: markBroken(value, {
            kind: 'slot-variables',
            detail: `${prefix}_${variable} 出现多次`,
            line: occurrences[1].line
          }, contentFp),
          slotFacts: null,
          locator
        };
      }
    }
    const status = hits.STATUS[0].value;
    if (!SLOT_STATUS_VALUES.includes(status)) {
      return {
        value: markBroken(value, {
          kind: 'slot-variables',
          detail: `${prefix}_STATUS 非法：${status}`,
          line: hits.STATUS[0].line
        }, contentFp),
        slotFacts: null,
        locator
      };
    }
    const command = hits.CMD[0].value;
    if (status === 'wired' && command.trim() === '') {
      return {
        value: markBroken(value, {
          kind: 'slot-variables',
          detail: `${prefix}_CMD 为空但状态是 wired`,
          line: hits.CMD[0].line
        }, contentFp),
        slotFacts: null,
        locator
      };
    }
    // valid 用出处行三段式；no-provenance 按通用既有命令处理（§5.6）。
    const rawProvenance = provenanceBySlot ? provenanceBySlot[slot] : `${status}:existing:pre-existing`;
    const provenances = Array.isArray(rawProvenance) ? rawProvenance : [rawProvenance];
    const parsedProvenances = provenances.map((provenance) => {
      const [state, source, reason] = provenance.split(':');
      return { state, source, reason };
    });
    const hasWiredOutcome = parsedProvenances.some((entry) => entry.state === 'wired');
    if ((status === 'wired') !== hasWiredOutcome) {
      return {
        value: markBroken(value, {
          kind: 'slot-state-mismatch',
          detail: `槽 ${slot} 的聚合状态 ${status} 与出处行中实际接线结果不一致`,
          line: hits.STATUS[0].line
        }, contentFp),
        slotFacts: null,
        locator
      };
    }
    const first = parsedProvenances[0];
    const slotValue = { slot, state: status, source: first.source, reason: first.reason, status, command };
    if (Array.isArray(rawProvenance)) {
      slotValue.provenances = provenances;
      slotValue.provenanceRecords = (provenanceEntries ?? []).map((entry, index) => ({
        kind: entry.kind,
        id: entry.id,
        version: entry.version,
        provenance: provenances[index]
      }));
    }
    slotFacts.push({
      id: `${HOOK_STATE_FACT_ID}#${slot}`,
      item: 7,
      kind: 'hook-slot',
      source: 'machine',
      value: slotValue,
      evidence: { path: HOOK_PATH, locator: `${upper}_STATUS/${upper}_CMD` }
    });
  }

  value.state = provenanceState;
  value.header = headerInfo(header);
  value.currentFp = currentFp;
  value.block = block;
  value.preset = preset;
  if (presets !== null) value.presets = presets;
  else delete value.presets;
  return { value, slotFacts, locator };
}

export function buildReadbackFactsFile(cwd) {
  const repoRoot = realRepoRoot(cwd);
  const { value, slotFacts, locator } = readHook(repoRoot);
  const facts = [
    {
      id: HOOK_STATE_FACT_ID,
      item: 7,
      kind: 'hook-managed-block',
      source: 'machine',
      value,
      evidence: { path: HOOK_PATH, locator }
    },
    ...(slotFacts ?? [])
  ].sort((a, b) => compareCodePoints(a.id, b.id));
  return {
    schema: FACTS_SCHEMA,
    scope: 'full',
    covers: [7],
    facts,
    judgments: [],
    machineFp: digest(facts)
  };
}

// ---------------------------------------------------------------------------
// plan：槽位分配（只出 slots）
// ---------------------------------------------------------------------------

function describeFactChanges(recordedFacts, currentFacts) {
  const recorded = new Map(recordedFacts.map((fact) => [fact?.id, fact]));
  const current = new Map(currentFacts.map((fact) => [fact.id, fact]));
  const changes = [];
  for (const [id, fact] of current) {
    if (!recorded.has(id)) changes.push(`新增：${id}`);
    else if (canonicalJson(normalizeLegacyReadbackFact(recorded.get(id))) !== canonicalJson(normalizeLegacyReadbackFact(fact))) {
      changes.push(`变化：${id}`);
    }
  }
  for (const id of recorded.keys()) {
    if (!current.has(id)) changes.push(`消失：${id}`);
  }
  return changes;
}

/**
 * 兼容升级前的 readback facts：多配方版本新增的可选 `presets: null` 不应让
 * 同一份 Hook 在 plan --readback 时被误判为发生变化。非空 presets、preset
 * 以及其它字段仍逐字参与比较，避免把真正的历史变化归一化掉。
 */
function normalizeLegacyReadbackFact(fact) {
  if (!isPlainObject(fact) || !isPlainObject(fact.value)) return fact;
  const value = { ...fact.value };
  if (value.presets === null) delete value.presets;
  return { ...fact, value };
}

function validateFactsFile(file) {
  if (!isPlainObject(file) || file.schema !== FACTS_SCHEMA) {
    throw new CliError(EXIT.ERROR, `事实文件的 schema 必须是 ${FACTS_SCHEMA}`);
  }
  if (file.scope !== 'full') throw new CliError(EXIT.ERROR, '事实文件的 scope 本票只支持 full');
  if (canonicalJson(file.covers) !== canonicalJson([4])) {
    throw new CliError(EXIT.ERROR, '事实文件的 covers 必须是 [4]（本票只迁入第 2 步第 4 项）');
  }
  if (!Array.isArray(file.facts)) throw new CliError(EXIT.ERROR, '事实文件缺少 facts 数组');
  if (!Array.isArray(file.judgments)) throw new CliError(EXIT.ERROR, '事实文件缺少 judgments 数组');
  if (typeof file.machineFp !== 'string') throw new CliError(EXIT.ERROR, '事实文件缺少 machineFp');
}

function validateReadbackFile(file) {
  if (!isPlainObject(file) || file.schema !== FACTS_SCHEMA) {
    throw new CliError(EXIT.ERROR, `读回文件的 schema 必须是 ${FACTS_SCHEMA}`);
  }
  if (file.scope !== 'full') throw new CliError(EXIT.ERROR, '读回文件的 scope 必须是 full');
  if (canonicalJson(file.covers) !== canonicalJson([7])) {
    throw new CliError(EXIT.ERROR, '读回文件的 covers 必须是 [7]（第 2 步第 7 项的 Hook 出处读回）');
  }
  if (!Array.isArray(file.facts)) throw new CliError(EXIT.ERROR, '读回文件缺少 facts 数组');
  if (!Array.isArray(file.judgments) || file.judgments.length !== 0) {
    throw new CliError(EXIT.ERROR, '读回文件的 judgments 必须是空数组');
  }
  if (typeof file.machineFp !== 'string') throw new CliError(EXIT.ERROR, '读回文件缺少 machineFp');
  if (digest(file.facts) !== file.machineFp) {
    throw new CliError(EXIT.ERROR, '读回文件的 facts 段与它自带的 machineFp 不一致，文件被改动过。请重新运行 readback');
  }
  file.facts.forEach((fact, index) => {
    const where = `读回事实[${index}]`;
    if (!isPlainObject(fact)) throw new CliError(EXIT.ERROR, `${where} 必须是对象`);
    if (fact.item !== 7) throw new CliError(EXIT.ERROR, `${where} 的 item 必须是 7`);
    if (fact.source !== 'machine') throw new CliError(EXIT.ERROR, `${where} 的 source 必须是 machine`);
    if (!HOOK_KINDS.includes(fact.kind)) {
      throw new CliError(EXIT.ERROR, `${where} 的 kind 必须是 ${HOOK_KINDS.join('、')} 之一`);
    }
  });
  const stateFacts = file.facts.filter((fact) => fact.kind === 'hook-managed-block');
  if (stateFacts.length !== 1) {
    throw new CliError(EXIT.ERROR, '读回文件必须恰好有一条 hook-managed-block 状态事实');
  }
  const stateFact = stateFacts[0];
  if (stateFact.id !== HOOK_STATE_FACT_ID) {
    throw new CliError(EXIT.ERROR, `读回状态事实的 id 必须是 ${HOOK_STATE_FACT_ID}`);
  }
  if (!isPlainObject(stateFact.value) || stateFact.value.path !== HOOK_PATH) {
    throw new CliError(EXIT.ERROR, `读回状态事实的 value.path 必须是 ${HOOK_PATH}`);
  }
  if (!HOOK_STATES.includes(stateFact.value.state)) {
    throw new CliError(EXIT.ERROR, `读回状态事实的 state 必须是 ${HOOK_STATES.join('、')} 之一`);
  }
  const slotFacts = file.facts.filter((fact) => fact.kind === 'hook-slot');
  const recoverable = stateFact.value.state === 'valid' || stateFact.value.state === 'no-provenance';
  if (!recoverable && slotFacts.length > 0) {
    throw new CliError(EXIT.ERROR, `读回状态是 ${stateFact.value.state}，不应带 hook-slot 事实`);
  }
  const seenSlots = new Set();
  slotFacts.forEach((fact, index) => {
    const where = `读回槽事实[${index}]`;
    const slot = fact.id.startsWith(`${HOOK_STATE_FACT_ID}#`) ? fact.id.slice(`${HOOK_STATE_FACT_ID}#`.length) : null;
    if (!SLOTS.includes(slot)) throw new CliError(EXIT.ERROR, `${where} 的 id 必须指向四个受管槽之一`);
    if (seenSlots.has(slot)) throw new CliError(EXIT.ERROR, `${where} 的槽 ${slot} 重复`);
    seenSlots.add(slot);
    const slotValue = fact.value;
    if (!isPlainObject(slotValue) || slotValue.slot !== slot) {
      throw new CliError(EXIT.ERROR, `${where} 的 value.slot 必须是 ${slot}`);
    }
    if (!SLOT_STATUS_VALUES.includes(slotValue.status)) {
      throw new CliError(EXIT.ERROR, `${where} 的 value.status 非法`);
    }
    if (typeof slotValue.command !== 'string') throw new CliError(EXIT.ERROR, `${where} 的 value.command 必须是字符串`);
  });
}

function validateJudgments(judgments, factIds) {
  const seen = new Set();
  for (const judgment of judgments) {
    const where = `判断 ${isPlainObject(judgment) ? JSON.stringify(judgment.id) : '(非对象)'}`;
    if (!isPlainObject(judgment)) throw new CliError(EXIT.ERROR, `judgments 里有非对象的项`);
    if (typeof judgment.id !== 'string' || judgment.id === '') throw new CliError(EXIT.ERROR, `${where}：缺少 id`);
    if (seen.has(judgment.id)) throw new CliError(EXIT.ERROR, `${where}：id 重复`);
    seen.add(judgment.id);
    if (judgment.source !== 'ai') throw new CliError(EXIT.ERROR, `${where}：source 必须是 ai`);
    if (!JUDGMENT_KINDS.includes(judgment.kind)) {
      throw new CliError(EXIT.ERROR, `${where}：kind 必须是 ${JUDGMENT_KINDS.join('、')} 之一`);
    }
    if (typeof judgment.basis !== 'string' || judgment.basis.trim() === '') {
      throw new CliError(EXIT.ERROR, `${where}：缺少 basis（依据）`);
    }
    if (!isPlainObject(judgment.value)) throw new CliError(EXIT.ERROR, `${where}：value 必须是对象`);
    if (judgment.about !== null && typeof judgment.about !== 'string') {
      throw new CliError(EXIT.ERROR, `${where}：about 必须是事实 id 或 null`);
    }
    if (judgment.about !== null && !factIds.has(judgment.about)) {
      throw new CliError(EXIT.ERROR, `${where}：about 必须指向一条现有事实的 id，收到 ${JSON.stringify(judgment.about)}`);
    }
    if (judgment.kind === 'coverage' && judgment.about === null) {
      throw new CliError(EXIT.ERROR, `${where}：coverage 的 about 必须指向一条现有事实的 id，不能是 null`);
    }
    if (judgment.kind === 'coverage') {
      const { slots, compliant } = judgment.value;
      const slotsOk = Array.isArray(slots) && new Set(slots).size === slots.length &&
        slots.every((slot) => SLOTS.includes(slot));
      if (!slotsOk) throw new CliError(EXIT.ERROR, `${where}：coverage.slots 必须是 ${SLOTS.join('、')} 的不重复子集（可以是空数组，表示这条命令不认领任何槽）`);
      if (typeof compliant !== 'boolean') throw new CliError(EXIT.ERROR, `${where}：coverage.compliant 必须是布尔值`);
    }
  }
}

function validateAnswers(answers) {
  if (!isPlainObject(answers) || answers.schema !== ANSWERS_SCHEMA) {
    throw new CliError(EXIT.ERROR, `回答文件的 schema 必须是 ${ANSWERS_SCHEMA}`);
  }
  if (!ANSWER_ORIGINS.includes(answers.origin)) {
    throw new CliError(EXIT.ERROR, `回答文件的 origin 必须是 ${ANSWER_ORIGINS.join(' 或 ')}`);
  }
  if (!isPlainObject(answers.answers)) throw new CliError(EXIT.ERROR, '回答文件缺少 answers 对象');
  if (answers.answers.presets !== undefined) {
    if (!Array.isArray(answers.answers.presets) || answers.answers.presets.length === 0) {
      throw new CliError(EXIT.ERROR, '回答文件的 answers.presets 必须是非空数组');
    }
    const seen = new Set();
    const presetIds = [];
    for (const [index, preset] of answers.answers.presets.entries()) {
      if (!isPlainObject(preset) || typeof preset.id !== 'string' || typeof preset.version !== 'string') {
        throw new CliError(EXIT.ERROR, `回答文件的 answers.presets[${index}] 必须含字符串 id 与 version`);
      }
      if (seen.has(preset.id)) throw new CliError(EXIT.ERROR, `回答文件的 answers.presets 含重复 id：${preset.id}`);
      seen.add(preset.id);
      presetIds.push(preset.id);
    }
    const sortedPresetIds = [...presetIds].sort(compareCodePoints);
    if (presetIds.some((id, index) => id !== sortedPresetIds[index])) {
      throw new CliError(EXIT.ERROR, '回答文件的 answers.presets 必须按 id 的字典序排列');
    }
  }
  if (answers.rulings !== undefined && !Array.isArray(answers.rulings)) {
    throw new CliError(EXIT.ERROR, '回答文件的 rulings 必须是数组');
  }
  (answers.rulings ?? []).forEach((ruling, index) => {
    if (!isPlainObject(ruling) || typeof ruling.judgment !== 'string' || typeof ruling.adopt !== 'boolean') {
      throw new CliError(EXIT.ERROR, `回答文件的 rulings[${index}] 必须是对象，含字符串 judgment 与布尔 adopt`);
    }
  });
}

const scriptNameOf = (fact) => fact.value.definedAt.locator.replace(/^scripts\./, '');


// ---------------------------------------------------------------------------
// 第 5 步第 5、7 项：托管块 spec、常驻入口与种子动作
// ---------------------------------------------------------------------------

function normalizeTemplateText(text) {
  return text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
}

function digest16(value) {
  return crypto.createHash('sha256').update(value).digest('hex').slice(0, 16);
}

function listTemplateFiles(dir, prefix = '') {
  const files = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => compareCodePoints(a.name, b.name))) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...listTemplateFiles(abs, rel));
    else files.push({ rel, abs });
  }
  return files;
}

export function computeTemplateGen() {
  const hash = crypto.createHash('sha256');
  for (const { rel, abs } of listTemplateFiles(TEMPLATE_ROOT)) {
    hash.update(`${rel}\0${normalizeTemplateText(fs.readFileSync(abs, 'utf8'))}\0`);
  }
  return hash.digest('hex').slice(0, 16);
}

export function shellSingleQuoted(command) {
  if (typeof command !== 'string') throw new CliError(EXIT.ERROR, 'Hook 命令必须是字符串');
  return command.replaceAll("'", "'\\''");
}

function templateSource(template) {
  const text = fs.readFileSync(path.join(TEMPLATE_ROOT, template), 'utf8');
  const match = /lazypack:start block=\S+ src=(\S+) /.exec(text);
  if (!match) throw new CliError(EXIT.ERROR, `模板 ${template} 缺少 src`);
  return { text, src: match[1] };
}

export function sampleArtifactState(repoRoot, relPath) {
  const abs = path.resolve(repoRoot, ...relPath.split('/'));
  if (!fs.existsSync(abs)) return 'missing';
  const stat = fs.lstatSync(abs);
  if (!stat.isFile()) return 'broken';
  const text = fs.readFileSync(abs, 'utf8');
  const hasStart = /lazypack:start block=/.test(text);
  const hasEnd = /lazypack:end block=/.test(text);
  if (hasStart && hasEnd) return 'managed';
  return hasStart || hasEnd ? 'broken' : 'paused';
}

function shellPath(relPath) {
  if (typeof relPath !== 'string' || !relPath || path.posix.isAbsolute(relPath) || path.win32.isAbsolute(relPath)) {
    throw new CliError(EXIT.ERROR, `动作路径必须是非空 POSIX 相对路径：${JSON.stringify(relPath)}`);
  }
  const normalized = relPath.replaceAll('\\', '/');
  if (normalized === '.' || normalized.split('/').some((part) => part === '..' || part === '')) {
    throw new CliError(EXIT.ERROR, `动作路径越界或格式非法：${relPath}`);
  }
  return normalized;
}

function normalizedRetention(raw) {
  if (!isPlainObject(raw)) return null;
  const dimensions = Array.isArray(raw.dimensions) ? [...raw.dimensions].sort(compareCodePoints) : [];
  const mode = typeof raw.mode === 'string' ? raw.mode : 'decisions-only';
  const paths = isPlainObject(raw.paths) ? { ...raw.paths } : { ideas: '', minutes: '', raw_qa: '' };
  const visibility = isPlainObject(raw.visibility) ? { ...raw.visibility } : { ideas: 'none', minutes: 'none', raw_qa: 'none' };
  const retentionSrc = typeof raw.retentionSrc === 'string' ? raw.retentionSrc : null;
  return { dimensions, mode, paths, retentionSrc, visibility };
}

function validatePreset(raw) {
  if (raw == null) return null;
  if (!isPlainObject(raw) || typeof raw.id !== 'string' || typeof raw.version !== 'string') {
    throw new CliError(EXIT.ERROR, 'answers.answers.setup.preset 必须含字符串 id 与 version');
  }
  if (!isPlainObject(raw.slots)) throw new CliError(EXIT.ERROR, 'answers.answers.setup.preset 缺少 slots');
  const slots = {};
  for (const slot of SLOTS) {
    const value = raw.slots[slot];
    if (!isPlainObject(value) || typeof value.state !== 'string' || typeof value.command !== 'string' || typeof value.provenance !== 'string') {
      throw new CliError(EXIT.ERROR, `answers.answers.setup.preset.slots.${slot} 必须含 state、command、provenance`);
    }
    slots[slot] = { state: value.state, command: value.command, provenance: value.provenance };
  }
  return {
    id: raw.id,
    version: raw.version,
    presetSrc: typeof raw.presetSrc === 'string' ? raw.presetSrc : null,
    slots
  };
}

function runRetentionRenderer(policy, repoRoot) {
  if (!policy) return '';
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'lazypack-retention-')));
  const file = path.join(root, 'retention.json');
  fs.writeFileSync(file, `${JSON.stringify(policy)}\n`, 'utf8');
  try {
    const result = spawnSync(process.execPath, [path.join(path.dirname(fileURLToPath(import.meta.url)), 'managed_blocks.mjs'), 'render-retention', '--retention-json', file], {
      cwd: repoRoot,
      encoding: 'utf8',
      windowsHide: true
    });
    if (result.status !== 0) throw new CliError(EXIT.ERROR, result.stderr.trim() || '留存段落渲染失败');
    return result.stdout.replace(/\n$/, '');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

function actionTargetSnapshot(repoRoot, actions) {
  const paths = [...new Set(actions.map((action) => action.path))].sort(compareCodePoints);
  const snapshot = {};
  for (const rel of paths) {
    const abs = path.resolve(repoRoot, ...rel.split('/'));
    if (!fs.existsSync(abs)) {
      snapshot[rel] = { exists: false };
      continue;
    }
    const stat = fs.lstatSync(abs);
    snapshot[rel] = stat.isFile()
      ? { exists: true, kind: 'file', sha256: crypto.createHash('sha256').update(fs.readFileSync(abs)).digest('hex') }
      : { exists: true, kind: stat.isDirectory() ? 'directory' : 'other' };
  }
  return snapshot;
}

function makeManagedAction(repoRoot, { path: targetPath, template, block, input = {}, replacements = {} }) {
  const safePath = shellPath(targetPath);
  const source = templateSource(template);
  const gen = computeTemplateGen();
  const mergedInput = { gen, platform: 'generic', src: source.src, ...input };
  const finalReplacements = { __GEN__: gen, __INPUT__: digest16(Buffer.from(canonicalJson(mergedInput), 'utf8')), ...replacements };
  return { action: 'managed-block-write', path: safePath, block, template: source.text, replacements: finalReplacements };
}

/** 从 setup.answers 派生唯一的托管块 spec 与缺省种子动作。没有 setup 时返回空动作，兼容旧计划。 */
export function buildSetupActions({ cwd, answers }) {
  const setup = answers.answers?.setup;
  if (setup === undefined) return { actions: [], targetBaseline: {} };
  if (!isPlainObject(setup)) throw new CliError(EXIT.ERROR, '回答文件的 answers.setup 必须是对象');
  const repoRoot = realRepoRoot(cwd);
  const gen = computeTemplateGen();
  const retention = normalizedRetention(setup.retention);
  const preset = validatePreset(setup.preset);
  const residentEntry = shellPath(setup.residentEntry ?? 'AGENTS.md');
  const commands = Object.fromEntries(SLOTS.map((slot) => [slot, preset?.slots[slot].command ?? null]));
  const actions = [];

  const layer0 = [
    ['.githooks/pre-commit', 'pre-commit.sh', 'pre-commit-hook'],
    ['CODING_STANDARDS.md', 'CODING_STANDARDS.md', 'coding-standards'],
    ['RELEASE.md', 'RELEASE.md', 'release-discipline'],
    ['docs/agents/roles.md', 'roles.md', 'agent-roles']
  ];
  for (const [targetPath, template, block] of layer0) {
    if (block === 'pre-commit-hook' && !preset) continue;
    if (block === 'pre-commit-hook') {
      const provenance = Object.fromEntries(SLOTS.map((slot) => [slot, preset.slots[slot].provenance]));
      const replacements = {
        __PRESET_PROVENANCE_LINE__: `lazypack:preset id=${preset.id} version=${preset.version} ${PROVENANCE_SLOTS.map((slot) => `${slot}=${preset.slots[slot].provenance}`).join(' ')}`
      };
      for (const slot of SLOTS) {
        replacements[`__${slot.toUpperCase()}_STATUS__`] = preset.slots[slot].state;
        replacements[`__${slot.toUpperCase()}_CMD__`] = shellSingleQuoted(preset.slots[slot].command);
      }
      actions.push(makeManagedAction(repoRoot, {
        path: targetPath,
        template,
        block,
        input: { commands, preset: { id: preset.id, version: preset.version }, presetSrc: preset.presetSrc, provenance },
        replacements
      }));
    } else if (block === 'agent-roles') {
      const replacements = {};
      if (retention) replacements.__INTERVIEW_RETENTION_SECTION__ = runRetentionRenderer(retention, repoRoot);
      const roleAction = makeManagedAction(repoRoot, { path: targetPath, template, block, input: retention ? { retention, retentionSrc: retention.retentionSrc } : {}, replacements });
      if (!retention) roleAction.template = roleAction.template.replace(/^__INTERVIEW_RETENTION_SECTION__\r?\n/m, '');
      actions.push(roleAction);
    } else {
      actions.push(makeManagedAction(repoRoot, { path: targetPath, template, block }));
    }
  }

  const plannedManagedPaths = new Set(actions.filter((action) => action.action === 'managed-block-write').map((action) => action.path));
  const artifacts = Object.fromEntries(RESIDENT_DEPENDENCIES.map((dep) => [
    dep.path,
    plannedManagedPaths.has(dep.path) ? 'managed' : sampleArtifactState(repoRoot, dep.path)
  ]));
  let residentTemplate = templateSource('resident-entry.md').text;
  const pointerReplacements = {};
  for (const dep of RESIDENT_DEPENDENCIES) {
    if (artifacts[dep.path] !== 'managed') {
      residentTemplate = residentTemplate.replace(new RegExp(`^${dep.token}\\r?\\n`, 'm'), '');
    } else {
      pointerReplacements[dep.token] = RESIDENT_POINTERS[dep.token];
    }
  }
  actions.push(makeManagedAction(repoRoot, {
    path: residentEntry,
    template: 'resident-entry.md',
    block: 'resident-discipline',
    input: { artifacts },
    replacements: pointerReplacements
  }));
  // makeManagedAction reads the source template itself; resident conditionals must be part of the spec template.
  actions[actions.length - 1].template = residentTemplate;

  const seed = (source, targetPath) => actions.push({ action: 'seed-copy-if-absent', source: `templates/${source}`, path: shellPath(targetPath) });
  seed('changelog.mjs', 'scripts/changelog.mjs');
  seed('check_report_layers.mjs', 'scripts/check_report_layers.mjs');
  seed('section9-discussion-protocol.md', 'docs/agents/section9-discussion-protocol.md');
  if (retention?.dimensions.includes('ideas')) seed('ideas-inbox.md', retention.paths.ideas || 'docs/ideas/inbox.md');
  if (retention?.dimensions.includes('minutes')) actions.push({ action: 'directory-create-if-absent', path: shellPath(retention.paths.minutes || 'docs/interviews') });
  actions.push({ action: 'changelog-init-if-absent', path: 'CHANGELOG.md', script: 'scripts/changelog.mjs' });

  return { actions, targetBaseline: actionTargetSnapshot(repoRoot, actions) };
}


function expandActionTemplate(action) {
  let text = action.template;
  for (const [token, value] of Object.entries(action.replacements ?? {})) text = text.split(token).join(value);
  return text;
}

function managedActionApplied(repoRoot, action) {
  const abs = path.resolve(repoRoot, ...action.path.split('/'));
  if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) return false;
  const current = scanBlock(fs.readFileSync(abs));
  if (!current.present || !current.wellFormed) return false;
  const header = parseStrictMarkers(current.startLine.text, current.endLine.text);
  if (!header.ok || header.block !== action.block) return false;
  const expected = scanBlock(Buffer.from(expandActionTemplate(action), 'utf8'));
  return expected.present && expected.wellFormed &&
    header.gen === action.replacements.__GEN__ &&
    header.input === action.replacements.__INPUT__ &&
    lfNormalize(current.body).equals(lfNormalize(expected.body));
}

function actionAlreadyApplied(repoRoot, action) {
  const abs = path.resolve(repoRoot, ...action.path.split('/'));
  if (action.action === 'managed-block-write') return managedActionApplied(repoRoot, action);
  if (action.action === 'seed-copy-if-absent' || action.action === 'changelog-init-if-absent') return fs.existsSync(abs) && fs.statSync(abs).isFile();
  if (action.action === 'directory-create-if-absent') return fs.existsSync(abs) && fs.statSync(abs).isDirectory();
  return false;
}

function executeCommand(repoRoot, args) {
  const result = spawnSync(process.execPath, args, { cwd: repoRoot, encoding: 'utf8', windowsHide: true });
  if (result.status !== 0) throw new CliError(EXIT.ERROR, result.stderr.trim() || result.stdout.trim() || `命令失败：${args.join(' ')}`);
  return result.stdout;
}

export function renderPlan(plan) {
  if (!Array.isArray(plan.actions) || plan.actions.length === 0) return '';
  const lines = ['# setup 确认清单', `计划指纹：${plan.planFp}`, '', '机械动作（由工具执行，不可手改）：'];
  for (const action of plan.actions) {
    const label = action.action === 'managed-block-write' ? `托管块写入 ${action.block}` : action.action === 'seed-copy-if-absent' ? `缺省种子 ${action.path}` : action.action === 'directory-create-if-absent' ? `缺省目录 ${action.path}` : `CHANGELOG 初始化 ${action.path}`;
    lines.push(`- ${label}`);
  }
  if (Array.isArray(plan.aiItems) && plan.aiItems.length > 0) {
    lines.push('', 'AI 判断依赖（仅解释，不得增删清单）：');
    for (const item of plan.aiItems) lines.push(`- ${item}`);
  }
  lines.push('', '以上动作须以该计划指纹确认；计划或目标基线变化时必须停下并重新生成清单。');
  return `${lines.join('\n')}\n`;
}

export function executePlan({ cwd, plan, approvedFp }) {
  const repoRoot = realRepoRoot(cwd);
  if (approvedFp !== plan.planFp) throw new CliError(EXIT.ERROR, `PLAN_DRIFT_BLOCKED: approved-fp ${approvedFp} 与当前计划 ${plan.planFp} 不一致`);
  const { planFp, ...withoutFp } = plan;
  if (digest(withoutFp) !== planFp) throw new CliError(EXIT.ERROR, `PLAN_INTEGRITY_BLOCKED: 计划内容与 planFp 不一致`);
  const currentFacts = scanExistingCommands(repoRoot);
  if (plan.factsFp && digest(currentFacts) !== plan.factsFp) throw new CliError(EXIT.ERROR, 'TARGET_FACTS_DRIFT_BLOCKED: 目标仓既有命令已变化，请重新 scan/plan');
  const expectedBaseline = plan.targetBaselineFp ? plan.targetBaseline : {};
  const currentBaseline = actionTargetSnapshot(repoRoot, plan.actions ?? []);
  if (plan.targetBaselineFp && digest(currentBaseline) !== plan.targetBaselineFp) {
    const alreadyApplied = (plan.actions ?? []).length > 0 && (plan.actions ?? []).every((action) => actionAlreadyApplied(repoRoot, action));
    if (!alreadyApplied) throw new CliError(EXIT.ERROR, 'TARGET_BASELINE_DRIFT_BLOCKED: 目标动作路径已变化，请重新生成计划');
  }
  const actions = Array.isArray(plan.actions) ? plan.actions : [];
  if (actions.length === 0) return { schema: 'lazypack-execution/1', status: 'noop', planFp, actions: [] };
  const tempRoot = fs.realpathSync.native(fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'lazypack-setup-exec-')));
  const filesJson = path.join(tempRoot, 'files.json');
  const baseline = path.join(tempRoot, 'baseline.json');
  const managed = path.join(path.dirname(fileURLToPath(import.meta.url)), 'managed_blocks.mjs');
  const managedPaths = actions.filter((action) => action.action === 'managed-block-write').map((action) => action.path);
  let baselineReady = false;
  const results = [];
  try {
    if (managedPaths.length > 0) {
      fs.writeFileSync(filesJson, `${JSON.stringify([...new Set(managedPaths)], null, 2)}\n`, 'utf8');
      executeCommand(repoRoot, [managed, 'snapshot', '--cwd', repoRoot, '--files-json', filesJson, '--out', baseline]);
      baselineReady = true;
    }
    for (const action of actions) {
      if (action.action === 'managed-block-write') {
        const spec = path.join(tempRoot, `spec-${results.length}.json`);
        fs.writeFileSync(spec, `${JSON.stringify({ path: action.path, block: action.block, template: action.template, replacements: action.replacements }, null, 2)}\n`, 'utf8');
        const output = executeCommand(repoRoot, [managed, 'write', '--cwd', repoRoot, '--baseline', baseline, '--spec', spec]);
        let parsed;
        try { parsed = JSON.parse(output); } catch { parsed = { status: 'written' }; }
        results.push({ path: action.path, action: action.action, status: parsed.status ?? 'written' });
      } else if (action.action === 'seed-copy-if-absent') {
        const target = path.resolve(repoRoot, ...action.path.split('/'));
        if (fs.existsSync(target)) results.push({ path: action.path, action: action.action, status: 'preserved' });
        else {
          const source = path.resolve(TEMPLATE_ROOT, ...action.source.replace(/^templates\//, '').split('/'));
          fs.mkdirSync(path.dirname(target), { recursive: true });
          fs.copyFileSync(source, target);
          results.push({ path: action.path, action: action.action, status: 'created' });
        }
      } else if (action.action === 'directory-create-if-absent') {
        const target = path.resolve(repoRoot, ...action.path.split('/'));
        const existed = fs.existsSync(target);
        fs.mkdirSync(target, { recursive: true });
        results.push({ path: action.path, action: action.action, status: existed ? 'preserved' : 'created' });
      } else if (action.action === 'changelog-init-if-absent') {
        const target = path.resolve(repoRoot, action.path);
        if (fs.existsSync(target)) results.push({ path: action.path, action: action.action, status: 'preserved' });
        else {
          executeCommand(repoRoot, [action.script, 'init']);
          results.push({ path: action.path, action: action.action, status: 'created' });
        }
      } else {
        throw new CliError(EXIT.ERROR, `未知计划动作：${action.action}`);
      }
    }
  } finally {
    // Keep failed execution evidence, but successful temporary files are disposable.
    if (results.length === actions.length) fs.rmSync(tempRoot, { recursive: true, force: true });
  }
  return { schema: 'lazypack-execution/1', status: 'applied', planFp, actions: results, baselineReady };
}

/**
 * 槽位分配。不读 definition 的内容，更不拆它：
 *   - 有 coverage 判断的事实：判断的 slots 就是它认领的全部槽（取代按名字认领），可以是空数组；
 *     compliant 为 false 则不认领任何槽（Hook PAUSE，不盲目拆解）。每条事实最多一条 coverage 判断。
 *   - 没有判断的事实：按脚本名认领同名的一个槽；名字不在表里则不认领。
 *   - 同一个槽被两条及以上不同事实认领（不论来自判断还是名字）：停下，由 AI 补判断，不择一。
 */
export function assignSlots(facts, judgments) {
  const coverageByFact = new Map();
  for (const judgment of judgments) {
    if (judgment.kind !== 'coverage') continue;
    if (coverageByFact.has(judgment.about)) {
      throw new CliError(EXIT.ERROR, `事实 ${judgment.about} 有多条 coverage 判断，只能保留一条`);
    }
    coverageByFact.set(judgment.about, judgment);
  }

  const claims = new Map(SLOTS.map((slot) => [slot, []]));
  const paused = new Map();
  const unassignedReason = new Map();
  for (const fact of facts) {
    const judgment = coverageByFact.get(fact.id);
    if (judgment) {
      if (!judgment.value.compliant) {
        paused.set(fact.id, judgment);
        unassignedReason.set(fact.id, 'hook-pause');
      } else if (judgment.value.slots.length === 0) {
        unassignedReason.set(fact.id, `judged-no-slot:${judgment.id}`);
      } else if (fact.value.invocation === null) {
        throw new CliError(EXIT.ERROR, `判断 ${judgment.id} 让 ${fact.id} 认领槽，但它的脚本名不能安全拼进命令行，不能分槽`);
      } else {
        for (const slot of judgment.value.slots) claims.get(slot).push({ fact, via: `判断 ${judgment.id}` });
      }
    } else {
      const slot = slotForName(scriptNameOf(fact));
      if (fact.value.invocation === null) unassignedReason.set(fact.id, 'unsafe-name');
      else if (slot) claims.get(slot).push({ fact, via: '按名字' });
      else unassignedReason.set(fact.id, 'no-slot-name');
    }
  }

  const conflicts = SLOTS.filter((slot) => claims.get(slot).length > 1);
  if (conflicts.length > 0) {
    const lines = conflicts.map(
      (slot) => `槽 ${slot} 被多条既有命令认领：\n${claims.get(slot).map(({ fact, via }) => `    - ${fact.id}（来源：${via}）`).join('\n')}`
    );
    throw new CliError(
      EXIT.ERROR,
      `${lines.join('\n')}\n补救：改其中某条判断的 slots，去掉这个槽；或为某条按名字认领的事实写一条 coverage 判断（slots 不含这个槽，可以为空数组）。`
    );
  }

  const slots = [];
  const used = new Set();
  for (const slot of SLOTS) {
    const [claim] = claims.get(slot);
    if (claim) {
      const { fact } = claim;
      used.add(fact.id);
      slots.push({
        slot,
        origin: 'existing',
        command: fact.value.invocation,
        cwd: fact.value.cwd,
        from: fact.id,
        needs: [],
        outcomes: { wired: { provenance: 'wired:existing:pre-existing', writeCommand: true } }
      });
      continue;
    }
    // 判断的 slots 取代按名字的认领，所以只有判断里列出的槽才标 PAUSE。
    const pausedFor = [...paused.values()].find((judgment) => judgment.value.slots.includes(slot));
    // 有同名脚本、但它的判断没有列这个槽：不是「没有既有命令」，单独标出来，免得被当成缺口另补。
    const judgedOut = facts.find((fact) => coverageByFact.has(fact.id) && slotForName(scriptNameOf(fact)) === slot);
    slots.push({
      slot,
      origin: 'none',
      command: null,
      cwd: null,
      from: null,
      needs: [],
      reason: pausedFor ? `hook-pause:${pausedFor.about}` : judgedOut ? `judged-not-covered:${judgedOut.id}` : 'no-existing-command',
      // 配方是否补这个槽尚未迁入管线，所以这里不预告它最后的状态。
      outcomes: {}
    });
  }

  const unassigned = facts
    .filter((fact) => !used.has(fact.id))
    .map((fact) => ({ from: fact.id, reason: unassignedReason.get(fact.id) }));
  return { slots, unassigned };
}

/**
 * 把 readback 的槽事实合到 assignSlots 的结果上。Hook 记录优先于本轮扫描，
 * 但两者都有命令且不一致时停下，不择一；也不因环境里找到同名命令就改写来源。
 */
function mergeReadbackSlots(slots, readbackFacts) {
  const slotFacts = new Map();
  for (const fact of readbackFacts) {
    if (fact.kind !== 'hook-slot') continue;
    const slot = fact.value?.slot;
    if (slotFacts.has(slot)) throw new CliError(EXIT.ERROR, `读回文件里有重复的槽事实：${slot}`);
    slotFacts.set(slot, fact);
  }

  const conflicts = [];
  const mergedSlots = slots.map((slot) => {
    const fact = slotFacts.get(slot.slot);
    if (!fact) return { ...slot, commandSource: slot.command ? 'scan' : null, hook: null };

    // 只有 wired 才代表这条命令已经接线；missing / install-failed / n/a 槽里的
    // 命令串只是当时渲染出来的推荐命令，不能当成既有命令交给下一步草案。
    const recordedCommand = fact.value.command === '' ? null : fact.value.command;
    const wired = fact.value.status === 'wired';
    const hookCommand = wired ? recordedCommand : null;
    const scanCommand = slot.command;
    if (wired && typeof slot.reason === 'string' && slot.reason.startsWith('hook-pause:')) {
      // 本轮覆盖判断明确停用了这个槽（例如脚本已不合规），不能因为 Hook 里记着
      // 一条历史命令就把它静默恢复成已接线。
      conflicts.push(
        `槽 ${slot.slot}：Hook 记录为已接线，但本轮覆盖判断停用了该命令（${slot.reason}），不静默恢复`
      );
    }
    if (
      wired &&
      recordedCommand !== null &&
      scanCommand !== null &&
      recordedCommand !== scanCommand &&
      !sameScriptInvocation(recordedCommand, scanCommand)
    ) {
      conflicts.push(
        `槽 ${slot.slot}：Hook 记录命令「${recordedCommand}」≠ 本轮扫描命令「${scanCommand}」`
      );
    } else if (!wired && scanCommand !== null) {
      const recorded = recordedCommand === null ? '' : `（Hook 里记的是「${recordedCommand}」，状态 ${fact.value.status}）`;
      conflicts.push(
        `槽 ${slot.slot}：Hook 记录为未接线${recorded}，本轮扫描却找到「${scanCommand}」`
      );
    }

    const provenance = `${fact.value.state}:${fact.value.source}:${fact.value.reason}`;
    const provenanceRecords = Array.isArray(fact.value.provenanceRecords) ? fact.value.provenanceRecords : null;
    const hook = { state: fact.value.state, provenance, status: fact.value.status };
    const outcome = { provenance, writeCommand: !!(hookCommand && fact.value.state === 'wired') };
    if (provenanceRecords) {
      hook.provenances = provenanceRecords;
      outcome.provenances = provenanceRecords;
    }
    const origin = hookCommand ? 'existing' : 'none';
    const merged = {
      ...slot,
      origin,
      command: hookCommand,
      cwd: hookCommand ? '.' : null,
      from: fact.id,
      needs: [],
      commandSource: 'hook',
      hook,
      outcomes: { [fact.value.state]: outcome }
    };
    // origin 为 none 时保留扫描槽的 reason；有命令的槽没有 reason。
    if (origin === 'existing') delete merged.reason;
    return merged;
  });

  if (conflicts.length > 0) {
    throw new CliError(
      EXIT.ERROR,
      `${conflicts.join('\n')}\n#113：动手前内容变了就停下重问；工具不静默择一。请确认后重新运行 scan/readback 并重新出计划。`
    );
  }
  return mergedSlots;
}

export function buildPlan({ cwd, factsFile, answersFile, readbackFile = null }) {
  const repoRoot = realRepoRoot(cwd);
  validateFactsFile(factsFile);
  validateAnswers(answersFile);
  if (readbackFile !== null) validateReadbackFile(readbackFile);

  // 不信任事实文件里 facts 段自称的内容：先看它与自带的 machineFp 是否自洽，再重扫比对。
  const currentFacts = scanExistingCommands(repoRoot);
  const currentFp = digest(currentFacts);
  if (digest(factsFile.facts) !== factsFile.machineFp) {
    throw new CliError(EXIT.ERROR, '事实文件的 facts 段与它自带的 machineFp 不一致，文件被改动过。请重新运行 scan');
  }
  if (currentFp !== factsFile.machineFp) {
    const changes = describeFactChanges(factsFile.facts, currentFacts);
    throw new CliError(
      EXIT.STALE,
      `目标仓的既有命令自上次 scan 以来变了（machineFp 不一致），不出计划：\n  ${changes.join('\n  ') || '（无法定位到具体条目）'}\n请重新运行 scan。`
    );
  }

  const factIds = new Set(currentFacts.map((fact) => fact.id));
  validateJudgments(factsFile.judgments, factIds);
  const judgments = [...factsFile.judgments].sort((a, b) => compareCodePoints(a.id, b.id));
  const { slots, unassigned } = assignSlots(currentFacts, judgments);

  let readbackFp = null;
  let hooks = [];
  let plannedSlots;
  if (readbackFile === null) {
    plannedSlots = mergeReadbackSlots(slots, []);
  } else {
    // readback 之后 Hook 变了：与 scan 的 machineFp 同理，停下不写。
    const fresh = buildReadbackFactsFile(repoRoot);
    const freshComparableFp = digest(fresh.facts.map(normalizeLegacyReadbackFact));
    const recordedComparableFp = digest(readbackFile.facts.map(normalizeLegacyReadbackFact));
    if (freshComparableFp !== recordedComparableFp) {
      const changes = describeFactChanges(readbackFile.facts, fresh.facts);
      throw new CliError(
        EXIT.STALE,
        `目标仓的受管 Hook 自上次 readback 以来变了（machineFp 不一致，或读回文件来自别的仓），不出计划：\n  ${changes.join('\n  ') || '（无法定位到具体条目）'}\n请重新运行 readback。`
      );
    }
    const stateFact = readbackFile.facts.find((fact) => fact.kind === 'hook-managed-block');
    const expectedPresets = answersFile.answers.presets;
    if (expectedPresets !== undefined && ['valid', 'no-provenance'].includes(stateFact?.value.state)) {
      const actualPresets = stateFact.value.presets ?? (stateFact.value.preset ? [stateFact.value.preset] : []);
      if (actualPresets.length !== expectedPresets.length || actualPresets.some((preset, index) =>
        preset.id !== expectedPresets[index].id || preset.version !== expectedPresets[index].version
      )) {
        throw new CliError(
          EXIT.ERROR,
          `Hook 出处行的配方数量或顺序与 canonical input.presets 不一致（期望 ${expectedPresets.length}，实际 ${actualPresets.length}），不恢复部分历史`
        );
      }
    }
    if (stateFact && (stateFact.value.state === 'drift' || stateFact.value.state === 'broken')) {
      const diff = stateFact.value.diff;
      const at = diff && diff.line != null ? `（第 ${diff.line} 行）` : '';
      throw new CliError(
        EXIT.ERROR,
        `受管 Hook 当前状态为 ${stateFact.value.state}，不猜测出处、不按本轮扫描继续：${diff?.detail ?? '见读回事实'}${at}\n请先把差异位置交给用户裁决，重新运行 readback 后再出计划。`
      );
    }
    plannedSlots = mergeReadbackSlots(slots, readbackFile.facts);
    hooks = readbackFile.facts
      .filter((fact) => fact.kind === 'hook-managed-block')
      .map((fact) => ({
        from: fact.id,
        path: fact.value.path,
        state: fact.value.state,
        ...(fact.value.preset ? { preset: fact.value.preset } : {}),
        ...(fact.value.presets ? { presets: fact.value.presets } : {})
      }));
    readbackFp = readbackFile.machineFp;
  }

  const usedJudgmentIds = judgments
    .filter((judgment) => judgment.kind === 'coverage')
    .map((judgment) => judgment.id);
  const setupActions = buildSetupActions({ cwd: repoRoot, answers: answersFile });
  const covers = ['gate-slots'];
  if (setupActions.actions.some((action) => action.action === 'managed-block-write')) covers.push('managed-blocks');
  if (setupActions.actions.some((action) => action.action !== 'managed-block-write')) covers.push('seeds');

  const plan = {
    schema: PLAN_SCHEMA,
    repoRoot,
    factsFp: currentFp,
    judgmentsFp: digest(judgments),
    answersFp: digest(answersFile),
    answersOrigin: answersFile.origin,
    docPlanFp: null,
    covers,
    readbackFp,
    hooks,
    slots: plannedSlots,
    unassigned,
    aiItems: usedJudgmentIds,
    actions: setupActions.actions,
    targetBaseline: setupActions.targetBaseline,
    targetBaselineFp: digest(setupActions.targetBaseline)
  };
  plan.planFp = digest(plan);
  return plan;
}

// ---------------------------------------------------------------------------
// 命令行
// ---------------------------------------------------------------------------

const OPTIONS = {
  cwd: { type: 'string' },
  facts: { type: 'string' },
  answers: { type: 'string' },
  readback: { type: 'string' },
  out: { type: 'string' },
  plan: { type: 'string' },
  'approved-fp': { type: 'string' },
  help: { type: 'boolean', short: 'h' }
};

const USAGE = `
Usage: node setup_helper.mjs <command> [options]

Commands:
  scan     --cwd <repoRoot> [--out <facts.json>]
           只读探测既有质量门禁命令，输出事实文件 (lazypack-facts/1)
  readback --cwd <repoRoot> [--out <readback.json>]
           只读读回既有 Hook 的受管块与出处行，输出事实文件 (lazypack-facts/1, covers [7])
  plan     --cwd <repoRoot> --facts <facts.json> --answers <answers.json> [--readback <readback.json>] [--out <plan.json>]
           重扫并与 factsFp 比对，生成槽位与确定性 actions 计划 (lazypack-plan/1)
  render   --plan <plan.json>
           从计划渲染固定格式确认清单；无动作时不输出清单
  execute  --cwd <repoRoot> --plan <plan.json> --approved-fp <planFp>
           校验计划与目标基线后，委托 managed_blocks 原子写入并执行缺省种子动作
  verify   尚未迁入

事实、回答、读回、计划文件必须在目标仓之外。格式见 references/setup-pipeline.md。
`;

/** target 是 assertSafeOutput 返回的规范路径；没有 --out 时为 null，打印到标准输出。 */
function emit(value, target, summary) {
  const json = `${JSON.stringify(value, null, 2)}\n`;
  if (!target) {
    process.stdout.write(json);
    return;
  }
  try {
    fs.writeFileSync(target, json, 'utf8');
  } catch (err) {
    throw new CliError(EXIT.ERROR, `写不进 ${target}：${err.code ?? err.message}`);
  }
  console.log(`${summary}\n输出已写入 ${target}`);
}

export function main(argv) {
  let parsed;
  try {
    parsed = parseArgs({ args: argv, options: OPTIONS, allowPositionals: true });
  } catch (err) {
    throw new CliError(EXIT.USAGE, `${err.message}\n${USAGE}`);
  }
  const { values, positionals } = parsed;
  const command = positionals[0];
  if (values.help) {
    console.log(USAGE);
    return EXIT.OK;
  }
  if (!command) throw new CliError(EXIT.USAGE, `缺少子命令\n${USAGE}`);
  if ((command === 'scan' || command === 'plan' || command === 'readback') && !values.cwd) {
    throw new CliError(EXIT.USAGE, `缺少 --cwd <目标仓>（必填，不再默认当前目录）\n${USAGE}`);
  }

  if (command === 'scan') {
    const repoRoot = realRepoRoot(values.cwd);
    const target = values.out ? assertSafeOutput(repoRoot, values.out) : null;
    const factsFile = buildFactsFile(repoRoot);
    emit(factsFile, target, `扫描完成：${factsFile.facts.length} 条既有命令，machineFp ${factsFile.machineFp}`);
    return EXIT.OK;
  }

  if (command === 'readback') {
    const repoRoot = realRepoRoot(values.cwd);
    const target = values.out ? assertSafeOutput(repoRoot, values.out) : null;
    const readbackFile = buildReadbackFactsFile(repoRoot);
    const stateFact = readbackFile.facts.find((fact) => fact.kind === 'hook-managed-block');
    const state = stateFact ? stateFact.value.state : 'absent';
    const slotCount = readbackFile.facts.filter((fact) => fact.kind === 'hook-slot').length;
    emit(readbackFile, target, `读回完成：${HOOK_PATH} 状态 ${state}（${slotCount} 个槽，machineFp ${readbackFile.machineFp}）`);
    return EXIT.OK;
  }

  if (command === 'plan') {
    if (!values.facts) throw new CliError(EXIT.USAGE, '缺少 --facts <facts.json>');
    if (!values.answers) throw new CliError(EXIT.USAGE, '缺少 --answers <answers.json>');
    const repoRoot = realRepoRoot(values.cwd);
    const target = values.out ? assertSafeOutput(repoRoot, values.out) : null;
    const plan = buildPlan({
      cwd: repoRoot,
      factsFile: readJsonFile(path.resolve(values.facts), '事实文件'),
      answersFile: readJsonFile(path.resolve(values.answers), '回答文件'),
      readbackFile: values.readback ? readJsonFile(path.resolve(values.readback), '读回文件') : null
    });
    emit(plan, target, `计划已生成：planFp ${plan.planFp}，回答来源 ${plan.answersOrigin}`);
    return EXIT.OK;
  }

  if (command === 'render') {
    if (!values.plan) throw new CliError(EXIT.USAGE, '缺少 --plan <plan.json>');
    const plan = readJsonFile(path.resolve(values.plan), '计划文件');
    if (plan.schema !== PLAN_SCHEMA || typeof plan.planFp !== 'string') throw new CliError(EXIT.ERROR, `计划文件的 schema 必须是 ${PLAN_SCHEMA} 且含 planFp`);
    process.stdout.write(renderPlan(plan));
    return EXIT.OK;
  }

  if (command === 'execute') {
    if (!values.cwd) throw new CliError(EXIT.USAGE, `缺少 --cwd <目标仓>（必填，不再默认当前目录）\n${USAGE}`);
    if (!values.plan) throw new CliError(EXIT.USAGE, '缺少 --plan <plan.json>');
    if (!values['approved-fp']) throw new CliError(EXIT.USAGE, '缺少 --approved-fp <planFp>');
    const repoRoot = realRepoRoot(values.cwd);
    const planFile = readJsonFile(path.resolve(values.plan), '计划文件');
    if (planFile.schema !== PLAN_SCHEMA || typeof planFile.planFp !== 'string') throw new CliError(EXIT.ERROR, `计划文件的 schema 必须是 ${PLAN_SCHEMA} 且含 planFp`);
    const result = executePlan({ cwd: repoRoot, plan: planFile, approvedFp: values['approved-fp'] });
    process.stdout.write(`${JSON.stringify(result)}\n`);
    return EXIT.OK;
  }

  if (command === 'verify') {
    throw new CliError(EXIT.USAGE, 'verify 尚未迁入管线，按 SKILL.md 原写法执行对应步骤');
  }
  throw new CliError(EXIT.USAGE, `未知命令：${command}\n${USAGE}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (err) {
    if (err instanceof CliError) {
      console.error(`错误：${err.message}`);
      process.exitCode = err.code;
    } else {
      console.error('Fatal error:', err);
      process.exitCode = EXIT.ERROR;
    }
  }
}
