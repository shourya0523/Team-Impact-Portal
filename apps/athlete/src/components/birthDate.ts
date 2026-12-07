import { ageBand, ageOn, CalendarDate, NewChild } from '@team-impact/contracts';
import type { z } from 'zod';
import { NAME_MAX } from './limits';

const MAX_AGE = 120;

/** `YYYY-MM-DD` from what people type: digits only, dashes added as they go. */
export const formatDateInput = (raw: string) => {
  const digits = raw.replace(/\D/g, '').slice(0, 8);
  return [digits.slice(0, 4), digits.slice(4, 6), digits.slice(6, 8)].filter(Boolean).join('-');
};

export const isCompleteDate = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value);

/**
 * Plain-English problem for a `YYYY-MM-DD` birth date, or null when it is a real calendar date
 * from today back to `MAX_AGE` years ago.
 */
export const birthDateProblem = (value: string, today: Date = new Date()): string | null => {
  if (!isCompleteDate(value)) return 'Check your birth date: year, month, day.';
  if (!CalendarDate.safeParse(value).success) return 'That date doesn’t exist.';
  const age = ageOn(value, today);
  if (age < 0) return 'That date is in the future.';
  if (age > MAX_AGE) return 'Check your birth date: year, month, day.';
  return null;
};

export type ParsedNewChild =
  { ok: true; data: z.output<typeof NewChild> } | { ok: false; error: string };

/** Validates an under-13 child row with plain messages (never raw Zod ISO-date errors). */
export const parseNewChild = (
  input: { firstName: string; lastInitial: string; birthDate: string },
  today: Date = new Date(),
): ParsedNewChild => {
  const name = input.firstName.trim();
  if (!name) return { ok: false, error: 'Enter your child’s first name.' };
  if (name.length > NAME_MAX) {
    return { ok: false, error: `Keep the first name to ${NAME_MAX} characters or fewer.` };
  }
  const dateError = birthDateProblem(input.birthDate, today);
  if (dateError) return { ok: false, error: dateError };
  if (ageBand(ageOn(input.birthDate, today)) !== 'child') {
    return { ok: false, error: 'Children 13 and over sign up themselves as teammates.' };
  }
  const parsed = NewChild.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? 'Check your child’s details.' };
  }
  return { ok: true, data: parsed.data };
};
