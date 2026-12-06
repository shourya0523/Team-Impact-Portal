import { z } from 'zod';
import { Timestamp } from './common';
import { UserSummary } from './users';

/**
 * Who is in a community, as its members see them (`GET /communities/:id/members`). Lists only ever
 * reach members, and never for the Team Impact community (everyone; the count is enough) or
 * recruiters. Children are never listed, and teens only appear in their own team's community.
 */
export const CommunityMember = z.object({
  user: UserSummary,
  joinedAt: Timestamp,
});
export type CommunityMember = z.infer<typeof CommunityMember>;
