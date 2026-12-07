/** WCAG helpers and the list of every text/background pair the design system uses, in both themes. */
import { alpha, colors, themes, type Theme } from './colors';
import { teamLight } from './team';

export const contrastThreshold = {
  /** WCAG 1.4.3 AA, normal text. */
  normalText: 4.5,
  /** WCAG 1.4.3 AA large text, and 1.4.11 non-text UI components. */
  largeTextOrUi: 3,
} as const;

const channel = (v: number) => {
  const c = v / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};

const rgba = (hex: string): [number, number, number, number] => {
  const h = hex.replace('#', '');
  const full = h.length === 3 ? h.replace(/./g, '$&$&') : h;
  const n = parseInt(full.slice(0, 6), 16);
  const a = full.length === 8 ? parseInt(full.slice(6, 8), 16) / 255 : 1;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255, a];
};

/** Luminance of an opaque colour (any alpha digits are ignored). */
export function relativeLuminance(hex: string): number {
  const [r, g, b] = rgba(hex);
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [relativeLuminance(a), relativeLuminance(b)].sort((x, y) => y - x) as [
    number,
    number,
  ];
  return (hi + 0.05) / (lo + 0.05);
}

/** A translucent colour painted over an opaque one, as the opaque result. */
export function over(top: string, backdrop: string): string {
  const [r, g, b, a] = rgba(top);
  const [br, bg, bb] = rgba(backdrop);
  const mix = (f: number, k: number) =>
    Math.round(f * a + k * (1 - a))
      .toString(16)
      .padStart(2, '0');
  return `#${mix(r, br)}${mix(g, bg)}${mix(b, bb)}`.toUpperCase();
}

/** Picks the more legible of white and ink for text on `background` (runtime team colours). */
export function readableOn(background: string): string {
  return contrastRatio(colors.white, background) >= contrastRatio(colors.ink, background)
    ? colors.white
    : colors.ink;
}

/**
 * A team colour lifted (dark theme) or deepened (light theme) until it reads at `min` against
 * `ground`, for accent text and lit edges in the app.
 */
export function readableAccent(hex: string, ground: string, min = 4.5): string {
  const towards = relativeLuminance(ground) < 0.5 ? 255 : 0;
  let [r, g, b] = rgba(hex);
  const out = () =>
    `#${[r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`.toUpperCase();
  for (let i = 0; i < 24 && contrastRatio(out(), ground) < min; i++) {
    r += (towards - r) * 0.15;
    g += (towards - g) * 0.15;
    b += (towards - b) * 0.15;
  }
  return out();
}

export interface ColorPair {
  name: string;
  foreground: string;
  background: string;
  /** Minimum ratio this pair must meet. */
  min: number;
}

/**
 * Opaque stand-ins for a theme's translucent surfaces at their least favourable backdrop: the
 * lightest ground stop under light text (dark theme), the darkest under dark text (light theme),
 * and a pure white or black photo pixel under the signed-out wash.
 */
export function solidSurfaces(t: Theme) {
  const isDark = t.name === 'dark';
  const ground = isDark ? t.groundStops.top : t.groundStops.bottom;
  const glassLight = over(isDark ? t.glass.light.top : t.glass.light.bottom, ground);
  const glassDark = over(isDark ? t.glass.dark.top : t.glass.dark.bottom, ground);
  const photo = over(t.wash.soft, isDark ? colors.white : colors.black);
  return {
    ground,
    appGround: t.ground,
    glassLight,
    glassDark,
    /** Text straight on the washed photo, and the form panel (dark glass) over it. */
    photo,
    overPhoto: over(isDark ? t.glass.dark.top : t.glass.dark.bottom, photo),
    field: over(t.field.bg, glassLight),
    pill: over(t.pill.bg, glassLight),
    header: over(t.tint.header, glassLight),
    selected: over(t.act.tint, glassLight),
    errorTint: over(t.attention.tint, glassLight),
  };
}

const text = (name: string, foreground: string, background: string): ColorPair => ({
  name,
  foreground,
  background,
  min: contrastThreshold.normalText,
});
const uiPair = (name: string, foreground: string, background: string): ColorPair => ({
  name,
  foreground,
  background,
  min: contrastThreshold.largeTextOrUi,
});

function themeTextPairs(t: Theme): ColorPair[] {
  const s = solidSurfaces(t);
  const n = t.name;
  const surfaces: [string, string][] = [
    ['ground', s.ground],
    ['app ground', s.appGround],
    ['light glass', s.glassLight],
    ['dark glass', s.glassDark],
    ['washed photo', s.photo],
    ['glass over photo', s.overPhoto],
  ];
  return [
    ...surfaces.flatMap(([label, bg]) => [
      text(`${n}: primary text on ${label}`, t.text.primary, bg),
      text(`${n}: secondary text on ${label}`, t.text.secondary, bg),
      text(`${n}: muted text on ${label}`, t.text.muted, bg),
      text(`${n}: link (act) on ${label}`, t.act.text, bg),
      text(`${n}: attention text on ${label}`, t.attention.text, bg),
    ]),
    text(`${n}: label on act fill (top)`, t.act.fill.on, t.act.fill.top),
    text(`${n}: label on act fill (bottom)`, t.act.fill.on, t.act.fill.bottom),
    text(`${n}: label on attention fill (top)`, t.attention.fill.on, t.attention.fill.top),
    text(`${n}: label on attention fill (bottom)`, t.attention.fill.on, t.attention.fill.bottom),
    text(`${n}: field text`, t.text.primary, s.field),
    text(`${n}: field placeholder`, t.field.placeholder, s.field),
    // A note in a field-filled frame, e.g. a missing post photo under review.
    text(`${n}: muted text on a field`, t.text.muted, s.field),
    text(`${n}: pill text`, t.text.primary, s.pill),
    text(`${n}: table header text`, t.text.muted, s.header),
    text(`${n}: text on a selected row`, t.text.primary, s.selected),
    text(`${n}: link on a selected row`, t.act.text, s.selected),
    text(`${n}: muted text on a selected row`, t.text.muted, s.selected),
    text(`${n}: error text on error tint`, t.attention.text, s.errorTint),
    // App stage (Signing Day mock-ups): accent words, glass panels, lit-border fills, announcements.
    ...(
      [
        ['ground', s.appGround],
        ['glass panel', over(t.stage.panel, s.appGround)],
        ['lit fill', over(t.stage.litFill, s.appGround)],
        ['top bar', over(t.stage.bar, s.appGround)],
        ['tab bar', over(t.stage.tabBar, s.appGround)],
      ] as const
    ).flatMap(([label, bg]) => [
      text(`${n}: accent text on ${label}`, t.stage.accent, bg),
      text(`${n}: primary text on ${label}`, t.text.primary, bg),
      text(`${n}: muted text on ${label}`, t.text.muted, bg),
    ]),
    text(`${n}: white on announcement`, colors.white, over(t.stage.announce, s.appGround)),
    text(`${n}: muted on announcement`, t.stage.announceMuted, over(t.stage.announce, s.appGround)),
    text(
      `${n}: accent on announcement`,
      t.stage.announceAccent,
      over(t.stage.announce, s.appGround),
    ),
    text(`${n}: primary text on community tile`, t.text.primary, t.stage.tile),
    // App danger button (Remove, Block, Delete for good): on the ground and in a pinned footer.
    text(
      `${n}: danger label on attention tint over ground`,
      t.attention.text,
      over(t.attention.tint, s.appGround),
    ),
    text(
      `${n}: danger label on attention tint over top bar`,
      t.attention.text,
      over(t.attention.tint, over(t.stage.bar, s.appGround)),
    ),
    // App: a selected chip or segment is the inverse of the ground.
    text(`${n}: selected chip label on inverse fill`, t.ground, t.text.primary),
    // Disabled controls are exempt from WCAG contrast, but their label stays legible as large text.
    {
      ...text(
        `${n}: disabled label over glass`,
        over(alpha(t.text.primary, t.disabledOpacity), s.glassLight),
        s.glassLight,
      ),
      min: contrastThreshold.largeTextOrUi,
    },
  ];
}

function themeUiPairs(t: Theme): ColorPair[] {
  const s = solidSurfaces(t);
  const n = t.name;
  return [
    uiPair(`${n}: field border on light glass`, t.field.border, s.glassLight),
    uiPair(`${n}: field border on dark glass`, t.field.border, s.glassDark),
    uiPair(`${n}: field border on field`, t.field.border, s.field),
    uiPair(`${n}: focus ring on ground`, t.act.ring, s.ground),
    uiPair(`${n}: focus ring on light glass`, t.act.ring, s.glassLight),
    uiPair(`${n}: focus ring on dark glass`, t.act.ring, s.glassDark),
    uiPair(`${n}: status dot (neutral) on pill`, t.pill.dot, s.pill),
    uiPair(`${n}: status dot (act) on pill`, t.act.text, s.pill),
    uiPair(`${n}: status dot (attention) on pill`, t.attention.dot, s.pill),
    uiPair(`${n}: act fill edge against ground`, over(t.act.fill.border, t.act.fill.top), s.ground),
    uiPair(
      `${n}: attention fill edge against ground`,
      over(t.attention.fill.border, t.attention.fill.top),
      s.ground,
    ),
    uiPair(`${n}: lit edge (blue end) on ground`, t.litEdge.from, s.ground),
    uiPair(`${n}: status dot (good) on pill`, t.stage.good, s.pill),
    uiPair(`${n}: status dot (warn) on pill`, t.stage.warn, s.pill),
    uiPair(`${n}: default team light on app ground`, teamLight(null, t.ground), s.appGround),
    // App switch: the off track is the field border, the on track is the action red.
    uiPair(`${n}: switch off track on app ground`, t.field.border, s.appGround),
    uiPair(`${n}: switch on track on app ground`, colors.action, s.appGround),
    uiPair(`${n}: switch off knob on its track`, t.ground, t.field.border),
  ];
}

const themeList = Object.values(themes);

/** Every text/background pair the primitives use. The contrast test fails if one drops below AA. */
export const textPairs: readonly ColorPair[] = [
  ...themeList.flatMap(themeTextPairs),
  text('white on app action (primary button)', colors.white, colors.action),
  text('white on app action pressed', colors.white, colors.actionPressed),
  text('white on brand navy', colors.white, colors.brand),
  text('card text on card surface', colors.card.text, colors.card.surface),
  text('card textMuted on card surface', colors.card.textMuted, colors.card.surface),
  text('card label on card surface', colors.card.label, colors.card.surface),
  text('card accent on card face', colors.card.accent, colors.card.face),
  text('card accent on card raised surface', colors.card.accent, colors.card.surfaceRaised),
  text('card textMuted on card raised surface', colors.card.textMuted, colors.card.surfaceRaised),
  text('card text on card raised surface', colors.card.text, colors.card.surfaceRaised),
  // App community cover bands (apps/athlete/src/theme.ts): dark fills in both themes.
  text('white on medical band', colors.white, colors.card.art.navyDeep),
  text('muted white on brand navy', colors.card.textMuted, colors.brand),
  text(
    'white on on-fill pill over action',
    colors.white,
    over(alpha(colors.black, 0.35), colors.action),
  ),
  text(
    'white on on-fill pill over brand',
    colors.white,
    over(alpha(colors.black, 0.35), colors.brand),
  ),
  text('text on default team colour', readableOn(colors.team), colors.team),
  ...(['staff', 'coach', 'athlete', 'parent', 'recruiter', 'alumni'] as const).map((r) =>
    text(`white on ${r} avatar`, colors.white, colors.role[r]),
  ),
  text('ink on teen avatar', colors.ink, colors.role.teen),
  ...themeList.map((t) =>
    text(
      `${t.name}: default team accent on app ground`,
      readableAccent(colors.team, t.ground),
      t.ground,
    ),
  ),
];

/** Borders, rings, dots and fills that identify a control need 3:1 (WCAG 1.4.11). */
export const uiPairs: readonly ColorPair[] = themeList.flatMap(themeUiPairs);
