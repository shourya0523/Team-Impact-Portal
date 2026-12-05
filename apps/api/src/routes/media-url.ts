/**
 * The URL a stored file is read from (`GET /media/:id`, routes/media.ts). `apiUrl` is the public
 * API base (`deps.links.apiUrl`, `API_URL`), so the link keeps the `/api` prefix the proxy strips;
 * the request's own host would drop it.
 */
export const mediaUrl = (apiUrl: string, mediaId: string | null): string | null =>
  mediaId ? `${apiUrl}/media/${mediaId}` : null;
