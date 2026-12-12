/**
 * setup_register.mjs
 *
 * setup 管线的第 3 步回答归一（normalize-answers）与第 5.6 步 docs/ARTIFACTS.md
 * 登记册受管写入、写前重读、内存合并与写后核验（#113 收官切片）。
 * 零第三方依赖，仅使用 Node 标准库与包内同源模块。
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { scanBlock, parseStrictMarkers, fp16, lfNormalize, RESERVED_TOKEN } from './managed_blocks.mjs';
import { isExcludedOrSensitive, parseMarkdownUrl } from './doc_scanner.mjs';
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
  shellPath,
  resolveSafeRepoTarget,
  writeAtomicFileBuffer,
  writeExclusiveNewFileBuffer,
  runReadOnlyGit,
  checkIssueTrackerSubstantive,
  probeGitWorkspace,
  scanRepoBoundaries
} from './setup_probe.mjs';

export const ANSWERS_SCHEMA = 'lazypack-answers/1';
export const ARTIFACTS_PATH = 'docs/ARTIFACTS.md';
export const ARTIFACTS_BLOCK = 'artifacts-register';

export const ARTIFACTS_LOGICAL_ZONES = Object.freeze([
  '方向',
  '需求与验收',
  '设计与决策',
  '规则与术语',
  '工作与进度',
  '现状与使用说明',
  '验证与观察',
  '来源材料'
]);

export const ARTIFACTS_STATUSES = Object.freeze([
  'current',
  'reference',
  'exploration',
  'superseded',
  'pipeline',
  'wip'
]);

export const SECTION3_ENTRY_KINDS = Object.freeze([
  'local-file',
  'local-section',
  'directory',
  'external-url',
  'retention-seed',
  'private-binding'
]);

export const ZERO_WRITE_GATE_STATES = Object.freeze([
  'pending',
  'declined',
  'migration-unsupported-declined'
]);

export const RESIDENT_DEPENDENCIES = Object.freeze([
  { path: 'CODING_STANDARDS.md', token: '__STANDARDS_POINTER__', block: 'coding-standards' },
  { path: 'RELEASE.md', token: '__RELEASE_POINTER__', block: 'release-discipline' },
  { path: 'docs/ARTIFACTS.md', token: '__ARTIFACTS_POINTER__', block: 'artifacts-register' },
  { path: 'docs/agents/roles.md', token: '__ROLES_POINTER__', block: 'agent-roles' }
]);

const ARTIFACT_REGISTER_DEPS = Object.freeze([
  {
    path: 'docs/agents/issue-tracker.md',
    token: '__TRACKER_REGISTER_ROW__',
    row: '| [docs/agents/issue-tracker.md](agents/issue-tracker.md) | 任务跟踪 | current | Matt Pocock skills 前置产物 | 任务与 Issue 跟踪入口 |'
  },
  {
    path: 'CODING_STANDARDS.md',
    token: '__STANDARDS_REGISTER_ROW__',
    row: '| [CODING_STANDARDS.md](../CODING_STANDARDS.md) | 编码规范 | current | lazypack-setup 受管产物 | 项目编码规范与质量约束 |'
  },
  {
    path: 'RELEASE.md',
    token: '__RELEASE_REGISTER_ROW__',
    row: '| [RELEASE.md](../RELEASE.md) | 发版规范 | current | lazypack-setup 受管产物 | 固定发版纪律与项目打包区 |'
  },
  {
    path: 'docs/agents/roles.md',
    token: '__ROLES_REGISTER_ROW__',
    row: '| [docs/agents/roles.md](agents/roles.md) | 角色映射 | current | lazypack-setup 受管产物 | 角色职责边界与留存策略指引 |'
  }
]);

const DIMENSIONS_ORDER = Object.freeze(['ideas', 'minutes', 'raw_qa']);
const SINGLE_DIMENSION_MODE = Object.freeze({
  ideas: 'ideas-pool',
  minutes: 'minutes-only',
  raw_qa: 'raw-qa'
});
const ALLOWED_REPO_VISIBILITIES = Object.freeze(['public-repo', 'private-repo']);
const SAFE_ALIAS_RE = /^[a-z][a-z0-9._-]*:[^\s/\\]+$/;
const ALLOWED_SLOTS = Object.freeze(['format', 'lint', 'type', 'test']);
const ALLOWED_GATE_PRESETS = Object.freeze(['python-uv-ruff', 'ts-biome-vitest']);
const ALLOWED_INSTALL_POLICIES = Object.freeze(['run', 'no-install']);
const ALLOWED_TEST_BASELINES = Object.freeze(['run', 'not-run']);
const FORBIDDEN_VISIBILITY_URL_KEYS = new Set(['url', 'pushUrl', 'pushurl', 'remoteUrl', 'remote', 'remotes']);
const BUNDLED_ARTIFACTS_TEMPLATE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'templates', 'ARTIFACTS.md');

// ---------------------------------------------------------------------------
// 第 3 步回答归一（normalize-answers）
// ---------------------------------------------------------------------------

function readRetentionSrcDigest(skillRoot) {
  const realSkill = fs.realpathSync(skillRoot);
  const abs = path.join(realSkill, 'references', 'retention-sections.md');
  const st = lstatOrNull(abs, 'references/retention-sections.md');
  if (!st || st.isSymbolicLink() || !st.isFile() || !isInside(realSkill, fs.realpathSync(abs))) {
    throw new CliError(EXIT.ERROR, '包内 references/retention-sections.md 缺失或越界');
  }
  const text = normalizeTemplateText(fs.readFileSync(abs, 'utf8'));
  return fp16(Buffer.from(text, 'utf8'));
}

function resolveEffectiveRepoVisibility(rawAnswers, factsFile) {
  if (factsFile !== null) {
    if (!isPlainObject(factsFile) || factsFile.schema !== 'lazypack-facts/1' || !Array.isArray(factsFile.facts) || !Array.isArray(factsFile.judgments)) {
      throw new CliError(EXIT.ERROR, 'facts 文件必须是合法的 lazypack-facts/1 JSON');
    }
    if (digest(factsFile.facts) !== factsFile.machineFp) {
      throw new CliError(EXIT.ERROR, 'facts 文件的 facts 段与 machineFp 不一致');
    }
    const visJudgments = factsFile.judgments.filter((j) => isPlainObject(j) && j.kind === 'repo-visibility');
    for (const j of visJudgments) {
      if (j.source !== 'ai') {
        throw new CliError(EXIT.ERROR, `repo-visibility 判断 ${j.id ?? ''} 的 source 必须是 ai`);
      }
      if (isPlainObject(j.value)) {
        for (const key of Object.keys(j.value)) {
          if (FORBIDDEN_VISIBILITY_URL_KEYS.has(key)) {
            throw new CliError(EXIT.ERROR, `repo-visibility 判断禁止包含推送地址/URL 字段（${key}），只写结论与目标数量`);
          }
        }
      }
    }
    // #113 维护者裁定第 4 条：只有核实每个推送目标均为私有且目标数 >= 1 才标 private-repo，其余一律 public-repo。
    const privateVerified = visJudgments.find(
      (j) => isPlainObject(j.value) && j.value.result === 'private-repo' && Number.isInteger(j.value.targets) && j.value.targets >= 1
    );
    return privateVerified ? 'private-repo' : 'public-repo';
  }
  const assumedVis = rawAnswers.assumed?.repo_visibility;
  if (assumedVis === undefined || assumedVis === null) return 'public-repo';
  if (!ALLOWED_REPO_VISIBILITIES.includes(assumedVis)) {
    throw new CliError(EXIT.ERROR, `assumed.repo_visibility 非法：${JSON.stringify(assumedVis)}`);
  }
  return assumedVis;
}

function tokenizeRetentionInput(ret) {
  const rawTokens = [];
  if (Array.isArray(ret.selected)) {
    for (const item of ret.selected) {
      if (typeof item !== 'string') throw new CliError(EXIT.ERROR, '3.A.retention.selected 必须全为字符串');
      rawTokens.push(...item.split(/[,，、+＋\s]+/));
    }
  } else if (typeof ret.text === 'string' || typeof ret.answer === 'string') {
    const str = ret.text ?? ret.answer;
    rawTokens.push(...str.split(/[,，、+＋\s]+/));
  } else if (typeof ret.mode === 'string') {
    if (ret.mode === 'decisions-only' || ret.mode === 'unconfigured') {
      rawTokens.push(ret.mode);
    } else if (Array.isArray(ret.dimensions)) {
      rawTokens.push(...ret.dimensions);
    }
  }
  return rawTokens.map((t) => t.trim()).filter(Boolean);
}

function validateInRepoRawQaPath(repoRoot, rawPath, effectiveRepoVisibility, boundaries, { inPublishedSite = false } = {}) {
  if (typeof rawPath !== 'string' || rawPath.trim() === '') {
    return { ok: false, reason: 'raw_qa 路径不能为空' };
  }
  const trimmed = rawPath.trim();
  if (trimmed === '.' || trimmed === './' || trimmed.includes('\\') || path.posix.isAbsolute(trimmed) || /^[A-Za-z]:/.test(trimmed)) {
    return { ok: false, reason: `仓内 raw_qa 路径不得为仓根、绝对路径或含反斜线：${trimmed}` };
  }
  const clean = trimmed.replace(/^\.\//, '').replace(/\/+$/, '');
  let safeRel;
  try {
    safeRel = shellPath(clean);
  } catch (err) {
    return { ok: false, reason: err instanceof Error ? err.message : String(err) };
  }
  if (safeRel === '.git' || safeRel.startsWith('.git/')) {
    return { ok: false, reason: `仓内 raw_qa 路径不得指向 .git 内部：${safeRel}` };
  }
  const lower = safeRel.toLowerCase();
  const base = path.posix.basename(lower);
  if (
    base === '.env' || base.startsWith('.env.') ||
    base === 'credentials.json' || base === 'client_secret.json' ||
    base.endsWith('.pem') || base.endsWith('.key') ||
    base === 'id_rsa' || base === 'id_ed25519' ||
    lower === '.ssh' || lower.startsWith('.ssh/') || lower.includes('/.ssh/')
  ) {
    return { ok: false, reason: `仓内 raw_qa 路径命中敏感文件边界：${safeRel}` };
  }
  try {
    resolveSafeRepoTarget(repoRoot, safeRel, { expectedKind: 'directory' });
  } catch (err) {
    return { ok: false, reason: err instanceof Error ? err.message : String(err) };
  }
  if (effectiveRepoVisibility !== 'private-repo') {
    return { ok: false, reason: '当前仓库为公开或无法核实为私有，仓内 raw_qa 选项不可用' };
  }
  if (inPublishedSite === true || inPublishedSite === 'unknown') {
    return { ok: false, reason: '仓内 raw_qa 路径落在仓库已发布站点源目录内或站点状态未确认，仓内选项不可用' };
  }
  const gitProbe = probeGitWorkspace(repoRoot);
  if (!gitProbe.isGitRepo || !gitProbe.isWorktreeRoot) {
    return { ok: false, reason: '当前目录不是独立 Git worktree 根，无法校验仓内 raw_qa 的 Git 边界与忽略规则' };
  }
  const nestedRoots = [...(boundaries?.nestedGitRoots ?? []), ...(boundaries?.submodulePaths ?? [])];
  for (const nested of nestedRoots) {
    if (safeRel === nested || safeRel.startsWith(`${nested}/`)) {
      return { ok: false, reason: `仓内 raw_qa 路径落在嵌套仓库或 submodule（${nested}）内，不可用` };
    }
  }
  // 校验路径所在目录与候选文件未被 .gitignore 等忽略规则覆盖（git check-ignore -q 只接受单个路径）
  for (const probePath of [safeRel, `${safeRel}/`, `${safeRel}/2026-01-01-probe.md`]) {
    const checkIgnore = runReadOnlyGit(repoRoot, ['check-ignore', '-q', '--', probePath]);
    if (checkIgnore.exit === 0) {
      return { ok: false, reason: `仓内 raw_qa 路径被 .gitignore 等忽略规则覆盖：${safeRel}` };
    }
    if (checkIgnore.error || checkIgnore.exit !== 1) {
      return {
        ok: false,
        reason: `无法确认仓内 raw_qa 路径是否被 .gitignore 忽略（fail-closed）：${checkIgnore.error ?? checkIgnore.stderr.trim() ?? `exit ${checkIgnore.exit}`}`
      };
    }
  }
  return { ok: true, relPath: safeRel };
}

function normalizeSafeRepoRelInput(rawPath, label, { repoRoot = null, expectedKind = null } = {}) {
  if (typeof rawPath !== 'string' || rawPath.trim() === '') {
    throw new CliError(EXIT.ERROR, `${label} 必须是非空相对路径`);
  }
  const clean = rawPath.trim().replaceAll('\\', '/').replace(/^\.\//, '').replace(/\/+$/, '');
  const safeRel = shellPath(clean);
  if (safeRel === '.git' || safeRel.startsWith('.git/')) {
    throw new CliError(EXIT.UNSAFE, `${label} 不得指向 .git 内部：${safeRel}`);
  }
  const sens = isExcludedOrSensitive(safeRel);
  if (sens.excluded && sens.reason === 'sensitive_file') {
    throw new CliError(EXIT.UNSAFE, `${label} 命中敏感文件边界：${safeRel}`);
  }
  if (repoRoot) {
    resolveSafeRepoTarget(repoRoot, safeRel, { expectedKind });
  }
  return safeRel;
}

function normalizeRetentionAnswer(repoRoot, ret, effectiveRepoVisibility, skillRoot, boundaries) {
  const retentionSrc = readRetentionSrcDigest(skillRoot);
  if (ret === undefined || ret === null) {
    return {
      answer: { pending: true },
      setupRetention: { pending: true },
      rawQaBinding: 'none',
      disclosures: []
    };
  }
  if (!isPlainObject(ret)) {
    throw new CliError(EXIT.ERROR, '3.A.retention 必须是对象');
  }
  if (ret.asked === false) {
    return {
      answer: { asked: false, reason: typeof ret.reason === 'string' && ret.reason ? ret.reason : '已有生效留存策略，不提问' },
      setupRetention: null,
      rawQaBinding: 'none',
      disclosures: []
    };
  }
  if (ret.pending === true || ret.skipped === true || ret.timeout === true || ret.mode === 'pending') {
    return {
      answer: { pending: true },
      setupRetention: { pending: true },
      rawQaBinding: 'none',
      disclosures: []
    };
  }

  // 若调用方已给规范 retention 对象结构且未通过 selected/text 传参，直接按既定规则校验并补齐 visibility/retentionSrc
  if (Array.isArray(ret.dimensions) && !ret.selected && !ret.text && !ret.answer && typeof ret.mode === 'string') {
    const dims = [...new Set(ret.dimensions)].sort(compareCodePoints);
    if (dims.some((d) => !DIMENSIONS_ORDER.includes(d))) {
      throw new CliError(EXIT.ERROR, `3.A.retention.dimensions 含未知维度：${JSON.stringify(dims)}`);
    }
    const expectedMode = dims.length === 0
      ? (ret.mode === 'unconfigured' ? 'unconfigured' : 'decisions-only')
      : dims.length === 1
        ? SINGLE_DIMENSION_MODE[dims[0]]
        : 'hybrid';
    if (ret.mode !== expectedMode) {
      throw new CliError(EXIT.ERROR, `3.A.retention.mode（${ret.mode}）与维度 [${dims.join(',')}] 矛盾`);
    }
    const paths = {
      ideas: dims.includes('ideas') ? normalizeSafeRepoRelInput(ret.paths?.ideas || 'docs/ideas/inbox.md', 'paths.ideas', { repoRoot, expectedKind: 'file' }) : '',
      minutes: dims.includes('minutes') ? normalizeSafeRepoRelInput(ret.paths?.minutes || 'docs/interviews', 'paths.minutes', { repoRoot, expectedKind: 'directory' }) : '',
      raw_qa: ''
    };
    const visibility = {
      ideas: dims.includes('ideas') ? effectiveRepoVisibility : 'none',
      minutes: dims.includes('minutes') ? effectiveRepoVisibility : 'none',
      raw_qa: 'none'
    };
    let rawQaBinding = 'none';
    const disclosures = [];
    if (dims.includes('raw_qa')) {
      const storage = ret.rawQaStorage ?? ret.paths?.raw_qa ?? '';
      if (!storage) {
        return {
          answer: { pending: true, reason: '勾选 raw_qa 但未提供经授权的私有存储位置' },
          setupRetention: { pending: true },
          rawQaBinding: 'none',
          disclosures: []
        };
      }
      if (SAFE_ALIAS_RE.test(storage) && !/^[A-Za-z]:/.test(storage)) {
        paths.raw_qa = storage;
        visibility.raw_qa = 'private-storage';
        rawQaBinding = ret.rawQaSessionAuthorized === true ? 'bound' : 'unbound';
        if (rawQaBinding === 'unbound') disclosures.push('raw_qa 尚未生效，需提供授权存储后才会留存');
      } else {
        const checked = validateInRepoRawQaPath(repoRoot, storage, effectiveRepoVisibility, boundaries, {
          inPublishedSite: ret.rawQaInPublishedSite
        });
        if (!checked.ok) {
          return {
            answer: { pending: true, reason: checked.reason },
            setupRetention: { pending: true },
            rawQaBinding: 'none',
            disclosures: [checked.reason]
          };
        }
        paths.raw_qa = checked.relPath;
        visibility.raw_qa = 'private-repo';
        rawQaBinding = 'private-repo';
        if (!ret.gitHistoryWarningAcknowledged) {
          disclosures.push('原始问答将进入 git 历史，仓库日后转为公开即随之公开');
        }
      }
    }
    const policy = { dimensions: dims, mode: expectedMode, paths, retentionSrc, visibility };
    return {
      answer: { ...policy, rawQaBinding },
      setupRetention: policy,
      rawQaBinding,
      disclosures
    };
  }

  const rawTokens = tokenizeRetentionInput(ret);
  if (rawTokens.length === 0) {
    return {
      answer: { pending: true, conflict: '未提供有效留存选择' },
      setupRetention: { pending: true },
      rawQaBinding: 'none',
      disclosures: []
    };
  }

  const dimsSet = new Set();
  let sawDecisionsOnly = false;
  let sawUnconfigured = false;
  for (const token of rawTokens) {
    const low = token.toLowerCase();
    if (low === 'ideas') dimsSet.add('ideas');
    else if (low === 'minutes') dimsSet.add('minutes');
    else if (low === 'raw_qa' || low === 'raw-qa') dimsSet.add('raw_qa');
    else if (low === '都要' || low === 'all') {
      dimsSet.add('ideas');
      dimsSet.add('minutes');
      dimsSet.add('raw_qa');
    } else if (low === 'decisions-only') {
      sawDecisionsOnly = true;
    } else if (low === '暂不配置' || low === 'unconfigured') {
      sawUnconfigured = true;
    } else {
      return {
        answer: { pending: true, conflict: `存在无法识别的留存选项：${token}` },
        setupRetention: { pending: true },
        rawQaBinding: 'none',
        disclosures: []
      };
    }
  }

  if ((dimsSet.size > 0 && (sawDecisionsOnly || sawUnconfigured)) || (sawDecisionsOnly && sawUnconfigured)) {
    return {
      answer: { pending: true, conflict: '留存维度与 decisions-only 或暂不配置混选冲突，保持 pending 待澄清' },
      setupRetention: { pending: true },
      rawQaBinding: 'none',
      disclosures: []
    };
  }

  if (sawUnconfigured) {
    const policy = {
      dimensions: [],
      mode: 'unconfigured',
      paths: { ideas: '', minutes: '', raw_qa: '' },
      retentionSrc,
      visibility: { ideas: 'none', minutes: 'none', raw_qa: 'none' }
    };
    return { answer: policy, setupRetention: policy, rawQaBinding: 'none', disclosures: [] };
  }

  if (sawDecisionsOnly) {
    const policy = {
      dimensions: [],
      mode: 'decisions-only',
      paths: { ideas: '', minutes: '', raw_qa: '' },
      retentionSrc,
      visibility: { ideas: 'none', minutes: 'none', raw_qa: 'none' }
    };
    return { answer: policy, setupRetention: policy, rawQaBinding: 'none', disclosures: [] };
  }

  const disclosures = [];
  let rawQaBinding = 'none';
  let rawQaPath = '';
  let rawQaVis = 'none';

  if (dimsSet.has('raw_qa')) {
    const storage = typeof (ret.rawQaStorage ?? ret.raw_qa_storage ?? ret.paths?.raw_qa) === 'string'
      ? (ret.rawQaStorage ?? ret.raw_qa_storage ?? ret.paths?.raw_qa).trim()
      : '';
    if (!storage) {
      if (ret.rawQaDeclined === true) {
        dimsSet.delete('raw_qa');
        if (dimsSet.size === 0) {
          return {
            answer: { pending: true, reason: 'raw_qa 为唯一勾选项且未生效，须重新进行集合选择（不得记为 decisions-only）' },
            setupRetention: { pending: true },
            rawQaBinding: 'none',
            disclosures: ['raw_qa 未生效，请重新选择留存维度']
          };
        }
        disclosures.push('raw_qa 未生效，已按其余已选维度记录');
      } else {
        return {
          answer: {
            pending: true,
            reason: effectiveRepoVisibility === 'private-repo'
              ? '勾选 raw_qa 但未提供私有存储位置（可选仓外别名或当前私有仓 docs/raw-qa/）'
              : '勾选 raw_qa 但未提供仓外私有存储别名（当前仓库为公开或无法核实为私有，仓内选项不可用）'
          },
          setupRetention: { pending: true },
          rawQaBinding: 'none',
          disclosures: []
        };
      }
    } else if (SAFE_ALIAS_RE.test(storage) && !/^[A-Za-z]:/.test(storage)) {
      rawQaPath = storage;
      rawQaVis = 'private-storage';
      rawQaBinding = ret.rawQaSessionAuthorized === true ? 'bound' : 'unbound';
      if (rawQaBinding === 'unbound') {
        disclosures.push('raw_qa 尚未生效，需提供授权存储后才会留存');
      }
    } else {
      const checked = validateInRepoRawQaPath(repoRoot, storage, effectiveRepoVisibility, boundaries, {
        inPublishedSite: ret.rawQaInPublishedSite
      });
      if (!checked.ok) {
        return {
          answer: { pending: true, reason: checked.reason },
          setupRetention: { pending: true },
          rawQaBinding: 'none',
          disclosures: [checked.reason]
        };
      }
      rawQaPath = checked.relPath;
      rawQaVis = 'private-repo';
      rawQaBinding = 'private-repo';
      if (!ret.gitHistoryWarningAcknowledged) {
        disclosures.push('原始问答将进入 git 历史，仓库日后转为公开即随之公开');
      }
    }
  }

  const dimensions = DIMENSIONS_ORDER.filter((d) => dimsSet.has(d));
  const mode = dimensions.length === 1 ? SINGLE_DIMENSION_MODE[dimensions[0]] : 'hybrid';
  const paths = {
    ideas: dimensions.includes('ideas') ? normalizeSafeRepoRelInput(ret.paths?.ideas || 'docs/ideas/inbox.md', 'paths.ideas', { repoRoot, expectedKind: 'file' }) : '',
    minutes: dimensions.includes('minutes') ? normalizeSafeRepoRelInput(ret.paths?.minutes || 'docs/interviews', 'paths.minutes', { repoRoot, expectedKind: 'directory' }) : '',
    raw_qa: rawQaPath
  };
  const visibility = {
    ideas: dimensions.includes('ideas') ? effectiveRepoVisibility : 'none',
    minutes: dimensions.includes('minutes') ? effectiveRepoVisibility : 'none',
    raw_qa: rawQaVis
  };
  const policy = { dimensions, mode, paths, retentionSrc, visibility };
  return {
    answer: { ...policy, ...(rawQaBinding !== 'none' ? { rawQaBinding } : {}) },
    setupRetention: policy,
    rawQaBinding,
    disclosures
  };
}

function normalizeDocumentHomesAnswer(rawDocHomes) {
  if (rawDocHomes === undefined || rawDocHomes === null) {
    return { answer: { mode: 'preserve-existing' }, zeroWriteGate: null };
  }
  if (typeof rawDocHomes === 'string') {
    const val = rawDocHomes.trim();
    if (ZERO_WRITE_GATE_STATES.includes(val)) {
      return { answer: { status: val }, zeroWriteGate: val };
    }
    if (val === 'preserve-existing') {
      return { answer: { mode: 'preserve-existing' }, zeroWriteGate: null };
    }
    throw new CliError(EXIT.ERROR, `3.A.document_homes 取值非法：${JSON.stringify(rawDocHomes)}`);
  }
  if (!isPlainObject(rawDocHomes)) {
    throw new CliError(EXIT.ERROR, '3.A.document_homes 必须是对象或字符串');
  }
  if (rawDocHomes.asked === false) {
    return { answer: rawDocHomes, zeroWriteGate: null };
  }
  if (rawDocHomes.pending === true) {
    return { answer: { pending: true }, zeroWriteGate: 'pending' };
  }
  const state = rawDocHomes.status ?? rawDocHomes.answer ?? rawDocHomes.mode ?? 'preserve-existing';
  if (ZERO_WRITE_GATE_STATES.includes(state)) {
    return { answer: { ...rawDocHomes, status: state }, zeroWriteGate: state };
  }
  return { answer: { ...rawDocHomes, mode: state }, zeroWriteGate: null };
}

function normalizeOptionalRecipeChoice(raw, { declineTag }) {
  if (raw === undefined || raw === null) {
    return { answer: { pending: true }, status: 'pending' };
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (trimmed === 'declined' || trimmed === declineTag || trimmed === '暂不配置' || trimmed === 'decline') {
      return { answer: { answer: declineTag }, status: declineTag };
    }
    if (trimmed === 'accepted' || trimmed === 'accept') {
      return { answer: { answer: 'accepted' }, status: 'accepted' };
    }
    if (trimmed === 'pending') {
      return { answer: { pending: true }, status: 'pending' };
    }
    throw new CliError(EXIT.ERROR, `无法识别的选择：${JSON.stringify(raw)}`);
  }
  if (!isPlainObject(raw)) {
    throw new CliError(EXIT.ERROR, '配方回答必须是对象或字符串');
  }
  if (raw.asked === false) return { answer: raw, status: 'not-asked' };
  if (raw.pending === true) return { answer: { pending: true }, status: 'pending' };
  const val = raw.answer ?? raw.status;
  if (val === 'declined' || val === declineTag || val === 'decline') {
    return { answer: { answer: declineTag }, status: declineTag };
  }
  if (val === 'accepted' || val === 'accept') {
    return { answer: { ...raw, answer: 'accepted' }, status: 'accepted' };
  }
  throw new CliError(EXIT.ERROR, `配方回答含未知取值：${JSON.stringify(val)}`);
}

// Both normalization and planning consult the same explicit answer, never the old recipe list.
export const explicitRecipeSteps = Object.freeze([
  { id: 'formal-verification', key: '3.E.formal_verification', declineTag: 'formal-recipe-declined' },
  { id: 'property-testing', key: '3.F.property_testing', declineTag: 'property-recipe-declined' },
  { id: 'command-guardrails', key: '3.G.command_guardrails', declineTag: 'command-guardrails-declined' }
]);

// Only reason is free-form metadata; an unknown key must never grant consent.
const explicitChoiceFields = new Set(['answer', 'status', 'asked', 'pending', 'reason']);
export function explicitRecipeChoice(raw, {key, declineTag}) {
  const normalize = value => normalizeOptionalRecipeChoice(value, { declineTag });
  if (!isPlainObject(raw)) return normalize(raw);
  if (Object.keys(raw).some(field => !explicitChoiceFields.has(field))) {
    throw new CliError(EXIT.ERROR, `${key}: 配方回答含未知字段`);
  }
  for (const field of ['asked', 'pending']) {
    if (Object.hasOwn(raw, field) && typeof raw[field] !== 'boolean') {
      throw new CliError(EXIT.ERROR, `${key}: ${field} 必须是布尔值`);
    }
  }
  if (Object.hasOwn(raw, 'reason') && typeof raw.reason !== 'string') {
    throw new CliError(EXIT.ERROR, `${key}: reason 必须是字符串`);
  }
  if (Object.hasOwn(raw, 'answer') && Object.hasOwn(raw, 'status')) {
    if (typeof raw.answer !== 'string' || typeof raw.status !== 'string' || normalize(raw.answer).status !== normalize(raw.status).status) {
      throw new CliError(EXIT.ERROR, `${key}: answer 与 status 冲突`);
    }
    if (raw.pending !== true && raw.asked !== false) return normalize(raw.answer);
  }
  return normalize(raw);
}

function inspectReadbackContext(readbackFile) {
  if (readbackFile === null || readbackFile === undefined) {
    return { rerunZeroQuestions: false, hasHookWiredSlot: false, hookState: null };
  }
  if (!isPlainObject(readbackFile) || readbackFile.schema !== 'lazypack-facts/1' || !Array.isArray(readbackFile.facts) || !Array.isArray(readbackFile.judgments) || readbackFile.judgments.length !== 0) {
    throw new CliError(EXIT.ERROR, 'readback 文件必须是合法的 lazypack-facts/1 JSON（judgments 为空）');
  }
  if (typeof readbackFile.machineFp !== 'string' || digest(readbackFile.facts) !== readbackFile.machineFp) {
    throw new CliError(EXIT.ERROR, 'readback 文件的 facts 段与 machineFp 不一致');
  }
  const hookFact = readbackFile.facts.find((f) => f.kind === 'hook-managed-block');
  if (!hookFact || !isPlainObject(hookFact.value)) {
    throw new CliError(EXIT.ERROR, 'readback 文件缺少 hook-managed-block 事实');
  }
  const hookState = hookFact.value.state;
  const rerunZeroQuestions = hookState === 'valid' || hookState === 'no-provenance';
  const hasHookWiredSlot = readbackFile.facts.some((f) => f.kind === 'hook-slot' && f.value?.status === 'wired');
  return { rerunZeroQuestions, hasHookWiredSlot, hookState };
}

export function normalizeAnswersFile({ cwd, rawAnswers, factsFile = null, readbackFile = null, skillRoot }) {
  const repoRoot = realRepoRoot(cwd);
  if (!isPlainObject(rawAnswers)) {
    throw new CliError(EXIT.ERROR, '输入回答文件顶层必须是对象');
  }

  let origin;
  let srcAnswers;
  let rulings = [];
  if (rawAnswers.schema === ANSWERS_SCHEMA) {
    origin = rawAnswers.origin;
    if (!['interactive', 'preset'].includes(origin)) {
      throw new CliError(EXIT.ERROR, `回答文件的 origin 必须是 interactive 或 preset，收到 ${JSON.stringify(origin)}`);
    }
    if (!isPlainObject(rawAnswers.answers)) {
      throw new CliError(EXIT.ERROR, '回答文件缺少 answers 对象');
    }
    srcAnswers = rawAnswers.answers;
    rulings = rawAnswers.rulings ?? [];
  } else if (isPlainObject(rawAnswers.step3_answers)) {
    origin = rawAnswers.origin ?? 'preset';
    if (!['interactive', 'preset'].includes(origin)) {
      throw new CliError(EXIT.ERROR, `回答文件的 origin 必须是 interactive 或 preset，收到 ${JSON.stringify(origin)}`);
    }
    srcAnswers = rawAnswers.step3_answers;
    rulings = rawAnswers.rulings ?? [];
  } else {
    throw new CliError(EXIT.ERROR, `无法识别的回答文件格式：需要 schema=${ANSWERS_SCHEMA} 或 step3_answers`);
  }

  if (!Array.isArray(rulings)) throw new CliError(EXIT.ERROR, '回答文件的 rulings 必须是数组');
  for (const [index, ruling] of rulings.entries()) {
    if (!isPlainObject(ruling) || typeof ruling.judgment !== 'string' || typeof ruling.adopt !== 'boolean') {
      throw new CliError(EXIT.ERROR, `回答文件的 rulings[${index}] 必须是对象，含字符串 judgment 与布尔 adopt`);
    }
  }

  const effectiveRepoVisibility = resolveEffectiveRepoVisibility(rawAnswers, factsFile);
  const boundaries = scanRepoBoundaries(repoRoot);
  const readbackCtx = inspectReadbackContext(readbackFile);

  // 提取已有 facts 上下文（若提供）
  const residentFact = factsFile?.facts?.find((f) => f.kind === 'resident-entry')?.value ?? null;
  const boundaryFact = factsFile?.facts?.find((f) => f.kind === 'doc-boundaries')?.value ?? null;
  const hasExistingCommands = Boolean(factsFile?.facts?.some((f) => f.kind === 'existing-command')) || readbackCtx.hasHookWiredSlot;

  const existingSetup = isPlainObject(srcAnswers.setup) ? srcAnswers.setup : {};

  // 3.A 留存偏好
  const retentionRaw = srcAnswers['3.A.retention'] !== undefined
    ? srcAnswers['3.A.retention']
    : existingSetup.retention !== undefined
      ? existingSetup.retention
      : undefined;
  const retentionNorm = normalizeRetentionAnswer(repoRoot, retentionRaw, effectiveRepoVisibility, skillRoot, boundaries);

  // 3.A 同主题冲突与文档归属
  const docHomesNorm = normalizeDocumentHomesAnswer(srcAnswers['3.A.document_homes']);

  // 3.B 语言与质量门禁配置
  const gateConfigRaw = srcAnswers['3.B.gate_config'];
  let gateStatus = 'configured';
  let presetAnswer = srcAnswers['3.B.preset'] ?? existingSetup.preset ?? null;
  let hookManager = existingSetup.hookManager ?? 'native';

  if (
    gateConfigRaw === '暂不配置' ||
    gateConfigRaw === 'gate-unconfigured' ||
    gateConfigRaw?.status === 'gate-unconfigured' ||
    gateConfigRaw?.answer === '暂不配置'
  ) {
    gateStatus = 'gate-unconfigured';
    presetAnswer = null;
    if (existingSetup.hookManager === undefined && !readbackCtx.hasHookWiredSlot && !hasExistingCommands) {
      hookManager = 'none';
    }
  } else if (isPlainObject(presetAnswer) && (presetAnswer.asked === false || presetAnswer.answer === 'declined' || presetAnswer.pending === true)) {
    gateStatus = presetAnswer.pending === true ? 'pending' : presetAnswer.asked === false ? 'not-asked' : 'declined';
    presetAnswer = null;
    if (!hasExistingCommands) hookManager = 'none';
  } else if (isPlainObject(presetAnswer) && isPlainObject(presetAnswer.slots)) {
    const slotValues = ALLOWED_SLOTS.map((slot) => presetAnswer.slots[slot]);
    const allStrings = slotValues.every((v) => typeof v === 'string');
    if (allStrings) {
      if (typeof presetAnswer.id !== 'string' || !ALLOWED_GATE_PRESETS.includes(presetAnswer.id)) {
        throw new CliError(EXIT.ERROR, `3.B.preset.id 必须是 ${ALLOWED_GATE_PRESETS.join(' 或 ')}，收到 ${JSON.stringify(presetAnswer.id)}`);
      }
      const installPolicy = presetAnswer.installPolicy ?? 'run';
      if (!ALLOWED_INSTALL_POLICIES.includes(installPolicy)) {
        throw new CliError(EXIT.ERROR, `3.B.preset.installPolicy 必须是 ${ALLOWED_INSTALL_POLICIES.join(' 或 ')}`);
      }
      const testBaseline = presetAnswer.testBaseline ?? 'not-run';
      if (!ALLOWED_TEST_BASELINES.includes(testBaseline)) {
        throw new CliError(EXIT.ERROR, `3.B.preset.testBaseline 必须是 ${ALLOWED_TEST_BASELINES.join(' 或 ')}`);
      }
      for (const slot of ALLOWED_SLOTS) {
        if (!['accept', 'decline', 'n/a'].includes(presetAnswer.slots[slot])) {
          throw new CliError(EXIT.ERROR, `3.B.preset.slots.${slot} 非法：${JSON.stringify(presetAnswer.slots[slot])}`);
        }
      }
      const hasAccept = slotValues.some((v) => v === 'accept');
      const newProject = Boolean(presetAnswer.newProject);
      if (!hasAccept && !newProject) {
        // 全拒绝分支：无配方采纳且非新仓初始化
        gateStatus = hasExistingCommands ? 'existing-only' : 'all-declined';
        presetAnswer = null;
        if (!hasExistingCommands) hookManager = 'none';
      } else {
        presetAnswer = {
          mode: 'declarative',
          id: presetAnswer.id,
          ...(presetAnswer.version !== undefined ? { version: presetAnswer.version } : {}),
          newProject,
          installPolicy,
          testBaseline,
          ...(presetAnswer.cli_bin !== undefined ? { cli_bin: presetAnswer.cli_bin } : {}),
          ...(presetAnswer.mcp_server !== undefined ? { mcp_server: presetAnswer.mcp_server } : {}),
          slots: Object.fromEntries(ALLOWED_SLOTS.map((slot) => [slot, presetAnswer.slots[slot]]))
        };
      }
    }
  } else if (presetAnswer === null) {
    gateStatus = hasExistingCommands ? 'existing-only' : 'no-preset';
    if (!hasExistingCommands && existingSetup.hookManager === undefined) {
      hookManager = 'none';
    }
  }

  const mutationNorm = normalizeOptionalRecipeChoice(
    srcAnswers['3.B.mutation_recipe'] ?? { asked: false, reason: '未询问变异测试配方' },
    { declineTag: 'declined' }
  );

  // 3.C UI 配方（独立于 3.B）：interactive 缺席记 pending，preset 缺席按默认拒绝
  const uiRaw = srcAnswers['3.C.ui_recipe'] ?? (origin === 'interactive' ? { pending: true } : { answer: 'ui-recipe-declined' });
  const uiNorm = normalizeOptionalRecipeChoice(uiRaw, { declineTag: 'ui-recipe-declined' });
  let uiRecipeStatus = uiNorm.status;
  const uiDirEmpty = boundaryFact ? boundaryFact.uiDirEmpty : boundaries.uiDirEmpty;
  if (uiNorm.status === 'accepted' && !uiDirEmpty) {
    uiRecipeStatus = 'ui-recipe-conflict-non-empty-dir';
  }

  // 3.D 执行方法层按需配方（独立于 3.B/3.C）
  const playbooksRaw = srcAnswers['3.D.execution_playbooks'] ??
    (Array.isArray(existingSetup.recipes) && existingSetup.recipes.includes('execution-playbooks')
      ? { answer: 'accepted' }
      : { answer: 'playbooks-recipe-declined' });
  const playbooksNorm = normalizeOptionalRecipeChoice(playbooksRaw, { declineTag: 'playbooks-recipe-declined' });

  const residentEntry = existingSetup.residentEntry
    ?? rawAnswers.assumed?.resident_entry
    ?? residentFact?.selected
    ?? 'AGENTS.md';
  if (!['AGENTS.md', 'CLAUDE.md'].includes(residentEntry)) {
    throw new CliError(EXIT.ERROR, `residentEntry 必须是 AGENTS.md 或 CLAUDE.md，收到 ${JSON.stringify(residentEntry)}`);
  }

  const recipeSet = new Set(Array.isArray(existingSetup.recipes) ? existingSetup.recipes : []);
  if (playbooksNorm.status === 'accepted') recipeSet.add('execution-playbooks');
  const normalizedAnswers = { ...srcAnswers };
  for (const step of explicitRecipeSteps) {
    const choice = explicitRecipeChoice(srcAnswers[step.key], step);
    normalizedAnswers[step.key] = choice.answer;
    if (choice.status === 'accepted') recipeSet.add(step.id);
    else recipeSet.delete(step.id);
  }
  const recipes = [...recipeSet];

  let artifactsConfig = existingSetup.artifacts;
  if (docHomesNorm.zeroWriteGate) {
    artifactsConfig = {
      enabled: true,
      ...(isPlainObject(existingSetup.artifacts) ? existingSetup.artifacts : {}),
      zeroWriteGate: docHomesNorm.zeroWriteGate
    };
  }

  delete normalizedAnswers.setup;
  normalizedAnswers['3.A.retention'] = retentionNorm.answer;
  normalizedAnswers['3.A.document_homes'] = docHomesNorm.answer;
  if (gateStatus === 'gate-unconfigured') {
    normalizedAnswers['3.B.gate_config'] = { status: 'gate-unconfigured' };
  }
  normalizedAnswers['3.B.preset'] = gateStatus === 'pending' ? { pending: true } : presetAnswer;
  normalizedAnswers['3.B.mutation_recipe'] = mutationNorm.answer;
  normalizedAnswers['3.C.ui_recipe'] = uiRecipeStatus === 'ui-recipe-conflict-non-empty-dir'
    ? { answer: 'ui-recipe-declined', conflict: '目录非空，退出 UI 配方' }
    : uiNorm.answer;
  normalizedAnswers['3.D.execution_playbooks'] = playbooksNorm.answer;

  const setup = {
    residentEntry,
    retention: retentionNorm.setupRetention,
    preset: presetAnswer,
    hookManager,
    ...(existingSetup.stage ? { stage: existingSetup.stage } : {}),
    ...(recipes.length > 0 ? { recipes } : {}),
    ...(artifactsConfig ? { artifacts: artifactsConfig } : {})
  };
  normalizedAnswers.setup = setup;

  return {
    schema: ANSWERS_SCHEMA,
    origin,
    ...(origin === 'preset' ? { presetSourceNotice: '回答来自预置文件' } : {}),
    answers: normalizedAnswers,
    rulings,
    normalizedMeta: {
      effectiveRepoVisibility,
      rawQaBinding: retentionNorm.rawQaBinding,
      disclosures: retentionNorm.disclosures,
      gateStatus,
      zeroWriteGate: docHomesNorm.zeroWriteGate,
      uiRecipeStatus,
      playbooksStatus: playbooksNorm.status,
      rerunZeroQuestions: readbackCtx.rerunZeroQuestions
    }
  };
}

// ---------------------------------------------------------------------------
// 第 5.6 步：docs/ARTIFACTS.md 受管写入、Section 3 合并、单次原子写盘与核验
// ---------------------------------------------------------------------------

export function isArtifactsRegisterAction(action) {
  return isPlainObject(action) && action.action === 'artifacts-register-write';
}

export function sampleLayer0DependencyState(repoRoot, sampleArtifactStateFn) {
  const result = {};
  for (const dep of ARTIFACT_REGISTER_DEPS) {
    if (dep.path === 'docs/agents/issue-tracker.md') {
      result[dep.path] = checkIssueTrackerSubstantive(repoRoot).ok ? 'managed' : 'missing';
    } else {
      result[dep.path] = sampleArtifactStateFn(repoRoot, dep.path);
    }
  }
  return result;
}

function escapeCell(text) {
  return String(text).replaceAll('|', '\\|').replace(/\r?\n/g, '<br>');
}

function markdownHeadingSlug(text) {
  return text
    .trim()
    .toLowerCase()
    .replace(/[^\w\u4e00-\u9fa5\-_ ]+/g, '')
    .trim()
    .replace(/\s+/g, '-');
}

function hasMarkdownAnchor(fileAbs, anchor) {
  const text = normalizeTemplateText(fs.readFileSync(fileAbs, 'utf8'));
  const lines = text.split('\n');
  let fence = null;
  const want = anchor.toLowerCase();
  for (const line of lines) {
    const f = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (fence) {
      if (f && f[1][0] === fence.ch && f[1].length >= fence.len && f[2].trim() === '') fence = null;
      continue;
    }
    if (f && !(f[1][0] === '`' && f[2].includes('`'))) {
      fence = { ch: f[1][0], len: f[1].length };
      continue;
    }
    const m = /^#{1,6}[ \t]+(.+?)(?:[ \t]+#+)?[ \t]*$/.exec(line);
    if (m && markdownHeadingSlug(m[1]) === want) return true;
  }
  return false;
}

function normalizeSection3Key(rawKey, kind = null) {
  if (typeof rawKey !== 'string') throw new CliError(EXIT.ERROR, 'Section 3 条目 key 必须是字符串');
  const trimmed = rawKey.trim();
  if (!trimmed || /[\r\n]/.test(trimmed)) {
    throw new CliError(EXIT.ERROR, `Section 3 条目 key 必须是非空单行字符串：${JSON.stringify(rawKey)}`);
  }
  if (kind === 'external-url' || /^https?:\/\//i.test(trimmed)) {
    let url;
    try {
      url = new URL(trimmed);
    } catch {
      throw new CliError(EXIT.ERROR, `Section 3 external-url 非法：${trimmed}`);
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      throw new CliError(EXIT.ERROR, `Section 3 external-url 只允许 http/https：${trimmed}`);
    }
    if (url.username !== '' || url.password !== '') {
      throw new CliError(EXIT.UNSAFE, `UNSAFE_SECTION3_ENTRY: Section 3 external-url 禁止包含凭据或 userinfo：${url.origin}${url.pathname}`);
    }
    return url.href;
  }
  if (kind === 'private-binding' || (SAFE_ALIAS_RE.test(trimmed) && !/^[A-Za-z]:/.test(trimmed))) {
    if (!SAFE_ALIAS_RE.test(trimmed) || /^[A-Za-z]:/.test(trimmed)) {
      throw new CliError(EXIT.ERROR, `Section 3 private-binding 必须是安全别名（如 vault:raw-qa）：${trimmed}`);
    }
    return trimmed;
  }
  const hashIdx = trimmed.indexOf('#');
  const rawPath = hashIdx >= 0 ? trimmed.slice(0, hashIdx) : trimmed;
  const anchor = hashIdx >= 0 ? trimmed.slice(hashIdx + 1) : '';
  const cleanRel = rawPath.replaceAll('\\', '/').replace(/^\.\//, '').replace(/\/+$/, '');
  const safeRel = shellPath(cleanRel);
  if (hashIdx >= 0) {
    if (!anchor) throw new CliError(EXIT.ERROR, `Section 3 章节锚点不能为空：${trimmed}`);
    return `${safeRel}#${anchor}`;
  }
  return kind === 'directory' ? `${safeRel}/` : safeRel;
}

function normalizeExistingCellKey(cellRaw) {
  let cell = cellRaw.trim();
  if (cell.startsWith('`') && cell.endsWith('`') && cell.length >= 2) {
    cell = cell.slice(1, -1).trim();
  }
  const linkMatch = /^\[([^\]]+)\]\(([^)\s]+)(?:\s+"[^"]*")?\)$/.exec(cell);
  const keys = [];
  const pushKey = (candidate) => {
    const t = candidate.trim();
    if (!t) return;
    if (/^https?:\/\//i.test(t)) {
      try { keys.push(new URL(t).href); } catch { keys.push(t); }
      return;
    }
    if (SAFE_ALIAS_RE.test(t) && !/^[A-Za-z]:/.test(t)) {
      keys.push(t);
      return;
    }
    const hashIdx = t.indexOf('#');
    const pathPart = (hashIdx >= 0 ? t.slice(0, hashIdx) : t).replaceAll('\\', '/').replace(/^\.\//, '').replace(/\/+$/, '');
    const anchorPart = hashIdx >= 0 ? t.slice(hashIdx) : '';
    if (pathPart) {
      keys.push(`${pathPart}${anchorPart}`);
      if (!anchorPart) keys.push(`${pathPart}/`);
    }
  };
  if (linkMatch) {
    pushKey(linkMatch[1]);
    const href = linkMatch[2];
    if (/^https?:\/\//i.test(href) || (SAFE_ALIAS_RE.test(href) && !/^[A-Za-z]:/.test(href))) {
      pushKey(href);
    } else {
      const { pathname, hash } = parseMarkdownUrl(href);
      if (pathname) {
        const fromDocs = path.posix.normalize(path.posix.join('docs', pathname)).replace(/\/+$/, '');
        if (!fromDocs.startsWith('..')) {
          keys.push(`${fromDocs}${hash}`);
          if (!hash) keys.push(`${fromDocs}/`);
        }
      }
    }
  } else {
    pushKey(cell);
  }
  return [...new Set(keys)];
}

export function validateSection3Entry(repoRoot, rawEntry, { plannedFiles = new Set(), plannedDirs = new Set(), checkDiskNow = false } = {}) {
  if (!isPlainObject(rawEntry)) {
    throw new CliError(EXIT.ERROR, 'Section 3 登记项必须是对象');
  }
  if (!SECTION3_ENTRY_KINDS.includes(rawEntry.kind)) {
    throw new CliError(EXIT.ERROR, `Section 3 条目 kind 非法：${JSON.stringify(rawEntry.kind)}`);
  }
  if (!ARTIFACTS_LOGICAL_ZONES.includes(rawEntry.zone)) {
    throw new CliError(EXIT.ERROR, `Section 3 条目 zone 必须是八大逻辑区域之一，收到 ${JSON.stringify(rawEntry.zone)}`);
  }
  if (!ARTIFACTS_STATUSES.includes(rawEntry.status)) {
    throw new CliError(EXIT.ERROR, `Section 3 条目 status 必须是固定 6 状态词之一（禁止写入在途流程状态），收到 ${JSON.stringify(rawEntry.status)}`);
  }
  if (typeof rawEntry.maintainerTrigger !== 'string' || rawEntry.maintainerTrigger.trim() === '') {
    throw new CliError(EXIT.ERROR, `Section 3 条目 ${rawEntry.key} 缺少 maintainerTrigger`);
  }
  if (typeof rawEntry.description !== 'string' || rawEntry.description.trim() === '') {
    throw new CliError(EXIT.ERROR, `Section 3 条目 ${rawEntry.key} 缺少 description`);
  }

  const key = normalizeSection3Key(rawEntry.key, rawEntry.kind);
  if (rawEntry.kind === 'private-binding') {
    if (rawEntry.sessionBound !== true) {
      throw new CliError(EXIT.ERROR, `UNBOUND_PRIVATE_BINDING: 私有存储别名 ${key} 未完成当前会话授权绑定（unbound），禁止预登记`);
    }
  } else if (rawEntry.kind === 'local-file' || rawEntry.kind === 'retention-seed') {
    if (key.includes('#')) {
      throw new CliError(EXIT.ERROR, `${rawEntry.kind} 不应含章节锚点（请用 local-section）：${key}`);
    }
    const sens = isExcludedOrSensitive(key);
    if (sens.excluded && sens.reason === 'sensitive_file') {
      throw new CliError(EXIT.UNSAFE, `UNSAFE_SECTION3_ENTRY: 禁止登记敏感凭据路径 ${key}`);
    }
    const target = resolveSafeRepoTarget(repoRoot, key, { expectedKind: 'file' });
    const willBeCreated = plannedFiles.has(key);
    if (target.stat) {
      if (target.stat.size === 0) {
        throw new CliError(EXIT.ERROR, `SECTION3_EMPTY_FILE: 登记文件为空（0 字节），拒绝登记：${key}`);
      }
    } else if (checkDiskNow || !willBeCreated) {
      throw new CliError(EXIT.ERROR, `SECTION3_MISSING_TARGET: 登记文件在磁盘不存在：${key}`);
    }
  } else if (rawEntry.kind === 'local-section') {
    const hashIdx = key.indexOf('#');
    if (hashIdx <= 0) {
      throw new CliError(EXIT.ERROR, `local-section 必须采用 <path>#<anchor> 形式：${key}`);
    }
    const rel = key.slice(0, hashIdx);
    const anchor = key.slice(hashIdx + 1);
    const sens = isExcludedOrSensitive(rel);
    if (sens.excluded && sens.reason === 'sensitive_file') {
      throw new CliError(EXIT.UNSAFE, `UNSAFE_SECTION3_ENTRY: 禁止登记敏感凭据路径 ${rel}`);
    }
    const target = resolveSafeRepoTarget(repoRoot, rel, { expectedKind: 'file' });
    if (!target.stat || target.stat.size === 0) {
      throw new CliError(EXIT.ERROR, `SECTION3_MISSING_TARGET: 章节宿主文件不存在或为空：${rel}`);
    }
    if (!hasMarkdownAnchor(target.abs, anchor)) {
      throw new CliError(EXIT.ERROR, `SECTION3_MISSING_ANCHOR: 文件 ${rel} 中找不到对应章节锚点 #${anchor}`);
    }
  } else if (rawEntry.kind === 'directory') {
    const dirRel = key.replace(/\/+$/, '');
    const target = resolveSafeRepoTarget(repoRoot, dirRel, { expectedKind: 'directory' });
    const willBeCreated = plannedDirs.has(dirRel);
    if (!target.stat && (checkDiskNow || !willBeCreated)) {
      throw new CliError(EXIT.ERROR, `SECTION3_MISSING_TARGET: 登记目录在磁盘不存在：${dirRel}`);
    }
  }

  return {
    key,
    kind: rawEntry.kind,
    zone: rawEntry.zone,
    status: rawEntry.status,
    maintainerTrigger: rawEntry.maintainerTrigger.trim(),
    description: rawEntry.description.trim(),
    ...(rawEntry.sessionBound === true ? { sessionBound: true } : {})
  };
}

function formatSection3Row(entry) {
  const displayPath = entry.kind === 'external-url' || entry.kind === 'private-binding'
    ? escapeCell(entry.key)
    : (() => {
        const hashIdx = entry.key.indexOf('#');
        const p = hashIdx >= 0 ? entry.key.slice(0, hashIdx) : entry.key;
        const h = hashIdx >= 0 ? entry.key.slice(hashIdx) : '';
        let relFromDocs = path.posix.relative('docs', p);
        if (entry.key.endsWith('/') && !relFromDocs.endsWith('/')) relFromDocs += '/';
        return `[${escapeCell(entry.key)}](${relFromDocs}${h})`;
      })();
  return `| ${displayPath} | ${escapeCell(entry.zone)} | ${entry.status} | ${escapeCell(entry.maintainerTrigger)} | ${escapeCell(entry.description)} |`;
}

export function renderArtifactsManagedBody({ templateText, src, gen, commands, artifacts }) {
  let rendered = normalizeTemplateText(templateText);
  const inputPayload = {
    artifacts,
    commands,
    gen,
    platform: 'generic',
    src
  };
  const inputDigest = fp16(Buffer.from(canonicalJson(inputPayload), 'utf8'));

  for (const dep of ARTIFACT_REGISTER_DEPS) {
    if (artifacts[dep.path] === 'managed') {
      rendered = rendered.split(dep.token).join(dep.row);
    } else {
      const stripped = rendered.replace(new RegExp(`^${dep.token}\\r?\\n`, 'm'), '');
      if (stripped === rendered || stripped.includes(dep.token)) {
        throw new CliError(EXIT.ERROR, `templates/ARTIFACTS.md 缺少预期的登记行占位：${dep.token}`);
      }
      rendered = stripped;
    }
  }

  rendered = rendered.split('__GEN__').join(gen).split('__INPUT__').join(inputDigest);
  const tempBuf = Buffer.from(rendered, 'utf8');
  const scan0 = scanBlock(tempBuf);
  if (!scan0.present || !scan0.wellFormed) {
    throw new CliError(EXIT.ERROR, 'templates/ARTIFACTS.md 托管块标记不完整');
  }
  const fp = fp16(lfNormalize(scan0.body));
  const fullText = rendered.split('__FP__').join(fp);
  const fullBuf = Buffer.from(fullText, 'utf8');
  const scanFull = scanBlock(fullBuf);
  const header = parseStrictMarkers(scanFull.startLine.text, scanFull.endLine.text);
  if (!header.ok || header.block !== ARTIFACTS_BLOCK) {
    throw new CliError(EXIT.ERROR, '渲染后的 ARTIFACTS.md 托管块 header 非法');
  }
  if (RESERVED_TOKEN.test(scanFull.startLine.text) || RESERVED_TOKEN.test(scanFull.body.toString('utf8'))) {
    throw new CliError(EXIT.ERROR, '渲染后的 ARTIFACTS.md 含未展开保留占位符');
  }
  const blockLf = fullBuf.subarray(scanFull.blockStart, scanFull.blockEnd);
  return {
    fullText,
    blockLf,
    header,
    inputDigest,
    fp
  };
}

function splitTemplateForArtifacts(templateText) {
  const norm = normalizeTemplateText(templateText);
  const idx = norm.indexOf('\n## 3.');
  if (idx < 0) {
    throw new CliError(EXIT.ERROR, 'templates/ARTIFACTS.md 缺少 ## 3. 协作区模板');
  }
  return {
    headAndSection2: norm.slice(0, idx + 1),
    section3Template: norm.slice(idx + 1)
  };
}

function stripCommentBlocksInText(line, inHtmlComment) {
  let out = '';
  let i = 0;
  let commenting = inHtmlComment;
  while (i < line.length) {
    if (commenting) {
      const end = line.indexOf('-->', i);
      if (end === -1) return { visible: out, inHtmlComment: true };
      commenting = false;
      i = end + 3;
    } else {
      const start = line.indexOf('<!--', i);
      if (start === -1) {
        out += line.slice(i);
        break;
      }
      out += line.slice(i, start);
      commenting = true;
      i = start + 4;
    }
  }
  return { visible: out, inHtmlComment: commenting };
}

function isMarkdownDividerRow(line) {
  const t = line.trim();
  if (!t.startsWith('|')) return false;
  const cells = t.split('|').slice(1, -1).map((c) => c.trim());
  return cells.length > 0 && cells.every((c) => /^:?-{3,}:?$/.test(c));
}

function parseTableRowCells(line) {
  const t = line.trim();
  if (!t.startsWith('|')) return null;
  const parts = t.split('|');
  if (parts.length < 3) return null;
  const inner = t.endsWith('|') ? parts.slice(1, -1) : parts.slice(1);
  return inner.map((c) => c.trim());
}

function splitBufferLinesWithOffsets(buf) {
  if (!buf || buf.length === 0) return [];
  const lines = [];
  let start = 0;
  for (let i = 0; i < buf.length; i += 1) {
    if (buf[i] === 0x0a) {
      const hasCr = i > start && buf[i - 1] === 0x0d;
      const textEnd = hasCr ? i - 1 : i;
      const end = i + 1;
      lines.push({
        start,
        textEnd,
        end,
        text: buf.subarray(start, textEnd).toString('utf8'),
        hasEol: true
      });
      start = end;
    }
  }
  if (start < buf.length) {
    lines.push({
      start,
      textEnd: buf.length,
      end: buf.length,
      text: buf.subarray(start, buf.length).toString('utf8'),
      hasEol: false
    });
  }
  return lines;
}

function analyzeSection3Tables(suffixInput) {
  const buf = Buffer.isBuffer(suffixInput) ? suffixInput : Buffer.from(suffixInput, 'utf8');
  const lineInfos = splitBufferLinesWithOffsets(buf);
  const lines = lineInfos.map((info) => info.text);
  // 找到 ## 3. 起始行及可选下一 ## 标题
  let sec3Start = -1;
  let sec3End = lines.length;
  let fence = null;
  let inComment = false;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const f = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (fence) {
      if (f && f[1][0] === fence.ch && f[1].length >= fence.len && mClose(f[2])) fence = null;
      continue;
    }
    if (f && !(f[1][0] === '`' && f[2].includes('`'))) {
      fence = { ch: f[1][0], len: f[1].length };
      continue;
    }
    const stripped = stripCommentBlocksInText(line, inComment);
    inComment = stripped.inHtmlComment;
    const vis = stripped.visible;
    if (sec3Start === -1 && /^##[ \t]+3\./.test(vis)) {
      sec3Start = i;
    } else if (sec3Start !== -1 && /^##[ \t]+[^3]/.test(vis)) {
      sec3End = i;
      break;
    }
  }

  if (sec3Start === -1) {
    return { hasSection3: false, existingKeys: new Set(), compatibleTableEndLine: -1, sec3EndLine: lines.length, lineInfos };
  }

  const existingKeys = new Set();
  const tables = [];
  let activeTable = null;
  fence = null;
  inComment = false;
  for (let i = sec3Start + 1; i < sec3End; i += 1) {
    const line = lines[i];
    const f = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (fence) {
      if (f && f[1][0] === fence.ch && f[1].length >= fence.len && mClose(f[2])) fence = null;
      activeTable = null;
      continue;
    }
    if (f && !(f[1][0] === '`' && f[2].includes('`'))) {
      fence = { ch: f[1][0], len: f[1].length };
      activeTable = null;
      continue;
    }
    const stripped = stripCommentBlocksInText(line, inComment);
    inComment = stripped.inHtmlComment;
    const vis = stripped.visible.trim();

    if (vis.startsWith('|')) {
      const cells = parseTableRowCells(vis);
      if (!cells) continue;
      if (!activeTable) {
        activeTable = { headerLine: i, headerCells: cells, dividerLine: -1, lastRowLine: i };
        tables.push(activeTable);
      } else if (activeTable.dividerLine === -1 && isMarkdownDividerRow(vis)) {
        activeTable.dividerLine = i;
        activeTable.lastRowLine = i;
      } else {
        activeTable.lastRowLine = i;
        for (const k of normalizeExistingCellKey(cells[0])) existingKeys.add(k);
      }
    } else if (vis !== '' || !inComment) {
      // 若注释块包含行尾被注释的示例行且紧邻表尾，不拆散同表注释，但非空非表格正文会结束表格
      if (vis !== '') activeTable = null;
    }
  }

  // 兼容 5 列表头：存在 5 列且有分隔线
  const compatTable = [...tables].reverse().find((t) => t.dividerLine !== -1 && t.headerCells.length === 5) ?? null;
  return {
    hasSection3: true,
    existingKeys,
    compatibleTableEndLine: compatTable ? compatTable.lastRowLine : -1,
    sec3EndLine: sec3End,
    lineInfos
  };
}

function mClose(rest) {
  return rest.trim() === '';
}

function toEolBuffer(lfText, eol) {
  const norm = lfText.replace(/\r?\n/g, '\n');
  const out = eol === 'crlf' ? norm.replace(/\n/g, '\r\n') : norm;
  return Buffer.from(out, 'utf8');
}

function insertRowsIntoExistingSection3Buffer(rawSuffixBuf, analysis, rowsToAdd, eolStr) {
  if (rowsToAdd.length === 0) return rawSuffixBuf;
  const { lineInfos, compatibleTableEndLine, sec3EndLine } = analysis;

  if (compatibleTableEndLine >= 0) {
    const anchorLine = lineInfos[compatibleTableEndLine];
    const before = rawSuffixBuf.subarray(0, anchorLine.end);
    const after = rawSuffixBuf.subarray(anchorLine.end);
    const prefixEol = anchorLine.hasEol ? '' : eolStr;
    const inserted = Buffer.from(`${prefixEol}${rowsToAdd.join(eolStr)}${eolStr}`, 'utf8');
    return Buffer.concat([before, inserted, after]);
  }

  // 旧项目 Section 3 表头不兼容：不动旧表，在 Section 3 末尾精确字节处追加独立兼容 5 列表格
  const compatRows = [
    '| 产物相对路径 / 锚点 | 逻辑区域 | 状态 | 维护者 / 更新触发 | 来源 / 替代关系 / 依据说明 |',
    '|---|---|---|---|---|',
    ...rowsToAdd
  ];
  if (sec3EndLine < lineInfos.length) {
    const nextHeadingLine = lineInfos[sec3EndLine];
    const prevLine = sec3EndLine > 0 ? lineInfos[sec3EndLine - 1] : null;
    const before = rawSuffixBuf.subarray(0, nextHeadingLine.start);
    const after = rawSuffixBuf.subarray(nextHeadingLine.start);
    const needsLeadingBlank = prevLine && prevLine.text.trim() !== '';
    const lead = prevLine && !prevLine.hasEol ? eolStr : '';
    const blank = needsLeadingBlank ? eolStr : '';
    const inserted = Buffer.from(`${lead}${blank}${compatRows.join(eolStr)}${eolStr}${eolStr}`, 'utf8');
    return Buffer.concat([before, inserted, after]);
  }
  const lastLine = lineInfos.length > 0 ? lineInfos[lineInfos.length - 1] : null;
  const lead = lastLine && !lastLine.hasEol ? eolStr : '';
  const blank = lastLine && lastLine.text.trim() !== '' ? eolStr : '';
  const tail = Buffer.from(`${lead}${blank}${compatRows.join(eolStr)}${eolStr}`, 'utf8');
  return Buffer.concat([rawSuffixBuf, tail]);
}

export function mergeArtifactsRegisterBytes({
  existingBuf,
  templateText,
  src,
  gen,
  commands,
  artifacts,
  approvedEntries,
  section3BlockedReason = null
}) {
  const rendered = renderArtifactsManagedBody({ templateText, src, gen, commands, artifacts });
  const effectiveEntries = section3BlockedReason ? [] : (approvedEntries ?? []);
  const { section3Template } = splitTemplateForArtifacts(templateText);

  if (existingBuf === null) {
    // 全新创建：LF 无 BOM，通过同一 Section 3 插入器把条目放在表分隔行之后、示例注释之前
    const normalizedFullLf = `${rendered.fullText.replace(/\n$/, '')}\n`;
    const fullBuf = Buffer.from(normalizedFullLf, 'utf8');
    const fullScan = scanBlock(fullBuf);
    const headBuf = fullBuf.subarray(0, fullScan.blockEnd);
    const sec3Buf = fullBuf.subarray(fullScan.blockEnd);
    const sec3Analysis = analyzeSection3Tables(sec3Buf);
    const addedKeys = [];
    const skippedKeys = [];
    const newRows = [];
    for (const entry of effectiveEntries) {
      const normKey = entry.key;
      const lookupKeys = [normKey, normKey.replace(/\/+$/, '')];
      if (lookupKeys.some((k) => sec3Analysis.existingKeys.has(k))) {
        skippedKeys.push(normKey);
      } else {
        sec3Analysis.existingKeys.add(normKey);
        addedKeys.push(normKey);
        newRows.push(formatSection3Row(entry));
      }
    }
    const nextSec3Buf = newRows.length > 0
      ? insertRowsIntoExistingSection3Buffer(sec3Buf, sec3Analysis, newRows, '\n')
      : sec3Buf;
    return {
      nextBuf: Buffer.concat([headBuf, nextSec3Buf]),
      section2Changed: true,
      section3Changed: newRows.length > 0,
      addedKeys,
      skippedKeys
    };
  }

  const hasBom = existingBuf.length >= 3 && existingBuf[0] === 0xef && existingBuf[1] === 0xbb && existingBuf[2] === 0xbf;
  const bomBuf = hasBom ? Buffer.from([0xef, 0xbb, 0xbf]) : Buffer.alloc(0);
  const bodyBuf = hasBom ? existingBuf.subarray(3) : existingBuf;
  const eol = detectEol(bodyBuf);
  const eolStr = eol === 'crlf' ? '\r\n' : '\n';

  const curScan = scanBlock(existingBuf);
  if (!curScan.present || !curScan.wellFormed) {
    throw new CliError(EXIT.ERROR, 'docs/ARTIFACTS.md 缺少完整托管标记，拒绝合并覆盖');
  }

  const prefixBuf = existingBuf.subarray(hasBom ? 3 : 0, curScan.blockStart);
  const oldBlockBuf = existingBuf.subarray(curScan.blockStart, curScan.blockEnd);
  let newBlockBuf = toEolBuffer(rendered.blockLf.toString('utf8'), eol);
  if (!curScan.blockEndedWithNewline) {
    const s = newBlockBuf.toString('latin1');
    newBlockBuf = Buffer.from(s.replace(/\r?\n$/, ''), 'latin1');
  }
  const section2Changed = !oldBlockBuf.equals(newBlockBuf);
  const chosenBlockBuf = section2Changed ? newBlockBuf : oldBlockBuf;

  const rawSuffixBuf = existingBuf.subarray(curScan.blockEnd);
  const analysis = analyzeSection3Tables(rawSuffixBuf);

  const addedKeys = [];
  const skippedKeys = [];
  const rowsToAdd = [];
  for (const entry of effectiveEntries) {
    const normKey = entry.key;
    const lookupKeys = [normKey, normKey.replace(/\/+$/, '')];
    if (lookupKeys.some((k) => analysis.existingKeys.has(k))) {
      skippedKeys.push(normKey);
    } else {
      analysis.existingKeys.add(normKey);
      addedKeys.push(normKey);
      rowsToAdd.push(formatSection3Row(entry));
    }
  }

  let nextSuffixBuf = rawSuffixBuf;
  let section3Changed = false;
  if (rowsToAdd.length > 0) {
    section3Changed = true;
    if (!analysis.hasSection3) {
      // 原文件缺少 Section 3：保留既有后缀原字节不变，仅在末尾安全追加 Section 3 模板 + 新行
      const templateSec3Lf = `${section3Template.replace(/\n$/, '')}\n`;
      const templateSec3Buf = Buffer.from(templateSec3Lf, 'utf8');
      const templateAnalysis = analyzeSection3Tables(templateSec3Buf);
      const mergedTemplateLfBuf = insertRowsIntoExistingSection3Buffer(templateSec3Buf, templateAnalysis, rowsToAdd, '\n');
      const mergedTemplateNativeBuf = toEolBuffer(mergedTemplateLfBuf.toString('utf8'), eol);

      const endedWithNl = rawSuffixBuf.length === 0
        ? (chosenBlockBuf.length > 0 && chosenBlockBuf[chosenBlockBuf.length - 1] === 0x0a)
        : rawSuffixBuf[rawSuffixBuf.length - 1] === 0x0a;
      const sep = endedWithNl ? Buffer.alloc(0) : Buffer.from(eolStr, 'utf8');
      const lastSuffixLine = analysis.lineInfos.at(-1);
      const needsGap = rawSuffixBuf.length === 0 || (lastSuffixLine && lastSuffixLine.text.trim() !== '');
      const gapBuf = needsGap ? Buffer.from(eolStr, 'utf8') : Buffer.alloc(0);
      nextSuffixBuf = Buffer.concat([rawSuffixBuf, sep, gapBuf, mergedTemplateNativeBuf]);
    } else {
      nextSuffixBuf = insertRowsIntoExistingSection3Buffer(rawSuffixBuf, analysis, rowsToAdd, eolStr);
    }
  }

  const nextBuf = Buffer.concat([bomBuf, prefixBuf, chosenBlockBuf, nextSuffixBuf]);
  return {
    nextBuf,
    section2Changed,
    section3Changed,
    addedKeys,
    skippedKeys
  };
}

function readBundledArtifactsTemplateNormSha256() {
  const abs = fs.realpathSync(BUNDLED_ARTIFACTS_TEMPLATE);
  const text = normalizeTemplateText(fs.readFileSync(abs, 'utf8'));
  return sha256Hex(Buffer.from(text, 'utf8'));
}

export function snapshotArtifactsRegisterBaseline(repoRoot) {
  const target = resolveSafeRepoTarget(repoRoot, ARTIFACTS_PATH, { expectedKind: 'file' });
  if (!target.stat) {
    return { exists: false };
  }
  if (target.stat.nlink !== 1) {
    throw new CliError(EXIT.UNSAFE, `UNSAFE_MULTIPLY_LINKED_ARTIFACT: ${ARTIFACTS_PATH} 存在 ${target.stat.nlink} 个硬链接，拒绝纳入基线`);
  }
  const buf = fs.readFileSync(target.abs);
  const hasBom = buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf;
  const scan = scanBlock(buf);
  if (!scan.present || !scan.wellFormed) {
    return {
      exists: true,
      kind: 'file',
      sha256: sha256Hex(buf),
      nlink: target.stat.nlink,
      blockWellFormed: false
    };
  }
  const prefixBuf = buf.subarray(hasBom ? 3 : 0, scan.blockStart);
  const suffixBuf = buf.subarray(scan.blockEnd);
  const analysis = analyzeSection3Tables(suffixBuf);
  return {
    exists: true,
    kind: 'file',
    sha256: sha256Hex(buf),
    nlink: target.stat.nlink,
    blockWellFormed: true,
    hasBom,
    prefixSha256: sha256Hex(prefixBuf),
    suffixSha256: sha256Hex(suffixBuf),
    existingSection3Keys: [...analysis.existingKeys].sort(compareCodePoints)
  };
}

export function validateArtifactsRegisterAction(action) {
  if (action.path !== ARTIFACTS_PATH || action.block !== ARTIFACTS_BLOCK) {
    throw new CliError(EXIT.ERROR, `PLAN_ACTION_UNAUTHORIZED: artifacts-register-write 只允许操作 ${ARTIFACTS_PATH} (${ARTIFACTS_BLOCK})`);
  }
  if (!['create', 'update', 'replace', 'noop'].includes(action.effect)) {
    throw new CliError(EXIT.ERROR, `PLAN_ACTION_INVALID: artifacts-register-write 的 effect 非法：${action.effect}`);
  }
  if (typeof action.template !== 'string' || action.template.length === 0) {
    throw new CliError(EXIT.ERROR, 'PLAN_ACTION_INVALID: artifacts-register-write 缺少 template');
  }
  if (sha256Hex(Buffer.from(normalizeTemplateText(action.template), 'utf8')) !== readBundledArtifactsTemplateNormSha256()) {
    throw new CliError(EXIT.ERROR, 'PLAN_ACTION_UNAUTHORIZED: artifacts-register-write 的模板与包内 templates/ARTIFACTS.md 不一致');
  }
  if (!isPlainObject(action.replacements) || typeof action.replacements.__GEN__ !== 'string' || typeof action.replacements.__INPUT__ !== 'string') {
    throw new CliError(EXIT.ERROR, 'PLAN_ACTION_INVALID: artifacts-register-write 缺少合法 replacements');
  }
  if (typeof action.src !== 'string' || !/^DECISIONS\.md@\d+\.\d+\.\d+$/.test(action.src)) {
    throw new CliError(EXIT.ERROR, 'PLAN_ACTION_INVALID: artifacts-register-write 缺少合法 src');
  }
  if (!isPlainObject(action.commands) || !isPlainObject(action.artifacts)) {
    throw new CliError(EXIT.ERROR, 'PLAN_ACTION_INVALID: artifacts-register-write 缺少 commands 或 artifacts');
  }
  if (action.section3BlockedReason !== undefined && action.section3BlockedReason !== null && !ZERO_WRITE_GATE_STATES.includes(action.section3BlockedReason)) {
    throw new CliError(EXIT.ERROR, `PLAN_ACTION_INVALID: section3BlockedReason 非法：${action.section3BlockedReason}`);
  }
  if (!Array.isArray(action.section3Entries)) {
    throw new CliError(EXIT.ERROR, 'PLAN_ACTION_INVALID: artifacts-register-write 缺少 section3Entries 数组');
  }
  if (action.section3BlockedReason && action.section3Entries.length > 0) {
    throw new CliError(EXIT.ERROR, 'PLAN_ACTION_INVALID: 存在零写入门禁阻断时 section3Entries 必须为空');
  }
  for (const entry of action.section3Entries) {
    if (!isPlainObject(entry) || !SECTION3_ENTRY_KINDS.includes(entry.kind) || !ARTIFACTS_LOGICAL_ZONES.includes(entry.zone) || !ARTIFACTS_STATUSES.includes(entry.status)) {
      throw new CliError(EXIT.ERROR, `PLAN_ACTION_UNAUTHORIZED: Section 3 登记项非法：${JSON.stringify(entry)}`);
    }
    if (entry.kind === 'private-binding' && entry.sessionBound !== true) {
      throw new CliError(EXIT.ERROR, `PLAN_ACTION_UNAUTHORIZED: 未绑定私有别名禁止进入计划：${entry.key}`);
    }
  }
}

export function buildArtifactsRegisterAction({
  repoRoot,
  artifactsConfig,
  templateText,
  src,
  gen,
  commands,
  plannedManagedPaths,
  priorActions,
  sampleArtifactStateFn,
  paused
}) {
  if (!isPlainObject(artifactsConfig) || artifactsConfig.enabled !== true) {
    return null;
  }
  const preTarget = resolveSafeRepoTarget(repoRoot, ARTIFACTS_PATH, { expectedKind: 'file' });
  if (preTarget.stat && preTarget.stat.nlink !== 1) {
    throw new CliError(EXIT.UNSAFE, `UNSAFE_MULTIPLY_LINKED_ARTIFACT: ${ARTIFACTS_PATH} 存在 ${preTarget.stat.nlink} 个硬链接，拒绝修改`);
  }
  const curState = sampleArtifactStateFn(repoRoot, ARTIFACTS_PATH, ARTIFACTS_BLOCK);
  if (curState === 'paused' || curState === 'broken' || curState === 'drift') {
    paused.push({ path: ARTIFACTS_PATH, block: ARTIFACTS_BLOCK, state: curState });
    return null;
  }

  let existingBuf = null;
  if (curState !== 'missing') {
    const target = resolveSafeRepoTarget(repoRoot, ARTIFACTS_PATH, { expectedKind: 'file' });
    if (target.stat) {
      if (target.stat.nlink !== 1) {
        throw new CliError(EXIT.UNSAFE, `UNSAFE_MULTIPLY_LINKED_ARTIFACT: ${ARTIFACTS_PATH} 存在 ${target.stat.nlink} 个硬链接，拒绝修改`);
      }
      existingBuf = fs.readFileSync(target.abs);
      const scan = scanBlock(existingBuf);
      const header = scan.present && scan.wellFormed ? parseStrictMarkers(scan.startLine.text, scan.endLine.text) : null;
      if (!header?.ok || header.block !== ARTIFACTS_BLOCK || header.fp !== fp16(lfNormalize(scan.body))) {
        paused.push({ path: ARTIFACTS_PATH, block: ARTIFACTS_BLOCK, state: 'drift' });
        return null;
      }
    }
  }

  let zeroWriteGate = artifactsConfig.zeroWriteGate ?? null;
  if (zeroWriteGate !== null && !ZERO_WRITE_GATE_STATES.includes(zeroWriteGate)) {
    throw new CliError(EXIT.ERROR, `answers.setup.artifacts.zeroWriteGate 非法：${JSON.stringify(zeroWriteGate)}`);
  }

  const plannedFiles = new Set(
    priorActions
      .filter((a) => ['managed-block-write', 'seed-copy-if-absent', 'changelog-init-if-absent', 'manifest-init'].includes(a.action) && a.effect !== 'preserve')
      .map((a) => a.path)
  );
  const plannedDirs = new Set(
    priorActions
      .filter((a) => a.action === 'directory-create-if-absent')
      .map((a) => a.path)
  );

  const rawEntries = artifactsConfig.section3Entries ?? [];
  if (!Array.isArray(rawEntries)) {
    throw new CliError(EXIT.ERROR, 'answers.setup.artifacts.section3Entries 必须是数组');
  }

  const validatedEntries = zeroWriteGate
    ? []
    : rawEntries.map((entry) => validateSection3Entry(repoRoot, entry, { plannedFiles, plannedDirs, checkDiskNow: false }));

  // 预估 Layer 0 依赖状态：plannedManagedPaths 中的拟写文件在写后均为 managed，issue-tracker 实时检测
  const artifacts = Object.fromEntries(ARTIFACT_REGISTER_DEPS.map((dep) => [
    dep.path,
    dep.path === 'docs/agents/issue-tracker.md'
      ? (checkIssueTrackerSubstantive(repoRoot).ok ? 'managed' : 'missing')
      : (plannedManagedPaths.has(dep.path) ? 'managed' : sampleArtifactStateFn(repoRoot, dep.path))
  ]));

  const rendered = renderArtifactsManagedBody({ templateText, src, gen, commands, artifacts });
  const merged = mergeArtifactsRegisterBytes({
    existingBuf,
    templateText,
    src,
    gen,
    commands,
    artifacts,
    approvedEntries: validatedEntries,
    section3BlockedReason: zeroWriteGate
  });

  let effect;
  if (existingBuf === null) effect = 'create';
  else if (merged.nextBuf.equals(existingBuf)) effect = 'noop';
  else if (merged.section2Changed) effect = 'replace';
  else effect = 'update';

  return {
    action: 'artifacts-register-write',
    path: ARTIFACTS_PATH,
    block: ARTIFACTS_BLOCK,
    src,
    template: templateText,
    commands,
    artifacts,
    replacements: {
      __GEN__: gen,
      __INPUT__: rendered.inputDigest
    },
    section3Entries: validatedEntries,
    section3BlockedReason: zeroWriteGate,
    effect
  };
}

export function executeArtifactsRegisterAction(repoRoot, action, baselineEntry, { resolvedCommands = null, sampleArtifactStateFn }) {
  const { abs, stat } = resolveSafeRepoTarget(repoRoot, ARTIFACTS_PATH, { expectedKind: 'file' });
  let existingBuf = null;

  // 统一写前重读：防止用户确认后外部并发修改（绝不吸收外部变更）
  if (!baselineEntry?.exists) {
    if (stat) {
      throw new CliError(EXIT.ERROR, `TARGET_CONCURRENT_WRITE_BLOCKED: ${ARTIFACTS_PATH} 在执行前意外出现，触发 PAUSE 零写入`);
    }
  } else {
    if (!stat || !stat.isFile()) {
      throw new CliError(EXIT.ERROR, `TARGET_BASELINE_DRIFT_BLOCKED: ${ARTIFACTS_PATH} 在执行期间消失或类型变更，触发 PAUSE`);
    }
    if (stat.nlink !== 1) {
      throw new CliError(EXIT.UNSAFE, `UNSAFE_MULTIPLY_LINKED_ARTIFACT: ${ARTIFACTS_PATH} 存在 ${stat.nlink} 个硬链接，拒绝修改`);
    }
    existingBuf = fs.readFileSync(abs);
    if (sha256Hex(existingBuf) !== baselineEntry.sha256) {
      throw new CliError(EXIT.ERROR, `TARGET_BASELINE_DRIFT_BLOCKED: ${ARTIFACTS_PATH} 自确认后被外部并发修改，触发 PAUSE 零写入`);
    }
  }

  // 若是既有受管文件，再次确认受管块完整性（防并发损坏）
  if (existingBuf !== null) {
    const scan = scanBlock(existingBuf);
    const header = scan.present && scan.wellFormed ? parseStrictMarkers(scan.startLine.text, scan.endLine.text) : null;
    if (!header?.ok || header.block !== ARTIFACTS_BLOCK || header.fp !== fp16(lfNormalize(scan.body))) {
      throw new CliError(EXIT.ERROR, `TARGET_BASELINE_DRIFT_BLOCKED: ${ARTIFACTS_PATH} 托管区已被手改或损坏，触发 PAUSE`);
    }
  }

  const effectiveEntries = action.section3BlockedReason
    ? []
    : action.section3Entries.map((entry) => validateSection3Entry(repoRoot, entry, { checkDiskNow: true }));

  // 时点 2：写完 Layer 0 后重新从磁盘采样实时依赖状态
  const liveArtifacts = sampleLayer0DependencyState(repoRoot, sampleArtifactStateFn);
  const liveCommands = resolvedCommands ?? action.commands;

  const merged = mergeArtifactsRegisterBytes({
    existingBuf,
    templateText: action.template,
    src: action.src,
    gen: action.replacements.__GEN__,
    commands: liveCommands,
    artifacts: liveArtifacts,
    approvedEntries: effectiveEntries,
    section3BlockedReason: action.section3BlockedReason ?? null
  });

  if (existingBuf !== null && merged.nextBuf.equals(existingBuf)) {
    return {
      status: 'noop',
      beforeSha256: baselineEntry?.sha256 ?? null,
      afterSha256: baselineEntry?.sha256 ?? null,
      addedSection3Keys: [],
      skippedSection3Keys: merged.skippedKeys
    };
  }

  fs.mkdirSync(path.dirname(abs), { recursive: true });
  const preWrite = resolveSafeRepoTarget(repoRoot, ARTIFACTS_PATH, { expectedKind: 'file' });
  const writeMode = preWrite.stat ? (preWrite.stat.mode & 0o777) : 0o644;
  if (existingBuf === null) {
    if (preWrite.stat) {
      throw new CliError(EXIT.ERROR, `TARGET_CONCURRENT_WRITE_BLOCKED: ${ARTIFACTS_PATH} 在执行前意外出现，触发 PAUSE 零写入`);
    }
    try {
      writeExclusiveNewFileBuffer(abs, merged.nextBuf, { mode: writeMode });
    } catch (err) {
      if (err?.code === 'EEXIST') {
        throw new CliError(EXIT.ERROR, `TARGET_CONCURRENT_WRITE_BLOCKED: ${ARTIFACTS_PATH} 在写入瞬间被并发创建，拒绝覆盖`);
      }
      throw err;
    }
  } else {
    if (!preWrite.stat || !preWrite.stat.isFile() || preWrite.stat.nlink !== 1 || sha256Hex(fs.readFileSync(abs)) !== baselineEntry.sha256) {
      throw new CliError(EXIT.ERROR, `TARGET_BASELINE_DRIFT_BLOCKED: ${ARTIFACTS_PATH} 在写入期间被外部并发修改，触发 PAUSE 零写入`);
    }
    writeAtomicFileBuffer(abs, merged.nextBuf, { mode: writeMode });
  }

  const readBack = fs.readFileSync(abs);
  if (!readBack.equals(merged.nextBuf)) {
    throw new CliError(EXIT.ERROR, `写后读回核验失败：${ARTIFACTS_PATH}`);
  }
  const status = existingBuf === null ? 'create' : merged.section2Changed ? 'replace' : 'update';
  return {
    status,
    beforeSha256: baselineEntry?.sha256 ?? null,
    afterSha256: sha256Hex(readBack),
    addedSection3Keys: merged.addedKeys,
    skippedSection3Keys: merged.skippedKeys
  };
}

export function artifactsRegisterAlreadyApplied(repoRoot, action, { baselineEntry = null, resolvedCommands = null, sampleArtifactStateFn }) {
  return inspectArtifactsRegisterEndState(repoRoot, action, baselineEntry, {
    resolvedCommands,
    sampleArtifactStateFn
  }).ok;
}

export function inspectArtifactsRegisterEndState(repoRoot, action, baselineEntry, { resolvedCommands = null, sampleArtifactStateFn }) {
  const { abs, stat } = resolveSafeRepoTarget(repoRoot, ARTIFACTS_PATH, { expectedKind: 'file' });
  if (!stat || !stat.isFile()) {
    return { status: 'absent', ok: false };
  }
  if (stat.nlink !== 1) {
    return { status: 'mismatch', ok: false, reason: `${ARTIFACTS_PATH} 存在 ${stat.nlink} 个硬链接，拒绝核验通过` };
  }
  const buf = fs.readFileSync(abs);
  const scan = scanBlock(buf);
  if (!scan.present || !scan.wellFormed) {
    return { status: 'mismatch', ok: false, reason: 'artifacts-register 托管块缺失或标记不完整' };
  }
  const header = parseStrictMarkers(scan.startLine.text, scan.endLine.text);
  if (!header.ok || header.block !== ARTIFACTS_BLOCK) {
    return { status: 'mismatch', ok: false, reason: 'artifacts-register 托管块 header 非法' };
  }
  if (RESERVED_TOKEN.test(scan.startLine.text) || RESERVED_TOKEN.test(scan.body.toString('utf8'))) {
    return { status: 'mismatch', ok: false, reason: 'artifacts-register 含未展开保留占位符' };
  }
  if (header.fp !== fp16(lfNormalize(scan.body))) {
    return { status: 'mismatch', ok: false, reason: 'artifacts-register 正文指纹不匹配' };
  }
  const liveArtifacts = sampleLayer0DependencyState(repoRoot, sampleArtifactStateFn);
  const liveCommands = resolvedCommands ?? action.commands;
  const expected = renderArtifactsManagedBody({
    templateText: action.template,
    src: action.src,
    gen: action.replacements.__GEN__,
    commands: liveCommands,
    artifacts: liveArtifacts
  });
  if (header.gen !== action.replacements.__GEN__ || header.input !== expected.inputDigest) {
    return { status: 'mismatch', ok: false, reason: 'artifacts-register header.gen 或 header.input 与当前磁盘依赖/命令不匹配' };
  }
  if (!lfNormalize(scan.body).equals(lfNormalize(scanBlock(Buffer.from(expected.fullText, 'utf8')).body))) {
    return { status: 'mismatch', ok: false, reason: 'artifacts-register 受管区正文与预期不一致' };
  }

  const hasBom = buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf;
  const suffixBuf = buf.subarray(scan.blockEnd);
  const analysis = analyzeSection3Tables(suffixBuf);

  if (baselineEntry?.exists && baselineEntry.blockWellFormed) {
    if (hasBom !== baselineEntry.hasBom) {
      return { status: 'mismatch', ok: false, reason: 'docs/ARTIFACTS.md BOM 状态发生变化' };
    }
    const curPrefixSha = sha256Hex(buf.subarray(hasBom ? 3 : 0, scan.blockStart));
    if (curPrefixSha !== baselineEntry.prefixSha256) {
      return { status: 'mismatch', ok: false, reason: 'docs/ARTIFACTS.md 托管块之前原有字节发生变化' };
    }
    for (const oldKey of baselineEntry.existingSection3Keys ?? []) {
      const candidates = [oldKey, oldKey.replace(/\/+$/, '')];
      if (!candidates.some((k) => analysis.existingKeys.has(k))) {
        return { status: 'mismatch', ok: false, reason: `Section 3 原有既有条目被删改：${oldKey}` };
      }
    }
    if (action.section3BlockedReason && sha256Hex(suffixBuf) !== baselineEntry.suffixSha256) {
      return { status: 'mismatch', ok: false, reason: '零写入门禁生效下 Section 3 协作区不应发生任何字节变化' };
    }
  } else if (action.section3BlockedReason && baselineEntry?.exists && typeof baselineEntry.sha256 === 'string') {
    if (sha256Hex(buf) !== baselineEntry.sha256 && action.effect === 'noop') {
      return { status: 'mismatch', ok: false, reason: '零写入门禁生效下文件不应发生变更' };
    }
  }

  if (!action.section3BlockedReason) {
    for (const entry of action.section3Entries) {
      const candidates = [entry.key, entry.key.replace(/\/+$/, '')];
      if (!candidates.some((k) => analysis.existingKeys.has(k))) {
        return { status: 'mismatch', ok: false, reason: `Section 3 缺少已批准条目：${entry.key}` };
      }
    }
  }
  const status = action.effect === 'noop' ? 'noop' : 'applied';
  return {
    status,
    ok: true,
    evidence: {
      fp: header.fp,
      input: header.input,
      section3Count: action.section3BlockedReason ? 0 : action.section3Entries.length,
      ...(action.section3BlockedReason ? { section3BlockedReason: action.section3BlockedReason } : {})
    }
  };
}
