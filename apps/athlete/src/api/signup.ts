import {
  type AcceptCoachInviteBody,
  type CoachInvitePreview,
  CURRENT_TERMS_VERSION,
  type Me,
  type QrCodePreview,
  type QrJoinResult,
  type SignupRequest,
} from '@team-impact/contracts';
import { authClient, authProblem } from './auth';
import { post, request } from './client';

const enc = encodeURIComponent;

type NewCoachAccount = NonNullable<AcceptCoachInviteBody['newAccount']>;

/**
 * Accepting an invite as a new coach also accepts the legal text this build shows; the version is
 * filled in here so the invite screen only collects the tick (TI-107).
 */
export type CoachInviteAcceptance = {
  newAccount?: Omit<NewCoachAccount, 'termsVersion'>;
};

/** What the real sign-up needs from the account step (docs/auth.md). */
export type RealSignup = Pick<SignupRequest, 'email' | 'password' | 'firstName' | 'lastName'> & {
  birthDate: string;
  role: SignupRequest['role'];
  parentAgreed?: true;
  /** "I was a Team IMPACT kid" (open community §4). */
  teamImpactAlum?: boolean;
};

/**
 * Real auth: `POST /api/auth/sign-up/email`. It never signs anyone in (the email has to be
 * verified first), so there is no `Me` to return. A refusal throws an `AuthProblem` whose `field`
 * says which input to mark (`birthDate`, `accountType`, `parentAgreed`, `email`, `acceptTerms`).
 */
const realSignUp = async (body: RealSignup): Promise<void> => {
  const { error } = await authClient.$fetch('/sign-up/email', {
    method: 'POST',
    body: {
      email: body.email,
      password: body.password,
      name: body.firstName,
      lastName: body.lastName,
      accountType: body.role,
      birthDate: body.birthDate,
      acceptTerms: true,
      ...(body.parentAgreed ? { parentAgreed: true } : {}),
      ...(body.teamImpactAlum ? { teamImpactAlum: true } : {}),
    },
  });
  if (error) throw authProblem(error);
};

export const signup = {
  realSignUp,
  /** Mock API only: open sign-up; signs the new account in. Under-13s are refused (a parent signs up instead). */
  signUp: (body: SignupRequest) => post<Me>('/auth/sign-up', body),
  /** What a team QR code is for, before joining. Works signed out. */
  qrPreview: (code: string) => request<QrCodePreview>(`/qr/${enc(code)}`),
  /** The fast lane: a live code puts you on the team straight away. */
  joinWithQr: (code: string) => post<QrJoinResult>(`/qr/${enc(code)}/join`),
  coachInvite: (token: string) => request<CoachInvitePreview>(`/invites/${enc(token)}`),
  acceptCoachInvite: (token: string, { newAccount }: CoachInviteAcceptance) => {
    const body: AcceptCoachInviteBody = newAccount
      ? { newAccount: { ...newAccount, termsVersion: CURRENT_TERMS_VERSION } }
      : {};
    return post<Me>(`/invites/${enc(token)}/accept`, body);
  },
};
