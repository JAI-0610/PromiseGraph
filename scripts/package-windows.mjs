// Builds a self-contained Windows package for people who do not have Node.js or any developer tools:
//
//   release/PromiseGraph/
//     Start PromiseGraph.bat   <- double-click to run
//     HOW TO START.txt
//     app/launch.mjs           <- picks a port, starts the server, opens the browser
//     app/server.mjs           <- the local API server bundled into one file (no node_modules needed)
//     app/web/                 <- the built React app, served by the same server
//     runtime/node.exe         <- the Node.js runtime this script runs on (copied, not downloaded)
//   release/PromiseGraph-Windows.zip
//
// Usage (on Windows, from the repo root, after `npm install`):  npm run package:windows
import { build } from 'esbuild';
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const out = join(root, 'release', 'PromiseGraph');
const zip = join(root, 'release', 'PromiseGraph-Windows.zip');
const templates = join(root, 'scripts', 'desktop');

if (process.platform !== 'win32') {
  console.error('package:windows must run on Windows: it copies this machine\'s node.exe into the package.');
  process.exit(1);
}
const [major] = process.versions.node.split('.').map(Number);
if (major < 22) {
  console.error(`Node.js ${process.versions.node} is too old to bundle; use Node 22 or newer.`);
  process.exit(1);
}

const step = (msg) => console.log(`\n> ${msg}`);
const npm = (args, env = {}) => {
  // Run npm with the same Node that runs this script.
  const npmCli = join(dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js');
  const r = existsSync(npmCli)
    ? spawnSync(process.execPath, [npmCli, ...args], { cwd: root, stdio: 'inherit', env: { ...process.env, ...env } })
    : spawnSync('npm', args, { cwd: root, stdio: 'inherit', shell: true, env: { ...process.env, ...env } });
  if (r.status !== 0) process.exit(r.status ?? 1);
};
const crlf = (text) => text.replace(/\r?\n/g, '\r\n');

step('Cleaning release/ (a "data" folder left there by earlier runs is kept, and never zipped)');
for (const p of ['app', 'runtime', 'Start PromiseGraph.bat', 'HOW TO START.txt']) rmSync(join(out, p), { recursive: true, force: true });
rmSync(zip, { force: true });
mkdirSync(join(out, 'app'), { recursive: true });
mkdirSync(join(out, 'runtime'), { recursive: true });

step('Building the web app (local mode: same-origin /api, no Cognito)');
npm(['run', 'build', '--workspace', '@promisegraph/frontend'], {
  VITE_API_URL: '/api',
  VITE_COGNITO_USER_POOL_ID: '',
  VITE_COGNITO_CLIENT_ID: '',
});
cpSync(join(root, 'packages', 'frontend', 'dist'), join(out, 'app', 'web'), {
  recursive: true,
  filter: (src) => !src.endsWith('.map'), // source maps are for developers only
});

step('Bundling the local server into app/server.mjs');
await build({
  absWorkingDir: join(root, 'packages', 'backend'),
  entryPoints: ['src/local/server.ts'],
  outfile: join(out, 'app', 'server.mjs'),
  bundle: true,
  platform: 'node',
  target: `node${major}`,
  format: 'esm',
  minify: true,
  legalComments: 'none',
  // Some AWS SDK internals still call require(); give the ESM bundle a CommonJS-compatible require.
  banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
  logLevel: 'warning',
});

step('Copying launcher files');
copyFileSync(join(templates, 'launch.mjs'), join(out, 'app', 'launch.mjs'));
// Batch files and Notepad need Windows line endings.
writeFileSync(join(out, 'Start PromiseGraph.bat'), crlf(readFileSync(join(templates, 'Start PromiseGraph.bat'), 'utf8')));
writeFileSync(join(out, 'HOW TO START.txt'), crlf(readFileSync(join(templates, 'HOW TO START.txt'), 'utf8')));

step(`Copying Node.js ${process.version} runtime (${process.arch})`);
copyFileSync(process.execPath, join(out, 'runtime', 'node.exe'));
writeFileSync(
  join(out, 'runtime', 'NOTICE.txt'),
  crlf(
    `node.exe is the unmodified Node.js ${process.version} runtime for Windows ${process.arch}.\n` +
      'Node.js is released under the MIT license: https://github.com/nodejs/node/blob/main/LICENSE\n',
  ),
);

step('Creating the ZIP file');
// Windows 10+ ships bsdtar, which writes .zip archives with -a.
execFileSync(join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe'), ['-a', '-c', '-f', zip, '--exclude', 'PromiseGraph/data', 'PromiseGraph'], {
  cwd: join(root, 'release'),
  stdio: 'inherit',
});

const mb = (p) => (statSync(p).size / 1024 / 1024).toFixed(1);
if (process.env.PROMISEGRAPH_FROM_RUN !== '1') {
  console.log(`\nDone.\n  Folder: ${out}\n  ZIP:    ${zip} (${mb(zip)} MB)\n`);
  console.log('Send the ZIP to the client. They extract it and double-click "Start PromiseGraph".');
}
