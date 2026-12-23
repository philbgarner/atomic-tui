import { COLOUR_BIT, SLOTS_PER_ROW, SLOT_MASK } from '../glyphs/atlas';
import { CELL_HEIGHT, CELL_WIDTH } from '../glyphs/shapes';

const CELL = `ivec2(${CELL_WIDTH}, ${CELL_HEIGHT})`;
const CELL_SIZE = `vec2(${CELL_WIDTH}.0, ${CELL_HEIGHT}.0)`;

/** Starts every shader. `#version` must be its very first characters. */
export const GLSL_HEADER = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
precision highp usampler2D;
`;

/** Reads a grid of cells. Shared by every shader that shows text. */
export const GLSL_CELLS = `
uniform usampler2D u_cells;
uniform usampler2D u_lookup;
uniform sampler2D u_atlas;

vec4 unpackColour(uint c) {
  return vec4(float(c >> 24u), float((c >> 16u) & 255u), float((c >> 8u) & 255u), float(c & 255u)) / 255.0;
}

vec4 premultiply(vec4 c) {
  return vec4(c.rgb * c.a, c.a);
}

// One font pixel of a glyph, straight alpha, coloured by fg.
vec4 glyphColour(uint id, ivec2 fontPixel, vec4 fg) {
  if (id == 0u) return vec4(0.0);
  uint entry = texelFetch(u_lookup, ivec2(int(id & 255u), int(id >> 8u)), 0).r;
  int slot = int(entry & ${SLOT_MASK}u);
  ivec2 corner = ivec2(slot % ${SLOTS_PER_ROW}, slot / ${SLOTS_PER_ROW}) * ${CELL};
  vec4 t = texelFetch(u_atlas, corner + fontPixel, 0);
  // A full-colour glyph keeps its own colours but follows the foreground's alpha.
  return (entry & ${COLOUR_BIT}u) != 0u ? vec4(t.rgb, t.a * fg.a) : vec4(fg.rgb, t.a * fg.a);
}

// One font pixel of a grid, premultiplied: the glyph over its cell's background.
vec4 gridColour(ivec2 fontPixel) {
  ivec2 cell = fontPixel / ${CELL};
  uvec4 c = texelFetch(u_cells, cell, 0);
  vec4 g = premultiply(glyphColour(c.r & 0xFFFFu, fontPixel - cell * ${CELL}, unpackColour(c.g)));
  return g + premultiply(unpackColour(c.b)) * (1.0 - g.a);
}
`;

/** A rectangle as a 4-vertex TRIANGLE_STRIP with no attributes. */
export const GRID_VERTEX = `${GLSL_HEADER}
uniform vec4 u_rect;    // layer x, y, width, height in device pixels, y down
uniform vec2 u_target;  // target width, height

void main() {
  vec2 corner = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1));
  vec2 p = (u_rect.xy + corner * u_rect.zw) / u_target;
  gl_Position = vec4(p.x * 2.0 - 1.0, 1.0 - p.y * 2.0, 0.0, 1.0);
}
`;

export const GRID_FRAGMENT = `${GLSL_HEADER}${GLSL_CELLS}
uniform ivec2 u_origin;
uniform int u_targetHeight;
uniform int u_scale;
uniform float u_opacity;
out vec4 outColour;

void main() {
  ivec2 p = ivec2(int(gl_FragCoord.x), u_targetHeight - 1 - int(gl_FragCoord.y)) - u_origin;
  outColour = gridColour(p / u_scale) * u_opacity;
}
`;

/**
 * What an effect can use, after `GLSL_HEADER` and `GLSL_CELLS`. Pictures are premultiplied, and positions are font pixels
 * from the target's top left. A picture's top row is its texture's last.
 */
export const EFFECT_LIBRARY = `
uniform sampler2D u_picture;
uniform vec2 u_inset;   // device pixels from the picture's top left to pos (0, 0)
uniform float u_scale;  // device pixels per font pixel
uniform vec2 u_size;    // the target's size in font pixels, without margin or leftover strip
uniform float u_time;   // seconds since the effect's first draw
out vec4 outColour;

// The picture at a position; see-through outside it.
vec4 picture(vec2 pos) {
  ivec2 size = textureSize(u_picture, 0);
  ivec2 p = ivec2(floor(pos * u_scale + u_inset));
  if (p.x < 0 || p.y < 0 || p.x >= size.x || p.y >= size.y) return vec4(0.0);
  return texelFetch(u_picture, ivec2(p.x, size.y - 1 - p.y), 0);
}

// The cell under a position; all zero outside, and when the target is not a layer.
uvec4 cellAt(vec2 pos) {
  ivec2 cell = ivec2(floor(pos / ${CELL_SIZE}));
  ivec2 size = textureSize(u_cells, 0);
  if (cell.x < 0 || cell.y < 0 || cell.x >= size.x || cell.y >= size.y) return uvec4(0u);
  return texelFetch(u_cells, cell, 0);
}

vec4 over(vec4 top, vec4 bottom) {
  return top + bottom * (1.0 - top.a);
}

// Adds light without going over 1.
vec4 screen(vec4 a, vec4 b) {
  return a + b - a * b;
}

// 0 to 1, the same for a whole font pixel.
float random(vec2 p) {
  uvec2 q = uvec2(ivec2(floor(p))) * uvec2(1597334677u, 3812015801u);
  uint n = (q.x ^ q.y) * 1597334677u;
  n ^= n >> 15u;
  n *= 2246822519u;
  n ^= n >> 13u;
  return float(n >> 8u) / 16777216.0;
}

// The blurred light of the bright pixels within a radius in font pixels.
vec4 halo(vec2 pos, float radius) {
  vec4 sum = vec4(0.0);
  float total = 0.0;
  for (int i = 0; i < 32; i++) {
    float r = sqrt((float(i) + 0.5) / 32.0);
    float a = float(i) * 2.3999632;
    float w = 1.0 - r * r * 0.8;
    vec4 c = picture(pos + vec2(cos(a), sin(a)) * r * radius);
    sum += c * smoothstep(0.25, 0.7, max(c.r, max(c.g, c.b))) * w;
    total += w;
  }
  vec4 s = sum / total;
  return vec4(s.rgb, max(s.r, max(s.g, s.b)));
}
`;

/** Runs the author's `effect` for every pixel. */
export const EFFECT_MAIN = `
void main() {
  vec2 p = vec2(gl_FragCoord.x, float(textureSize(u_picture, 0).y) - gl_FragCoord.y);
  vec4 c = clamp(effect((p - u_inset) / u_scale), 0.0, 1.0);
  // Browsers disagree on what a colour brighter than its alpha looks like over the page.
  outColour = vec4(min(c.rgb, c.a), c.a);
}
`;

/** Puts a picture onto another target, pixel for pixel. */
export const COPY_FRAGMENT = `${GLSL_HEADER}
uniform sampler2D u_picture;
uniform ivec2 u_origin;      // target pixel where the picture's top left lands, y down; may be negative
uniform int u_targetHeight;
uniform float u_opacity;
out vec4 outColour;

void main() {
  ivec2 size = textureSize(u_picture, 0);
  ivec2 p = ivec2(int(gl_FragCoord.x), u_targetHeight - 1 - int(gl_FragCoord.y)) - u_origin;
  if (p.x < 0 || p.y < 0 || p.x >= size.x || p.y >= size.y) {
    outColour = vec4(0.0);
    return;
  }
  outColour = texelFetch(u_picture, ivec2(p.x, size.y - 1 - p.y), 0) * u_opacity;
}
`;
