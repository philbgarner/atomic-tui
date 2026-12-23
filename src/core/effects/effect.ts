import { toColor, unpackColor } from '../buffer/color';
import { EFFECT_LIBRARY, EFFECT_MAIN, GLSL_CELLS, GLSL_HEADER } from '../render/shaders';

/** A number, a hex colour, or 2 to 4 numbers. In GLSL: `float`, `vec4` (straight alpha), or `vec2` to `vec4`. */
export type EffectValue = number | string | readonly number[];
export type EffectParams = Readonly<Record<string, EffectValue>>;

export interface EffectDef {
  /** Shown in error messages. */
  readonly name: string;
  /** Must define `vec4 effect(vec2 pos)`: `pos` in font pixels, the result premultiplied. */
  readonly glsl: string;
  /** The settings and their defaults. Each one becomes a uniform of that name. */
  readonly params?: EffectParams;
  /** Font pixels drawn outside a layer. Default 0, at most 64. */
  readonly margin?: number | ((params: EffectParams) => number);
  /** Draw every frame. Default false. */
  readonly animated?: boolean;
}

const MAX_MARGIN = 64;
const PARAM_NAME = /^[a-z][A-Za-z0-9]*$/;
const EFFECT_FUNCTION = /\bvec4\s+effect\s*\(/;
/** What the shader around an effect already defines. */
const RESERVED: ReadonlySet<string> = new Set([
  'effect', 'picture', 'cellAt', 'over', 'screen', 'random', 'halo', 'main', 'unpackColour', 'premultiply',
  'glyphColour', 'gridColour',
]);
const GLSL_TYPES = ['', 'float', 'vec2', 'vec3', 'vec4'];

/** The numbers a setting's uniform gets. */
export function uniformValue(value: EffectValue): readonly number[] {
  if (typeof value === 'string') {
    const { r, g, b, a } = unpackColor(toColor(value));
    return [r / 255, g / 255, b / 255, a];
  }
  const numbers = typeof value === 'number' ? [value] : Array.isArray(value) ? [...(value as readonly number[])] : [];
  const sized = typeof value === 'number' || (numbers.length >= 2 && numbers.length <= 4);
  if (!sized || !numbers.every((n) => Number.isFinite(n))) {
    throw new RangeError(`An effect setting must be a finite number, a hex colour or 2 to 4 finite numbers, not ${value}.`);
  }
  return numbers;
}

/** Check an effect and give it back. */
export function defineEffect(def: EffectDef): EffectDef {
  for (const [key, value] of Object.entries(def.params ?? {})) {
    if (!PARAM_NAME.test(key) || RESERVED.has(key)) {
      const why = RESERVED.has(key) ? 'is already used by the shader' : 'must be letters and digits, starting in lower case';
      throw new Error(`Effect "${def.name}": the setting name "${key}" ${why}.`);
    }
    uniformValue(value);
  }
  if (!EFFECT_FUNCTION.test(def.glsl)) {
    throw new Error(`Effect "${def.name}": its GLSL must define "vec4 effect(vec2 pos)".`);
  }
  return def;
}

/** `current` with `changes` applied, or `current` itself when nothing differs. */
export function mergeParams(def: EffectDef, current: EffectParams, changes: EffectParams): EffectParams {
  const defaults = new Map(Object.entries(def.params ?? {}));
  const merged = new Map(Object.entries(current));
  let changed = false;
  for (const [key, value] of Object.entries(changes) as [string, EffectValue | undefined][]) {
    if (value === undefined) continue;
    const fallback = defaults.get(key);
    if (fallback === undefined) throw new Error(`Effect "${def.name}" has no setting "${key}".`);
    const next = uniformValue(value);
    if (next.length !== uniformValue(fallback).length) {
      throw new Error(`Effect "${def.name}": the setting "${key}" must be the same kind of value as its default.`);
    }
    const old = uniformValue(merged.get(key) ?? fallback);
    if (next.every((n, i) => n === old[i])) continue;
    // A copy, so that changing the caller's array later doesn't look like no change.
    merged.set(key, typeof value === 'object' ? next : value);
    changed = true;
  }
  return changed ? Object.fromEntries(merged) : current;
}

/** Whole font pixels to draw around a layer. */
export function effectMargin(def: EffectDef, params: EffectParams): number {
  const margin = typeof def.margin === 'function' ? def.margin(params) : (def.margin ?? 0);
  return Number.isFinite(margin) && margin > 0 ? Math.min(MAX_MARGIN, Math.ceil(margin)) : 0;
}

/** The whole fragment shader of an effect. */
export function effectFragment(def: EffectDef): string {
  const uniforms = Object.entries(def.params ?? {}).map(
    ([key, value]) => `uniform ${GLSL_TYPES[uniformValue(value).length]} ${key};`,
  );
  // `#line` makes compile errors count from the author's own first line.
  return [GLSL_HEADER, GLSL_CELLS, EFFECT_LIBRARY, ...uniforms, '#line 1', def.glsl, EFFECT_MAIN].join('\n');
}
