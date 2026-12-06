import { z } from 'zod';
import { Id, Timestamp } from './common';
import { ModerationStatus } from './moderation';
import type { Role } from './roles';
import { UserSummary } from './users';

/**
 * Communities (PRD v2.3 §5, open community Dec 2026) replace affinity groups and feed scopes.
 * Every post and event lives in one, and the home feed merges every community you belong to.
 *
 * - `team`: made with the team; private to its members and their families. Team membership
 *   (coach approval or QR join) drives it, so nobody joins it directly.
 * - `team_impact`: made by staff, open to everyone; announcements and network-wide posts.
 * - `interest`: user-made and open: anyone joins in one tap, recruiters and teens included.
 *   Staff can mark one official, which makes it a recruiter filter. Its `category` is `general`
 *   or `care_resources` (discussing the care of people and finding resources; membership never
 *   means a member has a condition). Both categories follow exactly the same rules.
 */
export const COMMUNITY_KINDS = ['team', 'team_impact', 'interest'] as const;
export const CommunityKind = z.enum(COMMUNITY_KINDS);
export type CommunityKind = z.infer<typeof CommunityKind>;

/** Kinds users create themselves. Team communities come with the team; staff run Team Impact's. */
export const CREATABLE_COMMUNITY_KINDS = ['interest'] as const;
export const CreatableCommunityKind = z.enum(CREATABLE_COMMUNITY_KINDS);
export type CreatableCommunityKind = z.infer<typeof CreatableCommunityKind>;

/** What an interest community is about. A label for finding it: the rules are the same. */
export const COMMUNITY_CATEGORIES = ['general', 'care_resources'] as const;
export const CommunityCategory = z.enum(COMMUNITY_CATEGORIES);
export type CommunityCategory = z.infer<typeof CommunityCategory>;

/** Recruiters, parents and teens can't create interest communities. */
export const canCreateCommunity = (role: Role, kind: CreatableCommunityKind): boolean =>
  kind === 'interest' && role !== 'recruiter' && role !== 'parent' && role !== 'teen';

/**
 * Whether a role may join a kind at all. Team communities follow team membership instead, and
 * recruiters only read Team Impact's. Every interest community is open to every role: recruiters
 * join to read (they still can't post, comment or Rally), teens join but their name only ever
 * shows in their own team's community.
 */
export const canJoinCommunity = (role: Role, kind: CommunityKind): boolean => {
  if (kind === 'team') return false;
  if (kind === 'team_impact') return role !== 'recruiter';
  return true;
};

/** Enough to label a post or event with where it lives. */
export const CommunitySummary = z.object({
  id: Id,
  name: z.string(),
  kind: CommunityKind,
});
export type CommunitySummary = z.infer<typeof CommunitySummary>;

const membership = { joinedAt: Timestamp };

const communityBase = {
  id: Id,
  name: z.string(),
  about: z.string(),
  memberCount: z.number().int().nonnegative(),
  /** Names and descriptions pass moderation like posts; only `approved` ones are listed. */
  moderation: ModerationStatus,
  createdAt: Timestamp,
};

/**
 * A community as its viewer sees it. `myMembership` is the viewer's own and null if they haven't
 * joined.
 */
export const Community = z.discriminatedUnion('kind', [
  z.object({
    ...communityBase,
    kind: z.literal('team'),
    teamId: Id,
    myMembership: z.object(membership).nullable(),
  }),
  z.object({
    ...communityBase,
    kind: z.literal('team_impact'),
    myMembership: z.object(membership).nullable(),
  }),
  z.object({
    ...communityBase,
    kind: z.literal('interest'),
    category: CommunityCategory,
    createdBy: UserSummary,
    /** Only official communities are recruiter filters (either category). */
    official: z.boolean(),
    myMembership: z
      .object({
        ...membership,
        /**
         * Athletes with a published card, in official communities only: "Recruiters can find me
         * through this community". Separate from membership, withdrawable, cleared on leaving.
         */
        recruiterSearchOptIn: z.boolean(),
      })
      .nullable(),
  }),
]);
export type Community = z.infer<typeof Community>;

/** Staff also see how many members of an interest community opted in to recruiter search. */
export const StaffCommunity = z.object({
  community: Community,
  recruiterSearchOptInCount: z.number().int().nonnegative().nullable(),
});
export type StaffCommunity = z.infer<typeof StaffCommunity>;

/**
 * Interest communities only. Names are unique per kind, ignoring case. The creator joins
 * automatically, and new communities aren't official.
 */
export const CreateCommunityRequest = z.object({
  kind: CreatableCommunityKind,
  category: CommunityCategory.default('general'),
  name: z.string().trim().min(1).max(60),
  about: z.string().trim().min(1, 'Say what the community is for.').max(500),
});
export type CreateCommunityRequest = z.infer<typeof CreateCommunityRequest>;

/** The API only accepts this for official interest communities and athletes with a published card. */
export const UpdateCommunityMembershipRequest = z.object({ recruiterSearchOptIn: z.boolean() });
export type UpdateCommunityMembershipRequest = z.infer<typeof UpdateCommunityMembershipRequest>;

/** Staff only, interest communities only (either category). Un-marking removes it from recruiter filters. */
export const SetCommunityOfficialRequest = z.object({ official: z.boolean() });
export type SetCommunityOfficialRequest = z.infer<typeof SetCommunityOfficialRequest>;

/**
 * Staff only, interest communities only: moves one between `general` and `care_resources`. A
 * label for finding it; no rule changes with it, so an official community stays official.
 */
export const SetCommunityCategoryRequest = z.object({ category: CommunityCategory });
export type SetCommunityCategoryRequest = z.infer<typeof SetCommunityCategoryRequest>;

/**
 * Staff only. Moves members, posts and events of the duplicate (the path id) into `intoId`, then
 * removes the duplicate. Both must be the same kind; team communities can't be merged.
 */
export const MergeCommunityRequest = z.object({ intoId: Id });
export type MergeCommunityRequest = z.infer<typeof MergeCommunityRequest>;
