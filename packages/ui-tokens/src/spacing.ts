/** Spacing scale. Platform-neutral points/pixels. */
export const spacing = {
  none: 0,
  '2xs': 2,
  xs: 4,
  tight: 6,
  sm: 8,
  snug: 12,
  md: 16,
  lg: 24,
  xl: 32,
  '2xl': 48,
  '3xl': 64,
  '4xl': 80,
} as const;

export type Spacing = typeof spacing;
