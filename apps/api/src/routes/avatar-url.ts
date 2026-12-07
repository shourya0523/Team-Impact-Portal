/**
 * Where a stored profile picture may come from. The only writer of `users.image` is social
 * sign-up (identity/auth.ts drops it from email sign-up): Google's ID-token `picture`, served from
 * `lh3.googleusercontent.com` and its siblings. Sign in with Apple gives no picture. Card photos
 * and children's photos are media rows (`mediaUrl`), never `users.image`.
 */
const PICTURE_HOSTS = ['googleusercontent.com'];

const isPictureHost = (hostname: string) =>
  PICTURE_HOSTS.some((h) => hostname === h || hostname.endsWith(`.${h}`));

/**
 * A stored `users.image` as the `avatarUrl` people see: an https link on a provider's picture host,
 * or null. Anything else (an email sign-up's image from before that was blocked, a link elsewhere,
 * a non-link) is never shown: it would be an unscreened picture, or leak viewers' IPs to its server.
 */
export const avatarUrlOf = (image: string | null | undefined): string | null => {
  if (!image || !URL.canParse(image)) return null;
  const url = new URL(image);
  const ok =
    url.protocol === 'https:' && !url.username && !url.password && isPictureHost(url.hostname);
  return ok ? image : null;
};
