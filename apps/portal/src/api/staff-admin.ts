import type {
  CalendarEvent,
  CoachInvite,
  College,
  Company,
  CreateAnnouncementRequest,
  CreateCompanyRequest,
  CreateTeamRequest,
  NewEventRequest,
  NewPostRequest,
  Post,
  RemoveMemberResult,
  StaffCommunity,
  StaffUpdateTeamRequest,
  Team,
  TeamCoaches,
  UploadResponse,
} from '@team-impact/contracts';
import { post, request } from './client';

/** The upload flow every file uses: ask for a signed URL, PUT the file to it, confirm. */
const uploadFile = async (target: object, file: File) => {
  const signed = await post<UploadResponse>('/uploads', {
    ...target,
    mimeType: file.type,
    sizeBytes: file.size,
  });
  const put = await fetch(signed.url, {
    method: signed.method,
    headers: signed.headers,
    body: file,
  });
  if (!put.ok) throw new Error('The file didn’t upload. Try again.');
  await post<void>(`/uploads/${signed.mediaId}/complete`);
};

/**
 * Staff writes: colleges, teams and coaches, companies, communities, and Team Impact's
 * announcements, posts and events (PRD §9).
 */
export const staffAdmin = {
  colleges: () => request<College[]>('/staff/colleges'),
  createCollege: (name: string) => post<College>('/staff/colleges', { name }),
  renameCollege: (id: string, name: string) =>
    post<College>(`/staff/colleges/${id}`, { name }, 'PUT'),
  mergeCollege: (id: string, intoCollegeId: string) =>
    post<College>(`/staff/colleges/${id}/merge`, { intoCollegeId }),

  createTeam: (body: CreateTeamRequest) => post<Team>('/staff/teams', body),
  updateTeam: (id: string, body: StaffUpdateTeamRequest) =>
    post<Team>(`/staff/teams/${id}`, body, 'PATCH'),
  /** Sets or replaces the team's logo (png, jpeg or webp, up to 2 MB). */
  uploadTeamLogo: (teamId: string, file: File) =>
    uploadFile({ purpose: 'team_logo', teamId }, file),
  removeTeamLogo: (teamId: string) => request<void>(`/teams/${teamId}/logo`, { method: 'DELETE' }),
  archiveTeam: (id: string) => post<Team>(`/staff/teams/${id}/archive`),
  coaches: (teamId: string) => request<TeamCoaches>(`/staff/teams/${teamId}/coaches`),
  inviteCoach: (teamId: string, email: string) =>
    post<CoachInvite>(`/staff/teams/${teamId}/coach-invites`, { email }),
  revokeInvite: (id: string) => post<CoachInvite>(`/staff/coach-invites/${id}/revoke`),
  /** A fresh link and 7 more days for the same email; the old link stops working. */
  resendInvite: (id: string) => post<CoachInvite>(`/staff/coach-invites/${id}/resend`),
  /** The shared roster route; a live team's last coach can't be removed. */
  removeCoach: (teamId: string, userId: string) =>
    request<RemoveMemberResult>(`/teams/${teamId}/members/${userId}`, { method: 'DELETE' }),

  createCompany: (body: CreateCompanyRequest) => post<Company>('/staff/companies', body),
  suspendCompany: (id: string) => post<Company>(`/staff/companies/${id}/suspend`),
  restoreCompany: (id: string) => post<Company>(`/staff/companies/${id}/restore`),

  mergeCommunity: (id: string, intoId: string) =>
    post<StaffCommunity>(`/staff/communities/${id}/merge`, { intoId }),
  removeCommunity: (id: string) => request<void>(`/staff/communities/${id}`, { method: 'DELETE' }),

  announcements: () => request<Post[]>('/staff/announcements'),
  announce: (body: CreateAnnouncementRequest) => post<Post>('/staff/announcements', body),

  /** Every staff member's plain posts and events; writing goes through the shared routes. */
  posts: () => request<Post[]>('/staff/posts'),
  createPost: (communityId: string, body: NewPostRequest) =>
    post<Post>(`/communities/${communityId}/posts`, body),
  events: () => request<CalendarEvent[]>('/staff/events'),
  createEvent: (communityId: string, body: NewEventRequest) =>
    post<CalendarEvent>(`/communities/${communityId}/events`, body),
};
