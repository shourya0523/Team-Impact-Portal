// =============================================================================================
// Who may create an account, and as what (PRD §2, §3). Pure functions over the sign-up data, so
// every rule is unit-tested on its own; auth.ts runs them inside Better Auth's "before a user is
// created" hook, which means no sign-up path (app, portal or a hand-made request) can skip them.
//
//   - under 13: refused. Children exist only as a profile their parent runs.
//   - 13 to 17: a teen account only, and the terms must confirm a parent or guardian agreed.
//   - 18 and over: athlete, parent or member (never teen). Alumni is a status of an athlete, not
//     an account type. Nobody needs a team to sign up (open community §2).
//   - recruiters: no birth date (adults by role); a work email, and the company check against
//     org_domains in auth.ts.
//   - coaches and staff: never self-sign-up and no birth date. Coaches come in by invite, staff
//     by script.
// =============================================================================================
import {
  ageBand,
  ageOn,
  CalendarDate,
  emailDomain,
  isPersonalEmailDomain,
} from '@team-impact/contracts';
import type { userType } from '../db/schema';

export type AccountType = (typeof userType.enumValues)[number];

/** Account types anyone can sign up as. Recruiters also need a registered company domain. */
export const SELF_SIGNUP_TYPES = [
  'athlete',
  'parent',
  'teen',
  'member',
  'recruiter',
] as const satisfies readonly AccountType[];

/** Oldest birth date accepted as real; anything older is almost certainly a typo. */
const MAX_AGE = 120;

/** What a sign-up request sends (body keys), before anything is trusted. */
export interface SignupInput {
  accountType: unknown;
  /** `YYYY-MM-DD`. */
  birthDate: unknown;
  /**
   * The address being signed up. Omitted when it isn't known yet (a social sign-in is checked
   * when the request arrives, before the provider says whose address it is): the email-based
   * rules are then skipped here and run again once the provider's email is known.
   */
  email?: string;
  acceptTerms: unknown;
  /** Teens only: the terms confirm a parent or guardian agreed (PRD §3, T1). */
  parentAgreed: unknown;
}

/** Why a sign-up is refused, with the field a form should show it next to. */
export interface SignupRefusal {
  field: 'accountType' | 'birthDate' | 'email' | 'acceptTerms' | 'parentAgreed';
  message: string;
}

/** UTC−12, the furthest-behind time zone. */
const LATEST_UTC_OFFSET_MS = 12 * 60 * 60 * 1000;

const refuse = (field: SignupRefusal['field'], message: string): SignupRefusal => ({
  field,
  message,
});

/**
 * Checks a self-sign-up against the age and role rules. Returns the refusal, or null when the
 * account may be created as `input.accountType`. `today` is injectable so tests pin birthdays.
 */
export const checkSelfSignup = (
  input: SignupInput,
  today: Date = new Date(),
): SignupRefusal | null => {
  if (input.acceptTerms !== true) {
    return refuse('acceptTerms', 'Agree to the Terms and Privacy Policy to continue.');
  }
  if (!SELF_SIGNUP_TYPES.includes(input.accountType as (typeof SELF_SIGNUP_TYPES)[number])) {
    return refuse('accountType', 'Choose who you are: athlete, parent, teen, member or recruiter.');
  }
  // Recruiters are adults by role, like coaches and staff: no birth date is asked for or kept,
  // so the age bands below never apply to them. Their gate is the work email (and, in auth.ts,
  // a registered company domain).
  if (input.accountType === 'recruiter') {
    if (input.email !== undefined && isPersonalEmailDomain(emailDomain(input.email))) {
      return refuse('email', 'Personal email addresses can’t be used. Use your work email.');
    }
    return null;
  }

  const dob = CalendarDate.safeParse(input.birthDate);
  if (!dob.success) return refuse('birthDate', 'Enter your birth date.');

  // A birthday starts at local midnight, and the last place to reach it is UTC−12. Counting age
  // there means nobody passes the 13+ gate (or the 18 line) before their birthday has begun
  // everywhere, so a 12-year-old in, say, Los Angeles can't sign up on the UTC date of their birthday.
  const age = ageOn(dob.data, new Date(today.getTime() - LATEST_UTC_OFFSET_MS));
  const band = ageBand(age);
  if (band === 'child') {
    return refuse(
      'birthDate',
      'Kids under 13 join through a parent or guardian, who runs their profile.',
    );
  }
  if (age > MAX_AGE) return refuse('birthDate', 'Check your birth date.');

  if (band === 'teen') {
    if (input.accountType !== 'teen') {
      return refuse('accountType', 'Under 18s join as a teammate (teen account).');
    }
    if (input.parentAgreed !== true) {
      return refuse('parentAgreed', 'Confirm a parent or guardian agreed to you joining.');
    }
  } else if (input.accountType === 'teen') {
    return refuse('accountType', 'The teammate account is for 13 to 17 year olds.');
  }
  return null;
};

/**
 * `host`, then each parent domain, most specific first: `jo@nyc.northbeam.com` →
 * [`nyc.northbeam.com`, `northbeam.com`]. Stops before the bare top-level domain.
 */
export const domainCandidates = (email: string): string[] => {
  const labels = emailDomain(email).split('.');
  return labels.slice(0, -1).map((_, i) => labels.slice(i).join('.'));
};
