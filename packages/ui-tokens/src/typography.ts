/**
 * Signing Day type scale. Big Shoulders Display 900 uppercase for titles and tall button labels,
 * Jersey 25 for jersey numerals only, Plus Jakarta Sans for everything else. Nothing below 13.
 * `letterSpacing` is in em; adapters convert to px for React Native. Line heights are px.
 */
export const fontFamily = {
  display: 'Big Shoulders Display',
  numeral: 'Jersey 25',
  ui: 'Plus Jakarta Sans',
} as const;

export const fontWeight = {
  regular: 500,
  medium: 600,
  semibold: 700,
  display: 900,
} as const;

export interface TypeStyle {
  fontFamily: string;
  fontSize: number;
  lineHeight: number;
  fontWeight: number;
  letterSpacing: number;
  uppercase: boolean;
}

const display = (fontSize: number, letterSpacing = 0.015): TypeStyle => ({
  fontFamily: fontFamily.display,
  fontSize,
  lineHeight: Math.round(fontSize * 0.96) + 2,
  fontWeight: fontWeight.display,
  letterSpacing,
  uppercase: true,
});

const ui = (
  fontSize: number,
  lineHeight: number,
  weight: number = fontWeight.regular,
): TypeStyle => ({
  fontFamily: fontFamily.ui,
  fontSize,
  lineHeight,
  fontWeight: weight,
  letterSpacing: 0,
  uppercase: false,
});

const numeral = (fontSize: number): TypeStyle => ({
  fontFamily: fontFamily.numeral,
  fontSize,
  lineHeight: fontSize,
  fontWeight: 400,
  letterSpacing: 0,
  uppercase: true,
});

export const typography = {
  display: {
    /** Signed-out hero (portal) and milestone screens (app). */
    xxl: display(64, 0.01),
    /** App screen title: the maximum for an h1. */
    xl: display(40),
    lg: display(34),
    /** Portal page title: one per page. */
    md: display(30),
    /** App section title: the maximum for an h2. */
    sm: display(24),
    xs: display(20),
  },
  /** Tall button labels in the display face. */
  button: { ...display(18, 0.06), lineHeight: 22 },
  buttonSm: { ...display(16, 0.06), lineHeight: 20 },
  /**
   * Oversized decorative monograms and numbers behind content (event date, community cover).
   * Always hidden from assistive tech; never carries meaning on its own.
   */
  decor: {
    sm: display(56),
    md: display(110),
    lg: display(150),
    xl: display(200),
  },
  /** Jersey numerals only. */
  numeral: {
    /** Avatar initials. */
    sm: numeral(13),
    /** Community tile monograms, the "vs" on a match ticket. */
    xs: numeral(16),
    /** Counts beside a label (Rally · 3). */
    count: numeral(17),
    md: numeral(26),
    /** The big figure on a ticket stub (ADMIT 1). */
    ticket: numeral(30),
    lg: numeral(56),
  },
  /** Post body in the app. */
  lead: ui(17, 25),
  /** App chips and segments. */
  label: ui(15, 20, fontWeight.semibold),
  /** Opportunity titles and other emphasised single lines. */
  title: ui(18, 26, fontWeight.semibold),
  /** App body and names. */
  body: ui(16, 24),
  /** Portal body; app meta. */
  small: ui(14, 20),
  /** Portal meta. The smallest size anywhere. */
  caption: ui(13, 18),
  eyebrow: { ...ui(13, 18, fontWeight.semibold), letterSpacing: 0.08, uppercase: true },
} as const;

export type Typography = typeof typography;
