/** Corner radii: tags 4, controls 6, containers 10. Circles are only for avatars and dots (size / 2). */
export const radius = {
  tag: 4,
  control: 6,
  box: 10,
} as const;

export type Radius = typeof radius;
