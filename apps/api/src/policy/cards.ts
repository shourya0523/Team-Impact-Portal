import {
  CARD_HEALTH_TEXT_MESSAGE,
  CardFieldsInput,
  canBeOpenToRecruiting,
  classYearProblem,
  hasImpactCard,
  type CommunityKind,
  type ContactDetails,
  type ContactSharing,
  type Role,
  type SharedContact,
  type UpdateCardRequest,
} from '@team-impact/contracts';
import type { z } from 'zod';

/**
 * Impact Card and privacy-settings rules (CLAUDE.md, PRD §2, §4, §6) as pure functions over plain
 * data, shared by the mock (`src/mock/profiles.ts`) and the database routes (`src/routes/cards.ts`,
 * `profiles.ts`). See README.md.
 */

/** The season a card is saved under when it's published. Earlier seasons stay in the history. */
export const CURRENT_SEASON = 2026;

/** Only the channels `sharing` allows, and only the ones the owner has a value for. */
export const shareContact = (contact: ContactDetails, sharing: ContactSharing): SharedContact => ({
  ...(sharing.email && contact.email ? { email: contact.email } : {}),
  ...(sharing.phone && contact.phone ? { phone: contact.phone } : {}),
  ...(sharing.linkedin && contact.linkedinUrl ? { linkedinUrl: contact.linkedinUrl } : {}),
});

export type PublishableCard = z.infer<typeof CardFieldsInput>;

/**
 * Whether the athlete's card can publish: the live card's fields (or a blank start) with the
 * draft over them must pass the input schema, so a card never publishes health details even from
 * an older draft, and the class year must be one the athlete could save. Returns the fields to
 * publish, or the message to show.
 */
export const checkPublish = (
  role: Role,
  base: Record<string, unknown>,
  draft: UpdateCardRequest,
): { data: PublishableCard } | { error: string } => {
  if (!hasImpactCard(role)) return { error: 'Only athletes have an Impact Card.' };
  const parsed = CardFieldsInput.safeParse({
    jerseyNumber: null,
    position: null,
    hometown: null,
    city: null,
    region: null,
    experience: [],
    lookingFor: null,
    ...base,
    ...draft,
  });
  if (!parsed.success) {
    const missing = parsed.error.issues[0];
    return {
      error:
        missing?.message.startsWith('Add') || missing?.message === CARD_HEALTH_TEXT_MESSAGE
          ? missing.message
          : `Check ${String(missing?.path[0] ?? 'your card')} before publishing.`,
    };
  }
  const yearProblem = classYearProblem(role, parsed.data.classYear);
  return yearProblem ? { error: yearProblem } : { data: parsed.data };
};

/** Why `role` can't turn open-to-recruiting on, or null: teens, children and non-athletes never. */
export const recruitingReason = (role: Role, published: boolean): string | null =>
  !canBeOpenToRecruiting(role)
    ? role === 'teen'
      ? 'Teens can’t be open to recruiting.'
      : 'Only athletes can be open to recruiting.'
    : !published
      ? 'Publish your Impact Card first.'
      : null;

export interface SettingsChange {
  role: Role;
  /** Contact details or either sharing set is being changed. */
  touchesCard: boolean;
  openToRecruiting: boolean | undefined;
  /** How many "findable through this community" switches are being set. */
  searchableCount: number;
  hasCard: boolean;
  published: boolean;
}

/** Why a `PUT /me/settings` is refused, in the order the checks run, or null. */
export const settingsChangeProblem = (
  c: SettingsChange,
): { status: number; error: string } | null => {
  if (c.openToRecruiting !== undefined && !canBeOpenToRecruiting(c.role)) {
    return {
      status: 403,
      error:
        c.role === 'teen'
          ? 'Teens can’t be open to recruiting'
          : 'Only athletes can be open to recruiting',
    };
  }
  if ((c.touchesCard || c.searchableCount > 0) && !hasImpactCard(c.role)) {
    return { status: 403, error: 'Only athletes share contacts through an Impact Card' };
  }
  if ((c.touchesCard || c.openToRecruiting !== undefined) && !c.hasCard) {
    return { status: 400, error: 'Create your Impact Card first' };
  }
  if (c.openToRecruiting && !c.published) {
    return { status: 400, error: 'Publish your Impact Card first' };
  }
  return null;
};

export interface FindableFacts {
  community: { kind: CommunityKind; official: boolean };
  isMember: boolean;
  cardPublished: boolean;
}

/**
 * Why the athlete can't set "recruiters can find me through this community", or null: official
 * interest communities only (never team, medical or private ones), for members with a published
 * card. Turning it off only needs the first two.
 */
export const findableProblem = (f: FindableFacts, findable: boolean): string | null => {
  if (f.community.kind !== 'interest' || !f.community.official) {
    return 'Only official communities can make you findable';
  }
  if (!f.isMember) return 'Join the community first';
  if (findable && !f.cardPublished) return 'Publish your Impact Card first';
  return null;
};

/** The PNG's file name: `jordan-lee-impact-card-2026.png`. */
export const cardExportFileName = (face: {
  firstName: string;
  lastName: string;
  season: number;
}) => {
  const slug = `${face.firstName}-${face.lastName}`.toLowerCase().replace(/[^a-z0-9-]/g, '');
  return `${slug}-impact-card-${face.season}.png`;
};
