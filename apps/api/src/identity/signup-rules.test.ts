// The age gate and account-type rules (PRD §2, §3), on their own. auth.test.ts checks they run on
// every real sign-up.
import { describe, expect, it } from 'vitest';
import { checkSelfSignup, domainCandidates, type SignupInput } from './signup-rules';

const TODAY = new Date('2026-10-23T12:00:00Z');
/** A birth date `years` years before TODAY, a few days earlier so the birthday has passed. */
const bornYearsAgo = (years: number) => `${2026 - years}-10-20`;

const adult: SignupInput = {
  accountType: 'athlete',
  birthDate: bornYearsAgo(20),
  email: 'maya@tufts.edu',
  acceptTerms: true,
  parentAgreed: undefined,
};
const check = (overrides: Partial<SignupInput>) =>
  checkSelfSignup({ ...adult, ...overrides }, TODAY);

describe('sign-up rules: age gate', () => {
  it('lets adults sign up as athlete, parent, member or recruiter', () => {
    for (const accountType of ['athlete', 'parent', 'member', 'recruiter']) {
      expect(check({ accountType, email: 'sam@northbeam.com' }), accountType).toBeNull();
    }
  });

  it('refuses anyone under 13', () => {
    expect(check({ birthDate: bornYearsAgo(12) })).toMatchObject({ field: 'birthDate' });
    expect(
      check({ birthDate: bornYearsAgo(5), accountType: 'teen', parentAgreed: true }),
    ).toMatchObject({
      field: 'birthDate',
    });
  });

  it('turns 13 on the birthday, not the day before', () => {
    const teen = { accountType: 'teen', parentAgreed: true };
    expect(check({ ...teen, birthDate: '2013-10-23' })).toBeNull();
    expect(check({ ...teen, birthDate: '2013-10-24' })).toMatchObject({ field: 'birthDate' });
  });

  it('waits for the 13th birthday to begin in every time zone, not just in UTC', () => {
    const teen = { accountType: 'teen', parentAgreed: true, birthDate: '2013-10-23' };
    // 05:00 UTC on the 23rd is still 22:00 on the 22nd in Los Angeles: not 13 there yet.
    expect(checkSelfSignup({ ...adult, ...teen }, new Date('2026-10-23T05:00:00Z'))).toMatchObject({
      field: 'birthDate',
    });
    // 11:59 UTC is 23:59 on the 22nd at UTC−12; from noon UTC the birthday has begun everywhere.
    expect(checkSelfSignup({ ...adult, ...teen }, new Date('2026-10-23T11:59:00Z'))).toMatchObject({
      field: 'birthDate',
    });
    expect(checkSelfSignup({ ...adult, ...teen }, new Date('2026-10-23T12:00:00Z'))).toBeNull();
  });

  it('waits for the 18th birthday to begin in every time zone before the adult account', () => {
    const adultInput = { birthDate: '2008-10-23' };
    const asAthlete = { ...adult, ...adultInput };
    const asTeen = { ...asAthlete, accountType: 'teen', parentAgreed: true };
    // Before noon UTC the 18th birthday hasn't begun at UTC−12: still a teen, not an adult.
    const early = new Date('2026-10-23T11:59:00Z');
    expect(checkSelfSignup(asAthlete, early)).toMatchObject({ field: 'accountType' });
    expect(checkSelfSignup(asTeen, early)).toBeNull();
    const noon = new Date('2026-10-23T12:00:00Z');
    expect(checkSelfSignup(asAthlete, noon)).toBeNull();
    expect(checkSelfSignup(asTeen, noon)).toMatchObject({ field: 'accountType' });
  });

  it('makes 13 to 17 year olds teens, who must confirm a parent agreed', () => {
    const fifteen = bornYearsAgo(15);
    expect(check({ birthDate: fifteen, accountType: 'athlete' })).toMatchObject({
      field: 'accountType',
    });
    expect(check({ birthDate: fifteen, accountType: 'teen' })).toMatchObject({
      field: 'parentAgreed',
    });
    expect(check({ birthDate: fifteen, accountType: 'teen', parentAgreed: 'yes' })).toMatchObject({
      field: 'parentAgreed',
    });
    expect(check({ birthDate: fifteen, accountType: 'teen', parentAgreed: true })).toBeNull();
    // 17-year-old college freshmen are teens too (confirmed with the team).
    expect(
      check({ birthDate: bornYearsAgo(17), accountType: 'teen', parentAgreed: true }),
    ).toBeNull();
  });

  it('keeps adults out of the teen account', () => {
    expect(check({ accountType: 'teen', parentAgreed: true })).toMatchObject({
      field: 'accountType',
    });
  });

  it('refuses a missing, malformed or impossible birth date', () => {
    for (const birthDate of [undefined, '', '14/03/2004', '2004-02-30', bornYearsAgo(121)]) {
      expect(check({ birthDate }), String(birthDate)).toMatchObject({ field: 'birthDate' });
    }
    expect(check({ birthDate: '2030-01-01' })).toMatchObject({ field: 'birthDate' });
  });
});

describe('sign-up rules: account types and terms', () => {
  it('never lets anyone sign themselves up as staff or a coach', () => {
    for (const accountType of ['staff', 'coach', 'admin', '', undefined]) {
      expect(check({ accountType }), String(accountType)).toMatchObject({ field: 'accountType' });
    }
  });

  it('requires accepting the terms, as exactly true', () => {
    for (const acceptTerms of [false, undefined, 'true', 1]) {
      expect(check({ acceptTerms }), String(acceptTerms)).toMatchObject({ field: 'acceptTerms' });
    }
  });

  it('asks recruiters for no birth date: the age bands never apply to them', () => {
    const recruiter = { accountType: 'recruiter', email: 'sam@northbeam.com' };
    for (const birthDate of [undefined, '', 'not a date', bornYearsAgo(10), bornYearsAgo(15)]) {
      expect(check({ ...recruiter, birthDate }), String(birthDate)).toBeNull();
    }
    // The terms are still required.
    expect(check({ ...recruiter, birthDate: undefined, acceptTerms: false })).toMatchObject({
      field: 'acceptTerms',
    });
  });

  it('refuses personal email addresses for recruiters', () => {
    for (const email of ['sam@gmail.com', 'sam@OUTLOOK.com', 'sam@icloud.com']) {
      expect(check({ accountType: 'recruiter', email }), email).toMatchObject({ field: 'email' });
    }
    // Other account types may use any address.
    expect(check({ email: 'maya@gmail.com' })).toBeNull();
  });

  it('skips the email rules when the address isn’t known yet, and keeps every other rule', () => {
    // A social sign-up is checked before the provider says whose address it is.
    expect(check({ accountType: 'recruiter', email: undefined })).toBeNull();
    expect(check({ accountType: 'recruiter', email: undefined, acceptTerms: false })).toMatchObject(
      {
        field: 'acceptTerms',
      },
    );
    expect(check({ email: undefined, birthDate: bornYearsAgo(10) })).toMatchObject({
      field: 'birthDate',
    });
  });
});

describe('sign-up rules: company domains', () => {
  it('lists the email’s domain and each parent domain, most specific first', () => {
    expect(domainCandidates('jo@nyc.ops.northbeam.com')).toEqual([
      'nyc.ops.northbeam.com',
      'ops.northbeam.com',
      'northbeam.com',
    ]);
    expect(domainCandidates('sam@Northbeam.COM')).toEqual(['northbeam.com']);
  });
});
