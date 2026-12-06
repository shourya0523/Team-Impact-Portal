// A fresh, migrated database for tests that need the real schema and SQL (the mock API's tests
// don't). Thin wrapper over `createTestDb` (db.ts): an in-memory PGlite (Postgres 17, no server)
// unless `TEST_DATABASE_URL` names a local throwaway Postgres, as CI does.
import { createTestDb } from './db';

/**
 * A fresh, fully migrated database and a `close` for `afterAll`. `label` is kept for callers that
 * used to need a separate database name per parallel test file; every call is isolated now.
 */
export const freshTestDatabase = async (label?: string) => {
  void label;
  const { db, close } = await createTestDb();
  return { db, close };
};
