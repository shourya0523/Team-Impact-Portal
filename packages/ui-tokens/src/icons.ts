/**
 * "Varsity Cut" icon pack: 24px grid, 2px safe margin, round-capped 1.8 to 2.2 stroke, corners cut
 * at 45 degrees like jersey numerals, octagons for round badges, and one solid mass per icon (a
 * diamond stud, arrowhead, band or head) where an accent lands. Plain data, so the portal (DOM
 * SVG) and the app (react-native-svg) draw the same shapes: each app has one `Icon` primitive.
 */
export interface IconShape {
  /** Path data. */
  d?: string;
  /** Circle as [cx, cy, r]. */
  c?: readonly [number, number, number];
  /** Polygon points. */
  points?: string;
  /** Filled with the icon colour (default: stroked, no fill). */
  fill?: boolean;
  /** Solid mass with no outline. */
  noStroke?: boolean;
  /** Overrides the icon's stroke width for this shape. */
  strokeWidth?: number;
}

export const iconGrid = 24;
export const iconStroke = 2;

export const icons = {
  back: [{ d: 'M15 4.5L7.5 12 15 19.5' }],
  next: [{ d: 'M9 4.5l7.5 7.5L9 19.5' }],
  chevron: [{ d: 'M10 7l5 5-5 5' }],
  'chevron-down': [{ d: 'M7 10l5 5 5-5' }],
  close: [{ d: 'M6 6l12 12' }, { d: 'M18 6L6 18' }],
  x: [{ d: 'M6.5 6.5l11 11' }, { d: 'M17.5 6.5l-11 11' }],
  menu: [
    { d: 'M4 6.5h16' },
    { d: 'M4 12h16' },
    { d: 'M4 17.5h10' },
    { points: '18.5,15.5 20.5,17.5 18.5,19.5 16.5,17.5', fill: true, noStroke: true },
  ],
  more: [
    { points: '5,9.8 7.2,12 5,14.2 2.8,12', fill: true, noStroke: true },
    { points: '12,9.8 14.2,12 12,14.2 9.8,12', fill: true, noStroke: true },
    { points: '19,9.8 21.2,12 19,14.2 16.8,12', fill: true, noStroke: true },
  ],
  home: [
    { d: 'M4 10.5L12 3.5l8 7v8l-2 2H6l-2-2z' },
    { points: '10,20.5 10,15.5 11,14.5 13,14.5 14,15.5 14,20.5', fill: true, noStroke: true },
  ],
  calendar: [
    { d: 'M6 5 L18 5 L20.5 7.5 L20.5 18 L18 20.5 L6 20.5 L3.5 18 L3.5 7.5 Z' },
    { d: 'M3.5 10h17' },
    { points: '6,5 18,5 20.5,7.5 20.5,10 3.5,10 3.5,7.5', fill: true, noStroke: true },
    { d: 'M8 3v2.5' },
    { d: 'M16 3v2.5' },
    { points: '15.5,13.2 17.5,15.2 15.5,17.2 13.5,15.2', fill: true, noStroke: true },
  ],
  people: [
    { c: [9, 7.8, 3.3], fill: true, noStroke: true },
    { d: 'M2.5 20.5v-3l3-3h7l3 3v3' },
    { d: 'M15.5 4.6a3.3 3.3 0 0 1 0 6.4' },
    { d: 'M17.5 14.5h.5l3 3v3' },
  ],
  card: [
    { d: 'M8 2.5 L16 2.5 L19 5.5 L19 18.5 L16 21.5 L8 21.5 L5 18.5 L5 5.5 Z' },
    { points: '12,7 15,10 12,13 9,10', fill: true, noStroke: true },
    { d: 'M9 16.5h6' },
  ],
  person: [
    { c: [12, 7.5, 3.8], fill: true, noStroke: true },
    { d: 'M4.5 20.5v-3l3.5-3.5h8l3.5 3.5v3' },
  ],
  search: [{ c: [10.5, 10.5, 6.5] }, { d: 'M15.6 15.6l4.6 4.6', strokeWidth: 3.2 }],
  settings: [{ points: '7.5,4.2 16.5,4.2 21,12 16.5,19.8 7.5,19.8 3,12' }, { c: [12, 12, 3] }],
  bell: [
    { d: 'M6.5 15.5V10L9.5 5.5h5l3 4.5v5.5l2 2h-15z' },
    { points: '12,18.4 13.9,20.3 12,22.2 10.1,20.3', fill: true, noStroke: true },
  ],
  logout: [
    { d: 'M10 3.5H6l-2 2v13l2 2h4' },
    { d: 'M9.5 12h7' },
    { points: '15.5,7.5 20.5,12 15.5,16.5', fill: true, noStroke: true },
  ],
  horn: [
    { d: 'M4 9.5L14.5 5v14L4 14.5z' },
    { points: '13,5.6 16.5,4 16.5,20 13,18.4', fill: true, noStroke: true },
    { d: 'M19 9l2-1.2' },
    { d: 'M19.5 12h2' },
    { d: 'M19 15l2 1.2' },
  ],
  bubble: [
    { d: 'M6.5 4H20v10.5L17.5 17H10l-4.5 3.5V17H4V6.5z' },
    { points: '8.5,8.9 10.1,10.5 8.5,12.1 6.9,10.5', fill: true, noStroke: true },
    { points: '12,8.9 13.6,10.5 12,12.1 10.4,10.5', fill: true, noStroke: true },
    { points: '15.5,8.9 17.1,10.5 15.5,12.1 13.9,10.5', fill: true, noStroke: true },
  ],
  reply: [
    { points: '10,5.5 3.5,11.5 10,17.5', fill: true, noStroke: true },
    { d: 'M9 11.5h6a5 5 0 0 1 5 5V20' },
  ],
  send: [
    { d: 'M3 11L21 3.5 14.5 21 11 13z' },
    { points: '11,13 21,3.5 14.5,21', fill: true, noStroke: true },
  ],
  share: [
    { d: 'M4 13v5.5l2 2h12l2-2V13' },
    { d: 'M12 16V7' },
    { points: '12,2.5 16.5,7.5 7.5,7.5', fill: true, noStroke: true },
  ],
  heart: [{ d: 'M12 20l-8-8V7.5L6.5 5h3L12 7.5 14.5 5h3L20 7.5V12z' }],
  star: [{ d: 'M12 2.8l2.8 6 6.4.7-4.8 4.4 1.3 6.3L12 17l-5.7 3.2 1.3-6.3-4.8-4.4 6.4-.7z' }],
  sparkle: [
    {
      points: '10.5,5 12.3,11.7 19,13.5 12.3,15.3 10.5,22 8.7,15.3 2,13.5 8.7,11.7',
      fill: true,
      noStroke: true,
    },
    { points: '18.5,3 21,5.5 18.5,8 16,5.5', fill: true, noStroke: true },
  ],
  bolt: [{ points: '13.5,2.5 5,13.5 11,13.5 10,21.5 19,10 13,10', fill: true }],
  save: [
    { d: 'M8 3h8l2 2v16l-6-4.5L6 21V5z' },
    { points: '12,7.3 14.2,9.5 12,11.7 9.8,9.5', fill: true, noStroke: true },
  ],
  flag: [{ d: 'M5 21.5V3' }, { d: 'M5 4h13l-2.5 4.5L18 13H5z', fill: true }],
  eye: [
    { d: 'M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z' },
    { c: [12, 12, 3], fill: true, noStroke: true },
  ],
  image: [
    { d: 'M5.5 4.5 L18.5 4.5 L21 7 L21 17 L18.5 19.5 L5.5 19.5 L3 17 L3 7 Z' },
    { d: 'M3 17l6-6 4 4 2.5-2.5L21 18' },
    { points: '15.5,6.8 17.5,8.8 15.5,10.8 13.5,8.8', fill: true, noStroke: true },
  ],
  camera: [
    { d: 'M3.5 8H7l2-3h6l2 3h3.5v10l-2 2h-13l-2-2z' },
    { c: [12, 13, 3.6] },
    { c: [12, 13, 1.4], fill: true, noStroke: true },
  ],
  team: [
    { d: 'M6.5 3.5h11L20 6v6c0 4.5-3.5 7.5-8 9.5-4.5-2-8-5-8-9.5V6z' },
    { d: 'M9.5 3.8L12 7l2.5-3.2' },
    { points: '4.6,10.5 19.4,10.5 19.2,13.2 4.8,13.2', fill: true, noStroke: true },
  ],
  jersey: [
    { d: 'M8.5 3.5L3 6l1.6 4.6L7 9.8v10.7h10V9.8l2.4.8L21 6l-5.5-2.5Q12 7.5 8.5 3.5z' },
    { points: '7,12.5 17,12.5 17,15 7,15', fill: true, noStroke: true },
  ],
  whistle: [
    { d: 'M8.5 8.5h12v4h-6.9A5.5 5.5 0 1 1 8.5 8.5z' },
    { c: [8.5, 14, 1.8], fill: true, noStroke: true },
    { d: 'M15 8.5V6' },
  ],
  trophy: [
    { d: 'M7 3.5h10V9a5 5 0 0 1-10 0z' },
    { d: 'M7 5.5H4v2a3 3 0 0 0 3 3' },
    { d: 'M17 5.5h3v2a3 3 0 0 1-3 3' },
    { d: 'M12 14v3.5' },
    { points: '7.5,21 16.5,21 15.5,17.5 8.5,17.5', fill: true, noStroke: true },
  ],
  ticket: [
    { d: 'M3.5 6h17v4a2 2 0 0 0 0 4v4h-17v-4a2 2 0 0 0 0-4z' },
    { d: 'M15 6.8v1.4' },
    { d: 'M15 11.3v1.4' },
    { d: 'M15 15.8v1.4' },
    { points: '9,9.6 11.4,12 9,14.4 6.6,12', fill: true, noStroke: true },
  ],
  college: [
    { points: '3,9 12,3.5 21,9', fill: true, noStroke: true },
    { d: 'M6 11.5v6' },
    { d: 'M10 11.5v6' },
    { d: 'M14 11.5v6' },
    { d: 'M18 11.5v6' },
    { d: 'M3.5 20.5h17' },
  ],
  qr: [
    { d: 'M4 4h6v6H4z M14 4h6v6h-6z M4 14h6v6H4z' },
    {
      d: 'M6.5 6.5h1v1h-1z M16.5 6.5h1v1h-1z M6.5 16.5h1v1h-1z M14 14h2.5v2.5H14z M17.5 17.5H20V20h-2.5z',
      fill: true,
    },
  ],
  'qr-scan': [
    { d: 'M3.5 8.5v-3l2-2h3 M15.5 3.5h3l2 2v3 M20.5 15.5v3l-2 2h-3 M8.5 20.5h-3l-2-2v-3' },
    { points: '6,10.8 18,10.8 18,13.2 6,13.2', fill: true, noStroke: true },
  ],
  flip: [
    { d: 'M5.5 6.5 L12 6.5 L14 8.5 L14 18.5 L12 20.5 L5.5 20.5 L3.5 18.5 L3.5 8.5 Z' },
    { points: '16,8.5 20.5,10 20.5,17 16,18.5', fill: true, noStroke: true },
    { d: 'M6 4.2Q13 0.8 18.6 4.6' },
    { points: '20.8,2.4 20.6,7.4 16.2,5.6', fill: true, noStroke: true },
  ],
  child: [{ c: [12, 9, 2.8], fill: true, noStroke: true }, { d: 'M7 20.5v-2.5l2.5-3h5l2.5 3v2.5' }],
  briefcase: [
    { d: 'M5.5 7 L18.5 7 L21 9.5 L21 18 L18.5 20.5 L5.5 20.5 L3 18 L3 9.5 Z' },
    { d: 'M9 7V4.5h6V7' },
    { d: 'M3.5 13.2h7 M13.5 13.2h7' },
    { points: '10.5,11.5 13.5,11.5 13.5,15 10.5,15', fill: true, noStroke: true },
  ],
  company: [
    { d: 'M5 20.5V5l2-2h8v17.5' },
    { d: 'M15 9h4v11.5' },
    { d: 'M3 20.5h18' },
    {
      d: 'M8 7h1.5v1.5H8z M11 7h1.5v1.5H11z M8 11h1.5v1.5H8z M11 11h1.5v1.5H11z M8 15h1.5v1.5H8z M11 15h1.5v1.5H11z',
      fill: true,
      strokeWidth: 1,
    },
  ],
  shield: [
    { d: 'M6.5 3.5h11L20 6v6c0 4.5-3.5 7.5-8 9.5-4.5-2-8-5-8-9.5V6z' },
    { points: '12,8.2 14.8,11 12,13.8 9.2,11', fill: true, noStroke: true },
  ],
  moderation: [
    { points: '3.5,9 9,3.5 12,6.5 6.5,12', fill: true, noStroke: true },
    { d: 'M9.5 9.5l9 9' },
    { d: 'M12 21h9' },
    { points: '13,17.8 20.5,17.8 20.5,19.6 13,19.6', fill: true, noStroke: true },
  ],
  'megaphone-staff': [
    { d: 'M4 9.5h4L17 5v14l-9-4.5H4z' },
    { d: 'M6.5 14.5L8 20h2.5L9.5 15' },
    { points: '20.2,10 22.2,12 20.2,14 18.2,12', fill: true, noStroke: true },
  ],
  block: [
    { d: 'M8.3 3 L15.7 3 L21 8.3 L21 15.7 L15.7 21 L8.3 21 L3 15.7 L3 8.3 Z' },
    { d: 'M7.5 7.5l9 9' },
  ],
  lock: [
    { d: 'M7 10.5 L17 10.5 L19.5 13 L19.5 18.5 L17 21 L7 21 L4.5 18.5 L4.5 13 Z' },
    { d: 'M8 10.5V7.5a4 4 0 0 1 8 0v3' },
    { points: '12,13.7 14,15.7 12,17.7 10,15.7', fill: true, noStroke: true },
  ],
  warn: [
    { d: 'M12 3.5l9.5 16.5h-19z' },
    { d: 'M12 9.5v4.5' },
    { points: '12,15.6 13.3,16.9 12,18.2 10.7,16.9', fill: true, noStroke: true },
  ],
  info: [
    { d: 'M8.3 3 L15.7 3 L21 8.3 L21 15.7 L15.7 21 L8.3 21 L3 15.7 L3 8.3 Z' },
    { d: 'M12 11v5.5' },
    { points: '12,6.4 13.4,7.8 12,9.2 10.6,7.8', fill: true, noStroke: true },
  ],
  check: [{ d: 'M4.5 12.5l5 5 10-11' }],
  'check-circle': [
    { d: 'M8.3 3 L15.7 3 L21 8.3 L21 15.7 L15.7 21 L8.3 21 L3 15.7 L3 8.3 Z' },
    { d: 'M8 12.3l3 3 5-6' },
  ],
  'x-circle': [
    { d: 'M8.3 3 L15.7 3 L21 8.3 L21 15.7 L15.7 21 L8.3 21 L3 15.7 L3 8.3 Z' },
    { d: 'M9 9l6 6' },
    { d: 'M15 9l-6 6' },
  ],
  clock: [
    { d: 'M8.3 3 L15.7 3 L21 8.3 L21 15.7 L15.7 21 L8.3 21 L3 15.7 L3 8.3 Z' },
    { d: 'M12 7.5V12l3 2' },
    { points: '12,10.6 13.4,12 12,13.4 10.6,12', fill: true, noStroke: true },
  ],
  history: [
    { d: 'M4.5 12a7.5 7.5 0 1 0 2.4-5.5' },
    { points: '3.5,3.5 9,9 3.5,9', fill: true, noStroke: true },
    { d: 'M12 8.5V12l3 2' },
  ],
  plus: [{ d: 'M12 5v14' }, { d: 'M5 12h14' }],
  edit: [
    { d: 'M4 20l.5-4 11-11 3.5 3.5-11 11z' },
    { points: '4,20 4.5,16 8,19.5', fill: true, noStroke: true },
    { d: 'M13 7.5l3.5 3.5' },
  ],
  trash: [
    { d: 'M4.5 6.5h15' },
    { d: 'M9 6.5V3.5h6v3' },
    { d: 'M6.5 6.5l1 14h9l1-14' },
    { d: 'M10.5 10.5v6 M13.5 10.5v6' },
  ],
  doc: [
    { d: 'M6 2.5h8.5L19 7v14.5H6z' },
    { points: '14.5,2.5 19,7 14.5,7', fill: true, noStroke: true },
    { d: 'M9 12.5h7' },
    { d: 'M9 16.5h5' },
  ],
  upload: [
    { d: 'M12 18V8' },
    { points: '12,3.5 16.5,8.5 7.5,8.5', fill: true, noStroke: true },
    { d: 'M4.5 20.5h15' },
  ],
  download: [
    { d: 'M12 3.5V13' },
    { points: '12,17.5 16.5,12.5 7.5,12.5', fill: true, noStroke: true },
    { d: 'M4.5 20.5h15' },
  ],
  copy: [
    { d: 'M15.5 5.5v-2H6l-2.5 2.5v10h2' },
    { d: 'M10.5 8 L18 8 L20.5 10.5 L20.5 18.5 L18 21 L10.5 21 L8 18.5 L8 10.5 Z' },
  ],
  link: [
    { d: 'M9.5 8H6l-2.5 2.5v3L6 16h3.5' },
    { d: 'M14.5 8H18l2.5 2.5v3L18 16h-3.5' },
    { d: 'M8.5 12h7', strokeWidth: 2.6 },
  ],
  mail: [
    { d: 'M5.5 5 L18.5 5 L21 7.5 L21 16.5 L18.5 19 L5.5 19 L3 16.5 L3 7.5 Z' },
    { points: '5,6.8 19,6.8 12,12', fill: true, noStroke: true },
  ],
  pin: [
    { d: 'M12 21.5s7-6.2 7-11.5a7 7 0 1 0-14 0c0 5.3 7 11.5 7 11.5z' },
    { points: '12,7.2 14.8,10 12,12.8 9.2,10', fill: true, noStroke: true },
  ],
  list: [
    { d: 'M9 6.5h11' },
    { d: 'M9 12h11' },
    { d: 'M9 17.5h11' },
    { points: '4.8,4.7 6.6,6.5 4.8,8.3 3,6.5', fill: true, noStroke: true },
    { points: '4.8,10.2 6.6,12 4.8,13.8 3,12', fill: true, noStroke: true },
    { points: '4.8,15.7 6.6,17.5 4.8,19.3 3,17.5', fill: true, noStroke: true },
  ],
  filter: [
    { d: 'M4 7h16' },
    { d: 'M4 12h16' },
    { d: 'M4 17h16' },
    { points: '15,4.6 17.4,7 15,9.4 12.6,7', fill: true, noStroke: true },
    { points: '8.5,9.6 10.9,12 8.5,14.4 6.1,12', fill: true, noStroke: true },
    { points: '13,14.6 15.4,17 13,19.4 10.6,17', fill: true, noStroke: true },
  ],
  sort: [
    { d: 'M8 19V7.5' },
    { points: '8,3 12,7.5 4,7.5', fill: true, noStroke: true },
    { d: 'M16 5v11.5' },
    { points: '16,21 20,16.5 12,16.5', fill: true, noStroke: true },
  ],
  table: [
    { d: 'M5.5 4 L18.5 4 L21 6.5 L21 17.5 L18.5 20 L5.5 20 L3 17.5 L3 6.5 Z' },
    { points: '5.5,4 18.5,4 21,6.5 21,9.5 3,9.5 3,6.5', fill: true, noStroke: true },
    { d: 'M3 14.7h18' },
    { d: 'M9.5 9.5V20' },
  ],
} as const satisfies Record<string, readonly IconShape[]>;

export type IconName = keyof typeof icons;
