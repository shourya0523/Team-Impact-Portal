import { and, asc, eq, isNull, sql } from 'drizzle-orm';
import type { FastifyRequest } from 'fastify';
import { z } from 'zod';
import {
  CalendarEvent,
  canCreateEventIn,
  EventAttendee,
  IdParams,
  isEventEnded,
  NewEventRequest,
  RsvpRequest,
} from '@team-impact/contracts';
import { BLOCKED_MESSAGE, screenNew, settleScreen, statusOf } from '../community/publish';
import {
  ctxFor,
  readableEvent,
  readsCommunity,
  seenCommunity,
  shapeCommunity,
  shapeEvents,
  summaryColumns,
  teamIdsFor,
  toSummary,
} from '../community/rows';
import { events, rsvps, users } from '../db/schema';
import { track } from '../events-log';
import { listsAttendee } from '../policy';
import type { ZodApp } from '../zod';
import { httpError } from './context';
import type { RealRouteDeps } from './deps';

/**
 * Real routes for events (migration phase 5, docs/real-api-migration.md): creating them (screened
 * before they appear, except staff's), RSVPs, and the organizer's attendee list. Twin of
 * `src/mock/routes/events.ts`. `events.going_count` moves with `rsvps` in one transaction.
 */
export const registerEventRoutes = (app: ZodApp, deps: RealRouteDeps): void => {
  const { db, flags, guards, screen } = deps;
  const ctxOf = async (request: FastifyRequest) =>
    ctxFor(db, await guards.viewer(request), flags, deps.links.apiUrl);

  app.post(
    '/communities/:id/events',
    { schema: { params: IdParams, body: NewEventRequest, response: { 201: CalendarEvent } } },
    async (request, reply) => {
      const ctx = await ctxOf(request);
      const s = await seenCommunity(ctx, request.params.id);
      // Only its creator and staff see a held community, so saying so gives nothing away.
      if (s.row.status !== 'approved') {
        throw httpError(409, 'This community is waiting for review');
      }
      if (
        !readsCommunity(ctx, s) ||
        !canCreateEventIn(ctx.viewer.role, await shapeCommunity(ctx, s))
      ) {
        throw httpError(403, 'You can’t create events in this community');
      }
      const { title, details, startsAt, endsAt, location } = request.body;
      const verdict = await screenNew(screen, ctx.viewer.role, {
        text: [title, details, location].filter(Boolean).join('\n'),
      });
      const id = await db.transaction(async (tx) => {
        const [created] = await tx
          .insert(events)
          .values({
            communityId: s.row.id,
            hostId: ctx.viewer.id,
            title,
            details: details ?? null,
            startsAt: new Date(startsAt),
            endsAt: endsAt ? new Date(endsAt) : null,
            location,
            status: statusOf(verdict),
            // The host is RSVP'd going.
            goingCount: 1,
          })
          .returning({ id: events.id });
        await tx
          .insert(rsvps)
          .values({ eventId: created!.id, userId: ctx.viewer.id, state: 'going' });
        await settleScreen(
          tx,
          flags,
          { kind: 'event', id: created!.id },
          `${title} · ${location}`,
          verdict,
        );
        return created!.id;
      });
      if (verdict.outcome === 'block') throw httpError(422, BLOCKED_MESSAGE);
      const [shaped] = await shapeEvents(ctx, [await readableEvent(ctx, id)]);
      return reply.status(201).send(shaped!);
    },
  );

  app.get(
    '/events/:id',
    { schema: { params: IdParams, response: { 200: CalendarEvent } } },
    async (request) => {
      const ctx = await ctxOf(request);
      const [shaped] = await shapeEvents(ctx, [await readableEvent(ctx, request.params.id)]);
      return shaped!;
    },
  );

  app.put(
    '/events/:id/rsvp',
    { schema: { params: IdParams, body: RsvpRequest, response: { 200: CalendarEvent } } },
    async (request) => {
      const ctx = await ctxOf(request);
      const found = await readableEvent(ctx, request.params.id);
      if (isEventEnded(found.e)) throw httpError(409, 'This event has already happened.');
      if (found.e.status !== 'approved') throw httpError(409, 'This event is waiting for review');
      const { status } = request.body;
      await db.transaction(async (tx) => {
        const [before] = await tx
          .select({ state: rsvps.state })
          .from(rsvps)
          .where(and(eq(rsvps.eventId, found.e.id), eq(rsvps.userId, ctx.viewer.id)))
          .for('update');
        await tx
          .insert(rsvps)
          .values({ eventId: found.e.id, userId: ctx.viewer.id, state: status })
          .onConflictDoUpdate({
            target: [rsvps.eventId, rsvps.userId],
            set: { state: status, respondedAt: new Date() },
          });
        const delta = Number(status === 'going') - Number(before?.state === 'going');
        if (delta) {
          await tx
            .update(events)
            .set({ goingCount: sql`greatest(0, ${events.goingCount} + ${delta})` })
            .where(eq(events.id, found.e.id));
        }
      });
      await track(db, ctx.viewer.id, {
        name: 'rsvp.set',
        properties: { calendarEventId: found.e.id, status },
      });
      const [shaped] = await shapeEvents(ctx, [await readableEvent(ctx, found.e.id)]);
      return shaped!;
    },
  );

  app.get(
    '/events/:id/rsvps',
    { schema: { params: IdParams, response: { 200: z.array(EventAttendee) } } },
    async (request) => {
      const ctx = await ctxOf(request);
      const { e, s } = await readableEvent(ctx, request.params.id);
      if (e.hostId !== ctx.viewer.id) throw httpError(403, 'Only the organizer sees who’s coming');
      const rows = await db
        .select({ user: summaryColumns, state: rsvps.state, respondedAt: rsvps.respondedAt })
        .from(rsvps)
        .innerJoin(users, eq(users.id, rsvps.userId))
        .where(and(eq(rsvps.eventId, e.id), isNull(users.deletedAt)))
        .orderBy(asc(rsvps.respondedAt), asc(rsvps.id));
      // A teen's name never appears outside a team they're on now, so not on their old team's
      // events after they leave it either: their RSVP counts, unnamed.
      const teenTeams = await teamIdsFor(
        db,
        rows.filter((r) => r.user.role === 'teen').map((r) => r.user.id),
      );
      const place = { kind: s.row.kind, teamId: s.row.teamId };
      return rows
        .filter((r) =>
          listsAttendee({ role: r.user.role, teamIds: teenTeams.get(r.user.id) ?? [] }, place),
        )
        .map((r) => ({
          user: toSummary(r.user),
          status: r.state,
          respondedAt: r.respondedAt.toISOString(),
        }));
    },
  );
};
