// Migration 0017 (post photos as upload references) over live data: before it, a photo post kept
// its upload's id in `payload->>'imageMediaId'`. Runs on PGlite (or the test Postgres when
// TEST_DATABASE_URL is set): down to 0016, old-shape rows in, up again.
import { readFileSync } from 'node:fs';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDb, DB_TIMEOUT_MS, type TestDb } from '../test/db';

const read = (path: string) =>
  readFileSync(new URL(`../../drizzle/${path}`, import.meta.url), 'utf8');
const UP = read('0017_post_image_media.sql');
const DOWN = read('down/0017_post_image_media.sql');

let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
}, DB_TIMEOUT_MS);
afterAll(() => t?.close());

const exec = (text: string) => t.db.execute(sql.raw(text));
const up = async () => {
  for (const statement of UP.split('--> statement-breakpoint')) await exec(statement);
};
// Down files are plain `;`-ended statements, run one at a time like `db:rollback` runs them.
const down = async () => {
  const statements = DOWN.split('\n')
    .filter((line) => !line.trimStart().startsWith('--'))
    .join('\n')
    .split(/;\s*$/m)
    .map((s) => s.trim())
    .filter(Boolean);
  for (const statement of statements) await exec(statement);
};

const U = (n: number) => `00000000-0000-4000-8000-0000000000${String(n).padStart(2, '0')}`;
const M = (n: number) => `00000000-0000-4000-8000-0000000d00${String(n).padStart(2, '0')}`;
const P = (n: number) => `00000000-0000-4000-8000-0000000e00${String(n).padStart(2, '0')}`;
const COMMUNITY = '00000000-0000-4000-8000-0000000c0001';
const at = (minute: number) => `'2026-10-01T12:${String(minute).padStart(2, '0')}:00Z'`;

const user = (n: number) =>
  exec(
    `insert into users (id, email, first_name, last_name, user_type, dob)
     values ('${U(n)}', 'u${n}@example.com', 'U', '${n}', 'athlete', '2000-01-01')`,
  );
const upload = (n: number, owner: number, purpose = 'post_image', status = 'ready') =>
  exec(
    `insert into media (id, owner_user_id, purpose, status, storage_key, final_key, mime_type, size_bytes)
     values ('${M(n)}', '${U(owner)}', '${purpose}', '${status}', 'up/${n}', 'files/${n}', 'image/jpeg', 10)`,
  );
/** A post the way the code before 0017 wrote it: the upload id only in the payload. */
const legacyPost = (n: number, author: number, imageMediaId: string | null, minute = n) =>
  exec(
    `insert into posts (id, author_id, community_id, type, payload, status, created_at)
     values ('${P(n)}', '${U(author)}', '${COMMUNITY}', '${imageMediaId ? 'photo' : 'text'}',
       '${JSON.stringify({ kind: 'post', text: `post ${n}`, imageMediaId, official: false })}',
       'approved', ${at(minute)})`,
  );

const linkedPhotos = () =>
  t.rows(
    sql.raw(
      'select post_id, media_id, position, content_hash from post_images order by post_id, position',
    ),
  );

const link = (post: number, media: number, position: number, hash: string | null = null) =>
  exec(`insert into post_images (post_id, media_id, position, content_hash)
    values ('${P(post)}', '${M(media)}', ${position}, ${hash === null ? 'null' : `'${hash}'`})`);

describe('migration 0017: post photos', () => {
  it('links legacy photo posts to their uploads, skipping anything that cannot be theirs', async () => {
    await down();
    await user(1);
    await user(2);
    await exec(
      `insert into communities (id, kind, name) values ('${COMMUNITY}', 'interest', 'Run')`,
    );

    await upload(1, 1); // an ordinary photo post
    await upload(2, 1); // on two posts (legacy duplicate): only the oldest keeps it
    await upload(3, 2); // someone else's upload on user 1's post
    await upload(4, 1, 'child_photo'); // not a post photo
    await upload(5, 1, 'post_image', 'taken_down'); // staff took it down
    await legacyPost(1, 1, M(1));
    await legacyPost(2, 1, M(2), 30);
    await legacyPost(3, 1, M(2), 10); // older than post 2
    await legacyPost(4, 1, M(3));
    await legacyPost(5, 1, M(4));
    await legacyPost(6, 1, M(5));
    await legacyPost(7, 1, M(99)); // dangling: no such upload
    await legacyPost(8, 1, 'not-a-uuid'); // garbage
    await legacyPost(9, 1, null); // no photo

    await up();

    const columns = await t.rows(
      sql.raw(`select column_name from information_schema.columns
      where table_schema = 'public' and table_name = 'post_images' order by ordinal_position`),
    );
    expect(columns.map((column) => column.column_name)).toEqual([
      'post_id',
      'media_id',
      'position',
      'content_hash',
    ]);
    const rows = await linkedPhotos();
    expect(rows).toEqual([
      { post_id: P(1), media_id: M(1), position: 0, content_hash: null },
      { post_id: P(3), media_id: M(2), position: 0, content_hash: null },
    ]);
  });

  it('puts linked photos back in the payload when rolled back, and up again links them again', async () => {
    // Where the last test left it: 0017 applied, posts 1 and 3 linked.
    await exec(`update posts set payload = payload - 'imageMediaId' where id = '${P(1)}'`);
    await down();
    const rows = await t.rows(
      sql.raw(`select id, payload->>'imageMediaId' as media from posts order by id`),
    );
    // Post 1 had lost its payload id (as posts made after 0017 never have one): it comes back.
    expect(rows.slice(0, 3)).toEqual([
      { id: P(1), media: M(1) },
      { id: P(2), media: M(2) },
      { id: P(3), media: M(2) },
    ]);
    await up();
    expect(await linkedPhotos()).toEqual([
      { post_id: P(1), media_id: M(1), position: 0, content_hash: null },
      { post_id: P(3), media_id: M(2), position: 0, content_hash: null },
    ]);
  });

  it('enforces unique uploads, unique hashes per post and the position range', async () => {
    await expect(link(2, 1, 0)).rejects.toMatchObject({
      cause: { code: '23505' },
    });
    await upload(6, 1);
    await upload(7, 1);
    await upload(8, 1);
    await link(1, 6, 1);
    await link(1, 7, 2, 'hash');
    await expect(link(1, 8, 3, 'hash')).rejects.toMatchObject({ cause: { code: '23505' } });
    await expect(link(1, 8, 2)).rejects.toMatchObject({ cause: { code: '23505' } });
    await expect(link(1, 8, 6)).rejects.toMatchObject({ cause: { code: '23514' } });
    await link(3, 8, 1, 'hash');
    expect(await linkedPhotos()).toContainEqual({
      post_id: P(1),
      media_id: M(6),
      position: 1,
      content_hash: null,
    });
  });

  it('applies to an empty database too', async () => {
    await exec('delete from posts');
    await down();
    await up();
    const [row] = await t.rows(sql.raw(`select count(*)::int as n from posts`));
    expect(row!.n).toBe(0);
  });
});
