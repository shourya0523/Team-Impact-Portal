// =============================================================================================
// Coach invite tokens (TI-149). The raw token exists only in the emailed link; the table keeps its
// SHA-256 hash (`coach_invites.token_hash`), so a copy of the database can't be used to join a team.
// Like Better Auth's reset and verification links, the token is long, random and never logged.
// =============================================================================================
import { createHash, randomBytes } from 'node:crypto';
import { eq } from 'drizzle-orm';
import type { Db } from './db/client';
import { coachInvites, teams } from './db/schema';
import { inviteUsableRefusal, type Refusal } from './policy';

/** A fresh unguessable token: 24 random bytes, 32 characters of base64url. */
export const newInviteToken = () => randomBytes(24).toString('base64url');

/** What `coach_invites.token_hash` holds. The mock and the seed hash their tokens the same way. */
export const hashInviteToken = (token: string) => createHash('sha256').update(token).digest('hex');

/** The link the email carries: the athlete app's `/invite/[token]` screen. */
export const inviteUrl = (athleteAppUrl: string, token: string) =>
  `${athleteAppUrl.replace(/\/+$/, '')}/invite/${token}`;

type Invite = typeof coachInvites.$inferSelect;

/**
 * The invite a link's raw token belongs to, or why it can't be used: 404 for an unknown token, 410
 * for one used, withdrawn or expired, or whose team is archived. Hashes the token itself.
 */
export const coachInviteFor = async (
  db: Db,
  rawToken: string,
  now = Date.now(),
): Promise<{ invite: Invite } | { problem: Refusal }> => {
  const [row] = await db
    .select({ invite: coachInvites, teamStatus: teams.status })
    .from(coachInvites)
    .innerJoin(teams, eq(teams.id, coachInvites.teamId))
    .where(eq(coachInvites.tokenHash, hashInviteToken(rawToken)));
  if (!row) return { problem: { status: 404, message: 'No such invite' } };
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
  return problem ? { problem } : { invite };
};

/**
 * A pending invite for this raw token, or null if it is used, withdrawn, expired, on an archived
 * team, or unknown. For accepting an invite (the sign-up area) and previewing its link.
 */
export const findCoachInvite = async (
  db: Db,
  rawToken: string,
  now = Date.now(),
): Promise<Invite | null> => {
  const found = await coachInviteFor(db, rawToken, now);
  return 'invite' in found ? found.invite : null;
};
