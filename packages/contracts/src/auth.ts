import { z } from 'zod';
import { CalendarDate, Email, PersonName, Token } from './common';
import { emailDomain, isPersonalEmailDomain } from './companies';
import { CurrentTermsVersionSchema, LEGAL_DOCUMENT_NAMES, TermsVersion } from './legal';
import { ageBand, SelfSignupRole, signupAgeOn } from './roles';

const Password = z.string().min(12, 'Use at least 12 characters');
const AcceptTerms = z.literal(true, { error: `Agree to the ${LEGAL_DOCUMENT_NAMES} to continue` });

export const LoginRequest = z.object({
  email: Email,
  password: z.string().min(1),
});
export type LoginRequest = z.infer<typeof LoginRequest>;

/**
 * Open sign-up in the athlete app. Never needs a team: joining one is a separate, optional step.
 * Birth date is used only to check age: the minimum is 13, 13–17 year olds sign up as teens, and
 * adults can't pick the teen role (`member` is the general adult account). `termsVersion` is the
 * legal text the user was shown (`./legal.ts`); it must be one the API still accepts and is
 * stored with the acceptance (TI-107).
 */
export const signupRequestWithAgeCheck = (ageAtSignup: (birthDate: string) => number) =>
  z
    .object({
      email: Email,
      password: Password,
      firstName: PersonName,
      lastName: PersonName,
      birthDate: CalendarDate,
      role: SelfSignupRole,
      acceptTerms: AcceptTerms,
      termsVersion: TermsVersion,
      /**
       * Teens only: the terms confirm a parent or guardian agreed (Terms §3, PRD §11). No parent link is required for
       * the pilot; if counsel says otherwise, a parent email and one-tap confirmation get added.
       */
      parentAgreed: z.literal(true).optional(),
      /** A former Team IMPACT kid (open community, §4). Shown as a badge; editable later in Me. */
      teamImpactAlum: z.boolean().default(false),
    })
    .superRefine((signup, ctx) => {
      const band = ageBand(ageAtSignup(signup.birthDate));
      if (band === 'child') {
        ctx.addIssue({
          code: 'custom',
          path: ['birthDate'],
          message:
            'You need to be 13 or older to sign up. A parent or guardian can sign up and add you to the team.',
        });
      } else if (band === 'teen') {
        if (signup.role !== 'teen') {
          ctx.addIssue({
            code: 'custom',
            path: ['role'],
            message: 'Under 18s join as a teammate.',
          });
        }
        if (!signup.parentAgreed) {
          ctx.addIssue({
            code: 'custom',
            path: ['parentAgreed'],
            message: 'Confirm a parent or guardian agreed to you joining.',
          });
        }
      } else if (signup.role === 'teen') {
        ctx.addIssue({
          code: 'custom',
          path: ['role'],
          message: 'The teammate role is for 13–17.',
        });
      }
    });
export const SignupRequest = signupRequestWithAgeCheck(signupAgeOn);
export type SignupRequest = z.infer<typeof SignupRequest>;

/**
 * From a coach invite link. A signed-in user sends just the token; a new coach also creates their
 * account. Either way the email comes from the invite.
 */
export const AcceptCoachInviteRequest = z.object({
  token: Token,
  newAccount: z
    .object({
      firstName: PersonName,
      lastName: PersonName,
      password: Password,
      acceptTerms: AcceptTerms,
      termsVersion: TermsVersion,
    })
    .optional(),
});
export type AcceptCoachInviteRequest = z.infer<typeof AcceptCoachInviteRequest>;

/** Recruiter sign-up, on the portal or the app. The work email's domain decides the company. */
export const RecruiterSignupRequest = z.object({
  email: Email.refine(
    (email) => !isPersonalEmailDomain(emailDomain(email)),
    'Personal email addresses can’t be used. Use your work email.',
  ),
  password: Password,
  firstName: PersonName,
  lastName: PersonName,
  title: z.string().trim().max(80).optional(),
  acceptTerms: AcceptTerms,
  termsVersion: TermsVersion,
});
export type RecruiterSignupRequest = z.infer<typeof RecruiterSignupRequest>;

/**
 * Accepting the legal text again after it changed (`TermsStatus.mustAccept`). A teen confirms
 * again that a parent or guardian agreed, as at sign-up.
 */
export const AcceptTermsRequest = z.object({
  acceptTerms: AcceptTerms,
  termsVersion: CurrentTermsVersionSchema,
  parentAgreed: z.literal(true).optional(),
});
export type AcceptTermsRequest = z.infer<typeof AcceptTermsRequest>;
