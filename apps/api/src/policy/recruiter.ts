import {
  type Actor,
  type CardFacts,
  contactAudience,
  type ContactSharing,
  type Role,
  type SharedContact,
} from '@team-impact/contracts';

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

/** Only the channels `sharing` allows, and only those with a value. */
export const shareContact = (contact: ContactValues, sharing: ContactSharing): SharedContact => ({
  ...(sharing.email && contact.email ? { email: contact.email } : {}),
  ...(sharing.phone && contact.phone ? { phone: contact.phone } : {}),
  ...(sharing.linkedin && contact.linkedinUrl ? { linkedinUrl: contact.linkedinUrl } : {}),
});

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
  private: boolean;
  /** `approved` once screened (mock `moderation`, database `status`). */
  moderation: string;
}

/**
 * Why a community can't be the identity-search filter, or null when it can. The filter sits behind
 * the `identitySearch` flag, and only official, approved, open interest communities qualify: never
 * a team, medical, private or unofficial one (CLAUDE.md).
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
    community.private ||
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
