// Runs the real renderer and reads its pixels back, because the unit tests have no WebGL. See scripts/shader-check.mjs.
import {
  createBuffer,
  createFrameScheduler,
  createGlyphAtlas,
  createLayerStack,
  createRenderer,
  crt,
  defineEffect,
  dissolve,
  glow,
  wave,
  type EffectDef,
  type EffectParams,
  type EffectTarget,
} from 'atomic-tui';

interface Result {
  name: string;
  ok: boolean;
  detail: string;
}

const host = document.getElementById('host');
const output = document.getElementById('results');
if (!host || !output) throw new Error('The shader check page is missing its elements.');

// Frames run only when a check asks for one.
let pending: ((time: number) => void) | null = null;
const scheduler = createFrameScheduler({
  request(callback) {
    pending = callback;
    return 1;
  },
  cancel() {
    pending = null;
  },
});
const step = (time: number): void => {
  const run = pending;
  pending = null;
  run?.(time);
};

const stack = createLayerStack();
const renderer = createRenderer({ container: host, layers: stack, atlas: createGlyphAtlas(), scale: 2, scheduler });
const context = renderer.canvas.getContext('webgl2');
if (!context) throw new Error('The renderer has no WebGL2 context.');
const gl = context;

// See-through but for a box, and touching the grid's left edge, so that a leak into the strip shows.
const panel = createBuffer(14, 4);
panel.box(0, 0, 12, 3, { fg: '#ffffff', bg: '#102040', fill: ' ' });
panel.text(2, 1, 'Bright', { fg: '#ffff80' });
panel.put(0, 3, '█', { fg: '#ffffff' }); // bright up to the layer's own edges, for glow
const layer = stack.add(panel, { x: 0, y: 1 });

const { grid } = renderer;
const cellWidth = 9 * grid.scale;
const cellHeight = 16 * grid.scale;
const REGION = { x: 1, y: 1, cols: 8, rows: 3 };
const TARGETS: [string, EffectTarget][] = [['layer', { layer }], ['region', REGION], ['screen', 'screen']];
const BUILTINS: [EffectDef, EffectParams][] = [[crt, {}], [glow, {}], [wave, {}], [dissolve, { progress: 0.5 }]];

interface Picture {
  width: number;
  height: number;
  data: Uint8Array;
}
/** The canvas, bottom row first. Read in the same task as the draw; later it is empty. */
function pixels(): Picture {
  renderer.drawNow();
  const { drawingBufferWidth: width, drawingBufferHeight: height } = gl;
  const data = new Uint8Array(width * height * 4);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, data);
  return { width, height, data };
}
const at = ({ width, height, data }: Picture, x: number, y: number): number[] => {
  const start = ((height - 1 - y) * width + x) * 4;
  return [...data.subarray(start, start + 4)];
};
/** The largest difference of any channel. */
const difference = (a: Picture, b: Picture): number =>
  a.data.reduce((most, value, i) => Math.max(most, Math.abs(value - b.data[i])), 0);
/** Run `test` on every pixel and count those that fail. */
function countBad(picture: Picture, test: (pixel: number[], x: number, y: number) => boolean): number {
  let bad = 0;
  for (let y = 0; y < picture.height; y++) {
    for (let x = 0; x < picture.width; x++) if (!test(at(picture, x, y), x, y)) bad++;
  }
  return bad;
}
const inStrip = (x: number, y: number): boolean =>
  x < grid.left || y < grid.top || x >= grid.left + grid.cols * cellWidth || y >= grid.top + grid.rows * cellHeight;
const inCells = (x: number, y: number, box: { x: number; y: number; cols: number; rows: number }): boolean => {
  const col = (x - grid.left) / cellWidth - box.x;
  const row = (y - grid.top) / cellHeight - box.y;
  return col >= 0 && row >= 0 && col < box.cols && row < box.rows;
};
const LAYER_BOX = { x: layer.x, y: layer.y, cols: panel.cols, rows: panel.rows };

/** The picture with one effect on. */
function withEffect(def: EffectDef, target: EffectTarget, params?: EffectParams): Picture {
  const handle = renderer.addEffect(def, target, params);
  try {
    return pixels();
  } finally {
    handle.remove();
  }
}
const effect = (name: string, body: string, more: Partial<EffectDef> = {}): EffectDef =>
  defineEffect({ name, glsl: `vec4 effect(vec2 pos) { ${body} }`, ...more });
const passThrough = effect('pass-through', 'return picture(pos);');
const darken = effect('darken', 'return over(vec4(0.0, 0.0, 0.0, 0.5), picture(pos));');

const results: Result[] = [];
async function check(name: string, run: () => string | null | Promise<string | null>): Promise<void> {
  let problem: string | null;
  try {
    problem = await run();
    const error = gl.getError();
    if (problem === null && error !== gl.NO_ERROR && error !== gl.CONTEXT_LOST_WEBGL) problem = `GL error ${error}`;
  } catch (error) {
    problem = String(error);
  }
  results.push({ name, ok: problem === null, detail: problem ?? '' });
}
const isEvent = (type: string): Promise<unknown> =>
  new Promise((resolve) => renderer.canvas.addEventListener(type, resolve, { once: true }));

const plain = pixels();
const pictures: Record<string, string> = {};

await check('the scene: a 24x7 grid with a strip, and something on it', () => {
  const { cols, rows, left, top, scale } = grid;
  const shape = [cols, rows, left, top, scale].join();
  const lit = plain.data.some((value) => value > 200);
  return shape === '24,7,4,3,2' && lit ? null : `grid ${shape}, lit ${lit}; the device pixel ratio must be 1`;
});

for (const [name, target] of TARGETS) {
  await check(`pass-through on the ${name} changes nothing`, () => {
    const most = difference(withEffect(passThrough, target), plain);
    return most === 0 ? null : `off by ${most}`;
  });
}
await check('pass-through on a layer at opacity 0.5 changes nothing', () => {
  layer.set({ opacity: 0.5 });
  try {
    const most = difference(withEffect(passThrough, { layer }), pixels());
    return most <= 1 ? null : `off by ${most}`;
  } finally {
    layer.set({ opacity: 1 });
  }
});
await check('pass-through with a margin, twice, on a moved layer changes nothing', () => {
  layer.set({ x: -2, offsetX: 3.4, offsetY: -5 });
  const wide = { ...passThrough, margin: 3 };
  const first = renderer.addEffect(wide, { layer });
  try {
    const shown = withEffect(wide, { layer });
    first.remove();
    const most = difference(shown, pixels());
    return most === 0 ? null : `off by ${most}`;
  } finally {
    first.remove();
    layer.set({ x: 0, offsetX: 0, offsetY: 0 });
  }
});

for (const [def, params] of BUILTINS) {
  for (const [name, target] of TARGETS) {
    await check(`${def.name} on the ${name}`, () => {
      const shown = withEffect(def, target, params);
      const invalid = countBad(shown, ([r, g, b, a]) => Math.max(r, g, b) <= a);
      if (invalid > 0) return `${invalid} pixels are brighter than their alpha`;
      return difference(shown, plain) > 0 ? null : 'it changed nothing';
    });
  }
  const handle = renderer.addEffect(def, 'screen', params);
  renderer.drawNow();
  pictures[def.name] = renderer.canvas.toDataURL('image/png');
  handle.remove();
}

await check('dissolve is untouched at 0 and gone at 1', () => {
  const most = difference(withEffect(dissolve, { layer }, { progress: 0 }), plain);
  if (most > 0) return `at 0 it is off by ${most}`;
  const left = countBad(withEffect(dissolve, { layer }, { progress: 1 }), ([, , , a]) => a === 0);
  return left === 0 ? null : `${left} pixels are left at 1`;
});

await check('a dark screen effect covers empty cells and the strip', () => {
  const shown = withEffect(darken, 'screen');
  const empty = at(shown, grid.left + 20 * cellWidth, grid.top + 5 * cellHeight);
  const corners = [at(shown, 0, 0), at(shown, shown.width - 1, shown.height - 1)];
  const good = [empty, ...corners].every(([r, g, b, a]) => r + g + b === 0 && (a === 127 || a === 128));
  return good ? null : JSON.stringify([empty, ...corners]);
});
await check('a region effect stays inside its rectangle', () => {
  const shown = withEffect(darken, REGION);
  const wrong = countBad(shown, (pixel, x, y) => {
    const same = pixel.every((value, i) => value === at(plain, x, y)[i]);
    return same !== inCells(x, y, REGION);
  });
  return wrong === 0 ? null : `${wrong} pixels are wrong`;
});
await check('a region that sticks out leaves the strip alone', () => {
  const shown = withEffect(darken, { x: -2, y: -1, cols: 40, rows: 20 });
  const leaked = countBad(shown, ([, , , a], x, y) => (a === 0) === inStrip(x, y));
  return leaked === 0 ? null : `${leaked} pixels are wrong`;
});

await check('glow reaches outside its layer but not into the strip', () => {
  const shown = withEffect(glow, { layer });
  let outside = 0;
  const leaked = countBad(shown, ([, , , a], x, y) => {
    if (a > 0 && !inCells(x, y, LAYER_BOX)) outside++;
    return a === 0 || !inStrip(x, y);
  });
  if (leaked > 0) return `${leaked} pixels in the strip`;
  return outside > 0 ? null : 'nothing is lit outside the layer';
});

await check('cellAt reads the cell under the position', () => {
  const show = effect('cells', 'return vec4(cellAt(pos).r != 0u ? 1.0 : 0.0);');
  const wrong = countBad(withEffect(show, { layer }), ([, , , a], x, y) => {
    if (!inCells(x, y, LAYER_BOX)) return a === 0;
    const col = Math.floor((x - grid.left) / cellWidth) - layer.x;
    const row = Math.floor((y - grid.top) / cellHeight) - layer.y;
    return a === (panel.cells[(row * panel.cols + col) * 4] !== 0 ? 255 : 0);
  });
  if (wrong > 0) return `${wrong} pixels are wrong`;
  const elsewhere = countBad(withEffect(show, 'screen'), ([, , , a]) => a === 0);
  return elsewhere === 0 ? null : 'it is not 0 on the screen';
});

await check('settings of every kind arrive', () => {
  const show = effect('settings', 'return vec4(one, two.y, three.z, 1.0) * four.g;', {
    params: { one: 0, two: [0, 0], three: [0, 0, 0], four: '#000' },
  });
  const params = { one: 0.2, two: [0, 0.4], three: [0, 0, 0.6], four: '#00ff00' };
  const pixel = at(withEffect(show, 'screen', params), 9, 9);
  return pixel.join() === '51,102,153,255' ? null : pixel.join();
});

await check('broken GLSL throws with its name and line, and changes nothing', () => {
  const broken = defineEffect({ name: 'broken', glsl: 'vec4 effect(vec2 pos) {\n  return nonsense;\n}' });
  let message = '';
  try {
    renderer.addEffect(broken);
  } catch (error) {
    message = String(error);
  }
  if (!message.includes('"broken"') || !message.includes('0:2:')) return `the message was: ${message}`;
  const most = difference(pixels(), plain);
  return most === 0 ? null : `off by ${most}`;
});

await check('wave asks for frames until it is removed', () => {
  const handle = renderer.addEffect(wave, { layer });
  for (let frame = 0; frame < 5; frame++) {
    if (!pending) return `it stopped after ${frame} frames`;
    step(1000 + frame * 16);
  }
  handle.remove();
  step(2000);
  return pending ? 'it still asks after it was removed' : null;
});
await check('wave asks for no frames while disabled, hidden or switched off', () => {
  const handle = renderer.addEffect(wave, { layer });
  const settles = (name: string, off: () => void, on: () => void): string | null => {
    off();
    step(1000);
    const still = pending === null;
    on();
    step(1016);
    return still && pending !== null ? null : name;
  };
  const wrong = [
    settles('disabled', () => (handle.enabled = false), () => (handle.enabled = true)),
    settles('hidden', () => layer.set({ visible: false }), () => layer.set({ visible: true })),
    settles('off', () => (renderer.effectsEnabled = false), () => (renderer.effectsEnabled = true)),
  ].filter((name) => name !== null);
  handle.remove();
  return wrong.length === 0 ? null : wrong.join();
});

await check('effectsEnabled = false shows the plain picture', () => {
  const handles = TARGETS.map(([, target]) => renderer.addEffect(crt, target));
  renderer.effectsEnabled = false;
  const most = difference(pixels(), plain);
  renderer.effectsEnabled = true;
  const on = difference(pixels(), plain);
  for (const handle of handles) handle.remove();
  if (most > 0) return `off by ${most}`;
  return on > 0 ? null : 'the effects did not come back';
});

await check('effects survive a lost context', async () => {
  const extension = gl.getExtension('WEBGL_lose_context');
  if (!extension) return 'this browser cannot lose a context';
  const handles = [
    renderer.addEffect(glow, { layer }),
    renderer.addEffect(dissolve, REGION, { progress: 0.3 }),
    renderer.addEffect(crt),
  ];
  const before = pixels();
  const lost = isEvent('webglcontextlost');
  extension.loseContext();
  await lost;
  renderer.drawNow();
  // Never compiled before, so its first compile is at the draw after the restore.
  handles.push(renderer.addEffect(effect('late', 'return picture(pos).rgba;')));
  await new Promise((resolve) => setTimeout(resolve));
  const restored = isEvent('webglcontextrestored');
  extension.restoreContext();
  await restored;
  const most = difference(pixels(), before);
  for (const handle of handles) handle.remove();
  const after = difference(pixels(), plain);
  return most === 0 && after === 0 ? null : `off by ${most}, and by ${after} without effects`;
});

await check('destroy makes addEffect and handles do nothing', () => {
  const handle = renderer.addEffect(crt);
  renderer.destroy();
  handle.set({ glow: 1 });
  handle.enabled = false;
  handle.remove();
  const later = renderer.addEffect(crt, { layer });
  later.set({ glow: 1 });
  later.remove();
  return pending ? 'it still asks for frames' : null;
});

const failed = results.filter(({ ok }) => !ok).length;
output.textContent = [
  ...results.map(({ name, ok, detail }) => `${ok ? 'ok  ' : 'FAIL'}  ${name}${detail && `: ${detail}`}`),
  failed === 0 ? 'All passed.' : `${failed} failed.`,
].join('\n');
// Nobody listens when the page is opened by hand.
await fetch('/__shader-check', { method: 'POST', body: JSON.stringify({ results, pictures }) }).catch(() => {});
