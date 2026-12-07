import { getTableName } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import * as fx from '../../mock/fixtures';
import { INVITE_TOKENS } from '../../mock/team';
import { fixtureRows } from './fixtures';

const rows = Object.fromEntries(
  fixtureRows().map(([table, tableRows]) => [getTableName(table), tableRows]),
) as Record<string, Record<string, unknown>[]>;
const ids = (table: string) => rows[table]!.map((r) => r.id);
const byId = (table: string) => new Map(rows[table]!.map((r) => [r.id, r]));

describe('fixture seed', () => {
  it('schedules events relative to the seed clock', () => {
    const now = Date.parse('2035-12-30T23:00:00Z');
    const [, seededEvents] = fixtureRows(now).find(([table]) => getTableName(table) === 'events')!;
    expect(seededEvents).toContainEqual(
      expect.objectContaining({
        title: 'Home game vs Bates',
        startsAt: new Date('2036-01-01T17:00:00Z'),
        endsAt: new Date('2036-01-01T19:00:00Z'),
      }),
    );
  });

  it('seeds the same world the mock serves, with the same ids', () => {
    expect(ids('users')).toEqual(fx.ALL_USERS.map((u) => u.id));
    expect(ids('teams')).toEqual(fx.TEAMS.map((t) => t.id));
    expect(ids('communities')).toEqual(fx.COMMUNITIES.map((c) => c.id));
    expect(ids('children')).toEqual(fx.CHILDREN.map((c) => c.id));
    expect(ids('posts')).toEqual(fx.POSTS.map((p) => p.id));
    expect(ids('events')).toEqual(fx.eventFixtures().map((e) => e.id));
    expect(new Set(rows.communities!.map((c) => c.kind))).toEqual(
      new Set(['team', 'team_impact', 'interest']),
    );
  });

  it('seeds the open-community world: no alumni roles, a member, an alum, care & resources', () => {
    const roles = new Set(rows.users!.map((u) => u.userType));
    expect(roles).toContain('member');
    expect(roles).not.toContain('alumni_athlete');
    expect(roles).not.toContain('alumni_mentor');
    expect(rows.users!.some((u) => u.userType === 'member' && u.teamImpactAlum)).toBe(true);
    // An alumni athlete: a published card with a class year already over.
    expect(
      rows.cards!.some(
        (c) => c.status === 'published' && typeof c.gradYear === 'number' && c.gradYear < 2026,
      ),
    ).toBe(true);
    expect(rows.communities!.some((c) => c.category === 'care_resources')).toBe(true);
    expect(rows.shortlists!.some((l) => Object.keys(l.filterJson as object).length > 0)).toBe(true);
  });

  it('makes only interest communities official, and gives only them a category', () => {
    for (const c of rows.communities!) {
      if (c.official) expect(c.kind, String(c.name)).toBe('interest');
      if (c.category !== 'general') expect(c.kind, String(c.name)).toBe('interest');
      expect(c.kind === 'team', String(c.name)).toBe(c.teamId != null);
    }
  });

  it('gives teens and staff no mentoring or hiring switch, and staff no alum badge', () => {
    for (const u of rows.users!) {
      if (u.userType === 'teen' || u.userType === 'staff') {
        expect([u.openToMentoring, u.openToHiring], String(u.email)).toEqual([false, false]);
      }
      if (u.userType === 'staff') expect(u.teamImpactAlum).toBe(false);
    }
  });

  it('opts members in to recruiter search only in official interest communities', () => {
    const communities = byId('communities');
    for (const m of rows.memberships!.filter((r) => r.recruiterSearchOptIn)) {
      const c = communities.get(m.communityId)!;
      expect([c.kind, c.official]).toEqual(['interest', true]);
    }
  });

  it('stores coach invite tokens only as hashes', () => {
    const stored = JSON.stringify(rows.coach_invites);
    for (const token of Object.values(INVITE_TOKENS)) expect(stored).not.toContain(token);
  });

  it('gives children no account: they are never users', () => {
    const userIds = new Set(ids('users'));
    for (const child of fx.CHILDREN) expect(userIds.has(child.id)).toBe(false);
  });
});
