import { colors, themes, type Theme } from './colors';
import { layout } from './layout';
import { duration, easing, press, rise, spring, tilt } from './motion';
import { radius } from './radius';
import { spacing } from './spacing';
import { typography, fontFamily, type TypeStyle } from './typography';

const kebab = (s: string) => s.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase();
const bezier = (b: readonly number[]) => `cubic-bezier(${b.join(', ')})`;

type Vars = [name: string, value: string][];

function flatten(prefix: string, obj: object, fmt: (v: unknown) => string): Vars {
  return Object.entries(obj).flatMap(([k, v]) =>
    v !== null && typeof v === 'object'
      ? flatten(`${prefix}-${kebab(k)}`, v as object, fmt)
      : [[`${prefix}-${kebab(k)}`, fmt(v)] as [string, string]],
  );
}

const px = (v: unknown) => (v === 0 ? '0' : `${v}px`);
const ms = (v: unknown) => `${v}ms`;
const str = (v: unknown) => String(v);

/** A theme's semantic colours as `--ti-*` variables. */
const themeVars = (t: Theme): Vars => flatten('--ti', t, str).filter(([n]) => n !== '--ti-name');

/**
 * Recipes built from the theme variables, defined once: glass, fills, lit edge, ground, shadows.
 * They reference variables, so a theme switch re-colours them without a second copy.
 */
const recipes: Vars = [
  ['--ti-blur', `blur(${layout.blur}px) saturate(${layout.saturate})`],
  [
    '--ti-glass-light',
    'linear-gradient(180deg, var(--ti-glass-light-top) 0%, var(--ti-glass-light-bottom) 100%)',
  ],
  [
    '--ti-glass-dark',
    'linear-gradient(180deg, var(--ti-glass-dark-top) 0%, var(--ti-glass-dark-bottom) 100%)',
  ],
  [
    '--ti-fill-act',
    'linear-gradient(180deg, var(--ti-act-fill-top) 0%, var(--ti-act-fill-bottom) 100%)',
  ],
  [
    '--ti-fill-attention',
    'linear-gradient(180deg, var(--ti-attention-fill-top) 0%, var(--ti-attention-fill-bottom) 100%)',
  ],
  [
    '--ti-fill-selected',
    'linear-gradient(90deg, var(--ti-act-tint) 0%, var(--ti-act-tint-soft) 100%)',
  ],
  // --ti-gx is the one scroll-linked variable: the lit edge drifts with scroll, never on hover.
  [
    '--ti-lit-edge',
    'linear-gradient(90deg, var(--ti-lit-edge-rest) 0%, var(--ti-lit-edge-from) calc(var(--ti-gx, 30%) - 7%), var(--ti-lit-edge-to) calc(var(--ti-gx, 30%) + 7%), var(--ti-lit-edge-rest) 100%)',
  ],
  [
    '--ti-ground-image',
    [
      'radial-gradient(circle at 74% 122%, transparent 0, transparent 538px, var(--ti-pitch) 539px, var(--ti-pitch) 541px, transparent 542px)',
      'linear-gradient(90deg, transparent calc(74% - 1px), var(--ti-pitch) calc(74% - 1px), var(--ti-pitch) calc(74% + 1px), transparent calc(74% + 1px))',
      'linear-gradient(180deg, var(--ti-ground-stops-top) 0%, var(--ti-ground-stops-mid) 36%, var(--ti-ground-stops-bottom) 100%)',
    ].join(', '),
  ],
  [
    '--ti-wash',
    'linear-gradient(90deg, var(--ti-wash-strong) 0%, var(--ti-wash-soft) 46%, var(--ti-wash-strong) 100%)',
  ],
  [
    '--ti-shadow-glass-light',
    'inset 0 1px 0 var(--ti-glass-light-highlight), 0 10px 28px var(--ti-shadow-panel)',
  ],
  [
    '--ti-shadow-glass-dark',
    'inset 0 1px 0 var(--ti-glass-dark-highlight), 0 16px 40px var(--ti-shadow-panel)',
  ],
  [
    '--ti-shadow-bar-down',
    'inset 0 1px 0 var(--ti-glass-light-highlight), 0 12px 24px -8px var(--ti-shadow-bar)',
  ],
  ['--ti-shadow-bar-up', '0 -12px 24px -8px var(--ti-shadow-bar)'],
  ['--ti-shadow-thumb', '0 6px 14px var(--ti-shadow-card)'],
  [
    '--ti-shadow-fill-act',
    'inset 0 1px 0 var(--ti-glass-light-highlight), 0 8px 22px var(--ti-act-fill-shadow)',
  ],
  [
    '--ti-shadow-fill-attention',
    'inset 0 1px 0 var(--ti-glass-light-highlight), 0 8px 22px var(--ti-attention-fill-shadow)',
  ],
];

const block = (selector: string, vars: Vars, indent = '') =>
  `${indent}${selector} {\n${vars.map(([n, v]) => `${indent}  ${n}: ${v};`).join('\n')}\n${indent}}`;

/**
 * Tokens only the app reads (it imports the TypeScript objects) stay out of the stylesheet, so the
 * portal ships what its CSS uses. A portal test fails if `ui.css` asks for a variable left out here.
 */
const APP_ONLY = new RegExp(
  [
    '^--ti-color-(action|black|brand|ink|red|white|role|card-(art|label|text-muted))',
    '^--ti-(spring|tilt)-',
    '^--ti-duration-(card-reveal|stamp)$',
    '^--ti-ease-spring$',
    '^--ti-size-(button-height|chip-height|logo-(xs|sm|md)|max-content-width|min-touch-target|tab-bar)',
    '^--ti-space-(none|4xl)$',
    '^--ti-type-(lead|numeral-(md|lg)|display-(lg|xl))-',
    '^--ti-type-button-(size|line|weight|tracking)$',
    '^--ti-type-(body|caption|numeral-sm|display-(sm|xs|xxl))-(weight|tracking)$',
    '^--ti-type-small-tracking$',
  ].join('|'),
);

/** Renders the tokens the web uses as CSS custom properties. Generated into `tokens.css`. */
export function tokensToCss(): string {
  const vars: Vars = [
    ...flatten('--ti-color', colors, str),
    ...flatten('--ti-space', spacing, px),
    ...flatten('--ti-radius', radius, px),
    ...flatten('--ti-size', layout, px).filter(([n]) => !/ratio|saturate|blur/.test(n)),
    ['--ti-card-thumb-ratio', String(layout.cardThumbRatio)],
    ['--ti-font-display', `'${fontFamily.display}', 'Arial Narrow', sans-serif`],
    ['--ti-font-numeral', `'${fontFamily.numeral}', serif`],
    ['--ti-font-ui', `'${fontFamily.ui}', system-ui, sans-serif`],
    ...flatten('--ti-duration', duration, ms),
    ...Object.entries(easing).map(([k, v]): [string, string] => [
      `--ti-ease-${kebab(k)}`,
      bezier(v),
    ]),
    ['--ti-spring-stiffness', String(spring.stiffness)],
    ['--ti-spring-damping', String(spring.damping)],
    ['--ti-spring-mass', String(spring.mass)],
    ['--ti-tilt-max', `${tilt.maxDegrees}deg`],
    ['--ti-rise-distance', px(rise.distance)],
    ['--ti-rise-delay', ms(rise.delay)],
    ['--ti-rise-step', ms(rise.step)],
    ['--ti-rise-max-items', String(rise.maxItems)],
    ['--ti-press-scale', String(press.scale)],
  ];
  // Type styles as individual properties, so CSS can compose them without a utility layer.
  const add = (name: string, t: TypeStyle) => {
    vars.push(
      [`--ti-type-${name}-size`, px(t.fontSize)],
      [`--ti-type-${name}-line`, px(t.lineHeight)],
      [`--ti-type-${name}-weight`, String(t.fontWeight)],
      [`--ti-type-${name}-tracking`, `${t.letterSpacing}em`],
    );
  };
  for (const [k, t] of Object.entries(typography.display)) add(`display-${k}`, t);
  add('button', typography.button);
  add('button-sm', typography.buttonSm);
  for (const [k, t] of Object.entries(typography.numeral)) add(`numeral-${k}`, t);
  add('lead', typography.lead);
  add('body', typography.body);
  add('small', typography.small);
  add('caption', typography.caption);
  add('eyebrow', typography.eyebrow);

  const light = themeVars(themes.light);
  return [
    '/* GENERATED by `pnpm --filter @team-impact/ui-tokens build:css` from src/*.ts. Do not edit. */',
    '/* Dark is the default theme. Light applies when chosen (data-theme) or, with no choice, when the system asks for it. */',
    block(':root', [
      ['color-scheme', 'dark'],
      ...vars.filter(([n]) => !APP_ONLY.test(n)),
      ...themeVars(themes.dark),
      ...recipes,
    ]),
    '',
    block(":root[data-theme='light']", [['color-scheme', 'light'], ...light]),
    '',
    '@media (prefers-color-scheme: light) {',
    block(':root:not([data-theme])', [['color-scheme', 'light'], ...light], '  '),
    '}',
    '',
    '@media (prefers-reduced-motion: reduce) {',
    '  :root {',
    '    --ti-rise-distance: 0;',
    '    --ti-press-scale: 1;',
    '  }',
    '}',
    '',
  ].join('\n');
}
