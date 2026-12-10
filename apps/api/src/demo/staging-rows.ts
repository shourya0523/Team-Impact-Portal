// =============================================================================================
// The sample data, made safe to load into staging (docs/deploy-demo.md).
//
// Staging sends real email and keeps normal sign-in, so the fixture world (`db/seed/fixtures.ts`)
// is changed on the way in:
//   - every email (accounts, card contact emails, coach invites) moves to @demo.invalid, which can
//     never receive mail, and company domains to <name>.demo.invalid;
//   - LinkedIn links are left out: linkedin.com/in/jordan-lee could be a real person's profile;
//   - no account gets a password (the seed's is public, in the repo): the persona picker is the
//     only way to become a sample person.
// Phone numbers stay: they're in the 555-01xx range, reserved for fiction.
// =============================================================================================
import { demoDomain, demoEmail } from '@team-impact/contracts';
import type { PgTable } from 'drizzle-orm/pg-core';
import * as schema from '../db/schema';
import { fixtureRows } from '../db/seed/fixtures';
import type { SeedRows } from '../db/seed/load';
import { withDemoContent } from './content';

type AnyRow = Record<string, unknown>;

const rewrite: [PgTable, (row: AnyRow) => AnyRow | null][] = [
  [
    schema.users,
    (u) => ({
      ...u,
      email: demoEmail(String(u.email)),
      contactEmail: typeof u.contactEmail === 'string' ? demoEmail(u.contactEmail) : null,
      linkedinUrl: null,
    }),
  ],
  // No passwords: the persona picker signs people in (src/demo/plugin.ts).
  [schema.authAccounts, () => null],
  [schema.coachInvites, (i) => ({ ...i, email: demoEmail(String(i.email)) })],
  [schema.orgDomains, (d) => ({ ...d, domain: demoDomain(String(d.domain)) })],
];

/**
 * The fixture rows with every real-looking address replaced (above), plus the demo's extra content
 * (./content.ts). `mediaBase` is where the portal serves demo-media; without it, no photos.
 */
export const stagingDemoRows = ({
  now = Date.now(),
  mediaBase,
}: { now?: number; mediaBase?: string } = {}): SeedRows =>
  withDemoContent(
    fixtureRows(now).map(([table, rows]) => {
      const change = rewrite.find(([t]) => t === table)?.[1];
      if (!change) return [table, rows] as const;
      return [
        table,
        (rows as AnyRow[]).map(change).filter((r): r is AnyRow => r !== null),
      ] as const;
    }),
    { now, mediaBase },
  );
