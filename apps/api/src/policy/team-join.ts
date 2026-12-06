import {
  ageOn,
  currentClassYearProblem,
  type NewChild,
  type PendingChild,
  type Role,
  type StaffUpdateTeamRequest,
  type TeamStatus,
} from '@team-impact/contracts';
import { isReadableTeamColor } from '@team-impact/ui-tokens';

/**
 * Joining a team and running one (PRD §2, §3): join requests, QR codes, coach invites, the last
 * coach, the terms gate. Pure: the caller looks up the facts (mock: `MockWorld`; real: SQL) and
 * answers with the returned problem's status and message, which are the mock's word for word.
 */

/** Why something can't be done, as the route answers it. */
export interface Problem {
  status: 400 | 403 | 404 | 409 | 410;
  message: string;
}

const problem = (status: Problem['status'], message: string): Problem => ({ status, message });

// Join requests ----------------------------------------------------------------------------------

/**
 * Roles that join teams. Coaches are invited; members, recruiters and staff never join. Joining is
 * optional: nobody needs a team to use the app.
 */
export const JOINING_ROLES: readonly Role[] = ['athlete', 'parent', 'teen'];

export interface JoinRequestFacts {
  /** The requester's account role. */
  accountRole: Role;
  /** The role the request was sent as. */
  requestRole: Role;
  /** The team exists and is live (in the join search). */
  teamLive: boolean;
  /** The requester is on the team already. */
  onTeam: boolean;
  /** A parent's request that adds children: allowed while already on the team. */
  addingChildren: boolean;
  /** The requester already has a request waiting for this team. */
  pendingForTeam: boolean;
  /** Athletes only: the class year they gave. */
  classYear?: number;
}

/**
 * Why a join request can't be made, or null. An athlete asking to join is a current athlete, so
 * their class year is held to this year through this year + 6 (smoke test B7). Alumni keep the
 * team they were on; their card takes any past year.
 */
export const joinRequestProblem = (f: JoinRequestFacts, now = new Date()): Problem | null => {
  if (f.requestRole !== f.accountRole) return problem(400, 'Request as the role on your account');
  if (f.classYear !== undefined && f.accountRole === 'athlete') {
    const year = currentClassYearProblem(f.classYear, now);
    if (year) return problem(400, year);
  }
  if (!f.teamLive) return problem(404, 'No such team');
  if (f.onTeam && !f.addingChildren) return problem(409, 'Already on this team');
  if (f.pendingForTeam) return problem(409, 'You already asked to join this team');
  return null;
};

/**
 * Withdrawing one's own request to a team (smoke test B5): only while it waits on the coach. Once
 * the coach let them in, the answer says so.
 */
export const withdrawProblem = (f: {
  hasPending: boolean;
  approvedAndOnTeam: boolean;
}): Problem | null => {
  if (f.hasPending) return null;
  return f.approvedAndOnTeam
    ? problem(409, 'The coach already let you in')
    : problem(404, 'No request waiting for this team');
};

/** What a coach decides on: who may, and only once. */
export const decisionProblem = (f: { canManage: boolean; pending: boolean }): Problem | null => {
  if (!f.canManage) return problem(403, 'Only this team’s coaches can decide');
  if (!f.pending) return problem(409, 'This request was already decided');
  return null;
};

/**
 * A scan answers the scanner's own waiting request for the team. A parent's request that adds
 * children stays with the coach: children only ever join through an approval.
 */
export const scanAnswersRequest = (r: { role: Role; childCount: number }) =>
  !(r.role === 'parent' && r.childCount > 0);

/** What the coach sees about each child: first name, last initial and age, never the date. */
export const pendingChildren = (
  children: NewChild[] | undefined,
  now = new Date(),
): PendingChild[] =>
  (children ?? []).map((c) => ({
    firstName: c.firstName.trim(),
    lastInitial: c.lastInitial.trim().toUpperCase(),
    age: ageOn(c.birthDate, now),
  }));

// Coaches -----------------------------------------------------------------------------------------

export const LAST_COACH_MESSAGE =
  'A team always keeps at least one coach. Add another coach first.';

// Team edits -------------------------------------------------------------------------------------

/** What a join request declined by archiving says, so the requester knows it wasn't the coach. */
export const ARCHIVED_DECLINE_NOTE =
  'Team Impact archived this team, so it isn’t taking new members.';

/** A colour neither white nor ink text reaches 4.5:1 on (PRD §3). No colour means navy, which passes. */
export const unreadableTeamColor = (color: string | null | undefined) =>
  !!color && !isReadableTeamColor(color);

export const UNREADABLE_COLOR_MESSAGE =
  'Names can’t be read on that colour in white or dark text. Pick a darker or lighter one.';

/** A team's editable fields as stored, for `changedTeamFields`. */
export interface TeamFields {
  name: string;
  color: string | null;
  about: string | null;
  collegeId: string;
  sport: string;
  gender: string;
  division: string | null;
}

/** Which of an edit's fields would change the team: `team.updated` logs their names, not values. */
export const changedTeamFields = (t: TeamFields, edit: StaffUpdateTeamRequest) =>
  (Object.keys(edit) as (keyof StaffUpdateTeamRequest)[]).filter((k) => {
    if (k === 'archived' || edit[k] === undefined) return false;
    if (k === 'color') return edit.color?.toUpperCase() !== t.color?.toUpperCase();
    return edit[k] !== t[k];
  });

/** The team's private community is named after it, so it follows a rename or a college move. */
export const teamCommunityName = (collegeName: string, teamName: string) =>
  `${collegeName} ${teamName}`;

// QR codes ---------------------------------------------------------------------------------------

export const QR_LIFETIME_HOURS = { tonight: 6, day: 24, week: 24 * 7 } as const;

type When = string | Date;
const ms = (t: When) => (typeof t === 'string' ? Date.parse(t) : t.getTime());

export interface QrCodeFacts {
  revokedAt: When | null;
  expiresAt: When;
  /** The code's team's status. */
  teamStatus: TeamStatus;
}

/** Why a code can't be used (or previewed), or null: unknown, revoked, expired, team not live. */
export const qrCodeProblem = (code: QrCodeFacts | undefined, now = Date.now()): Problem | null => {
  if (!code) return problem(404, 'That code isn’t a Team IMPACT team code');
  if (code.revokedAt) return problem(410, 'The coach turned this code off');
  if (ms(code.expiresAt) <= now) {
    return problem(410, 'This code has expired. Ask the coach for a new one');
  }
  if (code.teamStatus !== 'live') return problem(410, 'This team isn’t taking new members');
  return null;
};

/** Only people who could ask to join can scan in. */
export const scanRoleProblem = (role: Role): Problem | null =>
  JOINING_ROLES.includes(role) ? null : problem(403, 'Your account can’t join a team with a code');

// Coach invites ----------------------------------------------------------------------------------

// Sending, resending and using an invite: `coach-invites.ts` (shared with the staff routes).

/** Only an invite nobody has accepted can be withdrawn. */
export const revokeInviteProblem = (f: { acceptedAt: When | null }): Problem | null =>
  f.acceptedAt ? problem(400, 'Already accepted') : null;

/**
 * Who accepts an invite: the signed-in coach it was sent to, or a new coach account made with it.
 * Either way the email comes from the invite, so nobody can claim someone else's.
 */
export const inviteAcceptance = (f: {
  inviteEmail: string;
  signedIn: { email: string; role: Role } | null;
  emailHasAccount: boolean;
  newAccount: boolean;
}): Problem | 'signed_in' | 'new_account' => {
  if (f.signedIn) {
    if (f.signedIn.email !== f.inviteEmail) {
      return problem(403, `This invite is for ${f.inviteEmail}. Sign out, then open it again.`);
    }
    if (f.signedIn.role !== 'coach') {
      return problem(409, 'This email has a non-coach account. Contact Team Impact.');
    }
    return 'signed_in';
  }
  if (f.emailHasAccount) {
    return problem(409, 'That email already has an account. Sign in, then open the invite.');
  }
  if (!f.newAccount) return problem(400, 'Create your account to accept the invite');
  return 'new_account';
};

// Terms ------------------------------------------------------------------------------------------

/**
 * Accepting the current terms again (TI-107): a teen confirms again that a parent or guardian
 * agreed. The role decides, as it is set from age at sign-up.
 */
export const termsAcceptProblem = (
  role: Role,
  parentAgreed: boolean | undefined,
): Problem | null =>
  role === 'teen' && parentAgreed !== true
    ? problem(400, 'Confirm a parent or guardian agreed to the new terms.')
    : null;

/** The consent flags accepting the terms writes for `role`. */
export const termsFlags = (role: Role) =>
  role === 'teen' ? (['terms', 'parent_agreed'] as const) : (['terms'] as const);
