import type { DemoClient, DemoPersonasResponse, DemoSignInRequest } from '@team-impact/contracts';
import { post, request } from './client';

/** Demo logins and personas on staging (`flags.demo`, docs/deploy-demo.md). */
export const demo = {
  /** The demo login: sets the cookie every other call needs. */
  demoSignIn: (body: DemoSignInRequest) => post<void>('/demo/sign-in', body),
  /** Ends the demo login and any persona's session. */
  demoSignOut: () => post<void>('/demo/sign-out'),
  demoPersonas: () => request<DemoPersonasResponse>('/demo/personas'),
  /** Signs in as a persona; says which client they work in. */
  demoPersona: (id: string) => post<{ client: DemoClient }>(`/demo/personas/${id}`),
};
