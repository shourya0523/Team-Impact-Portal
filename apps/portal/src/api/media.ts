import type { MediaLink } from '@team-impact/contracts';
import { request } from './client';

export const media = {
  /**
   * A short-lived signed link to a stored file, fetched with the session. Keep it in memory only
   * (never store or log it), and fetch a new one when it stops working.
   */
  mediaLink: (id: string) => request<MediaLink>(`/media/${id}/link`),
};
