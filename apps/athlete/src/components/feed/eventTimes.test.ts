import { describe, expect, it } from 'vitest';
import { eventTimes } from './eventTimes';

describe('event times', () => {
  it('rejects an impossible calendar date', () => {
    expect(eventTimes('2026-02-30', '18:30', '')).toEqual({
      field: 'date',
      error: "That date doesn't exist.",
    });
  });

  it('accepts a valid leap day and a single-digit local hour', () => {
    expect(eventTimes(' 2028-02-29 ', ' 8:30 ', '')).toEqual({
      startsAt: new Date(2028, 1, 29, 8, 30).toISOString(),
    });
  });

  it.each(['18:29', '18:30'])('rejects end time %s at or before the start', (end) => {
    expect(eventTimes('2028-02-29', '18:30', end)).toEqual({
      field: 'end',
      error: 'End after it starts.',
    });
  });

  it('accepts an end after the start', () => {
    expect(eventTimes('2028-02-29', '18:30', '20:00')).toEqual({
      startsAt: new Date(2028, 1, 29, 18, 30).toISOString(),
      endsAt: new Date(2028, 1, 29, 20).toISOString(),
    });
  });
});
