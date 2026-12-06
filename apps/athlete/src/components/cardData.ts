import type { CardFace, CardFields, ExperienceEntry, Role } from '@team-impact/contracts';

/** Shared or own contact details; null and missing both mean "not shown". */
export type CardContact = {
  email?: string | null;
  phone?: string | null;
  linkedinUrl?: string | null;
};
import type { AthleteCardData } from '@team-impact/ui-primitives/native';
import { ROLE_LABEL } from './format';

/**
 * Which face a card shows (open community §3): athletes (current and alumni) the rookie front
 * with sport, class year and division; coaches their team and coaching history; recruiters their
 * company and what they hire for; parents, members and teens their story (and, adults, what they
 * offer).
 */
export type CardFaceKind = 'athlete' | 'coach' | 'recruiter' | 'community';

export const faceKindOf = (role: Role): CardFaceKind =>
  role === 'athlete'
    ? 'athlete'
    : role === 'coach'
      ? 'coach'
      : role === 'recruiter'
        ? 'recruiter'
        : 'community';

/** The badges a card carries: "Alum" (athletes past their class year), "Team IMPACT alum". */
export const cardBadges = (face: Pick<CardFace, 'alumni' | 'teamImpactAlum'>): string[] =>
  [face.alumni ? 'Alum' : null, face.teamImpactAlum ? 'Team IMPACT alum' : null].filter(
    (b): b is string => b !== null,
  );

/** "Class of 2027" for athletes, the role otherwise ("Coach", "Recruiter at Northbeam"). */
export const cardLine = (face: CardFace): string => {
  if (faceKindOf(face.ownerRole) === 'athlete')
    return face.classYear ? `Class of ${face.classYear}` : ROLE_LABEL[face.ownerRole];
  if (face.ownerRole === 'recruiter' && face.company) return `Recruiter at ${face.company.name}`;
  return ROLE_LABEL[face.ownerRole];
};

/**
 * The rookie front's fields (TI-114): team name, stripe colour and division, plus class, major
 * and season. Part of every card the app draws, so the in-app card matches the export. Class and
 * major are athletes' only; other roles leave them out.
 */
export const rookieFields = (face: CardFace) =>
  ({
    teamName: face.team?.name ?? (face.company ? face.company.name : undefined),
    teamColor: face.team?.color,
    classYear: face.classYear ?? undefined,
    major: face.major ?? undefined,
    division: face.team?.division ?? undefined,
    season: face.season,
  }) satisfies Partial<AthleteCardData>;

const stat = (label: string, value: string | null | undefined) => (value ? [{ label, value }] : []);

/** The front's stats row for each face. */
const statsFor = (face: CardFace) => {
  const badge = face.alumni ? stat('Status', 'Alum') : [];
  switch (faceKindOf(face.ownerRole)) {
    case 'athlete':
      return [
        ...stat('Class', face.classYear ? String(face.classYear) : null),
        ...stat('Major', face.major),
        ...badge,
      ];
    case 'coach':
      return [...stat('Coaching', face.team?.name), ...stat('Position', face.position)];
    case 'recruiter':
      return [...stat('Company', face.company?.name), ...stat('Hiring for', face.hiringFor)];
    case 'community':
      return [...stat('Role', ROLE_LABEL[face.ownerRole]), ...stat('Offers', face.offers)];
  }
};

/** The back's short paragraph: what they're looking for, their story, or what they hire for. */
const bioFor = (face: CardFace) => {
  switch (faceKindOf(face.ownerRole)) {
    case 'athlete':
      return face.lookingFor ? `Looking for: ${face.lookingFor}` : undefined;
    case 'coach':
      return face.story ?? undefined;
    case 'recruiter':
      return face.hiringFor ? `Hiring for: ${face.hiringFor}` : (face.story ?? undefined);
    case 'community':
      return (
        [face.story, face.offers ? `Offers: ${face.offers}` : null].filter(Boolean).join(' ') ||
        undefined
      );
  }
};

/**
 * A card face from the API as the shared card primitive's input, shaped by the owner's role.
 * Contact details go on the back only when the caller passes them (never for teen viewers or
 * exports). Experience entries go straight onto the card's rows (a coach's coaching history).
 */
export const toCardData = (face: CardFace, contact?: CardContact): AthleteCardData => {
  const kind = faceKindOf(face.ownerRole);
  return {
    id: face.athleteId,
    firstName: face.firstName,
    lastName: face.lastName,
    photoUri: face.photoUrl,
    jerseyNumber: face.jerseyNumber ?? undefined,
    sport:
      kind === 'athlete' || kind === 'coach'
        ? (face.team?.sport ?? ROLE_LABEL[face.ownerRole])
        : ROLE_LABEL[face.ownerRole],
    position: face.position ?? undefined,
    school: face.team?.college.name ?? face.company?.name,
    resume: {
      stats: statsFor(face),
      experience: face.experience,
      skills: face.skills,
    },
    personal: {
      hometown: face.hometown ?? undefined,
      bio: bioFor(face),
      facts: [
        ...stat('City', face.city),
        ...(face.teamImpactAlum ? [{ label: 'Team IMPACT', value: 'Alum' }] : []),
      ],
      interests: [],
      contact: contact && {
        email: contact.email ?? undefined,
        phone: contact.phone ?? undefined,
        social: contact.linkedinUrl ?? undefined,
      },
    },
    ...rookieFields(face),
  };
};

/** Labels for card fields, in the order the editor and the review list them. */
export const FIELD_LABEL: Record<keyof CardFields, string> = {
  firstName: 'First name',
  lastName: 'Last name',
  position: 'Position',
  jerseyNumber: 'Jersey number',
  classYear: 'Class year',
  major: 'Major',
  hometown: 'Hometown',
  city: 'City',
  region: 'Region',
  experience: 'Experience',
  skills: 'Skills',
  lookingFor: 'Looking for',
  story: 'Your story',
  offers: 'What you offer',
  hiringFor: 'What you hire for',
};

/** "Treasurer · Investment club · 2025 – Now", leaving out blank parts. */
export const entryText = (e: ExperienceEntry) =>
  [e.role, e.organization, e.period].filter((part) => part.trim() !== '').join(' · ');

const isEntry = (v: unknown): v is ExperienceEntry =>
  typeof v === 'object' && v !== null && 'role' in v;

/** A field's value as plain text, for review lists. */
export const fieldText = (value: unknown): string =>
  Array.isArray(value)
    ? value
        .map((v) => (isEntry(v) ? entryText(v) : String(v)))
        .join(isEntry(value[0]) ? '; ' : ', ')
    : value === null || value === undefined
      ? ''
      : String(value);
