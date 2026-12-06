import type { Href } from 'expo-router';
import type { Role } from '@team-impact/contracts';

export type TabName = 'home' | 'events' | 'team' | 'child' | 'card' | 'review' | 'lists' | 'me';

/**
 * Which tabs each role sees, from the hi-fi wireframe's tab bars. Every account but staff has an
 * Impact Card (`hasImpactCard`), so every role here has the Card tab (open community §3). Alumni
 * are athletes (a status, not a role) and keep the athlete bar, team included.
 */
export const TABS_BY_ROLE: Partial<Record<Role, TabName[]>> = {
  athlete: ['home', 'events', 'team', 'card', 'me'],
  // Parents keep their Child tab and get a Card tab too: the bar's six items share its width.
  parent: ['home', 'events', 'team', 'child', 'card', 'me'],
  teen: ['home', 'events', 'team', 'card', 'me'],
  coach: ['home', 'events', 'team', 'card', 'me'],
  // Members (supporters, friends, former Team IMPACT kids) never join a team; their way into the
  // community is Home, Events and the people directory under Me.
  member: ['home', 'events', 'card', 'me'],
  // The wireframe's recruiter bar is Review · Lists. Home is added because the PRD lets recruiters
  // read the feed (read-only: no posting, Rally or comments); it sits after Lists so they still
  // land on Review. Card is their company card (what they hire for); Me so they can sign out.
  recruiter: ['review', 'lists', 'home', 'card', 'me'],
};

/** Where a role lands when it enters the app: its first tab. */
export const firstTab = (role: Role) => `/${TABS_BY_ROLE[role]?.[0] ?? 'me'}` as Href;
