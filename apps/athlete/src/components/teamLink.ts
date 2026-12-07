import type { TeamSummary } from '@team-impact/contracts';

/** How a team is named on screen: its college's first word, then the team ("Tufts Soccer"). */
export const teamLabel = (t: Pick<TeamSummary, 'name' | 'college'>) =>
  `${t.college.name.split(' ')[0]} ${t.name}`;

/**
 * The only thing a join link may carry is which team. Anything else in it (a name, a colour, a
 * logo address) is whatever its sender typed, so it is dropped; the team's own name, colour and
 * logo come from the API.
 */
export const teamIdOf = (params: Record<string, string | string[] | undefined>) => {
  const id = params.teamId;
  const one = Array.isArray(id) ? id[0] : id;
  return one && one.trim() ? one.trim() : null;
};
