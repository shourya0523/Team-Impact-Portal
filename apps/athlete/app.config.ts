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
 *
 * Push notifications (expo-notifications) need the EAS project id for the phone's Expo push token.
 * `eas init` writes it into app.json (`extra.eas.projectId`); `EAS_PROJECT_ID` sets it otherwise.
 * Without either the app simply doesn't register for push.
 *
 * `ATHLETE_WEB_BASE_URL` serves the web build under a path, e.g. `/app` on the demo host, beside
 * the portal (docs/demo-mode-plan.md, `.do/demo.yaml`). Unset, it's served from the root.
 */
export default ({ config }: ConfigContext): ExpoConfig => {
  const host = process.env.ATHLETE_APP_LINK_HOST?.trim();
  const projectId = process.env.EAS_PROJECT_ID?.trim();
  const webBase = process.env.ATHLETE_WEB_BASE_URL?.trim();
  const withProject: ExpoConfig = webBase
    ? { ...(config as ExpoConfig), experiments: { ...config.experiments, baseUrl: webBase } }
    : (config as ExpoConfig);
  const base: ExpoConfig =
    projectId && !withProject.extra?.eas?.projectId
      ? {
          ...withProject,
          extra: { ...withProject.extra, eas: { ...withProject.extra?.eas, projectId } },
        }
      : withProject;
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
