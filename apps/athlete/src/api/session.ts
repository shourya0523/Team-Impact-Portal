import type {
  AcceptTermsRequest,
  HealthResponse,
  Me,
  Role,
  TermsStatus,
  UpdateMeRequest,
} from '@team-impact/contracts';
import { authClient } from './auth';
import { request, post } from './client';
import { REAL_AUTH } from './config';
import { unregisterPush } from '@/notifications/push';

export const session = {
  health: () => request<HealthResponse>('/health'),
  /** Who is signed in, with their teams and settings. Rejects (401) when nobody is. */
  me: () => request<Me>('/me'),
  /** The owner edits their plain profile (name). */
  updateMe: (body: UpdateMeRequest) =>
    request<Me>('/me', { method: 'PATCH', body: JSON.stringify(body) }),
  /** Mock API only: sign in as a role's fixture user, or a newcomer on no team yet. */
  devSignIn: (role: Role, newcomer = false) => post<Me>('/auth/dev-sign-in', { role, newcomer }),
  /** Stops pushes to this phone first (while still signed in), then ends the session. */
  signOut: async (): Promise<void> => {
    await unregisterPush();
    return REAL_AUTH ? authClient.signOut().then(() => undefined) : post<void>('/auth/sign-out');
  },
  /** Whether the legal text changed since this account last accepted it (TI-107). */
  termsStatus: () => request<TermsStatus>('/me/terms'),
  acceptTerms: (body: AcceptTermsRequest) => post<TermsStatus>('/me/terms', body),
};
