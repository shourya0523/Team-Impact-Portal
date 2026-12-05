import { and, asc, desc, eq, inArray, isNull } from 'drizzle-orm';
import type { FastifyRequest } from 'fastify';
import { z } from 'zod';
import {
  can,
  ChildProfile,
  type CommunityFacts,
  type ContactSharing,
  ConsentHistory,
  consentFlags,
  contactAudience,
  hasImpactCard,
  IdParams,
  type ModerationStatus,
  MySettings,
  type PersonProfile,
  Profile,
  UpdateChildRequest,
  UpdateMySettingsRequest,
} from '@team-impact/contracts';
import {
  cards,
  children,
  communities,
  consentRecords,
  memberships,
  orgs,
  users,
} from '../db/schema';
import type { Db } from '../db/client';
import {
  findableProblem,
  profileCommunities,
  profileContact,
  recruitingReason,
  settingsChangeProblem,
  shareContact,
  visibleTeamIds,
} from '../policy';
import type { ZodApp } from '../zod';
import { actorOf, httpError, teamIdsOf, type Viewer } from './context';
import type { RealRouteDeps } from './deps';
import {
  blockedBetween,
  cardFactsOf,
  contactSharing,
  faceOf,
  liveCards,
  mediaUrl,
  payloadOf,
  recordConsent,
  setVisibility,
  teamSummaries,
  userSummary,
} from './profile-data';

const origin = (request: FastifyRequest) => `${request.protocol}://${request.host}`;

/** The contract's moderation status for a community row (`pending` is `in_review`). */
const moderationOf = (status: string): ModerationStatus =>
  status === 'approved' ? 'approved' : status === 'pending' ? 'in_review' : 'removed';

type CommunityRow = typeof communities.$inferSelect;

/** The facts `can(..., 'community.see')` decides on, for a viewer who is or isn't a member. */
const communityFacts = (
  c: CommunityRow,
  isMember: boolean,
  medicalEnabled: boolean,
): CommunityFacts => ({
  kind: c.kind,
  moderation: moderationOf(c.status),
  medicalEnabled,
  isMember,
  ...(c.kind === 'interest' ? { official: c.official } : {}),
  ...(c.kind === 'interest' || c.kind === 'medical'
    ? { private: c.private, createdById: c.createdBy ?? undefined }
    : {}),
});

/** Profiles (people and children) and the signed-in user's privacy settings. */
export const registerProfileRoutes = (app: ZodApp, deps: RealRouteDeps): void => {
  const { db, guards, flags } = deps;
  const { viewer, requireRole } = guards;

  // Children -------------------------------------------------------------------------------------

  type ChildRow = typeof children.$inferSelect;

  /** Child profiles for `rows`, with their teams and parents fetched in one batch each. */
  const childProfiles = async (rows: ChildRow[], base: string): Promise<ChildProfile[]> => {
    if (rows.length === 0) return [];
    const teamMap = await teamSummaries(
      db,
      rows.flatMap((c) => c.teamId ?? []),
    );
    const parents = await db
      .select({
        id: users.id,
        firstName: users.firstName,
        lastName: users.lastName,
        userType: users.userType,
        image: users.image,
      })
      .from(users)
      .where(inArray(users.id, [...new Set(rows.map((c) => c.parentUserId))]));
    const parentMap = new Map(parents.map((p) => [p.id, userSummary(p)]));
    return rows.map((c) => ({
      kind: 'child' as const,
      id: c.id,
      firstName: c.firstName,
      age: c.age,
      photoUrl: mediaUrl(base, c.photoMediaId),
      bio: c.bio,
      team: c.teamId ? (teamMap.get(c.teamId) ?? null) : null,
      parent: parentMap.get(c.parentUserId)!,
    }));
  };

  // Profiles -------------------------------------------------------------------------------------

  /** Whether the two are members of one open, approved interest community (never medical). */
  const sharesOpenCommunity = async (a: string, b: string): Promise<boolean> => {
    const mine = await db
      .select({ communityId: memberships.communityId })
      .from(memberships)
      .innerJoin(communities, eq(communities.id, memberships.communityId))
      .where(
        and(
          eq(memberships.userId, a),
          eq(communities.kind, 'interest'),
          eq(communities.private, false),
          eq(communities.status, 'approved'),
        ),
      );
    if (mine.length === 0) return false;
    const [shared] = await db
      .select({ id: memberships.id })
      .from(memberships)
      .where(
        and(
          eq(memberships.userId, b),
          inArray(
            memberships.communityId,
            mine.map((m) => m.communityId),
          ),
        ),
      )
      .limit(1);
    return !!shared;
  };

  /** Communities a profile lists, for this viewer (policy/profiles.ts decides which show). */
  const listedCommunities = async (target: { id: string }, v: Viewer, viewerTeamIds: string[]) => {
    const rows = await db
      .select({ community: communities })
      .from(memberships)
      .innerJoin(communities, eq(communities.id, memberships.communityId))
      .where(
        and(eq(memberships.userId, target.id), inArray(communities.kind, ['team', 'interest'])),
      )
      .orderBy(asc(communities.createdAt), asc(communities.id));
    const seen = new Set<string>();
    const unique = rows.filter(({ community: c }) => !seen.has(c.id) && seen.add(c.id));
    const viewerMemberships = new Set(
      (
        await db
          .select({ communityId: memberships.communityId })
          .from(memberships)
          .where(eq(memberships.userId, v.id))
      ).map((m) => m.communityId),
    );
    return profileCommunities(
      v.role,
      unique.map(({ community: c }) => {
        const viewerIsMember =
          c.kind === 'team'
            ? !!c.teamId && viewerTeamIds.includes(c.teamId)
            : viewerMemberships.has(c.id);
        return {
          id: c.id,
          name: c.name,
          kind: c.kind,
          private: c.private,
          approved: c.status === 'approved',
          viewerCanSee: can(
            { id: v.id, role: v.role, teamIds: viewerTeamIds, companyId: v.companyId },
            'community.see',
            communityFacts(c, viewerIsMember, flags.medicalCommunities),
          ),
          ownerIsMember: true,
        };
      }),
    );
  };

  app.get(
    '/profiles/:id',
    { schema: { params: IdParams, response: { 200: Profile } } },
    async (request) => {
      const u = await viewer(request);
      const actor = await actorOf(db, u);
      const id = request.params.id;
      // Same answer for "doesn't exist" and "not yours to see", so a child's id leaks nothing.
      const notFound = () => httpError(404, 'No such profile');

      const [child] = await db.select().from(children).where(eq(children.id, id));
      if (child) {
        const allowed = can(actor, 'child.read', {
          parentId: child.parentUserId,
          teamId: child.teamId,
          parentBlocked: await blockedBetween(db, u.id, child.parentUserId),
        });
        if (!allowed) throw notFound();
        return (await childProfiles([child], origin(request)))[0]!;
      }

      const [t] = await db
        .select()
        .from(users)
        .where(and(eq(users.id, id), isNull(users.deletedAt)));
      if (!t) throw notFound();

      const [targetTeamIds, blocked, shares, liveMap] = await Promise.all([
        teamIdsOf(db, t.id),
        blockedBetween(db, u.id, t.id),
        sharesOpenCommunity(u.id, t.id),
        liveCards(db, [t.id]),
      ]);
      const live = liveMap.get(t.id);
      const facts = live
        ? cardFactsOf(
            live,
            {
              role: t.userType,
              openToRecruiting: t.openToRecruiting,
              suspended: t.status === 'suspended',
            },
            blocked,
          )
        : null;
      const readable = can(actor, 'person.read', {
        id: t.id,
        role: t.userType,
        teamIds: targetTeamIds,
        companyId: t.orgId,
        card: facts,
        blocked,
        sharesOpenCommunity: shares,
      });
      if (!readable) throw notFound();

      const summary = userSummary(t);
      if (t.userType === 'teen') {
        const teamMap = await teamSummaries(db, targetTeamIds);
        return {
          kind: 'teen' as const,
          user: summary,
          teams: targetTeamIds.flatMap((id) => teamMap.get(id) ?? []),
        };
      }

      const shownTeamIds = visibleTeamIds(
        { id: t.id, role: t.userType, teamIds: targetTeamIds },
        { id: u.id, role: u.role, teamIds: actor.teamIds as string[] },
      );
      let card: PersonProfile['card'] = null;
      let contact: PersonProfile['contact'] = {};
      let cardTeamId: string | null = null;
      if (live && facts && hasImpactCard(t.userType) && can(actor, 'card.read', facts)) {
        cardTeamId = payloadOf(live).teamId ?? null;
        const sharing = await contactSharing(db, t.id);
        const audience = contactAudience(actor, facts);
        const all: ContactSharing = { email: true, phone: true, linkedin: true };
        const none: ContactSharing = { email: false, phone: false, linkedin: false };
        const chosen = {
          owner: all,
          recruiters: sharing.recruiters,
          families: sharing.families,
          none,
        }[audience];
        // Profiles show contacts only to the audiences the athlete chose; teens never get any.
        contact = profileContact(
          t.id,
          u.id,
          shareContact(
            { email: t.contactEmail, phone: t.phone, linkedinUrl: t.linkedinUrl },
            chosen,
          ),
        );
      }
      const teamMap = await teamSummaries(db, [
        ...shownTeamIds,
        ...(cardTeamId ? [cardTeamId] : []),
      ]);
      if (live && facts && hasImpactCard(t.userType) && can(actor, 'card.read', facts)) {
        card = faceOf(live, t, cardTeamId ? (teamMap.get(cardTeamId) ?? null) : null, true);
      }

      let company: PersonProfile['company'] = null;
      if (t.userType === 'recruiter' && t.orgId) {
        const [org] = await db
          .select({ id: orgs.id, name: orgs.name })
          .from(orgs)
          .where(eq(orgs.id, t.orgId));
        company = org ?? null;
      }
      return {
        kind: 'person' as const,
        user: summary,
        teams: shownTeamIds.flatMap((id) => teamMap.get(id) ?? []),
        communities:
          u.role === 'recruiter' ? [] : await listedCommunities(t, u, actor.teamIds as string[]),
        card,
        contact,
        company,
      };
    },
  );

  app.get(
    '/children',
    { schema: { response: { 200: z.array(ChildProfile) } } },
    async (request) => {
      const u = await requireRole(request, 'parent');
      const rows = await db
        .select()
        .from(children)
        .where(eq(children.parentUserId, u.id))
        .orderBy(asc(children.createdAt), asc(children.id));
      return childProfiles(rows, origin(request));
    },
  );

  app.patch(
    '/children/:id',
    { schema: { params: IdParams, body: UpdateChildRequest, response: { 200: ChildProfile } } },
    async (request) => {
      const u = await requireRole(request, 'parent');
      const { firstName, age, bio } = request.body;
      const [updated] = await db
        .update(children)
        .set({
          ...(firstName !== undefined ? { firstName } : {}),
          ...(age !== undefined ? { age } : {}),
          ...(bio !== undefined ? { bio: bio || null } : {}),
        })
        .where(and(eq(children.id, request.params.id), eq(children.parentUserId, u.id)))
        .returning();
      if (!updated) throw httpError(404, 'No such child');
      return (await childProfiles([updated], origin(request)))[0]!;
    },
  );

  // Settings -------------------------------------------------------------------------------------

  /** Official, approved interest communities the user is in, with their opt-in. */
  const searchableOf = async (db_: Db, userId: string) => {
    const rows = await db_
      .select({
        id: communities.id,
        name: communities.name,
        on: memberships.recruiterSearchOptIn,
      })
      .from(memberships)
      .innerJoin(communities, eq(communities.id, memberships.communityId))
      .where(
        and(
          eq(memberships.userId, userId),
          eq(communities.kind, 'interest'),
          eq(communities.official, true),
          eq(communities.status, 'approved'),
        ),
      )
      .orderBy(asc(communities.createdAt), asc(communities.id));
    return rows.map((r) => ({ community: { id: r.id, name: r.name }, on: r.on }));
  };

  const settingsFor = async (u: Viewer): Promise<MySettings> => {
    const holder = hasImpactCard(u.role);
    const [live, owner, sharing, searchable] = await Promise.all([
      holder ? liveCards(db, [u.id]).then((m) => m.get(u.id)) : undefined,
      db
        .select()
        .from(users)
        .where(eq(users.id, u.id))
        .then((r) => r[0]!),
      holder ? contactSharing(db, u.id) : undefined,
      holder ? searchableOf(db, u.id) : [],
    ]);
    const published = live?.status === 'published';
    const reason = recruitingReason(u.role, published);
    return {
      contact: live
        ? { email: owner.contactEmail, phone: owner.phone, linkedinUrl: owner.linkedinUrl }
        : null,
      familiesSee: live && sharing ? sharing.families : null,
      recruitersSee: live && sharing ? sharing.recruiters : null,
      cardPublished: published,
      openToRecruiting: {
        on: !!live && owner.openToRecruiting,
        allowed: reason === null,
        reason,
      },
      searchable,
    };
  };

  app.get('/me/settings', { schema: { response: { 200: MySettings } } }, async (request) =>
    settingsFor(await viewer(request)),
  );

  app.put(
    '/me/settings',
    { schema: { body: UpdateMySettingsRequest, response: { 200: MySettings } } },
    async (request) => {
      const u = await viewer(request);
      const actor = await actorOf(db, u);
      const { contact, familiesSee, recruitersSee, openToRecruiting, searchable } = request.body;
      const touchesCard =
        contact !== undefined || familiesSee !== undefined || recruitersSee !== undefined;

      await db.transaction(async (tx) => {
        // Serialise this person's settings changes, so each consent record sees the one before.
        const [owner] = await tx.select().from(users).where(eq(users.id, u.id)).for('update');
        if (!owner) throw httpError(401, 'Sign in first');
        const live = hasImpactCard(u.role) ? (await liveCards(tx, [u.id])).get(u.id) : undefined;
        const published = live?.status === 'published';

        const refused = settingsChangeProblem({
          role: u.role,
          touchesCard,
          openToRecruiting,
          searchableCount: searchable?.length ?? 0,
          hasCard: !!live,
          published,
        });
        if (refused) throw httpError(refused.status, refused.error);

        // Check every opt-in before applying any, so a refused request changes and records nothing.
        const wanted = searchable ?? [];
        const rows = wanted.length
          ? await tx
              .select({
                community: communities,
                optIn: memberships.recruiterSearchOptIn,
                memberId: memberships.id,
              })
              .from(communities)
              .leftJoin(
                memberships,
                and(eq(memberships.communityId, communities.id), eq(memberships.userId, u.id)),
              )
              .where(
                inArray(
                  communities.id,
                  wanted.map((s) => s.communityId),
                ),
              )
          : [];
        const byId = new Map(rows.map((r) => [r.community.id, r]));
        const findable = wanted.map((s) => {
          const r = byId.get(s.communityId);
          const c = r?.community;
          const isMember =
            !!r &&
            (c!.kind === 'team'
              ? !!c!.teamId && actor.teamIds.includes(c!.teamId)
              : c!.kind === 'team_impact'
                ? u.role !== 'recruiter'
                : r.memberId !== null);
          if (
            !c ||
            !can(actor, 'community.see', communityFacts(c, isMember, flags.medicalCommunities))
          ) {
            throw httpError(404, 'No such community');
          }
          const problem = findableProblem(
            {
              community: { kind: c.kind, official: c.official },
              isMember: r.memberId !== null,
              cardPublished: published,
            },
            s.on,
          );
          if (problem) throw httpError(400, problem);
          return { c, on: s.on, was: r.optIn ?? false };
        });
        for (const { c, on, was } of findable) {
          await tx
            .update(memberships)
            .set({ recruiterSearchOptIn: on })
            .where(and(eq(memberships.communityId, c.id), eq(memberships.userId, u.id)));
          await recordConsent(tx, u.id, consentFlags.findableIn(c.id), was, on);
        }

        if (live) {
          if (contact) {
            await tx
              .update(users)
              .set({
                ...(contact.email !== undefined ? { contactEmail: contact.email } : {}),
                ...(contact.phone !== undefined ? { phone: contact.phone } : {}),
                ...(contact.linkedinUrl !== undefined ? { linkedinUrl: contact.linkedinUrl } : {}),
              })
              .where(eq(users.id, u.id));
          }
          // Each sharing choice that changes is a consent record; contact values are not.
          const sharing = await contactSharing(tx, u.id);
          const apply = async (
            scope: 'family' | 'recruiter',
            current: ContactSharing,
            next: Partial<ContactSharing> | undefined,
            flag: (channel: keyof ContactSharing) => string,
          ) => {
            for (const channel of ['email', 'phone', 'linkedin'] as const) {
              const on = next?.[channel];
              if (on === undefined) continue;
              await setVisibility(tx, u.id, scope, channel, on);
              await recordConsent(tx, u.id, flag(channel), current[channel], on);
            }
          };
          await apply('family', sharing.families, familiesSee, consentFlags.familiesSee);
          await apply('recruiter', sharing.recruiters, recruitersSee, consentFlags.recruitersSee);
          if (openToRecruiting !== undefined) {
            await recordConsent(
              tx,
              u.id,
              consentFlags.openToRecruiting,
              owner.openToRecruiting,
              openToRecruiting,
            );
            await tx.update(users).set({ openToRecruiting }).where(eq(users.id, u.id));
          }
          await tx.update(cards).set({ updatedAt: new Date() }).where(eq(cards.id, live.id));
        }
      });
      return settingsFor(u);
    },
  );

  /** The signed-in user's consent history: every privacy choice they made, newest first. */
  app.get(
    '/me/consent-history',
    { schema: { response: { 200: ConsentHistory } } },
    async (request) => {
      const u = await viewer(request);
      const rows = await db
        .select({
          flag: consentRecords.flag,
          value: consentRecords.value,
          recordedAt: consentRecords.createdAt,
        })
        .from(consentRecords)
        .where(eq(consentRecords.userId, u.id))
        .orderBy(desc(consentRecords.createdAt), desc(consentRecords.id));
      return rows.map((r) => ({ ...r, recordedAt: r.recordedAt.toISOString() }));
    },
  );
};
