// =============================================================================================
// Ranked feed pages on the database: the home feed (and its chips) and a community's own feed.
// Ranking and cursors are the mock's (`src/feed/ranking.ts`); this adds a bounded window so a page
// never scores every post ever written. Design (docs/real-api-migration.md, "Feed cursor"):
//
//   1. The first page takes the newest RANK_WINDOW visible-candidate posts (newest by
//      created_at, id). The oldest of them is the window's `floor`, fixed in the cursor.
//   2. Every page of the run re-ranks the posts at or above the floor (new ones included) as of the
//      first page's time (`asOf`) and continues strictly after the last (score, id) it returned.
//   3. Past the window, older posts follow newest first, by (created_at, id) keyset (`tail`).
//
// So a run of pages never repeats or skips a post, posts arriving mid-run land in the ranked part,
// and each page costs one window query, not the whole history. Feeds with fewer posts than the
// window have no floor and behave exactly like the mock.
// =============================================================================================
import { and, eq, inArray, isNull, or, type SQL, sql } from 'drizzle-orm';
import type { Post } from '@team-impact/contracts';
import { posts, users } from '../db/schema';
import {
  decodeFeedCursor,
  encodeFeedCursor,
  type FeedCursor,
  heuristic,
  keyed,
  PILOT_RANKING,
  rankedAfter,
  type WindowKey,
} from '../feed/ranking';
import { INVALID_CURSOR } from '../routes/paginate';
import { httpError } from '../zod';
import {
  type AuthorFacts,
  authorFactsOf,
  commentCounts,
  type Ctx,
  moderationOf,
  payloadOf,
  type PostRow,
  readsItem,
  reportedBy,
  type Seen,
  shapePosts,
} from './rows';

/** How many of the newest posts a run of pages ranks; older ones follow newest first. */
export const RANK_WINDOW = 500;

const keyOf = sql<string>`to_char(${posts.createdAt} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') || '|' || ${posts.id}::text`;
const splitKey = (k: string): WindowKey => {
  const [at, id] = k.split('|');
  return { at: at!, id: id! };
};
const atOrAbove = (k: WindowKey) =>
  sql`(${posts.createdAt}, ${posts.id}) >= (${k.at}::timestamptz, ${k.id}::uuid)`;
const below = (k: WindowKey) =>
  sql`(${posts.createdAt}, ${posts.id}) < (${k.at}::timestamptz, ${k.id}::uuid)`;

/**
 * Candidate posts in `communities`: those whose moderation and author let the query decide
 * (approved, or the viewer's own held ones; live authors), newest first. Blocks, reports, teens and
 * suspensions are then decided in code by the shared rules (`readsItem`).
 */
const candidates = (ctx: Ctx, communityIds: string[], where: SQL | undefined, limit?: number) => {
  const q = ctx.db
    .select({ post: posts, key: keyOf })
    .from(posts)
    .innerJoin(users, eq(users.id, posts.authorId))
    .where(
      and(
        inArray(posts.communityId, communityIds),
        isNull(users.deletedAt),
        or(
          eq(posts.status, 'approved'),
          and(eq(posts.status, 'pending'), eq(posts.authorId, ctx.viewer.id)),
        ),
        where,
      ),
    )
    .orderBy(sql`${posts.createdAt} desc`, sql`${posts.id} desc`);
  return limit === undefined ? q : q.limit(limit);
};

/** The rows among `rows` the viewer reads (one batch of author facts and reports). */
const readable = async (
  ctx: Ctx,
  rows: { post: PostRow; key: string }[],
  inFeed: Map<string, Seen>,
) => {
  const [authors, reported] = await Promise.all([
    authorFactsOf(
      ctx,
      rows.map((r) => r.post.authorId),
    ),
    reportedBy(
      ctx.db,
      ctx.viewer.id,
      rows.map((r) => r.post.id),
    ),
  ]);
  const visible = rows.filter(({ post: p }) =>
    readsItem(
      ctx,
      { ...p, moderation: moderationOf(p.status), official: payloadOf(p).official },
      inFeed.get(p.communityId)!.row,
      authors,
      reported,
    ),
  );
  return { visible, authors };
};

/** Up to `want` readable posts strictly below `after`, newest first, and whether more follow. */
const tailAfter = async (ctx: Ctx, inFeed: Map<string, Seen>, after: WindowKey, want: number) => {
  const out: { post: PostRow; key: string }[] = [];
  let authors = new Map<string, AuthorFacts>();
  let cursor = after;
  // Fetch in batches until the page (plus one, to know there's more) is full or the feed ends.
  for (;;) {
    const batch = await candidates(ctx, [...inFeed.keys()], below(cursor), want + 1);
    const seen = await readable(ctx, batch, inFeed);
    out.push(...seen.visible);
    authors = new Map([...authors, ...seen.authors]);
    if (out.length > want || batch.length < want + 1) break;
    cursor = splitKey(batch.at(-1)!.key);
  }
  return { rows: out.slice(0, want), more: out.length > want, authors };
};

export interface FeedRequest {
  /** `home`, `home:<scope>`, or the community's id: the cursor is bound to it. */
  feed: string;
  cursor?: string;
  limit: number;
}

/**
 * One page of the posts the viewer reads in `inFeed` (communities they read, already narrowed to
 * a chip or one community). 400 for a cursor that isn't valid for this feed, even when `inFeed` is
 * empty, as on the mock.
 */
export const feedPage = async (
  ctx: Ctx,
  inFeed: Map<string, Seen>,
  { feed, cursor, limit }: FeedRequest,
): Promise<{ items: Post[]; nextCursor: string | null }> => {
  let c: FeedCursor | null = null;
  if (cursor !== undefined) {
    c = decodeFeedCursor(cursor, feed);
    if (!c) throw httpError(400, INVALID_CURSOR);
  }
  if (!inFeed.size) return { items: [], nextCursor: null };
  const asOf = c?.asOf ?? new Date().toISOString();
  const communityOf = (id: string) => inFeed.get(id)!.row;
  const shape = (
    rows: PostRow[],
    authors: Map<string, AuthorFacts>,
    known?: ReadonlyMap<string, number>,
  ) => shapePosts(ctx, rows, communityOf, authors, known);

  // Past the window: newest first.
  if (c && 'tail' in c) {
    const tail = await tailAfter(ctx, inFeed, c.tail, limit);
    const last = tail.rows.at(-1);
    return {
      items: await shape(
        tail.rows.map((r) => r.post),
        tail.authors,
      ),
      nextCursor:
        tail.more && last
          ? encodeFeedCursor({ v: 1, feed, asOf, floor: c.floor, tail: splitKey(last.key) })
          : null,
    };
  }

  // The ranked window: fixed on the first page, everything at or above its floor after that.
  let floor = c?.floor;
  let rows: { post: PostRow; key: string }[];
  if (c) {
    rows = await candidates(ctx, [...inFeed.keys()], floor ? atOrAbove(floor) : undefined);
  } else {
    const newest = await candidates(ctx, [...inFeed.keys()], undefined, RANK_WINDOW + 1);
    rows = newest.slice(0, RANK_WINDOW);
    if (newest.length > RANK_WINDOW) floor = splitKey(rows.at(-1)!.key);
  }
  const { visible, authors } = await readable(ctx, rows, inFeed);
  const counts = await commentCounts(
    ctx.db,
    visible.map((r) => r.post),
    communityOf,
  );
  const scorer = heuristic(PILOT_RANKING, (postId) => counts.get(postId) ?? 0);
  // Every ranked post's count, zeros included, so shaping the page doesn't count them again.
  const known = new Map(visible.map((r) => [r.post.id, counts.get(r.post.id) ?? 0]));
  const ranked = keyed(
    visible.map((r) => ({
      id: r.post.id,
      createdAt: r.post.createdAt.toISOString(),
      likeCount: r.post.likeCount,
      row: r.post,
    })),
    (p) => communityOf(p.row.communityId),
    scorer,
    asOf,
  );
  const after = c && 'after' in c ? c.after : undefined;
  const { page, more } = rankedAfter(ranked, after, limit);
  const last = page.at(-1);
  const items = page.map(({ p }) => p.row);

  if (more && last) {
    return {
      items: await shape(items, authors, known),
      nextCursor: encodeFeedCursor({
        v: 1,
        feed,
        asOf,
        after: last.key,
        ...(floor ? { floor } : {}),
      }),
    };
  }
  if (!floor) return { items: await shape(items, authors, known), nextCursor: null };

  // The window is used up: fill the page from the tail, newest first.
  const tail = await tailAfter(ctx, inFeed, floor, limit - items.length);
  const lastTail = tail.rows.at(-1);
  const all = new Map([...authors, ...tail.authors]);
  return {
    items: await shape([...items, ...tail.rows.map((r) => r.post)], all, known),
    nextCursor: tail.more
      ? encodeFeedCursor({
          v: 1,
          feed,
          asOf,
          floor,
          tail: lastTail ? splitKey(lastTail.key) : floor,
        })
      : null,
  };
};
