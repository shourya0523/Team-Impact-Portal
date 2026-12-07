import type { ResumeReaderConfig } from '../../resume';
import type { ZodApp } from '../../zod';
import type { MockWorld } from '../world';
import { registerCommunityCreateRoutes } from './community-create';
import { registerCardRoutes } from './cards';
import { registerCommunityRoutes } from './communities';
import { registerCommunityMemberRoutes } from './community-members';
import { withOrigin } from '../origin';
import { guards } from './context';
import { registerDevRoutes } from './dev';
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
import { registerStaffAdminRoutes } from './staff-admin';
import { registerSignupRoutes } from './signup';
import { registerStaffRoutes } from './staff';
import { registerStaffToolsRoutes } from './staff-tools';
import { registerTeamRoutes } from './team';
import { registerTrackingRoutes } from './tracking';
import { registerUploadRoutes } from './uploads';

/**
 * Every route the clients need for the shells, on fixture data (MOCK_API=1). Paths and shapes are
 * the ones the real API will serve, so swapping mocks for the database changes no client code.
 * One file per product area.
 */
export interface MockRouteOptions {
  /** How uploaded resumes are read (OCR sidecar, optional LLM). */
  resume?: ResumeReaderConfig;
}

export const registerMockRoutes = (
  app: ZodApp,
  world: MockWorld,
  options: MockRouteOptions = {},
) => {
  const g = guards(world);
  // Links to stored files are built from the origin each request came in on (../origin.ts).
  app.addHook('onRequest', (request, _reply, done) => withOrigin(request, done));
  for (const register of [
    registerSessionRoutes,
    registerCommunityRoutes,
    registerJoinRoutes,
    registerRecruiterRoutes,
    registerStaffRoutes,
    registerSafetyRoutes,
    registerStaffAdminRoutes,
    registerListRoutes,
    registerTeamRoutes,
    registerSignupRoutes,
    registerPostRoutes,
    registerEventRoutes,
    registerCommunityCreateRoutes,
    registerNotificationRoutes,
    registerProfileRoutes,
    (a: ZodApp, w: MockWorld, gg: typeof g) => registerCardRoutes(a, w, gg, options.resume),
    registerCommunityMemberRoutes,
    registerPeopleRoutes,
    registerStaffToolsRoutes,
    registerTrackingRoutes,
    registerUploadRoutes,
  ]) {
    register(app, world, g);
  }
  // `/dev/outbox` hands out invite links without sign-in, so only when asked for (DEV_OUTBOX=1,
  // which env.ts refuses in production).
  if (world.devOutbox) registerDevRoutes(app, world);
};
