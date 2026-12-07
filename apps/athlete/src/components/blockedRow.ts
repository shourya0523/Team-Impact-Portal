import type { Block } from '@team-impact/contracts';
import { ROLE_LABEL, shortDate } from './format';

/**
 * What a row in Me › Safety shows for someone you blocked. A hidden account (someone you couldn't
 * see when you blocked them, so the API sends no name or role) reads "Hidden account" and gets a
 * plain avatar with no initials.
 */
export const blockedRow = ({ user, blockedAt }: Block) => {
  const name = [user.firstName, user.lastName].filter(Boolean).join(' ');
  const who = user.role === null ? name : ROLE_LABEL[user.role];
  return {
    name,
    detail: `${who} · blocked ${shortDate(blockedAt)}`,
    initials: user.role === null ? '' : undefined,
  };
};
