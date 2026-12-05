import { z } from 'zod';
import { type CommunityKind, Timestamp } from '@team-impact/contracts';

/**
 * Feed order and paging (PRD §5, P6), shared by the mock (`src/mock/feed.ts`, `MockWorld`) and the
 * database routes (`src/community/feed.ts`). Pure: posts and communities come in as plain rows and
 * visibility is decided before anything reaches here, so ranking can change without touching who
 * sees what. The cursor design is written up in docs/real-api-migration.md ("Feed cursor").
 */

/** What ranking needs to know about a post. */
export interface RankablePost {
  id: string;
  /** ISO timestamp. */
  createdAt: string;
  /** Rallies. */
  likeCount: number;
}

/** What ranking needs to know about the post's community. */
export interface RankableCommunity {
  kind: CommunityKind;
  /** Interest and medical communities only. */
  private?: boolean;
}

/**
 * Scores order the feed (higher first). There are no hard tiers: "your team first" comes from the
 * team's community weight, so a fresh post elsewhere can overtake a stale team post (PRD §5 puts
 * community weight inside the ranking formula). `asOf` is when the run of pages was first asked
 * for, so time-based scores match on every page.
 */
export type Scorer = (p: RankablePost, c: RankableCommunity, asOf: string) => number;

/** Plain newest first, every community alike: the score is the post's own time. A baseline. */
export const byRecency: Scorer = (p) => Date.parse(p.createdAt);

/** The pilot heuristic's knobs (PRD §5: recency decay × community weight × engagement). */
export interface HeuristicParams {
  /** A post's recency halves every this many hours. */
  halfLifeHours: number;
  /** How many rallies one comment is worth. */
  commentWeight: number;
  /** Keeps a very popular post from dwarfing the rest: `log` is ln(1 + x), `sqrt` is √x. */
  damping: 'log' | 'sqrt';
  /** Per kind of community, 1 when left out. This is what puts the reader's team first. */
  communityWeight?: Partial<Record<CommunityKind, number>>;
  /** Extra weight for private communities, 1 when left out. */
  privateWeight?: number;
}

const HOUR = 3_600_000;

/**
 * recency × community weight × engagement, where recency = 0.5^(age / half-life) and engagement =
 * 1 + damp(rallies + commentWeight × comments). Engagement starts at 1, so a quiet new post still
 * scores. A post newer than `asOf` (made after the first page) counts as age 0. `commentsOf` gives
 * a post's approved, visible comment count.
 */
export const heuristic =
  (params: HeuristicParams, commentsOf: (postId: string) => number): Scorer =>
  (p, c, asOf) => {
    const ageHours = Math.max(0, (Date.parse(asOf) - Date.parse(p.createdAt)) / HOUR);
    const recency = 0.5 ** (ageHours / params.halfLifeHours);
    const weight =
      (params.communityWeight?.[c.kind] ?? 1) * (c.private ? (params.privateWeight ?? 1) : 1);
    const activity = p.likeCount + params.commentWeight * commentsOf(p.id);
    const damped = params.damping === 'log' ? Math.log1p(activity) : Math.sqrt(activity);
    return recency * weight * (1 + damped);
  };

/**
 * The pilot's ranking, tuned on seeded data (`pnpm --filter @team-impact/api feed:tune --sweep`
 * against the targets in `src/mock/tuning-report.ts`). Recency halves every 12 hours; a comment
 * counts as two rallies; team 4, other communities 1.5, Team Impact 1, so a quiet team post stays
 * above an equally quiet post elsewhere for 12 × log₂(4 / 1.5) ≈ 17 hours. Recorded in Notion
 * "Stack decisions"; the lead may still adjust it. A code constant, not a table: no route changes it.
 */
export const PILOT_RANKING: HeuristicParams = {
  halfLifeHours: 12,
  commentWeight: 2,
  damping: 'log',
  communityWeight: { team: 4, interest: 1.5, medical: 1.5, team_impact: 1 },
};

/** Where a post sits in feed order. Ids are unique, so no two posts share a key. */
export const SortKey = z.object({
  score: z.number(),
  id: z.string().min(1),
});
export type SortKey = z.infer<typeof SortKey>;

/** Plain string order: fixed-width ids sort correctly without a locale. */
const byString = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** Negative when `a` comes first: the higher score, then (a tie) the higher id. */
export const compareKeys = (a: SortKey, b: SortKey) => b.score - a.score || byString(b.id, a.id);

/** Each post with its key, in feed order. Scores are worked out once per post. */
export const keyed = <P extends RankablePost>(
  posts: readonly P[],
  communityOf: (p: P) => RankableCommunity,
  scorer: Scorer,
  asOf: string,
): { p: P; key: SortKey }[] =>
  posts
    .map((p) => ({ p, key: { score: scorer(p, communityOf(p), asOf), id: p.id } }))
    .sort((a, b) => compareKeys(a.key, b.key));

/** Posts in feed order, scored as of `asOf`. A total order, so a cursor knows where it stopped. */
export const rank = <P extends RankablePost>(
  posts: readonly P[],
  communityOf: (p: P) => RankableCommunity,
  scorer: Scorer = byRecency,
  asOf = new Date().toISOString(),
): P[] => keyed(posts, communityOf, scorer, asOf).map(({ p }) => p);

// Cursors -----------------------------------------------------------------------------------------

/** A post's place in plain newest-first order: its exact `created_at` (microseconds) and id. */
export const WindowKey = z.object({
  at: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/),
  id: z.uuid(),
});
export type WindowKey = z.infer<typeof WindowKey>;

const cursorBase = {
  v: z.literal(1),
  /** `home`, `home:<scope>`, or the community's id. A cursor only works on the feed that issued it. */
  feed: z.string().min(1),
  /** When the run of pages was first asked for: every page is scored as of this time. */
  asOf: Timestamp,
};

/**
 * Inside the ranked part: the key of the last post returned. `floor` (database only) is the oldest
 * post of the ranked window, fixed on the first page; the mock ranks everything and has none.
 */
const RankedCursor = z.object({ ...cursorBase, after: SortKey, floor: WindowKey.optional() });
/** Past the ranked window (database only): older posts newest first, after `tail`. */
const TailCursor = z.object({ ...cursorBase, floor: WindowKey, tail: WindowKey });

export const FeedCursor = z.union([TailCursor, RankedCursor]);
export type FeedCursor = z.infer<typeof FeedCursor>;
export type RankedFeedCursor = z.infer<typeof RankedCursor>;
export type TailFeedCursor = z.infer<typeof TailCursor>;

export const encodeFeedCursor = (c: FeedCursor) =>
  Buffer.from(JSON.stringify(c)).toString('base64url');

/**
 * The cursor, or null if it isn't one we issued for `feed` (garbage, edited, an old version, or
 * another feed's). Routes answer null with 400.
 */
export const decodeFeedCursor = (raw: string, feed: string): FeedCursor | null => {
  try {
    const parsed = FeedCursor.safeParse(JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')));
    return parsed.success && parsed.data.feed === feed ? parsed.data : null;
  } catch {
    return null;
  }
};

/**
 * The ranked posts strictly after `after` (all of them without one), at most `limit`, and whether
 * more ranked posts follow. Goes by key, not position, so posts added or removed between pages
 * never cause a repeat or a gap.
 */
export const rankedAfter = <P extends RankablePost>(
  ranked: readonly { p: P; key: SortKey }[],
  after: SortKey | undefined,
  limit: number,
) => {
  let start = after ? ranked.findIndex(({ key }) => compareKeys(key, after) > 0) : 0;
  if (start === -1) start = ranked.length;
  const page = ranked.slice(start, start + limit);
  return { page, more: start + limit < ranked.length };
};

export interface FeedPageRequest {
  /** `home`, or the community's id. A cursor only works on the feed that issued it. */
  feed: string;
  cursor?: string;
  limit: number;
  /** The request time; becomes the cursor's `asOf` on a first page. */
  now: string;
}

export interface FeedPage<P> {
  posts: P[];
  nextCursor: string | null;
  /** When this run of pages was first asked for (the first page's `now`). */
  asOf: string;
}

/**
 * One page of `posts` (visible to the reader, any order), with everything ranked: the posts
 * strictly after the cursor's last one, in feed order. The cursor is read first, so every page is
 * scored as of the first page's time. Returns null for a cursor that's invalid or from another
 * feed (400), or one from the database's windowed feed. The mock pages this way; the database
 * ranks a window and pages the rest newest first (`src/community/feed.ts`).
 */
export const pageOf = <P extends RankablePost>(
  posts: readonly P[],
  communityOf: (p: P) => RankableCommunity,
  { feed, cursor, limit, now }: FeedPageRequest,
  scorer: Scorer = byRecency,
): FeedPage<P> | null => {
  let c: FeedCursor | null = null;
  if (cursor !== undefined) {
    c = decodeFeedCursor(cursor, feed);
    if (!c || !('after' in c) || c.floor) return null;
  }
  const asOf = c?.asOf ?? now;
  const { page, more } = rankedAfter(keyed(posts, communityOf, scorer, asOf), c?.after, limit);
  const last = page.at(-1);
  return {
    posts: page.map(({ p }) => p),
    asOf,
    nextCursor: more && last ? encodeFeedCursor({ v: 1, feed, asOf, after: last.key }) : null,
  };
};
