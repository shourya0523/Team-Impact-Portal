import {
  type Actor,
  type CardFacts,
  contactAudience,
  type ContactSharing,
  type Division,
  type RecruiterSearchFilters,
  recruiterVisible,
  type Region,
  type Role,
  type SharedContact,
} from '@team-impact/contracts';
import { shareContact } from './cards';

/**
 * Recruiter-side rules (CLAUDE.md hard rules, PRD §6, §7): who sees which contact details, which
 * communities can be a search filter, and who may manage a company's lists. Pure: callers look up
 * the facts (mock: `MockWorld`; real: rows from `routes/recruiter.ts` and `routes/lists.ts`).
 *
 * Whether a card reaches the employer portal at all is `recruiterVisible` / `can('card.read')` in
 * contracts; the real queries also apply it in SQL, so a child or teen row never reaches them.
 */

/** The athlete's contact values (the card's, or the columns on `users`). */
export interface ContactValues {
  email: string | null;
  phone: string | null;
  linkedinUrl: string | null;
}

/** What each audience has been allowed to see. */
export interface ContactChoices {
  recruiters: ContactSharing;
  families: ContactSharing;
}

const NONE: ContactSharing = { email: false, phone: false, linkedin: false };
const ALL: ContactSharing = { email: true, phone: true, linkedin: true };

/**
 * The contact details `actor` gets on a card they may read: everything for the athlete, the
 * recruiter set for recruiters, the family set for parents, nothing for anyone else. Teens never
 * get one, whatever the audience rule says.
 */
export const visibleContact = (
  actor: Actor,
  card: CardFacts,
  contact: ContactValues,
  choices: ContactChoices,
): SharedContact => {
  const audience = contactAudience(actor, card);
  if (actor.role === 'teen' && audience !== 'owner') return {};
  const sharing = {
    owner: ALL,
    recruiters: choices.recruiters,
    families: choices.families,
    none: NONE,
  }[audience];
  return shareContact(contact, sharing);
};

export const IDENTITY_FILTER_OFF = 'The community filter is off';
export const IDENTITY_FILTER_NOT_OFFICIAL = 'Only official communities can be used as filters';

/** A community named as a search filter, or null if there is none by that id. */
export interface FilterCommunityFacts {
  kind: string;
  official: boolean;
  /** `approved` once screened (mock `moderation`, database `status`). */
  moderation: string;
}

/**
 * Why a community can't be the identity-search filter, or null when it can. The filter sits behind
 * the `identitySearch` flag, and only official, approved interest communities qualify (general or
 * care & resources alike): never a team, Team Impact's or an unofficial one (CLAUDE.md).
 */
export const identityFilterRefusal = (
  flagOn: boolean,
  community: FilterCommunityFacts | null,
): string | null => {
  if (!flagOn) return IDENTITY_FILTER_OFF;
  if (
    !community ||
    community.kind !== 'interest' ||
    !community.official ||
    community.moderation !== 'approved'
  ) {
    return IDENTITY_FILTER_NOT_OFFICIAL;
  }
  return null;
};

/** A list's owner company and owner; `ownerId` null once the owner's account is gone. */
export interface ListFacts {
  companyId: string;
  ownerId: string | null;
}

/** What `viewer` may do with a list: nothing (not their company's), use it, or manage it. */
export type ListAccess = 'none' | 'use' | 'manage';

/**
 * Lists belong to a company: every recruiter there reads, adds to and notes on them; only the
 * owner renames or deletes one, and anyone there once the owner's account is gone.
 */
export const listAccess = (
  viewer: { id: string; role: Role; companyId?: string | null },
  list: ListFacts,
): ListAccess => {
  if (viewer.role !== 'recruiter' || !viewer.companyId || viewer.companyId !== list.companyId) {
    return 'none';
  }
  return list.ownerId === null || list.ownerId === viewer.id ? 'manage' : 'use';
};

/** List names are unique within a company, ignoring case and outer spaces. */
export const listNameKey = (name: string) => name.trim().toLowerCase();

// List filters and the quick-review deck (open community §6) -------------------------------------

/** What a list's filters are matched against: the card's searchable fields, plus its facts. */
export interface DeckCardFacts extends CardFacts {
  classYear: number | null;
  major: string | null;
  city: string | null;
  region: Region | null;
  /** The card's team's sport and division. */
  sport: string | null;
  division: Division | null;
  /** The card's experience entries. */
  experience: readonly { role: string; organization: string }[];
  /**
   * Official communities the athlete opted in to being found through (`recruiterSearchOptIn`).
   * Only consulted for a list's `communityId` filter.
   */
  findableCommunityIds: readonly string[];
}

const contains = (value: string | null | undefined, wanted: string | undefined) =>
  !wanted || (!!value && value.toLowerCase().includes(wanted.trim().toLowerCase()));

/**
 * Whether a card matches recruiter search filters, the way `GET /search/athletes` matches them:
 * text filters case-insensitively anywhere in the field, the rest exactly. The community filter
 * only counts with `identitySearch` on (and the caller has checked it with
 * `identityFilterRefusal`); with the flag off a saved community filter is ignored, so the list's
 * deck still works.
 */
export const matchesSearchFilters = (
  card: DeckCardFacts,
  filters: RecruiterSearchFilters,
  opts: { identitySearch: boolean },
): boolean =>
  (!filters.region || card.region === filters.region) &&
  contains(card.city, filters.city) &&
  contains(card.sport, filters.sport) &&
  contains(card.major, filters.major) &&
  (!filters.classYear || card.classYear === filters.classYear) &&
  (!filters.division || card.division === filters.division) &&
  contains(
    card.experience.map((e) => `${e.role} ${e.organization}`).join(' '),
    filters.experience,
  ) &&
  (!opts.identitySearch ||
    !filters.communityId ||
    card.findableCommunityIds.includes(filters.communityId));

/** Where a card stands with the list whose deck is being built. */
export interface DeckListFacts {
  /** The athlete is already on the list. */
  onList: boolean;
  /** A recruiter passed the athlete for this list. */
  passed: boolean;
}

/**
 * Whether a card belongs in a list's deck: on the employer portal (`recruiterVisible`: a
 * published, open-to-recruiting athlete who isn't suspended, never a teen or another role), not
 * blocked, matching the list's filters, and neither on the list nor passed for it.
 */
export const deckEligible = (
  card: DeckCardFacts,
  filters: RecruiterSearchFilters,
  list: DeckListFacts,
  opts: { identitySearch: boolean },
): boolean =>
  recruiterVisible(card) &&
  !card.blocked &&
  !list.onList &&
  !list.passed &&
  matchesSearchFilters(card, filters, opts);

export const DECK_NOT_ELIGIBLE = 'This athlete isn’t in this list’s deck';

/**
 * Why a deck decision can't be recorded, or null. The athlete must still be in the deck: a save
 * or pass for someone already on the list, already passed, or off the employer portal is refused,
 * so a stale deck can't add a card that no longer matches.
 */
export const deckDecisionProblem = (
  access: ListAccess,
  eligible: boolean,
): { status: 403 | 404 | 409; message: string } | null => {
  if (access === 'none') return { status: 404, message: 'No such list' };
  if (!eligible) return { status: 409, message: DECK_NOT_ELIGIBLE };
  return null;
};
