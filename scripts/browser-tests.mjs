import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { parseEnv } from 'node:util';
import { setTimeout as delay } from 'node:timers/promises';
import { root, runNode } from './process.mjs';

const server = spawn(process.execPath, [
  'node_modules/vite/bin/vite.js',
  'apps/web',
  '--host', '127.0.0.1',
  '--port', '5179',
  '--strictPort',
], {
  cwd: root,
  stdio: ['ignore', 'inherit', 'inherit'],
  env: { ...process.env, VITE_API_URL: 'http://127.0.0.1:4119' },
  windowsHide: true,
});

// With test resources, a real API is started and filled first, and the tests that do real work run too.
const state = join(root, 'test-results', 'e2e-state.json'), settings = { ...existsSync(join(root, '.env.test')) ? parseEnv(readFileSync(join(root, '.env.test'), 'utf8')) : {}, ...process.env }, live = Boolean(settings.TEST_DATABASE_URL && settings.TEST_REDIS_URL);
let api;
if (live) {
  mkdirSync(join(root, 'test-results'), { recursive: true });
  rmSync(state, { force: true });
  api = spawn(process.execPath, ['scripts/end-to-end.mjs', '--serve'], { cwd: root, stdio: ['ignore', 'inherit', 'inherit'], windowsHide: true, env: { ...process.env, E2E_STATE: state, E2E_API_PORT: '4119', E2E_WEB_ORIGIN: 'http://127.0.0.1:5179' } });
}

async function stopServer() {
  if (api?.pid && api.exitCode === null) {
    // Its API and worker are its own children, so the whole group has to stop.
    if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(api.pid), '/T', '/F'], { stdio: 'ignore' }); else api.kill('SIGTERM');
  }
  if (!server.pid || server.exitCode !== null) return;
  server.kill('SIGTERM');
  await Promise.race([
    new Promise(resolve => server.once('exit', resolve)),
    delay(2_000),
  ]);
}

try {
  let ready = false;
  for (let attempt = 0; attempt < 60; attempt += 1) {
    if (server.exitCode !== null) throw new Error('Browser test web server exited before becoming ready.');
    try {
      const response = await fetch('http://127.0.0.1:5179');
      if (response.ok) { ready = true; break; }
    } catch { /* Wait for Vite. */ }
    await delay(250);
  }
  if (!ready) throw new Error('Browser test web server was not ready within 15 seconds.');

  if (live) {
    for (let attempt = 0; !existsSync(state); attempt += 1) {
      if (api.exitCode !== null || attempt > 720) throw new Error('The API for the browser tests did not start.');
      await delay(250);
    }
  } else console.log('TEST_DATABASE_URL and TEST_REDIS_URL are not set, so only the public pages are tested.');

  await runNode(['node_modules/@playwright/test/cli.js', 'test'], {
    env: { ...process.env, PLAYWRIGHT_EXTERNAL_SERVER: '1', ...live ? { E2E_STATE: state } : {} },
  });
} finally {
  await stopServer();
}
