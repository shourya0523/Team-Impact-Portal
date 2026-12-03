/**
 * Signing Day colour tokens. Hex only (6 digits, or 8 with alpha), so every value works on native,
 * React Native Web and CSS. Two layers:
 *   - `colors`: the brand palette, the same in every theme (logo colours, roles, card art).
 *   - `themes.dark` / `themes.light`: semantic colours. Dark is the designed default; light is
 *     derived from it (same roles, same shapes). Components read a theme, never raw hex.
 */

/** `hex` at `opacity` (0..1) as #RRGGBBAA. */
export function alpha(hex: string, opacity: number): string {
  const a = Math.round(Math.min(1, Math.max(0, opacity)) * 255)
    .toString(16)
    .padStart(2, '0')
    .toUpperCase();
  return `${hex.slice(0, 7)}${a}`;
}

const WHITE = '#FFFFFF';
const BLACK = '#000000';
const INK = '#111418';
/** Team IMPACT logo colours. Change them here only. */
const NAVY = '#1E3F7B';
const RED = '#EA2642';
/**
 * Red for filled actions, nudged darker than the logo red: white on #EA2642 is 4.33:1, which fails
 * AA for button labels. This is 4.59:1. Use `red` itself only for decoration and the logo.
 */
const ACTION = '#E3233F';
const ACTION_PRESSED = '#B01A2D';
const BLUE_FILL = '#3D6BCB';
const NIGHT = '#060A14';

/** Brand palette: identical in both themes. */
export const colors = {
  white: WHITE,
  black: BLACK,
  /** Dark text on light fills (team colours, light theme). */
  ink: INK,
  /** Logo navy. */
  brand: NAVY,
  /** Logo red, exact. Decorative only (fails AA with white text). */
  red: RED,
  /** Athlete app main actions (filled red buttons, FAB, switches). */
  action: ACTION,
  actionPressed: ACTION_PRESSED,
  /** Avatar backgrounds by role, so a coach reads differently from a parent at a glance. */
  role: {
    staff: ACTION,
    coach: INK,
    athlete: NAVY,
    parent: '#5B3FA0',
    teen: '#F2C14E',
    recruiter: '#0B3D30',
    alumni: '#0F6B5F',
  },
  /** Default team colour. Real values are supplied per team at runtime, see `team.ts`. */
  team: NAVY,
  /** The Impact Card keeps its own dark face in both themes. */
  card: {
    surface: '#0B0D12',
    surfaceRaised: '#1B2233',
    text: WHITE,
    textMuted: '#D5DCEA',
    label: '#B9C0CB',
    /** The Impact Card's generated art (ui-primitives athlete-card). */
    art: {
      navyDeep: '#0D2244',
      blue: '#0F407F',
      blueBright: '#3185F7',
      yellow: '#FFDA00',
      tint: '#F5F7FB',
      tintDeep: '#C4DAEB',
      inkMuted: '#404145',
    },
  },
} as const;

export type Colors = typeof colors;

/** One glass density: a vertical gradient, a hairline border and a top highlight. */
export interface Glass {
  top: string;
  bottom: string;
  border: string;
  highlight: string;
}

/** A filled accent: vertical gradient, border, label colour. */
export interface Fill {
  top: string;
  bottom: string;
  border: string;
  on: string;
  /** Glow under the control. */
  shadow: string;
}

export interface Theme {
  name: 'dark' | 'light';
  /** App ground (flat) and the portal's three-stop ground. */
  ground: string;
  groundStops: { top: string; mid: string; bottom: string };
  /** Pitch markings drawn on the portal ground. Decorative. */
  pitch: string;
  /** Wash over the team photo on signed-out pages, strongest to weakest. */
  wash: { strong: string; soft: string };
  text: { primary: string; secondary: string; muted: string };
  hairline: string;
  /** Light glass: chrome, controls, overlays. Dark glass: reading surfaces (tables, forms). */
  glass: { light: Glass; dark: Glass };
  /** Row and header tints inside reading surfaces. */
  tint: { header: string; pressed: string };
  /** Blue: everything you act on (portal primary, links, selection, focus, checked). */
  act: {
    text: string;
    fill: Fill;
    /** Selected rows, active nav, filter chips. */
    tint: string;
    tintSoft: string;
    tintBorder: string;
    ring: string;
  };
  /** Red: attention only (counts, critical status, one title word, destructive confirm, errors). */
  attention: { text: string; dot: string; fill: Fill; tint: string; tintBorder: string };
  /** Text fields. `border` identifies the control, so it meets 3:1. */
  field: { bg: string; border: string; placeholder: string };
  /** Status pill (one style; the dot carries the meaning). */
  pill: { bg: string; border: string; dot: string };
  litEdge: { from: string; to: string; rest: string };
  shadow: { bar: string; panel: string; card: string };
  scrim: string;
  /** Opacity of a disabled control. */
  disabledOpacity: number;
}

const dark: Theme = {
  name: 'dark',
  ground: BLACK,
  groundStops: { top: '#142B56', mid: '#0C1832', bottom: NIGHT },
  pitch: alpha(WHITE, 0.06),
  wash: { strong: alpha('#081024', 0.9), soft: alpha('#0E1E40', 0.84) },
  text: { primary: WHITE, secondary: '#D5DCEA', muted: '#C3CAD6' },
  hairline: alpha(WHITE, 0.12),
  glass: {
    light: {
      top: alpha(WHITE, 0.12),
      bottom: alpha(WHITE, 0.05),
      border: alpha(WHITE, 0.16),
      highlight: alpha(WHITE, 0.22),
    },
    dark: {
      top: alpha('#0A1124', 0.72),
      bottom: alpha('#060A16', 0.82),
      border: alpha(WHITE, 0.12),
      highlight: alpha(WHITE, 0.14),
    },
  },
  tint: { header: alpha(WHITE, 0.06), pressed: alpha(WHITE, 0.1) },
  act: {
    text: '#A6C6FF',
    fill: {
      top: BLUE_FILL,
      bottom: NAVY,
      border: alpha('#8DB4FF', 0.55),
      on: WHITE,
      shadow: alpha(NAVY, 0.55),
    },
    tint: alpha(BLUE_FILL, 0.28),
    tintSoft: alpha(BLUE_FILL, 0.1),
    tintBorder: alpha('#8DB4FF', 0.4),
    ring: '#A6C6FF',
  },
  attention: {
    text: '#FFA3AB',
    dot: '#FF8A98',
    fill: {
      top: ACTION,
      bottom: '#B81730',
      border: alpha('#FF8A93', 0.55),
      on: WHITE,
      shadow: alpha('#B81730', 0.45),
    },
    tint: alpha('#FF5062', 0.12),
    tintBorder: alpha('#FF8A93', 0.55),
  },
  field: { bg: alpha('#040812', 0.55), border: '#93A0BC', placeholder: '#A8B1BF' },
  pill: { bg: alpha(WHITE, 0.08), border: alpha(WHITE, 0.14), dot: WHITE },
  litEdge: { from: '#6FA0FF', to: RED, rest: alpha(WHITE, 0.1) },
  shadow: { bar: alpha(BLACK, 0.6), panel: alpha(BLACK, 0.34), card: alpha(BLACK, 0.45) },
  scrim: alpha(BLACK, 0.6),
  disabledOpacity: 0.5,
};

const LIGHT_TEXT = '#0E1F40';
const LIGHT_NAVY = '#1F4E9E';

const light: Theme = {
  name: 'light',
  ground: '#EEF2F9',
  groundStops: { top: '#F4F7FC', mid: '#E6ECF6', bottom: '#D9E1EF' },
  pitch: alpha(NAVY, 0.07),
  wash: { strong: alpha('#F4F7FC', 0.94), soft: alpha('#E6ECF6', 0.9) },
  text: { primary: LIGHT_TEXT, secondary: '#33456B', muted: '#4D5B7A' },
  hairline: alpha(NAVY, 0.16),
  glass: {
    light: {
      top: alpha(WHITE, 0.78),
      bottom: alpha(WHITE, 0.56),
      border: alpha(NAVY, 0.14),
      highlight: alpha(WHITE, 0.9),
    },
    dark: {
      top: alpha(WHITE, 0.94),
      bottom: alpha(WHITE, 0.86),
      border: alpha(NAVY, 0.14),
      highlight: WHITE,
    },
  },
  tint: { header: alpha(NAVY, 0.05), pressed: alpha(NAVY, 0.08) },
  act: {
    text: LIGHT_NAVY,
    fill: {
      top: BLUE_FILL,
      bottom: NAVY,
      border: alpha(NAVY, 0.55),
      on: WHITE,
      shadow: alpha(NAVY, 0.3),
    },
    tint: alpha(BLUE_FILL, 0.16),
    tintSoft: alpha(BLUE_FILL, 0.05),
    tintBorder: alpha(LIGHT_NAVY, 0.4),
    ring: LIGHT_NAVY,
  },
  attention: {
    text: ACTION_PRESSED,
    dot: ACTION,
    fill: {
      top: ACTION,
      bottom: '#B81730',
      border: alpha('#B81730', 0.55),
      on: WHITE,
      shadow: alpha('#B81730', 0.28),
    },
    tint: alpha(ACTION, 0.1),
    tintBorder: alpha(ACTION_PRESSED, 0.5),
  },
  field: { bg: alpha(WHITE, 0.92), border: '#6B7A99', placeholder: '#5A6785' },
  pill: { bg: alpha(NAVY, 0.06), border: alpha(NAVY, 0.16), dot: LIGHT_TEXT },
  litEdge: { from: BLUE_FILL, to: RED, rest: alpha(NAVY, 0.12) },
  shadow: { bar: alpha(NAVY, 0.18), panel: alpha(NAVY, 0.14), card: alpha(NAVY, 0.22) },
  scrim: alpha('#0E1F40', 0.45),
  disabledOpacity: 0.5,
};

export const themes = { dark, light } as const;
export type ThemeName = keyof typeof themes;
