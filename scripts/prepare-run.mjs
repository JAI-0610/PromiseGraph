// Called by run.bat. Makes sure the project is ready to start, doing only the work that is needed:
//   1. installs packages (npm ci) when node_modules is missing or older than package-lock.json,
//   2. (re)builds the self-contained app in release/PromiseGraph when it is missing or older than the sources.
// The app itself is then started by release/PromiseGraph/Start PromiseGraph.bat.
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { delimiter, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const say = (s = '') => console.log(`  ${s}`);

const [major] = process.versions.node.split('.').map(Number);
if (major < 22) {
  say(`Node.js ${process.versions.node} is too old; PromiseGraph needs version 22 or newer.`);
  process.exit(1);
}

// Child processes (npm, install scripts) must use this same Node, even when it is a private copy.
const env = {
  ...process.env,
  PATH: `${dirname(process.execPath)}${delimiter}${process.env.PATH ?? ''}`,
  PROMISEGRAPH_FROM_RUN: '1', // hides developer-only messages from the build
};

function mtime(p) {
  try {
    return statSync(p).mtimeMs;
  } catch {
    return 0;
  }
}

/** Newest modification time of any file under the given paths. */
function newest(paths) {
  let max = 0;
  const walk = (p) => {
    let st;
    try {
      st = statSync(p);
    } catch {
      return;
    }
    if (st.isDirectory()) {
      for (const name of readdirSync(p)) if (name !== 'node_modules' && name !== 'dist') walk(join(p, name));
    } else max = Math.max(max, st.mtimeMs);
  };
  paths.forEach((p) => walk(join(root, p)));
  return max;
}

function run(label, args) {
  say(label);
  const npmCli = join(dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js');
  const r = existsSync(npmCli)
    ? spawnSync(process.execPath, [npmCli, ...args], { cwd: root, stdio: 'inherit', env })
    : spawnSync('npm', args, { cwd: root, stdio: 'inherit', env, shell: true });
  if (r.status !== 0) {
    say('');
    say(`This step failed: ${label}`);
    process.exit(r.status || 1);
  }
}

// 1. Packages.
const lockFile = join(root, 'package-lock.json');
const installed = join(root, 'node_modules', '.package-lock.json'); // written by npm after every install
if (!existsSync(installed) || mtime(lockFile) > mtime(installed)) {
  run('Installing packages (first run only - this can take a few minutes) ...', [
    'ci',
    '--no-audit',
    '--no-fund',
    '--loglevel=error',
  ]);
}

// 2. App build.
const built = join(root, 'release', 'PromiseGraph', 'app', 'server.mjs');
const sources = newest([
  'packages/shared/src',
  'packages/backend/src',
  'packages/frontend/src',
  'packages/frontend/public',
  'packages/frontend/index.html',
  'scripts/desktop',
  'scripts/package-windows.mjs',
  'package-lock.json',
]);
if (!existsSync(built) || !existsSync(join(root, 'release', 'PromiseGraph', 'runtime', 'node.exe')) || sources > mtime(built)) {
  run('Building PromiseGraph (first run or after an update) ...', ['run', 'package:windows', '--silent']);
}
