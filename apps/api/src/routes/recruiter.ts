import type { ZodApp } from '../zod';
import type { RealRouteDeps } from './deps';

/**
 * Real routes for this area (migration phase 7, docs/real-api-migration.md): athlete search, identity search (flagged, logged), cards.
 * Twin of `src/mock/routes/recruiter.ts`: same paths, contracts, status codes and messages.
 *
 * Not ported yet, so it registers nothing and these paths answer 404 on the real API. To port:
 * add the routes here (guards from `deps.guards`, paging from `./context`), then switch the
 * area on in `src/test/ported.ts` so its tests also run on the database (src/test/README.md).
 */
export const registerRecruiterRoutes = (app: ZodApp, deps: RealRouteDeps): void => {
  void app;
  void deps;
};
