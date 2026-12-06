// =============================================================================================
// Reading a coach invite from its link (TI-149). The token scheme (24 random bytes, only the
// SHA-256 hash stored) is `team-tokens.ts`; the raw token exists only in the emailed link and is
// never logged.
// =============================================================================================
import { eq } from 'drizzle-orm';
import type { Db } from './db/client';
import { coachInvites, teams } from './db/schema';
import { inviteUsableRefusal, type Refusal } from './policy';
import { hashInviteToken } from './team-tokens';

type Invite = typeof coachInvites.$inferSelect;

/** Why a link can't be used, in the order acceptance checks them. */
export type InviteState = 'valid' | 'used' | 'revoked' | 'expired';

export interface FoundInvite {
  invite: Invite;
  state: InviteState;
  /**
   * For a state other than `valid`, or for a valid invite whose team is archived: the 410 the
   * mock's `/invites/:token` answers, message included.
   */
  problem: Refusal | null;
}

/**
 * The invite a raw link token belongs to, or null only when no invite has that token. Otherwise its
 * state (`valid`, `used`, `revoked`, `expired`) so acceptance can answer 410 with the right message.
 * An archived team makes an otherwise valid invite carry a `problem`, with state still `valid`.
 */
export const findCoachInvite = async (
  db: Db,
  rawToken: string,
  now = Date.now(),
): Promise<FoundInvite | null> => {
  const [row] = await db
    .select({ invite: coachInvites, teamStatus: teams.status })
    .from(coachInvites)
    .innerJoin(teams, eq(teams.id, coachInvites.teamId))
    .where(eq(coachInvites.tokenHash, hashInviteToken(rawToken)));
  if (!row) return null;
  const { invite } = row;
  const problem = inviteUsableRefusal(
    {
      acceptedAt: invite.acceptedAt?.toISOString() ?? null,
      revokedAt: invite.revokedAt?.toISOString() ?? null,
      expiresAt: invite.expiresAt.toISOString(),
    },
    row.teamStatus === 'archived',
    now,
  );
  const state: InviteState = invite.revokedAt
    ? 'revoked'
    : invite.acceptedAt
      ? 'used'
      : invite.expiresAt.getTime() <= now
        ? 'expired'
        : 'valid';
  return { invite, state, problem };
};
