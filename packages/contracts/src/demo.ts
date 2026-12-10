import { z } from 'zod';
import { Role } from './roles';

/**
 * The demo app (docs/demo-mode-plan.md, `flags.demo`): a demo login, then a persona picker that
 * signs in as one of the sample accounts. Only served by the API in demo mode.
 */

/** `POST /demo/sign-in`. */
export const DemoSignInRequest = z.object({
  email: z.string().trim().min(3).max(254),
  password: z.string().min(1).max(256),
});
export type DemoSignInRequest = z.infer<typeof DemoSignInRequest>;

/** Where a persona works: recruiters and staff in the portal, everyone else in the athlete app. */
export const DemoClient = z.enum(['portal', 'app']);
export type DemoClient = z.infer<typeof DemoClient>;

export const DemoPersona = z.object({
  id: z.string(),
  role: Role,
  /** Full name, e.g. "Elena Ward". */
  name: z.string(),
  /** Who they are, e.g. "Recruiter · Northbeam Capital". */
  who: z.string(),
  /** What you can try as them. */
  detail: z.string(),
  client: DemoClient,
});
export type DemoPersona = z.infer<typeof DemoPersona>;

/** `GET /demo/personas`: the picker, plus which demo login is signed in. */
export const DemoPersonasResponse = z.object({
  login: z.string(),
  personas: z.array(DemoPersona),
});
export type DemoPersonasResponse = z.infer<typeof DemoPersonasResponse>;

/**
 * Where the demo's sample accounts get their email on staging (`.invalid` is reserved, RFC 2606:
 * mail to it can never be delivered). The sample data's real-looking addresses (tufts.edu,
 * northbeam.com, …) are rewritten to it when it is loaded, so no demo action can email anyone.
 */
export const DEMO_EMAIL_DOMAIN = 'demo.invalid';

/** `jordan.lee@tufts.edu` → `jordan.lee@demo.invalid`. */
export const demoEmail = (email: string) => `${email.split('@')[0]}@${DEMO_EMAIL_DOMAIN}`;

/** `northbeam.com` → `northbeam.demo.invalid`, for company domains. */
export const demoDomain = (domain: string) => `${domain.split('.')[0]}.${DEMO_EMAIL_DOMAIN}`;

/** Whether an account is one of the demo's sample people (a persona), by its email. */
export const isDemoAccount = (email: string | null | undefined) =>
  !!email && email.toLowerCase().endsWith(`@${DEMO_EMAIL_DOMAIN}`);
