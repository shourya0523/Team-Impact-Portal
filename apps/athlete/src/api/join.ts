import type { College, CreateJoinRequest, JoinRequest, TeamSummary } from '@team-impact/contracts';
import { request, post } from './client';

export const join = {
  colleges: () => request<College[]>('/colleges'),
  /** Live teams at a college, optionally for one sport. */
  teams: (collegeId: string, sport?: string) =>
    request<TeamSummary[]>(
      `/teams?collegeId=${collegeId}${sport ? `&sport=${encodeURIComponent(sport)}` : ''}`,
    ),
  /** One live team's own name, colour and logo (404 when it isn't there). */
  joinTeam: (teamId: string) => request<TeamSummary>(`/teams/${encodeURIComponent(teamId)}`),
  requestToJoin: (body: CreateJoinRequest) => post<JoinRequest>('/join-requests', body),
  /** Take back your own request to a team while it still waits on the coach. */
  withdrawJoinRequest: (teamId: string) =>
    request<void>(`/teams/${teamId}/join-request`, { method: 'DELETE' }),
};
