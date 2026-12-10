import type { DemoPersona } from '@team-impact/contracts';
import { USERS } from '../mock/fixtures';

/**
 * Who the demo's persona picker offers: the seeded fixture accounts (`pnpm db:seed`), the same
 * people the mock API's dev sign-in uses. Recruiters and staff open the portal; everyone else the
 * athlete app on web.
 */
export const DEMO_PERSONAS = [
  {
    id: 'recruiter',
    user: USERS.elena,
    who: 'Recruiter · Northbeam Capital',
    detail: 'Search athletes open to recruiting, open Impact Cards, keep shared lists.',
    client: 'portal',
  },
  {
    id: 'staff',
    user: USERS.staff,
    who: 'Team Impact staff',
    detail: 'Teams, partner companies, moderation tickets and communities.',
    client: 'portal',
  },
  {
    id: 'coach',
    user: USERS.coach,
    who: "Coach · Tufts Women's Soccer",
    detail: 'Run the team: roster, join requests, team posts and events.',
    client: 'app',
  },
  {
    id: 'athlete',
    user: USERS.jordan,
    who: "Athlete · Tufts Women's Soccer",
    detail: 'Feed, communities, events and the Impact Card.',
    client: 'app',
  },
  {
    id: 'parent',
    user: USERS.lisa,
    who: 'Parent of Mateo, 9',
    detail: 'The family side: the team community and a child’s profile.',
    client: 'app',
  },
  {
    id: 'teen',
    user: USERS.noah,
    who: 'Teen, 13 to 17',
    detail: 'What a teen sees, with the teen protections on.',
    client: 'app',
  },
  {
    id: 'member',
    user: USERS.chris,
    who: 'Member · former Team IMPACT kid',
    detail: 'Interest communities and mentoring, on no team.',
    client: 'app',
  },
] as const satisfies readonly {
  id: string;
  user: { firstName: string; lastName: string; email: string; role: DemoPersona['role'] };
  who: string;
  detail: string;
  client: DemoPersona['client'];
}[];

export type DemoPersonaId = (typeof DEMO_PERSONAS)[number]['id'];

/** The picker's list, as `GET /demo/personas` sends it. */
export const personaList = (): DemoPersona[] =>
  DEMO_PERSONAS.map(({ id, user, who, detail, client }) => ({
    id,
    role: user.role,
    name: `${user.firstName} ${user.lastName}`,
    who,
    detail,
    client,
  }));

export const findPersona = (id: string) => DEMO_PERSONAS.find((p) => p.id === id);
