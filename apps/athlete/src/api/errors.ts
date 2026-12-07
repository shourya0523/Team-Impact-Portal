import { ApiRequestError } from './client';

const OFFLINE = 'You seem to be offline. Check your connection and try again.';
const SERVER = 'Something went wrong on our side. Try again in a moment.';
const VALIDATION = 'Check what you entered and try again.';

/** Default schema-library wording ("Too small: expected string…", "Invalid ISO date"), not for people. */
export const isRawSchemaText = (message: string): boolean =>
  /^(Too (small|big)|Invalid|Expected)\b/.test(message);

/**
 * A failed request in words for people. Validation errors carry the field's own message in
 * `issues[0]`; other 4xx messages already read plainly ("No such community"), so they pass
 * through; `fetch` failing to connect throws a bare `TypeError` ("Failed to fetch", "Network
 * request failed"); anything else (a 5xx, a response that isn't JSON) gets a generic line rather
 * than a stack-trace word.
 */
export const describeError = (error: unknown): string => {
  if (error instanceof ApiRequestError) {
    if (error.status >= 500) return SERVER;
    const issue = error.body.error.issues?.[0]?.message;
    if (issue) return isRawSchemaText(issue) ? VALIDATION : issue;
    if (
      error.body.error.code === 'validation_error' ||
      error.message === 'Request validation failed'
    ) {
      return VALIDATION;
    }
    return error.message;
  }
  if (error instanceof TypeError) return OFFLINE;
  return SERVER;
};

/** The API says it doesn't exist, or that you may not know it does (removed, hidden from you). */
export const isNotFound = (error: unknown) =>
  error instanceof ApiRequestError && error.status === 404;
