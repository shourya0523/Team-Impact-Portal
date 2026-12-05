// The coach invite email (TI-149): plain text, like the auth emails in identity/emails.ts. It names
// the team and who invited them, and carries the one link. Nothing about anyone else.
import type { MailMessage, Mailer } from '../identity/mailer';
import { INVITE_DAYS } from '../policy';

export const coachInviteEmail = (input: {
  to: string;
  teamName: string;
  invitedBy: string;
  url: string;
}): MailMessage => ({
  to: input.to,
  subject: `You’re invited to coach ${input.teamName} on Team Impact`,
  text: [
    'Hi,',
    '',
    `${input.invitedBy} invited you to coach ${input.teamName} on Team Impact. Open this link to create your account, or sign in, and join the team:`,
    input.url,
    '',
    `The link works once, for ${INVITE_DAYS} days, and only for ${input.to}. If you weren’t expecting this, you can ignore this email.`,
    '',
    'Team Impact',
  ].join('\n'),
});

/**
 * Emails a coach their invite link (`inviteLink(deps.links.athleteAppUrl, token)`, `team-tokens.ts`). Used by staff
 * (`routes/staff-admin.ts`) and by a team's coaches (`POST /teams/:id/coach-invites`). `mailer`
 * is `RealRouteDeps.mailer`, which logs a failed send instead of throwing.
 */
export const sendCoachInvite = (
  mailer: Mailer,
  input: { to: string; team: string; invitedBy: string; link: string },
) =>
  mailer.send(
    coachInviteEmail({
      to: input.to,
      teamName: input.team,
      invitedBy: input.invitedBy,
      url: input.link,
    }),
  );
