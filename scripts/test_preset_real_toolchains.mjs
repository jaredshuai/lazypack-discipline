#!/usr/bin/env node
/**
 * scripts/test_preset_real_toolchains.mjs
 *
 * 在系统临时目录中复制 lazypack-setup skill，分别装配并实跑
 * python-uv-ruff 与 ts-biome-vitest 配方。测试只使用 Node 标准库；
 * 真实依赖安装由 uv/pnpm 执行，Hook 通过 git hook run pre-commit 调用。
 * 该测试属于 integration，不进入 --fast 或离线 clean-room。
 */

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SKILL_SRC = path.join(REPO_ROOT, 'skills', 'lazypack-setup');
const PRESETS = {
  python: path.join(SKILL_SRC, 'presets', 'python-uv-ruff.unit.json'),
  ts: path.join(SKILL_SRC, 'presets', 'ts-biome-vitest.unit.json')
};
const SLOT_ORDER = ['format', 'lint', 'type', 'test'];
const PROVENANCE_ORDER = ['format', 'lint', 'test', 'type'];
const GIT_REPOSITORY_OVERRIDE_ENV = [
  'GIT_DIR',
  'GIT_WORK_TREE',
  'GIT_INDEX_FILE',
  'GIT_COMMON_DIR',
  'GIT_PREFIX',
  'GIT_OBJECT_DIRECTORY',
  'GIT_ALTERNATE_OBJECT_DIRECTORIES',
  'GIT_QUARANTINE_PATH'
];
const IS_WINDOWS = process.platform === 'win32';
const TIMEOUT = 15 * 60 * 1000;

function executable(command) {
  // pnpm may only be exposed as a PowerShell shim on a developer Windows PATH;
  // GitHub's pnpm action and Git for Windows both provide the .cmd entrypoint.
  return IS_WINDOWS && command === 'pnpm' ? 'pnpm.cmd' : command;
}

function run(command, args, cwd, label, expected = 0) {
  const env = { ...process.env };
  for (const variable of GIT_REPOSITORY_OVERRIDE_ENV) {
    delete env[variable];
  }
  // Keep uv's environment inside the current temporary fixture, never in a
  // host-shared virtual environment inherited from the developer or runner.
  env.UV_PROJECT_ENVIRONMENT = path.join(cwd, '.venv');
  // Local pnpm 10 otherwise tries the fixture packageManager field and may select a broken cached shim.
  if (IS_WINDOWS) {
    env.npm_config_manage_package_manager_versions = 'false';
  }
  const useWindowsPnpmShim = IS_WINDOWS && command === 'pnpm';
  const childCommand = useWindowsPnpmShim ? (process.env.ComSpec || 'cmd.exe') : executable(command);
  const childArgs = useWindowsPnpmShim ? ['/d', '/s', '/c', executable(command), ...args] : args;
  const result = spawnSync(childCommand, childArgs, {
    cwd,
    env,
    encoding: 'utf8',
    windowsHide: true,
    timeout: TIMEOUT,
    maxBuffer: 4 * 1024 * 1024
  });
  if (result.error) {
    throw new Error(`${label}: ${result.error.message}`);
  }
  if (result.status !== expected) {
    const output = `${result.stdout ?? ''}${result.stderr ?? ''}`.slice(-4000);
    throw new Error(`${label}: expected exit ${expected}, got ${result.status}\n${output}`);
  }
  return result;
}

function writeText(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text, 'utf8');
}

function writeJson(file, value) {
  writeText(file, `${JSON.stringify(value, null, 2)}\n`);
}

function copySkill(root) {
  const skill = path.join(root, 'skills', 'lazypack-setup');
  fs.cpSync(SKILL_SRC, skill, { recursive: true });
  run(process.execPath, [path.join(skill, 'scripts', 'package_manifest.mjs'), 'check'], skill, 'copied skill package check');
  return skill;
}

function createGitRepo(repo) {
  fs.mkdirSync(repo, { recursive: true });
  run('git', ['init', '-q'], repo, 'git init');
  run('git', ['config', 'user.email', 'lazypack-real-toolchain@example.invalid'], repo, 'git config user.email');
  run('git', ['config', 'user.name', 'lazypack real toolchain test'], repo, 'git config user.name');
}

function setupHook(repo, skill, presetFile, gen) {
  const preset = JSON.parse(fs.readFileSync(presetFile, 'utf8'));
  const template = fs.readFileSync(path.join(skill, 'templates', 'pre-commit.sh'), 'utf8');
  // Use the contract's exact verify command strings rather than a hand-written copy.
  const slotCommands = Object.fromEntries([
    ['format', preset.verify[0].command],
    ['lint', preset.verify[1].command],
    ['type', preset.verify[2].command],
    ['test', preset.verify[3].command]
  ]);
  assert.deepEqual(Object.keys(slotCommands), SLOT_ORDER);
  const provenance = `# lazypack:preset id=${preset.id} version=${preset.version} `
    + PROVENANCE_ORDER.map((slot) => `${slot}=wired:preset:recommended`).join(' ');
  let hook = template
    .replace('__GEN__', gen)
    .replace('__INPUT__', 'real-toolchain-verification')
    .replace('__FP__', 'real-toolchain-verification')
    .replace('# __PRESET_PROVENANCE_LINE__', provenance);
  for (const slot of SLOT_ORDER) {
    hook = hook
      .replace(`__${slot.toUpperCase()}_STATUS__`, 'wired')
      .replace(`__${slot.toUpperCase()}_CMD__`, slotCommands[slot]);
  }
  const hookPath = path.join(repo, '.githooks', 'pre-commit');
  writeText(hookPath, hook);
  fs.chmodSync(hookPath, 0o755);
  run('git', ['config', 'core.hooksPath', '.githooks'], repo, 'configure core.hooksPath');
  return { hookPath, preset, slotCommands };
}

function runHook(repo, label, expected) {
  return run('git', ['hook', 'run', 'pre-commit'], repo, label, expected);
}

function outputOf(result) {
  return `${result.stdout ?? ''}${result.stderr ?? ''}`;
}

function assertGateResults(result, label, failedSlot = null) {
  const output = outputOf(result);
  for (const slot of SLOT_ORDER) {
    assert.match(output, new RegExp(`\\[lazypack\\] Running ${slot}:`), `${label}: ${slot} did not run`);
    if (slot === failedSlot) {
      assert.match(output, new RegExp(`❌ \\[lazypack\\] ${slot} check failed!`), `${label}: ${slot} did not fail`);
    } else {
      assert.match(output, new RegExp(`✅ \\[lazypack\\] ${slot} check passed\\.`), `${label}: ${slot} did not pass`);
      assert.doesNotMatch(output, new RegExp(`❌ \\[lazypack\\] ${slot} check failed!`), `${label}: unexpected ${slot} failure`);
    }
  }
  if (failedSlot) {
    assert.match(output, /🚫 \[lazypack\] Pre-commit quality gates failed\. Commit aborted\./, `${label}: missing aggregate block`);
  }
}

function snapshot(repo, relativePaths) {
  return relativePaths.map((relative) => fs.readFileSync(path.join(repo, relative)));
}

function assertSnapshotsUnchanged(before, repo, relativePaths, label) {
  const after = snapshot(repo, relativePaths);
  assert.equal(after.length, before.length, `${label}: snapshot length changed`);
  for (let index = 0; index < before.length; index += 1) {
    assert.ok(after[index].equals(before[index]), `${label}: ${relativePaths[index]} changed`);
  }
}

function trackedAndUntrackedSnapshot(repo) {
  const files = run('git', ['ls-files', '--cached', '--others', '--exclude-standard'], repo, 'snapshot file listing')
    .stdout
    .split(/\r?\n/)
    .filter(Boolean)
    // Tool caches are expected side effects of real checks, not source mutations.
    .filter((relative) => !relative.startsWith('__pycache__/')
      && !relative.startsWith('.pytest_cache/')
      && !relative.startsWith('node_modules/')
      && !relative.startsWith('.vite/')
      && !relative.endsWith('.pyc'))
    .sort();
  return files.map((relative) => ({ relative, bytes: fs.readFileSync(path.join(repo, relative)) }));
}

function assertRepositoryUnchanged(before, repo, label) {
  const after = trackedAndUntrackedSnapshot(repo);
  assert.deepEqual(after.map(({ relative }) => relative), before.map(({ relative }) => relative), `${label}: file set changed`);
  for (let index = 0; index < before.length; index += 1) {
    assert.ok(after[index].bytes.equals(before[index].bytes), `${label}: ${before[index].relative} changed`);
  }
}

function setupPythonFixture(repo) {
  writeText(path.join(repo, 'pyproject.toml'), `[project]\nname = "real-toolchain-python"\nversion = "0.1.0"\nrequires-python = ">=3.12"\ndependencies = []\n\n[tool.pytest.ini_options]\npythonpath = ["."]\n`);
  writeText(path.join(repo, 'app.py'), `def add(left: int, right: int) -> int:\n    return left + right\n`);
  writeText(path.join(repo, 'tests', 'test_app.py'), `from app import add\n\n\ndef test_add() -> None:\n    assert add(2, 3) == 5\n`);
  run('uv', ['add', '--dev', 'ruff', 'ty', 'pytest'], repo, 'uv add ruff ty pytest');
  run('uv', ['sync'], repo, 'uv sync');
}

function runPythonPreset(root) {
  const skill = copySkill(root);
  const repo = path.join(root, 'python-repo');
  createGitRepo(repo);
  setupPythonFixture(repo);
  const { hookPath, slotCommands } = setupHook(
    repo,
    skill,
    path.join(skill, 'presets', 'python-uv-ruff.unit.json'),
    'python-real-toolchain-gen'
  );

  for (const [slot, command] of Object.entries(slotCommands)) {
    assert.match(command, /^uv run --no-sync /, `python ${slot} must use uv --no-sync`);
  }
  run('uv', ['run', '--no-sync', 'ruff', '--version'], repo, 'ruff callable verification');
  run('uv', ['run', '--no-sync', 'ty', '--version'], repo, 'ty callable verification');
  run('uv', ['run', '--no-sync', 'pytest', '--version'], repo, 'pytest callable verification');
  const clean = runHook(repo, 'python clean pre-commit', 0);
  assertGateResults(clean, 'python clean pre-commit');

  const watched = ['app.py', 'tests/test_app.py', 'pyproject.toml', hookPath.slice(repo.length + 1)];
  const cleanSnapshot = snapshot(repo, watched);
  const cleanRepositorySnapshot = trackedAndUntrackedSnapshot(repo);
  writeText(path.join(repo, 'app.py'), `def add(left: int, right: int) -> str:\n    return left + right\n`);
  const failed = runHook(repo, 'python type failure interception', 1);
  assertGateResults(failed, 'python type failure interception', 'type');
  writeText(path.join(repo, 'app.py'), `def add(left: int, right: int) -> int:\n    return left + right\n`);
  const restored = runHook(repo, 'python restored pre-commit', 0);
  assertGateResults(restored, 'python restored pre-commit');
  assertSnapshotsUnchanged(cleanSnapshot, repo, watched, 'python zero-change rerun');
  assertRepositoryUnchanged(cleanRepositorySnapshot, repo, 'python zero-change rerun');
}

function setupTsFixture(repo) {
  writeJson(path.join(repo, 'package.json'), {
    name: 'real-toolchain-typescript',
    version: '0.1.0',
    private: true,
    type: 'module',
    packageManager: 'pnpm@12.3.4',
    scripts: {
      format: 'biome format src tests',
      'format:fix': 'biome format --write src tests',
      lint: 'biome lint src tests',
      'lint:fix': 'biome lint --write src tests',
      type: 'tsc --noEmit',
      test: 'vitest run'
    },
    devDependencies: {
      '@biomejs/biome': '2.5.12',
      '@types/node': '^24.0.0',
      typescript: '6.0.3',
      vite: '8.2.2',
      vitest: '5.0.0'
    }
  });
  writeJson(path.join(repo, 'tsconfig.json'), {
    compilerOptions: {
      target: 'ES2022',
      module: 'NodeNext',
      moduleResolution: 'NodeNext',
      types: ['node'],
      strict: true,
      noUncheckedIndexedAccess: true,
      noEmit: true,
      incremental: false,
      skipLibCheck: true
    },
    include: ['src/**/*', 'tests/**/*'],
    exclude: ['node_modules', 'dist']
  });
  writeText(path.join(repo, 'src', 'add.ts'), `export function add(left: number, right: number): number {\n\treturn left + right;\n}\n`);
  writeText(path.join(repo, 'tests', 'add.test.ts'), `import { describe, expect, it } from "vitest";\nimport { add } from "../src/add.js";\n\ndescribe("add", () => {\n\tit("adds two numbers", () => {\n\t\texpect(add(2, 3)).toBe(5);\n\t});\n});\n`);
  writeText(path.join(repo, 'pnpm-workspace.yaml'), 'verifyDepsBeforeRun: error\n');
  run('pnpm', ['install', '--no-frozen-lockfile'], repo, 'pnpm install');
}

function runTsPreset(root) {
  const skill = copySkill(root);
  const repo = path.join(root, 'ts-repo');
  createGitRepo(repo);
  setupTsFixture(repo);
  const { hookPath, slotCommands } = setupHook(
    repo,
    skill,
    path.join(skill, 'presets', 'ts-biome-vitest.unit.json'),
    'ts-real-toolchain-gen'
  );

  assert.equal(slotCommands.format, 'pnpm run format');
  assert.equal(slotCommands.lint, 'pnpm run lint');
  assert.equal(slotCommands.type, 'pnpm run type');
  assert.equal(slotCommands.test, 'pnpm run test');
  run('pnpm', ['exec', 'biome', '--version'], repo, 'biome callable verification');
  run('pnpm', ['exec', 'tsc', '--version'], repo, 'tsc callable verification');
  run('pnpm', ['exec', 'vitest', '--version'], repo, 'vitest callable verification');
  const clean = runHook(repo, 'typescript clean pre-commit', 0);
  assertGateResults(clean, 'typescript clean pre-commit');

  const watched = ['src/add.ts', 'tests/add.test.ts', 'package.json', 'pnpm-workspace.yaml', 'tsconfig.json', hookPath.slice(repo.length + 1)];
  const cleanSnapshot = snapshot(repo, watched);
  const cleanRepositorySnapshot = trackedAndUntrackedSnapshot(repo);
  writeText(path.join(repo, 'src', 'add.ts'), `export function add(left: number, right: number): string {\n\treturn left + right;\n}\n`);
  const failed = runHook(repo, 'typescript type failure interception', 1);
  assertGateResults(failed, 'typescript type failure interception', 'type');
  writeText(path.join(repo, 'src', 'add.ts'), `export function add(left: number, right: number): number {\n\treturn left + right;\n}\n`);
  const restored = runHook(repo, 'typescript restored pre-commit', 0);
  assertGateResults(restored, 'typescript restored pre-commit');
  assertSnapshotsUnchanged(cleanSnapshot, repo, watched, 'typescript zero-change rerun');
  assertRepositoryUnchanged(cleanRepositorySnapshot, repo, 'typescript zero-change rerun');

  const manifest = JSON.parse(fs.readFileSync(path.join(repo, 'package.json'), 'utf8'));
  manifest.devDependencies.typescript = '6.0.2';
  writeJson(path.join(repo, 'package.json'), manifest);
  const dependencyFiles = ['pnpm-lock.yaml', 'node_modules/.modules.yaml', 'node_modules/.pnpm/lock.yaml']
    .filter((relative) => fs.existsSync(path.join(repo, relative)));
  const dependencySnapshot = snapshot(repo, dependencyFiles);
  const drifted = runHook(repo, 'typescript dependency drift rejection', 1);
  const driftOutput = outputOf(drifted);
  assert.match(driftOutput, /ERR_PNPM_VERIFY_DEPS_BEFORE_RUN/, 'typescript dependency drift should be rejected before running gates');
  assert.match(driftOutput, /\[lazypack\] Pre-commit quality gates failed\. Commit aborted\./, 'typescript dependency drift should block the commit');
  assertSnapshotsUnchanged(dependencySnapshot, repo, dependencyFiles, 'typescript dependency drift must not auto-install');
}

function main() {
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'lazypack-real-toolchain-')));
  try {
    runPythonPreset(root);
    runTsPreset(root);
    process.stdout.write(`PASS real preset toolchains: python-uv-ruff + ts-biome-vitest (${process.platform})\n`);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

main();
