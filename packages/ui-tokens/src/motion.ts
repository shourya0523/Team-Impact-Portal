/**
 * Motion tokens. One source for CSS, Motion (motion.dev) and Reanimated: durations are ms,
 * cubic-beziers are [x1, y1, x2, y2], spring values are plain numbers. Only transform and opacity
 * are animated. Under reduced motion every movement becomes a fade and loops stop.
 */
export const duration = {
  tap: 120,
  small: 200,
  screen: 320,
  cardReveal: 600,
  stamp: 520,
  /** Loops: sheen across a primary button, live-dot pulse. */
  sheen: 5500,
  pulse: 1400,
} as const;

export const easing = {
  standard: [0.2, 0, 0, 1],
  /** Earned moments: signed stamp, QR join, RSVP. */
  spring: [0.2, 0.8, 0.2, 1],
  cardDeal: [0.16, 1, 0.3, 1],
} as const;

/**
 * Physical spring for earned moments: damping ratio ~0.63, so roughly 7% overshoot and settled in
 * about 350ms. `withSpring` takes these directly; Motion takes them as `{ type: 'spring', ... }`.
 */
export const spring = {
  stiffness: 300,
  damping: 22,
  mass: 1,
} as const;

export const tilt = {
  /** Impact Card maximum tilt, degrees. Disabled under reduced motion. */
  maxDegrees: 9,
} as const;

/** Staggered rise-in: start, per-item step, and the item count after which nothing waits longer. */
export const rise = {
  distance: 10,
  delay: 80,
  step: 45,
  maxItems: 8,
} as const;

/** Scale of a pressed control. */
export const press = { scale: 0.97 } as const;

/** Delay (ms) of the `index`-th item of a staggered entrance, capped so long lists never wait. */
export const riseDelay = (index: number) =>
  rise.delay + Math.min(Math.max(index, 0), rise.maxItems) * rise.step;

export const motion = { duration, easing, spring, tilt, rise, press } as const;
export type Motion = typeof motion;
