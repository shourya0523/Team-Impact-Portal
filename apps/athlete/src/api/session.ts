import type {
  AcceptTermsRequest,
  HealthResponse,
  Me,
  Role,
  TermsStatus,
  UpdateMeRequest,
} from '@team-impact/contracts';
import { authClient, sessionMe } from './auth';
import { request, post } from './client';
import { REAL_AUTH } from './config';

export const session = {
  health: () => request<HealthResponse>('/health'),
  // TODO(real-api): switch to GET /me once ported; until then real mode reads Better Auth's session.
  me: () =>
    REAL_AUTH
      ? sessionMe().then((m) => m ?? Promise.reject(new Error('Signed out')))
      : request<Me>('/me'),
  /** The owner edits their plain profile (name). */
  updateMe: (body: UpdateMeRequest) =>
    request<Me>('/me', { method: 'PATCH', body: JSON.stringify(body) }),
  /** Mock API only: sign in as a role's fixture user, or a newcomer on no team yet. */
  devSignIn: (role: Role, newcomer = false) => post<Me>('/auth/dev-sign-in', { role, newcomer }),
  signOut: (): Promise<void> =>
    REAL_AUTH ? authClient.signOut().then(() => undefined) : post<void>('/auth/sign-out'),
  /** Whether the legal text changed since this account last accepted it (TI-107). */
  termsStatus: () => request<TermsStatus>('/me/terms'),
  acceptTerms: (body: AcceptTermsRequest) => post<TermsStatus>('/me/terms', body),
};
