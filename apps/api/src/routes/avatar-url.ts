import { z } from 'zod';

/** What `UserSummary.avatarUrl` accepts (`z.url()`), narrowed to web links. */
const WebUrl = z.url({ protocol: /^https?$/ });

/**
 * A stored `users.image` as the `avatarUrl` people see: an http(s) link, or null. The only images
 * stored are a provider's picture at social sign-up (identity/auth.ts drops any other), but a bad
 * value must never reach a client nor fail a response's schema check, so anything else is null.
 */
export const avatarUrlOf = (image: string | null | undefined): string | null =>
  image && WebUrl.safeParse(image).success ? image : null;
