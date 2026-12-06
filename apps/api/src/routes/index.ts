import type { ZodApp } from '../zod';
import { registerCardRoutes } from './cards';
import { registerCommunityRoutes } from './communities';
import { registerCommunityCreateRoutes } from './community-create';
import { registerCommunityMemberRoutes } from './community-members';
import type { RealRouteDeps, RegisterArea } from './deps';
import { registerEventRoutes } from './events';
import { registerJoinRoutes } from './join';
import { registerListRoutes } from './lists';
import { registerNotificationRoutes } from './notifications';
import { registerPeopleRoutes } from './people';
import { registerPostRoutes } from './posts';
import { registerProfileRoutes } from './profiles';
import { registerRecruiterRoutes } from './recruiter';
import { registerSafetyRoutes } from './safety';
import { registerSessionRoutes } from './session';
import { registerSignupRoutes } from './signup';
import { registerStaffRoutes } from './staff';
import { registerStaffAdminRoutes } from './staff-admin';
import { registerStaffToolsRoutes } from './staff-tools';
import { registerTeamRoutes } from './team';
import { registerUploadRoutes } from './uploads';

export type { RealRouteDeps, RegisterArea } from './deps';

/**
 * Every area of the real (database) API, one module each, named like its mock twin in
 * `src/mock/routes`. The plan and order are in docs/real-api-migration.md.
 *
 * This list is complete: porting an area means filling in its own `routes/<area>.ts`, never
 * editing this file or `app.ts`. An area that isn't ported yet registers nothing, so its paths
 * answer 404 on the real API, as before. `routes/media.ts` (uploads and media) and `POST /events`
 * are registered by `app.ts` itself and predate this list.
 */
export const REAL_AREAS = {
  session: registerSessionRoutes,
  signup: registerSignupRoutes,
  join: registerJoinRoutes,
  team: registerTeamRoutes,
  profiles: registerProfileRoutes,
  people: registerPeopleRoutes,
  cards: registerCardRoutes,
  uploads: registerUploadRoutes,
  communities: registerCommunityRoutes,
  'community-create': registerCommunityCreateRoutes,
  'community-members': registerCommunityMemberRoutes,
  posts: registerPostRoutes,
  events: registerEventRoutes,
  notifications: registerNotificationRoutes,
  recruiter: registerRecruiterRoutes,
  lists: registerListRoutes,
  staff: registerStaffRoutes,
  'staff-admin': registerStaffAdminRoutes,
  'staff-tools': registerStaffToolsRoutes,
  safety: registerSafetyRoutes,
} as const satisfies Record<string, RegisterArea>;

/** An area's name: its file in `src/routes` and its switch in `src/test/ported.ts`. */
export type Area = keyof typeof REAL_AREAS;

/** Registers every area's real routes. Called once by `app.ts` when the API runs on the database. */
export const registerRealRoutes = async (app: ZodApp, deps: RealRouteDeps) => {
  for (const register of Object.values(REAL_AREAS)) await register(app, deps);
};
