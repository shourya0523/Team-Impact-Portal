import { HEALTH_TEXT_MESSAGE, mentionsHealth } from '@team-impact/contracts';
import { NAME_MAX } from './limits';

const MAX_BIO = 300;
const MIN_CHILD_AGE = 1;
const MAX_CHILD_AGE = 12;

export type ValidatedChildUpdate =
  | { ok: true; data: { firstName: string; age: number; bio: string | null } }
  | { ok: false; error: string };

/**
 * Client-side validation for a parent's child-profile edits, with plain messages instead of raw
 * schema errors. Children under 13 have profiles run by a parent; at 13+ they can have a teen
 * account of their own.
 */
export const validateChildProfile = (input: {
  firstName: string;
  age: string;
  bio: string;
}): ValidatedChildUpdate => {
  const firstName = input.firstName.trim();
  if (!firstName) {
    return { ok: false, error: 'Enter your child’s first name.' };
  }
  if (firstName.length > NAME_MAX) {
    return { ok: false, error: `Keep the first name to ${NAME_MAX} characters or fewer.` };
  }

  const rawAge = input.age.trim();
  if (!/^\d+$/.test(rawAge)) {
    return { ok: false, error: 'Enter a whole number from 1 to 12 for age.' };
  }
  const age = Number(rawAge);
  if (!Number.isSafeInteger(age) || age < MIN_CHILD_AGE) {
    return { ok: false, error: 'Enter a whole number from 1 to 12 for age.' };
  }
  if (age > MAX_CHILD_AGE) {
    return {
      ok: false,
      error:
        'Child profiles are for ages 1 to 12. From 13, they can sign up themselves with your agreement.',
    };
  }

  const trimmedBio = input.bio.trim();
  if (trimmedBio.length > MAX_BIO) {
    return { ok: false, error: `Keep interests to ${MAX_BIO} characters or fewer.` };
  }
  if (mentionsHealth(input.bio)) {
    return { ok: false, error: HEALTH_TEXT_MESSAGE };
  }

  return { ok: true, data: { firstName, age, bio: trimmedBio || null } };
};
