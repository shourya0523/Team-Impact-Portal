// shapePosts takes comment counts the caller already has (the feed ranks on them) instead of
// counting again, and counts only the posts it wasn't given.
import { inArray, sql } from 'drizzle-orm';
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { Actor, UserSummary } from '@team-impact/contracts';
import * as schema from '../db/schema';
import { fixtureRows } from '../db/seed/fixtures';
import { USERS } from '../mock/fixtures';
import type { Viewer } from '../routes/context';
import { createTestDb, DB_TIMEOUT_MS, type TestDb } from '../test/db';
import { type AuthorFacts, commentCounts, type Ctx, shapePosts } from './rows';

let testDb: TestDb;
beforeAll(async () => {
  testDb = await createTestDb();
  await testDb.seed(fixtureRows());
}, DB_TIMEOUT_MS);
afterAll(async () => testDb?.close());

it('uses the comment counts it is given, and counts only the posts it wasn’t', async () => {
  const { db } = testDb;
  const ctx = {
    db,
    viewer: { id: USERS.jordan.id } as Viewer,
    actor: {} as Actor,
    flags: { identitySearch: true },
    apiUrl: 'http://localhost:3000',
  } satisfies Ctx;
  // Two posts that have approved comments in the fixtures.
  const commented = await db
    .selectDistinct({ postId: schema.comments.postId })
    .from(schema.comments)
    .where(sql`${schema.comments.status} = 'approved'`)
    .limit(2);
  expect(commented).toHaveLength(2);
  const rows = await db
    .select()
    .from(schema.posts)
    .where(
      inArray(
        schema.posts.id,
        commented.map((c) => c.postId),
      ),
    );
  const places = await db.select().from(schema.communities);
  const communityOf = (id: string) => places.find((c) => c.id === id)!;
  const authors = new Map(
    rows.map((p) => [p.authorId, { summary: { id: p.authorId } as UserSummary } as AuthorFacts]),
  );
  const [given, notGiven] = rows as [(typeof rows)[0], (typeof rows)[0]];
  const real = await commentCounts(db, rows, communityOf);
  expect(real.get(notGiven.id)).toBeGreaterThan(0);

  // A count the database doesn't have: only a passed-in count can produce it.
  const shaped = await shapePosts(ctx, rows, communityOf, authors, new Map([[given.id, 99]]));
  const countOf = (id: string) => shaped.find((p) => p.id === id)!.commentCount;
  expect(countOf(given.id)).toBe(99);
  expect(countOf(notGiven.id)).toBe(real.get(notGiven.id));
});
