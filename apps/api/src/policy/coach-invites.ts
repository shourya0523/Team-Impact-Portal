import type { Refusal } from './suspension';

/**
 * When a coach invite can be sent, resent and used (PRD §3, TI-149). One set of rules for the mock
 * (`mock/team.ts`) and the database routes (`routes/staff-admin.ts`, `coach-invites.ts`).
 *
 * Pure: the caller looks up the invite's dates and the facts about its team and email. Dates are
 * ISO strings, as the contracts carry them.
 */
export interface InviteDates {
  acceptedAt: string | null;
  revokedAt: string | null;
  expiresAt: string;
}

/** Days an invite link works: the first send and every resend. */
export const INVITE_DAYS = 7;

/** An invite that can still be accepted by date: not used, not withdrawn, not expired. */
export const isPendingInvite = (invite: InviteDates, now: number): boolean =>
  invite.acceptedAt === null && invite.revokedAt === null && Date.parse(invite.expiresAt) > now;

export interface InviteSendFacts {
  teamStatus: 'invited' | 'live' | 'archived';
  /** The email already belongs to one of the team's coaches. */
  alreadyCoach: boolean;
  /** Another invite to the same email on this team is still pending. */
  pendingToSameEmail: boolean;
}

/** Why staff (or a coach) can't send an invite now, or null. */
export const inviteSendRefusal = (facts: InviteSendFacts): Refusal | null => {
  if (facts.teamStatus === 'archived') return { status: 400, message: 'Restore the team first' };
  if (facts.alreadyCoach) return { status: 409, message: 'Already a coach on this team' };
  if (facts.pendingToSameEmail) {
    return { status: 409, message: 'An invite to this email is already waiting' };
  }
  return null;
};

export interface InviteResendFacts {
  acceptedAt: string | null;
  revokedAt: string | null;
  /** A later invite to the same email on the same team exists. */
  newerToSameEmail: boolean;
}

/**
 * Why an invite can't be resent, or null. A withdrawn invite was withdrawn on purpose (or already
 * resent), and an older one stays history once replaced, even if it expired rather than being
 * revoked. An expired invite can be resent.
 */
export const inviteResendRefusal = (facts: InviteResendFacts): Refusal | null => {
  if (facts.acceptedAt) return { status: 400, message: 'Already accepted' };
  if (facts.revokedAt) {
    return { status: 409, message: 'This invite was withdrawn. Send a new one instead' };
  }
  if (facts.newerToSameEmail) {
    return { status: 409, message: 'A newer invite already went to this email' };
  }
  return null;
};

/** Seconds a sent invite waits before staff can send it again, so a button can't spam an inbox. */
export const RESEND_COOLDOWN_SECONDS = 60;

/** Why an invite sent at `sentAt` can't go out again yet, or null. */
export const resendCooldownRefusal = (sentAt: string, now: number): Refusal | null =>
  now - Date.parse(sentAt) < RESEND_COOLDOWN_SECONDS * 1000
    ? { status: 429, message: 'This invite was just sent. Wait a minute before sending it again.' }
    : null;

/** Why a link can't be used to join, or null: the invite's dates and its team's status. */
export const inviteUsableRefusal = (
  invite: InviteDates,
  teamArchived: boolean,
  now: number,
): Refusal | null => {
  if (invite.revokedAt) return { status: 410, message: 'This invite was withdrawn' };
  if (invite.acceptedAt) return { status: 410, message: 'This invite has already been used' };
  if (Date.parse(invite.expiresAt) <= now) {
    return { status: 410, message: 'This invite has expired. Ask Team Impact to resend it' };
  }
  if (teamArchived) {
    return { status: 410, message: 'This team is archived. Ask Team Impact to restore it' };
  }
  return null;
};
