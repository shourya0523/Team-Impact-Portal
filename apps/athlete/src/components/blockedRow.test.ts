import { expect, it } from 'vitest';
import { hiddenAccount } from '@team-impact/contracts';
import { blockedRow } from './blockedRow';

const blockedAt = '2026-12-07T15:00:00.000Z';

it('names a person the blocker could see, with their role', () => {
  const user = {
    id: 'u1',
    firstName: 'Sam',
    lastName: 'Ortiz',
    role: 'athlete' as const,
    avatarUrl: null,
  };
  expect(blockedRow({ user, blockedAt })).toEqual({
    name: 'Sam Ortiz',
    detail: 'Athlete · blocked Dec 7',
    initials: undefined,
  });
});

it('shows a hidden account with no role, no trailing space and no initials', () => {
  expect(blockedRow({ user: hiddenAccount('u2'), blockedAt })).toEqual({
    name: 'Hidden account',
    detail: 'Hidden account · blocked Dec 7',
    initials: '',
  });
});
