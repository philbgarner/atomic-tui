/* global window, document, addEventListener -- `prepare` runs in the page */
// Render the README's pictures into docs/screenshots/ from the scenes in demo/Showcase.tsx.
// All of them, or those named: `npm run screenshots -- menus windows`. Needs Chrome or Chromium, and ffmpeg for the GIFs.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { findBrowser } from './find-browser.mjs';

const repo = fileURLToPath(new URL('..', import.meta.url));
const outDir = join(repo, 'docs/screenshots');
const [WIDTH, HEIGHT] = [720, 400];
/** One frame of a GIF, whose delays are in hundredths of a second. */
const FRAME_MS = 50;
const STARTUP_MS = 8_000;

/**
 * Runs in the page before its own scripts. The library takes its time only from these two, so the pictures don't depend
 * on how fast this computer draws. Also shows a mouse pointer, which a headless browser doesn't.
 */
function prepare() {
  let now = 0;
  let waiting = new Map();
  let id = 0;
  performance.now = () => now;
  window.requestAnimationFrame = (run) => {
    waiting.set(++id, run);
    return id;
  };
  window.cancelAnimationFrame = (handle) => waiting.delete(handle);
  const rest = () => new Promise((resolve) => setTimeout(resolve, 0));
  window.stepTime = async (ms) => {
    // React first renders what the last input changed.
    await rest();
    now += ms;
    const due = waiting;
    waiting = new Map();
    for (const run of due.values()) run(now);
    await rest();
  };
  addEventListener('DOMContentLoaded', () => {
    const pointer = document.createElement('div');
    pointer.innerHTML = '<svg width="16" height="22"><path d="M1 1v16l4-4 3 7 3-1-3-7h6z" fill="#fff" stroke="#000"/></svg>';
    pointer.style.cssText = 'position:fixed;left:-99px;top:0;pointer-events:none;z-index:9999';
    document.body.append(pointer);
    window.movePointer = (x, y) => Object.assign(pointer.style, { left: `${x}px`, top: `${y}px` });
  });
}

/** The browser's debugging connection to one page. */
async function connect(url) {
  const socket = new WebSocket(url);
  await new Promise((resolve, reject) => {
    socket.onopen = resolve;
    socket.onerror = () => reject(new Error('No connection to the browser.'));
  });
  const calls = new Map();
  let last = 0;
  socket.onmessage = ({ data }) => {
    const { id, result, error, method, params } = JSON.parse(data);
    if (method === 'Runtime.exceptionThrown') console.error(params.exceptionDetails.exception?.description ?? params.exceptionDetails.text);
    calls.get(id)?.(error, result);
    calls.delete(id);
  };
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      calls.set(++last, (error, result) => (error ? reject(new Error(`${method}: ${error.message}`)) : resolve(result)));
      socket.send(JSON.stringify({ id: last, method, params }));
    });
  return { send, close: () => socket.close() };
}

async function openScene(base, port, scene) {
  const target = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json();
  const { send, close } = await connect(target.webSocketDebuggerUrl);
  const evaluate = async (expression) => {
    const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (exceptionDetails) throw new Error(`${scene}: ${exceptionDetails.exception?.description ?? exceptionDetails.text}`);
    return result.value;
  };
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: WIDTH, height: HEIGHT, deviceScaleFactor: 1, mobile: false });
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `(${prepare})()` });
  await send('Page.navigate', { url: `${base}/?showcase=${scene}` });
  const until = Date.now() + STARTUP_MS;
  while (!(await evaluate(`!!document.querySelector('canvas') && !!window.stepTime`))) {
    if (Date.now() > until) throw new Error(`${scene}: the page showed nothing.`);
    await new Promise((resolve) => setTimeout(resolve, 50));
  }

  const shots = [];
  let recording = false;
  let [x, y] = [0, 0];
  let held = false;
  const picture = async () => Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).data, 'base64');
  const frame = async () => {
    await evaluate(`stepTime(${FRAME_MS})`);
    if (recording) shots.push(await picture());
  };
  const mouse = (type) =>
    send('Input.dispatchMouseEvent', { type, x, y, button: type === 'mouseMoved' && !held ? 'none' : 'left', buttons: held ? 1 : 0, clickCount: 1 });
  const self = {
    picture,
    shots,
    record: () => void (recording = true),
    async wait(ms) {
      for (let passed = 0; passed < ms; passed += FRAME_MS) await frame();
    },
    call: (action) => evaluate(`window.showcase.${action}()`),
    /** To a cell, in a straight line. */
    async point(col, row, ms = 500) {
      const [fromX, fromY] = [x, y];
      const count = Math.max(1, Math.round(ms / FRAME_MS));
      for (let i = 1; i <= count; i++) {
        const part = (1 - Math.cos((Math.PI * i) / count)) / 2;
        x = Math.round(fromX + (col * 9 + 4 - fromX) * part);
        y = Math.round(fromY + (row * 16 + 8 - fromY) * part);
        await evaluate(`movePointer(${x}, ${y})`);
        await mouse('mouseMoved');
        await frame();
      }
    },
    async press() {
      held = true;
      await mouse('mousePressed');
      await frame();
    },
    async release() {
      held = false;
      await mouse('mouseReleased');
      await frame();
    },
    async click() {
      await self.press();
      await self.release();
    },
    async key(key, code) {
      for (const type of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, key, code: key, windowsVirtualKeyCode: code });
      await frame();
    },
    close,
  };
  await self.wait(500);
  return self;
}

/** What happens in each picture. Places are in cells. A GIF starts at `record`; without one the end is a PNG. */
const PICTURES = {
  async menus(page) {
    await page.point(4, 1, 100);
    await page.click();
    await page.point(8, 4, 200);
    await page.click();
    await page.point(30, 5, 200);
    await page.wait(300);
  },
  async forms(page) {
    await page.point(60, 6, 100);
    await page.click();
    await page.wait(300);
  },
  async themes(page) {
    await page.wait(300);
  },
  async windows(page) {
    await page.point(30, 20, 50);
    page.record();
    await page.wait(300);
    await page.call('open');
    await page.wait(700);
    await page.point(16, 3, 600);
    await page.press();
    await page.point(32, 7, 900);
    await page.release();
    await page.wait(200);
    await page.point(55, 17, 600);
    await page.press();
    await page.point(75, 20, 900);
    await page.wait(300);
    await page.point(44, 15, 1100);
    await page.wait(300);
    await page.point(63, 21, 900);
    await page.release();
    await page.wait(400);
    await page.point(61, 7, 600);
    await page.click();
    await page.wait(600);
  },
  async inventory(page) {
    await page.point(48, 12, 50);
    page.record();
    await page.wait(400);
    await page.call('hit');
    await page.wait(900);
    await page.call('hitHard');
    await page.wait(1100);
    await page.point(60, 2, 600);
    await page.press();
    await page.point(62, 22, 900);
    await page.release();
    await page.wait(400);
    await page.click();
    await page.call('heal');
    await page.wait(1000);
    await page.point(70, 2, 700);
    await page.press();
    await page.point(75, 6, 500);
    await page.release();
    await page.wait(900);
  },
  async animation(page) {
    page.record();
    await page.wait(200);
    for (const [action, ms] of [
      ['fadeIn', 1100], ['open', 400], ['type', 2700], ['step', 1000], ['glide', 1000], ['dim', 700], ['undim', 800], ['shoot', 1100], ['close', 700],
      ['open', 600], ['fadeOut', 1100],
    ]) {
      await page.call(action);
      await page.wait(ms);
    }
  },
  async effects(page) {
    page.record();
    for (const [action, ms] of [['none', 700], ['glow', 1200], ['wave', 2000], ['crt', 1400], ['dissolve', 2900]]) {
      await page.call(action);
      await page.wait(ms);
    }
  },
};

/** Pictures of a scene with another name. */
const SCENES = { inventory: 'hud' };

function writeGif(name, shots, workDir) {
  const frames = join(workDir, name);
  mkdirSync(frames);
  shots.forEach((shot, i) => writeFileSync(join(frames, `${String(i).padStart(4, '0')}.png`), shot));
  const file = join(outDir, `${name}.gif`);
  const filter = 'split[a][b];[a]palettegen=max_colors=128:stats_mode=full[p];[b][p]paletteuse=dither=none:diff_mode=rectangle';
  const { status, stderr, error } = spawnSync(
    'ffmpeg',
    ['-y', '-loglevel', 'error', '-framerate', String(1000 / FRAME_MS), '-i', join(frames, '%04d.png'), '-vf', filter, '-loop', '0', file],
    { encoding: 'utf8' },
  );
  if (status !== 0) throw new Error(`ffmpeg: ${error?.message ?? stderr}`);
  return file;
}

async function render(name, base, port, workDir) {
  const page = await openScene(base, port, SCENES[name] ?? name);
  await PICTURES[name](page);
  let file = join(outDir, `${name}.png`);
  if (page.shots.length > 0) file = writeGif(name, page.shots, workDir);
  else writeFileSync(file, await page.picture());
  page.close();
  console.log(`${file.slice(repo.length)}  ${Math.round(statSync(file).size / 1024)} kB${page.shots.length > 0 ? `, ${page.shots.length} frames` : ''}`);
}

const names = process.argv.length > 2 ? process.argv.slice(2) : Object.keys(PICTURES);
const unknown = names.filter((name) => !Object.hasOwn(PICTURES, name));
const browserPath = findBrowser();
if (unknown.length > 0 || !browserPath) {
  console.error(browserPath ? `No such picture: ${unknown.join(', ')}. There are: ${Object.keys(PICTURES).join(', ')}` : 'No Chromium found. Set CHROME_PATH to a Chrome or Chromium program.');
  process.exit(2);
}

mkdirSync(outDir, { recursive: true });
const workDir = mkdtempSync(join(tmpdir(), 'atomic-tui-screenshots-'));
let server;
let browser;
let failed = false;
try {
  server = await createServer({
    configFile: join(repo, 'vite.config.ts'),
    root: join(repo, 'demo'),
    cacheDir: join(repo, '.cache/screenshots-vite'),
    logLevel: 'warn',
    server: { host: '127.0.0.1', port: 0, hmr: false, watch: null },
  });
  await server.listen();
  const base = `http://127.0.0.1:${server.httpServer.address().port}`;
  const profile = join(workDir, 'profile');
  browser = spawn(
    browserPath,
    [
      '--headless=new', '--no-sandbox', '--no-first-run', '--enable-unsafe-swiftshader', '--remote-debugging-port=0',
      `--user-data-dir=${profile}`, 'about:blank',
    ],
    { stdio: 'ignore' },
  );
  const portFile = join(profile, 'DevToolsActivePort');
  const until = Date.now() + STARTUP_MS;
  while (!existsSync(portFile) || !readFileSync(portFile, 'utf8').includes('\n')) {
    if (Date.now() > until || browser.exitCode !== null) throw new Error('The browser did not start.');
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  const port = readFileSync(portFile, 'utf8').split('\n')[0];
  // One at a time: only the page in front draws reliably.
  for (const name of names) await render(name, base, port, workDir);
} catch (error) {
  console.error(error);
  failed = true;
} finally {
  if (browser?.pid && browser.exitCode === null && browser.signalCode === null) {
    const closed = new Promise((resolve) => browser.once('exit', resolve));
    browser.kill('SIGKILL');
    await closed;
  }
  await server?.close();
  rmSync(workDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
}
process.exit(failed ? 1 : 0);
