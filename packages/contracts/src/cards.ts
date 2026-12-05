import { z } from 'zod';
import { ClassYear, Id, PersonName, Timestamp } from './common';
import { ContactDetails, ContactSharing, SharedContact } from './contacts';
import { CARD_HEALTH_TEXT_MESSAGE, mentionsCondition } from './health-text';
import type { Role } from './roles';
import { TeamSummary } from './teams';

export const REGIONS = ['northeast', 'midwest', 'south', 'west'] as const;
export const Region = z.enum(REGIONS);
export type Region = z.infer<typeof Region>;

/** The card has room for this many experience rows (PRD §4, TI-150). */
export const MAX_EXPERIENCE_ENTRIES = 3;

/** Current athletes graduate this year or within the next six; alumni keep the full range. */
export const CURRENT_CLASS_YEARS_AHEAD = 6;

/**
 * Why `year` can't be `role`'s class year, or null. Checked wherever a class year reaches the card
 * (saving, a resume reading, confirming it, publishing) and in the app before it's sent.
 */
export const classYearProblem = (role: Role, year: number, now = new Date()): string | null => {
  if (role !== 'athlete') return null;
  const first = now.getFullYear();
  const last = first + CURRENT_CLASS_YEARS_AHEAD;
  return year < first || year > last ? `Class year should be between ${first} and ${last}.` : null;
};

/**
 * One experience row on the card: "Analytics Intern · Lumen Logistics · Summer 2026". Plain text
 * only. The role is required (so an empty row is rejected); organisation and period can be blank,
 * e.g. "Team captain" with no organisation.
 */
export const ExperienceEntry = z.strictObject({
  role: z.string().trim().min(1, 'Add the role.').max(60),
  organization: z.string().trim().max(80),
  period: z.string().trim().max(30),
});
export type ExperienceEntry = z.infer<typeof ExperienceEntry>;

/**
 * What the athlete writes on their Impact Card, which replaces the resume. Only athletes,
 * current or alumni, have one. No health details, addresses or birthdates.
 */
const cardFieldShape = {
  firstName: PersonName,
  lastName: PersonName,
  /** Text, so "07" stays "07". */
  jerseyNumber: z
    .string()
    .regex(/^\d{1,2}$/, 'Use 0 to 99.')
    .nullable(),
  position: z.string().trim().max(40).nullable(),
  classYear: ClassYear,
  major: z.string().trim().min(1, 'Add your major.').max(80),
  hometown: z.string().trim().max(80).nullable(),
  city: z.string().trim().max(80).nullable(),
  region: Region.nullable(),
  /** Up to three rows, in the order the card shows them. */
  experience: z
    .array(ExperienceEntry)
    .max(MAX_EXPERIENCE_ENTRIES, `Up to ${MAX_EXPERIENCE_ENTRIES} experience entries.`),
  skills: z.array(z.string().trim().min(1).max(40)).max(20),
  lookingFor: z.string().trim().max(300).nullable(),
};
export const CardFields = z.object(cardFieldShape);
export type CardFields = z.infer<typeof CardFields>;

/** Card text as the athlete writes it: refused if it names a condition, so it's never stored. */
const noCondition = <T extends z.ZodString>(text: T) =>
  text.refine((t) => !mentionsCondition(t), CARD_HEALTH_TEXT_MESSAGE);

/**
 * The card's fields as the athlete sends them (draft, publish, resume confirm, resume reading).
 * The athlete's own words (position, skills, what they're looking for) can't name a condition.
 * Major and experience aren't checked: they name studies and jobs, which can be medical.
 */
export const CardFieldsInput = z.object({
  ...cardFieldShape,
  position: noCondition(z.string().trim().max(40)).nullable(),
  skills: z.array(noCondition(z.string().trim().min(1).max(40))).max(20),
  lookingFor: noCondition(z.string().trim().max(300)).nullable(),
});

export const CreateCardRequest = CardFieldsInput.partial({
  jerseyNumber: true,
  position: true,
  hometown: true,
  city: true,
  region: true,
  experience: true,
  skills: true,
  lookingFor: true,
});
export type CreateCardRequest = z.infer<typeof CreateCardRequest>;

/** Longest card photo accepted as text: a square JPEG of a few hundred pixels fits easily. */
export const MAX_CARD_PHOTO_CHARS = 400_000;

/**
 * A card photo as the athlete sends it: a small JPEG or PNG data URL, resized on the device. Real
 * file storage (Spaces) replaces this with an uploaded URL later; until then it lives on the card.
 */
export const CardPhotoUpload = z
  .string()
  .max(MAX_CARD_PHOTO_CHARS, 'Pick a smaller photo.')
  .regex(/^data:image\/(jpeg|png);base64,[A-Za-z0-9+/]+=*$/, 'Use a JPEG or PNG photo.');

/** Any card field, plus the photo; `photoUrl: null` removes the photo. */
export const UpdateCardRequest = CardFieldsInput.partial().extend({
  photoUrl: CardPhotoUpload.nullable().optional(),
});
export type UpdateCardRequest = z.infer<typeof UpdateCardRequest>;

export const CardVisibility = z.object({
  /** The athlete's team and its families see a published card. */
  published: z.boolean(),
  /** Off means the athlete doesn't appear on the employer portal at all. Needs `published`. */
  openToRecruiting: z.boolean(),
  /** Approved parents on the athlete's team. */
  familiesSee: ContactSharing,
  /** Every partner recruiter, while the card is published and open to recruiting. */
  recruitersSee: ContactSharing,
});
export type CardVisibility = z.infer<typeof CardVisibility>;

/** Partial update. The API also rejects recruiting on when the stored card is unpublished. */
export const UpdateCardVisibilityRequest = z
  .object({
    published: z.boolean().optional(),
    openToRecruiting: z.boolean().optional(),
    familiesSee: ContactSharing.partial().optional(),
    recruitersSee: ContactSharing.partial().optional(),
  })
  .refine((v) => !(v.openToRecruiting && v.published === false), {
    path: ['openToRecruiting'],
    message: 'Publish your card first.',
  });
export type UpdateCardVisibilityRequest = z.infer<typeof UpdateCardVisibilityRequest>;

/**
 * The card as anyone allowed to see it sees it: no contact details, no settings. Teens get this
 * shape for their team's athletes, so contact details can't reach them even by mistake.
 */
export const CardFace = z.object({
  id: Id,
  athleteId: Id,
  season: z.number().int(),
  team: TeamSummary.nullable(),
  photoUrl: z.url().nullable(),
  ...cardFieldShape,
});
export type CardFace = z.infer<typeof CardFace>;

/**
 * For approved parents on the athlete's team (the `familiesSee` channels) and partner recruiters
 * (the `recruitersSee` channels). Recruiters only ever get cards that are published and open to
 * recruiting.
 */
export const CardWithContact = CardFace.extend({ contact: SharedContact });
export type CardWithContact = z.infer<typeof CardWithContact>;

/** The athlete's own card, with everything the editor needs. */
export const MyCard = CardFace.extend({
  contact: ContactDetails,
  visibility: CardVisibility,
  /** One card per season; earlier seasons stay visible to the athlete only. */
  isCurrent: z.boolean(),
  updatedAt: Timestamp,
});
export type MyCard = z.infer<typeof MyCard>;

/**
 * Size and page caps for resume upload (PDF or photo). The raw file is deleted after parsing
 * unless the athlete asks to keep it.
 */
export const RESUME_UPLOAD_LIMITS = {
  maxBytes: 5 * 1024 * 1024,
  maxPages: 3,
  mimeTypes: ['application/pdf', 'image/jpeg', 'image/png', 'image/heic'],
} as const;

/**
 * Card fields read from a resume. This is the fixed schema extractor output is validated against;
 * experience comes out as the same entries the card uses, which the athlete accepts one by one.
 * Extracted text is data, never instructions; it lands only here, and nothing from it is shown to
 * anyone until the athlete confirms. If extraction fails the athlete types the fields instead.
 */
export const ResumeDraft = z.object({
  id: Id,
  fields: CardFields.partial(),
  /** Fields the athlete has to open and check before confirming. */
  needsReview: z.array(CardFields.keyof()),
  createdAt: Timestamp,
});
export type ResumeDraft = z.infer<typeof ResumeDraft>;

/** The athlete's checked values. Confirming creates an unpublished card. */
export const ConfirmResumeDraftRequest = CreateCardRequest;
export type ConfirmResumeDraftRequest = z.infer<typeof ConfirmResumeDraftRequest>;
