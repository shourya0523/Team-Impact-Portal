import { expect, it } from 'vitest';
import { fromNow } from './format';

it.each([
  ['2026-12-03', '4 days ago'],
  ['2026-12-06', 'yesterday'],
  ['2026-12-07', 'today'],
  ['2026-12-08', 'tomorrow'],
  ['2026-12-11', 'in 4 days'],
])('describes %s as %s', (date, wording) => {
  expect(fromNow(date, new Date(2026, 11, 7, 18))).toBe(wording);
});
