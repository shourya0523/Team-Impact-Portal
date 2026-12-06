import {
  CardFieldsInput,
  classYearProblem,
  EXTRACTABLE_CARD_FIELDS,
  ExperienceEntry,
  MAX_EXPERIENCE_ENTRIES,
  RESUME_FAIL_REASONS,
  type ResumeExtraction,
  type Role,
} from '@team-impact/contracts';
import type { ResumeReading } from '../resume';

/**
 * Resume text is untrusted data (CLAUDE.md): it is only ever matched against known fields, every
 * value is validated against the card's fixed schema, and nothing extracted is shown until the
 * athlete confirms. These are the pure steps both backends share (the files themselves are read
 * by `src/resume`).
 */

const LABELS: Record<string, (typeof EXTRACTABLE_CARD_FIELDS)[number]> = {
  position: 'position',
  jersey: 'jerseyNumber',
  number: 'jerseyNumber',
  class: 'classYear',
  'class year': 'classYear',
  'grad year': 'classYear',
  major: 'major',
  hometown: 'hometown',
  city: 'city',
  experience: 'experience',
  skills: 'skills',
  'looking for': 'lookingFor',
  objective: 'lookingFor',
};

/** Control characters and markup brackets out; plain text only. */
export const cleanText = (s: string) =>
  s
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f<>]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/**
 * "Role, Organization, Period", "Role at Organization (Period)" or just "Role", one per `;`.
 * Entries that don't fit the card's fixed entry schema are dropped; at most three are kept.
 */
const experienceEntries = (raw: string): ExperienceEntry[] =>
  raw
    .split(';')
    .map(cleanText)
    .filter(Boolean)
    .flatMap((part) => {
      const at = /^(.+?)\s+at\s+(.+?)(?:\s*\(([^)]*)\))?$/i.exec(part);
      const [role = '', organization = '', period = ''] = at
        ? [at[1], at[2], at[3]]
        : part.split(',').map((x) => x.trim());
      const ok = ExperienceEntry.safeParse({ role, organization, period });
      return ok.success ? [ok.data] : [];
    })
    .slice(0, MAX_EXPERIENCE_ENTRIES);

/**
 * Reads `Label: value` lines. Anything that doesn't fit the card schema is dropped, resume text
 * that names a condition is left out (never offered or stored), and no addresses or birthdates
 * are read, because only known labels are looked at.
 */
export const fieldsFromLabelledText = (source: string): Record<string, unknown> => {
  const fields: Record<string, unknown> = {};
  for (const line of source.split(/\r?\n/)) {
    const match = /^\s*([A-Za-z ]{2,20}?)\s*:\s*(.+)$/.exec(line);
    const key = match && LABELS[match[1]!.toLowerCase()];
    if (!key || key in fields) continue;
    const raw = cleanText(match[2]!);
    const value =
      key === 'classYear'
        ? Number(/\b(19|20)\d{2}\b/.exec(raw)?.[0])
        : key === 'skills'
          ? raw.split(/[,;]/).map(cleanText).filter(Boolean).slice(0, 20)
          : key === 'experience'
            ? experienceEntries(raw)
            : key === 'jerseyNumber'
              ? raw.replace(/^#/, '')
              : raw;
    if (Array.isArray(value) && value.length === 0) continue;
    const ok = CardFieldsInput.shape[key].safeParse(value);
    if (ok.success) fields[key] = ok.data;
  }
  return fields;
};

/** The pending extraction for fields read from labelled text. */
export const extractionFromFields = (
  id: string,
  fileName: string,
  fields: Record<string, unknown>,
  now: string,
): ResumeExtraction => {
  const keys = EXTRACTABLE_CARD_FIELDS.filter((k) => k in fields);
  return {
    id,
    status: 'unconfirmed',
    fileName: cleanText(fileName),
    failed: keys.length === 0,
    failReason: keys.length === 0 ? 'nothing_found' : null,
    fields: fields as ResumeExtraction['fields'],
    needsReview: [...keys],
    // Labelled lines are unambiguous, so nothing is flagged.
    check: [],
    checkEntries: [],
    createdAt: now,
  };
};

/** A real reading of an uploaded file (src/resume) as the pending extraction. */
export const extractionFromReading = (
  id: string,
  reading: ResumeReading,
  fileName: string,
  now: string,
): ResumeExtraction => ({
  id,
  status: 'unconfirmed',
  fileName: cleanText(fileName),
  failed: reading.failed,
  failReason: !reading.failed
    ? null
    : (RESUME_FAIL_REASONS.find((r) => r === reading.reason) ?? 'nothing_found'),
  fields: reading.fields,
  needsReview: reading.needsReview,
  check: reading.check,
  checkEntries: reading.checkEntries,
  createdAt: now,
});

/**
 * A resume's class year that the athlete couldn't save (a year more than six ahead, say) is left
 * out of the reading rather than offered and then refused. Past years are alumni's and stay.
 */
export const withoutBadClassYear = (x: ResumeExtraction, role: Role): ResumeExtraction => {
  const year = x.fields.classYear;
  if (year === undefined || year === null || !classYearProblem(role, year)) return x;
  const fields = { ...x.fields };
  delete fields.classYear;
  const keep = (k: string) => k !== 'classYear';
  return { ...x, fields, needsReview: x.needsReview.filter(keep), check: x.check.filter(keep) };
};
