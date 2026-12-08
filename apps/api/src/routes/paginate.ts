// =============================================================================================
// Keyset pagination for the real routes: newest first over (created_at, id), with an opaque
// cursor. The contract is the mock's (`Page` in contracts: `{ items, nextCursor }`, `limit` 1–100,
// default 20); only the cursor's meaning changes (the mock's is an array offset).
//
//   return paginate({
//     createdAt: posts.createdAt,
//     id: posts.id,
//     ...request.query, // { cursor?, limit? }
//     fetch: ({ where, orderBy, limit, cursorKey }) =>
//       db
//         .select({ post: posts, cursorKey })
//         .from(posts)
//         .where(and(eq(posts.communityId, id), where))
//         .orderBy(...orderBy)
//         .limit(limit),
//     map: (row) => toPost(row.post),
//   });
//
// `cursorKey` must be selected as `cursorKey`: it carries the row's exact timestamp
// (microseconds, which a JS Date would lose) so the next page starts exactly after it.
// The cursor is base64url text; clients must treat it as opaque. A cursor this code didn't make
// answers 400 with the mock's message.
// =============================================================================================
import { type SQL, sql } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import { httpError } from '../zod';

export interface PageQuery {
  cursor?: string;
  limit?: number;
}

export interface Page<T> {
  items: T[];
  nextCursor: string | null;
}

export interface KeysetFetch {
  /** Rows after the cursor; undefined on the first page. AND it into your own filters. */
  where: SQL | undefined;
  /** `created_at desc, id desc`. */
  orderBy: [SQL, SQL];
  /** One more than the page size, so the helper knows whether there is a next page. */
  limit: number;
  /** Select it as `cursorKey`. */
  cursorKey: SQL<string>;
}

export const INVALID_CURSOR = 'Invalid cursor. Start again from the first page.';
const DEFAULT_LIMIT = 20;

const TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Whether `value` is a UUID: the cursor of a deck, which pages by athlete id. */
export const isUuid = (value: string) => UUID.test(value);

export const encodeCursor = (key: string) => Buffer.from(key, 'utf8').toString('base64url');

/** The (timestamp, id) a cursor names, or throws 400. */
export const decodeCursor = (cursor: string): { at: string; id: string } => {
  const [at, id, ...rest] = Buffer.from(cursor, 'base64url').toString('utf8').split('|');
  if (rest.length || !at || !id || !TIMESTAMP.test(at) || !UUID.test(id)) {
    throw httpError(400, INVALID_CURSOR);
  }
  return { at, id };
};

/** The pieces of a keyset query over `createdAt` and `id`, newest first. */
export const keyset = (
  columns: { createdAt: AnyPgColumn; id: AnyPgColumn },
  { cursor, limit = DEFAULT_LIMIT }: PageQuery,
): KeysetFetch => {
  const { createdAt, id } = columns;
  const after = cursor ? decodeCursor(cursor) : null;
  return {
    where: after
      ? sql`(${createdAt}, ${id}) < (${after.at}::timestamptz, ${after.id}::uuid)`
      : undefined,
    orderBy: [sql`${createdAt} desc`, sql`${id} desc`],
    limit: limit + 1,
    cursorKey: sql<string>`to_char(${createdAt} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') || '|' || ${id}::text`,
  };
};

/**
 * One page, newest first: runs `fetch` with the keyset pieces, then trims the extra row and makes
 * the next cursor. `map` shapes each row for the response (and drops `cursorKey`).
 */
export const paginate = async <Row extends { cursorKey: string }, Item>({
  createdAt,
  id,
  fetch,
  map,
  cursor,
  limit = DEFAULT_LIMIT,
}: {
  createdAt: AnyPgColumn;
  id: AnyPgColumn;
  fetch: (k: KeysetFetch) => Promise<Row[]>;
  map: (row: Row) => Item;
} & PageQuery): Promise<Page<Item>> => {
  const rows = await fetch(keyset({ createdAt, id }, { cursor, limit }));
  const page = rows.slice(0, limit);
  const last = page.at(-1);
  return {
    items: page.map(map),
    nextCursor: rows.length > limit && last ? encodeCursor(last.cursorKey) : null,
  };
};
