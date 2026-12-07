import { describe, expect, it } from 'vitest';
import ts from 'typescript';
import { teamIdOf, teamLabel } from './teamLink';

describe('teamIdOf', () => {
  it('takes the team id and nothing else from a crafted link', () => {
    const crafted = {
      teamId: 'real-id',
      teamName: 'Totally Official Team',
      teamLogo: 'https://evil.example/pixel.png',
      teamColor: 'red',
    };
    expect(teamIdOf(crafted)).toBe('real-id');
  });

  it('is null when the link names no team', () => {
    expect(teamIdOf({ teamName: 'Made Up' })).toBeNull();
    expect(teamIdOf({ teamId: '  ' })).toBeNull();
  });
});

describe('teamLabel', () => {
  it('is the first word of the college, then the team name', () => {
    expect(teamLabel({ name: 'Soccer', college: { id: 'c', name: 'Tufts University' } })).toBe(
      'Tufts Soccer',
    );
  });
});

const source = (rel: string) => {
  const cwd = ts.sys.getCurrentDirectory().replace(/\\/g, '/');
  const root = cwd.endsWith('/apps/athlete') ? `${cwd}/src` : `${cwd}/apps/athlete/src`;
  const text = ts.sys.readFile(`${root}/${rel}`);
  if (text === undefined) throw new Error(`Missing file: ${rel}`);
  return text;
};

describe('the onboarding screens', () => {
  it.each(['app/onboarding/request.tsx', 'app/onboarding/pending.tsx', 'app/signed.tsx'])(
    '%s never reads a team name, colour or logo from the link',
    (rel) => {
      const text = source(rel);
      expect(text).not.toMatch(/\b(teamName|teamLogo|teamColor)\b/);
    },
  );

  it('the team search passes only the team id on', () => {
    const text = source('app/onboarding/find-team.tsx');
    expect(text).not.toMatch(/\b(teamName|teamLogo|teamColor)\b/);
  });
});
