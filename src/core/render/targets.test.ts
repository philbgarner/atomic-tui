import { describe, expect, it } from 'vitest';
import { createTargetPool } from './targets';

const TEXTURE0 = 100;
const NAMES = [
  'MAX_TEXTURE_SIZE', 'TEXTURE_2D', 'RGBA8', 'NEAREST', 'CLAMP_TO_EDGE', 'TEXTURE_MIN_FILTER', 'TEXTURE_MAG_FILTER',
  'TEXTURE_WRAP_S', 'TEXTURE_WRAP_T', 'FRAMEBUFFER', 'COLOR_ATTACHMENT0', 'FRAMEBUFFER_COMPLETE',
];

function setup(status = 'FRAMEBUFFER_COMPLETE') {
  let count = 0;
  let unit = TEXTURE0;
  const stored: { unit: number; format: string; width: number; height: number }[] = [];
  const deleted: unknown[] = [];
  const drop = (thing: unknown) => {
    deleted.push(thing);
  };
  const fake = {
    ...Object.fromEntries(NAMES.map((name) => [name, name])),
    TEXTURE0,
    getParameter: () => 64,
    createTexture: () => ({ texture: ++count }),
    createFramebuffer: () => ({ framebuffer: ++count }),
    activeTexture: (next: number) => {
      unit = next;
    },
    bindTexture: () => {},
    texParameteri: () => {},
    texStorage2D: (_target: string, _levels: number, format: string, width: number, height: number) => {
      stored.push({ unit, format, width, height });
    },
    bindFramebuffer: () => {},
    framebufferTexture2D: () => {},
    checkFramebufferStatus: () => status,
    deleteTexture: drop,
    deleteFramebuffer: drop,
  };
  return { pool: createTargetPool(fake as unknown as WebGL2RenderingContext), stored, deleted, unit: () => unit };
}

describe('createTargetPool', () => {
  it('gives null and frees everything when the GPU has no room', () => {
    const { pool, deleted } = setup('FRAMEBUFFER_INCOMPLETE_ATTACHMENT');
    expect(pool.acquire(0, 0, 20, 10)).toBeNull();
    expect(deleted).toHaveLength(2);
  });

  it('makes a texture on unit 3 and goes back to unit 0', () => {
    const { pool, stored, unit } = setup();
    expect(pool.acquire(-4, 5, 20, 10)).toMatchObject({ x: -4, y: 5, width: 20, height: 10 });
    expect(stored).toEqual([{ unit: TEXTURE0 + 3, format: 'RGBA8', width: 20, height: 10 }]);
    expect(unit()).toBe(TEXTURE0);
  });

  it('reuses a released target of the same size at its new place', () => {
    const { pool, stored } = setup();
    const first = pool.acquire(0, 0, 20, 10)!;
    pool.release(first);
    const again = pool.acquire(7, 8, 20, 10);
    expect(again).toBe(first);
    expect(again).toMatchObject({ x: 7, y: 8 });
    expect(pool.acquire(0, 0, 10, 20)).not.toBe(first);
    expect(stored).toHaveLength(2);
  });

  it('gives different targets while they are held', () => {
    const { pool } = setup();
    expect(pool.acquire(0, 0, 20, 10)!.texture).not.toBe(pool.acquire(0, 0, 20, 10)!.texture);
  });

  it('deletes what a frame did not use', () => {
    const { pool, deleted } = setup();
    const kept = pool.acquire(0, 0, 20, 10)!;
    const dropped = pool.acquire(0, 0, 5, 5)!;
    pool.release(kept);
    pool.release(dropped);
    pool.endFrame();
    expect(deleted).toEqual([]);
    expect(pool.acquire(0, 0, 20, 10)).toBe(kept);
    pool.release(kept);
    pool.endFrame();
    expect(deleted).toEqual([dropped.framebuffer, dropped.texture]);
    pool.destroy();
    expect(deleted.slice(2)).toEqual([kept.framebuffer, kept.texture]);
  });

  it('gives null for sizes it cannot make', () => {
    const { pool, stored } = setup();
    for (const [width, height] of [[0, 5], [5, 0], [-3, 5], [65, 5], [5, 65]]) {
      expect(pool.acquire(0, 0, width, height)).toBeNull();
    }
    expect(pool.acquire(0, 0, 64, 64)).not.toBeNull();
    expect(stored).toHaveLength(1);
  });
});
