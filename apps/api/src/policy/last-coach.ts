/**
 * A live team always keeps at least one coach who can act for it (PRD §3), so the last one can't
 * be removed, suspended or delete their account. Suspended coaches don't count. One rule for all
 * three paths.
 *
 * Pure: the caller looks up whether the team is live and its active (not suspended, not deleted)
 * coaches' ids.
 */
export interface LastCoachFacts {
  teamLive: boolean;
  /** Ids of the team's coaches who can act for it. */
  activeCoachIds: readonly string[];
  userId: string;
  /** Whether `userId` is a coach on this team at all. */
  isCoachHere: boolean;
}

/** True when removing `userId` would leave a live team with nobody to approve members. */
export const isLastActiveCoach = ({
  teamLive,
  activeCoachIds,
  userId,
  isCoachHere,
}: LastCoachFacts): boolean =>
  teamLive && isCoachHere && activeCoachIds.every((id) => id === userId);
