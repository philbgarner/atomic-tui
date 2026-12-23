import { defineEffect, type EffectDef } from './effect';

/** A flat old monitor: scanlines, a slight glow and darker corners. All settings 0-1. */
export const crt: EffectDef = defineEffect({
  name: 'crt',
  params: { scanlines: 0.25, glow: 0.4, corners: 0.35 },
  // `sin`, not `cos`: at 2x a font pixel's two rows sit at 0.25 and 0.75, where `cos` is 0 for both.
  // At 1x a line needs two font pixels.
  glsl: `vec4 effect(vec2 pos) {
  float period = u_scale < 2.0 ? 2.0 : 1.0;
  float line = scanlines * (0.5 - 0.5 * sin(6.2831853 * pos.y / period));
  vec2 q = pos / u_size * 2.0 - 1.0;
  float corner = corners * smoothstep(0.4, 1.1, dot(q, q) * 0.5);
  float dark = 1.0 - (1.0 - line) * (1.0 - corner);
  vec4 lit = screen(picture(pos), halo(pos, 2.0) * glow);
  return over(vec4(0.0, 0.0, 0.0, dark), lit);
}`,
});

/** A soft light around bright text. `strength` is 0-1 or more, `radius` font pixels. */
export const glow: EffectDef = defineEffect({
  name: 'glow',
  params: { strength: 1, radius: 5 },
  margin: (params) => Number(params.radius) + 1,
  glsl: `vec4 effect(vec2 pos) {
  return screen(picture(pos), min(halo(pos, radius) * strength, 1.0));
}`,
});

/** Rows sway sideways in whole font pixels. `amplitude` and `waveLength` are font pixels, `speed` waves per second. */
export const wave: EffectDef = defineEffect({
  name: 'wave',
  params: { amplitude: 2, waveLength: 48, speed: 0.5 },
  margin: (params) => Math.abs(Number(params.amplitude)),
  animated: true,
  glsl: `vec4 effect(vec2 pos) {
  float phase = floor(pos.y) / waveLength - u_time * speed;
  return picture(pos + vec2(floor(amplitude * sin(6.2831853 * phase) + 0.5), 0.0));
}`,
});

/** Breaks up into font pixels: untouched at `progress` 0, gone at 1. `edge` (0-1) is how much of it burns. */
export const dissolve: EffectDef = defineEffect({
  name: 'dissolve',
  params: { progress: 0, edge: 0.15, edgeColor: '#ffb333' },
  glsl: `vec4 effect(vec2 pos) {
  float n = random(pos);
  if (n < progress) return vec4(0.0);
  vec4 c = picture(pos);
  float width = edge * 4.0 * progress * (1.0 - progress);
  return n < progress + width ? mix(c, premultiply(edgeColor) * c.a, edgeColor.a) : c;
}`,
});
