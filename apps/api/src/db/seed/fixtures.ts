// Rows for the mock fixtures (`src/mock`), so Postgres starts with the same world the mock serves:
// one Tufts team (an alumni athlete still on it), two parents with a child each, a teen, Northbeam
// recruiters, a member who is a former Team IMPACT kid, one community of each kind (a care &
// resources one among them) and lists with filters. Ids are the fixtures' own, so tests and screens can point at either.
//
// Fields the schema has no column for yet are noted where they're dropped; the real route layer
// adds them as it needs them.
import { CURRENT_TERMS_VERSION, type ModerationStatus } from '@team-impact/contracts';
import type { PgTable } from 'drizzle-orm/pg-core';
import { COMMENTS } from '../../mock/activity';
import * as fx from '../../mock/fixtures';
import { initialCoachInvites, initialQrCodes, PARENT_PHONES } from '../../mock/team';
import * as schema from '../schema';

type Row<T extends PgTable> = T['$inferInsert'];

// argon2id hash of "team-impact-dev", the shared local password for every seeded account.
export const DEV_PASSWORD_HASH =
  '$argon2id$v=19$m=65536,t=3,p=4$kwOXDCSVp3jrLCRhtryvcw$3F8TXsfX3cZ6DhEoMEoYr1C1B20F0TTfGItSyp1tal4';

const date = (iso: string) => new Date(iso);

/** When the mock's published cards were published (`createProfileState`). */
const CARDS_SEEDED = '2026-10-05T12:00:00.000Z';

type DbEnum<E extends { enumValues: readonly string[] }> = E['enumValues'][number];

// Mock moderation is the contract's; the database also has `rejected`, which the mock never uses.
const MODERATION: Record<ModerationStatus, DbEnum<typeof schema.moderationStatus>> = {
  in_review: 'pending',
  approved: 'approved',
  removed: 'removed',
};
const moderation = (status: ModerationStatus) => MODERATION[status];

const MEMBERSHIP_SOURCE: Record<
  (typeof fx.TEAM_MEMBERS)[number]['joinedVia'],
  DbEnum<typeof schema.membershipSource>
> = { coach_invite: 'coach_invite', join_request: 'join_request', qr_code: 'join_code' };

// Birth dates are only collected to check age. Teens are 15, everyone else an adult.
const DOB: Partial<Record<fx.MockUser['role'], string>> = { teen: '2011-05-01' };
const COLLEGE_OF_ATHLETES = fx.COLLEGES[0]!.id;

const cardOf = (userId: string) => fx.CARDS.find((c) => c.face.athleteId === userId);

/** Builds every fixture row. `now` anchors QR codes and invites, which the mock keeps relative. */
export const fixtureRows = (now = Date.now()) => {
  const qrCodes = initialQrCodes(now);
  const liveCode = qrCodes[0]!;

  const users: Row<typeof schema.users>[] = fx.ALL_USERS.map((u) => {
    const card = cardOf(u.id);
    return {
      id: u.id,
      userType: u.role,
      email: u.email,
      firstName: u.firstName,
      lastName: u.lastName,
      dob: DOB[u.role] ?? '1998-03-01',
      emailVerified: true,
      emailVerifiedAt: date(u.createdAt),
      // Recruiters always have two-factor sign-in (users_recruiter_two_factor_check).
      twoFactorEnabled: u.role === 'recruiter',
      createdAt: date(u.createdAt),
      openToRecruiting: card?.visibility.openToRecruiting ?? false,
      openToMentoring: u.openToMentoring ?? false,
      openToHiring: u.openToHiring ?? false,
      teamImpactAlum: u.teamImpactAlum ?? false,
      collegeId: u.role === 'athlete' ? COLLEGE_OF_ATHLETES : null,
      orgId: 'companyId' in u ? u.companyId : null,
      // Recruiter `title` has no column yet.
      jobTitle: 'title' in u ? u.title : null,
      phone: card?.contact.phone ?? PARENT_PHONES[u.id] ?? null,
      contactEmail: card ? card.contact.email : null,
      linkedinUrl: card?.contact.linkedinUrl ?? null,
      hometown: card?.face.hometown ?? null,
      major: card?.face.major ?? null,
      gradYear: card?.face.classYear ?? null,
    };
  });

  // Every seeded account signs in with email and password (Better Auth's "credential" account).
  const authAccounts: Row<typeof schema.authAccounts>[] = fx.ALL_USERS.map((u) => ({
    userId: u.id,
    accountId: u.id,
    providerId: 'credential',
    password: DEV_PASSWORD_HASH,
    createdAt: date(u.createdAt),
  }));

  const consentRecords: Row<typeof schema.consentRecords>[] = fx.ALL_USERS.flatMap((u) => [
    {
      userId: u.id,
      flag: 'terms',
      value: true,
      termsVersion: CURRENT_TERMS_VERSION,
      createdAt: date(u.createdAt),
    },
    ...(u.role === 'teen'
      ? [{ userId: u.id, flag: 'parent_agreed', value: true, termsVersion: CURRENT_TERMS_VERSION }]
      : []),
  ]);
  // The fixtures' sharing, open-to-recruiting and findable opt-ins, as the mock records them.
  for (const r of fx.fixtureConsent()) {
    consentRecords.push({
      userId: r.userId,
      flag: r.flag,
      value: true,
      createdAt: date(r.recordedAt),
    });
  }

  const orgs: Row<typeof schema.orgs>[] = fx.COMPANIES.map((c) => ({
    id: c.id,
    name: c.name,
    status: c.status,
    createdAt: date(c.createdAt),
  }));
  const orgDomains: Row<typeof schema.orgDomains>[] = fx.COMPANIES.flatMap((c) =>
    c.domains.map((domain) => ({ orgId: c.id, domain })),
  );

  const colleges: Row<typeof schema.colleges>[] = fx.COLLEGES.map((c) => ({
    id: c.id,
    name: c.name,
  }));

  const teams: Row<typeof schema.teams>[] = fx.TEAMS.map((t) => ({
    id: t.id,
    collegeId: t.college.id,
    sport: t.sport,
    gender: t.gender,
    division: t.division,
    displayName: t.name,
    about: t.about,
    color: t.color,
    status: t.status,
    createdAt: date(t.createdAt),
  }));

  const communities: Row<typeof schema.communities>[] = fx.COMMUNITIES.map((c) => ({
    id: c.id,
    kind: c.kind,
    name: c.name,
    about: c.about,
    teamId: c.kind === 'team' ? c.teamId : null,
    category: c.kind === 'interest' ? c.category : 'general',
    official: c.kind === 'interest' ? c.official : false,
    status: moderation(c.moderation),
    createdBy: c.kind === 'interest' ? c.createdById : null,
    createdAt: date(c.createdAt),
  }));

  // Team communities take their members from the team. Team Impact's has everyone but recruiters
  // in the mock without listing them, so it gets no rows here either.
  const teamCommunity = new Map(
    fx.COMMUNITIES.flatMap((c) => (c.kind === 'team' ? [[c.teamId, c.id] as const] : [])),
  );
  const memberships: Row<typeof schema.memberships>[] = [
    ...fx.TEAM_MEMBERS.map((m) => ({
      userId: m.userId,
      communityId: teamCommunity.get(m.teamId)!,
      role: m.userId === fx.USERS.coach.id ? ('coach' as const) : ('member' as const),
      season: '2026-27',
      joinedAt: date(m.joinedAt),
      source: MEMBERSHIP_SOURCE[m.joinedVia],
      joinCodeId: m.joinedVia === 'qr_code' ? liveCode.id : null,
      addedBy: m.addedById,
    })),
    ...fx.COMMUNITIES.flatMap((c) =>
      c.members.map((m) => ({
        userId: m.userId,
        communityId: c.id,
        joinedAt: date(m.joinedAt),
        source: 'signup' as const,
        recruiterSearchOptIn: m.recruiterSearchOptIn ?? false,
      })),
    ),
  ];

  // The role is the requester's own account type, so it has no column.
  const joinRequests: Row<typeof schema.joinRequests>[] = fx.JOIN_REQUESTS.map((r) => ({
    id: r.id,
    userId: r.requester.id,
    teamId: r.teamId,
    status: r.status,
    classYear: r.role === 'athlete' ? r.classYear : null,
    relationship: r.role === 'parent' ? r.relationship : null,
    decisionNote: r.decisionNote ?? null,
    requestedAt: date(r.createdAt),
    decidedAt: r.decidedAt ? date(r.decidedAt) : null,
  }));

  const joinCodes: Row<typeof schema.joinCodes>[] = qrCodes.map((q) => ({
    id: q.id,
    teamId: q.teamId,
    code: q.token,
    shortCode: q.shortCode,
    label: q.label,
    lifetime: q.lifetime,
    createdBy: q.createdById,
    expiresAt: date(q.expiresAt),
    revokedAt: q.revokedAt ? date(q.revokedAt) : null,
    createdAt: date(q.createdAt),
  }));

  const coachInvites: Row<typeof schema.coachInvites>[] = initialCoachInvites(now).map((i) => ({
    id: i.id,
    teamId: i.teamId,
    email: i.email,
    tokenHash: i.tokenHash,
    invitedBy: i.invitedById,
    expiresAt: date(i.expiresAt),
    acceptedAt: i.acceptedAt ? date(i.acceptedAt) : null,
    revokedAt: i.revokedAt ? date(i.revokedAt) : null,
    createdAt: date(i.createdAt),
  }));

  // Child photos are null in the fixtures.
  const children: Row<typeof schema.children>[] = fx.CHILDREN.map((c) => ({
    id: c.id,
    parentUserId: c.parentId,
    teamId: c.teamId,
    firstName: c.firstName,
    age: c.age,
    bio: c.bio,
  }));

  const cardRow = (
    { face, visibility }: fx.MockCard,
    overrides: Partial<Row<typeof schema.cards>> = {},
  ): Row<typeof schema.cards> => ({
    id: face.id,
    athleteId: face.athleteId,
    season: String(face.season),
    // The one live row is `published`; a card that isn't published is `archived` (a `draft` row
    // is only the athlete's unsaved edits).
    status: visibility.published ? 'published' : 'archived',
    publishedAt: visibility.published ? date(CARDS_SEEDED) : null,
    sport: face.teamId ? fx.TEAMS.find((t) => t.id === face.teamId)?.sport : null,
    position: face.position,
    gradYear: face.classYear,
    major: face.major,
    region: face.region,
    city: face.city,
    division: face.teamId ? fx.TEAMS.find((t) => t.id === face.teamId)?.division : null,
    payload: {
      teamId: face.teamId,
      photoUrl: face.photoUrl,
      jerseyNumber: face.jerseyNumber,
      hometown: face.hometown,
      experience: face.experience,
      skills: face.skills,
      lookingFor: face.lookingFor,
      story: face.story,
      offers: face.offers,
      hiringFor: face.hiringFor,
      // Each version keeps the name it was published with (routes/cards.ts publish).
      firstName: face.firstName,
      lastName: face.lastName,
    },
    ...overrides,
  });

  const cards: Row<typeof schema.cards>[] = fx.CARDS.map((c) => cardRow(c));
  // Jordan also has last season's card, to look back at (the mock's `createProfileState`).
  const jordanCard = fx.CARDS.find((c) => c.face.athleteId === fx.USERS.jordan.id);
  if (jordanCard) {
    const face = {
      ...jordanCard.face,
      id: fx.id(611),
      season: jordanCard.face.season - 1,
      experience: [
        { role: 'Member', organization: 'Tufts Investment Club', period: '2024 – 2025' },
      ],
      lookingFor: null,
    };
    cards.push(
      cardRow(
        { ...jordanCard, face, visibility: { ...jordanCard.visibility, published: false } },
        { status: 'archived', publishedAt: date('2025-10-01T12:00:00.000Z') },
      ),
    );
  }

  const contactVisibility: Row<typeof schema.contactVisibility>[] = fx.CARDS.flatMap(
    ({ face, visibility }) =>
      (
        [
          ['family', visibility.familiesSee],
          ['recruiter', visibility.recruitersSee],
        ] as const
      ).flatMap(([scope, sees]) =>
        (['email', 'phone', 'linkedin'] as const).map((channel) => ({
          userId: face.athleteId,
          scope,
          channel,
          visible: sees[channel],
        })),
      ),
  );

  // Kind, official badge and opportunity go in the payload until posts get their own columns.
  const posts: Row<typeof schema.posts>[] = fx.POSTS.map((p) => ({
    id: p.id,
    authorId: p.authorId,
    communityId: p.communityId,
    type: p.kind === 'announcement' ? 'announcement' : p.imageMediaId ? 'photo' : 'text',
    // A photo is only ever an upload (a `media` row); no fixture post has one yet.
    imageMediaId: p.imageMediaId ?? null,
    payload: {
      kind: p.kind,
      text: p.text,
      official: p.official,
      ...(p.opportunity ? { opportunity: p.opportunity } : {}),
    },
    status: moderation(p.moderation),
    likeCount: p.likeCount,
    createdAt: date(p.createdAt),
  }));

  const comments: Row<typeof schema.comments>[] = COMMENTS.map((c) => ({
    id: c.id,
    postId: c.postId,
    authorId: c.authorId,
    body: c.text,
    status: moderation(c.moderation),
    createdAt: date(c.createdAt),
  }));

  // `goingCount` and `likeCount` are fixture numbers, not real RSVPs or rallies, so they seed the
  // counters and no rsvps or reactions rows.
  const events: Row<typeof schema.events>[] = fx.EVENTS.map((e) => ({
    id: e.id,
    communityId: e.communityId,
    hostId: e.hostId,
    title: e.title,
    details: e.details,
    startsAt: date(e.startsAt),
    endsAt: e.endsAt ? date(e.endsAt) : null,
    location: e.location,
    status: moderation(e.moderation),
    goingCount: e.goingCount,
    createdAt: date(e.createdAt),
  }));

  const shortlists: Row<typeof schema.shortlists>[] = fx.LISTS.map((l) => ({
    id: l.id,
    orgId: l.companyId,
    name: l.name,
    color: l.color,
    note: l.note,
    filterJson: l.filters,
    createdBy: l.ownerId,
    createdAt: date(l.createdAt),
    updatedAt: date(l.updatedAt),
  }));
  const shortlistEntries: Row<typeof schema.shortlistEntries>[] = fx.LISTS.flatMap((l) =>
    l.entries.map((e) => ({
      id: e.id,
      shortlistId: l.id,
      athleteId: e.athleteId,
      addedBy: e.addedById,
      addedAt: date(e.addedAt),
    })),
  );

  const shortlistPasses: Row<typeof schema.shortlistPasses>[] = fx.LISTS.flatMap((l) =>
    l.passes.map((p) => ({
      shortlistId: l.id,
      athleteId: p.athleteId,
      recruiterId: p.recruiterId,
      createdAt: date(p.createdAt),
    })),
  );

  // Company-wide recruiter notes on athletes.
  const recruiterNotes: Row<typeof schema.recruiterNotes>[] = fx.NOTES.map((n) => ({
    id: n.id,
    orgId: n.companyId,
    athleteId: n.athleteId,
    authorId: n.author.id,
    body: n.text,
    createdAt: date(n.createdAt),
  }));

  // Staff tickets, and one report row per report a ticket counts. Profiles are user targets.
  const targetType = (t: (typeof fx.TICKETS)[number]) =>
    t.target.kind === 'profile' ? ('user' as const) : t.target.kind;
  const moderationTickets: Row<typeof schema.moderationTickets>[] = fx.TICKETS.map((t) => ({
    id: t.id,
    targetType: targetType(t),
    targetId: t.target.id,
    preview: t.preview,
    flags: t.flags,
    status: t.status,
    resolution: t.resolution,
    resolvedAt: t.status === 'resolved' ? date(t.createdAt) : null,
    createdAt: date(t.createdAt),
  }));
  const reports: Row<typeof schema.reports>[] = fx.TICKETS.flatMap((t) =>
    Array.from({ length: t.reportCount }, (_, i) => ({
      ticketId: t.id,
      targetType: targetType(t),
      targetId: t.target.id,
      reason: t.reasons[i % t.reasons.length] ?? 'other',
      state:
        t.status === 'open'
          ? ('open' as const)
          : t.resolution === 'dismiss'
            ? ('dismissed' as const)
            : ('actioned' as const),
      createdAt: date(t.createdAt),
    })),
  );

  // Insert order follows the foreign keys.
  return [
    [schema.colleges, colleges],
    [schema.orgs, orgs],
    [schema.orgDomains, orgDomains],
    [schema.users, users],
    [schema.authAccounts, authAccounts],
    [schema.consentRecords, consentRecords],
    [schema.teams, teams],
    [schema.coachInvites, coachInvites],
    [schema.communities, communities],
    [schema.joinCodes, joinCodes],
    [schema.memberships, memberships],
    [schema.joinRequests, joinRequests],
    [schema.children, children],
    [schema.contactVisibility, contactVisibility],
    [schema.cards, cards],
    [schema.posts, posts],
    [schema.comments, comments],
    [schema.events, events],
    [schema.shortlists, shortlists],
    [schema.shortlistEntries, shortlistEntries],
    [schema.shortlistPasses, shortlistPasses],
    [schema.recruiterNotes, recruiterNotes],
    [schema.moderationTickets, moderationTickets],
    [schema.reports, reports],
  ] as [PgTable, object[]][];
};
