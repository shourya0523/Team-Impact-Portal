/** Set per build; the default reaches a local API from web and the iOS simulator. */
export const API_URL = process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:3000';

/**
 * Which sign-in the app uses, set per build with `EXPO_PUBLIC_AUTH`: `real` is Better Auth email
 * and password against the real API; anything else (the default) is the mock API's dev sign-in,
 * so `pnpm dev:mock` is unchanged. Expo bakes the value in at bundle time.
 */
export const REAL_AUTH = process.env.EXPO_PUBLIC_AUTH === 'real';
