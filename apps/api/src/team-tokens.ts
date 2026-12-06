import { createHash, randomBytes } from 'node:crypto';
import { QR_SHORT_CODE_ALPHABET } from '@team-impact/contracts';

/**
 * The secrets behind team QR codes and coach invites, shared by the mock and the real routes. A
 * QR token is shown to the team's coaches; an invite token goes out once, in the invite email, and
 * only its hash is stored.
 */

/** A QR code's token or an invite's link token: 24 random bytes, URL-safe. */
export const newToken = () => randomBytes(24).toString('base64url');

/** Invites store only this hash; the raw token exists only in the emailed link (data model: token_hash). */
export const hashInviteToken = (token: string) => createHash('sha256').update(token).digest('hex');

/**
 * What the invite email links to: the athlete app's `/invite/[token]` screen at `athleteAppUrl`
 * (`ATHLETE_APP_URL`). An https link opens from any mail client, like the auth emails: on the web
 * it is the app's Expo Router path, and on a phone with the app installed the universal / app link
 * opens it there (`apps/athlete/app.config.ts`). `teamimpact://invite/<token>` opens the same
 * screen too.
 */
export const inviteLink = (athleteAppUrl: string, token: string) =>
  `${athleteAppUrl.replace(/\/+$/, '')}/invite/${token}`;

/** An 8-character code a coach reads out, from the alphabet with no look-alikes. */
export const randomShortCode = () =>
  Array.from(randomBytes(8), (b) => QR_SHORT_CODE_ALPHABET[b % QR_SHORT_CODE_ALPHABET.length]).join(
    '',
  );

/** A short code not in `taken`. */
export const newShortCode = (taken: Set<string>) => {
  for (;;) {
    const code = randomShortCode();
    if (!taken.has(code)) return code;
  }
};
