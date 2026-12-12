#!/usr/bin/env node
/**
 * setup_helper.mjs
 *
 * setup 管线入口（#113 结论的迁移顺序第 1–4 项，#114、#128、#142 与本切片）。只用 Node 标准库。
 * 文件格式与取舍见 references/setup-pipeline.md；本文件是该格式的实现。
 *
 * 命令列表:
 *   preflight --cwd <dir> [--scope full|docs-only] [--out <preflight.json>]
 *       确定性前置双检：目录存在/可写、Git 仓库与子仓库边界、固定层快照、包完整性、
 *       Issue Tracker 与常驻入口。输出 lazypack-preflight/1；任一可判定门禁不通过时退出 1。
 *   scan --cwd <repoRoot> [--scope full|docs-only] [--items all|1,2,...] [--out <facts.json>]
 *       只读探测：默认（不传 --items 且 scope=full）保持只出第 4 项既有质量门禁命令 (covers [4])；
 *       传 --items all / 列表或 --scope docs-only 时补全第 2 步 1–10 项机器事实（source: 'machine'）。
 *   readback --cwd <repoRoot> [--out <readback.json>]
 *       只读第 2 步第 7 项：读回既有 Hook 的受管块与出处行。输出事实文件
 *       (schema lazypack-facts/1, covers [7])，状态固定在 hook:.githooks/pre-commit；
 *       valid / no-provenance 时另出四个 hook-slot 事实。不写目标仓，不执行 Hook。
 *   normalize-answers --cwd <repoRoot> --answers <raw.json> [--facts <facts.json>] [--readback <readback.json>] [--out <answers.json>]
 *       第 3 步回答校验与条件分支归一（留存 3.A、门禁 3.B、UI 3.C、执行方法层 3.D、有限模型 3.E、属性测试 3.F、命令护栏 3.G），并输出预置提示标记。
 *   plan --cwd <repoRoot> --facts <facts.json> --answers <answers.json> [--readback <readback.json>] [--out <plan.json>]
 *       重扫目标仓并与事实文件的 machineFp 比对，一致才出计划 (schema lazypack-plan/1)；
 *       带 --readback 时重跑读回比对，Hook 有命令以 Hook 为准；
 *       answers.answers.setup 存在时同步生成确定性 actions（含第 5.6 步 docs/ARTIFACTS.md 受管写入）与写前 targetBaseline。
 *   render --plan <plan.json>
 *       校验计划完整性与动作白名单后输出固定格式确认清单；无变更重跑输出空串。
 *   execute --cwd <repoRoot> --plan <plan.json> --approved-fp <planFp> [--baseline <baseline.json>] [--execution-out <execution.json>] [--rollback-out <rollback.json>]
 *       校验计划目标仓、planFp、包内源、既有命令与目标基线后在写前采集会话内 $S_{pre}$ 快照，
 *       按序执行 manifest 补齐、批量依赖安装、可调用核验、只读基线检查，再按条件物化并委托 managed_blocks 执行、
 *       写入 docs/ARTIFACTS.md、初始化种子与激活，并记录 $S_{agent}$ 快照；
 *       未传外部基线/执行路径时保留内部快照并在成功结果返回 baselinePath 与 executionPath。
 *   verify --cwd <repoRoot> --plan <plan.json> [--baseline <baseline.json>] [--execution <execution.json>] [--hook-run never|authorized] [--out <result.json>]
 *       最终核验并输出验证结果文件 (lazypack-result/1)：强绑定目标仓与计划后，委托 managed_blocks.mjs verify
 *       （只认 execute 用过的写前基线，不用写后快照）与 verify_hook_install.mjs（首行字节、受管块与 fp、
 *       路径安全、POSIX 执行位、实际 Hook 路由），并校验 Step 5.1–5.4 执行证据与 Step 5.6 登记册终态；
 *       默认不实跑 Hook；--hook-run authorized 后仍须通过托管块/静态检查、命令事实与有效 Hook 列表复核，
 *       才经 git hook run pre-commit 记录真实门禁证据。outcome 为 blocked 时退出 1。
 *   restore --cwd <repoRoot> --rollback <rollback.json> [--dry-run] [--out <restore.json>]
 *       第 5.9 步会话内三态恢复：仅当当前状态等于代理写后状态时才还原原字节/删新建文件与空目录；
 *       core.hooksPath 仅在直接本地唯一且有效值等于代理写入值时才撤销；如实报告残留，不宣称完全回滚。
 *   report --result <result.json> [--result <result2.json>...] [--plan <plan.json>] [--preflight <preflight.json>] [--rollback <rollback.json>] [--restore <restore.json>] [--format markdown|json] [--out <report.md>]
 *       第 6 步诚实完成报告渲染：按验证结果文件渲染全部核验状态、命令、退出码、未跑项与预置提示。
 *
 * 退出码: 0 成功 | 1 输入或内容错误（含事实文件自身被改坏、同槽冲突） | 2 用法错误（含缺 --cwd）
 *         | 3 输出路径不安全 | 4 目标仓自 scan 后变了（零输出）
 *         verify 另有：outcome blocked（已运行的核验失败、必需核验缺输入或动作终态不符）退出 1；
 *         partial（静态就绪、运行时未验证）与 noop 均退出 0，以结果文件的 outcome 为准。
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
import {
  EXIT,
  CliError,
  compareCodePoints,
  canonicalJson,
  digest,
  sha256Hex,
  isPlainObject,
  normalizeTemplateText,
  detectEol,
  lstatOrNull,
  isInside,
  realRepoRoot,
  canonicalFilePath,
  shellPath,
  resolveSafeRepoTarget,
  assertSafeOutput,
  assertOutputDoesNotOverwriteInputs,
  readJsonFile,
  writeAtomicFileBuffer,
  sanitizedToolEnv,
  ALL_SCAN_ITEMS,
  runPreflight,
  buildFactsFileWithProbes
} from './setup_probe.mjs';
import {
  normalizeAnswersFile,
  explicitRecipeSteps, explicitRecipeChoice,
  isArtifactsRegisterAction,
  validateArtifactsRegisterAction,
  buildArtifactsRegisterAction,
  executeArtifactsRegisterAction,
  artifactsRegisterAlreadyApplied,
  inspectArtifactsRegisterEndState,
  snapshotArtifactsRegisterBaseline
} from './setup_register.mjs';
import {
  capturePreStateSnapshot,
  recordAgentPostState,
  restoreFromSnapshot,
  renderHonestyReport,
  sampleAgentWriteState,
  collectParentRelDirs
} from './setup_restore_report.mjs';

export {
  EXIT,
  CliError,
  canonicalJson,
  digest,
  runPreflight,
  buildFactsFileWithProbes,
  normalizeAnswersFile,
  restoreFromSnapshot,
  renderHonestyReport
};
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
  { path: 'CODING_STANDARDS.md', token: '__STANDARDS_POINTER__', block: 'coding-standards' },
  { path: 'RELEASE.md', token: '__RELEASE_POINTER__', block: 'release-discipline' },
  { path: 'docs/ARTIFACTS.md', token: '__ARTIFACTS_POINTER__', block: 'artifacts-register' },
  { path: 'docs/agents/roles.md', token: '__ROLES_POINTER__', block: 'agent-roles' }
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
const FORBIDDEN_VISIBILITY_KEYS = new Set(['url', 'pushUrl', 'pushurl', 'remoteUrl', 'remote', 'remotes']);

// ---------------------------------------------------------------------------
// 规范序列化、路径安全与底层工具统一复用 ./setup_probe.mjs
// ---------------------------------------------------------------------------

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

function scanManifestObject(repoRoot, manifest) {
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
  return scanManifestObject(repoRoot, manifest);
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

/**
 * 第 5 步第 8 项的生效动作（#113 迁移顺序第 4 项）。原生 Hook 只认本地 core.hooksPath=.githooks：
 * 别的键、别的值、别的路径都不进白名单。
 */
export const HOOKS_DIR = '.githooks';
export const HOOKS_PATH_KEY = 'core.hooksPath';
export const RESULT_SCHEMA = 'lazypack-result/1';
export const EXECUTION_SCHEMA = 'lazypack-execution/1';
const ACTIVATION_ACTIONS = new Set(['git-config-set', 'chmod-exec']);
const SEED_ACTIONS = new Set(['seed-copy-if-absent', 'directory-create-if-absent', 'changelog-init-if-absent']);
const MANIFEST_ACTIONS = new Set(['manifest-init', 'manifest-patch']);
const PROVISION_CMD_ACTIONS = new Set(['dep-install', 'callable-check', 'baseline-check']);
const HOOK_RUN_MODES = Object.freeze(['never', 'authorized']);
/** git hook run 会执行项目门禁（可能含测试），给足时间；超时按失败记，不放行。 */
const HOOK_RUN_TIMEOUT_MS = 600_000;
const GIT_TIMEOUT_MS = 8_000;
const CHECK_IDS = Object.freeze({
  BLOCKS: 'managed-blocks',
  HOOK_STATIC: 'hook-static',
  HOOK_RUNTIME: 'hook-runtime',
  ARTIFACTS_REGISTER: 'artifacts-register'
});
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
        if (kind === 'existing' && source !== 'existing') {
          return {
            value: markBroken(value, {
              kind: 'provenance-source',
              detail: `既有命令出处行的 ${slot} 段来源必须是 existing`,
              line: bodyLineToFile(index)
            }, contentFp),
            slotFacts: null,
            locator
          };
        }
        if (kind === 'recipe' && provenanceLines.length > 1 && source !== 'preset') {
          return {
            value: markBroken(value, {
              kind: 'provenance-source',
              detail: `多配方正文里配方出处行的 ${slot} 段来源必须是 preset`,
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
  if (file.scope !== 'full' && file.scope !== 'docs-only') {
    throw new CliError(EXIT.ERROR, `事实文件的 scope 必须是 full 或 docs-only，收到 ${JSON.stringify(file.scope)}`);
  }
  const coversValid = Array.isArray(file.covers) &&
    file.covers.length > 0 &&
    file.covers.every((n) => Number.isInteger(n) && ALL_SCAN_ITEMS.includes(n)) &&
    new Set(file.covers).size === file.covers.length &&
    file.covers.every((n, i) => i === 0 || n > file.covers[i - 1]);
  if (!coversValid) {
    throw new CliError(EXIT.ERROR, `事实文件的 covers 必须是 1–10 升序不重复整数数组，收到 ${JSON.stringify(file.covers)}`);
  }
  if (!Array.isArray(file.facts)) throw new CliError(EXIT.ERROR, '事实文件缺少 facts 数组');
  const coverSet = new Set(file.covers);
  for (const [index, fact] of file.facts.entries()) {
    if (!isPlainObject(fact) || fact.source !== 'machine' || !coverSet.has(fact.item)) {
      throw new CliError(EXIT.ERROR, `事实文件 facts[${index}] 必须为 source=machine 且 item 属于 covers`);
    }
  }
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

function validateJudgments(judgments, allFactIds, commandFactIds = allFactIds) {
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
    if (judgment.about !== null && !allFactIds.has(judgment.about)) {
      throw new CliError(EXIT.ERROR, `${where}：about 必须指向一条现有事实的 id，收到 ${JSON.stringify(judgment.about)}`);
    }
    if (judgment.kind === 'coverage') {
      if (judgment.about === null || !commandFactIds.has(judgment.about)) {
        throw new CliError(EXIT.ERROR, `${where}：coverage 的 about 必须指向一条现有事实的 id（existing-command）`);
      }
      const { slots, compliant } = judgment.value;
      const slotsOk = Array.isArray(slots) && new Set(slots).size === slots.length &&
        slots.every((slot) => SLOTS.includes(slot));
      if (!slotsOk) throw new CliError(EXIT.ERROR, `${where}：coverage.slots 必须是 ${SLOTS.join('、')} 的不重复子集（可以是空数组，表示这条命令不认领任何槽）`);
      if (typeof compliant !== 'boolean') throw new CliError(EXIT.ERROR, `${where}：coverage.compliant 必须是布尔值`);
    } else if (judgment.kind === 'repo-visibility') {
      for (const key of Object.keys(judgment.value)) {
        if (FORBIDDEN_VISIBILITY_KEYS.has(key)) {
          throw new CliError(EXIT.ERROR, `${where}：repo-visibility 禁止包含推送 URL 字段 ${key}`);
        }
      }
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

const SKILL_ROOT = path.resolve(TEMPLATE_ROOT, '..');
const RECIPES_DIR = path.join(SKILL_ROOT, 'recipes');
const RETENTION_REF_PATH = path.resolve(TEMPLATE_ROOT, '..', 'references', 'retention-sections.md');
const PRESET_CARDS_DIR = path.resolve(TEMPLATE_ROOT, '..', 'presets');
const ALLOWED_RECIPES = Object.freeze(['execution-playbooks', ...explicitRecipeSteps.map(step => step.id)]);
const PLAYBOOKS_CHECKER_SOURCE = 'assets/execution-playbooks/scripts/check_playbooks.mjs';
const ALLOWED_RESIDENT_ENTRIES = Object.freeze(['AGENTS.md', 'CLAUDE.md']);
const ALLOWED_HOOK_MANAGERS = Object.freeze(['native', 'existing-manager', 'paused', 'none']);
const ALLOWED_SETUP_STAGES = Object.freeze(['all', 'layer0', 'resident']);
const STANDALONE_MANAGED_BLOCKS = new Set(['coding-standards', 'release-discipline', 'agent-roles']);
const ALLOWED_MANAGED_TARGETS = Object.freeze({
  'pre-commit-hook': [HOOK_PATH],
  'coding-standards': ['CODING_STANDARDS.md'],
  'release-discipline': ['RELEASE.md'],
  'agent-roles': ['docs/agents/roles.md'],
  'resident-discipline': [...ALLOWED_RESIDENT_ENTRIES]
});
const ALLOWED_SEED_SOURCES = Object.freeze({
  'templates/changelog.mjs': 'scripts/changelog.mjs',
  'templates/check_report_layers.mjs': 'scripts/check_report_layers.mjs',
  'templates/section9-discussion-protocol.md': 'docs/agents/section9-discussion-protocol.md',
  'templates/ideas-inbox.md': null
});
const BUNDLED_CHANGELOG_SCRIPT = 'templates/changelog.mjs';
const PRESET_ID_RE = /^[a-z0-9][a-z0-9-]*$/;
const PRESET_VERSION_RE = /^\d+\.\d+\.\d+$/;
const BLOCK_BY_ARTIFACT_PATH = Object.freeze({
  [HOOK_PATH]: 'pre-commit-hook',
  'CODING_STANDARDS.md': 'coding-standards',
  'RELEASE.md': 'release-discipline',
  'docs/ARTIFACTS.md': 'artifacts-register',
  'docs/agents/roles.md': 'agent-roles',
  'AGENTS.md': 'resident-discipline',
  'CLAUDE.md': 'resident-discipline'
});
const ALLOWED_MANIFEST_INIT_PATHS = Object.freeze({
  'package.json': 'json',
  'pnpm-workspace.yaml': 'yaml',
  'tsconfig.json': 'json',
  'tsconfig.build.json': 'json',
  'pyproject.toml': 'toml'
});
const ALLOWED_MANIFEST_PATCH_PATHS = Object.freeze({
  'package.json': 'json',
  'pnpm-workspace.yaml': 'yaml'
});
const ALLOWED_PRESET_SCRIPT_KEYS = Object.freeze(['format', 'format:fix', 'lint', 'lint:fix', 'type', 'test', 'build']);
const ALLOWED_GATE_PRESETS = Object.freeze(['python-uv-ruff', 'ts-biome-vitest']);
const ALLOWED_TOOL_BINS = new Set(['uv', 'pnpm']);
const ALLOWED_SLOT_DECISIONS = Object.freeze(['accept', 'decline', 'n/a']);
const ALLOWED_INSTALL_POLICIES = Object.freeze(['run', 'no-install']);
const ALLOWED_TEST_BASELINES = Object.freeze(['run', 'not-run']);
const TOOL_TIMEOUT_MS = 300_000;
const SAFE_TOOL_ARG_RE = /^[A-Za-z0-9_@./:^+-]+$/;
const SAFE_SCRIPT_VALUE_RE = /^[^\r\n\0]+$/;

function readBundledFileChecked(baseDir, relParts, label, noun = '包内文件') {
  const realSkillRoot = fs.realpathSync(SKILL_ROOT);
  const baseStat = lstatOrNull(baseDir, label);
  if (baseStat?.isSymbolicLink()) {
    throw new CliError(EXIT.UNSAFE, `${noun}基目录真实路径越界：${label}`);
  }
  let realBaseDir;
  try {
    realBaseDir = fs.realpathSync(baseDir);
  } catch {
    throw new CliError(EXIT.ERROR, `${noun}缺失或不是普通文件：${label}`);
  }
  if (!isInside(realSkillRoot, realBaseDir)) {
    throw new CliError(EXIT.UNSAFE, `${noun}基目录真实路径越界：${label}`);
  }
  const abs = path.join(baseDir, ...relParts);
  const relFromSkill = path.relative(SKILL_ROOT, abs);
  if (!relFromSkill || relFromSkill === '..' || relFromSkill.startsWith(`..${path.sep}`) || path.isAbsolute(relFromSkill)) {
    throw new CliError(EXIT.UNSAFE, `${noun}路径越界出 skill 根目录：${label}`);
  }
  const segments = relFromSkill.split(path.sep);
  let cur = SKILL_ROOT;
  for (let i = 0; i < segments.length; i += 1) {
    cur = path.join(cur, segments[i]);
    const st = lstatOrNull(cur, label);
    if (!st) {
      throw new CliError(EXIT.ERROR, `${noun}缺失或不是普通文件：${label}`);
    }
    const isLast = i === segments.length - 1;
    if (!isLast) {
      if (st.isSymbolicLink()) {
        throw new CliError(EXIT.UNSAFE, `${noun}目录路径含符号链接越界：${label}`);
      }
      if (!st.isDirectory()) {
        throw new CliError(EXIT.ERROR, `${noun}缺失或不是普通文件：${label}`);
      }
    } else {
      if (st.isSymbolicLink()) {
        let escapes = true;
        try { escapes = !isInside(realSkillRoot, fs.realpathSync(cur)); } catch { escapes = true; }
        throw new CliError(escapes ? EXIT.UNSAFE : EXIT.ERROR, `${noun}不能是符号链接：${label}`);
      }
      if (!st.isFile()) {
        throw new CliError(EXIT.ERROR, `${noun}缺失或不是普通文件：${label}`);
      }
    }
  }
  const real = fs.realpathSync(abs);
  if (!isInside(realBaseDir, real) || !isInside(realSkillRoot, real)) {
    throw new CliError(EXIT.UNSAFE, `${noun}真实路径越界：${label}`);
  }
  return { abs: real, buf: fs.readFileSync(real) };
}

function readBundledPresetFile(relPath) {
  const safeRel = shellPath(relPath);
  return readBundledFileChecked(SKILL_ROOT, safeRel.split('/'), safeRel, '配方文件').buf.toString('utf8');
}

export function loadPresetDefinition(presetId) {
  if (typeof presetId !== 'string' || !ALLOWED_GATE_PRESETS.includes(presetId)) {
    throw new CliError(EXIT.ERROR, `不支持的门禁配方：${JSON.stringify(presetId)}`);
  }
  const cardRel = `presets/${presetId}.md`;
  const unitRel = `presets/${presetId}.unit.json`;
  const cardText = normalizeTemplateText(readBundledPresetFile(cardRel));
  const unit = JSON.parse(normalizeTemplateText(readBundledPresetFile(unitRel)));
  const id = /^id:\s*(\S+)\s*$/m.exec(cardText)?.[1] ?? null;
  const version = /^version:\s*(\S+)\s*$/m.exec(cardText)?.[1] ?? null;
  if (id !== presetId || !version || !PRESET_VERSION_RE.test(version)) {
    throw new CliError(EXIT.ERROR, `配方卡 ${cardRel} 缺少合法 id 或 version`);
  }
  if (!isPlainObject(unit) || unit.id !== id || unit.version !== version || !Array.isArray(unit.verify) || unit.verify.length < 4) {
    throw new CliError(EXIT.ERROR, `配方单元契约 ${unitRel} 与配方卡不一致或缺少四槽 verify 命令`);
  }
  const presetSrc = fp16(Buffer.from(cardText, 'utf8'));
  const unitCommands = Object.fromEntries(SLOTS.map((slot, index) => [slot, unit.verify[index]?.command]));
  for (const slot of SLOTS) {
    if (typeof unitCommands[slot] !== 'string' || unitCommands[slot].trim() === '') {
      throw new CliError(EXIT.ERROR, `配方单元契约 ${unitRel} 缺少 ${slot} verify 命令`);
    }
  }

  if (presetId === 'python-uv-ruff') {
    const batchMatch = /`uv add --dev ([^`\r\n]+)`/.exec(cardText);
    const batchPackages = batchMatch ? batchMatch[1].trim().split(/\s+/) : [];
    if (batchPackages.join(' ') !== 'ruff ty pytest') {
      throw new CliError(EXIT.ERROR, `配方卡 ${cardRel} 的批量安装命令与预期不一致`);
    }
    const slotTools = { format: 'ruff', lint: 'ruff', type: 'ty', test: 'pytest' };
    const packagesForSlot = { format: ['ruff'], lint: ['ruff'], type: ['ty'], test: ['pytest'] };
    const baselineArgvBySlot = {};
    for (const slot of SLOTS) {
      const cmd = unitCommands[slot];
      if (!cardText.includes(`\`${cmd}\``)) {
        throw new CliError(EXIT.ERROR, `${unitRel} 的 ${slot} 命令与 ${cardRel} 不一致`);
      }
      const parts = cmd.trim().split(/\s+/);
      if (
        parts[0] !== 'uv' ||
        parts[1] !== 'run' ||
        parts[2] !== '--no-sync' ||
        parts.length < 4 ||
        parts[3] !== slotTools[slot] ||
        !parts.slice(1).every((arg) => SAFE_TOOL_ARG_RE.test(arg))
      ) {
        throw new CliError(EXIT.ERROR, `${unitRel} 的 ${slot} 命令格式非法或与工具 ${slotTools[slot]} 不一致`);
      }
      baselineArgvBySlot[slot] = parts.slice(1);
    }
    for (const tool of ['ruff', 'ty', 'pytest']) {
      if (!cardText.includes(`\`uv run --no-sync ${tool} --version\``)) {
        throw new CliError(EXIT.ERROR, `${cardRel} 缺少 ${tool} 可调用核验命令`);
      }
    }
    return {
      id,
      version,
      presetSrc,
      packageManager: 'uv',
      manifestPath: 'pyproject.toml',
      slotTools,
      packagesOrder: batchPackages,
      packagesForSlot,
      hookCommand: (slot) => unitCommands[slot],
      installSpec: (packages) => ({
        bin: 'uv',
        argv: ['add', '--dev', ...packages],
        command: `uv add --dev ${packages.join(' ')}`
      }),
      syncSpec: () => ({
        bin: 'uv',
        argv: ['sync'],
        command: 'uv sync'
      }),
      callableSpec: (tool) => ({
        bin: 'uv',
        argv: ['run', '--no-sync', tool, '--version'],
        command: `uv run --no-sync ${tool} --version`
      }),
      baselineSpec: (slot) => ({
        bin: 'uv',
        argv: [...baselineArgvBySlot[slot]],
        command: unitCommands[slot]
      })
    };
  }

  const pmMatch = /"packageManager":\s*"(pnpm@\d+\.\d+\.\d+)"/.exec(cardText);
  const batchMatch = /`pnpm add -D ([^`\r\n]+)`/.exec(cardText);
  const batchPackages = batchMatch ? batchMatch[1].trim().split(/\s+/) : [];
  const findPkg = (prefix) => batchPackages.find((pkg) => pkg.startsWith(prefix)) ?? null;
  const biomePkg = findPkg('@biomejs/biome@');
  const tsPkg = findPkg('typescript@');
  const vitestPkg = findPkg('vitest@');
  const vitePkg = findPkg('vite@');
  const typesNodePkg = findPkg('@types/node@');
  if (!pmMatch || batchPackages.length !== 5 || !biomePkg || !tsPkg || !vitestPkg || !vitePkg || !typesNodePkg) {
    throw new CliError(EXIT.ERROR, `配方卡 ${cardRel} 缺少单一候选基线版本或 packageManager 声明`);
  }
  const dualIdx = cardText.indexOf('#### 2. 双 tsconfig 机制与构建排除边界');
  const nextSecIdx = dualIdx >= 0 ? cardText.indexOf('\n### ', dualIdx) : -1;
  const dualSection = dualIdx >= 0 ? cardText.slice(dualIdx, nextSecIdx >= 0 ? nextSecIdx : undefined) : '';
  const jsonBlocks = [...dualSection.matchAll(/[ \t]*```json\r?\n([\s\S]*?)\r?\n[ \t]*```/g)].map((m) => m[1]);
  if (jsonBlocks.length < 2) {
    throw new CliError(EXIT.ERROR, `配方卡 ${cardRel} 的双 tsconfig 章节缺少两个 fenced JSON 代码块`);
  }
  let tsconfigTemplate;
  let tsconfigBuildTemplate;
  try {
    tsconfigTemplate = JSON.parse(jsonBlocks[0]);
    tsconfigBuildTemplate = JSON.parse(jsonBlocks[1]);
  } catch (err) {
    throw new CliError(EXIT.ERROR, `配方卡 ${cardRel} 的双 tsconfig JSON 解析失败：${err.message}`);
  }
  if (
    !isPlainObject(tsconfigTemplate) ||
    !isPlainObject(tsconfigTemplate.compilerOptions) ||
    !Array.isArray(tsconfigTemplate.include) ||
    !isPlainObject(tsconfigBuildTemplate) ||
    tsconfigBuildTemplate.extends !== './tsconfig.json' ||
    !isPlainObject(tsconfigBuildTemplate.compilerOptions)
  ) {
    throw new CliError(EXIT.ERROR, `配方卡 ${cardRel} 的双 tsconfig 模板结构不合法`);
  }
  const slotTools = { format: 'biome', lint: 'biome', type: 'tsc', test: 'vitest' };
  const packagesForSlot = {
    format: [biomePkg],
    lint: [biomePkg],
    type: [tsPkg, typesNodePkg],
    test: [vitestPkg, vitePkg]
  };
  for (const tool of ['biome', 'tsc', 'vitest']) {
    if (!cardText.includes(`\`pnpm exec ${tool} --version\``)) {
      throw new CliError(EXIT.ERROR, `${cardRel} 缺少 ${tool} 可调用核验命令`);
    }
  }
  for (const slot of SLOTS) {
    if (unitCommands[slot] !== `pnpm run ${slot}`) {
      throw new CliError(EXIT.ERROR, `${unitRel} 的 ${slot} 命令必须为 pnpm run ${slot}`);
    }
  }
  return {
    id,
    version,
    presetSrc,
    packageManager: 'pnpm',
    packageManagerSpec: pmMatch[1],
    manifestPath: 'package.json',
    tsconfigTemplate,
    tsconfigBuildTemplate,
    slotTools,
    packagesOrder: batchPackages,
    packagesForSlot,
    hookCommand: (slot) => unitCommands[slot],
    installSpec: (packages) => ({
      bin: 'pnpm',
      argv: ['add', '-D', ...packages],
      command: `pnpm add -D ${packages.join(' ')}`
    }),
    syncSpec: () => ({
      bin: 'pnpm',
      argv: ['install'],
      command: 'pnpm install'
    }),
    callableSpec: (tool) => ({
      bin: 'pnpm',
      argv: ['exec', tool, '--version'],
      command: `pnpm exec ${tool} --version`
    }),
    baselineSpec: (slot) => ({
      bin: 'pnpm',
      argv: ['run', slot],
      command: unitCommands[slot]
    })
  };
}

export function dedupPresetPackages(presetDef, adoptedSlots) {
  const needed = new Set();
  for (const slot of adoptedSlots) {
    for (const pkg of presetDef.packagesForSlot[slot] ?? []) needed.add(pkg);
  }
  return presetDef.packagesOrder.filter((pkg) => needed.has(pkg));
}

export function dedupPresetCallableTools(presetDef, adoptedSlots) {
  const map = new Map();
  for (const slot of SLOTS) {
    if (!adoptedSlots.includes(slot)) continue;
    const tool = presetDef.slotTools[slot];
    if (!map.has(tool)) map.set(tool, []);
    map.get(tool).push(slot);
  }
  return [...map.entries()].map(([tool, decides]) => ({ tool, decides }));
}

function isStrictOrderedSubsequence(sub, full) {
  let cursor = 0;
  for (const item of sub) {
    const idx = full.indexOf(item, cursor);
    if (idx === -1) return false;
    cursor = idx + 1;
  }
  return true;
}

function packageNameOf(spec, presetId) {
  if (presetId === 'python-uv-ruff') {
    const head = String(spec).trim().split(/[<>=!~;[\s]/)[0];
    return head.toLowerCase().replace(/[-_.]+/g, '-');
  }
  const idx = String(spec).lastIndexOf('@');
  return idx > 0 ? spec.slice(0, idx) : String(spec);
}

function stripTomlInlineComment(line) {
  let inSingle = false;
  let inDouble = false;
  let escaped = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (escaped) {
      escaped = false;
      continue;
    }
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

function extractTomlQuotedStrings(fragment) {
  const out = [];
  let inSingle = false;
  let inDouble = false;
  let escaped = false;
  let start = -1;
  for (let i = 0; i < fragment.length; i += 1) {
    const ch = fragment[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (inDouble) {
      if (ch === '\\') escaped = true;
      else if (ch === '"') {
        out.push(fragment.slice(start, i));
        inDouble = false;
      }
      continue;
    }
    if (inSingle) {
      if (ch === '\'') {
        out.push(fragment.slice(start, i));
        inSingle = false;
      }
      continue;
    }
    if (ch === '"') {
      inDouble = true;
      start = i + 1;
    } else if (ch === '\'') {
      inSingle = true;
      start = i + 1;
    }
  }
  return out;
}

function countTomlArrayDepthDelta(fragment) {
  let depth = 0;
  let inSingle = false;
  let inDouble = false;
  let escaped = false;
  for (let i = 0; i < fragment.length; i += 1) {
    const ch = fragment[i];
    if (escaped) {
      escaped = false;
      continue;
    }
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
    else if (ch === '[') depth += 1;
    else if (ch === ']') depth -= 1;
  }
  return depth;
}

function declaredPresetPackages(repoRoot, presetId) {
  const declared = new Set();
  if (presetId === 'ts-biome-vitest') {
    const target = resolveSafeRepoTarget(repoRoot, 'package.json', { expectedKind: 'file' });
    if (!target.stat?.isFile()) return declared;
    try {
      const parsed = JSON.parse(normalizeTemplateText(fs.readFileSync(target.abs, 'utf8')));
      if (isPlainObject(parsed)) {
        for (const section of ['dependencies', 'devDependencies']) {
          if (isPlainObject(parsed[section])) {
            for (const name of Object.keys(parsed[section])) declared.add(name);
          }
        }
      }
    } catch {
      return declared;
    }
    return declared;
  }
  if (presetId === 'python-uv-ruff') {
    const target = resolveSafeRepoTarget(repoRoot, 'pyproject.toml', { expectedKind: 'file' });
    if (!target.stat?.isFile()) return declared;
    const text = normalizeTemplateText(fs.readFileSync(target.abs, 'utf8'));
    const lines = text.split('\n');
    let section = '';
    let collectArray = false;
    let depth = 0;
    for (const rawLine of lines) {
      const line = stripTomlInlineComment(rawLine).trim();
      if (!line) continue;
      if (!collectArray) {
        const secMatch = /^\[([^\[\]]+)\]$/.exec(line);
        if (secMatch) {
          section = secMatch[1].trim();
          continue;
        }
        const kvMatch = /^([A-Za-z0-9_.-]+|"[^"]+"|'[^']+')\s*=\s*(.+)$/.exec(line);
        if (!kvMatch) continue;
        const key = kvMatch[1].replace(/^["']|["']$/g, '');
        const rhs = kvMatch[2].trim();
        const isTargetArray =
          (section === 'project' && key === 'dependencies') ||
          (section === 'dependency-groups' && key === 'dev');
        if (isTargetArray && rhs.startsWith('[')) {
          for (const spec of extractTomlQuotedStrings(rhs)) {
            const name = packageNameOf(spec, 'python-uv-ruff');
            if (name) declared.add(name);
          }
          depth = countTomlArrayDepthDelta(rhs);
          collectArray = depth > 0;
        }
      } else {
        for (const spec of extractTomlQuotedStrings(line)) {
          const name = packageNameOf(spec, 'python-uv-ruff');
          if (name) declared.add(name);
        }
        depth += countTomlArrayDepthDelta(line);
        if (depth <= 0) {
          collectArray = false;
          depth = 0;
        }
      }
    }
  }
  return declared;
}

export function isLocalExecutableCandidate(
  repoRoot,
  candAbs,
  { platform = process.platform, checkExecutable = (targetPath) => fs.accessSync(targetPath, fs.constants.X_OK) } = {}
) {
  try {
    const realCand = fs.realpathSync(candAbs);
    if (!isInside(repoRoot, realCand) || !fs.statSync(realCand).isFile()) return false;
    if (platform !== 'win32') checkExecutable(realCand);
    return true;
  } catch {
    return false;
  }
}

export function isLocalPresetEnvReady(repoRoot, presetDef, adoptedSlots, options = {}) {
  const tools = dedupPresetCallableTools(presetDef, adoptedSlots).map((item) => item.tool);
  if (tools.length === 0) return true;
  const targetPlatform = options.platform ?? process.platform;
  const candidateOptions = { ...options, platform: targetPlatform };
  const envDirName = presetDef.id === 'ts-biome-vitest' ? 'node_modules' : '.venv';
  const envDirAbs = path.join(repoRoot, envDirName);
  const envStat = lstatOrNull(envDirAbs, envDirName);
  if (!envStat || envStat.isSymbolicLink() || !envStat.isDirectory()) return false;
  let realEnvDir;
  try {
    realEnvDir = fs.realpathSync(envDirAbs);
  } catch {
    return false;
  }
  if (!isInside(repoRoot, realEnvDir)) return false;

  if (presetDef.id === 'ts-biome-vitest') {
    const binDir = path.join(realEnvDir, '.bin');
    const binStat = lstatOrNull(binDir, `${envDirName}/.bin`);
    if (!binStat || binStat.isSymbolicLink() || !binStat.isDirectory()) return false;
    let realBinDir;
    try {
      realBinDir = fs.realpathSync(binDir);
    } catch {
      return false;
    }
    if (!isInside(realEnvDir, realBinDir)) return false;
    for (const tool of tools) {
      const candidates = targetPlatform === 'win32'
        ? [`${tool}.cmd`, `${tool}.exe`, tool]
        : [tool];
      const found = candidates.some((name) => {
        const candAbs = path.join(realBinDir, name);
        const st = lstatOrNull(candAbs, `${envDirName}/.bin/${name}`);
        if (!st) return false;
        return isLocalExecutableCandidate(repoRoot, candAbs, candidateOptions);
      });
      if (!found) return false;
    }
    return true;
  }

  for (const tool of tools) {
    const relCandidates = targetPlatform === 'win32'
      ? [`Scripts/${tool}.exe`, `Scripts/${tool}.cmd`, `Scripts/${tool}`, `bin/${tool}`]
      : [`bin/${tool}`];
    const found = relCandidates.some((rel) => {
      const candAbs = path.join(realEnvDir, ...rel.split('/'));
      const st = lstatOrNull(candAbs, `${envDirName}/${rel}`);
      if (!st) return false;
      return isLocalExecutableCandidate(repoRoot, candAbs, candidateOptions);
    });
    if (!found) return false;
  }
  return true;
}

function stripDevDependencies(pkgObj) {
  if (!isPlainObject(pkgObj)) return pkgObj;
  const copy = { ...pkgObj };
  delete copy.devDependencies;
  return copy;
}

function canonicalPyprojectHeader(text) {
  const lines = normalizeTemplateText(text).split('\n');
  const out = [];
  let inDepGroups = false;
  let depGroupsHeaderIdx = -1;
  let depGroupsOtherContent = false;
  let skipDevDepth = 0;
  let skipDevActive = false;

  const finalizeDepGroups = () => {
    if (inDepGroups && depGroupsHeaderIdx >= 0 && !depGroupsOtherContent) {
      out.length = depGroupsHeaderIdx;
    }
    inDepGroups = false;
    depGroupsHeaderIdx = -1;
    depGroupsOtherContent = false;
  };

  for (const rawLine of lines) {
    const clean = stripTomlInlineComment(rawLine).trim();
    if (skipDevActive) {
      skipDevDepth += countTomlArrayDepthDelta(clean);
      if (skipDevDepth <= 0) {
        skipDevActive = false;
        skipDevDepth = 0;
      }
      continue;
    }
    const secMatch = /^\[([^\[\]]+)\]$/.exec(clean);
    if (secMatch) {
      finalizeDepGroups();
      const secName = secMatch[1].trim();
      if (secName === 'dependency-groups') {
        inDepGroups = true;
        depGroupsHeaderIdx = out.length;
        depGroupsOtherContent = false;
      }
      out.push(rawLine);
      continue;
    }
    if (inDepGroups && /^dev\s*=/.test(clean)) {
      const rhs = clean.slice(clean.indexOf('=') + 1).trim();
      skipDevDepth = countTomlArrayDepthDelta(rhs);
      if (skipDevDepth > 0) skipDevActive = true;
      continue;
    }
    if (inDepGroups && clean !== '') {
      depGroupsOtherContent = true;
    }
    out.push(rawLine);
  }
  finalizeDepGroups();
  while (out.length > 0 && out[out.length - 1].trim() === '') out.pop();
  return `${out.join('\n')}\n`;
}

const TS_SCRIPT_ALLOWED_DIRS = new Set(['src', 'tests', 'test', 'lib']);
function isValidTsScriptPathsArg(arg) {
  if (arg === '.') return true;
  const parts = arg.trim().split(/\s+/);
  if (parts.length === 0 || parts.some((p) => !TS_SCRIPT_ALLOWED_DIRS.has(p))) return false;
  return new Set(parts).size === parts.length;
}

function isAllowedPresetScriptBody(key, val) {
  if (!ALLOWED_PRESET_SCRIPT_KEYS.includes(key) || typeof val !== 'string' || val.trim() === '' || !SAFE_SCRIPT_VALUE_RE.test(val)) {
    return false;
  }
  if (key === 'format') return val.startsWith('biome format ') && isValidTsScriptPathsArg(val.slice('biome format '.length));
  if (key === 'format:fix') return val.startsWith('biome format --write ') && isValidTsScriptPathsArg(val.slice('biome format --write '.length));
  if (key === 'lint') return val.startsWith('biome lint ') && isValidTsScriptPathsArg(val.slice('biome lint '.length));
  if (key === 'lint:fix') return val.startsWith('biome lint --write ') && isValidTsScriptPathsArg(val.slice('biome lint --write '.length));
  if (key === 'type') return val === 'tsc --noEmit';
  if (key === 'test') return val === 'vitest run';
  if (key === 'build') return val === 'tsc -p tsconfig.build.json';
  return false;
}

function makeTempDir(prefix) {
  try {
    const base = fs.realpathSync.native(os.tmpdir());
    return fs.realpathSync.native(fs.mkdtempSync(path.join(base, prefix)));
  } catch (err) {
    throw new CliError(EXIT.ERROR, `创建系统临时目录失败（${err?.code ?? err?.message}）`);
  }
}

function outsideBytes(buf, scan) {
  if (!scan.present || !scan.wellFormed) return buf;
  return Buffer.concat([buf.subarray(0, scan.blockStart), buf.subarray(scan.blockEnd)]);
}

function extractTrailingJson(text) {
  if (typeof text !== 'string') return null;
  const idx = text.indexOf('\n{');
  const jsonPart = idx >= 0 ? text.slice(idx + 1) : text.trim().startsWith('{') ? text : null;
  if (!jsonPart) return null;
  try {
    return JSON.parse(jsonPart);
  } catch {
    return null;
  }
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

function loadBundledRecipe(recipeId) {
  if (typeof recipeId !== 'string' || !ALLOWED_RECIPES.includes(recipeId)) {
    throw new CliError(EXIT.ERROR, `UNAUTHORIZED_RECIPE: 不支持的配方 ${JSON.stringify(recipeId)}`);
  }
  const contractRel = `recipes/${recipeId}.unit.json`;
  const contractReal = readBundledFileChecked(RECIPES_DIR, [`${recipeId}.unit.json`], contractRel, '配方契约').abs;
  const unit = readJsonFile(contractReal, contractRel);
  if (!isPlainObject(unit) || !Array.isArray(unit.files)) {
    throw new CliError(EXIT.ERROR, `配方契约缺少 files 数组：${contractRel}`);
  }
  const expectedPrefix = `assets/${recipeId}/`;
  const files = unit.files.map((entry, index) => {
    if (!isPlainObject(entry) || typeof entry.source !== 'string' || typeof entry.target !== 'string') {
      throw new CliError(EXIT.ERROR, `${contractRel} files[${index}] 缺少 source 或 target`);
    }
    const safeSource = shellPath(entry.source);
    const safeTarget = shellPath(entry.target);
    if (!safeSource.startsWith(expectedPrefix)) {
      throw new CliError(EXIT.ERROR, `${contractRel} files[${index}].source 必须位于 ${expectedPrefix}`);
    }
    let mode;
    if (entry.mode !== undefined) {
      if (typeof entry.mode !== 'string' || !/^0[0-7]{3}$/.test(entry.mode)) {
        throw new CliError(EXIT.ERROR, `${contractRel} files[${index}].mode 必须是四位八进制串，收到 ${JSON.stringify(entry.mode)}`);
      }
      mode = entry.mode;
    }
    return { source: safeSource, target: safeTarget, ...(mode ? { mode } : {}) };
  });
  return {files, verify: unit.verify};
}

function allowedRecipeSeedMap(recipes = []) {
  const map = new Map();
  for (const recipeId of recipes) {
    for (const entry of loadBundledRecipe(recipeId).files) {
      map.set(entry.source, entry.target);
    }
  }
  return map;
}

function allowedRecipeSeedModeMap(recipes = []) {
  const map = new Map();
  for (const recipeId of recipes) {
    for (const entry of loadBundledRecipe(recipeId).files) {
      if (entry.mode) map.set(entry.source, entry.mode);
    }
  }
  return map;
}

function validatePlanRecipes(raw) {
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) {
    throw new CliError(EXIT.ERROR, 'PLAN_INTEGRITY_BLOCKED: 计划的 recipes 必须是字符串数组');
  }
  const seen = new Set();
  const out = [];
  for (const [index, recipeId] of raw.entries()) {
    if (typeof recipeId !== 'string' || !ALLOWED_RECIPES.includes(recipeId)) {
      throw new CliError(EXIT.ERROR, `PLAN_ACTION_UNAUTHORIZED: plans.recipes[${index}] 包含未支持配方 ${JSON.stringify(recipeId)}`);
    }
    if (seen.has(recipeId)) {
      throw new CliError(EXIT.ERROR, `PLAN_ACTION_INVALID: plans.recipes 含重复项：${recipeId}`);
    }
    seen.add(recipeId);
    out.push(recipeId);
  }
  return out;
}

function validateSetupRecipes(raw) {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) {
    throw new CliError(EXIT.ERROR, 'answers.answers.setup.recipes 必须是数组');
  }
  const seen = new Set();
  const out = [];
  for (const [index, recipeId] of raw.entries()) {
    if (typeof recipeId !== 'string' || !ALLOWED_RECIPES.includes(recipeId)) {
      throw new CliError(EXIT.ERROR, `answers.answers.setup.recipes[${index}] 不支持：${JSON.stringify(recipeId)}`);
    }
    if (seen.has(recipeId)) {
      throw new CliError(EXIT.ERROR, `answers.answers.setup.recipes 含重复项：${recipeId}`);
    }
    seen.add(recipeId);
    out.push(recipeId);
  }
  return out;
}

function resolveBundledTemplate(source, { recipes = [] } = {}) {
  if (typeof source !== 'string') {
    throw new CliError(EXIT.ERROR, `UNAUTHORIZED_TEMPLATE_SOURCE: 非白名单包内源 ${JSON.stringify(source)}`);
  }
  let baseDir = null;
  let relParts = null;
  if (Object.hasOwn(ALLOWED_SEED_SOURCES, source) || source === BUNDLED_CHANGELOG_SCRIPT) {
    baseDir = TEMPLATE_ROOT;
    relParts = source.slice('templates/'.length).split('/');
  } else if (allowedRecipeSeedMap(recipes).has(source)) {
    baseDir = SKILL_ROOT;
    relParts = source.split('/');
  } else {
    throw new CliError(EXIT.ERROR, `UNAUTHORIZED_TEMPLATE_SOURCE: 非白名单包内源 ${JSON.stringify(source)}`);
  }
  const { abs: real, buf } = readBundledFileChecked(baseDir, relParts, source, '包内源');
  return { abs: real, buf, sha256: sha256Hex(buf) };
}

export function sampleArtifactState(repoRoot, relPath, expectedBlock = null) {
  const safeRel = shellPath(relPath);
  const segments = safeRel.split('/');
  let current = repoRoot;
  let lastStat = null;
  for (let i = 0; i < segments.length; i += 1) {
    current = path.join(current, segments[i]);
    const stat = lstatOrNull(current, safeRel);
    if (!stat) return 'missing';
    if (stat.isSymbolicLink()) return 'broken';
    if (i < segments.length - 1 && !stat.isDirectory()) return 'broken';
    lastStat = stat;
  }
  if (!lastStat || !lastStat.isFile()) return 'broken';
  const real = fs.realpathSync(current);
  if (!isInside(repoRoot, real)) return 'broken';
  const buf = fs.readFileSync(real);
  const scan = scanBlock(buf);
  if (!scan.present) return 'paused';
  if (!scan.wellFormed) return 'broken';
  const header = parseStrictMarkers(scan.startLine.text, scan.endLine.text);
  if (!header.ok) return 'broken';
  const targetBlock = expectedBlock ?? (Object.hasOwn(BLOCK_BY_ARTIFACT_PATH, safeRel) ? BLOCK_BY_ARTIFACT_PATH[safeRel] : null);
  if (targetBlock) {
    const expectedStyle = targetBlock === 'pre-commit-hook' ? 'sh' : 'md';
    if (header.block !== targetBlock || header.style !== expectedStyle) return 'broken';
  }
  if (RESERVED_TOKEN.test(scan.startLine.text) || RESERVED_TOKEN.test(scan.body.toString('utf8'))) {
    return 'broken';
  }
  return 'managed';
}

function normalizedRetention(raw) {
  if (raw === undefined || raw === null) return { status: 'none', policy: null };
  if (!isPlainObject(raw)) {
    throw new CliError(EXIT.ERROR, 'answers.answers.setup.retention 必须是对象或 null');
  }
  if (raw.pending === true || raw.mode === 'pending' || raw.asked === false) {
    return { status: 'pending', policy: null };
  }
  if (
    typeof raw.mode !== 'string' ||
    !Array.isArray(raw.dimensions) ||
    !raw.dimensions.every((d) => typeof d === 'string') ||
    !isPlainObject(raw.paths) ||
    !isPlainObject(raw.visibility)
  ) {
    throw new CliError(EXIT.ERROR, 'answers.answers.setup.retention 缺少有效的 mode、dimensions、paths 或 visibility');
  }
  const retentionRefText = fs.readFileSync(RETENTION_REF_PATH, 'utf8');
  const retentionSrc = fp16(Buffer.from(normalizeTemplateText(retentionRefText), 'utf8'));
  return {
    status: 'configured',
    policy: {
      dimensions: [...raw.dimensions].sort(compareCodePoints),
      mode: raw.mode,
      paths: { ...raw.paths },
      retentionSrc,
      visibility: { ...raw.visibility }
    }
  };
}

function validatePreset(raw) {
  if (raw === undefined || raw === null) return null;
  if (!isPlainObject(raw) || typeof raw.id !== 'string') {
    throw new CliError(EXIT.ERROR, 'answers.answers.setup.preset 必须含字符串 id');
  }
  if (!PRESET_ID_RE.test(raw.id)) {
    throw new CliError(EXIT.ERROR, `answers.answers.setup.preset.id 非法：${JSON.stringify(raw.id)}`);
  }
  if (raw.mode !== undefined && raw.mode !== 'declarative' && raw.mode !== 'resolved') {
    throw new CliError(EXIT.ERROR, `answers.answers.setup.preset.mode 必须是 declarative 或 resolved，收到 ${JSON.stringify(raw.mode)}`);
  }
  if (!isPlainObject(raw.slots)) throw new CliError(EXIT.ERROR, 'answers.answers.setup.preset 缺少 slots');
  const slotValues = SLOTS.map((slot) => raw.slots[slot]);
  const allStrings = slotValues.every((value) => typeof value === 'string');
  const allObjects = slotValues.every((value) => isPlainObject(value));
  if (!allStrings && !allObjects) {
    throw new CliError(EXIT.ERROR, 'answers.answers.setup.preset.slots 各槽必须是统一的预解析对象或声明式决策字符串');
  }
  if (raw.mode === 'declarative' && !allStrings) {
    throw new CliError(EXIT.ERROR, 'answers.answers.setup.preset.mode 为 declarative 时 slots 必须全部为决策字符串');
  }
  if (raw.mode === 'resolved' && !allObjects) {
    throw new CliError(EXIT.ERROR, 'answers.answers.setup.preset.mode 为 resolved 时 slots 必须全部为预解析对象');
  }

  if (allStrings) {
    const def = loadPresetDefinition(raw.id);
    if (raw.cli_bin !== undefined && raw.cli_bin !== false) {
      throw new CliError(EXIT.ERROR, 'UNSUPPORTED_PRESET_OPTION: setup_helper.mjs 暂不支持自动生成 cli_bin 生产包清单，请按 presets/ts-biome-vitest.md §5.3 手工装配');
    }
    if (raw.mcp_server !== undefined && raw.mcp_server !== false) {
      throw new CliError(EXIT.ERROR, 'UNSUPPORTED_PRESET_OPTION: setup_helper.mjs 暂不支持自动装配 mcp_server，请按 presets/ts-biome-vitest.md §5.4 手工装配');
    }
    if (raw.version !== undefined) {
      if (typeof raw.version !== 'string' || raw.version !== def.version) {
        throw new CliError(EXIT.ERROR, `answers.answers.setup.preset.version 必须为 ${def.version}（收到 ${JSON.stringify(raw.version)}）`);
      }
    }
    if (raw.presetSrc !== undefined && raw.presetSrc !== null) {
      if (typeof raw.presetSrc !== 'string' || raw.presetSrc.length === 0 || /[\r\n]/.test(raw.presetSrc) || raw.presetSrc !== def.presetSrc) {
        throw new CliError(EXIT.ERROR, 'answers.answers.setup.preset.presetSrc 与配方卡实际摘要不一致');
      }
    }
    const decisions = {};
    for (const slot of SLOTS) {
      const decision = raw.slots[slot];
      if (!ALLOWED_SLOT_DECISIONS.includes(decision)) {
        throw new CliError(EXIT.ERROR, `answers.answers.setup.preset.slots.${slot} 必须是 ${ALLOWED_SLOT_DECISIONS.join('、')} 之一`);
      }
      decisions[slot] = decision;
    }
    const newProject = raw.newProject ?? false;
    if (typeof newProject !== 'boolean') {
      throw new CliError(EXIT.ERROR, 'answers.answers.setup.preset.newProject 必须是布尔值');
    }
    if (def.id === 'python-uv-ruff' && newProject) {
      throw new CliError(EXIT.ERROR, 'UNSUPPORTED_PRESET_OPTION: python-uv-ruff 不支持 newProject: true 自动生成 pyproject.toml；请先用 uv init 初始化或去掉 newProject');
    }
    const installPolicy = raw.installPolicy ?? 'run';
    if (typeof installPolicy !== 'string' || !ALLOWED_INSTALL_POLICIES.includes(installPolicy)) {
      throw new CliError(EXIT.ERROR, `answers.answers.setup.preset.installPolicy 必须是 ${ALLOWED_INSTALL_POLICIES.join(' 或 ')}`);
    }
    const testBaseline = raw.testBaseline ?? 'not-run';
    if (typeof testBaseline !== 'string' || !ALLOWED_TEST_BASELINES.includes(testBaseline)) {
      throw new CliError(EXIT.ERROR, `answers.answers.setup.preset.testBaseline 必须是 ${ALLOWED_TEST_BASELINES.join(' 或 ')}`);
    }
    return {
      mode: 'declarative',
      id: def.id,
      version: def.version,
      presetSrc: def.presetSrc,
      decisions,
      newProject,
      installPolicy,
      testBaseline,
      definition: def
    };
  }

  if (typeof raw.version !== 'string') {
    throw new CliError(EXIT.ERROR, 'answers.answers.setup.preset 必须含字符串 id 与 version');
  }
  if (!PRESET_VERSION_RE.test(raw.version)) {
    throw new CliError(EXIT.ERROR, `answers.answers.setup.preset.version 必须是 SemVer：${JSON.stringify(raw.version)}`);
  }
  let presetSrc = null;
  if (raw.presetSrc !== undefined && raw.presetSrc !== null) {
    if (typeof raw.presetSrc !== 'string' || raw.presetSrc.length === 0 || /[\r\n]/.test(raw.presetSrc)) {
      throw new CliError(EXIT.ERROR, 'answers.answers.setup.preset.presetSrc 必须是非空单行字符串');
    }
    presetSrc = raw.presetSrc;
  } else {
    const cardPath = path.join(PRESET_CARDS_DIR, `${raw.id}.md`);
    const cardStat = lstatOrNull(cardPath, cardPath);
    if (cardStat && !cardStat.isSymbolicLink() && cardStat.isFile()) {
      presetSrc = fp16(Buffer.from(normalizeTemplateText(fs.readFileSync(cardPath, 'utf8')), 'utf8'));
    }
  }
  const slots = {};
  for (const slot of SLOTS) {
    const value = raw.slots[slot];
    if (!isPlainObject(value) || typeof value.state !== 'string' || typeof value.command !== 'string' || typeof value.provenance !== 'string') {
      throw new CliError(EXIT.ERROR, `answers.answers.setup.preset.slots.${slot} 必须含 state、command、provenance`);
    }
    if (!SLOT_STATUS_VALUES.includes(value.state)) {
      throw new CliError(EXIT.ERROR, `answers.answers.setup.preset.slots.${slot}.state 非法：${JSON.stringify(value.state)}`);
    }
    if (value.state === 'wired' && value.command.trim() === '') {
      throw new CliError(EXIT.ERROR, `answers.answers.setup.preset.slots.${slot} 状态为 wired 时命令不能为空`);
    }
    if (!PROVENANCE_VALUE_RE.test(value.provenance)) {
      throw new CliError(EXIT.ERROR, `answers.answers.setup.preset.slots.${slot}.provenance 语法非法：${JSON.stringify(value.provenance)}`);
    }
    const provState = value.provenance.split(':')[0];
    if (provState !== value.state) {
      throw new CliError(EXIT.ERROR, `answers.answers.setup.preset.slots.${slot}.state（${value.state}）与 provenance（${value.provenance}）不一致`);
    }
    slots[slot] = { state: value.state, command: value.command, provenance: value.provenance };
  }
  return { mode: 'resolved', id: raw.id, version: raw.version, presetSrc, slots };
}

function runRetentionRenderer(policy, repoRoot) {
  if (!policy) return '';
  const root = makeTempDir('lazypack-retention-');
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

function expectedKindForAction(action) {
  return action.action === 'directory-create-if-absent' || action.action === 'git-config-set' ? 'directory' : 'file';
}

function actionTargetSnapshot(repoRoot, actions) {
  const actionByPath = new Map();
  const chmodPaths = new Set(actions.filter((action) => action.action === 'chmod-exec').map((action) => action.path));
  for (const action of actions) {
    if (PROVISION_CMD_ACTIONS.has(action.action)) continue;
    if (!actionByPath.has(action.path)) actionByPath.set(action.path, action);
  }
  const paths = [...actionByPath.keys()].sort(compareCodePoints);
  const snapshot = {};
  for (const rel of paths) {
    const action = actionByPath.get(rel);
    if (isArtifactsRegisterAction(action)) {
      snapshot[rel] = snapshotArtifactsRegisterBaseline(repoRoot);
      continue;
    }
    const expectedKind = expectedKindForAction(action);
    const { abs, stat } = resolveSafeRepoTarget(repoRoot, rel, { expectedKind });
    if (!stat) {
      snapshot[rel] = { exists: false };
      continue;
    }
    if (stat.isFile()) {
      const buf = fs.readFileSync(abs);
      const entry = { exists: true, kind: 'file', sha256: sha256Hex(buf) };
      if (chmodPaths.has(rel)) {
        entry.mode = octal3(stat.mode & 0o777);
        entry.nlink = stat.nlink;
      }
      if (action.action === 'managed-block-write') {
        const scan = scanBlock(buf);
        let expectedOutside;
        if (scan.present && scan.wellFormed) {
          expectedOutside = outsideBytes(buf, scan);
        } else {
          const needsSeparator = buf.length > 0 && buf[buf.length - 1] !== 0x0a;
          const sep = needsSeparator ? (detectEol(buf) === 'crlf' ? Buffer.from('\r\n') : Buffer.from('\n')) : Buffer.alloc(0);
          expectedOutside = Buffer.concat([buf, sep]);
        }
        entry.expectedOutsideSha256 = sha256Hex(expectedOutside);
      }
      snapshot[rel] = entry;
    } else {
      snapshot[rel] = { exists: true, kind: stat.isDirectory() ? 'directory' : 'other' };
    }
  }
  return snapshot;
}

function detectTsSourcePaths(repoRoot, { fallbackDot = true } = {}) {
  const found = [];
  for (const candidate of ['src', 'tests', 'test', 'lib']) {
    const abs = path.join(repoRoot, candidate);
    const stat = lstatOrNull(abs, candidate);
    if (stat && !stat.isSymbolicLink() && stat.isDirectory()) {
      found.push(candidate);
    }
  }
  return found.length > 0 ? found : (fallbackDot ? ['.'] : []);
}

function hasParentPnpmWorkspace(repoRoot) {
  let current = path.dirname(repoRoot);
  while (current && current !== path.dirname(current)) {
    const candidate = path.join(current, 'pnpm-workspace.yaml');
    if (lstatOrNull(candidate, candidate)) return true;
    current = path.dirname(current);
  }
  return false;
}

function sanitizePackageName(rawName, { python = false } = {}) {
  const cleaned = String(rawName || '')
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^[._-]+|[._-]+$/g, '');
  if (!cleaned) return python ? 'lazypack_project' : 'lazypack-project';
  return python ? cleaned.replaceAll('-', '_') : cleaned;
}

function skipJsonWhitespace(text, pos) {
  let i = pos;
  while (i < text.length && (text[i] === ' ' || text[i] === '\t' || text[i] === '\n' || text[i] === '\r')) i += 1;
  return i;
}

function skipJsonString(text, pos) {
  let i = pos + 1;
  while (i < text.length) {
    const ch = text[i];
    if (ch === '\\') i += 2;
    else if (ch === '"') return i + 1;
    else i += 1;
  }
  throw new Error('Unterminated JSON string');
}

function skipJsonValue(text, pos) {
  let i = skipJsonWhitespace(text, pos);
  const ch = text[i];
  if (ch === '"') return skipJsonString(text, i);
  if (ch === '{' || ch === '[') {
    const close = ch === '{' ? '}' : ']';
    i += 1;
    while (i < text.length) {
      i = skipJsonWhitespace(text, i);
      if (text[i] === close) return i + 1;
      if (ch === '{') {
        i = skipJsonString(text, i);
        i = skipJsonWhitespace(text, i);
        i += 1; // ':'
      }
      i = skipJsonValue(text, i);
      i = skipJsonWhitespace(text, i);
      if (text[i] === ',') i += 1;
    }
    throw new Error('Unterminated JSON container');
  }
  while (i < text.length && !/[\s,}\]]/.test(text[i])) i += 1;
  return i;
}

function parseJsonObjectSpans(text, objStart) {
  let i = objStart + 1;
  i = skipJsonWhitespace(text, i);
  const members = [];
  if (text[i] !== '}') {
    while (i < text.length) {
      i = skipJsonWhitespace(text, i);
      const keyStart = i;
      const keyEnd = skipJsonString(text, i);
      const key = JSON.parse(text.slice(keyStart, keyEnd));
      i = skipJsonWhitespace(text, keyEnd);
      i += 1; // ':'
      const valueStart = skipJsonWhitespace(text, i);
      const valueEnd = skipJsonValue(text, valueStart);
      members.push({ key, keyStart, valueStart, valueEnd });
      i = skipJsonWhitespace(text, valueEnd);
      if (text[i] === ',') {
        i += 1;
        continue;
      }
      break;
    }
  }
  const objEnd = skipJsonWhitespace(text, i) + 1; // index right after '}'
  return { objStart, objEnd, members };
}

function buildJsonObjectSplice(text, span, kvPairs, memberIndent, closeIndent, eol) {
  if (kvPairs.length === 0) return null;
  const isMultiline = text.slice(span.objStart, span.objEnd).includes('\n');
  if (span.members.length === 0) {
    const body = `${eol}${kvPairs.map((kv) => `${memberIndent}${kv}`).join(`,${eol}`)}${eol}${closeIndent}`;
    return { start: span.objStart + 1, end: span.objEnd - 1, text: body };
  }
  const last = span.members[span.members.length - 1];
  const insertText = isMultiline
    ? `,${eol}${kvPairs.map((kv) => `${memberIndent}${kv}`).join(`,${eol}`)}`
    : `, ${kvPairs.join(', ')}`;
  return { start: last.valueEnd, end: last.valueEnd, text: insertText };
}

function patchJsonObjectLossless(rawText, additions, indent, eol) {
  const rootStart = skipJsonWhitespace(rawText, 0);
  const rootSpan = parseJsonObjectSpans(rawText, rootStart);
  const rootPairs = [];
  if (Object.hasOwn(additions, 'packageManager')) {
    rootPairs.push(`"packageManager": ${JSON.stringify(additions.packageManager)}`);
  }
  const splices = [];
  if (Object.hasOwn(additions, 'scripts') && Object.keys(additions.scripts).length > 0) {
    const scriptsMember = rootSpan.members.find((m) => m.key === 'scripts') ?? null;
    const scriptEntries = Object.entries(additions.scripts).map(([k, v]) => `${JSON.stringify(k)}: ${JSON.stringify(v)}`);
    if (scriptsMember) {
      const scriptsSpan = parseJsonObjectSpans(rawText, scriptsMember.valueStart);
      const splice = buildJsonObjectSplice(rawText, scriptsSpan, scriptEntries, `${indent}${indent}`, indent, eol);
      if (splice) splices.push(splice);
    } else {
      const inner = `${eol}${scriptEntries.map((kv) => `${indent}${indent}${kv}`).join(`,${eol}`)}${eol}${indent}`;
      rootPairs.push(`"scripts": {${inner}}`);
    }
  }
  const rootSplice = buildJsonObjectSplice(rawText, rootSpan, rootPairs, indent, '', eol);
  if (rootSplice) splices.push(rootSplice);
  splices.sort((a, b) => (b.start - a.start) || (b.end - a.end));
  let out = rawText;
  for (const sp of splices) {
    out = `${out.slice(0, sp.start)}${sp.text}${out.slice(sp.end)}`;
  }
  return out;
}

function applyPackageJsonPatch(rawBuf, additions) {
  const hasBom = rawBuf.length >= 3 && rawBuf[0] === 0xef && rawBuf[1] === 0xbb && rawBuf[2] === 0xbf;
  const bodyBuf = hasBom ? rawBuf.subarray(3) : rawBuf;
  const eol = detectEol(bodyBuf) === 'crlf' ? '\r\n' : '\n';
  const rawText = bodyBuf.toString('utf8');
  const indentMatch = /^[ \t]+(?=")/m.exec(rawText);
  const indent = indentMatch ? indentMatch[0] : '  ';
  let parsed;
  try {
    parsed = JSON.parse(rawText);
  } catch (err) {
    throw new CliError(EXIT.ERROR, `package.json 不是合法 JSON：${err.message}`);
  }
  if (!isPlainObject(parsed)) {
    throw new CliError(EXIT.ERROR, 'package.json 顶层必须是 JSON 对象');
  }
  const patched = { ...parsed };
  if (Object.hasOwn(additions, 'packageManager')) {
    if (Object.hasOwn(patched, 'packageManager') && patched.packageManager !== additions.packageManager) {
      throw new CliError(EXIT.ERROR, 'MANIFEST_CONFLICT: package.json 已存在 packageManager，拒绝覆盖');
    }
    patched.packageManager = additions.packageManager;
  }
  if (Object.hasOwn(additions, 'scripts')) {
    if (patched.scripts !== undefined && !isPlainObject(patched.scripts)) {
      throw new CliError(EXIT.ERROR, 'MANIFEST_CONFLICT: package.json 的 scripts 不是对象');
    }
    const nextScripts = { ...(patched.scripts ?? {}) };
    for (const [key, val] of Object.entries(additions.scripts)) {
      if (Object.hasOwn(nextScripts, key)) {
        throw new CliError(EXIT.ERROR, `MANIFEST_CONFLICT: package.json 已存在 scripts.${key}，拒绝覆盖`);
      }
      nextScripts[key] = val;
    }
    patched.scripts = nextScripts;
  }
  const serialized = patchJsonObjectLossless(rawText, additions, indent, eol);
  let verified;
  try {
    verified = JSON.parse(serialized);
  } catch (err) {
    throw new CliError(EXIT.ERROR, `MANIFEST_PATCH_INVALID: 无损修补 package.json 后 JSON 解析失败：${err.message}`);
  }
  if (canonicalJson(verified) !== canonicalJson(patched)) {
    throw new CliError(EXIT.ERROR, 'MANIFEST_PATCH_INVALID: 无损修补 package.json 结果与预期对象不一致');
  }
  const outBuf = Buffer.from(serialized, 'utf8');
  return {
    manifest: verified,
    buffer: hasBom ? Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), outBuf]) : outBuf
  };
}

function stripYamlCommentOutsideQuotes(text) {
  let inSingle = false;
  let inDouble = false;
  let escaped = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (escaped) {
      escaped = false;
      continue;
    }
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
    else if (ch === '#') return text.slice(0, i);
  }
  return text;
}

function hasYamlFlowOrAnchorOutsideQuotes(text) {
  let inSingle = false;
  let inDouble = false;
  let escaped = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (escaped) {
      escaped = false;
      continue;
    }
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
    else if (ch === '#' && (i === 0 || /\s/.test(text[i - 1]))) return false;
    else if (ch === '{' || ch === '}' || ch === '[' || ch === ']' || ch === '&' || ch === '*' || ch === '!') return true;
  }
  return false;
}

function parseYamlTopLevelKeyValue(trimmed) {
  let key;
  let rest;
  if (trimmed.startsWith('"')) {
    const m = /^"((?:[^"\\]|\\.)+)"\s*:(.*)$/.exec(trimmed);
    if (!m) return null;
    try { key = JSON.parse(`"${m[1]}"`); } catch { return null; }
    rest = m[2];
  } else if (trimmed.startsWith('\'')) {
    const m = /^'((?:[^']|'')+)'\s*:(.*)$/.exec(trimmed);
    if (!m) return null;
    key = m[1].replace(/''/g, '\'');
    rest = m[2];
  } else {
    const m = /^([A-Za-z0-9_.-]+)\s*:(.*)$/.exec(trimmed);
    if (!m) return null;
    key = m[1];
    rest = m[2];
  }
  return { key, rest };
}

function unquoteYamlScalar(rawVal) {
  const s = rawVal.trim();
  if (s.startsWith('"') && s.endsWith('"') && s.length >= 2) {
    try { return JSON.parse(s); } catch { return s; }
  }
  if (s.startsWith('\'') && s.endsWith('\'') && s.length >= 2) {
    return s.slice(1, -1).replace(/''/g, '\'');
  }
  return s;
}

function inspectPnpmWorkspaceYaml(wsText) {
  const lines = normalizeTemplateText(wsText).split('\n');
  let sawPackages = false;
  let verifyCount = 0;
  let verifyValue = null;
  let inBlockScalar = false;
  let blockBaseIndent = 0;

  for (const rawLine of lines) {
    const trimmedStart = rawLine.replace(/^[ \t]+/, '');
    if (trimmedStart === '' || trimmedStart.startsWith('#')) continue;
    const indent = rawLine.length - trimmedStart.length;
    if (inBlockScalar && indent > blockBaseIndent) continue;
    inBlockScalar = false;

    const clean = stripYamlCommentOutsideQuotes(trimmedStart).trim();
    if (clean === '') continue;
    if (clean === '---' || clean === '...' || /^---(?:\s|$)/.test(clean) || /^\.\.\.(?:\s|$)/.test(clean)) {
      return { status: 'paused', state: 'paused' };
    }
    if (indent === 0 && /^-(?:\s|$)/.test(clean)) {
      return { status: 'paused', state: 'paused' };
    }
    if (hasYamlFlowOrAnchorOutsideQuotes(clean)) {
      return { status: 'paused', state: 'paused' };
    }
    if (indent === 0) {
      const kv = parseYamlTopLevelKeyValue(clean);
      if (!kv) return { status: 'paused', state: 'paused' };
      const valClean = stripYamlCommentOutsideQuotes(kv.rest).trim();
      if (valClean.startsWith('|') || valClean.startsWith('>')) {
        inBlockScalar = true;
        blockBaseIndent = indent;
      }
      if (kv.key === 'packages') {
        sawPackages = true;
      } else if (kv.key === 'verifyDepsBeforeRun') {
        verifyCount += 1;
        verifyValue = valClean === '' ? '' : unquoteYamlScalar(valClean);
      }
    }
  }
  if (sawPackages) return { status: 'paused', state: 'paused' };
  if (verifyCount > 1) return { status: 'paused', state: 'conflict' };
  if (verifyCount === 1) {
    return verifyValue === 'error' ? { status: 'noop' } : { status: 'paused', state: 'conflict' };
  }
  return { status: 'patch' };
}

function applyPnpmWorkspacePatch(rawBuf, additions) {
  if (!Object.hasOwn(additions, 'verifyDepsBeforeRun')) return { buffer: rawBuf };
  const hasBom = rawBuf.length >= 3 && rawBuf[0] === 0xef && rawBuf[1] === 0xbb && rawBuf[2] === 0xbf;
  const bodyBuf = hasBom ? rawBuf.subarray(3) : rawBuf;
  const eol = detectEol(bodyBuf) === 'crlf' ? '\r\n' : '\n';
  const text = bodyBuf.toString('utf8');
  const sep = text.length > 0 && !text.endsWith('\n') ? eol : '';
  const patched = `${text}${sep}verifyDepsBeforeRun: ${additions.verifyDepsBeforeRun}${eol}`;
  const outBuf = Buffer.from(patched, 'utf8');
  return { buffer: hasBom ? Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), outBuf]) : outBuf };
}

function desiredTsScripts({ adoptedSlots, srcPathsArg, newProject }) {
  const scripts = {};
  if (adoptedSlots.includes('format')) {
    scripts.format = `biome format ${srcPathsArg}`;
    scripts['format:fix'] = `biome format --write ${srcPathsArg}`;
  }
  if (adoptedSlots.includes('lint')) {
    scripts.lint = `biome lint ${srcPathsArg}`;
    scripts['lint:fix'] = `biome lint --write ${srcPathsArg}`;
  }
  if (adoptedSlots.includes('type')) {
    scripts.type = 'tsc --noEmit';
  }
  if (adoptedSlots.includes('test')) {
    scripts.test = 'vitest run';
  }
  if (newProject) {
    scripts.build = 'tsc -p tsconfig.build.json';
  }
  return scripts;
}

function buildManifestActionsAndPostFacts({ repoRoot, preset, adoptedSlots, paused }) {
  const def = preset.definition;
  const actions = [];
  let postManifestFactsFp = null;

  if (preset.id === 'python-uv-ruff') {
    for (const altLock of ['poetry.lock', 'pdm.lock', 'Pipfile']) {
      if (lstatOrNull(path.join(repoRoot, altLock), altLock)) {
        throw new CliError(EXIT.ERROR, `MANIFEST_MANAGER_CONFLICT: 检测到非 uv 管理器文件 ${altLock}，保留既有工具链且绝不自动迁移至 uv`);
      }
    }
    const { abs, stat } = resolveSafeRepoTarget(repoRoot, 'pyproject.toml', { expectedKind: 'file' });
    if (!stat) {
      paused.push({ path: 'pyproject.toml', block: 'python-uv-ruff', state: 'uninitialized-python-project' });
      return { actions: [], postManifestFactsFp: null, presetExited: true };
    }
    const pyText = fs.readFileSync(abs, 'utf8');
    const cleanLines = normalizeTemplateText(pyText).split('\n').map(stripTomlInlineComment);
    if (cleanLines.some((line) => /^\s*\[tool\.(?:poetry|pdm)(?:\.|\])/.test(line))) {
      throw new CliError(EXIT.ERROR, 'MANIFEST_MANAGER_CONFLICT: 检测到 pyproject.toml 含 [tool.poetry] 或 [tool.pdm] 配置，保留既有工具链且绝不自动迁移至 uv');
    }
    actions.push({
      action: 'manifest-init',
      path: 'pyproject.toml',
      format: 'toml',
      effect: 'preserve',
      expectedProjectHeaderFp: sha256Hex(Buffer.from(canonicalPyprojectHeader(pyText), 'utf8'))
    });
    return { actions, postManifestFactsFp, presetExited: false };
  }

  // ts-biome-vitest
  for (const altLock of ['yarn.lock', 'package-lock.json', 'bun.lock', 'bun.lockb']) {
    if (lstatOrNull(path.join(repoRoot, altLock), altLock)) {
      throw new CliError(EXIT.ERROR, `MANIFEST_MANAGER_CONFLICT: 检测到非 pnpm 锁文件 ${altLock}，保留既有工具链且绝不自动迁移至 pnpm`);
    }
  }

  // 先检查单包自安装 workspace 安全约束，若处于 parent-workspace / paused / conflict，则在写任何 manifest 或装包前干净退出 TS 配方。
  let wsPaused = null;
  let wsAction = null;
  if (hasParentPnpmWorkspace(repoRoot)) {
    wsPaused = { path: 'pnpm-workspace.yaml', block: 'pnpm-workspace', state: 'parent-workspace' };
  } else {
    const wsTarget = resolveSafeRepoTarget(repoRoot, 'pnpm-workspace.yaml', { expectedKind: 'file' });
    if (!wsTarget.stat) {
      const content = 'verifyDepsBeforeRun: error\n';
      wsAction = {
        action: 'manifest-init',
        path: 'pnpm-workspace.yaml',
        format: 'yaml',
        content,
        contentSha256: sha256Hex(Buffer.from(content, 'utf8')),
        effect: 'create'
      };
    } else {
      const wsRaw = fs.readFileSync(wsTarget.abs);
      const inspected = inspectPnpmWorkspaceYaml(wsRaw.toString('utf8'));
      if (inspected.status === 'paused') {
        wsPaused = { path: 'pnpm-workspace.yaml', block: 'pnpm-workspace', state: inspected.state };
      } else if (inspected.status === 'noop') {
        wsAction = {
          action: 'manifest-patch',
          path: 'pnpm-workspace.yaml',
          format: 'yaml',
          additions: {},
          effect: 'noop'
        };
      } else {
        const additions = { verifyDepsBeforeRun: 'error' };
        const patched = applyPnpmWorkspacePatch(wsRaw, additions);
        wsAction = {
          action: 'manifest-patch',
          path: 'pnpm-workspace.yaml',
          format: 'yaml',
          additions,
          expectedSha256: sha256Hex(patched.buffer),
          effect: 'patch'
        };
      }
    }
  }
  if (wsPaused) {
    paused.push(wsPaused);
    if (adoptedSlots.length > 0 || preset.newProject) {
      paused.push({ path: 'package.json', block: 'dep-install', state: 'workspace-paused' });
    }
    return { actions: [], postManifestFactsFp: null, presetExited: true };
  }

  const foundDirs = detectTsSourcePaths(repoRoot, { fallbackDot: false });
  let srcPaths;
  if (preset.newProject && foundDirs.length === 0) {
    resolveSafeRepoTarget(repoRoot, 'src', { expectedKind: 'directory' });
    actions.push({
      action: 'directory-create-if-absent',
      path: 'src',
      effect: 'create'
    });
    srcPaths = ['src'];
  } else {
    srcPaths = foundDirs.length > 0 ? foundDirs : ['.'];
  }
  const srcPathsArg = srcPaths.join(' ');
  const desiredScripts = desiredTsScripts({ adoptedSlots, srcPathsArg, newProject: preset.newProject });

  const pkgTarget = resolveSafeRepoTarget(repoRoot, 'package.json', { expectedKind: 'file' });
  if (!pkgTarget.stat) {
    if (!preset.newProject) {
      throw new CliError(EXIT.ERROR, '缺少 package.json；若要初始化 TypeScript 新仓请显式设置 newProject: true');
    }
    const pkgObj = {
      name: sanitizePackageName(path.basename(repoRoot)),
      version: '0.1.0',
      private: true,
      type: 'module',
      packageManager: def.packageManagerSpec,
      scripts: desiredScripts
    };
    const content = `${JSON.stringify(pkgObj, null, 2)}\n`;
    actions.push({
      action: 'manifest-init',
      path: 'package.json',
      format: 'json',
      content,
      contentSha256: sha256Hex(Buffer.from(content, 'utf8')),
      expectedNonDepFp: digest(stripDevDependencies(pkgObj)),
      effect: 'create'
    });
    postManifestFactsFp = digest(scanManifestObject(repoRoot, pkgObj));
  } else {
    const rawBuf = fs.readFileSync(pkgTarget.abs);
    const existing = readJsonFile(pkgTarget.abs, 'package.json');
    if (!isPlainObject(existing)) {
      throw new CliError(EXIT.ERROR, 'package.json 顶层必须是对象');
    }
    if (typeof existing.packageManager === 'string' && existing.packageManager.trim() !== '') {
      const pmName = existing.packageManager.split('@')[0];
      if (pmName !== 'pnpm') {
        throw new CliError(EXIT.ERROR, `MANIFEST_MANAGER_CONFLICT: package.json 已声明非 pnpm 包管理器「${existing.packageManager}」，绝不自动迁移至 pnpm`);
      }
    }
    if (existing.scripts !== undefined && !isPlainObject(existing.scripts)) {
      throw new CliError(EXIT.ERROR, 'MANIFEST_CONFLICT: package.json 的 scripts 不是对象，暂停人工裁决');
    }
    const existingScripts = existing.scripts ?? {};
    const hasPnpmLock = Boolean(lstatOrNull(path.join(repoRoot, 'pnpm-lock.yaml'), 'pnpm-lock.yaml'));
    if ((typeof existing.packageManager !== 'string' || existing.packageManager.trim() === '') && !hasPnpmLock && Object.keys(existingScripts).length > 0) {
      throw new CliError(EXIT.ERROR, 'MANIFEST_MANAGER_CONFLICT: package.json 已存在 scripts 但既无 packageManager 也无 pnpm-lock.yaml，拒绝隐式切换为 pnpm；请先显式声明 packageManager');
    }
    for (const [key, val] of Object.entries(desiredScripts)) {
      if (Object.hasOwn(existingScripts, key) && existingScripts[key] !== val) {
        throw new CliError(
          EXIT.ERROR,
          `MANIFEST_CONFLICT: package.json 已有 scripts.${key}=${JSON.stringify(existingScripts[key])}，与配方预期 ${JSON.stringify(val)} 冲突，暂停人工裁决`
        );
      }
    }
    const additions = {};
    if (typeof existing.packageManager !== 'string' || existing.packageManager.trim() === '') {
      additions.packageManager = def.packageManagerSpec;
    }
    const scriptAdditions = {};
    for (const [key, val] of Object.entries(desiredScripts)) {
      if (!Object.hasOwn(existingScripts, key)) {
        scriptAdditions[key] = val;
      }
    }
    if (Object.keys(scriptAdditions).length > 0) {
      additions.scripts = scriptAdditions;
    }
    if (Object.keys(additions).length === 0) {
      actions.push({
        action: 'manifest-patch',
        path: 'package.json',
        format: 'json',
        additions: {},
        expectedNonDepFp: digest(stripDevDependencies(existing)),
        effect: 'noop'
      });
    } else {
      const patched = applyPackageJsonPatch(rawBuf, additions);
      actions.push({
        action: 'manifest-patch',
        path: 'package.json',
        format: 'json',
        additions,
        expectedSha256: sha256Hex(patched.buffer),
        expectedNonDepFp: digest(stripDevDependencies(patched.manifest)),
        effect: 'patch'
      });
      postManifestFactsFp = digest(scanManifestObject(repoRoot, patched.manifest));
    }
  }

  if (wsAction) actions.push(wsAction);

  // 双 tsconfig（从配方卡唯一正文模板派生）
  if (preset.newProject || adoptedSlots.includes('type')) {
    const tscTarget = resolveSafeRepoTarget(repoRoot, 'tsconfig.json', { expectedKind: 'file' });
    if (!tscTarget.stat) {
      const hasRealDirs = srcPaths.length > 1 || srcPaths[0] !== '.';
      const include = hasRealDirs ? srcPaths.map((dir) => `${dir}/**/*`) : (preset.newProject ? ['src/**/*'] : ['**/*.ts']);
      const tsconfig = {
        ...structuredClone(def.tsconfigTemplate),
        include
      };
      const content = `${JSON.stringify(tsconfig, null, 2)}\n`;
      actions.push({
        action: 'manifest-init',
        path: 'tsconfig.json',
        format: 'json',
        content,
        contentSha256: sha256Hex(Buffer.from(content, 'utf8')),
        effect: 'create'
      });
    } else {
      actions.push({
        action: 'manifest-init',
        path: 'tsconfig.json',
        format: 'json',
        effect: 'preserve'
      });
    }
  }
  if (preset.newProject) {
    const buildTarget = resolveSafeRepoTarget(repoRoot, 'tsconfig.build.json', { expectedKind: 'file' });
    if (!buildTarget.stat) {
      const buildTsconfig = structuredClone(def.tsconfigBuildTemplate);
      const content = `${JSON.stringify(buildTsconfig, null, 2)}\n`;
      actions.push({
        action: 'manifest-init',
        path: 'tsconfig.build.json',
        format: 'json',
        content,
        contentSha256: sha256Hex(Buffer.from(content, 'utf8')),
        effect: 'create'
      });
    } else {
      actions.push({
        action: 'manifest-init',
        path: 'tsconfig.build.json',
        format: 'json',
        effect: 'preserve'
      });
    }
  }

  return { actions, postManifestFactsFp, presetExited: false };
}

function buildCommandsFromSlots(resolvedSlots) {
  return Object.fromEntries(SLOTS.map((slot) => [
    slot,
    resolvedSlots[slot].state === 'wired' ? resolvedSlots[slot].command : resolvedSlots[slot].state
  ]));
}

function materializeManagedAction(action, conditional, resolvedSlots) {
  if (!conditional || action.action !== 'managed-block-write') return action;
  const meta = conditional.managedInputs?.[action.block];
  if (!meta) return action;
  const commands = buildCommandsFromSlots(resolvedSlots);
  const inputPayload = {
    gen: meta.gen,
    platform: 'generic',
    src: meta.src,
    commands,
    ...(meta.retention ? { retention: meta.retention } : {}),
    ...(meta.artifacts ? { artifacts: meta.artifacts } : {})
  };
  const nextReplacements = { ...action.replacements };
  if (action.block === 'pre-commit-hook') {
    if (conditional.preset) {
      nextReplacements.__PRESET_PROVENANCE_LINE__ = `lazypack:preset id=${conditional.preset.id} version=${conditional.preset.version} ${PROVENANCE_SLOTS.map((slot) => `${slot}=${resolvedSlots[slot].provenance}`).join(' ')}`;
      inputPayload.preset = { id: conditional.preset.id, version: conditional.preset.version };
      inputPayload.presetSrc = conditional.preset.presetSrc;
      inputPayload.provenance = Object.fromEntries(SLOTS.map((slot) => [slot, resolvedSlots[slot].provenance]));
    }
    for (const slot of SLOTS) {
      nextReplacements[`__${slot.toUpperCase()}_STATUS__`] = resolvedSlots[slot].state;
      nextReplacements[`__${slot.toUpperCase()}_CMD__`] = shellSingleQuoted(resolvedSlots[slot].command);
    }
  }
  nextReplacements.__GEN__ = meta.gen;
  nextReplacements.__INPUT__ = fp16(Buffer.from(canonicalJson(inputPayload), 'utf8'));
  return { ...action, replacements: nextReplacements };
}

function makeManagedAction({ path: targetPath, templateText, src, gen, block, input = {}, replacements = {} }) {
  const safePath = shellPath(targetPath);
  const mergedInput = { gen, platform: 'generic', src, ...input };
  const finalReplacements = {
    __GEN__: gen,
    __INPUT__: fp16(Buffer.from(canonicalJson(mergedInput), 'utf8')),
    ...replacements
  };
  return {
    action: 'managed-block-write',
    path: safePath,
    block,
    template: templateText,
    replacements: finalReplacements
  };
}

function expandActionTemplate(action) {
  let text = action.template;
  for (const [token, value] of Object.entries(action.replacements ?? {})) text = text.split(token).join(value);
  return text;
}

function managedActionApplied(repoRoot, action, baselineEntry = null, { ignoreOutside = false } = {}) {
  const { abs, stat } = resolveSafeRepoTarget(repoRoot, action.path, { expectedKind: 'file' });
  if (!stat || !stat.isFile()) return false;
  const buf = fs.readFileSync(abs);
  const current = scanBlock(buf);
  if (!current.present || !current.wellFormed) return false;
  const header = parseStrictMarkers(current.startLine.text, current.endLine.text);
  if (!header.ok || header.block !== action.block) return false;
  if (RESERVED_TOKEN.test(current.startLine.text) || RESERVED_TOKEN.test(current.body.toString('utf8'))) return false;
  if (header.fp !== fp16(lfNormalize(current.body))) return false;
  const expectedBuf = lfNormalize(Buffer.from(expandActionTemplate(action).replace(/^\uFEFF/, ''), 'utf8'));
  const expected = scanBlock(expectedBuf);
  if (!expected.present || !expected.wellFormed) return false;
  const expectedHeaderMatch = /lazypack:start block=\S+ src=(\S+) /.exec(expected.startLine.text);
  if (expectedHeaderMatch && header.src !== expectedHeaderMatch[1]) return false;
  if (
    header.gen !== action.replacements.__GEN__ ||
    header.input !== action.replacements.__INPUT__ ||
    !lfNormalize(current.body).equals(lfNormalize(expected.body))
  ) {
    return false;
  }
  if (!ignoreOutside) {
    const curOutside = outsideBytes(buf, current);
    if (!baselineEntry?.exists) {
      const expOutside = outsideBytes(expectedBuf, expected);
      if (!curOutside.equals(expOutside)) return false;
    } else {
      if (typeof baselineEntry.expectedOutsideSha256 !== 'string') return false;
      if (sha256Hex(curOutside) !== baselineEntry.expectedOutsideSha256) return false;
    }
  }
  return true;
}

function computeManagedEffect(repoRoot, currentState, action) {
  if (currentState === 'missing') return 'create';
  if (currentState === 'paused') return 'append';
  if (currentState === 'managed' && managedActionApplied(repoRoot, action, null, { ignoreOutside: true })) {
    return 'noop';
  }
  return 'replace';
}

function validateConditionalPlan(conditional, actions) {
  if (!isPlainObject(conditional) || !isPlainObject(conditional.preset) || !isPlainObject(conditional.baseSlots) || !isPlainObject(conditional.managedInputs)) {
    throw new CliError(EXIT.ERROR, 'PLAN_ACTION_INVALID: 条件计划缺少 preset、baseSlots 或 managedInputs');
  }
  const def = loadPresetDefinition(conditional.preset.id);
  if (conditional.preset.version !== def.version || conditional.preset.presetSrc !== def.presetSrc) {
    throw new CliError(EXIT.ERROR, 'PLAN_ACTION_INVALID: conditional.preset 与配方定义不一致');
  }
  const callableDecided = new Set(
    actions.filter((action) => action.action === 'callable-check').flatMap((action) => action.decides)
  );
  for (const slot of SLOTS) {
    const entry = conditional.baseSlots[slot];
    if (!isPlainObject(entry)) {
      throw new CliError(EXIT.ERROR, `PLAN_ACTION_INVALID: conditional.baseSlots.${slot} 缺失`);
    }
    if (entry.kind === 'fixed') {
      if (callableDecided.has(slot)) {
        throw new CliError(EXIT.ERROR, `PLAN_ACTION_INVALID: 槽 ${slot} 为 fixed 但同时存在 callable-check`);
      }
      if (!isPlainObject(entry.value) || !SLOT_STATUS_VALUES.includes(entry.value.state) || typeof entry.value.command !== 'string' || !PROVENANCE_VALUE_RE.test(entry.value.provenance)) {
        throw new CliError(EXIT.ERROR, `PLAN_ACTION_INVALID: conditional.baseSlots.${slot}.value 非法`);
      }
    } else if (entry.kind === 'conditional') {
      if (!callableDecided.has(slot)) {
        throw new CliError(EXIT.ERROR, `PLAN_ACTION_INVALID: 条件槽 ${slot} 缺少对应 callable-check`);
      }
      if (
        !isPlainObject(entry.onWired) ||
        entry.onWired.state !== 'wired' ||
        entry.onWired.command !== def.hookCommand(slot) ||
        entry.onWired.provenance !== 'wired:preset:recommended' ||
        !isPlainObject(entry.onInstallFailed) ||
        entry.onInstallFailed.state !== 'install-failed' ||
        entry.onInstallFailed.command !== '' ||
        entry.onInstallFailed.provenance !== 'install-failed:preset:install-error'
      ) {
        throw new CliError(EXIT.ERROR, `PLAN_ACTION_INVALID: 条件槽 ${slot} 的成功/失败分支与配方定义不一致`);
      }
    } else {
      throw new CliError(EXIT.ERROR, `PLAN_ACTION_INVALID: conditional.baseSlots.${slot}.kind 非法`);
    }
  }
}

function validateManifestInitAction(action, safePath) {
  if (!Object.hasOwn(ALLOWED_MANIFEST_INIT_PATHS, safePath)) {
    throw new CliError(EXIT.ERROR, `PLAN_ACTION_UNAUTHORIZED: manifest-init 不允许写入 ${safePath}`);
  }
  if (action.format !== ALLOWED_MANIFEST_INIT_PATHS[safePath]) {
    throw new CliError(EXIT.ERROR, `PLAN_ACTION_INVALID: ${safePath} 的 format 必须是 ${ALLOWED_MANIFEST_INIT_PATHS[safePath]}`);
  }
  if (!['create', 'preserve'].includes(action.effect)) {
    throw new CliError(EXIT.ERROR, `PLAN_ACTION_INVALID: ${safePath} 的 manifest-init effect 必须是 create 或 preserve`);
  }
  if (safePath === 'pyproject.toml' && action.effect === 'preserve') {
    if (typeof action.expectedProjectHeaderFp !== 'string' || !/^[0-9a-f]{64}$/.test(action.expectedProjectHeaderFp)) {
      throw new CliError(EXIT.ERROR, 'PLAN_ACTION_INVALID: pyproject.toml 的 manifest-init preserve 缺少合法 expectedProjectHeaderFp');
    }
  }
  if (action.effect === 'create') {
    if (safePath === 'pyproject.toml') {
      throw new CliError(EXIT.ERROR, 'PLAN_ACTION_UNAUTHORIZED: pyproject.toml 不允许由 manifest-init 新建');
    }
    if (typeof action.content !== 'string' || action.content.length === 0 || typeof action.contentSha256 !== 'string' || !/^[0-9a-f]{64}$/.test(action.contentSha256)) {
      throw new CliError(EXIT.ERROR, `PLAN_ACTION_INVALID: ${safePath} 缺少合法 content 或 contentSha256`);
    }
    if (sha256Hex(Buffer.from(action.content, 'utf8')) !== action.contentSha256) {
      throw new CliError(EXIT.ERROR, `PLAN_ACTION_INVALID: ${safePath} 的 content 与 contentSha256 不一致`);
    }
    if (safePath === 'package.json') {
      let pkg;
      try { pkg = JSON.parse(action.content); } catch {
        throw new CliError(EXIT.ERROR, 'PLAN_ACTION_INVALID: 新建 package.json 内容不是合法 JSON');
      }
      const tsDef = loadPresetDefinition('ts-biome-vitest');
      if (!isPlainObject(pkg) || pkg.type !== 'module' || pkg.packageManager !== tsDef.packageManagerSpec || !isPlainObject(pkg.scripts)) {
        throw new CliError(EXIT.ERROR, 'PLAN_ACTION_UNAUTHORIZED: 新建 package.json 不符合最小清单白名单');
      }
      for (const [k, v] of Object.entries(pkg.scripts)) {
        if (!isAllowedPresetScriptBody(k, v)) {
          throw new CliError(EXIT.ERROR, `PLAN_ACTION_UNAUTHORIZED: 新建 package.json 含未授权脚本 ${k}`);
        }
      }
      if (typeof action.expectedNonDepFp !== 'string' || !/^[0-9a-f]{64}$/.test(action.expectedNonDepFp)) {
        throw new CliError(EXIT.ERROR, 'PLAN_ACTION_INVALID: 新建 package.json 缺少合法 expectedNonDepFp');
      }
      if (digest(stripDevDependencies(pkg)) !== action.expectedNonDepFp) {
        throw new CliError(EXIT.ERROR, 'PLAN_ACTION_INVALID: 新建 package.json 的 expectedNonDepFp 与内容不一致');
      }
    } else if (safePath === 'pnpm-workspace.yaml') {
      if (action.content !== 'verifyDepsBeforeRun: error\n') {
        throw new CliError(EXIT.ERROR, 'PLAN_ACTION_UNAUTHORIZED: 新建 pnpm-workspace.yaml 只允许 verifyDepsBeforeRun: error');
      }
    } else if (safePath === 'tsconfig.json') {
      let cfg;
      try { cfg = JSON.parse(action.content); } catch {
        throw new CliError(EXIT.ERROR, 'PLAN_ACTION_INVALID: 新建 tsconfig.json 不是合法 JSON');
      }
      if (!isPlainObject(cfg) || !isPlainObject(cfg.compilerOptions) || !Array.isArray(cfg.include)) {
        throw new CliError(EXIT.ERROR, 'PLAN_ACTION_INVALID: 新建 tsconfig.json 缺少 compilerOptions 或 include');
      }
    } else if (safePath === 'tsconfig.build.json') {
      let cfg;
      try { cfg = JSON.parse(action.content); } catch {
        throw new CliError(EXIT.ERROR, 'PLAN_ACTION_INVALID: 新建 tsconfig.build.json 不是合法 JSON');
      }
      if (!isPlainObject(cfg) || cfg.extends !== './tsconfig.json') {
        throw new CliError(EXIT.ERROR, 'PLAN_ACTION_INVALID: 新建 tsconfig.build.json 必须继承 ./tsconfig.json');
      }
    } else if (safePath === 'pyproject.toml') {
      if (!action.content.includes('[project]')) {
        throw new CliError(EXIT.ERROR, 'PLAN_ACTION_INVALID: 新建 pyproject.toml 缺少 [project]');
      }
    }
  }
}

function validateManifestPatchAction(action, safePath) {
  if (!Object.hasOwn(ALLOWED_MANIFEST_PATCH_PATHS, safePath)) {
    throw new CliError(EXIT.ERROR, `PLAN_ACTION_UNAUTHORIZED: manifest-patch 不允许修改 ${safePath}`);
  }
  if (action.format !== ALLOWED_MANIFEST_PATCH_PATHS[safePath]) {
    throw new CliError(EXIT.ERROR, `PLAN_ACTION_INVALID: ${safePath} 的 format 必须是 ${ALLOWED_MANIFEST_PATCH_PATHS[safePath]}`);
  }
  if (!['patch', 'noop'].includes(action.effect)) {
    throw new CliError(EXIT.ERROR, `PLAN_ACTION_INVALID: ${safePath} 的 manifest-patch effect 必须是 patch 或 noop`);
  }
  if (!isPlainObject(action.additions)) {
    throw new CliError(EXIT.ERROR, `PLAN_ACTION_INVALID: ${safePath} 缺少 additions 对象`);
  }
  if (safePath === 'package.json') {
    const tsDef = loadPresetDefinition('ts-biome-vitest');
    for (const key of Object.keys(action.additions)) {
      if (key !== 'packageManager' && key !== 'scripts') {
        throw new CliError(EXIT.ERROR, `PLAN_ACTION_UNAUTHORIZED: package.json 补缺只允许 packageManager 与 scripts，收到 ${key}`);
      }
    }
    if (Object.hasOwn(action.additions, 'packageManager')) {
      if (action.additions.packageManager !== tsDef.packageManagerSpec) {
        throw new CliError(EXIT.ERROR, `PLAN_ACTION_UNAUTHORIZED: packageManager 只允许补齐 ${tsDef.packageManagerSpec}`);
      }
    }
    if (Object.hasOwn(action.additions, 'scripts')) {
      if (!isPlainObject(action.additions.scripts)) {
        throw new CliError(EXIT.ERROR, 'PLAN_ACTION_INVALID: additions.scripts 必须是对象');
      }
      for (const [key, val] of Object.entries(action.additions.scripts)) {
        if (!isAllowedPresetScriptBody(key, val)) {
          throw new CliError(EXIT.ERROR, `PLAN_ACTION_UNAUTHORIZED: package.json 补缺含未授权脚本 ${key}`);
        }
      }
    }
    if (typeof action.expectedNonDepFp !== 'string' || !/^[0-9a-f]{64}$/.test(action.expectedNonDepFp)) {
      throw new CliError(EXIT.ERROR, 'PLAN_ACTION_INVALID: package.json 的 manifest-patch 缺少合法 expectedNonDepFp');
    }
  } else if (safePath === 'pnpm-workspace.yaml') {
    for (const [key, val] of Object.entries(action.additions)) {
      if (key !== 'verifyDepsBeforeRun' || val !== 'error') {
        throw new CliError(EXIT.ERROR, `PLAN_ACTION_UNAUTHORIZED: pnpm-workspace.yaml 补缺只允许 verifyDepsBeforeRun: error，收到 ${key}`);
      }
    }
  }
  if (action.effect === 'patch') {
    if (Object.keys(action.additions).length === 0 || typeof action.expectedSha256 !== 'string' || !/^[0-9a-f]{64}$/.test(action.expectedSha256)) {
      throw new CliError(EXIT.ERROR, `PLAN_ACTION_INVALID: ${safePath} 的 manifest-patch 缺少 additions 或 expectedSha256`);
    }
  }
}

function validatePlanActions(actions, { recipes = [], conditional = null } = {}) {
  if (!Array.isArray(actions)) throw new CliError(EXIT.ERROR, 'PLAN_INTEGRITY_BLOCKED: 计划缺少 actions 数组');
  const recipeSeeds = allowedRecipeSeedMap(recipes);
  const recipeSeedModes = allowedRecipeSeedModeMap(recipes);
  const seenSeedSources = new Set();
  const seenPaths = new Set();
  const dirPaths = [];
  const filePaths = [];
  // 生效动作只跟在同一计划的原生 Hook 写入之后：先有 Hook 文件，再配路由、补执行位。
  const hookWritten = new Set();
  const chmodded = new Set();
  let phase = 0; // 0: manifest | 1: dep-install | 2: callable | 3: baseline | 4: managed/seeds/artifacts-register | 5: activation
  let seenDepInstall = false;
  let residentSeen = false;
  const seenCallableTools = new Set();
  const seenCallableSlots = new Set();
  const seenBaselineSlots = new Set();
  let hasConditionalCmds = false;

  for (const [index, action] of actions.entries()) {
    if (!isPlainObject(action) || typeof action.action !== 'string') {
      throw new CliError(EXIT.ERROR, `PLAN_ACTION_INVALID: actions[${index}] 必须是含 action 字符串的对象`);
    }
    const isRepoRootCmd = action.action === 'callable-check' || action.action === 'baseline-check';
    const safePath = isRepoRootCmd ? action.path : shellPath(action.path);
    if (isRepoRootCmd) {
      if (action.path !== '.') {
        throw new CliError(EXIT.ERROR, `PLAN_ACTION_INVALID: ${action.action} 的 path 必须为 "."，收到 ${JSON.stringify(action.path)}`);
      }
    } else if (safePath !== action.path) {
      throw new CliError(EXIT.ERROR, `PLAN_ACTION_INVALID: actions[${index}].path 必须是规范化路径：${action.path}`);
    }
    if (action.action === 'dep-install') {
      if (phase > 1 || seenDepInstall) {
        throw new CliError(EXIT.ERROR, 'PLAN_ACTION_INVALID: dep-install 每个计划至多一条且必须排在 manifest 之后、核验之前');
      }
      phase = 1;
      seenDepInstall = true;
      hasConditionalCmds = true;
      const def = loadPresetDefinition(action.presetId);
      if (!Array.isArray(action.slots) || action.slots.length === 0 || new Set(action.slots).size !== action.slots.length || !action.slots.every((s) => SLOTS.includes(s))) {
        throw new CliError(EXIT.ERROR, 'PLAN_ACTION_INVALID: dep-install.slots 必须是非空不重复门禁槽数组');
      }
      const expectedPackages = dedupPresetPackages(def, action.slots);
      if (
        !Array.isArray(action.packages) ||
        !isStrictOrderedSubsequence(action.packages, expectedPackages)
      ) {
        throw new CliError(EXIT.ERROR, 'PLAN_ACTION_UNAUTHORIZED: dep-install 包列表与配方去重基线不一致');
      }
      const expectedSpec = action.packages.length > 0 ? def.installSpec(action.packages) : def.syncSpec();
      if (action.path !== def.manifestPath || action.packageManager !== def.packageManager || action.bin !== expectedSpec.bin) {
        throw new CliError(EXIT.ERROR, `PLAN_ACTION_UNAUTHORIZED: dep-install 的 manifest/管理器与配方 ${def.id} 不一致`);
      }
      if (
        !Array.isArray(action.argv) ||
        canonicalJson(action.argv) !== canonicalJson(expectedSpec.argv) ||
        action.command !== expectedSpec.command
      ) {
        throw new CliError(EXIT.ERROR, 'PLAN_ACTION_UNAUTHORIZED: dep-install 命令与配方安装规格不一致');
      }
      if (action.retries !== 0 && action.retries !== 1) {
        throw new CliError(EXIT.ERROR, `PLAN_ACTION_UNAUTHORIZED: dep-install.retries 只允许 0 或 1，收到 ${JSON.stringify(action.retries)}`);
      }
      if (!ALLOWED_INSTALL_POLICIES.includes(action.policy) || action.effect !== (action.policy === 'no-install' ? 'skip' : 'run')) {
        throw new CliError(EXIT.ERROR, 'PLAN_ACTION_INVALID: dep-install 的 policy 或 effect 非法');
      }
      continue;
    }
    if (action.action === 'callable-check') {
      if (phase > 2) {
        throw new CliError(EXIT.ERROR, 'PLAN_ACTION_INVALID: callable-check 必须排在基线与托管块动作之前');
      }
      phase = 2;
      hasConditionalCmds = true;
      const def = loadPresetDefinition(action.presetId);
      if (safePath !== '.' || action.expectExit !== 0 || action.effect !== 'run') {
        throw new CliError(EXIT.ERROR, 'PLAN_ACTION_INVALID: callable-check 的路径、期望退出码或 effect 非法');
      }
      if (typeof action.tool !== 'string' || seenCallableTools.has(action.tool)) {
        throw new CliError(EXIT.ERROR, `PLAN_ACTION_COLLISION: callable-check 工具重复或非法：${action.tool}`);
      }
      seenCallableTools.add(action.tool);
      if (!Array.isArray(action.decides) || action.decides.length === 0 || new Set(action.decides).size !== action.decides.length) {
        throw new CliError(EXIT.ERROR, 'PLAN_ACTION_INVALID: callable-check.decides 必须是非空不重复槽数组');
      }
      for (const slot of action.decides) {
        if (!SLOTS.includes(slot) || def.slotTools[slot] !== action.tool || seenCallableSlots.has(slot)) {
          throw new CliError(EXIT.ERROR, `PLAN_ACTION_UNAUTHORIZED: callable-check 槽位 ${slot} 与工具 ${action.tool} 不匹配或重复`);
        }
        seenCallableSlots.add(slot);
      }
      const expectedSpec = def.callableSpec(action.tool);
      if (action.bin !== expectedSpec.bin || !Array.isArray(action.argv) || canonicalJson(action.argv) !== canonicalJson(expectedSpec.argv) || action.command !== expectedSpec.command) {
        throw new CliError(EXIT.ERROR, `PLAN_ACTION_UNAUTHORIZED: callable-check 命令被篡改（预期 ${expectedSpec.command}）`);
      }
      continue;
    }
    if (action.action === 'baseline-check') {
      if (phase > 3) {
        throw new CliError(EXIT.ERROR, 'PLAN_ACTION_INVALID: baseline-check 必须排在托管块动作之前');
      }
      phase = 3;
      const def = loadPresetDefinition(action.presetId);
      if (safePath !== '.' || !SLOTS.includes(action.slot) || seenBaselineSlots.has(action.slot)) {
        throw new CliError(EXIT.ERROR, `PLAN_ACTION_UNAUTHORIZED: baseline-check 参数非法或槽位重复：${action.slot}`);
      }
      seenBaselineSlots.add(action.slot);
      const expectedSpec = def.baselineSpec(action.slot);
      if (action.bin !== expectedSpec.bin || !Array.isArray(action.argv) || canonicalJson(action.argv) !== canonicalJson(expectedSpec.argv) || action.command !== expectedSpec.command) {
        throw new CliError(EXIT.ERROR, `PLAN_ACTION_UNAUTHORIZED: baseline-check 命令与配方只读基线不一致（预期 ${expectedSpec.command}）`);
      }
      if (!['run', 'skip'].includes(action.effect) || (action.effect === 'skip' && (typeof action.skipReason !== 'string' || action.skipReason.trim() === ''))) {
        throw new CliError(EXIT.ERROR, 'PLAN_ACTION_INVALID: baseline-check 的 effect 或 skipReason 非法');
      }
      continue;
    }
    if (action.action === 'chmod-exec') {
      phase = 5;
      // 只改权限位、不写内容，所以允许与托管块写入同路径；其余路径一律拒绝。
      if (safePath !== HOOK_PATH) {
        throw new CliError(EXIT.ERROR, `PLAN_ACTION_UNAUTHORIZED: chmod-exec 只允许作用于 ${HOOK_PATH}，收到 ${safePath}`);
      }
      if (!hookWritten.has(safePath)) {
        throw new CliError(EXIT.ERROR, `PLAN_ACTION_INVALID: chmod-exec 必须排在同一计划里 ${safePath} 的托管块写入之后`);
      }
      if (chmodded.has(safePath)) {
        throw new CliError(EXIT.ERROR, `PLAN_ACTION_COLLISION: 动作目标路径重复：${safePath}`);
      }
      chmodded.add(safePath);
      if (typeof action.mode !== 'string' || !/^[0-7]{3}$/.test(action.mode)) {
        throw new CliError(EXIT.ERROR, `PLAN_ACTION_INVALID: ${safePath} 的 chmod-exec 缺少三位八进制 mode`);
      }
      if ((action.current !== null && (typeof action.current !== 'string' || !/^[0-7]{3}$/.test(action.current))) || !['apply', 'noop'].includes(action.effect)) {
        throw new CliError(EXIT.ERROR, `PLAN_ACTION_INVALID: ${safePath} 的 chmod-exec 缺少合法的 current 或 effect`);
      }
      continue;
    }
    if (seenPaths.has(safePath)) {
      throw new CliError(EXIT.ERROR, `PLAN_ACTION_COLLISION: 动作目标路径重复：${safePath}`);
    }
    seenPaths.add(safePath);

    if (action.action === 'manifest-init') {
      if (phase > 0) throw new CliError(EXIT.ERROR, 'PLAN_ACTION_INVALID: manifest-init 必须排在安装/核验与托管块动作之前');
      validateManifestInitAction(action, safePath);
      filePaths.push(safePath);
    } else if (action.action === 'manifest-patch') {
      if (phase > 0) throw new CliError(EXIT.ERROR, 'PLAN_ACTION_INVALID: manifest-patch 必须排在安装/核验与托管块动作之前');
      validateManifestPatchAction(action, safePath);
      filePaths.push(safePath);
    } else if (action.action === 'managed-block-write') {
      const allowedTargets = Object.hasOwn(ALLOWED_MANAGED_TARGETS, action.block) ? ALLOWED_MANAGED_TARGETS[action.block] : null;
      if (!allowedTargets || !allowedTargets.includes(safePath)) {
        throw new CliError(EXIT.ERROR, `PLAN_ACTION_UNAUTHORIZED: 非法托管块目标 ${action.block} -> ${safePath}`);
      }
      if (phase > 4) throw new CliError(EXIT.ERROR, 'PLAN_ACTION_INVALID: managed-block-write 必须排在生效动作之前');
      phase = 4;
      if (typeof action.template !== 'string' || action.template.length === 0) {
        throw new CliError(EXIT.ERROR, `PLAN_ACTION_INVALID: ${safePath} 缺少模板正文`);
      }
      if (!isPlainObject(action.replacements) || typeof action.replacements.__GEN__ !== 'string' || typeof action.replacements.__INPUT__ !== 'string') {
        throw new CliError(EXIT.ERROR, `PLAN_ACTION_INVALID: ${safePath} 缺少合法 replacements`);
      }
      for (const [key, value] of Object.entries(action.replacements)) {
        if (!/^__[A-Z][A-Z0-9_]*__$/.test(key) || typeof value !== 'string') {
          throw new CliError(EXIT.ERROR, `PLAN_ACTION_INVALID: ${safePath} 的替换键 ${key} 非法`);
        }
      }
      filePaths.push(safePath);
      if (action.block === 'pre-commit-hook') hookWritten.add(safePath);
      if (action.block === 'resident-discipline') residentSeen = true;
    } else if (isArtifactsRegisterAction(action)) {
      if (phase > 4) throw new CliError(EXIT.ERROR, 'PLAN_ACTION_INVALID: artifacts-register-write 必须排在生效动作之前');
      if (residentSeen) {
        throw new CliError(EXIT.ERROR, 'PLAN_ACTION_INVALID: artifacts-register-write 必须排在 resident-discipline 之前');
      }
      phase = 4;
      validateArtifactsRegisterAction(action);
      filePaths.push(safePath);
    } else if (action.action === 'seed-copy-if-absent') {
      if (typeof action.source !== 'string') {
        throw new CliError(EXIT.ERROR, `PLAN_ACTION_UNAUTHORIZED: 非白名单种子源 ${JSON.stringify(action.source)}`);
      }
      let fixedTarget;
      if (Object.hasOwn(ALLOWED_SEED_SOURCES, action.source)) {
        fixedTarget = ALLOWED_SEED_SOURCES[action.source];
      } else {
        if (!recipeSeeds.has(action.source)) {
          throw new CliError(EXIT.ERROR, `PLAN_ACTION_UNAUTHORIZED: 非白名单或未启用配方的种子源 ${JSON.stringify(action.source)}`);
        }
        fixedTarget = recipeSeeds.get(action.source);
      }
      if (fixedTarget !== null && safePath !== fixedTarget) {
        throw new CliError(EXIT.ERROR, `PLAN_ACTION_UNAUTHORIZED: 种子源 ${action.source} 只能写入 ${fixedTarget}，收到 ${safePath}`);
      }
      if (phase > 4) throw new CliError(EXIT.ERROR, 'PLAN_ACTION_INVALID: seed-copy-if-absent 必须排在生效动作之前');
      phase = 4;
      if (typeof action.sourceSha256 !== 'string' || !/^[0-9a-f]{64}$/.test(action.sourceSha256)) {
        throw new CliError(EXIT.ERROR, `PLAN_ACTION_INVALID: 种子动作 ${safePath} 缺少 sourceSha256`);
      }
      const declaredMode = recipeSeedModes.get(action.source);
      if (declaredMode !== undefined) {
        if (action.mode !== declaredMode) {
          throw new CliError(EXIT.ERROR, `PLAN_ACTION_INVALID: 种子动作 ${safePath} 的 mode 必须与契约一致（预期 ${declaredMode}）`);
        }
      } else if (action.mode !== undefined) {
        throw new CliError(EXIT.ERROR, `PLAN_ACTION_INVALID: 种子动作 ${safePath} 不允许指定未声明的 mode`);
      }
      seenSeedSources.add(action.source);
      filePaths.push(safePath);
    } else if (action.action === 'directory-create-if-absent') {
      if (safePath === 'src' && action.effect === 'create' && phase === 0) {
        dirPaths.push(safePath);
      } else {
        if (phase > 4) throw new CliError(EXIT.ERROR, 'PLAN_ACTION_INVALID: directory-create-if-absent 必须排在生效动作之前');
        phase = 4;
        dirPaths.push(safePath);
      }
    } else if (action.action === 'changelog-init-if-absent') {
      if (safePath !== 'CHANGELOG.md' || action.script !== BUNDLED_CHANGELOG_SCRIPT) {
        throw new CliError(EXIT.ERROR, `PLAN_ACTION_UNAUTHORIZED: CHANGELOG 初始化动作只允许目标 CHANGELOG.md 与内置脚本 ${BUNDLED_CHANGELOG_SCRIPT}`);
      }
      if (phase > 4) throw new CliError(EXIT.ERROR, 'PLAN_ACTION_INVALID: changelog-init-if-absent 必须排在生效动作之前');
      phase = 4;
      if (typeof action.sourceSha256 !== 'string' || !/^[0-9a-f]{64}$/.test(action.sourceSha256)) {
        throw new CliError(EXIT.ERROR, 'PLAN_ACTION_INVALID: CHANGELOG 初始化动作缺少 sourceSha256');
      }
      filePaths.push(safePath);
    } else if (action.action === 'git-config-set') {
      phase = 5;
      // 只允许把本地 core.hooksPath 指向 .githooks；别的键、别的值、别的路径都不写。
      if (safePath !== HOOKS_DIR || action.key !== HOOKS_PATH_KEY || action.value !== HOOKS_DIR || action.scope !== 'local') {
        throw new CliError(EXIT.ERROR, `PLAN_ACTION_UNAUTHORIZED: git-config-set 只允许写本地 ${HOOKS_PATH_KEY}=${HOOKS_DIR}，收到 ${JSON.stringify({ path: safePath, key: action.key, value: action.value, scope: action.scope })}`);
      }
      if (!hookWritten.has(HOOK_PATH)) {
        throw new CliError(EXIT.ERROR, `PLAN_ACTION_INVALID: git-config-set 必须排在同一计划里 ${HOOK_PATH} 的托管块写入之后`);
      }
      if (action.current !== null && typeof action.current !== 'string') {
        throw new CliError(EXIT.ERROR, 'PLAN_ACTION_INVALID: git-config-set 的 current 必须是字符串或 null');
      }
      if (action.current !== null && action.current !== HOOKS_DIR) {
        throw new CliError(EXIT.ERROR, `PLAN_ACTION_UNAUTHORIZED: 计划里的 ${HOOKS_PATH_KEY} 当前值「${action.current}」不是 ${HOOKS_DIR}，不覆盖既有 Hook 路由`);
      }
      if ((action.effectiveCurrent !== null && typeof action.effectiveCurrent !== 'string') || !['apply', 'noop'].includes(action.effect)) {
        throw new CliError(EXIT.ERROR, 'PLAN_ACTION_INVALID: git-config-set 的 effectiveCurrent 必须是字符串或 null，且 effect 必须是 apply 或 noop');
      }
      if (action.effectiveCurrent !== null && action.effectiveCurrent !== HOOKS_DIR) {
        throw new CliError(EXIT.ERROR, `PLAN_ACTION_UNAUTHORIZED: 计划里的有效 ${HOOKS_PATH_KEY} 当前值「${action.effectiveCurrent}」不是 ${HOOKS_DIR}，不覆盖既有 Hook 路由`);
      }
    } else {
      throw new CliError(EXIT.ERROR, `PLAN_ACTION_UNAUTHORIZED: 未知计划动作 ${action.action}`);
    }
  }
  if (hasConditionalCmds || conditional !== null) {
    validateConditionalPlan(conditional, actions);
  }
  for (const [source, target] of recipeSeeds.entries()) {
    if (!seenSeedSources.has(source)) {
      throw new CliError(
        EXIT.ERROR,
        `PLAN_ACTION_INVALID: 计划启用了按需配方 ${recipes.join('、')}，但缺少必需种子动作 ${source} -> ${target}`
      );
    }
  }
  for (const dirPath of dirPaths) {
    for (const filePath of filePaths) {
      if (dirPath.startsWith(`${filePath}/`)) {
        throw new CliError(EXIT.ERROR, `PLAN_ACTION_COLLISION: 目录动作 ${dirPath} 与文件动作 ${filePath} 路径冲突`);
      }
    }
  }
}

/** 从 setup.answers 与已解析槽位派生唯一的托管块 spec 与缺省种子动作。没有 setup 时返回空动作，兼容旧计划。 */
export function buildSetupActions({ cwd, answers, plannedSlots = [] }) {
  const setup = answers.answers?.setup;
  if (setup === undefined) return { actions: [], paused: [], targetBaseline: {}, recipes: [] };
  if (!isPlainObject(setup)) throw new CliError(EXIT.ERROR, '回答文件的 answers.setup 必须是对象');
  const repoRoot = realRepoRoot(cwd);
  const gen = computeTemplateGen();
  const retention = normalizedRetention(setup.retention);
  const preset = validatePreset(setup.preset);
  const residentEntry = setup.residentEntry === undefined ? 'AGENTS.md' : setup.residentEntry;
  if (typeof residentEntry !== 'string' || !ALLOWED_RESIDENT_ENTRIES.includes(residentEntry)) {
    throw new CliError(EXIT.ERROR, `answers.answers.setup.residentEntry 必须是 ${ALLOWED_RESIDENT_ENTRIES.join(' 或 ')}，收到 ${JSON.stringify(residentEntry)}`);
  }
  const hookManager = setup.hookManager === undefined ? 'native' : setup.hookManager;
  if (typeof hookManager !== 'string' || !ALLOWED_HOOK_MANAGERS.includes(hookManager)) {
    throw new CliError(EXIT.ERROR, `answers.answers.setup.hookManager 必须是 ${ALLOWED_HOOK_MANAGERS.join('、')} 之一`);
  }
  const stage = setup.stage === undefined ? 'all' : setup.stage;
  if (typeof stage !== 'string' || !ALLOWED_SETUP_STAGES.includes(stage)) {
    throw new CliError(EXIT.ERROR, `answers.answers.setup.stage 必须是 ${ALLOWED_SETUP_STAGES.join('、')} 之一`);
  }
  const recipes = validateSetupRecipes(setup.recipes);
  for (const step of explicitRecipeSteps) {
    if (recipes.includes(step.id) !== (explicitRecipeChoice(answers.answers[step.key], step).status === 'accepted')) {
      throw new CliError(EXIT.ERROR, `${step.key} 与 answers.setup.recipes 不一致；请先 normalize-answers`);
    }
  }
  const effectiveRecipes = (stage === 'all' || stage === 'layer0') ? recipes : [];

  const slotMap = new Map((plannedSlots ?? []).map((slot) => [slot.slot, slot]));
  const hasExistingSlot = SLOTS.some((slot) => slotMap.get(slot)?.origin === 'existing');
  const resolvedSlots = {};
  const baseSlots = {};
  const adoptedSlots = [];
  let hasReadbackPresetSlots = false;

  if (preset?.mode === 'declarative') {
    const def = preset.definition;
    for (const slot of SLOTS) {
      const planned = slotMap.get(slot);
      if (planned?.origin === 'existing') {
        const value = {
          state: planned.hook?.status ?? 'wired',
          command: planned.command,
          provenance: planned.hook?.provenance ?? 'wired:existing:pre-existing'
        };
        if (planned.commandSource === 'hook' && planned.hook?.provenance?.includes(':preset:')) {
          hasReadbackPresetSlots = true;
        }
        baseSlots[slot] = { kind: 'fixed', value };
        resolvedSlots[slot] = value;
      } else {
        const decision = preset.decisions[slot];
        if (
          decision === 'accept' &&
          planned?.origin === 'none' &&
          typeof planned.reason === 'string' &&
          (planned.reason.startsWith('hook-pause:') || planned.reason.startsWith('judged-not-covered:'))
        ) {
          throw new CliError(
            EXIT.ERROR,
            `SLOT_PAUSED_CONFLICT: 槽位 ${slot} 已受保护暂停或被判断排除（${planned.reason}），不能由配方自动采纳；请将该槽设为 decline 或先调整判断`
          );
        }
        if (decision === 'accept') {
          if (stage === 'all' || stage === 'layer0') {
            adoptedSlots.push(slot);
          }
          const onWired = { state: 'wired', command: def.hookCommand(slot), provenance: 'wired:preset:recommended' };
          const onInstallFailed = { state: 'install-failed', command: '', provenance: 'install-failed:preset:install-error' };
          baseSlots[slot] = { kind: 'conditional', onWired, onInstallFailed };
          resolvedSlots[slot] = onWired;
        } else if (decision === 'n/a') {
          const value = { state: 'n/a', command: '', provenance: 'n/a:preset:not-applicable' };
          baseSlots[slot] = { kind: 'fixed', value };
          resolvedSlots[slot] = value;
        } else {
          const value = { state: 'missing', command: '', provenance: 'missing:preset:declined' };
          baseSlots[slot] = { kind: 'fixed', value };
          resolvedSlots[slot] = value;
        }
      }
    }
  } else {
    for (const slot of SLOTS) {
      const planned = slotMap.get(slot);
      if (planned?.origin === 'existing') {
        resolvedSlots[slot] = {
          state: planned.hook?.status ?? 'wired',
          command: planned.command,
          provenance: planned.hook?.provenance ?? 'wired:existing:pre-existing'
        };
      } else if (preset !== null) {
        resolvedSlots[slot] = { ...preset.slots[slot] };
      } else {
        resolvedSlots[slot] = { state: 'missing', command: '', provenance: 'missing:none:no-tool' };
      }
    }
  }

  let hasActiveDeclarativePreset = preset?.mode === 'declarative'
    ? (adoptedSlots.length > 0 || hasReadbackPresetSlots || preset.newProject)
    : false;
  let depInstallEmitted = false;
  let presetExited = false;

  const actions = [];
  const paused = [];
  let postManifestFactsFp = null;
  const managedInputs = {};

  if ((stage === 'all' || stage === 'layer0') && preset?.mode === 'declarative' && hasActiveDeclarativePreset) {
    const manifestStep = buildManifestActionsAndPostFacts({ repoRoot, preset, adoptedSlots, paused });
    if (manifestStep.presetExited) {
      presetExited = true;
      for (const slot of adoptedSlots) {
        const value = { state: 'missing', command: '', provenance: 'missing:none:no-tool' };
        baseSlots[slot] = { kind: 'fixed', value };
        resolvedSlots[slot] = value;
      }
      adoptedSlots.length = 0;
      hasActiveDeclarativePreset = hasReadbackPresetSlots;
    } else {
      actions.push(...manifestStep.actions);
      postManifestFactsFp = manifestStep.postManifestFactsFp;

      if (adoptedSlots.length > 0) {
        const def = preset.definition;
        const declared = declaredPresetPackages(repoRoot, preset.id);
        const packages = dedupPresetPackages(def, adoptedSlots).filter((pkg) => !declared.has(packageNameOf(pkg, preset.id)));
        const envReady = packages.length === 0 && isLocalPresetEnvReady(repoRoot, def, adoptedSlots);
        if (packages.length > 0 || !envReady) {
          const installSpec = packages.length > 0 ? def.installSpec(packages) : def.syncSpec();
          actions.push({
            id: 'dep-install',
            action: 'dep-install',
            path: def.manifestPath,
            presetId: preset.id,
            packageManager: def.packageManager,
            bin: installSpec.bin,
            argv: installSpec.argv,
            command: installSpec.command,
            packages,
            slots: [...adoptedSlots],
            retries: 1,
            policy: preset.installPolicy,
            effect: preset.installPolicy === 'no-install' ? 'skip' : 'run'
          });
          depInstallEmitted = true;
        }

        for (const { tool, decides } of dedupPresetCallableTools(def, adoptedSlots)) {
          const callableSpec = def.callableSpec(tool);
          actions.push({
            id: `callable-check:${tool}`,
            action: 'callable-check',
            path: '.',
            presetId: preset.id,
            tool,
            bin: callableSpec.bin,
            argv: callableSpec.argv,
            command: callableSpec.command,
            decides,
            expectExit: 0,
            effect: 'run'
          });
        }

        for (const slot of SLOTS) {
          if (!adoptedSlots.includes(slot)) continue;
          const baseSpec = def.baselineSpec(slot);
          const skipTest = slot === 'test' && preset.testBaseline === 'not-run';
          actions.push({
            id: `baseline-check:${slot}`,
            action: 'baseline-check',
            path: '.',
            presetId: preset.id,
            slot,
            bin: baseSpec.bin,
            argv: baseSpec.argv,
            command: baseSpec.command,
            effect: skipTest ? 'skip' : 'run',
            skipReason: skipTest ? '测试基线按安全边界标为 not-run（未经显式授权不运行可能含未知副作用的测试）' : null
          });
        }
      }
    }
  }

  const effectivePreset = preset?.mode === 'declarative'
    ? (hasActiveDeclarativePreset ? preset : null)
    : preset;
  const commands = buildCommandsFromSlots(resolvedSlots);

  if (stage === 'all' || stage === 'layer0') {
    const layer0 = [
      [HOOK_PATH, 'pre-commit.sh', 'pre-commit-hook'],
      ['CODING_STANDARDS.md', 'CODING_STANDARDS.md', 'coding-standards'],
      ['RELEASE.md', 'RELEASE.md', 'release-discipline'],
      ['docs/agents/roles.md', 'roles.md', 'agent-roles']
    ];
    for (const [targetPath, templateName, block] of layer0) {
      if (block === 'pre-commit-hook') {
        if (hookManager !== 'native' || (!effectivePreset && !hasExistingSlot)) continue;
        const curState = sampleArtifactState(repoRoot, targetPath, block);
        if (curState === 'broken') {
          paused.push({ path: targetPath, block, state: curState });
          continue;
        }
        const source = templateSource(templateName);
        let templateText = source.text;
        const replacements = {};
        const extraInput = {};
        if (effectivePreset) {
          replacements.__PRESET_PROVENANCE_LINE__ = `lazypack:preset id=${effectivePreset.id} version=${effectivePreset.version} ${PROVENANCE_SLOTS.map((slot) => `${slot}=${resolvedSlots[slot].provenance}`).join(' ')}`;
          extraInput.preset = { id: effectivePreset.id, version: effectivePreset.version };
          extraInput.presetSrc = effectivePreset.presetSrc;
          extraInput.provenance = Object.fromEntries(SLOTS.map((slot) => [slot, resolvedSlots[slot].provenance]));
        } else {
          const stripped = templateText.replace(/^# __PRESET_PROVENANCE_LINE__\r?\n/m, '');
          if (stripped === templateText || stripped.includes('__PRESET_PROVENANCE_LINE__')) {
            throw new CliError(EXIT.ERROR, 'templates/pre-commit.sh 缺少预期的出处占位行');
          }
          templateText = stripped;
        }
        for (const slot of SLOTS) {
          replacements[`__${slot.toUpperCase()}_STATUS__`] = resolvedSlots[slot].state;
          replacements[`__${slot.toUpperCase()}_CMD__`] = shellSingleQuoted(resolvedSlots[slot].command);
        }
        const action = makeManagedAction({
          path: targetPath,
          templateText,
          src: source.src,
          gen,
          block,
          input: { commands, ...extraInput },
          replacements
        });
        action.effect = computeManagedEffect(repoRoot, curState, action);
        actions.push(action);
        managedInputs[block] = { gen, src: source.src };
      } else {
        const curState = sampleArtifactState(repoRoot, targetPath, block);
        if (STANDALONE_MANAGED_BLOCKS.has(block) && (curState === 'paused' || curState === 'broken')) {
          paused.push({ path: targetPath, block, state: curState });
          continue;
        }
        const source = templateSource(templateName);
        let templateText = source.text;
        const replacements = {};
        const extraInput = {};
        if (block === 'agent-roles') {
          if (retention.status === 'configured') {
            replacements.__INTERVIEW_RETENTION_SECTION__ = runRetentionRenderer(retention.policy, repoRoot);
            extraInput.retention = retention.policy;
          } else {
            const stripped = templateText.replace(
              /^## 3\. 规划者访谈与碎片想法留存指引\r?\n[\s\S]*?__INTERVIEW_RETENTION_SECTION__\r?\n(?:\r?\n)?/m,
              ''
            );
            if (stripped === templateText || stripped.includes('__INTERVIEW_RETENTION_SECTION__')) {
              throw new CliError(EXIT.ERROR, 'templates/roles.md 缺少预期的留存段落占位');
            }
            templateText = stripped;
          }
        }
        const action = makeManagedAction({
          path: targetPath,
          templateText,
          src: source.src,
          gen,
          block,
          input: { commands, ...extraInput },
          replacements
        });
        action.effect = computeManagedEffect(repoRoot, curState, action);
        actions.push(action);
        managedInputs[block] = { gen, src: source.src, ...(extraInput.retention ? { retention: extraInput.retention } : {}) };
      }
    }
  }

  if (stage === 'all' || stage === 'layer0') {
    const seedSource = (source, targetPath, { recipes: seedRecipes = [], mode } = {}) => {
      const bundled = resolveBundledTemplate(source, { recipes: seedRecipes });
      const { safeRel, stat } = resolveSafeRepoTarget(repoRoot, targetPath, { expectedKind: 'file' });
      actions.push({
        action: 'seed-copy-if-absent',
        source,
        sourceSha256: bundled.sha256,
        path: safeRel,
        ...(mode ? { mode } : {}),
        effect: stat ? 'preserve' : 'create'
      });
    };
    const seed = (sourceName, targetPath) => seedSource(`templates/${sourceName}`, targetPath);
    seed('changelog.mjs', 'scripts/changelog.mjs');
    seed('check_report_layers.mjs', 'scripts/check_report_layers.mjs');
    seed('section9-discussion-protocol.md', 'docs/agents/section9-discussion-protocol.md');
    for (const recipeId of effectiveRecipes) {
      for (const entry of loadBundledRecipe(recipeId).files) {
        seedSource(entry.source, entry.target, { recipes: [recipeId], mode: entry.mode });
      }
    }
    if (retention.status === 'configured' && retention.policy.dimensions.includes('ideas')) {
      seed('ideas-inbox.md', retention.policy.paths.ideas || 'docs/ideas/inbox.md');
    }
    if (retention.status === 'configured' && retention.policy.dimensions.includes('minutes')) {
      const { safeRel, stat } = resolveSafeRepoTarget(repoRoot, retention.policy.paths.minutes || 'docs/interviews', { expectedKind: 'directory' });
      actions.push({
        action: 'directory-create-if-absent',
        path: safeRel,
        effect: stat ? 'preserve' : 'create'
      });
    }
    const changelogBundled = resolveBundledTemplate(BUNDLED_CHANGELOG_SCRIPT);
    const changelogTarget = resolveSafeRepoTarget(repoRoot, 'CHANGELOG.md', { expectedKind: 'file' });
    actions.push({
      action: 'changelog-init-if-absent',
      path: 'CHANGELOG.md',
      script: BUNDLED_CHANGELOG_SCRIPT,
      sourceSha256: changelogBundled.sha256,
      effect: changelogTarget.stat ? 'preserve' : 'create'
    });

    if (setup.artifacts !== undefined) {
      const artifactsTemplate = templateSource('ARTIFACTS.md');
      const plannedManagedForRegister = new Set(
        actions.filter((action) => action.action === 'managed-block-write').map((action) => action.path)
      );
      const registerAction = buildArtifactsRegisterAction({
        repoRoot,
        artifactsConfig: setup.artifacts,
        templateText: artifactsTemplate.text,
        src: artifactsTemplate.src,
        gen,
        commands,
        plannedManagedPaths: plannedManagedForRegister,
        priorActions: actions,
        sampleArtifactStateFn: sampleArtifactState,
        paused
      });
      if (registerAction) {
        actions.push(registerAction);
        managedInputs['artifacts-register'] = { gen, src: artifactsTemplate.src };
      }
    }
  }

  if (stage === 'all' || stage === 'resident') {
    const resState = sampleArtifactState(repoRoot, residentEntry, 'resident-discipline');
    if (resState === 'broken') {
      paused.push({ path: residentEntry, block: 'resident-discipline', state: resState });
    } else {
      const plannedManagedPaths = new Set(
        actions
          .filter((action) => action.action === 'managed-block-write' || isArtifactsRegisterAction(action))
          .map((action) => action.path)
      );
      const artifacts = Object.fromEntries(RESIDENT_DEPENDENCIES.map((dep) => [
        dep.path,
        plannedManagedPaths.has(dep.path) ? 'managed' : sampleArtifactState(repoRoot, dep.path, dep.block)
      ]));
      const residentSource = templateSource('resident-entry.md');
      let residentTemplate = residentSource.text;
      const pointerReplacements = {};
      for (const dep of RESIDENT_DEPENDENCIES) {
        if (artifacts[dep.path] !== 'managed') {
          const stripped = residentTemplate.replace(new RegExp(`^${dep.token}\\r?\\n`, 'm'), '');
          if (stripped === residentTemplate || stripped.includes(dep.token)) {
            throw new CliError(EXIT.ERROR, `templates/resident-entry.md 缺少预期的指针占位：${dep.token}`);
          }
          residentTemplate = stripped;
        } else {
          pointerReplacements[dep.token] = RESIDENT_POINTERS[dep.token];
        }
      }
      const residentAction = makeManagedAction({
        path: residentEntry,
        templateText: residentTemplate,
        src: residentSource.src,
        gen,
        block: 'resident-discipline',
        input: { artifacts, commands },
        replacements: pointerReplacements
      });
      residentAction.effect = computeManagedEffect(repoRoot, resState, residentAction);
      actions.push(residentAction);
      managedInputs['resident-discipline'] = { gen, src: residentSource.src, artifacts };
    }
  }

  // 第 5 步第 8 项：原生 Hook 写入之后才生效。当前值已正确记 noop（执行时不写），自定义值在这里就停下。
  if (actions.some((action) => action.action === 'managed-block-write' && action.block === 'pre-commit-hook')) {
    actions.push(...buildActivationActions(repoRoot));
  }

  const conditional = adoptedSlots.length > 0 && effectivePreset
    ? {
        preset: { id: effectivePreset.id, version: effectivePreset.version, presetSrc: effectivePreset.presetSrc },
        baseSlots,
        managedInputs
      }
    : null;

  let updatedSlots = null;
  if (preset?.mode === 'declarative' && (hasActiveDeclarativePreset || presetExited)) {
    updatedSlots = (plannedSlots ?? []).map((slot) => {
      if (presetExited) return slot;
      if (!adoptedSlots.includes(slot.slot)) return slot;
      const tool = preset.definition.slotTools[slot.slot];
      return {
        ...slot,
        origin: 'preset',
        command: preset.definition.hookCommand(slot.slot),
        cwd: '.',
        from: `${preset.id}@${preset.version}`,
        needs: [...(depInstallEmitted ? ['dep-install'] : []), `callable-check:${tool}`],
        outcomes: {
          wired: { provenance: 'wired:preset:recommended', writeCommand: true },
          'install-failed': { provenance: 'install-failed:preset:install-error', writeCommand: false }
        }
      };
    });
  }

  validatePlanActions(actions, { recipes: effectiveRecipes, conditional });
  return {
    actions,
    paused,
    targetBaseline: actionTargetSnapshot(repoRoot, actions),
    recipes: effectiveRecipes,
    ...(conditional ? { conditional } : {}),
    ...(postManifestFactsFp ? { postManifestFactsFp } : {}),
    ...(updatedSlots ? { slots: updatedSlots } : {})
  };
}

const octal3 = (mode) => mode.toString(8).padStart(3, '0');
const hasExecBits = (mode) => (mode & 0o111) === 0o111;
const describeHooksPath = (value) => (value === null ? '未设置' : `「${value}」`);

function runGit(repoRoot, args, { timeout = GIT_TIMEOUT_MS } = {}) {
  const proc = spawnSync('git', ['-C', repoRoot, ...args], {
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

function assertGitWorktreeRoot(repoRoot) {
  const proc = runGit(repoRoot, ['rev-parse', '--show-toplevel']);
  if (proc.error || proc.exit !== 0) {
    throw new CliError(EXIT.ERROR, `无法确认 Git worktree 根：${proc.error ?? proc.stderr.trim() ?? `git 退出码 ${proc.exit}`}`);
  }
  const actual = canonicalFilePath(proc.stdout.trim());
  if (actual !== repoRoot) {
    throw new CliError(EXIT.ERROR, `GIT_WORKTREE_ROOT_MISMATCH: 原生 Hook 生效动作要求 --cwd 是 Git worktree 根；当前 ${repoRoot}，实际 ${actual}`);
  }
}

/** 分别读取直接本地值与包含 includes、其他作用域后的有效值；未设置时均为 null。 */
function readHooksPath(repoRoot, { directLocal = false } = {}) {
  const scopeArgs = directLocal ? ['--local', '--no-includes'] : ['--includes'];
  const proc = runGit(repoRoot, ['config', ...scopeArgs, '--null', '--get', HOOKS_PATH_KEY]);
  const label = directLocal ? `直接本地 ${HOOKS_PATH_KEY}` : `有效 ${HOOKS_PATH_KEY}`;
  if (proc.error) throw new CliError(EXIT.ERROR, `无法读取${label}（${proc.error}）`);
  if (proc.exit === 0) return { value: proc.stdout.replace(/\0$/, '') };
  if (proc.exit === 1) return { value: null };
  throw new CliError(EXIT.ERROR, `读取${label}失败（git 退出码 ${proc.exit}）：${proc.stderr.trim()}。原生 Hook 的生效配置只能写在 Git 仓库的本地配置里`);
}

function readLocalHooksPath(repoRoot) {
  return readHooksPath(repoRoot, { directLocal: true });
}

function readEffectiveHooksPath(repoRoot) {
  return readHooksPath(repoRoot);
}

/** Git 2.36+ 还会运行 hook.pre-commit.command；这些命令不属于已批准的原生 Hook 文件。 */
function readConfiguredPreCommitCommands(repoRoot) {
  const proc = runGit(repoRoot, ['config', '--includes', '--null', '--get-all', 'hook.pre-commit.command']);
  if (proc.error) throw new CliError(EXIT.ERROR, `无法读取有效 Hook 列表（${proc.error}）`);
  if (proc.exit === 1) return [];
  if (proc.exit !== 0) throw new CliError(EXIT.ERROR, `读取有效 Hook 列表失败（git 退出码 ${proc.exit}）：${proc.stderr.trim()}`);
  const values = proc.stdout.split('\0');
  if (values.at(-1) === '') values.pop();
  return values;
}

/**
 * 第 5 步第 8 项的生效动作，只在计划里有原生 Hook 写入时生成：
 *   - git-config-set：分别核对直接本地值与有效值。有效值已是 .githooks 记 noop；
 *     任一为别的自定义值说明已有 Hook 路由（含 includes），停下交用户裁决，不覆盖。
 *   - chmod-exec：只在 POSIX 生成，mode 是预计结果（在当前权限位上加 x）。
 */
function buildActivationActions(repoRoot) {
  assertGitWorktreeRoot(repoRoot);
  const current = readLocalHooksPath(repoRoot).value;
  const effectiveCurrent = readEffectiveHooksPath(repoRoot).value;
  const custom = current !== null && current !== HOOKS_DIR ? current : effectiveCurrent !== null && effectiveCurrent !== HOOKS_DIR ? effectiveCurrent : null;
  if (custom !== null) {
    throw new CliError(
      EXIT.ERROR,
      `目标仓的 ${HOOKS_PATH_KEY} 有效值已是「${custom}」，不是 ${HOOKS_DIR}；不覆盖既有 Hook 路由（含 Git includes，references/verification.md §2.1）。\n` +
        '请先向用户确认：沿用既有管理器（hookManager 用 existing-manager 或 paused），或由用户处理该配置后重新 scan/plan。'
    );
  }
  const actions = [{
    action: 'git-config-set',
    path: HOOKS_DIR,
    key: HOOKS_PATH_KEY,
    value: HOOKS_DIR,
    scope: 'local',
    current,
    effectiveCurrent,
    effect: effectiveCurrent === HOOKS_DIR ? 'noop' : 'apply'
  }];
  if (process.platform !== 'win32') {
    const { stat } = resolveSafeRepoTarget(repoRoot, HOOK_PATH, { expectedKind: 'file' });
    // 新建文件由 managed_blocks 以 0644 落盘，按它估算预计结果。
    const currentMode = stat ? stat.mode & 0o777 : 0o644;
    actions.push({
      action: 'chmod-exec',
      path: HOOK_PATH,
      current: stat ? octal3(currentMode) : null,
      mode: octal3(currentMode | 0o111),
      effect: hasExecBits(currentMode) ? 'noop' : 'apply'
    });
  }
  return actions;
}

/** 出计划后直接本地值或有效值出现第三值都停下；已收敛到目标值则放行且不覆盖 includes。 */
function assertHooksPathUnchanged(repoRoot, action) {
  const live = readLocalHooksPath(repoRoot).value;
  const effective = readEffectiveHooksPath(repoRoot).value;
  const drifted = (live !== action.value && live !== action.current) ||
    (effective !== action.value && effective !== action.effectiveCurrent);
  if (drifted) {
    throw new CliError(
      EXIT.ERROR,
      `TARGET_BASELINE_DRIFT_BLOCKED: ${action.key} 自出计划后变了（直接本地值：出计划时 ${describeHooksPath(action.current)}，现在 ${describeHooksPath(live)}；有效值：出计划时 ${describeHooksPath(action.effectiveCurrent)}，现在 ${describeHooksPath(effective)}），不覆盖；请重新 scan/plan`
    );
  }
  return { live, effective };
}

function expectedChangelogSkeleton(repoRoot, bundledChangelogAbs) {
  const selfRel = path.relative(repoRoot, bundledChangelogAbs).split(path.sep).join('/');
  const cmd = selfRel && !selfRel.startsWith('..') ? `node ${selfRel}` : 'node scripts/changelog.mjs';
  return Buffer.from([
    '# Changelog',
    '',
    '本文件遵循 Keep a Changelog 1.1.0 格式；版本区段由提交历史编译生成，不手写条目。',
    '',
    `生成：\`${cmd} release --version <x.y.z>\`（发版时执行）。校验：\`${cmd} check\`。播种：\`${cmd} init\`（文件缺失时执行一次，由 setup 或人工触发）。`,
    '',
    '## [Unreleased]',
    ''
  ].join('\n'), 'utf8');
}

function inspectManifestActionEndState(repoRoot, action, baselineEntry = null, { depInstallRan = false, depInstallTarget = null } = {}) {
  const { abs, stat } = resolveSafeRepoTarget(repoRoot, action.path, { expectedKind: 'file' });
  if (action.action === 'manifest-init') {
    if (action.effect === 'preserve') {
      if (!stat?.isFile()) return { status: 'absent', ok: false };
      const buf = fs.readFileSync(abs);
      if (depInstallRan && action.path === depInstallTarget && action.path === 'pyproject.toml') {
        const headerFp = sha256Hex(Buffer.from(canonicalPyprojectHeader(buf.toString('utf8')), 'utf8'));
        const ok = headerFp === action.expectedProjectHeaderFp;
        return { status: ok ? 'preserved' : 'mismatch', ok, ...(ok ? { evidence: { modifiedByDepInstall: true } } : {}) };
      }
      if (baselineEntry?.exists && typeof baselineEntry.sha256 === 'string') {
        const ok = sha256Hex(buf) === baselineEntry.sha256;
        return { status: ok ? 'preserved' : 'mismatch', ok };
      }
      return { status: 'preserved', ok: true };
    }
    if (!stat?.isFile()) return { status: 'absent', ok: false };
    const buf = fs.readFileSync(abs);
    if (depInstallRan && action.path === depInstallTarget && action.path === 'package.json') {
      try {
        const actual = JSON.parse(normalizeTemplateText(buf.toString('utf8')));
        const ok = isPlainObject(actual) && digest(stripDevDependencies(actual)) === action.expectedNonDepFp;
        return { status: ok ? 'created' : 'mismatch', ok, ...(ok ? { evidence: { modifiedByDepInstall: true } } : {}) };
      } catch {
        return { status: 'mismatch', ok: false };
      }
    }
    const ok = sha256Hex(buf) === action.contentSha256;
    return { status: ok ? 'created' : 'mismatch', ok };
  }
  if (action.action === 'manifest-patch') {
    if (action.effect === 'noop') {
      if (!stat?.isFile()) return { status: 'absent', ok: false };
      const buf = fs.readFileSync(abs);
      if (depInstallRan && action.path === depInstallTarget && action.path === 'package.json') {
        try {
          const actual = JSON.parse(normalizeTemplateText(buf.toString('utf8')));
          const ok = isPlainObject(actual) && digest(stripDevDependencies(actual)) === action.expectedNonDepFp;
          return { status: ok ? 'noop' : 'mismatch', ok, ...(ok ? { evidence: { modifiedByDepInstall: true } } : {}) };
        } catch {
          return { status: 'mismatch', ok: false };
        }
      }
      if (baselineEntry?.exists && typeof baselineEntry.sha256 === 'string') {
        const ok = sha256Hex(buf) === baselineEntry.sha256;
        return { status: ok ? 'noop' : 'mismatch', ok };
      }
      return { status: 'noop', ok: true };
    }
    if (!stat?.isFile()) return { status: 'absent', ok: false };
    const buf = fs.readFileSync(abs);
    if (depInstallRan && action.path === depInstallTarget && action.path === 'package.json') {
      try {
        const actual = JSON.parse(normalizeTemplateText(buf.toString('utf8')));
        const ok = isPlainObject(actual) && digest(stripDevDependencies(actual)) === action.expectedNonDepFp;
        return { status: ok ? 'patched' : 'mismatch', ok, ...(ok ? { evidence: { modifiedByDepInstall: true } } : {}) };
      } catch {
        return { status: 'mismatch', ok: false };
      }
    }
    const ok = sha256Hex(buf) === action.expectedSha256;
    return { status: ok ? 'patched' : 'mismatch', ok };
  }
  return { status: 'unknown', ok: false };
}

function actionAlreadyApplied(repoRoot, action, baselineEntry = null, { conditional = null, execution = null } = {}) {
  if (PROVISION_CMD_ACTIONS.has(action.action)) {
    if (!execution?.provision) return false;
    if (action.action === 'dep-install') return Boolean(execution.provision.install);
    if (action.action === 'callable-check') return Boolean(execution.provision.callable?.[action.tool]);
    if (action.action === 'baseline-check') return Boolean(execution.provision.baseline?.[action.slot]);
    return false;
  }
  if (MANIFEST_ACTIONS.has(action.action)) {
    const installRec = execution?.provision?.install ?? null;
    const depInstallRan = Boolean(installRec && installRec.policy === 'run' && installRec.attempts > 0);
    const depInstallTarget = installRec?.path ?? null;
    return inspectManifestActionEndState(repoRoot, action, baselineEntry, { depInstallRan, depInstallTarget }).ok;
  }
  const expectedKind = expectedKindForAction(action);
  const { abs, stat } = resolveSafeRepoTarget(repoRoot, action.path, { expectedKind });
  if (!stat) return false;
  if (action.action === 'managed-block-write') {
    const materialized = conditional && execution?.resolvedSlots
      ? materializeManagedAction(action, conditional, execution.resolvedSlots)
      : action;
    return managedActionApplied(repoRoot, materialized, baselineEntry);
  }
  if (isArtifactsRegisterAction(action)) {
    const resolvedCommands = execution?.resolvedSlots ? buildCommandsFromSlots(execution.resolvedSlots) : null;
    return artifactsRegisterAlreadyApplied(repoRoot, action, {
      baselineEntry,
      resolvedCommands,
      sampleArtifactStateFn: sampleArtifactState
    });
  }
  if (action.action === 'seed-copy-if-absent') {
    if (!stat.isFile()) return false;
    const expectedSha = baselineEntry?.exists ? baselineEntry.sha256 : action.sourceSha256;
    return sha256Hex(fs.readFileSync(abs)) === expectedSha;
  }
  if (action.action === 'changelog-init-if-absent') {
    if (!stat.isFile()) return false;
    const bundled = resolveBundledTemplate(BUNDLED_CHANGELOG_SCRIPT);
    if (baselineEntry?.exists) return sha256Hex(fs.readFileSync(abs)) === baselineEntry.sha256;
    return fs.readFileSync(abs).equals(expectedChangelogSkeleton(repoRoot, bundled.abs));
  }
  if (action.action === 'directory-create-if-absent') return stat.isDirectory();
  if (action.action === 'git-config-set') {
    const local = readLocalHooksPath(repoRoot).value;
    return readEffectiveHooksPath(repoRoot).value === action.value && (local === action.current || local === action.value);
  }
  if (action.action === 'chmod-exec') {
    const live = octal3(stat.mode & 0o777);
    return stat.nlink === 1 && hasExecBits(stat.mode) && live === (action.effect === 'noop' ? action.current : action.mode);
  }
  return false;
}

function executeCommand(repoRoot, args) {
  const result = spawnSync(process.execPath, args, { cwd: repoRoot, encoding: 'utf8', windowsHide: true });
  if (result.status !== 0) throw new CliError(EXIT.ERROR, result.stderr.trim() || result.stdout.trim() || `命令失败：${args.join(' ')}`);
  return result.stdout;
}

function assertPlanIntegrity(plan) {
  if (
    !isPlainObject(plan) ||
    plan.schema !== PLAN_SCHEMA ||
    typeof plan.planFp !== 'string' ||
    typeof plan.repoRoot !== 'string' ||
    typeof plan.factsFp !== 'string' ||
    !isPlainObject(plan.targetBaseline) ||
    !Array.isArray(plan.actions)
  ) {
    throw new CliError(EXIT.ERROR, `PLAN_INTEGRITY_BLOCKED: 计划文件必须符合 ${PLAN_SCHEMA} 且含 repoRoot、factsFp、targetBaseline、actions 与 planFp`);
  }
  const { planFp, ...withoutFp } = plan;
  if (digest(withoutFp) !== planFp) {
    throw new CliError(EXIT.ERROR, 'PLAN_INTEGRITY_BLOCKED: 计划内容与 planFp 不一致');
  }
}

export function renderPlan(plan) {
  assertPlanIntegrity(plan);
  const selectedRecipes = validatePlanRecipes(plan.recipes);
  validatePlanActions(plan.actions, { recipes: selectedRecipes, conditional: plan.conditional ?? null });
  if (plan.actions.length === 0) return '';
  const hasPendingWrites = plan.actions.some((action) => !['noop', 'preserve', 'skip'].includes(action.effect));
  if (!hasPendingWrites) return '';

  const lines = [
    '# setup 确认清单',
    `目标仓：${plan.repoRoot}`,
    `计划指纹：${plan.planFp}`,
    ...(plan.answersOrigin === 'preset' ? ['回答来源：预置文件（仅用于测试演练）'] : []),
    ...(selectedRecipes.length > 0 ? [`按需配方：${selectedRecipes.join('、')}`] : []),
    '',
    '机械动作（由工具执行，不可手改）：'
  ];
  for (const action of plan.actions) {
    if (action.action === 'manifest-init') {
      lines.push(`- 清单初始化 ${action.path}（格式=${action.format}，${action.effect === 'preserve' ? '已存在将保留' : '新建'}）`);
      if (action.effect === 'create' && action.path === 'package.json') {
        try {
          const pkg = JSON.parse(action.content);
          const scriptSummary = Object.entries(pkg.scripts ?? {}).map(([k, v]) => `scripts.${k}=${JSON.stringify(v)}`);
          lines.push(`  写入字段：packageManager=${JSON.stringify(pkg.packageManager)}${scriptSummary.length > 0 ? `；${scriptSummary.join('、')}` : ''}`);
        } catch { /* validateManifestInitAction 已提前校验 */ }
      } else if (action.effect === 'create' && action.path === 'pnpm-workspace.yaml') {
        lines.push('  写入字段：verifyDepsBeforeRun="error"');
      } else if (action.effect === 'create' && (action.path === 'tsconfig.json' || action.path === 'tsconfig.build.json')) {
        try {
          const cfg = JSON.parse(action.content);
          const detail = cfg.extends ? `extends=${JSON.stringify(cfg.extends)}` : `include=${JSON.stringify(cfg.include ?? [])}`;
          lines.push(`  写入配置：${detail}`);
        } catch { /* validateManifestInitAction 已提前校验 */ }
      }
    } else if (action.action === 'manifest-patch') {
      const addedPairs = [];
      if (Object.hasOwn(action.additions, 'packageManager')) addedPairs.push(`packageManager=${JSON.stringify(action.additions.packageManager)}`);
      if (Object.hasOwn(action.additions, 'scripts')) {
        addedPairs.push(...Object.entries(action.additions.scripts).map(([k, v]) => `scripts.${k}=${JSON.stringify(v)}`));
      }
      if (Object.hasOwn(action.additions, 'verifyDepsBeforeRun')) addedPairs.push(`verifyDepsBeforeRun=${JSON.stringify(action.additions.verifyDepsBeforeRun)}`);
      lines.push(`- 清单补缺 ${action.path}（格式=${action.format}，${action.effect === 'noop' ? '已齐全，不修改' : `补齐 ${addedPairs.join('、')}`}）`);
    } else if (action.action === 'dep-install') {
      lines.push(`- 批量依赖安装（配方=${action.presetId}，策略=${action.policy}，最多重试 ${action.retries} 次）：${action.command}`);
      const pkgSummary = action.packages.length > 0 ? action.packages.join('、') : '无新增（仅同步清单已声明依赖）';
      lines.push(`  目标清单：${action.path}；去重包：${pkgSummary}；覆盖槽位：${action.slots.join('、')}`);
      lines.push('  失败归因：若安装失败将统一标为 install-failed:preset:install-error 并如实报告部分写入残留，不宣称自动完全回滚；既有槽不降级');
    } else if (action.action === 'callable-check') {
      lines.push(`- 可调用核验 ${action.tool}（决定槽位=${action.decides.join('、')}）：${action.command}`);
    } else if (action.action === 'baseline-check') {
      lines.push(`- 基线校验 ${action.slot}（${action.effect === 'skip' ? `not-run：${action.skipReason}` : action.command}）`);
    } else if (action.action === 'managed-block-write') {
      lines.push(`- 托管块写入 ${action.path}（block=${action.block}，操作=${action.effect ?? 'write'}，input=${action.replacements.__INPUT__}）`);
      if (action.block === 'pre-commit-hook') {
        const prov = action.replacements.__PRESET_PROVENANCE_LINE__;
        lines.push(`  出处：${prov ? `# ${prov}` : '无配方出处行（仅既有命令）'}`);
        for (const slot of SLOTS) {
          const upper = slot.toUpperCase();
          lines.push(`  ${slot}：${action.replacements[`__${upper}_STATUS__`]} -> ${JSON.stringify(action.replacements[`__${upper}_CMD__`])}`);
        }
        if (plan.conditional) {
          const condSlots = SLOTS.filter((slot) => plan.conditional.baseSlots?.[slot]?.kind === 'conditional');
          if (condSlots.length > 0) {
            lines.push(`  条件分支（${condSlots.join('、')}）：核验通过记 wired:preset:recommended；安装/核验失败记 install-failed:preset:install-error`);
          }
        }
      } else if (action.block === 'agent-roles') {
        const hasRetention = Object.hasOwn(action.replacements, '__INTERVIEW_RETENTION_SECTION__');
        lines.push(`  留存指引：${hasRetention ? '已按唯一正文源展开 §3' : '未配置或 pending，省略 §3'}`);
      } else if (action.block === 'resident-discipline') {
        const pointers = RESIDENT_DEPENDENCIES.filter((dep) => Object.hasOwn(action.replacements, dep.token)).map((dep) => dep.path);
        lines.push(`  固定指针（${pointers.length}/4）：${pointers.join('、') || '无'}`);
      }
    } else if (isArtifactsRegisterAction(action)) {
      lines.push(`- 产物登记册写入 ${action.path}（block=${action.block}，操作=${action.effect}，input=${action.replacements.__INPUT__}）`);
      if (action.section3BlockedReason) {
        lines.push(`  Section 3 零写入门禁：${action.section3BlockedReason}（仅写受管 Section 2，保留协作区原有字节不变）`);
      } else {
        const summary = action.section3Entries.length === 0
          ? '无新增条目'
          : action.section3Entries.map((entry) => `${entry.key} [${entry.zone}/${entry.status}]`).join('、');
        lines.push(`  Section 3 冻结登记项（${action.section3Entries.length} 条）：${summary}`);
      }
    } else if (action.action === 'seed-copy-if-absent') {
      lines.push(`- 缺省种子 ${action.path} <- ${action.source}（${action.effect === 'preserve' ? '已存在将保留' : '新建'}）`);
      if (action.effect === 'preserve' && action.source === 'assets/formal-verification/scripts/formal/check-models.mjs') {
        lines.push('  基线兼容性未核验：setup 不执行项目自有检查器；如为 1.0 版，须先人工审查并迁移，再使用 record / compare。');
      }
    } else if (action.action === 'directory-create-if-absent') {
      lines.push(`- 缺省目录 ${action.path}（${action.effect === 'preserve' ? '已存在将保留' : '新建'}）`);
    } else if (action.action === 'changelog-init-if-absent') {
      lines.push(`- CHANGELOG 初始化 ${action.path}（工具=${action.script}，${action.effect === 'preserve' ? '已存在将保留' : '新建'}）`);
    } else if (action.action === 'git-config-set') {
      const now = action.current === null ? '未设置' : `「${action.current}」`;
      lines.push(`- Git 本地配置 ${action.key}=${action.value}（当前 ${now}，${action.effect === 'noop' ? '已一致，不写入' : '写入后读回核对'}）`);
    } else if (action.action === 'chmod-exec') {
      lines.push(`- 可执行位 ${action.path}（当前 ${action.current ?? '文件尚不存在'}，${action.effect === 'noop' ? `已是 ${action.mode}，不改动` : `chmod +x 至 ${action.mode} 后读回核对`}）`);
    }
  }
  if (Array.isArray(plan.paused) && plan.paused.length > 0) {
    lines.push('', '受保护暂停项（保持原状，不写入）：');
    for (const item of plan.paused) {
      lines.push(`- ${item.path}（block=${item.block}，状态=${item.state}）`);
    }
  }
  if (Array.isArray(plan.aiItems) && plan.aiItems.length > 0) {
    lines.push('', 'AI 判断依赖（仅解释，不得增删清单）：');
    for (const item of plan.aiItems) lines.push(`- ${item}`);
  }
  lines.push('', '以上动作须以该计划指纹确认；计划或目标基线变化时必须停下并重新生成清单。');
  return `${lines.join('\n')}\n`;
}

function resolveExternalFilePath(repoRoot, targetPath, { label = '基线文件', code = 'UNSAFE_BASELINE_PATH', missingPrefix = '找不到外部基线文件' } = {}) {
  const abs = path.resolve(targetPath);
  if (isInside(repoRoot, abs)) {
    throw new CliError(EXIT.UNSAFE, `${code}: ${label}必须放在目标仓之外：${targetPath}`);
  }
  for (let current = abs; ; current = path.dirname(current)) {
    const stat = lstatOrNull(current, targetPath);
    if (stat?.isSymbolicLink()) {
      throw new CliError(EXIT.UNSAFE, `${code}: ${label}路径不能经过符号链接或 Junction：${current}`);
    }
    if (current === path.dirname(current)) break;
  }
  const stat = lstatOrNull(abs, targetPath);
  if (!stat || !stat.isFile()) {
    throw new CliError(EXIT.USAGE, `${missingPrefix}：${targetPath}`);
  }
  return abs;
}

function resolveExternalBaselinePath(repoRoot, baselinePath) {
  return resolveExternalFilePath(repoRoot, baselinePath, {
    label: '基线文件',
    code: 'UNSAFE_BASELINE_PATH',
    missingPrefix: '找不到外部基线文件'
  });
}

function resolveExternalExecutionPath(repoRoot, executionPath) {
  return resolveExternalFilePath(repoRoot, executionPath, {
    label: '执行记录文件',
    code: 'UNSAFE_EXECUTION_PATH',
    missingPrefix: '找不到执行记录文件'
  });
}

function loadDelegatedBaseline(repoRoot, baselineJsonPath) {
  const base = readJsonFile(baselineJsonPath, '基线文件');
  if (!isPlainObject(base) || base.version !== 1 || typeof base.root !== 'string' || !isPlainObject(base.files)) {
    throw new CliError(EXIT.ERROR, 'TARGET_BASELINE_DRIFT_BLOCKED: 委派基线文件格式非法');
  }
  if (path.resolve(base.root) !== repoRoot) {
    throw new CliError(EXIT.ERROR, `PLAN_TARGET_BLOCKED: 基线目标仓 ${base.root} 与当前目标 ${repoRoot} 不一致`);
  }
  return base;
}

/** 基线必须覆盖计划的全部受管目标，且写前/写后期待与批准的 targetBaseline 一致。 */
function assertBaselineCoversPlan(base, managedPaths, targetBaseline) {
  for (const rel of new Set(managedPaths)) {
    if (!Object.hasOwn(base.files, rel)) {
      throw new CliError(EXIT.ERROR, `TARGET_BASELINE_DRIFT_BLOCKED: 基线缺少受管目标 ${rel}`);
    }
    const entry = base.files[rel];
    const expected = targetBaseline[rel];
    const expectedExists = expected?.exists ?? false;
    const expectedSha = expected?.sha256 ?? null;
    if (Boolean(entry.expectedExists) !== expectedExists || (entry.expectedSha256 ?? null) !== expectedSha) {
      throw new CliError(EXIT.ERROR, `TARGET_BASELINE_DRIFT_BLOCKED: 委派基线与批准的 targetBaseline 不一致（${rel}）`);
    }
  }
}

function verifyDelegatedBaselineMatchesPlan(repoRoot, baselineJsonPath, managedPaths, targetBaseline) {
  assertBaselineCoversPlan(loadDelegatedBaseline(repoRoot, baselineJsonPath), managedPaths, targetBaseline);
}

/**
 * verify 时的核对：写入后基线的 expected* 已是写后预期，所以改用它的原始快照
 * （exists / originalSha256，write 从不改这两项）与计划的写前 targetBaseline 对齐，
 * 证明这份基线就是该计划写前采的那一份，而不是事后另取的快照。
 */
function assertBaselineOriginMatchesPlan(base, managedPaths, targetBaseline) {
  for (const rel of new Set(managedPaths)) {
    if (!Object.hasOwn(base.files, rel)) {
      throw new CliError(EXIT.ERROR, `TARGET_BASELINE_DRIFT_BLOCKED: 基线缺少受管目标 ${rel}`);
    }
    const entry = base.files[rel];
    const expected = targetBaseline[rel];
    if (Boolean(entry.exists) !== Boolean(expected?.exists) || (entry.originalSha256 ?? null) !== (expected?.sha256 ?? null)) {
      throw new CliError(EXIT.ERROR, `TARGET_BASELINE_DRIFT_BLOCKED: 基线的原始快照与计划的写前 targetBaseline 不一致（${rel}）；verify 必须用 execute 用过的那一份写前基线`);
    }
  }
}

function assertBaselineExpectedMatchesCurrent(base, managedPaths, currentBaseline) {
  for (const rel of new Set(managedPaths)) {
    if (!Object.hasOwn(base.files, rel)) {
      throw new CliError(EXIT.ERROR, `TARGET_BASELINE_DRIFT_BLOCKED: 基线缺少受管目标 ${rel}`);
    }
    const entry = base.files[rel];
    const live = currentBaseline[rel];
    if (Boolean(entry.expectedExists) !== Boolean(live?.exists) || (entry.expectedSha256 ?? null) !== (live?.sha256 ?? null)) {
      throw new CliError(EXIT.ERROR, `TARGET_BASELINE_DRIFT_BLOCKED: 基线的写后预期与当前盘面不一致（${rel}）；幂等重放基线不可用于 verify`);
    }
  }
}

function retainedStateDir(repoRoot, planFp, prefix) {
  const base = fs.realpathSync.native(os.tmpdir());
  const key = sha256Hex(Buffer.from(`${repoRoot}\0${planFp}`, 'utf8')).slice(0, 32);
  return path.join(base, `${prefix}${key}`);
}

function retainedBaselineDir(repoRoot, planFp) {
  return retainedStateDir(repoRoot, planFp, 'lazypack-setup-baseline-');
}

function retainedExecutionDir(repoRoot, planFp) {
  return retainedStateDir(repoRoot, planFp, 'lazypack-setup-exec-state-');
}

function isOwnedPrivateDir(dir) {
  const stat = lstatOrNull(dir, dir);
  if (!stat || stat.isSymbolicLink() || !stat.isDirectory()) return false;
  if (process.platform !== 'win32' && typeof process.getuid === 'function') {
    return stat.uid === process.getuid() && (stat.mode & 0o077) === 0;
  }
  return true;
}

function isOwnedRegularFile(file) {
  const stat = lstatOrNull(file, file);
  if (!stat || stat.isSymbolicLink() || !stat.isFile() || stat.nlink !== 1) return false;
  if (process.platform !== 'win32' && typeof process.getuid === 'function') {
    return stat.uid === process.getuid();
  }
  return true;
}

function retainPrivateFile(repoRoot, dir, filename, dataBuf) {
  if (isInside(repoRoot, dir)) return null;
  try {
    fs.mkdirSync(dir, { mode: 0o700 });
  } catch (err) {
    if (err?.code !== 'EEXIST') return null;
  }
  if (!isOwnedPrivateDir(dir)) return null;
  const dest = path.join(dir, filename);
  if (lstatOrNull(dest, dest) && !isOwnedRegularFile(dest)) return null;
  writeAtomicFileBuffer(dest, dataBuf, { mode: 0o600 });
  return dest;
}

function retainInternalBaseline(repoRoot, planFp, tempBaseline) {
  try {
    return retainPrivateFile(repoRoot, retainedBaselineDir(repoRoot, planFp), 'baseline.json', fs.readFileSync(tempBaseline)) ?? tempBaseline;
  } catch {
    return tempBaseline;
  }
}

function retainInternalExecution(repoRoot, planFp, executionPayload) {
  try {
    const buf = Buffer.from(`${JSON.stringify(executionPayload, null, 2)}\n`, 'utf8');
    return retainPrivateFile(repoRoot, retainedExecutionDir(repoRoot, planFp), 'execution.json', buf);
  } catch {
    return null;
  }
}

function findRetainedBaseline(repoRoot, plan, managedPaths, currentBaseline) {
  try {
    const dir = retainedBaselineDir(repoRoot, plan.planFp);
    if (isInside(repoRoot, dir) || !isOwnedPrivateDir(dir)) return null;
    const candidate = path.join(dir, 'baseline.json');
    if (!isOwnedRegularFile(candidate)) return null;
    const abs = resolveExternalBaselinePath(repoRoot, candidate);
    const base = loadDelegatedBaseline(repoRoot, abs);
    assertBaselineOriginMatchesPlan(base, managedPaths, plan.targetBaseline);
    assertBaselineExpectedMatchesCurrent(base, managedPaths, currentBaseline);
    return abs;
  } catch {
    return null;
  }
}

function resolveWindowsExecutable(bin, env) {
  if (process.platform !== 'win32') return bin;
  if (path.isAbsolute(bin) || bin.includes('\\') || bin.includes('/')) return bin;
  const pathRaw = env.PATH ?? env.Path ?? '';
  const hasExt = /\.[A-Za-z0-9]+$/.test(bin);
  const exts = hasExt ? [''] : ['.com', '.exe', '.cmd', '.bat'];
  for (const rawDir of pathRaw.split(path.delimiter)) {
    const dir = rawDir.trim().replace(/^"(.*)"$/, '$1');
    if (!dir) continue;
    for (const ext of exts) {
      const candidate = path.join(dir, `${bin}${ext}`);
      try {
        if (fs.statSync(candidate).isFile()) return candidate;
      } catch {
        // 继续尝试下一个候选扩展或目录
      }
    }
  }
  return bin;
}

function quoteWindowsCmdArg(arg) {
  const str = String(arg);
  // 对仅含安全字母符号且含 ^ 等元字符的参数一律用双引号包裹，让 cmd /s /c 与 CRT 解析均原样保留 ^24.0.0。
  return `"${str.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\+)$/, '$1$1')}"`;
}

function normalizeSpawnResult(proc) {
  const timedOut = proc.error?.code === 'ETIMEDOUT';
  return {
    exit: proc.error ? null : proc.status,
    timedOut,
    spawnError: proc.error && !timedOut ? proc.error.message : null,
    stdout: proc.stdout ?? '',
    stderr: proc.stderr ?? ''
  };
}

function spawnTool(bin, argv, { cwd, timeout = TOOL_TIMEOUT_MS, maxBuffer = 32 * 1024 * 1024, extraEnv = null, stripEnv = [] } = {}) {
  if (!ALLOWED_TOOL_BINS.has(bin) || !Array.isArray(argv) || !argv.every((a) => typeof a === 'string' && SAFE_TOOL_ARG_RE.test(a))) {
    throw new CliError(EXIT.ERROR, `PLAN_ACTION_UNAUTHORIZED: 工具命令含未授权可执行名或参数：${bin} ${JSON.stringify(argv)}`);
  }
  const env = sanitizedToolEnv();
  for (const key of stripEnv) delete env[key];
  if (extraEnv) Object.assign(env, extraEnv);
  const resolved = resolveWindowsExecutable(bin, env);
  let proc;
  if (process.platform === 'win32' && /\.(?:cmd|bat)$/i.test(resolved)) {
    const cmdLine = `"${[quoteWindowsCmdArg(resolved), ...argv.map(quoteWindowsCmdArg)].join(' ')}"`;
    proc = spawnSync('cmd.exe', ['/d', '/s', '/c', cmdLine], {
      cwd,
      env,
      encoding: 'utf8',
      windowsHide: true,
      windowsVerbatimArguments: true,
      timeout,
      maxBuffer
    });
  } else {
    proc = spawnSync(resolved, argv, {
      cwd,
      env,
      encoding: 'utf8',
      windowsHide: true,
      timeout,
      maxBuffer
    });
  }
  return normalizeSpawnResult(proc);
}

const TRACKED_DEP_ARTIFACT_FILES = ['package.json', 'pnpm-lock.yaml', 'pyproject.toml', 'uv.lock', '.python-version'];
const TRACKED_DEP_ARTIFACT_DIRS = ['node_modules', '.venv'];
const DIR_SCAN_MAX_DEPTH = 3;
const DIR_SCAN_MAX_ENTRIES = 2000;

function dirQuickSignature(absDir) {
  let rootStat;
  try {
    rootStat = fs.lstatSync(absDir);
  } catch {
    return { exists: false, truncated: false };
  }
  if (!rootStat.isDirectory() || rootStat.isSymbolicLink()) {
    return { exists: true, mtimeMs: Math.trunc(rootStat.mtimeMs), digest: 'non-dir', entryCount: 0, truncated: false };
  }
  const hash = crypto.createHash('sha256');
  let entryCount = 0;
  let truncated = false;
  const walk = (dirAbs, relPrefix, depth) => {
    if (truncated) return;
    let dirents;
    try {
      dirents = fs.readdirSync(dirAbs, { withFileTypes: true }).sort((a, b) => compareCodePoints(a.name, b.name));
    } catch {
      truncated = true;
      return;
    }
    for (const dirent of dirents) {
      if (entryCount >= DIR_SCAN_MAX_ENTRIES) {
        truncated = true;
        return;
      }
      entryCount += 1;
      const rel = relPrefix ? `${relPrefix}/${dirent.name}` : dirent.name;
      const full = path.join(dirAbs, dirent.name);
      let st = null;
      try { st = fs.lstatSync(full); } catch { st = null; }
      const kind = dirent.isSymbolicLink() ? 'L' : dirent.isDirectory() ? 'D' : 'F';
      const size = st && !dirent.isSymbolicLink() ? st.size : -1;
      const mtime = st ? Math.trunc(st.mtimeMs) : -1;
      hash.update(`${rel}\0${kind}\0${size}\0${mtime}\0`);
      if (dirent.isDirectory() && !dirent.isSymbolicLink()) {
        if (depth < DIR_SCAN_MAX_DEPTH) walk(full, rel, depth + 1);
        else truncated = true;
      }
    }
  };
  walk(absDir, '', 1);
  return { exists: true, mtimeMs: Math.trunc(rootStat.mtimeMs), entryCount, truncated, digest: hash.digest('hex') };
}

function snapshotDepArtifacts(repoRoot) {
  const files = {};
  for (const rel of TRACKED_DEP_ARTIFACT_FILES) {
    const abs = path.join(repoRoot, rel);
    const stat = lstatOrNull(abs, rel);
    files[rel] = stat && stat.isFile() ? sha256Hex(fs.readFileSync(abs)) : null;
  }
  const dirs = {};
  for (const rel of TRACKED_DEP_ARTIFACT_DIRS) {
    dirs[rel] = dirQuickSignature(path.join(repoRoot, rel));
  }
  let topEntries = [];
  try {
    topEntries = fs.readdirSync(repoRoot).sort(compareCodePoints);
  } catch {
    topEntries = [];
  }
  return { files, dirs, topEntries };
}

function diffDepArtifacts(repoRoot, beforeSnap) {
  const afterSnap = snapshotDepArtifacts(repoRoot);
  const changed = new Set();
  let incomplete = false;
  for (const rel of TRACKED_DEP_ARTIFACT_FILES) {
    if (beforeSnap.files[rel] !== afterSnap.files[rel] && afterSnap.files[rel] !== null) {
      changed.add(rel);
    }
  }
  for (const rel of TRACKED_DEP_ARTIFACT_DIRS) {
    const beforeDir = beforeSnap.dirs[rel];
    const afterDir = afterSnap.dirs[rel];
    if (canonicalJson(beforeDir) !== canonicalJson(afterDir) && afterDir.exists) {
      changed.add(rel);
    } else if (beforeDir?.exists && (beforeDir.truncated || afterDir?.truncated)) {
      incomplete = true;
    }
  }
  const beforeTop = new Set(beforeSnap.topEntries);
  for (const name of afterSnap.topEntries) {
    if (!beforeTop.has(name)) changed.add(name);
  }
  return { files: [...changed].sort(compareCodePoints), incomplete };
}

function computeResolvedSlots(conditional, callableResults) {
  const result = {};
  for (const slot of SLOTS) {
    const entry = conditional.baseSlots[slot];
    if (entry.kind === 'fixed') {
      result[slot] = { ...entry.value };
    } else {
      const rec = Object.values(callableResults ?? {}).find((item) => Array.isArray(item?.decides) && item.decides.includes(slot));
      result[slot] = rec?.ok === true ? { ...entry.onWired } : { ...entry.onInstallFailed };
    }
  }
  return result;
}

const ALLOWED_BASELINE_STATUSES = new Set([
  'passed',
  'failed',
  'failed (no tests collected)',
  'failed (ExitCode 1: no test files found)',
  'not-run'
]);

function validateExecutionMatchesPlan(exec, plan, repoRoot) {
  if (!isPlainObject(exec) || exec.schema !== EXECUTION_SCHEMA || typeof exec.planFp !== 'string') {
    throw new CliError(EXIT.ERROR, 'EXECUTION_INVALID: 执行记录格式非法');
  }
  if (typeof exec.repoRoot === 'string' && canonicalFilePath(exec.repoRoot) !== repoRoot) {
    throw new CliError(EXIT.ERROR, `PLAN_TARGET_BLOCKED: 执行记录目标 ${exec.repoRoot} 与当前目标 ${repoRoot} 不一致`);
  }
  if (exec.planFp !== plan.planFp) {
    throw new CliError(EXIT.ERROR, `EXECUTION_DRIFT_BLOCKED: 执行记录 planFp ${exec.planFp} 与当前计划 ${plan.planFp} 不一致`);
  }
  const installAction = plan.actions.find((a) => a.action === 'dep-install') ?? null;
  const callableActions = plan.actions.filter((a) => a.action === 'callable-check');
  const baselineActions = plan.actions.filter((a) => a.action === 'baseline-check');
  const needsProvision = Boolean(plan.conditional || installAction || callableActions.length > 0 || baselineActions.length > 0);
  if (!needsProvision) return;

  if (!isPlainObject(exec.provision) || !isPlainObject(exec.provision.callable) || !isPlainObject(exec.provision.baseline)) {
    throw new CliError(EXIT.ERROR, 'EXECUTION_INVALID: 条件计划执行记录缺少 provision 段');
  }
  const installRec = exec.provision.install ?? null;
  if (installAction) {
    if (
      !isPlainObject(installRec) ||
      installRec.path !== installAction.path ||
      installRec.presetId !== installAction.presetId ||
      installRec.policy !== installAction.policy ||
      installRec.command !== installAction.command
    ) {
      throw new CliError(EXIT.ERROR, 'EXECUTION_DRIFT_BLOCKED: 执行记录的 dep-install 字段与计划不一致');
    }
    if (installAction.policy === 'no-install') {
      if (installRec.status !== 'skipped' || installRec.attempts !== 0 || installRec.timedOut !== false || installRec.exit !== null) {
        throw new CliError(EXIT.ERROR, 'EXECUTION_DRIFT_BLOCKED: no-install 策略不允许记录为已执行安装');
      }
    } else {
      const validAttempts = Number.isInteger(installRec.attempts) && installRec.attempts >= 1 && installRec.attempts <= 1 + (installAction.retries ?? 0);
      if (!['installed', 'failed'].includes(installRec.status) || installRec.rollbackClaim !== false || !validAttempts || typeof installRec.timedOut !== 'boolean') {
        throw new CliError(EXIT.ERROR, 'EXECUTION_DRIFT_BLOCKED: dep-install 记录状态非法或违背回滚声明/重试上限约束');
      }
      if (installRec.status === 'installed' && (installRec.exit !== 0 || installRec.timedOut || installRec.spawnError)) {
        throw new CliError(EXIT.ERROR, 'EXECUTION_DRIFT_BLOCKED: dep-install 状态为 installed 但退出状态异常');
      }
      if (installRec.status === 'failed' && !installRec.timedOut && !installRec.spawnError && (!Number.isInteger(installRec.exit) || installRec.exit === 0)) {
        throw new CliError(EXIT.ERROR, 'EXECUTION_DRIFT_BLOCKED: dep-install 状态为 failed 但未记录非零退出/超时/启动失败');
      }
    }
  }

  for (const action of callableActions) {
    const rec = exec.provision.callable[action.tool];
    if (
      !isPlainObject(rec) ||
      rec.command !== action.command ||
      !Array.isArray(rec.decides) ||
      canonicalJson(rec.decides) !== canonicalJson(action.decides) ||
      typeof rec.ok !== 'boolean' ||
      typeof rec.ran !== 'boolean' ||
      typeof rec.timedOut !== 'boolean'
    ) {
      throw new CliError(EXIT.ERROR, `EXECUTION_DRIFT_BLOCKED: 缺少或篡改的 callable-check 执行记录（${action.tool}）`);
    }
    if (installRec?.policy === 'run' && installRec.status === 'failed' && (rec.ok === true || rec.ran)) {
      throw new CliError(EXIT.ERROR, `EXECUTION_DRIFT_BLOCKED: dep-install 失败时禁止将 ${action.tool} 伪造为 wired/已运行`);
    }
    if (rec.ok && (!rec.ran || rec.timedOut || rec.spawnError || rec.exit !== 0)) {
      throw new CliError(EXIT.ERROR, `EXECUTION_DRIFT_BLOCKED: callable-check（${action.tool}）宣称 ok 但实际执行结果不符`);
    }
  }

  if (plan.conditional) {
    if (!isPlainObject(exec.resolvedSlots)) {
      throw new CliError(EXIT.ERROR, 'EXECUTION_INVALID: 执行记录缺少 resolvedSlots');
    }
    const expectedResolved = computeResolvedSlots(plan.conditional, exec.provision.callable);
    if (canonicalJson(exec.resolvedSlots) !== canonicalJson(expectedResolved)) {
      throw new CliError(EXIT.ERROR, 'EXECUTION_DRIFT_BLOCKED: execution.resolvedSlots 与条件分支或可调用核验结果不一致');
    }
  }

  for (const action of baselineActions) {
    const rec = exec.provision.baseline[action.slot];
    if (
      !isPlainObject(rec) ||
      rec.command !== action.command ||
      typeof rec.ran !== 'boolean' ||
      typeof rec.timedOut !== 'boolean' ||
      typeof rec.status !== 'string' ||
      !ALLOWED_BASELINE_STATUSES.has(rec.status)
    ) {
      throw new CliError(EXIT.ERROR, `EXECUTION_DRIFT_BLOCKED: 缺少或篡改的 baseline-check 执行记录（${action.slot}）`);
    }
    const slotWired = plan.conditional ? exec.resolvedSlots?.[action.slot]?.state === 'wired' : true;
    if (action.effect === 'skip' || !slotWired) {
      if (rec.ran || rec.status !== 'not-run' || rec.exit !== null || rec.timedOut) {
        throw new CliError(EXIT.ERROR, `EXECUTION_DRIFT_BLOCKED: 非运行或未接线槽 ${action.slot} 不允许伪造已运行基线`);
      }
    } else {
      if (!rec.ran || rec.status === 'not-run') {
        throw new CliError(EXIT.ERROR, `EXECUTION_DRIFT_BLOCKED: 已接线槽 ${action.slot} 的 baseline-check 必须实际运行`);
      }
      if (rec.status === 'passed' && (rec.exit !== 0 || rec.timedOut || rec.spawnError)) {
        throw new CliError(EXIT.ERROR, `EXECUTION_DRIFT_BLOCKED: baseline-check（${action.slot}）宣称 passed 但退出状态异常`);
      }
      if (rec.status !== 'passed' && !rec.timedOut && !rec.spawnError && (!Number.isInteger(rec.exit) || rec.exit === 0)) {
        throw new CliError(EXIT.ERROR, `EXECUTION_DRIFT_BLOCKED: baseline-check（${action.slot}）宣称 ${rec.status} 但退出码异常`);
      }
    }
  }

  const expectedDegraded = Boolean(
    (installRec && installRec.policy === 'run' && installRec.status === 'failed') ||
    Object.values(exec.provision.callable).some((item) => !item.ok)
  );
  if (typeof exec.degraded !== 'boolean' || exec.degraded !== expectedDegraded) {
    throw new CliError(EXIT.ERROR, 'EXECUTION_DRIFT_BLOCKED: execution.degraded 与依赖安装/可调用核验结果不一致');
  }
}

function loadExecutionRecord(repoRoot, execJsonPath, plan) {
  const exec = readJsonFile(execJsonPath, '执行记录文件');
  validateExecutionMatchesPlan(exec, plan, repoRoot);
  return exec;
}

function findRetainedExecution(repoRoot, plan) {
  try {
    const dir = retainedExecutionDir(repoRoot, plan.planFp);
    if (isInside(repoRoot, dir) || !isOwnedPrivateDir(dir)) return null;
    const candidate = path.join(dir, 'execution.json');
    if (!isOwnedRegularFile(candidate)) return null;
    const abs = resolveExternalExecutionPath(repoRoot, candidate);
    const exec = loadExecutionRecord(repoRoot, abs, plan);
    return { abs, exec };
  } catch {
    return null;
  }
}

function executeManifestAction(repoRoot, action, expectedEntry) {
  const { abs, stat } = resolveSafeRepoTarget(repoRoot, action.path, { expectedKind: 'file' });
  if (action.action === 'manifest-init') {
    if (action.effect === 'preserve') {
      if (!stat || !stat.isFile()) {
        throw new CliError(EXIT.ERROR, `TARGET_BASELINE_DRIFT_BLOCKED: 清单目标在执行期间消失：${action.path}`);
      }
      if (sha256Hex(fs.readFileSync(abs)) !== expectedEntry?.sha256) {
        throw new CliError(EXIT.ERROR, `TARGET_BASELINE_DRIFT_BLOCKED: 清单目标在执行期间被修改：${action.path}`);
      }
      return { path: action.path, action: action.action, status: 'preserved' };
    }
    if (stat) {
      throw new CliError(EXIT.ERROR, `TARGET_BASELINE_DRIFT_BLOCKED: 清单目标在执行期间意外出现：${action.path}`);
    }
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    resolveSafeRepoTarget(repoRoot, action.path, { expectedKind: 'file' });
    const contentBuf = Buffer.from(action.content, 'utf8');
    let fd;
    try {
      fd = fs.openSync(abs, 'wx', 0o644);
    } catch (err) {
      if (err?.code === 'EEXIST') {
        throw new CliError(EXIT.ERROR, `TARGET_CONCURRENT_WRITE_BLOCKED: 清单目标并发创建，拒绝覆盖：${action.path}`);
      }
      throw err;
    }
    try {
      fs.writeFileSync(fd, contentBuf);
    } finally {
      fs.closeSync(fd);
    }
    if (sha256Hex(fs.readFileSync(abs)) !== action.contentSha256) {
      throw new CliError(EXIT.ERROR, `manifest-init 写后哈希与计划不一致：${action.path}`);
    }
    return { path: action.path, action: action.action, status: 'created' };
  }

  // manifest-patch
  if (!stat || !stat.isFile()) {
    throw new CliError(EXIT.ERROR, `TARGET_BASELINE_DRIFT_BLOCKED: 待补齐清单在执行期间消失：${action.path}`);
  }
  if (stat.nlink !== 1) {
    throw new CliError(EXIT.UNSAFE, `UNSAFE_MULTIPLY_LINKED_MANIFEST: ${action.path} 有 ${stat.nlink} 个硬链接，拒绝补缺`);
  }
  const rawBuf = fs.readFileSync(abs);
  if (sha256Hex(rawBuf) !== expectedEntry?.sha256) {
    throw new CliError(EXIT.ERROR, `TARGET_BASELINE_DRIFT_BLOCKED: 待补齐清单自出计划后被修改：${action.path}`);
  }
  if (action.effect === 'noop') {
    return { path: action.path, action: action.action, status: 'noop' };
  }
  const patched = action.path === 'package.json'
    ? applyPackageJsonPatch(rawBuf, action.additions)
    : applyPnpmWorkspacePatch(rawBuf, action.additions);
  if (sha256Hex(patched.buffer) !== action.expectedSha256) {
    throw new CliError(EXIT.ERROR, `manifest-patch 结果与计划 expectedSha256 不一致：${action.path}`);
  }
  writeAtomicFileBuffer(abs, patched.buffer, { mode: stat.mode & 0o777 });
  if (sha256Hex(fs.readFileSync(abs)) !== action.expectedSha256) {
    throw new CliError(EXIT.ERROR, `manifest-patch 写后核对哈希不一致：${action.path}`);
  }
  return { path: action.path, action: action.action, status: 'patched' };
}

function classifyBaselineOutcome(action, proc) {
  if (proc.timedOut) {
    return { status: 'failed', detail: `只读基线超时（${TOOL_TIMEOUT_MS} ms）` };
  }
  if (proc.spawnError) {
    return { status: 'failed', detail: proc.spawnError };
  }
  if (proc.exit === 0) {
    return { status: 'passed' };
  }
  const combined = `${proc.stdout}\n${proc.stderr}`.trim();
  if (action.presetId === 'python-uv-ruff' && action.slot === 'test' && proc.exit === 5) {
    return { status: 'failed (no tests collected)', ...(combined ? { detail: combined.slice(-2000) } : {}) };
  }
  if (action.presetId === 'ts-biome-vitest' && action.slot === 'test' && proc.exit === 1 && /no test files found/i.test(combined)) {
    return {
      status: 'failed (ExitCode 1: no test files found)',
      summaryTag: 'not-ready',
      ...(combined ? { detail: combined.slice(-2000) } : {})
    };
  }
  return { status: 'failed', ...(combined ? { detail: combined.slice(-2000) } : {}) };
}

function writeExecutionOutputFile(dest, payload) {
  try {
    writeAtomicFileBuffer(dest, Buffer.from(`${JSON.stringify(payload, null, 2)}\n`, 'utf8'), { mode: 0o644 });
  } catch (err) {
    const doneCount = Array.isArray(payload.actions) ? payload.actions.length : 0;
    throw new CliError(
      EXIT.ERROR,
      `执行动作已完成（${doneCount} 项），但写 execution 文件 ${dest} 失败（${err instanceof Error ? err.message : String(err)}）；目标仓变更未自动回滚`
    );
  }
}

function writeRollbackOutputFile(dest, snapshot) {
  try {
    writeAtomicFileBuffer(dest, Buffer.from(`${JSON.stringify(snapshot, null, 2)}\n`, 'utf8'), { mode: 0o600 });
  } catch (err) {
    throw new CliError(
      EXIT.ERROR,
      `写入会话内回滚快照 ${dest} 失败（${err instanceof Error ? err.message : String(err)}）`
    );
  }
}

export function executePlan({ cwd, plan, approvedFp, baselinePath = null, executionOutPath = null, rollbackOutPath = null }) {
  const repoRoot = realRepoRoot(cwd);
  assertPlanIntegrity(plan);
  if (plan.repoRoot !== repoRoot) {
    throw new CliError(EXIT.ERROR, `PLAN_TARGET_BLOCKED: 计划目标 ${plan.repoRoot} 与当前目标 ${repoRoot} 不一致`);
  }
  if (approvedFp !== plan.planFp) {
    throw new CliError(EXIT.ERROR, `PLAN_DRIFT_BLOCKED: approved-fp ${approvedFp} 与当前计划 ${plan.planFp} 不一致`);
  }
  const selectedRecipes = validatePlanRecipes(plan.recipes);
  validatePlanActions(plan.actions, { recipes: selectedRecipes, conditional: plan.conditional ?? null });
  if (plan.actions.some((action) => ACTIVATION_ACTIONS.has(action.action))) assertGitWorktreeRoot(repoRoot);

  const activeExecutionOut = executionOutPath !== null && executionOutPath !== undefined
    ? assertSafeOutput(repoRoot, executionOutPath)
    : null;
  const activeRollbackOut = rollbackOutPath !== null && rollbackOutPath !== undefined
    ? assertSafeOutput(repoRoot, rollbackOutPath)
    : null;
  const activeBaselineInput = baselinePath !== null && baselinePath !== undefined
    ? resolveExternalBaselinePath(repoRoot, baselinePath)
    : null;
  if (activeExecutionOut && activeBaselineInput && canonicalFilePath(activeExecutionOut) === canonicalFilePath(activeBaselineInput)) {
    throw new CliError(EXIT.UNSAFE, `UNSAFE_OUTPUT_OVERWRITES_INPUT: --execution-out 不能覆盖基线文件：${baselinePath}`);
  }
  if (activeRollbackOut && activeBaselineInput && canonicalFilePath(activeRollbackOut) === canonicalFilePath(activeBaselineInput)) {
    throw new CliError(EXIT.UNSAFE, `UNSAFE_OUTPUT_OVERWRITES_INPUT: --rollback-out 不能覆盖基线文件：${baselinePath}`);
  }
  if (activeExecutionOut && activeRollbackOut && canonicalFilePath(activeExecutionOut) === canonicalFilePath(activeRollbackOut)) {
    throw new CliError(EXIT.UNSAFE, 'UNSAFE_OUTPUT_OVERWRITES_INPUT: --rollback-out 与 --execution-out 不能指向同一文件');
  }

  const actions = plan.actions;
  if (actions.length === 0) {
    const emptyPayload = { schema: EXECUTION_SCHEMA, status: 'noop', repoRoot, planFp: plan.planFp, actions: [] };
    if (activeRollbackOut) {
      writeRollbackOutputFile(activeRollbackOut, capturePreStateSnapshot({ repoRoot, plan }));
      emptyPayload.rollbackPath = activeRollbackOut;
    }
    if (activeExecutionOut) {
      writeExecutionOutputFile(activeExecutionOut, emptyPayload);
      emptyPayload.executionPath = activeExecutionOut;
    }
    return emptyPayload;
  }

  const currentGen = computeTemplateGen();
  for (const action of actions) {
    if (action.action === 'managed-block-write') {
      if (action.replacements.__GEN__ !== currentGen) {
        throw new CliError(EXIT.ERROR, `PLAN_SOURCE_DRIFT_BLOCKED: 包内模板自出计划后已变更（${action.path}）`);
      }
    } else if (isArtifactsRegisterAction(action)) {
      const currentTpl = templateSource('ARTIFACTS.md');
      if (
        action.replacements.__GEN__ !== currentGen ||
        sha256Hex(Buffer.from(normalizeTemplateText(action.template), 'utf8')) !== sha256Hex(Buffer.from(normalizeTemplateText(currentTpl.text), 'utf8'))
      ) {
        throw new CliError(EXIT.ERROR, `PLAN_SOURCE_DRIFT_BLOCKED: 包内登记册模板自出计划后已变更（${action.path}）`);
      }
    } else if (action.action === 'seed-copy-if-absent' || action.action === 'changelog-init-if-absent') {
      const source = action.action === 'seed-copy-if-absent' ? action.source : action.script;
      const bundled = resolveBundledTemplate(source, { recipes: selectedRecipes });
      if (bundled.sha256 !== action.sourceSha256) {
        throw new CliError(EXIT.ERROR, `PLAN_SOURCE_DRIFT_BLOCKED: 包内源 ${source} 自出计划后已变更`);
      }
    }
  }

  const managedPaths = actions.filter((action) => action.action === 'managed-block-write').map((action) => action.path);
  const needsExecutionRecord = Boolean(plan.conditional) || actions.some((action) => PROVISION_CMD_ACTIONS.has(action.action));

  const currentFacts = scanExistingCommands(repoRoot);
  const currentFactsFp = digest(currentFacts);
  const expectedFactsFp = plan.commandsFactsFp ?? plan.factsFp;
  const factsMatch = currentFactsFp === expectedFactsFp;
  const postManifestFactsMatch = Boolean(plan.postManifestFactsFp && currentFactsFp === plan.postManifestFactsFp);
  if (!factsMatch && !postManifestFactsMatch) {
    throw new CliError(EXIT.ERROR, 'TARGET_FACTS_DRIFT_BLOCKED: 目标仓既有命令已变化，请重新 scan/plan');
  }
  const currentBaseline = actionTargetSnapshot(repoRoot, actions);
  const baselineMatch = digest(currentBaseline) === digest(plan.targetBaseline);
  if (!factsMatch || !baselineMatch) {
    const retainedExec = needsExecutionRecord ? findRetainedExecution(repoRoot, plan) : null;
    const replayExec = retainedExec?.exec ?? null;
    const alreadyApplied = actions.every((action) => actionAlreadyApplied(repoRoot, action, plan.targetBaseline[action.path], {
      conditional: plan.conditional ?? null,
      execution: replayExec
    }));
    if (!alreadyApplied) {
      throw new CliError(EXIT.ERROR, 'TARGET_BASELINE_DRIFT_BLOCKED: 目标动作路径已变化，请重新生成计划');
    }
    let replayBaselinePath = null;
    if (managedPaths.length > 0) {
      if (activeBaselineInput) {
        const base = loadDelegatedBaseline(repoRoot, activeBaselineInput);
        assertBaselineOriginMatchesPlan(base, managedPaths, plan.targetBaseline);
        assertBaselineExpectedMatchesCurrent(base, managedPaths, currentBaseline);
        replayBaselinePath = activeBaselineInput;
      } else {
        replayBaselinePath = findRetainedBaseline(repoRoot, plan, managedPaths, currentBaseline);
      }
    }
    const replayPayload = {
      schema: EXECUTION_SCHEMA,
      status: 'applied',
      repoRoot,
      planFp: plan.planFp,
      ...(replayBaselinePath ? { baselinePath: replayBaselinePath } : {}),
      ...(replayExec?.resolvedSlots ? { resolvedSlots: replayExec.resolvedSlots } : {}),
      ...(replayExec?.provision ? { provision: replayExec.provision } : {}),
      ...(replayExec?.degraded !== undefined ? { degraded: replayExec.degraded } : {}),
      actions: actions.map((action) => ({
        path: action.path,
        action: action.action,
        status: action.action === 'managed-block-write' || isArtifactsRegisterAction(action)
          ? 'noop'
          : ACTIVATION_ACTIONS.has(action.action)
            ? 'already-set'
            : action.action === 'dep-install'
              ? (replayExec?.provision?.install?.status ?? 'preserved')
              : action.action === 'callable-check'
                ? (replayExec?.provision?.callable?.[action.tool]?.ok ? 'wired' : 'install-failed')
                : action.action === 'baseline-check'
                  ? (replayExec?.provision?.baseline?.[action.slot]?.status ?? 'not-run')
                  : 'preserved'
      }))
    };
    if (activeRollbackOut) {
      writeRollbackOutputFile(activeRollbackOut, capturePreStateSnapshot({ repoRoot, plan }));
      replayPayload.rollbackPath = activeRollbackOut;
    }
    if (activeExecutionOut) {
      writeExecutionOutputFile(activeExecutionOut, replayPayload);
      replayPayload.executionPath = activeExecutionOut;
    } else if (retainedExec?.abs) {
      replayPayload.executionPath = retainedExec.abs;
    }
    return replayPayload;
  }

  let activeBaseline = activeBaselineInput;
  if (activeBaseline && managedPaths.length > 0) {
    verifyDelegatedBaselineMatchesPlan(repoRoot, activeBaseline, managedPaths, plan.targetBaseline);
  }

  // 生效配置先读后写：出计划后被改成第三值就在这里停下，此时目标仓还没有任何写入。
  const hooksPathAction = actions.find((action) => action.action === 'git-config-set');
  if (hooksPathAction) assertHooksPathUnchanged(repoRoot, hooksPathAction);

  const tempRoot = makeTempDir('lazypack-setup-exec-');
  const managed = path.join(path.dirname(fileURLToPath(import.meta.url)), 'managed_blocks.mjs');
  const results = [];
  let installState = null;
  const callableResults = {};
  const baselineResults = {};
  let resolvedSlots = null;
  const ensureResolvedSlots = () => {
    if (!resolvedSlots && plan.conditional) {
      resolvedSlots = computeResolvedSlots(plan.conditional, callableResults);
    }
    return resolvedSlots;
  };
  let succeeded = false;
  let rollbackSnapshot = null;
  const agentWrites = new Map();
  const agentCreatedDirs = new Set();
  let hooksSetWritten = false;
  const markAgentFileWritten = (relPath) => {
    agentWrites.set(relPath, sampleAgentWriteState(repoRoot, relPath));
    for (const dirRel of collectParentRelDirs(relPath)) {
      agentCreatedDirs.add(dirRel);
    }
  };
  try {
    rollbackSnapshot = capturePreStateSnapshot({ repoRoot, plan });
    const snapshotKnownFiles = new Set((rollbackSnapshot.files ?? []).map((f) => f.path));
    if (managedPaths.length > 0 && !activeBaseline) {
      const filesJson = path.join(tempRoot, 'files.json');
      const tempBaseline = path.join(tempRoot, 'baseline.json');
      fs.writeFileSync(filesJson, `${JSON.stringify([...new Set(managedPaths)], null, 2)}\n`, 'utf8');
      executeCommand(repoRoot, [managed, 'snapshot', '--cwd', repoRoot, '--files-json', filesJson, '--out', tempBaseline]);
      verifyDelegatedBaselineMatchesPlan(repoRoot, tempBaseline, managedPaths, plan.targetBaseline);
      activeBaseline = tempBaseline;
    }

    for (const action of actions) {
      if (MANIFEST_ACTIONS.has(action.action)) {
        const mRes = executeManifestAction(repoRoot, action, plan.targetBaseline[action.path]);
        results.push(mRes);
        if (mRes.status !== 'preserved' && mRes.status !== 'noop') {
          markAgentFileWritten(action.path);
        }
      } else if (action.action === 'dep-install') {
        if (action.policy === 'no-install' || action.effect === 'skip') {
          installState = {
            path: action.path,
            presetId: action.presetId,
            packageManager: action.packageManager,
            command: action.command,
            packages: action.packages,
            policy: 'no-install',
            status: 'skipped',
            ran: false,
            attempts: 0,
            exit: null,
            timedOut: false,
            residualFiles: [],
            rollbackClaim: false,
            partialWritePossible: false
          };
          results.push({ path: action.path, action: action.action, status: 'skipped', policy: 'no-install' });
        } else {
          const beforeSnap = snapshotDepArtifacts(repoRoot);
          const maxAttempts = 1 + (action.retries ?? 0);
          let attempts = 0;
          let lastProc = null;
          for (let i = 0; i < maxAttempts; i += 1) {
            attempts += 1;
            lastProc = spawnTool(action.bin, action.argv, { cwd: repoRoot, timeout: TOOL_TIMEOUT_MS });
            if (!lastProc.timedOut && !lastProc.spawnError && lastProc.exit === 0) break;
          }
          const ok = Boolean(lastProc && !lastProc.timedOut && !lastProc.spawnError && lastProc.exit === 0);
          const diff = diffDepArtifacts(repoRoot, beforeSnap);
          const residualFiles = diff.files;
          for (const rel of residualFiles) {
            if (snapshotKnownFiles.has(rel)) {
              agentWrites.set(rel, sampleAgentWriteState(repoRoot, rel));
            }
          }
          const residualScanIncomplete = !ok && diff.incomplete;
          const detail = lastProc
            ? (lastProc.stderr || lastProc.stdout || lastProc.spawnError || (lastProc.timedOut ? `超时（${TOOL_TIMEOUT_MS} ms）` : '')).trim().slice(-2000)
            : '';
          installState = {
            path: action.path,
            presetId: action.presetId,
            packageManager: action.packageManager,
            command: action.command,
            packages: action.packages,
            policy: 'run',
            status: ok ? 'installed' : 'failed',
            ran: true,
            attempts,
            exit: lastProc?.exit ?? null,
            timedOut: Boolean(lastProc?.timedOut),
            ...(lastProc?.spawnError ? { spawnError: lastProc.spawnError } : {}),
            ...(!ok ? { detail: detail || '依赖安装命令返回非零退出码' } : {}),
            residualFiles,
            ...(residualScanIncomplete ? { residualScanIncomplete: true } : {}),
            rollbackClaim: false,
            partialWritePossible: !ok
          };
          results.push({
            path: action.path,
            action: action.action,
            status: installState.status,
            attempts,
            ...(residualFiles.length > 0 ? { residualFiles } : {}),
            ...(residualScanIncomplete ? { residualScanIncomplete: true } : {})
          });
        }
      } else if (action.action === 'callable-check') {
        if (installState && installState.policy === 'run' && installState.status === 'failed') {
          const reason = 'dep-install 未成功，禁止将对应配方槽判为 wired';
          callableResults[action.tool] = {
            tool: action.tool,
            command: action.command,
            ran: false,
            exit: null,
            timedOut: false,
            ok: false,
            decides: action.decides,
            reason
          };
          results.push({ path: action.path, action: action.action, tool: action.tool, status: 'install-failed', ok: false, decides: action.decides });
        } else {
          const callableSpawnOpts = action.tool === 'pytest'
            ? {
                cwd: repoRoot,
                timeout: 60_000,
                extraEnv: { PYTEST_DISABLE_PLUGIN_AUTOLOAD: '1', PYTEST_ADDOPTS: '--noconftest -o addopts=' },
                stripEnv: ['PYTEST_PLUGINS']
              }
            : { cwd: repoRoot, timeout: 60_000 };
          const proc = spawnTool(action.bin, action.argv, callableSpawnOpts);
          const ok = !proc.timedOut && !proc.spawnError && proc.exit === action.expectExit;
          const detail = (proc.stderr || proc.stdout || proc.spawnError || (proc.timedOut ? '可调用核验超时' : '')).trim().slice(-1000);
          callableResults[action.tool] = {
            tool: action.tool,
            command: action.command,
            ran: true,
            exit: proc.exit,
            timedOut: proc.timedOut,
            ok,
            decides: action.decides,
            ...(proc.spawnError ? { spawnError: proc.spawnError } : {}),
            ...(!ok ? { detail: detail || `可调用核验退出码 ${proc.exit}` } : {})
          };
          results.push({ path: action.path, action: action.action, tool: action.tool, status: ok ? 'wired' : 'install-failed', ok, decides: action.decides });
        }
      } else if (action.action === 'baseline-check') {
        const curSlots = ensureResolvedSlots();
        const slotWired = curSlots ? curSlots[action.slot]?.state === 'wired' : true;
        if (action.effect === 'skip') {
          baselineResults[action.slot] = {
            slot: action.slot,
            command: action.command,
            ran: false,
            exit: null,
            timedOut: false,
            status: 'not-run',
            reason: action.skipReason
          };
          results.push({ path: action.path, action: action.action, slot: action.slot, status: 'not-run', reason: action.skipReason });
        } else if (!slotWired) {
          const reason = installState?.status === 'failed'
            ? 'dep-install 失败导致工具未就绪，跳过只读基线检查'
            : '可调用核验未通过，跳过只读基线检查';
          baselineResults[action.slot] = {
            slot: action.slot,
            command: action.command,
            ran: false,
            exit: null,
            timedOut: false,
            status: 'not-run',
            reason
          };
          results.push({ path: action.path, action: action.action, slot: action.slot, status: 'not-run', reason });
        } else {
          const proc = spawnTool(action.bin, action.argv, { cwd: repoRoot, timeout: TOOL_TIMEOUT_MS });
          const classified = classifyBaselineOutcome(action, proc);
          baselineResults[action.slot] = {
            slot: action.slot,
            command: action.command,
            ran: true,
            exit: proc.exit,
            timedOut: proc.timedOut,
            ...(proc.spawnError ? { spawnError: proc.spawnError } : {}),
            status: classified.status,
            ...(classified.summaryTag ? { summaryTag: classified.summaryTag } : {}),
            ...(classified.detail ? { detail: classified.detail } : {})
          };
          results.push({
            path: action.path,
            action: action.action,
            slot: action.slot,
            status: classified.status,
            exit: proc.exit,
            ...(classified.summaryTag ? { summaryTag: classified.summaryTag } : {})
          });
        }
      } else if (action.action === 'managed-block-write') {
        const curSlots = ensureResolvedSlots();
        const effectiveAction = plan.conditional && curSlots
          ? materializeManagedAction(action, plan.conditional, curSlots)
          : action;
        const spec = path.join(tempRoot, `spec-${results.length}.json`);
        fs.writeFileSync(
          spec,
          `${JSON.stringify({ path: effectiveAction.path, block: effectiveAction.block, template: effectiveAction.template, replacements: effectiveAction.replacements }, null, 2)}\n`,
          'utf8'
        );
        const output = executeCommand(repoRoot, [managed, 'write', '--cwd', repoRoot, '--baseline', activeBaseline, '--spec', spec]);
        let parsed;
        try { parsed = JSON.parse(output); } catch { parsed = { status: 'written' }; }
        const writtenStatus = parsed.status ?? 'written';
        if (writtenStatus !== 'noop') markAgentFileWritten(action.path);
        results.push({ path: action.path, action: action.action, status: writtenStatus });
      } else if (isArtifactsRegisterAction(action)) {
        const curSlots = ensureResolvedSlots();
        const resolvedCommands = curSlots ? buildCommandsFromSlots(curSlots) : null;
        const regRes = executeArtifactsRegisterAction(repoRoot, action, plan.targetBaseline[action.path], {
          resolvedCommands,
          sampleArtifactStateFn: sampleArtifactState
        });
        if (regRes.status !== 'noop') markAgentFileWritten(action.path);
        results.push({
          path: action.path,
          action: action.action,
          status: regRes.status,
          addedSection3Keys: regRes.addedSection3Keys,
          skippedSection3Keys: regRes.skippedSection3Keys
        });
      } else if (action.action === 'seed-copy-if-absent') {
        const expectedEntry = plan.targetBaseline[action.path];
        const { abs, stat } = resolveSafeRepoTarget(repoRoot, action.path, { expectedKind: 'file' });
        if (expectedEntry?.exists) {
          if (!stat) throw new CliError(EXIT.ERROR, `TARGET_BASELINE_DRIFT_BLOCKED: 种子目标在执行期间消失：${action.path}`);
          results.push({ path: action.path, action: action.action, status: 'preserved' });
        } else if (stat) {
          throw new CliError(EXIT.ERROR, `TARGET_BASELINE_DRIFT_BLOCKED: 种子目标在执行期间意外出现：${action.path}`);
        } else {
          const bundled = resolveBundledTemplate(action.source, { recipes: selectedRecipes });
          fs.mkdirSync(path.dirname(abs), { recursive: true });
          resolveSafeRepoTarget(repoRoot, action.path, { expectedKind: 'file' });
          try {
            fs.copyFileSync(bundled.abs, abs, fs.constants.COPYFILE_EXCL);
          } catch (err) {
            if (err?.code === 'EEXIST') {
              throw new CliError(EXIT.ERROR, `TARGET_CONCURRENT_WRITE_BLOCKED: 种子目标并发创建，拒绝覆盖：${action.path}`);
            }
            throw err;
          }
          if (action.mode && process.platform !== 'win32') {
            fs.chmodSync(abs, Number.parseInt(action.mode, 8));
          }
          markAgentFileWritten(action.path);
          results.push({ path: action.path, action: action.action, status: 'created', ...(action.mode ? { mode: action.mode } : {}) });
        }
      } else if (action.action === 'directory-create-if-absent') {
        const expectedEntry = plan.targetBaseline[action.path];
        const { abs, stat } = resolveSafeRepoTarget(repoRoot, action.path, { expectedKind: 'directory' });
        if (expectedEntry?.exists) {
          if (!stat) throw new CliError(EXIT.ERROR, `TARGET_BASELINE_DRIFT_BLOCKED: 目录目标在执行期间消失：${action.path}`);
          results.push({ path: action.path, action: action.action, status: 'preserved' });
        } else if (stat) {
          throw new CliError(EXIT.ERROR, `TARGET_BASELINE_DRIFT_BLOCKED: 目录目标在执行期间意外出现：${action.path}`);
        } else {
          fs.mkdirSync(abs, { recursive: true });
          agentCreatedDirs.add(action.path);
          for (const dirRel of collectParentRelDirs(action.path)) {
            agentCreatedDirs.add(dirRel);
          }
          results.push({ path: action.path, action: action.action, status: 'created' });
        }
      } else if (action.action === 'changelog-init-if-absent') {
        const expectedEntry = plan.targetBaseline[action.path];
        const { stat } = resolveSafeRepoTarget(repoRoot, action.path, { expectedKind: 'file' });
        if (expectedEntry?.exists) {
          if (!stat) throw new CliError(EXIT.ERROR, `TARGET_BASELINE_DRIFT_BLOCKED: CHANGELOG 目标在执行期间消失：${action.path}`);
          results.push({ path: action.path, action: action.action, status: 'preserved' });
        } else if (stat) {
          throw new CliError(EXIT.ERROR, `TARGET_BASELINE_DRIFT_BLOCKED: CHANGELOG 目标在执行期间意外出现：${action.path}`);
        } else {
          const bundled = resolveBundledTemplate(BUNDLED_CHANGELOG_SCRIPT);
          const child = spawnSync(process.execPath, [bundled.abs, 'init', '--cwd', repoRoot], {
            cwd: repoRoot,
            encoding: 'utf8',
            windowsHide: true
          });
          if (child.error) {
            throw new CliError(EXIT.ERROR, `无法运行随包 CHANGELOG 工具：${child.error.message}`);
          }
          const parsed = extractTrailingJson(child.stdout);
          if (child.status === 0 && parsed?.status === 'created') {
            const after = resolveSafeRepoTarget(repoRoot, action.path, { expectedKind: 'file' });
            if (!after.stat) throw new CliError(EXIT.ERROR, 'CHANGELOG 初始化报告 created 但文件不存在');
            markAgentFileWritten(action.path);
            results.push({ path: action.path, action: action.action, status: 'created' });
          } else if (child.status === 1 && parsed?.status === 'exists-kept') {
            throw new CliError(EXIT.ERROR, `TARGET_CONCURRENT_WRITE_BLOCKED: CHANGELOG 在初始化前被并发创建：${action.path}`);
          } else {
            throw new CliError(EXIT.ERROR, child.stderr.trim() || child.stdout.trim() || 'CHANGELOG 初始化失败');
          }
        }
      } else if (action.action === 'git-config-set') {
        // 写站点重新核对两种口径。只处理经批准的未设置状态；新增第三值绝不替换。
        const { live, effective } = assertHooksPathUnchanged(repoRoot, action);
        if (effective === action.value) {
          results.push({ path: action.path, action: action.action, status: 'already-set' });
        } else {
          if (live !== null || action.current !== null || effective !== null || action.effectiveCurrent !== null) {
            throw new CliError(EXIT.ERROR, `TARGET_BASELINE_DRIFT_BLOCKED: 写入前 ${action.key} 不再是批准的未设置状态，不覆盖第三值`);
          }
          const written = runGit(repoRoot, ['config', '--local', '--no-includes', '--add', action.key, action.value]);
          if (written.error || written.exit !== 0) {
            throw new CliError(EXIT.ERROR, `写入本地 ${action.key} 失败：${written.error ?? `git 退出码 ${written.exit}`} ${written.stderr.trim()}`.trim());
          }
          hooksSetWritten = true;
          const directValues = runGit(repoRoot, ['config', '--local', '--no-includes', '--null', '--get-all', action.key]);
          const after = readEffectiveHooksPath(repoRoot).value;
          if (directValues.error || directValues.exit !== 0 || directValues.stdout !== `${action.value}\0` || after !== action.value) {
            throw new CliError(EXIT.ERROR, `写入后 ${action.key} 不是唯一的直接本地值「${action.value}」或有效值发生第三值冲突；未覆盖外部配置，请人工核对`);
          }
          results.push({ path: action.path, action: action.action, status: 'set' });
        }
      } else if (action.action === 'chmod-exec') {
        // 硬链接会把权限变更扩散到仓外名称；计划为 no-op 时也必须先核对批准的权限状态。
        const { abs, stat } = resolveSafeRepoTarget(repoRoot, action.path, { expectedKind: 'file' });
        if (!stat) throw new CliError(EXIT.ERROR, `TARGET_BASELINE_DRIFT_BLOCKED: 可执行位目标在执行期间消失：${action.path}`);
        if (stat.nlink !== 1) {
          throw new CliError(EXIT.UNSAFE, `UNSAFE_MULTIPLY_LINKED_HOOK: ${action.path} 有 ${stat.nlink} 个硬链接，拒绝接受或修改其权限`);
        }
        const live = stat.mode & 0o777;
        const liveText = octal3(live);
        const expectedCurrent = action.current === null ? '644' : action.current;
        if (action.effect === 'noop') {
          if (liveText !== action.current || !hasExecBits(live)) {
            throw new CliError(EXIT.ERROR, `TARGET_BASELINE_DRIFT_BLOCKED: ${action.path} 的权限自出计划后变了（批准 ${action.current}，现在 ${liveText}），不执行计划 no-op`);
          }
          results.push({ path: action.path, action: action.action, status: 'already-set', mode: liveText });
        } else if (liveText === action.mode && hasExecBits(live)) {
          results.push({ path: action.path, action: action.action, status: 'already-set', mode: liveText });
        } else {
          if (liveText !== expectedCurrent) {
            throw new CliError(EXIT.ERROR, `TARGET_BASELINE_DRIFT_BLOCKED: ${action.path} 的权限自出计划后变了（批准 ${expectedCurrent}，现在 ${liveText}），不 chmod`);
          }
          fs.chmodSync(abs, live | 0o111);
          markAgentFileWritten(action.path);
          const after = fs.lstatSync(abs).mode & 0o777;
          if (!hasExecBits(after) || octal3(after) !== action.mode) {
            throw new CliError(EXIT.ERROR, `chmod 后 ${action.path} 的权限位是 ${octal3(after)}，与计划的 ${action.mode} 不一致`);
          }
          results.push({ path: action.path, action: action.action, status: 'set', mode: octal3(after) });
        }
      }
    }
    succeeded = true;
  } catch (err) {
    let rollbackExtra = '';
    if (rollbackSnapshot) {
      try {
        const partialRollback = recordAgentPostState(rollbackSnapshot, {
          repoRoot,
          results,
          installState,
          agentWrites,
          agentCreatedDirs,
          hooksWriteState: { writtenValue: hooksSetWritten ? '.githooks' : null }
        });
        const rollbackTemp = path.join(tempRoot, 'rollback.json');
        writeRollbackOutputFile(rollbackTemp, partialRollback);
        if (activeRollbackOut) {
          writeRollbackOutputFile(activeRollbackOut, partialRollback);
          rollbackExtra = `\n回滚快照：${activeRollbackOut}\n内部回滚副本：${rollbackTemp}`;
        } else {
          rollbackExtra = `\n回滚快照：${rollbackTemp}`;
        }
      } catch {
        rollbackExtra = '';
      }
    }
    const doneSummary = results.length > 0 ? results.map((item) => `${item.path}(${item.action}:${item.status})`).join(', ') : '无';
    const message = `${err instanceof Error ? err.message : String(err)}\n已完成动作：${doneSummary}\n恢复证据目录：${tempRoot}${rollbackExtra}`;
    throw new CliError(err instanceof CliError ? err.code : EXIT.ERROR, message);
  } finally {
    if (succeeded && (activeBaselineInput || managedPaths.length === 0)) fs.rmSync(tempRoot, { recursive: true, force: true });
  }
  const returnedBaseline = managedPaths.length > 0 && !activeBaselineInput
    ? retainInternalBaseline(repoRoot, plan.planFp, activeBaseline)
    : null;
  if (returnedBaseline && returnedBaseline !== activeBaseline) {
    try { fs.rmSync(tempRoot, { recursive: true, force: true }); } catch { /* 内部基线已持久化到稳定路径 */ }
  }

  ensureResolvedSlots();
  const provision = needsExecutionRecord
    ? {
        ...(installState ? { install: installState } : {}),
        callable: callableResults,
        baseline: baselineResults
      }
    : null;
  const degraded = Boolean(
    (installState && installState.policy === 'run' && installState.status === 'failed') ||
    Object.values(callableResults).some((item) => !item.ok)
  );
  const executionPayload = {
    schema: EXECUTION_SCHEMA,
    status: 'applied',
    ...(needsExecutionRecord || activeExecutionOut ? { repoRoot } : {}),
    planFp: plan.planFp,
    ...(returnedBaseline ? { baselinePath: returnedBaseline } : {}),
    ...(resolvedSlots ? { resolvedSlots } : {}),
    ...(provision ? { provision, degraded } : {}),
    actions: results
  };
  if (activeRollbackOut && rollbackSnapshot) {
    const finalRollback = recordAgentPostState(rollbackSnapshot, {
      repoRoot,
      results,
      installState,
      agentWrites,
      agentCreatedDirs,
      hooksWriteState: { writtenValue: hooksSetWritten ? '.githooks' : null }
    });
    writeRollbackOutputFile(activeRollbackOut, finalRollback);
    executionPayload.rollbackPath = activeRollbackOut;
  }
  const retainedExecPath = needsExecutionRecord ? retainInternalExecution(repoRoot, plan.planFp, executionPayload) : null;
  if (activeExecutionOut) {
    writeExecutionOutputFile(activeExecutionOut, executionPayload);
    executionPayload.executionPath = activeExecutionOut;
  } else if (retainedExecPath) {
    executionPayload.executionPath = retainedExecPath;
  } else if (needsExecutionRecord) {
    const fallbackDir = makeTempDir('lazypack-setup-exec-out-');
    const fallbackExec = path.join(fallbackDir, 'execution.json');
    writeExecutionOutputFile(fallbackExec, executionPayload);
    executionPayload.executionPath = fallbackExec;
  }
  return executionPayload;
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
      const isRecoverableInstallFail =
        fact.value.state === 'install-failed' &&
        fact.value.source === 'preset' &&
        fact.value.reason === 'install-error' &&
        (recordedCommand === null || recordedCommand === scanCommand || sameScriptInvocation(recordedCommand, scanCommand));
      if (!isRecoverableInstallFail) {
        const recorded = recordedCommand === null ? '' : `（Hook 里记的是「${recordedCommand}」，状态 ${fact.value.status}）`;
        conflicts.push(
          `槽 ${slot.slot}：Hook 记录为未接线${recorded}，本轮扫描却找到「${scanCommand}」`
        );
      }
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
    // origin 为 none 时保留扫描槽的 reason（若来自可恢复的 install-failed 扫描脚本，标记为可重试恢复）；有命令的槽没有 reason。
    if (origin === 'existing') delete merged.reason;
    else if (!merged.reason) merged.reason = 'install-failed-recovery';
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

export function coversForActions(actions) {
  const covers = ['gate-slots'];
  if (actions.some((action) => MANIFEST_ACTIONS.has(action.action))) covers.push('manifest');
  if (actions.some((action) => action.action === 'dep-install')) covers.push('dep-install');
  if (actions.some((action) => action.action === 'callable-check')) covers.push('callable-check');
  if (actions.some((action) => action.action === 'baseline-check')) covers.push('baseline-check');
  if (actions.some((action) => action.action === 'managed-block-write')) covers.push('managed-blocks');
  if (actions.some((action) => isArtifactsRegisterAction(action))) covers.push('artifacts-register');
  if (actions.some((action) => SEED_ACTIONS.has(action.action))) covers.push('seeds');
  if (actions.some((action) => ACTIVATION_ACTIONS.has(action.action))) covers.push('hook-activation');
  return covers;
}

export function buildPlan({ cwd, factsFile, answersFile, readbackFile = null }) {
  const repoRoot = realRepoRoot(cwd);
  validateFactsFile(factsFile);
  validateAnswers(answersFile);
  if (readbackFile !== null) validateReadbackFile(readbackFile);

  const factsScope = factsFile.scope ?? 'full';
  const factsCovers = Array.isArray(factsFile.covers) ? factsFile.covers : [4];
  const isLegacyCommandsOnly = factsScope === 'full' && canonicalJson(factsCovers) === canonicalJson([4]);

  // 不信任事实文件里 facts 段自称的内容：先看它与自带的 machineFp 是否自洽，再重扫比对。
  const currentFacts = isLegacyCommandsOnly
    ? scanExistingCommands(repoRoot)
    : buildFactsFileWithProbes(repoRoot, {
        scope: factsScope,
        items: factsCovers,
        scanExistingCommandsFn: scanExistingCommands
      }).facts;
  const currentFp = digest(currentFacts);
  if (digest(factsFile.facts) !== factsFile.machineFp) {
    throw new CliError(EXIT.ERROR, '事实文件的 facts 段与它自带的 machineFp 不一致，文件被改动过。请重新运行 scan');
  }
  if (currentFp !== factsFile.machineFp) {
    const changes = describeFactChanges(factsFile.facts, currentFacts);
    throw new CliError(
      EXIT.STALE,
      `目标仓的既有机器事实自上次 scan 以来变了（machineFp 不一致），不出计划：\n  ${changes.join('\n  ') || '（无法定位到具体条目）'}\n请重新运行 scan。`
    );
  }

  const commandFacts = currentFacts.filter((fact) => fact.kind === 'existing-command');
  const allFactIds = new Set(currentFacts.map((fact) => fact.id));
  const commandFactIds = new Set(commandFacts.map((fact) => fact.id));
  validateJudgments(factsFile.judgments, allFactIds, commandFactIds);
  const judgments = [...factsFile.judgments].sort((a, b) => compareCodePoints(a.id, b.id));
  const { slots, unassigned } = assignSlots(commandFacts, judgments);
  const commandsFactsFp = digest(commandFacts);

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
  const setupActions = buildSetupActions({ cwd: repoRoot, answers: answersFile, plannedSlots });
  const covers = coversForActions(setupActions.actions);
  const finalSlots = setupActions.slots ?? plannedSlots;
  const artifactsSection3Items = setupActions.actions
    .filter((action) => isArtifactsRegisterAction(action) && !action.section3BlockedReason)
    .flatMap((action) => action.section3Entries.map((entry) => `artifacts-section3:${entry.key}`));
  const aiItems = [...usedJudgmentIds, ...artifactsSection3Items];

  const plan = {
    schema: PLAN_SCHEMA,
    repoRoot,
    factsFp: currentFp,
    ...(!isLegacyCommandsOnly ? { factsScope, factsCovers, commandsFactsFp } : {}),
    ...(setupActions.postManifestFactsFp ? { postManifestFactsFp: setupActions.postManifestFactsFp } : {}),
    judgmentsFp: digest(judgments),
    answersFp: digest(answersFile),
    answersOrigin: answersFile.origin,
    docPlanFp: null,
    covers,
    readbackFp,
    hooks,
    slots: finalSlots,
    unassigned,
    aiItems,
    paused: setupActions.paused,
    ...(setupActions.recipes.length > 0 ? { recipes: setupActions.recipes } : {}),
    ...(setupActions.conditional ? { conditional: setupActions.conditional } : {}),
    actions: setupActions.actions,
    targetBaseline: setupActions.targetBaseline
  };
  plan.planFp = digest(plan);
  return plan;
}

// ---------------------------------------------------------------------------
// verify：最终核验与验证结果文件（第 5 步第 8 项与末尾的最终产物检查，lazypack-result/1）
// ---------------------------------------------------------------------------

/** 跑一项核验子进程，统一收集退出码、超时与输出。 */
function runCheck(command, argv, { cwd, timeout, maxBuffer = 32 * 1024 * 1024 }) {
  const proc = spawnSync(command, argv, { cwd, encoding: 'utf8', windowsHide: true, timeout, maxBuffer });
  return normalizeSpawnResult(proc);
}

/**
 * 四槽输出证据只接受模板的真实 Running、结果、复用、跳过与阻断记录。
 * git hook run 把 Hook 的 stdout 转到 stderr，所以两路合起来查。
 */
export function slotRuntimeEvidence(output) {
  const tagged = output.split(/\r?\n/).filter((line) => line.includes('[lazypack]'));
  return SLOTS.map((slot) => {
    const alternatives = [
      `Running ${slot}: \\S.*`,
      `${slot} check (?:passed\\.|failed!)`,
      `${slot}: reused aggregate result from (?:format|lint|type|test) \\((?:passed|failed)\\)`,
      `${slot}: skipped \\(.+\\)`,
      `${slot}: blocked \\(.+\\)`,
      `${slot}: wired status but command is empty or whitespace only!`,
      `${slot}: invalid status \\(.+\\), failing closed\\.`
    ].join('|');
    const pattern = new RegExp(`^(?:\\S+ )?\\[lazypack\\] (?:${alternatives})$`);
    const lines = tagged.filter((line) => pattern.test(line.trimEnd()));
    return { slot, reached: lines.length > 0, lines: lines.slice(0, 20) };
  });
}

export function recordHookRun(repoRoot, proc) {
  const runtimeEvidence = slotRuntimeEvidence(`${proc.stdout}\n${proc.stderr}`);
  const invocation = runtimeEvidence.some((slot) => slot.reached) ? 'verified' : 'unverified';
  const gate = proc.exit === 0
    ? runtimeEvidence.every((slot) => slot.reached) ? 'passed' : 'unverified'
    : invocation === 'verified' ? 'failed' : 'unverified';
  const diagnostic = (proc.stderr || proc.stdout || proc.spawnError || '').trim();
  return {
    runtimeEvidence,
    check: {
      id: CHECK_IDS.HOOK_RUNTIME,
      command: 'git hook run pre-commit',
      cwd: repoRoot,
      expectExit: 0,
      exit: proc.exit,
      ran: true,
      timedOut: proc.timedOut,
      status: gate,
      invocation,
      gate,
      ...(proc.exit !== 0 || proc.spawnError || proc.timedOut
        ? { detail: proc.timedOut ? `超过 ${HOOK_RUN_TIMEOUT_MS} ms 未结束，按失败记${diagnostic ? `：${diagnostic}` : ''}` : diagnostic || 'Git 调用失败且无诊断输出' }
        : {})
    }
  };
}

export function checkStatusCounts(checks) {
  const ran = checks.filter((check) => check.ran);
  return {
    passed: ran.filter((check) => check.status === 'passed').length,
    failed: ran.filter((check) => check.status === 'failed').length,
    unverified: ran.filter((check) => check.status === 'unverified').length,
    notRun: checks.length - ran.length
  };
}

/** Hook 写入动作里四槽的最终状态、命令与出处三段式；Hook 没有出处行（仅既有命令）时 provenance 为 null。 */
function hookSlotsFromAction(hookAction) {
  const replacements = hookAction.replacements;
  const provenanceLine = Object.hasOwn(replacements, '__PRESET_PROVENANCE_LINE__') ? replacements.__PRESET_PROVENANCE_LINE__ : null;
  return SLOTS.map((slot) => {
    const upper = slot.toUpperCase();
    const provenance = provenanceLine === null ? null : new RegExp(`(?:^| )${slot}=(\\S+)`).exec(provenanceLine)?.[1] ?? null;
    return {
      slot,
      state: replacements[`__${upper}_STATUS__`],
      command: (replacements[`__${upper}_CMD__`] ?? '').split("'\\''").join("'"),
      provenance
    };
  });
}

/** 不看 execute 的自述（非工具执行项），直接从盘面与 Git 配置或执行记录核对每个动作的落盘终态。 */
function inspectActionEndState(repoRoot, action, baselineEntry, ctx = {}) {
  const entry = { action: action.action, path: action.path, effect: action.effect ?? null };
  const outcome = (status, ok, evidence) => ({ ...entry, status, ok, ...(evidence ? { evidence } : {}) });
  try {
    if (MANIFEST_ACTIONS.has(action.action)) {
      const installRec = ctx.execution?.provision?.install ?? null;
      const depInstallRan = Boolean(installRec && installRec.policy === 'run' && installRec.attempts > 0);
      const depInstallTarget = installRec?.path ?? null;
      const res = inspectManifestActionEndState(repoRoot, action, baselineEntry, { depInstallRan, depInstallTarget });
      return outcome(res.status, res.ok, res.evidence);
    }
    if (action.action === 'dep-install') {
      const rec = ctx.execution?.provision?.install ?? null;
      if (!rec) return outcome('not-executed', false, { reason: '缺少执行记录 --execution（且无内部保留执行记录）' });
      if (action.policy === 'no-install') {
        const ok = rec.policy === 'no-install' && rec.status === 'skipped';
        return outcome(rec.status, ok, { policy: 'no-install' });
      }
      const ok = rec.status === 'installed';
      return outcome(rec.status, ok, {
        attempts: rec.attempts,
        exit: rec.exit,
        timedOut: rec.timedOut,
        residualFiles: rec.residualFiles ?? [],
        rollbackClaim: rec.rollbackClaim ?? false,
        partialWritePossible: rec.partialWritePossible ?? !ok,
        ...(rec.detail ? { detail: rec.detail } : {})
      });
    }
    if (action.action === 'callable-check') {
      const rec = ctx.execution?.provision?.callable?.[action.tool] ?? null;
      if (!rec) return outcome('not-executed', false, { tool: action.tool, reason: '缺少执行记录 --execution' });
      const ok = rec.ok === true;
      return outcome(ok ? 'wired' : 'install-failed', ok, {
        tool: action.tool,
        ran: rec.ran,
        exit: rec.exit,
        timedOut: rec.timedOut,
        decides: rec.decides,
        ...(rec.reason ? { reason: rec.reason } : {}),
        ...(rec.detail ? { detail: rec.detail } : {})
      });
    }
    if (action.action === 'baseline-check') {
      const rec = ctx.execution?.provision?.baseline?.[action.slot] ?? null;
      if (!rec) return outcome('not-executed', false, { slot: action.slot, reason: '缺少执行记录 --execution' });
      if (action.effect === 'skip') {
        const ok = rec.status === 'not-run' && !rec.ran;
        return outcome(rec.status, ok, { slot: action.slot, ...(rec.reason ? { reason: rec.reason } : {}) });
      }
      if (!rec.ran && rec.status === 'not-run') {
        const callableRec = Object.values(ctx.execution?.provision?.callable ?? {}).find((item) => Array.isArray(item?.decides) && item.decides.includes(action.slot));
        const expectedSkip = Boolean(callableRec && !callableRec.ok);
        return outcome('not-run', expectedSkip, { slot: action.slot, ...(rec.reason ? { reason: rec.reason } : {}) });
      }
      const ok = rec.ran && !rec.timedOut && !rec.spawnError && rec.exit !== null;
      return outcome(rec.status, ok, {
        slot: action.slot,
        exit: rec.exit,
        timedOut: rec.timedOut,
        ...(rec.summaryTag ? { summaryTag: rec.summaryTag } : {}),
        ...(rec.detail ? { detail: rec.detail } : {})
      });
    }

    const { abs, stat } = resolveSafeRepoTarget(repoRoot, action.path, { expectedKind: expectedKindForAction(action) });
    switch (action.action) {
      case 'managed-block-write': {
        const ok = managedActionApplied(repoRoot, action, baselineEntry);
        return outcome(ok ? 'applied' : 'mismatch', ok);
      }
      case 'artifacts-register-write': {
        const resolvedCommands = ctx.execution?.resolvedSlots ? buildCommandsFromSlots(ctx.execution.resolvedSlots) : null;
        const res = inspectArtifactsRegisterEndState(repoRoot, action, baselineEntry, {
          resolvedCommands,
          sampleArtifactStateFn: sampleArtifactState
        });
        return outcome(res.status, res.ok, res.evidence ?? (res.reason ? { reason: res.reason } : undefined));
      }
      case 'seed-copy-if-absent': {
        if (!stat?.isFile()) return outcome('absent', false);
        const matchesSource = sha256Hex(fs.readFileSync(abs)) === action.sourceSha256;
        if (action.effect === 'create' && action.mode && process.platform !== 'win32') {
          const actualMode = octal3(stat.mode & 0o777);
          const expectedMode = action.mode.slice(-3);
          const modeMatches = actualMode === expectedMode;
          const ok = matchesSource && modeMatches;
          return outcome(ok ? 'present' : !matchesSource ? 'mismatch' : 'mode-mismatch', ok, {
            matchesSource,
            mode: actualMode,
            expectedMode: action.mode
          });
        }
        const ok = action.effect === 'create' ? matchesSource : true;
        return outcome(ok ? 'present' : 'mismatch', ok, { matchesSource });
      }
      case 'directory-create-if-absent':
        return stat?.isDirectory() ? outcome('present', true) : outcome('absent', false);
      case 'changelog-init-if-absent':
        return stat?.isFile() ? outcome('present', true) : outcome('absent', false);
      case 'git-config-set': {
        const current = readEffectiveHooksPath(repoRoot).value;
        const local = readLocalHooksPath(repoRoot).value;
        const status = current === action.value ? 'set' : current === null ? 'unset' : 'different';
        const localApproved = local === action.current || local === action.value;
        return outcome(status, status === 'set' && localApproved, { current, local });
      }
      case 'chmod-exec': {
        if (!stat?.isFile()) return outcome('absent', false);
        const mode = stat.mode & 0o777;
        if (stat.nlink !== 1) return outcome('multiply-linked', false, { mode: octal3(mode) });
        const expectedMode = action.effect === 'noop' ? action.current : action.mode;
        const ok = hasExecBits(mode) && octal3(mode) === expectedMode;
        return outcome(ok ? 'executable' : hasExecBits(mode) ? 'mode-mismatch' : 'not-executable', ok, { mode: octal3(mode) });
      }
      default:
        return outcome('unknown', false);
    }
  } catch (err) {
    return outcome('error', false, { error: err instanceof Error ? err.message : String(err) });
  }
}

/**
 * 最终核验（只读目标仓）。核验各自记录命令、退出码、未运行原因与失败诊断：
 *   1. managed-blocks：委托 managed_blocks.mjs verify，只认 execute 用过的那一份写前基线；
 *   2. hook-static：委托 verify_hook_install.mjs，含 core.hooksPath 路由、POSIX 执行位与静态字节验收；
 *   3. hook-runtime：默认不跑；本轮确有 Hook 变更且 --hook-run authorized 时才经 git hook run 实跑并记录四槽证据；
 *   4. Step 5.1–5.4 执行记录：核对 --execution（或内部保留执行记录）中的依赖安装、可调用核验、只读基线与条件物化。
 * 已运行的核验失败、必需核验缺输入或任一动作终态不符 → blocked；运行时未验证 → partial。
 */
export function verifyPlan({ cwd, plan, baselinePath = null, executionPath = null, hookRun = 'never' }) {
  const repoRoot = realRepoRoot(cwd);
  assertPlanIntegrity(plan);
  if (plan.repoRoot !== repoRoot) {
    throw new CliError(EXIT.ERROR, `PLAN_TARGET_BLOCKED: 计划目标 ${plan.repoRoot} 与当前目标 ${repoRoot} 不一致`);
  }
  if (!HOOK_RUN_MODES.includes(hookRun)) {
    throw new CliError(EXIT.USAGE, `--hook-run 只接受 ${HOOK_RUN_MODES.join(' 或 ')}，收到 ${JSON.stringify(hookRun)}`);
  }
  const selectedRecipes = validatePlanRecipes(plan.recipes);
  validatePlanActions(plan.actions, { recipes: selectedRecipes, conditional: plan.conditional ?? null });
  if (plan.actions.some((action) => ACTIVATION_ACTIONS.has(action.action))) assertGitWorktreeRoot(repoRoot);

  const needsExecution = Boolean(plan.conditional) || plan.actions.some((action) => PROVISION_CMD_ACTIONS.has(action.action));
  let execution = null;
  if (executionPath !== null) {
    const execAbs = resolveExternalExecutionPath(repoRoot, executionPath);
    execution = loadExecutionRecord(repoRoot, execAbs, plan);
  } else if (needsExecution) {
    execution = findRetainedExecution(repoRoot, plan)?.exec ?? null;
  } else if (plan.actions.some((action) => MANIFEST_ACTIONS.has(action.action))) {
    execution = findRetainedExecution(repoRoot, plan)?.exec ?? null;
  }

  const inspectedActions = plan.conditional && execution?.resolvedSlots
    ? plan.actions.map((action) => materializeManagedAction(action, plan.conditional, execution.resolvedSlots))
    : plan.actions;

  const scriptDir = path.dirname(fileURLToPath(import.meta.url));
  const checks = [];
  const notRun = (id, command, reason, { blocking = false, code = null } = {}) => {
    checks.push({ id, command, cwd: repoRoot, expectExit: 0, exit: null, ran: false, timedOut: false, blocking, reason, ...(code ? { code } : {}), status: 'not-run' });
  };

  // 1. 托管块终态：只用 execute 用过的那一份写前基线（original 字节不被写后快照覆盖）。
  const managedPaths = inspectedActions.filter((action) => action.action === 'managed-block-write').map((action) => action.path);
  const baselineAbs = baselinePath === null ? null : resolveExternalBaselinePath(repoRoot, baselinePath);
  const blocksCommand = ['node', 'managed_blocks.mjs', 'verify', '--cwd', repoRoot, '--baseline', baselineAbs ?? '<baseline.json>'].join(' ');
  let baseline = null;
  if (baselineAbs === null) {
    notRun(
      CHECK_IDS.BLOCKS,
      blocksCommand,
      managedPaths.length > 0
        ? '计划含托管块写入动作但未提供写前基线 --baseline；不能用写后快照代替原始基线'
        : '计划不含托管块写入动作，也未提供基线',
      { blocking: managedPaths.length > 0 }
    );
  } else {
    baseline = loadDelegatedBaseline(repoRoot, baselineAbs);
    if (managedPaths.length > 0) assertBaselineOriginMatchesPlan(baseline, managedPaths, plan.targetBaseline);
    const proc = runCheck(process.execPath, [path.join(scriptDir, 'managed_blocks.mjs'), 'verify', '--cwd', repoRoot, '--baseline', baselineAbs], {
      cwd: repoRoot,
      timeout: 120_000
    });
    const parsed = extractTrailingJson(proc.exit === 0 ? proc.stdout : proc.stderr);
    checks.push({
      id: CHECK_IDS.BLOCKS,
      command: blocksCommand,
      cwd: repoRoot,
      expectExit: 0,
      exit: proc.exit,
      ran: true,
      timedOut: proc.timedOut,
      status: proc.exit === 0 ? 'passed' : 'failed',
      files: Object.keys(baseline.files).length,
      failures: Array.isArray(parsed?.failures) && parsed.failures.length > 0
        ? parsed.failures
        : proc.exit === 0
          ? []
          : [{ path: null, code: parsed?.code ?? 'UNPARSEABLE_OUTPUT', reason: parsed?.error ?? (proc.stderr || proc.stdout || proc.spawnError || '无输出').trim() }]
    });
  }

  // 2. Hook 静态验收：计划里有原生 Hook 写入，或本轮基线含 Hook 路径时运行。模式取自写前基线：
  //    基线里 Hook 原本不存在（本轮新建）用 new，否则用 existing；没有基线时按计划动作的 effect。
  const hookAction = inspectedActions.find((action) => action.action === 'managed-block-write' && action.block === HOOK_BLOCK) ?? null;
  const baselineHook = baseline && Object.hasOwn(baseline.files, HOOK_PATH) ? baseline.files[HOOK_PATH] : null;
  const hookInScope = hookAction !== null || Boolean(baselineHook && baselineHook.original !== null);
  const hookMode = baselineHook
    ? (baselineHook.original === null ? 'new' : 'existing')
    : (hookAction === null || hookAction.effect === 'create' ? 'new' : 'existing');
  const staticCommand = `node verify_hook_install.mjs --cwd ${repoRoot} --mode ${hookMode}`;
  if (!hookInScope) {
    notRun(CHECK_IDS.HOOK_STATIC, staticCommand, '计划与基线都不含原生 Hook 写入，不适用');
  } else {
    const proc = runCheck(process.execPath, [path.join(scriptDir, 'verify_hook_install.mjs'), '--cwd', repoRoot, '--mode', hookMode], {
      cwd: repoRoot,
      timeout: 60_000
    });
    const parsed = extractTrailingJson(proc.stdout);
    const passed = proc.exit === 0 && parsed?.ok === true;
    checks.push({
      id: CHECK_IDS.HOOK_STATIC,
      command: staticCommand,
      cwd: repoRoot,
      expectExit: 0,
      exit: proc.exit,
      ran: true,
      timedOut: proc.timedOut,
      status: passed ? 'passed' : 'failed',
      mode: hookMode,
      code: parsed?.code ?? 'UNPARSEABLE_OUTPUT',
      detail: parsed?.description ?? (proc.stderr || proc.stdout || proc.spawnError || '无输出').trim(),
      executableBit: process.platform === 'win32'
        ? 'skipped-windows'
        : passed ? 'verified' : parsed?.code === 'HOOK_NOT_EXECUTABLE' ? 'failed' : 'not-reached'
    });
  }

  // 3. Hook 运行时验证：仅当适用检查通过、命令事实未漂移且没有额外 configured hooks 时才授权实跑。
  const hooksPathAction = inspectedActions.find((action) => action.action === 'git-config-set') ?? null;
  const chmodAction = inspectedActions.find((action) => action.action === 'chmod-exec') ?? null;
  const hookChanged = Boolean(hookAction && (hookAction.effect !== 'noop' || (baselineHook && baselineHook.original === null)));
  const routeChanged = Boolean(hooksPathAction && hooksPathAction.effect !== 'noop');
  const permissionChanged = Boolean(chmodAction && chmodAction.effect !== 'noop');
  const runtimeApplicable = hookInScope && (hookChanged || routeChanged || permissionChanged);
  const runtimeCommand = 'git hook run pre-commit';
  let runtimeEvidence = null;
  const installAction = plan.actions.find((action) => action.action === 'dep-install') ?? null;
  const callableActions = plan.actions.filter((action) => action.action === 'callable-check');
  const provisionInstallReady = !installAction || (
    installAction.policy === 'no-install'
      ? execution?.provision?.install?.policy === 'no-install' && execution?.provision?.install?.status === 'skipped'
      : execution?.provision?.install?.policy === 'run' && execution?.provision?.install?.status === 'installed'
  );
  const provisionCallableReady = callableActions.every((action) => execution?.provision?.callable?.[action.tool]?.ok === true);
  const provisionReady = !needsExecution || Boolean(execution && provisionInstallReady && provisionCallableReady);

  if (!hookInScope) {
    notRun(CHECK_IDS.HOOK_RUNTIME, runtimeCommand, '计划与基线都不含适用的原生 Hook 生效动作，不适用');
  } else if (!runtimeApplicable) {
    notRun(CHECK_IDS.HOOK_RUNTIME, runtimeCommand, '触发条件不满足：本轮未新建或更新 Hook 文件，也未变更 core.hooksPath 或执行权限');
  } else if (hookRun !== 'authorized') {
    notRun(CHECK_IDS.HOOK_RUNTIME, runtimeCommand, '未实跑：Hook 含 not-run 或副作用未知的接线命令时须用户显式安全授权或在隔离环境运行；获授权后带 --hook-run authorized');
  } else if (needsExecution && (!execution || !provisionReady)) {
    notRun(CHECK_IDS.HOOK_RUNTIME, runtimeCommand, 'RUNTIME_PREREQUISITE_FAILED: 缺少或未通过依赖安装与可调用核验，禁止授权实跑 Hook', { blocking: true, code: 'RUNTIME_PREREQUISITE_FAILED' });
  } else if (checks.some((check) => [CHECK_IDS.BLOCKS, CHECK_IDS.HOOK_STATIC].includes(check.id) && (check.blocking || (check.ran && check.status !== 'passed')))) {
    notRun(CHECK_IDS.HOOK_RUNTIME, runtimeCommand, 'RUNTIME_PREREQUISITE_FAILED: managed-blocks 或 hook-static 未通过，禁止实跑', { blocking: true, code: 'RUNTIME_PREREQUISITE_FAILED' });
  } else {
    let refusal = null;
    let refusalCode = null;
    try {
      const expectedFactsFp = plan.postManifestFactsFp ?? plan.commandsFactsFp ?? plan.factsFp;
      if (digest(scanExistingCommands(repoRoot)) !== expectedFactsFp) {
        refusal = 'TARGET_FACTS_DRIFT_BLOCKED: 既有命令定义自计划后变化，禁止按旧计划授权实跑';
        refusalCode = 'TARGET_FACTS_DRIFT_BLOCKED';
      } else {
        const configured = readConfiguredPreCommitCommands(repoRoot);
        if (configured.length > 0) {
          refusal = `UNAPPROVED_CONFIGURED_HOOKS: 有效 pre-commit Hook 列表含 ${configured.length} 条计划外 hook.pre-commit.command，须单独审查授权`;
          refusalCode = 'UNAPPROVED_CONFIGURED_HOOKS';
        } else {
          const direct = readLocalHooksPath(repoRoot).value;
          if (direct !== hooksPathAction?.current && direct !== HOOKS_DIR) {
            refusal = 'RUNTIME_PREREQUISITE_FAILED: 实跑前直接本地 core.hooksPath 出现计划外第三值';
            refusalCode = 'RUNTIME_PREREQUISITE_FAILED';
          } else if (readEffectiveHooksPath(repoRoot).value !== HOOKS_DIR) {
            refusal = 'RUNTIME_PREREQUISITE_FAILED: 实跑前有效 core.hooksPath 不再指向 .githooks';
            refusalCode = 'RUNTIME_PREREQUISITE_FAILED';
          }
        }
      }
    } catch (err) {
      refusal = err instanceof Error ? err.message : String(err);
      refusalCode = 'RUNTIME_PREREQUISITE_FAILED';
    }
    if (refusal) {
      notRun(CHECK_IDS.HOOK_RUNTIME, runtimeCommand, refusal, { blocking: true, code: refusalCode });
    } else {
      const proc = runCheck('git', ['-C', repoRoot, 'hook', 'run', 'pre-commit'], { cwd: repoRoot, timeout: HOOK_RUN_TIMEOUT_MS });
      const recorded = recordHookRun(repoRoot, proc);
      runtimeEvidence = recorded.runtimeEvidence;
      checks.push(recorded.check);
    }
  }

  for (const [recipeId, checkId, target, args] of [
    ['formal-verification', 'formal-static', 'scripts/formal/check-models.mjs', ['--allow-unmodeled']],
    ['property-testing', 'property-static', 'scripts/property/check-properties.mjs', ['--allow-unconfigured']],
    ['command-guardrails', 'guardrails-static', 'scripts/guardrails/guardrails.mjs', ['--verify-static']]
  ]) {
    if (!selectedRecipes.includes(recipeId)) continue;
    const unit = loadBundledRecipe(recipeId);
    const matches = unit.verify.filter(v => v.command.trim().split(/\s+/).join(' ') === ['node',target,...args].join(' '));
    const file = unit.files.find(f => f.target === target);
    if (matches.length !== 1 || matches[0].cwd !== 'target-root' || matches[0].expect_exit !== 0 || !file) {
      throw new CliError(EXIT.ERROR, `${checkId}: invalid bundled verify command`);
    }
    const { command: contractCommand, expect_exit: expectExit } = matches[0];
    const checker = resolveBundledTemplate(file.source, { recipes: selectedRecipes });
    const proc = runCheck(process.execPath, [checker.abs, ...args], { cwd: repoRoot, timeout: 60_000 });
    const ok = !proc.timedOut && !proc.spawnError && proc.exit === expectExit;
    checks.push({ id: checkId, command: `node (bundled) ${file.source} ${args.join(' ')}`, contractCommand, executedArgv: [process.execPath, checker.abs, ...args], cwd: repoRoot, expectExit, exit: proc.exit, ran: true, timedOut: proc.timedOut,
      status: ok ? 'passed' : 'failed', detail: (proc.stdout || '').trim(),
      failures: ok ? [] : [{code: `${checkId.replace('-', '_').toUpperCase()}_FAILED`, message: proc.stderr || proc.spawnError}] });
  }

  // 3b. 只要本轮在 recipes 中启用了 execution-playbooks，即强制调用包内受信任静态校验器核验目标仓 playbooks 盘面
  if (selectedRecipes.includes('execution-playbooks')) {
    const checkerBundled = resolveBundledTemplate(PLAYBOOKS_CHECKER_SOURCE, { recipes: selectedRecipes });
    const proc = runCheck(process.execPath, [checkerBundled.abs, '--root', repoRoot, '--json'], {
      cwd: repoRoot,
      timeout: 60_000
    });
    const parsed = extractTrailingJson(proc.stdout);
    const passed = proc.exit === 0 && parsed?.ok === true;
    checks.push({
      id: 'playbooks-static',
      command: `node ${PLAYBOOKS_CHECKER_SOURCE} --root ${repoRoot} --json`,
      cwd: repoRoot,
      expectExit: 0,
      exit: proc.exit,
      ran: true,
      timedOut: proc.timedOut,
      status: passed ? 'passed' : 'failed',
      failures: passed
        ? []
        : Array.isArray(parsed?.errors) && parsed.errors.length > 0
          ? parsed.errors
          : [{ code: 'PLAYBOOKS_CHECK_FAILED', location: repoRoot, message: (proc.stderr || proc.stdout || proc.spawnError || 'Playbook 静态检查失败').trim() }]
    });
  }

  // 4. 计划里每个动作的落盘终态，以及 Hook 四槽的最终状态、基线状态与运行时证据。
  const actions = inspectedActions.map((action) => inspectActionEndState(repoRoot, action, plan.targetBaseline[action.path], { execution }));
  const registerActionRes = actions.find((entry) => entry.action === 'artifacts-register-write') ?? null;
  if (registerActionRes) {
    checks.push({
      id: CHECK_IDS.ARTIFACTS_REGISTER,
      command: 'artifacts-register verify docs/ARTIFACTS.md',
      cwd: repoRoot,
      expectExit: 0,
      exit: registerActionRes.ok ? 0 : 1,
      ran: true,
      timedOut: false,
      status: registerActionRes.ok ? 'passed' : 'failed',
      failures: registerActionRes.ok
        ? []
        : [{ path: registerActionRes.path, code: 'ARTIFACTS_REGISTER_MISMATCH', reason: registerActionRes.evidence?.reason ?? registerActionRes.status }]
    });
  }
  const hasBaselineActions = plan.actions.some((action) => action.action === 'baseline-check');
  const slots = hookAction
    ? hookSlotsFromAction(hookAction).map((slot) => {
      const evidence = runtimeEvidence?.find((entry) => entry.slot === slot.slot);
      const baseRec = execution?.provision?.baseline?.[slot.slot] ?? null;
      return {
        ...slot,
        ...(hasBaselineActions
          ? {
              baseline: baseRec
                ? {
                    status: baseRec.status,
                    command: baseRec.command,
                    ran: baseRec.ran,
                    exit: baseRec.exit,
                    ...(baseRec.summaryTag ? { summaryTag: baseRec.summaryTag } : {}),
                    ...(baseRec.reason ? { reason: baseRec.reason } : {}),
                    ...(baseRec.detail ? { detail: baseRec.detail } : {})
                  }
                : { status: 'not-run', ran: false, exit: null, reason: '未提供执行记录' }
            }
          : {}),
        runtime: evidence ? { ran: true, reached: evidence.reached, lines: evidence.lines } : { ran: false, reached: null, lines: [] }
      };
    })
    : [];

  const runtime = checks.find((check) => check.id === CHECK_IDS.HOOK_RUNTIME);
  const failed = checks.some((check) => (check.ran ? (check.exit !== check.expectExit || check.status === 'failed') : check.blocking)) ||
    actions.some((entry) => !entry.ok) ||
    Boolean(needsExecution && !execution);
  const runtimeUnverified = runtime.ran ? runtime.status === 'unverified' : runtimeApplicable;
  const outcome = failed
    ? 'blocked'
    : runtimeUnverified
      ? 'partial'
      : plan.actions.every((action) => action.effect === 'noop' || action.effect === 'preserve')
        ? 'noop'
        : 'done';
  return {
    schema: RESULT_SCHEMA,
    repoRoot,
    planFp: plan.planFp,
    answersOrigin: plan.answersOrigin,
    outcome,
    actions,
    slots,
    ...(execution?.provision ? { provision: execution.provision } : {}),
    checks,
    kept: null
  };
}

// ---------------------------------------------------------------------------
// 命令行
// ---------------------------------------------------------------------------

const OPTIONS = {
  cwd: { type: 'string' },
  scope: { type: 'string' },
  items: { type: 'string' },
  facts: { type: 'string' },
  answers: { type: 'string' },
  readback: { type: 'string' },
  out: { type: 'string' },
  plan: { type: 'string' },
  baseline: { type: 'string' },
  execution: { type: 'string' },
  'execution-out': { type: 'string' },
  rollback: { type: 'string' },
  'rollback-out': { type: 'string' },
  result: { type: 'string', multiple: true },
  preflight: { type: 'string' },
  restore: { type: 'string' },
  format: { type: 'string', default: 'markdown' },
  'dry-run': { type: 'boolean', default: false },
  'approved-fp': { type: 'string' },
  'hook-run': { type: 'string', default: 'never' },
  help: { type: 'boolean', short: 'h' }
};

const USAGE = `
Usage: node setup_helper.mjs <command> [options]

Commands:
  preflight --cwd <dir> [--scope full|docs-only] [--out <preflight.json>]
           确定性前置双检（目录存在/可写、Git 仓库边界、固定层、包完整性、tracker 与常驻入口）；阻断时退出 1
  scan     --cwd <repoRoot> [--scope full|docs-only] [--items all|1,2,...] [--out <facts.json>]
           只读探测机器事实（默认 covers=[4]；传 --items all 或 --scope docs-only 输出第 2 步 1–10 项全量机器事实）
  readback --cwd <repoRoot> [--out <readback.json>]
           只读读回既有 Hook 的受管块与出处行，输出事实文件 (lazypack-facts/1, covers [7])
  normalize-answers --cwd <repoRoot> --answers <raw.json> [--facts <facts.json>] [--readback <readback.json>] [--out <answers.json>]
           第 3 步回答校验与条件分支归一（留存/门禁/UI/执行方法层），输出 lazypack-answers/1
  plan     --cwd <repoRoot> --facts <facts.json> --answers <answers.json> [--readback <readback.json>] [--out <plan.json>]
           重扫并与 machineFp 比对，生成槽位与确定性 actions 计划（含 Step 5.6 登记册写入，lazypack-plan/1）
  render   --plan <plan.json>
           校验计划完整性与动作白名单后渲染确认清单；无变更重跑不输出清单
  execute  --cwd <repoRoot> --plan <plan.json> --approved-fp <planFp> [--baseline <baseline.json>] [--execution-out <execution.json>] [--rollback-out <rollback.json>]
           写前采样会话内 $S_{pre}$ 快照并按序执行 Step 5.1–5.8；未传外部路径时保留并返回内部 baselinePath / executionPath
  verify   --cwd <repoRoot> --plan <plan.json> [--baseline <baseline.json>] [--execution <execution.json>] [--hook-run never|authorized] [--out <result.json>]
           最终核验并输出验证结果文件 (lazypack-result/1)；outcome blocked 退出 1，done / partial / noop 退出 0
  restore  --cwd <repoRoot> --rollback <rollback.json> [--dry-run] [--out <restore.json>]
           第 5.9 步会话内三态恢复；出现外部手改或路由冲突时保留并发文件并退出 1
  report   --result <result.json> [--result <result2.json>...] [--plan <plan.json>] [--preflight <preflight.json>] [--rollback <rollback.json>] [--restore <restore.json>] [--format markdown|json] [--out <report.md>]
           第 6 步诚实完成报告渲染：按验证结果文件渲染状态、命令、退出码、未跑项与预置提示

事实、回答、读回、计划、快照与验证结果文件必须在目标仓之外。格式见 references/setup-pipeline.md。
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
  if (['preflight', 'scan', 'plan', 'readback', 'normalize-answers', 'verify', 'restore'].includes(command) && !values.cwd) {
    throw new CliError(EXIT.USAGE, `缺少 --cwd <目标仓>（必填，不再默认当前目录）\n${USAGE}`);
  }

  if (command === 'preflight') {
    let safeOutRoot = null;
    try {
      const resolved = path.resolve(values.cwd);
      if (fs.statSync(resolved).isDirectory()) safeOutRoot = fs.realpathSync(resolved);
    } catch {
      safeOutRoot = null;
    }
    const target = values.out ? assertSafeOutput(safeOutRoot, values.out) : null;
    const preflightRes = runPreflight({
      cwd: values.cwd,
      scope: values.scope ?? 'full',
      skillRoot: SKILL_ROOT
    });
    emit(
      preflightRes,
      target,
      `前置双检${preflightRes.ok ? '通过' : '未通过'}（scope=${preflightRes.scope}，阻断 ${preflightRes.blockingReasons.length} 项）`
    );
    if (!preflightRes.ok) {
      console.error(preflightRes.relayHint ?? preflightRes.blockingReasons.join('\n'));
      return EXIT.ERROR;
    }
    return EXIT.OK;
  }

  if (command === 'scan') {
    const repoRoot = realRepoRoot(values.cwd);
    const target = values.out ? assertSafeOutput(repoRoot, values.out) : null;
    const scope = values.scope ?? 'full';
    const isLegacyDefault = values.items === undefined && (values.scope === undefined || values.scope === 'full');
    const factsFile = isLegacyDefault
      ? buildFactsFile(repoRoot)
      : buildFactsFileWithProbes(repoRoot, {
          scope,
          items: values.items ?? null,
          scanExistingCommandsFn: scanExistingCommands
        });
    emit(factsFile, target, `扫描完成：${factsFile.facts.length} 条机器事实（covers=[${factsFile.covers.join(',')}]），machineFp ${factsFile.machineFp}`);
    return EXIT.OK;
  }

  if (command === 'normalize-answers') {
    if (!values.answers) throw new CliError(EXIT.USAGE, '缺少 --answers <raw.json>');
    const repoRoot = realRepoRoot(values.cwd);
    const target = values.out ? assertSafeOutput(repoRoot, values.out) : null;
    assertOutputDoesNotOverwriteInputs(target, [
      { label: '输入回答文件', file: values.answers },
      { label: '事实文件', file: values.facts },
      { label: '读回文件', file: values.readback }
    ]);
    const normalized = normalizeAnswersFile({
      cwd: repoRoot,
      rawAnswers: readJsonFile(path.resolve(values.answers), '输入回答文件'),
      factsFile: values.facts ? readJsonFile(path.resolve(values.facts), '事实文件') : null,
      readbackFile: values.readback ? readJsonFile(path.resolve(values.readback), '读回文件') : null,
      skillRoot: SKILL_ROOT
    });
    emit(normalized, target, `回答归一完成：origin=${normalized.origin}`);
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
    assertOutputDoesNotOverwriteInputs(target, [
      { label: '事实文件', file: values.facts },
      { label: '回答文件', file: values.answers },
      { label: '读回文件', file: values.readback }
    ]);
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
    process.stdout.write(renderPlan(plan));
    return EXIT.OK;
  }

  if (command === 'execute') {
    if (!values.cwd) throw new CliError(EXIT.USAGE, `缺少 --cwd <目标仓>（必填，不再默认当前目录）\n${USAGE}`);
    if (!values.plan) throw new CliError(EXIT.USAGE, '缺少 --plan <plan.json>');
    if (!values['approved-fp']) throw new CliError(EXIT.USAGE, '缺少 --approved-fp <planFp>');
    const repoRoot = realRepoRoot(values.cwd);
    const executionTarget = values['execution-out'] ? assertSafeOutput(repoRoot, values['execution-out']) : null;
    const rollbackTarget = values['rollback-out'] ? assertSafeOutput(repoRoot, values['rollback-out']) : null;
    assertOutputDoesNotOverwriteInputs(executionTarget, [
      { label: '计划文件', file: values.plan },
      { label: '基线文件', file: values.baseline },
      { label: '回滚快照文件', file: values['rollback-out'] }
    ]);
    assertOutputDoesNotOverwriteInputs(rollbackTarget, [
      { label: '计划文件', file: values.plan },
      { label: '基线文件', file: values.baseline },
      { label: '执行记录文件', file: values['execution-out'] }
    ]);
    const planFile = readJsonFile(path.resolve(values.plan), '计划文件');
    const result = executePlan({
      cwd: repoRoot,
      plan: planFile,
      approvedFp: values['approved-fp'],
      baselinePath: values.baseline ?? null,
      executionOutPath: executionTarget,
      rollbackOutPath: rollbackTarget
    });
    process.stdout.write(`${JSON.stringify(result)}\n`);
    return EXIT.OK;
  }

  if (command === 'verify') {
    if (!values.plan) throw new CliError(EXIT.USAGE, '缺少 --plan <plan.json>');
    const repoRoot = realRepoRoot(values.cwd);
    const plan = readJsonFile(path.resolve(values.plan), '计划文件');
    const target = values.out ? assertSafeOutput(repoRoot, values.out) : null;
    const implicitBaseline = !values.baseline && typeof plan?.planFp === 'string' && /^[0-9a-f]{64}$/.test(plan.planFp)
      ? path.join(retainedBaselineDir(repoRoot, plan.planFp), 'baseline.json')
      : null;
    const implicitExecution = !values.execution && typeof plan?.planFp === 'string' && /^[0-9a-f]{64}$/.test(plan.planFp)
      ? path.join(retainedExecutionDir(repoRoot, plan.planFp), 'execution.json')
      : null;
    assertOutputDoesNotOverwriteInputs(target, [
      { label: '计划文件', file: values.plan },
      { label: '基线文件', file: values.baseline ?? implicitBaseline },
      { label: '执行记录文件', file: values.execution ?? implicitExecution }
    ]);
    const result = verifyPlan({
      cwd: repoRoot,
      plan,
      baselinePath: values.baseline ?? null,
      executionPath: values.execution ?? null,
      hookRun: values['hook-run'] ?? 'never'
    });
    const counts = checkStatusCounts(result.checks);
    emit(result, target, `核验完成：outcome ${result.outcome}（通过 ${counts.passed}，失败 ${counts.failed}，未验证 ${counts.unverified}，未运行 ${counts.notRun}）`);
    if (result.outcome === 'blocked') {
      console.error('核验未通过：outcome blocked，失败项见结果文件的 checks[].failures 与 actions[]；本轮未完成，列明原因并暂停');
      return EXIT.ERROR;
    }
    return EXIT.OK;
  }

  if (command === 'restore') {
    if (!values.rollback) throw new CliError(EXIT.USAGE, '缺少 --rollback <rollback.json>');
    const repoRoot = realRepoRoot(values.cwd);
    const rollbackAbs = resolveExternalFilePath(repoRoot, values.rollback, {
      label: '回滚快照文件',
      code: 'UNSAFE_ROLLBACK_PATH',
      missingPrefix: '找不到回滚快照文件'
    });
    const target = values.out ? assertSafeOutput(repoRoot, values.out) : null;
    assertOutputDoesNotOverwriteInputs(target, [
      { label: '回滚快照文件', file: rollbackAbs }
    ]);
    const restoreRes = restoreFromSnapshot({
      cwd: repoRoot,
      snapshot: readJsonFile(rollbackAbs, '回滚快照文件'),
      dryRun: Boolean(values['dry-run'])
    });
    emit(restoreRes, target, `恢复完成：outcome=${restoreRes.outcome}（completeRollbackClaim=${restoreRes.completeRollbackClaim}）`);
    if (restoreRes.outcome === 'partial-conflict') {
      console.error(`存在未覆盖的外部修改或配置冲突（${restoreRes.residualPaths.join('、') || '见 restore.json'}），请按引导人工确认`);
      return EXIT.ERROR;
    }
    return EXIT.OK;
  }

  if (command === 'report') {
    const resultPaths = Array.isArray(values.result) ? values.result : [];
    if (resultPaths.length === 0) throw new CliError(EXIT.USAGE, '缺少 --result <result.json>');
    const results = resultPaths.map((filePath) => readJsonFile(path.resolve(filePath), '验证结果文件'));
    const planFile = values.plan ? readJsonFile(path.resolve(values.plan), '计划文件') : null;
    const preflightFile = values.preflight ? readJsonFile(path.resolve(values.preflight), '前置检查文件') : null;
    const rollbackFile = values.rollback ? readJsonFile(path.resolve(values.rollback), '回滚快照文件') : null;
    const restoreFile = values.restore ? readJsonFile(path.resolve(values.restore), '恢复结果文件') : null;
    const format = values.format ?? 'markdown';
    const reportText = renderHonestyReport({
      results,
      plans: planFile ? [planFile] : [],
      preflight: preflightFile,
      rollback: rollbackFile,
      restore: restoreFile,
      format
    });
    if (values.out) {
      const firstRoot = typeof results[0]?.repoRoot === 'string' && results[0].repoRoot ? canonicalFilePath(results[0].repoRoot) : null;
      const outTarget = assertSafeOutput(firstRoot, values.out);
      assertOutputDoesNotOverwriteInputs(outTarget, [
        ...resultPaths.map((file, idx) => ({ label: `验证结果文件[${idx}]`, file })),
        { label: '计划文件', file: values.plan },
        { label: '前置检查文件', file: values.preflight },
        { label: '回滚快照文件', file: values.rollback },
        { label: '恢复结果文件', file: values.restore }
      ]);
      try {
        fs.writeFileSync(outTarget, reportText, 'utf8');
      } catch (err) {
        throw new CliError(EXIT.ERROR, `写不进 ${outTarget}：${err.code ?? err.message}`);
      }
      console.log(`报告已生成：format=${format}\n输出已写入 ${outTarget}`);
    } else {
      process.stdout.write(reportText);
    }
    return EXIT.OK;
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
