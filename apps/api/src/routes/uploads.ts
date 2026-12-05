import type { ZodApp } from '../zod';
import type { RealRouteDeps } from './deps';

/**
 * Real routes for this area (migration phase 3, docs/real-api-migration.md): uploads and media.
 * Twin of `src/mock/routes/uploads.ts`.
 *
 * Deliberately registers nothing: `POST /uploads`, `POST /uploads/:id/complete`, `GET /media/:id`
 * and `POST /staff/media/:id/takedown` already live in `routes/media.ts` (registered by `app.ts`
 * when a bucket is configured), and a path has one implementation. That module covers what the
 * mock's `uploads.ts` does with the same paths, bodies, status codes and messages. What a client
 * can notice is listed in docs/real-api-migration.md ("Uploads: mock and real"). What both
 * backends share is tested in `src/test/uploads.test.ts`.
 */
export const registerUploadRoutes = (app: ZodApp, deps: RealRouteDeps): void => {
  void app;
  void deps;
};
