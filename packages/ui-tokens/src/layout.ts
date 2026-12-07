/** Control, chrome and avatar sizes. */
export const layout = {
  /** Minimum touch target in points/pixels (WCAG 2.5.8 / platform guidance). */
  minTouchTarget: 44,
  /** Athlete app buttons. sm is for buttons inside cards and rows; it still meets the touch target. */
  buttonHeight: { sm: 44, md: 52, lg: 56 },
  /** Portal controls (pointer input): buttons, fields, icon buttons. */
  control: { sm: 32, md: 40, lg: 44 },
  /** Filter chips and segmented controls in the app. */
  chipHeight: 44,
  /** Status pill, info pill and count heights. */
  pill: { count: 20, status: 24, info: 28 },
  dot: 6,
  avatar: { xs: 28, sm: 32, md: 44, lg: 64 },
  /** Impact Card thumbnail used as an athlete avatar: width; height is width * `cardThumbRatio`. */
  cardThumb: 34,
  cardThumbRatio: 1.36,
  /** Portal chrome. */
  navWidth: 216,
  topBar: 56,
  panelWidth: 440,
  /** Tallest a post photo shows in a portal panel (moderation), so it never stretches the panel. */
  reviewPhoto: 320,
  /** Signed-out form column. */
  formWidth: 480,
  /** App chrome. */
  tabBar: 72,
  /** Logo heights. Width follows the artwork's aspect ratio (`logoAspectRatio`). */
  logo: { xs: 34, sm: 40, md: 64, lg: 96 },
  /** Width / height of the Team IMPACT logo canvas (1473 x 1693, shared by light and dark files). */
  logoAspectRatio: 1473 / 1693,
  /** Largest reading width on the portal and on tablet. */
  maxContentWidth: 720,
  /** Width of a lit border (mock-up LITBORDER): the light shows in this ring. */
  litBorder: 1.5,
  /** Athlete app chrome and composites (Signing Day mock-ups). */
  app: {
    /** Brand top bar row. */
    topBar: 52,
    /** Community shortcut tile (ring included) and its lock badge. */
    tile: 60,
    tileRing: 3,
    tileBadge: 22,
    /** The round "new post" button. */
    fab: 60,
    /** Match ticket: minimum height and the tear-off stub's width. */
    ticket: 86,
    ticketStub: 78,
    /** Byline avatar with its ring. */
    byline: 36,
    /** A full-bleed post photo. */
    photo: 420,
    /** Card screen action tiles (Edit, Export, Seasons, Recruiting). */
    actionTile: 68,
  },
  /** Backdrop blur radius and saturation of every glass surface. */
  blur: 22,
  saturate: 1.5,
} as const;

export type Layout = typeof layout;
