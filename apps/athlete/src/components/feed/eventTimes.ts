import { CalendarDate, START_GRACE_MS } from '@team-impact/contracts';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]?\d|2[0-3]):[0-5]\d$/;

export type EventTimeError = { field: 'date' | 'start' | 'end'; error: string };

type EventTimes = { startsAt: string; endsAt?: string } | EventTimeError;

/** Interpret the typed time in the device's local time zone. */
const toInstant = (date: string, time: string) => {
  if (!TIME.test(time)) return null;
  const [h = '0', m = '0'] = time.split(':');
  const instant = new Date(`${date}T${h.padStart(2, '0')}:${m}:00`);
  return Number.isNaN(instant.getTime()) ? null : instant;
};

export const eventTimes = (date: string, start: string, end: string): EventTimes => {
  const day = date.trim();
  if (!DATE.test(day)) return { field: 'date', error: 'Use a date like 2026-11-01.' };
  if (!CalendarDate.safeParse(day).success) {
    return { field: 'date', error: "That date doesn't exist." };
  }
  const startsAt = toInstant(day, start.trim());
  if (!startsAt) return { field: 'start', error: 'Use a start time like 18:30.' };
  if (startsAt.getTime() < Date.now() - START_GRACE_MS) {
    return { field: 'start', error: "Pick a start time that hasn't passed." };
  }
  const endsAt = end.trim() ? toInstant(day, end.trim()) : undefined;
  if (endsAt === null) return { field: 'end', error: 'Use an end time like 20:00.' };
  if (endsAt && endsAt.getTime() <= startsAt.getTime()) {
    return { field: 'end', error: 'End after it starts.' };
  }
  return {
    startsAt: startsAt.toISOString(),
    ...(endsAt ? { endsAt: endsAt.toISOString() } : {}),
  };
};
