import { describe, expect, it } from 'vitest';
import { teenOutsideTeam } from './teen-visibility';

const TEAM = 'team-1';
const teen = { role: 'teen' as const, teamIds: [TEAM] };

describe('teenOutsideTeam', () => {
  it('lets a teen appear only in the community of a team they are on', () => {
    expect(teenOutsideTeam(teen, { kind: 'team', teamId: TEAM })).toBe(false);
    expect(teenOutsideTeam(teen, { kind: 'team', teamId: 'other-team' })).toBe(true);
    for (const kind of ['team_impact', 'interest', 'medical'] as const) {
      expect(teenOutsideTeam(teen, { kind, teamId: null }), kind).toBe(true);
    }
  });

  it('hides a teen from their old team once they are off it', () => {
    const former = { role: 'teen' as const, teamIds: [] };
    expect(teenOutsideTeam(former, { kind: 'team', teamId: TEAM })).toBe(true);
  });

  it('never applies to anyone who is not a teen', () => {
    for (const role of ['athlete', 'parent', 'coach', 'staff', 'alumni_mentor'] as const) {
      const author = { role, teamIds: [] };
      expect(teenOutsideTeam(author, { kind: 'interest', teamId: null }), role).toBe(false);
    }
  });
});
