import { z } from 'zod';
import { CardWithContact } from './cards';
import { HexColor, Id, PageQuery, page, Timestamp } from './common';
import { RecruiterSearchFilters } from './search';
import { UserSummary } from './users';

/**
 * A shortlist: a screening pipeline (open community §6). Every list belongs to a company: all its
 * recruiters see it, add and remove athletes and see every note. Only the owner renames, refilters
 * or deletes it. Athletes are never told they're on a list, or that they were passed.
 */
export const RecruiterList = z.object({
  id: Id,
  companyId: Id,
  name: z.string(),
  color: HexColor,
  /** What it's for: role, team or hiring cycle. Everyone at the company sees it. */
  note: z.string().nullable(),
  /** What the list screens for: its deck only shows cards matching these (the search filters). */
  filters: RecruiterSearchFilters,
  /** Who made it. Null once their account is gone; then anyone at the company can manage it. */
  owner: UserSummary.nullable(),
  /** Athletes recruiters can currently see; see `RecruiterListEntry`. */
  athleteCount: z.number().int().nonnegative(),
  createdAt: Timestamp,
  updatedAt: Timestamp,
});
export type RecruiterList = z.infer<typeof RecruiterList>;

/** Company-wide: kept when a list is deleted or the company is suspended. The athlete never sees it. */
export const RecruiterNote = z.object({
  id: Id,
  athleteId: Id,
  author: UserSummary,
  text: z.string(),
  createdAt: Timestamp,
});
export type RecruiterNote = z.infer<typeof RecruiterNote>;

const EntryBase = z.object({
  id: Id,
  /** Null once the colleague who added them has left and the list has no owner either. */
  addedBy: UserSummary.nullable(),
  addedAt: Timestamp,
});

/**
 * An athlete on a list. One who turns off open-to-recruiting (or unpublishes, or is suspended)
 * stays on it as "no longer available": no card, contacts, name or notes, because they're off the
 * employer portal entirely. They come back as they were if they turn it back on.
 */
export const RecruiterListEntry = z.discriminatedUnion('available', [
  EntryBase.extend({
    available: z.literal(true),
    card: CardWithContact,
    latestNote: RecruiterNote.nullable(),
  }),
  EntryBase.extend({ available: z.literal(false) }),
]);
export type RecruiterListEntry = z.infer<typeof RecruiterListEntry>;

export const RecruiterListDetail = RecruiterList.extend({ entries: z.array(RecruiterListEntry) });
export type RecruiterListDetail = z.infer<typeof RecruiterListDetail>;

const ListName = z.string().trim().min(1).max(60);
const ListNote = z.string().trim().max(300);

/** Names are unique within a company. A community filter follows the identity-search rules. */
export const CreateListRequest = z.object({
  name: ListName,
  color: HexColor,
  note: ListNote.optional(),
  filters: RecruiterSearchFilters.default({}),
});
export type CreateListRequest = z.infer<typeof CreateListRequest>;

export const UpdateListRequest = z.object({
  name: ListName.optional(),
  color: HexColor.optional(),
  note: ListNote.nullable().optional(),
  /** Replaces the list's filters as a whole; `{}` clears them. */
  filters: RecruiterSearchFilters.optional(),
});
export type UpdateListRequest = z.infer<typeof UpdateListRequest>;

export const AddToListRequest = z.object({ athleteId: Id });
export type AddToListRequest = z.infer<typeof AddToListRequest>;

export const CreateRecruiterNoteRequest = z.object({
  athleteId: Id,
  text: z.string().trim().min(1, 'Write a note first.').max(2000),
});
export type CreateRecruiterNoteRequest = z.infer<typeof CreateRecruiterNoteRequest>;

// Quick review: the list's deck (open community §6) ------------------------------------------------

/** `GET /lists/:id/deck?cursor`: the next cards to review for the list. */
export const DeckQuery = PageQuery;
export type DeckQuery = z.input<typeof DeckQuery>;

/**
 * One card in a list's deck: recruiter-visible, matching the list's filters, not already on the
 * list and not passed for it. Contacts are the recruiter set, as on the list itself.
 */
export const DeckItem = z.object({
  card: CardWithContact,
  latestNote: RecruiterNote.nullable(),
});
export type DeckItem = z.infer<typeof DeckItem>;

export const DeckPage = page(DeckItem);
export type DeckPage = z.infer<typeof DeckPage>;

export const DECK_DECISIONS = ['save', 'pass'] as const;

/**
 * `POST /lists/:id/deck/:athleteId`: swipe right saves the athlete to the list, swipe left passes
 * them for that list only (they can still come up in other lists' decks).
 */
export const DeckDecision = z.object({ decision: z.enum(DECK_DECISIONS) });
export type DeckDecision = z.infer<typeof DeckDecision>;

/** Path of `POST /lists/:id/deck/:athleteId`. */
export const DeckDecisionParams = z.object({ id: Id, athleteId: Id });
export type DeckDecisionParams = z.infer<typeof DeckDecisionParams>;
