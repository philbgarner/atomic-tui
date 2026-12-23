/** `h` from 0 to 360, `s` and `v` from 0 to 1. */
export interface Hsv {
  readonly h: number;
  readonly s: number;
  readonly v: number;
}

const HEX = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i;

/** `'#rrggbb'` in lower case, or null. Takes the short form too, and no `#`. */
export function parseHex(text: string): string | null {
  const digits = HEX.exec(text.trim())?.[1].toLowerCase();
  if (digits === undefined) return null;
  return `#${digits.length === 3 ? digits.replace(/./g, '$&$&') : digits}`;
}

export function hsvToHex({ h, s, v }: Hsv): string {
  const channel = (n: number): string => {
    const k = (n + h / 60) % 6;
    const part = v - v * s * Math.max(0, Math.min(k, 4 - k, 1));
    return Math.round(part * 255).toString(16).padStart(2, '0');
  };
  return `#${channel(5)}${channel(3)}${channel(1)}`;
}

/** Red, green and blue from 0 to 255, of a colour as `parseHex` gives it. */
const channelsOf = (hex: string): number[] => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));

export function hexToHsv(hex: string): Hsv {
  const [r, g, b] = channelsOf(hex).map((channel) => channel / 255);
  const v = Math.max(r, g, b);
  const spread = v - Math.min(r, g, b);
  if (spread === 0) return { h: 0, s: 0, v };
  const sixth = v === r ? (g - b) / spread : v === g ? (b - r) / spread + 2 : (r - g) / spread + 4;
  return { h: (sixth * 60 + 360) % 360, s: spread / v, v };
}

/** Black or white, whichever can be seen on a colour. */
export function contrastOn(hex: string): string {
  const [r, g, b] = channelsOf(hex);
  return 0.299 * r + 0.587 * g + 0.114 * b > 128 ? '#000000' : '#ffffff';
}
