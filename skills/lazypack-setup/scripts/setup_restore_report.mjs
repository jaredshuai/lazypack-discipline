/**
 * setup_restore_report.mjs
 *
 * setup 管线的第 5.9 步会话内三态恢复（lazypack-rollback/1 -> lazypack-restore/1）
 * 与第 6 步诚实完成报告确定性渲染（#113 收官切片）。
 * 零第三方依赖，仅使用 Node 标准库与包内同源辅助模块。
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import {
  EXIT,
  CliError,
  compareCodePoints,
  sha256Hex,
  isPlainObject,
  lstatOrNull,
  realRepoRoot,
  resolveSafeRepoTarget,
  writeAtomicFileBuffer,
  sanitizedToolEnv,
  runReadOnlyGit,
  probeGitWorkspace
} from './setup_probe.mjs';

export const ROLLBACK_SCHEMA = 'lazypack-rollback/1';
export const RESTORE_SCHEMA = 'lazypack-restore/1';
export const REPORT_SCHEMA = 'lazypack-report/1';
export const REPORT_OUTCOME_PRIORITY = Object.freeze(['blocked', 'partial', 'done', 'noop']);

const MAX_SNAPSHOT_BYTES = 10 * 1024 * 1024;
const KNOWN_DEP_FILES = Object.freeze(['package.json', 'pnpm-lock.yaml', 'pyproject.toml', 'uv.lock']);
const FILE_SNAPSHOT_ACTIONS = new Set([
  'manifest-init',
  'manifest-patch',
  'managed-block-write',
  'artifacts-register-write',
  'seed-copy-if-absent',
  'changelog-init-if-absent',
  'chmod-exec'
]);
const WRITE_STATUSES = new Set([
  'applied',
  'created',
  'create',
  'patched',
  'replace',
  'replaced',
  'update',
  'updated',
  'written',
  'set',
  'installed'
]);
const HOOKS_PATH_KEY = 'core.hooksPath';
const GIT_TIMEOUT_MS = 8_000;

const octal3 = (mode) => (mode & 0o777).toString(8).padStart(3, '0');

function sha256FdStream(fd) {
  const hash = crypto.createHash('sha256');
  const buf = Buffer.allocUnsafe(65536);
  let read = 0;
  while ((read = fs.readSync(fd, buf, 0, buf.length, null)) > 0) {
    hash.update(buf.subarray(0, read));
  }
  return hash.digest('hex');
}

function sha256FileStream(abs) {
  const fd = fs.openSync(abs, 'r');
  try {
    return sha256FdStream(fd);
  } finally {
    fs.closeSync(fd);
  }
}

export function sampleAgentWriteState(repoRoot, relPath) {
  try {
    const t = resolveSafeRepoTarget(repoRoot, relPath, { expectedKind: 'file' });
    if (!t.stat) {
      return { exists: false, sha256: null, mode: null, readError: null };
    }
    const sha = t.stat.size > MAX_SNAPSHOT_BYTES ? sha256FileStream(t.abs) : sha256Hex(fs.readFileSync(t.abs));
    return {
      exists: true,
      sha256: sha,
      mode: octal3(t.stat.mode),
      readError: null
    };
  } catch (err) {
    return {
      exists: false,
      sha256: null,
      mode: null,
      readError: err instanceof Error ? err.message : String(err)
    };
  }
}

/**
 * 紧邻 unlink/rename 前重新通过无跟踪 fd 打开并校验盘面是否仍严格等于 $S_{agent}$。
 * Node 标准库缺少内核 compare-and-unlink/rename 原语，通过临时文件前置与系统调用前复核将竞争窗口压到最低。
 */
function openAndVerifyAgentState(repoRoot, entry, expectedStat = null) {
  let verifiedTarget;
  try {
    verifiedTarget = resolveSafeRepoTarget(repoRoot, entry.path, { expectedKind: 'file' });
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
  if (!verifiedTarget.stat || !verifiedTarget.stat.isFile() || verifiedTarget.stat.nlink !== 1) {
    return { ok: false, reason: 'missing-or-multi-nlink' };
  }
  const flags = fs.constants.O_RDONLY | (process.platform !== 'win32' && fs.constants.O_NOFOLLOW ? fs.constants.O_NOFOLLOW : 0);
  let fd;
  try {
    fd = fs.openSync(verifiedTarget.abs, flags);
    const st = fs.fstatSync(fd);
    if (!st.isFile() || st.nlink !== 1) {
      return { ok: false, reason: `fstat-invalid(nlink=${st.nlink})` };
    }
    if (
      expectedStat &&
      (st.size !== expectedStat.size || st.mtimeMs !== expectedStat.mtimeMs || st.ino !== expectedStat.ino)
    ) {
      return { ok: false, reason: 'stat-changed' };
    }
    const sha = st.size > MAX_SNAPSHOT_BYTES ? sha256FdStream(fd) : sha256Hex(fs.readFileSync(fd));
    const mode = octal3(st.mode);
    if (sha !== entry.agentSha256) {
      return { ok: false, reason: 'sha-mismatch' };
    }
    if (process.platform !== 'win32' && entry.agentMode && mode !== entry.agentMode) {
      return { ok: false, reason: 'mode-mismatch' };
    }
    return { ok: true, abs: verifiedTarget.abs, stat: st, mode };
  } catch (err) {
    return { ok: false, reason: err?.code ?? (err instanceof Error ? err.message : String(err)) };
  } finally {
    if (fd !== undefined) {
      try { fs.closeSync(fd); } catch { /* ignore */ }
    }
  }
}

function stageAtomicReplacementTmp(dest, preBuf, targetMode) {
  const dir = path.dirname(dest);
  const tmp = path.join(dir, `.tmp-restore-${process.pid}-${crypto.randomBytes(6).toString('hex')}`);
  const fd = fs.openSync(tmp, 'wx', targetMode);
  try {
    if (process.platform !== 'win32') fs.fchmodSync(fd, targetMode);
    fs.writeFileSync(fd, preBuf);
  } finally {
    fs.closeSync(fd);
  }
  return tmp;
}

function parseNullList(stdout) {
  if (!stdout) return [];
  const parts = stdout.split('\0');
  if (parts.length > 0 && parts.at(-1) === '') parts.pop();
  return parts;
}

function runWriteGit(repoRoot, args) {
  const proc = spawnSync('git', ['-C', repoRoot, ...args], {
    env: sanitizedToolEnv(),
    encoding: 'utf8',
    timeout: GIT_TIMEOUT_MS,
    windowsHide: true
  });
  const timedOut = proc.error?.code === 'ETIMEDOUT';
  return {
    exit: proc.error ? null : proc.status,
    timedOut,
    error: proc.error ? (timedOut ? `超时（${GIT_TIMEOUT_MS} ms）` : proc.error.message) : null,
    stdout: proc.stdout ?? '',
    stderr: proc.stderr ?? ''
  };
}

export function collectParentRelDirs(relPath) {
  const parts = relPath.split('/');
  const out = [];
  for (let i = 1; i < parts.length; i += 1) {
    out.push(parts.slice(0, i).join('/'));
  }
  return out;
}

function readLocalHooksPathAll(repoRoot) {
  const proc = runReadOnlyGit(repoRoot, ['config', '--local', '--no-includes', '--null', '--get-all', HOOKS_PATH_KEY]);
  if (proc.error) {
    throw new CliError(EXIT.ERROR, `读取本地 ${HOOKS_PATH_KEY} 失败：${proc.error}`);
  }
  if (proc.exit === 1 && proc.stdout === '' && proc.stderr.trim() === '') return [];
  if (proc.exit !== 0) {
    throw new CliError(EXIT.ERROR, `读取本地 ${HOOKS_PATH_KEY} 失败：${proc.stderr.trim() || `exit ${proc.exit}`}`);
  }
  return parseNullList(proc.stdout);
}

function readEffectiveHooksPathOne(repoRoot) {
  const proc = runReadOnlyGit(repoRoot, ['config', '--includes', '--null', '--get', HOOKS_PATH_KEY]);
  if (proc.error) {
    throw new CliError(EXIT.ERROR, `读取有效 ${HOOKS_PATH_KEY} 失败：${proc.error}`);
  }
  if (proc.exit === 1 && proc.stdout === '' && proc.stderr.trim() === '') return null;
  if (proc.exit !== 0) {
    throw new CliError(EXIT.ERROR, `读取有效 ${HOOKS_PATH_KEY} 失败：${proc.stderr.trim() || `exit ${proc.exit}`}`);
  }
  return proc.stdout.replace(/\0$/, '');
}

// ---------------------------------------------------------------------------
// 第 5.9 步：会话内三态快照采集、写后记录与防覆盖恢复
// ---------------------------------------------------------------------------

/**
 * 写前采集目标文件集合与 Git 配置的 $S_{pre}$ 快照。
 * 仅存在当前会话受控临时区，不建立持久外部数据库。
 */
export function capturePreStateSnapshot({ repoRoot, plan }) {
  const fileSet = new Set();
  const dirSet = new Set();
  const actions = Array.isArray(plan?.actions) ? plan.actions : [];
  const hasDepInstall = actions.some((a) => a.action === 'dep-install');

  for (const action of actions) {
    if (FILE_SNAPSHOT_ACTIONS.has(action.action)) {
      fileSet.add(action.path);
      for (const pDir of collectParentRelDirs(action.path)) dirSet.add(pDir);
    } else if (action.action === 'directory-create-if-absent') {
      dirSet.add(action.path);
      for (const pDir of collectParentRelDirs(action.path)) dirSet.add(pDir);
    }
  }
  if (hasDepInstall) {
    for (const rel of KNOWN_DEP_FILES) fileSet.add(rel);
  }

  const files = [];
  for (const rel of [...fileSet].sort(compareCodePoints)) {
    let target;
    try {
      target = resolveSafeRepoTarget(repoRoot, rel, { expectedKind: 'file' });
    } catch (err) {
      files.push({
        path: rel,
        preExists: false,
        preKind: 'unsafe',
        preSha256: null,
        preMode: null,
        preNlink: null,
        preBytesBase64: null,
        tooLargeToSnapshot: false,
        snapshotError: err instanceof Error ? err.message : String(err),
        agentExists: false,
        agentSha256: null,
        agentMode: null,
        touched: false
      });
      continue;
    }
    if (!target.stat) {
      files.push({
        path: rel,
        preExists: false,
        preKind: 'absent',
        preSha256: null,
        preMode: null,
        preNlink: null,
        preBytesBase64: null,
        tooLargeToSnapshot: false,
        agentExists: false,
        agentSha256: null,
        agentMode: null,
        touched: false
      });
      continue;
    }
    const tooLarge = target.stat.size > MAX_SNAPSHOT_BYTES;
    const buf = tooLarge ? null : fs.readFileSync(target.abs);
    const fileSha = buf ? sha256Hex(buf) : sha256FileStream(target.abs);
    files.push({
      path: rel,
      preExists: true,
      preKind: 'file',
      preSha256: fileSha,
      preMode: octal3(target.stat.mode),
      preNlink: target.stat.nlink,
      preBytesBase64: buf ? buf.toString('base64') : null,
      tooLargeToSnapshot: tooLarge,
      agentExists: true,
      agentSha256: fileSha,
      agentMode: octal3(target.stat.mode),
      touched: false
    });
  }

  const directories = [];
  for (const dirRel of [...dirSet].sort((a, b) => a.split('/').length - b.split('/').length || compareCodePoints(a, b))) {
    let preExists = false;
    try {
      const t = resolveSafeRepoTarget(repoRoot, dirRel, { expectedKind: 'directory' });
      preExists = Boolean(t.stat?.isDirectory());
    } catch {
      preExists = false;
    }
    directories.push({ path: dirRel, preExists });
  }

  const gitProbe = probeGitWorkspace(repoRoot);
  let gitHooksPath;
  if (gitProbe.isGitRepo && gitProbe.isWorktreeRoot) {
    gitHooksPath = {
      isGitRepo: true,
      isWorktreeRoot: true,
      localValues: readLocalHooksPathAll(repoRoot),
      effectiveValue: readEffectiveHooksPathOne(repoRoot),
      agentWrittenValue: null
    };
  } else {
    gitHooksPath = {
      isGitRepo: gitProbe.isGitRepo,
      isWorktreeRoot: gitProbe.isWorktreeRoot,
      localValues: [],
      effectiveValue: null,
      agentWrittenValue: null
    };
  }

  return {
    schema: ROLLBACK_SCHEMA,
    repoRoot,
    planFp: plan.planFp,
    files,
    directories,
    createdDirectories: [],
    gitHooksPath,
    depInstallResiduals: [],
    residualScanIncomplete: false,
    hadExternalDepInstall: false
  };
}

/**
 * 在 execute 完成或中途失败后采集真实的 $S_{agent}$ 磁盘终态。
 * 仅将本轮动作/依赖安装显式写过的文件与新建目录归属为代理修改；未归属动作的磁盘变化一律标为 externalConflictDuringExec，禁止在恢复时覆写。
 */
export function recordAgentPostState(
  snapshot,
  {
    repoRoot,
    results = [],
    installState = null,
    agentWrites = null,
    agentCreatedDirs = null,
    hooksWriteState = null
  } = {}
) {
  const ownedMap = agentWrites instanceof Map ? agentWrites : null;
  const fallbackOwnedPaths = new Set();
  if (!ownedMap) {
    for (const r of results) {
      if (typeof r?.path === 'string' && WRITE_STATUSES.has(r.status) && r.action !== 'git-config-set') {
        fallbackOwnedPaths.add(r.path);
      }
    }
    if (installState?.policy === 'run' && Array.isArray(installState.residualFiles)) {
      for (const rel of installState.residualFiles) fallbackOwnedPaths.add(rel);
    }
  }

  for (const entry of snapshot.files) {
    const live = sampleAgentWriteState(repoRoot, entry.path);
    const ownedRec = ownedMap ? (ownedMap.get(entry.path) ?? null) : null;
    const isOwned = ownedMap ? ownedMap.has(entry.path) : fallbackOwnedPaths.has(entry.path);

    if (ownedRec) {
      entry.agentExists = ownedRec.exists;
      entry.agentSha256 = ownedRec.sha256;
      entry.agentMode = ownedRec.mode;
      if (ownedRec.readError) entry.agentReadError = ownedRec.readError;
      entry.touched = (
        entry.agentExists !== entry.preExists ||
        entry.agentSha256 !== entry.preSha256 ||
        (process.platform !== 'win32' && entry.agentMode !== entry.preMode)
      );
      const liveDivergedFromOwned =
        Boolean(live.readError) ||
        live.exists !== ownedRec.exists ||
        live.sha256 !== ownedRec.sha256 ||
        (process.platform !== 'win32' && ownedRec.mode && live.mode !== ownedRec.mode);
      if (liveDivergedFromOwned) {
        entry.externalConflictDuringExec = true;
        entry.touched = true;
      }
      continue;
    }

    const liveDiffersFromPre =
      Boolean(live.readError) ||
      live.exists !== entry.preExists ||
      live.sha256 !== entry.preSha256 ||
      (process.platform !== 'win32' && live.mode !== entry.preMode);

    if (isOwned) {
      entry.agentExists = live.exists;
      entry.agentSha256 = live.sha256;
      entry.agentMode = live.mode;
      if (live.readError) {
        entry.agentReadError = live.readError;
        entry.touched = entry.preExists !== false;
      } else {
        entry.touched = liveDiffersFromPre;
      }
      continue;
    }

    // 未在本轮任何已执行写动作中出现过的文件：若磁盘相对 S_pre 发生变化，绝不认领为代理修改
    entry.agentExists = entry.preExists;
    entry.agentSha256 = entry.preSha256;
    entry.agentMode = entry.preMode;
    if (liveDiffersFromPre) {
      entry.touched = true;
      entry.externalConflictDuringExec = true;
      if (live.readError) entry.agentReadError = live.readError;
    } else {
      entry.touched = false;
      entry.externalConflictDuringExec = false;
    }
  }

  const ownedDirs = agentCreatedDirs instanceof Set ? agentCreatedDirs : null;
  const createdDirs = [];
  for (const dirEntry of snapshot.directories) {
    if (dirEntry.preExists) continue;
    if (ownedDirs && !ownedDirs.has(dirEntry.path)) continue;
    try {
      const t = resolveSafeRepoTarget(repoRoot, dirEntry.path, { expectedKind: 'directory' });
      if (t.stat?.isDirectory()) {
        createdDirs.push(dirEntry.path);
      }
    } catch {
      // 越界或类型不符不列入安全可删目录
    }
  }
  // 逆序（先子目录后父目录）
  snapshot.createdDirectories = createdDirs.sort(
    (a, b) => b.split('/').length - a.split('/').length || compareCodePoints(a, b)
  );

  if (hooksWriteState) {
    snapshot.gitHooksPath.agentWrittenValue = hooksWriteState.writtenValue ?? null;
  } else {
    const hooksSetRes = results.find((r) => r.action === 'git-config-set' && r.status === 'set');
    snapshot.gitHooksPath.agentWrittenValue = hooksSetRes ? '.githooks' : null;
  }

  snapshot.depInstallResiduals = Array.isArray(installState?.residualFiles) ? [...installState.residualFiles] : [];
  snapshot.residualScanIncomplete = Boolean(installState?.residualScanIncomplete);
  snapshot.hadExternalDepInstall = Boolean(installState && installState.policy === 'run' && installState.attempts > 0);
  return snapshot;
}

function validateRollbackSnapshot(snapshot) {
  if (!isPlainObject(snapshot) || snapshot.schema !== ROLLBACK_SCHEMA || typeof snapshot.repoRoot !== 'string') {
    throw new CliError(EXIT.ERROR, `回滚快照必须符合 ${ROLLBACK_SCHEMA}`);
  }
  if (!Array.isArray(snapshot.files) || !Array.isArray(snapshot.createdDirectories) || !isPlainObject(snapshot.gitHooksPath)) {
    throw new CliError(EXIT.ERROR, '回滚快照缺少 files、createdDirectories 或 gitHooksPath 字段');
  }
}

/**
 * 第 5.9 步三态恢复（S_pre / S_agent / S_curr）：
 *   - 仅在 S_curr == S_agent 时恢复原有文件或删除本轮新建文件；
 *   - 升级块还原完整 S_pre 原始字节（含旧标记头与换行）；
 *   - core.hooksPath 仅在直接本地恰好唯一且有效值皆等于代理写入值时才恢复；
 *   - 非空目录与依赖安装残留绝不暴力删改，如实报告；绝不宣称完全回滚。
 */
export function restoreFromSnapshot({ cwd, snapshot, dryRun = false }) {
  const repoRoot = realRepoRoot(cwd);
  validateRollbackSnapshot(snapshot);
  if (snapshot.repoRoot !== repoRoot) {
    throw new CliError(EXIT.ERROR, `ROLLBACK_TARGET_MISMATCH: 快照目标仓 ${snapshot.repoRoot} 与当前目标仓 ${repoRoot} 不一致`);
  }

  const filesResult = [];
  const directoriesResult = [];
  const residualSet = new Set();
  const manualHints = [];
  const deletedFiles = new Set();
  const restoredOrDeletedFiles = new Set();

  for (const entry of snapshot.files) {
    if (!entry.touched) {
      filesResult.push({ path: entry.path, status: 'untouched', detail: '执行期间未变更' });
      continue;
    }

    if (entry.externalConflictDuringExec) {
      const detail = `${entry.path} 在执行期间发生非本轮代理写动作的外部变更或并发冲突，保留当前盘面不覆盖（external_concurrent_conflict）`;
      filesResult.push({ path: entry.path, status: 'conflict-preserved', detail });
      residualSet.add(entry.path);
      manualHints.push(`执行期间存在外部并发变更，请人工核对后决定恢复方式：${entry.path}`);
      continue;
    }

    let target;
    try {
      target = resolveSafeRepoTarget(repoRoot, entry.path, { expectedKind: 'file' });
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      filesResult.push({ path: entry.path, status: 'error', detail });
      residualSet.add(entry.path);
      manualHints.push(`路径异常保留未动，请人工检查：${entry.path}（${detail}）`);
      continue;
    }

    if (target.stat && target.stat.nlink !== 1) {
      const detail = `${entry.path} 存在 ${target.stat.nlink} 个硬链接，拒绝自动覆盖或删除`;
      filesResult.push({ path: entry.path, status: 'conflict-preserved', detail });
      residualSet.add(entry.path);
      manualHints.push(`硬链接文件保留未动，请人工核对：${entry.path}`);
      continue;
    }

    const currExists = Boolean(target.stat);
    const currBuf = currExists ? (target.stat.size > MAX_SNAPSHOT_BYTES ? null : fs.readFileSync(target.abs)) : null;
    const currSha256 = currExists ? (currBuf ? sha256Hex(currBuf) : sha256FileStream(target.abs)) : null;
    const currMode = currExists ? octal3(target.stat.mode) : null;

    if (!entry.preExists && entry.agentExists) {
      if (!currExists) {
        filesResult.push({ path: entry.path, status: 'already-absent', detail: '文件已不存在' });
        restoredOrDeletedFiles.add(entry.path);
        continue;
      }
      const modeChangedAfterAgent = process.platform !== 'win32' && entry.agentMode && currMode !== entry.agentMode;
      if (currSha256 !== entry.agentSha256 || modeChangedAfterAgent) {
        const detail = `${entry.path} 自代理新建后已被外部或手工修改（内容或权限位变化），保留当前内容（pre_rollback_collision）`;
        filesResult.push({ path: entry.path, status: 'conflict-preserved', detail });
        residualSet.add(entry.path);
        manualHints.push(`新建文件已发生外部修改未删除，请人工确认后决定是否清理：rm ${entry.path}`);
        continue;
      }
      if (!dryRun) {
        const verified = openAndVerifyAgentState(repoRoot, entry, target.stat);
        if (!verified.ok) {
          const detail = `${entry.path} 在删除前检测到并发修改（${verified.reason ?? verified.error ?? 'changed'}），保留当前内容（pre_rollback_collision）`;
          filesResult.push({ path: entry.path, status: 'conflict-preserved', detail });
          residualSet.add(entry.path);
          manualHints.push(`新建文件在删除前发生并发修改未删除，请人工确认：${entry.path}`);
          continue;
        }
        fs.unlinkSync(verified.abs);
      }
      deletedFiles.add(entry.path);
      restoredOrDeletedFiles.add(entry.path);
      filesResult.push({
        path: entry.path,
        status: 'deleted',
        ...(dryRun ? { dryRun: true } : {}),
        detail: 'S_curr 与 S_agent 一致，精确删除本轮新建文件'
      });
      continue;
    }

    if (entry.preExists) {
      if (currExists && entry.preSha256 && currSha256 === entry.preSha256 && (process.platform === 'win32' || !entry.preMode || currMode === entry.preMode)) {
        filesResult.push({ path: entry.path, status: 'already-restored', detail: '当前盘面已与 S_pre 一致' });
        restoredOrDeletedFiles.add(entry.path);
        continue;
      }
      const modeChangedAfterAgent = process.platform !== 'win32' && entry.agentMode && currMode !== entry.agentMode;
      if (!currExists || currSha256 !== entry.agentSha256 || modeChangedAfterAgent) {
        const detail = !currExists
          ? `${entry.path} 自代理写入后被移除，不猜测恢复（pre_rollback_collision）`
          : `${entry.path} 自代理写入后被手工修改，保留当前内容（pre_rollback_collision）`;
        filesResult.push({ path: entry.path, status: 'conflict-preserved', detail });
        residualSet.add(entry.path);
        manualHints.push(`文件存在写后手工修改未回退，请行级对比托管块并人工恢复：${entry.path}`);
        continue;
      }
      if (entry.preBytesBase64 === null || entry.tooLargeToSnapshot) {
        const detail = `${entry.path} 缺少写前原始字节快照，拒绝猜测性自动恢复`;
        filesResult.push({ path: entry.path, status: 'unrestorable', detail });
        residualSet.add(entry.path);
        manualHints.push(`缺少写前原字节快照，请借助本地编辑历史人工还原：${entry.path}`);
        continue;
      }
      const preBuf = Buffer.from(entry.preBytesBase64, 'base64');
      if (sha256Hex(preBuf) !== entry.preSha256) {
        throw new CliError(EXIT.ERROR, `快照内部校验失败：${entry.path} 的 base64 与 preSha256 不一致`);
      }
      if (!dryRun) {
        const targetMode = entry.preMode ? Number.parseInt(entry.preMode, 8) : 0o644;
        fs.mkdirSync(path.dirname(target.abs), { recursive: true });
        resolveSafeRepoTarget(repoRoot, entry.path, { expectedKind: 'file' });
        const stagedTmp = stageAtomicReplacementTmp(target.abs, preBuf, targetMode);
        let replaced = false;
        try {
          const verified = openAndVerifyAgentState(repoRoot, entry, target.stat);
          if (!verified.ok) {
            const detail = `${entry.path} 在写回前检测到并发修改（${verified.reason ?? verified.error ?? 'changed'}），保留当前内容（pre_rollback_collision）`;
            filesResult.push({ path: entry.path, status: 'conflict-preserved', detail });
            residualSet.add(entry.path);
            manualHints.push(`文件在恢复写回前发生并发修改未覆盖，请人工核对：${entry.path}`);
            continue;
          }
          fs.renameSync(stagedTmp, verified.abs);
          replaced = true;
        } finally {
          if (!replaced) {
            try { fs.unlinkSync(stagedTmp); } catch { /* 清理未使用的暂存文件 */ }
          }
        }
        if (process.platform !== 'win32' && entry.preMode) {
          fs.chmodSync(target.abs, targetMode);
        }
        const readBackSha = sha256Hex(fs.readFileSync(target.abs));
        if (readBackSha !== entry.preSha256) {
          throw new CliError(EXIT.ERROR, `回滚写回后读回校验失败：${entry.path}`);
        }
      }
      restoredOrDeletedFiles.add(entry.path);
      filesResult.push({
        path: entry.path,
        status: 'restored',
        ...(dryRun ? { dryRun: true } : {}),
        detail: 'S_curr 与 S_agent 一致，已写回完整 S_pre 原始字节'
      });
      continue;
    }

    filesResult.push({ path: entry.path, status: 'untouched', detail: '无需恢复' });
  }

  // 目录按深度降序尝试安全删除空目录
  const deletedDirs = new Set();
  for (const dirRel of snapshot.createdDirectories) {
    let target;
    try {
      target = resolveSafeRepoTarget(repoRoot, dirRel, { expectedKind: 'directory' });
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      directoriesResult.push({ path: dirRel, status: 'error', detail });
      residualSet.add(`${dirRel}/`);
      continue;
    }
    if (!target.stat) {
      directoriesResult.push({ path: dirRel, status: 'already-absent', detail: '目录已不存在' });
      continue;
    }
    const children = fs.readdirSync(target.abs);
    const remaining = dryRun
      ? children.filter((name) => {
          const childRel = `${dirRel}/${name}`;
          return !deletedFiles.has(childRel) && !deletedDirs.has(childRel);
        })
      : children;
    if (remaining.length === 0) {
      if (!dryRun) fs.rmdirSync(target.abs);
      deletedDirs.add(dirRel);
      directoriesResult.push({
        path: dirRel,
        status: 'deleted',
        ...(dryRun ? { dryRun: true } : {}),
        detail: '本轮新建目录已为空，安全删除'
      });
    } else {
      directoriesResult.push({
        path: dirRel,
        status: 'non-empty-preserved',
        remainingCount: remaining.length,
        detail: `目录尚有 ${remaining.length} 项非空内容，保留未删除`
      });
      residualSet.add(`${dirRel}/`);
      manualHints.push(`新建目录内仍有保留或残留文件（${remaining.length} 项），未递归删除：${dirRel}/`);
    }
  }

  // Git core.hooksPath 防覆盖恢复（managed-blocks.md §6.4）
  let gitHooksPathResult;
  const agentWritten = snapshot.gitHooksPath?.agentWrittenValue ?? null;
  if (!agentWritten) {
    gitHooksPathResult = { status: 'not-modified', detail: '本轮未修改 core.hooksPath' };
  } else {
    const gitProbe = probeGitWorkspace(repoRoot);
    if (!gitProbe.isGitRepo || !gitProbe.isWorktreeRoot) {
      gitHooksPathResult = { status: 'conflict-preserved', detail: '当前目录不再是独立 Git worktree 根，拒绝修改 Git 配置' };
      manualHints.push(`请人工检查本地 Git 配置：${HOOKS_PATH_KEY}`);
    } else {
      const currLocal = readLocalHooksPathAll(repoRoot);
      const currEffective = readEffectiveHooksPathOne(repoRoot);
      const prevValues = snapshot.gitHooksPath.localValues ?? [];
      const prevEffective = snapshot.gitHooksPath.effectiveValue ?? null;
      const matchesPre = JSON.stringify(currLocal) === JSON.stringify(prevValues) && currEffective === prevEffective;
      const matchesAgent = currLocal.length === 1 && currLocal[0] === agentWritten && currEffective === agentWritten;
      if (matchesPre && JSON.stringify(prevValues) !== JSON.stringify([agentWritten])) {
        gitHooksPathResult = {
          status: 'already-restored',
          ...(dryRun ? { dryRun: true } : {}),
          restoredTo: prevValues,
          detail: `当前 ${HOOKS_PATH_KEY} 已与写前状态一致，无需重复恢复`
        };
      } else if (!matchesAgent) {
        gitHooksPathResult = {
          status: 'conflict-preserved',
          currentLocal: currLocal,
          currentEffective: currEffective,
          detail: `当前 ${HOOKS_PATH_KEY}（local=${JSON.stringify(currLocal)}, effective=${JSON.stringify(currEffective)}）不等于代理写入值 ${JSON.stringify(agentWritten)}，保护现有配置不覆盖`
        };
        manualHints.push(`Git ${HOOKS_PATH_KEY} 已被修改或存在第三值路由，请人工检查：git config --local --get-all ${HOOKS_PATH_KEY}`);
      } else {
        if (!dryRun) {
          const unsetProc = runWriteGit(repoRoot, ['config', '--local', '--no-includes', '--unset-all', HOOKS_PATH_KEY]);
          if (unsetProc.error || unsetProc.exit !== 0) {
            throw new CliError(EXIT.ERROR, `回滚 unset ${HOOKS_PATH_KEY} 失败：${unsetProc.error ?? unsetProc.stderr.trim()}`);
          }
          for (const prev of prevValues) {
            const addProc = runWriteGit(repoRoot, ['config', '--local', '--no-includes', '--add', HOOKS_PATH_KEY, prev]);
            if (addProc.error || addProc.exit !== 0) {
              throw new CliError(EXIT.ERROR, `写回原 ${HOOKS_PATH_KEY} 失败：${addProc.error ?? addProc.stderr.trim()}`);
            }
          }
          const verifyAfter = readLocalHooksPathAll(repoRoot);
          if (JSON.stringify(verifyAfter) !== JSON.stringify(prevValues)) {
            throw new CliError(EXIT.ERROR, `回滚后 ${HOOKS_PATH_KEY} 读回与原值不一致`);
          }
        }
        gitHooksPathResult = {
          status: 'restored',
          ...(dryRun ? { dryRun: true } : {}),
          restoredTo: snapshot.gitHooksPath.localValues ?? [],
          detail: (snapshot.gitHooksPath.localValues ?? []).length === 0
            ? `已取消本轮写入的本地 ${HOOKS_PATH_KEY}`
            : `已将本地 ${HOOKS_PATH_KEY} 恢复为写前原值`
        };
      }
    }
  }

  // 汇总依赖安装与环境残留
  for (const rel of snapshot.depInstallResiduals ?? []) {
    if (restoredOrDeletedFiles.has(rel)) {
      if (dryRun) continue;
      if (!lstatOrNull(path.join(repoRoot, ...rel.split('/')), rel)) continue;
    }
    if (rel === '.venv' || rel === 'node_modules' || rel.startsWith('.venv/') || rel.startsWith('node_modules/')) {
      residualSet.add(rel);
      manualHints.push(`包管理器环境目录/缓存残留保留，可按需手动清理：${rel}`);
      continue;
    }
    const st = lstatOrNull(path.join(repoRoot, ...rel.split('/')), rel);
    if (st) {
      residualSet.add(rel);
      manualHints.push(`依赖安装残留文件尚在磁盘，请人工核对后按需处理：${rel}`);
    }
  }

  if (snapshot.residualScanIncomplete) {
    manualHints.push('依赖产物残余扫描因目录条目上限被截断，部分深层目录（如 .venv/ 或 node_modules/）可能尚有残留。');
  }

  const residualPaths = [...residualSet].sort(compareCodePoints);
  const hasConflictOrError = (
    filesResult.some((f) => ['conflict-preserved', 'unrestorable', 'error'].includes(f.status)) ||
    directoriesResult.some((d) => d.status === 'error') ||
    gitHooksPathResult.status === 'conflict-preserved'
  );
  const hasResiduals = residualPaths.length > 0 || Boolean(snapshot.residualScanIncomplete) || Boolean(snapshot.hadExternalDepInstall);
  const outcome = hasConflictOrError
    ? 'partial-conflict'
    : hasResiduals
      ? 'restored-with-residuals'
      : 'restored-clean';

  return {
    schema: RESTORE_SCHEMA,
    repoRoot,
    planFp: snapshot.planFp ?? null,
    dryRun,
    outcome,
    completeRollbackClaim: false,
    files: filesResult,
    directories: directoriesResult,
    gitHooksPath: gitHooksPathResult,
    residualPaths,
    residualScanIncomplete: Boolean(snapshot.residualScanIncomplete),
    manualCleanupHints: [...new Set(manualHints)]
  };
}

// ---------------------------------------------------------------------------
// 第 6 步：诚实完成报告渲染（由 lazypack-result/1 确定性渲染）
// ---------------------------------------------------------------------------

function validateResultForReport(result, index) {
  if (!isPlainObject(result) || result.schema !== 'lazypack-result/1') {
    throw new CliError(EXIT.ERROR, `results[${index}] 必须是 lazypack-result/1 JSON`);
  }
  if (typeof result.repoRoot !== 'string' || typeof result.planFp !== 'string' || !REPORT_OUTCOME_PRIORITY.includes(result.outcome)) {
    throw new CliError(EXIT.ERROR, `results[${index}] 缺少 repoRoot、planFp 或有效 outcome`);
  }
  if (!Array.isArray(result.actions) || !Array.isArray(result.slots) || !Array.isArray(result.checks)) {
    throw new CliError(EXIT.ERROR, `results[${index}] 缺少 actions、slots 或 checks 数组`);
  }
}

function summarizeActionEvidence(action) {
  const ev = action.evidence;
  if (!ev) return '-';
  if (ev.error) return `error: ${ev.error}`;
  if (ev.fp) return `fp=${ev.fp}`;
  if (ev.reason) return ev.reason;
  if (ev.detail) return ev.detail;
  if (ev.mode) return `mode=${ev.mode}`;
  if (ev.current !== undefined) return `effective=${JSON.stringify(ev.current)}`;
  if (typeof ev.matchesSource === 'boolean') return `matchesSource=${ev.matchesSource}`;
  if (ev.attempts !== undefined) return `attempts=${ev.attempts}, exit=${ev.exit}`;
  return JSON.stringify(ev);
}

function pickSignificantCheck(checks, id) {
  const matching = checks.filter((c) => c.id === id);
  if (matching.length === 0) return null;
  return (
    matching.find((c) => c.ran && c.status === 'failed') ??
    matching.find((c) => c.ran && c.status === 'unverified') ??
    matching.find((c) => c.ran) ??
    matching.find((c) => c.blocking) ??
    matching[0]
  );
}

function deriveHookActivationSummary(checks, actions) {
  const hookStatic = pickSignificantCheck(checks, 'hook-static');
  const hookRuntime = pickSignificantCheck(checks, 'hook-runtime');
  const hooksSetOk = actions.some((a) => a.action === 'git-config-set' && a.ok);
  const hookActionWritten = actions.some((a) => a.action === 'managed-block-write' && a.path === '.githooks/pre-commit');

  if (!hookActionWritten && (!hookStatic || !hookStatic.ran)) {
    return {
      staticConfigured: false,
      staticSummary: '未生成原生 Hook（全拒绝分支或已跳过原生 Hook 接线）',
      runtimeVerified: false,
      runtimeSummary: '不适用（未生成原生 Hook）',
      cloneHint: null
    };
  }

  const staticPassed = Boolean(hookStatic?.ran && hookStatic.status === 'passed');
  const staticSummary = !hookStatic?.ran
    ? `未运行（${hookStatic?.reason ?? '无静态核验'}）`
    : staticPassed
      ? `静态配置就绪 (${hookStatic.code ?? 'CONFIGURED_STATIC_ONLY'}, executableBit=${hookStatic.executableBit ?? 'unknown'})`
      : `静态检查失败 (${hookStatic.code ?? 'FAILED'}: ${hookStatic.detail ?? ''})`;

  let runtimeVerified = false;
  let runtimeSummary;
  if (!hookRuntime || !hookRuntime.ran) {
    runtimeSummary = `未验证（${hookRuntime?.reason ?? '未执行 git hook run pre-commit'}）`;
  } else if (hookRuntime.invocation === 'verified' && hookRuntime.gate === 'passed') {
    runtimeVerified = true;
    runtimeSummary = '运行时已验证且门禁检查通过 (Runtime Verified: passed)';
  } else if (hookRuntime.invocation === 'verified' && hookRuntime.gate === 'failed') {
    runtimeVerified = true;
    runtimeSummary = `Git 调用已验证，但门禁检查失败（exit=${hookRuntime.exit ?? 'null'}）`;
  } else {
    runtimeSummary = `未验证（${hookRuntime.detail ?? '无有效四槽 [lazypack] 门禁证据'}）`;
  }

  const cloneHint = (staticPassed || hooksSetOk)
    ? '团队成员或新克隆机器请运行: git config core.hooksPath .githooks 启用提交前门禁。'
    : null;

  return { staticConfigured: staticPassed, staticSummary, runtimeVerified, runtimeSummary, cloneHint };
}

export function buildHonestyReportModel({ results, plans = [], preflight = null, rollback = null, restore = null }) {
  if (!Array.isArray(results) || results.length === 0) {
    throw new CliError(EXIT.ERROR, '生成报告至少需要一份 lazypack-result/1 结果文件');
  }
  results.forEach(validateResultForReport);

  const repoRoot = results[0].repoRoot;
  for (const [idx, res] of results.entries()) {
    if (res.repoRoot !== repoRoot) {
      throw new CliError(EXIT.ERROR, `results[${idx}].repoRoot（${res.repoRoot}）与 results[0].repoRoot（${repoRoot}）不一致，禁止跨仓合并报告`);
    }
  }
  for (const plan of plans) {
    if (isPlainObject(plan) && typeof plan.repoRoot === 'string' && plan.repoRoot !== repoRoot) {
      throw new CliError(EXIT.ERROR, `plan.repoRoot（${plan.repoRoot}）与结果目标仓（${repoRoot}）不一致`);
    }
  }
  if (preflight && isPlainObject(preflight) && preflight.repoRoot && preflight.repoRoot !== repoRoot) {
    throw new CliError(EXIT.ERROR, `preflight.repoRoot（${preflight.repoRoot}）与结果目标仓（${repoRoot}）不一致`);
  }
  if (rollback && isPlainObject(rollback) && rollback.repoRoot !== repoRoot) {
    throw new CliError(EXIT.ERROR, `rollback.repoRoot（${rollback.repoRoot}）与结果目标仓（${repoRoot}）不一致`);
  }
  if (restore && isPlainObject(restore) && restore.repoRoot !== repoRoot) {
    throw new CliError(EXIT.ERROR, `restore.repoRoot（${restore.repoRoot}）与结果目标仓（${repoRoot}）不一致`);
  }

  const outcome = REPORT_OUTCOME_PRIORITY.find((o) => results.some((r) => r.outcome === o)) ?? 'noop';
  const answersOrigin = results.some((r) => r.answersOrigin === 'preset') ? 'preset' : 'interactive';
  const presetSourceNotice = answersOrigin === 'preset' ? '回答来自预置文件' : null;
  const planFps = results.map((r) => r.planFp);
  const actions = results.flatMap((r) => r.actions);
  const checks = results.flatMap((r) => r.checks.map((c) => ({ ...c, planFp: r.planFp })));
  const slots = results.flatMap((r) => r.slots.map((s) => ({ ...s, planFp: r.planFp })));
  const provision = results.find((r) => Boolean(r.provision))?.provision ?? null;
  const paused = plans.flatMap((p) => (Array.isArray(p?.paused) ? p.paused : []));
  const aiItems = [...new Set(plans.flatMap((p) => (Array.isArray(p?.aiItems) ? p.aiItems : [])))];
  const hookActivation = deriveHookActivationSummary(checks, actions);

  return {
    schema: REPORT_SCHEMA,
    repoRoot,
    planFps,
    answersOrigin,
    presetSourceNotice,
    outcome,
    preflight: preflight ?? null,
    actions,
    paused,
    aiItems,
    provision,
    slots,
    checks,
    hookActivation,
    rollback: rollback ?? null,
    restore: restore ?? null
  };
}

export function renderHonestyReport({ results, plans = [], preflight = null, rollback = null, restore = null, format = 'markdown' }) {
  if (format !== 'markdown' && format !== 'json') {
    throw new CliError(EXIT.USAGE, `--format 只接受 markdown 或 json，收到 ${JSON.stringify(format)}`);
  }
  const model = buildHonestyReportModel({ results, plans, preflight, rollback, restore });
  if (format === 'json') {
    return `${JSON.stringify(model, null, 2)}\n`;
  }

  const lines = [
    '# setup 完成报告',
    '',
    `- **目标仓**：\`${model.repoRoot}\``,
    `- **整体结论 (outcome)**：\`${model.outcome}\``,
    `- **计划指纹 (planFp)**：${model.planFps.map((fp) => `\`${fp}\``).join('、')}`,
    `- **回答来源**：\`${model.answersOrigin}\``
  ];
  if (model.presetSourceNotice) {
    lines.push('', `> **提示**：${model.presetSourceNotice}（仅用于测试演练，不代表用户交互确认）`);
  }

  if (model.preflight) {
    lines.push('', '## 1. 前置双检摘要', '');
    lines.push(`- 状态：${model.preflight.ok ? '通过' : '未通过'}（scope=${model.preflight.scope}）`);
    if (Array.isArray(model.preflight.blockingReasons) && model.preflight.blockingReasons.length > 0) {
      for (const reason of model.preflight.blockingReasons) {
        lines.push(`- 阻断原因：${reason}`);
      }
    }
    if (Array.isArray(model.preflight.aiChecksRequired) && model.preflight.aiChecksRequired.length > 0) {
      lines.push(`- 待 AI 语义核验：${model.preflight.aiChecksRequired.map((c) => `${c.id} (${c.path})`).join('、')}`);
    }
  }

  lines.push('', '## 2. 产物写入与动作终态', '');
  if (model.actions.length === 0) {
    lines.push('- 本轮无动作项（no-op）。');
  } else {
    lines.push('| 动作 | 目标 | 计划效果 | 实际终态 | 核验 | 证据摘要 |', '|---|---|---|---|---|---|');
    for (const act of model.actions) {
      lines.push(`| \`${act.action}\` | \`${act.path}\` | ${act.effect ?? '-'} | \`${act.status}\` | ${act.ok ? '通过' : '失败'} | ${summarizeActionEvidence(act).replaceAll('|', '\\|')} |`);
    }
  }
  if (model.paused.length > 0) {
    lines.push('', '### 受保护暂停项（保持受保护原样，本轮未做修改或删改）', '');
    for (const item of model.paused) {
      lines.push(`- \`${item.path}\`（block=${item.block}，状态=${item.state}）：保持受保护原样，本轮未修改`);
    }
  }
  if (model.aiItems.length > 0) {
    lines.push('', `- **依赖 AI 判断的条目**：${model.aiItems.map((id) => `\`${id}\``).join('、')}`);
  }

  if (model.provision) {
    lines.push('', '## 3. 依赖安装与残留事实', '');
    const inst = model.provision.install;
    if (inst) {
      lines.push(`- **安装命令**：\`${inst.command}\`（策略=${inst.policy}，状态=${inst.status}，尝试=${inst.attempts}，退出码=${inst.exit ?? 'null'}，超时=${inst.timedOut}）`);
      lines.push(`- **回滚声明**：\`rollbackClaim=${inst.rollbackClaim}\`，\`partialWritePossible=${inst.partialWritePossible}\`（绝不宣称自动完全回滚）`);
      if (Array.isArray(inst.residualFiles) && inst.residualFiles.length > 0) {
        lines.push(`- **环境残留文件**：${inst.residualFiles.map((f) => `\`${f}\``).join('、')}`);
      }
      if (inst.residualScanIncomplete) {
        lines.push('- **残留扫描边界**：目录条目达到扫描上限（`residualScanIncomplete=true`），仅报告受控有界范围内已发现项。');
      }
      if (inst.detail) {
        lines.push(`- **安装诊断**：${inst.detail.replace(/\r?\n/g, ' ')}`);
      }
    }
    const callables = Object.values(model.provision.callable ?? {});
    if (callables.length > 0) {
      lines.push('- **可调用核验**：');
      for (const c of callables) {
        lines.push(`  * \`${c.tool}\`（\`${c.command}\`）：ran=${c.ran}，exit=${c.exit ?? 'null'}，ok=${c.ok}，影响槽位=${(c.decides ?? []).join('、')}`);
      }
    }
  }

  lines.push('', '## 4. 质量门禁接线、出处与基线状态', '');
  if (model.slots.length === 0) {
    lines.push('- 本轮未写入原生 `.githooks/pre-commit`（全部已有未启用或处于全拒绝分支：未创建 Hook 文件，未配置 `core.hooksPath`）。');
  } else {
    const hasInstallFailed = model.slots.some((s) => s.state === 'install-failed');
    const allProvenanceNull = model.slots.every((s) => s.provenance === null);
    if (hasInstallFailed) {
      lines.push('> **阻断风险告警**：存在 `install-failed` 门禁槽位，受管 Hook 在提交时将按 fail-closed 契约阻断提交，需修复工具安装后重跑。');
      lines.push('');
    }
    if (allProvenanceNull) {
      lines.push('- **配方出处**：全部已有工具，省略配方出处。');
      lines.push('');
    }
    lines.push('| 槽位 | 接线状态 | 命令 | 出处三段式 | 基线检查 | 运行时到达 |', '|---|---|---|---|---|---|');
    for (const s of model.slots) {
      const baseSummary = !s.baseline
        ? '未包含基线动作'
        : s.baseline.status === 'failed (no tests collected)'
          ? `正常收集且无用例（exit=${s.baseline.exit ?? 5}）`
          : `${s.baseline.status}${s.baseline.summaryTag ? ` [${s.baseline.summaryTag}]` : ''}${s.baseline.ran ? ` (exit=${s.baseline.exit})` : ` (${s.baseline.reason ?? '未运行'})`}`;
      const rtSummary = s.runtime?.ran ? (s.runtime.reached ? '已到达' : '未到达') : '未实跑';
      lines.push(`| \`${s.slot}\` | \`${s.state}\` | \`${s.command || '-'}\` | \`${s.provenance ?? 'null'}\` | ${baseSummary.replaceAll('|', '\\|')} | ${rtSummary} |`);
    }
  }

  lines.push('', '## 5. 收尾核验明细', '');
  lines.push('| 核验项 | 命令 | 期望退出码 | 实际退出码 | 已运行 | 状态 | 未运行原因 / 诊断 |', '|---|---|---|---|---|---|---|');
  for (const c of model.checks) {
    const statusText = c.ran ? c.status : '未运行 (not-run)';
    let noteText = c.ran
      ? (c.failures?.length ? c.failures.map((f) => `${f.code ?? 'FAIL'}: ${f.reason ?? f.message ?? ''}`).join('; ') : (c.detail ?? '-'))
      : (c.reason ?? '未运行');
    if (c.contractCommand) noteText += `；契约期望：${c.contractCommand}（目标仓命令，未执行）`;
    lines.push(`| \`${c.id}\` | \`${c.command}\` | ${c.expectExit} | ${c.exit ?? 'null'} | ${c.ran ? '是' : '否'} | ${statusText} | ${String(noteText).replaceAll('|', '\\|').replace(/\r?\n/g, ' ')} |`);
  }

  lines.push('', '## 6. Git Hook 激活与新克隆启用', '');
  lines.push(`- **静态配置**：${model.hookActivation.staticSummary}`);
  lines.push(`- **运行时验证**：${model.hookActivation.runtimeSummary}`);
  if (model.hookActivation.cloneHint) {
    lines.push(`- **新克隆说明**：\`${model.hookActivation.cloneHint}\``);
  }

  if (model.restore || model.rollback) {
    lines.push('', '## 7. 会话内三态恢复与残留说明', '');
    if (model.restore) {
      lines.push(`- **恢复结果**：\`${model.restore.outcome}\`（\`completeRollbackClaim=${model.restore.completeRollbackClaim}\`${model.restore.dryRun ? '，dry-run 演练' : ''}）`);
      lines.push(`- **core.hooksPath 恢复**：${model.restore.gitHooksPath?.status}（${model.restore.gitHooksPath?.detail ?? ''}）`);
      for (const f of model.restore.files ?? []) {
        if (f.status !== 'untouched') {
          lines.push(`  * \`${f.path}\`: \`${f.status}\`（${f.detail}）`);
        }
      }
      if (Array.isArray(model.restore.residualPaths) && model.restore.residualPaths.length > 0) {
        lines.push(`- **保留/残留路径**：${model.restore.residualPaths.map((p) => `\`${p}\``).join('、')}`);
      }
      for (const hint of model.restore.manualCleanupHints ?? []) {
        lines.push(`- **恢复指导**：${hint}`);
      }
    } else if (model.rollback) {
      const touched = (model.rollback.files ?? []).filter((f) => f.touched);
      lines.push(`- **会话内写前快照已记录**（planFp=\`${model.rollback.planFp}\`，涉及触碰文件 ${touched.length} 个）；严禁执行全局 \`git reset\` / \`git clean\`，需要恢复时请使用 \`setup_helper.mjs restore --cwd "${model.repoRoot}" --rollback <snapshot.json>\`。`);
    }
  }

  lines.push('', '## 8. 诚实边界说明', '');
  lines.push('- 本报告全部状态、命令、退出码与未运行项均直接从 `lazypack-result/1` 确定性渲染；`ran: false` 项仅标未运行，不等同通过。');
  lines.push('- AI 仅在本报告外部提供语义解释、下一步建议及既有文档归属/失效线索说明，不改写任何机械核验结论。');
  return `${lines.join('\n')}\n`;
}
