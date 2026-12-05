import type { ConfigContext, ExpoConfig } from 'expo/config';

/**
 * `app.json` plus the https links the API emails (coach invites:
 * `${ATHLETE_APP_URL}/invite/<token>`, built by `inviteLink` in `apps/api/src/team-tokens.ts`).
 *
 * Expo Router serves `src/app/invite/[token].tsx` for all three ways in:
 * - the web build, at `<host>/invite/<token>`;
 * - the custom scheme, `teamimpact://invite/<token>` (from `app.json`'s `scheme`);
 * - a universal link (iOS) or verified app link (Android) to `https://<host>/invite/<token>`, when
 *   the build sets `ATHLETE_APP_LINK_HOST` to the host part of the API's `ATHLETE_APP_URL` (for
 *   example `app.teamimpact.org`). That host must serve `/.well-known/apple-app-site-association`
 *   and `/.well-known/assetlinks.json` for the OS to hand the link to the app; without them, or
 *   without the variable, the link opens the web build instead.
 */
export default ({ config }: ConfigContext): ExpoConfig => {
  const host = process.env.ATHLETE_APP_LINK_HOST?.trim();
  const base = config as ExpoConfig;
  if (!host) return base;
  return {
    ...base,
    ios: {
      ...base.ios,
      associatedDomains: [...(base.ios?.associatedDomains ?? []), `applinks:${host}`],
    },
    android: {
      ...base.android,
      intentFilters: [
        ...(base.android?.intentFilters ?? []),
        {
          action: 'VIEW',
          autoVerify: true,
          data: [{ scheme: 'https', host, pathPrefix: '/invite' }],
          category: ['BROWSABLE', 'DEFAULT'],
        },
      ],
    },
  };
};
