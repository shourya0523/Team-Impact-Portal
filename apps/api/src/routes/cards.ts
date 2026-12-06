import { randomUUID } from 'node:crypto';
import { and, desc, eq, inArray, isNotNull, sql } from 'drizzle-orm';
import type { FastifyRequest } from 'fastify';
import { z } from 'zod';
import {
  CardExport,
  CardFields,
  CardVersion,
  canExportCard,
  classYearProblem,
  hasImpactCard,
  ConfirmResumeRequest,
  consentFlags,
  MyCardState,
  RESUME_UPLOAD_LIMITS,
  type ResumeExtraction,
  ResumeExtraction as ResumeExtractionSchema,
  ResumeUploadRequest,
  UpdateCardRequest,
} from '@team-impact/contracts';
import { cards, media, users } from '../db/schema';
import type { Db } from '../db/client';
import { track } from '../events-log';
import {
  cardExportFileName,
  checkPublish,
  CURRENT_SEASON,
  extractionFromFields,
  extractionFromReading,
  fieldsFromLabelledText,
  withoutBadClassYear,
} from '../policy';
import { readResume } from '../resume';
import type { ZodApp } from '../zod';
import { httpError, teamIdsOf, type Viewer } from './context';
import type { RealRouteDeps } from './deps';
import {
  companyOfOwner,
  contactSharing,
  faceOf,
  liveCards,
  payloadOf,
  recordConsent,
  setVisibility,
  teamSummaries,
  userRow,
} from './profile-data';

/** Real resume reads (with a file) per athlete per hour. */
export const RESUME_READS_PER_HOUR = 10;

/** Refuses a class year the athlete can't have (smoke test B7), wherever it's sent. */
const checkClassYear = (role: Viewer['role'], year: number | null | undefined) => {
  const problem = year === undefined || year === null ? null : classYearProblem(role, year);
  if (problem) throw httpError(400, problem);
};

/** Merges `fields` into the athlete's draft row (made on first save). */
const saveDraft = async (db: Db, athleteId: string, fields: UpdateCardRequest) => {
  await db
    .insert(cards)
    .values({
      athleteId,
      season: String(CURRENT_SEASON),
      version: 0,
      status: 'draft',
      payload: fields,
    })
    .onConflictDoUpdate({
      target: cards.athleteId,
      targetWhere: sql`${cards.status} = 'draft'`,
      set: { payload: sql`${cards.payload} || ${JSON.stringify(fields)}::jsonb` },
    });
};

/** The athlete's unsaved edits, or null. */
const draftOf = async (db: Db, athleteId: string): Promise<UpdateCardRequest | null> => {
  const [row] = await db
    .select({ payload: cards.payload })
    .from(cards)
    .where(and(eq(cards.athleteId, athleteId), eq(cards.status, 'draft')));
  return row ? (row.payload as UpdateCardRequest) : null;
};

/** The extraction waiting on review, if any. Confirmed and discarded ones keep no text. */
const pendingResumeOf = async (db: Db, athleteId: string) => {
  const [row] = await db
    .select({ id: media.id, payload: media.parsedPayload })
    .from(media)
    .where(
      and(
        eq(media.ownerUserId, athleteId),
        eq(media.purpose, 'resume'),
        inArray(media.parseStatus, ['parsed', 'failed']),
      ),
    )
    .orderBy(desc(media.createdAt))
    .limit(1);
  return row ? { id: row.id, extraction: row.payload as ResumeExtraction } : null;
};

/**
 * After the account is renamed (`PATCH /me`), the name waiting in an unpublished draft follows, so
 * publishing it later doesn't bring the old name back. The live card already shows the account's
 * name, and earlier published versions keep the name they were published with.
 */
export const renameCardDraft = async (
  db: Db,
  userId: string,
  name: { firstName: string; lastName: string },
): Promise<void> => {
  const draft = await draftOf(db, userId);
  if (!draft) return;
  const next = {
    ...draft,
    ...(draft.firstName !== undefined ? { firstName: name.firstName } : {}),
    ...(draft.lastName !== undefined ? { lastName: name.lastName } : {}),
  };
  await db
    .update(cards)
    .set({ payload: next })
    .where(and(eq(cards.athleteId, userId), eq(cards.status, 'draft')));
};

/**
 * The owner's own Impact Card: draft, resume upload and review, publish, history, export. Every
 * account but staff holds one (`hasImpactCard`, open community §3); its face depends on the
 * owner's role. Children have no account, so a parent can't make a card for a child. A teen's card
 * stays with their team and is never exported. Twin of `src/mock/routes/cards.ts`.
 *
 * Versions: each publish is a new `cards` row (the live one is `published`, the one it replaces
 * becomes `archived`); the athlete's unsaved edits are one `draft` row; the pending resume reading
 * is a `media` row (`purpose = 'resume'`) whose `parsed_payload` is shown only to the athlete and
 * reaches the draft only when they confirm it.
 */
export const registerCardRoutes = (app: ZodApp, deps: RealRouteDeps): void => {
  const { db, guards, resume } = deps;
  /** The signed-in card holder: everyone but staff. */
  const athlete = async (request: FastifyRequest) => {
    const u = await guards.viewer(request);
    if (!hasImpactCard(u.role)) throw httpError(403, 'Not available for your role');
    return u;
  };

  /** Each real read runs pdf.js (or OCR), the expensive part, so an athlete gets a few an hour. */
  const reads = new Map<string, number[]>();
  const takeRead = (userId: string) => {
    const since = Date.now() - 60 * 60 * 1000;
    const recent = (reads.get(userId) ?? []).filter((at) => at > since);
    if (recent.length >= RESUME_READS_PER_HOUR) {
      throw httpError(
        429,
        'That’s a lot of resumes for one hour. Try again later, or type your card in.',
      );
    }
    reads.set(userId, [...recent, Date.now()]);
  };

  const myCardState = async (u: Viewer): Promise<MyCardState> => {
    const [live, draft, pending, owner, sharing] = await Promise.all([
      liveCards(db, [u.id]).then((m) => m.get(u.id)),
      draftOf(db, u.id),
      pendingResumeOf(db, u.id),
      userRow(db, u.id),
      contactSharing(db, u.id),
    ]);
    let card: MyCardState['card'] = null;
    if (live && owner) {
      const teamId = payloadOf(live).teamId;
      const team = teamId
        ? ((await teamSummaries(db, [teamId], deps.links.apiUrl)).get(teamId) ?? null)
        : null;
      const published = live.status === 'published';
      card = {
        ...faceOf(live, owner, team, true, await companyOfOwner(db, owner)),
        contact: {
          email: owner.contactEmail,
          phone: owner.phone,
          linkedinUrl: owner.linkedinUrl,
        },
        visibility: {
          published,
          openToRecruiting: published && owner.openToRecruiting,
          familiesSee: sharing.families,
          recruitersSee: sharing.recruiters,
        },
        isCurrent: true,
        updatedAt: live.updatedAt.toISOString(),
      };
    }
    return {
      card,
      draft,
      pendingResume: pending?.extraction ?? null,
      currentSeason: CURRENT_SEASON,
    };
  };

  app.get('/cards/me', { schema: { response: { 200: MyCardState } } }, async (request) =>
    myCardState(await athlete(request)),
  );

  /** Saves unpublished edits. Nobody else sees them until the athlete publishes. */
  app.put(
    '/cards/me',
    { schema: { body: UpdateCardRequest, response: { 200: MyCardState } } },
    async (request) => {
      const u = await athlete(request);
      checkClassYear(u.role, request.body.classYear);
      await saveDraft(db, u.id, request.body);
      return myCardState(u);
    },
  );

  app.post('/cards/me/publish', { schema: { response: { 200: MyCardState } } }, async (request) => {
    const u = await athlete(request);
    await db.transaction(async (tx) => {
      // One publish at a time per athlete, so versions number cleanly.
      const [owner] = await tx.select().from(users).where(eq(users.id, u.id)).for('update');
      if (!owner) throw httpError(401, 'Sign in first');
      const live = (await liveCards(tx, [u.id])).get(u.id);
      const draft = (await draftOf(tx, u.id)) ?? {};
      const livePayload = live ? payloadOf(live) : null;

      // The live card's fields (or a blank start) under the draft, checked like any input.
      const face = live ? faceOf(live, owner, null, true) : null;
      const base = face
        ? Object.fromEntries(
            Object.keys(CardFields.shape).map((k) => [k, (face as Record<string, unknown>)[k]]),
          )
        : { firstName: owner.firstName, lastName: owner.lastName, skills: [] };
      const checked = checkPublish(u.role, base, draft);
      if ('error' in checked) throw httpError(400, checked.error);
      const data = checked.data;

      const teamId = livePayload
        ? (livePayload.teamId ?? null)
        : ((await teamIdsOf(tx, u.id))[0] ?? null);
      const team = teamId
        ? (await teamSummaries(tx, [teamId], deps.links.apiUrl)).get(teamId)
        : undefined;
      const season = String(CURRENT_SEASON);
      const [versions] = await tx
        .select({ latest: sql<number>`coalesce(max(${cards.version}), 0)::int` })
        .from(cards)
        .where(
          and(eq(cards.athleteId, u.id), eq(cards.season, season), sql`${cards.status} <> 'draft'`),
        );
      const now = new Date();
      // The version it replaces stays in the history, no longer live.
      await tx
        .update(cards)
        .set({ status: 'archived' })
        .where(and(eq(cards.athleteId, u.id), eq(cards.status, 'published')));
      const [row] = await tx
        .insert(cards)
        .values({
          athleteId: u.id,
          season,
          version: (versions?.latest ?? 0) + 1,
          status: 'published',
          publishedAt: now,
          sport: team?.sport ?? null,
          division: team?.division ?? null,
          position: data.position,
          gradYear: data.classYear,
          major: data.major,
          region: data.region,
          city: data.city,
          payload: {
            teamId,
            // The photo isn't a card field, so it's carried over from the draft here.
            photoUrl:
              draft.photoUrl !== undefined ? draft.photoUrl : (livePayload?.photoUrl ?? null),
            jerseyNumber: data.jerseyNumber,
            hometown: data.hometown,
            experience: data.experience,
            skills: data.skills,
            lookingFor: data.lookingFor,
            story: data.story,
            offers: data.offers,
            hiringFor: data.hiringFor,
            firstName: data.firstName,
            lastName: data.lastName,
          },
        })
        .returning();
      await tx.delete(cards).where(and(eq(cards.athleteId, u.id), eq(cards.status, 'draft')));
      await tx
        .update(users)
        .set({
          major: data.major,
          hometown: data.hometown,
          gradYear: data.classYear,
          ...(live ? {} : { contactEmail: owner.email }),
        })
        .where(eq(users.id, u.id));

      if (!live) {
        // A new card shares email by default; those choices are consents too (PRD §6).
        for (const scope of ['family', 'recruiter'] as const) {
          for (const channel of ['email', 'phone', 'linkedin'] as const) {
            await setVisibility(tx, u.id, scope, channel, channel === 'email');
          }
        }
        await recordConsent(tx, u.id, consentFlags.familiesSee('email'), false, true);
        await recordConsent(tx, u.id, consentFlags.recruitersSee('email'), false, true);
      }
      await track(tx, u.id, { name: 'card.published', properties: { cardId: row!.id } });
    });
    return myCardState(u);
  });

  /** Hides the card from everyone else at once, recruiter search included. Edits are kept. */
  app.post(
    '/cards/me/unpublish',
    { schema: { response: { 200: MyCardState } } },
    async (request) => {
      const u = await athlete(request);
      await db.transaction(async (tx) => {
        const [owner] = await tx.select().from(users).where(eq(users.id, u.id)).for('update');
        const live = (await liveCards(tx, [u.id])).get(u.id);
        if (!owner || !live) throw httpError(400, 'You have no Impact Card yet.');
        await tx
          .update(cards)
          .set({ status: 'archived' })
          .where(and(eq(cards.athleteId, u.id), eq(cards.status, 'published')));
        // Recruiting goes off too, so republishing never puts the athlete back in front of
        // recruiters without them turning it on again.
        await recordConsent(tx, u.id, consentFlags.openToRecruiting, owner.openToRecruiting, false);
        await tx.update(users).set({ openToRecruiting: false }).where(eq(users.id, u.id));
        await tx.update(cards).set({ updatedAt: new Date() }).where(eq(cards.id, live.id));
      });
      return myCardState(u);
    },
  );

  app.get(
    '/cards/me/history',
    { schema: { response: { 200: z.array(CardVersion) } } },
    async (request) => {
      const u = await athlete(request);
      const [rows, owner] = await Promise.all([
        db
          .select()
          .from(cards)
          .where(
            and(
              eq(cards.athleteId, u.id),
              sql`${cards.status} <> 'draft'`,
              isNotNull(cards.publishedAt),
            ),
          )
          .orderBy(desc(cards.season), desc(cards.version)),
        userRow(db, u.id),
      ]);
      const teamIds = rows.flatMap((r) => payloadOf(r).teamId ?? []);
      const summaries = await teamSummaries(db, teamIds, deps.links.apiUrl);
      const company = await companyOfOwner(db, owner!);
      return rows.map((r) => ({
        version: r.version,
        season: Number(r.season),
        publishedAt: r.publishedAt!.toISOString(),
        // As it was published: its own name, never today's.
        face: faceOf(r, owner!, summaries.get(payloadOf(r).teamId ?? '') ?? null, false, company),
      }));
    },
  );

  /**
   * Resume upload (TI-113). With `fileBase64` the real reader runs (src/resume): the bytes stay in
   * memory and are dropped when the request ends, so the raw file is never stored. With only
   * `text`, the labelled lines are read the same way (the mock's stand-in path, kept so the flow
   * can be tried without a file). Either way the extraction waits for review and touches neither
   * the draft nor the card.
   */
  app.post(
    '/cards/me/resume',
    {
      // The JSON body carries the file as base64 (4/3 of 5 MB, plus the other fields).
      bodyLimit: 8 * 1024 * 1024,
      schema: { body: ResumeUploadRequest, response: { 200: ResumeExtractionSchema } },
    },
    async (request) => {
      const u = await athlete(request);
      const { fileName, mimeType, fileBase64, text, sizeBytes } = request.body;
      const id = randomUUID();
      const now = new Date().toISOString();
      let extraction: ResumeExtraction;
      if (fileBase64) {
        const bytes = Buffer.from(fileBase64, 'base64');
        if (bytes.byteLength > RESUME_UPLOAD_LIMITS.maxBytes) {
          throw httpError(
            400,
            `Resumes can be up to ${RESUME_UPLOAD_LIMITS.maxBytes / 2 ** 20} MB`,
          );
        }
        takeRead(u.id);
        const reading = await readResume({ bytes, mimeType, fileName }, resume);
        if (reading.reason === 'busy') {
          throw httpError(429, 'Lots of resumes are being read right now. Try again in a minute.');
        }
        if (reading.reason === 'wrong_file_type') {
          throw httpError(400, 'That file doesn’t match its type. Upload a PDF or a photo.');
        }
        if (reading.reason === 'too_many_pages') {
          throw httpError(400, `Resumes can be up to ${RESUME_UPLOAD_LIMITS.maxPages} pages`);
        }
        extraction = extractionFromReading(id, reading, fileName, now);
      } else if (text !== undefined) {
        extraction = extractionFromFields(id, fileName, fieldsFromLabelledText(text), now);
      } else {
        throw httpError(400, 'Send the resume file');
      }
      extraction = withoutBadClassYear(extraction, u.role);
      // One reading waits at a time: a new one replaces it.
      await db.transaction(async (tx) => {
        await tx.delete(media).where(and(eq(media.ownerUserId, u.id), eq(media.purpose, 'resume')));
        await tx.insert(media).values({
          id,
          ownerUserId: u.id,
          purpose: 'resume',
          // Never served: there is no file, only the reading (GET /media/:id answers 404).
          status: 'pending',
          storageKey: `resume/${id}`,
          mimeType,
          sizeBytes,
          parseStatus: extraction.failed ? 'failed' : 'parsed',
          parsedPayload: extraction,
        });
      });
      return extraction;
    },
  );

  /** The athlete's accepted (and corrected) fields go into the draft; the rest are dropped. */
  app.post(
    '/cards/me/resume/confirm',
    { schema: { body: ConfirmResumeRequest, response: { 200: MyCardState } } },
    async (request) => {
      const u = await athlete(request);
      const pending = await pendingResumeOf(db, u.id);
      if (!pending || pending.id !== request.body.draftId) {
        throw httpError(404, 'No resume waiting for review');
      }
      checkClassYear(u.role, request.body.fields.classYear);
      await db.transaction(async (tx) => {
        await saveDraft(tx, u.id, request.body.fields);
        // Confirmed: the extracted text is no longer kept.
        await tx
          .update(media)
          .set({ parseStatus: 'confirmed', parsedPayload: null })
          .where(eq(media.id, pending.id));
      });
      return myCardState(u);
    },
  );

  app.post(
    '/cards/me/resume/discard',
    { schema: { response: { 200: MyCardState } } },
    async (request) => {
      const u = await athlete(request);
      await db
        .delete(media)
        .where(
          and(
            eq(media.ownerUserId, u.id),
            eq(media.purpose, 'resume'),
            inArray(media.parseStatus, ['parsed', 'failed']),
          ),
        );
      return myCardState(u);
    },
  );

  /**
   * The face a PNG export may draw: published cards of every holder but teens (their card stays
   * with their team), and children have none, so neither ends up in an export. No contact details.
   */
  app.post('/cards/me/export', { schema: { response: { 200: CardExport } } }, async (request) => {
    const u = await athlete(request);
    if (!canExportCard(u.role)) throw httpError(403, 'Teen cards stay with your team');
    const live = (await liveCards(db, [u.id])).get(u.id);
    if (live?.status !== 'published') throw httpError(400, 'Publish your Impact Card first');
    const teamId = payloadOf(live).teamId;
    const team = teamId
      ? ((await teamSummaries(db, [teamId], deps.links.apiUrl)).get(teamId) ?? null)
      : null;
    const owner = (await userRow(db, u.id))!;
    const face = faceOf(live, owner, team, true, await companyOfOwner(db, owner));
    return { face, fileName: cardExportFileName(face) };
  });
};
