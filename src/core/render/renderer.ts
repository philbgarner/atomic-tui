import type { TextBuffer } from '../buffer/buffer';
import type { Layer, LayerStack } from '../buffer/layers';
import { createAttachments, type Attachment, type CellRect, type EffectHandle, type EffectTarget } from '../effects/attachments';
import { defineEffect, effectMargin, type EffectDef, type EffectParams } from '../effects/effect';
import { frames, type FrameScheduler } from '../frame';
import type { GlyphAtlas } from '../glyphs/atlas';
import { CELL_HEIGHT, CELL_WIDTH } from '../glyphs/shapes';
import { createEffectPasses, type EffectPasses } from './effectPasses';
import {
  DEFAULT_SCALE,
  cellToClient,
  clientToCell,
  computeGrid,
  deviceScale,
  gridRect,
  layerRect,
  overlaps,
  padRect,
  sameGrid,
  snappedSize,
  type GridMetrics,
  type PixelRect,
} from './geometry';
import { createProgram } from './gl';
import { GRID_FRAGMENT, GRID_VERTEX } from './shaders';
import { createTargetPool, type DrawTarget, type TargetPool } from './targets';
import { createGridTextures, type GridTextures } from './textures';

export interface RendererOptions {
  /** Gets the canvas. It needs a size of its own. */
  container: HTMLElement;
  layers: LayerStack;
  atlas: GlyphAtlas;
  /** Font size as a multiple of the font's own, in CSS pixels. Default 2. */
  scale?: number;
  /** Default: the shared `frames`. */
  scheduler?: FrameScheduler;
}

export interface Renderer {
  readonly canvas: HTMLCanvasElement;
  readonly grid: GridMetrics;
  setScale(scale: number): void;
  /** Called before the new grid is drawn; resize full-screen buffers here. Returns an unsubscribe function. */
  onGridChange(fn: (grid: GridMetrics) => void): () => void;
  /** Draw in the next frame. Changes to the layers and the atlas do this by themselves. */
  requestDraw(): void;
  drawNow(): void;
  /** The screen cell under a point in client pixels, or null outside the grid. */
  clientToCell(clientX: number, clientY: number): { x: number; y: number } | null;
  /** A screen cell's rectangle in client pixels. */
  cellToClient(x: number, y: number): PixelRect;
  /**
   * Run a shader over the finished picture. Default target: the whole screen. Throws for a GLSL error and for a layer that
   * is not in the stack.
   */
  addEffect(effect: EffectDef, target?: EffectTarget, params?: EffectParams): EffectHandle;
  /** False draws as if there were no effects. Default true. */
  effectsEnabled: boolean;
  destroy(): void;
}

const CANVAS_STYLE = 'position:absolute; inset:0; width:100%; height:100%; display:block; pointer-events:none';
const UNIFORMS = [
  'u_rect', 'u_target', 'u_cells', 'u_lookup', 'u_atlas', 'u_origin', 'u_targetHeight', 'u_scale', 'u_opacity',
] as const;

interface GlResources {
  program: WebGLProgram;
  uniforms: Record<(typeof UNIFORMS)[number], WebGLUniformLocation | null>;
  textures: GridTextures;
  pool: TargetPool;
  passes: EffectPasses;
}

/** Null when the context is lost; it is built again on restore. */
function buildGl(gl: WebGL2RenderingContext): GlResources | null {
  const program = createProgram(gl, GRID_VERTEX, GRID_FRAGMENT);
  if (!program) return null;
  const locations = UNIFORMS.map((name) => [name, gl.getUniformLocation(program, name)] as const);
  const pool = createTargetPool(gl);
  return {
    program,
    uniforms: Object.fromEntries(locations) as GlResources['uniforms'],
    textures: createGridTextures(gl),
    pool,
    passes: createEffectPasses(gl, pool),
  };
}

const layerBox = (layer: Layer, grid: GridMetrics): PixelRect =>
  layerRect(
    {
      x: layer.x,
      y: layer.y,
      offsetX: layer.offsetX,
      offsetY: layer.offsetY,
      cols: layer.buffer.cols,
      rows: layer.buffer.rows,
    },
    grid,
  );

/** Containers made `relative` here, with how many renderers use each and the inline position to put back. */
const positioned = new WeakMap<HTMLElement, { users: number; old: string }>();

/** Make `container` the canvas's reference box. Returns a function that undoes it with the last renderer. */
function holdPosition(container: HTMLElement): () => void {
  let held = positioned.get(container);
  if (!held) {
    if (getComputedStyle(container).position !== 'static') return () => {};
    held = { users: 0, old: container.style.position };
    positioned.set(container, held);
    container.style.position = 'relative';
  }
  const entry = held;
  entry.users += 1;
  return () => {
    entry.users -= 1;
    if (entry.users > 0) return;
    positioned.delete(container);
    container.style.position = entry.old;
  };
}

/** Draw a stack of layers on a see-through canvas that fills `container`. */
export function createRenderer(options: RendererOptions): Renderer {
  const { container, layers, atlas, scheduler = frames } = options;
  let scale = options.scale ?? DEFAULT_SCALE;
  deviceScale(scale, 1); // throws for a bad scale, before anything is made
  if (!container) throw new Error('createRenderer needs a container element.');

  const canvas = document.createElement('canvas');
  canvas.className = 'atomic-tui-canvas';
  canvas.style.cssText = CANVAS_STYLE;
  const releasePosition = holdPosition(container);
  container.append(canvas);
  const leaveContainer = (): void => {
    canvas.remove();
    releasePosition();
  };

  const context = canvas.getContext('webgl2', {
    alpha: true,
    premultipliedAlpha: true,
    antialias: false,
    depth: false,
    stencil: false,
  });
  if (!context) {
    leaveContainer();
    throw new Error("atomic-tui needs WebGL2, which this browser doesn't provide");
  }
  const gl = context;

  /** The canvas in device pixels, for browsers that don't report it themselves. */
  const measure = (): { width: number; height: number } => {
    const rect = canvas.getBoundingClientRect();
    return {
      width: snappedSize(rect.left, rect.width, window.devicePixelRatio),
      height: snappedSize(rect.top, rect.height, window.devicePixelRatio),
    };
  };

  let { width: deviceWidth, height: deviceHeight } = measure();
  canvas.width = deviceWidth;
  canvas.height = deviceHeight;
  let grid = computeGrid(deviceWidth, deviceHeight, deviceScale(scale, window.devicePixelRatio));
  let resources: GlResources | null;
  try {
    resources = buildGl(gl);
  } catch (error) {
    leaveContainer();
    throw error;
  }
  let destroyed = false;
  const gridListeners = new Set<(grid: GridMetrics) => void>();

  // Outside `resources`, so that effects survive a lost context.
  const attachments = createAttachments(() => requestDraw());
  let effectsEnabled = true;
  /** Layers whose effects didn't fit on the GPU, each reported once. */
  const tooBig = new WeakSet<Layer>();

  /** Draw one layer. The caller sets blend and scissor. */
  const drawGrid = (target: DrawTarget, layer: Layer, opacity: number, resources: GlResources): void => {
    const { program, uniforms, textures } = resources;
    const cells = textures.syncCells(layer.buffer);
    if (!cells) return;
    const box = layerBox(layer, grid);
    const rect = { ...box, x: box.x - target.x, y: box.y - target.y };
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
    gl.viewport(0, 0, target.width, target.height);
    gl.useProgram(program);
    [cells, textures.lookup, textures.sheet].forEach((texture, unit) => {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, texture);
    });
    gl.uniform1i(uniforms.u_cells, 0);
    gl.uniform1i(uniforms.u_lookup, 1);
    gl.uniform1i(uniforms.u_atlas, 2);
    gl.uniform4f(uniforms.u_rect, rect.x, rect.y, rect.width, rect.height);
    gl.uniform2f(uniforms.u_target, target.width, target.height);
    gl.uniform2i(uniforms.u_origin, rect.x, rect.y);
    gl.uniform1i(uniforms.u_targetHeight, target.height);
    gl.uniform1i(uniforms.u_scale, grid.scale);
    gl.uniform1f(uniforms.u_opacity, opacity);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  };

  const clear = (target: DrawTarget): void => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
    gl.disable(gl.SCISSOR_TEST);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
  };
  const blendOver = (): void => {
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  };

  const draw = (): void => {
    // Not the scheduler's time: a host's own frame source may count from anywhere, and `drawNow` has no frame.
    const time = performance.now();
    if (destroyed || !resources || deviceWidth === 0 || deviceHeight === 0 || gl.isContextLost()) return;
    const { textures, pool, passes } = resources;
    const { scale } = grid;
    textures.syncAtlas(atlas);
    attachments.dropMissing(layers.layers);
    const regions = effectsEnabled ? attachments.regions() : [];
    const screen = effectsEnabled ? attachments.screen() : [];
    let animating = false;
    const noteAnimated = (chain: readonly Attachment[]): void => {
      animating ||= chain.some(({ def }) => def.animated);
    };

    const canvasTarget: DrawTarget = { framebuffer: null, x: 0, y: 0, width: deviceWidth, height: deviceHeight };
    // Regions and the screen work on the finished picture, which the canvas can't give back.
    const scene = regions.length + screen.length > 0 ? pool.acquire(0, 0, deviceWidth, deviceHeight) : null;
    const main = scene ?? canvasTarget;
    clear(canvasTarget);
    if (scene) clear(scene);

    // Nothing but a screen effect may draw in the leftover strip around the grid.
    const visible = gridRect(grid);
    const live = new Set<TextBuffer>();
    for (const layer of layers.layers) {
      live.add(layer.buffer);
      if (!layer.visible || layer.opacity <= 0) continue;
      const chain = effectsEnabled ? attachments.forLayer(layer) : [];
      const margin = chain.reduce((sum, { def, handle }) => sum + effectMargin(def, handle.params), 0);
      const pad = margin * scale;
      const rect = padRect(layerBox(layer, grid), pad);
      if (!overlaps(rect, visible)) continue;
      const cells = textures.syncCells(layer.buffer);
      if (!cells) continue;

      const own = chain.length > 0 ? pool.acquire(rect.x, rect.y, rect.width, rect.height) : null;
      if (own) {
        clear(own);
        blendOver();
        drawGrid(own, layer, 1, resources);
        const result = passes.run(own, chain, {
          insetX: pad,
          insetY: pad,
          scale,
          fontWidth: layer.buffer.cols * CELL_WIDTH,
          fontHeight: layer.buffer.rows * CELL_HEIGHT,
          cells,
          lookup: textures.lookup,
          sheet: textures.sheet,
          time,
        });
        passes.copy(result, main, layer.opacity, true, visible);
        pool.release(result);
        noteAnimated(chain);
        continue;
      }
      if (chain.length > 0 && !tooBig.has(layer)) {
        tooBig.add(layer);
        console.error(`atomic-tui: a ${rect.width}x${rect.height} pixel layer is too big for effects; drawn without.`);
      }
      // For every layer, because the effects of the one before change all of this.
      gl.enable(gl.SCISSOR_TEST);
      gl.scissor(visible.x, main.height - visible.y - visible.height, visible.width, visible.height);
      blendOver();
      drawGrid(main, layer, layer.opacity, resources);
    }

    if (scene) {
      const shared = { scale, cells: null, lookup: textures.lookup, sheet: textures.sheet, time };
      for (const region of regions) {
        const { x, y, cols, rows } = region.target as CellRect;
        const rect = layerRect({ x, y, cols, rows, offsetX: 0, offsetY: 0 }, grid);
        const own = overlaps(rect, visible) ? pool.acquire(rect.x, rect.y, rect.width, rect.height) : null;
        if (!own) continue;
        passes.copy(scene, own, 1, false, null);
        const size = { fontWidth: cols * CELL_WIDTH, fontHeight: rows * CELL_HEIGHT };
        const result = passes.run(own, [region], { ...shared, ...size, insetX: 0, insetY: 0 });
        passes.copy(result, scene, 1, false, visible);
        pool.release(result);
        noteAnimated([region]);
      }
      const size = { fontWidth: grid.cols * CELL_WIDTH, fontHeight: grid.rows * CELL_HEIGHT };
      const result = passes.run(scene, screen, { ...shared, ...size, insetX: grid.left, insetY: grid.top });
      passes.copy(result, canvasTarget, 1, false, null);
      pool.release(result);
      noteAnimated(screen);
    }

    pool.endFrame();
    textures.prune(live);
    if (animating) requestDraw();
  };

  const requestDraw = (): void => {
    if (!destroyed) scheduler.request(draw, 'draw');
  };
  const drawNow = (): void => {
    scheduler.cancel(draw);
    draw();
  };

  const applySize = (width: number, height: number): void => {
    // A hidden container: keep the last grid, so that buffers aren't shrunk.
    if (destroyed || width === 0 || height === 0) return;
    const resized = width !== deviceWidth || height !== deviceHeight;
    deviceWidth = width;
    deviceHeight = height;
    // Setting either one clears the canvas, even to the same value.
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    const next = computeGrid(width, height, deviceScale(scale, window.devicePixelRatio));
    const regridded = !sameGrid(grid, next);
    if (!resized && !regridded) return;
    try {
      if (regridded) {
        grid = next;
        for (const listener of [...gridListeners]) listener(grid);
      }
    } finally {
      // Not in the next frame: this runs after the frame's tasks, so the cleared canvas would show for one frame.
      drawNow();
    }
  };

  const observer = new ResizeObserver((entries) => {
    const box = entries.at(-1)?.devicePixelContentBoxSize?.[0];
    const size = box ? { width: box.inlineSize, height: box.blockSize } : measure();
    applySize(size.width, size.height);
  });
  const observe = (): void => {
    try {
      observer.observe(canvas, { box: 'device-pixel-content-box' });
    } catch {
      observer.observe(canvas);
    }
  };

  // Zooming can change the ratio without changing the canvas's size in device pixels.
  let ratioQuery: MediaQueryList | null = null;
  const onRatioChange = (): void => {
    watchRatio();
    observer.unobserve(canvas);
    observe(); // always reports once
  };
  function watchRatio(): void {
    ratioQuery?.removeEventListener('change', onRatioChange);
    ratioQuery = window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
    ratioQuery.addEventListener('change', onRatioChange);
  }

  const onContextLost = (event: Event): void => {
    event.preventDefault(); // allows a restore
    scheduler.cancel(draw);
  };
  const onContextRestored = (): void => {
    // The buffers and the atlas live in ordinary memory, so new textures bring everything back.
    resources = buildGl(gl);
    requestDraw();
  };

  canvas.addEventListener('webglcontextlost', onContextLost);
  canvas.addEventListener('webglcontextrestored', onContextRestored);
  observe();
  watchRatio();
  const unsubscribeLayers = layers.subscribe(requestDraw);
  const unsubscribeAtlas = atlas.subscribe(requestDraw);
  requestDraw();

  return {
    canvas,
    get grid() {
      return grid;
    },
    setScale(next) {
      if (destroyed) return;
      deviceScale(next, 1);
      scale = next;
      applySize(deviceWidth, deviceHeight);
    },
    onGridChange(fn) {
      const entry = (changed: GridMetrics): void => fn(changed);
      gridListeners.add(entry);
      return () => {
        gridListeners.delete(entry);
      };
    },
    requestDraw,
    drawNow,
    clientToCell: (clientX, clientY) =>
      clientToCell(clientX, clientY, canvas.getBoundingClientRect(), deviceWidth, deviceHeight, grid),
    cellToClient: (x, y) => cellToClient(x, y, canvas.getBoundingClientRect(), deviceWidth, deviceHeight, grid),
    addEffect(effect, target = 'screen', params) {
      defineEffect(effect);
      if (destroyed) return createAttachments(() => {}).add(effect, target, params);
      if (typeof target === 'object' && target !== null && 'layer' in target && !layers.layers.includes(target.layer)) {
        throw new Error(`Effect "${effect.name}": its layer is not in the renderer's stack.`);
      }
      if (!gl.isContextLost()) resources?.passes.compile(effect);
      return attachments.add(effect, target, params);
    },
    get effectsEnabled() {
      return effectsEnabled;
    },
    set effectsEnabled(next) {
      if (next === effectsEnabled) return;
      effectsEnabled = next;
      requestDraw();
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      scheduler.cancel(draw);
      unsubscribeLayers();
      unsubscribeAtlas();
      gridListeners.clear();
      observer.disconnect();
      ratioQuery?.removeEventListener('change', onRatioChange);
      canvas.removeEventListener('webglcontextlost', onContextLost);
      canvas.removeEventListener('webglcontextrestored', onContextRestored);
      attachments.clear();
      resources?.passes.destroy();
      resources?.pool.destroy();
      resources?.textures.destroy();
      if (resources) gl.deleteProgram(resources.program);
      resources = null;
      // Browsers allow only a few contexts, and collecting a dropped canvas can take a while.
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      leaveContainer();
    },
  };
}
