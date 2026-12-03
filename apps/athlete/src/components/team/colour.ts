import { isReadableTeamColor } from '@team-impact/ui-tokens';

/**
 * Team colour maths for the Edit team picker (mock-up HfTeamEdit): hue, lightness and strength
 * (HSL saturation) to and from the `#RRGGBB` the API stores.
 */

export type Hsl = { h: number; s: number; l: number };

const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
const hex2 = (v: number) =>
  Math.round(clamp(v) * 255)
    .toString(16)
    .padStart(2, '0')
    .toUpperCase();

/** h in degrees, s and l 0..1, to "#RRGGBB". */
export function hslToHex({ h, s, l }: Hsl): string {
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
  return `#${hex2(f(0))}${hex2(f(8))}${hex2(f(4))}`;
}

/** "#RRGGBB" to HSL; null when it isn't a 6-digit hex colour. */
export function hexToHsl(hex: string): Hsl | null {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  const n = parseInt(m[1]!, 16);
  const r = ((n >> 16) & 255) / 255;
  const g = ((n >> 8) & 255) / 255;
  const b = (n & 255) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) return { h: 0, s: 0, l };
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: h * 60, s, l };
}

/** Stops around the hue circle, for the wheel and its fallback. */
const HUES = [0, 30, 60, 90, 150, 180, 210, 240, 270, 300, 330, 360];

/** The hue box: a conic sweep (web) or a diagonal sweep (native, which has no conic gradients). */
export const hueSweep = (conic: boolean) => {
  const at = (h: number) => (conic ? `${h}deg` : `${Math.round((h / 360) * 100)}%`);
  const stops = HUES.map((h) => `${hslToHex({ h, s: 0.9, l: 0.55 })} ${at(h)}`).join(', ');
  return conic ? `conic-gradient(${stops})` : `linear-gradient(135deg, ${stops})`;
};

/** Lightness track: black, the hue at full strength, white. */
export const lightnessTrack = ({ h, s }: Hsl) =>
  `linear-gradient(90deg, ${hslToHex({ h, s, l: 0 })} 0%, ${hslToHex({ h, s, l: 0.5 })} 50%, ${hslToHex({ h, s, l: 1 })} 100%)`;

/** Strength track: grey to the most saturated version at this lightness. */
export const strengthTrack = ({ h, l }: Hsl) =>
  `linear-gradient(90deg, ${hslToHex({ h, s: 0, l })} 0%, ${hslToHex({ h, s: 1, l })} 100%)`;

/* eslint-disable no-restricted-syntax -- Preset team colours: runtime data for the team, not UI tokens. */
const PRESETS = [
  '#1E3F7B',
  '#0B3FB0',
  '#32ADE6',
  '#0F6B5F',
  '#1F8A4C',
  '#B8860B',
  '#E0601A',
  '#C8102E',
  '#8C1D2C',
  '#7A1F5C',
  '#5B3FA0',
  '#3A3F47',
];
/* eslint-enable no-restricted-syntax */

/** The swatches offered: only colours text can be read on (the API refuses the rest). */
export const SWATCHES = PRESETS.filter(isReadableTeamColor);
