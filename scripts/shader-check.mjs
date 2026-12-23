// Open demo/shader-check/ in a headless browser and report its results. Exits 0 when all pass, 1 when not, 2 without a browser.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const TIMEOUT_MS = 60_000;
const repo = fileURLToPath(new URL('..', import.meta.url));
const pictureDir = join(repo, '.cache/shader-check');

function findBrowser() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
  const cache = join(homedir(), '.cache/ms-playwright');
  const installed = (existsSync(cache) ? readdirSync(cache) : [])
    .filter((name) => /^chromium-\d+$/.test(name))
    .sort((a, b) => Number(b.slice(9)) - Number(a.slice(9)))
    .map((name) => join(cache, name, 'chrome-linux64/chrome'));
  const folders = (process.env.PATH ?? '').split(delimiter).filter(Boolean);
  const onPath = ['google-chrome', 'chromium', 'chromium-browser'].flatMap((name) =>
    folders.map((folder) => join(folder, name)),
  );
  return [...installed, ...onPath].find((path) => existsSync(path));
}

async function readJson(request) {
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

/** Print the results and save the pictures. True when everything passed. */
function report({ results, pictures }) {
  mkdirSync(pictureDir, { recursive: true });
  for (const [name, url] of Object.entries(pictures)) {
    if (!/^[a-z]+$/.test(name)) continue;
    writeFileSync(join(pictureDir, `${name}.png`), Buffer.from(url.slice(url.indexOf(',') + 1), 'base64'));
  }
  for (const { name, ok, detail } of results) console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${detail ? `: ${detail}` : ''}`);
  const failed = results.filter(({ ok }) => !ok).length;
  console.log(failed === 0 ? `All ${results.length} passed.` : `${failed} of ${results.length} failed.`);
  console.log(`Pictures: ${pictureDir}`);
  return results.length > 0 && failed === 0;
}

const browserPath = findBrowser();
if (!browserPath) {
  console.error('No Chromium found. Set CHROME_PATH to a Chrome or Chromium program.');
  process.exit(2);
}

let deliver;
const posted = new Promise((resolve, reject) => {
  deliver = { resolve, reject };
});
const collector = {
  name: 'shader-check',
  configureServer(server) {
    server.middlewares.use('/__shader-check', (request, response) => {
      readJson(request).then(deliver.resolve, deliver.reject);
      response.end();
    });
  },
};

const profile = mkdtempSync(join(tmpdir(), 'atomic-tui-shader-check-'));
let server;
let browser;
let timer;
let passed = false;
try {
  server = await createServer({
    configFile: join(repo, 'vite.config.ts'),
    root: join(repo, 'demo'),
    // Its own cache, and no reloads, so that a running `npm run dev` or an edit doesn't disturb it.
    cacheDir: join(repo, '.cache/shader-check-vite'),
    logLevel: 'warn',
    server: { host: '127.0.0.1', port: 0, hmr: false, watch: null },
    plugins: [collector],
  });
  await server.listen();
  const address = server.httpServer.address();
  browser = spawn(
    browserPath,
    [
      '--headless=new', '--no-sandbox', '--no-first-run', '--enable-unsafe-swiftshader', '--force-device-scale-factor=1',
      `--user-data-dir=${profile}`, `http://127.0.0.1:${address.port}/shader-check/`,
    ],
    { stdio: 'ignore' },
  );
  browser.once('error', deliver.reject);
  browser.once('exit', () => deliver.reject(new Error('The browser closed before the page reported.')));
  timer = setTimeout(
    () => deliver.reject(new Error(`No results after ${TIMEOUT_MS / 1000} s. Open /shader-check/ in \`npm run dev\` to see why.`)),
    TIMEOUT_MS,
  );
  passed = report(await posted);
} catch (error) {
  console.error(error);
} finally {
  clearTimeout(timer);
  if (browser?.pid && browser.exitCode === null && browser.signalCode === null) {
    const closed = new Promise((resolve) => browser.once('exit', resolve));
    browser.kill('SIGKILL');
    await closed;
  }
  await server?.close();
  // The browser's helpers may still write for a moment.
  rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
}
process.exit(passed ? 0 : 1);
