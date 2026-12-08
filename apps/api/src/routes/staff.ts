import { and, asc, count, desc, eq, inArray, isNotNull, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';
import {
  Company,
  IdentitySearchLogEntry,
  IdParams,
  ModerationTicket,
  REPORT_REASONS,
  ResolveTicketRequest,
  SetCommunityCategoryRequest,
  SetCommunityOfficialRequest,
  StaffCommunity,
  Team,
} from '@team-impact/contracts';
import {
  communities,
  eventsLog,
  moderationActions,
  moderationTickets,
  orgDomains,
  orgs,
  posts,
  reports,
  users,
} from '../db/schema';
import {
  ALREADY_DECIDED,
  authorActionToTake,
  noAuthorMessage,
  officialRefusal,
  ticketDecision,
} from '../policy';
import type { ZodApp } from '../zod';
import { actorOf, httpError } from './context';
import type { RealRouteDeps } from './deps';
import {
  applyResolution,
  authorOf,
  cannotSuspend,
  findPerson,
  loadCommunities,
  loadTeams,
  logAction,
  staffCommunityOr404,
  summaries,
  suspend,
  warn,
} from './staff-support';

type Ticket = typeof moderationTickets.$inferSelect;
type TargetKind = 'post' | 'comment' | 'event' | 'profile' | 'community';

/** The contract's target kind for a stored one: a person (or child) is a profile. */
const kindOf = (t: Ticket['targetType']): TargetKind | null =>
  t === 'user' ? 'profile' : t === 'card' ? null : t;

const REASONS: readonly string[] = REPORT_REASONS;

/**
 * Real routes for this area (migration phase 8, docs/real-api-migration.md): staff overview,
 * moderation tickets, identity-search log, communities. Twin of `src/mock/routes/staff.ts`: same
 * paths, contracts, status codes and messages. Staff only.
 */
export const registerStaffRoutes = (app: ZodApp, deps: RealRouteDeps): void => {
  const { db, flags } = deps;
  const { requireRole } = deps.guards;

  /**
   * Tickets in the contract's shape: reasons and report counts come from their reports, and a
   * post's photo from the post as it is now (a taken-down photo is already off it).
   */
  const toTickets = async (rows: Ticket[]) => {
    if (rows.length === 0) return [];
    const postIds = rows.filter((t) => t.targetType === 'post').map((t) => t.targetId);
    const photos = postIds.length
      ? await db
          .select({ id: posts.id, imageMediaId: posts.imageMediaId })
          .from(posts)
          .where(and(inArray(posts.id, postIds), isNotNull(posts.imageMediaId)))
      : [];
    const photoOf = new Map(photos.map((p) => [p.id, p.imageMediaId]));
    const filed = await db
      .select({ ticketId: reports.ticketId, reason: reports.reason })
      .from(reports)
      .where(
        inArray(
          reports.ticketId,
          rows.map((t) => t.id),
        ),
      )
      .orderBy(asc(reports.createdAt), asc(reports.id));
    const byTicket = new Map<string, string[]>();
    for (const r of filed)
      byTicket.set(r.ticketId!, [...(byTicket.get(r.ticketId!) ?? []), r.reason]);
    return rows.flatMap((t) => {
      const kind = kindOf(t.targetType);
      if (!kind) return [];
      const all = byTicket.get(t.id) ?? [];
      return [
        {
          id: t.id,
          target: { kind, id: t.targetId },
          preview: t.preview,
          imageMediaId: (kind === 'post' && photoOf.get(t.targetId)) || null,
          reasons: [
            ...new Set(all.filter((r) => REASONS.includes(r))),
          ] as ModerationTicket['reasons'],
          reportCount: all.length,
          flags: t.flags,
          status: t.status,
          resolution: t.resolution,
          createdAt: t.createdAt.toISOString(),
        },
      ];
    });
  };

  app.get('/staff/teams', { schema: { response: { 200: z.array(Team) } } }, async (request) => {
    await requireRole(request, 'staff');
    return loadTeams(db, deps.links.apiUrl);
  });

  app.get(
    '/staff/companies',
    { schema: { response: { 200: z.array(Company) } } },
    async (request) => {
      await requireRole(request, 'staff');
      const [rows, domains, recruiters] = await Promise.all([
        db.select().from(orgs).orderBy(asc(orgs.createdAt), asc(orgs.id)),
        db.select().from(orgDomains).orderBy(asc(orgDomains.domain)),
        db
          .select({ orgId: users.orgId, n: count() })
          .from(users)
          .where(and(isNotNull(users.orgId), isNull(users.deletedAt)))
          .groupBy(users.orgId),
      ]);
      const recruiterCount = new Map(recruiters.map((r) => [r.orgId, r.n]));
      return rows.map((o) => ({
        id: o.id,
        name: o.name,
        domains: domains.filter((d) => d.orgId === o.id).map((d) => d.domain),
        status: o.status,
        recruiterCount: recruiterCount.get(o.id) ?? 0,
        createdAt: o.createdAt.toISOString(),
      }));
    },
  );

  app.get(
    '/staff/moderation/tickets',
    { schema: { response: { 200: z.array(ModerationTicket) } } },
    async (request) => {
      await requireRole(request, 'staff');
      // Open first, then newest first.
      const rows = await db
        .select()
        .from(moderationTickets)
        .orderBy(
          sql`(${moderationTickets.status} = 'resolved')`,
          desc(moderationTickets.createdAt),
          desc(moderationTickets.id),
        );
      return toTickets(rows);
    },
  );

  app.post(
    '/staff/moderation/tickets/:id/resolve',
    {
      schema: { params: IdParams, body: ResolveTicketRequest, response: { 200: ModerationTicket } },
    },
    async (request) => {
      const staff = await requireRole(request, 'staff');
      const [ticket] = await db
        .select()
        .from(moderationTickets)
        .where(eq(moderationTickets.id, request.params.id));
      const kind = ticket && kindOf(ticket.targetType);
      if (!ticket || !kind) throw httpError(404, 'No such ticket');
      const { resolution, authorAction, note } = request.body;

      const decision = ticketDecision(ticket, resolution);
      if (decision === 'conflict') throw httpError(409, ALREADY_DECIDED);

      const logged = await db
        .select({ action: moderationActions.action })
        .from(moderationActions)
        .where(eq(moderationActions.ticketId, ticket.id));
      const action = authorActionToTake(
        authorAction,
        logged.map((e) => e.action),
      );

      // Check the author action first, so a refused suspension leaves the ticket untouched.
      let author: Awaited<ReturnType<typeof findPerson>>;
      if (action) {
        const { authorId } = await authorOf(db, { kind, id: ticket.targetId });
        author = authorId ? await findPerson(db, authorId) : undefined;
        if (!author) throw httpError(400, noAuthorMessage(kind));
        if (action === 'suspend') {
          const refused = await cannotSuspend(db, author);
          if (refused) throw httpError(refused.status, refused.message);
        }
      }

      await db.transaction(async (tx) => {
        if (decision === 'decide') {
          await tx
            .update(moderationTickets)
            .set({ status: 'resolved', resolution, resolvedAt: new Date() })
            .where(eq(moderationTickets.id, ticket.id));
          await tx
            .update(reports)
            .set({ state: resolution === 'remove' ? 'actioned' : 'dismissed' })
            .where(eq(reports.ticketId, ticket.id));
          // Remove takes the item down; keep approves anything still held for review.
          await applyResolution(tx, flags, { kind, id: ticket.targetId }, resolution);
          await logAction(
            tx,
            staff.id,
            resolution === 'remove' ? 'remove' : 'keep',
            { kind, id: ticket.targetId, label: ticket.preview },
            { ticketId: ticket.id, note: note ?? null },
          );
        }
        if (author && action === 'warn') {
          await warn(
            tx,
            staff.id,
            author,
            { id: ticket.id, kind, preview: ticket.preview },
            note ?? null,
          );
        }
      });
      if (author && action === 'suspend') {
        const refused = await suspend(db, staff.id, author, {
          reason: note ?? null,
          ticketId: ticket.id,
        });
        if (refused) throw httpError(refused.status, refused.message);
      }

      const [fresh] = await db
        .select()
        .from(moderationTickets)
        .where(eq(moderationTickets.id, ticket.id));
      return (await toTickets([fresh!]))[0]!;
    },
  );

  app.get(
    '/staff/communities',
    { schema: { response: { 200: z.array(StaffCommunity) } } },
    async (request) => {
      const u = await requireRole(request, 'staff');
      const actor = await actorOf(db, u);
      const all = await loadCommunities(db, u, actor);
      return all.map(({ community, recruiterSearchOptInCount }) => ({
        community,
        recruiterSearchOptInCount,
      }));
    },
  );

  app.put(
    '/staff/communities/:id/official',
    {
      schema: {
        params: IdParams,
        body: SetCommunityOfficialRequest,
        response: { 200: StaffCommunity },
      },
    },
    async (request) => {
      const u = await requireRole(request, 'staff');
      const actor = await actorOf(db, u);
      const found = await staffCommunityOr404(db, u, actor, request.params.id);
      const c = found.community;
      const refused = officialRefusal(
        { kind: c.kind, moderation: c.moderation },
        request.body.official,
      );
      if (refused) throw httpError(400, refused);
      await db
        .update(communities)
        .set({ official: request.body.official })
        .where(eq(communities.id, c.id));
      const after = await staffCommunityOr404(db, u, actor, c.id);
      return {
        community: after.community,
        recruiterSearchOptInCount: after.recruiterSearchOptInCount,
      };
    },
  );

  /**
   * Moves an interest community between categories (general, care & resources). Same shape and
   * refusals as the official toggle: interest communities only (400), 404 for one staff can't see.
   */
  app.put(
    '/staff/communities/:id/category',
    {
      schema: {
        params: IdParams,
        body: SetCommunityCategoryRequest,
        response: { 200: StaffCommunity },
      },
    },
    async (request) => {
      const u = await requireRole(request, 'staff');
      const actor = await actorOf(db, u);
      const found = await staffCommunityOr404(db, u, actor, request.params.id);
      const c = found.community;
      if (c.kind !== 'interest') throw httpError(400, 'Only interest communities have a category');
      await db
        .update(communities)
        .set({ category: request.body.category })
        .where(and(eq(communities.id, c.id), eq(communities.kind, 'interest')));
      const after = await staffCommunityOr404(db, u, actor, c.id);
      return {
        community: after.community,
        recruiterSearchOptInCount: after.recruiterSearchOptInCount,
      };
    },
  );

  app.get(
    '/staff/identity-searches',
    { schema: { response: { 200: z.array(IdentitySearchLogEntry) } } },
    async (request) => {
      await requireRole(request, 'staff');
      // Every identity-filtered search is an `events_log` row (docs/data-model.md): the recruiter
      // is its user, and the company and community are in its properties.
      const rows = await db
        .select()
        .from(eventsLog)
        .where(and(eq(eventsLog.event, 'search.identity_filter'), isNotNull(eventsLog.userId)))
        .orderBy(desc(eventsLog.occurredAt), desc(eventsLog.id));
      const props = rows.map((r) => r.properties as { companyId?: string; communityId?: string });
      const companyIds = [...new Set(props.flatMap((p) => (p.companyId ? [p.companyId] : [])))];
      const communityIds = [
        ...new Set(props.flatMap((p) => (p.communityId ? [p.communityId] : []))),
      ];
      const [who, companies, places] = await Promise.all([
        summaries(
          db,
          rows.map((r) => r.userId),
        ),
        companyIds.length
          ? db
              .select({ id: orgs.id, name: orgs.name })
              .from(orgs)
              .where(inArray(orgs.id, companyIds))
          : [],
        communityIds.length
          ? db
              .select({ id: communities.id, name: communities.name })
              .from(communities)
              .where(inArray(communities.id, communityIds))
          : [],
      ]);
      const company = new Map(companies.map((c) => [c.id, c]));
      const community = new Map(places.map((c) => [c.id, c]));
      return rows.flatMap((r, i) => {
        const recruiter = who.get(r.userId!);
        const co = company.get(props[i]!.companyId ?? '');
        const place = community.get(props[i]!.communityId ?? '');
        return recruiter && co && place
          ? [
              {
                id: r.id,
                recruiter,
                company: co,
                community: place,
                searchedAt: r.occurredAt.toISOString(),
              },
            ]
          : [];
      });
    },
  );
};
