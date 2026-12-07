import {
  can,
  type Community,
  type CommunityCategory,
  type CommunityKind,
  CREATABLE_COMMUNITY_KINDS,
  type Me,
  type Role,
} from '@team-impact/contracts';

export const ROLE_LABEL: Record<Role, string> = {
  staff: 'Team Impact',
  coach: 'Coach',
  athlete: 'Athlete',
  parent: 'Parent',
  teen: 'Teammate',
  recruiter: 'Recruiter',
  member: 'Member',
};

export const KIND_LABEL: Record<CommunityKind, string> = {
  team: 'Team',
  team_impact: 'Team Impact',
  interest: 'Interest',
};

/** What an interest community is about. A label for finding it; the rules are the same. */
export const CATEGORY_LABEL: Record<CommunityCategory, string> = {
  general: 'General',
  care_resources: 'Care & resources',
};

/** "Team", "Team Impact", "Care & resources", "Interest": the label a community's rows carry. */
export const communityLabel = (x: Community) =>
  x.kind === 'interest' && x.category === 'care_resources'
    ? CATEGORY_LABEL.care_resources
    : KIND_LABEL[x.kind];

/** The kinds `me` may create now, by the shared `community.create` rule (PRD §5). */
export const creatableKinds = (me: Me | null) =>
  CREATABLE_COMMUNITY_KINDS.filter((kind) => !!me && can(me, 'community.create', { kind }));

/** A calendar date (`2026-11-30`) is read at local noon, so it never shifts a day by zone. */
const toDate = (iso: string) => new Date(iso.length === 10 ? `${iso}T12:00:00` : iso);

export const shortDate = (iso: string) =>
  toDate(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

export const monthDay = (iso: string) => {
  const d = toDate(iso);
  return {
    month: d.toLocaleDateString('en-US', { month: 'short' }).toUpperCase(),
    day: String(d.getDate()),
    weekday: d.toLocaleDateString('en-US', { weekday: 'short' }),
    time: d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }),
  };
};

/** Days relative to the viewer's local calendar. */
export const fromNow = (iso: string, now = new Date()) => {
  const days = Math.round(
    (toDate(iso).setHours(0, 0, 0, 0) - new Date(now).setHours(0, 0, 0, 0)) / 86_400_000,
  );
  if (days < -1) return `${-days} days ago`;
  if (days === -1) return 'yesterday';
  if (days === 0) return 'today';
  if (days === 1) return 'tomorrow';
  return `in ${days} days`;
};

export const dateTime = (iso: string) =>
  new Date(iso).toLocaleString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
