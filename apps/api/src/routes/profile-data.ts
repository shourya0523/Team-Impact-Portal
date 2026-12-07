// =============================================================================================
// Queries and mappers shared by the profiles and cards areas (`routes/profiles.ts`, `cards.ts`):
// the real counterparts of `src/mock/profiles.ts`'s lookups. Where the data lives:
//
//   a card            `cards`: one row per version. The live row is the athlete's newest
//                     non-draft one (`published`, or `archived` once unpublished or replaced);
//                     `draft` (version 0) holds the athlete's unsaved edits in `payload`.
//   its contacts      `users.contact_email` / `phone` / `linkedin_url`, shared per audience
//                     through `contact_visibility` (scope `family` / `recruiter`)
//   open to recruit   `users.open_to_recruiting`
//   a pending resume  `media` (purpose `resume`, `parse_status`, `parsed_payload`)
// =============================================================================================
import { and, desc, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import {
  type CardFace,
  type CardFacts,
  type ContactSharing,
  type ExperienceEntry,
  isAlumni,
  type Region,
  type Role,
  type TeamSummary,
  type UserSummary,
} from '@team-impact/contracts';
import type { Db } from '../db/client';
import { avatarUrlOf } from './avatar-url';
import { teamIdsOf } from './context';
import { mediaUrl } from './media-url';
import {
  blocks,
  cards,
  children,
  colleges,
  consentRecords,
  contactVisibility,
  orgs,
  teams,
  users,
} from '../db/schema';

export type CardRow = typeof cards.$inferSelect;

/** What a card version keeps in `payload` (the columns hold the recruiter filters). */
export interface CardPayload {
  teamId?: string | null;
  photoUrl?: string | null;
  jerseyNumber?: string | null;
  hometown?: string | null;
  experience?: ExperienceEntry[];
  skills?: string[];
  lookingFor?: string | null;
  /** Parents and members: their story and what they offer. Recruiters: what they hire for. */
  story?: string | null;
  offers?: string | null;
  hiringFor?: string | null;
  /** The name when it was published; the live card always shows the account's current name. */
  firstName?: string;
  lastName?: string;
}

export const payloadOf = (row: CardRow): CardPayload => (row.payload ?? {}) as CardPayload;

export const userSummary = (u: {
  id: string;
  firstName: string;
  lastName: string;
  userType: UserSummary['role'];
  image: string | null;
}): UserSummary => ({
  id: u.id,
  firstName: u.firstName,
  lastName: u.lastName,
  role: u.userType,
  avatarUrl: avatarUrlOf(u.image),
});

export { mediaUrl };

// Teams ------------------------------------------------------------------------------------------

/** Team summaries for `ids`, one query. `apiUrl` is `deps.links.apiUrl`, for the logo link. */
export const teamSummaries = async (
  db: Db,
  ids: readonly string[],
  apiUrl: string,
): Promise<Map<string, TeamSummary>> => {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return new Map();
  const rows = await db
    .select({
      id: teams.id,
      name: teams.displayName,
      sport: teams.sport,
      gender: teams.gender,
      division: teams.division,
      color: teams.color,
      logoMediaId: teams.logoMediaId,
      collegeId: colleges.id,
      collegeName: colleges.name,
    })
    .from(teams)
    .innerJoin(colleges, eq(colleges.id, teams.collegeId))
    .where(inArray(teams.id, unique));
  return new Map(
    rows.map((r) => [
      r.id,
      {
        id: r.id,
        name: r.name,
        college: { id: r.collegeId, name: r.collegeName },
        sport: r.sport,
        gender: r.gender,
        division: r.division,
        color: r.color,
        logoUrl: mediaUrl(apiUrl, r.logoMediaId),
      },
    ]),
  );
};

// Cards ------------------------------------------------------------------------------------------

/**
 * The live card of each athlete: their newest non-draft version. Published, or archived once
 * unpublished. No row for an athlete who never published (and has no unpublished card).
 */
export const liveCards = async (
  db: Db,
  athleteIds: readonly string[],
): Promise<Map<string, CardRow>> => {
  if (athleteIds.length === 0) return new Map();
  const rows = await db
    .selectDistinctOn([cards.athleteId])
    .from(cards)
    .where(and(inArray(cards.athleteId, [...athleteIds]), sql`${cards.status} <> 'draft'`))
    .orderBy(cards.athleteId, desc(cards.season), desc(cards.version));
  return new Map(rows.flatMap((r) => (r.athleteId ? [[r.athleteId, r] as const] : [])));
};

export interface CardOwner {
  firstName: string;
  lastName: string;
  /** Decides the face (open community §3). */
  userType: Role;
  teamImpactAlum: boolean;
}

/**
 * A version as the face the card shows. `live` takes the owner's current name. The face depends on
 * the owner's role: athletes show class year and major (and the "Alum" badge once the class year
 * is over), recruiters their `company`, everyone the Team IMPACT alum badge they declared.
 */
export const faceOf = (
  row: CardRow,
  owner: CardOwner,
  team: TeamSummary | null,
  live: boolean,
  company: { id: string; name: string } | null = null,
): CardFace => {
  const p = payloadOf(row);
  const athlete = owner.userType === 'athlete';
  return {
    id: row.id,
    athleteId: row.athleteId!,
    ownerRole: owner.userType,
    season: Number(row.season),
    team,
    photoUrl: p.photoUrl ?? null,
    alumni: athlete && row.gradYear !== null && isAlumni(row.gradYear),
    teamImpactAlum: owner.teamImpactAlum,
    company: owner.userType === 'recruiter' ? company : null,
    firstName: live ? owner.firstName : (p.firstName ?? owner.firstName),
    lastName: live ? owner.lastName : (p.lastName ?? owner.lastName),
    jerseyNumber: p.jerseyNumber ?? null,
    position: row.position,
    classYear: row.gradYear ?? null,
    major: row.major ?? null,
    hometown: p.hometown ?? null,
    city: row.city,
    region: (row.region as Region | null) ?? null,
    experience: p.experience ?? [],
    skills: p.skills ?? [],
    lookingFor: p.lookingFor ?? null,
    story: p.story ?? null,
    offers: p.offers ?? null,
    hiringFor: p.hiringFor ?? null,
  };
};

/** The policy facts (`can(..., 'card.read')`) for a card, for a viewer who may have blocked it. */
export const cardFactsOf = (
  row: CardRow,
  owner: {
    role: CardFacts['ownerRole'];
    openToRecruiting: boolean;
    suspended: boolean;
    /** Every team the owner is on now: a teen's card reaches only these. */
    teamIds: readonly string[];
  },
  blocked: boolean,
): CardFacts => ({
  athleteId: row.athleteId!,
  ownerRole: owner.role,
  teamId: payloadOf(row).teamId ?? null,
  ownerTeamIds: owner.teamIds,
  published: row.status === 'published',
  openToRecruiting: owner.openToRecruiting,
  ownerSuspended: owner.suspended,
  blocked,
});

/**
 * What `can(..., 'person.read')` needs to decide whether someone may open `t`'s profile, with
 * `blocked` saying whether a block stands between them. Also returns `t`'s teams and live card.
 */
export const personFacts = async (
  db: Db,
  t: Pick<typeof users.$inferSelect, 'id' | 'userType' | 'openToRecruiting' | 'status' | 'orgId'>,
  blocked: boolean,
) => {
  const [teamIds, liveMap] = await Promise.all([teamIdsOf(db, t.id), liveCards(db, [t.id])]);
  const live = liveMap.get(t.id);
  const card = live
    ? cardFactsOf(
        live,
        {
          role: t.userType,
          openToRecruiting: t.openToRecruiting,
          suspended: t.status === 'suspended',
          teamIds,
        },
        blocked,
      )
    : null;
  return {
    teamIds,
    live,
    read: { id: t.id, role: t.userType, teamIds, companyId: t.orgId, card, blocked },
  };
};

const NONE: ContactSharing = { email: false, phone: false, linkedin: false };

export interface AudienceSharing {
  families: ContactSharing;
  recruiters: ContactSharing;
}

/**
 * What each audience may see of each user's contact details (approved parents, and recruiters),
 * in one query. Every id in `userIds` gets an entry; a channel with no row is off.
 */
export const contactSharingOf = async (
  db: Db,
  userIds: readonly string[],
): Promise<Map<string, AudienceSharing>> => {
  const out = new Map(
    [...new Set(userIds)].map((id) => [id, { families: { ...NONE }, recruiters: { ...NONE } }]),
  );
  if (out.size === 0) return out;
  const rows = await db
    .select({
      userId: contactVisibility.userId,
      scope: contactVisibility.scope,
      channel: contactVisibility.channel,
      visible: contactVisibility.visible,
    })
    .from(contactVisibility)
    .where(inArray(contactVisibility.userId, [...out.keys()]));
  for (const r of rows) {
    const sharing = out.get(r.userId)!;
    (r.scope === 'family' ? sharing.families : sharing.recruiters)[r.channel] = r.visible;
  }
  return out;
};

/** What each audience may see of `userId`'s contact details: approved parents, and recruiters. */
export const contactSharing = async (db: Db, userId: string): Promise<AudienceSharing> =>
  (await contactSharingOf(db, [userId])).get(userId)!;

// Children ---------------------------------------------------------------------------------------

/**
 * A child's row, or nothing once their parent's account is deleted: the parent's children disappear
 * with them at once, though the erase job removes the rows only 30 days later
 * (docs/account-deletion.md). Read a child through this before showing anything of them.
 */
export const liveChild = async (db: Db, id: string) => {
  const [row] = await db
    .select({ child: children })
    .from(children)
    .innerJoin(users, eq(users.id, children.parentUserId))
    .where(and(eq(children.id, id), isNull(users.deletedAt)));
  return row?.child;
};

// Blocks -----------------------------------------------------------------------------------------

/** Either of the two blocked the other (PRD §9). Blocks cut both ways. */
export const blockedBetween = async (db: Db, a: string, b: string): Promise<boolean> => {
  if (a === b) return false;
  const [row] = await db
    .select({ id: blocks.id })
    .from(blocks)
    .where(
      or(
        and(eq(blocks.blockerId, a), eq(blocks.blockedId, b)),
        and(eq(blocks.blockerId, b), eq(blocks.blockedId, a)),
      ),
    )
    .limit(1);
  return !!row;
};

// Consent ----------------------------------------------------------------------------------------

/**
 * Appends a privacy choice going from `previous` to `next` (`consent_records` is append-only).
 * Nothing changes, nothing is written, so callers never add duplicate history.
 */
export const recordConsent = async (
  db: Db,
  userId: string,
  flag: string,
  previous: boolean,
  next: boolean,
): Promise<void> => {
  if (previous === next) return;
  await db.insert(consentRecords).values({ userId, flag, value: next, createdAt: new Date() });
};

/** Sets one `contact_visibility` channel for one audience. */
export const setVisibility = async (
  db: Db,
  userId: string,
  scope: 'family' | 'recruiter',
  channel: 'email' | 'phone' | 'linkedin',
  visible: boolean,
): Promise<void> => {
  await db
    .insert(contactVisibility)
    .values({ userId, scope, channel, visible })
    .onConflictDoUpdate({
      target: [contactVisibility.userId, contactVisibility.scope, contactVisibility.channel],
      set: { visible },
    });
};

export const userRow = async (db: Db, id: string) => {
  const [row] = await db.select().from(users).where(eq(users.id, id));
  return row;
};

/** A recruiter owner's company, for their card face; null for every other role. */
export const companyOfOwner = async (
  db: Db,
  owner: { userType: Role; orgId: string | null },
): Promise<{ id: string; name: string } | null> => {
  if (owner.userType !== 'recruiter' || !owner.orgId) return null;
  const [org] = await db
    .select({ id: orgs.id, name: orgs.name })
    .from(orgs)
    .where(eq(orgs.id, owner.orgId));
  return org ?? null;
};
