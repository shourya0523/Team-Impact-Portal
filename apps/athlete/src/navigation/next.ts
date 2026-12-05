import type { Href } from 'expo-router';

/**
 * Where to go after signing in or verifying (`?next=`): only a path inside the app (`/scan?code=…`,
 * `/invite/…`), never a URL somewhere else.
 */
export const safeNext = (next: string | undefined): Href | null =>
  next && next.startsWith('/') && !next.startsWith('//') ? (next as Href) : null;
